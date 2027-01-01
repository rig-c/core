import type { CandidateReport, MeshCounts, StopNotReached, Termination } from '../contract.ts';
import { sectionJson } from './evidence.ts';
import { attachmentJson, type Json } from './fields.ts';
import { overBoundJson, scheduleUsedJson } from './motion.ts';

export const countsJson = (c: MeshCounts | null): Json =>
  c === null ? null : { boundaryVertices: c.boundaryVertices, interiorVertices: c.interiorVertices, triangles: c.triangles, bindings: c.bindings, maxInfluences: c.maxInfluences };

export function candidateJson(c: CandidateReport): Json {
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

const notReachedJson = (s: StopNotReached | undefined): { [key: string]: Json } =>
  s === undefined ? {} : { stopAfterAccepted: { requested: s.requested, acceptedSteps: s.acceptedSteps } };

export function terminationJson(t: Termination | null): Json {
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
