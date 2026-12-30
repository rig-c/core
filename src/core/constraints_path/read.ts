import type { ModelVertices } from '../../model.ts';
import type { CoreCurve, CoreKey } from '../animation/timelines.ts';

/** The three modes a path constraint names, each as the model spells it once its first letter is lower-cased. */
export const PATH_POSITION_MODES = ['fixed', 'percent'] as const;
export const PATH_SPACING_MODES = ['length', 'fixed', 'percent', 'proportional'] as const;
export const PATH_ROTATE_MODES = ['tangent', 'chain', 'chainScale'] as const;
export type PathPositionMode = (typeof PATH_POSITION_MODES)[number];
export type PathSpacingMode = (typeof PATH_SPACING_MODES)[number];
export type PathRotateMode = (typeof PATH_ROTATE_MODES)[number];

/** The fields a path record may carry after `kind`, `name`, `declaredIn` (`buildRigConstraint` in `src/compile.ts`). */
export const PATH_FIELDS = ['bones', 'slot', 'positionMode', 'spacingMode', 'rotateMode', 'rotation', 'position', 'spacing', 'mixRotate', 'mixX', 'mixY', 'skin'] as const;

/** The curve a path constraint walks: the path attachment its slot shows, as the record states it. */
export interface CorePathGeometry {
  vertices: ModelVertices;
  closed: boolean;
  constantSpeed: boolean;
  lengths: number[];
  /** Set when a deform timeline replaced the vertices at a sample (`../deform.ts`): their coordinates are read as they are, not through `Math.fround`. */
  exact?: boolean;
}

/** The values a path constraint's timelines key. */
export interface PathPose {
  position: number;
  spacing: number;
  mixRotate: number;
  mixX: number;
  mixY: number;
}

export interface CorePathRecord extends PathPose {
  kind: 'path';
  name: string;
  bones: string[];
  slot: string;
  /** The slot's bone — the frame an unweighted path's vertices are in. */
  slotBone: string;
  positionMode: PathPositionMode;
  spacingMode: PathSpacingMode;
  rotateMode: PathRotateMode;
  offsetRotation: number;
  skin: boolean;
  /** An applied skin's `path` list names it — what applies a skin-required one (`../constraints.ts`'s header); set per skin view by `underSkin` in `../index.ts`. */
  listedBySkin: boolean;
  /** What the slot shows at setup: its path, `null` when it shows no path (the constraint then does nothing). Set once the skins are read. */
  path: CorePathGeometry | null;
  /** Why what the slot shows cannot be told — skins that disagree over its placeholder — or null. */
  unresolved: string | null;
  /**
   * The bones the runtime brings up to date for this constraint's slot before
   * it runs, off every path attachment a skin the view can show files under
   * the slot (every skin under `all`, the named and default skins under a
   * named one, `lookupSkins` in `../skins.ts`): a
   * weighted one's bound bones, an unweighted one's slot bone (the facade's
   * *Which slot bone*). Set once the skins are read.
   */
  slotDeps: string[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function fold<T extends string>(raw: Record<string, unknown>, key: string, modes: readonly T[], dflt: T, where: string, problems: string[]): T {
  const v = raw[key];
  if (v === undefined) return dflt;
  const folded = typeof v === 'string' && v.length > 0 ? v[0].toLowerCase() + v.slice(1) : '';
  const mode = modes.find((m) => m === folded);
  if (mode === undefined) {
    problems.push(`${where}: ${key} is ${JSON.stringify(v)}, none of ${modes.join(', ')} (first letter in either case)`);
    return dflt;
  }
  return mode;
}

function num(raw: Record<string, unknown>, key: string, dflt: number, where: string, problems: string[]): number {
  const v = raw[key];
  if (v === undefined) return dflt;
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    problems.push(`${where}: ${key} is ${JSON.stringify(v)}, not a finite number`);
    return dflt;
  }
  return v;
}

/**
 * A path constraint's record, read field by field, or `undefined` with the
 * problems named. `bones` and `slots` are the document's names and each
 * slot's bone.
 */
export function readPathRecord(raw: Record<string, unknown>, name: string, where: string, bones: ReadonlySet<string>, slots: ReadonlyMap<string, string>, problems: string[]): CorePathRecord | undefined {
  const before = problems.length;
  for (const key of Object.keys(raw)) {
    if (key === 'kind' || key === 'name' || key === 'declaredIn') continue;
    if (!(PATH_FIELDS as readonly string[]).includes(key)) problems.push(`${where}: field "${key}" is not one this reader knows; it reads [${PATH_FIELDS.join(', ')}]`);
  }
  const list: string[] = [];
  if (!Array.isArray(raw.bones) || raw.bones.length === 0) problems.push(`${where}: bones is ${JSON.stringify(raw.bones)}, not a non-empty list of bone names`);
  else raw.bones.forEach((b, i) => (typeof b === 'string' && bones.has(b) ? list.push(b) : problems.push(`${where}: bones[${i}] ${JSON.stringify(b)} is not a bone of this document`)));
  const slot = typeof raw.slot === 'string' ? raw.slot : '';
  const slotBone = slots.get(slot);
  if (slotBone === undefined) problems.push(`${where}: slot is ${JSON.stringify(raw.slot)}, not a slot of this document`);
  if (raw.skin !== undefined && typeof raw.skin !== 'boolean') problems.push(`${where}: skin is ${JSON.stringify(raw.skin)}, not a boolean`);
  const mixX = num(raw, 'mixX', 1, where, problems);
  const record: CorePathRecord = {
    kind: 'path', name, bones: list, slot, slotBone: slotBone ?? '',
    positionMode: fold(raw, 'positionMode', PATH_POSITION_MODES, 'percent', where, problems),
    spacingMode: fold(raw, 'spacingMode', PATH_SPACING_MODES, 'length', where, problems),
    rotateMode: fold(raw, 'rotateMode', PATH_ROTATE_MODES, 'tangent', where, problems),
    offsetRotation: num(raw, 'rotation', 0, where, problems),
    position: num(raw, 'position', 0, where, problems),
    spacing: num(raw, 'spacing', 0, where, problems),
    mixRotate: num(raw, 'mixRotate', 1, where, problems),
    mixX,
    mixY: num(raw, 'mixY', mixX, where, problems),
    skin: raw.skin === true,
    listedBySkin: false,
    path: null,
    unresolved: null,
    slotDeps: [],
  };
  return problems.length === before ? record : undefined;
}

// ---------------------------------------------------------------------------
// timelines
// ---------------------------------------------------------------------------

/** A path constraint's three timelines, by the name the model gives them, and the channels each keys. */
export const PATH_TIMELINES = { position: ['value'], spacing: ['value'], mix: ['mixRotate', 'mixX', 'mixY'] } as const;
export type PathTimelineName = keyof typeof PATH_TIMELINES;

/** One animation's timelines of one path constraint. */
export interface CorePathTimelines {
  name: string;
  position?: CoreKey[];
  spacing?: CoreKey[];
  mix?: CoreKey[];
}

function keyCurve(raw: Record<string, unknown>, channels: number, last: boolean, at: string, problems: string[]): CoreCurve {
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

/**
 * The path timelines of one animation record's `constraints.path`, read: each
 * names a declared path constraint, each timeline is `position`, `spacing` or
 * `mix`, keys strictly increase in time, each key carries only its channels,
 * `time` and `curve`, and its time and channels must round to finite Float32
 * values. An absent channel reads the parser's value, measured:
 * a position or spacing 0, a mix 1, a `mixY` the key's own `mixX` (the facade).
 */
export function readPathTimelines(value: unknown, label: string, declared: ReadonlySet<string>, problems: string[]): CorePathTimelines[] {
  const out: CorePathTimelines[] = [];
  if (!Array.isArray(value)) return out;
  value.forEach((entry, i) => {
    const at = `${label}.constraints.path[${i}]`;
    if (!isRecord(entry) || typeof entry.name !== 'string') {
      problems.push(`${at} names no constraint`);
      return;
    }
    if (!declared.has(entry.name)) problems.push(`${at}: "${entry.name}" is not a path constraint of this document`);
    const tls: CorePathTimelines = { name: entry.name };
    if (!Array.isArray(entry.timelines)) {
      problems.push(`${at}: timelines is not a list`);
      return;
    }
    entry.timelines.forEach((tl: unknown, j: number) => {
      const tat = `${at}.timelines[${j}]`;
      if (!isRecord(tl) || typeof tl.name !== 'string' || !Object.hasOwn(PATH_TIMELINES, tl.name)) {
        problems.push(`${tat}: ${isRecord(tl) ? JSON.stringify(tl.name) : 'it'} is not a path timeline; they are ${Object.keys(PATH_TIMELINES).join(', ')}`);
        return;
      }
      const kind = tl.name as PathTimelineName;
      if (tls[kind] !== undefined) problems.push(`${tat}: "${kind}" is keyed twice on path constraint "${entry.name}"`);
      const channels: readonly string[] = PATH_TIMELINES[kind];
      const rawKeys = tl.keys;
      if (!Array.isArray(rawKeys) || rawKeys.length === 0) {
        problems.push(`${tat}: keys is not a non-empty list`);
        return;
      }
      let last = -Infinity;
      const keys: CoreKey[] = [];
      rawKeys.forEach((k: unknown, n: number) => {
        const kat = `${tat}.keys[${n}]`;
        if (!isRecord(k)) {
          problems.push(`${kat} is not an object`);
          return;
        }
        for (const f of Object.keys(k)) if (f !== 'time' && f !== 'curve' && !channels.includes(f)) problems.push(`${kat}: field "${f}" is not one this reader knows; it reads [time, ${channels.join(', ')}, curve]`);
        const time = k.time;
        if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) {
          problems.push(`${kat}: time is ${JSON.stringify(time)}, not a finite time at or after 0`);
          return;
        }
        if (time <= last) problems.push(`${kat}: time ${time} is not after the key before it — the writer refuses key times that do not strictly increase`);
        last = Math.max(last, time);
        const stated = channels.map((c) => {
          if (c === 'mixY' && k.mixY === undefined) return num(k, 'mixX', 1, kat, problems);
          return num(k, c, kind === 'mix' ? 1 : 0, kat, problems);
        });
        const curve = keyCurve(k, channels.length, n === rawKeys.length - 1, kat, problems);
        const roundedTime = Math.fround(time);
        const values = stated.map(Math.fround);
        const beforeStorage = problems.length;
        if (!Number.isFinite(roundedTime)) problems.push(`${kat}: time ${time} exceeds the finite Float32 range`);
        values.forEach((value, index) => {
          if (!Number.isFinite(value)) problems.push(`${kat}: ${channels[index]} ${stated[index]} exceeds the finite Float32 range`);
        });
        if (problems.length === beforeStorage) keys.push({ time: roundedTime, values, stated: { time, values: stated }, curve });
      });
      tls[kind] = keys;
    });
    out.push(tls);
  });
  return out;
}
