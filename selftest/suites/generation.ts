import { SPINE_VERSION } from '../../src/compile.ts';
import { type SpineGeneration, spineGeneration, SPINE_GENERATIONS } from '../../src/generation.ts';
import { floorProbes } from '../support/floor-probes.ts';
import { gateProbeArtifacts } from '../support/probe-build.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { STATIC_MOTION } from '../support/static-motion.ts';
import { validate } from '../support/supplier-journal.ts';

/**
 * Which generation a `skeleton.spine` string names — `src/generation.ts`, and
 * the one assertion that reads it (issue #706 item 1).
 *
 * 🚨 **The defect behind it does not throw.** Spine data is locked to the
 * generation that exported it, and 4.3 takes constraints from the top-level
 * `constraints` array alone: 1,302 shipped 4.0–4.2 skeletons parsed on a 4.3
 * runtime and loaded 0 of 8,672 constraints (#706 row 1). The instrument is a
 * string, so most of these controls are strings.
 *
 * ⭐ **`GN05` is the load-bearing one, and it is the only place left in this tree
 * where `A16`'s pre-#706 regex exists.** It is typed here on purpose: the
 * function now decides what `A16` accepts, so a control derived from the
 * function would agree with it whatever it said, and the one question worth
 * asking — *did the accepted set move?* — can only be asked by something holding
 * the set it used to be.
 */
function runGenerationSuite(): number {
  console.log('\n── which Spine generation a version string names (issue #706 item 1) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  // --- GN01: the strings shipped data actually carries -----------------------
  //
  // Typed rather than derived, and from #706's own list: they are that card's
  // measurement of a corpus this repository cannot see, and a table read out of
  // `spineGeneration` would agree with `spineGeneration`.
  const SHIPPED: ReadonlyArray<readonly [string, SpineGeneration]> = [
    ['3.8.99', '3.8'],
    ['4.0.33', '4.0'],
    ['4.0-from-4.1.24', '4.0'],
    ['4.0-from-4.1-from-4.2.29', '4.0'],
    ['4.1-from-4.2.33', '4.1'],
    ['4.2.09-beta', '4.2'],
    ['4.2.43', '4.2'],
    ['4.3.26', '4.3'],
    ['4.3.75-beta', '4.3'],
  ];
  const shippedProbes = [
    ...SHIPPED.filter(([version, want]) => spineGeneration(version) !== want).map(
      ([version, want]) => `${JSON.stringify(version)} read as ${String(spineGeneration(version))} and not ${want}`,
    ),
    ...floorProbes(
      [[SHIPPED.length, 9, `${SHIPPED.length} string(s) were measured`]],
      'the nine #706 lists are the population, and a shorter list is a control measuring less than the card it comes from',
    ),
  ];
  const shippedHeld = shippedProbes.length === 0;
  say(
    'GN01_EVERY_VERSION_STRING_SHIPPED_DATA_CARRIES_NAMES_ITS_OWN_GENERATION',
    shippedHeld,
    probeDetail(
      shippedHeld,
      shippedProbes,
      `${SHIPPED.length} string(s) seen in shipped data: ${SHIPPED.map(([v, g]) => `${v} -> ${g}`).join(', ')}`,
      (count) => `${count} string(s) named the wrong generation:`,
    ),
    'a generation mismatch is silent — it loads, and then it is a different rig — so the detection is the whole of ' +
      'what stands between a file and a wrong reader. The floor is there because a list that lost rows would pass ' +
      'this while measuring the rows it kept',
  );

  // --- GN02: unknown is null, and never the nearest --------------------------
  //
  // The first two are the task's; the rest are this tree's, and each is a
  // DIFFERENT way to be unreadable rather than eight spellings of one.
  const UNKNOWN = ['5.0.1', '', '4.4.1', '3.7.1', '4', '4.30', '4.3.1.2', '4.3-beta', 'x', '4.3-from-4.4.1'];
  const guessedProbes = [
    ...UNKNOWN.filter((version) => spineGeneration(version) !== null).map(
      (version) => `${JSON.stringify(version)} was read as ${String(spineGeneration(version))} rather than null`,
    ),
    ...floorProbes(
      [[UNKNOWN.length, 10, `${UNKNOWN.length} unreadable string(s) were measured`]],
      'a list that shrank would leave the remaining ones agreeing with nothing',
    ),
  ];
  const guessedHeld = guessedProbes.length === 0;
  say(
    'GN02_A_STRING_NO_GENERATION_MATCHES_IS_NULL_AND_NEVER_THE_NEAREST',
    guessedHeld,
    probeDetail(
      guessedHeld,
      guessedProbes,
      `${UNKNOWN.length} string(s) no generation matches, every one of them null: ${UNKNOWN.map((v) => JSON.stringify(v)).join(', ')}`,
      (count) => `${count} string(s) were given a generation they do not name:`,
    ),
    'this is #706 policy 1 and it is the rule a catalog builder broke by rounding: 19 skeletons labelled "3.8.99" ' +
      'were handed the nearest runtime it had, loaded without an exception, and posed 238 of 248 bones as NaN. ' +
      '`null` is a value a caller has to act on; the nearest generation is one it cannot tell from a right answer',
  );

  // --- GN03: in a down-export the LEADING token is the generation ------------
  const DOWN_EXPORTS: ReadonlyArray<readonly [string, SpineGeneration, SpineGeneration]> = [
    ['4.0-from-4.1.24', '4.0', '4.1'],
    ['4.0-from-4.1-from-4.2.29', '4.0', '4.2'],
    ['4.1-from-4.2.33', '4.1', '4.2'],
  ];
  // A chain that does not ascend is not a down-export, so it is not a version
  // string this module can account for. It is also what keeps `A16`'s accepted
  // set exactly where `GN05` finds it.
  const NOT_DOWN_EXPORTS = ['4.3-from-4.2.1', '4.0-from-4.0', '4.2-from-4.0.1'];
  const leadingProbes = [
    ...DOWN_EXPORTS.flatMap(([version, leading, trailing]) => {
      const read = spineGeneration(version);
      if (read === leading) return [];
      return [
        `${JSON.stringify(version)} read as ${String(read)}${read === trailing ? ' — the TRAILING token, which is the editor and not the data' : ''}` +
          `, not the leading ${leading}`,
      ];
    }),
    ...NOT_DOWN_EXPORTS.filter((version) => spineGeneration(version) !== null).map(
      (version) => `${JSON.stringify(version)} does not descend from a newer editor and was still read as ${String(spineGeneration(version))}`,
    ),
  ];
  const leadingHeld = leadingProbes.length === 0;
  say(
    'GN03_IN_A_DOWN_EXPORT_THE_LEADING_TOKEN_IS_THE_GENERATION_AND_A_CHAIN_THAT_DOES_NOT_DESCEND_IS_NOT_ONE',
    leadingHeld,
    probeDetail(
      leadingHeld,
      leadingProbes,
      `${DOWN_EXPORTS.length} down-export(s) read as their leading token and not their trailing one ` +
        `(${DOWN_EXPORTS.map(([v, leading, trailing]) => `${v} -> ${leading}, not ${trailing}`).join('; ')}); ` +
        `${NOT_DOWN_EXPORTS.length} chain(s) that do not descend are null (${NOT_DOWN_EXPORTS.join(', ')})`,
      (count) => `${count} chain(s) were read the wrong way:`,
    ),
    'a down-export writes OLDER data from a NEWER editor, so the leading token is the format the file is in and the ' +
      'trailing one is the program that wrote it — 418 such-or-plain 4.0 files and 101 4.1 files load on the 4.0 ' +
      'and 4.1 runtimes with 0 failures (#706 item 1). Reading the trailing token would hand every one of them the ' +
      'runtime that poses NaN. The second half is the direction with no data behind it and it is the one that ' +
      'holds `A16` still: nothing ascends above 4.3, so no `-from-` string is ever read as 4.3',
  );

  // --- GN04: A16 reads its verdict through the same function -----------------
  const dirs = writeProbeRig();
  const A16 = 'A16_SKELETON_VERSION_4_3';
  const gateSpine = (version: string): ReturnType<typeof validate> =>
    gateProbeArtifacts(dirs, STATIC_MOTION, (skeleton) => {
      (skeleton.skeleton as Record<string, unknown>).spine = version;
    });
  const refused = gateSpine('4.2.43');
  const accepted = gateSpine('4.3.26');
  const refusedDetail = refused.failures.find((f) => f.assertion === A16)?.detail ?? '';
  // Typed, and it is the interface: this sentence is what an agent reads and
  // acts on, and #706 moved the READER under it without moving the message.
  const A16_MESSAGE = 'skeleton.spine is "4.2.43", expected 4.3, 4.3.<patch> or 4.3.<patch>-<suffix>';
  const gateProbes = [
    ...(refusedDetail === A16_MESSAGE
      ? []
      : [`A16 on "4.2.43" says ${JSON.stringify(refusedDetail) || '(nothing — it did not fail)'}, not ${JSON.stringify(A16_MESSAGE)}`]),
    ...(accepted.failures.some((f) => f.assertion === A16)
      ? [`A16 failed on "4.3.26": ${accepted.failures.find((f) => f.assertion === A16)?.detail ?? ''}`]
      : []),
    ...(accepted.passed.includes(A16) ? [] : ['A16 did not RUN on "4.3.26", so its silence there is not a pass']),
  ];
  const gateHeld = gateProbes.length === 0;
  say(
    'GN04_A16_STILL_REFUSES_A_4_2_LABEL_AND_PASSES_A_4_3_ONE_WITH_THE_SENTENCE_IT_ALWAYS_PRINTED',
    gateHeld,
    probeDetail(
      gateHeld,
      gateProbes,
      `gated on the two-slot probe with its version label rewritten: "4.3.26" passes A16, "4.2.43" fails it\n          ${refusedDetail}`,
      (count) => `${count} thing(s) A16 no longer does:`,
    ),
    'the verdict moved into `src/generation.ts` and the message did not, which is the half a reader would notice. ' +
      'Measured through a real gate rather than through the function, because the function is now what produces ' +
      'the verdict: asking it whether it agrees with itself is not a control. The pass clause reads `passed` and ' +
      'not the absence of a failure — an assertion that never ran prints neither',
  );

  // --- GN05: the set A16 accepted before is the set it accepts now -----------
  /**
   * `A16`'s own regex as it stood before `src/generation.ts` took the question
   * over — the last copy of it anywhere in this tree.
   *
   * ⚠️ Typed on purpose and it is not a second implementation: it is the
   * HISTORICAL interface, kept so that "the accepted set did not move" is a
   * measurement rather than a claim. RF23's argument, one file over — a control
   * that read the accepted set out of the thing it is checking would agree with
   * it whatever it said.
   */
  const A16_REGEX_BEFORE_THE_GENERATION_READER = /^4\.3(\.\d+(-[0-9A-Za-z][0-9A-Za-z.+-]*)?)?$/;
  const CANDIDATES = [
    ...SHIPPED.map(([version]) => version),
    ...UNKNOWN,
    ...NOT_DOWN_EXPORTS,
    '4.3',
    '4.3.13',
    '4.2.40',
    '4.3.0-rc.1+build',
    '4.3.',
    '4.3.75-beta-from-4.4',
  ];
  const movedAcceptance = CANDIDATES.filter(
    (version) => A16_REGEX_BEFORE_THE_GENERATION_READER.test(version) !== (spineGeneration(version) === '4.3'),
  ).map(
    (version) =>
      `${JSON.stringify(version)}: the regex ${A16_REGEX_BEFORE_THE_GENERATION_READER.test(version) ? 'accepted' : 'refused'} it and ` +
      `the function reads it as ${String(spineGeneration(version))}`,
  );
  const acceptedNow = CANDIDATES.filter((version) => spineGeneration(version) === '4.3');
  const acceptanceProbes = [
    ...movedAcceptance,
    ...floorProbes(
      [
        [acceptedNow.length, 1, `${acceptedNow.length} of the ${CANDIDATES.length} candidate(s) are accepted`],
        [CANDIDATES.length - acceptedNow.length, 1, `${CANDIDATES.length - acceptedNow.length} of them are refused`],
      ],
      'a list that was all one way would reproduce the regex by agreeing with nothing',
    ),
  ];
  const acceptanceHeld = acceptanceProbes.length === 0;
  say(
    'GN05_THE_SET_A16S_OWN_REGEX_ACCEPTED_IS_EXACTLY_THE_SET_THE_GENERATION_READER_ACCEPTS',
    acceptanceHeld,
    probeDetail(
      acceptanceHeld,
      acceptanceProbes,
      `${CANDIDATES.length} candidate label(s), ${acceptedNow.length} accepted (${acceptedNow.join(', ')}) and ` +
        `${CANDIDATES.length - acceptedNow.length} refused — the same verdict from the regex and from the reader on ` +
        'every one',
    ),
    'the one thing #706 item 1 must not cost is a gate that moved while nobody was looking at it. It is two-sided ' +
      'because both directions are real defects: a widened A16 passes a 4.2 file through the whole gate, and a ' +
      'narrowed one refuses the `4.3.75-beta` that all twelve official example exports declare — which is blocker ' +
      'B2, and it is how this assertion failed rung 1 file 1 once already',
  );

  // --- the positive control --------------------------------------------------
  const emitted = spineGeneration(SPINE_VERSION);
  const controlProbes = [
    ...(emitted === null ? [`the version this tree emits, ${SPINE_VERSION}, is read as no generation at all`] : []),
    ...(emitted !== null && !(SPINE_GENERATIONS as readonly string[]).includes(emitted)
      ? [`${SPINE_VERSION} is read as ${emitted}, which is not one of the generations this module declares`]
      : []),
    ...(emitted !== null && A16_REGEX_BEFORE_THE_GENERATION_READER.test(SPINE_VERSION) !== (emitted === '4.3')
      ? [`${SPINE_VERSION} is read as ${emitted} and A16's own regex disagrees about it`]
      : []),
  ];
  const controlHeld = controlProbes.length === 0;
  say(
    'CONTROL_THE_VERSION_THIS_TREE_EMITS_IS_READ_AS_THE_GENERATION_ITS_OWN_GATE_DEMANDS',
    controlHeld,
    probeDetail(
      controlHeld,
      controlProbes,
      `\`SPINE_VERSION\` is ${SPINE_VERSION} and reads as generation ${String(emitted)}, one of ` +
        `${SPINE_GENERATIONS.join(', ')}`,
      (count) => `${count} thing(s) the live version does not satisfy:`,
    ),
    'every case above is about strings this repository does not emit, and a reader that answered null to all of ' +
      'them would pass every one. This is the live value — read off `compile.ts` rather than typed — and it is ' +
      'what `ingest` compares a foreign file against, so a null here would make the blocker below fire on rigc\'s ' +
      'own output',
  );

  return bad;
}

export { runGenerationSuite };
