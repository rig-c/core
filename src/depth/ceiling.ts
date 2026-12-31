import { checkMesh, DepthError, finiteNumber } from './inputs.ts';
import { foldPrecedes, r6, type FoldLimit } from './fold.ts';

/**
 * The relative floor under a triangle's setup area, below which no ceiling is
 * quoted for it.
 *
 * ⚠️ **Deliberately not `deformmeasure.ts`'s `DEFORM_AREA_EPSILON`, and the two
 * must not be merged.** That one is a *shape band* on a measured reversal,
 * combined with a float32 noise bound, and it decides whether a triangle the
 * artifact already holds has turned over. This one guards a DIVISION: the
 * ceiling below is `A0 / A_axis`, and a setup triangle with no area to speak of
 * gives an angle of nearly zero that says nothing about the sheet.
 *
 * 🔒 What keeps them from drifting is not a shared constant — the compiler
 * cannot import that file without linking the runtime — but a control:
 * `TC01` in `selftest.ts` requires the ceiling reported here to be the angle
 * `A39` actually fires at, on the triangle it actually names. A disagreement
 * between these two numbers is a red test, not a silent difference.
 */
const CEILING_AREA_FLOOR = 1e-6;

/**
 * Which index of an ascending list of `n` the nearest-rank `q` percentile is.
 *
 * The same rule `bench/studies/2026-09-05-noise` measured its distribution
 * tables with, so the figure the compiler prints and the figure that study
 * reports are one statistic. Round-half-up makes it deterministic for every
 * length, which `A18` requires. **Zero is a real answer and the caller has to
 * read it as one** — it means the percentile of this population is its own
 * minimum, which is a fact about the population and not a percentile.
 */
function nearestRankIndex(n: number, q: number): number {
  return Math.min(n - 1, Math.max(0, Math.round(q * (n - 1))));
}

/**
 * What a mesh's own geometry says about the turn it can take, per axis and per
 * direction. `null` where nothing in the mesh folds short of 90°.
 */
export interface TurnCeiling {
  yaw: { positive: FoldLimit | null; negative: FoldLimit | null };
  pitch: { positive: FoldLimit | null; negative: FoldLimit | null };
  /** Triangles with enough setup area to give an answer. */
  measured: number;
  /** Triangles already flat in setup, which no angle makes worse. */
  degenerate: number;
}

/**
 * The largest turn this mesh takes on this depth before a triangle reverses.
 *
 * ## The arithmetic, in full, because it is three lines
 *
 * A `yaw` moves each vertex to `x' = u·cos t − z·sin t` and leaves `y` alone, so
 * a triangle's doubled signed area is *linear in the two trig terms*:
 *
 *     2A(t) = cos t · [Δu_b·Δy_c − Δu_c·Δy_b] − sin t · [Δz_b·Δy_c − Δz_c·Δy_b]
 *           = 2A₀·cos t − 2A_yaw·sin t
 *
 * where `A_yaw` is the setup area with **z substituted for u**. It crosses zero
 * at `tan t = A₀ / A_yaw` — exactly, with no search and no iteration. A `pitch`
 * is the same statement with the substitution in the other slot.
 *
 * ⭐ **The sign of that ratio picks the direction.** A positive ratio folds at
 * `+atan(ratio)` and a negative one at `−atan|ratio|`, so every triangle folds
 * in exactly ONE direction and a part's two ceilings are generally different.
 * Reporting one number for both would be quoting the tighter of two answers as
 * if it were the only one — a face that turns 30° left and 18° right is the
 * ordinary case, not an anomaly.
 *
 * ## Why this is a report and not a refusal
 *
 * `A39` already refuses a key that folds, from the artifact, through the
 * runtime. This measures the same wall from the other side and *before* a key
 * is written, which is the whole of its value: the loop it replaces is "pick an
 * angle, build, read the refusal, guess again". Adding a second refusal here
 * would be the compiler inventing a policy out of a measurement.
 *
 * ## What the minimum alone cannot say (issue #412)
 *
 * The four angles are correct and, on a noisy sheet, useless on their own. A
 * clean 8-bit sheet read at 4,225 vertices reports 64.58°; move ONE texel of
 * 160,000 by 245 levels and the same sheet reports 6.08° — and `A39` refuses at
 * both, measured to 0°. So each `FoldLimit` also carries `p1`, the 1st
 * percentile of its own side's fold angles, and `depthStep`, what the sheet
 * changed across the triangle that goes first. A `p1/degrees` near 1 is a band
 * of the mesh reaching the limit together, which is a form; near 10 it is one
 * triangle, which is a texel. A `depthStep` of one level is `atan(255·h/zScale)`
 * and says nothing about the form at all.
 *
 * ## What a band cannot say either (issue #448)
 *
 * Both of those figures read *healthy* on an estimated depth sheet over cut-out
 * art, and they do not merely stay silent — they affirm it. `p1/degrees` comes
 * back at 1.02–2.17, which reads as a band; `depthStep` at 148–252 levels of
 * 255, which reads as plenty said. It **is** a band, because an outline is long,
 * and the sheet did say a great deal across that triangle — it said the whole
 * distance from the figure to the background in one step.
 *
 * So each `FoldLimit` also carries `stepShare`, the same step divided by the
 * range this mesh sampled. A form's halves per refinement while its angle
 * converges; a discontinuity's pins near 1 while the angle halves. Measured:
 * rigc's own gallery reads 0.112 and 0.468, a synthetic raised cosine 0.394
 * falling to 0.027 under refinement, the same cosine with one planted cliff a
 * flat 0.50, and estimated sheets 0.92–0.99.
 *
 * ⛔ All three are reports. Nothing here filters the sheet, and nothing here
 * moves a ceiling: a smoothed measurement would describe a surface the deform
 * key is not built from, and would part company with the gate that reads the
 * raw one.
 *
 * ## Which triangle, when two fold at the same angle (issue #949)
 *
 * The minimum is chosen on the six-decimal grid the angle is reported on, and
 * a tie there goes to the LOWEST triangle ordinal — the triangle `A39` names
 * first when a key turns just past the ceiling (`foldPrecedes`). Chosen on the
 * full doubles, it was the platform's libm that broke a tie: on
 * `gallery/look`, triangles 49 and 50 fold at exactly `26.935130523311` and a
 * one-ulp `Math.pow` perturbation (through the depth tone, into every `z`)
 * named 50 instead of 49, moving 5 leaves of the model document in one
 * direction and 10 in the other while no printed angle moved. With the rule,
 * a ±1 ulp perturbation of `atan`, `pow`, or sixteen libm functions at once
 * moves no leaf of any gallery row's document (`TB02` re-runs it in process).
 *
 * @param points Vertices in the BIND space the deform offsets are authored in.
 *   Areas are translation-invariant, so the origin does not matter; the scale
 *   and the axis directions do. A y flip alone leaves a `yaw` answer alone and
 *   SWAPS a `pitch`'s two directions, which is why the caller composes the
 *   emitter's own mapping rather than approximating it.
 * @param z One depth per vertex, in those same units.
 */
export function turnCeiling(
  points: ReadonlyArray<readonly [number, number]>,
  z: readonly number[],
  triangles: ReadonlyArray<number>,
  options?: { narrowing?: boolean | { yaw?: boolean; pitch?: boolean } },
): TurnCeiling {
  checkMesh(points, z, triangles);
  const narrowingOpt = options?.narrowing;
  const narrowingByAxis = {
    yaw: typeof narrowingOpt === 'object' ? narrowingOpt.yaw !== false : narrowingOpt !== false,
    pitch: typeof narrowingOpt === 'object' ? narrowingOpt.pitch !== false : narrowingOpt !== false,
  };
  const out: TurnCeiling = {
    yaw: { positive: null, negative: null },
    pitch: { positive: null, negative: null },
    measured: 0,
    degenerate: 0,
  };
  // The floor is relative, so it needs the mesh's own scale first.
  let largest = 0;
  const areas: number[] = [];
  for (let t = 0; t < triangles.length; t += 3) {
    const [ia, ib, ic] = [triangles[t], triangles[t + 1], triangles[t + 2]];
    const a = (points[ib][0] - points[ia][0]) * (points[ic][1] - points[ia][1])
      - (points[ic][0] - points[ia][0]) * (points[ib][1] - points[ia][1]);
    if (!Number.isFinite(a)) {
      throw new DepthError(`mesh triangle ${t / 3} setup area is ${a}; expected a finite area`);
    }
    areas.push(a);
    if (Math.abs(a) > largest) largest = Math.abs(a);
  }
  const floor = largest * CEILING_AREA_FLOOR;

  // The denominator `stepShare` is taken against: the depth range this mesh
  // sampled, which is `range` in the report read off the same array. Taken over
  // the WHOLE mesh rather than per triangle, because the question the figure
  // answers is how much of what the sheet said here one triangle said.
  let zLo = Infinity;
  let zHi = -Infinity;
  for (const d of z) {
    if (d < zLo) zLo = d;
    if (d > zHi) zHi = d;
  }
  const zSpan = zHi - zLo;
  if (z.length > 0) finiteNumber(zSpan, 'mesh depth span');

  // One list per axis and side, so the ceiling can say whether it is the floor
  // of a BAND or of a single triangle. Nothing here filters: every measurable
  // triangle goes in exactly once, in triangle order, and the sort below is
  // numeric — `A18` compares a second compile byte for byte.
  const angles = {
    yaw: { positive: [] as number[], negative: [] as number[] },
    pitch: { positive: [] as number[], negative: [] as number[] },
  };

  for (let t = 0, n = 0; t < triangles.length; t += 3, n++) {
    const [ia, ib, ic] = [triangles[t], triangles[t + 1], triangles[t + 2]];
    const a0 = areas[n];
    if (Math.abs(a0) <= floor) {
      out.degenerate++;
      continue;
    }
    out.measured++;
    const dyb = points[ib][1] - points[ia][1];
    const dyc = points[ic][1] - points[ia][1];
    const dxb = points[ib][0] - points[ia][0];
    const dxc = points[ic][0] - points[ia][0];
    const dzb = z[ib] - z[ia];
    const dzc = z[ic] - z[ia];
    const ids: [number, number, number] = [ia, ib, ic];
    // The sheet read through THIS triangle, in the units `z` came in. It is the
    // step, not the angle: a triangle whose three vertices sample one level
    // apart has nothing but the encoding to say, whatever angle that works out
    // to. Reported per fold below, and never used to change one.
    const depthStep = Math.max(Math.abs(dzb), Math.abs(dzc), Math.abs(dzc - dzb));
    // z in the driven axis's slot: x for a yaw, y for a pitch.
    for (const [axis, aAxis] of [
      ['yaw', dzb * dyc - dzc * dyb],
      ['pitch', dxb * dzc - dxc * dzb],
    ] as const) {
      // A zero here is a triangle the axis cannot fold at all: its area stays
      // `A₀·cos t` (or `A₀` when `narrowing` is false), which only reaches zero
      // at a right angle or never.
      if (aAxis === 0) continue;
      if (!Number.isFinite(aAxis)) {
        throw new DepthError(`mesh triangle ${n} ${axis} area is ${aAxis}; expected a finite area`);
      }
      const ratio = a0 / aAxis;
      const narrowing = narrowingByAxis[axis];
      // With `narrowing: false`, `2A(t) = 2A₀ − 2A_axis·sin t`, which crosses
      // zero at `sin t = A₀ / A_axis = ratio`. A ratio with `|ratio| >= 1` never
      // crosses zero short of 90° (`|sin t| < 1` on `(0, 90°)`), so it is
      // skipped for the same reason `aAxis === 0` is.
      if (!narrowing && Math.abs(ratio) >= 1) continue;
      const degrees = ((narrowing ? Math.atan(Math.abs(ratio)) : Math.asin(Math.abs(ratio))) * 180) / Math.PI;
      if (degrees === 0) {
        throw new DepthError(`mesh triangle ${n} ${axis} fold angle underflowed to 0; expected a positive angle`);
      }
      const side = ratio > 0 ? 'positive' : 'negative';
      angles[axis][side].push(degrees);
      const held = out[axis][side];
      // `count` and `p1` are filled once the whole population is in; a minimum
      // cannot know its own percentile while it is still being found.
      // On the reported grid, lowest ordinal first — `foldPrecedes`. The
      // walk is in ordinal order, so the ordinal clause never decides here; it is
      // stated so the rule does not depend on the walk.
      if (held === null || foldPrecedes({ degrees, triangle: n }, held)) {
        // `zSpan` cannot be zero here: `aAxis !== 0` needs two of this
        // triangle's vertices at different depths, and the span over the whole
        // mesh is at least that difference. A guard would be an unreachable
        // branch, and an unreachable branch is not a control.
        out[axis][side] = { degrees, triangle: n, ids, depthStep, stepShare: depthStep / zSpan, count: 0, p1: null };
      }
    }
  }

  for (const axis of ['yaw', 'pitch'] as const) {
    for (const side of ['positive', 'negative'] as const) {
      const held = out[axis][side];
      if (held === null) continue;
      const sorted = angles[axis][side].slice().sort((a, b) => a - b);
      const rank = nearestRankIndex(sorted.length, 0.01);
      held.count = sorted.length;
      held.p1 = rank === 0 ? null : r6(sorted[rank]);
      held.degrees = r6(held.degrees);
      held.depthStep = r6(held.depthStep);
      held.stepShare = r6(held.stepShare);
    }
  }
  return out;
}
