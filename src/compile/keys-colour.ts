import { CompileError } from '../errors.ts';
import { f32, float32Below } from '../core/float32.ts';
import { type EasingHandles, type MotionTrack } from '../types.ts';
import { BONE_INHERIT_KNOWN, resolveBoneInherit } from '../rig.ts';
import { float32Step, physicsRuleFor, type PhysicsPoseRule, type SlotColorChannel } from '../timelines.ts';

// ---------------------------------------------------------------------------
// number formatting — deterministic, and free of "-0"
// ---------------------------------------------------------------------------

/**
 * A closed-form model's own resolution: 1e-6 in the model's unit. The rounder
 * the two evaluators are handed (`evaluateDeformTransform`,
 * `evaluateTrackDerive`), and nothing else.
 *
 * ⭐ **It is not the file's precision**, which is `f32` and only `f32`: this
 * ends in `f32`, so what a model evaluates to is a float's shortest name like
 * every other emitted number, and the audit a model prints is the file's number
 * to the digit. What the grid does is one step earlier.
 * The models are trigonometry — a sinusoid, a turn, `cos t − 1`, `sin t` — and
 * their identities are exact values float64 misses by ~1e-16: a wave sampled on
 * its zero crossings, a whole revolution (`sin 2π` is −2.4e−16), a pitch of 0.
 * The refusal issue #350 added, *a stated model that evaluates to an all-zero
 * run*, and the identity it is held apart from are both statements about that
 * zero, so the model needs a resolution at which a zero IS a zero.
 *
 * Measured, because the brief for #716 retired this with `r6` and it did not
 * survive contact: handed `f32` instead, the `gallery/nod` build emitted **90**
 * deform offsets like `-1.2246468e-15` on its ears where the model meant 0, and
 * `DT07`/`DT08` in `selftest.ts` went red — the zero-crossing wave and the
 * too-short bend were no longer refused, and `degrees: 360` no longer emitted
 * the identity. A float32 grid is relative and has no zero to land on; this
 * one is absolute, and 1e-6 of a pixel or a degree is below anything the art
 * or the pose can state.
 */
export function onModelGrid(n: number): number {
  return f32(Math.round(n * 1e6) / 1e6);
}

/**
 * One number of the header's setup-pose bounding box as `build` writes it
 * (issue #907): the double rigc's core computed — equal to spine-core's
 * `getBounds` at tolerance 0 (`tools/core_gate.ts`'s bounds rows) — on the
 * model's 1e-6 grid at float32 (`onModelGrid`).
 *
 * ⭐ **Why the grid and not the bare float32.** A box edge that sits at the
 * setup pose's origin lands on the residue of a cancellation: gallery/flex's
 * and gallery/ride's lower edge is 1.1368683772161603e-13 — one ulp of 720 —
 * in rigc's core and in `getBounds` alike. A float32 keeps that residue (it is
 * a float in its own right), so the written header followed the platform's
 * libm to the last bit: with every libm-backed `Math` function nudged one ulp,
 * the header of those two rows moved, and with it their documents'
 * `spine.sha256` (`TB02`, which the gallery bases on two machines stand on).
 * On the grid the residue is the 0 it is, and the box is otherwise the box to
 * within half a millionth of a unit — three orders below the 0.0071 by which
 * the editor's own header differs from `getBounds` on the twelve example
 * exports. Exported for the two readers that hold a header to `getBounds`:
 * `tools/core_gate.ts` and the corpus suite (`withRuntimeBox`).
 */
export function headerBoxNumber(n: number): number {
  return onModelGrid(n);
}

/**
 * A **key time**, on the same float32 grid — but never rounded UP.
 *
 * ## Why key times get their own quantiser
 *
 * Every other emitted number is a quantity, and for a quantity nearest is the
 * least wrong answer. A key time is not a quantity: it is a **position against a
 * sample grid a player will step**, and the two directions of a half-step error
 * are not equally wrong. Stored below its time, a key fires on the sample it was
 * written for, a float step early, and nothing can see it. Stored above, it
 * fires on the NEXT sample — a whole frame late — and on a stepped timeline that
 * is the wrong picture rather than a slightly wrong value.
 *
 * The arithmetic is not exotic, it is the common case: `2/12 s` and `5/30 s` are
 * both 0.16666666…, the nearest float to that is 0.1666666716337204, and that is
 * larger than either. On the old 1e-6 grid the same thing happened one digit
 * sooner — `r6` emitted 0.166667 — and the spineboy run's muzzle flare fired one
 * 12 fps frame late for exactly that, with no error and no warning, until the
 * run's own frame self-check caught it (issue #99). ⚠️ An attachment timeline is
 * inherently stepped, so it is where this surfaces first — but a rotate key
 * stored late is a frame late too; it just hides inside the interpolation.
 *
 * ## The two cases
 *
 * - **A time that already names a float** — `f32(n) === n`, the text of `n` is a
 *   float's shortest name — is emitted unchanged. That is every key time an
 *   editor export carries (`1.4333333`), so a rebuild writes back the bytes it
 *   read, and every round time an author types (`0.5`, `0.2`). ⚠️ Unchanged is
 *   not the same as stored below: `0.2` is stored at 0.20000000298023224, later
 *   than 0.2, exactly as it is when the editor writes it. That is the format's
 *   own spelling of a round time, and stepping it down would rewrite the
 *   editor's bytes to repair a difference no rigc-built sample grid has at that
 *   time (`S91` in `selftest.ts` is where the gate learned to pose such a key).
 * - **A time off that grid** — `2/12` computed in doubles, a lag or stagger
 *   added to a key — steps to the **largest float32 not above it**, and is
 *   emitted as that float's name. So the float the runtime stores is never
 *   later than the time the author meant. The text may read a hair above the
 *   double it came from (the shortest name of a float is anywhere in its
 *   interval); what is stored is the float, which is below.
 *
 * This is not a second rounding of an emitted number: a time is quantised here
 * once, and `f32` of the result returns it unchanged.
 *
 * ## What it means for Rule 4
 *
 * `checkKeyTime` compares the float a key is stored at, and its tolerance is
 * one float32 step at the duration — `float32Step`, the same function `A09`
 * adds when it re-checks the rule on an emitted file. The fixed 1e-6 epsilon
 * that stood here was a step of `r6`'s grid, and that grid is gone.
 */
export function keyTime(n: number): number {
  const named = f32(n);
  if (named === n) return named;
  let f = Math.fround(n);
  if (f > n) f = float32Below(f);
  return f32(f);
}

/**
 * Rule 4, per timeline: no key may land past the animation's declared duration.
 *
 * Rule 4 itself compares one number per animation — the largest key time across
 * every track — so a single track sitting on the declared duration answers for
 * all of them, and a key past the end on some *other* track is invisible to it.
 * That is exactly how rung 6 lost a one-frame attachment reveal.
 *
 * ⚠️ It compares the float a key is **stored** at, not the authored time and not
 * the emitted double: the stored float is the one a player samples. A key that
 * names a float can be stored up to half a step past its own double — `0.2` is
 * — so the tolerance is one float32 step at the duration (`float32Step`), which
 * is the most a correct key placed ON the duration can overshoot it by. Anything
 * further past was authored there: rung 6's 4 dp rounding put a key 3.3e-5 s
 * past a 68/12 s duration, about 70 steps of the float at 5.67 s.
 *
 * This is a refusal rather than an assertion because the key is the thing to
 * change and the motion spec is the file it lives in: the message has to name
 * the track and the key, and by gate time both are gone — the emitted skeleton
 * carries no declared duration at all, which is why Rule 4 exists.
 */
export function checkKeyTime(where: string, time: number, authored: number, duration: number): void {
  const past = Math.fround(time) - duration;
  if (past <= float32Step(duration)) return;
  const at = time === authored ? `${time}s` : `t=${authored}, ${time}s after lag/stagger`;
  throw new CompileError(
    `${where}: key at ${at} is ${f32(past)}s past the declared duration ${duration}s — nothing that plays this ` +
      `animation for the duration it declares ever reaches it. Move the key to ${duration}, or declare the ` +
      `duration you meant.`, 'CE_COMPILE_KEY_AFTER_DURATION',
  );
}

function channelHex(v: number): string {
  const clamped = Math.max(0, Math.min(1, v));
  return Math.round(clamped * 255)
    .toString(16)
    .padStart(2, '0');
}

export function rgbaHex(v: number[]): string {
  if (v.length !== 4) throw new CompileError(`rgba value needs 4 channels, got ${v.length}`, 'CE_COMPILE_RGBA_CHANNEL_COUNT');
  return v.map(channelHex).join('');
}

/**
 * A two-colour key's seven channels, as the pair of hex strings the format
 * carries: `light` is `rrggbbaa`, `dark` is `rrggbb`.
 *
 * ⚠️ **Seven and not eight**, and the asymmetry is the format's rather than a
 * simplification here. `RGBA2Timeline.setFrame(frame, time, r, g, b, a, r2, g2,
 * b2)` stores three dark channels and no fourth, and `SkeletonJson`'s `rgba2`
 * branch reads `Color.fromString(keyMap.dark)` into a colour whose alpha it then
 * never passes on. `Color.setFromString` does fill one — `a = hex.length !== 8 ?
 * 1 : …` — so a `dark` written with eight digits loads without complaint and the
 * eighth pair is dropped one line later. Emitting six is emitting what is read.
 *
 * The channel ORDER is the format's too, and it is what a curve array indexes
 * by: `readCurve(…, 0..3, light r/g/b/a)` then `readCurve(…, 4..6, dark r/g/b)`.
 */
function rgba2Hex(v: number[]): { light: string; dark: string } {
  if (v.length !== 7) throw new CompileError(`rgba2 value needs 7 channels, got ${v.length}`, 'CE_COMPILE_RGBA2_CHANNEL_COUNT');
  return { light: v.slice(0, 4).map(channelHex).join(''), dark: v.slice(4, 7).map(channelHex).join('') };
}

/** The five slot colour timelines, which are every `SLOT_TRACKS` shape but `attachment`. */
type SlotColourShape = 'rgba' | 'rgb' | 'alpha' | 'rgba2' | 'rgb2';

/**
 * How one colour key is written, per timeline: how many channels its `v`
 * carries, how the refusal spells that `v`, and the JSON fields the emitted key
 * states them as.
 *
 * ⭐ **Every row is the parser's own reading, and the `v` is always the
 * channels in the order `readCurve` indexes a curve array by** — which is what
 * keeps a key and its raw curve parallel on every shape:
 *
 * - `rgba` → `color: "rrggbbaa"`, four channels (`RGBATimeline`, `frames << 2`).
 * - `rgb` → `color: "rrggbb"`, three. `SkeletonJson`'s `rgb` branch reads the
 *   same `Color.fromString(keyMap.color)` and hands `setFrame` r, g and b alone,
 *   so an alpha pair written there would be read into a colour and dropped one
 *   line later — six digits is emitting what is read.
 * - `alpha` → `value: a`, one channel, read by `readTimeline1` with a per-key
 *   default of **0**. It is a number rather than hex because the format stores
 *   it as one, so it is not quantised onto a byte the way the four hex shapes
 *   are.
 * - `rgba2` → `light: "rrggbbaa"`, `dark: "rrggbb"`, seven (see `rgba2Hex`).
 * - `rgb2` → `light: "rrggbb"`, `dark: "rrggbb"`, six: `RGB2Timeline.setFrame`
 *   takes r g b and r2 g2 b2, and neither colour's alpha.
 *
 * The count is checked before anything is written, with one sentence for all
 * five (`rgba value needs 4 channels, got 3`), because `rgbaHex` and `rgba2Hex`
 * already said exactly that for their two and a family whose members refuse in
 * different words is a family an author has to learn twice.
 */
export const COLOUR_KEYS: Record<SlotColourShape, { channels: number; spelling: string; write: (v: number[]) => Record<string, string | number> }> = {
  rgba: { channels: 4, spelling: '[r,g,b,a]', write: (v) => ({ color: rgbaHex(v) }) },
  rgb: { channels: 3, spelling: '[r,g,b]', write: (v) => ({ color: v.map(channelHex).join('') }) },
  alpha: { channels: 1, spelling: '[a]', write: (v) => ({ value: f32(v[0]) }) },
  rgba2: { channels: 7, spelling: '[lr,lg,lb,la,dr,dg,db]', write: (v) => rgba2Hex(v) },
  rgb2: {
    channels: 6,
    spelling: '[lr,lg,lb,dr,dg,db]',
    write: (v) => ({ light: v.slice(0, 3).map(channelHex).join(''), dark: v.slice(3, 6).map(channelHex).join('') }),
  },
};

/** The colour of one key, as its timeline writes it — after the channel count the whole family refuses in one sentence. */
export function colourKey(shape: SlotColourShape, v: number[]): Record<string, string | number> {
  const { channels, write } = COLOUR_KEYS[shape];
  if (v.length !== channels) {
    throw new CompileError(`${shape} value needs ${channels} channel${channels === 1 ? '' : 's'}, got ${v.length}`, 'CE_COMPILE_COLOUR_CHANNEL_COUNT');
  }
  return write(v);
}

/** A slot colour channel as a sentence names it. */
export const CHANNEL_WORDS: Record<SlotColorChannel, string> = { rgb: 'light rgb', alpha: 'alpha', dark: 'dark colour' };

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
export const BONE_TRACKS: Record<string, ValueTrackShape> = {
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
};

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
export const PHYSICS_TRACKS: Record<string, ValueTrackShape> = {
  inertia: { fields: ['value'], identity: [0], bounds: [physicsRuleFor('inertia') ?? null] },
  strength: { fields: ['value'], identity: [0], bounds: [physicsRuleFor('strength') ?? null] },
  damping: { fields: ['value'], identity: [0], bounds: [physicsRuleFor('damping') ?? null] },
  mass: { fields: ['value'], identity: [0], bounds: [physicsRuleFor('mass') ?? null] },
  wind: { fields: ['value'], identity: [0], bounds: [physicsRuleFor('wind') ?? null] },
  gravity: { fields: ['value'], identity: [0], bounds: [physicsRuleFor('gravity') ?? null] },
  mix: { fields: ['value'], identity: [1], bounds: [physicsRuleFor('mix') ?? null] },
  reset: { fields: [], identity: [] },
};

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
const PATH_TRACKS: Record<string, ValueTrackShape> = {
  position: { fields: ['value'], identity: [0] },
  spacing: { fields: ['value'], identity: [0] },
  mix: { fields: ['mixRotate', 'mixX', 'mixY'], identity: [1, 1, 1] },
};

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
const SLIDER_TRACKS: Record<string, ValueTrackShape> = {
  time: { fields: ['value'], identity: [1] },
  mix: { fields: ['value'], identity: [1] },
};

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
export const SLOT_TRACKS: Record<string, 'attachment' | SlotColourShape> = {
  attachment: 'attachment',
  rgba: 'rgba',
  rgb: 'rgb',
  alpha: 'alpha',
  rgba2: 'rgba2',
  rgb2: 'rgb2',
};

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

// ---------------------------------------------------------------------------
// curves
// ---------------------------------------------------------------------------

/**
 * Graph-view handles -> ABSOLUTE (time, value) control points.
 *
 * `Animation.setBezier` samples the cubic in the (time, value) plane, so the
 * normalised handles an editor shows are NOT what the JSON holds. Writing the
 * handles straight into the file loads without error and produces a different
 * curve.
 *
 * Four numbers PER VALUE CHANNEL, concatenated in channel order. A short array
 * multiplies `undefined` and yields a NaN curve, silently (case 6g).
 */
export function bezierForChannel(
  handles: EasingHandles,
  t1: number,
  t2: number,
  v1: number,
  v2: number,
): [number, number, number, number] {
  const [hx1, hy1, hx2, hy2] = handles;
  return [
    f32(t1 + (t2 - t1) * hx1),
    f32(v1 + (v2 - v1) * hy1),
    f32(t1 + (t2 - t1) * hx2),
    f32(v1 + (v2 - v1) * hy2),
  ];
}

/**
 * True when a key's value channels, AS EMITTED, equal the next key's — a hold.
 *
 * The comparison is on the values the file will hold (`f32`, each number's
 * float32), not on the authored numbers: two values that land on the same float
 * are one value in the file, and the file is what the runtime interpolates and what the editor
 * compares. A multi-channel key holds only when EVERY channel does — a `translate`
 * whose x moves and whose y does not is a moving key.
 */
function isHold(from: number[], to: number[]): boolean {
  return from.length === to.length && from.every((v, c) => f32(v) === f32(to[c]));
}

/**
 * The curve a NAMED easing emits between a key and the next: the bezier its
 * handles describe, or `stepped` when the segment is a hold.
 *
 * A curve over a flat segment draws nothing — the cubic runs from a value to the
 * same value — so the two encodings are one animation, and the editor writes the
 * second: its export rewrites a bezier on a hold as `"curve": "stepped"` (issue
 * #369; 14 keys on the nod example alone, every rendered frame byte-identical
 * either way). Emitting what the editor writes keeps `diff`'s
 * `animations.curve_kinds` from reporting a difference where the animation has
 * none — the same "one meaning, one file" rule under which an authored
 * `offset: 0` on a deform key and an absent one emit the same bytes.
 *
 * ⚠️ Only a NAMED easing takes this path; `rawCurve` does not. A raw `curve` is
 * the escape hatch that states the file's own numbers verbatim, and the editor's
 * own exports DO carry beziers over holds (18 keys across the reference corpus —
 * spineboy-pro, sack-pro, squash-and-stretch), so a transcription has to be able
 * to write one back. Rewriting those would make rigc unable to state what the
 * format holds, which is the blocker `rawCurve` exists to remove. An easing names
 * a SHAPE, and on a hold the editor's encoding of that shape is `stepped`.
 *
 * `hold` is a parameter because "as emitted" is not always `f32` of a number: an
 * rgba key emits a hex string and a deform key emits a run, and each site says
 * what its file value is.
 */
export function easingCurve(
  handles: EasingHandles,
  t1: number,
  t2: number,
  from: number[],
  to: number[],
  hold: boolean = isHold(from, to),
): number[] | 'stepped' {
  if (hold) return 'stepped';
  const curve: number[] = [];
  for (let c = 0; c < from.length; c++) curve.push(...bezierForChannel(handles, t1, t2, from[c], to[c]));
  return curve;
}
