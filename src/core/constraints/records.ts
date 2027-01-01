import type { CoreConstraintKind } from '../index.ts';
import type { CorePathRecord } from '../constraints_path.ts';
import type { CorePhysicsRecord } from '../constraints_physics.ts';
import type { CoreSliderRecord } from '../constraints_slider.ts';

/** The kinds this cut poses. */
export const ADMITTED_CONSTRAINT_KINDS: readonly CoreConstraintKind[] = ['ik', 'transform', 'path', 'physics', 'slider'];

/** A transform constraint's six properties, in the order its timeline's channels run. */
export const TRANSFORM_PROPERTIES = ['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearY'] as const;

export type TransformProperty = (typeof TRANSFORM_PROPERTIES)[number];

/** The mix field of each property, in the same order. */
export const TRANSFORM_MIXES: Record<TransformProperty, string> = { rotate: 'mixRotate', x: 'mixX', y: 'mixY', scaleX: 'mixScaleX', scaleY: 'mixScaleY', shearY: 'mixShearY' };

/** The constraint's offset field of each property. */
const TRANSFORM_OFFSETS: Record<TransformProperty, string> = { rotate: 'rotation', x: 'x', y: 'y', scaleX: 'scaleX', scaleY: 'scaleY', shearY: 'shearY' };

/** The three `scaleY` modes an ik constraint names. */
export const IK_SCALE_Y_MODES = ['none', 'uniform', 'volume'] as const;

export type IkScaleYMode = (typeof IK_SCALE_Y_MODES)[number];

/** The fields each admitted kind's record may carry after `kind`, `name`, `declaredIn` (`buildRigConstraint` in `src/compile.ts`). */
export const CONSTRAINT_FIELDS: Record<'ik' | 'transform', readonly string[]> = {
  ik: ['bones', 'target', 'scaleY', 'mix', 'softness', 'bendPositive', 'compress', 'stretch', 'skin'],
  transform: ['bones', 'source', 'properties', 'localSource', 'localTarget', 'additive', 'clamp', 'rotation', 'x', 'y', 'scaleX', 'scaleY', 'shearY', 'mixRotate', 'mixX', 'mixY', 'mixScaleX', 'mixScaleY', 'mixShearY', 'skin'],
};

/** The values an ik constraint's timeline keys, and a pose of them. */
export interface IkPose {
  mix: number;
  softness: number;
  bendPositive: boolean;
  compress: boolean;
  stretch: boolean;
}

export interface CoreIkRecord extends IkPose {
  kind: 'ik';
  name: string;
  bones: string[];
  target: string;
  scaleY: IkScaleYMode;
  skin: boolean;
  /** An applied skin's `ik` list names it — what applies a skin-required one (the header's rule); set per skin view by `underSkin` in `../index.ts`. */
  listedBySkin: boolean;
}

export interface CoreTransformTo {
  property: TransformProperty;
  offset: number;
  scale: number;
  max: number;
}

export interface CoreTransformFrom {
  property: TransformProperty;
  offset: number;
  to: CoreTransformTo[];
}

export interface CoreTransformRecord {
  kind: 'transform';
  name: string;
  bones: string[];
  source: string;
  properties: CoreTransformFrom[];
  localSource: boolean;
  localTarget: boolean;
  additive: boolean;
  clamp: boolean;
  /** The constraint's offsets: `rotation`, `x`, `y`, `scaleX`, `scaleY`, `shearY`, by the property they offset. */
  offsets: Record<TransformProperty, number>;
  /** The resolved mixes, by property — `./transform.ts`'s reading of an absent one. */
  mixes: Record<TransformProperty, number>;
  skin: boolean;
  /** An applied skin's `transform` list names it (the header's rule); set per skin view by `underSkin` in `../index.ts`. */
  listedBySkin: boolean;
}

export type CoreConstraintRecord = CoreIkRecord | CoreTransformRecord | CorePathRecord | CorePhysicsRecord | CoreSliderRecord;

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function unknownFields(record: Record<string, unknown>, known: readonly string[], where: string, problems: string[]): void {
  for (const key of Object.keys(record)) if (!known.includes(key)) problems.push(`${where}: field "${key}" is not one this reader knows; it reads [${known.join(', ')}]`);
}

export function num(raw: Record<string, unknown>, key: string, dflt: number, where: string, problems: string[]): number {
  const v = raw[key];
  if (v === undefined) return dflt;
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    problems.push(`${where}: ${key} is ${typeof v === 'number' ? String(v) : JSON.stringify(v)}, not a finite number`);
    return dflt;
  }
  return v;
}

export function flag(raw: Record<string, unknown>, key: string, dflt: boolean, where: string, problems: string[]): boolean {
  const v = raw[key];
  if (v === undefined) return dflt;
  if (typeof v !== 'boolean') {
    problems.push(`${where}: ${key} is ${JSON.stringify(v)}, not a boolean`);
    return dflt;
  }
  return v;
}

function boneList(raw: Record<string, unknown>, bones: ReadonlySet<string>, where: string, problems: string[]): string[] {
  if (!Array.isArray(raw.bones) || raw.bones.length === 0) {
    problems.push(`${where}: bones is ${JSON.stringify(raw.bones)}, not a non-empty list of bone names`);
    return [];
  }
  const out: string[] = [];
  for (let i = 0; i < raw.bones.length; i++) {
    const b: unknown = Object.hasOwn(raw.bones, i) ? raw.bones[i] : undefined;
    if (typeof b !== 'string' || !bones.has(b)) problems.push(`${where}: bones[${i}] ${JSON.stringify(b)} is not a bone of this document`);
    else out.push(b);
  }
  return out;
}

function boneRef(raw: Record<string, unknown>, key: string, bones: ReadonlySet<string>, where: string, problems: string[]): string {
  const v = raw[key];
  if (typeof v !== 'string' || !bones.has(v)) {
    problems.push(`${where}: ${key} is ${JSON.stringify(v)}, not a bone of this document`);
    return '';
  }
  return v;
}

/** The mix of `property` as `./transform.ts` reads an absent one. */
function resolvedMix(raw: Record<string, unknown>, property: TransformProperty, driven: ReadonlySet<TransformProperty>, where: string, problems: string[]): number {
  const stated = raw[TRANSFORM_MIXES[property]];
  if (stated !== undefined) return num(raw, TRANSFORM_MIXES[property], 0, where, problems);
  if (property === 'y') return driven.has('x') ? resolvedMix(raw, 'x', driven, where, problems) : 0;
  if (property === 'scaleY') return driven.has('scaleX') ? resolvedMix(raw, 'scaleX', driven, where, problems) : 0;
  return driven.has(property) ? 1 : 0;
}

/**
 * An ik or transform constraint's record, read field by field — every field
 * the writer can write for its kind and no other, each of its type, every
 * bone named a bone of the document — or `undefined` with the problems named.
 * `bones` is the document's bone names; `parents` each bone's parent, for the
 * two refusals the runtime would otherwise throw on while posing.
 */
export function readConstraintRecord(raw: Record<string, unknown>, kind: 'ik' | 'transform', name: string, where: string, bones: ReadonlySet<string>, parents: ReadonlyMap<string, string | undefined>, problems: string[]): CoreConstraintRecord | undefined {
  const before = problems.length;
  const rest: Record<string, unknown> = { ...raw };
  delete rest.kind;
  delete rest.name;
  delete rest.declaredIn;
  unknownFields(rest, CONSTRAINT_FIELDS[kind], where, problems);
  const list = boneList(raw, bones, where, problems);
  const skin = flag(raw, 'skin', false, where, problems);
  if (kind === 'ik') {
    const target = boneRef(raw, 'target', bones, where, problems);
    if (list.length > 2) problems.push(`${where}: an ik constraint names ${list.length} bones; the format takes one or two`);
    if (list.length >= 1 && parents.get(list[0]) === undefined) problems.push(`${where}: its first bone "${list[0]}" is the root; spine-core throws posing an ik constraint on a bone with no parent`);
    if (list.length === 2 && parents.get(list[1]) !== list[0]) problems.push(`${where}: "${list[1]}" is not a child of "${list[0]}"; a two-bone ik needs the second bone directly under the first`);
    let scaleY: IkScaleYMode = 'none';
    if (raw.scaleY !== undefined) {
      const folded = typeof raw.scaleY === 'string' && raw.scaleY.length > 0 ? raw.scaleY[0].toLowerCase() + raw.scaleY.slice(1) : '';
      const mode = IK_SCALE_Y_MODES.find((m) => m === folded);
      if (mode === undefined) problems.push(`${where}: scaleY is ${JSON.stringify(raw.scaleY)}, none of ${IK_SCALE_Y_MODES.join(', ')}`);
      else scaleY = mode;
    }
    const record: CoreIkRecord = {
      kind, name, bones: list, target, scaleY, skin, listedBySkin: false,
      mix: num(raw, 'mix', 1, where, problems),
      softness: num(raw, 'softness', 0, where, problems),
      bendPositive: flag(raw, 'bendPositive', true, where, problems),
      compress: flag(raw, 'compress', false, where, problems),
      stretch: flag(raw, 'stretch', false, where, problems),
    };
    return problems.length === before ? record : undefined;
  }
  const source = boneRef(raw, 'source', bones, where, problems);
  const properties: CoreTransformFrom[] = [];
  const driven = new Set<TransformProperty>();
  if (raw.properties !== undefined && !isRecord(raw.properties)) problems.push(`${where}: properties is not an object`);
  else if (isRecord(raw.properties)) {
    for (const [fromName, fromRaw] of Object.entries(raw.properties)) {
      const at = `${where}.properties.${fromName}`;
      const from = TRANSFORM_PROPERTIES.find((p) => p === fromName);
      if (from === undefined) {
        problems.push(`${at}: "${fromName}" is none of ${TRANSFORM_PROPERTIES.join(', ')}`);
        continue;
      }
      if (!isRecord(fromRaw)) {
        problems.push(`${at} is not an object`);
        continue;
      }
      unknownFields(fromRaw, ['offset', 'to'], at, problems);
      const to: CoreTransformTo[] = [];
      if (!isRecord(fromRaw.to)) problems.push(`${at}: to is not an object`);
      else {
        for (const [toName, toRaw] of Object.entries(fromRaw.to)) {
          const at2 = `${at}.to.${toName}`;
          const property = TRANSFORM_PROPERTIES.find((p) => p === toName);
          if (property === undefined) {
            problems.push(`${at2}: "${toName}" is none of ${TRANSFORM_PROPERTIES.join(', ')}`);
            continue;
          }
          if (!isRecord(toRaw)) {
            problems.push(`${at2} is not an object`);
            continue;
          }
          unknownFields(toRaw, ['offset', 'scale', 'max'], at2, problems);
          to.push({ property, offset: num(toRaw, 'offset', 0, at2, problems), scale: num(toRaw, 'scale', 1, at2, problems), max: num(toRaw, 'max', 1, at2, problems) });
          driven.add(property);
        }
      }
      properties.push({ property: from, offset: num(fromRaw, 'offset', 0, at, problems), to });
    }
  }
  const offsets = {} as Record<TransformProperty, number>;
  const mixes = {} as Record<TransformProperty, number>;
  for (const p of TRANSFORM_PROPERTIES) {
    offsets[p] = num(raw, TRANSFORM_OFFSETS[p], 0, where, problems);
    mixes[p] = resolvedMix(raw, p, driven, where, problems);
  }
  const record: CoreTransformRecord = {
    kind, name, bones: list, source, properties, skin, listedBySkin: false, offsets, mixes,
    localSource: flag(raw, 'localSource', false, where, problems),
    localTarget: flag(raw, 'localTarget', false, where, problems),
    additive: flag(raw, 'additive', false, where, problems),
    clamp: flag(raw, 'clamp', false, where, problems),
  };
  return problems.length === before ? record : undefined;
}
