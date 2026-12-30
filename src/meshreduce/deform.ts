import type { AttachmentRef, DeformKeyInput, MeshReductionInput, SourceMesh } from '../meshquality.ts';
import { Stop, nameOf, type Binding, type DeformKeyRef, type RemappedDeformKey } from './state.ts';

// ---------------------------------------------------------------------------
// the deform keys (P18)
// ---------------------------------------------------------------------------

/** Deform-array start of each vertex and its width: two per vertex unweighted, two per influence weighted. */
export function layoutOf(weights: readonly Binding[][] | null, count: number): { start: number[]; width: number[] } {
  const start: number[] = [];
  const width: number[] = [];
  let at = 0;
  for (let v = 0; v < count; v++) {
    const w = weights === null ? 2 : 2 * weights[v].length;
    start.push(at);
    width.push(w);
    at += w;
  }
  return { start, width };
}

/** The source vertices a `vertices` run writes into. */
function verticesUnder(key: Extract<DeformKeyInput, { kind: 'vertices' }>, layout: { start: number[]; width: number[] }): number[] {
  const out: number[] = [];
  const end = key.offset + key.vertices.length;
  layout.start.forEach((s, v) => {
    if (s < end && s + layout.width[v] > key.offset) out.push(v);
  });
  return out;
}

export function deformName(animation: string, ref: AttachmentRef, key: number, time: number): string {
  return `animation "${animation}", slot "${ref.slot}", attachment "${ref.attachment}"${ref.skin === null ? '' : ` (skin "${ref.skin}")`}, key ${key} (t ${time})`;
}

/** The vertices runs on the source that cover a source vertex — what an insertion beside it would sit under. */
export function keyedSourceVertices(input: MeshReductionInput): Map<number, { animation: string; ref: AttachmentRef; key: number; time: number }> {
  const layout = layoutOf(input.source.weights, input.source.points.length);
  const out = new Map<number, { animation: string; ref: AttachmentRef; key: number; time: number }>();
  for (const tl of input.deform) {
    tl.keys.forEach((key, k) => {
      if (key.kind !== 'vertices') return;
      for (const v of verticesUnder(key, layout)) if (!out.has(v)) out.set(v, { animation: tl.animation, ref: tl.attachment, key: k, time: key.time });
    });
  }
  return out;
}

/**
 * Every deform key carried onto the result's vertex order. A `vertices` run is
 * rewritten entry by entry onto the vertex and influence it addressed; entries
 * of a removed vertex are dropped and reported; the gaps a reorder opens are
 * zero, which is what the format reads outside a run anyway. Refused by name: a
 * weighted keyed vertex whose binding list is not the same list in the same
 * order in the result — its pairs would land on other influences.
 */
export function remapDeform(input: MeshReductionInput, result: SourceMesh, indexMap: Array<number | null>): { remapped: RemappedDeformKey[]; reevaluated: DeformKeyRef[] } {
  const before = layoutOf(input.source.weights, input.source.points.length);
  const after = layoutOf(result.weights, result.points.length);
  const remapped: RemappedDeformKey[] = [];
  const reevaluated: DeformKeyRef[] = [];
  for (const tl of input.deform) {
    tl.keys.forEach((key, k) => {
      if (key.kind === 'transform') {
        reevaluated.push({ animation: tl.animation, attachment: tl.attachment, key: k, time: key.time });
        return;
      }
      if (key.kind !== 'vertices') return;
      const placed = new Map<number, number>();
      const dropped = new Set<number>();
      key.vertices.forEach((value, j) => {
        const at = key.offset + j;
        let v = 0;
        while (v + 1 < before.start.length && before.start[v + 1] <= at) v++;
        const within = at - before.start[v];
        const r = indexMap[v];
        if (r === null) {
          dropped.add(v);
          return;
        }
        if (input.source.weights !== null) {
          const was = input.source.weights[v].map((b) => b.bone).join(',');
          const now = result.weights![r].map((b) => b.bone).join(',');
          if (was !== now) {
            throw new Stop(
              'unsupported-topology',
              'REDUCE_DEFORM_INDEXED',
              `attachment ${nameOf(input.attachment)}: ${deformName(tl.animation, tl.attachment, k, key.time)} keys source vertex ${v}, weighted [${was}], which the result binds [${now}]; required the same influences in the same order, so each pair of the run still lands on its influence — a weighted keyed mesh whose influence layout changes is not remapped`,
            );
          }
        }
        placed.set(after.start[r] + within, value);
      });
      const positions = [...placed.keys()].sort((a, b) => a - b);
      const offset = positions.length === 0 ? 0 : positions[0];
      const vertices: number[] = [];
      if (positions.length > 0) for (let at = offset; at <= positions[positions.length - 1]; at++) vertices.push(placed.get(at) ?? 0);
      remapped.push({ animation: tl.animation, attachment: tl.attachment, key: k, time: key.time, offset, vertices, droppedVertices: [...dropped].sort((a, b) => a - b) });
    });
  }
  return { remapped, reevaluated };
}
