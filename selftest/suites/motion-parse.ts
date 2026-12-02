import { everySpec } from '../support/authoring-spec-scan.ts';
import { refusalOf } from '../support/build-probes.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { type ProbeDirs, refusal } from '../support/probe-refusal.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { PHYSICS_TIMELINE_RIG } from '../support/rig-fixture-variants.ts';
import { ROOT } from '../support/root.ts';
import { parseMotionSpec } from '../../src/motion.ts';
import { RIG_BONE_INHERIT, BONE_INHERIT_KNOWN } from '../../src/rig.ts';
import { SEQUENCE_MODES } from '../../src/timelines.ts';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * The motion half, which is what this walk was written for. The rig half
 * (`"rigc-rig/1"`) is the corpus control issue #545 added to `runRigSuite`, and
 * it reads the same walk rather than a second one — the two formats live in one
 * tree and "committed to this repository" means the same thing for both.
 */
function everyMotionSpec(dir: string, out: string[] = []): string[] {
  return everySpec(dir, '"rigc-motion/1"', out);
}

/**
 * Returns what the summary line quotes: the failure count, how many cases ran,
 * and how many motion specs the corpus control parsed — counted here rather than
 * written into the summary by hand, which is how the summary came to say 37 while
 * the walk found 38 (2026-09-04).
 */
function runMotionParseSuite(): { failures: number; cases: number; specs: number } {
  console.log('\n── the motion spec\'s own parse (issue #307) ──');
  let bad = 0;
  let cases = 0;
  let corpus = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    cases += 1;
    bad += reportCase(name, ok, detail, why);
  };

  const dirs = writeProbeRig();
  /** A rig whose `ghost` slot has no attachment in any skin — see MP01/MP02. */
  const ghostDirs = writeProbeRig({
    slots: [
      { name: 'block', bone: 'block', attachment: 'block' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
      { name: 'ghost', bone: 'block' },
    ],
  });
  /** A rig that leaves both slots' setup poses to the motion spec — see MP08..MP11. */
  const setupDirs = writeProbeRig({
    slots: [
      { name: 'block', bone: 'block' },
      { name: 'marker', bone: 'block' },
    ],
  });

  const base: Record<string, unknown> = {
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {},
  };
  /** The base spec with one field replaced — the shape most cases below need. */
  const withField = (field: string, value: unknown): Record<string, unknown> => ({ ...base, [field]: value });
  /** One animation, one bone `rotate` track, whatever keys and track fields are given. */
  const rotate = (keys: unknown[], track: Record<string, unknown> = {}): Record<string, unknown> => ({
    ...base,
    easings: { soft: [0.42, 0, 0.58, 1] },
    animations: { move: { duration: 1, loop: false, tracks: [{ bone: 'block', property: 'rotate', keys, ...track }] } },
  });
  /** One animation whose `tracks` are empty and whose extra families are given. */
  const beside = (extra: Record<string, unknown>): Record<string, unknown> => ({
    ...base,
    animations: { move: { duration: 1, loop: false, tracks: [], ...extra } },
  });

  /** Refused by a `CompileError` whose message names this file and this substring. */
  const named = (
    name: string,
    probe: ProbeDirs,
    motion: Record<string, unknown>,
    fragment: string,
    why: string,
  ): void => {
    const message = refusal(probe, motion);
    say(
      name,
      message !== null && message.includes(join(probe.dir, 'probe.motion.json')) && message.includes(fragment),
      message === null ? 'the compile went through' : `refused with: ${message}`,
      why,
    );
  };

  // --- the two controls the issue named -------------------------------------
  //
  // 🚨 #303's guard lives in the emit loop, which walks the RIG's slots and
  // `continue`s past a slot with no attachments BEFORE it reads `setup`. So the
  // silent wrong it was written for survived in the two places an author is
  // most likely to hit it — the slot they have not finished wiring up, and the
  // slot name they mistyped.
  named(
    'MP01_A_SETUP_ENTRY_ON_A_SLOT_WITH_NO_ATTACHMENTS_IS_STILL_REFUSED',
    ghostDirs,
    { ...base, setup: { ghost: 'marker' } },
    '`setup."ghost"` is the string "marker"',
    'issue #293\'s exact shape — the attachment name where its wrapper belongs — COMPILED GREEN on the ' +
      'pre-parse compiler whenever the slot it named carried no attachments, because the emit loop skipped ' +
      'that slot before ever reading the entry. A guard that only the emit path can reach is a guard with the ' +
      'author\'s own half-finished rig as its blind spot',
  );
  named(
    'MP02_A_SETUP_ENTRY_FOR_A_SLOT_THE_RIG_DOES_NOT_DECLARE_IS_REFUSED',
    dirs,
    { ...base, setup: { nosuch: 'marker' } },
    '`setup."nosuch"` is the string "marker"',
    'the same shape one typo away: the loop never visits a key the rig has no slot for, so this compiled ' +
      'green too. Parsing the TABLE rather than the slots it happens to match has no such corner',
  );

  // --- the envelope ---------------------------------------------------------
  named(
    'MP03_A_MOTION_SPEC_THAT_IS_NOT_AN_OBJECT_SAYS_SO',
    dirs,
    [] as unknown as Record<string, unknown>,
    'a motion spec must be a JSON object',
    'it was refused, but as `unknown motion spec version: undefined` — a reader is sent to look for a version ' +
      'tag in a file that has no fields at all',
  );
  named(
    'MP04_AN_ABSENT_CUT_IS_REFUSED',
    dirs,
    { spec: 'rigc-motion/1', archetype: 'static_probe', easings: {}, animations: {} },
    '`cut` is absent',
    '`cut` is declared required and was read by nothing, so a spec that omitted it compiled green — the field ' +
      'names what these keys were authored for, and a spec that cannot say is a spec nobody can pair later',
  );
  named(
    'MP05_AN_ABSENT_ANIMATIONS_TABLE_IS_REFUSED_BY_NAME',
    dirs,
    { spec: 'rigc-motion/1', archetype: 'static_probe', cut: 'static_probe', easings: {} },
    '`animations` is absent',
    'crashed with a raw `TypeError: Object.entries requires that input parameter not be null or undefined`, ' +
      'which escapes `withMotionSource` and therefore names NEITHER input file',
  );
  named(
    'MP06_AN_ANIMATIONS_TABLE_THAT_IS_AN_ARRAY_IS_REFUSED',
    dirs,
    withField('animations', []),
    '`animations` is an array of 0',
    '`Object.entries([])` is empty, so an array compiled green with no animations at all — a spec that meant to ' +
      'declare several and reached for the wrong bracket',
  );

  // --- easings --------------------------------------------------------------
  //
  // ⭐ The most silent field in the format. `bezierForChannel` destructures four
  // handles with no guard, and the emitter writes the missing one as `null`.
  {
    const eased = (handles: unknown): Record<string, unknown> => ({
      ...base,
      easings: { soft: handles },
      animations: {
        move: {
          duration: 1,
          loop: false,
          tracks: [{ bone: 'block', property: 'rotate', keys: [{ t: 0, v: [0], ease: 'soft' }, { t: 1, v: [30] }] }],
        },
      },
    });
    named(
      'MP07_A_NAMED_EASING_WITH_THREE_HANDLES_IS_REFUSED',
      dirs,
      eased([0.42, 0, 0.58]),
      '`easings."soft"` is an array of 3',
      'compiled green and emitted `"curve": [0.42, 0, 0.58, null]` — a curve with a hole in it, which loads, ' +
        'plays and is a different shape from the one the spec named',
    );
    named(
      'MP08_A_NAMED_EASING_WITH_A_NON_NUMBER_HANDLE_IS_REFUSED',
      dirs,
      eased([0.42, 'x', 0.58, 1]),
      '`easings."soft"[1]` is the string "x"',
      'the same silence one character further in: the handle became `NaN`, and the round trip writes a `NaN` ' +
        'as `null` too',
    );
    named(
      'MP09_AN_ABSENT_EASINGS_TABLE_IS_REFUSED',
      dirs,
      { spec: 'rigc-motion/1', archetype: 'static_probe', cut: 'static_probe', animations: {} },
      '`easings` is absent',
      'the field is declared required and nothing asserted it, so a spec with no table compiled green until ' +
        'the first key named an easing — a failure whose distance from its cause is the whole file',
    );
  }

  // --- setup ----------------------------------------------------------------
  named(
    'MP10_A_SETUP_TABLE_THAT_IS_AN_ARRAY_IS_REFUSED',
    dirs,
    withField('setup', []),
    '`setup` is an array of 0',
    'compiled green: every `motion.setup?.[slotName]` lookup on an array is `undefined`, so the whole table ' +
      'was silently absent and every slot fell through to the rig\'s own attachment',
  );
  named(
    'MP11_A_SETUP_COLOUR_WITH_A_NON_NUMBER_CHANNEL_IS_REFUSED',
    setupDirs,
    { ...base, setup: { block: { attachment: 'block', color: [1, 'x', 0, 1] }, marker: { attachment: 'marker' } } },
    '`setup."block".color[1]` is the string "x"',
    'compiled green and wrote the slot colour as `ffNaN00ff`: `channelHex` clamps with `Math.min`/`Math.max`, ' +
      'which pass `NaN` through, and `NaN.toString(16)` is the text "NaN"',
  );
  named(
    'MP12_A_SETUP_ATTACHMENT_THAT_IS_NOT_A_NAME_IS_REFUSED_AS_A_TYPE',
    setupDirs,
    { ...base, setup: { block: { attachment: 7 }, marker: { attachment: 'marker' } } },
    '`setup."block".attachment` is 7',
    'it was refused, but as `setup attachment "7" for slot "block" is not one of [block]` — which reads as a ' +
      'misspelled attachment NAME and sends the author to check the skin table. Whether a string resolves is ' +
      'still `compile`\'s question; whether it is a string is this one',
  );

  // --- physics --------------------------------------------------------------
  named(
    'MP13_A_PHYSICS_TABLE_THAT_IS_AN_ARRAY_IS_REFUSED',
    dirs,
    withField('physics', []),
    '`physics` is an array of 0',
    '`Object.entries([])` is empty, so an array of constraints emitted no constraint and said nothing — the ' +
      'tuning table is keyed by name for the same reason the rig\'s `events` block is',
  );
  named(
    'MP14_A_NON_NUMERIC_PHYSICS_PARAMETER_IS_REFUSED',
    dirs,
    withField('physics', { wob: { bone: 'block', rotate: 1, mass: 'heavy' } }),
    '`physics."wob".mass` is the string "heavy"',
    'compiled green and emitted `"mass": null` into the constraint, which the runtime reads as zero mass — ' +
      'assertion A23\'s own example of a constraint that never settles, arriving with no word from either layer',
  );

  // --- mix (the player-side table nothing had ever read) --------------------
  named(
    'MP15_A_NON_NUMERIC_DEFAULT_MIX_IS_REFUSED',
    dirs,
    withField('mix', { default: 'fast' }),
    '`mix.default` is the string "fast"',
    'the one table in the format that is not emitted into skeleton JSON, and therefore the one nothing had ' +
      'ever looked at: it passed the compiler, the gate and the round trip, and became a `NaN` mix duration in ' +
      'whatever player read the spec',
  );
  named(
    'MP16_A_MALFORMED_MIX_PAIR_IS_REFUSED',
    dirs,
    withField('mix', { default: 0.2, pairs: [['walk', 'run']] }),
    '`mix.pairs[0]` is an array of 2',
    'same silence: a pair missing its duration compiled green, and a two-element pair is exactly what a hand ' +
      'edit that deleted a number leaves behind',
  );

  // --- the animation envelope ----------------------------------------------
  named(
    'MP17_AN_ANIMATION_THAT_IS_NOT_AN_OBJECT_IS_REFUSED_BY_NAME',
    dirs,
    withField('animations', { move: 'rotate' }),
    '`animations."move"` is the string "rotate"',
    'crashed with a raw `TypeError: undefined is not an object (evaluating \'anim.tracks\')`, which names no ' +
      'file, no animation and no field',
  );
  named(
    'MP18_AN_ABSENT_DURATION_IS_REFUSED',
    dirs,
    withField('animations', { move: { loop: false, tracks: [] } }),
    '`animations."move".duration` is absent',
    'compiled green, and this is the arithmetic reason why: the R7 check is `Math.abs(compiled - declared) > ' +
      'FRAME`, and a comparison against `NaN` is FALSE — so the one guard on the field passes hardest exactly ' +
      'when the field is missing',
  );
  named(
    'MP19_A_NULL_DURATION_IS_REFUSED',
    dirs,
    withField('animations', { move: { duration: null, loop: false, tracks: [] } }),
    '`animations."move".duration` is null',
    'compiled green for the same reason, and `null` is the shape a template with the field left unfilled has',
  );
  named(
    'MP20_AN_ABSENT_TRACKS_ARRAY_IS_REFUSED_BY_NAME',
    dirs,
    withField('animations', { move: { duration: 1, loop: false } }),
    '`animations."move".tracks` is absent',
    'crashed with a raw `TypeError` on `anim.tracks` — an animation whose timelines are all in the families ' +
      'BESIDE `tracks` (`deform`, `events`, `ik`) still has to write `"tracks": []`, and the refusal now says so',
  );
  // Positive control for MP18/MP19/MP20 and for the whole suite: `loop` is
  // OPTIONAL, and 20 of the motion specs in this repository omit it. A parser
  // that required it would have refused most of the benchmark corpus.
  {
    const message = refusal(dirs, withField('animations', { move: { duration: 0, tracks: [] } }));
    say(
      'MP21_AN_ANIMATION_WITH_NO_LOOP_HINT_IS_STILL_ACCEPTED',
      message === null,
      message === null ? 'compiled' : `refused the documented spelling: ${message}`,
      '`loop` is a player hint that is not expressible in skeleton JSON, and `MotionAnimation` declared it ' +
        'required while, when the parse landed (2026-09-03), 20 of the 37 motion specs here named no `loop` at all. ' +
        'The type was the thing that was ' +
        'wrong, and a required-field refusal would have been a new gate over a field the compiler never reads',
    );
  }

  // --- tracks and keys ------------------------------------------------------
  named(
    'MP22_A_TRACK_KEYS_ARRAY_THAT_IS_ABSENT_IS_REFUSED_BY_NAME',
    dirs,
    { ...base, animations: { move: { duration: 1, loop: false, tracks: [{ bone: 'block', property: 'rotate' }] } } },
    '`animations."move".tracks[0].keys` is absent',
    'crashed with a raw `TypeError` on `track.keys.some` — inside the per-member resolution added by #320, so ' +
      'the crash arrived from a function whose name has nothing to do with the missing field',
  );
  named(
    'MP23_A_KEY_TIME_THAT_IS_A_STRING_IS_REFUSED',
    dirs,
    rotate([{ t: '0', v: [0] }, { t: 1, v: [30] }]),
    '`animations."move".tracks[0].keys[0].t` is the string "0"',
    'compiled green with a `NaN` time in the emitted timeline. `events`, `ik`/`transform` and `deform` each ' +
      'grew a `non-finite time` guard as they were added and the three families that came FIRST — value ' +
      'tracks, slot tracks, `drawOrder` — never got one. Those three guards are now deleted: one question, ' +
      'one owner, and no two layers naming the same fault differently',
  );
  named(
    'MP24_A_NON_NUMERIC_LAG_IS_REFUSED_AS_A_TYPE',
    dirs,
    rotate([{ t: 0, v: [0] }, { t: 1, v: [30] }], { lag: '0.1' }),
    '`animations."move".tracks[0].lag` is the string "0.1"',
    'it was refused, but as `key at t=1, 10.1s after lag/stagger is 9.1s past the declared duration` — the ' +
      'string was CONCATENATED onto each key time, and the message blames the key and the duration for a fault ' +
      'in neither. A boolean `lag` silently adds 1s and was refused the same misleading way',
  );

  // --- the families beside `tracks` ----------------------------------------
  named(
    'MP25_A_MALFORMED_DRAW_ORDER_OFFSETS_IS_NOT_A_RESTORE_KEY',
    dirs,
    beside({ drawOrder: [{ t: 0, offsets: [{ slot: 'marker', offset: 1 }] }, { t: 1, offsets: {} }] }),
    '`animations."move".drawOrder[1].offsets` is an object',
    'compiled green as a RESTORE key: a key with no offsets is the format\'s own way of saying "back to the ' +
      'setup draw order", and `compile` tested for it with `!key.offsets?.length`, which is true for `{}` and ' +
      'for a string. A complete statement of the draw order, made by accident',
  );
  named(
    'MP26_AN_IK_ENTRY_THAT_IS_NULL_IS_REFUSED_BY_NAME',
    dirs,
    beside({ ik: [null] }),
    '`animations."move".ik[0]` is null',
    'crashed with a raw `TypeError: null is not an object (evaluating \'track.constraint\')`. `null` in a list ' +
      'is what a hand edit that removed an entry\'s body leaves, and the transform and deform families crashed ' +
      'the same way on the same shape',
  );
  named(
    'MP27_A_DEFORM_ENTRY_THAT_IS_NULL_IS_REFUSED_BY_NAME',
    dirs,
    beside({ deform: [null] }),
    '`animations."move".deform[0]` is null',
    'crashed with a raw `TypeError` on `track.skin`, one property earlier than the ik one and just as anonymous',
  );
  named(
    'MP28_AN_EVENTS_TIMELINE_THAT_IS_AN_OBJECT_IS_REFUSED_BY_NAME',
    dirs,
    beside({ events: {} }),
    '`animations."move".events` is an object',
    'it was refused, but as `events: no keys` — which is what an EMPTY array says, and sends the author to add ' +
      'firings to a timeline whose fault is its brackets',
  );
  named(
    'MP29_A_GROUPS_TABLE_THAT_IS_AN_ARRAY_IS_REFUSED',
    dirs,
    withField('groups', [['block']]),
    '`groups` is an array of 1',
    '`checkMotionGroups` reads `Object.entries`, so an array of member lists compiled green with no group ' +
      'defined at all. Each group\'s member LIST is still that function\'s — an empty group and a repeated ' +
      'member are about what a track naming it would compile, not about JSON shape',
  );

  // --- a key nothing reads, at each shape of this format (issue #545) -------
  //
  // ⚠️ The head of `src/motion.ts` declined this refusal for two months and gave
  // its reason: `parseRigSpec` did not refuse a stray key either, and one of two
  // formats shrugging while the other refuses is a worse surprise than the stray
  // key. The argument was sound; #545 made its premise false. What is left of it
  // is the note's own parenthesis — the corpus carried no undeclared key at any
  // level, so `MP30` below was green before this was written and after.
  //
  // 🚨 The example that section named is the first case here: `"easing"` for
  // `"ease"` played LINEAR and said nothing, which is a key an author typed, a
  // curve they asked for and an animation that quietly does not have it.
  named(
    'MP32_A_MISSPELLED_EASE_ON_A_KEY_IS_NO_LONGER_SILENT',
    dirs,
    rotate([{ t: 0, v: [0] }, { t: 1, v: [90], easing: 'soft' }]),
    '"easing" (did you mean "ease"?)',
    'the case `src/motion.ts` named in the section that declined this check: a key with `easing` for `ease` ' +
      'played linear and said nothing. The near-miss search is what turns the refusal into the repair — the ' +
      'author wanted the field, not a lecture about it',
  );
  named(
    'MP33_A_ROOT_KEY_NOTHING_READS_IS_REFUSED',
    dirs,
    { ...base, animation: {} },
    'this motion spec` has a key this compiler does not read: "animation" (did you mean "animations"?)',
    'the singular of a table name is the commonest root-level slip there is, and it used to leave a spec with ' +
      'no animations at all — which is a legal spec, so nothing downstream objected either',
  );
  named(
    'MP34_AN_ANIMATION_KEY_NOTHING_READS_IS_REFUSED',
    dirs,
    beside({ drawOrders: [] }),
    '`animations."move"` has a key this compiler does not read: "drawOrders" (did you mean "drawOrder"?)',
    'the five families beside `tracks` are optional, so a misspelled one is an absent one — the timeline is ' +
      'simply not there, and an animation with a missing family compiles green by construction',
  );
  named(
    'MP35_A_TRACK_KEY_NOTHING_READS_IS_REFUSED',
    dirs,
    rotate([{ t: 0, v: [0] }], { delay: 0.2 }),
    '`animations."move".tracks[0]` has a key this compiler does not read: "delay". Nothing reads such a key',
    '`lag` is what this format calls the field every other tool calls `delay` or `offset`, so the wrong name is ' +
      'a reasonable guess — and it used to mean the keys simply did not move. ⚠️ It is also the negative control ' +
      'on the near-miss search: `delay` is four edits from `lag` and gets NO suggestion, which is the half that ' +
      'keeps a suggestion worth reading — the known set is printed instead',
  );
  named(
    'MP36_A_PHYSICS_TUNING_KEY_NOTHING_READS_IS_REFUSED',
    dirs,
    withField('physics', { settle: { bone: 'block', x: 1, stiffness: 40 } }),
    '`physics."settle"` has a key this compiler does not read: "stiffness"',
    'the tuning table is fifteen numbers whose names come from the runtime rather than from any physics ' +
      'vocabulary, so a plausible-sounding one that is not among them is the likeliest mistake in the file — ' +
      'and it left the constraint on its default with nothing said',
  );
  named(
    'MP37_A_DEFORM_TRANSFORM_KEY_NOTHING_READS_IS_REFUSED_AGAINST_ITS_OWN_KIND',
    setupDirs,
    beside({
      deform: [
        {
          slot: 'block',
          attachment: 'block',
          keys: [{ t: 0, transform: { kind: 'wave', amplitude: 4, wavelength: 40, along: 'x', axis: 'y', power: 2 } }],
        },
      ],
    }),
    'transform` has a key this compiler does not read: "power"',
    'the sharpest of these: `power` is a REAL key of a `bend` and means nothing on a `wave`, so a union ' +
      'checked against its flattened keys would accept it. The dispatch is on `kind`, which is what makes the ' +
      'refusal say something true',
  );

  // --- what this parse does NOT decide about a physics number (issue #727) ---
  //
  // `strength` used to be refused at 0 on a KEY as well as at rest, and the
  // widening of the keyed bound is the kind of change that gets made in two
  // places by accident: the parse reads every physics number too. It states
  // exactly one thing about them — `optFinite`, because a non-number becomes
  // `r6`'s NaN and ships as `null`, which the runtime reads as zero — and the
  // two cases below are that boundary from both sides, so a later bound written
  // into this file has somewhere to go red.
  const tuning = (value: unknown): Record<string, unknown> => withField('physics', { settle: { bone: 'block', x: 1, strength: value } });
  const tuningString = refusal(dirs, tuning('0'));
  const tuningZero = refusal(dirs, tuning(0));
  say(
    'MP38_A_PHYSICS_TUNING_NUMBER_IS_PARSED_FOR_FINITENESS_AND_NOT_FOR_ITS_BOUND',
    tuningString !== null &&
      tuningString.includes(join(dirs.dir, 'probe.motion.json')) &&
      tuningString.includes('`physics."settle".strength` is the string "0"') &&
      tuningZero === null,
    `a tuning strength of the string "0" ${tuningString === null ? 'COMPILED' : `is refused with: ${tuningString}`}; the number 0 ` +
      `${tuningZero === null ? 'passes the parse and the compiler, and is left to A23' : `is refused at compile: ${tuningZero}`}`,
    'the bound and the type are different questions with different owners, and a setup `strength` of 0 is the value ' +
      'that makes the difference visible: it is a real refusal — `A23` names it on the emitted skeleton — and it is ' +
      'not this file\'s. A parse that grew its own copy of the bound would be the second reading of one rule that ' +
      '`PHYSICS_POSE_RULES` exists to prevent',
  );

  const strengthKeyed = (value: unknown): Record<string, unknown> => ({
    ...base,
    physics: { settle: { bone: 'block', x: 1 } },
    animations: {
      move: {
        duration: 1,
        loop: false,
        tracks: [{ physics: 'settle', property: 'strength', keys: [{ t: 0, v: [value] }, { t: 1, v: [100] }] }],
      },
    },
  });
  const parsedAnyway = ([0, -100, '0'] as unknown[]).map((value) => [value, refusalOf(() => parseMotionSpec(strengthKeyed(value), 'probe.motion.json'))] as const);
  const parseRefused = parsedAnyway.filter(([, message]) => message !== null);
  const keyedZero = refusal(dirs, strengthKeyed(0));
  const keyedNegative = refusal(dirs, strengthKeyed(-100));
  const keyedString = refusal(dirs, strengthKeyed('0'));
  say(
    'MP39_A_PHYSICS_KEYS_VALUE_REACHES_THE_COMPILER_WHATEVER_IT_IS_AND_THE_RUNTIMES_TABLE_IS_WHAT_JUDGES_IT',
    parseRefused.length === 0 &&
      keyedZero === null &&
      keyedNegative !== null &&
      keyedNegative.includes('must be >= 0') &&
      keyedString !== null &&
      keyedString.includes('non-finite value'),
    `${parsedAnyway.length} spec(s) keying strength 0, -100 and "0" ` +
      `${parseRefused.length === 0 ? 'all parse clean — `MotionKey.v` is deliberately not a shape here' : `NOT all parsed: ${parseRefused.map(([value, message]) => `${JSON.stringify(value)}: ${message}`).join('; ')}`}` +
      `; the compiler then takes 0 (${keyedZero === null ? 'compiled' : keyedZero}), refuses -100 (${keyedNegative ?? 'COMPILED'}) and ` +
      `refuses "0" (${keyedString ?? 'COMPILED'})`,
    'the three values are one shape to this file and three different answers one layer down, which is what "the ' +
      'parse proves the shape and `compileValueTrack` proves the number" means when it is measured rather than ' +
      'stated. ⚠️ The string is the half that keeps the other two honest: `v` carries no type check here either, so ' +
      'a parse that had quietly started judging values would show up as the wrong one of these three going red',
  );

  // --- the separable colour keys: what a `v` spells (issue #730) -------------
  //
  // The three shapes the slot table gained, refused where their key is spelt
  // wrong. None of it is this parse's — `MotionKey.v` is deliberately not a
  // shape here, as MP39 measures — so these are the compiler's sentences, held
  // to naming this file, because a `v` in the wrong shape is the likeliest way
  // to write each of them: the sibling timeline's spelling on the wrong track.
  // The duration is the last key's, because a declared duration its keys do not
  // reach is its own refusal and would answer before the key is read.
  const colourKeyed = (property: string, keys: Array<{ t: number; v: unknown }>): Record<string, unknown> => ({
    ...base,
    animations: {
      move: { duration: Math.max(...keys.map((k) => k.t)), loop: false, tracks: [{ slot: 'block', property, keys }] },
    },
  });
  named(
    'MP40_AN_ALPHA_KEY_WRITTEN_AS_A_BARE_NUMBER_IS_REFUSED_WITH_ITS_SPELLING',
    dirs,
    colourKeyed('alpha', [{ t: 0, v: 0.5 }]),
    'slot "block" alpha: alpha key value must be [a]',
    'every other one-channel track is `[value]`, and an alpha is the one a writer is likeliest to leave bare, because ' +
      'the FILE stores it bare (`{ time, value }`). The spelling in the message is the value required, and it is the ' +
      'one the `SLOT_TRACKS` row reads out of `COLOUR_KEYS`, so the two cannot disagree',
  );
  named(
    'MP41_AN_RGB_KEY_CARRYING_AN_ALPHA_IS_REFUSED_BY_ITS_CHANNEL_COUNT',
    dirs,
    colourKeyed('rgb', [{ t: 0, v: [1, 1, 1, 1] }]),
    'rgb value needs 3 channels, got 4',
    'the `rgba` spelling on an `rgb` track — the mistake the separable shape invites, and the one that would matter: ' +
      'an emitter that took the fourth channel would be writing an alpha the timeline never poses. It is the sentence ' +
      '`rgba` and `rgba2` already refused their own counts with, so the family refuses in one set of words',
  );
  const alphaAt = (value: number): string | null => refusal(dirs, colourKeyed('alpha', [{ t: 0, v: [value] }]));
  const alphaOver = alphaAt(1.5);
  const alphaUnder = alphaAt(-0.25);
  const alphaEnds = [alphaAt(0), alphaAt(1)];
  say(
    'MP42_AN_ALPHA_OUTSIDE_ZERO_TO_ONE_IS_REFUSED_AND_BOTH_ENDS_ARE_TAKEN',
    alphaOver !== null &&
      alphaOver.includes(join(dirs.dir, 'probe.motion.json')) &&
      alphaOver.includes('key at t=0 is 1.5; an alpha is a number from 0 to 1') &&
      alphaUnder !== null &&
      alphaUnder.includes('is -0.25;') &&
      alphaEnds.every((message) => message === null),
    `1.5: ${alphaOver ?? 'COMPILED'}; -0.25: ${alphaUnder ?? 'COMPILED'}; 0 and 1: ` +
      `${alphaEnds.map((message) => message ?? 'compiled').join(', ')}`,
    'the one colour shape written as a number rather than a byte, so the one `channelHex` does not clamp on the way ' +
      'out — and clamping it here would be the compiler choosing the value. The runtime clamps the POSED alpha after ' +
      'interpolating the stored one, so a key of 1.5 reaches full opacity at a different time from a key of 1: a ' +
      'curve nobody keyed. Both ends are taken because the bound is closed, and a refusal that fired on 1 would ' +
      'refuse the setup alpha itself',
  );

  // --- the timeline that names no constraint has one spelling (issue #726) ---
  //
  // The skeleton file spells it with the empty name and the motion spec with
  // `"*"`, and each has to be unavailable for the other job: `""` because it is
  // the shape of a target somebody forgot to fill in, `"*"` because a
  // constraint called that could not be keyed by name.
  named(
    'MP43_A_TRACK_WHOSE_PHYSICS_TARGET_IS_THE_EMPTY_NAME_IS_REFUSED_AND_POINTED_AT_THE_STAR',
    dirs,
    { ...base, animations: { move: { duration: 1, loop: false, tracks: [{ physics: '', property: 'strength', keys: [{ t: 0, v: [1] }] }] } } },
    '`animations."move".tracks[0].physics` is the string ""; the empty name is how a skeleton file spells a physics ' +
      'timeline that names no constraint, and a motion spec spells that "*"',
    'on the branch point this reached the compiler and was refused as "keys unknown physics constraint """, which ' +
      'is true of the rig and says nothing about the format: the empty name is a real target in a skeleton file ' +
      '(`SkeletonJson.js:1048-1054`), and the author needs to be told its spelling here rather than that a ' +
      'constraint is missing',
  );
  named(
    'MP44_A_PHYSICS_TUNING_ENTRY_CALLED_STAR_IS_REFUSED_AS_RESERVED',
    dirs,
    withField('physics', { '*': { bone: 'block', x: 1 } }),
    '`physics."*"` names a physics constraint "*", and that name is reserved',
    'the table\'s keys are constraint names, and this is the one name a track could not reach: `"physics": "*"` ' +
      'means every constraint declaring the keyed property global. On the branch point it built green',
  );

  // --- the walk itself -------------------------------------------------------
  //
  // MP30 reads whatever is on disk under the repository root, so what the walk
  // skips is part of what MP30 measures — and a walk that throws takes every
  // later case down with it, which is the shape that hit on 2026-09-04.
  {
    const root = mkdtempSync(join(harnessTemp(), 'rigc-motion-walk-'));
    const spec = JSON.stringify({ format: 'rigc-motion/1' });
    mkdirSync(join(root, 'kept'));
    writeFileSync(join(root, 'kept', 'a.motion.json'), spec);
    mkdirSync(join(root, 'scratch'));
    writeFileSync(join(root, 'scratch', 'b.motion.json'), spec);
    mkdirSync(join(root, '.tooling'));
    writeFileSync(join(root, '.tooling', 'c.motion.json'), spec);
    symlinkSync(join(root, 'nowhere.json'), join(root, 'dangling.json'));
    let found: string[] | null = null;
    let threw = '';
    try {
      found = everyMotionSpec(root);
    } catch (err) {
      threw = (err as Error).message;
    }
    say(
      'MP31_THE_CORPUS_WALK_SKIPS_LOCAL_ONLY_TREES_AND_DANGLING_LINKS',
      found !== null && found.length === 1 && found[0] === join(root, 'kept', 'a.motion.json'),
      threw
        ? `the walk threw: ${threw}`
        : `found ${found?.length ?? 0} spec(s): ${(found ?? []).map((p) => relative(root, p)).join(', ') || 'none'}`,
      '`scratch/` is the gitignored preservation area and a dot-directory is somebody\'s tooling — neither is ' +
        '"committed to this repository", which is what MP30 claims to read. And a preserved tree can carry a ' +
        'symlink whose target did not travel with it: `statSync` threw ENOENT on exactly such a link under ' +
        'scratch/films-src, and the whole suite exited 1 on a file no assertion was reading (2026-09-04)',
    );
  }

  // --- positive controls ----------------------------------------------------
  //
  // A parse is only worth having if it costs the format nothing, so the last two
  // cases are the whole corpus and the docs' own examples.
  {
    const specs = everyMotionSpec(ROOT);
    corpus = specs.length;
    const failures: string[] = [];
    for (const path of specs) {
      try {
        parseMotionSpec(JSON.parse(readFileSync(path, 'utf8')), path);
      } catch (err) {
        failures.push(`${relative(ROOT, path)}: ${(err as Error).message}`);
      }
    }
    say(
      'MP30_EVERY_MOTION_SPEC_IN_THIS_REPOSITORY_PARSES_CLEAN',
      specs.length > 0 && failures.length === 0,
      specs.length === 0
        ? 'found no motion specs at all, which is not a pass'
        : `${specs.length} spec(s) parsed${failures.length ? `, ${failures.length} refused: ${failures[0]}` : ''}`,
      'a shape gate is only worth having if it costs the format nothing, and the gallery, the transcriptions ' +
        'and every benchmark run are the format as it is actually written. This case is what caught the `loop` ' +
        'mistake in MP21 — 20 of these files would have been refused by a parser that read the type literally',
    );
  }

  // --- MP45/MP46: the bone `inherit` track's two refusals (issue #733) ------
  //
  // Neither is a shape: `v` is deliberately not typed by this parse (MP39), so
  // both are the compiler's, measured through the same `refusal` every case
  // above uses and named against the file.
  {
    /** One animation keying bone `block`'s `inherit` with these keys. */
    const inheritKeys = (keys: unknown[]): Record<string, unknown> => ({
      ...base,
      easings: { soft: [0.42, 0, 0.58, 1] },
      animations: { move: { duration: 1, loop: false, tracks: [{ bone: 'block', property: 'inherit', keys }] } },
    });
    const motionFile = join(dirs.dir, 'probe.motion.json');
    const eased = [
      ['a named easing', refusal(dirs, inheritKeys([{ t: 0, v: 'noScale', ease: 'soft' }, { t: 1, v: 'normal' }])), 'carries an easing ("soft")'],
      ['"stepped"', refusal(dirs, inheritKeys([{ t: 0, v: 'noScale', ease: 'stepped' }, { t: 1, v: 'normal' }])), 'carries an easing ("stepped")'],
      ['a raw curve', refusal(dirs, inheritKeys([{ t: 0, v: 'noScale', curve: [0.25, 0, 0.75, 1] }, { t: 1, v: 'normal' }])), 'carries a curve'],
    ] as const;
    const plain = refusal(dirs, inheritKeys([{ t: 0, v: 'noScale' }, { t: 1, v: 'normal' }]));
    const easeProbes = [
      ...eased.flatMap(([what, message, fragment]) =>
        message !== null && message.includes(motionFile) && message.includes('bone "block" inherit key at t=0') &&
        message.includes(fragment) && message.includes('stepped by the format')
          ? []
          : [`${what} on an inherit key: ${message === null ? 'it compiled' : `refused with: ${message}`}`],
      ),
      ...(plain === null ? [] : [`the same keys with no easing are refused too, so nothing above is about the easing: ${plain}`]),
    ];
    const easeHeld = easeProbes.length === 0;
    say(
      'MP45_AN_EASING_OR_A_CURVE_ON_AN_INHERIT_KEY_IS_REFUSED_BY_NAME',
      easeHeld,
      probeDetail(
        easeHeld,
        easeProbes,
        `${eased.length} spelling(s) of a curve on an inherit key, each refused naming the file, the bone, the key's ` +
          `time and what it carried; the same keys with none compile. ${eased[0][1] ?? ''}`,
        (count) => `${count} thing(s) the refusal did not do:`,
      ),
      'the parser\'s `inherit` branch reads `time` and `inherit` and builds no curve, so an easing would be written ' +
        'into a key nobody reads — the silence this compiler exists to name. `"stepped"` is refused with the other ' +
        'two because the timeline already is, and `A05` refuses the same `curve` on a file rigc did not write',
    );

    // MP46 — an unknown mode, refused with the five; and the SAME rule on the
    // setup field, which is what "one table" has to mean to be checkable.
    const setupRefusal = (spelling: string): string | null =>
      refusal(
        writeProbeRig({ bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12, inherit: spelling }] }),
        base,
      );
    // Two misses: every letter capitalised — a spelling the setup check's old
    // case-insensitive rule accepted — and the first letter kept while the rest
    // is folded. The pass is the one liberty the runtime's lookup allows.
    const misses = [RIG_BONE_INHERIT[3].toUpperCase(), RIG_BONE_INHERIT[3].toLowerCase()];
    const pass = RIG_BONE_INHERIT[3][0].toUpperCase() + RIG_BONE_INHERIT[3].slice(1);
    const modeProbes = [
      ...misses.flatMap((spelling) => {
        const keyed = refusal(dirs, inheritKeys([{ t: 0, v: spelling }, { t: 1, v: 'normal' }]));
        const rested = setupRefusal(spelling);
        return [
          ...(keyed !== null && keyed.includes(`names mode "${spelling}"; ${BONE_INHERIT_KNOWN}`)
            ? []
            : [`an inherit key naming "${spelling}": ${keyed === null ? 'it compiled' : `refused with: ${keyed}`}`]),
          ...(rested !== null && rested.includes(`has inherit "${spelling}"; ${BONE_INHERIT_KNOWN}`)
            ? []
            : [`a bone resting in "${spelling}": ${rested === null ? 'it compiled' : `refused with: ${rested}`}`]),
        ];
      }),
      ...[refusal(dirs, inheritKeys([{ t: 0, v: pass }, { t: 1, v: 'normal' }])), setupRefusal(pass)].flatMap((message, i) =>
        message === null ? [] : [`${i === 0 ? 'an inherit key' : 'a bone resting'} in "${pass}", which the runtime reads, was refused: ${message}`],
      ),
    ];
    const modeHeld = modeProbes.length === 0;
    say(
      'MP46_AN_UNKNOWN_MODE_IS_REFUSED_WITH_THE_FIVE_BY_ONE_RULE_ON_THE_KEY_AND_ON_THE_SETUP_FIELD',
      modeHeld,
      probeDetail(
        modeHeld,
        modeProbes,
        `${misses.map((m) => `"${m}"`).join(' and ')} refused on a key and on a bone's setup, both ending "${BONE_INHERIT_KNOWN}"; ` +
          `"${pass}" compiles in both places`,
        (count) => `${count} spelling(s) the two fields did not treat alike:`,
      ),
      'the runtime resolves a mode by folding the case of its first letter and nothing else, and a miss loads as ' +
        'no mode at all. The setup check was case-insensitive — wider than that rule — so the capitalised spelling ' +
        'compiled, gated green and loaded `undefined`; a key read through the same wide rule would have shipped it ' +
        'into a timeline. One resolver for both is the fix, and the pair of fields is how it is held',
    );
  }

  // --- MP48–MP49: a sequence key's own shape (issue #729) ---------------------
  //
  // Red-first on the branch point by construction: `sequence` was not a key an
  // animation had, so both specs were refused as a key this compiler does not
  // read — the one sentence that names neither the mode nor the delay.
  {
    const sequenceSpec = (keys: unknown[]): Record<string, unknown> =>
      beside({ sequence: [{ slot: 'block', attachment: 'block', keys }] });
    const misspelt = refusal(dirs, sequenceSpec([{ t: 0, mode: 'pingPong', delay: 0.1 }]));
    const everyMode = SEQUENCE_MODES.every((mode) => misspelt?.includes(mode) ?? false);
    say(
      'MP48_A_SEQUENCE_MODE_OUTSIDE_THE_SEVEN_IS_REFUSED_WITH_THE_SEVEN_AND_WHAT_IT_WOULD_PLAY_AS',
      misspelt !== null &&
        misspelt.includes('`animations."move".sequence[0].keys[0].mode` is the string "pingPong"') &&
        misspelt.includes(`one of the ${SEQUENCE_MODES.length} the format has`) &&
        misspelt.includes('play as "hold"') &&
        everyMode,
      misspelt === null ? 'the key went through' : `refused with: ${misspelt}`,
      'measured on spine-core 4.3.13: `SequenceMode["pingPong"]` is undefined, `setFrame` stores mode bits 0, and ' +
        'the key loads without a word and holds its first frame. The seven are read off `SEQUENCE_MODES` rather ' +
        'than typed here, and that list is held to the runtime\'s own enum by `CUR70`',
    );

    const firstNone = refusal(dirs, sequenceSpec([{ t: 0, mode: 'loop' }]));
    const statedZero = refusal(dirs, sequenceSpec([{ t: 0, mode: 'loop', delay: 0.1 }, { t: 0.5, mode: 'once', delay: 0 }]));
    let carriedParses: string | null = null;
    try {
      parseMotionSpec(sequenceSpec([{ t: 0, mode: 'loop', delay: 0.1 }, { t: 0.5, mode: 'pingpong' }]), 'carried.motion.json');
    } catch (err) {
      carriedParses = (err as Error).message;
    }
    say(
      'MP49_AN_ADVANCING_SEQUENCE_KEY_AT_AN_EFFECTIVE_DELAY_OF_ZERO_IS_REFUSED_AND_A_CARRIED_DELAY_IS_NOT',
      firstNone !== null &&
        firstNone.includes('plays "loop" at a delay of 0 — it states none, and the parser carries the previous key\'s (there is none, so 0)') &&
        statedZero !== null &&
        statedZero.includes('`animations."move".sequence[0].keys[1]` plays "once" at a delay of 0.') &&
        carriedParses === null,
      `no delay on the first key: ${firstNone ?? 'PARSED'}\n          a stated 0: ${statedZero ?? 'PARSED'}\n          ` +
        `a second key carrying the first's 0.1: ${carriedParses === null ? 'parses' : `REFUSED: ${carriedParses}`}`,
      'the parser reads each key\'s delay as `getValue(keyMap, "delay", lastDelay)`, so the delay that decides is ' +
        'the EFFECTIVE one, and the refusal has to be too: a rule on the stated field alone would pass the first ' +
        'probe (which states nothing, and advances by `/ 0`) and refuse the third (which states nothing and runs ' +
        'at 0.1). Measured: `(time - keyTime) / 0` is Infinity and `Infinity | 0` is 0, so the key never advances',
    );
  }

  // --- `damping` just past either end of `[0, 1)` (issues #794, #1422) ------
  //
  // 0 and 1 moved inside the bound with #794 and 1 moved back out with #1422;
  // what is outside is refused with a sentence that opens on the bound's own
  // reason, says what 1 does, and says what 0 does rather than calling it a
  // fault. The bound and the reason are typed here rather than read off the
  // row, because they are the claim under test.
  {
    const physicsProbe = writeProbeRig(PHYSICS_TIMELINE_RIG);
    const dampingKey = (value: number): Record<string, unknown> => ({
      ...base,
      animations: {
        move: { duration: 1, loop: false, tracks: [{ physics: 'jiggle', property: 'damping', keys: [{ t: 0, v: [value] }, { t: 1, v: [value] }] }] },
      },
    });
    const ends: Array<[name: string, value: number, fragments: string[], why: string]> = [
      [
        'MP50_A_DAMPING_KEY_JUST_ABOVE_1_IS_REFUSED_WITH_THE_BOUND_AND_THE_DIVERGENCE_AS_ITS_REASON',
        1.0001,
        [
          'physics constraint "jiggle" damping key at t=0 is 1.0001; must be inside [0, 1) — the per-step decay is `damping ** (60 * step)`',
          'so above 1 every velocity grows on every step and the offset diverges',
          'at 1 the per-step decay is 1 at every rate, so no velocity ever decays',
        ],
        'above 1 every velocity is multiplied up on every step, which is the reason the bound exists, so it is the first ' +
          'thing the sentence says; 1 itself is out too since #1422, and the sentence says why',
      ],
      [
        'MP51_A_DAMPING_KEY_JUST_BELOW_0_IS_REFUSED_WITH_THE_BOUND_AND_THE_FRACTIONAL_POWER_AS_ITS_REASON',
        -0.0001,
        [
          'physics constraint "jiggle" damping key at t=0 is -0.0001; must be inside [0, 1) — the per-step decay is `damping ** (60 * step)`',
          'which is NaN (`(-0.5) ** (60 / 45)`)',
          'at 0 every velocity is zeroed on every step',
        ],
        'below 0 is a negative base under a fractional exponent at any rate where `60 / fps` is not whole, and 0 itself ' +
          'is not: `0 ** x` is 0 for every positive `x`, so the sentence says what 0 does beside what below 0 does',
      ],
    ];
    for (const [name, value, fragments, why] of ends) {
      const message = refusal(physicsProbe, dampingKey(value));
      const missing = message === null ? fragments : fragments.filter((fragment) => !message.includes(fragment));
      say(
        name,
        message !== null && message.includes(join(physicsProbe.dir, 'probe.motion.json')) && missing.length === 0,
        message === null ? 'the compile went through' : `refused with: ${message}${missing.length === 0 ? '' : `\n          missing: ${missing.join(' | ')}`}`,
        why,
      );
    }
  }

  // --- a keyed physics value is refused on its basis (issue #798) ----------
  //
  // The two kinds, one key each: a `mass` of 0 is the runtime's arithmetic and
  // the refusal names the expression; a negative `strength` runs, and the
  // refusal says refusing it is rigc's call and what the value does. The
  // sentences are typed here rather than read off the row, because they are
  // the claim under test — as `MP50`/`MP51` type theirs.
  {
    const physicsProbe = writeProbeRig(PHYSICS_TIMELINE_RIG);
    const physicsKey = (property: string, value: number): Record<string, unknown> => ({
      ...base,
      animations: {
        move: { duration: 1, loop: false, tracks: [{ physics: 'jiggle', property, keys: [{ t: 0, v: [value] }, { t: 1, v: [1] }] }] },
      },
    });
    const bases: Array<[name: string, property: string, value: number, fragments: string[], why: string]> = [
      [
        'MP52_A_MASS_KEY_OF_0_IS_REFUSED_WITH_THE_EXPRESSION_THAT_MAKES_IT_NAN',
        'mass',
        0,
        [
          'physics constraint "jiggle" mass key at t=0 is 0 (massInverse Infinity); must be > 0 — at 0 `massInverse = 1 / mass` ' +
            'is Infinity and `m = t * massInverse` multiplies every velocity update, so the first step takes every velocity and offset to NaN',
          'PhysicsConstraint.js:149,156,211',
        ],
        'a mass of 0 is one of the two ways out the runtime cannot compute, so its refusal is the one place "the runtime ' +
          'cannot use this" is true — and it has to name the expression, since that is what makes it true',
      ],
      [
        'MP53_A_NEGATIVE_STRENGTH_KEY_IS_REFUSED_AS_RIGCS_CALL_WITH_WHAT_THE_VALUE_DOES',
        'strength',
        -5,
        [
          "physics constraint \"jiggle\" strength key at t=0 is -5; must be >= 0 — the runtime runs this value finitely, so refusing it is rigc's call rather than the runtime's: " +
            'below 0 the restoring term is ADDED to the offset instead of taken out of it, so the offset is pushed away and grows with every step',
        ],
        'a negative strength runs — every term it enters is a product — so a sentence implying the runtime cannot take it ' +
          'is false, and the author it misleads looks for a NaN that is not there. The refusal stands; its reason is rigc\'s',
      ],
    ];
    for (const [name, property, value, fragments, why] of bases) {
      const message = refusal(physicsProbe, physicsKey(property, value));
      const missing = message === null ? fragments : fragments.filter((fragment) => !message.includes(fragment));
      say(
        name,
        message !== null && message.includes(join(physicsProbe.dir, 'probe.motion.json')) && missing.length === 0,
        message === null ? 'the compile went through' : `refused with: ${message}${missing.length === 0 ? '' : `\n          missing: ${missing.join(' | ')}`}`,
        why,
      );
    }
  }

  return { failures: bad, cases, specs: corpus };
}

export { runMotionParseSuite };
