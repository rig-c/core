import { type MotionProbes } from './probes.ts';

export function checkEnvelope({ dirs, ghostDirs, setupDirs, base, withField, named }: MotionProbes): void {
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
}
