import { refusal } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { parseMotionSpec } from '../../../src/motion.ts';
import { RIG_BONE_INHERIT, BONE_INHERIT_KNOWN } from '../../../src/rig.ts';
import { SEQUENCE_MODES } from '../../../src/timelines.ts';
import { join } from 'node:path';
import { type MotionProbes } from './probes.ts';

export function checkTrackModes({ dirs, base, beside, say }: MotionProbes): void {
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
}
