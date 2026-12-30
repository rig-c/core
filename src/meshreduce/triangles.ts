/** Triangle geometry shared by interpolation, insertion and the Delaunay pass. */
type Pt = readonly [number, number];

/** Barycentric coordinates of `p` in the triangle a, b, c, or null for a triangle with no area. */
export function barycentric(p: Pt, a: Pt, b: Pt, c: Pt): [number, number, number] | null {
  const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
  if (Math.abs(det) < 1e-12) return null;
  const l0 = ((b[1] - c[1]) * (p[0] - c[0]) + (c[0] - b[0]) * (p[1] - c[1])) / det;
  const l1 = ((c[1] - a[1]) * (p[0] - c[0]) + (a[0] - c[0]) * (p[1] - c[1])) / det;
  return [l0, l1, 1 - l0 - l1];
}

/**
 * The two triangles a split of the edge a–b at the new vertex `m` makes of `tri`, winding kept, or null when `tri`
 * does not have that edge — the one rule `splitEdge` writes and `degenerateInsertion` reads (issue #1311).
 */
export function splitPieces(tri: readonly [number, number, number], a: number, b: number, m: number): [[number, number, number], [number, number, number]] | null {
  const i = tri.indexOf(a);
  const j = tri.indexOf(b);
  if (i === -1 || j === -1) return null;
  // Rotate so the edge is the triangle's first two corners, in its own winding.
  const r = (j - i + 3) % 3 === 1 ? i : j;
  const x = tri[r];
  const y = tri[(r + 1) % 3];
  const c = tri[(r + 2) % 3];
  return [[x, m, c], [m, y, c]];
}

/** The three triangles an insertion of the new vertex `m` inside `tri` makes of it — `insertPoint`'s rule. */
export function fanPieces(tri: readonly [number, number, number], m: number): Array<[number, number, number]> {
  return [[tri[0], tri[1], m], [tri[1], tri[2], m], [tri[2], tri[0], m]];
}

/** Twice the signed area of p, q, r in drawing px (y down), the orientation test the flip reads. */
export function orient(p: Pt, q: Pt, r: Pt): number {
  return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
}

/**
 * sin(α + β) for the angles α at `c` and β at `d` opposite the edge a–b — negative exactly when α + β > π, the edge
 * is then not locally Delaunay. From cross and dot products and square roots only, so it reads the same wherever IEEE
 * arithmetic does (no libm call).
 */
export function oppositeAngleSine(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const angle = (o: Pt): { sin: number; cos: number } => {
    const ux = a[0] - o[0];
    const uy = a[1] - o[1];
    const vx = b[0] - o[0];
    const vy = b[1] - o[1];
    const lengths = Math.sqrt(ux * ux + uy * uy) * Math.sqrt(vx * vx + vy * vy);
    return { sin: Math.abs(ux * vy - uy * vx) / lengths, cos: (ux * vx + uy * vy) / lengths };
  };
  const p = angle(c);
  const q = angle(d);
  return p.sin * q.cos + p.cos * q.sin;
}
