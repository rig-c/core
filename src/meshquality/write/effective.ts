import { MeshReductionError } from '../../mesh/geometry.ts';
import type {
  DeformTimelineInput,
  EffectiveSettings,
  MeasureTargets,
  MotionBounds,
  ProtectedFeatures,
  ReductionTargets,
  RefinementRegion,
} from '../contract.ts';
import type { SkinningEcho } from '../contract/skinning.ts';
import { attachmentJson, fitJson, frameJson, pair, type Json } from './fields.ts';
import { amplitudeJson, scheduleJson } from './motion.ts';

function regionJson(r: RefinementRegion): Json {
  return {
    name: r.name,
    polygon: r.polygon.map(pair),
    maxEdgeLength: r.maxEdgeLength,
    transition: r.transition,
    grade: r.grade,
    approximation: r.approximation === null ? null : { from: r.approximation.from, policy: r.approximation.policy, maxError: r.approximation.maxError },
  };
}

function targetsJson(t: ReductionTargets | MeasureTargets | null): Json {
  if (t === null) return null;
  const out: { [key: string]: Json } = { artFit: fitJson(t.artFit), maxBoundaryDeviation: t.maxBoundaryDeviation };
  if (t.minAngle !== undefined) out.minAngle = t.minAngle;
  out.regions = t.regions.map(regionJson);
  // Issue #1295: a reduction's `targets.skinning`, echoed when the input set it — `null` included — and never otherwise.
  if ('skinning' in t && t.skinning !== undefined) {
    const k = t.skinning;
    out.skinning = k === null ? null : { envelope: { reference: k.envelope.reference, bones: k.envelope.bones.map((b) => ({ bone: b.bone, linear: b.linear, pivot: pair(b.pivot), translation: b.translation })) }, maxResidual: k.maxResidual };
  }
  return out;
}

function invalidProtection(field: string, value: unknown, required: string): never {
  const found = typeof value === 'number' ? String(value) : JSON.stringify(value);
  throw new MeshReductionError('MESH_QUALITY_REPORT_INVALID_PROTECTION', `effective.protect.${field} is ${found}; required ${required}`);
}

function protectionIndex(indices: readonly number[], index: number, field: string): number {
  const value = Object.hasOwn(indices, index) ? indices[index] : undefined;
  if (value === undefined || !Number.isFinite(value)) invalidProtection(`${field}[${index}]`, value, 'a finite number');
  return value;
}

function protectionNames(names: readonly string[], field: string): string[] {
  return Array.from({ length: names.length }, (_, i) => {
    const value = Object.hasOwn(names, i) ? names[i] : undefined;
    if (typeof value !== 'string') invalidProtection(`${field}[${i}]`, value, 'a string');
    return value;
  });
}

function protectJson(p: ProtectedFeatures | null): Json {
  if (p === null) return null;
  // Measurement echoes protection without applying it. A missing or non-finite
  // entry would become null in JSON and change the caller's declared choices.
  return {
    hull: p.hull,
    vertices: Array.from({ length: p.vertices.length }, (_, i) => protectionIndex(p.vertices, i, 'vertices')),
    edges: Array.from({ length: p.edges.length }, (_, i) => {
      const field = `edges[${i}]`;
      const edge = Object.hasOwn(p.edges, i) ? p.edges[i] : undefined;
      if (!Array.isArray(edge) || edge.length !== 2) invalidProtection(field, edge, 'a pair of finite numbers');
      return [protectionIndex(edge, 0, field), protectionIndex(edge, 1, field)];
    }),
    regionBoundaries: protectionNames(p.regionBoundaries, 'regionBoundaries'),
    weightJump: p.weightJump,
    influences: protectionNames(p.influences, 'influences'),
  };
}

function motionBoundsJson(b: MotionBounds | null): Json {
  if (b === null) return null;
  const out: { [key: string]: Json } = { maxLocalDeformation: b.maxLocalDeformation };
  if (b.maxStretch !== undefined) out.maxStretch = b.maxStretch;
  if (b.minStretch !== undefined) out.minStretch = b.minStretch;
  return out;
}

export function effectiveJson(e: EffectiveSettings): Json {
  return {
    preset: e.preset === null ? null : { name: e.preset.name, version: e.preset.version },
    attachments: e.attachments.map((a) => ({
      attachment: attachmentJson(a.attachment),
      threshold: a.threshold,
      finalThreshold: a.finalThreshold,
      frame: frameJson(a.frame),
      maskSize: pair(a.maskSize),
      minArtSamples: a.minArtSamples,
      regions: a.regions.map((r): Json => (r.polygon === undefined ? { name: r.name, minArtSamples: r.minArtSamples } : { name: r.name, minArtSamples: r.minArtSamples, polygon: r.polygon.map(pair) })),
    })),
    sourceBounds: fitJson(e.sourceBounds),
    referenceArtFit: fitJson(e.referenceArtFit),
    candidateArtFit: fitJson(e.candidateArtFit),
    targets: targetsJson(e.targets),
    referenceHull: e.referenceHull === null ? null : e.referenceHull.map(pair),
    motionBounds: motionBoundsJson(e.motionBounds),
    protect: protectJson(e.protect),
    influences: e.influences === null ? null : { maxInfluences: e.influences.maxInfluences, minWeight: e.influences.minWeight },
    boneOrder: e.boneOrder === null ? null : [...e.boneOrder],
    schedule: scheduleJson(e.schedule),
    budget: e.budget === null ? null : { maxCandidates: e.budget.maxCandidates },
    ...(e.stopAfterAccepted === undefined ? {} : { stopAfterAccepted: e.stopAfterAccepted }),
    ...(e.boundaryRuns === undefined ? {} : { boundaryRuns: { maxVertices: e.boundaryRuns.maxVertices } }),
    ...(e.motionAmplitude === undefined ? {} : { motionAmplitude: amplitudeJson(e.motionAmplitude) }),
    ...(e.retriangulate === undefined ? {} : { retriangulate: e.retriangulate }),
    ...(e.removalOrder === undefined ? {} : { removalOrder: e.removalOrder }),
    ...(e.skinning === undefined ? {} : { skinning: skinningEchoJson(e.skinning) }),
    ...(e.overBound === undefined ? {} : { overBound: { maxSamples: e.overBound.maxSamples, triangles: e.overBound.triangles } }),
    ...(e.lines === undefined ? {} : { lines: e.lines.map((l): Json => ({ name: l.name, vertices: [...l.vertices], closed: l.closed, maxDeviation: l.maxDeviation })) }),
    ...(e.lineSource === undefined ? {} : { lineSource: { id: e.lineSource.id, digest: e.lineSource.digest } }),
    ...(e.explainKept === undefined ? {} : { explainKept: e.explainKept }),
  };
}

function deformJson(t: DeformTimelineInput): Json {
  return {
    animation: t.animation,
    attachment: attachmentJson(t.attachment),
    keys: t.keys.map((k): Json => (k.kind === 'vertices' ? { time: k.time, kind: k.kind, offset: k.offset, vertices: [...k.vertices] } : { time: k.time, kind: k.kind })),
  };
}

function skinningEchoJson(e: SkinningEcho | null): Json {
  if (e === null) return null;
  return {
    source: { id: e.source.id, digest: e.source.digest },
    envelope: { reference: e.envelope.reference, bones: e.envelope.bones.map((b) => ({ bone: b.bone, linear: b.linear, pivot: pair(b.pivot), translation: b.translation })) },
    maxResidual: e.maxResidual,
    deform: e.deform.map(deformJson),
  };
}
