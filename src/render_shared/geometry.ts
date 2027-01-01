import type { EnvironmentStep } from '../environment.ts';
import { firstNonFinite, type PosedVertices, type WorldTransform } from '../nonfinite.ts';
import type { FramesSidecar } from './manifest.ts';
import type { AttachmentPose, Viewport } from './pose.ts';
import { viewportOfSize } from './viewport.ts';
import type { AttachmentRest } from './poser.ts';

// ---------------------------------------------------------------------------
// the geometry export — `render --geometry` (issue #864)
// ---------------------------------------------------------------------------
//
// ⭐ A frame set is pixels, and two judgements a consumer that does not link
// spine-core wants to make are not about pixels: how far a mesh triangle is
// stretched over its rest shape, and whether a region holds still in its own
// bone's frame. Both need the numbers the pose was drawn FROM. So `render` writes
// them beside the pictures, off the very `Frame`s it drew — one call, one frame
// grid, one viewport — rather than a second command re-deriving any of the three.

/** The export's file name inside an animation's frame directory, and its format tag. */
export const GEOMETRY_FILE = 'geometry.json';
export const GEOMETRY_SPEC = 'rigc-geometry/1';
/** Stated in the file, so a reader cannot take the numbers for frame pixels. */
export const GEOMETRY_COORDINATES = 'spine world, y up, world units';

/** A geometry file's frame: `Frame` reduced to the numbers the export promises. */
export interface GeometryFrame {
  index: number;
  time: number;
  bones: GeometryBone[];
  attachments: AttachmentPose[];
}

/** One bone's world transform: `world = [a b; c d]·local + (worldX, worldY)`. */
export interface GeometryBone {
  name: string;
  a: number;
  b: number;
  c: number;
  d: number;
  worldX: number;
  worldY: number;
}

export interface GeometryFile {
  spec: string;
  coordinates: string;
  /** The animation, or `null` for a skeleton with none (its one frame is the setup pose). */
  animation: string | null;
  skin?: string;
  /** The schedule the physics answered (`render --environment`, issue #1416) — `frames.json`'s own `environment`; absent without it. */
  environment?: EnvironmentStep[];
  /** The whole loops walked before the loop these frames record (`render --preroll`, issue #1684) — `frames.json`'s own `preroll`; absent without it. */
  preroll?: number;
  fps: number;
  /** The box the PNG frames beside this file were drawn over — `frames.json`'s own `viewport`. */
  viewport: FramesSidecar['viewport'];
  /** Every bone in the skeleton's declaration order, and its parent's name. */
  bones: Array<{ name: string; parent: string | null }>;
  /**
   * Every slot in the skeleton's declaration order, and the bone it hangs from —
   * which is the bone whose frame "still in its own bone's frame" is read in.
   */
  slots: Array<{ name: string; bone: string }>;
  rest: AttachmentRest[];
  /** The setup pose, sampled the way `sampleSetupPose` samples it. */
  setup: Omit<GeometryFrame, 'index' | 'time'>;
  frames: GeometryFrame[];
  physicsMode?: 'off';
}

/**
 * A pose holding a number that is not finite — refused by the bone or the vertex
 * that holds it, and the value, rather than drawn, framed or written.
 *
 * Two callers throw it, with one sentence between them (`nonFiniteSentence`):
 * the geometry export, because `JSON.stringify` writes `NaN` and `Infinity` as
 * `null` and a consumer would read a hole in the geometry as a vertex at
 * nothing; and `framingViewport`, because a box over an infinite vertex is no
 * box at all (issue #873). Before that second caller the framing answered `null`
 * for it, which `render` prints as "posed no drawable attachment" — true of a
 * skeleton that draws nothing and false of this one, whose attachment is there
 * and posed to a number no picture can hold.
 */
export class GeometryError extends Error {}

/** `frames.json`'s viewport block for `v` — the one spelling both files use. */
export function sidecarViewport(v: Viewport): FramesSidecar['viewport'] {
  return {
    x: v.minX,
    y: v.minY,
    width: v.maxX - v.minX,
    height: v.maxY - v.minY,
    scale: v.scale,
    pixelWidth: v.width,
    pixelHeight: v.height,
  };
}

/**
 * How a sampled frame is named in that sentence: the animation, the frame's
 * index at the rate it was sampled and its time — or the bare index for the one
 * frame of a skeleton with no animation, whose setup pose is checked first.
 */
export function frameWhere(animation: string | null, index: number, time: number, fps: number): string {
  if (animation === null) return `frame ${index}`;
  return `animation ${JSON.stringify(animation)} frame ${index} at ${fps} fps (t=${time.toFixed(4)}s)`;
}

/** One sampled frame's numbers, under the name the sentence gives it. */
export interface NamedPose {
  where: string;
  attachments: readonly PosedVertices[];
  bones: readonly WorldTransform[];
}

/**
 * ⭐ **The one derivation of the non-finite sentence** (issue #873): the setup
 * pose, then every frame in order, then the rest table. The export and the
 * framing both reach it, so `render` and `render --geometry` refuse one planted
 * overflow in the same words.
 *
 * The setup pose first because a setup bone that overflowed is named there as
 * the BONE, and the rest table — the setup's bones with no deform — would name
 * the same fault one step on, as a vertex. Rest is still checked, last: it holds
 * attachments the setup pose does not show.
 */
export function nonFiniteSentence(
  setup: Pick<NamedPose, 'attachments' | 'bones'>,
  frames: readonly NamedPose[],
  rest: readonly PosedVertices[],
): string | null {
  const first = firstNonFinite('the setup pose', setup.attachments, setup.bones);
  if (first !== null) return first;
  for (const frame of frames) {
    const found = firstNonFinite(frame.where, frame.attachments, frame.bones);
    if (found !== null) return found;
  }
  return firstNonFinite('the rest table', rest, []);
}

export function checkVertexPairs(where: string, entries: readonly PosedVertices[]): void {
  for (const entry of entries) {
    if (entry.vertices.length % 2) {
      throw new GeometryError(`${where}: slot "${entry.slot}" attachment "${entry.attachment}" has ${entry.vertices.length} coordinates, expected x,y pairs`);
    }
  }
}

function checkAttachmentColors(where: string, attachments: readonly AttachmentPose[]): void {
  for (const { slot, attachment, color } of attachments) {
    if (!Array.isArray(color) || color.length !== 4) {
      const found = Array.isArray(color) ? `${color.length} color channels` : `color ${String(color)}`;
      throw new GeometryError(`${where}: slot ${JSON.stringify(slot)} attachment ${JSON.stringify(attachment)} has ${found}, expected four RGBA channels`);
    }
    for (let i = 0; i < color.length; i++) {
      if (!Number.isFinite(color[i])) {
        throw new GeometryError(`${where}: slot ${JSON.stringify(slot)} attachment ${JSON.stringify(attachment)} color[${i}] is ${color[i]}, expected a finite RGBA channel`);
      }
    }
  }
}

/** Refuse an invalid frame header, pose coordinate or attachment color before writing geometry. */
export function refuseNonFinite(file: GeometryFile): void {
  if (!Number.isFinite(file.fps) || file.fps <= 0 || !Number.isFinite(1 / file.fps)) {
    throw new GeometryError(`geometry fps is ${file.fps}, expected a finite positive rate with a finite frame interval`);
  }
  const v = file.viewport;
  try {
    viewportOfSize(v.x, v.y, v.width, v.height, v.scale, v.pixelWidth, v.pixelHeight);
  } catch (error) {
    throw new GeometryError((error as Error).message);
  }
  for (const [i, frame] of file.frames.entries()) {
    if (!frame) throw new GeometryError(`geometry frames[${i}] is ${frame}, expected a sampled frame`);
    if (!Number.isSafeInteger(frame.index) || frame.index < 0) throw new GeometryError(`geometry frames[${i}].index is ${frame.index}, expected a non-negative safe integer`);
    if (!Number.isFinite(frame.time)) throw new GeometryError(`geometry frame ${frame.index} time is ${frame.time}, expected finite seconds`);
  }
  const frames = file.frames.map((frame) => ({ ...frame, where: frameWhere(file.animation, frame.index, frame.time, file.fps) }));
  const sentence = nonFiniteSentence(file.setup, frames, file.rest);
  if (sentence !== null) throw new GeometryError(sentence);
  checkVertexPairs('the setup pose', file.setup.attachments);
  for (const frame of file.frames) checkVertexPairs(`frame ${frame.index}`, frame.attachments);
  checkVertexPairs('the rest table', file.rest);
  checkAttachmentColors('the setup pose', file.setup.attachments);
  for (const frame of frames) checkAttachmentColors(frame.where, frame.attachments);
}

/**
 * The file's text: a JSON object whose header fields sit one per line and whose
 * `rest` entries and `frames` sit one per line each, so a diff of two exports
 * names the frame that moved.
 *
 * Numbers are `JSON.stringify`'s, which is how every JSON this tree writes prints
 * them — the shortest decimal that reads back as the same double, fixed by the
 * language rather than a locale — so a vertex in the file IS the runtime's
 * vertex, not a rounding of it.
 */
export function geometryText(file: GeometryFile): string {
  // A caller can supply a file directly or edit it after geometryFileOf.
  refuseNonFinite(file);
  const lines: string[] = [];
  const entries = Object.entries(file);
  entries.forEach(([key, value], i) => {
    const comma = i + 1 < entries.length ? ',' : '';
    if ((key === 'rest' || key === 'frames') && Array.isArray(value)) {
      if (value.length === 0) {
        lines.push(`  ${JSON.stringify(key)}: []${comma}`);
        return;
      }
      lines.push(`  ${JSON.stringify(key)}: [`);
      value.forEach((item, j) => lines.push(`    ${JSON.stringify(item)}${j + 1 < value.length ? ',' : ''}`));
      lines.push(`  ]${comma}`);
      return;
    }
    lines.push(`  ${JSON.stringify(key)}: ${JSON.stringify(value)}${comma}`);
  });
  return `{\n${lines.join('\n')}\n}\n`;
}
