import {
  type GeometryFile,
  type GeometryBone,
  type Viewport,
  framingViewport,
  sampleAnimation,
  geometryText,
  geometryFileOf,
} from '../../../src/render.ts';
import { type SkeletonData } from '@esotericsoftware/spine-core';

/**
 * The per-triangle stretch a geometry file was designed for, computed off the
 * parsed file alone: for every mesh in `rest`, each triangle's largest
 * `posed edge / rest edge` over the frames that show it, and the worst one.
 *
 * ⭐ Written here the way a consumer that does not link spine-core would write it
 * — from `docs/AUTHORING.md` §8.5, reading nothing but the file — because that
 * is the claim `render --geometry` makes: the file is enough.
 */
export function geometryStretch(file: GeometryFile): {
  ratio: number;
  slot: string;
  attachment: string;
  triangle: number;
  ids: number[];
  frame: number;
  triangles: number;
} {
  let worst = { ratio: -Infinity, slot: '', attachment: '', triangle: -1, ids: [] as number[], frame: -1, triangles: 0 };
  let triangles = 0;
  for (const rest of file.rest) {
    if (rest.kind !== 'mesh') continue;
    triangles += rest.triangles.length / 3;
    for (const frame of file.frames) {
      const posed = frame.attachments.find((a) => a.slot === rest.slot && a.attachment === rest.attachment);
      if (posed === undefined) continue;
      for (let t = 0; t * 3 < rest.triangles.length; t++) {
        const ids = rest.triangles.slice(t * 3, t * 3 + 3);
        let ratio = 0;
        for (const [i, j] of [[0, 1], [1, 2], [2, 0]] as const) {
          const length = (v: number[]): number =>
            Math.hypot(v[ids[j] * 2] - v[ids[i] * 2], v[ids[j] * 2 + 1] - v[ids[i] * 2 + 1]);
          const before = length(rest.vertices);
          if (before > 0) ratio = Math.max(ratio, length(posed.vertices) / before);
        }
        if (ratio > worst.ratio) worst = { ...worst, ratio, slot: rest.slot, attachment: rest.attachment, triangle: t, ids, frame: frame.index };
      }
    }
  }
  return { ...worst, triangles };
}

/** `vertices` carried into `bone`'s own frame: `[a b; c d]⁻¹ · (p − (worldX, worldY))` per vertex. */
export function intoBoneFrame(bone: GeometryBone, vertices: number[]): number[] {
  const det = bone.a * bone.d - bone.b * bone.c;
  const out: number[] = [];
  for (let i = 0; i + 1 < vertices.length; i += 2) {
    const dx = vertices[i] - bone.worldX;
    const dy = vertices[i + 1] - bone.worldY;
    out.push((bone.d * dx - bone.b * dy) / det, (-bone.c * dx + bone.a * dy) / det);
  }
  return out;
}

/** The largest coordinate difference between two equal-length arrays, or Infinity when their lengths differ. */
export function worstDifference(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) return Infinity;
  let worst = 0;
  for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
  return worst;
}

/** The largest magnitude in an array — what a float32 rounding bound is scaled by. */
export function largestMagnitude(values: ArrayLike<number>): number {
  let most = 0;
  for (let i = 0; i < values.length; i++) most = Math.max(most, Math.abs(values[i]));
  return most;
}

/** A skeleton's geometry file for one animation, exactly as `render --geometry` would print it, read back. */
export function geometryOf(data: SkeletonData, animation: string, fps: number, fixed?: Viewport): GeometryFile {
  const viewport = fixed ?? framingViewport(data, 256);
  if (viewport === null) throw new Error('the probe posed nothing to frame');
  const frames = sampleAnimation(data, animation, fps, { bones: true, geometry: true });
  return JSON.parse(geometryText(geometryFileOf(data, animation, fps, frames, viewport, undefined))) as GeometryFile;
}
