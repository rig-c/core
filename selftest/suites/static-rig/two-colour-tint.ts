import { docSlotKeysTwin } from '../../support/document-timeline-probes.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import { gateProbeArtifacts } from '../../support/probe-build.ts';
import type { ProbeDirs } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import type { validate } from '../../support/supplier-journal.ts';
import { SKIP_NO_TWO_COLOR_TINT } from '../../../src/validate.ts';
import type { StaticRigCaseReporter } from './static-pose.ts';

function runTwoColourTintCases(dirs: ProbeDirs, say: StaticRigCaseReporter): void {
  // --- S66-S70: the two-colour tint read back off the runtime (issue #690) ---
  //
  // ⭐ `A43_TWO_COLOR_TINT_LOADS_AND_POSES_AS_WRITTEN` is here rather than in the
  // rig-spec suite because two of the three shapes it names **cannot be
  // compiled**: `compile.ts` refuses an `rgba2` timeline on a slot with no
  // `dark`, and it writes `dark` through `channelHex`, so a malformed one can
  // only arrive in a file rigc did not write. This suite already owns the
  // machinery for that — `gateProbeArtifacts` breaks the emitted skeleton and
  // gates THAT — and a rule about foreign data has to be measured on foreign
  // data or it is a rule about the emitter.
  //
  // 🚨 What the three shapes have in common is that the parser is happy with all
  // of them. `getValue(slotMap, "dark", null)` then `if (dark)` drops a falsy
  // value without a word; `Color.setFromString` slices fixed offsets and stores
  // whatever `parseInt` returns; and a slot with no dark colour allocates none,
  // which `RGBA2Timeline` writes into anyway. The last is the sharpest, because
  // the file loads and the THROW happens in the consumer's player.
  const DARK = 'A43_TWO_COLOR_TINT_LOADS_AND_POSES_AS_WRITTEN';
  const twoColour = writeProbeRig({
    slots: [
      { name: 'block', bone: 'block', attachment: 'block', dark: '204060' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
    ],
  });
  // Exact fifths again, so every channel is a whole byte and the hex below is
  // the spec's arithmetic rather than a rounding restated here.
  const tintMotion = {
    ...STATIC_MOTION,
    animations: {
      flash: {
        duration: 0.5,
        loop: false,
        tracks: [
          {
            slot: 'block',
            property: 'rgba2',
            keys: [
              { t: 0, v: [1, 1, 1, 1, 0, 0, 0] },
              { t: 0.5, v: [1, 0.8, 0.6, 1, 1, 0.4, 0.2] },
            ],
          },
        ],
      },
    },
  };
  /** The forged skeleton's rgba2 keys, so a plant can reach into one. */
  const rgba2KeysOf = (skeleton: Record<string, unknown>): Array<Record<string, unknown>> => {
    const animations = skeleton.animations as Record<string, { slots?: Record<string, Record<string, unknown[]>> }>;
    return (animations?.flash?.slots?.block?.rgba2 ?? []) as Array<Record<string, unknown>>;
  };
  const slotsOf = (skeleton: Record<string, unknown>): Array<Record<string, unknown>> =>
    (skeleton.slots ?? []) as Array<Record<string, unknown>>;
  const detailsOf = (report: ReturnType<typeof validate>, assertion: string): string[] =>
    report.failures.filter((f) => f.assertion === assertion).map((f) => f.detail);

  const correct = gateProbe(twoColour, tintMotion);
  say(
    'CONTROL_A_CORRECT_TWO_COLOUR_RIG_IS_GREEN_AND_A43_MEASURED_IT',
    correct.failures.length === 0 && correct.passed.includes(DARK),
    correct.failures.length === 0
      ? `A43 ${correct.passed.includes(DARK) ? 'ran and held' : 'did NOT run'} on a rig with 1 dark slot and ` +
        `1 rgba2 timeline; ${correct.passed.length} assertion(s) passed, ${correct.skipped.length} skipped`
      : `[${correct.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'the positive control the four plants below are worth nothing without, and it is not only about A43: this is ' +
      'the first rig in this file that keys a two-colour tint at all, so a green here is also the statement that ' +
      'an `rgba2` timeline reaches the gate without any other rule objecting to it',
  );

  const wrongSetup = gateProbeArtifacts(
    twoColour,
    tintMotion,
    (skeleton) => {
      const slots = slotsOf(skeleton);
      slots[0].dark = '4020';
      slots[1].dark = '';
    },
    'spine',
    // The same two slots' `dark`, in the document (issue #1025, cut 4c-3).
    {
      forge: (doc) => {
        const slots = doc.slots as Array<Record<string, unknown>>;
        slots[0].dark = '4020';
        slots[1].dark = '';
      },
    },
  );
  const setupDetails = detailsOf(wrongSetup, DARK);
  const setupProbes = [
    ...(setupDetails.some((d) => d.includes('slot "block" states dark "4020"') && d.includes('not six hex digits'))
      ? []
      : ['the short hex on slot "block" is not named with what is wrong with it']),
    ...(setupDetails.some((d) => d.includes('slot "marker" states dark ""') && d.includes('holds no dark colour for it at all'))
      ? []
      : ['the empty dark on slot "marker" is not named as a value the parser dropped']),
    ...(correct.failures.some((f) => f.assertion === DARK) ? ['the unplanted rig fails A43 too, so this plant proves nothing'] : []),
  ];
  const setupHeld = setupProbes.length === 0;
  say(
    'S66_A_SETUP_DARK_THE_PARSER_DOES_NOT_LOAD_AS_WRITTEN_IS_REFUSED_BY_NAME',
    setupHeld,
    probeDetail(
      setupHeld,
      setupProbes,
      setupDetails.join('\n          '),
      (count) => `${count} of the two ways a setup dark goes missing were not named:`,
    ),
    'two plants because the parser loses the value two different ways and only one of them leaves a trace: a ' +
      'short hex stores NaN in a channel, and an empty string is dropped by a truthiness test so the slot ends ' +
      'up with no dark colour at all — which is indistinguishable, from inside the loaded skeleton, from a rig ' +
      'that never wrote the field. The FILE is what distinguishes them, which is why this clause reads the raw ' +
      'JSON and the runtime and compares the two',
  );

  const nanKey = gateProbeArtifacts(
    twoColour,
    tintMotion,
    (skeleton) => {
      rgba2KeysOf(skeleton)[1].dark = 'zz6633';
    },
    'spine',
    // The same key's dark colour, in the document (issue #1025, cut 4c-3).
    docSlotKeysTwin('flash', 'block', 'rgba2', (keys) => void (keys[1].dark = 'zz6633')),
  );
  const nanDetails = detailsOf(nanKey, DARK);
  const nanProbes = [
    ...(nanDetails.some((d) => d.includes('rgba2 (t=0.5)') && d.includes('"zz6633"') && d.includes('NaN'))
      ? []
      : ['A43 does not name the key, its spelling and the NaN the runtime poses from it']),
    ...(nanKey.failures.some((f) => f.assertion === 'A10_NO_NAN_AFTER_STEPPING' && f.detail.includes('dark colour is non-finite'))
      ? []
      : ['A10 does not report the non-finite dark colour its own stepping walked through']),
  ];
  const nanHeld = nanProbes.length === 0;
  say(
    'S67_AN_RGBA2_KEY_WHOSE_DARK_CHANNEL_IS_NAN_IS_NAMED_BY_A43_AND_BY_A10',
    nanHeld,
    probeDetail(
      nanHeld,
      nanProbes,
      [...nanDetails, ...detailsOf(nanKey, 'A10_NO_NAN_AFTER_STEPPING')].join('\n          '),
      (count) => `${count} rule(s) that should have seen the NaN and did not:`,
    ),
    'both halves are the case. A10 already stepped every animation and read the slot COLOUR for NaN, and the ' +
      'dark one was outside that loop for no reason but that nothing emitted one — so this is the extension ' +
      'measured rather than asserted. A43 is what makes the report usable: A10 says a colour is non-finite, and ' +
      'A43 says which key, what it spells, and what the runtime made of it',
  );

  const orphanTimeline = gateProbeArtifacts(
    twoColour,
    tintMotion,
    (skeleton) => {
      delete slotsOf(skeleton)[0].dark;
    },
    'spine',
    // The same slot's `dark` taken out of the document (issue #1025, cut 4c-3).
    { forge: (doc) => void delete (doc.slots as Array<Record<string, unknown>>)[0].dark },
  );
  const orphanDetails = detailsOf(orphanTimeline, DARK);
  const orphanProbes = [
    ...(orphanDetails.some((d) => d.includes('slot "block" declares no setup "dark"') && d.includes('throws instead of tinting'))
      ? []
      : ['A43 does not name the pairing the runtime cannot pose']),
    ...(orphanDetails.every((detail) => !detail.startsWith('threw:'))
      ? []
      : ['A43 threw on this skeleton instead of reporting it — the guard that keeps it off an unposable animation did not hold']),
  ];
  const orphanHeld = orphanProbes.length === 0;
  say(
    'S68_AN_RGBA2_TIMELINE_ON_A_SLOT_WITH_NO_DARK_IS_A_NAMED_FAILURE_AND_NOT_A_THROW',
    orphanHeld,
    probeDetail(
      orphanHeld,
      orphanProbes,
      [...orphanDetails, ...detailsOf(orphanTimeline, 'A10_NO_NAN_AFTER_STEPPING')].join('\n          '),
      (count) => `${count} thing(s) the report did not do:`,
    ),
    'the shape the compiler refuses outright, arriving as a file rigc did not write — and the second clause is ' +
      'the one worth having. Before A43 this skeleton was already red, through `A10_NO_NAN_AFTER_STEPPING: ' +
      'threw: null is not an object (evaluating \'dark.r = …\')`: a true verdict naming neither the slot nor the ' +
      'timeline nor anything an author could act on. A43 has to name it WITHOUT throwing itself, which is why it ' +
      'works out which animations it cannot pose before it poses any. ⚠️ A10 still throws here and is deliberately ' +
      'left to — the detail printed above is its own line — because the alternative is teaching one rule about a ' +
      'construct that is not its subject: A10 steps every animation of every skeleton, and a guard for this ' +
      'pairing would be the first of an open list. The report now carries both, and one of them says what to do',
  );

  const plain = gateProbe(dirs, STATIC_MOTION);
  const plainSkip = plain.skipped.find((s) => s.assertion === DARK);
  say(
    'S69_A43_SKIPS_A_RIG_THAT_CARRIES_NO_TWO_COLOUR_TINT_AT_ALL',
    plainSkip !== undefined && plainSkip.reason === SKIP_NO_TWO_COLOR_TINT && !plain.passed.includes(DARK),
    `${plainSkip ? `skipped: ${plainSkip.reason}` : 'A43 looked at a rig with neither half of the tint and called that a pass'}` +
      `; A43 ${plain.passed.includes(DARK) ? 'is ALSO in `passed`' : 'is in no pass list'}`,
    'the subject is a construct almost no rig carries — no gallery example, no film, no editor export in the ' +
      'corpus declares a dark colour — so a rule that passed vacuously here would print green on every build in ' +
      'this repository while having read nothing. The reason is compared against the exported constant rather ' +
      'than quoted, so a SKIP for some other subject cannot satisfy it',
  );

  const policy = gateProbe(twoColour, tintMotion, 'rig-play');
  const a12 = detailsOf(policy, 'A12_NO_DARK_COLOR');
  const a12Probes = [
    ...(a12.some((d) => d.includes('slot "block" declares a dark colour')) ? [] : ['A12 does not name the slot field']),
    ...(a12.some((d) => d.includes('two-colour timeline "rgba2"')) ? [] : ['A12 does not name the rgba2 timeline']),
    ...(correct.profileSkipped.some((p) => p.assertion === 'A12_NO_DARK_COLOR' && p.kind === 'renderer')
      ? []
      : ['A12 is not reported as a renderer-profile exclusion under `spine`, which is the profile `build` runs']),
  ];
  const a12Held = a12Probes.length === 0;
  say(
    'S70_THE_RENDERER_PROFILE_STILL_REFUSES_BOTH_HALVES_OF_WHAT_BUILD_NOW_EMITS',
    a12Held,
    probeDetail(
      a12Held,
      a12Probes,
      `${a12.length} A12 failure(s) under \`rig-play\`: ${a12.join('; ')}. Under \`spine\`, A12 is PROF`,
      (count) => `${count} thing(s) the profile split did not do:`,
    ),
    'the clause that keeps emitting and refusing from contradicting each other. A12 is filed `renderer` in ' +
      '`ASSERTION_KIND`, so it states what ONE renderer drops rather than what is wrong — and `build` runs ' +
      '`--profile spine`, where it never executes. The third probe is the load-bearing one: if A12 were ' +
      '`validity` this landing would have made every two-colour rig unbuildable, and the first two clauses ' +
      'would look exactly the same',
  );
}

export { runTwoColourTintCases };
