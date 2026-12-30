import { channelAt, keyIndexAt } from '../animation/curves.ts';
import type { CoreCurve, CoreKey } from '../animation/timelines.ts';
import { PHYSICS_PARAMETERS, type CorePhysicsRecord } from './records.ts';

/** The timelines a physics constraint is keyed by: the seven values and `reset`. */
export const PHYSICS_TIMELINE_KINDS = [...PHYSICS_PARAMETERS, 'reset'] as const;
export type PhysicsTimelineKind = (typeof PHYSICS_TIMELINE_KINDS)[number];
/** The model's name for the timeline that names no constraint (`EVERY_GLOBAL_PHYSICS` in `src/motion.ts`). */
export const EVERY_GLOBAL_PHYSICS = '*';

/** One physics timeline: the constraint it names (`EVERY_GLOBAL_PHYSICS` for none), what it keys, its keys (a `reset` key's `values` empty). */
export interface CorePhysicsTimeline {
  name: string;
  kind: PhysicsTimelineKind;
  keys: CoreKey[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * How many physics timelines one animation record's `constraints.physics`
 * holds — the census's count. Their key times also set the animation's
 * duration, which `../animation.ts` reads.
 */
export function physicsTimelineCount(value: unknown): number {
  if (!Array.isArray(value)) return 0;
  let n = 0;
  for (const entry of value) {
    if (typeof entry === 'object' && entry !== null && Array.isArray((entry as { timelines?: unknown }).timelines)) n += (entry as { timelines: unknown[] }).timelines.length;
  }
  return n;
}

/**
 * One animation record's physics timelines, read in the record's order —
 * which is the order the runtime applies them in — each naming a declared
 * physics constraint or `EVERY_GLOBAL_PHYSICS`, each kind once per name, keys
 * strictly increasing in stated time, with time and `value` finite as float32
 * (absent value: 1 for `mix`, 0 for the rest — the parser's reading) and a
 * `reset` key a time alone.
 */
export function readPhysicsTimelines(value: unknown, label: string, declared: ReadonlySet<string>, problems: string[]): CorePhysicsTimeline[] {
  const out: CorePhysicsTimeline[] = [];
  if (!Array.isArray(value)) return out;
  value.forEach((entry, i) => {
    const at = `${label}.constraints.physics[${i}]`;
    if (!isObject(entry) || typeof entry.name !== 'string') {
      problems.push(`${at} names no physics constraint`);
      return;
    }
    const name = entry.name;
    if (name !== EVERY_GLOBAL_PHYSICS && !declared.has(name)) problems.push(`${at}: "${name}" is not a physics constraint of this document (nor "${EVERY_GLOBAL_PHYSICS}", the timeline naming none)`);
    if (!Array.isArray(entry.timelines)) {
      problems.push(`${at}: timelines is not a list`);
      return;
    }
    const seen = new Set<string>();
    entry.timelines.forEach((raw: unknown, j: number) => {
      const tat = `${at}.timelines[${j}]`;
      const kind = isObject(raw) ? PHYSICS_TIMELINE_KINDS.find((k) => k === raw.name) : undefined;
      if (!isObject(raw) || kind === undefined) {
        problems.push(`${tat}: ${JSON.stringify(isObject(raw) ? raw.name : raw)} is not a physics timeline; one keys ${PHYSICS_TIMELINE_KINDS.join(', ')}`);
        return;
      }
      if (seen.has(kind)) problems.push(`${tat}: "${kind}" is keyed twice on "${name}"`);
      seen.add(kind);
      const keys: CoreKey[] = [];
      const rawKeys: unknown = raw.keys;
      if (!Array.isArray(rawKeys) || rawKeys.length === 0) {
        problems.push(`${tat} "${kind}": keys is not a non-empty list`);
        return;
      }
      let last = -Infinity;
      rawKeys.forEach((k: unknown, q: number) => {
        const kat = `${tat} "${kind}".keys[${q}]`;
        if (!isObject(k)) {
          problems.push(`${kat} is not an object`);
          return;
        }
        const known = kind === 'reset' ? ['time'] : ['time', 'value', 'curve'];
        for (const f of Object.keys(k)) if (!known.includes(f)) problems.push(`${kat}: field "${f}" is not one this reader knows; it reads [${known.join(', ')}]`);
        const time = k.time;
        if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) {
          problems.push(`${kat}: time is ${JSON.stringify(time)}, not a finite time at or after 0`);
          return;
        }
        if (time <= last) problems.push(`${kat}: time ${time} is not after the key before it — the writer refuses key times that do not strictly increase`);
        last = Math.max(last, time);
        const time32 = Math.fround(time);
        const timeFits = Number.isFinite(time32);
        if (!timeFits) problems.push(`${kat}: physics constraint "${name}" time ${time} rounds to ${time32}, expected a finite float32 time`);
        if (kind === 'reset') {
          if (timeFits) keys.push({ time: time32, values: [], stated: { time, values: [] }, curve: 'stepped' });
          return;
        }
        let v = kind === 'mix' ? 1 : 0;
        if (k.value !== undefined) {
          if (typeof k.value !== 'number' || !Number.isFinite(k.value)) problems.push(`${kat}: value is ${JSON.stringify(k.value)}, not a finite number`);
          else v = k.value;
        }
        const value32 = Math.fround(v);
        const valueFits = Number.isFinite(value32);
        if (!valueFits) problems.push(`${kat}: physics constraint "${name}" value ${v} rounds to ${value32}, expected a finite float32 value`);
        let curve: CoreCurve = 'linear';
        if (k.curve !== undefined) {
          if (q === rawKeys.length - 1) problems.push(`${kat}: the last key carries a curve, which eases to no key — the writer refuses it`);
          else if (k.curve === 'stepped') curve = 'stepped';
          else if (Array.isArray(k.curve) && k.curve.length === 4 && k.curve.every((c) => typeof c === 'number' && Number.isFinite(c))) curve = k.curve as number[];
          else problems.push(`${kat}: curve is ${JSON.stringify(k.curve)}, not "stepped" nor four finite numbers`);
        }
        if (timeFits && valueFits) keys.push({ time: time32, values: [value32], stated: { time, values: [v] }, curve });
      });
      out.push({ name, kind, keys });
    });
  });
  return out;
}

/** What evaluates one channel of a key and finds the key — construct 4's unless a plant passes others. */
export interface PhysicsTimelinePlant {
  channel?: (keys: readonly CoreKey[], index: number, channel: number, t: number) => number;
  search?: (keys: readonly CoreKey[], t: number) => number;
}

/**
 * The records a physics timeline that names no constraint (`*`) writes: every
 * active one whose `…Global` flag for `kind` is on, and for `reset` every
 * active one (the header's *The timelines*), in the order given. `posedPhysics`
 * asks it, and so does the additive probe (`../additive.ts`, issue #1025).
 */
export function unnamedPhysicsTargets<R extends CorePhysicsRecord>(records: readonly R[], kind: PhysicsTimelineKind, active: (r: CorePhysicsRecord) => boolean): R[] {
  return records.filter((r) => active(r) && (kind === 'reset' || r.global[kind]));
}

/**
 * Every physics record posed by the animation's physics timelines at `t`, in
 * the timelines' order (the header's *The timelines*), and the names of the
 * constraints a `reset` key resets while the animation is applied from
 * `last` to `t` (`resetCrossed`). `active`
 * says whether a constraint is applied at all (its skin and its bone).
 */
export function posedPhysics(records: readonly CorePhysicsRecord[], timelines: readonly CorePhysicsTimeline[], t: number, last: number, active: (r: CorePhysicsRecord) => boolean, plant: PhysicsTimelinePlant = {}, wrapped = false): { records: Map<string, CorePhysicsRecord>; reset: Set<string> } {
  const search = plant.search ?? keyIndexAt;
  const channel = plant.channel ?? channelAt;
  const setupOf = new Map(records.map((r) => [r.name, r]));
  const posed = new Map(records.map((r) => [r.name, { ...r }]));
  const reset = new Set<string>();
  for (const tl of timelines) {
    const targets = tl.name === EVERY_GLOBAL_PHYSICS ? unnamedPhysicsTargets([...posed.values()], tl.kind, active) : [posed.get(tl.name) as CorePhysicsRecord].filter((r) => active(r));
    if (tl.kind === 'reset') {
      if (resetCrossed(tl.keys, last, t, wrapped)) for (const r of targets) reset.add(r.name);
      continue;
    }
    const i = search(tl.keys, t);
    for (const r of targets) {
      const setup = setupOf.get(r.name) as CorePhysicsRecord;
      if (tl.kind === 'mass') {
        // The key states a mass; the pose holds its inverse, and the setup the blend starts from is the inverse inverted.
        const from = 1 / setup.massInverse;
        r.massInverse = i < 0 ? setup.massInverse : 1 / (from + (channel(tl.keys, i, 0, t) - from));
      } else {
        r[tl.kind] = i < 0 ? setup[tl.kind] : setup[tl.kind] + (channel(tl.keys, i, 0, t) - setup[tl.kind]);
      }
    }
  }
  return { records: posed, reset };
}

/**
 * Whether a `reset` timeline resets its constraints when the animation is
 * applied from `last` to `t`, as a player applies it (the header's *reset*,
 * issue #960): exactly when a key lies in `(last, t]` — so a key is crossed
 * once, by the step that reaches it, and `last` is −1 before the walk's
 * first apply, where a key at 0 is crossed.
 *
 * `wrapped` is a looping track's step whose animation time went DOWN (issue
 * #1025, `../walk.ts`): the key crossed is then one after `last` or one at or
 * before `t` — `(last, ∞)` and `(−1, t]` — measured against spine-core's
 * `PhysicsConstraint.reset` calls on A10's walk. A step that wraps the track
 * one or more times while its animation time still rises is not `wrapped`:
 * the runtime fired only `(last, t]` there (a key at 0.25 of a 0.3 s
 * animation stepped by 0.7 s, crossed by the track twice between two applies
 * at 0.1 and 0.2, fired on neither).
 */
export function resetCrossed(keys: readonly CoreKey[], last: number, t: number, wrapped = false): boolean {
  return wrapped ? keys.some((k) => k.time > last || k.time <= t) : keys.some((k) => last < k.time && k.time <= t);
}
