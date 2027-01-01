import { CompileError } from '../../errors.ts';
import { BONE_INHERIT_KNOWN, resolveBoneInherit } from '../../rig.ts';
import { physicsRuleFor, type PhysicsPoseRule } from '../../timelines.ts';
import type { MotionTrack } from '../../types.ts';

/** Only declared names count as timeline properties, including in callers using `in`. */
function trackTable<T>(entries: Record<string, T>): Record<string, T> {
  Object.setPrototypeOf(entries, null);
  return entries;
}

/**
 * One timeline a `MotionValueTrack` can name: the JSON fields a key carries, the
 * per-key default the parser uses for each, and — where the runtime has one — the
 * bound each field is held to.
 *
 * ⚠️ `bounds` is parallel to `fields`, not keyed by name, because a shape's
 * channels are positional everywhere else in this file (a curve array indexes by
 * channel) and a second addressing scheme for one table is how the two go out of
 * step. `null` in a slot is "the runtime bounds this field nowhere", which is the
 * value for every field of every shape but four of `PHYSICS_TRACKS`'.
 *
 * This is the `compileValueTrack` equivalent of `ConstraintTimelineShape.range`,
 * and the reason it took a change rather than a table entry is that the
 * ik/transform pair never shared this type: they carry named fields per key and
 * go through `compileConstraintTrack`, where `range` already lived (issue #610).
 */
export interface ValueTrackShape {
  fields: string[];
  identity: number[];
  bounds?: Array<PhysicsPoseRule | null>;
  /**
   * A timeline whose key holds one NAMED value instead of numbers — the JSON
   * field it is written as, and the resolver that turns a spelling into the
   * name the file carries (or `undefined` for one the runtime cannot resolve).
   *
   * ⚠️ Such a timeline is stepped by the format rather than by choice: its
   * reader builds no curve at all, so an `ease` or a `curve` on its key would be
   * accepted by the parser and never read. `compileValueTrack` refuses both.
   * One entry has it — the bone's `inherit` (issue #733).
   */
  named?: { field: string; resolve: (value: unknown) => string | undefined; known: string };
}

/**
 * Bone timeline shapes: which JSON fields a key carries, and their defaults.
 *
 * The defaults matter more than they look: Spine omits a field that equals the
 * setup value, and `scale` defaults to 1 while `translate` defaults to 0. Emit
 * `x: 0` on a scale key and the bone collapses to nothing, silently.
 *
 * ⭐ **The table IS the dispatch**, the same way `SLOT_TRACKS` is: `resolveTargets`
 * asks `property in BONE_TRACKS` to decide the family, `compileValueTrack` writes
 * a key out of the shape it finds here, and the refusal for a property that is not
 * in it prints `Object.keys` of the same object — so the ten an author is handed
 * cannot disagree with the ten the emitter has, because there is only one list.
 *
 * 🚨 It printed nothing until issue #656. The dispatch was already this table, but
 * a bone track whose property missed it was refused as *"bone X cannot take slot
 * property Y"* — the wrong family for a spelling that usually belongs to none, and
 * the one target family whose refusal offered no way forward. That is also why the
 * selftest's spelling census had to STATE these ten (`PS143`, `PS144`): four
 * families printed their own vocabulary in their refusals and the bone family
 * printed nothing, so there was nothing to read it off.
 */
export const BONE_TRACKS: Record<string, ValueTrackShape> = trackTable<ValueTrackShape>({
  translate: { fields: ['x', 'y'], identity: [0, 0] },
  translatex: { fields: ['value'], identity: [0] },
  translatey: { fields: ['value'], identity: [0] },
  scale: { fields: ['x', 'y'], identity: [1, 1] },
  scalex: { fields: ['value'], identity: [1] },
  scaley: { fields: ['value'], identity: [1] },
  shear: { fields: ['x', 'y'], identity: [0, 0] },
  shearx: { fields: ['value'], identity: [0] },
  sheary: { fields: ['value'], identity: [0] },
  rotate: { fields: ['value'], identity: [0] },
  // The eleventh case of the runtime's bone switch, and the one that keys no
  // number: `InheritTimeline` sets `pose.inherit` at the key and
  // `updateWorldTransform` reads it that frame. Resolved by the SAME call the
  // setup field is (`resolveBoneInherit`), so the five a key may name are the
  // five a bone may rest in and a refusal prints the one list (issue #733).
  inherit: { fields: [], identity: [], named: { field: 'inherit', resolve: resolveBoneInherit, known: BONE_INHERIT_KNOWN } },
});

/**
 * Physics timelines — the eight `SkeletonJson`'s physics branch reads
 * (`SkeletonJson.js:1063-1094`), in the order it reads them. `mix` is the
 * constraint's authority; `reset` is an event with no value — one key at the
 * entry frame stops the constraint from flying in from whatever pose the
 * previous animation left — solved in DATA rather than in caller glue.
 *
 * 🚨 **`identity` here is the PER-KEY default, and for six of the eight it is
 * not the constraint's own default.** The parser sets `defaultValue = 0` at
 * `:1062` and only `mix` reassigns it (`:1090`), so an `inertia` key that omits
 * `value` reads **0** — not the 0.5 that `:306` gives a constraint that states
 * no `inertia`. Two different tables of defaults sit forty lines apart in one
 * file (`PHYSICS_PARAMS` in `src/keyorder.ts` holds the other one), and reading the setup
 * column into this one would emit a `damping` timeline whose omitted keys mean
 * 0.85 to the author and 0 to the runtime. Nothing here depends on the number,
 * because `compileValueTrack` writes every field explicitly — it is recorded
 * because a reader checking rigc against the parser will trip over it.
 *
 * ⚠️ `mass` is the one whose keyed value is not what the runtime stores:
 * `PhysicsConstraintMassTimeline.set` is `pose.massInverse = 1 / value`
 * (`Animation.js:2132-2145`, "The timeline values are not inverted"), so the
 * key states a mass and the pose holds its reciprocal. A `mass` key of 0 is an
 * infinite `massInverse`, and `bounds` below is what refuses it here.
 *
 * ⭐ **`bounds` is not a second opinion about the same numbers.** Each entry is
 * a `PHYSICS_POSE_RULES` row — the one table `A23` judges a setup pose with —
 * and the rule is applied to the POSE FIELD the key becomes rather than to the
 * key, so `mass` is judged as `1 / value` on both sides of the tool. Four of the
 * seven have a rule and three deliberately do not: the runtime bounds `inertia`,
 * `wind` and `gravity` nowhere, and inventing one would refuse correct data
 * (issue #610 — the corpus keys `wind` negative on all 48 of its wind keys).
 */
export const PHYSICS_TRACKS: Record<string, ValueTrackShape> = trackTable<ValueTrackShape>({
  inertia: { fields: ['value'], identity: [0], bounds: [physicsRuleFor('inertia') ?? null] },
  strength: { fields: ['value'], identity: [0], bounds: [physicsRuleFor('strength') ?? null] },
  damping: { fields: ['value'], identity: [0], bounds: [physicsRuleFor('damping') ?? null] },
  mass: { fields: ['value'], identity: [0], bounds: [physicsRuleFor('mass') ?? null] },
  wind: { fields: ['value'], identity: [0], bounds: [physicsRuleFor('wind') ?? null] },
  gravity: { fields: ['value'], identity: [0], bounds: [physicsRuleFor('gravity') ?? null] },
  mix: { fields: ['value'], identity: [1], bounds: [physicsRuleFor('mix') ?? null] },
  reset: { fields: [], identity: [] },
});

/**
 * Path constraint timelines (`animations.<a>.path.<constraint>.<timeline>`).
 *
 * ⭐ Same shape as the physics group — a constraint name, a timeline name under
 * it — which is why they share `compileValueTrack` and a `MotionTrack` rather
 * than getting the `ik`/`transform` treatment: those two are ONE unnamed
 * timeline per constraint and needed a key type of their own, and these are not.
 *
 * `mix` is the exception inside the group: one timeline, three values in a key,
 * three curve channels, in the order the parser reads them (`:1027-1029`). ⚠️ Its
 * `mixY` defaults to the same key's `mixX` in the file, so rigc writes all three
 * out — `compileValueTrack` never omits a field, which is what keeps "the author
 * wrote mixY" and "mixY happened to equal mixX" from emitting the same file.
 */
const PATH_TRACKS = trackTable<ValueTrackShape>({
  position: { fields: ['value'], identity: [0] },
  spacing: { fields: ['value'], identity: [0] },
  mix: { fields: ['mixRotate', 'mixX', 'mixY'], identity: [1, 1, 1] },
});

/**
 * Slider timelines (`animations.<a>.slider.<constraint>.<timeline>`).
 *
 * ⚠️ `time`'s per-key default is **1**, not 0 (`:1121` passes `defaultValue` 1
 * to `readTimeline1` for both timelines). Nothing here depends on that, because
 * `compileValueTrack` writes every field explicitly — it is recorded because it
 * is the one timeline in the format whose default is neither its own identity nor
 * a copy of a neighbour, and a reader checking rigc against the parser will trip
 * over it.
 */
const SLIDER_TRACKS = trackTable<ValueTrackShape>({
  time: { fields: ['value'], identity: [1] },
  mix: { fields: ['value'], identity: [1] },
});

/** The five slot colour timelines, which are every `SLOT_TRACKS` shape but `attachment`. */
export type SlotColourShape = 'rgba' | 'rgb' | 'alpha' | 'rgba2' | 'rgb2';

/**
 * Slot timelines (`animations.<a>.slots.<slot>.<timeline>`): the two
 * `compileTrack` writes, and which key shape each one is written with.
 *
 * ⭐ **The table IS the dispatch.** `compileTrack` reads the shape out of here
 * to pick its branch, and the refusal for a property that is not in it prints
 * `Object.keys` of the same object — so the list an author is given cannot
 * disagree with the list the emitter has, because there is only one.
 *
 * 🚨 It exists because the dispatch used to be one `if` on `attachment` and a
 * fall-through to rgba, which made **every** other property name a legal
 * spelling of an rgba timeline: `{"slot": "x", "property": "sequence", "v": [0,
 * 0, 0, 0]}` compiled and wrote `slots.x.sequence` with rgba-shaped keys. The
 * gate caught the file (`A00_ROUNDTRIP_PARSE: threw: Invalid timeline type for
 * a slot`, and `A05_CURVE_ARRAY_LENGTH`) and the one-channel spelling of the
 * same mistake was refused at compile as *"rgba value needs 4 channels, got
 * 1"* — a message about a key nobody wrote. It is the shape `A21`'s
 * `meshKinds[slot] || 'ring'` had (issue #44): a default that turns "nothing to
 * emit" into an emission of the wrong thing (issue #650).
 *
 * ⚠️ The KEY is the timeline name as the file carries it, and the VALUE names
 * the branch below that writes its keys — so an entry added here without a
 * branch to write it is an entry emitted in some other timeline's shape, which
 * is the defect this table closed rather than a new affordance.
 *
 * 🎨 `rgb`, `alpha` and `rgb2` joined in issue #730, which makes this the
 * format's whole slot switch (`SkeletonJson.readAnimation`'s six cases, in its
 * order). They are the SEPARABLE colour timelines — each poses a subset of the
 * slot's channels and leaves the rest where they were (`SLOT_COLOR_CHANNELS`)
 * — and they are not spellings of `rgba`. Folding an `rgb` and an `alpha` with
 * their own key times into one `rgba` would have to state each channel at the
 * other's key times, which is a value nobody keyed; and a lone `alpha` has no
 * `rgba` spelling at all, because an `rgba` key poses the light rgb too. So
 * each is emitted as itself, and two tracks of one slot that pose a shared
 * channel are refused rather than layered (see the claim check in `compile`).
 *
 * 🎨 `rgba2` joined in issue #690, and what it adds is the half of the two-colour
 * tint that moves: a slot's `dark` has been an emitted setup field all along
 * (`RigSlot.dark`, step 4 below), with no way to key it. 🚫 Both halves are still
 * refused by `A12_NO_DARK_COLOR`, and that is not a contradiction — A12 is filed
 * `renderer` in `ASSERTION_KIND`, so it states what ONE renderer ignores rather
 * than what is wrong. The `spine` profile `build` runs reports it `PROF` and
 * never applies it; `--profile rig-play` is where it fires. Emitting a
 * construct one consumer drops is exactly what a profile is for.
 */
export const SLOT_TRACKS: Record<string, 'attachment' | SlotColourShape> = trackTable<'attachment' | SlotColourShape>({
  attachment: 'attachment',
  rgba: 'rgba',
  rgb: 'rgb',
  alpha: 'alpha',
  rgba2: 'rgba2',
  rgb2: 'rgb2',
});

export function slotTrackShape(property: string, animName: string, target: string): 'attachment' | SlotColourShape {
  // Before any key is shaped, and before the empty-track refusal: a property
  // the emitter has no branch for is the fault, and a track that names one has
  // no shape to be missing keys from (issue #650).
  const shape = SLOT_TRACKS[property];
  if (shape === undefined) {
    throw new CompileError(
      `animation "${animName}" slot "${target}" has no timeline "${property}" ` +
        `(it has: ${Object.keys(SLOT_TRACKS).join(', ')})`, 'CE_COMPILE_SLOT_TRACK_PROPERTY_UNKNOWN',
    );
  }
  return shape;
}

/**
 * The three constraint families a `MotionTrack` can target, and the table of
 * timelines each one accepts.
 *
 * 🚨 The key here is the field a track names its target with, NOT the property.
 * All three families have a timeline called `mix`, so dispatching on `property`
 * — which is what this file did while `physics` was the only such family — would
 * send a path constraint's mix keys into the physics group, where the parser
 * would look for a physics constraint of that name and throw.
 */
export const CONSTRAINT_TRACK_FAMILIES = {
  physics: { tracks: PHYSICS_TRACKS, label: 'physics constraint' },
  path: { tracks: PATH_TRACKS, label: 'path constraint' },
  slider: { tracks: SLIDER_TRACKS, label: 'slider' },
} as const;

export type ConstraintTrackFamily = keyof typeof CONSTRAINT_TRACK_FAMILIES;

export const CONSTRAINT_TRACK_TARGETS = Object.keys(CONSTRAINT_TRACK_FAMILIES) as ConstraintTrackFamily[];

/**
 * Which family a track belongs to, from the target it names — or null for the
 * slot and bone tracks that name none.
 *
 * The `group` form is physics-only and stays that way: a group of physics
 * constraints is how the ring's four grips are tuned in one track, and no path
 * constraint or slider in this format is ever authored in bulk. A `group` track
 * whose property is one of theirs is refused below rather than silently read as
 * a slot track.
 */
export function constraintFamilyOf(track: MotionTrack): ConstraintTrackFamily | null {
  for (const family of CONSTRAINT_TRACK_TARGETS) {
    if (track[family] !== undefined) return family;
  }
  if (track.group !== undefined && track.property in PHYSICS_TRACKS) return 'physics';
  return null;
}

/**
 * One numeric channel of a constraint timeline: the JSON field, the value the
 * parser uses when a key omits it, and — for `mixY` alone — the field it takes
 * that default FROM.
 *
 * Channel order is load-bearing twice over. `readCurve` indexes a curve array by
 * channel (`curve[value << 2]`), so the order here is the order four-number
 * groups concatenate in; and the parser reads the fields in this order, so
 * emitting them in it keeps the file readable against an editor export.
 */
export interface ConstraintChannel {
  field: string;
  dflt: number;
  /** `mixY` defaults to the SAME key's `mixX`, not to 1 (`:988`). */
  inheritsFrom?: string;
}

/** A stepped-by-nature boolean on a constraint key. Never a curve channel. */
interface ConstraintFlag {
  field: string;
  dflt: boolean;
}

export interface ConstraintTimelineShape {
  channels: ConstraintChannel[];
  flags: ConstraintFlag[];
  /** Per-field bounds, where the runtime documents one. */
  range: Record<string, [number, number]>;
}

/**
 * The two constraint groups that are ONE unnamed timeline per constraint
 * (`animations.<a>.ik.<name>`, `animations.<a>.transform.<name>`).
 *
 * ⚠️ Every field is optional in the file and every one has a per-key default, so
 * omitting a field on one key of a track does not carry the previous key's value
 * forward — it snaps to the default. `compileConstraintTrack` refuses a track
 * whose keys disagree about which fields they name, because that is the shape
 * that loads clean and plays something nobody wrote.
 *
 * The bounds: `IkConstraintPose.mix` is documented as a percentage 0-1 and
 * `softness` as a distance, while every transform mix is documented **unbounded**
 * — so only the IK pair carries a range, and refusing a transform mix above 1
 * would refuse correct data (an over-mix is a real editor idiom).
 */
export const CONSTRAINT_TIMELINES: Record<'ik' | 'transform', ConstraintTimelineShape> = {
  ik: {
    channels: [
      { field: 'mix', dflt: 1 },
      { field: 'softness', dflt: 0 },
    ],
    flags: [
      { field: 'bendPositive', dflt: true },
      { field: 'compress', dflt: false },
      { field: 'stretch', dflt: false },
    ],
    range: { mix: [0, 1], softness: [0, Infinity] },
  },
  transform: {
    channels: [
      { field: 'mixRotate', dflt: 1 },
      { field: 'mixX', dflt: 1 },
      { field: 'mixY', dflt: 1, inheritsFrom: 'mixX' },
      { field: 'mixScaleX', dflt: 1 },
      { field: 'mixScaleY', dflt: 1 },
      { field: 'mixShearY', dflt: 1 },
    ],
    flags: [],
    range: {},
  },
};

/**
 * The five components a physics constraint drives. The parameters and their
 * parser defaults are `PHYSICS_PARAMS`, which moved to `src/emit_spine.ts` with
 * the omission it decides (issue #919) and to `src/keyorder.ts`, beside the
 * parser's other defaults, when the compiler stopped importing the emitter for
 * it (issue #1026).
 *
 * `PHYSICS_COMPONENTS` is exported for `ingest.ts`, which omits a constraint that
 * drives none of them (issue #731) and must read "drives" off the same five
 * names this module refuses an empty constraint with, not off a copy.
 */
export const PHYSICS_COMPONENTS = ['x', 'y', 'rotate', 'scaleX', 'shearX'] as const;
