/**
 * How far the candidate's drawn pixels may sit from the reference's and still be
 * called the same place, in pixels.
 *
 * One pixel, and the margin on either side of it is enormous rather than fine.
 * What this threshold has to separate is a candidate authored in the frames' own
 * world coordinates from one authored in its own, and those differ by an origin
 * or a unit — tens to hundreds of pixels — not by a fraction of one. Rung 6's
 * candidate reads 0.45 px in the declared box; rung 3's mechanical transcription
 * reads 0.07; a rig scaled by 2 % reads about 5 before the scale is taken out and
 * about 0.07 after. Nothing measured so far lands between 1 and 5.
 */
export const COINCIDENT_PIXELS = 1;

/**
 * How far the correction may **reach**, as a fraction of the reference's own
 * content box, for the disagreement to be read as a silhouette rather than as
 * coordinates.
 *
 * ## 🎯 The question this settles, in the terms it is decidable in
 *
 * `COINCIDENT_PIXELS` above answers *"is this candidate in the frames' own
 * coordinates?"* with the worst corner displacement of one similarity fit, and on
 * a candidate whose silhouette is right that is a clean answer: a different origin
 * or a different unit is worth tens to hundreds of pixels, a right one 0.07.
 *
 * It is **not** clean on a candidate whose silhouette differs at the extremes,
 * because `fitFraming` registers extent: a union box a few per cent narrower than
 * the reference's reads as a few per cent of scale, which is arithmetically the
 * same displacement a units error gives. Rung 7 is that case twice over — the
 * candidate's setup box lands on the reference's **to the pixel** and it is
 * refused on all twelve sets — and the refusal is not free: pinned to the declared
 * box, that candidate reads better on **every one** of its twelve sets, by 0.28 to
 * 2.01 MAE over the reference's own pixels (issue #194).
 *
 * ## Two conditions, because one is not enough — measured
 *
 * The fixtures that must keep being refused are `selftest` C04 (the same rig at
 * 2 % different units, which the framing must stay blind to) and C06 (the same rig
 * 300 units away, which is the ordinary candidate under the ladder's honesty
 * rule). Probed at the declared box, per set:
 *
 * | candidate | correction | correction ÷ reference box | rms |
 * | --- | --- | --- | --- |
 * | rung 3, faithful | 0.08 px | 0.03 % | 0.10 px |
 * | rung 3, x1.02 units (C04) | 2.60–3.65 px | 1.1–1.6 % | **0.20–0.27 px** |
 * | rung 3, one part +20 units (C12) | 2.07–2.11 px | 0.9–1.8 % | **0.53–0.83 px** |
 * | rung 3, +300 units (C06) | 40.32 px | **17.2 %** | 44.15 px |
 * | rung 7, twelve sets | 1.67–13.02 px | 0.18–1.4 % | **3.32–16.85 px** |
 *
 * ⚠️ The obvious single clause — *"take it when the fit admits it cannot explain
 * what it asks for", `rms ≥ distance`* — was written first and **is wrong**: the
 * moved rig draws partly outside the declared box, so its content box is truncated
 * and the fit is garbage with a 44 px residual. That reads 1.09 against the
 * faithful candidate's own 1.25 and takes the box, framing a rig 300 units away as
 * though it were in the frames' coordinates (MAE 144). C06 caught it, which is
 * what C06 is for.
 *
 * ⇒ Both halves have to be asserted, and each carries its own margin:
 *
 * - **the correction reaches no further than `EXTENT_SPREAD_REACH` of the
 *   reference's own content box** — the two shots are in the same *place*. This is
 *   the half C06 fails: 17.2 % against a 5 % ceiling, with rung 7 at 1.4 %, so the
 *   line is 3.4x clear on both sides. Relative to the shot rather than in pixels,
 *   because a pixel count would have to be re-derived for every frame size;
 * - **and one similarity still cannot put the two shots on each other**, which is
 *   `rms` past `COINCIDENT_PIXELS` — the same pixel the report already warns at
 *   (*"no single scale and offset puts the two shots on each other — they are
 *   different shapes, not the same shape misframed"*). This is the half that says
 *   *silhouette*, and it is the half C04 fails: a pure difference of units is a
 *   similarity, so the fit absorbs it **exactly** and leaves 0.27 px where rung 7
 *   leaves 3.32 at its quietest. 3.3x clear above, 3.7x clear below.
 *
 * ⚠️ **What this deliberately does not do is widen `COINCIDENT_PIXELS`.** A plain
 * tolerance of "a few px at the extremes" accepts C04, whose whole point is that
 * the framing must stay blind to units and must not pay a fit's floor for a
 * candidate with no silhouette disagreement to plead. Both halves fire only on
 * evidence the fit itself produced, and `DeclaredBoxProbe` makes the report say
 * which clause decided, with its numbers.
 *
 * ⚠️ **What it leaves open, stated rather than hidden**: a candidate whose units
 * are off by *less* than this reach AND whose silhouette genuinely differs is
 * taken, and pays that scale error inside the declared box instead of having it
 * absorbed by a fit. On the shots measured that is a few pixels either way, the
 * same order as the fit's own floor — and the probe line prints the correction it
 * declined to apply, so the trade is visible rather than silent. `--viewport` and
 * `--framing shared` both override it.
 */
export const EXTENT_SPREAD_REACH = 0.05;
