import type { SurveySkin, SurveySlider, SurveyStructure } from '../../deformstructure.ts';
import type { DeformDialDispute, DeformDialTie, DeformReach, DialField, DialSpan, SurveyPoser } from '../types.ts';
import { DIAL_PROPERTY, discoverDial, type DialDiscovery, type DialProbe } from './discovery.ts';
import { dialDiscoveryClause } from './diagnostics.ts';
import { DIAL_DRIVE_LIMIT } from './limits.ts';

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
  const found = discoverDial(session, slider, boneName, requireSettled);
  if (found === null) return null;
  const { chosen, discovery, statedMap } = found;
  const { stated, verdict } = discovery;
  // 🔒 A tie and a disagreement are built as two different things, because they
  // ARE two different things: a tie has one belief the artifact broke, and a
  // disagreement has two that have to be compared. Folding them into one record
  // with a `verdict` field is how a report comes to say "disagreed" about
  // legitimate geometry (issues #419, #427).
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
