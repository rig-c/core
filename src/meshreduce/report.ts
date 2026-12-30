import type {
  ArtFitBounds,
  CandidateReport,
  EffectiveSettings,
  KeptRefusals,
  KeptVertex,
  MeshCounts,
  MeshQualityReport,
  MeshReductionInput,
  Termination,
} from '../meshquality.ts';
import type { ReductionPlant, Run, SkinningHooks } from './state.ts';

/**
 * A refusal's reason (issue #1374, `KeptRefusals`): a row's code, or the structural condition the refusal opens with.
 * Every refusal a step writes opens with one of them; one that does not is a defect here, thrown rather than named.
 */
function refusalReason(text: string): string {
  const code = /^MQ_[A-Z0-9_]+/.exec(text);
  if (code !== null) return code[0];
  if (text.startsWith('line "')) return 'line';
  for (const condition of ['retriangulation', 'outline', 'protect (a)', 'weightJump (b)']) if (text.startsWith(`${condition}:`)) return condition;
  throw new Error(`issue #1374: a refusal opens with no reason KeptRefusals names: "${text.slice(0, 120)}"`);
}

/**
 * Issue #1374: `ReductionChanges.kept` — every kept source vertex with its reason: `protected`, else its refusal in the
 * last pass when one took nothing, else the termination that ended the run without one.
 */
export function keptOf(run: Run, termination: Termination): KeptRefusals {
  const { work } = run;
  const hull = run.input.source.hull;
  const final = run.kept!.final;
  const unreached = final !== null ? null : termination.reason === 'budget-exhausted' || termination.reason === 'replayed-to-accepted-step' ? termination.reason : 'no-removal-pass';
  let refusals = final?.refusals ?? null;
  if (refusals !== null && run.plant === 'kept-reason-shifted') {
    const order = [...refusals.keys()].sort((a, b) => a - b);
    refusals = new Map(order.map((v, i) => [v, refusals!.get(order[(i + 1) % order.length])!]));
  }
  const vertices: KeptVertex[] = [];
  for (let v = 0; v < work.nSource; v++) {
    if (!work.alive[v]) continue;
    const boundary = v < hull;
    if (run.protectedVertices.has(v)) {
      vertices.push({ vertex: v, boundary, reason: 'protected', refusal: null });
      continue;
    }
    if (refusals === null) {
      vertices.push({ vertex: v, boundary, reason: unreached!, refusal: null });
      continue;
    }
    const refusal = refusals.get(v);
    if (refusal === undefined) throw new Error(`issue #1374: source vertex ${v} is kept and not protected, yet removal pass ${final!.pass}, which took nothing, did not refuse it`);
    vertices.push({ vertex: v, boundary, reason: refusalReason(refusal), refusal });
  }
  const rows = new Map<string, { boundary: number; interior: number }>();
  for (const k of vertices) {
    const row = rows.get(k.reason) ?? { boundary: 0, interior: 0 };
    if (k.boundary) row.boundary++;
    else row.interior++;
    rows.set(k.reason, row);
  }
  return {
    pass: final === null ? null : final.pass,
    rows: [...rows.keys()].sort().map((reason) => ({ reason, ...rows.get(reason)! })),
    ...(run.input.explainKept === 'by-vertex' ? { vertices } : {}),
  };
}

export function reportOf(effective: EffectiveSettings, sourceCounts: MeshCounts | null, candidate: CandidateReport, termination: Termination): MeshQualityReport {
  return {
    spec: 'mesh-quality-report/1',
    operation: 'reduce',
    effective,
    poser: null,
    motionRequired: false,
    sourceCounts,
    reference: null,
    candidates: [candidate],
    termination,
  };
}

/** Correction 1: the reduction's inputs echoed with their structure — the measurement's echo, with what a reduction adds. */
export function effectiveOf(input: MeshReductionInput, measured: EffectiveSettings, sourceHull: Array<[number, number]>, plant: ReductionPlant | null, hooks: SkinningHooks | null = null): EffectiveSettings {
  const amplitude = plant === 'echo-when-unset' && input.motionAmplitude === undefined ? null : input.motionAmplitude;
  const fit = (f: ArtFitBounds): ArtFitBounds => ({ minCoverage: f.minCoverage, maxOvershoot: f.maxOvershoot, maxUndercut: f.maxUndercut });
  return {
    ...measured,
    sourceBounds: fit(input.sourceBounds),
    targets: hooks?.plant === 'echo-when-unset' && input.targets.skinning === undefined ? { ...input.targets, skinning: null } : input.targets,
    referenceHull: sourceHull,
    budget: { maxCandidates: input.budget.maxCandidates },
    ...(input.stopAfterAccepted === undefined ? {} : { stopAfterAccepted: input.stopAfterAccepted }),
    ...(input.boundaryRuns === undefined ? {} : { boundaryRuns: { maxVertices: input.boundaryRuns.maxVertices } }),
    ...(amplitude === undefined ? {} : { motionAmplitude: amplitude }),
    ...(input.retriangulate === undefined ? {} : { retriangulate: input.retriangulate }),
    ...(input.removalOrder === undefined ? {} : { removalOrder: input.removalOrder }),
    ...(input.lines === undefined ? {} : { lines: input.lines }),
    ...(input.explainKept === undefined ? {} : { explainKept: input.explainKept }),
  };
}
