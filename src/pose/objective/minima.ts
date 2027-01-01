import { hypot2 } from '../../numeric.ts';
import type { CoarseField } from '../coarse.ts';
import { PoseError } from '../settings.ts';
import type { Candidate } from './candidate.ts';

/**
 * The distinct places a part could sit, best first.
 *
 * A cell survives when nothing within `radius` beats it — the two-arms case is
 * exactly two such cells — and the accepted list then keeps them apart so the
 * refinement budget is not spent twice on one hill.
 */
export function poseCoarseMinima(
  field: CoarseField,
  radius: number,
  keep: number,
  support = Infinity,
  covered: readonly Candidate[] = [],
  observation?: { accepted: number; covered: number; spacingChecks?: number },
): Candidate[] {
  if (!Number.isSafeInteger(radius) || radius < 0) {
    throw new PoseError(`pose coarse minima suppressionCells ${radius}: expected a non-negative safe integer`);
  }
  if (keep !== Infinity && (!Number.isSafeInteger(keep) || keep < 0)) {
    throw new PoseError(`pose coarse minima minimaPerScale ${keep}: expected a non-negative safe integer or Infinity`);
  }
  if (!(support >= 0)) {
    throw new PoseError(`pose coarse minima support ${support}: expected a non-negative radius in level pixels or Infinity`);
  }
  const { cols, rows, stride, scale } = field;
  if (!Number.isFinite(stride) || stride <= 0) {
    throw new PoseError(`pose coarse minima field stride ${stride}: expected finite positive level pixels`);
  }
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new PoseError(`pose coarse minima field scale ${scale}: expected finite positive frame pixels per part pixel`);
  }
  if (!Number.isSafeInteger(cols) || cols < 0 || !Number.isSafeInteger(rows) || rows < 0) {
    throw new PoseError(`pose coarse minima field ${cols}x${rows}: expected non-negative safe integer dimensions`);
  }
  const cells = field.cols * field.rows;
  if (field.residual.length !== cells || field.rotDeg.length !== cells) {
    throw new PoseError(
      `pose coarse minima field ${field.cols}x${field.rows}: expected ${cells} residuals and rotations, got ${field.residual.length} residuals and ${field.rotDeg.length} rotations`,
    );
  }
  const found: { candidate: Candidate; gx: number; gy: number }[] = [];
  for (let gy = 0; gy < field.rows; gy++) {
    for (let gx = 0; gx < field.cols; gx++) {
      const here = field.residual[gy * field.cols + gx];
      if (!Number.isFinite(here)) continue;
      let minimal = true;
      // Search only offsets that can land in the field, even for a very large radius.
      for (let dy = Math.max(-radius, -gy); dy <= Math.min(radius, field.rows - 1 - gy) && minimal; dy++) {
        for (let dx = Math.max(-radius, -gx); dx <= Math.min(radius, field.cols - 1 - gx); dx++) {
          const nx = gx + dx;
          const ny = gy + dy;
          if (hypot2(dx * field.stride, dy * field.stride) <= support && field.residual[ny * field.cols + nx] < here) {
            minimal = false;
            break;
          }
        }
      }
      if (!minimal) continue;
      const cell = gy * field.cols + gx;
      const rotDeg = field.rotDeg[cell];
      if (!Number.isFinite(rotDeg)) {
        throw new PoseError(`pose coarse minima field cell (${gx}, ${gy}) rotation ${rotDeg}: expected finite degrees for residual ${here}`);
      }
      found.push({ gx, gy, candidate: {
        cx: gx * field.stride + field.stride / 2,
        cy: gy * field.stride + field.stride / 2,
        rotDeg,
        scale: field.scale,
        residual: here,
      } });
    }
  }
  found.sort((a, b) => a.candidate.residual - b.candidate.residual);
  const spacing = Math.min(radius * field.stride, support);
  const gridRadius = spacing / field.stride;
  const bucketSpan = Math.max(1, Math.floor(gridRadius));
  const reach = Math.ceil(gridRadius / bucketSpan);
  const accepted = new Map<string, Candidate[]>();
  const novel: Candidate[] = [];
  for (const entry of found) {
    if (novel.length >= keep) break;
    const cand = entry.candidate;
    const bx = Math.floor(entry.gx / bucketSpan), by = Math.floor(entry.gy / bucketSpan);
    let overlaps = false;
    for (let y = by - reach; y <= by + reach && !overlaps; y++) {
      for (let x = bx - reach; x <= bx + reach && !overlaps; x++) {
        for (const a of accepted.get(`${x}:${y}`) ?? []) {
          if (observation !== undefined) observation.spacingChecks = (observation.spacingChecks ?? 0) + 1;
          if (hypot2(a.cx - cand.cx, a.cy - cand.cy) <= spacing) { overlaps = true; break; }
        }
      }
    }
    if (overlaps) continue;
    const key = `${bx}:${by}`, bucket = accepted.get(key) ?? [];
    bucket.push(cand);
    accepted.set(key, bucket);
    if (observation !== undefined) observation.accepted++;
    if (covered.some((b) => hypot2(cand.cx - b.cx, cand.cy - b.cy) <= support)) {
      if (observation !== undefined) observation.covered++;
    } else novel.push(cand);
  }
  return novel;
}
