import { type Plate } from '../../../tools/plate.ts';
import { coarseScan } from '../coarse.ts';
import { poseCoarseMinima, type Candidate } from '../objective.ts';
import { buildSamples, pyramid, type Level, type Samples } from '../pixels.ts';
import { COARSE_PART_SPAN, COARSE_PART_THICKNESS, COARSE_SAMPLES, type PoseCoarseGrid } from '../settings.ts';
import { type PosePart } from '../types.ts';

export function partSamples(
  part: Plate,
  anchorX: number,
  anchorY: number,
  scaleReference: number,
): (levelReduction: number, cap: number) => Samples {
  const partPyramid = pyramid(part, 6, 4);
  const samplesCache = new Map<string, Samples>();
  /**
   * The part's sample set for one search level.
   *
   * 🚨 The mip is chosen from the level and the MIDDLE of the scale window, never
   * from the scale being tried — and that is the whole reason scale is
   * identifiable at all. Sizing the sample set to each candidate scale looks
   * obviously right (sample the part as finely as the frame can resolve it) and
   * collapses the search: a small scale then gets a coarse, few-pixel mip whose
   * every sample is an average of a large patch, those samples land deep inside
   * the blob, and the residual goes to nothing. Measured on the fixture: a 22px
   * head found its optimum at scale 0.39 with residual 0.065, against 0.017 at
   * the true 1.15 — the search preferred a placement the objective itself scores
   * worse, because the two were not scored on the same pixels. One sample set per
   * level puts every candidate scale on the same material, and then a scale that
   * squeezes six samples into three frame pixels has to explain why they disagree.
   */
  return (levelReduction, cap) => {
    const wanted = Math.max(0, Math.round(Math.log2(Math.max(1e-6, levelReduction / scaleReference))));
    const mip = Math.min(partPyramid.length - 1, wanted);
    const key = `${mip}:${cap}`;
    const hit = samplesCache.get(key);
    if (hit) return hit;
    const built = buildSamples(partPyramid[mip], 2 ** mip, anchorX, anchorY, cap);
    samplesCache.set(key, built);
    return built;
  };
}

export interface CoarseSearch {
  coarseIndex: number;
  grid: NonNullable<PosePart['coarse']>;
  coarseSamples: Samples;
  candidates: Candidate[];
  supplementalSeeds: Candidate[];
}

export function searchCoarse(
  levels: Level[],
  span: number,
  thickness: number,
  scaleReference: number,
  scales: number[],
  searchRotations: number[],
  samplesFor: ReturnType<typeof partSamples>,
  coarseGrid: PoseCoarseGrid,
  coarsePolicy: 'legacy-only' | 'short-support',
): CoarseSearch {
  // ⭐ Which level the exhaustive pass runs at is a decision about the PART, not
  // only about the frame. The pyramid stops when the frame fits in
  // COARSE_LONG_SIDE; this then walks back UP it until the part still spans
  // COARSE_PART_SPAN pixels there, because a level that has reduced the part to
  // three pixels cannot say where the part is at any price — and until its short
  // side still spans COARSE_PART_THICKNESS, which is the same sentence about a
  // part that is long and thin.
  let coarseIndex = levels.length - 1;
  while (
    coarseIndex > 0 &&
    ((span * scaleReference) / levels[coarseIndex].reduction < COARSE_PART_SPAN ||
      (thickness * scaleReference) / levels[coarseIndex].reduction < COARSE_PART_THICKNESS)
  ) {
    coarseIndex--;
  }
  const coarse = levels[coarseIndex];
  const spanAtCoarse = (span * scaleReference) / coarse.reduction;
  const stride = Math.max(1, Math.round(spanAtCoarse * coarseGrid.strideFraction));
  const coarseSamples = samplesFor(coarse.reduction, COARSE_SAMPLES);
  const candidates: Candidate[] = [];
  const supplementalSeeds: Candidate[] = [];
  let grid = { reduction: coarse.reduction, cols: 0, rows: 0, stride };
  for (const scale of scales) {
    const field = coarseScan(coarse, coarseSamples, scale, searchRotations, stride);
    grid = { reduction: coarse.reduction, cols: field.cols, rows: field.rows, stride };
    const legacy = poseCoarseMinima(field, coarseGrid.suppressionCells, coarseGrid.minimaPerScale);
    candidates.push(...legacy);
    if (coarsePolicy === 'short-support') {
      // An isotropic half-LONG-span neighborhood can suppress another position
      // along a thin part. Its inscribed material disk supplies a rotation-free
      // bound, in level pixels, derived from the actual rung scale (issue #1649).
      const support = thickness * scale / (2 * coarse.reduction);
      const extra = poseCoarseMinima(field, coarseGrid.suppressionCells, coarseGrid.minimaPerScale, support, legacy);
      // Charge the independent budget AFTER excluding already represented
      // positions; charging it first spends its slots on seeds then discarded.
      supplementalSeeds.push(...extra);
    }
  }
  candidates.sort((a, b) => a.residual - b.residual);
  return { coarseIndex, grid, coarseSamples, candidates, supplementalSeeds };
}
