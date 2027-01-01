import { CHANNELS_BY_KIND, type TimelineKind } from '../timelines.ts';
import { isObj } from '../assertions/values.ts';
import type { Verdicts } from '../assertions/harness.ts';

/** Return the first offset that would hang the loader. Keep reporting all findings. */
export function checkDrawOrder(
  fail: Verdicts['fail'], animName: string, keys: unknown[], slotIndex: ReadonlyMap<string, number>, slotCount: number,
): string | null {
  let drawOrderIsUnparseable: string | null = null;
  keys.forEach((key, k) => {
    const at = `animation "${animName}" drawOrder key ${k}`;
    if (!isObj(key) || !Array.isArray(key.offsets)) return; // no offsets = setup order
    const destinations = new Map<number, string>();
    let previous = -1;
    for (const entry of key.offsets as unknown[]) {
      if (!isObj(entry) || typeof entry.slot !== 'string' || typeof entry.offset !== 'number') {
        fail('A31_DRAW_ORDER_OFFSETS_RESOLVE', `${at}: an offset is not { slot: string, offset: number }`);
        continue;
      }
      const index = slotIndex.get(entry.slot);
      if (index === undefined) {
        fail('A31_DRAW_ORDER_OFFSETS_RESOLVE', `${at}: slot "${entry.slot}" is not in the skeleton`);
        continue;
      }
      if (index <= previous) {
        const detail =
          `${at}: slot "${entry.slot}" is at index ${index}, after an entry at index ${previous} — ` +
          'offsets must be in ascending slot order or the loader never finishes reading them';
        fail('A31_DRAW_ORDER_OFFSETS_RESOLVE', detail);
        drawOrderIsUnparseable ??= detail;
        continue;
      }
      previous = index;
      const landing = index + entry.offset;
      if (!Number.isInteger(entry.offset) || landing < 0 || landing >= slotCount) {
        fail(
          'A31_DRAW_ORDER_OFFSETS_RESOLVE',
          `${at}: slot "${entry.slot}" is at index ${index} and offset ${entry.offset} puts it at ${landing}, ` +
            `outside the ${slotCount} slots`,
        );
        continue;
      }
      const first = destinations.get(landing);
      if (first !== undefined) {
        fail(
          'A31_DRAW_ORDER_OFFSETS_RESOLVE',
          `${at}: slots "${first}" and "${entry.slot}" both land at index ${landing}; each destination must be unique`,
        );
      } else {
        destinations.set(landing, entry.slot);
      }
    }
  });
  return drawOrderIsUnparseable;
}

/** A run can begin on either coordinate. Only its end is bounded by the attachment. */
export function checkDeformKeys(fail: Verdicts['fail'], at: string, keys: unknown[], length: number): void {
  if (keys.length === 0) {
    fail('A35_DEFORM_KEYS_FIT_THE_ATTACHMENT', `${at}: the key array is empty; the parser skips the timeline in silence`);
    return;
  }
  keys.forEach((key, k) => {
    if (!isObj(key)) {
      fail('A35_DEFORM_KEYS_FIT_THE_ATTACHMENT', `${at} key ${k}: not an object`);
      return;
    }
    const vertices = key.vertices;
    if (vertices === undefined || vertices === null) return; // "back to setup" — nothing to fit
    if (!Array.isArray(vertices)) {
      fail('A35_DEFORM_KEYS_FIT_THE_ATTACHMENT', `${at} key ${k}: vertices is ${JSON.stringify(vertices)}, not an array`);
      return;
    }
    const offset = key.offset === undefined ? 0 : key.offset;
    if (typeof offset !== 'number' || !Number.isInteger(offset) || offset < 0) {
      fail('A35_DEFORM_KEYS_FIT_THE_ATTACHMENT', `${at} key ${k}: offset is ${JSON.stringify(key.offset)}`);
      return;
    }
    // ⛔ No parity clause here, and the header says why: an odd `offset`
    // and an odd-length run are both what a trimmed editor export looks
    // like, and the parser has no pair arithmetic to be misaligned
    // against (#262).
    if (offset + vertices.length > length) {
      fail(
        'A35_DEFORM_KEYS_FIT_THE_ATTACHMENT',
        `${at} key ${k}: the run covers ${offset}..${offset + vertices.length} of a ${length}-long deform ` +
          'array; everything past the end is copied into a Float32Array and dropped without a word',
      );
    }
    for (const n of vertices as unknown[]) {
      if (typeof n !== 'number' || !Number.isFinite(n)) {
        fail('A35_DEFORM_KEYS_FIT_THE_ATTACHMENT', `${at} key ${k}: the run holds a non-finite value ${JSON.stringify(n)}`);
        break;
      }
      if (!Number.isFinite(Math.fround(n))) {
        fail('A35_DEFORM_KEYS_FIT_THE_ATTACHMENT', `${at} key ${k}: deform value ${n} overflows float32; expected a finite stored coordinate`);
        break;
      }
    }
  });
}

export function checkCurveKeys(fail: Verdicts['fail'], path: string, kind: TimelineKind, name: string, keys: unknown[]): void {
  const table = CHANNELS_BY_KIND[kind];
  if (!(name in table)) {
    fail('A05_CURVE_ARRAY_LENGTH', `${path}: unchecked ${kind} timeline "${name}" — extend the validator`);
    return;
  }
  const channels = table[name];
  for (const key of keys) {
    if (!isObj(key) || !('curve' in key)) continue;
    const curve = key.curve;
    if (channels === null) {
      fail('A05_CURVE_ARRAY_LENGTH', `${path}: timeline "${name}" cannot carry a curve`);
      continue;
    }
    if (curve === 'stepped') continue;
    if (!Array.isArray(curve)) {
      fail('A05_CURVE_ARRAY_LENGTH', `${path}: curve is ${JSON.stringify(curve)}, expected "stepped" or an array`);
      continue;
    }
    if (curve.length !== channels * 4) {
      fail(
        'A05_CURVE_ARRAY_LENGTH',
        `${path} (t=${String(key.time ?? 0)}): curve has ${curve.length} numbers, "${name}" needs ${channels} channels x 4 = ${channels * 4}`,
      );
    }
    for (const n of curve) {
      if (typeof n !== 'number' || !Number.isFinite(n)) {
        fail('A05_CURVE_ARRAY_LENGTH', `${path}: curve holds a non-finite value ${JSON.stringify(n)}`);
      }
    }
  }
}
