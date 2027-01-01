import { channelAt, keyIndexAt } from '../animation/curves.ts';
import type { CoreKey } from '../animation/timelines.ts';
import type { CompiledDocument } from '../index.ts';
import type { AdditiveCell, AdditiveMode, AdditiveValue } from './catalogue.ts';

/** Inputs and accumulated readings for one skin view and start state. */
export interface CellProbe {
  doc: CompiledDocument;
  active: ReadonlySet<string>;
  state: AdditiveCell['state'];
  mode: AdditiveMode;
  shift: number;
  times: readonly number[];
  values: AdditiveValue[];
  wrote: boolean;
  again: boolean;
}

/** One field moved by an adding kind: its two sums from `current`. */
export function addField(probe: CellProbe, field: string, t: number, current: number, delta: number): void {
  const before = String(current);
  const once = current + delta;
  const onceText = String(once);
  const twice = String(once + delta);
  probe.values.push({ field, t, before, once: onceText, twice });
  probe.wrote ||= onceText !== before;
  probe.again ||= twice !== onceText;
}

/** The keyed channels at `t`, the probe's times all at or after the first key. */
export function channelsAt(keys: readonly CoreKey[], t: number): number[] {
  const i = keyIndexAt(keys, t);
  if (i < 0) return [];
  return keys[i].values.map((_v, c) => channelAt(keys, i, c, t));
}

/** A number written through the setup blend at alpha 1: whether it moves `current`. */
export function blendMoves(current: number, value: number): boolean {
  return String(current + (value - current)) !== String(current);
}
