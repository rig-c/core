import { hypot2 } from '../numeric.ts';
import { maskWeights, rampWeights } from './envelope.ts';
import type { Fields } from './fields.ts';
import type { Samples } from './sampling.ts';

/** The fields of the two envelope forms, in the order a refusal names them. */
const ENVELOPE_RAMP_FIELDS = ['axis', 'from', 'to', 'shape'] as const;

export function envelopeFields(fields: Fields, envelope: unknown, setup: readonly number[]) {
  const { CompileError, where, setupCount, statedField } = fields;
  if (envelope === null || typeof envelope !== 'object' || Array.isArray(envelope)) {
    throw new CompileError(
      `${where}: transform field "envelope" is ${JSON.stringify(envelope)}; it is an object — a ramp ` +
        '`{ "axis", "from", "to", "shape" }` or a mask `{ "mask" }`', 'CE_DEFORM_ENVELOPE_OBJECT',
    );
  }
  const raw = envelope as Record<string, unknown>;
  const count = setupCount(setup, 'setup', false);
  const e = {
    mask: statedField(raw, 'mask', 'envelope.'),
    axis: statedField(raw, 'axis', 'envelope.'),
    from: statedField(raw, 'from', 'envelope.'),
    to: statedField(raw, 'to', 'envelope.'),
    shape: statedField(raw, 'shape', 'envelope.'),
  };
  const rampStated = ENVELOPE_RAMP_FIELDS.filter((f) => e[f] !== undefined);
  if (e.mask !== undefined && rampStated.length > 0) {
    throw new CompileError(
      `${where}: transform field "envelope" states "mask" ${JSON.stringify(e.mask)} beside the ramp's ` +
        `${rampStated.map((f) => `"${f}"`).join(', ')}. They are two answers to one question — what weight each vertex ` +
        'takes — and a key carrying both leaves a reader unable to say which one the output came from. Drop one.', 'CE_DEFORM_ENVELOPE_MASK_RAMP_CONFLICT',
    );
  }
  if (e.mask === undefined && rampStated.length === 0) {
    throw new CompileError(
      `${where}: transform field "envelope" is ${JSON.stringify(envelope)}, which states no weight at all. It is a ramp ` +
        '`{ "axis", "from", "to", "shape" }` or a mask `{ "mask" }`; a key that weighs every vertex 1 carries no envelope.', 'CE_DEFORM_ENVELOPE_WEIGHT_UNSTATED',
    );
  }
  return { e, count };
}

export function readMask(
  fields: Fields, mask: unknown, count: number,
  soft: { mask: string; levels: readonly number[] } | null, round: Samples['round'],
) {
  const { CompileError, where, checkEnvelopeWeights } = fields;
  if (soft === null) {
    throw new CompileError(
      `${where}: transform field "envelope.mask" is ${JSON.stringify(mask)}, and this attachment has no "soft" block, ` +
        'so the mask names nothing. An envelope\'s mask is the attachment\'s own soft mask (AUTHORING §3.4.6), the ' +
        'one its generator sampled at every vertex when the mesh was built; give the generator a "soft" block, or ' +
        'state a ramp instead.', 'CE_DEFORM_ENVELOPE_SOFT_REQUIRED',
    );
  }
  if (soft.mask !== mask) {
    throw new CompileError(
      `${where}: transform field "envelope.mask" is ${JSON.stringify(mask)}, and this attachment's soft mask is ` +
        `${JSON.stringify(soft.mask)}, so the mask names nothing it was built with. An envelope reads the mask the ` +
        'generator sampled at every vertex, and only that one.', 'CE_DEFORM_ENVELOPE_MASK_MISMATCH',
    );
  }
  if (soft.levels.length !== count) {
    // Unreachable while the sampler walks the same vertex list the mesh
    // emitted, as for a depth map; stated because a silent mismatch would
    // weigh one vertex by another's level.
    throw new CompileError(`${where}: the soft mask "${mask}" has ${soft.levels.length} sampled levels for ${count} vertices`, 'CE_DEFORM_SOFT_SAMPLE_COUNT');
  }
  // Check before rounding too. A level just outside the interval can land on an endpoint.
  checkEnvelopeWeights(soft.levels, 'envelope.mask');
  return maskWeights(soft.mask, soft.levels, round);
}

export function readRamp(
  fields: Fields, setup: readonly number[], axis: [number, number], from: number, to: number,
  shape: 'linear' | 'smooth', round: Samples['round'],
) {
  const { CompileError, where } = fields;
  const length = hypot2(axis[0], axis[1]);
  // The model's own resolution decides "unit", rather than a tolerance chosen
  // here: the diagonal written to seven places, `[0.7071068, 0.7071068]`, is
  // 1.0000000266 long and is the unit direction it says, and a length the
  // 1e-6 grid tells apart from 1 would scale every position the ramp
  // compares with `from` and `to`.
  if (round(length - 1) !== 0) {
    throw new CompileError(
      `${where}: transform field "envelope.axis" is [${axis[0]}, ${axis[1]}], whose length is ${round(length)}; it is a ` +
        'unit direction, length 1 on the model\'s 1e-6 grid. A longer or shorter one would scale every position the ' +
        'ramp compares with "from" and "to" — divide it by its length, and state "from" and "to" along the unit one.', 'CE_DEFORM_ENVELOPE_AXIS_UNIT',
    );
  }
  if (from === to) {
    throw new CompileError(
      `${where}: transform fields "envelope.from" and "envelope.to" are both ${from}; they are where the weight is 0 ` +
        'and where it is 1, so they differ — a ramp of no length is a step, and a step is the edge a model exists not to leave.', 'CE_DEFORM_ENVELOPE_ENDS_EQUAL',
    );
  }
  fields.checkSpan(from, to, 'envelope.to − envelope.from');
  return rampWeights(setup, axis, from, to, shape, round);
}

export function envelopeReport(fields: Fields, result: ReturnType<typeof maskWeights>, masked: boolean) {
  const { weights, stated, formula, reach } = result;
  fields.checkEnvelopeWeights(weights, masked ? 'envelope.mask' : 'envelope.shape');
  return {
    stated,
    formula,
    weights,
    zero: weights.filter((w) => w === 0).length,
    full: weights.filter((w) => w === 1).length,
    reach,
  };
}
