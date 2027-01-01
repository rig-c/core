export type Pt = [number, number];

/** A world polygon's signed area, doubled: positive when counter-clockwise (y up). */
export function signedArea2(polygon: readonly number[]): number {
  let a = 0;
  const n = polygon.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += polygon[2 * i] * polygon[2 * j + 1] - polygon[2 * j] * polygon[2 * i + 1];
  }
  return a;
}

/** Both the draw plan and the oracle rows need complete, representable points. */
export function coordinateProblem(polygon: readonly number[]): string | null {
  if (polygon.length % 2 !== 0) return `it has ${polygon.length} coordinates, and each vertex needs an x and y`;
  for (let i = 0; i < polygon.length; i++) {
    const coordinate = Object.hasOwn(polygon, i) ? polygon[i] : undefined;
    if (coordinate === undefined || !Number.isFinite(coordinate)) return `coordinate ${i} is ${String(coordinate)}, not a finite number`;
    if (!Number.isFinite(Math.fround(coordinate))) return `coordinate ${i} (${coordinate}) exceeds the finite Float32 range`;
  }
  return null;
}

/** Why a world polygon is not one the core clips against — not strictly convex — or null. */
export function convexWhy(polygon: readonly number[]): string | null {
  return coordinateProblem(polygon) ?? turnProblem(polygon);
}

/** The turn test after the caller has checked the coordinates. */
export function turnProblem(polygon: readonly number[]): string | null {
  const n = polygon.length / 2;
  if (n < 3) return `it has ${n} vertex(es)`;
  let sign = 0;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = [polygon[2 * i], polygon[2 * i + 1]];
    const j = (i + 1) % n;
    const k = (i + 2) % n;
    const cross = (polygon[2 * j] - ax) * (polygon[2 * k + 1] - polygon[2 * j + 1]) - (polygon[2 * j + 1] - ay) * (polygon[2 * k] - polygon[2 * j]);
    if (cross === 0) return `vertices ${i}, ${j} and ${k} are collinear or repeated`;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return `vertex ${j} turns against the others (a reflex vertex)`;
  }
  return null;
}

export function pointsOf(polygon: readonly number[]): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i + 1 < polygon.length; i += 2) pts.push([polygon[i], polygon[i + 1]]);
  return pts;
}

export function cross3(o: Pt, a: Pt, b: Pt): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}
