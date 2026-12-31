import { FRAMES_SIDECAR } from '../../render_shared.ts';
import { CheckError } from '../error.ts';
import type { DeclaredBoxProbe, FramingReport } from '../types.ts';
import { EXTENT_SPREAD_REACH } from './thresholds.ts';

/**
 * What the framing pass concluded, in the words that tell the three cases apart.
 *
 * The distinction the report used to be missing (issue #52): "did not settle, and
 * the two shots are nevertheless in the same place" is the tool reaching its own
 * floor, "did not settle, and they are not" is a finding about the candidate, and
 * "the correction is cycling" says more passes cannot change either answer.
 */
export function framingNotes(report: Omit<FramingReport, 'units'>, probe: DeclaredBoxProbe | null): string[] {
  if (!Number.isSafeInteger(report.passes) || report.passes < 0) {
    throw new CheckError(`framing passes is ${report.passes}, expected a non-negative safe integer`);
  }
  if (!Number.isFinite(report.fit.rms) || report.fit.rms < 0) {
    throw new CheckError(`framing fit.rms is ${report.fit.rms}, expected a finite non-negative residual`);
  }
  if (probe !== null) {
    if (!Number.isSafeInteger(probe.frames) || probe.frames < 0) {
      throw new CheckError(`framing probe.frames is ${probe.frames}, expected a non-negative safe integer`);
    }
    for (const key of ['distance', 'reach', 'rms'] as const) {
      if (!Number.isFinite(probe[key]) || probe[key] < 0) {
        throw new CheckError(`framing probe.${key} is ${probe[key]}, expected a finite non-negative pixel measurement`);
      }
    }
  }
  if (report.source === 'declared' && probe !== null && probe.clause === 'extent-spread') {
    // ⭐ The tolerance states itself. A clause that widens what `check` accepts
    // and says nothing about having done so would be the same defect the
    // framing line was built to close: a number without its convention.
    return [
      `the candidate's world box was taken from ${FRAMES_SIDECAR} rather than fitted even though the two content ` +
        `boxes do NOT coincide — the EXTENT-SPREAD tolerance engaged. A fit at that box asks to move the candidate ` +
        `${probe.distance.toFixed(2)} px, which reaches less than the ${probe.reach.toFixed(2)} px this clause allows ` +
        `(${(EXTENT_SPREAD_REACH * 100).toFixed(0)}% of the reference's own content box), and it leaves ` +
        `${probe.rms.toFixed(2)} px rms across the frames' edges — so no single scale and offset puts the two shots ` +
        `on each other, over ${probe.frames} frame(s). A difference of origin or of units IS a similarity and would ` +
        "be absorbed exactly; a residual this size is a SILHOUETTE difference at the extremes, and the frames' own " +
        "box is where the frames were drawn whatever this candidate's outline does out there. ⇒ Read the `union " +
        'residual` and `aspect` on the framing line as the finding; the box below is exact and carries no fit floor. ' +
        'Pass --viewport to override, or --framing shared to measure every set in the fitted box instead.',
    ];
  }
  if (report.source === 'declared') {
    return [
      `the candidate's world box was taken from ${FRAMES_SIDECAR} rather than fitted, because rendering it into ` +
        `that box put its own drawn pixels on the reference's to within ${report.fit.rms.toFixed(2)} px rms — so ` +
        "the candidate is authored in the frames' own coordinates, measured rather than assumed, and the box they " +
        'were rendered at is exact where a fit of it is an estimate. The framing line below is still measured; what ' +
        `it leaves over is the extent fit's own floor${report.settled ? '' : ', which is why it does not read as the identity'}. ` +
        'Pass --viewport to override.',
    ];
  }
  const refused =
    probe === null || probe.clause !== 'coordinates'
      ? []
      : [
          `${FRAMES_SIDECAR}'s own box was refused for this set: a fit at it asks to move the candidate ` +
            `${probe.distance.toFixed(2)} px — ${probe.distance > probe.reach ? `further than the ${probe.reach.toFixed(2)} px the extent-spread tolerance reaches` : `and explains all but ${probe.rms.toFixed(2)} px rms of it, which a silhouette difference cannot be`}` +
            ` — over ${probe.frames} frame(s). That is what a different origin or a different unit looks like, so ` +
            'this candidate is in its own coordinates and is framed by the fitted path, which is blind to units by ' +
            "design and pays the extent fit's own floor for it.",
        ];
  if (report.settled) return refused;
  const how = report.cycled
    ? `the framing correction fell into a repeating orbit after ${report.passes} pass(es) rather than settling, so ` +
      'more passes cannot help: the fit has no fixed point on this shot'
    : `the framing did not settle in ${report.passes} pass(es)`;
  return [
    ...refused,
    report.agrees
      ? `${how}. The two content boxes nevertheless agree to within ${report.fit.rms.toFixed(2)} px rms, so this is ` +
        "the fit's own floor and not a shape mismatch — the fit registers extent, and on a silhouette that differs " +
        'anywhere the best fit of the extents is not the best alignment of the pictures. Pass --viewport to pin the ' +
        'box when you know your own coordinates.'
      : `${how}, and the two content boxes do not agree either — the correction below is what is left over after ` +
        'the closest pass. A residual much larger than a pixel means the two shots are different shapes, which is ' +
        'a finding about the candidate rather than about the loop.',
  ];
}
