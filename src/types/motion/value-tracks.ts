import type { TrackDerive } from '../../trackgen.ts';

/** Graph-view style normalised handles [hx1, hy1, hx2, hy2]. */
export type EasingHandles = [number, number, number, number];

/**
 * One value per group member, keyed by member name — the map form of `MotionKey.v`.
 *
 * Each entry is exactly what `v` would be for that one member: `[x, y]` on a
 * paired property, `[value]` on a single-axis one, `[r, g, b, a]` on `rgba`, an
 * attachment name on `attachment`. The times, the easings and the key count stay
 * shared, because those being shared is what makes a group a group.
 */
export type MotionMemberValues = Record<string, number[] | string | null>;

export interface MotionKey {
  /** Time in seconds. */
  t: number;
  /**
   * Value. Meaning depends on the track property:
   *   rgba       -> [r, g, b, a] in 0..1
   *   attachment -> attachment name, or null for "show nothing"
   *   translate  -> [x, y] in pixels, relative to the bone's setup position
   *   scale      -> [x, y] as multipliers (1 = setup)
   *   rotate     -> [degrees]
   *   inherit    -> a mode name (`normal`, `onlyTranslation`,
   *                 `noRotationOrReflection`, `noScale`, `noScaleOrReflection`);
   *                 stepped by the format, so no `ease` and no `curve`
   *   mix        -> [0..1] physics authority
   *   inertia / strength / damping / mass / wind / gravity
   *              -> [value]; the physics constraint's own setting, over time
   *   reset      -> null; the key is the event
   *
   * ⭐ On a track that names a `group`, this may instead be a **map keyed by
   * member name** (`MotionMemberValues`) — the six numbers of a head turn side
   * by side rather than six tracks apart, which is the only arrangement in which
   * a reader notices that one of them has the wrong sign (issue #295). A
   * non-map `v` keeps meaning exactly what it means today: every member gets it.
   *
   * ⚠️ Absent only when the key states a `derive` instead. Every other timeline
   * still refuses a key with no value, by name.
   */
  v?: number[] | string | null | MotionMemberValues;
  /**
   * The model form of `v`: a named kind whose per-member values the compiler
   * evaluates from stated parameters (`src/trackgen.ts`, AUTHORING §4.5.1).
   *
   * ⭐ A `v` map states six numbers; this states the one line of arithmetic that
   * produced them plus the six **depths** that are the actual decisions. A key
   * carries one or the other and never both — two answers to one question, the
   * same refusal a `deform` key's `transform` has against a `vertices` run.
   */
  derive?: TrackDerive;
  /** Named easing from `easings`, or "stepped". Absent = linear. */
  ease?: string;
  /**
   * Escape hatch: this key's bezier written out, as ABSOLUTE (time, value)
   * control points — four numbers per value channel, in field order, which is
   * exactly what the emitted JSON holds.
   *
   * ⭐ `ease` stays the recommended path and a key may carry one or the other,
   * never both. A named easing says "this shape, wherever it is used", which is
   * what makes a motion spec readable as intent; this says "these numbers", which
   * is what a transcription of an editor export needs, because an export has a
   * different shape per key per channel.
   *
   * ⚠️ Not the normalised graph-view handles `easings` takes. Those go through
   * `bezierForChannel`; writing them here loads clean and plays a different
   * curve.
   */
  curve?: number[] | 'stepped';
}

/**
 * Bone timelines the compiler emits. Channel counts live in the validator.
 *
 * The single-axis forms are not sugar for the paired ones: Spine keys them as
 * separate timelines, and an export that used `translatex` alone is not
 * reproduced by a `translate` whose y channel happens to be flat — the key
 * counts differ, and so does what a runtime blends against.
 */
export type BoneProperty =
  | 'translate'
  | 'translatex'
  | 'translatey'
  | 'scale'
  | 'scalex'
  | 'scaley'
  | 'shear'
  | 'shearx'
  | 'sheary'
  | 'rotate'
  | 'inherit';

/**
 * Physics timelines the compiler emits — all eight `SkeletonJson`'s physics
 * branch reads, in the order it reads them (`SkeletonJson.js:1063-1094`).
 *
 * Six of them are one number that overrides the constraint's own setting for
 * the length of an animation: `[inertia]`, `[strength]`, `[damping]`, `[mass]`,
 * `[wind]`, `[gravity]`. `mix` is the constraint's authority and `reset`
 * carries no value at all.
 *
 * ⚠️ A key that omits its value reads **0** on all six, and 1 on `mix` — the
 * per-key default, which is NOT the constraint default (`inertia` 0.5,
 * `strength` 100, `damping` 0.85, `mass` 1). rigc never omits a channel, so the
 * distinction only bites a reader comparing an emitted file with an editor
 * export; `PHYSICS_TRACKS` in `compile.ts` carries the argument.
 *
 * 🔒 **Four of them have a compile-time range** (issue #610): `mass` must be
 * `> 0`, `damping` inside the half-open `[0, 1)` (issue #1422; closed from #794),
 * and `mix` and `strength` `0` or more. The bounds are `PHYSICS_POSE_RULES` in `src/timelines.ts`, and each row's
 * `basis` says, per way out, whose they are (issue #798). Two are the
 * runtime's arithmetic: a `mass` of 0 is an infinite `massInverse` and NaN from
 * the first step, and a `damping` below 0 is a negative base under a fractional
 * exponent at any `fps` where `60 / fps` is not whole. The other seven are rigc's
 * call — the rig runs, finitely, and runs wrongly: `mass` below 0 and
 * `strength` below 0 run away, `damping` above 1 diverges until it overflows,
 * `damping` at 1 never decays and resonates on a chain,
 * `mix` below 0 is the jiggle inverted, and a setup `mix` or `strength` of 0 is
 * a constraint muted or pulled back by nothing. `inertia`, `wind`, `gravity`
 * and the top of `mix` are bounded nowhere, because the runtime documents
 * nothing for the first three and documents `mix` as "a percentage (0+)" —
 * which is also the text the bottom of `mix` rests on. The same four rows are what
 * `A23_PHYSICS_CONSTRAINT_EFFECTIVE` judges a setup pose and a foreign file's
 * timeline keys with, which is why they are not stated here as numbers.
 *
 * ⚠️ **Two of the four are wider on a KEY than at rest**, and `A23` holds a
 * constraint's own tuning to the narrower one: a setup `mix` or `strength` of 0
 * is a constraint that does nothing, while a key of 0 is an animation muting or
 * releasing it for a span and the next key restores it (issues #610, #727).
 */
export type PhysicsProperty =
  | 'inertia'
  | 'strength'
  | 'damping'
  | 'mass'
  | 'wind'
  | 'gravity'
  | 'mix'
  | 'reset';

/**
 * Path constraint timelines. `mix` is three values in one key —
 * `[mixRotate, mixX, mixY]` — because the format writes them as one timeline
 * with three curve channels (`SkeletonJson.ts:1025-1056`).
 */
export type PathProperty = 'position' | 'spacing' | 'mix';

/** Slider timelines. `time` is the animation time the slider applies. */
export type SliderProperty = 'time' | 'mix';

/**
 * One target, one property, a list of keys.
 *
 * ⭐ **The target field picks the family, not the property.** Three constraint
 * families spell a timeline `group.<constraint>.<timeline>` and all three of them
 * have a timeline called `mix`, so `property` alone cannot say which one a track
 * means — `physics`, `path` and `slider` each name their own constraint, and a
 * track that names none of them is a slot or bone track as before.
 */
export interface MotionTrack {
  /** Target one slot... */
  slot?: string;
  /** ...or a named group of slots. */
  group?: string;
  /** ...or one bone, for the mesh tier: the control bone carries every key. */
  bone?: string;
  /** ...or one physics constraint, by name. */
  physics?: string;
  /** ...or one path constraint, by name. */
  path?: string;
  /** ...or one slider, by name. */
  slider?: string;
  property: 'rgba' | 'rgb' | 'alpha' | 'rgba2' | 'rgb2' | 'attachment' | BoneProperty | PhysicsProperty | PathProperty | SliderProperty;
  /** Seconds added to every key time of this track. */
  lag?: number;
  /** Extra per-member delay inside a group, in member order. */
  stagger?: number;
  keys: MotionKey[];
}

/**
 * A track after its per-member values have been resolved **for one target**.
 *
 * ⭐ The type exists to make the resolution order an invariant rather than a
 * convention: a `v` that is a map and a `v` that is a value mean different
 * things, so nothing downstream of `resolveMemberTrack` is allowed to see the
 * first. By the time a key reaches `compileValueTrack`, `v` means one thing —
 * which is the same guarantee `evaluateDeformTransform`'s `setup` array carries,
 * stated in the type system instead of in a comment.
 */
export interface MotionValueKey extends Omit<MotionKey, 'v' | 'derive'> {
  v?: number[] | string | null;
}

export interface MotionValueTrack extends Omit<MotionTrack, 'keys'> {
  keys: MotionValueKey[];
}
