import { f32, float32Below } from '../../core/float32.ts';
import { CompileError } from '../../errors.ts';
import { refuseNumbersTheFileCannotCarry } from '../../keys.ts';
import { float32Step } from '../../timelines.ts';

/**
 * A **key time**, on the same float32 grid — but never rounded UP.
 *
 * ## Why key times get their own quantiser
 *
 * Every other emitted number is a quantity, and for a quantity nearest is the
 * least wrong answer. A key time is not a quantity: it is a **position against a
 * sample grid a player will step**, and the two directions of a half-step error
 * are not equally wrong. Stored below its time, a key fires on the sample it was
 * written for, a float step early, and nothing can see it. Stored above, it
 * fires on the NEXT sample — a whole frame late — and on a stepped timeline that
 * is the wrong picture rather than a slightly wrong value.
 *
 * The arithmetic is not exotic, it is the common case: `2/12 s` and `5/30 s` are
 * both 0.16666666…, the nearest float to that is 0.1666666716337204, and that is
 * larger than either. On the old 1e-6 grid the same thing happened one digit
 * sooner — `r6` emitted 0.166667 — and the spineboy run's muzzle flare fired one
 * 12 fps frame late for exactly that, with no error and no warning, until the
 * run's own frame self-check caught it (issue #99). ⚠️ An attachment timeline is
 * inherently stepped, so it is where this surfaces first — but a rotate key
 * stored late is a frame late too; it just hides inside the interpolation.
 *
 * ## The two cases
 *
 * - **A time that already names a float** — `f32(n) === n`, the text of `n` is a
 *   float's shortest name — is emitted unchanged. That is every key time an
 *   editor export carries (`1.4333333`), so a rebuild writes back the bytes it
 *   read, and every round time an author types (`0.5`, `0.2`). ⚠️ Unchanged is
 *   not the same as stored below: `0.2` is stored at 0.20000000298023224, later
 *   than 0.2, exactly as it is when the editor writes it. That is the format's
 *   own spelling of a round time, and stepping it down would rewrite the
 *   editor's bytes to repair a difference no rigc-built sample grid has at that
 *   time (`S91` in `selftest.ts` is where the gate learned to pose such a key).
 * - **A time off that grid** — `2/12` computed in doubles, a lag or stagger
 *   added to a key — steps to the **largest float32 not above it**, and is
 *   emitted as that float's name. So the float the runtime stores is never
 *   later than the time the author meant. The text may read a hair above the
 *   double it came from (the shortest name of a float is anywhere in its
 *   interval); what is stored is the float, which is below.
 *
 * This is not a second rounding of an emitted number: a time is quantised here
 * once, and `f32` of the result returns it unchanged.
 *
 * ## What it means for Rule 4
 *
 * `checkKeyTime` compares the float a key is stored at, and its tolerance is
 * one float32 step at the duration — `float32Step`, the same function `A09`
 * adds when it re-checks the rule on an emitted file. The fixed 1e-6 epsilon
 * that stood here was a step of `r6`'s grid, and that grid is gone.
 */
export function keyTime(n: number): number {
  const f = Math.fround(n);
  // A finite double can round to +Infinity after lag or stagger. Flooring
  // that float would silently turn the overflow into a key at FLOAT32_MAX.
  if (!Number.isFinite(f)) refuseNumbersTheFileCannotCarry(n, 'key time', () => 'the effective time');
  const named = f32(n);
  if (named === n) return named;
  // f32 spells the float n rounds to. Only a step down needs a new spelling.
  return f > n ? f32(float32Below(f)) : named;
}

/**
 * Rule 4, per timeline: no key may land past the animation's declared duration.
 *
 * Rule 4 itself compares one number per animation — the largest key time across
 * every track — so a single track sitting on the declared duration answers for
 * all of them, and a key past the end on some *other* track is invisible to it.
 * That is exactly how rung 6 lost a one-frame attachment reveal.
 *
 * ⚠️ It compares the float a key is **stored** at, not the authored time and not
 * the emitted double: the stored float is the one a player samples. A key that
 * names a float can be stored up to half a step past its own double — `0.2` is
 * — so the tolerance is one float32 step at the duration (`float32Step`), which
 * is the most a correct key placed ON the duration can overshoot it by. Anything
 * further past was authored there: rung 6's 4 dp rounding put a key 3.3e-5 s
 * past a 68/12 s duration, about 70 steps of the float at 5.67 s.
 *
 * This is a refusal rather than an assertion because the key is the thing to
 * change and the motion spec is the file it lives in: the message has to name
 * the track and the key, and by gate time both are gone — the emitted skeleton
 * carries no declared duration at all, which is why Rule 4 exists.
 */
export function checkKeyTime(where: string, time: number, authored: number, duration: number): void {
  const past = Math.fround(time) - duration;
  if (past <= float32Step(duration)) return;
  const at = time === authored ? `${time}s` : `t=${authored}, ${time}s after lag/stagger`;
  throw new CompileError(
    `${where}: key at ${at} is ${f32(past)}s past the declared duration ${duration}s — nothing that plays this ` +
      `animation for the duration it declares ever reaches it. Move the key to ${duration}, or declare the ` +
      `duration you meant.`, 'CE_COMPILE_KEY_AFTER_DURATION',
  );
}
