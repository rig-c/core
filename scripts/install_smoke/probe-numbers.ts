// Embedded verbatim after transpilation so each probe runs without checkout imports.
// Keep both helpers self-contained.
export function withinTolerance(value: unknown, expected: number, tolerance: number): boolean {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value - expected) <= tolerance;
}

// JSON.stringify alone folds -0 into 0 and replaces nonfinite array elements with null.
// The direct and bundled posers must agree on all six components of every named bone.
export function boneRow(name: string, components: readonly number[]): string {
  if (components.length !== 6 || !components.every(Number.isFinite)) {
    throw new Error('expected six finite matrix and origin components for bone ' + JSON.stringify(name));
  }
  const numbers = components.map((n) => Object.is(n, -0) ? '-0' : String(n));
  return '[' + JSON.stringify(name) + ',' + numbers.join(',') + ']';
}
