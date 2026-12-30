import { reportCase } from '../support/report.ts';
import type { PackerSuiteDependencies } from './packer/context.ts';
import { checkArrangement } from './packer/arrangement.ts';
import { checkImporter } from './packer/importer.ts';
import { checkRenderer } from './packer/renderer.ts';
import { checkRotation } from './packer/rotation.ts';
import { checkBounds } from './packer/bounds.ts';
import { checkScan } from './packer/scan.ts';
import { checkStageless } from './packer/stageless.ts';
import { checkFreeEdges } from './packer/free-edges.ts';
import { checkPolygon } from './packer/polygon.ts';
import { checkGallery } from './packer/gallery.ts';
import { checkCost } from './packer/cost.ts';
import { checkCandidates } from './packer/candidates.ts';
import { checkTracing } from './packer/tracing.ts';
import { checkPartition } from './packer/partition.ts';

// ---------------------------------------------------------------------------
// the atlas packer and the importer — issue #4
// ---------------------------------------------------------------------------
//
// ⭐ **What actually has to be true, and it is not what the flag's name suggests.**
// `--pack` moves bytes onto a shared page. The interesting claim is not that the
// arrangement happened, it is that NOTHING ELSE happened: the same specs must
// still compile to the same skeleton, and the picture must still be the picture.
// So the controls below are ordered by how much they would let through.
//
//   * `PK02` is the exact one and the strongest: every region lifted back off the
//     page equals the loose PNG byte for byte. A packer that resampled, scaled,
//     trimmed or turned anything fails here and cannot be argued with.
//   * `PK05` is the rendered one, and it is stated as a BOUND rather than as
//     byte-identity — measured, not conceded. `PK18` says which half of a pose
//     that bound is about, and it is not the half issue #266 assumed: a packed
//     **region**'s sampling coordinate comes back EXACTLY (the origin, the region
//     extent and the page edge are all integers and the page is a power of two),
//     while a **mesh**'s cannot, because `spine-core` holds mesh page UVs in a
//     `Float32Array` and `f32(u + regionUVs[i] x width)` has dropped the low bits
//     before rigc reads the array. That is why the two rigs that are not
//     byte-identical are the two with meshes. Measured across three fixtures and
//     every frame of every animation:
//     the worst channel difference is **exactly 1**, on 0 to 480 samples out of
//     7 to 21 million, and on the repository's own thirteen rigs eleven are
//     byte-identical over 1,101 frames. The two that are not are the two with
//     meshes, at 1 and 146 samples of 6 and 60 million, all off by one.
//   * `PK06` is why `PK05`'s bound is a gate and not a shrug. The same
//     measurement with the gutter removed reports 22,000 to 60,000 samples and a
//     worst difference of 59 to 77 — bleed is three orders of magnitude louder
//     than arithmetic, and every wrong-texel bug is bleed-shaped.
//
// 🔒 Byte-identity for a build with no new flags is `PK09`, which spells the
// emitted shape out literally rather than comparing against another run of the
// same code.

export function runPackerSuite({ OVERLAY, ARTICULATED, PACK_FIXTURES, inUnits, selftestUnitWork }: PackerSuiteDependencies): number {
  console.log('\n── atlas packer + importer (issue #4) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const context = { OVERLAY, ARTICULATED, PACK_FIXTURES, inUnits, selftestUnitWork, say };
  const arrangement = checkArrangement(context);
  checkImporter(context);
  const renderer = checkRenderer(context);
  const rotation = checkRotation(context, arrangement, renderer);
  const bounds = checkBounds(context, arrangement, renderer, rotation);
  checkScan(context, arrangement, renderer, rotation, bounds);
  checkStageless(context, renderer);
  const freeEdges = checkFreeEdges(context);
  const polygon = checkPolygon(context, freeEdges);
  checkGallery(context, renderer, bounds, polygon);
  const cost = checkCost(context, freeEdges, polygon);
  const candidates = checkCandidates(context, polygon, cost);
  checkTracing(context, polygon, candidates);
  checkPartition(context, freeEdges, polygon, cost);
  return bad;
}

export { anchorRowOf, type AnchorRow, type AnchorUnitSpec } from './packer/anchors.ts';
