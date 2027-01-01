/**
 * ## The timelines
 *
 * An `ik` timeline keys `mix` and `softness` (two curve channels) and
 * `bendPositive`, `compress`, `stretch` (stepped: the flags of the last key
 * at or before `t`); a `transform` timeline keys the six mixes (six
 * channels). The key search and the curves are construct 4's
 * (`keyIndexAt`, `channelAt` in `../animation.ts`), key times and values
 * float32, a Bézier from the stated numbers. Before the first key the
 * constraint's own values; a key omitting a field reads the parser's value
 * for it — `mix` 1, `softness` 0, `bendPositive` true, `compress` and
 * `stretch` false; a transform key's mixes 1, `mixY` the key's `mixX`
 * (`src/keyorder.ts`, `PARSER_DEFAULTS`). `CC08` holds each. The keyed values
 * reach the pose through the setup blend at alpha 1, `setup + (value −
 * setup)·1`, for both kinds (issue #966: the ik's mix on the corpus, the
 * transform's six mixes on `CW05`'s probe, where the value as keyed read 0
 * of 60 exact).
 *
 * A `path` timeline's values — `position`, `spacing` and the three mixes
 * (`../constraints_path.ts`, *The record and its timelines*) — reach the pose
 * through the same setup blend (issue #984). The reading before was the
 * value as keyed; the corpus could not tell them apart, since its one row
 * keying a path timeline keys `position` over a setup position of 0, where
 * `0 + (value − 0)·1` is the value to the bit. Measured on `CY01`'s probes —
 * 60 per timeline, keyed by Bézier segments over setup values that include 0
 * and negatives, in every position, spacing and rotate mode, one to three
 * bones, under `--raw` at 40 irrational samples, tolerance 0 — the value as
 * keyed read position 33, spacing 40 and mix 1 of 60 bit-exact (0 of 60 with
 * all three keyed), the blend 60 of 60 on each; each mix channel alone
 * planted back to the value as keyed turns the mix population red.
 *
 * A `slider` timeline's `time` and `mix` go through the same setup blend
 * (issue #991, `CZ03`; `../constraints_slider.ts`, *Its timelines*).
 */
import { type CoreCurve, type CoreKey, channelAt, keyIndexAt } from '../animation.ts';
import { type CorePathTimelines, readPathTimelines } from '../constraints_path.ts';
import { type CorePhysicsTimeline, physicsTimelineCount, readPhysicsTimelines } from '../constraints_physics.ts';
import { type CoreSliderTimeline, posedSlider, readSliderTimelines } from '../constraints_slider.ts';
import type { CoreConstraintKind } from '../index.ts';
import { ADMITTED_CONSTRAINT_KINDS, type CoreConstraintRecord, TRANSFORM_PROPERTIES, type TransformProperty, flag, isRecord, num, unknownFields } from './records.ts';

// ---------------------------------------------------------------------------
// timelines
// ---------------------------------------------------------------------------

/** An ik key: `mix`, `softness` as channels, the three flags as the key states them or the parser reads them. */
export interface CoreIkKey extends CoreKey {
  flags: { bendPositive: boolean; compress: boolean; stretch: boolean };
}

/** One animation's ik, transform and path timelines, by constraint name, in the animation's order. */
export interface CoreConstraintTimelines {
  ik: Array<{ name: string; keys: CoreIkKey[] }>;
  transform: Array<{ name: string; keys: CoreKey[] }>;
  /** The path constraints' timelines (`../constraints_path.ts`). */
  path: CorePathTimelines[];
  /** How many physics timelines the animation holds — they pose nothing under `Physics.none` (`../constraints_physics.ts`). */
  physics: number;
  /** The physics timelines themselves, in the animation's order — what the stepped phase poses (`../constraints_physics.ts`). */
  physicsKeyed?: CorePhysicsTimeline[];
  /** The slider timelines (`../constraints_slider.ts`). */
  slider: CoreSliderTimeline[];
}

/** The ik key's curve channels, and the transform key's, in the order a curve indexes them. */
export const IK_KEY_CHANNELS = ['mix', 'softness'] as const;

export const TRANSFORM_KEY_CHANNELS = ['mixRotate', 'mixX', 'mixY', 'mixScaleX', 'mixScaleY', 'mixShearY'] as const;

function keyCurve(raw: Record<string, unknown>, channels: number, last: boolean, at: string, problems: string[]): CoreCurve {
  const curve = raw.curve;
  if (curve === undefined) return 'linear';
  if (last) {
    problems.push(`${at}: the last key carries a curve, which eases to no key — the writer refuses it`);
    return 'linear';
  }
  if (curve === 'stepped') return 'stepped';
  if (!Array.isArray(curve) || curve.length !== channels * 4 ||
      curve.findIndex((n: unknown, i) => !Object.hasOwn(curve, i) || typeof n !== 'number' || !Number.isFinite(n)) !== -1) {
    const shown = JSON.stringify(curve, (_key, v: unknown) => typeof v === 'number' && !Number.isFinite(v) ? String(v) : v);
    problems.push(`${at}: curve is ${shown}, not "stepped" nor ${channels * 4} finite numbers (four per channel)`);
    return 'linear';
  }
  return curve as number[];
}

/**
 * The ik, transform and path timelines of one animation record's
 * `constraints`, read: each names a distinct declared constraint of its kind
 * and its key times strictly increase as stated and at Float32 precision.
 * Each key carries only the fields the parser reads for its kind (the path's, `readPathTimelines` in
 * `../constraints_path.ts`); the physics timelines are counted (they pose
 * nothing under `Physics.none`) and the slider timelines read by
 * `../constraints_slider.ts`.
 */
export function readConstraintTimelines(value: unknown, label: string, declared: ReadonlyArray<{ kind: CoreConstraintKind; name: string }>, problems: string[]): CoreConstraintTimelines {
  const out: CoreConstraintTimelines = { ik: [], transform: [], path: [], physics: 0, slider: [] };
  if (!isRecord(value)) return out;
  unknownFields(value, ADMITTED_CONSTRAINT_KINDS, `${label}.constraints`, problems);
  out.path = readPathTimelines(value.path, label, new Set(declared.filter((c) => c.kind === 'path').map((c) => c.name)), problems);
  out.physics = physicsTimelineCount(value.physics);
  out.physicsKeyed = readPhysicsTimelines(value.physics, label, new Set(declared.filter((c) => c.kind === 'physics').map((c) => c.name)), problems);
  out.slider = readSliderTimelines(value.slider, label, declared, problems);
  for (const kind of ['ik', 'transform'] as const) {
    const list = value[kind];
    if (!Array.isArray(list)) continue;
    const seen = new Set<string>();
    for (let i = 0; i < list.length; i++) {
      const at = `${label}.constraints.${kind}[${i}]`;
      const entry: unknown = Object.hasOwn(list, i) ? list[i] : undefined;
      if (!isRecord(entry) || typeof entry.name !== 'string') {
        problems.push(`${at} names no constraint`);
        continue;
      }
      unknownFields(entry, ['name', 'keys'], at, problems);
      if (!declared.some((c) => c.kind === kind && c.name === entry.name)) problems.push(`${at}: "${entry.name}" is not a ${kind} constraint of this document`);
      if (seen.has(entry.name)) problems.push(`${at}: ${kind} constraint "${entry.name}" is keyed by more than one target entry`);
      seen.add(entry.name);
      const rawKeys: unknown = entry.keys;
      if (!Array.isArray(rawKeys) || rawKeys.length === 0) {
        problems.push(`${at}: keys is not a non-empty list`);
        continue;
      }
      const channels: readonly string[] = kind === 'ik' ? IK_KEY_CHANNELS : TRANSFORM_KEY_CHANNELS;
      const known = kind === 'ik' ? ['time', ...IK_KEY_CHANNELS, 'bendPositive', 'compress', 'stretch', 'curve'] : ['time', ...TRANSFORM_KEY_CHANNELS, 'curve'];
      let last = -Infinity;
      const keys: CoreIkKey[] = [];
      for (let j = 0; j < rawKeys.length; j++) {
        const kat = `${at}.keys[${j}]`;
        const k: unknown = Object.hasOwn(rawKeys, j) ? rawKeys[j] : undefined;
        if (!isRecord(k)) {
          problems.push(`${kat} is not an object`);
          continue;
        }
        unknownFields(k, known, kat, problems);
        const time = k.time;
        if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) {
          problems.push(`${kat}: time is ${typeof time === 'number' ? String(time) : JSON.stringify(time)}, not a finite time at or after 0`);
          continue;
        }
        const roundedTime = Math.fround(time);
        if (time <= last) problems.push(`${kat}: time ${time} is not after the key before it — the writer refuses key times that do not strictly increase`);
        else if (Number.isFinite(roundedTime) && roundedTime === Math.fround(last)) {
          problems.push(`${kat}: time ${time} rounds to the same Float32 time ${roundedTime} as the previous time ${last}`);
        }
        last = Math.max(last, time);
        // The parser's reading of an absent field (`PARSER_DEFAULTS` in src/keyorder.ts): an ik key's mix 1, softness 0; a transform key's mixes 1 and its mixY its own mixX.
        const stated = channels.map((c) => {
          if (kind === 'transform' && c === 'mixY' && k.mixY === undefined) return num(k, 'mixX', 1, kat, problems);
          return num(k, c, c === 'softness' ? 0 : 1, kat, problems);
        });
        const values = stated.map(Math.fround);
        if (!Number.isFinite(roundedTime)) problems.push(`${kat}: time ${time} exceeds the finite Float32 range`);
        values.forEach((v, index) => {
          if (!Number.isFinite(v)) problems.push(`${kat}: ${channels[index]} ${stated[index]} exceeds the finite Float32 range`);
        });
        keys.push({
          time: roundedTime,
          values,
          stated: { time, values: stated },
          curve: keyCurve(k, channels.length, j === rawKeys.length - 1, kat, problems),
          flags: { bendPositive: flag(k, 'bendPositive', true, kat, problems), compress: flag(k, 'compress', false, kat, problems), stretch: flag(k, 'stretch', false, kat, problems) },
        });
      }
      if (kind === 'ik') out.ik.push({ name: entry.name, keys });
      else out.transform.push({ name: entry.name, keys });
    }
  }
  return out;
}

/** What evaluates one channel of a constraint key, and finds the key — construct 4's unless a plant passes others. */
export interface ConstraintTimelinePlant {
  channel?: (keys: readonly CoreKey[], index: number, channel: number, t: number) => number;
  search?: (keys: readonly CoreKey[], t: number) => number;
}

/** Every admitted constraint record with its timeline's values at `t` in place of its own (*The timelines* above). */
export function posedRecords(records: readonly CoreConstraintRecord[], timelines: CoreConstraintTimelines | null, t: number, plant: ConstraintTimelinePlant = {}): CoreConstraintRecord[] {
  const search = plant.search ?? keyIndexAt;
  const channel = plant.channel ?? channelAt;
  return records.map((r): CoreConstraintRecord => {
    if (timelines === null || r.kind === 'physics') return r;
    if (r.kind === 'slider') return posedSlider(r, timelines.slider, t, plant);
    if (r.kind === 'path') {
      const tl = timelines.path.find((x) => x.name === r.name);
      if (tl === undefined) return r;
      const out = { ...r };
      for (const [kind, fields] of [['position', ['position']], ['spacing', ['spacing']], ['mix', ['mixRotate', 'mixX', 'mixY']]] as const) {
        const keys = tl[kind];
        if (keys === undefined) continue;
        const i = search(keys, t);
        if (i < 0) continue;
        // Through the setup blend at alpha 1 as well (issue #984): the value as keyed read position 33, spacing 40 and mix 1 of 60 Bézier-keyed probes bit-exact at 40 irrational samples, the blend 60 of each (CY01).
        fields.forEach((f, c) => (out[f] = r[f] + (channel(keys, i, c, t) - r[f]) * 1));
      }
      return out;
    }
    if (r.kind === 'ik') {
      const tl = timelines.ik.find((x) => x.name === r.name);
      if (tl === undefined) return r;
      const i = search(tl.keys, t);
      if (i < 0) return r;
      // The keyed values reach the pose through the setup blend at alpha 1, `setup + (value − setup)·1` (issue #966): the value as keyed agrees on the grid and reads off in the last bit — a Bézier-eased mix of 0.3899 on `spineboy-pro`'s jump moved its two-bone ik 2 ulp.
      return { ...r, mix: r.mix + (channel(tl.keys, i, 0, t) - r.mix) * 1, softness: r.softness + (channel(tl.keys, i, 1, t) - r.softness) * 1, ...tl.keys[i].flags };
    }
    const tl = timelines.transform.find((x) => x.name === r.name);
    if (tl === undefined) return r;
    const i = search(tl.keys, t);
    if (i < 0) return r;
    const mixes = {} as Record<TransformProperty, number>;
    // Through the setup blend at alpha 1 too (issue #966): on 60 probes keying all six mixes by Bézier segments over setup mixes in [−1, 2], sampled at 40 irrational times, the value as keyed read 0 bit-exact and the blend 60 (CW05).
    TRANSFORM_PROPERTIES.forEach((p, c) => (mixes[p] = r.mixes[p] + (channel(tl.keys, i, c, t) - r.mixes[p]) * 1));
    return { ...r, mixes };
  });
}
