/**
 * A closed interval, in whatever the caller is measuring. Empty when `hi < lo`.
 */
export interface Interval {
  lo: number;
  hi: number;
}

/** Overlapping intervals folded into the maximal ones they cover. */
function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = [...intervals].filter((i) => i.hi > i.lo).sort((a, b) => a.lo - b.lo || a.hi - b.hi);
  const out: Interval[] = [];
  for (const interval of sorted) {
    const last = out[out.length - 1];
    if (last !== undefined && interval.lo <= last.hi) last.hi = Math.max(last.hi, interval.hi);
    else out.push({ ...interval });
  }
  return out;
}

/**
 * Split predicted reversal windows at the slot's visibility changes.
 *
 * ⚠️ This is the half of issue #403 that is about the fade rather than the fold,
 * and getting it wrong in either direction is a defect: read the alpha only at
 * the keys and a correct rig that fades out over the fold is refused (undoing
 * issue #401); probe one arbitrary time inside the fold window and a fold that is
 * drawn for only part of that window is missed.
 *
 * ⭐ The way out needs no threshold. A slot's alpha and its attachment are
 * piecewise functions of time whose pieces are **the slot timelines' own key
 * times**, so `alpha == 0` can start or stop only there. Splitting the fold
 * window at those times leaves pieces on which "does this draw?" has one answer,
 * and the probe inside a piece is representative of the whole piece.
 *
 * Every timeline filed under this slot, or under any other slot the deform
 * reaches (`timelineSlots`), counts — `SurveyAnimation.slotKeyTimes`, which each
 * reader answers (`visibilityKeyTimes` for spine-core's; the model
 * document's slot and attachment timelines for the core's).
 */
export function visiblePieces(windows: readonly Interval[], cuts: readonly number[]): Interval[] {
  const pieces: Interval[] = [];
  for (const window of mergeIntervals(windows)) {
    const inner = [...new Set(cuts.filter((t) => t > window.lo && t < window.hi))].sort((x, y) => x - y);
    let lo = window.lo;
    for (const cut of [...inner, window.hi]) {
      if (cut > lo) pieces.push({ lo, hi: cut });
      lo = cut;
    }
  }
  return pieces;
}
