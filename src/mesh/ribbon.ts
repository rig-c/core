import { MeshError, r6, type MeshGeometry, type MeshVertexWeight } from './geometry.ts';

/**
 * A two-wide strip along a bone chain — a trickle, a strap, a tail. It changes
 * length without changing width and its path curves; region scale cannot express
 * either, because scaling a region longer also makes it fatter.
 *
 * The width guarantee is structural, not a hope: the two vertices of a row carry
 * IDENTICAL weights, so whatever the chain does to one it does to the other, and
 * their separation can only rotate. Assertion A28 checks exactly that, which
 * turns "length without width" from a claim into a property of the file.
 */
export interface RibbonSpecInput {
  /** Part window size in pixels. The strip spans it, so uv 0 and 1 are covered. */
  size: [number, number];
  /** Cross rows, entry first. Triangles = 2 * (rows - 1). */
  rows: number;
  /** Number of chain bones after the anchor. */
  chainCount: number;
}

/**
 * Build a ribbon strip.
 *
 * Vertices run in PERIMETER order — left side entry-to-tip, then right side
 * tip-to-entry — so the emitted `hull` is the real outline rather than a
 * convenient prefix. That matters because `hull` is data other tools read, and a
 * strip's outline genuinely is all of its vertices.
 *
 * Weights: knot 0 is the anchor bone at the entry point, knots 1..C are the chain
 * bones, spaced evenly along the strip. A row between two knots blends linearly
 * between them, and BOTH vertices of the row get the same blend. The entry row is
 * pinned to the anchor at weight 1, which is what keeps the drip's origin at the
 * entry point while the rest of it falls — assertion A21's ribbon branch.
 */
export function buildRibbonMesh(input: RibbonSpecInput): MeshGeometry {
  const { rows, chainCount } = input;
  const [w, h] = input.size;
  if (!Number.isFinite(w) || !Number.isFinite(h) || !(w > 0 && h > 0)) throw new MeshError(`bad part size ${w}x${h}`);
  if (!Number.isInteger(rows) || rows < 3) throw new MeshError(`ribbon needs at least 3 rows, got ${rows}`);
  if (!Number.isInteger(chainCount) || chainCount < 1) {
    throw new MeshError(`ribbon needs at least one chain bone, got ${chainCount}`);
  }

  const points: Array<[number, number]> = [];
  const weights: MeshVertexWeight[][] = [];
  const rowWeights: MeshVertexWeight[][] = [];
  for (let i = 0; i < rows; i++) {
    // s runs 0 at the entry to 1 at the tip; knots sit at k / chainCount.
    const s = (i / (rows - 1)) * chainCount;
    const lo = Math.min(Math.floor(s), chainCount - 1);
    const t = r6(s - lo);
    const vertex: MeshVertexWeight[] = [];
    // knot index 0 is the anchor bone; 1..chainCount are chain[0..chainCount-1].
    const push = (knot: number, weight: number) => {
      if (weight <= 0) return;
      if (knot === 0) vertex.push({ bone: 'anchor', weight: r6(weight) });
      else vertex.push({ bone: 'control', control: knot - 1, weight: r6(weight) });
    };
    push(lo, 1 - t);
    push(lo + 1, t);
    rowWeights.push(vertex);
  }
  const rowY = (i: number) => r6((i / (rows - 1)) * h);
  // left side, entry -> tip
  for (let i = 0; i < rows; i++) {
    points.push([0, rowY(i)]);
    weights.push(rowWeights[i]);
  }
  // right side, tip -> entry
  for (let i = rows - 1; i >= 0; i--) {
    points.push([r6(w), rowY(i)]);
    weights.push(rowWeights[i]);
  }

  const uvs: number[] = [];
  for (const [x, y] of points) uvs.push(r6(x / w), r6(y / h));

  // Quad strip. Left row i is index i; right row i is index (2*rows - 1 - i).
  const triangles: number[] = [];
  const L = (i: number) => i;
  const R = (i: number) => 2 * rows - 1 - i;
  for (let i = 0; i < rows - 1; i++) {
    triangles.push(L(i), L(i + 1), R(i + 1));
    triangles.push(L(i), R(i + 1), R(i));
  }

  return { kind: 'ribbon', points, uvs, triangles, weights, hullVertices: 2 * rows };
}
