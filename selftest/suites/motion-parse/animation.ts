import { refusal } from '../../support/probe-refusal.ts';
import { type MotionProbes } from './probes.ts';

export function checkAnimationFields({ dirs, setupDirs, base, withField, rotate, beside, named, say }: MotionProbes): void {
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
}
