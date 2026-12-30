import { CompileError, NotImplementedError } from '../errors.ts';
import { f32 } from '../core/float32.ts';
import {
  RIG_FROM_PROPERTIES,
  RIG_PATH_POSITION_MODES,
  RIG_PATH_ROTATE_MODES,
  RIG_PATH_SPACING_MODES,
  RIG_SCALE_Y_MODES,
} from '../rig.ts';
import { type ModelConstraint, type ModelConstraintKind } from '../model.ts';
import type { createEditorOrders } from './editor-order.ts';

/** The rig-constraint shape as this file consumes it: a name, a type, and fields. */
export type RigConstraintInput = { name: string; type: string } & Record<string, unknown>;

/** The six property names a transform constraint may map between (`:241`, `:521`). */
const TRANSFORM_PROPERTIES = ['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearY'];

/**
 * How far past a boundary an end of a `rotate` slider's driving range may sit
 * before the refusal below fires, in degrees.
 *
 * ⭐ **Outward at both ends**, which is the whole reason it is named: 0° and 360°
 * are the two values an author of a face axis or a full-circle dial actually aims
 * at, and `from − to / scale` is three authored numbers and a division, so an
 * intended 0° can arrive as `-1e-13` and an intended 360° as `360.0000000001`.
 * The slack exists so arithmetic noise around either aim is not a refusal.
 *
 * Nothing is tuned. The failure it separates from is gross: a wrapped reading
 * moves the applied time by `360 · scale`.
 */
const SLIDER_WRAP_SLACK = 1e-6;

/** What a constraint's names resolve against. */
export interface ConstraintContext {
  sliderAnimationTheEditorRepoints: ReturnType<typeof createEditorOrders>['sliderAnimationTheEditorRepoints'];
  boneNames: Set<string>;
  slotNames: Set<string>;
  /** slot -> the skins whose table gives that slot a path attachment. */
  pathSlots: Map<string, string[]>;
  /** Animations the motion spec declares — a slider names one of them. */
  animationNames: Set<string>;
  /**
   * The duration each of those declares, which is what turns a slider's
   * `from`/`to`/`scale` into the range of driving values that can reach a frame.
   * Only the slider's 360° refusal reads it.
   */
  animationDurations: Map<string, number>;
}

/**
 * 4.3 puts every constraint in one array and branches on `type`. An entry whose
 * type matches no case is dropped with no error and no `default:` branch, so an
 * unimplemented type is refused here by name rather than emitted and lost.
 */
export function buildRigConstraint(spec: RigConstraintInput, ctx: ConstraintContext): ModelConstraint {
  const where = `rig constraint "${spec.name}"`;
  const boneNames = ctx.boneNames;
  const needBone = (name: unknown, field: string): string => {
    if (typeof name !== 'string' || !boneNames.has(name)) {
      throw new CompileError(`${where}: ${field} names ${JSON.stringify(name)}, which the rig does not declare as a bone`, 'CE_COMPILE_CONSTRAINT_BONE_UNKNOWN');
    }
    return name;
  };
  /**
   * One of the enum names the parser's `Utils.enumValue` can resolve.
   *
   * The rule is exactly `enumValue`'s own: only the first letter's case is free,
   * because that is the single character it normalises. Anything else resolves to
   * `undefined` and is assigned without a word, and the constraint then runs a
   * mode nobody chose — see `RIG_PATH_POSITION_MODES`.
   */
  const needEnum = (value: unknown, field: string, allowed: readonly string[]): string => {
    if (typeof value !== 'string' || !allowed.includes(value.charAt(0).toUpperCase() + value.slice(1))) {
      throw new CompileError(
        `${where}: ${field} is ${JSON.stringify(value)}; known: ${allowed.join(', ')} (only the first letter's case is ` +
          "free — the parser's enumValue uppercases that one character and nothing else, and an unresolved name " +
          'becomes undefined without an error)', 'CE_COMPILE_CONSTRAINT_ENUM_UNKNOWN',
      );
    }
    return value;
  };
  const needNumber = (value: unknown, field: string): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new CompileError(`${where}: ${field} is ${JSON.stringify(value)}, which is not a finite number`, 'CE_COMPILE_CONSTRAINT_NUMBER_NONFINITE');
    }
    return value;
  };
  // The constraint's fields under their spec names; `made` puts the kind the
  // branch has established and the name on them. `name, type` first and each
  // kind's field order are the emitter's (`emitConstraint`).
  const out: Record<string, unknown> = {};
  const made = (kind: ModelConstraintKind): ModelConstraint => ({ kind, name: spec.name, declaredIn: 'rig', ...out });
  const copy = (fields: readonly string[]) => {
    for (const field of fields) {
      const v = spec[field];
      if (v !== undefined) out[field] = typeof v === 'number' ? f32(v) : v;
    }
  };
  const boneList = (): string[] => {
    const list = spec.bones;
    if (!Array.isArray(list) || list.length === 0) {
      throw new CompileError(`${where}: a ${spec.type} constraint needs a non-empty "bones" array`, 'CE_COMPILE_CONSTRAINT_BONES_EMPTY');
    }
    return list.map((name, i) => needBone(name, `bones[${i}]`));
  };

  if (spec.type === 'ik') {
    out.bones = boneList();
    out.target = needBone(spec.target, 'target');
    // `scaleY` is the `ScaleYMode` enum, not a number or a flag: the parser runs
    // it through `Utils.enumValue` (`:150`), which resolves an unknown name to
    // `undefined` and assigns it without a word. Out of `copy` for that reason —
    // see `RIG_SCALE_Y_MODES`.
    if (spec.scaleY !== undefined) out.scaleY = needEnum(spec.scaleY, 'scaleY', RIG_SCALE_Y_MODES);
    copy(['mix', 'softness', 'bendPositive', 'compress', 'stretch', 'skin']);
    return made('ik');
  }
  if (spec.type === 'transform') {
    out.bones = boneList();
    out.source = needBone(spec.source, 'source');
    const properties = spec.properties as Record<string, { to?: Record<string, unknown> }> | undefined;
    for (const [from, entry] of Object.entries(properties ?? {})) {
      // The parser THROWS on a name outside the six, which is one of the few
      // places in this format that does not fail silently — but it throws at load
      // time, in the consumer's process, and that is late.
      if (!TRANSFORM_PROPERTIES.includes(from)) {
        throw new CompileError(`${where}: properties has "${from}"; known: ${TRANSFORM_PROPERTIES.join(', ')}`, 'CE_COMPILE_TRANSFORM_PROPERTY_UNKNOWN');
      }
      for (const to of Object.keys(entry?.to ?? {})) {
        if (!TRANSFORM_PROPERTIES.includes(to)) {
          throw new CompileError(`${where}: properties.${from}.to has "${to}"; known: ${TRANSFORM_PROPERTIES.join(', ')}`, 'CE_COMPILE_TRANSFORM_TO_PROPERTY_UNKNOWN');
        }
      }
    }
    if (properties !== undefined) out.properties = properties;
    copy([
      'localSource',
      'localTarget',
      'additive',
      'clamp',
      'rotation',
      'x',
      'y',
      'scaleX',
      'scaleY',
      'shearY',
      'mixRotate',
      'mixX',
      'mixY',
      'mixScaleX',
      'mixScaleY',
      'mixShearY',
      'skin',
    ]);
    return made('transform');
  }
  if (spec.type === 'path') {
    out.bones = boneList();
    // The parser throws `Couldn't find slot X for path constraint Y` on a miss —
    // loud, but in the consumer's process. The silent half is the one below it.
    const slot = spec.slot;
    if (typeof slot !== 'string' || !ctx.slotNames.has(slot)) {
      throw new CompileError(`${where}: slot names ${JSON.stringify(slot)}, which the rig does not declare as a slot`, 'CE_COMPILE_CONSTRAINT_SLOT_UNKNOWN');
    }
    if (!ctx.pathSlots.has(slot)) {
      // `PathConstraint.update` opens with
      // `if (!(attachment instanceof PathAttachment)) return`, so a constraint
      // aimed at a slot that never shows a path does nothing whatsoever — no
      // error, no warning, and every mix in the file still says it is on.
      throw new CompileError(
        `${where}: slot "${slot}" has no path attachment in any skin, so the constraint has no curve to follow — ` +
          'PathConstraint.update returns immediately unless the slot\'s attachment is a path, which means this ' +
          'constraint would load, report every mix it was given, and move nothing. ' +
          'Give that slot an attachment with "type": "path".', 'CE_COMPILE_PATH_CONSTRAINT_SLOT_NO_PATH',
      );
    }
    out.slot = slot;
    for (const [field, allowed] of [
      ['positionMode', RIG_PATH_POSITION_MODES],
      ['spacingMode', RIG_PATH_SPACING_MODES],
      ['rotateMode', RIG_PATH_ROTATE_MODES],
    ] as const) {
      if (spec[field] !== undefined) out[field] = needEnum(spec[field], field, allowed);
    }
    for (const field of ['rotation', 'position', 'spacing', 'mixRotate', 'mixX', 'mixY'] as const) {
      if (spec[field] !== undefined) out[field] = f32(needNumber(spec[field], field));
    }
    copy(['skin']);
    return made('path');
  }
  if (spec.type === 'slider') {
    // ⭐ The one field in a rig spec that points at the MOTION spec. It is
    // resolved in a second pass over the constraints array once the animations
    // are read (`:495-507`) and a miss throws `Slider animation not found`, so
    // the refusal here is what turns that into a message naming both files.
    const animation = spec.animation;
    if (typeof animation !== 'string' || animation.length === 0) {
      throw new CompileError(
        `${where}: a slider needs an "animation" — the animation it applies. Without one the parser's second pass ` +
          'over the constraints array throws `Slider animation not found`.', 'CE_COMPILE_SLIDER_ANIMATION_MISSING',
      );
    }
    if (!ctx.animationNames.has(animation)) {
      const known = [...ctx.animationNames];
      throw new CompileError(
        `${where}: applies animation "${animation}", which the motion spec does not declare` +
          (known.length ? ` (it declares: ${known.join(', ')})` : ' (it declares none at all)'), 'CE_COMPILE_SLIDER_ANIMATION_UNKNOWN',
      );
    }
    // 🔁 The editor keeps a slider's animation by index and re-sorts the object
    // the file lists array-index names first in (issue #1040, measured).
    const repointed = ctx.sliderAnimationTheEditorRepoints(animation, [...ctx.animationNames]);
    if (repointed !== null) {
      const spelled = repointed.indexNames.map((name) => `"${name}"`).join(', ');
      throw new CompileError(
        `${where}: applies animation "${animation}", which the Spine file lists at index ${repointed.fileIndex} of ` +
          `its animations and the Spine editor sorts to index ${repointed.editorIndex} — so an editor import ` +
          `repoints this slider to "${repointed.becomes}", in a file that still parses and gates green. A JSON object ` +
          `lists every array-index key (${spelled} here) before the rest, the editor re-sorts the animations into its ` +
          'own order on import, and a slider holds its animation by index (measured on Spine 4.3.26; AUTHORING R10). ' +
          `Rename ${spelled} so no animation name is a plain non-negative integer — a prefix or a leading zero ` +
          `("a${repointed.indexNames[0]}", "0${repointed.indexNames[0]}") puts the file's order and the editor's in step.`, 'CE_COMPILE_SLIDER_ANIMATION_EDITOR_ORDER',
      );
    }
    out.animation = animation;
    for (const field of ['additive', 'loop'] as const) {
      if (spec[field] !== undefined) out[field] = spec[field];
    }
    if (spec.mix !== undefined) out.mix = f32(needNumber(spec.mix, 'mix'));
    // `bone` is the switch between the two models, so the fields of the model
    // that was NOT chosen are refused rather than emitted: the parser reads
    // `time` only in the `else` branch and the property fields only in the `if`,
    // so the losing half is data no runtime will ever look at.
    const timeSide = ['time'] as const;
    const boneSide = ['property', 'from', 'to', 'scale', 'max', 'local'] as const;
    if (spec.bone !== undefined) {
      out.bone = needBone(spec.bone, 'bone');
      const property = spec.property;
      if (typeof property !== 'string' || !RIG_FROM_PROPERTIES.includes(property as (typeof RIG_FROM_PROPERTIES)[number])) {
        throw new CompileError(
          `${where}: drives off bone "${String(spec.bone)}" but its property is ${JSON.stringify(property)}; ` +
            `known: ${RIG_FROM_PROPERTIES.join(', ')} (the parser throws on anything else)`, 'CE_COMPILE_SLIDER_BONE_PROPERTY_UNKNOWN',
        );
      }
      out.property = property;
      for (const field of ['from', 'to', 'scale', 'max'] as const) {
        if (spec[field] !== undefined) out[field] = f32(needNumber(spec[field], field));
      }
      if (spec.local !== undefined) out.local = spec.local;
      if (spec.scale !== undefined && spec.scale === 0) {
        // time = to + (value - from) * 0, so the slider holds one frame forever.
        throw new CompileError(`${where}: scale is 0, so the bone's property cannot move the slider's time at all`, 'CE_COMPILE_SLIDER_SCALE_ZERO');
      }
      // The window of driving values that can reach a frame at all, and the two
      // functions every figure in the two reader clauses below comes off.
      //
      // ⭐ **One copy, read by both readers** (issue #657). The circle owned
      // this arithmetic while it was the only reader with a bound; the world
      // `scale` readers have a floor at 0 and the same mapping carries them
      // there, so the second clause reads these numbers instead of computing its
      // own. That is the rule this clause has already paid for twice — #417
      // tested one end because its fixture only left the circle at that end, and
      // #431 wrapped by one subtraction because every fixture sat within a turn
      // — and a second copy with a sign edited is exactly the shape both took.
      const fromValue = spec.from === undefined ? 0 : needNumber(spec.from, 'from');
      const toTime = spec.to === undefined ? 0 : needNumber(spec.to, 'to');
      const perUnit = spec.scale === undefined ? 1 : needNumber(spec.scale, 'scale');
      const duration = ctx.animationDurations.get(animation) ?? 0;
      /** The driving value that maps to the animation's first frame, and to its last. */
      const atStart = fromValue - toTime / perUnit;
      const atEnd = fromValue + (duration - toTime) / perUnit;
      const lowest = Math.min(atStart, atEnd);
      const highest = Math.max(atStart, atEnd);
      /**
       * The time this mapping puts a driving value at, before the runtime
       * touches it — the one arithmetic every figure below comes off.
       *
       * ⚠️ **Computed, not asserted** (issue #423). The circle's clause used to
       * end *"— outside the animation's Ds. With `loop`: false that is
       * `Math.max(0, time)` holding the last frame; with `loop`: true it wraps
       * to some other frame"*, which states a consequence rather than measuring
       * one — and is flatly false for a range spanning a full turn, where the
       * wrapped reading lands INSIDE the animation. It also printed both loop
       * modes and left the reader to pick. A message that hedges is a message
       * that has not measured.
       */
      const timeAt = (value: number): number => toTime + (value - fromValue) * perUnit;
      /** That time clamped into the animation — the frame a pose actually holds. */
      const intoFrame = (time: number): number => Math.min(Math.max(time, 0), duration);
      // ⚠️ `local: false` reads the bone's WORLD rotation, and `FromRotate.value`
      // (`TransformConstraintData.js`) ends
      //
      //   let value = Math.atan2(source.c / sy, source.a / sx) * radDeg + …;
      //   if (value < 0) value += 360;
      //
      // `Math.atan2` returns `(-180, 180]` and the `offsets` a slider hands that
      // reader are `Slider.offsets`, a private all-zero array — so **`[0, 360)`
      // is the whole of what it can ever produce**. A driving value outside that
      // is one the runtime never returns: it arrives 360° away, and
      // `time = to + (value - from) * scale` then lands far outside the
      // animation. A yaw axis with its neutral at 0° — the natural way to author
      // a face — therefore has its entire negative half pinned to one frame, and
      // nothing anywhere says so (issue #402).
      //
      // ⭐ Refused here rather than documented, and rather than left to the gate,
      // for three reasons. The failure is invisible AND total, so a note in a
      // guide is read after the loss rather than before it. The fix is one field
      // in the rig spec, which is the file this message can name — an artifact
      // -side assertion would have to name the emitted `local`/`offset` fields the
      // author never typed. And the arithmetic that proves it needs the
      // animation's declared DURATION, which is a motion-spec fact the compiler
      // has in front of it: the range of driving values that can reach a frame is
      // exactly `[to, to + duration]` mapped back through `scale`.
      //
      // ⚠️ **Both ends, out of one piece of arithmetic** (issue #417). As #405
      // landed it, `highest` was computed and never tested, so a range running
      // PAST 360° — `"from": 300, "scale": 0.005` over a 1 s animation asks for
      // 300°..500° — compiled clean with everything above 360° just as dead: turn
      // the bone to 500° and its world rotation is 140°, read as 140°, mapped to
      // a time nowhere near the one the author meant. A copy-pasted second branch
      // with a sign edited is how such a pair drifts apart, so the two ends share
      // `dead` below and every number in the message comes off it.
      //
      // ⭐ **And the line is PAST 360°, not at it** — measured before it was
      // written, because the two are one degree of arc apart and only one of them
      // costs an author anything. A range ending exactly on 360° misses exactly
      // one value, its own supremum, and that value is not a dial position: a
      // bone at 360° IS a bone at 0°, reads within 5.3e-6° of it and poses the
      // skeleton identically. Swept through spine-core over 0°..360° at 0.1°, a
      // `from: 0, scale: 0.0025` dial on a 0.9 s animation lands every reading
      // within **1.7e-8 s** of the time the mapping asks for, and on `loop: true`
      // the endpoint is not even distinct — the circle closes on 0.900000 s
      // exactly. Above 360° the dead set has width instead: 300°..500° reaches
      // only 0.000 s..0.2995 s of its own 1 s animation, and the dial positions
      // an author would set for the top 140° of it are read as something else and
      // land on a wrong frame. That silent wrong answer is the hazard, and it
      // starts strictly above 360.
      //
      // The refusal is deliberately narrow: `rotate` only, because `FromRotate` is
      // the one property whose reader wraps, and only when the range actually
      // runs outside `[0, 360]`, because a dial inside that circle — 20°..340°,
      // or the whole turn 0°..360° — is how you write this axis under
      // `local: false` and it works.
      if (property === 'rotate' && spec.local !== true) {
        // Which end of the circle the range leaves. One record, so the end, its
        // reading, the time it lands on and the two clauses that name the side
        // are derived once rather than twice.
        //
        // The two tests ARE each other's mirror, and that is deliberate: each
        // gives its own boundary — 0° and 360°, the two values an author aims at
        // — the same outward slack, so only a range that genuinely leaves the
        // closed circle `[0, 360]` is refused.
        const dead =
          lowest < -SLIDER_WRAP_SLACK
            ? {
                end: lowest,
                side: 'below 0°',
                repair: 'move the range so it does not cross 0°',
              }
            : highest > 360 + SLIDER_WRAP_SLACK
              ? {
                  end: highest,
                  side: 'past 360°',
                  repair: 'move the range so it does not run past 360°',
                }
              : null;
        if (dead !== null) {
          /**
           * What `FromRotate.value` actually returns for a bone at that end: a
           * MODULO, not one subtraction (issue #431).
           *
           * 🚨 `lowest + 360` / `highest - 360` is right only while the range
           * stays within one turn of the circle, which every fixture in this
           * tree happened to be. Further out it printed a number the reader
           * cannot return, inside a refusal whose entire subject is which
           * readings the reader CAN return: `from: -500, scale: 0.005` over a
           * 1 s animation said *"the bone at -500.000° is read as -140.000° and
           * maps to time 1.800s"*, and -140° is not in `[0, 360)` at all. Both
           * figures in that sentence were wrong. Measured through spine-core,
           * a bone parked at -500° drives `Slider.appliedPose.time` to
           * 3.600000s — the same six decimals a bone parked at 220° drives it
           * to — so the reading is 220° and the time is 3.600s.
           *
           * ⭐ Derived off `dead.end` rather than inside the two branches, so
           * the wrap is written ONCE. That is what #424 collapsed the two ends
           * into one record for, and a second copy of `% 360` with a sign
           * edited is how the pair drifts apart again.
           *
           * ⚠️ The consequence clause below does NOT go through here and does
           * not need to: `reachLo`/`reachHi` intersect the driving window with
           * `[0, 360)` directly, which is the same set however many turns out
           * the window sits. Swept through spine-core at 0.1° over the whole
           * circle on both a beyond-a-turn low range (-500°..-300°) and a
           * beyond-`+720°` high one (100°..900°), the held fraction and the
           * frame the held arc pins to are the ones this clause names — 100.0%
           * at 1.000s and 27.8% at 0.000s — and the runtime's own applied time
           * tracks the closed form to 3.3e-8s.
           */
          const readAs = ((dead.end % 360) + 360) % 360;
          const lands = timeAt(readAs);
          // `[0, 360)` is the whole of what `FromRotate.value` returns (issue
          // #417), so the readings that reach the animation at all are that
          // circle met with the driving window `lowest`..`highest` the range
          // clause above already prints. A second derivation beside these two
          // numbers is exactly how a pair drifts, which is why #417 collapsed
          // the two ends into one `dead` record in the first place.
          const reachLo = Math.max(0, lowest);
          const reachHi = Math.min(360, highest);
          const reaches = reachLo <= reachHi;
          const reachA = intoFrame(timeAt(reachLo));
          const reachB = intoFrame(timeAt(reachHi));
          const span = `${Math.min(reachA, reachB).toFixed(3)}s..${Math.max(reachA, reachB).toFixed(3)}s`;
          // ⭐ Exactly ONE arc of the circle is ever left over, and that is what
          // lets the message name one bound and one frame instead of a set: the
          // refusal means `[lowest, highest]` already runs off one end of
          // `[0, 360)`, so the part of the circle outside it is a single run.
          // (Both ends outside means the whole circle reaches — `dead` is 0° wide
          // — and neither end outside is not a refusal at all.)
          const dark = reaches ? 360 - (reachHi - reachLo) : 360;
          const heldAt = intoFrame(timeAt(reachLo > 0 ? 0 : 360));
          const arc = !reaches
            ? 'every reading'
            : reachLo > 0
              ? `every reading below ${reachLo.toFixed(3)}°`
              : `every reading above ${reachHi.toFixed(3)}°`;
          /**
           * How much of the range is a bone position no reader ever returns:
           * the WIDTH of `[lowest, highest]` lying outside `[0, 360]` (issue
           * #434).
           *
           * 🚨 `-lowest` / `highest - 360` is the distance from the boundary to
           * the FAR end, and that equals the dead width only while the range
           * STRADDLES the boundary. A range lying wholly outside had the gap
           * between the boundary and its NEAR end counted too: `400°..500°` —
           * inside one turn and reachable today — was told `140.000°` of it is
           * dead, wider than the 100° range itself, and `-500°..-300°` was told
           * `500.000°` against a true 200°. Clamping the near end to the
           * boundary is the whole of the fix, and it moves ONLY the ranges that
           * lie wholly outside: measured, a range straddling either boundary, a
           * range ending exactly on one, and a range hanging off both at once
           * all print what they printed before. `PS45` is the two that move and
           * `PS46` is the four that must not.
           *
           * ⭐ **Third instance of one shape in this clause.** #417 tested one
           * end of the range because its fixture only ever left the circle at
           * that end; #431 wrapped by a single subtraction because every
           * fixture sat within one turn; this measured to the far end because
           * `PS42` — the only control that reads this string — straddles 360°,
           * where the two arithmetics agree to the bit. Every time, a
           * computation right about the case its fixture happened to be and
           * silent about the case beside it, with no second fixture standing
           * anywhere else to say so.
           *
           * ⭐ Why it read as a measurement rather than as a bug: the wrong
           * figure is always a number ALREADY IN THE SENTENCE. Past 360°,
           * `highest - 360` reproduces `readAs` — `400°..500°` printed the same
           * `140.000°` twice, once as the reading and once as a width. Below 0°,
           * `-lowest` reproduces `dead.end` with its sign dropped.
           *
           * ⚠️ Each term stays BEHIND the test that says its side is the one
           * that crossed, and those guards are load-bearing rather than tidy —
           * measured, not argued. Drop `lowest < 0` and the low term on
           * `400°..500°` is `Math.min(0, 500) - 400 = -400`, a negative
           * contribution to a width: the refusal prints `-300.000°`, and
           * `300°..500°` and `100°..900°` move to `-160.000°` and `440.000°`.
           * Drop `highest > 360` and `-340°..-305°` prints `-630.000°`. Neither
           * is a width, and a width is what the sentence says it is.
           */
          const outside =
            (lowest < 0 ? Math.min(0, highest) - lowest : 0) + (highest > 360 ? highest - Math.max(360, lowest) : 0);
          // ⚠️ WHICH consequence the runtime produces is the slider's own `loop`,
          // read rather than guessed: `Slider.js:63-66` is
          // `p.time = duration + (p.time % duration)` when it is true and
          // `Math.max(0, p.time)` when it is false, so a reading held on one
          // frame under the second is replayed from elsewhere under the first and
          // nothing is dead in time at all. Swept through spine-core at 0.1° over
          // the whole circle before this was written, both ways.
          const consequence =
            spec.loop === true
              ? `Nothing is held: "loop": true wraps the time as \`duration + (time % duration)\`, so the ` +
                `${outside.toFixed(3)}° of the range ${dead.side} selects nothing a reading inside the circle does ` +
                'not already select.'
              : !reaches
                ? `This dial reaches none of the animation's ${duration}s — the whole circle is held on the frame at ` +
                  `${heldAt.toFixed(3)}s.`
                : dark === 0
                  ? `This dial reaches only ${span} of the animation's ${duration}s, and no reading of the circle ` +
                    'reaches the rest of it.'
                  : `This dial reaches only ${span} of the animation's ${duration}s, and ` +
                    `${((dark / 360) * 100).toFixed(1)}% of the circle — ${arc} — is held on the frame at ` +
                    `${heldAt.toFixed(3)}s.`;
          throw new CompileError(
            `${where}: drives off bone "${String(spec.bone)}" rotate with "local": false, and the driving values ` +
              `that reach animation "${animation}" (0s..${duration}s) run from ${lowest.toFixed(3)}° to ${highest.toFixed(3)}°. ` +
              'A world rotation is read through `FromRotate.value`, which ends `if (value < 0) value += 360`, so the bone ' +
              `at ${dead.end.toFixed(3)}° is read as ${readAs.toFixed(3)}° and maps to time ${lands.toFixed(3)}s. ` +
              `${consequence} The whole part of the range ${dead.side} is dead and ` +
              'nothing at runtime reports it. Add `"local": true` to read the bone\'s own rotation signed and unwrapped — ' +
              `that is the form a face axis wants — or ${dead.repair}.`, 'CE_COMPILE_SLIDER_WORLD_ROTATION_DEAD_RANGE',
          );
        }
      }
      // ⚠️ `local: false` reads the bone's WORLD scale, and `FromScaleX.value`
      // / `FromScaleY.value` (`TransformConstraintData.js`) are
      //
      //   const a = source.a / skeleton.scaleX, c = source.c / skeleton.scaleY;
      //   return Math.sqrt(a * a + c * c) + offsets[TransformConstraintData.SCALEX];
      //
      // — a MAGNITUDE. The driven field is in both terms, so the reading is
      // `|value|` and `[0, ∞)` is the whole of what that reader can return. The
      // floor is REACHED rather than approached (a bone whose own scale, or
      // whose parent's, is 0 reads exactly 0), which is why a range whose bottom
      // is exactly 0 stays legal and only one that dips below it is refused.
      //
      // 🚨 **Below the floor the axis does not go dead, it FOLDS** (issue #657),
      // and that is why this is a second clause rather than the circle with
      // another property name in it. A reading the range cannot reach is one
      // frame pinned; a reading it reaches TWICE is two dial positions posing
      // the same face, so the message has to name the mirror rather than a dead
      // arc. Measured through spine-core on `from: 0, to: 0.5, scale: 0.25` over
      // a 1 s animation — driving window −2..+2 — the applied time at −2.000,
      // −1.500, −1.000 and −0.500 is 1.000000s, 0.875000s, 0.750000s and
      // 0.625000s: the same six decimals the dial at +2.000, +1.500, +1.000 and
      // +0.500 applies, with the posed bone matching to the digit. The same rig
      // read `local: true` sweeps −2 → +2 monotonically from 0.000000s, which is
      // what makes that repair worth naming.
      //
      // ⭐ **No loop branch, and that is measured rather than economised.** The
      // circle's consequence turns on `Slider.loop` because a held frame is held
      // only under `Math.max(0, time)`; a fold is not a clamp, so `loop: true`
      // cannot undo it — the same ±1.500 pair applies 1.875000s either way.
      if ((property === 'scaleX' || property === 'scaleY') && spec.local !== true && lowest < -SLIDER_WRAP_SLACK) {
        /** What the reader returns for a bone parked at the bottom of the range: the magnitude. */
        const readAs = Math.abs(lowest);
        const lands = timeAt(readAs);
        // The readings that reach the animation are `[0, ∞)` met with the
        // driving window — the circle's `reachLo`/`reachHi` with the ceiling
        // taken out, off the same two numbers the message has already printed.
        const reaches = highest >= 0;
        /**
         * How much of the range lies below the floor: the WIDTH of
         * `[lowest, highest]` under 0, not the distance to its far end.
         *
         * 🚨 `-lowest` is that distance, and the two are equal only while the
         * range STRADDLES the floor — the same trap issue #434 paid for one
         * reader over, where a range lying wholly outside was told a width wider
         * than itself. A `-6..-2` window is 4.000 below the floor and `-lowest`
         * would print 6.000, which is `readAs` again with a different name on it.
         */
        const below = Math.min(0, highest) - lowest;
        // The arc an author writes twice: the part of the range above 0 that the
        // part below 0 mirrors onto. Both ends are inside `[lowest, highest]` —
        // 0 because the range straddles it and this is the `reaches` branch, the
        // top because it is `highest` or less — so both map INTO the animation
        // and neither needs clamping.
        const mirrorTop = Math.min(highest, -lowest);
        const mirrorA = timeAt(0);
        const mirrorB = timeAt(mirrorTop);
        const consequence = reaches
          ? `${below.toFixed(3)} of the range below 0 repeats 0.000..${mirrorTop.toFixed(3)}, which is ` +
            `${Math.min(mirrorA, mirrorB).toFixed(3)}s..${Math.max(mirrorA, mirrorB).toFixed(3)}s of the animation, in reverse.`
          : `the whole ${below.toFixed(3)} of this range is below 0, so it reaches none of the animation's ${duration}s — ` +
            `every value the reader can return maps past it and the pose holds the frame at ${intoFrame(timeAt(0)).toFixed(3)}s.`;
        throw new CompileError(
          `${where}: drives off bone "${String(spec.bone)}" ${property} with "local": false, and the driving values ` +
            `that reach animation "${animation}" (0s..${duration}s) run from ${lowest.toFixed(3)} to ${highest.toFixed(3)}. ` +
            `A world scale is read through \`From${property === 'scaleX' ? 'ScaleX' : 'ScaleY'}.value\` as ` +
            `\`Math.sqrt(${property === 'scaleX' ? 'a² + c²' : 'b² + d²'})\`, a magnitude, so the bone at ` +
            `${lowest.toFixed(3)} is read as ${readAs.toFixed(3)} and maps to time ${lands.toFixed(3)}s — the time the ` +
            `bone at ${readAs.toFixed(3)} maps to. Positions below 0 read as the mirror of positions above it: ` +
            `${consequence} Nothing at runtime reports it. Add \`"local": true\` to read the bone's own scale signed and ` +
            'unfolded — that is the form a squash axis wants — or move the range so it does not dip below 0.', 'CE_COMPILE_SLIDER_WORLD_SCALE_FOLDED',
        );
      }
      for (const field of timeSide) {
        if (spec[field] !== undefined) {
          throw new CompileError(
            `${where}: declares both a "bone" and "${field}". A slider with a bone takes its time from that bone's ` +
              `property; "${field}" is read only by the bone-less form (\`:361\`), so it would be dropped in silence.`, 'CE_COMPILE_SLIDER_BONELESS_FIELD_WITH_BONE',
          );
        }
      }
    } else {
      if (spec.time !== undefined) out.time = f32(needNumber(spec.time, 'time'));
      for (const field of boneSide) {
        if (spec[field] !== undefined) {
          throw new CompileError(
            `${where}: declares "${field}" but no "bone". Every one of ${boneSide.join('/')} is read only inside the ` +
              "parser's `if (boneName)` branch (`:350-360`), so it would be dropped in silence. Name the driving bone, " +
              'or key `slider.<name>.time` in the motion spec instead.', 'CE_COMPILE_SLIDER_BONE_FIELD_WITHOUT_BONE',
          );
        }
      }
    }
    copy(['skin']);
    return made('slider');
  }
  if (spec.type === 'physics') {
    out.bone = needBone(spec.bone, 'bone');
    // The same `ScaleYMode` enum an ik constraint carries, under the same key
    // and through the same silent `Utils.enumValue` (`:301`).
    if (spec.scaleY !== undefined) out.scaleY = needEnum(spec.scaleY, 'scaleY', RIG_SCALE_Y_MODES);
    copy([
      'x',
      'y',
      'rotate',
      'scaleX',
      'shearX',
      'limit',
      'fps',
      'inertia',
      'strength',
      'damping',
      'mass',
      'wind',
      'gravity',
      'mix',
      'inertiaGlobal',
      'strengthGlobal',
      'dampingGlobal',
      'massGlobal',
      'windGlobal',
      'gravityGlobal',
      'mixGlobal',
      'skin',
    ]);
    return made('physics');
  }
  // Every type 4.3 has is implemented, so this is now only reachable from a typo
  // — and a typo is exactly what the parser drops in silence (no `default:`
  // branch, `:148-367`), which is why the refusal stays.
  throw new NotImplementedError(
    `${where}: constraint type ${JSON.stringify(spec.type)} is not one Spine 4.3 knows. ` +
      'The five are: ik, transform, path, physics, slider. An unrecognised type matches no case in the parser and ' +
      'the constraint is dropped without a word.', 'CE_COMPILE_CONSTRAINT_TYPE_UNKNOWN',
  );
}
