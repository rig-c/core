import { createHash } from 'node:crypto';
import type { MotionReferenceInput } from './contract.ts';

/** One digest per bound field, so a mismatch names the field instead of accepting a stale pose or mask. */
export function boundDigests(input: MotionReferenceInput): Record<string, string> {
  // JSON.stringify maps -0 to 0, drops undefined object fields, and maps non-finite numbers to null. A bound
  // option's signed zero can survive validation and is echoed in a report, so these are not safe digest aliases.
  const exact = (value: unknown, visiting = new Set<object>()): unknown => {
    if (value === null) return ['null'];
    if (typeof value === 'number') return ['number', Object.is(value, -0) ? '-0' : String(value)];
    if (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'undefined') return [typeof value, value ?? null];
    if (typeof value !== 'object') return [typeof value, String(value)];
    if (visiting.has(value)) throw new Error('cyclic bound input');
    visiting.add(value);
    const encoded = Array.isArray(value)
      ? ['array', Array.from({ length: value.length }, (_, i) => Object.prototype.hasOwnProperty.call(value, i) ? exact(value[i], visiting) : ['hole'])]
      : ['object', Object.keys(value).map((key) => [key, exact((value as Record<string, unknown>)[key], visiting)])];
    visiting.delete(value);
    return encoded;
  };
  const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(exact(value))).digest('hex');
  return {
    reference: digest(input.reference),
    schedule: digest(input.schedule),
    attachments: digest(input.attachments.map((a) => ({
      attachment: a.attachment,
      art: { threshold: a.art.threshold, frame: a.art.frame, mask: {
        width: a.art.mask.width,
        height: a.art.mask.height,
        alpha: createHash('sha256').update(a.art.mask.alpha).digest('hex'),
      } },
      finalThreshold: a.finalThreshold,
      minArtSamples: a.minArtSamples,
      regions: a.regions,
    }))),
    referenceArtFit: digest(input.referenceArtFit),
    candidateArtFit: digest(input.candidateArtFit),
    bounds: digest(input.bounds),
    motionRequired: digest(input.motionRequired),
    perFrame: digest(input.perFrame),
    motionAmplitude: digest({ present: Object.prototype.hasOwnProperty.call(input, 'motionAmplitude'), value: input.motionAmplitude }),
    overBound: digest({ present: Object.prototype.hasOwnProperty.call(input, 'overBound'), value: input.overBound }),
  };
}
