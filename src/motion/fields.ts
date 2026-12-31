import { CompileError } from '../errors.ts';

/** Reader dependencies flow from the declaring facade. Each parse owns its visit list. */
export type KeyShape = 'MotionKey' | 'MotionIkKey' | 'MotionTransformKey' | 'MotionDeformKey'
  | 'MotionSequenceKey' | 'MotionDrawOrderKey' | 'MotionEventKey';
type Shape = KeyShape | 'MotionSetupSlot' | 'MotionPhysics' | 'MotionMix' | 'MotionAnimation'
  | 'MotionTrack' | 'MotionIkTrack' | 'MotionTransformTrack' | 'MotionDeformTrack' | 'MotionSequenceTrack'
  | 'MotionDrawOrderOffset' | 'TrackDeriveTurn' | 'DeformTurn' | 'DeformAffine' | 'DeformWave'
  | 'DeformBend' | 'DeformEnvelope';

export interface MotionReader {
  readonly where: string;
  readonly globalPhysics: string;
  readonly easings: Record<string, unknown>;
  readonly groups: Record<string, unknown> | undefined;
  readonly known: (node: unknown, shape: Shape, at: string) => void;
}

export function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * What a value actually IS, for a refusal to name.
 *
 * The generalisation of `describeSetupEntry`, whose wording it keeps verbatim for
 * the three shapes that one covered — those exact strings are what issue #293's
 * refusal reads like and what the selftest pins.
 */
export function describe(v: unknown): string {
  if (v === undefined) return 'absent';
  if (v === null) return 'null';
  if (Array.isArray(v)) return `an array of ${v.length}`;
  if (typeof v === 'string') return `the string ${JSON.stringify(v)}`;
  if (typeof v === 'number' || typeof v === 'boolean') return `${String(v)}`;
  // "a object" is what `describeSetupEntry` printed; the article is worth a line
  // because these messages are read far more often than they are written.
  return `${typeof v === 'object' ? 'an' : 'a'} ${typeof v}`;
}

/**
 * The one refusal shape in this file: **file, key, what it actually is, and the
 * spelling that works.** Every message below is built from it, so a reader who
 * has seen one has seen the format.
 */
export function refuse(where: string, key: string, is: unknown, hint: string): never {
  throw new CompileError(`${where}: \`${key}\` is ${describe(is)}; ${hint}`, 'CE_MOTION_FIELD_SHAPE');
}

// --- the leaf checks, each returning the value it just proved ---------------

// A field supplied by a prototype vanishes on the JSON round trip. In particular,
// it can pass a direct field read while escaping the own-key type and number walks.
export function own(node: Record<string, unknown>, field: string): unknown {
  return Object.hasOwn(node, field) ? node[field] : undefined;
}

export function needObj(v: unknown, where: string, key: string, hint: string): Record<string, unknown> {
  if (!isObj(v)) refuse(where, key, v, hint);
  for (const field in v) {
    if (!Object.hasOwn(v, field)) refuse(where, `${key}.${field} (inherited)`, undefined, hint);
  }
  return v;
}

export function optionalTable(
  root: Record<string, unknown>,
  field: string,
  where: string,
  hint: string,
): Record<string, unknown> | undefined {
  if (!(field in root)) return undefined;
  if (!Object.hasOwn(root, field)) refuse(where, `${field} (inherited)`, undefined, hint);
  const value = root[field];
  return value === undefined ? undefined : needObj(value, where, field, hint);
}

export function needArray(v: unknown, where: string, key: string, hint: string): unknown[] {
  if (!Array.isArray(v)) refuse(where, key, v, hint);
  return v;
}

export function needString(v: unknown, where: string, key: string, hint: string): string {
  if (typeof v !== 'string' || v.length === 0) refuse(where, key, v, hint);
  return v;
}

export function optString(v: unknown, where: string, key: string, hint: string): void {
  if (v !== undefined && typeof v !== 'string') refuse(where, key, v, hint);
}

export function needFinite(v: unknown, where: string, key: string, hint: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) refuse(where, key, v, hint);
  return v;
}

export function optFinite(v: unknown, where: string, key: string, hint: string): void {
  if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v))) refuse(where, key, v, hint);
}
