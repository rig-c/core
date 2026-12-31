import { type Candidate, type Frame, frameSetDir, FrameSetDirError, frameSetDirs, framingViewport, type PoseOptions, sampleAll, sampleAnimation, SETUP_POSE_DIR, type SkeletonFacts, type SlotSubset, throughPoser, viewportFor } from '../../render_shared.ts';
import { buildSheetSet, type SheetSetPack, SheetUsageError, sheetRigNameOf, sheetSourceOf } from '../../sheet.ts';
import { outsideViewport, pinnedRecord } from '../../viewportpin.ts';
import { environmentRefusal, framesAtRefusal, prerollRefusal } from '../render_limits.ts';
import type { readEnvironmentFlag, readGivenViewport, readLoopSeamFlags } from '../render_options.ts';
import { frameSetDirOnRecord, RENDER_RUN_FILE, RENDER_RUN_TEMP_FILE } from '../run_stamp.ts';
import { modelTextBeside, type readPageEdges, type readSheetFormat, UsageError } from '../shared.ts';
import { sampleLoopSeams } from './loop-seam.ts';
import { type ObservationOptions, readObservations } from './observations.ts';

export function refuseFrameSetDirectories(facts: SkeletonFacts, only: string | undefined, fps: number): void {
  // Every set's directory, refused as one scope before anything is posed or written (issue #1744): a name that maps to
  // no directory, or two that one case-insensitive filesystem would make one folder of, is named here and nowhere later.
  const setNames = only !== undefined ? [only] : facts.animations.length > 0 ? [...facts.animations] : [SETUP_POSE_DIR];
  let setDirs: string[];
  try {
    setDirs = frameSetDirs(setNames, fps);
  } catch (err) {
    if (err instanceof FrameSetDirError) throw new UsageError(err.message);
    throw err;
  }
  // The receipt's own names at the root of --out (issue #1770): a set directory spelled like one, in any case, would
  // have its frames written and then fail the record's rename. Refused here, before anything is written.
  const onRecord = frameSetDirOnRecord(setDirs);
  if (onRecord !== undefined) {
    throw new UsageError(
      `animation ${JSON.stringify(setNames[setDirs.indexOf(onRecord)])} maps to the frame-set directory ${JSON.stringify(onRecord)}, which spells, ignoring case, ` +
        `the render receipt ${RENDER_RUN_FILE} or its temporary name ${RENDER_RUN_TEMP_FILE} beside the sets — rename the animation, or render the others with --animation <name>`,
    );
  }
}

/** A fallback re-poses the whole input before any of its outputs are written. */
export function poseRender({
  choice, facts, pages, skeletonPath, skeletonText, fps, maxSide, only, skin, subset, pose, given,
  environment, readEnvironmentName, preroll, physicsDeclared, physicsMode, framesAt, wantsLoopSeam, loopSearch,
  observations, wantsSheet, sheetFormat, sheetPageEdges,
}: Candidate & {
  skeletonPath: string;
  skeletonText: string;
  fps: number;
  maxSide: number;
  only: string | undefined;
  skin: string | undefined;
  subset: SlotSubset | undefined;
  pose: PoseOptions | undefined;
  given: ReturnType<typeof readGivenViewport>;
  environment: ReturnType<typeof readEnvironmentFlag>;
  readEnvironmentName: () => string;
  preroll: number | undefined;
  physicsDeclared: readonly string[];
  physicsMode: 'off' | undefined;
  framesAt: number[] | undefined;
  wantsLoopSeam: boolean;
  loopSearch: ReturnType<typeof readLoopSeamFlags>;
  observations: ObservationOptions;
  wantsSheet: boolean;
  sheetFormat: ReturnType<typeof readSheetFormat> | undefined;
  sheetPageEdges: ReturnType<typeof readPageEdges> | undefined;
}) {
  const { extremes, geometry, folds, passPairs, seamPairs, anglePairs } = observations;
  return throughPoser(choice, (poser, roster) => {
    // A schedule this candidate would not draw is refused before anything is posed, off the durations of the poser that
    // poses it (issue #1416) — a fallback re-runs this with the other poser's, which the core holds equal.
    if (environment !== undefined) {
      const drawn = poser.animations.filter((a) => only === undefined || a.name === only);
      const refusal = environmentRefusal(readEnvironmentName(), environment.steps, skeletonText, fps, drawn);
      if (refusal !== null) throw new UsageError(refusal);
    }
    // A pre-roll this candidate would not walk is refused off the same durations, for the same reason (issue #1684).
    if (preroll !== undefined) {
      const refusal = prerollRefusal(preroll, fps, poser.animations.filter((a) => only === undefined || a.name === only), physicsDeclared);
      if (refusal !== null) throw new UsageError(refusal);
    }
    if (framesAt !== undefined) {
      const targetSets =
        poser.animations.length === 0
          ? [{ name: SETUP_POSE_DIR, animation: null, last: 0 }]
          : poser.animations
              .filter((a) => only === undefined || a.name === only)
              .map((a) => ({ name: a.name, animation: a.name, last: Math.round(a.duration * fps) }));
      const refusal = framesAtRefusal(framesAt, fps, targetSets);
      if (refusal !== null) throw new UsageError(refusal);
    }
    // `null` is a skeleton that posed no vertex at all. One that posed a vertex
    // it cannot frame — Infinity or NaN — is thrown from the framing as a
    // `GeometryError` naming the number (issue #873), and one whose every vertex
    // sits at one point — every drawn bone unposed by the skin, or collapsed — as
    // an `UnframeablePoseError` (issue #997); neither reaches this. The roster is what
    // lets the second name the skins that pose a bone, whichever poser draws.
    const fitted = framingViewport(poser, maxSide, pose, roster);
    if (!fitted) {
      throw new UsageError(
        `${skeletonPath} posed no drawable attachment in any animation or in its setup pose${
          skin === undefined ? '' : ` under skin ${JSON.stringify(skin)}`
        } — there is nothing to draw`,
      );
    }
    // ⭐ A given box replaces the fitted one, and the framing still runs: it is what refuses a pose with nothing to draw,
    // one that is not finite and one with no extent, and a box given over such a pose would draw it in silence.
    const viewport =
      given === undefined
        ? fitted
        : given.by === '--viewport'
          ? viewportFor(given.box.x, given.box.y, given.box.x + given.box.width, given.box.y + given.box.height, maxSide)
          : given.viewport;

    // `sampleAll` covers the skeleton with no animation at all, which files its one
    // setup-pose frame under the reserved name. Narrowing to one animation reuses
    // the same sampler rather than a second path through it.
    //
    // `--geometry` rides on the SAME call (issue #864): the bones and the whole
    // attachments are read off the skeleton at the step that drew each frame, so
    // the export's grid is this frame set's by construction.
    // The bones ride along for --geometry and --angle-range, the whole attachments for --geometry and the two readings off them.
    const wantsBones = geometry || anglePairs !== undefined;
    const wantsGeometry = extremes || geometry || folds || passPairs !== undefined || seamPairs !== undefined;
    // The physics constraints each frame's step stepped ride along whenever the rig declares one (issue #1467): the
    // `physics:` line and frames.json's `physics` field are read off them.
    const sampling = {
      ...pose,
      ...(extremes ? { channels: true } : {}),
      ...(wantsBones ? { bones: true } : {}),
      ...(wantsGeometry ? { geometry: true } : {}),
      ...(physicsDeclared.length > 0 ? { physics: true } : {}),
    };
    const sampled: Map<string, Frame[]> =
      only === undefined
        ? sampleAll(poser, fps, sampling)
        : new Map([[only, sampleAnimation(poser, only, fps, sampling)]]);
    if (framesAt !== undefined) {
      const refusal = framesAtRefusal(
        framesAt,
        fps,
        [...sampled.entries()].map(([name, setFrames]) => ({
          name,
          animation: name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name,
          last: setFrames.length - 1,
        })),
      );
      if (refusal !== null) throw new UsageError(refusal);
    }
    const seamSamples = sampleLoopSeams({
      poser, sampled, sampling, pages, viewport, fps, pose, preroll, physicsDeclared, physicsMode, wantsLoopSeam, loopSearch,
    });
    const readings = readObservations({
      poser, sampled, facts, fps, pose, pages, viewport, skin, environment, preroll, physicsMode, seamSamples, observations,
    });
    const sheetPacks = new Map<string, SheetSetPack>();
    if (wantsSheet) {
      const modelDocText = modelTextBeside(skeletonPath, skeletonText) ?? null;
      const rigName = sheetRigNameOf(skeletonPath, modelDocText, skeletonText);
      const source = sheetSourceOf(skeletonPath, skeletonText, modelDocText);
      const pinned = given === undefined ? undefined : pinnedRecord(given.by, outsideViewport(sampled, viewport));
      for (const [name, frames] of sampled) {
        const animation = name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name;
        const setName = frameSetDir(name, fps);
        try {
          sheetPacks.set(
            name,
            buildSheetSet({
              rigName,
              setName,
              animation,
              fps,
              maxSide,
              viewport,
              frames,
              atlasPages: pages,
              source,
              format: sheetFormat,
              pageEdges: sheetPageEdges,
              skin,
              subset,
              environment: environment?.steps,
              preroll: preroll ?? seamSamples.get(name)?.selectedPreroll,
              physicsMode,
              pinned,
            }),
          );
        } catch (err) {
          if (err instanceof SheetUsageError) throw new UsageError(err.message);
          throw err;
        }
      }
    }
    return { viewport, fitted, sampled, seamSamples, ...readings, sheetPacks };
  });
}
