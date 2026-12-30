export class PoseError extends Error {}

/** The `spec` field every report carries, so a consumer can refuse a future shape. */
export const POSE_SPEC = 'rigc-pose/1';

// ---------------------------------------------------------------------------
// the constants the search is made of — every one of them is reported
// ---------------------------------------------------------------------------
//
// They are exported because a number that steers a refusal has to be quotable:
// the docs cite them, the selftest states its tolerances against them, and the
// report repeats the ones a caller can move.

/**
 * Longest side, in pixels, the coarse scan would like to reduce the FRAME to.
 *
 * A ceiling on the pyramid, not the level the scan runs at — `COARSE_PART_SPAN`
 * can overrule it downward, because a level that has reduced the part to three
 * pixels tells nobody anything about where the part is.
 */
export const COARSE_LONG_SIDE = 40;

/**
 * Pixels the PART must still span at the level the coarse scan runs at.
 *
 * ⚠️ The other half of choosing that level, and the half a frame-only rule gets
 * wrong. Measured: on a 1600x1200 frame the frame rule alone picks a 64x
 * reduction, at which a 120x180 part is 2x3 pixels sampled six times — no signal
 * at all, and eight such parts came back with the wrong scale and a position out
 * by seventeen pixels. The coarse level is therefore the coarser of "the frame
 * fits in COARSE_LONG_SIDE" and "the part still spans this much".
 */
export const COARSE_PART_SPAN = 10;

/**
 * Pixels the part's SHORT side must still span at the coarse level — the same
 * argument as `COARSE_PART_SPAN`, applied to the axis that rule does not read.
 *
 * ⚠️ Found by the change that tightened the coarse grid (issue #865), not by the
 * floor grid, whose parts are none of them thin enough to reach it. MOTION.md
 * §6's 60x14 signal arm is 3.5 px thick at the 4x level its length chose; on the
 * quarter-span grid an anchor cell happened to sit where refinement found its
 * truth (residual 0.0305), and on the eighth-span grid none did, so pose B
 * reported a placement 15 px down the arm at 0.1482. A part three pixels thick
 * at the coarse level has no across-the-part signal for any grid to read. 4, 5
 * and 6 were each measured to move that arm up one level and place it; 4 is the
 * least, and at 4 no trial of the floor grid moves at all.
 */
export const COARSE_PART_THICKNESS = 4;

/**
 * Coarse anchor positions are stepped at a fraction of the part's own size.
 *
 * Scanning every pixel of the coarse level would make the scan's cost grow with
 * the frame's area instead of with the number of places the part could plausibly
 * be, so the anchors are strided. How far apart is the part's own business.
 *
 * ⚠️ An eighth, not the quarter it was, and the reason is measured rather than
 * assumed (issue #865). "The objective varies over distances of order the part"
 * is true of a solid part and false of a thin or holey one: a gun whose material
 * is a third of its box, or a fist with gaps between the fingers, loses most of
 * its fit a quarter-span off its truth. On `tools/pose_floor.ts`'s grid, 65
 * failed trials had a truth that scored better than the answer reported and was
 * missing from the final list; in 38 of them the truth, evaluated exactly at the
 * coarse level, beat every cell of its scale rung, and the anchor CELL holding it
 * did not — the basin fell between two anchors. A cutoff on how many minima
 * survive (3 of the 65) was not what lost them. At an eighth the grid found
 * 226 of 420 trials against 185 (with `MINIMA_PER_SCALE` still at three), and
 * the search misses fell from 65 to 15, for 10–14% more CPU over the grid.
 *
 * 🔸 Not free of losses, and they are stated rather than averaged away: 9 trials
 * that placed on the quarter grid did not on this one when it shipped. Five are
 * blurred parts at 24–96 px that came back ambiguous between two scales at the
 * same spot, or 2.0 px off against a 2 px bar — the objective's, not this
 * grid's. The other four were the refinement's, and since issue #877 all four
 * place at their truth again: the native 48 px arm (walk) at 0.07 px, 48 px
 * goggles (walk) 0.04, 96 px goggles (setup) 0.03 — three polishes stopped in a
 * scale–position valley, now left by `POLISH_SCALE_ESCAPE` — and the 24 px shin
 * (setup) 0.03, ranked 15th into full resolution, now carried by
 * `REFINE_CANDIDATES`. Of the five blurred ones, the blur2 32 px shin (setup)
 * and the blur1 24 px mouth are found again too.
 *
 * ⚠️ #877 lost two of its own, both inside the ambiguity margin rather than
 * off the truth: the blur2 24 px front shin (walk) now reports the truth as its
 * BEST (0.03 px, 0.00989) with the old 0.57 px answer 0.0094 above it, and the
 * blur1 64 px mouth (walk) keeps its best at 0.93 px and gains a second scale
 * at the same spot 0.0031 above it. Each is two readings of one place the
 * 0.01 absolute margin will not pick between — the verdict it exists to give.
 */
export const COARSE_STRIDE_FRACTION = 0.125;

/**
 * Grid cells around a coarse cell that must not beat it for it to be a minimum,
 * and the spacing kept between the minima one scale rung sends down.
 *
 * Four at an eighth-span stride is, nominally, the half-span the old two cells
 * at a quarter held (the stride is rounded to whole level pixels, so only
 * nominally). Measured on the grid: leaving it at two when the stride halved let one
 * wrong hill fill a rung's `MINIMA_PER_SCALE` with its own neighbours — 223
 * trials found rather than 226, and 12 that placed on the old grid lost rather
 * than 9 (both at three minima per rung).
 */
export const COARSE_SUPPRESSION_CELLS = 4;

/** How many scale rungs one octave gets in the coarse ladder. */
export const SCALE_STEPS_PER_OCTAVE = 3;

/**
 * The COARSEST step, in degrees, the rotation ladder is allowed to take.
 *
 * ⚠️ A ceiling on the step rather than the step itself, and the distinction is
 * the whole of issue #719. Read as "the step", a window narrower than it prints
 * a resolution the search never had: `--rotation -5,5` reported `step 15°` over
 * a ten-degree window. The ladder therefore divides the window into whole steps
 * no coarser than this — the same shape `scaleLadder` has always had for
 * octaves — and the report states the step that division produced.
 */
export const COARSE_ROTATION_STEP = 15;

/** Default scale window, as frame pixels per part pixel. */
export const DEFAULT_SCALE_MIN = 0.5;
export const DEFAULT_SCALE_MAX = 2;

/**
 * Above this residual the placement is refused by name rather than reported flat.
 *
 * ⚠️ Not a pass bar. It is where "this part is somewhere in this picture" stops
 * being a claim worth making — a foreign part scores far above it and a real one
 * far below, and the report carries the number either way so a caller who
 * disagrees can read past the refusal.
 */
export const DEFAULT_MAX_RESIDUAL = 0.25;

/** Two optima this close are reported as both, never as one. Absolute, then relative to the best. */
export const AMBIGUITY_ABSOLUTE = 0.01;
export const AMBIGUITY_RELATIVE = 0.2;

/**
 * Max self-residual under rotation, relative to the identity, for a part to be
 * called rotation-free.
 *
 * The gap it sits in is wide, which is why one number can hold it: on the
 * selftest's own art a smooth 32px ball reads 0.014 and the least distinctive
 * non-round part in the set — a two-tone head — reads 0.307. Anything with a
 * corner, a silhouette or an off-centre feature is an order of magnitude clear
 * of this line.
 */
export const ROTATION_FREE_TOLERANCE = 0.04;

/** Per-pixel error above which a pixel counts toward `unexplained`. */
export const UNEXPLAINED_TOLERANCE = 0.15;

/**
 * How many distinct places each coarse scale rung sends down for refinement.
 *
 * ⚠️ Five rather than three, and read off the grid rather than off a probe
 * (issue #865). The card's own probe raised this to ten and recovered the fist it
 * was chasing; on the full grid that bought 2 trials net (3 gained, 1 lost),
 * because only 3 of the 65 trials the search missed had their truth's basin
 * ranked under the cutoff — the rest had fallen between anchor cells, which is
 * `COARSE_STRIDE_FRACTION`'s job. With the stride fixed, one miss of that kind was
 * left (a 48 px fist, its basin fifth on its rung), and five is the count that
 * carries it: 227 trials found against 226 at three, none lost, and a CPU cost
 * inside the grid's run-to-run noise.
 */
export const MINIMA_PER_SCALE = 5;

/**
 * The three numbers that decide which basins the coarse pass sends down —
 * `COARSE_STRIDE_FRACTION`, `COARSE_SUPPRESSION_CELLS`, `MINIMA_PER_SCALE` — as
 * one value, so a control can run the search on the grid an earlier release
 * used and show what the current one buys (issue #1519). See
 * `PoseOptions.coarseGrid`.
 */
export interface PoseCoarseGrid {
  strideFraction: number;
  suppressionCells: number;
  minimaPerScale: number;
}

/** The grid every caller gets — the three constants above, unchanged. */
export const COARSE_GRID: PoseCoarseGrid = {
  strideFraction: COARSE_STRIDE_FRACTION,
  suppressionCells: COARSE_SUPPRESSION_CELLS,
  minimaPerScale: MINIMA_PER_SCALE,
};

/**
 * How many candidates survive each refinement level.
 *
 * ⚠️ Fifteen rather than twelve, and it is the smallest count the grid named
 * (issue #877). Of the 14 trials the search missed after #865, one was lost by
 * this cutoff rather than by any polish: the native 24 px front shin, whose
 * truth's candidate ranked 15th (index 14) of 28 at the 2x level — that part's
 * coarse level — and was cut on the way into full resolution, where the truth
 * scores 0.0199 against the 0.1188 reported. Fifteen is the least count that
 * carries index 14; sixteen alone was measured to place it at 0.03 px and move
 * no other trial (228 found, none lost). A band of the level's best was the
 * alternative, and it was rejected on its number: to carry that candidate it
 * would have had to reach 1.73x the best, and a band that wide carried up to 27
 * candidates (14 of 108 sampled refinement levels over twelve) — a cost set by
 * one trial and paid on all of them.
 */
export const REFINE_CANDIDATES = 15;

/**
 * The factors a converged full-resolution polish tries its scale up by before it
 * stops — half a coarse scale rung, the resolution the coarse ladder itself had,
 * and a quarter of one (issue #886); the better of the two re-fits wins.
 *
 * 🔍 What the pattern search cannot do, and the trace table of issue #877 is
 * how it was seen: every probe moves ONE degree of freedom, and the objective
 * couples scale to position along a diagonal valley — a part shrunk a little
 * fits best a pixel or two off its truth, so from there every single-axis probe
 * is worse and every joint move is better. In 12 of the 14 missed trials the
 * truth's candidate reached full resolution ranked first or second, the
 * full-resolution objective preferred the truth to everything kept, and the
 * polish stopped 2–7 px off it at a scale of 0.64–0.96. Not one polish ever
 * accepted a worse residual — a polish moves only on a strictly lower probe of
 * its own level's objective, and `PO26` holds that — so the rise from one level
 * to the next is a change of objective, never a step taken uphill.
 *
 * ⭐ So the escape re-fits position at the new scale before comparing — the
 * joint move, taken one axis at a time — and a better point restarts the polish
 * there. UP only, and that is derived rather than tuned: the objective charges a
 * part pixel that lands off the figure and charges nothing for figure left
 * uncovered, so a shrunk placement is the cheap error the reduced levels make —
 * every stuck point in the table sat below scale 1, none above.
 *
 * 📏 Measured on the grid with `REFINE_CANDIDATES` at fifteen: 227 → 237 trials
 * found, 12 gained, 2 lost, search misses 14 → 8, for 43% more refinement
 * samples (the coarse pass is untouched). Both ways at twelve found 236 (12
 * gained, 3 lost) for 38% more against up only's 21%; a second step each way,
 * 237 (15, 5) for 76%. ⚠️ The two it loses are one shape, a scale twin at the
 * same spot: the blurred 64 px mouth (walk) keeps its best at 0.9 px and now
 * reports a second placement 1.8 px off at scale 0.825 within the ambiguity
 * margin, and the blurred 24 px front shin (walk) now places AT its truth
 * (0.03 px, 0.00989) where it placed 0.57 px off at 0.0191 — the old answer is
 * still reported beside it, 0.0094 above, inside the 0.01 absolute margin.
 *
 * 🔍 The quarter rung is issue #886, and the fixed-scale profile is what
 * named it. MOTION.md §6's post (14x96, pose A, `--scale 0.85,1.2`) came back
 * at scale 0.917 and residual 0.0649 where the page had recorded 0.975 at
 * 0.0589 — the old placement still scores 0.0589 on this objective, so the
 * search missed it. The trace: the coarse cell nearest the truth (2.4 px off
 * it, at the 2x level) kept a half-turned post, its polish ended 6.7 px from
 * the truth, the full-resolution rotation re-grid set it upright there, and
 * the polish climbed the scale–position valley to 0.917.
 * The half-rung escape then tried 1.029: best position there 0.0980, worse
 * than 0.0649, so it declined — while the best position at every scale
 * between 0.94 and 1.00 scores 0.0619–0.0589. A part whose material fills its
 * image pays for every pixel pushed past the figure, so its profile above the
 * truth is a cliff, and half a rung stepped over the basin onto it. A quarter
 * rung lands at 0.971 (0.0593, 0.1 px off the page's placement).
 *
 * 📏 Both, not the quarter alone, and measured on the grid rather than argued:
 * the quarter alone found 234 (3 gained, 6 lost — the native arms #877 was
 * made for need the half); half then quarter, the quarter tried only when the
 * half declines, 237 (1, 1); both, the better kept, 238 (2 gained, 1 lost) and
 * misses 8 → 6, for 16% more user CPU over the grid. The one it loses is a
 * margin reading of the kind named above: the blurred 32 px front shin (walk)
 * now reports its truth as its BEST (0.07 px, 0.00968) with the old 0.51 px
 * answer 0.0045 above it, inside the 0.01 absolute margin.
 */
export const POLISH_SCALE_ESCAPES = [2 ** (1 / (4 * SCALE_STEPS_PER_OCTAVE)), 2 ** (1 / (2 * SCALE_STEPS_PER_OCTAVE))];

/** Sample budgets per stage. The reported residual uses every pixel regardless. */
export const COARSE_SAMPLES = 96;
export const REFINE_SAMPLES = 384;
export const POLISH_SAMPLES = 2048;

/** Alternates beyond this many are not printed; the count is still stated. */
export const MAX_ALTERNATES = 3;
