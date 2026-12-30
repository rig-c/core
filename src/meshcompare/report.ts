import { MESH_QUALITY_REPORT_SPEC, type CandidateReport, type EffectiveSettings, type EvidenceSection, type MeshCounts, type MeshQualityReport } from '../meshquality.ts';
import { readVersion } from '../package_meta.ts';
import type { Build } from './build.ts';
import type { ComparePlant, MotionComparisonInput } from './contract.ts';
import type { MotionRead } from './motion.ts';

export type GeometryRead = { geometry: EvidenceSection | null; counts: MeshCounts | null };

export function comparisonReport(
  input: MotionComparisonInput, plant: ComparePlant | null, order: readonly number[],
  reference: Build, refGeometry: GeometryRead, referenceMotion: MotionRead,
  candidates: readonly Build[], candGeometry: readonly GeometryRead[], candidateMotions: readonly MotionRead[],
): MeshQualityReport {
  const { schedule, motionAmplitude: amplitude } = input;
  const overBound = input.overBound ?? undefined;
  const reportOf = (b: Build, geometry: GeometryRead, measured: MotionRead, isCandidate: boolean): CandidateReport => {
    const motion = measured === null ? null : measured.section;
    // P6: the geometry verdict pass (every required row measured and passing), and — when motion is required — the motion verdict pass.
    const accepted = geometry.geometry !== null && geometry.geometry.verdict === 'pass' && (!input.motionRequired || (motion !== null && motion.verdict === 'pass'));
    const out: CandidateReport = { id: b.id, counts: geometry.counts, geometry: geometry.geometry, motion, accepted };
    if (input.perFrame && measured !== null) out.perFrame = measured.perFrame;
    if (isCandidate && overBound !== undefined) out.overBound = measured === null ? null : measured.overBound;
    return out;
  };
  const effective: EffectiveSettings = {
    preset: null,
    attachments: order.map((i) => {
      const a = input.attachments[i];
      return {
        attachment: a.attachment,
        threshold: a.art.threshold,
        finalThreshold: a.finalThreshold,
        frame: a.art.frame,
        maskSize: [a.art.mask.width, a.art.mask.height] as [number, number],
        minArtSamples: a.minArtSamples,
        regions: a.regions.map((r) => ({ name: r.name, minArtSamples: r.minArtSamples, polygon: r.polygon })),
      };
    }),
    sourceBounds: null,
    referenceArtFit: input.referenceArtFit,
    candidateArtFit: input.candidateArtFit,
    targets: null,
    referenceHull: null,
    motionBounds: input.bounds,
    protect: null,
    influences: null,
    boneOrder: null,
    schedule,
    budget: null,
    ...(amplitude === undefined ? (plant === 'echo-when-unset' ? { motionAmplitude: null } : {}) : { motionAmplitude: amplitude }),
    ...(overBound === undefined
      ? plant === 'over-bound-echo-when-unset'
        ? { overBound: { maxSamples: 1, triangles: 'over-bound' as const } }
        : {}
      : { overBound: { maxSamples: overBound.maxSamples, triangles: overBound.triangles } }),
  };
  return {
    spec: MESH_QUALITY_REPORT_SPEC,
    operation: 'compare',
    effective,
    poser: schedule === null ? null : { kind: 'core', rigcVersion: readVersion() },
    motionRequired: input.motionRequired,
    sourceCounts: refGeometry.counts,
    reference: reportOf(reference, refGeometry, referenceMotion, false),
    candidates: candidates.map((c, i) => reportOf(c, candGeometry[i], candidateMotions[i], true)),
    termination: null,
  };
}
