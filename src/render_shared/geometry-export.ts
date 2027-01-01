import type { EnvironmentStep } from '../environment.ts';
import {
  checkVertexPairs, frameWhere, GEOMETRY_COORDINATES, GEOMETRY_SPEC, GeometryError, type GeometryFile,
  type GeometryFrame, type NamedPose, nonFiniteSentence, refuseNonFinite, sidecarViewport,
} from './geometry.ts';
import type { AttachmentPose, Frame, PoseOptions, Viewport } from './pose.ts';
import type { PoseSource } from './poser.ts';
import { sampleAnimation, sampleSetupPose } from './sampling.ts';
import { poserOf } from './spine.ts';

/**
 * The geometry file for one frame set — `frames` exactly as a sampler returned
 * them with `{ bones: true, geometry: true }`, which is what makes its grid the
 * frame set's own.
 *
 * A `GeometryError` names the frame and the invalid bone transform, vertex or
 * attachment color channel.
 */
export function geometryFileOf(
  source: PoseSource,
  animation: string | null,
  fps: number,
  frames: Frame[],
  viewport: Viewport,
  skin: string | undefined,
  environment?: EnvironmentStep[],
  preroll?: number,
  physicsMode?: 'off',
): GeometryFile {
  const geometryFrame = (frame: Frame, where: string): Omit<GeometryFrame, 'index' | 'time'> => {
    if (frame.bones === undefined || frame.attachments === undefined) {
      throw new Error(`${where} was sampled without { bones: true, geometry: true }; the geometry export needs both`);
    }
    // Reject malformed coordinate runs before rest() tries to resolve their attachments.
    checkVertexPairs(where, frame.attachments);
    return {
      bones: frame.bones.map(({ name, a, b, c, d, worldX, worldY }) => ({ name, a, b, c, d, worldX, worldY })),
      attachments: frame.attachments,
    };
  };
  const posed = Array.from(frames, (frame, i) => {
    if (!frame) throw new GeometryError(`geometry frames[${i}] is ${frame}, expected a sampled frame`);
    return { index: frame.index, time: frame.time, ...geometryFrame(frame, `frame ${frame.index}`) };
  });
  const poser = poserOf(source);
  const setupFrame = sampleSetupPose(poser, { ...(skin === undefined ? {} : { skin }), bones: true, geometry: true, ...(physicsMode === undefined ? {} : { physicsMode }) })[0];
  const setup = geometryFrame(setupFrame, 'the setup pose');
  const file: GeometryFile = {
    spec: GEOMETRY_SPEC,
    coordinates: GEOMETRY_COORDINATES,
    animation,
    ...(skin === undefined ? {} : { skin }),
    ...(environment === undefined ? {} : { environment }),
    ...(preroll === undefined ? {} : { preroll }),
    ...(physicsMode === undefined ? {} : { physicsMode }),
    fps,
    viewport: sidecarViewport(viewport),
    bones: poser.bones.map(({ name, parent }) => ({ name, parent })),
    slots: poser.slots.map(({ name, bone }) => ({ name, bone })),
    rest: poser.rest(skin, [setup.attachments, ...posed.map((frame) => frame.attachments)]),
    setup,
    frames: posed,
  };
  refuseNonFinite(file);
  return file;
}

/**
 * Where a skeleton's pose is not finite, as the sentence the geometry export
 * refuses on — or `null` when every bone and vertex of it is finite.
 *
 * Each set is sampled at its own rate, with its bones and whole attachments —
 * `animation: null` is the setup pose alone — so the frame it names is a frame of
 * the caller's own grid. It samples again rather than taking the caller's
 * frames, because a caller that only draws sampled no bones; it is run only
 * once the caller has found a number that is not finite, so a finite pose never
 * pays for it.
 */
export function nonFinitePoseOf(
  source: PoseSource,
  skin: string | undefined,
  sets: ReadonlyArray<{ animation: string | null; fps: number }>,
): string | null {
  const poser = poserOf(source);
  const opts: PoseOptions = { ...(skin === undefined ? {} : { skin }), bones: true, geometry: true };
  // Every attachment list the frames showed, for the rest table's roster.
  const shown: AttachmentPose[][] = [];
  const named = (frame: Frame, where: string): NamedPose => {
    if (frame.bones === undefined || frame.attachments === undefined) {
      throw new Error(`${where} was sampled without { bones: true, geometry: true }`);
    }
    shown.push(frame.attachments);
    return { where, attachments: frame.attachments, bones: frame.bones };
  };
  const setup = named(sampleSetupPose(poser, opts)[0], 'the setup pose');
  const frames = sets.flatMap(({ animation, fps }) =>
    animation === null
      ? []
      : sampleAnimation(poser, animation, fps, opts).map((frame) =>
          named(frame, frameWhere(animation, frame.index, frame.time, fps)),
        ),
  );
  // Not read unless the setup pose and every frame are finite: `restOf` poses
  // what they show, and would be posing the same overflow a third time.
  const found = nonFiniteSentence(setup, frames, []);
  if (found !== null) return found;
  return nonFiniteSentence({ attachments: [], bones: [] }, [], poser.rest(skin, shown));
}
