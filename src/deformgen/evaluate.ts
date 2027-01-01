import { CompileError } from '../errors.ts';
import { DEFORM_ENVELOPE_SHAPES, DEFORM_TRANSFORM_KINDS, type DeformTransform } from '../types/deform-spec.ts';
import type { DeformEnvelopeReport, DeformSoftMask, DeformTransformReport, Rounder } from '../types/deform-report.ts';
import { deformFields } from './fields.ts';
import { affine, bend, turn, wave } from './models.ts';
import { transformReport } from './report.ts';
import { envelopeFields, envelopeReport, readMask, readRamp } from './weights.ts';

/**
 * Evaluate one transform over an attachment's setup geometry.
 *
 * `setup` is `x, y` per vertex, and what comes back is **one displacement per
 * vertex in the same space** — this function neither knows nor needs to know
 * which space that is. The caller owns it, and since issue #389 there are two:
 * the deform array's own space, where every vertex is one pair of one bone's
 * bind space and the result IS the array; and setup **world**, where a vertex
 * has several influences and the caller pushes each displacement into every one
 * of them through that bone's inverse. Either way the array handed in means one
 * thing all the way down it, which is the precondition the closed forms need.
 *
 * Returns a run as long as `setup`, so it always starts at deform index 0 and
 * covers the whole attachment. That is deliberate and it is not a convenience:
 * a transform is a model of the geometry rather than an edit of part of it, and
 * a partially applied model leaves a **step discontinuity at the end of the
 * run** — which is exactly one half of the defect issue #313 records, where a
 * 20-vertex run of a hand-authored ripple began 6.3px away from the unkeyed
 * vertex before it.
 */
export function evaluateDeformTransform(
  transform: DeformTransform,
  setup: readonly number[],
  round: Rounder,
  where: string,
  /**
   * Per-vertex `z` for this attachment, when it or its generator named a depth map.
   * Null when it named none — which is what makes `"depth": true` refusable by
   * name rather than silently falling back to a cylinder.
   */
  depth: readonly number[] | null = null,
  /**
   * The attachment's `soft` mask as its builder sampled it, or null when its
   * generator named none — what makes a `mask` envelope that names nothing
   * refusable by name (issue #1413).
   */
  soft: DeformSoftMask | null = null,
): DeformTransformReport {
  if (transform === null || typeof transform !== 'object' || Array.isArray(transform)) {
    throw new CompileError(`${where}: "transform" is ${JSON.stringify(transform)}; it is an object with a "kind"`, 'CE_DEFORM_TRANSFORM_OBJECT');
  }
  const fields = deformFields(where, CompileError);
  const { statedField } = fields;
  fields.refuseInherited(transform, 'kind');
  const kind = transform.kind;
  if (typeof kind !== 'string' || !(DEFORM_TRANSFORM_KINDS as readonly string[]).includes(kind)) {
    throw new CompileError(
      `${where}: "transform" has kind ${JSON.stringify(kind)}; this spec evaluates ${DEFORM_TRANSFORM_KINDS.join(', ')}. ` +
        'A model that is none of those is still authorable as a "vertices" run.', 'CE_DEFORM_TRANSFORM_KIND',
    );
  }
  // An envelope scales each vertex by its own weight, so a proof that holds of
  // the model — an affine's positive determinant, a power-1 bend's shear —
  // says nothing about the enveloped key, and the derived line must not claim it.
  const envelope = statedField(transform, 'envelope');

  // The motion schema assigns kind and both coordinate selectors to this entry.
  return transformReport(fields, kind, setup, round, (samples) => {
    switch (kind) {
      case 'yaw':
      case 'pitch':
        return turn(fields, samples, kind, transform, depth);
      case 'affine':
        return affine(fields, samples, statedField(transform, 'scale'), statedField(transform, 'about'));
      case 'wave':
        return wave(fields, samples, statedField(transform, 'amplitude'), statedField(transform, 'wavelength'),
          statedField(transform, 'phase'), statedField(transform, 'along'), statedField(transform, 'axis'));
      case 'bend':
        return bend(fields, samples, statedField(transform, 'amount'), statedField(transform, 'from'), statedField(transform, 'to'),
          statedField(transform, 'power'), statedField(transform, 'along'), statedField(transform, 'axis'));
    }
  }, envelope === undefined ? undefined : () => evaluateDeformEnvelope(envelope, setup, soft, round, where));
}

/**
 * Each vertex's envelope weight (issue #1413), refused by field name wherever
 * the envelope cannot mean what it says.
 *
 * `setup` is the array the model was evaluated over, so a ramp reads the same
 * positions in the same space the model did; `soft` is the attachment's
 * sampled mask, or null. Returns the weights on the model's grid with the
 * audit `explain` prints and the reach the two envelope refusals in
 * `evaluateDeformTransform` quote.
 */
export function evaluateDeformEnvelope(
  envelope: unknown,
  setup: readonly number[],
  soft: DeformSoftMask | null,
  round: Rounder,
  where: string,
): DeformEnvelopeReport & { reach: string } {
  const fields = deformFields(where, CompileError);
  const { e, count } = envelopeFields(fields, envelope, setup);
  if (e.mask !== undefined) {
    return envelopeReport(fields, readMask(fields, e.mask, count, soft, round), true);
  }
  const { pair, num } = fields;
  const axis = pair(e.axis, 'envelope.axis');
  const from = num(e.from, 'envelope.from');
  const to = num(e.to, 'envelope.to');
  const shape = DEFORM_ENVELOPE_SHAPES.find((name) => name === e.shape);
  if (shape === undefined) {
    throw new CompileError(
      `${where}: transform field "envelope.shape" is ${JSON.stringify(e.shape)}; it is one of ` +
        `${DEFORM_ENVELOPE_SHAPES.map((name) => JSON.stringify(name)).join(', ')} — how the weight rises from 0 at ` +
        '"from" to 1 at "to": "linear" is u, "smooth" is u²(3 − 2u)', 'CE_DEFORM_ENVELOPE_SHAPE',
    );
  }
  return envelopeReport(fields, readRamp(fields, setup, axis, from, to, shape, round), false);
}

/**
 * Refuse a weight outside [0, 1], naming the field that produced it, the vertex
 * and the value (issue #1413, Bar 2).
 *
 * ⚠️ Nothing a spec states can reach this, and that is stated rather than left
 * to be inferred: a ramp clamps `u` to [0, 1] and both shapes map [0, 1] onto
 * itself, and a mask's level is a sample of a greyscale sheet. It stands
 * because the multiplication is the whole of the envelope's effect and a
 * weight of 1.2 would push a vertex past the model — the shape of defect a
 * later shape or a later mask reader would bring in silently. Exported so the
 * selftest can hand it the weight no envelope produces and see it refuse.
 */
export function checkEnvelopeWeights(weights: readonly number[], field: string, where: string): void {
  deformFields(where, CompileError).checkEnvelopeWeights(weights, field);
}
