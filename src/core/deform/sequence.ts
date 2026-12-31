import { keyIndexAt } from '../animation/curves.ts';
import { CoreInputError } from '../index/schema.ts';
import type { CoreSequenceKey } from './timelines.ts';

/** The step a sequence adds to its quotient before flooring it — the header's measurement. */
export const SEQUENCE_EPSILON = 0.00001;

/** The frame a sequence timeline shows at `t`, or `null` before its first key — the header's *Sequence*. */
export function sequenceFrameAt(keys: readonly CoreSequenceKey[], count: number, t: number): number | null {
  const i = keyIndexAt(keys, t);
  if (i < 0) return null;
  const k = keys[i];
  let n = k.index;
  if (k.mode !== 'hold' && k.delay > 0) n += Math.floor((t - k.time) / k.delay + SEQUENCE_EPSILON);
  const reverse = k.mode.endsWith('Reverse');
  const base = reverse ? k.mode.slice(0, -'Reverse'.length) : k.mode;
  let f: number;
  if (base === 'hold' || base === 'once') f = Math.min(n, count - 1);
  else if (base === 'loop') f = n % count;
  else {
    const period = 2 * (count - 1);
    f = period === 0 ? 0 : n % period;
    if (f >= count) f = period - f;
  }
  if (!Number.isFinite(f)) throw new CoreInputError(`sequence key ${i} at ${k.time}: mode "${k.mode}", index ${k.index}, delay ${k.delay}, sample time ${t} and ${count} frames produce frame ${f}, expected a finite frame index`);
  return reverse ? count - 1 - f : f;
}

/** What evaluates a sequence timeline at `t`: `sequenceFrameAt` unless a plant passes another. */
export type SequenceEvaluator = (keys: readonly CoreSequenceKey[], count: number, t: number) => number | null;
