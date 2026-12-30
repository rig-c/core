import type {
  AllocationDetail,
  ArtFitBounds,
  AttachmentRef,
  CandidateReport,
  DeformTimelineInput,
  EffectiveSettings,
  EvidenceSection,
  FrameRef,
  MeasureRow,
  MeasureTargets,
  MeshCounts,
  MeshQualityReport,
  MotionAmplitude,
  MotionBounds,
  MotionReading,
  MotionRowDetail,
  MotionSchedule,
  OverBoundReport,
  ProtectedFeatures,
  ReductionTargets,
  RefinementRegion,
  ScheduleUsed,
  SourceFrame,
  StopNotReached,
  Termination,
  WorstSample,
} from './contract.ts';
import type { SkinningDetail, SkinningEcho } from '../meshskinning.ts';

// Every object of the document is rebuilt below in the order its type states
// its keys, so the bytes depend on the values alone — never on the key order
// an input object happened to be built in (A18's standard; `build-report/1`'s
// precedent in `src/assertions/report.ts`). An optional key is written only
// when it is present.

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const pair = (p: readonly [number, number]): Json => [p[0], p[1]];

const attachmentJson = (a: AttachmentRef): Json => ({ skin: a.skin, slot: a.slot, attachment: a.attachment });

const fitJson = (f: ArtFitBounds | null): Json => (f === null ? null : { minCoverage: f.minCoverage, maxOvershoot: f.maxOvershoot, maxUndercut: f.maxUndercut });

const frameJson = (f: SourceFrame): Json => ({ space: f.space, width: f.width, height: f.height, pageScale: f.pageScale, conversion: f.conversion });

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

function protectJson(p: ProtectedFeatures | null): Json {
  if (p === null) return null;
  return {
    hull: p.hull,
    vertices: [...p.vertices],
    edges: p.edges.map(pair),
    regionBoundaries: [...p.regionBoundaries],
    weightJump: p.weightJump,
    influences: [...p.influences],
  };
}

function motionBoundsJson(b: MotionBounds | null): Json {
  if (b === null) return null;
  const out: { [key: string]: Json } = { maxLocalDeformation: b.maxLocalDeformation };
  if (b.maxStretch !== undefined) out.maxStretch = b.maxStretch;
  if (b.minStretch !== undefined) out.minStretch = b.minStretch;
  return out;
}

function scheduleJson(s: MotionSchedule | null): Json {
  if (s === null) return null;
  return {
    frames: s.frames.map((f): Json => (f === 'setup' ? 'setup' : 'times' in f ? { animation: f.animation, times: [...f.times] } : { animation: f.animation, fps: f.fps })),
    phases: [...s.phases],
    physics: s.physics.mode === 'none' ? { mode: 'none' } : { mode: 'step', dt: s.physics.dt, warmupSteps: s.physics.warmupSteps },
    selection: [...s.selection],
  };
}

function effectiveJson(e: EffectiveSettings): Json {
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

function frameRefJson(f: FrameRef): Json {
  return { id: f.id, animation: f.animation, phase: f.phase, time: f.time, index: f.index, role: f.role };
}

function worstJson(w: WorstSample | null): Json {
  if (w === null) return null;
  const at: { [key: string]: Json } = {};
  if (w.at.pixel !== undefined) at.pixel = pair(w.at.pixel);
  if (w.at.triangle !== undefined) at.triangle = w.at.triangle;
  if (w.at.edge !== undefined) at.edge = pair(w.at.edge);
  if (w.at.vertex !== undefined) at.vertex = w.at.vertex;
  if (w.at.uv !== undefined) at.uv = pair(w.at.uv);
  const out: { [key: string]: Json } = { at };
  if (w.frame !== undefined) out.frame = frameRefJson(w.frame);
  return out;
}

function rowJson(r: MeasureRow): Json {
  const out: { [key: string]: Json } = {
    code: r.code,
    object: r.object.line === undefined ? { attachment: attachmentJson(r.object.attachment), region: r.object.region } : { attachment: attachmentJson(r.object.attachment), region: r.object.region, line: r.object.line },
    state: r.state,
    value: r.value,
    bound: r.bound === null ? null : { op: r.bound.op, value: r.bound.value },
    unit: r.unit,
    worst: worstJson(r.worst),
    reason: r.reason,
  };
  if (r.art !== undefined) out.art = { threshold: r.art.threshold, connectivity: r.art.connectivity, samples: r.art.samples };
  if (r.raster !== undefined) {
    const g = r.raster.grid;
    out.raster = {
      grid: { width: g.width, height: g.height, pageScale: g.pageScale },
      spatialQuantum: r.raster.spatialQuantum,
      valueIncrement: r.raster.valueIncrement,
      nearBound: r.raster.nearBound,
    };
  }
  if (r.sampling !== undefined) out.sampling = { domain: r.sampling.domain, count: r.sampling.count };
  if (r.motion !== undefined) out.motion = motionDetailJson(r.motion);
  if (r.allocation !== undefined) out.allocation = allocationDetailJson(r.allocation);
  if (r.skinning !== undefined) out.skinning = skinningDetailJson(r.skinning);
  return out;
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

function skinningDetailJson(d: SkinningDetail): Json {
  return {
    reading: d.reading,
    source: { id: d.source.id, digest: d.source.digest },
    reference: d.reference,
    samples: { measured: d.samples.measured, uncarried: { source: d.samples.uncarried.source.map(pair), candidate: d.samples.uncarried.candidate.map(pair) } },
    worst: d.worst === null ? null : { covariance: d.worst.covariance, lever: d.worst.lever, bones: d.worst.bones.map((b) => ({ bone: b.bone, covariance: b.covariance, lever: b.lever })) },
    weightField: { l1: d.weightField.l1, lInf: d.weightField.lInf },
    setup: { vertexGap: d.setup.vertexGap, vertexSlack: pair(d.setup.vertexSlack), sampleGap: d.setup.sampleGap, weightSumGap: d.setup.weightSumGap },
  };
}

function allocationDetailJson(a: AllocationDetail): Json {
  const out: { [key: string]: Json } = { reading: a.reading };
  if (a.contrast !== undefined) {
    const c = a.contrast;
    out.contrast = {
      economy: c.economy,
      dense: { vertices: c.dense.vertices, removableAlone: c.dense.removableAlone },
      rest: { vertices: c.rest.vertices, removableAlone: c.rest.removableAlone },
    };
  }
  if (a.search !== undefined) out.search = { shortcutsTested: a.search.shortcutsTested, bound: a.search.bound };
  return out;
}

function amplitudeJson(a: MotionAmplitude | null): Json {
  if (a === null) return null;
  return {
    tracks: a.tracks.map((t) => ({ track: t.track, pairs: t.pairs.map((p) => ({ bones: [p.bones[0], p.bones[1]], theta: p.theta })), epsilon: t.epsilon })),
    ...(a.gradation === undefined ? {} : { gradation: a.gradation }),
  };
}

function sectionJson(s: EvidenceSection): { [key: string]: Json } {
  const m = s.summary;
  return {
    rows: s.rows.map(rowJson),
    summary: { pass: m.pass, fail: m.fail, undeclared: m.undeclared, refused: m.refused, notMeasurable: m.notMeasurable, measured: m.measured },
    verdict: s.verdict,
  };
}

const countsJson = (c: MeshCounts | null): Json =>
  c === null ? null : { boundaryVertices: c.boundaryVertices, interiorVertices: c.interiorVertices, triangles: c.triangles, bindings: c.bindings, maxInfluences: c.maxInfluences };

function candidateJson(c: CandidateReport): Json {
  const out: { [key: string]: Json } = {
    id: c.id,
    counts: countsJson(c.counts),
    geometry: c.geometry === null ? null : sectionJson(c.geometry),
    motion: c.motion === null ? null : { ...sectionJson(c.motion), schedule: scheduleUsedJson(c.motion.schedule) },
    accepted: c.accepted,
  };
  if (c.perFrame !== undefined) out.perFrame = c.perFrame.map((p) => ({ code: p.code, frame: p.frame, value: p.value }));
  if (c.overBound !== undefined) out.overBound = overBoundJson(c.overBound);
  if (c.changes !== undefined) {
    const k = c.changes;
    out.changes = {
      removedVertices: k.removedVertices,
      insertedVertices: k.insertedVertices,
      sharesDroppedOnGrid: k.sharesDroppedOnGrid,
      sharesPruned: k.sharesPruned,
      deformRemapped: k.deformRemapped.map((d) => ({ animation: d.animation, attachment: attachmentJson(d.attachment), key: d.key, droppedVertices: [...d.droppedVertices] })),
      deformReevaluated: k.deformReevaluated.map((d) => ({ animation: d.animation, attachment: attachmentJson(d.attachment), key: d.key })),
      linkedMeshes: k.linkedMeshes.map(attachmentJson),
      acceptedAt: k.acceptedAt.map((a) => ({ step: a.step, kind: a.kind, count: a.count, sourceVertices: [...a.sourceVertices] })),
      ...(k.retriangulation === undefined
        ? {}
        : {
            retriangulation: {
              method: k.retriangulation.method,
              taken: k.retriangulation.taken,
              flips: k.retriangulation.flips,
              sweeps: k.retriangulation.sweeps,
              refusedBy: k.retriangulation.refusedBy,
              monotonicity: k.retriangulation.monotonicity,
            },
          }),
      ...(k.kept === undefined
        ? {}
        : {
            kept: {
              pass: k.kept.pass,
              rows: k.kept.rows.map((r) => ({ reason: r.reason, boundary: r.boundary, interior: r.interior })),
              ...(k.kept.vertices === undefined ? {} : { vertices: k.kept.vertices.map((v) => ({ vertex: v.vertex, boundary: v.boundary, reason: v.reason, refusal: v.refusal })) }),
            },
          }),
    };
  }
  return out;
}

function overBoundJson(o: OverBoundReport | null): Json {
  if (o === null) return null;
  const boundJson = (b: { op: '<=' | '>='; value: number }): Json => ({ op: b.op, value: b.value });
  return {
    selectionFrames: o.selectionFrames,
    rows: o.rows.map((r) => ({
      code: r.code,
      attachment: attachmentJson(r.attachment),
      region: r.region,
      bound: boundJson(r.bound),
      total: r.total,
      samples: r.samples.map((x) => {
        const at: { [key: string]: Json } = {};
        if (x.at.pixel !== undefined) at.pixel = pair(x.at.pixel);
        if (x.at.vertex !== undefined) at.vertex = x.at.vertex;
        at.uv = pair(x.at.uv);
        return { at, frame: frameRefJson(x.frame), value: x.value, triangle: x.triangle, corners: [x.corners[0], x.corners[1], x.corners[2]] };
      }),
    })),
    triangles: o.triangles.map((t) => ({ code: t.code, attachment: attachmentJson(t.attachment), bound: boundJson(t.bound), values: t.values.map((v) => ({ triangle: v.triangle, value: v.value })) })),
  };
}

const notReachedJson = (s: StopNotReached | undefined): { [key: string]: Json } =>
  s === undefined ? {} : { stopAfterAccepted: { requested: s.requested, acceptedSteps: s.acceptedSteps } };

function terminationJson(t: Termination | null): Json {
  if (t === null) return null;
  switch (t.reason) {
    case 'no-further-valid-reduction':
      return { reason: t.reason, candidatesTried: t.candidatesTried, blockingConstraint: t.blockingConstraint, ...notReachedJson(t.stopAfterAccepted) };
    case 'budget-exhausted':
      return { reason: t.reason, candidatesTried: t.candidatesTried, budget: t.budget, result: t.result, ...notReachedJson(t.stopAfterAccepted) };
    case 'replayed-to-accepted-step':
      return { reason: t.reason, acceptedSteps: t.acceptedSteps, candidatesTried: t.candidatesTried };
    case 'invalid-input':
    case 'unsupported-topology':
      return { reason: t.reason, code: t.code, detail: t.detail };
  }
}

/**
 * The document's text: two-space JSON and a final newline, every key in the
 * order its type states it, so two reports of one input are byte-identical —
 * nothing in it is a time, a path or a machine's.
 */
export function writeMeshQualityReport(report: MeshQualityReport): string {
  const doc: Json = {
    spec: report.spec,
    operation: report.operation,
    effective: effectiveJson(report.effective),
    poser: report.poser === null ? null : { kind: report.poser.kind, rigcVersion: report.poser.rigcVersion },
    motionRequired: report.motionRequired,
    sourceCounts: countsJson(report.sourceCounts),
    reference: report.reference === null ? null : candidateJson(report.reference),
    candidates: report.candidates.map(candidateJson),
    termination: terminationJson(report.termination),
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}

function readingJson(r: MotionReading | null): Json {
  return r === null ? null : { value: r.value, state: r.state, frame: r.frame };
}

function motionDetailJson(m: MotionRowDetail): Json {
  const out: { [key: string]: Json } = {
    frames: { measured: m.frames.measured, notDrawn: [...m.frames.notDrawn] },
    byPhase: m.byPhase.map((p) => ({ phase: p.phase, value: p.value, state: p.state, frame: p.frame })),
    phasesDisagree: m.phasesDisagree === null ? null : { pass: m.phasesDisagree.pass, fail: m.phasesDisagree.fail, sentence: m.phasesDisagree.sentence },
    byRole: { baseline: readingJson(m.byRole.baseline), selection: readingJson(m.byRole.selection), heldOut: readingJson(m.byRole.heldOut) },
  };
  if (m.setupMap !== undefined) out.setupMap = { bone: m.setupMap.bone, linear: [...m.setupMap.linear], singularScales: pair(m.setupMap.singularScales) };
  if (m.uncarried !== undefined) out.uncarried = { reference: m.uncarried.reference.map(pair), candidate: m.uncarried.candidate.map(pair) };
  if (m.folds !== undefined) out.folds = m.folds.map((f) => ({ triangle: f.triangle, frame: f.frame }));
  if (m.degenerateAtSetup !== undefined) out.degenerateAtSetup = m.degenerateAtSetup;
  return out;
}

function scheduleUsedJson(s: ScheduleUsed): Json {
  const given = scheduleJson(s) as { [key: string]: Json };
  return {
    ...given,
    walked: s.walked.map(frameRefJson),
    roles: [...s.roles],
    heldOutClaim: s.heldOutClaim,
    reset: s.reset,
    walks: s.walks.map((w) => ({ animation: w.animation, phase: w.phase, steps: w.steps })),
  };
}
