/** Physics record fields, setup defaults and the oracle's readout. */

/** The fields a physics constraint's record may carry after `kind`, `name`, `declaredIn` — the rig branch of `buildRigConstraint` and the motion spec's physics table (`src/compile.ts`). */
export const PHYSICS_FIELDS = [
  'bone', 'scaleY', 'x', 'y', 'rotate', 'scaleX', 'shearX', 'limit', 'fps', 'inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix',
  'inertiaGlobal', 'strengthGlobal', 'dampingGlobal', 'massGlobal', 'windGlobal', 'gravityGlobal', 'mixGlobal', 'skin',
] as const;
const PHYSICS_NUMBERS = ['x', 'y', 'rotate', 'scaleX', 'shearX', 'limit', 'fps', 'inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix'] as const;
const PHYSICS_FLAGS = ['inertiaGlobal', 'strengthGlobal', 'dampingGlobal', 'massGlobal', 'windGlobal', 'gravityGlobal', 'mixGlobal', 'skin'] as const;
/** The `scaleY` modes, first letter in either case (the ik constraint's enum, which a physics constraint shares). */
const SCALE_Y_MODES = ['none', 'uniform', 'volume'] as const;

/** The five components a physics constraint drives, in the row's order. */
export const PHYSICS_COMPONENTS = ['x', 'y', 'rotate', 'scaleX', 'shearX'] as const;
/** The seven values its pose holds and its timelines key, in the row's order (`mass` as the key states it; the pose holds its inverse). */
export const PHYSICS_PARAMETERS = ['inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix'] as const;
export type PhysicsParameter = (typeof PHYSICS_PARAMETERS)[number];

/**
 * The parser's value for a field the record leaves out, measured off the
 * oracle's `physics` block for a constraint stating nothing (the header's
 * *Defaults*): every component 0, `limit` 5000, `fps` 60, `inertia` 0.5,
 * `strength` 100, `damping` 0.85, `mass` 1, `wind` and `gravity` 0, `mix` 1.
 */
export const PHYSICS_DEFAULTS = { x: 0, y: 0, rotate: 0, scaleX: 0, shearX: 0, limit: 5000, fps: 60, inertia: 0.5, strength: 100, damping: 0.85, mass: 1, wind: 0, gravity: 0, mix: 1 } as const;

/** The values a physics constraint's pose holds — what its timelines set and its step reads. */
export interface PhysicsPose {
  inertia: number;
  strength: number;
  damping: number;
  massInverse: number;
  wind: number;
  gravity: number;
  mix: number;
}

/** A physics constraint, read field by field: its bone, the components it drives, its settings and its setup pose. */
export interface CorePhysicsRecord extends PhysicsPose {
  kind: 'physics';
  name: string;
  bone: string;
  skin: boolean;
  /** An applied skin's `constraints.physics` list names it — what makes a skin-required constraint step (the header's *Which constraints step*); set per skin view by `underSkin` in `../index.ts`. */
  listedBySkin: boolean;
  x: number;
  y: number;
  rotate: number;
  scaleX: number;
  shearX: number;
  limit: number;
  /** `1 / fps`, the integrator's fixed step in seconds. */
  step: number;
  /** The skeleton's reference scale — the document's `referenceScale` (issue #958), which wind and gravity act over. */
  referenceScale: number;
  /** Each `…Global` flag, by the value it opts in to being driven by the timeline that names no constraint. */
  global: Record<PhysicsParameter, boolean>;
  scaleYMode: 'None' | 'Uniform' | 'Volume';
}

/**
 * A physics constraint's record, read field by field — every field the writer
 * can write for the kind and no other, each of its type, its bone a bone of
 * the document — or `undefined` with the problems named. A field left out
 * reads the parser's value (`PHYSICS_DEFAULTS`). `referenceScale` is the
 * document's, read by `readModel` (issue #958), and stamped on the record.
 */
export function readPhysicsRecord(raw: Record<string, unknown>, name: string, where: string, bones: ReadonlySet<string>, referenceScale: number, problems: string[]): CorePhysicsRecord | undefined {
  const before = problems.length;
  for (const key of Object.keys(raw)) {
    if (key === 'kind' || key === 'name' || key === 'declaredIn') continue;
    if (!(PHYSICS_FIELDS as readonly string[]).includes(key)) problems.push(`${where}: field "${key}" is not one this reader knows; it reads [${PHYSICS_FIELDS.join(', ')}]`);
  }
  if (typeof raw.bone !== 'string' || !bones.has(raw.bone)) problems.push(`${where}: bone is ${JSON.stringify(raw.bone)}, not a bone of this document`);
  for (const key of PHYSICS_NUMBERS) {
    const v = raw[key];
    if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v))) problems.push(`${where}: ${key} is ${JSON.stringify(v)}, not a finite number`);
  }
  for (const key of PHYSICS_FLAGS) {
    const v = raw[key];
    if (v !== undefined && typeof v !== 'boolean') problems.push(`${where}: ${key} is ${JSON.stringify(v)}, not a boolean`);
  }
  let scaleYMode: CorePhysicsRecord['scaleYMode'] = 'None';
  if (raw.scaleY !== undefined) {
    const folded = typeof raw.scaleY === 'string' && raw.scaleY.length > 0 ? raw.scaleY[0].toLowerCase() + raw.scaleY.slice(1) : '';
    if (!(SCALE_Y_MODES as readonly string[]).includes(folded)) problems.push(`${where}: scaleY is ${JSON.stringify(raw.scaleY)}, none of ${SCALE_Y_MODES.join(', ')}`);
    else scaleYMode = folded === 'uniform' ? 'Uniform' : folded === 'volume' ? 'Volume' : 'None';
  }
  if (problems.length !== before) return undefined;
  const n = (key: keyof typeof PHYSICS_DEFAULTS): number => (typeof raw[key] === 'number' ? (raw[key] as number) : PHYSICS_DEFAULTS[key]);
  const global = {} as Record<PhysicsParameter, boolean>;
  for (const p of PHYSICS_PARAMETERS) global[p] = raw[`${p}Global`] === true;
  return {
    kind: 'physics', name, bone: raw.bone as string, skin: raw.skin === true, listedBySkin: false,
    x: n('x'), y: n('y'), rotate: n('rotate'), scaleX: n('scaleX'), shearX: n('shearX'), limit: n('limit'), step: 1 / n('fps'), referenceScale,
    inertia: n('inertia'), strength: n('strength'), damping: n('damping'), massInverse: 1 / n('mass'), wind: n('wind'), gravity: n('gravity'), mix: n('mix'),
    global, scaleYMode,
  };
}

/** Whether a physics record steps under the skin view posed: its bone active, and not skin-required unless an applied skin lists it — measured, the header's *Which constraints step*. */
export function physicsActive(r: CorePhysicsRecord, active: ReadonlySet<string>): boolean {
  return (!r.skin || r.listedBySkin) && active.has(r.bone);
}

/** The oracle's `physics` block written from the records, in constraint order, rounded as the oracle rounds. */
export function physicsRows(records: readonly CorePhysicsRecord[], round: (v: number) => number | null): Array<Record<string, unknown>> {
  return records.map((r) => ({
    name: r.name, bone: r.bone,
    x: round(r.x), y: round(r.y), rotate: round(r.rotate), scaleX: round(r.scaleX), shearX: round(r.shearX), limit: round(r.limit), step: round(r.step),
    inertia: round(r.inertia), strength: round(r.strength), damping: round(r.damping), massInverse: round(r.massInverse), wind: round(r.wind), gravity: round(r.gravity), mix: round(r.mix),
    inertiaGlobal: r.global.inertia, strengthGlobal: r.global.strength, dampingGlobal: r.global.damping, massGlobal: r.global.mass, windGlobal: r.global.wind, gravityGlobal: r.global.gravity, mixGlobal: r.global.mix,
    skinRequired: r.skin, scaleYMode: r.scaleYMode,
  }));
}
