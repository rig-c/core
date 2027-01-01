import { DEGENERATE_SHARE, FOLDS_SPEC } from './constants.ts';
import type { FoldExtent, FoldsFile, MeshFolds } from './types.ts';

/** What `folds.json` states its numbers mean — the one wording the file and the docs share. */
export const FOLDS_READING: FoldsFile['reading'] = {
  folded:
    "a triangle whose world orientation (the sign of its signed area) at the frame is the opposite of its orientation at the setup pose — the rest table's vertices, the setup pose's bones with no deform. A triangle degenerate at the frame is not counted there",
  degenerate: `a triangle whose height over its longest edge is at most ${DEGENERATE_SHARE} of the largest coordinate magnitude its attachment holds at that pose, in world space or in its UVs — thinner than the posed numbers resolve`,
  inverted:
    "a triangle drawn mirrored against the rest of its mesh at the setup pose: the sign of world area x UV area is the opposite of the mesh's own sense (that product summed over its triangles, weighted by world area). Setup faults are listed once and never counted as folds",
  index: 'a triangle is named by its index i in the rest table: vertices triangles[3i], triangles[3i+1], triangles[3i+2]',
  box: "a frame's box is [minX, minY, maxX, maxY] in world units (y up) over every vertex of that frame's folded triangles as posed there, and nothing else",
  area:
    "a frame's area is its folded triangles' unsigned areas at the setup pose (the rest table), summed, in world units²; share is that over the mesh's area, every triangle's unsigned setup-pose area summed. The setup pose's, not the frame's: a folded triangle's posed area passes through 0 as it turns, so it says how far the turn has gone rather than how much art is turned over",
};

/** The file for one frame set. */
export function foldsFileOf(animation: string | null, fps: number, skin: string | undefined, meshes: MeshFolds[]): FoldsFile {
  return { spec: FOLDS_SPEC, animation, ...(skin === undefined ? {} : { skin }), fps, reading: FOLDS_READING, meshes };
}

/** The file's text: two-space JSON and a newline, so one build and one request are one byte sequence. */
export function foldsText(file: FoldsFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** Ascending indices as runs: `[3, 4, 5, 9]` → `3-5, 9`. */
export function indexRuns(indices: readonly number[]): string {
  const runs: string[] = [];
  for (let i = 0; i < indices.length; ) {
    let j = i;
    while (j + 1 < indices.length && indices[j + 1] === indices[j] + 1) j++;
    runs.push(j === i ? String(indices[i]) : `${indices[i]}-${indices[j]}`);
    i = j + 1;
  }
  return runs.join(', ');
}

/** `x` rounded to hundredths away from the box's inside, so the printed box holds every vertex the exact one does. */
const outward = (x: number, up: boolean): string => ((up ? Math.ceil(x * 100) : Math.floor(x * 100)) / 100).toFixed(2);

/**
 * Where and how big, as the fold line and the inspect note print it:
 * `in world box x [x0, x1] y [y0, y1] (w × h), setup-pose area A units² = S% of the mesh's`.
 * The box is rounded outward to hundredths; the file states it exactly.
 */
export function extentText(extent: FoldExtent): string {
  const [x0, y0, x1, y1] = extent.box;
  return (
    `in world box x [${outward(x0, false)}, ${outward(x1, true)}] y [${outward(y0, false)}, ${outward(y1, true)}] ` +
    `(${(x1 - x0).toFixed(2)} × ${(y1 - y0).toFixed(2)}), setup-pose area ${extent.area.toFixed(2)} units² = ${(100 * extent.share).toPrecision(3)}% of the mesh's`
  );
}

/**
 * The printed line for a mesh that folds, or `null` for one that never does.
 * It names the animation, the mesh and its slot, the frames, the worst frame's
 * count, its triangles, where they are and how big, and every triangle folded
 * on any frame.
 */
export function foldLine(animation: string | null, fps: number, mesh: MeshFolds): string | null {
  const worst = mesh.worst;
  if (worst === null) return null;
  const where = animation === null ? 'the setup pose' : JSON.stringify(animation);
  const frames = mesh.frames.map((f) => f.index);
  return (
    `${where}: mesh "${mesh.attachment}" (slot "${mesh.slot}") folds on ${frames.length} frame(s) [${indexRuns(frames)}] at ${fps} fps; ` +
    `worst frame ${worst.index} (t=${worst.time.toFixed(4)}s): ${worst.triangles.length} of ${mesh.triangleCount} triangle(s) [${worst.triangles.join(', ')}] ` +
    `${extentText(worst)}; ` +
    `${mesh.folded.length} triangle(s) fold on some frame [${mesh.folded.join(', ')}]`
  );
}

/** The printed line for a mesh with setup faults, or `null` for one with none — printed once per run, not per animation. */
export function setupFaultLine(mesh: Pick<MeshFolds, 'slot' | 'attachment' | 'setup'>): string | null {
  const { degenerate, inverted } = mesh.setup;
  if (degenerate.length === 0 && inverted.length === 0) return null;
  const parts = [
    ...(degenerate.length === 0 ? [] : [`${degenerate.length} degenerate [${degenerate.join(', ')}]`]),
    ...(inverted.length === 0 ? [] : [`${inverted.length} inverted against the rest of the mesh [${inverted.join(', ')}]`]),
  ];
  return `mesh "${mesh.attachment}" (slot "${mesh.slot}") at the setup pose: triangle(s) ${parts.join('; ')} — reported here once and never counted as folding`;
}
