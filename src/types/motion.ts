import type { DeformTransform } from '../deformgen.ts';
import type { TrackDerive } from '../trackgen.ts';

// ---------------------------------------------------------------------------
// Motion spec  (spec: "rigc-motion/1")
// ---------------------------------------------------------------------------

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
 * One physics constraint.
 *
 * Structure, so it could argue for the manifest — but every field here is a
 * tuning number for motion over time, so the starting-parameter table goes into
 * the motion spec. It lives with the keys it competes against.
 *
 * ⚠️ The component fields (`x`/`y`/`rotate`/`scaleX`/`shearX`) all default to 0,
 * which means a constraint that names none of them parses cleanly and does
 * absolutely nothing. That is assertion A23.
 */
export interface MotionPhysics {
  bone: string;
  x?: number;
  y?: number;
  rotate?: number;
  scaleX?: number;
  shearX?: number;
  inertia?: number;
  strength?: number;
  damping?: number;
  mass?: number;
  wind?: number;
  gravity?: number;
  mix?: number;
  fps?: number;
  limit?: number;
  note?: string;
}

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

/**
 * One slot moved, at one draw-order key: `offset` positions later in the array.
 *
 * ⚠️ The offset is counted against the SETUP order, not against wherever the
 * slot ended up at the previous key — `readDrawOrder` rebuilds the whole
 * permutation from the setup array every time (SkeletonJson.ts:1336-1374). A key
 * is a complete statement of the change, not an edit to the one before it.
 */
export interface MotionDrawOrderOffset {
  slot: string;
  /** How many places later this slot is drawn. Negative moves it earlier. */
  offset: number;
}

/**
 * One key of the whole-animation draw-order timeline.
 *
 * A key with **no** `offsets` restores the setup draw order — that is the
 * parser's own encoding (`readDrawOrder` returns null, and the timeline sets the
 * setup array), and it is how an animation that has swapped two slots puts them
 * back.
 */
export interface MotionDrawOrderKey {
  /** Time in seconds. */
  t: number;
  offsets?: MotionDrawOrderOffset[];
}

/**
 * One firing of a declared event, at one time.
 *
 * ⚠️ Like `drawOrder` and unlike a `track`, this timeline names **no target**:
 * 4.3 writes it as `animations.<a>.events` beside `bones` and `slots`
 * (SPEC_COVERAGE part 1-8), and there is one per animation. The `name` picks
 * an entry out of the rig spec's `events` table; the optional payload fields
 * override that entry's defaults for this firing only.
 *
 * A key with no `int`/`float`/`string` inherits the event's setup payload
 * (`:1250-1252`) — which is what the editor writes, and why `{ "t": 0.5,
 * "name": "footstep" }` is the common shape.
 */
export interface MotionEventKey {
  /** Time in seconds. */
  t: number;
  /** An event the rig spec declares. A miss throws in the parser; rigc refuses it. */
  name: string;
  /** Payload overrides for this firing. Omit to inherit the event's defaults. */
  int?: number;
  float?: number;
  string?: string;
  /** Read only when the declared event carries an `audio` path — see `RigEvent`. */
  volume?: number;
  balance?: number;
}

/**
 * One key of an IK constraint's timeline (`animations.<a>.ik.<constraint>`).
 *
 * ⚠️ Every field is **optional and absolute**, and that pairing is the trap. The
 * parser reads each one with its own default per key
 * (`SkeletonJson.ts`: `mix` 1, `softness` 0, `bendPositive` true, `compress`
 * false, `stretch` false) — so a key that omits `softness` does not hold the
 * previous key's softness, it snaps to 0. rigc therefore refuses a track whose
 * keys do not all name the SAME set of fields: state the value on every key, or
 * on none of them.
 *
 * `mix` and `softness` are the timeline's two curve channels, in that order.
 * The three booleans are stepped by nature — nothing interpolates them.
 */
export interface MotionIkKey {
  /** Time in seconds. */
  t: number;
  /** 0..1: how much of the constrained rotation is applied. Parser default 1. */
  mix?: number;
  /** Distance from full reach at which the bones stop straightening. Default 0. */
  softness?: number;
  /** Two-bone IK bend direction. Default true. */
  bendPositive?: boolean;
  /** One-bone IK: scale the bone down to reach a close target. Default false. */
  compress?: boolean;
  /** Scale the bone up to reach a far target. Default false. */
  stretch?: boolean;
  /** Named easing from `easings`, or "stepped". Absent = linear. */
  ease?: string;
  /** The raw form: 4 absolute (time, value) numbers per channel — 8 here. */
  curve?: number[] | 'stepped';
}

/**
 * One IK constraint keyed over time.
 *
 * 4.3 writes this as `animations.<a>.ik.<constraint>` — **one unnamed timeline
 * per constraint**, so the constraint name is the only target there is and the
 * group carries no timeline name at all.
 */
export interface MotionIkTrack {
  /** An `ik` constraint the rig spec declares. */
  constraint: string;
  keys: MotionIkKey[];
}

/**
 * One key of a transform constraint's timeline
 * (`animations.<a>.transform.<constraint>`).
 *
 * Six mixes, six curve channels, in the order written here — which is the order
 * the parser reads them and therefore the order a curve array concatenates.
 * The same absent-means-default rule as `MotionIkKey` applies, with one extra
 * quirk: `mixY` defaults to **this key's own `mixX`**, not to 1.
 */
export interface MotionTransformKey {
  /** Time in seconds. */
  t: number;
  /** Parser default 1. */
  mixRotate?: number;
  /** Parser default 1. */
  mixX?: number;
  /** Parser default: the same key's `mixX`. */
  mixY?: number;
  /** Parser default 1. */
  mixScaleX?: number;
  /** Parser default 1. */
  mixScaleY?: number;
  /** Parser default 1. */
  mixShearY?: number;
  ease?: string;
  /** 4 absolute (time, value) numbers per channel — 24 here. */
  curve?: number[] | 'stepped';
}

/** One transform constraint keyed over time. Same shape rule as `MotionIkTrack`. */
export interface MotionTransformTrack {
  /** A `transform` constraint the rig spec declares. */
  constraint: string;
  keys: MotionTransformKey[];
}

/**
 * One key of a deform timeline
 * (`animations.<a>.attachments.<skin>.<slot>.<attachment>.deform`).
 *
 * 🚨 This is the only key in the format whose meaning depends on the object it
 * is attached to. The parser builds a zero-filled array as long as the
 * attachment's own deform array, copies this key's `vertices` into it starting at
 * `offset`, and leaves the rest alone — so a key is a **sparse edit of the setup
 * geometry**, and both the length of that array and the meaning of an index into
 * it come from the attachment (`SkeletonJson.ts`, the `deform` branch):
 *
 *   - **unweighted** attachment — the array is one `x, y` pair per VERTEX, and
 *     the parser adds the setup position back on load. The numbers here are
 *     therefore offsets from setup, in the slot bone's space.
 *   - **weighted** attachment — the array is one `x, y` pair per BONE INFLUENCE
 *     (`vertices.length / 3 * 2`), each in the bind space of that influence's
 *     bone. A vertex with three bones on it occupies three pairs.
 *
 * `offset` is an index into that array and works for both. `fromVertex` is
 * rigc's ergonomic form — a VERTEX index, which rigc translates — and it is
 * accepted only where the translation is honest: always on an unweighted
 * attachment, and on a weighted one only when every vertex the run covers has
 * exactly one bone influence. Anything else is refused by name rather than
 * emitted as a plausible-looking lie.
 */
export interface MotionDeformKey {
  /** Time in seconds. */
  t: number;
  /**
   * Where the run starts in the attachment's own deform array. Default 0.
   *
   * Any index the array holds, **odd ones included** (issue #576): the parser
   * copies at this index and does no pair arithmetic, so an odd start is what an
   * editor writes when it trims the leading numbers off a delta run.
   */
  offset?: number;
  /** The same start, given as a vertex index. Never together with `offset`. */
  fromVertex?: number;
  /**
   * The run: consecutive numbers written into the deform array from `offset` on,
   * `x, y` per array slot. Absent or `null` is the parser's own encoding for
   * "back to the setup pose" — the key with no edit.
   *
   * ⚠️ **An ODD count is legal and means something** (issue #576). Both readers
   * copy the run verbatim — `Utils.arrayCopy(vertices, 0, deform, offset,
   * vertices.length)` in `SkeletonJson`, a `for (let v = start; v < end; v++)`
   * fill in `SkeletonBinary` — so a run of three numbers moves one vertex in x
   * and y and the next in x alone, leaving that y at its setup value. Padding a
   * `0` to even it out is a different animation whenever that setup y is
   * non-zero, which is why the even-length rule that stood here could not be kept
   * as a convenience: it left one production export with no spelling in this
   * spec at all.
   */
  vertices?: number[] | null;
  /**
   * The run stated as a **model** instead, which the compiler evaluates over the
   * attachment's own setup geometry (`src/deformgen.ts`, issue #294).
   *
   * ⭐ The same move `generator` already made for geometry: a table of numbers is
   * the wrong way to say a deformation model. `gallery/portrait`'s held 12° yaw
   * is 160 hand-transcribed floats of one closed form, and none of them is a
   * judgement — so the spec states the model and the compiler states the
   * numbers.
   *
   * Never together with `vertices`, for the same reason `generator` and authored
   * geometry cannot sit on one attachment, and never with `offset` or
   * `fromVertex`: a transform covers **every** vertex, because a model applied
   * to part of an attachment leaves a step at the end of its run.
   */
  transform?: DeformTransform;
  ease?: string;
  /**
   * One channel, and it interpolates the deform FRACTION from 0 to 1 rather than
   * any value in `vertices` (`readCurve(..., 0, 1, 1)`). So a raw curve is 4
   * numbers whose value axis runs 0..1.
   */
  curve?: number[] | 'stepped';
}

/** One attachment's geometry keyed over time. */
export interface MotionDeformTrack {
  /** The skin the attachment lives in. Absent = `"default"`. */
  skin?: string;
  slot: string;
  /** The attachment's placeholder name inside that skin and slot. */
  attachment: string;
  keys: MotionDeformKey[];
}

/**
 * One key of a sequence timeline
 * (`animations.<a>.attachments.<skin>.<slot>.<attachment>.sequence`), which
 * picks the frame of an attachment's `sequence` block (see `RigSequence`).
 *
 * From the key's time on, the frame shown is `index` advanced by one every
 * `delay` seconds and folded back into the series by `mode` —
 * `SequenceTimeline.applyToSlot` (`Animation.js`):
 * `index + floor((time - keyTime) / delay + 0.00001)`, then per mode (`hold`
 * never advances; `once` stops on the last frame; `loop` wraps; `pingpong`
 * bounces; the three `Reverse` modes run from the last frame down). Before the
 * first key the frame is the attachment's `setup`.
 *
 * ⚠️ Three silences the compiler refuses, every one measured on spine-core
 * 4.3.13: a `mode` outside the seven loads as `hold`; a `delay` of 0 under an
 * advancing mode divides by zero and `Infinity | 0` is 0, so the frame never
 * moves; an `index` at or past the series' `count` is clamped to the last frame
 * and a fractional one is truncated (`1.5` showed frame 1).
 *
 * 🔑 Each field is optional in the FORMAT and none is invented here: `mode`
 * defaults to `"hold"` and `index` to 0 in the parser, and `delay` defaults to
 * the PREVIOUS key's delay (0 on the first) — so a key that omits it keeps its
 * neighbour's rate, and the compiler emits exactly the fields the spec states.
 */
export interface MotionSequenceKey {
  /** Time in seconds. */
  t: number;
  /** One of the seven `SEQUENCE_MODES`. Parser default `"hold"`. */
  mode?: string;
  /** The frame this key starts on, 0-based. Parser default 0. */
  index?: number;
  /** Seconds per frame. Parser default: the previous key's, 0 on the first. */
  delay?: number;
}

/** One attachment's frame keyed over time — the `deform` family's triple, a sequence's keys. */
export interface MotionSequenceTrack {
  /** The skin the attachment lives in. Absent = `"default"`. */
  skin?: string;
  slot: string;
  /** The attachment's placeholder name inside that skin and slot. */
  attachment: string;
  keys: MotionSequenceKey[];
}

export interface MotionAnimation {
  /** Declared, then verified against the compiled result (rule 4). */
  duration: number;
  /**
   * Player hint only; not expressible in skeleton JSON, and therefore optional.
   *
   * ⚠️ It was declared required until issue #307 put a parser in front of this
   * type and the corpus disagreed: 20 of the 37 motion specs in the repository
   * name no `loop` at all. Nothing in the emitted artifact depends on it, so a
   * required-field refusal here would have refused most of the benchmark corpus
   * over a field the compiler never reads.
   */
  loop?: boolean;
  note?: string;
  tracks: MotionTrack[];
  /**
   * IK constraint timelines, one entry per constraint.
   *
   * ⭐ Not a `track`, and the reason is the key rather than the target. A track's
   * key is one `v` — an array, a name, or nothing — and these three families each
   * carry a shape of their own: five named fields for IK, six for a transform
   * constraint, and for a deform a sparse run whose meaning depends on the
   * attachment. Folding them into `MotionKey` would make `v` mean four different
   * things depending on `property`, and the type would stop documenting any of
   * them. So they sit beside `tracks`, where 4.3 also writes them
   * (`animations.<a>.ik`, `.transform`, `.attachments`).
   */
  ik?: MotionIkTrack[];
  /** Transform constraint timelines, one entry per constraint. */
  transform?: MotionTransformTrack[];
  /** Deform timelines, one entry per skin/slot/attachment triple. */
  deform?: MotionDeformTrack[];
  /**
   * Sequence timelines, one entry per skin/slot/attachment triple — the other
   * of the two timelines an attachment carries, beside `deform` for the same
   * reason: a key of three named fields aimed at an attachment rather than at a
   * slot.
   */
  sequence?: MotionSequenceTrack[];
  /**
   * The draw-order timeline. **One per animation, and it names no target** —
   * which is why it is not a `track`: 4.3 writes it as `animations.<a>.drawOrder`
   * beside `bones` and `slots`, not inside either (SPEC_COVERAGE part 1-8).
   *
   * Draw order is the one thing about a slot that the slots array already
   * states (rule R4), so this timeline is the only way to say it changes over
   * time. First needed at ladder rung 5.
   */
  drawOrder?: MotionDrawOrderKey[];
  /**
   * The event timeline. One per animation, names no target, and for the same
   * reason `drawOrder` is not a `track`. First needed at the spineboy rung.
   */
  events?: MotionEventKey[];
}

/**
 * Setup pose per slot. Declared, never inferred — rule 5. It decides which of
 * the two overlay mechanisms a slot uses:
 *   - an attachment + alpha 0  => the lid tier, driven by rgba timelines;
 *   - attachment null          => the swap tier, driven by attachment timelines
 *                                 (null = the untouched base pixels show).
 */
export interface MotionSetupSlot {
  attachment?: string | null;
  /** [r, g, b, a] in 0..1. Omit for opaque white. */
  color?: [number, number, number, number];
}

export interface MotionSpec {
  spec: 'rigc-motion/1';
  /**
   * The rig this spec was authored against — it must equal the rig spec's
   * `name`, and a mismatch is a compile error rather than a silent pairing.
   *
   * It named a hard-coded table until 2026-08-22; now it names a file's own
   * name, and the file's path comes from the cuts table. The check is kept
   * because the keys in here are aimed at bones by NAME: pair the spec with
   * another rig whose names happen to overlap and every one of them lands on
   * something that means something else.
   */
  archetype: string;
  cut: string;
  note?: string;
  easings: Record<string, EasingHandles>;
  groups?: Record<string, string[]>;
  setup?: Record<string, MotionSetupSlot>;
  /** Physics constraints by name. Emitted into the 4.3 `constraints` array. */
  physics?: Record<string, MotionPhysics>;
  animations: Record<string, MotionAnimation>;
  /** Player-side AnimationStateData config; not emitted into skeleton JSON. */
  mix?: MotionMix;
}

/**
 * The player-side mix table — a default crossfade and the pairs that override
 * it. Never emitted, which is why nothing had ever looked at it before issue
 * #307's parse.
 *
 * ⭐ Named rather than inline so that `MOTION_KEYS` can pair a key set with it:
 * `CUR17` resolves each set against an interface of the same name, and an
 * anonymous shape is one the pairing cannot reach.
 */
export interface MotionMix {
  default: number;
  pairs?: Array<[string, string, number]>;
}
