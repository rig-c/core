import type { SurveyDeformTimeline, SurveyMesh, SurveySkin, SurveyStructure } from '../deformstructure.ts';
import type { DeformReach, DeformDialTie, DeformDialDispute, DeformKeyMeasure, DeformSpan, DeformSurvey, SurveyPoser } from './types.ts';
import { type DialPlan, DIAL_TIME_EPSILON, reachesOf, type PoseOfFrame, poseDial } from './dials.ts';
import { type PosedFrame, measurePosed } from './frame.ts';
import { scanDeformSpan } from './spans.ts';
import { checkTriangleIndices } from './triangles.ts';

/** The reach every animation has when no slider applies it. */
const TRACK_REACH: DeformReach = {
  kind: 'track',
  slider: null,
  bone: null,
  property: null,
  drive: null,
  local: false,
  label: 'played on a track',
};

/**
 * The survey through one reader and one poser (issues #969, #1019):
 * `surveyDeformKeys`' whole body, with the skeleton's structure — its
 * timelines, keys, curves, sliders and skins — read through `structure`
 * (`../deformstructure.ts`), and every pose taken through `poser`. The two come
 * in pairs: spine-core's reading of the Spine skeleton with spine-core's
 * poses, or the model document's with the core's.
 */
export function surveyWith(structure: SurveyStructure, exempt: ReadonlySet<string>, poser: SurveyPoser): Omit<DeformSurvey, 'source'> {
  const keys: DeformKeyMeasure[] = [];
  const spans: DeformSpan[] = [];
  const exempted = new Set<string>();
  const notAMesh = new Set<string>();
  let timelines = 0;
  let trianglesMeasured = 0;
  let collapsedTotal = 0;
  let notDrawn = 0;
  let notDrawnReversed = 0;
  let notReachable = 0;
  let notReachableReversed = 0;
  let spansNotScanned = 0;
  const dialTies: DeformDialTie[] = [];
  const dialDisputes: DeformDialDispute[] = [];
  /**
   * `reachesOf` under one skin, computed once per skin the survey reaches.
   *
   * ⚠️ Keyed on the skin's HANDLE, which is what `placementOf` recovered — one
   * per skin, whichever reader made it. A map keyed on the name would fold two
   * same-named skins into one entry and hand the second one the first's plans
   * (#583).
   */
  const reachCache = new Map<SurveySkin | null, Map<string, Array<DialPlan | null>>>();
  const reachesUnder = (skin: SurveySkin | null): Map<string, Array<DialPlan | null>> => {
    const already = reachCache.get(skin);
    if (already !== undefined) return already;
    const built = reachesOf(structure, skin, poser);
    reachCache.set(skin, built);
    return built;
  };
  /**
   * Sliders whose tie or dispute is already in the rollup, by name.
   *
   * A slider used to be planned once per animation and therefore reported once.
   * It is now planned once per (animation, skin) — so the guard keeps the rollup
   * at one line per slider, and it loses nothing: a slider the skins do not
   * touch (`skinRequired` false, and a driving bone that is active under every
   * skin) probes identically under all of them, and one they do touch is
   * `active` under exactly the one skin that lists it, because a rig spec is
   * refused for putting a constraint or a bone in two skins.
   */
  const dialsReported = new Set<string>();
  for (const anim of structure.animations) {
    /**
     * What each of this animation's deform timelines is, and which skin holds
     * its attachment — settled in one pass, BEFORE the frames loop (issue #583).
     *
     * 🚨 Once per timeline, not once per (timeline, skin, way-in). `timelines`,
     * `notAMesh` and `exempted` are counts of the animation's own contents, and
     * a skeleton with meshes in two skins would report each of them twice if the
     * tally sat inside the loops below.
     */
    const placed: Array<{
      timeline: SurveyDeformTimeline;
      attachment: SurveyMesh;
      triangles: ArrayLike<number>;
      slotName: string;
      placement: ReturnType<SurveyDeformTimeline['placement']>;
    }> = [];
    for (const timeline of anim.deforms) {
      timelines++;
      const attachment = timeline.mesh;
      const slotName = structure.slotName(timeline.slotIndex);
      // A bounding box, a clipping polygon and a path all have a vertex array
      // and NO triangles, so they have no winding to keep and no area to take a
      // ratio of. Saying nothing about them beats inventing a measurement.
      if (attachment === null) {
        notAMesh.add(`"${slotName}"`);
        continue;
      }
      if (exempt.has(slotName)) {
        exempted.add(`"${slotName}"`);
        continue;
      }
      const triangles = attachment.triangles;
      if (!triangles || triangles.length < 3) continue; // A04 owns a mesh with no triangles
      checkTriangleIndices(attachment);
      placed.push({
        timeline,
        attachment,
        triangles,
        slotName,
        placement: timeline.placement(),
      });
    }
    if (placed.length === 0) continue;
    // One pass per skin the animation's meshes live in, in the order its
    // timelines name them. Every rig rigc compiles today has exactly one, and
    // then this loop runs once and the keys come out in timeline order as they
    // always have.
    for (const skin of new Set(placed.map((p) => p.placement.holder))) {
      // One pass per way in (issue #407). The animations nothing applies get the
      // single track pass this loop has always been.
      for (const dials of reachesUnder(skin).get(anim.name) ?? [null]) {
        const poseFrame = (time: number): PoseOfFrame =>
          dials === null
            ? { posed: poser.track(skin, anim.name, time), dial: null }
            : poseDial(poser, skin, dials, time);
        const reach = dials === null ? TRACK_REACH : dials.reach;
        /**
         * The key times this plan actually **reached**, for the reach comparison
         * below (#427).
         *
         * ⚠️ A key the drive itself could not select is not in here. It is already
         * named on the stats line as `deformKeysUnreachable`, with the ask and the
         * bound, and the artifact's answer cannot reach it either — so listing it
         * as something the artifact's answer missed would count one defect twice
         * and inflate a disagreement with a frame the disagreement did not cost.
         */
        const posedTimes = new Set<number>();
        for (const { timeline, attachment, triangles, slotName, placement } of placed) {
          // Measured in the dress the format keys this timeline on, and only
          // there: a mesh in another skin is another skin's pose (issue #583).
          if (placement.holder !== skin) continue;
          const named = {
            animation: anim.name,
            skin: placement.skin,
            slot: slotName,
            attachment: attachment.name,
            placeholder: placement.placeholder,
          };
          /** The previous key's posed frame, kept so the span between them can be scanned. */
          let previous: PosedFrame | null = null;
          for (let frame = 0; frame < timeline.frames.length; frame++) {
            const time = timeline.frames[frame];
            const at = poseFrame(time);
            const frameMeasure = measurePosed(at.posed, time, timeline.slotIndex, attachment, triangles, reach, at.dial);
            // A key that draws no pixels — or one at a time no dial can select —
            // is measured and then left out of the totals, because those totals
            // are "what the gate ran on": A39 reads them onto its stats line and
            // the report's rollup has to match them.
            if (at.dial?.unreachable === true) {
              notReachable++;
              notReachableReversed += frameMeasure.measure.reversed.length;
            } else if (frameMeasure.measure.draw.blank === null) {
              trianglesMeasured += frameMeasure.measure.triangles;
              collapsedTotal += frameMeasure.measure.collapsed;
            } else {
              notDrawn++;
              notDrawnReversed += frameMeasure.measure.reversed.length;
            }
            keys.push({ ...named, key: frame, time, ...frameMeasure.measure });
            if (at.dial?.unreachable !== true) posedTimes.add(time);
            if (previous !== null) {
              // ⚠️ A span whose end is a frame the runtime cannot reach has no
              // interpolation to scan: the anchors it would solve the quadratic
              // over are two poses of some other time. Counted, never silent.
              if (at.dial?.unreachable === true || previous.measure.dial?.unreachable === true) {
                spansNotScanned++;
              } else {
                spans.push(
                  scanDeformSpan(
                    anim,
                    timeline,
                    attachment,
                    triangles,
                    named,
                    frame - 1,
                    previous,
                    frameMeasure,
                    poseFrame,
                  ),
                );
              }
            }
            previous = frameMeasure;
          }
        }
        // --- what the artifact's own answer could NOT have posed (issue #427) ---
        //
        // ⭐ Posed, not predicted. The survey builds a second plan out of the field
        // the SKELETON names and runs it through the same `poseDial` every real
        // frame goes through, so each entry is spine-core saying "no settable value
        // of this field lands me on that time" rather than this file inferring it
        // off an interval. Measured (#427): the list is empty whenever the two
        // answers reach the same span, and empty is the reading that says the
        // disagreement changed nothing about which frames were measured.
        //
        // 🚨 And nothing is reported at all about a dial that posed NOTHING — a
        // slider whose animation carries no deform timeline. `outside` would be
        // empty there for the one reason that must never print as agreement:
        // there were no frames to disagree about. A comparison of nothing and a
        // comparison that came out equal are the vacuous pass this file exists
        // to keep apart.
        if (posedTimes.size === 0) continue;
        // A plan is visited once per (animation, skin) — see `dialsReported` for
        // why one line per slider is the whole of it — so the two lists come out
        // in the skeleton's own constraint order.
        const alreadyReported = dials !== null && dialsReported.has(dials.slider.name);
        if (dials !== null) dialsReported.add(dials.slider.name);
        if (dials?.tie && !alreadyReported) dialTies.push(dials.tie);
        if (dials?.dispute && !alreadyReported) dialDisputes.push(dials.dispute);
        if (dials?.dispute && dials.statedMap !== null) {
          const shadow: DialPlan = {
            ...dials,
            field: dials.statedMap.field,
            u0: dials.statedMap.u0,
            v0: dials.statedMap.v0,
            u1: dials.statedMap.u1,
            v1: dials.statedMap.v1,
          };
          // ⚠️ The one time posing cannot answer: a field that moves the reading by
          // NOTHING has no map to invert, so `poseDial` divides by zero and calls
          // every time out of bounds — including the setup time, which that field
          // reaches by being left alone. The reach says which one that is, and it
          // is a single point. Nothing in spine-core 4.3 has been measured getting
          // here (a parent at exactly 90° still moves a world x reading by 2.3e-8),
          // and a report that over-stated a disagreement by one key would be the
          // false red this file has paid for twice.
          const flat = dials.statedMap.v1 === dials.statedMap.v0;
          const only = dials.dispute.statedReach;
          const outside = [...posedTimes]
            .filter((time) =>
              flat
                ? only === null || Math.abs(time - only.lo) > DIAL_TIME_EPSILON
                : poseDial(poser, skin, shadow, time).dial?.unreachable === true,
            )
            .sort((a, b) => a - b);
          dials.dispute.outside.push(...outside);
        }
      }
    }
  }
  let spanProbes = 0;
  let spanFolds = 0;
  let spansNotDrawn = 0;
  let spansUnconfirmed = 0;
  for (const span of spans) {
    spanProbes += span.probed.length;
    if (span.fold !== null) spanFolds++;
    if (span.notDrawn > 0) spansNotDrawn++;
    if (span.unconfirmed) spansUnconfirmed++;
  }
  return {
    keys,
    timelines,
    exempted: [...exempted],
    notAMesh: [...notAMesh],
    trianglesMeasured,
    collapsed: collapsedTotal,
    notDrawn,
    notDrawnReversed,
    notReachable,
    notReachableReversed,
    spans,
    spanFolds,
    spansNotDrawn,
    spansUnconfirmed,
    spansNotScanned,
    spanProbes,
    dialTies,
    dialDisputes,
  };
}
