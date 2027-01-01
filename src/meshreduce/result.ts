import { meshEdges } from '../mesh/outline.ts';
import type { ReductionChanges, Retriangulation } from '../meshquality/contract/reduction.ts';
import type { EffectiveSettings, MeshCounts, Termination } from '../meshquality/contract/report.ts';
import { canonicalise } from './canonical.ts';
import { remapDeform } from './deform.ts';
import { MONOTONICITY_NOT_PROMISED, delaunayFlips } from './flips.ts';
import { measureAgainstTargets, type ReductionReaders } from './measure.ts';
import { keptOf, reportOf } from './report.ts';
import { followSkinning, settleSkinning, skinningTrial, skinningVeto } from './skinning.ts';
import { Stop, type DeformKeyRef, type MeshReductionResult, type ReducedMesh, type RemappedDeformKey, type Run } from './state.ts';
import { firstBlockingRow, rowName } from './targets.ts';

/**
 * Issue #1283: the post-pass on the working mesh the reduction ended on, taken whole or refused whole — the working
 * triangles are the pass's only when every required row passes on its result (the measurement reads the canonical
 * mesh exactly as the result's own does). Undefined when the call did not opt in. One flip pass and at most one
 * measurement, never counted as a candidate: a replay and the budget cut at the same step end on the same state and
 * both are followed by it.
 *
 * Why whole rather than flip by flip: the rows a flip can move are the region rows (held edges, which the pass never
 * flips nor makes) and the minimum angle, which a Delaunay flip only raises; the art rows and the boundary deviation
 * read the outline and the union of the triangles, which no flip changes. A measurement per flip would buy nothing a
 * row can see and cost one measurement per flip — up to n(n − 1)/2 — where the whole pass costs one.
 */
function retriangulateResult(run: Run, readers: ReductionReaders, termination: Termination): Retriangulation | undefined {
  const plant = run.plant;
  if (run.input.retriangulate === undefined && plant !== 'flips-without-opt-in') return undefined;
  if (plant === 'flips-not-on-replay' && termination.reason === 'replayed-to-accepted-step') return undefined;
  const result = delaunayFlips(run, plant);
  const out = (taken: boolean, refusedBy: string | null): Retriangulation => ({ method: 'delaunay', taken, flips: result.flips, sweeps: result.sweeps, refusedBy, monotonicity: MONOTONICITY_NOT_PROMISED });
  if (!('triangles' in result)) return out(false, result.bound);
  if (result.flips === 0) return out(true, null);
  const was = run.work.triangles;
  run.work.triangles = result.triangles;
  if (plant === 'flips-against-delaunay-unmeasured') {
    followSkinning(run, 'delaunay');
    return out(true, null);
  }
  const canon = canonicalise(run.work, run.sourceTurn, run.boneRank);
  const blocking = firstBlockingRow(measureAgainstTargets(readers.quality, run, canon.mesh, 'retriangulated'), run.input.targets.artFit);
  if (blocking !== null) {
    run.work.triangles = was;
    return out(false, rowName(blocking));
  }
  // Issue #1295: the returned triangulation is held to the residual as every step was — it is not in acceptedAt, and
  // that is no reason for it to escape the bound. Refused whole, naming the row.
  if (run.skinning !== null) {
    const reading = skinningTrial(run, () => canon.mesh, readers.skinning.residual);
    const veto = run.hooks?.plant === 'post-pass-unchecked' ? null : skinningVeto(run.skinning, reading);
    if (veto !== null) {
      run.work.triangles = was;
      settleSkinning(run, false, 'delaunay', reading);
      return out(false, veto);
    }
    settleSkinning(run, true, 'delaunay', reading);
  }
  return out(true, null);
}

/** The result, canonical, with its deform keys carried and its own measurement as the report's one candidate. */
export function finish(run: Run, readers: ReductionReaders, effective: EffectiveSettings, sourceCounts: MeshCounts | null, termination: Termination): MeshReductionResult {
  const { input, work } = run;
  const retriangulation = retriangulateResult(run, readers, termination);
  const canon = canonicalise(work, run.sourceTurn, run.boneRank);
  const indexMap: Array<number | null> = [];
  for (let v = 0; v < work.nSource; v++) indexMap.push(work.alive[v] ? canon.indexOf.get(v)! : null);
  const inserted = [...canon.indexOf.entries()].filter(([id]) => id >= work.nSource).map(([, r]) => r).sort((a, b) => a - b);
  let deform: { remapped: RemappedDeformKey[]; reevaluated: DeformKeyRef[] };
  try {
    deform = remapDeform(input, canon.mesh, indexMap);
  } catch (err) {
    if (err instanceof Stop) {
      return { mesh: null, report: reportOf(effective, sourceCounts, { id: 'result', counts: null, geometry: null, motion: null, accepted: false }, { reason: err.reason, code: err.code, detail: err.detail }) };
    }
    throw err;
  }
  const measured = measureAgainstTargets(readers.quality, run, canon.mesh, 'result', true);
  const candidate = measured.candidates[0];
  const changes: ReductionChanges = {
    removedVertices: indexMap.filter((r) => r === null).length,
    insertedVertices: inserted.length,
    sharesDroppedOnGrid: run.tally.sharesDroppedOnGrid,
    sharesPruned: run.tally.sharesPruned,
    deformRemapped: deform.remapped.map((d) => ({ animation: d.animation, attachment: d.attachment, key: d.key, droppedVertices: d.droppedVertices })),
    deformReevaluated: deform.reevaluated.map((d) => ({ animation: d.animation, attachment: d.attachment, key: d.key })),
    linkedMeshes: input.linkedMeshes,
    acceptedAt: run.acceptedAt.map((a) => ({ step: a.step, kind: a.kind, count: a.count, sourceVertices: [...a.sourceVertices] })),
    ...(retriangulation === undefined ? {} : { retriangulation }),
    ...(run.kept === null ? {} : { kept: keptOf(run, termination) }),
  };
  const counts = candidate.counts!;
  const mesh: ReducedMesh = {
    ...canon.mesh,
    edges: meshEdges(canon.mesh.points.length, canon.mesh.triangles, canon.mesh.hull),
    indexMap,
    inserted,
    linkedMeshes: input.linkedMeshes,
    deform,
    counts,
  };
  return { mesh, report: reportOf(effective, sourceCounts, { ...candidate, changes }, termination) };
}
