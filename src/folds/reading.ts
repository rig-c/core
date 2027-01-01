/**
 * Which triangles of a posed mesh are turned over — the fold reading behind
 * `rigc render --folds` and `rigc inspect --show folds` (issue #1383).
 *
 * ⭐ **A reading, not a gate.** A mesh can fold — a triangle flipping over under
 * a bend — on a build that passes every assertion and every check, and until
 * this it was found by a person looking at the right frame. Whether a fold is
 * acceptable is the consumer's: a tassel that swings past 90° folds honestly.
 * So this names the triangles and the frames and decides nothing.
 *
 * ## What "folded" means here
 *
 * A triangle is folded at a frame when its orientation there — the sign of its
 * signed area in world space — is the opposite of its orientation at the setup
 * pose. The setup pose is the rest table's (`AttachmentRest.vertices`: the setup
 * pose's bones with no deform, the table `render --geometry` writes as `rest`),
 * so an attachment a slot only swaps to later has a reference too.
 *
 * A triangle that is already wrong at the setup pose is reported once as that
 * and never counted as folding, because "opposite to the setup pose" says
 * nothing about it:
 *
 * - **degenerate** — thinner than the posed numbers resolve (`DEGENERATE_SHARE`),
 *   in world space or in its UVs, so it has no orientation to keep;
 * - **inverted** — its texture is drawn mirrored against the rest of its mesh:
 *   the sign of world area × UV area is the opposite of the mesh's own sense,
 *   which is the sign of that product summed over its triangles, weighted by
 *   world area. Read through the UVs rather than the index order because the
 *   format does not fix a winding: a mesh whose triangles are listed in mixed
 *   orders is drawn correctly, and a winding test would call half of it folded.
 *
 * A triangle that is degenerate at a frame — collapsed to a line by the pose —
 * is not counted at that frame either: the sign of a zero area is the rounding's,
 * not the pose's.
 *
 * A mesh mirrored whole by a negative scale reads every triangle as folded: that
 * is what "opposite to the setup pose" is, and the count says which it was.
 *
 * ## Where and how big (issue #1386)
 *
 * Each folded frame also carries the world box of its folded triangles' posed
 * vertices and their summed setup-pose area, alone and as a share of the mesh's
 * — `foldExtent` says why the box is the frame's and the area the setup pose's.
 *
 * Pure: no clock, no randomness, no runtime. The posed vertices are handed in by
 * whichever poser drew the frames (rigc's core for a rigc build).
 */

import { foldExtent, foldedAt, setupArea, setupReading } from './geometry.ts';
import type { FoldFrame, FoldPlant, FoldRest, FoldedFrame, MeshFolds } from './types.ts';

/**
 * Every mesh's reading over one frame set: `rest` the rest table (regions are
 * skipped — a region is a quad and cannot fold), `frames` the frames as the
 * sampler returned them. A mesh any frame shows is read; one no frame shows is
 * not listed. Order is the rest table's, so one build reads in one order.
 */
export function foldsOf(rest: readonly FoldRest[], frames: readonly FoldFrame[], plant: FoldPlant = {}): MeshFolds[] {
  const shown = new Map<string, Set<string>>();
  for (const frame of frames) {
    for (const { slot, attachment } of frame.attachments) {
      let names = shown.get(slot);
      if (names === undefined) {
        names = new Set();
        shown.set(slot, names);
      }
      names.add(attachment);
    }
  }
  const out: MeshFolds[] = [];
  for (const r of rest) {
    if (r.kind !== 'mesh' || !shown.get(r.slot)?.has(r.attachment)) continue;
    let setup = setupReading(r, plant);
    const area = setupArea(r);
    const folded: FoldedFrame[] = [];
    const union = new Set<number>();
    for (const frame of frames) {
      const posed = frame.attachments.find((a) => a.slot === r.slot && a.attachment === r.attachment);
      if (posed === undefined) continue;
      const triangles = foldedAt(r, setup, posed.vertices, plant);
      if (plant.againstPreviousFrame) {
        const signs = Int8Array.from(setup.signs, (sign, t) => (triangles.includes(t) ? -sign : sign));
        setup = { ...setup, signs };
      }
      const extent = foldExtent(r, posed.vertices, triangles, area, plant);
      if (extent === null) continue;
      for (const t of triangles) union.add(t);
      folded.push({ index: frame.index, time: frame.time, triangles, ...extent });
    }
    let worst: FoldedFrame | null = null;
    for (const f of folded) if (worst === null || f.triangles.length > worst.triangles.length) worst = f;
    out.push({
      slot: r.slot,
      attachment: r.attachment,
      triangleCount: setup.signs.length,
      area,
      setup: setup.faults,
      frames: folded,
      worst,
      folded: [...union].sort((a, b) => a - b),
    });
  }
  return out;
}
