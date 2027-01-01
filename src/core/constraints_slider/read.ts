import type { ModelBone } from '../../model.ts';
import type { CoreCurve, CoreKey } from '../animation/timelines.ts';
import { TRANSFORM_PROPERTIES, isRecord, type TransformProperty } from '../constraints/records.ts';
import type { CoreAnimation } from '../index.ts';
import type { CoreSliderRecord, CoreSliderTimeline } from './types.ts';

/** The fields a slider's record may carry after `kind`, `name`, `declaredIn` (`buildRigConstraint` in `src/compile.ts`). */
export const SLIDER_FIELDS = ['animation', 'additive', 'loop', 'mix', 'bone', 'property', 'from', 'to', 'scale', 'max', 'local', 'time', 'skin'] as const;

/**
 * A slider's record, read field by field — every field the writer can write
 * for the kind and no other, each of its type, the animation one of the
 * document's, the dial a bone of it — or `undefined` with the problems named.
 * An absent field reads the parser's value (the header): `mix` 1, `time`,
 * `from`, `to` 0, `scale` 1, the flags false.
 */
export function readSliderRecord(raw: Record<string, unknown>, name: string, where: string, bones: readonly ModelBone[], animations: readonly CoreAnimation[], problems: string[]): CoreSliderRecord | undefined {
  const before = problems.length;
  for (const key of Object.keys(raw)) {
    if (key === 'kind' || key === 'name' || key === 'declaredIn') continue;
    if (!(SLIDER_FIELDS as readonly string[]).includes(key)) problems.push(`${where}: field "${key}" is not one this reader knows; it reads [${SLIDER_FIELDS.join(', ')}]`);
  }
  const num = (key: string, dflt: number): number => {
    const v = raw[key];
    if (v === undefined) return dflt;
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      problems.push(`${where}: ${key} is ${JSON.stringify(v)}, not a finite number`);
      return dflt;
    }
    return v;
  };
  const flag = (key: string): boolean => {
    const v = raw[key];
    if (v === undefined) return false;
    if (typeof v !== 'boolean') {
      problems.push(`${where}: ${key} is ${JSON.stringify(v)}, not a boolean`);
      return false;
    }
    return v;
  };
  const anim = animations.find((a) => a.name === raw.animation);
  if (anim === undefined) problems.push(`${where}: a slider's animation is ${JSON.stringify(raw.animation)}, not an animation of this document`);
  const byName = new Map(bones.map((b) => [b.name, b]));
  let bone: string | null = null;
  if (raw.bone !== undefined) {
    if (typeof raw.bone !== 'string' || !byName.has(raw.bone)) problems.push(`${where}: bone is ${JSON.stringify(raw.bone)}, not a bone of this document`);
    else bone = raw.bone;
  }
  let property: TransformProperty = 'rotate';
  if (raw.property !== undefined) {
    const p = TRANSFORM_PROPERTIES.find((x) => x === raw.property);
    if (p === undefined) problems.push(`${where}: property is ${JSON.stringify(raw.property)}, none of ${TRANSFORM_PROPERTIES.join(', ')}`);
    else property = p;
  }
  num('max', 0);
  const loop = flag('loop');
  const setup = new Map<string, ModelBone>();
  for (const target of anim?.timelines.bones ?? []) {
    const b = byName.get(target.name);
    if (b !== undefined) setup.set(b.name, b);
  }
  const record: CoreSliderRecord = {
    kind: 'slider', name, animation: anim?.name ?? '', timelines: anim?.timelines ?? { declared: 0, duration: 0, bones: [], slots: [], later: [], attachments: [], drawOrder: [], events: [] }, physics: [], setup,
    additive: flag('additive'), loop, mix: num('mix', 1), time: num('time', 0), bone, property,
    from: num('from', 0), to: num('to', 0), scale: num('scale', 1), local: flag('local'), skin: flag('skin'), listedBySkin: false,
  };
  return problems.length === before ? record : undefined;
}

/**
 * The slider timelines of one animation record's `constraints.slider`, read:
 * each names a distinct declared slider, each timeline is `time` or `mix`
 * and appears once, and its keys carry only `time`, `value` and `curve`. Times
 * strictly increase both as stated and after rounding to Float32.
 */
export function readSliderTimelines(value: unknown, label: string, declared: ReadonlyArray<{ kind: string; name: string }>, problems: string[]): CoreSliderTimeline[] {
  const out: CoreSliderTimeline[] = [];
  if (!Array.isArray(value)) return out;
  const seen = new Set<string>();
  for (let i = 0; i < value.length; i++) {
    const at = `${label}.constraints.slider[${i}]`;
    const entry: unknown = Object.hasOwn(value, i) ? value[i] : undefined;
    if (!isRecord(entry) || typeof entry.name !== 'string') {
      problems.push(`${at} names no slider`);
      continue;
    }
    if (!declared.some((c) => c.kind === 'slider' && c.name === entry.name)) problems.push(`${at}: "${entry.name}" is not a slider of this document`);
    if (seen.has(entry.name)) problems.push(`${at}: slider "${entry.name}" is keyed by more than one target entry`);
    seen.add(entry.name);
    const tl: CoreSliderTimeline = { name: entry.name, time: null, mix: null };
    if (!Array.isArray(entry.timelines)) {
      problems.push(`${at}: timelines is not a list`);
      continue;
    }
    for (let j = 0; j < entry.timelines.length; j++) {
      const tat = `${at}.timelines[${j}]`;
      const raw: unknown = Object.hasOwn(entry.timelines, j) ? entry.timelines[j] : undefined;
      if (!isRecord(raw) || (raw.name !== 'time' && raw.name !== 'mix')) {
        problems.push(`${tat}: ${JSON.stringify(isRecord(raw) ? raw.name : raw)} is not a slider timeline; a slider keys time and mix`);
        continue;
      }
      const which = raw.name;
      if (tl[which] !== null) problems.push(`${tat}: "${which}" is keyed twice on slider "${entry.name}"`);
      tl[which] = readKeys(raw.keys, `${tat} "${which}"`, problems);
    }
    out.push(tl);
  }
  return out;
}

function readKeys(value: unknown, at: string, problems: string[]): CoreKey[] {
  const keys: CoreKey[] = [];
  if (!Array.isArray(value) || value.length === 0) {
    problems.push(`${at}: keys is not a non-empty list`);
    return keys;
  }
  let last = -Infinity;
  for (let j = 0; j < value.length; j++) {
    const kat = `${at}.keys[${j}]`;
    const k: unknown = Object.hasOwn(value, j) ? value[j] : undefined;
    if (!isRecord(k)) {
      problems.push(`${kat} is not an object`);
      continue;
    }
    for (const key of Object.keys(k)) if (key !== 'time' && key !== 'value' && key !== 'curve') problems.push(`${kat}: field "${key}" is not one this reader knows; it reads [time, value, curve]`);
    const time = k.time;
    if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) {
      problems.push(`${kat}: time is ${JSON.stringify(time)}, not a finite time at or after 0`);
      continue;
    }
    const previousTime = last;
    if (time <= last) problems.push(`${kat}: time ${time} is not after the key before it — the writer refuses key times that do not strictly increase`);
    last = Math.max(last, time);
    let v = 1;
    if (k.value !== undefined) {
      if (typeof k.value !== 'number' || !Number.isFinite(k.value)) problems.push(`${kat}: value is ${JSON.stringify(k.value)}, not a finite number`);
      else v = k.value;
    }
    let curve: CoreCurve = 'linear';
    const statedCurve = k.curve;
    if (statedCurve !== undefined) {
      if (j === value.length - 1) problems.push(`${kat}: the last key carries a curve, which eases to no key — the writer refuses it`);
      else if (statedCurve === 'stepped') curve = 'stepped';
      else if (Array.isArray(statedCurve) && statedCurve.length === 4 &&
        [0, 1, 2, 3].every((i) => Object.hasOwn(statedCurve, i) && Number.isFinite(statedCurve[i]))) curve = statedCurve as number[];
      else problems.push(`${kat}: curve is ${JSON.stringify(statedCurve)}, not "stepped" nor 4 finite numbers`);
    }

    const roundedTime = Math.fround(time);
    const roundedValue = Math.fround(v);
    const beforeStorage = problems.length;
    if (!Number.isFinite(roundedTime)) problems.push(`${kat}: time ${time} exceeds the finite Float32 range`);
    else if (time > previousTime && roundedTime === Math.fround(previousTime)) {
      problems.push(`${kat}: time ${time} rounds to the same Float32 time ${roundedTime} as the previous time ${previousTime}`);
    }
    if (!Number.isFinite(roundedValue)) problems.push(`${kat}: value ${v} exceeds the finite Float32 range`);
    if (problems.length === beforeStorage) keys.push({ time: roundedTime, values: [roundedValue], stated: { time, values: [v] }, curve });
  }
  return keys;
}
