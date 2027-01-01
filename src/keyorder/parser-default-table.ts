// ---------------------------------------------------------------------------
// The keys the 4.3 parser reads back the same way without them (#716 tranche 3)
// ---------------------------------------------------------------------------
//
// The editor writes a key only when its value is not the one `SkeletonJson`
// reads in its absence, and rigc wrote every key it was given. Measured at
// `d48c505` over the twelve editor exports under `examples/`: **2,338** keys of
// the rebuilds stated a value the export leaves to the parser — `time: 0` on a
// first key, a rotate key's `value: 0`, a scale key's `x: 1`, an ik key's
// `mix: 1` — and **87** attachment keys wrote `"name": null`. Each one loads
// the same `SkeletonData` with the key and without it, which is why no parse
// and no gate could see any of them.
//
// ## Why this is a table and not a parse
//
// The parser is the only authority on what a default is, and this table is
// not a second one: it is a table of the parser's readings that the selftest
// holds to the parser row by row (`S103` on the in-tree builds, `IG82` on the corpus) by loading an
// object of each kind with the key at the row's value and without it, and
// comparing everything `SkeletonData` holds — and then one float32 step off,
// which must differ. It cannot BE a parse: `compile.ts` must not link the
// runtime (`CLAUDE.md` *Conventions*, held by `CUR07`), and an emitter that
// asked the parser what to write would be the gate answering its own question.
//
// ## What a row holds
//
// - a **constant**: the value `getValue(map, key, default)` falls back to. A
//   colour row is `ffffffff` because the parser leaves the colour white when
//   the key is absent; a mode is spelled the way rigc spells it (`normal`,
//   `percent`), which `Utils.enumValue` reads alike with either first letter.
// - `{ field, only }`: another field of the same object, as the parser reads it
//   — a transform key's `mixY` falls back to its own `mixX`, which falls back to
//   1 — and, with `only`, the one value at which the key is left out. `only` is
//   the editor's, measured: `sack-pro` writes `mixX: 0, mixY: 0` on six
//   transform keys where the parser would read an absent `mixY` as that same
//   `0`, and omits both where both are `1`. So `mixY` is left out only where it
//   is `1` AND `mixX` reads `1` — the two rules' intersection, which is always
//   a key the parser reads back the same and never one the editor writes.
// - `{ previous, first }`: the same field of the timeline's previous key, and
//   `first` on key 0 — a sequence key's `delay` is the parser's `lastDelay`.
//
// ⚠️ **A kind with no row keeps every key, and so does a key its row does not
// list.** A row is here only when an object of its kind is in a build the
// selftest loads, because a row nothing loads is a claim about the parser
// nobody has checked, and a wrong one changes a loaded value in silence — where
// a missing one costs a key the parser reads the same either way. `S101` is what
// finds a missing one: it deletes every key of every in-tree build in turn and
// names each the parser reads back unchanged.
//
// ⚠️ **Not rows, on purpose:** a transform CONSTRAINT's `mixY` and
// `mixScaleY`. Their fallback is `setup.mixX` / `setup.mixScaleX`, and the
// parser reads those only for a property the constraint drives — so on a
// constraint that drives `y` and not `x` the fallback is the pose's own initial
// `0` (`TransformConstraintPose.js:34`), not `mixX`'s `1`. A `{ field }` row
// there was measured wrong on the corpus: it dropped `8-follow-through-pro-
// ball`'s `mixY: 1` on two constraints that drive `y` alone, they loaded at
// `mixY: 0`, and `A48` refused the build. A transform KEY reads every mix
// unconditionally, so its `mixY` row stands. Also not rows: the header's `x`, `y` and `fps`
// (`SkeletonJson.js:70` assigns them raw, so an absent origin loads as
// `undefined` rather than `0` — there is no parser default for it to equal);
// a region's `path` and an attachment's `name` (their fallbacks are the
// attachment's own name and placeholder, which rigc writes only where they
// differ); an event key's payload (its fallback is its event definition's, a
// value held in another object). And two fallbacks the parser does have but
// nothing here can load: a slider's `time`, read only on a slider with no
// `bone` (no build or export carries one), and a sequence's `digits: 0`, which
// no atlas a build resolves against can be read with — the frame names change
// with it and the parse throws either way. Both are written as stated.
//
// 🔒 Pure, and a function of each object's keys and values alone, so
// `A18_DETERMINISTIC_EMIT` still compares two identical texts.

/** A field's value where it is absent, as the 4.3 parser reads it. */
export type ParserDefault =
  | number
  | boolean
  | string
  | null
  | { readonly field: string; readonly only?: number }
  | { readonly previous: string; readonly first: number };

/** One row per kind of object: each field whose absence the parser reads as a value, and that value. */
export type ParserDefaultTable = Readonly<Record<string, Readonly<Record<string, ParserDefault>>>>;

const TIME_ONLY: Readonly<Record<string, ParserDefault>> = { time: 0 };
const VALUE_AT_ZERO: Readonly<Record<string, ParserDefault>> = { time: 0, value: 0 };
const VALUE_AT_ONE: Readonly<Record<string, ParserDefault>> = { time: 0, value: 1 };

/**
 * The 4.3 parser's defaults, per kind of object — see the header above. Each
 * is a `getValue` fallback of `SkeletonJson.js` in the linked `spine-core`, and
 * the selftest loads every one of them rather than believing this list.
 */
export const PARSER_DEFAULTS: ParserDefaultTable = {
  header: { referenceScale: 100 },
  bone: {
    length: 0,
    rotation: 0,
    x: 0,
    y: 0,
    scaleX: 1,
    scaleY: 1,
    shearX: 0,
    shearY: 0,
    inherit: 'normal',
    skin: false,
    iconSize: 1,
    iconRotation: 0,
  },
  slot: { color: 'ffffffff', attachment: null, blend: 'normal', visible: true },
  'ik constraint': { skin: false, mix: 1, softness: 0, bendPositive: true, compress: false, stretch: false },
  'transform constraint': {
    skin: false,
    localSource: false,
    localTarget: false,
    additive: false,
    clamp: false,
    rotation: 0,
    x: 0,
    y: 0,
    scaleX: 0,
    scaleY: 0,
    shearY: 0,
    mixRotate: 1,
    mixX: 1,
    mixScaleX: 1,
    mixShearY: 1,
  },
  'path constraint': {
    skin: false,
    positionMode: 'percent',
    spacingMode: 'length',
    rotateMode: 'tangent',
    rotation: 0,
    position: 0,
    spacing: 0,
    mixRotate: 1,
    mixX: 1,
    mixY: { field: 'mixX', only: 1 },
  },
  'physics constraint': {
    skin: false,
    x: 0,
    y: 0,
    rotate: 0,
    scaleX: 0,
    shearX: 0,
    limit: 5000,
    fps: 60,
    inertia: 0.5,
    strength: 100,
    damping: 0.85,
    mass: 1,
    wind: 0,
    gravity: 0,
    mix: 1,
    inertiaGlobal: false,
    strengthGlobal: false,
    dampingGlobal: false,
    massGlobal: false,
    windGlobal: false,
    gravityGlobal: false,
    mixGlobal: false,
  },
  'slider constraint': { skin: false, additive: false, loop: false, mix: 1, from: 0, to: 0, scale: 1, max: 0, local: false },
  'region attachment': { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, color: 'ffffffff' },
  'mesh attachment': { color: 'ffffffff', hull: 0, width: 0, height: 0 },
  'path attachment': { closed: false, constantSpeed: true },
  'clipping attachment': { convex: false, inverse: false },
  sequence: { start: 1, setup: 0 },
  event: { int: 0, float: 0, string: '', audio: null },
  'bone rotate key': VALUE_AT_ZERO,
  'bone translate key': { time: 0, x: 0, y: 0 },
  'bone translatex key': VALUE_AT_ZERO,
  'bone translatey key': VALUE_AT_ZERO,
  'bone scale key': { time: 0, x: 1, y: 1 },
  'bone scalex key': VALUE_AT_ONE,
  'bone scaley key': VALUE_AT_ONE,
  'bone shear key': { time: 0, x: 0, y: 0 },
  'slot attachment key': { time: 0, name: null },
  'slot rgba key': TIME_ONLY,
  'ik key': { time: 0, mix: 1, softness: 0, bendPositive: true, compress: false, stretch: false },
  'transform key': { time: 0, mixRotate: 1, mixX: 1, mixY: { field: 'mixX', only: 1 }, mixScaleX: 1, mixScaleY: 1, mixShearY: 1 },
  'path position key': VALUE_AT_ZERO,
  'physics damping key': VALUE_AT_ZERO,
  'physics inertia key': VALUE_AT_ZERO,
  'physics mass key': VALUE_AT_ZERO,
  'physics strength key': VALUE_AT_ZERO,
  'physics wind key': VALUE_AT_ZERO,
  'physics mix key': VALUE_AT_ONE,
  'attachment deform key': { time: 0, offset: 0 },
  'attachment sequence key': { time: 0, index: 0, mode: 'hold', delay: { previous: 'delay', first: 0 } },
  'drawOrder key': TIME_ONLY,
  'event key': TIME_ONLY,
};

/**
 * The `referenceScale` a header stating none is read as: the parser's
 * `getValue(skeletonMap, "referenceScale", 100)`, taken from
 * `PARSER_DEFAULTS.header` (which the selftest loads rather than believes) so
 * the model and the omission pass cannot name two different numbers.
 * `compile.ts` gives the model this value when the rig spec states none.
 *
 * Here rather than in `src/emit_spine.ts`, which defined it until issue
 * #1026: the compiler reads it to fill the model, and the entry that compiles
 * a model without calling the Spine emitter (`compileModel`) reads nothing
 * from the emitter's module. `src/emit_spine.ts` re-exports it.
 */
export const UNSTATED_REFERENCE_SCALE: number = ((): number => {
  const v = PARSER_DEFAULTS.header?.referenceScale;
  if (typeof v !== 'number') throw new Error(`internal: PARSER_DEFAULTS.header.referenceScale is ${JSON.stringify(v)}, not a number`);
  return v;
})();

/**
 * A physics constraint's parameters and their parser defaults
 * (`SkeletonJson.js:295-319`), in the order the motion spec's physics table
 * writes them. The same values are `PARSER_DEFAULTS['physics constraint']`'s;
 * this list is also an ORDER, which that row is not: `compile.ts` reads it for
 * the names the table copies, and `src/emit_spine.ts` for the order the table's
 * constraint is written in and the defaults it leaves out. Here, beside the
 * parser's other defaults, since issue #1026 — for the reason
 * `UNSTATED_REFERENCE_SCALE` gives.
 */
export const PHYSICS_PARAMS: ReadonlyArray<readonly [string, number]> = [
  ['inertia', 0.5],
  ['strength', 100],
  ['damping', 0.85],
  ['mass', 1],
  ['wind', 0],
  ['gravity', 0],
  ['mix', 1],
  ['fps', 60],
  ['limit', 5000],
];
