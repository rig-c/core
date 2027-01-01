import { CoreInputError } from '../../core/index/schema.ts';
import type { SurveySlider } from '../../deformstructure.ts';
import { DIAL_FIELDS, type DialField, type DialSession } from '../types.ts';

/** The rig-spec spelling of each local field, which is the name a report prints. */
export const DIAL_PROPERTY: Record<DialField, string> = {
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
export interface DialDiscovery {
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
 * One field's probe: how far one step of it moved the reading, and the two points
 * of the affine map that step traced.
 */
export interface DialProbe {
  field: DialField;
  response: number;
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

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
export const DIAL_PROBE_MARGIN = 1e3;

/** Measure the reader's response to each field and settle the drive against the artifact. */
export function discoverDial(
  session: DialSession,
  slider: SurveySlider,
  boneName: string,
  requireSettled: boolean,
): { discovery: DialDiscovery; chosen: DialProbe; statedMap: DialProbe | null } | null {
  // ⚠️ Every field is kept, the dead ones included, because the ARTIFACT may name
  // one of them: a reach comparison needs the map of the field the skeleton
  // declares even when that field moves the reading by nothing at all (#427).
  const all: DialProbe[] = [];
  for (const field of DIAL_FIELDS) {
    const step = dialStep(field);
    const base = session.base(field);
    const v0 = session.at(field, base).read;
    // A non-finite setup reading cannot establish a drive. Treating it as a
    // flat dial would send this animation through the track frame instead.
    if (!Number.isFinite(v0)) {
      const stated = slider.stated;
      const property = stated === null ? slider.reader : DIAL_PROPERTY[stated];
      const space = slider.local ? 'local' : 'world';
      throw new CoreInputError(`slider "${slider.name}" reads non-finite setup value ${v0} from ${boneName}.${property} (${space})`);
    }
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
  const statedMap = stated === null ? null : (all.find((p) => p.field === stated) ?? null);
  return { discovery, chosen, statedMap };
}
