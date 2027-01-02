/**
 * Trace summarization and truth-residual scoring for `tools/pose_floor.ts`.
 */
import { hypot2 } from '../../src/numeric.ts';
import { errBilinear, levelOf, materialPlate, normaliseDegrees, readBackground, type PoseTrace } from '../../src/pose.ts';
import type { Plate } from '../plate.ts';
import type { FloorCoarseSeed, FloorLevel, FloorPolish } from './types.ts';

/** `FloorTrial.search` and `.polish`, read off the trace `pose` kept for one part. */
export function searchColumns(
  log: PoseTrace,
  truth: { x: number; y: number },
): { search: FloorLevel[]; polish: FloorPolish | null; coarseSeed: FloorCoarseSeed | null } {
  const off = (c: { x: number; y: number }): number => hypot2(c.x - truth.x, c.y - truth.y);
  const nearest = (cs: { x: number; y: number }[]): number => {
    let bestIndex = 0;
    let bestDist = off(cs[0]);
    for (let i = 1; i < cs.length; i++) {
      const d = off(cs[i]);
      if (Number.isFinite(d) && (!Number.isFinite(bestDist) || d < bestDist)) {
        bestIndex = i;
        bestDist = d;
      }
    }
    return bestIndex;
  };
  const round = (n: number): number => Math.round(n * 1e5) / 1e5;
  const search = log.levels.map((level, i): FloorLevel => {
    const rank = level.out.length === 0 ? -1 : nearest(level.out);
    const seed = level.seeds.length === 0 ? -1 : nearest(level.seeds);
    const next = log.levels[i + 1];
    return {
      level: level.level,
      reduction: level.reduction,
      rank,
      distance: rank < 0 ? -1 : round(off(level.out[rank])),
      carried: next === undefined || rank < next.keep,
      truth: round(level.probeResidual ?? -1),
      best: level.out.length === 0 ? -1 : round(level.out[0].residual),
      rotation: rank < 0 ? null : round(normaliseDegrees(level.out[rank].rotationDeg)),
      seedDistance: seed < 0 ? null : round(off(level.seeds[seed])),
      seedRotation: seed < 0 ? null : round(normaliseDegrees(level.seeds[seed].rotationDeg)),
    };
  });
  const coarse = log.levels[0];
  let coarseSeed: FloorCoarseSeed | null = null;
  if (coarse !== undefined && coarse.coarseRotations !== null && coarse.seeds.length > 0) {
    const at = nearest(coarse.seeds);
    const row = coarse.coarseRotations.residuals[at];
    if (Array.isArray(row) && row.length > 0) {
      const zero = coarse.coarseRotations.ladder.findIndex((r) => Math.abs(normaliseDegrees(r)) < 1e-9);
      const kept = Math.min(...row);
      const atTruth = zero < 0 || zero >= row.length ? null : row[zero];
      const upright = search.findIndex((l) => l.rotation !== null && Math.abs(l.rotation) < 15);
      coarseSeed = {
        distance: round(off(coarse.seeds[at])),
        rotation: round(normaliseDegrees(coarse.seeds[at].rotationDeg)),
        kept: round(kept),
        atTruth: atTruth === null ? null : round(atTruth),
        gap: atTruth === null ? null : round(atTruth - kept),
        level: coarse.level,
        correctedAt: upright < 0 ? -1 : search[upright].level,
      };
    }
  }
  const last = log.levels[log.levels.length - 1];
  if (last === undefined || last.seeds.length === 0) return { search, polish: null, coarseSeed };
  const seed = nearest(last.seeds);
  const path = last.paths[seed];
  const polished = last.polished[seed];
  if (path === undefined || polished === undefined) return { search, polish: null, coarseSeed };
  return {
    search,
    coarseSeed,
    polish: {
      steps: path.length,
      escapes: path.filter((step) => step.escape).length,
      clamped: path.some((step) => step.clamped),
      end: round(polished.residual),
      truth: round(last.probeResidual ?? -1),
    },
  };
}

/**
 * `pose`'s objective at the truth placement: every part pixel at its own offset
 * in the frame, scale 1, rotation 0, scored on the frame's material plate with
 * `pose`'s own tap — the same arithmetic its `measure` step reports a residual
 * with, so the two are comparable to the last decimal that matters here.
 */
export function residualAtTruth(frame: Plate, part: Plate, box: { x: number; y: number }): number {
  const material = materialPlate(frame, readBackground(frame)).plate;
  const level = levelOf(material, 1);
  let weight = 0;
  let acc = 0;
  for (let y = 0; y < part.height; y++) {
    for (let x = 0; x < part.width; x++) {
      const i = (y * part.width + x) * 4;
      const a = part.data[i + 3];
      if (a === 0) continue;
      const w = a / 255;
      weight += w;
      acc += w * errBilinear(level, material, box.x + x + 0.5, box.y + y + 0.5, part.data[i], part.data[i + 1], part.data[i + 2]);
    }
  }
  const residual = weight === 0 ? 1 : acc / weight;
  if (!Number.isFinite(residual)) throw new Error(`pose_floor: non-finite truth residual ${residual}`);
  return residual;
}
