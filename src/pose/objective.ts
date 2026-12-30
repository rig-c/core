import { Plate } from '../../tools/plate.ts';
import { hypot2 } from '../numeric.ts';
import { buildSamples, errNearest, levelOf, type Level, type Samples } from './pixels.ts';
import { DEG, type CoarseField } from './coarse.ts';
import { type PosePlacement } from './legibility.ts';
import { bilinear } from '../render_shared.ts';
import { UNEXPLAINED_TOLERANCE, POLISH_SAMPLES } from './settings.ts';
import { type PoseTraceStep } from './types.ts';

// The rasteriser's sampler rather than a second one written here: how a pixel is
// read between two pixel centres is exactly the kind of thing two
// implementations drift on.
//
// ⭐ `bilinear` — the PREMULTIPLIED tap — and the fourth channel is what makes
// that read oddly at first. `materialPlate` hands this file the frame's own RGB
// with alpha rewritten to mean "how much material is here", so the weighting is
// not a colour-space correction here: a texel with no material has no material
// COLOUR either — it carries the background's — so it must get a vote in the
// coverage and none in the colour. That is exactly what premultiplying by the
// fourth channel does, and interpolating the colours channel by channel is what
// mixed the ground into the material along every silhouette (issue #306, the
// same defect class as #292 in the instrument that prices placements).
//
// Both tap paths in this file are colour-against-colour, and neither reads a
// mask as if it were a colour:
//   • the search and `measure` sample the MATERIAL PLATE — mask fourth channel,
//     the frame's own RGB;
//   • `rotationSelfSimilarity` samples the PART plate itself, whose fourth
//     channel is the art's own straight alpha — the #292 case verbatim.
// `bilinear` computes its fourth channel with the unchanged `lerpTap`, so the
// coverage term `errBilinear` gates on is bit-identical to what the
// channel-independent tap returned; only the colour moves, and only where a tap
// straddles an edge. #301 deliberately left this call on the old arithmetic to
// hold the fitting numbers still while the from-zero run 2 was in flight; #306
// moved it, with the re-baseline of every figure that quoted a residual.
/**
 * Same, sampled between pixel centres — what the refinement stages measure with.
 *
 * ⭐ The two halves of the tap are read differently on purpose, and `bilinear`
 * is what supplies both: the colour is the material-weighted mean (a texel with
 * no material contributes no colour), while `fa` — the coverage this charges
 * `1 − m` for — is the plain interpolation of the fourth channel, unchanged.
 * Weighting a mask as if it were a colour is the mistake the import comment
 * warns about; weighting the colour BY the mask is the objective.
 */
export function errBilinear(level: Level, plate: Plate, x: number, y: number, pr: number, pg: number, pb: number): number {
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return 1;
  const [fr, fg, fb, fa] = bilinear(plate, x - 0.5, y - 0.5);
  const m = fa / 255;
  if (m <= 0) return 1;
  const d = (Math.abs(fr - pr) + Math.abs(fg - pg) + Math.abs(fb - pb)) / 765;
  return m * d + (1 - m);
}

/** A placement mid-search: the anchor's position at some level, plus the two other degrees of freedom. */
export interface Candidate {
  /** Anchor position in the level's own pixels. */
  cx: number;
  cy: number;
  rotDeg: number;
  /** Frame pixels per part pixel, at FULL resolution — level-independent. */
  scale: number;
  residual: number;
}

export function residualAt(level: Level, plate: Plate, s: Samples, cand: Candidate, smooth: boolean): number {
  if (s.count === 0) return 1;
  const k = cand.scale / level.reduction;
  const cos = Math.cos(cand.rotDeg * DEG) * k;
  const sin = Math.sin(cand.rotDeg * DEG) * k;
  let acc = 0;
  for (let i = 0; i < s.count; i++) {
    const fx = cand.cx + s.u[i] * cos - s.v[i] * sin;
    const fy = cand.cy + s.u[i] * sin + s.v[i] * cos;
    acc += s.w[i] * (smooth ? errBilinear(level, plate, fx, fy, s.r[i], s.g[i], s.b[i]) : errNearest(level, fx, fy, s.r[i], s.g[i], s.b[i]));
  }
  return acc / s.weight;
}

// ---------------------------------------------------------------------------
// the search
// ---------------------------------------------------------------------------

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
  const found: { candidate: Candidate; gx: number; gy: number }[] = [];
  for (let gy = 0; gy < field.rows; gy++) {
    for (let gx = 0; gx < field.cols; gx++) {
      const here = field.residual[gy * field.cols + gx];
      if (!Number.isFinite(here)) continue;
      let minimal = true;
      for (let dy = -radius; dy <= radius && minimal; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = gx + dx;
          const ny = gy + dy;
          if (nx < 0 || ny < 0 || nx >= field.cols || ny >= field.rows) continue;
          if (hypot2(dx * field.stride, dy * field.stride) <= support && field.residual[ny * field.cols + nx] < here) {
            minimal = false;
            break;
          }
        }
      }
      if (!minimal) continue;
      const cell = gy * field.cols + gx;
      found.push({ gx, gy, candidate: {
        cx: gx * field.stride + field.stride / 2,
        cy: gy * field.stride + field.stride / 2,
        rotDeg: field.rotDeg[cell],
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

/**
 * Pattern search on all four degrees of freedom: probe, move to the best
 * improvement, and halve the steps when none of them improves.
 *
 * Cheaper than a local grid by an order of magnitude and it is the same answer —
 * the objective is smooth at this range, and the coarse scan has already done the
 * part a local method cannot (finding the right hill).
 */
export function polish(
  level: Level,
  plate: Plate,
  s: Samples,
  start: Candidate,
  step: { translate: number; rotate: number; scale: number },
  floor: { translate: number; rotate: number; scale: number },
  smooth: boolean,
  /** The scale window the report declares. A polish that walked outside it would report a scale nobody searched. */
  bounds: { min: number; max: number },
  /**
   * The rotation window the report declares, held for exactly the reason above.
   *
   * ⚠️ This argument did not exist until issue #719, and the sentence over
   * `bounds` was the whole argument for it the entire time: a polish free to
   * walk outside the window reports an answer nobody searched, and the window is
   * a field a caller is entitled to read as a promise. `src/chainfit.ts` had
   * already written that argument out for its own hinge — *"for the same reason
   * `pose`'s polish clamps its scale"* — while this file, the one it was citing,
   * clamped one of its two windows. Measured on a rotation window of `-5,5`: the
   * ladder walked its two endpoints and the report came back with 28.1°, 121.3°
   * and −122.3°.
   *
   * A full turn contains every angle, so it is left unclamped and the rotation
   * may wrap — which is what the default window is, and why nothing about a
   * default run moves.
   */
  rotationBounds: { min: number; max: number; wraps: boolean },
  /** Scale factors tried from the point the steps converged on; a better one restarts the polish there. */
  escapes: readonly number[],
  /** An instrument's record of where the polish started and the moves it accepted; the search never reads it. */
  path?: { start: number; steps: PoseTraceStep[] },
): Candidate {
  const clamp = (v: number): number => Math.min(bounds.max, Math.max(bounds.min, v));
  const hold = (v: number): number =>
    rotationBounds.wraps ? v : Math.min(rotationBounds.max, Math.max(rotationBounds.min, v));
  let cur: Candidate = { ...start, residual: residualAt(level, plate, s, start, smooth) };
  if (path !== undefined) path.start = cur.residual;
  let dt = step.translate;
  let dr = step.rotate;
  let ds = step.scale;
  for (let guard = 0; guard < 200; guard++) {
    if (dt <= floor.translate && dr <= floor.rotate && ds <= floor.scale) {
      let jump = cur;
      for (const f of escapes) {
        const scale = clamp(cur.scale * f);
        if (scale === cur.scale) continue;
        const refit = polish(
          level,
          plate,
          s,
          { ...cur, scale },
          { translate: step.translate, rotate: 0, scale: 0 },
          { translate: floor.translate, rotate: 0, scale: 0 },
          smooth,
          bounds,
          rotationBounds,
          [],
        );
        if (refit.residual < jump.residual) jump = refit;
      }
      if (jump === cur) break;
      path?.steps.push({ residual: jump.residual, translate: dt, rotate: dr, scale: jump.scale / cur.scale - 1, clamped: false, escape: true });
      cur = jump;
      dt = step.translate;
      dr = step.rotate;
      ds = step.scale;
      continue;
    }
    const probes: Candidate[] = [];
    const push = (cand: Omit<Candidate, 'residual'>): void => {
      probes.push({ ...cand, residual: residualAt(level, plate, s, { ...cand, residual: 0 }, smooth) });
    };
    if (dt > floor.translate) {
      for (const [ox, oy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ]) {
        push({ cx: cur.cx + ox * dt, cy: cur.cy + oy * dt, rotDeg: cur.rotDeg, scale: cur.scale });
      }
    }
    if (dr > floor.rotate) {
      push({ cx: cur.cx, cy: cur.cy, rotDeg: hold(cur.rotDeg + dr), scale: cur.scale });
      push({ cx: cur.cx, cy: cur.cy, rotDeg: hold(cur.rotDeg - dr), scale: cur.scale });
    }
    if (ds > floor.scale) {
      push({ cx: cur.cx, cy: cur.cy, rotDeg: cur.rotDeg, scale: clamp(cur.scale * (1 + ds)) });
      push({ cx: cur.cx, cy: cur.cy, rotDeg: cur.rotDeg, scale: clamp(cur.scale * (1 - ds)) });
    }
    let best = cur;
    for (const p of probes) if (p.residual < best.residual) best = p;
    if (best === cur) {
      dt /= 2;
      dr /= 2;
      ds /= 2;
      continue;
    }
    if (path !== undefined) {
      const clamped =
        (best.scale !== cur.scale && best.scale !== cur.scale * (1 + ds) && best.scale !== cur.scale * (1 - ds)) ||
        (best.rotDeg !== cur.rotDeg && best.rotDeg !== cur.rotDeg + dr && best.rotDeg !== cur.rotDeg - dr);
      path.steps.push({ residual: best.residual, translate: dt, rotate: dr, scale: ds, clamped, escape: false });
    }
    cur = best;
  }
  return cur;
}

/** Candidates that walked to one optimum, collapsed to the best of them. Input must be sorted. */
export function dedupe(sorted: Candidate[], within: number, degrees: number, scaleRatio: number): Candidate[] {
  const out: Candidate[] = [];
  for (const cand of sorted) {
    const same = out.some(
      (o) =>
        hypot2(o.cx - cand.cx, o.cy - cand.cy) <= within &&
        Math.abs(normaliseDegrees(o.rotDeg - cand.rotDeg)) <= degrees &&
        Math.abs(Math.log(o.scale / cand.scale)) <= Math.log(scaleRatio),
    );
    if (!same) out.push(cand);
  }
  return out;
}

// ---------------------------------------------------------------------------
// measuring the answer
// ---------------------------------------------------------------------------

/** The reported numbers, taken at full resolution over EVERY part pixel rather than a sample of them. */
export function measure(
  level: Level,
  plate: Plate,
  part: Plate,
  anchorX: number,
  anchorY: number,
  cand: Candidate,
): Omit<PosePlacement, 'x' | 'y' | 'rotationDeg' | 'scale'> {
  const cos = Math.cos(cand.rotDeg * DEG) * cand.scale;
  const sin = Math.sin(cand.rotDeg * DEG) * cand.scale;
  let weight = 0;
  let acc = 0;
  let unexplained = 0;
  let off = 0;
  let onMaterial = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let y = 0; y < part.height; y++) {
    for (let x = 0; x < part.width; x++) {
      const i = (y * part.width + x) * 4;
      const a = part.data[i + 3];
      if (a === 0) continue;
      const w = a / 255;
      const u = x + 0.5 - anchorX;
      const v = y + 0.5 - anchorY;
      const fx = cand.cx + u * cos - v * sin;
      const fy = cand.cy + u * sin + v * cos;
      weight += w;
      if (fx < minX) minX = fx;
      if (fx > maxX) maxX = fx;
      if (fy < minY) minY = fy;
      if (fy > maxY) maxY = fy;
      const inside = fx >= 0 && fy >= 0 && fx < level.width && fy < level.height;
      if (!inside) off += w;
      const err = errBilinear(level, plate, fx, fy, part.data[i], part.data[i + 1], part.data[i + 2]);
      acc += w * err;
      if (err > UNEXPLAINED_TOLERANCE) unexplained += w;
      if (inside) {
        const ix = Math.min(level.width - 1, Math.floor(fx));
        const iy = Math.min(level.height - 1, Math.floor(fy));
        onMaterial += w * (level.data[(iy * level.width + ix) * 4 + 3] / 255);
      }
    }
  }
  if (weight === 0) {
    return { residual: 1, unexplained: 1, offCanvas: 1, footprint: 0, bbox: { x: 0, y: 0, width: 0, height: 0 } };
  }
  return {
    residual: acc / weight,
    unexplained: unexplained / weight,
    offCanvas: off / weight,
    // One part pixel covers `scale²` frame pixels, so this is the frame area the
    // placement actually accounts for — which is what separates two placements
    // whose per-pixel residuals are the same.
    footprint: onMaterial * cand.scale * cand.scale,
    bbox: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
  };
}

export function roundTo(n: number, places: number): number {
  const f = 10 ** places;
  const v = Math.round(n * f) / f;
  return v === 0 ? 0 : v;
}

/** Degrees into (-180, 180], the way an editor shows a rotation. */
export function normaliseDegrees(deg: number): number {
  let v = ((deg % 360) + 360) % 360;
  if (v > 180) v -= 360;
  return v;
}

/** A finished candidate, converted into the report's own frame of reference. */
export function toPlacement(part: Plate, anchorX: number, anchorY: number, cand: Candidate, stats: ReturnType<typeof measure>): PosePlacement {
  const cos = Math.cos(cand.rotDeg * DEG) * cand.scale;
  const sin = Math.sin(cand.rotDeg * DEG) * cand.scale;
  const ou = part.width / 2 - anchorX;
  const ov = part.height / 2 - anchorY;
  return {
    x: roundTo(cand.cx + ou * cos - ov * sin, 3),
    y: roundTo(cand.cy + ou * sin + ov * cos, 3),
    rotationDeg: roundTo(normaliseDegrees(cand.rotDeg), 3),
    scale: roundTo(cand.scale, 5),
    residual: roundTo(stats.residual, 5),
    unexplained: roundTo(stats.unexplained, 4),
    offCanvas: roundTo(stats.offCanvas, 4),
    footprint: roundTo(stats.footprint, 1),
    bbox: {
      x: roundTo(stats.bbox.x, 2),
      y: roundTo(stats.bbox.y, 2),
      width: roundTo(stats.bbox.width, 2),
      height: roundTo(stats.bbox.height, 2),
    },
  };
}

/**
 * Is this part self-similar under rotation — a ball rather than an arm?
 *
 * Measured with the same objective, against the part itself: rotate it about its
 * own material centre and ask how much of it still lands on itself, in the same
 * colours. A disc answers ~0 at every angle; anything with a corner or a pattern
 * does not.
 */
export function rotationSelfSimilarity(part: Plate, anchorX: number, anchorY: number): number {
  const level = levelOf(part, 1);
  const samples = buildSamples(part, 1, anchorX, anchorY, POLISH_SAMPLES);
  if (samples.count === 0) return 1;
  const at = (deg: number): number =>
    residualAt(level, part, samples, { cx: anchorX, cy: anchorY, rotDeg: deg, scale: 1, residual: 0 }, true);
  // ⚠️ Measured against the IDENTITY, not against zero. A part with a soft rim
  // scores above zero when laid over itself unrotated — every partly transparent
  // pixel pays the `1 − material` term against its own partial alpha — so an
  // absolute reading calls a perfectly round anti-aliased ball asymmetric. On the
  // fixture's 32px ball that baseline is most of a 0.033 absolute reading, which
  // sits the wrong side of a tolerance the shape plainly deserves to pass.
  //
  // 📏 Re-baselined for #306: the absolute reading was 0.034 under the
  // channel-independent tap and the BASELINE did not move at all (0.0198 both
  // ways). It could not: at zero rotation every sample lands on a texel centre,
  // where premultiplying and dividing back out is the identity. What premultiplying
  // took off is the rotated readings — worst relative 0.0143 -> 0.0129 — which is
  // the ball's own soft rim no longer being compared against black.
  const baseline = at(0);
  let worst = 0;
  for (let deg = 30; deg < 360; deg += 30) {
    const r = at(deg) - baseline;
    if (r > worst) worst = r;
  }
  return worst;
}
