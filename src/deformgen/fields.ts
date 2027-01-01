/**
 * The public entry supplies the error class and key location once per call.
 * Keep these readers independent of the compiler's spec and report types.
 */
export function deformFields(where: string, CompileError: new (message: string, code: string) => Error) {
  // Reading a hole by index alone can pick up a value on the prototype.
  function sample(values: readonly number[], i: number): number | undefined {
    return Object.hasOwn(values, i) ? values[i] : undefined;
  }

  /** A prototype value would disappear on the spec's JSON round trip. */
  function refuseInherited(value: object, key: string, prefix = ''): void {
    if (!Object.hasOwn(value, key) && key in value) {
      throw new CompileError(`${where}: transform field "${prefix}${key}" is inherited; state it as an own property`, 'CE_DEFORM_FIELD_INHERITED');
    }
  }

  function statedField<T extends object, K extends Extract<keyof T, string>>(value: T, key: K, prefix = ''): T[K] {
    refuseInherited(value, key, prefix);
    return value[key];
  }

  function optionalBoolean(value: unknown, field: string): boolean | undefined {
    if (value === undefined || typeof value === 'boolean') return value;
    throw new CompileError(`${where}: transform field "${field}" is ${JSON.stringify(value)}; it is true or false`, 'CE_DEFORM_FIELD_BOOLEAN');
  }

  /** One required finite number, refused by field name rather than compiled as a NaN. */
  function num(value: unknown, field: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new CompileError(`${where}: transform field "${field}" is ${typeof value === 'number' ? String(value) : JSON.stringify(value)}; it is a finite number the spec has to state`, 'CE_DEFORM_FIELD_NUMBER_FINITE');
    }
    return value;
  }

  /** One required `[a, b]`. */
  function pair(value: unknown, field: string): [number, number] {
    if (!Array.isArray(value) || value.length !== 2) {
      throw new CompileError(`${where}: transform field "${field}" is ${JSON.stringify(value)}; it is a pair, [x, y]`, 'CE_DEFORM_FIELD_PAIR');
    }
    return [num(sample(value, 0), `${field}[0]`), num(sample(value, 1), `${field}[1]`)];
  }

  /**
   * The two axis fields, as indices into an `x, y` pair.
   *
   * `along === axis` is refused: a displacement of x driven by x is a stretch
   * along one axis, which `affine` states as a scale — and states with a
   * determinant, so it carries the proof that this kind cannot.
   */
  function axes(along: unknown, axis: unknown, kind: string): [0 | 1, 0 | 1] {
    for (const [name, value] of [
      ['along', along],
      ['axis', axis],
    ] as const) {
      if (value !== 'x' && value !== 'y') {
        throw new CompileError(`${where}: transform ${kind} has ${name}=${JSON.stringify(value)}; it is "x" or "y"`, 'CE_DEFORM_COORDINATE_NAME');
      }
    }
    if (along === axis) {
      throw new CompileError(
        `${where}: transform ${kind} reads ${String(along)} and displaces ${String(axis)} — the same coordinate, which is a ` +
          'stretch rather than a bend or a wave. An affine scale states that, and states the determinant that proves it ' +
          'keeps every triangle\'s winding.', 'CE_DEFORM_SAME_READ_DISPLACE_AXIS',
      );
    }
    return [along === 'x' ? 0 : 1, axis === 'x' ? 0 : 1];
  }

  /** Check both coordinates even when the selected model reads only one. */
  function checkSamples(values: readonly number[], name: string): void {
    for (let i = 0; i < values.length; i++) {
      const value = sample(values, i);
      if (!Number.isFinite(value)) num(value, `${name}[${i}]`);
    }
  }

  function setupCount(setup: readonly number[], name: string, requireVertex: boolean): number {
    // A report names a maximum vertex, so it needs at least one complete pair.
    // A standalone envelope can explicitly report an empty reach.
    if (setup.length === 0 && requireVertex) pair(setup, name);
    if (setup.length % 2 !== 0) pair(setup.slice(-1), `${name}[${setup.length - 1}]`);
    checkSamples(setup, name);
    return setup.length / 2;
  }

  // Check both raw mask samples and the weights returned by the rounder.
  function checkEnvelopeWeights(weights: readonly number[], field: string): void {
    for (let v = 0; v < weights.length; v++) {
      const w = sample(weights, v);
      if (w === undefined || !Number.isFinite(w) || w < 0 || w > 1) {
        throw new CompileError(
          `${where}: transform field "${field}" weighs vertex ${v} at ${w}; an envelope's weight is in [0, 1] — 0 leaves ` +
            'the vertex where it is and 1 moves it the whole way the model says, and nothing past either end is a weight.', 'CE_DEFORM_ENVELOPE_WEIGHT_RANGE',
        );
      }
    }
  }

  // Two finite, opposite endpoints can subtract to infinity. Dividing a
  // finite numerator by that span would silently place it at the origin.
  function checkSpan(from: number, to: number, name: string): void {
    num(to - from, name);
  }

  return { where, CompileError, refuseInherited, statedField, optionalBoolean, num, pair, axes, checkSamples, setupCount, checkEnvelopeWeights, checkSpan };
}

export type Fields = ReturnType<typeof deformFields>;
