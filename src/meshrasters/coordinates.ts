/** A coordinate as a key: its shortest round-trip decimal, with a negative zero told from a positive one. */
export function coordKey(v: number): string {
  return v === 0 && 1 / v < 0 ? '-0' : String(v);
}

/** Equal coordinate by coordinate, a zero's sign included. */
export function samePolygon(a: ReadonlyArray<readonly [number, number]>, b: Float64Array): boolean {
  if (a.length * 2 !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i][0], b[i * 2]) || !Object.is(a[i][1], b[i * 2 + 1])) return false;
  return true;
}

export function flat(p: ReadonlyArray<readonly [number, number]>): Float64Array {
  const out = new Float64Array(p.length * 2);
  for (let i = 0; i < p.length; i++) {
    out[i * 2] = p[i][0];
    out[i * 2 + 1] = p[i][1];
  }
  return out;
}

export function pointKey(p: readonly [number, number]): string {
  return `${coordKey(p[0])},${coordKey(p[1])}`;
}
