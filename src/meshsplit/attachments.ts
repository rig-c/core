import type { RigMeshAttachment, RigMeshBinding } from '../rig.ts';
import { SplitError, type SplitPlant } from './contract.ts';
import type { Source } from './input.ts';

export function splitAttachments(input: Source, orders: number[][], pieceOf: number[], plant: SplitPlant) {
  const { at, mesh, uvs, triangles, weights, unweighted, pieces } = input;
  // --- stated edges between two dropped vertices: no piece holds them, so they are dropped too, by name -----------
  const droppedEdges: string[] = [];
  if (Array.isArray(mesh.edges)) {
    for (let i = 0; i + 1 < mesh.edges.length; i += 2) {
      const [a, b] = [mesh.edges[i] / 2, mesh.edges[i + 1] / 2];
      if (pieceOf[a] < 0 && pieceOf[b] < 0) droppedEdges.push(`edge ${i / 2} (vertex ${a} to vertex ${b})`);
    }
  }
  /** Where a stated edge's vertex went, as a refusal names it. */
  const pieceLabel = (v: number): string => (pieceOf[v] < 0 ? 'in no piece: no triangle names it' : `piece ${pieceOf[v] + 1}`);

  // --- the pieces' attachments ---------------------------------------------------------------------------------
  const pieceAttachments: RigMeshAttachment[] = orders.map((order, p) => {
    // The plant: the data one position along from where the record says it is.
    const source = plant.offByOne === true ? order.map((_v, j) => order[(j + 1) % order.length]) : order;
    const local = new Map(order.map((v, j) => [v, j]));
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(mesh)) {
      if (key === 'hull') continue;
      if (key === 'uvs') out.uvs = source.flatMap((v) => [uvs[2 * v], uvs[2 * v + 1]]);
      else if (key === 'triangles') out.triangles = pieces[p].triangles.flatMap((t) => [0, 1, 2].map((c) => local.get(triangles[3 * t + c]) as number));
      else if (key === 'weights' && weights !== undefined) out.weights = source.map((v) => weights[v].map((b: RigMeshBinding) => ({ ...b })));
      else if (key === 'vertices' && unweighted !== undefined) out.vertices = source.flatMap((v) => [unweighted[2 * v], unweighted[2 * v + 1]]);
      else if (key === 'edges' && Array.isArray(value)) {
        const edges: number[] = [];
        for (let i = 0; i + 1 < value.length; i += 2) {
          const [a, b] = [value[i] / 2, value[i + 1] / 2];
          if (pieceOf[a] !== pieceOf[b]) throw new SplitError(`${at}: stated edge ${i / 2} joins vertex ${a} (${pieceLabel(a)}) to vertex ${b} (${pieceLabel(b)}); delete it, or delete "edges" and rigc derives them`, 1);
          if (pieceOf[a] === p) edges.push(2 * (local.get(a) as number), 2 * (local.get(b) as number));
        }
        out.edges = edges;
      } else out[key] = structuredClone(value);
    }
    return out as unknown as RigMeshAttachment;
  });
  return { pieceAttachments, droppedEdges };
}
