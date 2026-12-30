import { type CoreCurve, type BoneTimelineKind, type CoreKey, BONE_TIMELINE_CHANNELS, type SlotTimelineKind, SLOT_COLOUR_TIMELINES, type CoreAnimationTimelines, type CoreTarget, BONE_TIMELINE_KINDS, SLOT_TIMELINE_KINDS } from './timelines.ts';
import { foldInheritMode, type CoreSkin } from '../index.ts';
import type { ModelSlot } from '../../model.ts';
import { type CoreEventDef, readEventKeys } from '../events.ts';
import { readAttachmentTimelines } from '../deform.ts';
import { readDrawOrderKeys } from '../draw_order.ts';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isHex = (v: unknown, digits: number): v is string => typeof v === 'string' && v.length === digits && /^[0-9a-fA-F]+$/.test(v);

/** A key's time: finite, not negative, float32 as the runtime stores it — or a problem. */
function keyTime(raw: Record<string, unknown>, where: string, problems: string[]): number | null {
  const time = raw.time;
  if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) {
    problems.push(`${where}: time is ${JSON.stringify(time)}, not a finite time at or after 0`);
    return null;
  }
  return time;
}

/** A list of keys, each an object with a strictly later time than the one before — the writer's rule. */
function keyList(value: unknown, where: string, problems: string[]): Array<{ raw: Record<string, unknown>; at: string; time: number }> {
  if (!Array.isArray(value) || value.length === 0) {
    problems.push(`${where}: keys is not a non-empty list`);
    return [];
  }
  const out: Array<{ raw: Record<string, unknown>; at: string; time: number }> = [];
  let last = -Infinity;
  value.forEach((raw, i) => {
    const at = `${where}.keys[${i}]`;
    if (!isRecord(raw)) {
      problems.push(`${at} is not an object`);
      return;
    }
    const time = keyTime(raw, at, problems);
    if (time === null) return;
    if (time <= last) problems.push(`${at}: time ${raw.time} is not after the key before it — the writer refuses key times that do not strictly increase`);
    last = Math.max(last, time);
    out.push({ raw, at, time });
  });
  return out;
}

function unknownKeyFields(raw: Record<string, unknown>, known: readonly string[], at: string, problems: string[]): void {
  for (const key of Object.keys(raw)) if (!known.includes(key)) problems.push(`${at}: field "${key}" is not one this timeline's keys carry; they carry [${known.join(', ')}]`);
}

/** A key's curve: absent (linear), `stepped`, or 4 finite numbers per channel; never on the last key. */
function readCurve(raw: Record<string, unknown>, channels: number, last: boolean, at: string, problems: string[]): CoreCurve {
  const curve = raw.curve;
  if (curve === undefined) return 'linear';
  if (last) {
    problems.push(`${at}: the last key carries a curve, which eases to no key — the writer refuses it`);
    return 'linear';
  }
  if (curve === 'stepped') return 'stepped';
  if (!Array.isArray(curve) || curve.length !== channels * 4 || !curve.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    problems.push(`${at}: curve is ${JSON.stringify(curve)}, not "stepped" nor ${channels * 4} finite numbers (four per channel)`);
    return 'linear';
  }
  return curve as number[];
}

function readBoneTimeline(kind: BoneTimelineKind, keysValue: unknown, where: string, problems: string[]): CoreKey[] {
  const listed = keyList(keysValue, where, problems);
  return listed.map(({ raw, at, time }, i): CoreKey => {
    if (kind === 'inherit') {
      unknownKeyFields(raw, ['time', 'inherit'], at, problems);
      const mode = typeof raw.inherit === 'string' ? foldInheritMode(raw.inherit) : null;
      if (mode === null) problems.push(`${at}: inherit is ${JSON.stringify(raw.inherit)}, which folds to no inherit mode`);
      return { time: Math.fround(time), values: [], stated: { time, values: [] }, curve: 'stepped', mode: mode ?? 'normal' };
    }
    const channels: readonly string[] = BONE_TIMELINE_CHANNELS[kind];
    unknownKeyFields(raw, ['time', ...channels, 'curve'], at, problems);
    const values = channels.map((c) => {
      const v = raw[c];
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        problems.push(`${at}: ${c} is ${JSON.stringify(v)}, not a finite number — the writer states every channel on every key`);
        return 0;
      }
      return v;
    });
    return { time: Math.fround(time), values: values.map(Math.fround), stated: { time, values }, curve: readCurve(raw, channels.length, i === listed.length - 1, at, problems) };
  });
}

/** A hex spelling's channels, each byte over 255 (the stated values; the runtime stores each float32). */
function hexChannels(hex: string, count: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16) / 255);
  return out;
}

function readSlotTimeline(kind: SlotTimelineKind, keysValue: unknown, where: string, problems: string[]): CoreKey[] {
  const listed = keyList(keysValue, where, problems);
  return listed.map(({ raw, at, time }, i): CoreKey => {
    if (kind === 'attachment') {
      unknownKeyFields(raw, ['time', 'name'], at, problems);
      if (raw.name !== null && (typeof raw.name !== 'string' || raw.name === '')) problems.push(`${at}: name is ${JSON.stringify(raw.name)}, not a placeholder name or null`);
      return { time: Math.fround(time), values: [], stated: { time, values: [] }, curve: 'stepped', name: typeof raw.name === 'string' ? raw.name : null };
    }
    const shape: { fields: ReadonlyArray<readonly [string, number]>; channels: readonly string[] } = SLOT_COLOUR_TIMELINES[kind];
    let values: number[] = [];
    if (kind === 'alpha') {
      unknownKeyFields(raw, ['time', 'value', 'curve'], at, problems);
      const v = raw.value;
      if (typeof v !== 'number' || !Number.isFinite(v)) problems.push(`${at}: value is ${JSON.stringify(v)}, not a finite number`);
      else values = [v];
    } else {
      unknownKeyFields(raw, ['time', ...shape.fields.map(([f]) => f), 'curve'], at, problems);
      for (const [field, digits] of shape.fields) {
        const v = raw[field];
        if (!isHex(v, digits)) problems.push(`${at}: ${field} is ${JSON.stringify(v)}, not ${digits} hex digits — the one spelling the writer gives a ${kind} key's ${field}`);
        else values.push(...hexChannels(v, field === 'dark' || digits === 6 ? 3 : 4));
      }
    }
    if (values.length !== shape.channels.length) values = shape.channels.map(() => 0);
    return { time: Math.fround(time), values: values.map(Math.fround), stated: { time, values }, curve: readCurve(raw, shape.channels.length, i === listed.length - 1, at, problems) };
  });
}

/** Every key time under an animation's `constraints` group, for the runtime's duration; a time that is not a finite number is a problem. */
function constraintKeyTimes(value: unknown, where: string, problems: string[]): { timelines: number; times: number[] } {
  const times: number[] = [];
  let timelines = 0;
  const keys = (list: unknown, at: string): void => {
    timelines++;
    if (!Array.isArray(list)) {
      problems.push(`${at} is not a list of keys`);
      return;
    }
    list.forEach((k, i) => {
      if (!isRecord(k)) problems.push(`${at}[${i}] is not an object`);
      else {
        const t = keyTime(k, `${at}[${i}]`, problems);
        if (t !== null) times.push(Math.fround(t));
      }
    });
  };
  const named = (list: unknown, at: string, each: (entry: Record<string, unknown>, at: string) => void): void => {
    if (!Array.isArray(list)) {
      problems.push(`${at} is not a list`);
      return;
    }
    list.forEach((entry, i) => (isRecord(entry) ? each(entry, `${at}[${i}]`) : problems.push(`${at}[${i}] is not an object`)));
  };
  if (!isRecord(value)) problems.push(`${where} is not an object`);
  else {
    for (const kind of ['ik', 'transform'] as const) named(value[kind], `${where}.${kind}`, (e, at) => keys(e.keys, `${at}.keys`));
    for (const kind of ['path', 'physics', 'slider'] as const) named(value[kind], `${where}.${kind}`, (e, at) => named(e.timelines, `${at}.timelines`, (tl, at2) => keys(tl.keys, `${at2}.keys`)));
  }
  return { timelines, times };
}

/**
 * One animation record's timelines, read and checked: every bone and slot
 * timeline in full — a target that is not a bone or slot of the document, a
 * kind that is not one of this construct's, a kind keyed twice on one target,
 * a key missing a channel or spelling one otherwise than the writer does, a
 * curve of the wrong length or on the last key, times that do not increase,
 * and `rgba2`/`rgb2` on a slot with no dark colour are each a problem, named —
 * and of the later groups only their key times.
 */
export function readAnimationTimelines(
  raw: Record<string, unknown>,
  label: string,
  bones: ReadonlySet<string>,
  slots: readonly ModelSlot[],
  problems: string[],
  context: { skins: readonly CoreSkin[]; events: ReadonlyMap<string, CoreEventDef> },
): CoreAnimationTimelines {
  const declared = typeof raw.duration === 'number' && Number.isFinite(raw.duration) ? raw.duration : 0;
  if (typeof raw.duration !== 'number' || !Number.isFinite(raw.duration)) problems.push(`${label}: duration is ${JSON.stringify(raw.duration)}, not a finite number`);
  else if (raw.duration < 0) problems.push(`${label}: duration is ${raw.duration}, not a time at or above 0`);
  const slotByName = new Map(slots.map((s) => [s.name, s]));
  const times: number[] = [];
  const targets = <K extends string>(group: 'bones' | 'slots', kinds: readonly K[], known: (name: string) => string | null, read: (kind: K, keys: unknown, at: string, target: string) => CoreKey[]): Array<CoreTarget<K>> => {
    const value = raw[group];
    const out: Array<CoreTarget<K>> = [];
    if (!Array.isArray(value)) {
      problems.push(`${label}: ${group} is not a list`);
      return out;
    }
    const seen = new Set<string>();
    value.forEach((entry, i) => {
      const at = `${label}.${group}[${i}]`;
      if (!isRecord(entry) || typeof entry.name !== 'string') {
        problems.push(`${at} names no target`);
        return;
      }
      const where = `${at} "${entry.name}"`;
      // A writer's target map has one entry per name. A second entry would shadow the first during posing.
      if (seen.has(entry.name)) problems.push(`${where}: target is declared twice in ${group}; list its timelines together`);
      seen.add(entry.name);
      const miss = known(entry.name);
      if (miss !== null) problems.push(`${where}: ${miss}`);
      if (!Array.isArray(entry.timelines)) {
        problems.push(`${where}: timelines is not a list`);
        return;
      }
      const name = entry.name;
      const target: CoreTarget<K> = { name, timelines: [] };
      entry.timelines.forEach((tl, j) => {
        const tat = `${where}.timelines[${j}]`;
        if (!isRecord(tl) || typeof tl.name !== 'string') {
          problems.push(`${tat} names no timeline`);
          return;
        }
        const kind = kinds.find((k) => k === tl.name);
        if (kind === undefined) {
          problems.push(`${tat}: "${tl.name}" is not a ${group === 'bones' ? 'bone' : 'slot'} timeline this core reads; it reads [${kinds.join(', ')}]`);
          return;
        }
        if (target.timelines.some((x) => x.kind === kind)) problems.push(`${tat}: "${kind}" is keyed twice on ${name} — the writer merges one property's tracks into one`);
        const keys = read(kind, tl.keys, `${tat} "${kind}"`, name);
        for (const k of keys) times.push(k.time);
        target.timelines.push({ kind, keys });
      });
      out.push(target);
    });
    return out;
  };
  const boneTargets = targets('bones', BONE_TIMELINE_KINDS, (n) => (bones.has(n) ? null : `"${n}" is not a bone of this document`), (kind, keys, at) => readBoneTimeline(kind, keys, at, problems));
  const slotTargets = targets('slots', SLOT_TIMELINE_KINDS, (n) => (slotByName.has(n) ? null : `"${n}" is not a slot of this document`), (kind, keys, at, slot) => {
    if ((kind === 'rgba2' || kind === 'rgb2') && slotByName.get(slot)?.dark === undefined) {
      problems.push(`${at}: slot "${slot}" states no dark colour, and a ${kind} timeline on such a slot makes the runtime throw while it is applied — the writer refuses it`);
    }
    return readSlotTimeline(kind, keys, at, problems);
  });
  const later: CoreAnimationTimelines['later'] = [];
  // The constraint timelines' key times only (construct 5 reads them, `../constraints.ts`); the other three groups are read in full here.
  const constraintTimes = constraintKeyTimes(raw.constraints, `${label}.constraints`, problems);
  times.push(...constraintTimes.times);
  if (constraintTimes.timelines > 0) later.push(['constraints', constraintTimes.timelines]);
  const attachments = readAttachmentTimelines(raw.attachments, label, context.skins, problems);
  const drawOrder = readDrawOrderKeys(raw.drawOrder, label, slots, problems);
  const events = readEventKeys(raw.events, label, context.events, problems);
  for (const a of attachments) for (const k of [...(a.deform ?? []), ...(a.sequence ?? [])]) times.push(k.time);
  for (const k of [...drawOrder, ...events]) times.push(k.time);
  const attachmentTimelines = attachments.reduce((n, a) => n + (a.deform === null ? 0 : 1) + (a.sequence === null ? 0 : 1), 0);
  if (attachmentTimelines > 0) later.push(['attachments', attachmentTimelines]);
  if (drawOrder.length > 0) later.push(['drawOrder', 1]);
  if (events.length > 0) later.push(['events', 1]);
  return { declared, duration: times.length === 0 ? 0 : Math.max(...times), bones: boneTargets, slots: slotTargets, later, attachments, drawOrder, events };
}
