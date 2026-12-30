import type { SurveySkin, SurveySlider, SurveyStructure } from '../deformstructure.ts';
import {
  type DeformReach,
  type DialSpan,
  type DeformDialTie,
  type DeformDialDispute,
  type DeformDial,
  type DeformKeyMeasure,
  DIAL_FIELDS,
  type DialField,
  type SurveyPose,
  type SurveyPoser,
} from './types.ts';

// ---------------------------------------------------------------------------
// Which frame a key is posed in — issue #407
// ---------------------------------------------------------------------------

/** The rig-spec spelling of one of those, which is the name a report prints. */
const DIAL_PROPERTY: Record<DialField, string> = {
  rotation: 'rotate',
  x: 'x',
  y: 'y',
  scaleX: 'scaleX',
  scaleY: 'scaleY',
  shearY: 'shearY',
};

/**
 * How far a field is nudged to find out whether it moves the slider's time.
 *
 * A scale is a multiplier around 1 and the others are degrees or units around 0,
 * so one step of each is a different size. The number only has to be large enough
 * that the resulting change in the property is not float noise and small enough
 * not to wrap a rotation: any value in between gives the same answer, because
 * every one of these readers is affine in its own field at a fixed parent pose.
 */
function dialStep(field: DialField): number {
  return field === 'scaleX' || field === 'scaleY' ? 0.25 : 1;
}

/**
 * How the artifact's answer and the probe's answer settled (issue #419).
 *
 * - `agreed` — one field responds decisively and it is the reader's own. Every
 *   rig in the gallery and every `local: true` slider.
 * - `settled` — the probe was **not** decisive (two or more fields within
 *   `DIAL_PROBE_MARGIN` of each other) and the reader's own field is one of them,
 *   so the artifact broke the tie. Real: a `FromX` slider under `local: false` on
 *   a bone whose parent is at 45° is driven exactly equally by local `x` and
 *   local `y`, and letting list order decide between them would be the same
 *   silent arbitrariness #419 was filed on.
 * - `disagreed` — the field that moves the reading is not the reader's own field.
 *   Also real: the same slider with the parent at 90° is moved by local `y` alone
 *   and not at all by local `x`. The probe wins the drive, because it is the one
 *   that measured something, and the disagreement is printed rather than resolved.
 */
type DialVerdict = 'agreed' | 'settled' | 'disagreed';

/** The two answers, what they were, and how they settled. */
interface DialDiscovery {
  /** The reader's own field, off the artifact. `null` on a reader not known here. */
  stated: DialField | null;
  /** What the artifact's reader is called, for a report that has to name it. */
  reader: string;
  /** The field the solve drives. Always one the probe measured a response on. */
  drive: DialField;
  /** What one step of that field moved the reading by. */
  driveResponse: number;
  /**
   * The other fields inside `DIAL_PROBE_MARGIN` of the winner — the ones that
   * stopped the probe being decisive. Empty whenever it was.
   */
  rivals: Array<{ field: DialField; response: number }>;
  /** What the reader's OWN field responded, when it is not the one driven. */
  statedResponse: number | null;
  verdict: DialVerdict;
}

/**
 * A slider whose animation is being posed, with everything the inversion needs
 * measured off the runtime rather than assumed.
 */
export interface DialPlan {
  slider: SurveySlider;
  reach: DeformReach;
  /**
   * The probe's tie, when it had one — the survey collects these so a `build`
   * sees them and not only `explain` (issues #419, #427).
   */
  tie: DeformDialTie | null;
  /** The two answers and their two reaches, when they named different fields. */
  dispute: DeformDialDispute | null;
  /**
   * The bone field that drives it, or `null` on a bone-less slider — whose time
   * IS its pose value and is set directly.
   */
  field: DialField | null;
  /** Two points of the affine map `local field -> property value`, from probes. */
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  /**
   * The ARTIFACT's own field as a map of its own, kept only on a disputed dial
   * (issue #427).
   *
   * ⭐ It is what lets `DeformDialDispute.outside` be **posed** rather than
   * predicted: the survey builds a second plan out of it and runs the same
   * `poseDial` the real frames go through, so "no settable value of `knob.x`
   * reaches t=0.5s" is a measurement taken against spine-core and not an
   * inference off an interval.
   */
  statedMap: DialProbe | null;
}

/**
 * One field's probe: how far one step of it moved the reading, and the two points
 * of the affine map that step traced.
 */
interface DialProbe {
  field: DialField;
  response: number;
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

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

/**
 * How far the largest probe response has to clear the runner-up before the probe
 * alone is allowed to name the field the solve drives (issue #419).
 *
 * ⭐ **A ratio, so it carries no units and no fixture's scale.** What it separates
 * was measured rather than assumed, on this file's own probe:
 *
 * | reading | field | response to one step | ratio to the winner |
 * | --- | --- | --- | --- |
 * | `FromScaleX`, world, plain parent | `scaleX` | 2.5e-1 | — |
 * | | `rotation` | 4.0e-10 (float noise in `sqrt(a²+c²)`) | 6.2e8 |
 * | `FromX`, world, parent at 90° | `y` | 1.0 | — |
 * | | `x` | 4.6e-8 (float noise) | 2.2e7 |
 * | `FromScaleX`, world, parent scaled 2×1 | `scaleX` | 5.0e-1 | — |
 * | | `rotation` | 2.3e-4 (**real**, not noise) | 2.2e3 |
 * | `FromX`, world, parent at 45° | `x` | 7.07e-1 | — |
 * | | `y` | 7.07e-1 (**real**, and exactly equal) | 1.0 |
 *
 * So 1e3 sits between the smallest genuine secondary dependency measured (2.2e3)
 * and the largest float-noise ratio (2.2e7), with four orders of headroom on the
 * side that matters. ⚠️ It is not a noise threshold and must not be read as one:
 * a rig with a heavier parent scale pushes that 2.2e3 down through it, and what
 * happens then is not a wrong answer but an *ambiguous* one — which this file
 * reports and the artifact settles, below.
 */
const DIAL_PROBE_MARGIN = 1e3;

/**
 * The largest magnitude the solve will drive a bone field to (issue #419).
 *
 * 🚨 **This is the bound that replaces "gave up at 4.9e9".** A dial figure is an
 * instruction — *set `knob.scaleX` to this* — and past 2²⁴ a float32 cannot hold
 * two consecutive integers apart, so a number up there is not one an author can
 * set and read back; the emitted skeleton, which rounds to six decimals, has lost
 * the precision long before. A drive the mapping asks for beyond this is
 * therefore **not posed**: the bone stops at the bound, the runtime lands on some
 * other time, and the key is reported unreachable with the ask and the bound both
 * named — never printed as if it were advice.
 *
 * The runaway #419 was filed on reached 1.2e9, 2.5e9 and 4.9e9, all two orders
 * above this, and every dial `gallery/look` and the DW fixtures ask for is under
 * 200.
 */
const DIAL_DRIVE_LIMIT = 2 ** 24;

/**
 * Every way each animation is reached, keyed by animation name.
 *
 * A `null` entry in the returned list is the track — the frame every animation
 * had before #407 — and it is what an animation NO slider applies gets. An
 * animation a slider applies gets one plan per slider and no track entry, on
 * spine-core's own statement that *"slider animations are designed to be applied
 * by slider constraints rather than on their own"*
 * (`SkeletonData.findSliderAnimations`).
 *
 * ⚠️ A slider **muted at setup** applies nothing: `Slider.update` returns before
 * it reads the bone when `mix` is 0. So it is not a way in, and its animation
 * keeps the track frame — which is the older idiom of muting at setup and keying
 * `slider.<name>.mix` from a playing animation, where the frame the deform keys
 * actually occur in is that playing animation's, and rigc has no way to know
 * which one that is.
 *
 * ⚠️ **Per skin, because whether a slider runs at all is per skin** (#583). A
 * `skinRequired` slider is out of the update cache under every skin that does
 * not list it, and a slider on a `skinRequired` bone reads a world property that
 * nothing moves there — so the same constraint plans differently depending on
 * what the skeleton is wearing, and the answer that matters is the one under the
 * skin holding the mesh being measured.
 */
export function reachesOf(structure: SurveyStructure, skin: SurveySkin | null, poser: SurveyPoser): Map<string, Array<DialPlan | null>> {
  const out = new Map<string, Array<DialPlan | null>>();
  for (const anim of structure.animations) out.set(anim.name, []);
  for (const slider of structure.sliders) {
    if (slider.mix === 0) continue;
    const list = out.get(slider.animation);
    if (list === undefined) continue;
    const plan = planDial(poser, skin, slider);
    if (plan !== null) list.push(plan);
  }
  for (const list of out.values()) if (list.length === 0) list.push(null);
  return out;
}

/**
 * Find which local field of the driving bone moves a slider's time, and read the
 * affine map from that field to the property value off two probes.
 *
 * ⭐ **Probed rather than tabulated.** How a `FromProperty` turns a bone into a
 * number is spine-core's business, and under `local: false` it goes through the
 * world transform — so a table of that here would be a second copy of the
 * runtime's arithmetic AND a claim about parents this file has no business
 * making. Calls to `data.property.value` — the same call `Slider.update` makes,
 * with the same all-zero offsets — say it instead, and every one of the six
 * readers is affine in its own field at a fixed parent pose, so two points of the
 * winner are the whole map.
 *
 * 🚨 **What the probe is NOT allowed to do is stop at the first field that
 * moves** (issue #419). A world scale is read as `sqrt(a² + c²)`; perturbing
 * `rotation` changes `a` and `c` by amounts that do not cancel in floating point,
 * `rotation` is probed first, and every world `scaleX` / `scaleY` / `shearY`
 * slider was therefore reported as `rotate` — and then solved through a field
 * whose response to it is 4e-10, which is how a drive reached 4.9e9. So:
 *
 *  1. **every** field is probed and they are ranked by response;
 *  2. the winner has to clear the runner-up by `DIAL_PROBE_MARGIN` to be called
 *     decisive — a tie is a real thing (a `FromX` slider on a bone whose parent
 *     is at 45° is moved exactly equally by local `x` and local `y`) and letting
 *     `DIAL_FIELDS`'s order settle it silently is the same defect one step over;
 *  3. and the answer is cross-checked against the **artifact** — spine-core's own
 *     reader class, which is what the parser built out of the rig spec's
 *     `property`. That is what the report names, it settles a tie the probe could
 *     not, and where the two genuinely differ the report says so by name.
 *
 * ⛔ Nothing here falls back to `rotation`, or to any field, when the search does
 * not settle. Two answers that disagree are two answers, printed.
 */
export function planDial(poser: SurveyPoser, skin: SurveySkin | null, slider: SurveySlider, requireSettled = false): DialPlan | null {
  const boneName = slider.bone ?? '?';
  const where = slider.local ? ' (local)' : ' (world)';
  const reach = (discovery: DialDiscovery | null): DeformReach => {
    if (discovery === null) {
      return {
        kind: 'slider',
        slider: slider.name,
        bone: slider.bone,
        property: null,
        drive: null,
        local: slider.local,
        label: `applied by slider "${slider.name}" at its own time`,
      };
    }
    // The name comes off the artifact whenever the artifact has one. A reader
    // this file does not know is named by its class rather than by a guess.
    const property = discovery.stated === null ? discovery.reader : DIAL_PROPERTY[discovery.stated];
    const drive = discovery.stated === discovery.drive ? null : DIAL_PROPERTY[discovery.drive];
    return {
      kind: 'slider',
      slider: slider.name,
      bone: slider.bone,
      property,
      drive,
      local: slider.local,
      label:
        `applied by slider "${slider.name}" off ${boneName}.${property}${where}` +
        dialDiscoveryClause(discovery, boneName),
    };
  };
  // The bone-less form: `Slider.update` leaves `p.time` alone, so the dial IS the
  // pose value and the map is the identity.
  if (slider.bone === null) {
    return { slider, reach: reach(null), tie: null, dispute: null, field: null, u0: 0, v0: 0, u1: 1, v1: 1, statedMap: null };
  }
  const session = poser.dial(skin, slider);
  if (session === null || !session.hasBone) return null;
  // ⚠️ Every field is kept, the dead ones included, because the ARTIFACT may name
  // one of them: a reach comparison needs the map of the field the skeleton
  // declares even when that field moves the reading by nothing at all (#427).
  const all: DialProbe[] = [];
  for (const field of DIAL_FIELDS) {
    const step = dialStep(field);
    const base = session.base(field);
    const v0 = session.at(field, base).read;
    const v1 = session.at(field, base + step).read;
    all.push({ field, response: Math.abs(v1 - v0), u0: base, v0, u1: base + step, v1 });
  }
  const probes = all.filter((p) => Number.isFinite(p.response) && p.response !== 0);
  // Nothing moves it: a bone another constraint pins, or a reader that cannot see
  // this bone at all. A37 owns the `scale: 0` shape of the same silence.
  if (probes.length === 0) return null;
  // ⚠️ A stable sort on a strict comparison, so an exact tie keeps `DIAL_FIELDS`'s
  // order and the tie is DETECTED below rather than decided here. A comparator
  // that broke ties would put the arbitrary choice back where nothing sees it.
  probes.sort((a, b) => b.response - a.response);
  const winner = probes[0];
  const stated = slider.stated;
  const leaders = probes.filter((p) => p.response * DIAL_PROBE_MARGIN >= winner.response);
  const decisive = leaders.length === 1;
  if (requireSettled && !decisive && !leaders.some((p) => p.field === stated)) return null;
  const chosen = decisive || stated === null ? winner : (leaders.find((p) => p.field === stated) ?? winner);
  const verdict: DialVerdict = chosen.field === stated ? (decisive ? 'agreed' : 'settled') : 'disagreed';
  const discovery: DialDiscovery = {
    stated,
    reader: slider.reader,
    drive: chosen.field,
    driveResponse: chosen.response,
    rivals: leaders.filter((p) => p.field !== chosen.field).map((p) => ({ field: p.field, response: p.response })),
    statedResponse:
      stated === null || stated === chosen.field ? null : (all.find((p) => p.field === stated)?.response ?? 0),
    verdict,
  };
  // 🔒 A tie and a disagreement are built as two different things, because they
  // ARE two different things: a tie has one belief the artifact broke, and a
  // disagreement has two that have to be compared. Folding them into one record
  // with a `verdict` field is how a report comes to say "disagreed" about
  // legitimate geometry (issues #419, #427).
  const statedMap = stated === null ? null : (all.find((p) => p.field === stated) ?? null);
  const tie: DeformDialTie | null =
    verdict !== 'settled'
      ? null
      : {
          slider: slider.name,
          bone: boneName,
          drive: DIAL_PROPERTY[chosen.field],
          driveResponse: chosen.response,
          rivals: discovery.rivals.map((r) => ({ field: DIAL_PROPERTY[r.field], response: r.response })),
        };
  const dispute: DeformDialDispute | null =
    verdict !== 'disagreed'
      ? null
      : {
          slider: slider.name,
          bone: boneName,
          stated: stated === null ? discovery.reader : DIAL_PROPERTY[stated],
          statedResponse: discovery.statedResponse,
          statedReach: statedMap === null ? null : dialReachOf(slider, statedMap),
          drive: DIAL_PROPERTY[chosen.field],
          driveResponse: chosen.response,
          driveReach: dialReachOf(slider, chosen),
          outside: [],
        };
  return {
    slider,
    reach: reach(discovery),
    tie,
    dispute,
    field: chosen.field,
    u0: chosen.u0,
    v0: chosen.v0,
    u1: chosen.u1,
    v1: chosen.v1,
    statedMap: dispute === null ? null : statedMap,
  };
}

/**
 * The part of an animation's own `0..duration` one field of the driving bone can
 * select, or `null` when it can select none of it (issue #427).
 *
 * ⭐ **Closed form, and exact against the thing that decides.** `poseDial` refuses
 * outright a drive whose magnitude exceeds `DIAL_DRIVE_LIMIT`, and the two maps
 * between a field and a time are both affine — the probe's `field -> value`, and
 * `Slider.update`'s own `value -> time` inverted. So the times a *settable* value
 * of this field asks for are an interval, and its two ends are `±DIAL_DRIVE_LIMIT`
 * put through both. A field that moves the reading by nothing gives a single
 * point, which is the honest answer for it: the setup time and no other.
 *
 * ⚠️ It is a statement about what can be **asked for**, not about what the runtime
 * then does with it — `FromRotate`'s `[0, 360)` wrap can refuse a time this
 * interval contains. That is why the frames a disputed dial could not have posed
 * are POSED rather than read off here.
 */
function dialReachOf(slider: SurveySlider, map: DialProbe): DialSpan | null {
  const timeAt = (u: number): number => {
    const value = map.v0 + ((u - map.u0) * (map.v1 - map.v0)) / (map.u1 - map.u0);
    return slider.to + (value - slider.from) * slider.scale;
  };
  const ends = [timeAt(-DIAL_DRIVE_LIMIT), timeAt(DIAL_DRIVE_LIMIT)];
  if (!ends.every((t) => Number.isFinite(t))) return null;
  const lo = Math.max(0, Math.min(ends[0], ends[1]));
  const hi = Math.min(slider.duration, Math.max(ends[0], ends[1]));
  return lo <= hi ? { lo, hi } : null;
}

/**
 * The clause the frame line carries when the two answers did not simply agree —
 * empty on every rig where they did, which is every one in the gallery.
 *
 * ⭐ It names both answers and both responses, because "the probe and the file
 * disagree" without the numbers is a sentence an author cannot act on.
 */
function dialDiscoveryClause(discovery: DialDiscovery, bone: string): string {
  if (discovery.verdict === 'agreed') return '';
  const drive = `${bone}.${DIAL_PROPERTY[discovery.drive]} ${discovery.driveResponse.toExponential(3)}`;
  if (discovery.verdict === 'settled') {
    const rivals = discovery.rivals
      .map((r) => `${bone}.${DIAL_PROPERTY[r.field]} ${r.response.toExponential(3)}`)
      .join(', ');
    return (
      `, driven through ${bone}.${DIAL_PROPERTY[discovery.drive]} — the probe did not settle that on its own ` +
      `(${drive} against ${rivals}, inside the ${DIAL_PROBE_MARGIN}x margin), so the skeleton's own reader broke ` +
      'the tie'
    );
  }
  const statedName = discovery.stated === null ? discovery.reader : `${bone}.${DIAL_PROPERTY[discovery.stated]}`;
  const statedAt =
    discovery.statedResponse === null ? 'which this file does not know' : `which moves it by ${discovery.statedResponse.toExponential(3)}`;
  return (
    `, driven through ${bone}.${DIAL_PROPERTY[discovery.drive]} — the probe moves the reading by ${drive} while ` +
    `the skeleton says the reader is ${statedName}, ${statedAt}. The two disagree and both are reported: the ` +
    'drive is the one that measurably moves the reading'
  );
}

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
  const runaway = !Number.isFinite(asked) || Math.abs(asked) > DIAL_DRIVE_LIMIT;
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

/**
 * Why no dial value selects this key's time, in the one sentence A39's stats
 * line, its SKIP reason and the `DEFORM` block all print (issue #407).
 *
 * ⭐ One sentence, three readers, for the reason the whole of this file is one
 * survey: a report and a gate that describe the same key differently are two
 * derivations, and the one that drifts is the one nobody exits non-zero on.
 * Empty on a key that IS reachable, so a caller cannot print it by accident.
 */
export function unreachableWhy(key: DeformKeyMeasure): string {
  const dial = key.dial;
  if (dial === null || !dial.unreachable) return '';
  const driven =
    key.reach.bone === null
      ? `slider "${key.reach.slider}"'s own time`
      : `${key.reach.bone}.${key.reach.property} (${key.reach.local ? 'local' : 'world'})`;
  // 🚨 The runaway, named with both numbers instead of printed as a dial (issue
  // #419). This comes first because it is a different fact from the one below: the
  // bone was never put where the mapping asked, so what the runtime applied is the
  // clamp's time and says nothing about whether the key is otherwise reachable.
  if (dial.beyondLimit !== null) {
    const field = key.reach.drive ?? key.reach.property;
    return (
      `the dial for t=${key.time}s is out of bounds: slider "${key.reach.slider}" maps that time back to ` +
      `${dial.value.toFixed(6)}, which needs ${key.reach.bone}.${field} at ${dial.beyondLimit.toExponential(4)} — ` +
      `past the ±${DIAL_DRIVE_LIMIT} this solve will drive a bone field to. Past 2^24 a float32 no longer holds ` +
      'two consecutive integers apart, so a figure up there is not a value anybody can set and read back. The ' +
      'bone was left at its setup value rather than driven there, so what was posed is the setup frame and not ' +
      `the one that mapping names — the runtime applied ${dial.applied.toFixed(6)}s against the ` +
      `${dial.wanted.toFixed(6)}s wanted`
    );
  }
  // The one reader that cannot produce a value it is asked for, named where an
  // author will meet it: a WORLD rotation is an `atan2` ending in
  // `if (value < 0) value += 360`, so **[0, 360) is the whole of its range** and
  // `"local": true` is the fix (issue #405).
  //
  // ⚠️ Both ends, not just the low one — a range running past 360° dies in
  // exactly the way one dipping below 0° does. The compiler refuses both since
  // issue #417 (it refused only the low end when #405 landed), so a rig spec in
  // this repository cannot ask for either. This clause is still not redundant:
  // an artifact reaching the gate from the editor, a hand edit or an older rigc
  // can carry a dead range, and the artifact is what this file reads.
  const wrap =
    key.reach.property === 'rotate' && !key.reach.local && (dial.value < 0 || dial.value >= 360)
      ? '. A world rotation is read through `FromRotate.value`, an `atan2` ending `if (value < 0) value += 360`, ' +
        'so its whole range is [0, 360) and a driving value outside that is one the runtime never produces — ' +
        '`"local": true` on the slider reads the bone\'s own rotation signed and unwrapped'
      : '';
  return (
    `no value of ${driven} selects t=${key.time}s: slider "${key.reach.slider}" maps that time back to ` +
    `${dial.value.toFixed(6)}, and driven there the runtime applies the animation at ${dial.applied.toFixed(6)}s ` +
    `rather than ${dial.wanted.toFixed(6)}s${wrap}`
  );
}
