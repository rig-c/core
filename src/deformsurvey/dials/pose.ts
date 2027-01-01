import { CoreInputError } from '../../core/index/schema.ts';
import type { SurveySkin, SurveySlider } from '../../deformstructure.ts';
import type { DeformDial, SurveyPose, SurveyPoser } from '../types.ts';
import { DIAL_DRIVE_LIMIT } from './limits.ts';
import type { DialPlan } from './plan.ts';

/**
 * How near the wanted time the runtime has to land before the dial is called
 * good, in seconds.
 *
 * Nothing is being tuned here: on an affine reader the residual is float64 noise
 * — 1e-15 on `gallery/look` — and the two failures this separates it from are
 * both *gross*. `FromRotate`'s wrap moves the value by 360, so the time moves by
 * `360 · scale`; `Math.max(0, time)` moves it by the whole of whatever was
 * negative. There is nothing measured between the two.
 */
export const DIAL_TIME_EPSILON = 1e-6;

/** How many secant steps the solve takes before it calls a time unreachable. */
const DIAL_SOLVE_STEPS = 4;

/** A posed frame and the dial that selected it, or `null` on a track frame. */
export interface PoseOfFrame {
  posed: SurveyPose;
  dial: DeformDial | null;
}

/**
 * What `Slider.update` stores in `SliderPose.time` for a wanted animation time.
 *
 * On a slider driven by a bone: the time wrapped into the animation under
 * `loop`, else held at 0 or above. Not assumed — `poseDial`'s step 3 reads
 * `SliderPose.time` off the skeleton each time it poses a dial and compares
 * it with this, and a disagreement is reported, never absorbed. It is stated at all because that
 * verification compares against what the runtime STORED and not against what
 * was asked for. ⚠️ `loop` on a zero-length animation gives NaN here exactly
 * as it does there, which is `A37_SLIDER_CONSTRAINT_EFFECTIVE`'s refusal.
 */
function sliderTimeFor(slider: SurveySlider, time: number): number {
  if (slider.bone === null) return time;
  if (slider.loop) return slider.duration + (time % slider.duration);
  return Math.max(0, time);
}

/**
 * The skeleton of `data` with `plan`'s slider applying its animation at `time`.
 *
 * Three steps, and each is answerable on its own:
 *
 *  1. **invert the mapping.** `Slider.update` computes
 *     `time = offset + (value − property.offset) · scale`, so the value that
 *     selects `time` is `property.offset + (time − offset) / scale`. This is the
 *     step the whole change is, and it is load-bearing rather than a hint —
 *     everything below aims at the `value` it names and nothing corrects it.
 *  2. **drive the bone until spine-core's own reader returns that value.**
 *     Through the affine map `planDial` measured; a secant closes any residual.
 *     ⚠️ It converges on the VALUE and never on the time, which is what keeps
 *     step 1 checkable: a solve aimed at the time would quietly absorb a wrong
 *     sign or a dropped offset in the inversion and pose the right frame off the
 *     wrong arithmetic — measured, it does exactly that — so the dial the report
 *     prints would be a number no author could use. Aimed at the value, a wrong
 *     inversion drives the bone somewhere else and step 3 says so.
 *  3. **check the runtime agrees.** `SliderPose.time` off the posed skeleton
 *     against `sliderTimeFor` — spine-core's answer, not this function's. A time
 *     no dial value selects is reported and never guessed at.
 */
export function poseDial(poser: SurveyPoser, skin: SurveySkin | null, plan: DialPlan, time: number): PoseOfFrame {
  const slider = plan.slider;
  if (!Number.isFinite(time)) {
    throw new CoreInputError(`slider "${slider.name}" cannot pose animation "${slider.animation}" at non-finite time ${time}`);
  }
  const wanted = sliderTimeFor(slider, time);
  const value = plan.field === null ? time : slider.from + (time - slider.to) / slider.scale;
  const session = poser.dial(skin, slider);
  if (session === null) return { posed: poser.track(skin, slider.animation, time), dial: null };
  /** Pose with the driving field at `candidate`, and read both sides back. */
  const field = session.hasBone ? plan.field : null;
  const at = (candidate: number): { read: number; applied: number } => session.at(field, candidate);
  /** The affine first guess, and what it is judged against. */
  const asked = plan.u0 + ((value - plan.v0) * (plan.u1 - plan.u0)) / (plan.v1 - plan.v0);
  // 🚨 The bound, and it is on the drive the answer is READ off, not on the
  // arithmetic that got there (issue #419). Two different things wanted bounding
  // and they want it differently:
  //
  //  - **the mapping's own ask.** A map measured through a field the reading
  //    barely moves inverts to nonsense — this is #419's own case, where a world
  //    scale solved through `rotation` asked for 4.9e9 — and that is the frame
  //    the report would print as advice. Out of bounds, it is not posed at all:
  //    the bone stays at the setup value of its field, the key is unreachable,
  //    and `unreachableWhy` names the ask and the bound.
  //  - **a secant step.** The loop below is a search and a search may step
  //    anywhere; a step out of bounds is a step this stops taking, not a verdict.
  //    `FromRotate`'s wrap sends one there routinely on a rig whose real defect is
  //    the wrap, and reporting the bound instead of the wrap would swap a
  //    diagnosis for a symptom.
  // A bone-less slider writes the key's stored time directly.
  const runaway = plan.field !== null && (!Number.isFinite(asked) || Math.abs(asked) > DIAL_DRIVE_LIMIT);
  const first = runaway ? plan.u0 : asked;
  const near = 1e-9 * (1 + Math.abs(value));
  let u = first;
  let got = at(u);
  // Zero iterations on every affine reader, which is all six of them at a fixed
  // parent pose. The loop is here for the one that is not — `FromRotate` under
  // `local: false`, whose `[0, 360)` wrap is a step in the middle of the range —
  // and where it fails to close, the naive drive is what gets posed and reported,
  // because "the bone put where the mapping says" is the frame an author can act
  // on and a wandered secant point is not.
  let pu = first === plan.u0 ? plan.u1 : plan.u0;
  let pv = Number.NaN;
  for (let step = 0; !runaway && step < DIAL_SOLVE_STEPS && Math.abs(got.read - value) > near; step++) {
    if (!Number.isFinite(pv)) pv = at(pu).read;
    if (pv === got.read || !Number.isFinite(pv) || !Number.isFinite(got.read)) break;
    const next = u + ((value - got.read) * (u - pu)) / (got.read - pv);
    if (!Number.isFinite(next) || Math.abs(next) > DIAL_DRIVE_LIMIT) break;
    pu = u;
    pv = got.read;
    u = next;
    got = at(u);
  }
  if (Math.abs(got.read - value) > near && u !== first) {
    u = first;
    got = at(u);
  }
  return {
    posed: session.pose(),
    dial: {
      value,
      driven: u,
      beyondLimit: runaway ? asked : null,
      applied: got.applied,
      wanted,
      // ⚠️ A drive the bound refused is unreachable WHATEVER the runtime then
      // landed on. Nothing was posed where the mapping asked, so a time that
      // happens to match is a coincidence of the setup pose and not a measurement.
      unreachable: runaway || !(Math.abs(got.applied - wanted) <= DIAL_TIME_EPSILON),
    },
  };
}
