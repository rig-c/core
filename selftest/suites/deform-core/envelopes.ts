import { probeDetail } from '../../support/report.ts';
import { CompileError } from '../../../src/errors.ts';
import { onModelGrid } from '../../../src/compile/keys-colour/number-grid.ts';
import { checkEnvelopeWeights, evaluateDeformEnvelope, evaluateDeformTransform, type DeformTransform, type DeformWave } from '../../../src/deformgen.ts';

export function runEnvelopeControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // Exercise the public evaluators directly. JSON cannot carry a hole or NaN,
  // and the mesh builder normally supplies complete pairs and sampled depths.
  {
    const xy = [-1, 0, 0, 1, 1, 2];
    const wave: DeformWave = { kind: 'wave', amplitude: 2, wavelength: 4, along: 'x', axis: 'y' };
    const run = (setup: number[], patch: Partial<DeformWave> = {}) =>
      evaluateDeformTransform({ ...wave, ...patch }, setup, onModelGrid, 'probe');
    const depth = (z: number[]) => evaluateDeformTransform({ kind: 'pitch', degrees: 15, depth: true }, xy, onModelGrid, 'probe', z);
    const mask = (levels: number[]) => evaluateDeformEnvelope({ mask: 'cloth' }, xy, { mask: 'cloth', levels }, onModelGrid, 'probe');
    const finite = 'CE_DEFORM_FIELD_NUMBER_FINITE';
    const pair = 'CE_DEFORM_FIELD_PAIR';
    const range = 'CE_DEFORM_ENVELOPE_WEIGHT_RANGE';
    const refusals = (id: string, rows: [string, string, () => unknown][], why: string): void => {
      const faults: string[] = [];
      for (const [field, code, read] of rows) {
        try {
          read();
          faults.push(`${field} accepted, expected ${code}`);
        } catch (err) {
          if (!(err instanceof CompileError && err.code === code && err.message.startsWith('probe:') && err.message.includes(field))) {
            faults.push(`${field} expected ${code}, got ${String(err)}`);
          }
        }
      }
      say(id, faults.length === 0, probeDetail(faults.length === 0, faults, `${rows.length} named refusals`), why);
    };
    const sparse = xy.slice();
    delete sparse[1];
    refusals('DM14_DEFORM_SETUP_AND_DEPTH_REQUIRE_COMPLETE_FINITE_SAMPLES', [
      ['setup', pair, () => run([])],
      ['setup[2]', pair, () => run([1, 0, 2])],
      ['setup[1]', finite, () => run(sparse)],
      ['setup[0]', finite, () => run([NaN, 0])],
      ['setup[0]', pair, () => evaluateDeformEnvelope({ axis: [0, 1], from: 0, to: 2, shape: 'smooth' }, [1], null, onModelGrid, 'probe')],
      ['depth[0]', finite, () => depth(new Array<number>(3))],
      ['depth[1]', finite, () => depth([1, Infinity, 3])],
    ], 'A missing y can be invisible to an x-driven wave. A partial pair gives a fractional vertex count.');
    refusals('DM15_DEFORM_SCALARS_OFFSETS_AND_PEAK_STAY_FINITE', [
      ['amplitude', finite, () => run(xy, { amplitude: NaN })],
      ['phase', finite, () => run(xy, { phase: Infinity })],
      ['wavelength', finite, () => run(xy, { wavelength: Infinity })],
      ['wavelength 0', 'CE_DEFORM_WAVELENGTH_ZERO', () => run(xy, { wavelength: 0 })],
      ['offsets[1]', finite, () => run(xy, { wavelength: Number.MIN_VALUE })],
      ['offsets[4]', finite, () => evaluateDeformTransform(
        { kind: 'bend', along: 'y', axis: 'x', from: 0, to: 1, amount: 1, power: 1024 }, xy, onModelGrid, 'probe')],
      ['maxOffset', finite, () => evaluateDeformTransform({ kind: 'affine', scale: [2, 1] }, [1e160, 0], (v) => v, 'probe')],
      ['every one', 'CE_DEFORM_TRANSFORM_QUANTISED_IDENTITY', () => run([0, 0, 0, 0])],
    ], 'A finite input can overflow in the reciprocal, a power or the squared offset length.');
    refusals('DM16_DEFORM_MASK_LEVELS_ARE_NUMERIC_AND_IN_RANGE_BEFORE_ROUNDING', [
      ['vertex 1', range, () => mask([0, 1 + 1e-8, 1])],
      ['vertex 0', range, () => mask(new Array<number>(3))],
      ['vertex 1', range, () => mask([0, -1, 1])],
      ['vertex 0', range, () => checkEnvelopeWeights([null as unknown as number], 'envelope.mask', 'probe')],
    ], 'Rounding a level just above one or coercing null to zero hides a malformed mask.');
    // The three wave samples are at -π/2, 0 and π/2.
    const report = evaluateDeformTransform({ ...wave, envelope: { mask: 'cloth' } }, xy, onModelGrid, 'probe', null,
      { mask: 'cloth', levels: [0.25, 0.5, 1] });
    say('DM17_DEFORM_MASK_SCALES_THE_TWO_WAVE_EXTREMA_IN_VERTEX_ORDER',
      JSON.stringify(report.offsets) === '[0,-0.5,0,0,0,2]' && report.maxOffset === 2 && report.maxOffsetVertex === 2,
      JSON.stringify(report), 'The two peaks carry different weights, so reversing the sample order changes the maximum vertex.');

    // The prototype belongs to this array alone. The same value in an own
    // slot is legal, but the prototype cannot supply a missing sample.
    function inherited(values: number[], i: number): number[] {
      const copy = values.slice();
      delete copy[i];
      Object.setPrototypeOf(copy, Object.assign(Object.create(Array.prototype), { [i]: values[i] }));
      return copy;
    }
    refusals('DM18_DEFORM_HOLES_CANNOT_BORROW_PROTOTYPE_SAMPLES', [
      ['"setup[1]" is undefined', finite, () => run(inherited(xy, 1))],
      ['"depth[1]" is undefined', finite, () => depth(inherited([1, 2, 3], 1))],
      ['vertex 1 at undefined', range, () => mask(inherited([0, 0.5, 1], 1))],
      ['"envelope.axis[0]" is undefined', finite, () => evaluateDeformEnvelope(
        { axis: inherited([1, 0], 0), from: -1, to: 1, shape: 'linear' }, xy, null, onModelGrid, 'probe')],
    ], 'A hole is missing even if a numeric property on the prototype makes a direct index read look valid.');

    const ramp = (from: number, to: number, setup = xy) =>
      evaluateDeformEnvelope({ axis: [1, 0], from, to, shape: 'linear' }, setup, null, onModelGrid, 'probe');
    refusals('DM19_DEFORM_SPANS_AND_FLOAT32_RESULTS_MUST_BE_FINITE', [
      ['"envelope.to − envelope.from" is Infinity', finite, () => ramp(-1e308, 1e308)],
      ['"envelope.to − envelope.from" is -Infinity', finite, () => ramp(1e308, -1e308)],
      ['"bend.to − bend.from" is Infinity', finite, () => evaluateDeformTransform(
        { kind: 'bend', along: 'x', axis: 'y', from: -1e308, to: 1e308, amount: 2 }, xy, onModelGrid, 'probe')],
      ['"bend.to − bend.from" is Infinity', finite, () => evaluateDeformTransform(
        { kind: 'bend', along: 'x', axis: 'y', from: -1e308, to: 1e308, amount: 0 }, xy, onModelGrid, 'probe')],
      ['"offsets[0]" is Infinity', finite, () => evaluateDeformTransform(
        { kind: 'affine', scale: [3, 1] }, [2e38, 0], onModelGrid, 'probe')],
    ], 'A span can overflow before division and return zero at the midpoint. A finite displacement can overflow on the grid.');

    const reversed = ramp(1, -1);
    // A span need not fit float32. It is a divisor in double precision.
    const wide = ramp(-2e38, 2e38);
    const empty = ramp(1, -1, []);
    const duplicate = run([1, 0, 1, 0], { wavelength: -4 });
    const named = ['__proto__', 'constructor'].map((name) =>
      evaluateDeformEnvelope({ mask: name }, xy, { mask: name, levels: [0, 0.5, 1] }, onModelGrid, 'probe'));
    say('DM20_DEFORM_REVERSED_SPANS_EMPTY_REACH_AND_REPEATED_VERTICES_KEEP_THEIR_MEANING',
      JSON.stringify(reversed.weights) === '[1,0.5,0]' && JSON.stringify(wide.weights) === '[0.5,0.5,0.5]' &&
      empty.weights.length === 0 &&
      empty.reach === 'The attachment has no vertices.' && JSON.stringify(duplicate.offsets) === '[0,-2,0,-2]' &&
      duplicate.maxOffsetVertex === 0 && named.every((row) => JSON.stringify(row.weights) === '[0,0.5,1]'),
      JSON.stringify({ reversed, wide, empty, duplicate, named }),
      'Direction can reverse. Equal peaks keep the first vertex, and a mask name is a string even when it names a prototype property.');

    const turn = { kind: 'yaw', degrees: 20, radius: 4 } as const;
    const evalTransform = (transform: DeformTransform) => evaluateDeformTransform(transform, xy, onModelGrid, 'probe');
    const bool = 'CE_DEFORM_FIELD_BOOLEAN';
    refusals('DM21_DEFORM_TURN_FLAGS_DO_NOT_SILENTLY_TAKE_THE_DEFAULT', [
      ['"depth" is "false"', bool, () => evalTransform({ ...turn, depth: 'false' } as unknown as DeformTransform)],
      ['"narrowing" is "false"', bool, () => evalTransform({ ...turn, narrowing: 'false' } as unknown as DeformTransform)],
    ], 'The direct evaluator requires real booleans. A string must not silently select cylinder depth or leave foreshortening enabled.');

    const fromPrototype = 'CE_DEFORM_FIELD_INHERITED';
    refusals('DM22_TRANSFORMS_AND_ENVELOPES_READ_ONLY_STATED_FIELDS', [
      ['"kind" is inherited', fromPrototype, () => evalTransform(Object.create(wave) as DeformTransform)],
      ['"phase" is inherited', fromPrototype, () => evalTransform(Object.assign(Object.create({ phase: 90 }), wave) as DeformTransform)],
      ['"envelope.mask" is inherited', fromPrototype, () => evaluateDeformEnvelope(
        Object.create({ mask: 'cloth' }), xy, { mask: 'cloth', levels: [0, 0.5, 1] }, onModelGrid, 'probe')],
    ], 'An inherited field can change an evaluation while disappearing from the serialized spec.');
  }
}
