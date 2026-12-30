import { BACKGROUND_TOLERANCE } from '../framing.ts';
import type { Plate } from '../../tools/plate.ts';
import type { FrameChange } from './types.ts';

/**
 * How far a channel must move for a pixel to count as having **changed**.
 *
 * The same threshold `isContent` uses to decide there is anything there at all,
 * and for the same reason: below it the difference is the rasteriser's own last
 * bit, and a measure that counts those reports every frame as moving.
 */
export const CHANGE_TOLERANCE = BACKGROUND_TOLERANCE;

/**
 * How many times more one side has to move than the other to be a disagreement,
 * when **both** of them moved.
 *
 * Four, with `CHANGE_EXCESS` beside it, because a ratio alone means nothing on
 * small counts. Together the two read: *four times as much, and at least two dozen
 * pixels more.*
 */
export const CHANGE_RATIO = 4;

/**
 * ...and how many pixels more, when both sides moved.
 *
 * Measured rather than picked. Across the corpus's two mechanically faithful
 * transcriptions — the same skeleton on both sides, where the true answer is
 * "identical" — the largest excess between two adjacent frames that clears
 * `CHANGE_RATIO` at all is **12 px**, on one pair out of 152. Twenty-four is double
 * that, and the case it has to keep is rung 6's broken plateau at 91 against 3.
 */
export const CHANGE_EXCESS = 24;

/**
 * Did this side move materially more than that one?
 *
 * ⭐ **Stillness is categorical and gets no floor**, which is the reason this is a
 * predicate and not a threshold. A held pose is held *exactly* — rung 6's reference
 * is pixel-identical across f64-f67 — and a one-frame event is as small as the
 * thing it reveals, which on that same shot is **three pixels**. A floor big enough
 * to be safe about a moving frame would be big enough to hide both, so the two
 * regimes are separated instead: against a still side, moving at all is the
 * finding; against a moving side, `CHANGE_RATIO` and `CHANGE_EXCESS` apply.
 * Measured: neither faithful transcription has a single pair where one side is
 * still and the other is not.
 */
function disagrees(mine: number, theirs: number): boolean {
  if (mine === 0) return false;
  if (theirs === 0) return true;
  return mine > theirs * CHANGE_RATIO && mine - theirs > CHANGE_EXCESS;
}

/**
 * One frame against the frame before it, on each side, and what that says.
 *
 * ⚠️ Over the **whole frame**, and not over either side's content mask the way the
 * MAE is. The omission is deliberate: a change is a change wherever it happens, and
 * masking it would hide precisely the case where one side draws something the other
 * does not — which is half of what this measure exists for. A one-frame reveal
 * appears on background pixels by definition.
 */
export function frameChange(
  previous: { index: number; candidate: Plate; reference: Plate },
  candidate: Plate,
  reference: Plate,
): FrameChange {
  const mine = plateDelta(previous.candidate, candidate);
  const theirs = plateDelta(previous.reference, reference);
  return {
    previous: previous.index,
    candidate: mine.pixels,
    reference: theirs.pixels,
    candidateMae: mine.mae,
    referenceMae: theirs.mae,
    verdict: disagrees(mine.pixels, theirs.pixels)
      ? 'moves'
      : disagrees(theirs.pixels, mine.pixels)
        ? 'holds'
        : 'agrees',
  };
}

/**
 * Changed pixels and mean absolute RGB difference between two plates of one size.
 *
 * Straight over `Plate.data` rather than through `Plate.get`, because this runs
 * twice per compared frame over the whole grid and `get` allocates a four-element
 * array per pixel. On the ladder's largest set that difference is most of what this
 * measure costs.
 */
function plateDelta(before: Plate, after: Plate): { pixels: number; mae: number } {
  const a = before.data;
  const b = after.data;
  const count = after.width * after.height;
  let pixels = 0;
  let sum = 0;
  for (let i = 0; i < count * 4; i += 4) {
    const dr = Math.abs(a[i] - b[i]);
    const dg = Math.abs(a[i + 1] - b[i + 1]);
    const db = Math.abs(a[i + 2] - b[i + 2]);
    sum += dr + dg + db;
    if (dr > CHANGE_TOLERANCE || dg > CHANGE_TOLERANCE || db > CHANGE_TOLERANCE) pixels++;
  }
  return { pixels, mae: sum / 3 / count };
}
