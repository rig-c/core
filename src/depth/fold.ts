import { DepthError, finiteNumber, validateZScale } from './inputs.ts';

/**
 * A measured figure of the fold report on the tree's six-decimal grid — the
 * rule `src/mesh.ts`'s `r6` states for the generator's measured figures, and
 * never "-0".
 *
 * ⭐ **Why the report is rounded at all (issue #942).** Every other number the
 * model document spells is on the float32 grid the Spine file is written on,
 * or on this one; these four were the only full doubles, and the one place a
 * platform's libm reached the document. `gallery/look`'s document differed
 * between macOS and the Linux runner by exactly two leaves,
 * `/meshes/0/depth/ceiling/pitch/negative/{degrees,p1}`, `26.935130523311`
 * against `26.935130523311003`: macOS's `Math.atan` returned 0.512 ulp below
 * the exact arctangent and Linux the correctly rounded double above it.
 * Measured on that rig, the nearest six-decimal boundary is at least 2.33e-8°
 * from any of its ceiling angles against a one-ulp step of about 3.6e-15°, so
 * a one-ulp difference no longer reaches a byte. What a grid cannot absorb is
 * stated rather than hidden: a value within one ulp of a rounding boundary
 * still moves. Which triangle is the minimum no longer rides on the last ulp
 * (issue #949): the choice is made on this grid too, by `foldPrecedes`.
 *
 * 🔒 Applied to the figures after the minimum is chosen and the percentile
 * ranked; `TC01` still requires the named triangle, at ±0.01°, to be one `A39`
 * fires on, and `TB03` that it is the FIRST one A39 names. A share or
 * a step is a positive number and r6 only returns 0 for one under 5e-7; `TC07`
 * reads every share it builds as `> 0`.
 */
export function r6(n: number): number {
  // At magnitudes that overflow the scaling product, the spacing of
  // adjacent doubles already exceeds the grid. Keep the finite input.
  const scaled = n * 1e6;
  const v = Number.isFinite(scaled) ? Math.round(scaled) / 1e6 : n;
  return v === 0 ? 0 : v;
}

type Fold = { readonly degrees: number; readonly triangle: number };

function checkFold(fold: Fold, label: string): void {
  if (!Number.isFinite(fold.degrees) || fold.degrees < 0 || fold.degrees > 90) {
    throw new DepthError(`fold ${label} degrees is ${fold.degrees}; expected a finite angle in [0, 90]`);
  }
  if (!Number.isSafeInteger(fold.triangle) || fold.triangle < 0) {
    throw new DepthError(`fold ${label} triangle is ${fold.triangle}; expected a nonnegative integer ordinal`);
  }
}

/**
 * Whether fold `a` is the tighter of two on one axis and side: its angle is
 * smaller ON THE SIX-DECIMAL GRID THE REPORT SPELLS IT ON, or equal there and
 * `a` is the lower triangle ordinal. `degrees` are the full doubles; the grid
 * is applied here, so a caller cannot compare the doubles by accident.
 *
 * ⭐ Why the grid and not the doubles (issue #949). A minimum chosen on full
 * doubles is chosen by the platform's libm whenever two triangles fold within
 * a few ulps of each other, and a fold names its triangle with that
 * triangle's own `ids`, `depthStep` and `stepShare`, so the document moves by
 * whole fields while the angle it prints does not. Measured on
 * `gallery/look`, with every libm-backed `Math` result moved one ulp through a
 * `--preload`: mesh 0's `pitch.negative` minimum is triangles 49 and 50, both
 * at exactly `26.935130523311` unperturbed (the doubles are EQUAL, and the
 * first-found rule named 49); `Math.pow` +1 ulp made 50 the smaller by one ulp
 * (`26.935130523310995`) and −1 ulp made 49 the larger (`26.935130523311003`),
 * and the document named 50, `ids` `[60,…,80]`, `depthStep` 90.533309 for
 * 95.668608. `pow` −1 ulp also swapped `yaw.positive`'s triangles 174 and 215
 * (`19.316350434748518`, both; 7.1e-15° apart once perturbed). 5 and 10 leaves
 * moved; with this rule, 0 under `atan`, `pow` or all sixteen functions
 * together, either direction, on all seven gallery rows.
 *
 * ⭐ Why the LOWEST ordinal, and not some other tie-break: it is the order
 * `A39` names triangles in. The gate lists the triangles a key reverses by
 * ascending ordinal (`deformmeasure.ts`, `reversed`), so turned just past a
 * tied ceiling every tied triangle reverses and the first one the refusal
 * names is the lowest — the one this reports. `TB03` holds the two to it on a
 * planted tie; `TB01` holds the choice unmoved by which of two tied triangles
 * carries the larger double.
 *
 * ⚠️ What a grid cannot absorb, stated rather than hidden: two angles one ulp
 * apart that straddle a six-decimal rounding boundary are two different
 * reported values, and a one-ulp change can still pick the other one. That is
 * the value moving, not the choice, and it is the residual `r6` already names.
 */
export function foldPrecedes(
  a: { readonly degrees: number; readonly triangle: number },
  b: { readonly degrees: number; readonly triangle: number },
): boolean {
  checkFold(a, 'a');
  checkFold(b, 'b');
  // Reported limits can round to either endpoint of the grid.
  const ra = r6(a.degrees);
  const rb = r6(b.degrees);
  return ra < rb || (ra === rb && a.triangle < b.triangle);
}

/**
 * Where one triangle turns inside out, which triangle that is — and, beside it,
 * what the REST of this axis and side's triangles do.
 *
 * Everything down to `stepShare` is about one triangle. `count` and `p1` are
 * about the population it is the minimum of, and they are here because the
 * minimum alone cannot answer the question an author actually has: `degrees` is
 * the same number whether a whole band of the mesh reaches the limit together
 * or one triangle does, and those are a form and a bad texel respectively
 * ([#412](https://github.com/rig-c/core/issues/412),
 * `bench/studies/2026-09-05-noise` §6).
 *
 * ⚠️ And a band is not sufficient evidence of a form either, which is what
 * `stepShare` is here for: an OUTLINE is a band, so a mesh whose ceiling is set
 * by the occlusion edge of a cut-out reads `p1/degrees` near 1 and a `depthStep`
 * of most of the sheet's range — both of the older figures reading *healthy* on
 * the same measurement ([#448](https://github.com/rig-c/core/issues/448)).
 *
 * ⛔ Neither figure changes `degrees`, and neither is a threshold. rigc does not
 * have the authority to guess its input away, so nothing here filters,
 * smooths or rejects a sample — the ceiling stays the raw sheet read through
 * the mesh, which is the only thing `A39` will agree with. What to read off the
 * two numbers is stated in `docs/AUTHORING.md` §3.4, not decided here.
 *
 * 🔸 `degrees`, `depthStep`, `stepShare` and `p1` are reported on the
 * six-decimal grid (`r6` above, issue #942), and the choice among triangles is
 * made on that grid with the lowest ordinal winning a tie (`foldPrecedes`,
 * issue #949).
 */
export interface FoldLimit {
  /** Degrees from setup, in (0, 90). */
  degrees: number;
  /** Which triangle: its ordinal in the triangle list, not an index into it. */
  triangle: number;
  /** Its three vertex indices, so a message can name them. */
  ids: [number, number, number];
  /**
   * The largest depth difference between two of THIS triangle's vertices, in
   * the units `z` was supplied in.
   *
   * A reading of the sheet and not a restatement of the angle: pass it through
   * `depthStepLevels` and it is the step in encoding levels, which is what says
   * whether the sheet had anything to say across this triangle at all. One
   * level is the smallest step an 8-bit sheet can carry, and at one level the
   * ceiling is exactly `atan(255·h / zScale)` — arithmetic about the encoding
   * with no form left in it (`bench/studies/2026-09-05-noise` §3).
   */
  depthStep: number;
  /**
   * `depthStep` over the depth range this mesh actually sampled — what fraction
   * of everything the sheet said across the whole part it said across the one
   * triangle that folds first.
   *
   * ⭐ The figure that tells a form from a cliff, and it is the one reading the
   * other two cannot give ([#448](https://github.com/rig-c/core/issues/448)).
   * A form has a slope, so refining the lattice halves the step and halves this
   * with it while the angle converges. A **discontinuity has no slope**: the
   * step stays the whole range however fine the lattice gets, this figure pins
   * near 1, and the ceiling halves with every doubling instead of converging —
   * `tan t ∝ h`, an angle that describes nothing at any density.
   *
   * ⚠️ **The ceiling is not wrong when this reads high; the input is not a
   * surface.** Measured on estimated sheets: reported 1.936°, and the runtime
   * admits +1° and reverses 8 triangles at +2°. The rig genuinely folds at two
   * degrees. What a `depthStep` near the whole range means is an occlusion
   * boundary — figure against background, or one part of a figure over
   * another — and a 2.5D turn does not model occlusion at all, so **no angle is
   * the right one to quote for it**. The fix is upstream of the ceiling: mesh
   * only what is continuous, or state a sheet that was authored rather than
   * estimated.
   *
   * 🔒 In (0, 1] by construction, never a division by zero. `depthStep` is a
   * difference between two of this mesh's own `z` values, so the span over all
   * of them is at least as large; and a fold only exists where the axis area
   * with `z` substituted in is non-zero, which needs two vertices of the
   * triangle at different depths — so a mesh with no span reports no fold and
   * never reaches the divide.
   *
   * ⛔ A report and never a threshold. rigc does not decide that an author's
   * sheet is the wrong kind of thing; nothing here filters, and nothing here
   * moves a ceiling. What to read off the number is stated in
   * `docs/AUTHORING.md` §3.4.
   */
  stepShare: number;
  /** How many triangles fold on this axis and side — the population below. */
  count: number;
  /**
   * The 1st percentile of those triangles' fold angles in degrees, or `null`
   * where the population is too small to have one.
   *
   * Nearest-rank on the ascending angles, the same definition the noise study
   * measured its distribution tables with: index `round(0.01·(count−1))`. That
   * index is **zero for every `count` below 51**, so on a small mesh the first
   * percentile is arithmetically the minimum and a ratio of exactly 1.000 would
   * be printed for a sheet with one bad texel in it as readily as for a form.
   *
   * ⭐ `null` rather than that number, for the reason `A21` needed a third
   * `meshKinds` state: a default is how "nothing to measure" quietly becomes a
   * measurement of the wrong thing. `count` is reported beside it so a reader
   * can see how thin a population a printed percentile came from — at 51 it is
   * the second-smallest angle, and a limit two triangles share is not yet a
   * band.
   */
  p1: number | null;
}

/**
 * A depth step in the units `z` was supplied in, restated in ENCODING LEVELS.
 *
 * One arithmetic in one place: `zScale` spans the sheet's full 0..255 range, so
 * one level is `zScale/255` world units. The CLI prints this and the controls
 * assert on it, and neither writes the division out again.
 */
export function depthStepLevels(depthStep: number, zScale: number): number {
  if (!Number.isFinite(depthStep) || depthStep < 0) {
    throw new DepthError(`depthStep is ${depthStep}; expected a finite nonnegative difference`);
  }
  validateZScale(zScale, 'depthStepLevels');
  const scaled = depthStep * 255;
  // Preserve the original operation order unless the product overflowed.
  const levels = Number.isFinite(scaled) ? scaled / zScale : (depthStep / zScale) * 255;
  return finiteNumber(levels, 'depth step in levels');
}
