export class DepthError extends Error {}

export function finiteNumber(value: number, field: string): number {
  if (!Number.isFinite(value)) {
    throw new DepthError(`${field} is ${String(value)}; expected a finite number`);
  }
  return value;
}

/** Refuse a scale that carries no units. */
export function validateZScale(zScale: number, where: string): void {
  if (typeof zScale !== 'number' || !Number.isFinite(zScale)) {
    throw new DepthError(`${where}: "zScale" is ${typeof zScale === 'number' ? String(zScale) : JSON.stringify(zScale)}; it is a finite number of world units`);
  }
  if (zScale <= 0) {
    throw new DepthError(
      `${where}: "zScale" is ${zScale}; it is how many units the map's full range spans, so a positive number. ` +
        'To put the near end at the back, say "near": "black" — a negative scale states the same thing twice and ' +
        'the two can then disagree.',
    );
  }
}

/**
 * Both turn measurements use the same vertex and triangle numbering.
 * Walk by index so holes cannot disappear through map or every. Empty
 * geometry and degenerate triangles still have their own measured counts.
 */
export function checkMesh(
  points: ReadonlyArray<readonly [number, number]>,
  depths: readonly number[] | undefined,
  triangles: ReadonlyArray<number>,
): void {
  if (depths !== undefined && depths.length !== points.length) {
    throw new DepthError(`the mesh has ${points.length} vertices and ${depths.length} depths were supplied for it`);
  }
  for (let v = 0; v < points.length; v++) {
    const point = points[v];
    if (!Number.isFinite(point?.[0]) || !Number.isFinite(point?.[1])) {
      throw new DepthError(`mesh vertex ${v} is (${point?.[0]}, ${point?.[1]}); expected two finite coordinates`);
    }
    if (depths !== undefined && !Number.isFinite(depths[v])) {
      throw new DepthError(`mesh vertex ${v} depth is ${depths[v]}; expected a finite number`);
    }
  }
  if (triangles.length % 3 !== 0) {
    throw new DepthError(`mesh has ${triangles.length} indices; expected three per triangle`);
  }
  for (let i = 0; i < triangles.length; i++) {
    const v = triangles[i];
    if (!Number.isInteger(v) || v < 0 || v >= points.length) {
      throw new DepthError(`mesh triangle ${Math.floor(i / 3)} index ${i % 3} is ${v}; expected a vertex index in [0, ${points.length})`);
    }
  }
}
