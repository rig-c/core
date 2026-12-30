import { hypot2 } from '../numeric.ts';

/** One rigid placement of one part, in frame pixels, y down, origin top-left. */
export interface PosePlacement {
  /** Where the part image's own centre — `(width/2, height/2)` — lands. */
  x: number;
  y: number;
  /** Screen degrees: positive turns clockwise on screen. `screenToSpineDegrees` converts. */
  rotationDeg: number;
  /** Uniform, as frame pixels per part pixel. */
  scale: number;
  /** Alpha-weighted mean absolute error over the part's own footprint, 0..1. Lower is better explained. */
  residual: number;
  /** Share of the part's alpha weight whose per-pixel error clears `UNEXPLAINED_TOLERANCE`. Occlusion shows up here. */
  unexplained: number;
  /** Share of the part's alpha weight that lands outside the frame canvas. */
  offCanvas: number;
  /** Frame pixels of material this placement accounts for — the tie-break between equal residuals. */
  footprint: number;
  /** Axis-aligned box the placed part's material occupies, frame pixels. */
  bbox: { x: number; y: number; width: number; height: number };
}

/**
 * The facts that tell "this part is wrong" from "this part is too small or too
 * plain for `pose`" (issue #857).
 *
 * ⭐ Both readings end in the same refusal or the same ambiguity, and nothing in
 * a residual separates them: a correct cut of a plain sleeve and a foreign part
 * can print the same number. What separates them is the part's own evidence —
 * how big it is in the frame and how much pattern it carries — held against a
 * floor measured on parts whose placement was known (`POSE_FLOOR`). So every
 * searched part carries these, whatever its verdict, and a refusal or an
 * ambiguity quotes them in a sentence that says which of the two it is.
 */
export interface PoseLegibility {
  /** The part's material box, part pixels — the PNG less its transparent margin. */
  width: number;
  height: number;
  /**
   * Longest side of the material box at the best placement's scale, frame pixels.
   * ⚠️ Not what `floor` is read from — the part's own `width`/`height` are, since
   * this one moves with a placement that may be wrong.
   */
  span: number;
  /** The part's alpha weight over its material box's area, 0..1. A thin diagonal limb reads low; a filled block reads 1. */
  opaqueShare: number;
  /** Mean colour step between neighbouring material pixels, 0..1 — see `partTexture`. */
  texture: number;
  /**
   * `texture` times the material box's longest side in PART pixels: the colour
   * change a walk along the part's length accumulates. The figure the floor is
   * stated in — see `POSE_FLOOR` for why it and not `texture` alone.
   */
  detail: number;
  /** Distinct placements the search measured at full resolution, the best included. */
  candidates: number;
  /** The best placement's residual, and the second distinct one's — `null` when there was no second. */
  best: number;
  next: number | null;
  /** `next − best`: how far the search's second answer was from its first. `null` with no second. */
  spread: number | null;
  /**
   * Where the part stands against `POSE_FLOOR` — `below` when its span or its
   * detail is under the floor's. A reading of the part, not of the answer: it is set on accepted
   * parts too, and it is what a refusal's sentence is chosen by.
   */
  floor: 'below' | 'above';
  /**
   * The sentence a refused or ambiguous part carries, saying which of the two
   * readings its figures support — `null` on a part that was placed. Built by
   * `legibilityReading`, and the console prints the same text.
   */
  reading: string | null;
}

/**
 * The detail below which `pose` has been MEASURED to almost never place a part
 * — the floor a refusal or an ambiguity is read against (issue #857).
 *
 * 📏 Measured, not chosen: `tools/pose_floor.ts` builds the grid and derives
 * `detail` (`deriveFloor`: the largest rung of a fixed ladder under which at
 * most a tenth of the grid's trials were found), and `docs/AUTHORING.md` §11.5
 * carries the grid, the method and what it rejected. A part is BELOW the floor
 * when its `detail` is under `detail`, or its longest side, in its own pixels,
 * under `span` — the grid cut its parts at scale 1, so its sizes are both.
 *
 * ⚠️ Two things this is not. It is not a size found to matter: `span` is the
 * smallest size the grid measured, and over 24–192 px no texture level placed
 * measurably better when larger — a part under it is below the floor because
 * nothing was measured there, not because it was measured to fail. And it is
 * not a line above which `pose` is reliable: over it, on IDEAL cuts (parts cut
 * from the frame's own render, residual at the truth near zero), `rateAbove`
 * of the trials were found. A generated cut also disagrees with its picture,
 * which can only make that lower. So "above the floor" means "plainness does
 * not explain this refusal", which is the question the issue asked, and never
 * "this part will place".
 */
export const POSE_FLOOR = {
  material: 'examples/spineboy, cut from its own render (tools/pose_floor.ts)',
  withinPx: 2,
  span: 24,
  detail: 0.5,
  /** Found share of the grid's trials under `detail`, and over it — both measured by `deriveFloor`. */
  rateBelow: 0.066,
  rateAbove: 0.772,
};

/** Which side of `POSE_FLOOR` a part is on, from its own longest side in part pixels and its detail. */
export function floorSide(side: number, detail: number): 'below' | 'above' {
  return side >= POSE_FLOOR.span && detail >= POSE_FLOOR.detail ? 'above' : 'below';
}

/** The floor as one clause, for the sentences that cite it. */
export function floorClause(): string {
  return `detail ${POSE_FLOOR.detail}, measured from ${POSE_FLOOR.span} px up`;
}

/**
 * When an ambiguity is ONE part fitting several places at one size — the
 * reading a left/right pair cut from one drawing gives, which no window
 * resolves (issue #1519).
 *
 * Both bars are read off the measured gap between the two populations, and
 * each sits at that gap's geometric middle — the same rule for both, so neither
 * is a number chosen to make one case come out:
 *
 * - **Scale**, as `|alternate / best − 1|` and over EVERY alternate inside the
 *   margin. Same-size repeats measured 0.00001–0.00034 (a pair of legs and a pair
 *   of ears in a picture rendered from a rig), 0.0030 (the selftest's twin
 *   fixture, PO34) and 0.0055 (the pose fixture's mirrored arms, PO02). Every
 *   other ambiguous part above the floor on `tools/pose_floor.ts`'s 420 trials
 *   had an alternate at least 0.0719 off its best's scale — two scales at one
 *   spot — and so did a pair of eyes read at 1.000 and 0.922. √(0.0055 × 0.0719)
 *   ≈ 0.020.
 * - **Distance**, from the best's centre to the nearest alternate's, over the
 *   part's span at the best's scale. On that grid every other alternate above
 *   the floor sat within 0.336 span of its best — two readings of one spot — or
 *   2.26 spans or more away at a scale more than 20% off, which the scale bar
 *   already separates; the closest repeat measured was the legs at 0.603.
 *   √(0.336 × 0.603) ≈ 0.45.
 *
 *   📍 It is also the radius `repeatedPlaces` groups the margin into places by
 *   (issue #1526), so it was measured again over every PAIR in a margin rather
 *   than only pairs with the best. Over the 41 above-floor ambiguities of the
 *   same 420 trials, every pair closer than 0.45 span was at most 0.336 apart —
 *   one spot read at two scales, or turned, down to 0.000 for a half-turn — and
 *   every farther pair at least 0.779, save one trial: a 24 px gun whose pairs
 *   run on from 0.06 to 3.4 spans at scales up to 77% apart, which reads the
 *   window sentence at every radius from 0 to 3 because the scale bar fails it.
 *   The grid's readings came out the same at every radius in that range, so
 *   nothing there moves the gap's middle; the repeats bound it from above
 *   exactly as before.
 *
 * ⚠️ One grid trial above the floor takes this branch and is not a repeat: a
 * blurred 48 px shin whose four placements all stopped on the scale FLOOR of the
 * default window, at 0.5 against a truth at 1.0. Every placement on one wall has
 * one scale by construction. Its console line marks the wall beside the value,
 * which is the first thing to move; nothing in the alternates alone separates it
 * from a repeat — a pair of ears in the same picture also sat on a scale floor.
 */
export const REPEAT_SCALE_RATIO = 0.02;
export const REPEAT_DISTANCE_SPANS = 0.45;

/** How an ambiguity's placements stand to the best one, when they are one part in several places at one size. */
export interface PoseRepeat {
  /** The largest `|place.scale / best.scale − 1|` over the other places, each read at its best-scoring placement. */
  scaleRatio: number;
  /** The nearest other place's centre distance from the best's, in spans at the best's scale. */
  spans: number;
  /**
   * Placements in the margin counted as a place already counted rather than as
   * a place of their own — a quarter- or half-turn fit at the same centre, or a
   * second size read at one spot (issue #1526).
   */
  samePlace: number;
}

/**
 * Whether every OTHER PLACE in the margin holds the part at the SAME scale as
 * the best, against `REPEAT_SCALE_RATIO` and `REPEAT_DISTANCE_SPANS` — `null`
 * when one does not, or there is no other place. `span` is the part's longest
 * material side in frame pixels at the best placement's scale.
 *
 * 📍 The margin is grouped into places first (issue #1526): walked best-scoring
 * first, a placement whose centre is closer than `samePlaceSpans` spans to a
 * place already counted is counted with it, and every other one opens a place
 * of its own, read at that placement. The bars then apply to the places other
 * than the best's own. Without the grouping, a fit the search keeps on purpose —
 * the quarter- and half-turn polish of its primary candidate, at the primary's
 * own centre — sat 0 spans from the best, the nearest distance went to 0, and a
 * part drawn twice read the window sentence: the one remedy that can take the
 * turned duplicate away and leave the two copies unresolved.
 *
 * ⚠️ The grouping radius defaults to `REPEAT_DISTANCE_SPANS` and is not a
 * second number, because it is the same question asked of the same
 * populations — *is this placement in another place than that one?* — which the
 * distance bar already decides between an alternate and the best. Its
 * measurement over every PAIR in the margin, not only pairs with the best, is
 * beside the constant.
 *
 * ⭐ Exported so the selftest can hand it a forged alternate and watch the
 * reading change branch, and plant the grouping out: at `samePlaceSpans` 0 no
 * two centres are closer than the radius, every alternate is its own place, and
 * the bars read the minimum over all of them — issue #1519's reading. The search
 * calls it with exactly what it reported.
 */
export function repeatedPlaces(
  best: PosePlacement,
  alternates: readonly PosePlacement[],
  span: number,
  samePlaceSpans: number = REPEAT_DISTANCE_SPANS,
): PoseRepeat | null {
  if (alternates.length === 0 || !(span > 0)) return null;
  // Best-scoring first, so a place is read at its best placement. The margin
  // comes sorted that way already; a forged list need not.
  const places: PosePlacement[] = [best];
  let samePlace = 0;
  for (const alt of [...alternates].sort((a, b) => a.residual - b.residual)) {
    if (places.some((p) => hypot2(alt.x - p.x, alt.y - p.y) < samePlaceSpans * span)) samePlace++;
    else places.push(alt);
  }
  const others = places.slice(1);
  if (others.length === 0) return null;
  const scaleRatio = Math.max(...others.map((a) => Math.abs(a.scale / best.scale - 1)));
  const spans = Math.min(...others.map((a) => hypot2(a.x - best.x, a.y - best.y) / span));
  return scaleRatio <= REPEAT_SCALE_RATIO && spans >= REPEAT_DISTANCE_SPANS ? { scaleRatio, spans, samePlace } : null;
}

/**
 * The sentence that tells "the part is wrong" from "the part is too small or too
 * plain for `pose`", with every figure it rests on (issue #857).
 *
 * ⭐ Exported for the reason `windowEdgeNote` is: the guide quotes it, and a
 * message and the document teaching it must be built from one place.
 */
export function legibilityReading(
  l: Omit<PoseLegibility, 'reading'>,
  verdict: 'refused' | 'ambiguous',
  repeat: PoseRepeat | null = null,
): string {
  const figures =
    `part is ${l.width}x${l.height} px (span ${l.span} frame px, opaque ${l.opaqueShare}) with texture ${l.texture}, ` +
    `detail ${l.detail}; ` +
    `${l.candidates} candidate(s), best ${l.best.toFixed(4)}` +
    (l.next === null || l.spread === null ? '' : `, next ${l.next.toFixed(4)}, spread ${l.spread.toFixed(4)}`);
  if (l.floor === 'below') {
    const why =
      Math.max(l.width, l.height) < POSE_FLOOR.span
        ? `smaller than the smallest size the floor was measured at, so nothing measured says pose can ` +
          `${verdict === 'refused' ? 'place' : 'separate'} it`
        : `pose placed ${Math.round(POSE_FLOOR.rateBelow * 100)}% of the measured parts this plain, so this part is too ` +
          `plain for pose to ${verdict === 'refused' ? 'place' : 'tell its placements apart'}`;
    return (
      `${figures} — below the measured floor (AUTHORING §11.5: ${floorClause()}): ${why}; that says nothing about ` +
      'whether the cut is right'
    );
  }
  // ⚠️ "Above the floor" is not "the search found the right hill". Measured on
  // the floor's own material, a part above it came back ambiguous between two
  // equally WRONG placements (residual 0.148 each, 173 px off) while the truth
  // scored 0.035 — a basin the coarse pass never sent down. Issue #865 fixed
  // that one (the coarse grid had stepped over it), and the reading still
  // occurs: on the grid after it, 10 ambiguous trials above the floor had a
  // truth scoring better than both answers — native 24 px gun and shin, 48 px
  // arm, 96 px goggles twice, and blurred gun, goggles and rear shin from 48 px
  // up. Nine of the ten sat 2–6 px from the truth rather than on another hill.
  // Issue #877's polish took that to 6 — native 24 px gun, 96 px goggles, and
  // blurred goggles and gun from 128 px and rear shin at 48 px — five of them
  // 2.1–2.7 px off, the rear shin 19 px. So the sentence names that reading
  // too, with the one remedy that separates it: a window.
  //
  // 🔀 Except when the placements are one size in different places (issue
  // #1519). Measured on a picture holding a left/right pair cut from one
  // drawing: no --scale window separated them, narrower or wider, because they
  // ARE one scale, and every --rotation window that "resolved" them did so by
  // excluding one place — after which both files placed on the other, one of
  // them 69 px off its truth and printed clean. There the window does not tell
  // the two readings apart, it picks one, so the sentence names the route that
  // does work instead.
  const ambiguity =
    repeat === null
      ? 'either the frame holds more than one place this part fits, or every candidate missed the true one — ' +
        'a narrower --scale or --rotation window around what you know of the part tells the two apart'
      : // 📍 The subject is the places the bars measured (issue #1526): when the
        // grouping set placements aside, those were not measured, so the sentence
        // speaks of every other *place*; when it set none aside, places are
        // placements and the sentence is the one it was.
        (repeat.samePlace === 0
          ? 'every placement in the margin'
          : `every other place in the margin — the ${repeat.samePlace} placement(s) closer than ${REPEAT_DISTANCE_SPANS} ` +
            'span to a better-scoring one counted as its place, another angle or size of that fit —') +
        ` is at the best's scale (within ${(repeat.scaleRatio * 100).toFixed(2)}%, ` +
        `bar ${REPEAT_SCALE_RATIO * 100}%) and in another place (the nearest ${repeat.spans.toFixed(2)} span(s) away, ` +
        `bar ${REPEAT_DISTANCE_SPANS}), which is` +
        ' the part — or a near-copy, such as a left/right pair cut from one drawing — drawn more than once: read the placements as an unordered set and order it across frames ' +
        '(MOTION.md §2.2 🔀); a --rotation window that excludes one place chooses the answer rather than measuring it';
  return (
    `${figures} — above the measured floor (AUTHORING §11.5: ${floorClause()}), so size and texture do not explain this; ` +
    (verdict === 'refused' ? 'the cut (or the search window) is the suspect' : ambiguity)
  );
}
