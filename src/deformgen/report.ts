import type { Fields } from './fields.ts';
import { largestOffset, type ModelReading, type Samples } from './sampling.ts';
import type { envelopeReport } from './weights.ts';

type Weights = ReturnType<typeof envelopeReport>;

/** Sample first. Only a model that passed its own checks may read the envelope. */
export function transformReport<K extends string>(
  fields: Fields, kind: K, setup: readonly number[], round: Samples['round'],
  sampleModel: (samples: Samples) => ModelReading, weigh?: () => Weights,
) {
  const { CompileError, where, setupCount, num, checkSamples } = fields;
  const count = setupCount(setup, 'setup', true);
  const offsets = new Array<number>(setup.length);
  // -- the three values the all-zero refusal at the bottom reads (issue #350) -
  //
  // `identity` is whether the transform's own scalars state the identity, and it
  // is judged on the ROUNDED scalars rather than in float64 — a `degrees: 360`
  // turn leaves `sin t` at −2.4e−16, which is 0 on the grid a model is evaluated
  // on (`onModelGrid`), so a spec that states a whole revolution states the identity as
  // surely as `degrees: 0` does. `band` is the largest magnitude the closed form
  // reached *before* quantising, which is what separates a model that is
  // arithmetically zero (a band of float noise, ~1e−15) from one that is real
  // and smaller than that grid. `sampledTo` is the per-kind diagnosis.
  let band = 0;
  const widen = (d: number): number => {
    const m = Math.abs(d);
    if (m > band) band = m;
    return d;
  };

  const reading = sampleModel({ setup, count, offsets, round, widen, enveloped: weigh !== undefined });
  const { identity, identitySpelling, sampledTo, formula, derived } = reading;
  let { stated } = reading;
  // Finite inputs can still overflow a power, a reciprocal or the caller's grid.
  checkSamples(offsets, 'offsets');

  // -- a model the geometry sampled to nothing (issue #350) ------------------
  //
  // The model readers catch a parameter that cannot mean what it says —
  // `wavelength: 0`, a determinant at or below 0, a radius inside the part. This
  // is the same principle one step later: every parameter is individually legal,
  // and the model still evaluates to a run of zeros. The key then claims a
  // deformation, emits nothing, and *gates green* — `A35` is right that the run
  // fits and `A39` is right that no triangle moved, so neither can see it and
  // this is the only place it can be said.
  //
  // ⭐ **The distinguishing condition is where the identity is stated.** A key
  // that MEANS the setup pose says so in its own parameters — `degrees: 0` (or
  // any whole revolution), `amplitude: 0`, `amount: 0`, `scale: [1, 1]` — or
  // carries no run at all, which is the format's own `{ "t": … }`. Those pass.
  // What is refused is the pair that cannot both be true: parameters that state
  // a deformation, and an evaluation that is the identity. The two are not the
  // same event, and before this they printed the same line.
  if (!identity && offsets.every((d) => d === 0)) {
    throw new CompileError(
      `${where}: transform ${kind} states ${stated}, and every one of this attachment's ${count} vertices evaluates ` +
        `to an offset of 0 — the largest value the closed form reached at any of them is ${band.toExponential(3)}, ` +
        'which quantises to 0 on the 1e-6 grid a model is evaluated on. So the key states a deformation and ' +
        `emits the identity, and nothing downstream can tell it apart from a key that meant the setup pose. ` +
        `${sampledTo}. A key that MEANS the identity states it in its own parameters (${identitySpelling}) or carries ` +
        'no run at all.', 'CE_DEFORM_TRANSFORM_QUANTISED_IDENTITY',
    );
  }

  // -- the envelope (issue #1413) --------------------------------------------
  //
  // Applied to the run the model emits un-enveloped — the ROUNDED offsets, the
  // ones a key without the envelope writes — and rounded again, so every
  // emitted offset is `round(weight × that offset)` and a reader reproduces it
  // from the report's weights and the model. Applied after the refusal above,
  // so a model the geometry sampled to nothing keeps that refusal's diagnosis,
  // and before the two below, which are the envelope's own.
  const weighed = weigh?.();
  if (weighed !== undefined) {
    const plain = offsets.slice();
    for (let v = 0; v < count; v++) {
      offsets[2 * v] = round(weighed.weights[v] * plain[2 * v]);
      offsets[2 * v + 1] = round(weighed.weights[v] * plain[2 * v + 1]);
    }
    checkSamples(offsets, 'offsets');
    const moving = plain.some((d) => d !== 0);
    // ⭐ The same principle as the refusal above, one step on: every field is
    // legal and the envelope still makes the key mean something other than it
    // says. Weighing every moving vertex 0 states a deformation and emits the
    // identity; leaving every emitted number where it was is a field that
    // changes nothing — a reader's false lead about which model produced the
    // run. A key whose model states the identity is exempt from both: the
    // envelope multiplies the zeros it already said.
    if (!identity && moving && offsets.every((d) => d === 0)) {
      throw new CompileError(
        `${where}: transform ${kind} states ${stated} and moves ${plain.filter((d, i) => i % 2 === 0 && (d !== 0 || plain[i + 1] !== 0)).length} ` +
          `of ${count} vertices, and envelope ${weighed.stated} weighs every one of them 0 — so the key states a ` +
          `deformation and emits the identity. ${weighed.reach}`, 'CE_DEFORM_ENVELOPE_ZERO_WEIGHT',
      );
    }
    if (!identity && moving && offsets.every((d, i) => d === plain[i])) {
      throw new CompileError(
        `${where}: transform ${kind} states envelope ${weighed.stated}, and it changes no emitted number: every vertex ` +
          `the model moves takes weight 1 (${weighed.full} of ${count} vertices at 1, ${weighed.zero} at 0), so the run ` +
          `is the un-enveloped one and the envelope is a field a reader would credit for an output it did not shape. ` +
          `${weighed.reach}`, 'CE_DEFORM_ENVELOPE_NO_EFFECT',
      );
    }
    stated = `${stated} envelope(${weighed.stated})`;
  }

  const { maxOffset, maxOffsetVertex } = largestOffset(offsets, round, num, where);
  return {
    kind,
    stated,
    derived,
    formula,
    vertexCount: count,
    maxOffset,
    maxOffsetVertex,
    offsets,
    ...(weighed === undefined
      ? {}
      : {
          envelope: {
            stated: weighed.stated,
            formula: weighed.formula,
            weights: weighed.weights,
            zero: weighed.zero,
            full: weighed.full,
          },
        }),
  };
}
