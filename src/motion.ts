/**
 * Reading a motion spec — the parse the motion spec did not have.
 *
 * The rig spec has had `parseRigSpec` since it stopped being three hard-coded
 * tables; the motion spec reached `compile` as `readJson<MotionSpec>(path)`, a
 * CAST, so its declared type said what a correct file holds and not what the one
 * on disk does. Issue #307. The compiler's own comment named the consequence out
 * loud, at the one field that had since grown a guard of its own (#293/#303):
 * `setup: { "lid_l": "plate" }` — the attachment name written where its wrapper
 * belongs — compiled **green** and hid the slot, which is the opposite of what
 * was asked and is stated nowhere. That guard is now here, and it now covers
 * every key in the table rather than the ones the emit loop happened to reach.
 *
 * ## What lives here, and what stays in `compile`
 *
 * The split is **shape versus meaning**, and it is a split about what each layer
 * can see rather than a ranking of the checks:
 *
 *   - **here** — is this a number, a string, an array, an object; is a required
 *     field present; is a structure the structure the format describes. Answerable
 *     from the motion file ALONE, which is why it can run at load and why the
 *     rest of the compiler is allowed to assume its inputs from then on.
 *   - **in `compile`** — does this name resolve against the rig spec, is this bone
 *     in that group, does this key's value have the right number of channels for
 *     its property, does this `derive` have a projection onto this axis, is the
 *     last key allowed to carry an easing. Every one of those needs something the
 *     motion file does not contain: the rig, the property table, or the key's
 *     position in its own track.
 *
 * 🚨 **The failure this split is drawn to avoid is two layers refusing one thing
 * under two names**, which makes the error output contradict itself. So a guard
 * the parser makes unreachable was DELETED from `compile` rather than left as a
 * second opinion — the version tag, the `setup` entry shape, the three
 * `non-finite time` guards, the `ik`/`transform`/`deform` array-and-name guards.
 * Where a compile guard is still reachable it stays: `checkKeyTime` still catches
 * a key genuinely past its duration, `rgbaHex` still counts the channels of an
 * `rgba` track key, and the group `v`-map / `derive` refusals (#320,
 * `src/trackgen.ts`) are untouched — every one of them reads the group's member
 * list or the property's projection table, neither of which is in this file.
 *
 * ## Unknown keys ARE refused — issue #545
 *
 * ⚠️ This section said the opposite from 2026-09-03 (#321) until #545: *"a
 * misspelled optional field is therefore still silent — `easing` for `ease`
 * plays linear and says nothing"*, declined because `parseRigSpec` did not refuse one
 * either and one format shrugging while the other refuses is a worse surprise
 * than the stray key. That argument was sound and its premise is now false —
 * `parseRigSpec` refuses by name, so the consistent behaviour is this one. The
 * note's own parenthesis is what made it cheap: the motion specs in this
 * repository carried no undeclared keys then and carry none now, so
 * the migration cost, measured over all 39, is zero.
 *
 * `MOTION_KEYS` below is the key set, and the refusal itself is one helper in
 * [`keys.ts`](keys.ts) shared with the rig parser.
 */
import { CompileError } from './errors.ts';
import { dottedPath, refuseNumbersTheFileCannotCarry, refuseUnknownKeys, refuseValuesOfTheWrongType, refuseValuesOutsideTheirSet, type ShapeVisit, type SpecEnumTable, type SpecValueType } from './keys.ts';
import { parseAnimation } from './motion/animation.ts';
import { describe, isObj, needArray, needFinite, needObj, needString, optionalTable, optString, own, refuse, type MotionReader } from './motion/fields.ts';
import { parseMix, parsePhysics, parseSetup } from './motion/tables.ts';
import type { MotionSpec } from './types.ts';

export const MOTION_SPEC_VERSION = 'rigc-motion/1';

/**
 * A track's `physics` target for the timeline that names NO constraint (issue
 * #726) — the one the runtime applies to every physics constraint whose own data
 * declares the keyed property global (`"strengthGlobal": true` for `strength`,
 * and so on; `reset` resets every physics constraint and asks no flag).
 * `compile` emits it under the empty name, which is the skeleton file's own
 * spelling of it (`SkeletonJson.js:1048-1054`).
 *
 * 🔑 Not the empty string itself, and that is the choice rather than a detail:
 * `""` is the likeliest shape of a value somebody forgot to fill in, and a
 * forgotten target that silently became "every global constraint" is the exact
 * silence this format exists to name. So `"physics": ""` is refused by name and
 * points here, and `"*"` is reserved the other way round: `compile` refuses a
 * physics constraint that is CALLED `"*"`, because a track naming it could not
 * say which of the two it meant.
 */
export const EVERY_GLOBAL_PHYSICS = '*';

/**
 * Every key each shape of this format owns, keyed by the interface that declares
 * it — the runtime shadow of types TypeScript erases, and the other half of
 * `RIG_KEYS` in [`rig.ts`](rig.ts).
 *
 * 🔒 Held to those interfaces by `CUR17` in `selftest.ts`, which reads the
 * declaring source and compares. The interfaces are spread over three modules —
 * `types.ts` for the format, [`trackgen.ts`](trackgen.ts) for a track's `derive`
 * and [`deformgen.ts`](deformgen.ts) for a deform key's `transform` — and the
 * table is one table anyway, because what it describes is one file.
 *
 * ⚠️ `MotionKey.v` is deliberately not a shape here. On a group track it is a
 * `MotionMemberValues` map keyed by **member name**, so every key of it is a
 * name from the rig rather than a field of this format; `resolveMemberTrack`
 * refuses a member the group does not have, which is the check that fits.
 */
export const MOTION_KEYS = {
  MotionSpec: ['spec', 'archetype', 'cut', 'note', 'easings', 'groups', 'setup', 'physics', 'animations', 'mix'],
  MotionMix: ['default', 'pairs'],
  MotionSetupSlot: ['attachment', 'color'],
  MotionPhysics: [
    'bone', 'x', 'y', 'rotate', 'scaleX', 'shearX', 'inertia', 'strength', 'damping', 'mass', 'wind', 'gravity',
    'mix', 'fps', 'limit', 'note',
  ],
  MotionAnimation: ['duration', 'loop', 'note', 'tracks', 'ik', 'transform', 'deform', 'sequence', 'drawOrder', 'events'],
  MotionTrack: ['slot', 'group', 'bone', 'physics', 'path', 'slider', 'property', 'lag', 'stagger', 'keys'],
  MotionKey: ['t', 'v', 'derive', 'ease', 'curve'],
  MotionIkTrack: ['constraint', 'keys'],
  MotionIkKey: ['t', 'mix', 'softness', 'bendPositive', 'compress', 'stretch', 'ease', 'curve'],
  MotionTransformTrack: ['constraint', 'keys'],
  MotionTransformKey: ['t', 'mixRotate', 'mixX', 'mixY', 'mixScaleX', 'mixScaleY', 'mixShearY', 'ease', 'curve'],
  MotionDeformTrack: ['skin', 'slot', 'attachment', 'keys'],
  MotionDeformKey: ['t', 'offset', 'fromVertex', 'vertices', 'transform', 'ease', 'curve'],
  MotionSequenceTrack: ['skin', 'slot', 'attachment', 'keys'],
  MotionSequenceKey: ['t', 'mode', 'index', 'delay'],
  MotionDrawOrderKey: ['t', 'offsets'],
  MotionDrawOrderOffset: ['slot', 'offset'],
  MotionEventKey: ['t', 'name', 'int', 'float', 'string', 'volume', 'balance'],
  TrackDeriveTurn: ['kind', 'degrees', 'depth', 'carried', 'about', 'narrowing'],
  DeformTurn: ['kind', 'radius', 'depth', 'degrees', 'about', 'narrowing', 'envelope'],
  DeformAffine: ['kind', 'scale', 'about', 'envelope'],
  DeformWave: ['kind', 'amplitude', 'wavelength', 'phase', 'along', 'axis', 'envelope'],
  DeformBend: ['kind', 'amount', 'from', 'to', 'power', 'along', 'axis', 'envelope'],
  DeformEnvelope: ['axis', 'from', 'to', 'shape', 'mask'],
} as const satisfies Record<string, readonly string[]>;

/**
 * The type every key of `MOTION_KEYS` holds, shape by shape — what
 * `refuseValuesOfTheWrongType` refuses a value against (issue #890), held to
 * the key table by `satisfies MotionTypeTable` and by the selftest, exactly as
 * `RIG_TYPES` is.
 *
 * ⚠️ The walk runs LAST in `parseMotionSpec`, after every field check above,
 * so a field this file already checks keeps its own sentence (a physics tuning
 * number, a key's `t`, an easing's handles) and the walk is what covers the
 * fields nothing here reads — an ik key's `mix`, a deform key's `offset`, an
 * event key's `float`, a derive's `degrees`.
 *
 * Where an unchecked type is refused: an `enum` row — the entry `MOTION_ENUMS`
 * has for it, below, which is a table a control reads rather than a list here;
 * `MotionKey.v`, a key's `curve`, a derive's `depth` and `mix.pairs` (`mixed`)
 * — the track compiler by property, the curve reader, the derive evaluator and
 * `parseMix`. A sequence key's `mode` is a closed set too, but its interface
 * declares it `string` and so does this row: `parseSequence` refuses a name
 * outside `SEQUENCE_MODES` before the walk runs, and a non-string with it.
 */
type MotionTypeTable = {
  readonly [S in keyof typeof MOTION_KEYS]: { readonly [K in (typeof MOTION_KEYS)[S][number]]: SpecValueType };
};

export const MOTION_TYPES = {
  MotionSpec: {
    spec: 'enum', archetype: 'string', cut: 'string', note: 'string', easings: 'map of number[]', groups: 'map of string[]',
    setup: 'map of object', physics: 'map of object', animations: 'map of object', mix: 'object',
  },
  MotionMix: { default: 'number', pairs: 'mixed' },
  MotionSetupSlot: { attachment: 'string | null', color: 'number[]' },
  MotionPhysics: {
    bone: 'string', x: 'number', y: 'number', rotate: 'number', scaleX: 'number', shearX: 'number', inertia: 'number',
    strength: 'number', damping: 'number', mass: 'number', wind: 'number', gravity: 'number', mix: 'number',
    fps: 'number', limit: 'number', note: 'string',
  },
  MotionAnimation: {
    duration: 'number', loop: 'boolean', note: 'string', tracks: 'object[]', ik: 'object[]', transform: 'object[]',
    deform: 'object[]', sequence: 'object[]', drawOrder: 'object[]', events: 'object[]',
  },
  MotionTrack: {
    slot: 'string', group: 'string', bone: 'string', physics: 'string', path: 'string', slider: 'string',
    property: 'enum', lag: 'number', stagger: 'number', keys: 'object[]',
  },
  MotionKey: { t: 'number', v: 'mixed', derive: 'object', ease: 'string', curve: 'mixed' },
  MotionIkTrack: { constraint: 'string', keys: 'object[]' },
  MotionIkKey: {
    t: 'number', mix: 'number', softness: 'number', bendPositive: 'boolean', compress: 'boolean', stretch: 'boolean',
    ease: 'string', curve: 'mixed',
  },
  MotionTransformTrack: { constraint: 'string', keys: 'object[]' },
  MotionTransformKey: {
    t: 'number', mixRotate: 'number', mixX: 'number', mixY: 'number', mixScaleX: 'number', mixScaleY: 'number',
    mixShearY: 'number', ease: 'string', curve: 'mixed',
  },
  MotionDeformTrack: { skin: 'string', slot: 'string', attachment: 'string', keys: 'object[]' },
  MotionDeformKey: {
    t: 'number', offset: 'number', fromVertex: 'number', vertices: 'number[] | null', transform: 'object', ease: 'string', curve: 'mixed',
  },
  MotionSequenceTrack: { skin: 'string', slot: 'string', attachment: 'string', keys: 'object[]' },
  MotionSequenceKey: { t: 'number', mode: 'string', index: 'number', delay: 'number' },
  MotionDrawOrderKey: { t: 'number', offsets: 'object[]' },
  MotionDrawOrderOffset: { slot: 'string', offset: 'number' },
  MotionEventKey: {
    t: 'number', name: 'string', int: 'number', float: 'number', string: 'string', volume: 'number', balance: 'number',
  },
  TrackDeriveTurn: { kind: 'enum', degrees: 'number', depth: 'mixed', carried: 'number', about: 'number', narrowing: 'boolean' },
  DeformTurn: { kind: 'enum', radius: 'number', depth: 'boolean', degrees: 'number', about: 'number', narrowing: 'boolean', envelope: 'object' },
  DeformAffine: { kind: 'enum', scale: 'number[]', about: 'number[]', envelope: 'object' },
  DeformWave: {
    kind: 'enum', amplitude: 'number', wavelength: 'number', phase: 'number', along: 'enum', axis: 'enum', envelope: 'object',
  },
  DeformBend: {
    kind: 'enum', amount: 'number', from: 'number', to: 'number', power: 'number', along: 'enum', axis: 'enum',
    envelope: 'object',
  },
  DeformEnvelope: { axis: 'number[]', from: 'number', to: 'number', shape: 'enum', mask: 'string' },
} as const satisfies MotionTypeTable;

/**
 * Who refuses each `enum` row of `MOTION_TYPES` outside its set (issue #900);
 * `SpecEnumTable` in [`keys.ts`](keys.ts) says what an entry means. Every one
 * is an owner: measured when this table was written, a planted `5` and `"foo"`
 * on each row was refused by name by the reader named here, listing the names
 * that exist, so none of them states a set. A deform transform's and a derive's
 * `kind` choose the row they are checked against, as a generator's does.
 */
export const MOTION_ENUMS = {
  MotionSpec: { spec: { owner: 'parseMotionSpecInto' } },
  MotionTrack: { property: { owner: 'compileRigSlotTrack' } },
  TrackDeriveTurn: { kind: { owner: 'evaluateTrackDerive' } },
  DeformTurn: { kind: { owner: 'evaluateDeformTransform' } },
  DeformAffine: { kind: { owner: 'evaluateDeformTransform' } },
  DeformWave: { kind: { owner: 'evaluateDeformTransform' }, along: { owner: 'evaluateDeformTransform' }, axis: { owner: 'evaluateDeformTransform' } },
  DeformBend: { kind: { owner: 'evaluateDeformTransform' }, along: { owner: 'evaluateDeformTransform' }, axis: { owner: 'evaluateDeformTransform' } },
  DeformEnvelope: { shape: { owner: 'evaluateDeformEnvelope' } },
} as const satisfies SpecEnumTable<typeof MOTION_TYPES>;

/**
 * The second refusal shape: **a key this format does not have**, from the one
 * implementation of it. `at` is the path the messages above already print, so a
 * reader meets `setup."lid_l"` whether the entry was the wrong type or carried
 * the wrong field.
 */
function known(visits: ShapeVisit[], node: unknown, shape: keyof typeof MOTION_KEYS, where: string, at: string): void {
  if (!isObj(node)) return;
  refuseUnknownKeys(node, MOTION_KEYS[shape], where, `\`${at}\``);
  // The root is named by its keys alone — `archetype`, not `this motion spec.archetype`.
  const prefix = shape === 'MotionSpec' ? '' : at;
  visits.push({
    node,
    shape,
    name: (tail) => `\`${prefix}${tail.map((step, i) => (typeof step === 'number' ? `[${step}]` : prefix === '' && i === 0 ? step : `.${step}`)).join('')}\``,
  });
}

/**
 * A named easing's handles: four finite numbers, and nothing else.
 *
 * ⭐ The most silent field in the format before this parse existed. `easings` is
 * read only through `bezierForChannel`, which destructures four values with no
 * guard at all — so `[0.42, 0, 0.58]` emitted `"curve": [0.42, 0, 0.58, null]`
 * into the artifact, and a `"x"` in one slot emitted a `NaN` the round trip
 * turns into `null` too. Neither is a curve, both loaded, and nothing said so.
 */
function parseEasings(raw: unknown, where: string): Record<string, unknown> {
  const easings = needObj(raw, where, 'easings', 'it is a table of named handles, `{ "<name>": [hx1, hy1, hx2, hy2] }` (write `{}` if this spec names none)');
  for (const [name, handles] of Object.entries(easings)) {
    const key = `easings."${name}"`;
    const hint =
      'a named easing is FOUR finite numbers — the graph-view handles [hx1, hy1, hx2, hy2]. ' +
      'Nothing downstream counts them, so a short or non-numeric array reaches the artifact as a curve with a `null` in it';
    const arr = needArray(handles, where, key, hint);
    if (arr.length !== 4) refuse(where, key, arr, hint);
    for (const [i, n] of arr.entries()) needFinite(n, where, `${key}[${i}]`, hint);
  }
  return easings;
}

/**
 * Parse and check a motion spec, then hand back a typed one.
 *
 * `where` is the file's own path and every message begins with it, for the reason
 * `parseRigSpec` does the same: a reader with two input files and one error has
 * otherwise no way to tell which of them is at fault (issue #227).
 */
export function parseMotionSpec(raw: unknown, where: string): MotionSpec {
  return parseMotionSpecInto(raw, where, []);
}

function parseMotionSpecInto(raw: unknown, where: string, visits: ShapeVisit[]): MotionSpec {
  if (!isObj(raw)) {
    throw new CompileError(`${where}: a motion spec must be a JSON object, and this file holds ${describe(raw)}`, 'CE_MOTION_SPEC_OBJECT');
  }
  const version = own(raw, 'spec');
  if (version !== MOTION_SPEC_VERSION) {
    throw new CompileError(`${where}: unknown motion spec version: ${String(version)}, expected "${MOTION_SPEC_VERSION}"`, 'CE_MOTION_SPEC_VERSION');
  }
  // Before the field checks, for the reason `parseRigSpec` puts its own first: a
  // key nothing reads is often the CAUSE of the field that is missing, and
  // `"animation"` for `"animations"` should be named as the typo it is rather
  // than as an absent table.
  known(visits, raw, 'MotionSpec', where, 'this motion spec');
  needString(own(raw, 'archetype'), where, 'archetype', "it names the rig this spec was authored against, and must equal that rig spec's own `name`");
  needString(own(raw, 'cut'), where, 'cut', 'it names the cut these keys were authored for');
  if ('note' in raw && !Object.hasOwn(raw, 'note')) refuse(where, 'note (inherited)', undefined, 'it is prose for a reader');
  optString(raw.note, where, 'note', 'it is prose for a reader');

  const easings = parseEasings(own(raw, 'easings'), where);
  // `groups` — the parser proves the TABLE is a table; `checkMotionGroups` owns
  // each entry's member list, because what it refuses (an empty group, a repeated
  // member) is about what a track naming it would compile, not about JSON shape.
  const groups = optionalTable(raw, 'groups', where, 'it is a table keyed by group name, `{ "<group>": ["<member>", …] }`');
  const reader: MotionReader = {
    where, easings, groups, globalPhysics: EVERY_GLOBAL_PHYSICS,
    known: (node, shape, at) => known(visits, node, shape, where, at),
  };
  parseSetup(raw, reader);
  parsePhysics(raw, reader);
  parseMix(raw, reader);

  const animations = needObj(own(raw, 'animations'), where, 'animations', 'it is a table keyed by animation name, `{ "<name>": { "duration": …, "tracks": [...] } }` (write `{}` for a static rig)');
  for (const [name, anim] of Object.entries(animations)) {
    if (name.length === 0) throw new CompileError(`${where}: an animation has an empty name`, 'CE_MOTION_ANIMATION_NAME_EMPTY');
    parseAnimation(anim, reader, name);
  }

  // After every field check above, so a field this file checks keeps its own
  // sentence, and before the finite walk, so a value that is not a number is
  // named as that rather than skipped (issue #890). What reaches this line is a
  // field nothing above reads. Measured before the walk, every one of 303
  // wrong-typed plants over 18 motion shapes was refused somewhere — but later,
  // by the timeline compiler, and 7 of those sentences named the wrong fault:
  // an event key's `"float": "1"` as *float 1 is not finite*, a `"volume": "1"`
  // as an event with no audio, a yaw transform's `"depth": "true"` as a radius
  // that is undefined.
  refuseValuesOfTheWrongType(visits, MOTION_TYPES, where);
  // Every `enum` row here names an owner, so this refuses nothing today; it is
  // called so that a row given a set is refused from the day it is given one.
  refuseValuesOutsideTheirSet(visits, MOTION_TYPES, MOTION_ENUMS, where);

  // Last, so every field check above keeps its own sentence for a number that
  // is not finite; what reaches this line is a finite double the float32 file
  // cannot carry — a key at 1e308 built green with a `null` in it before issue
  // #881 — and each number in a field no check above reads.
  refuseNumbersTheFileCannotCarry(raw, where, (path) => `\`${dottedPath(path)}\``);

  return raw as unknown as MotionSpec;
}

/** Named type used by consumer motion readers (issue #1668). */
export type { MotionSpec } from './types.ts';
