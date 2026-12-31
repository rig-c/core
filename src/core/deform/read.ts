import type { ModelVertices } from '../../model.ts';
import type { CoreCurve } from '../animation/timelines.ts';
import type { CoreSkin } from '../index.ts';
import { deformLength, storedPosition } from './arrays.ts';
import { deformPolyline } from './interpolate.ts';
import { SEQUENCE_MODES, type CoreAttachmentTimeline, type CoreDeformKey, type CoreSequenceKey, type SequenceMode } from './timelines.ts';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function keyTimes(list: unknown[], at: string, problems: string[]): void {
  let last = -Infinity;
  let lastStored = -Infinity;
  list.forEach((k, i) => {
    if (!isRecord(k)) return;
    const t = k.time;
    if (!finite(t) || t < 0) problems.push(`${at}[${i}]: time is ${JSON.stringify(t)}, not a finite time at or after 0`);
    else if (t <= last) problems.push(`${at}[${i}]: time ${t} is not after the key before it — the writer refuses key times that do not strictly increase`);
    else {
      const stored = Math.fround(t);
      if (!finite(stored)) problems.push(`${at}[${i}]: time ${t} stores as ${stored}, expected a finite float32 time`);
      else if (stored <= lastStored) problems.push(`${at}[${i}]: time ${t} stores as ${stored}, expected a float32 time after the previous key's ${lastStored}`);
      lastStored = Math.max(lastStored, stored);
    }
    if (finite(t)) last = Math.max(last, t);
  });
}

function readDeformKeys(value: unknown, at: string, vertices: ModelVertices, problems: string[]): CoreDeformKey[] {
  if (!Array.isArray(value) || value.length === 0) {
    problems.push(`${at}: keys is not a non-empty list`);
    return [];
  }
  keyTimes(value, at, problems);
  const length = deformLength(vertices);
  const out: CoreDeformKey[] = [];
  value.forEach((k, i) => {
    const kat = `${at}[${i}]`;
    if (!isRecord(k)) {
      problems.push(`${kat} is not an object`);
      return;
    }
    for (const key of Object.keys(k)) if (!['time', 'offset', 'vertices', 'curve'].includes(key)) problems.push(`${kat}: field "${key}" is not one a deform key carries; it carries [time, offset, vertices, curve]`);
    const run = k.vertices;
    let vertexRun: number[] = [];
    if (run !== undefined) {
      if (!Array.isArray(run) || run.length === 0 || !run.every(finite)) problems.push(`${kat}: vertices is not a non-empty list of finite numbers (omit it for the setup geometry)`);
      else vertexRun = run as number[];
    }
    let offset = 0;
    if (k.offset !== undefined) {
      if (run === undefined) problems.push(`${kat}: offset ${JSON.stringify(k.offset)} with no vertices — a key with no run is the setup geometry, and the writer states no start for it`);
      else if (typeof k.offset !== 'number' || !Number.isInteger(k.offset) || k.offset < 0) problems.push(`${kat}: offset is ${JSON.stringify(k.offset)}, not a whole index at or after 0`);
      else offset = k.offset;
    }
    if (offset + vertexRun.length > length) problems.push(`${kat}: the run starts at ${offset} and is ${vertexRun.length} long, past the ${length} numbers of the attachment's deform array`);
    else vertexRun.forEach((v, j) => {
      const stored = Math.fround(v);
      if (!finite(stored)) {
        problems.push(`${kat}.vertices[${j}]: offset ${v} stores as ${stored}, expected a finite float32 offset`);
      } else if (!vertices.weighted) {
        const cell = offset + j;
        const setup = Math.fround(vertices.xy[cell]);
        const position = storedPosition(setup, stored);
        if (finite(setup) && !finite(position)) problems.push(`${kat}.vertices[${j}]: setup coordinate ${cell} (${setup}) plus offset ${stored} stores as ${position}, expected a finite float32 position`);
      }
    });
    let curve: CoreCurve = 'linear';
    if (k.curve !== undefined) {
      if (i === value.length - 1) problems.push(`${kat}: the last key carries a curve, which eases to no key — the writer refuses it`);
      else if (k.curve === 'stepped') curve = 'stepped';
      else if (Array.isArray(k.curve) && k.curve.length === 4 && k.curve.every(finite)) curve = k.curve as number[];
      else problems.push(`${kat}: curve is ${JSON.stringify(k.curve)}, not "stepped" nor 4 finite numbers (a deform key's curve is one channel)`);
    }
    const time = finite(k.time) ? k.time : 0;
    out.push({ time: Math.fround(time), stated: time, curve, offset, vertices: vertexRun });
  });
  for (let i = 0; i + 1 < out.length; i++) {
    const a = out[i];
    const b = out[i + 1];
    if (!Array.isArray(a.curve) || !(b.time > a.time) || !finite(b.time)) continue;
    const points = deformPolyline(a, b, a.curve);
    const cell = points.findIndex((v) => !finite(v));
    if (cell !== -1) problems.push(`${at}[${i}].curve: Bézier sample ${1 + Math.floor(cell / 2)} ${cell % 2 === 0 ? 'time' : 'value'} stores as ${points[cell]}, expected a finite float32 sample`);
    // At the exact key time the first piece is selected even when its endpoint rounded to the same time.
    else if (points[0] === a.time) problems.push(`${at}[${i}].curve: first Bézier sample and key both store at ${a.time}, expected a distinct time for the first piece`);
  }
  return out;
}

function readSequenceKeys(value: unknown, at: string, count: number, problems: string[]): CoreSequenceKey[] {
  if (!Array.isArray(value) || value.length === 0) {
    problems.push(`${at}: keys is not a non-empty list`);
    return [];
  }
  keyTimes(value, at, problems);
  const out: CoreSequenceKey[] = [];
  let statedDelay = 0;
  value.forEach((k, i) => {
    const kat = `${at}[${i}]`;
    if (!isRecord(k)) {
      problems.push(`${kat} is not an object`);
      return;
    }
    for (const key of Object.keys(k)) if (!['time', 'mode', 'index', 'delay'].includes(key)) problems.push(`${kat}: field "${key}" is not one a sequence key carries; it carries [time, mode, index, delay]`);
    let mode: SequenceMode = 'hold';
    if (k.mode !== undefined) {
      const m = SEQUENCE_MODES.find((x) => x === k.mode);
      if (m === undefined) problems.push(`${kat}: mode is ${JSON.stringify(k.mode)}, none of ${SEQUENCE_MODES.join(', ')}`);
      else mode = m;
    }
    let index = 0;
    if (k.index !== undefined) {
      if (typeof k.index !== 'number' || !Number.isInteger(k.index) || k.index < 0 || k.index >= count) problems.push(`${kat}: index is ${JSON.stringify(k.index)}, not a frame of the series' ${count} — the writer refuses an index past the last frame`);
      else index = k.index;
    }
    // Unstated, the key before it's (the header's ⚠️).
    let delay = out.length === 0 ? 0 : out[out.length - 1].delay;
    if (k.delay !== undefined) {
      // A negative delay steps backwards through a floor this cut never measured; the writer states none.
      if (!finite(k.delay) || k.delay < 0) problems.push(`${kat}: delay is ${JSON.stringify(k.delay)}, not a finite number of seconds at or above 0`);
      else {
        const stored = Math.fround(k.delay);
        if (!finite(stored)) problems.push(`${kat}: delay ${k.delay} stores as ${stored}, expected a finite float32 delay`);
        else {
          statedDelay = k.delay;
          delay = stored;
        }
      }
    }
    if (mode !== 'hold' && delay === 0 && statedDelay > 0) {
      problems.push(`${kat}: ${k.delay === undefined ? 'inherited delay' : 'delay'} ${statedDelay} stores as 0 for "${mode}", expected a positive float32 delay`);
    }
    out.push({ time: Math.fround(finite(k.time) ? k.time : 0), mode, index, delay });
  });
  return out;
}

/**
 * An animation record's `attachments` group, read: each skin, slot and
 * placeholder one of the document's records, a `deform` only on a vertex
 * attachment (mesh, bounding box, clipping, path — the four the writer keys)
 * with every run fitting its deform array, a `sequence` only on a record with
 * a series, and every key checked field by field. Every problem is named.
 */
export function readAttachmentTimelines(value: unknown, label: string, skins: readonly CoreSkin[], problems: string[]): CoreAttachmentTimeline[] {
  const out: CoreAttachmentTimeline[] = [];
  const where = `${label}.attachments`;
  if (!Array.isArray(value)) {
    problems.push(`${where} is not a list`);
    return out;
  }
  value.forEach((skinEntry, i) => {
    const sat = `${where}[${i}]`;
    if (!isRecord(skinEntry) || typeof skinEntry.name !== 'string') {
      problems.push(`${sat} names no skin`);
      return;
    }
    const skin = skins.find((k) => k.name === skinEntry.name);
    if (skin === undefined) problems.push(`${sat}: "${skinEntry.name}" is not a skin of this document`);
    if (!Array.isArray(skinEntry.slots)) {
      problems.push(`${sat}: slots is not a list`);
      return;
    }
    skinEntry.slots.forEach((slotEntry: unknown, j: number) => {
      const lat = `${sat}.slots[${j}]`;
      if (!isRecord(slotEntry) || typeof slotEntry.name !== 'string') {
        problems.push(`${lat} names no slot`);
        return;
      }
      if (!Array.isArray(slotEntry.attachments)) {
        problems.push(`${lat}: attachments is not a list`);
        return;
      }
      const slot = slotEntry.name;
      slotEntry.attachments.forEach((attEntry: unknown, m: number) => {
        const aat = `${lat}.attachments[${m}]`;
        if (!isRecord(attEntry) || typeof attEntry.name !== 'string') {
          problems.push(`${aat} names no attachment`);
          return;
        }
        for (const key of Object.keys(attEntry)) if (!['name', 'deform', 'sequence'].includes(key)) problems.push(`${aat}: field "${key}" is not one this reader knows; it reads [name, deform, sequence]`);
        const record = skin?.attachments[slot]?.[attEntry.name];
        const label2 = `${aat} "${skinEntry.name}/${slot}/${attEntry.name}"`;
        if (skin !== undefined && record === undefined) problems.push(`${label2}: skin "${skin.name}" files no attachment "${attEntry.name}" under slot "${slot}"`);
        const timeline: CoreAttachmentTimeline = { skin: skinEntry.name as string, slot, attachment: attEntry.name, deform: null, sequence: null };
        if (attEntry.deform !== undefined && record !== undefined) {
          const g = record.geometry;
          if (g === undefined || (g.kind !== 'mesh' && g.kind !== 'clipping' && g.kind !== 'boundingbox' && g.kind !== 'path')) problems.push(`${label2}: a deform keys the vertices of a mesh, bounding box, clipping or path attachment, and this one is a ${record.kind}`);
          else timeline.deform = readDeformKeys(attEntry.deform, `${label2}.deform`, g.vertices, problems);
        }
        if (attEntry.sequence !== undefined && record !== undefined) {
          const count = record.sequenceCount;
          if (count === undefined) problems.push(`${label2}: a sequence timeline steps a series, and this ${record.kind} carries no sequence`);
          else timeline.sequence = readSequenceKeys(attEntry.sequence, `${label2}.sequence`, count, problems);
        }
        if (attEntry.deform === undefined && attEntry.sequence === undefined) problems.push(`${label2}: carries neither a deform nor a sequence timeline`);
        out.push(timeline);
      });
    });
  });
  return out;
}
