import { codeCollisions, codeOf, prefixOpeningCollisions, type SuiteBlock } from '../tally-cases.ts';
import { probeDetail } from '../../support/report.ts';
import { RunTally } from '../run-tally.ts';
import type { TallyReporter } from './gutter.ts';

export function checkControlNames(live: RunTally, say: TallyReporter): void {
  // --- TY17: a code names one control, over the run so far ------------------
  //
  // 🚨 The hole this closes is the oldest kind in this file: a fact nothing
  // joined. Every number on a `SuiteBlock` is a COUNT, and no count can see that
  // `R10` was a rig-spec refusal in one suite and a skin comparison in another —
  // the tally was right about how many lines each suite printed while the names
  // on those lines pointed two ways. Measured on the tree #584 was raised
  // against: 38 codes named two controls each, through a green run, an unmoved
  // summary and a `CONTROL_PRISTINE_IS_GREEN` in every section.
  const codedSoFar = live.blocks.reduce((total, one) => total + one.names.filter((name) => codeOf(name) !== null).length, 0);
  const ty17Probes = codeCollisions(live.blocks);
  const ty17Held = ty17Probes.length === 0;
  say(
    'TY17_EVERY_CODE_THIS_RUN_HAS_PRINTED_NAMES_ONE_CONTROL',
    ty17Held,
    probeDetail(
      ty17Held,
      ty17Probes,
      `${codedSoFar} coded case line(s) across the ${live.blocks.length} suite(s) tallied so far, and each code is ` +
        'the name of exactly one control',
      (count) => `${count} code(s) name more than one control:`,
    ),
    'a code is what a red line hands a reader and what every document citing one of these writes down, so a code ' +
      'that answers to two controls sends that reader to the wrong file with nothing to tell them so. The live ' +
      'clause is the whole of it and it is not vacuous: this is the only assertion in this file that reads what a ' +
      'case line is CALLED rather than how many there were',
  );

  // --- TY18: a prefix is opened by one suite -------------------------------
  const ty18Probes = prefixOpeningCollisions(live.blocks);
  const ty18Held = ty18Probes.length === 0;
  say(
    'TY18_EVERY_PREFIX_THIS_RUN_HAS_PRINTED_IS_OPENED_BY_ONE_SUITE',
    ty18Held,
    probeDetail(
      ty18Held,
      ty18Probes,
      `every prefix across the ${live.blocks.length} suite(s) tallied so far has its lowest number minted by a ` +
        'single suite, so each namespace has one numbering authority',
      (count) => `${count} prefix(es) are opened by more than one suite:`,
    ),
    "the card #584 came from asked for *one prefix per suite*, and this tree refuses that for a correct reason: `M` " +
      'runs across three fixture profiles and `MR` across three mesh suites as ONE authority, numbering straight ' +
      'through the brackets. Excepting them needs a table of suite names, which is the thing this file exists not ' +
      'to have. Where the numbering STARTS separates the two shapes instead — one authority opens a prefix once, ' +
      'two authorities each open at 01 — and that is the precondition rather than the symptom, so it fires before ' +
      'the two namespaces have grown far enough for TY17 to see a clash',
  );

  // --- TY19: both halves, planted, and the four things they must NOT fault --
  //
  // 🔒 Driven through a real `RunTally` for `TY15`'s reason: a table of blocks
  // cannot see the wiring, and the wiring is new here — `names` is filled by
  // `observe` off the printed line, so a block built by hand would prove the two
  // helpers work over data nothing produces.
  const minted = (key: string, ...names: readonly string[]): SuiteBlock => {
    const wired = new RunTally();
    wired.of(key, () => {
      for (const name of names) wired.observe(`  PASS  ${name}`);
      return 0;
    });
    return wired.blocks[0];
  };
  const twoAuthorities = [minted('alpha', 'ZZ01_A_PLANTED_CONTROL', 'ZZ02_A_SECOND'), minted('beta', 'ZZ01_A_DIFFERENT_CONTROL', 'ZZ02_ANOTHER')];
  const oneAuthority = [minted('alpha', 'ZZ01_A_PLANTED_CONTROL', 'ZZ02_A_SECOND'), minted('beta', 'ZZ20_A_LATER_ONE', 'ZZ21_AND_ANOTHER')];
  const clashLater = [minted('alpha', 'ZZ01_A_PLANTED_CONTROL', 'ZZ20_ONE_NAME'), minted('beta', 'ZZ20_A_DIFFERENT_NAME')];
  const openedTwice = [minted('alpha', 'ZZ01_THE_VERY_SAME_CONTROL'), minted('beta', 'ZZ01_THE_VERY_SAME_CONTROL')];
  const oneControlManyData = [minted('alpha', 'ZZ01_ONE_CONTROL[first]', 'ZZ01_ONE_CONTROL[second]')];
  const roles = [minted('alpha', 'CONTROL_A_PLANTED_ROLE'), minted('beta', 'CONTROL_A_PLANTED_ROLE')];
  const plantedCodes = codeCollisions(twoAuthorities);
  const ty19Probes = [
    ...(twoAuthorities[0].names.length === 2 && twoAuthorities[0].names[0] === 'ZZ01_A_PLANTED_CONTROL'
      ? []
      : [`the plant did not reach the tally: the first probe recorded [${twoAuthorities[0].names.join(', ')}] rather than the two names it printed`]),
    ...(plantedCodes.length === 2 &&
    plantedCodes[0].includes('"ZZ01_A_PLANTED_CONTROL" in alpha') &&
    plantedCodes[0].includes('"ZZ01_A_DIFFERENT_CONTROL" in beta')
      ? []
      : [`two suites minting ZZ01 and ZZ02 under different names are not named with BOTH sides: ${plantedCodes.join('; ') || 'nothing'}`]),
    ...(prefixOpeningCollisions(twoAuthorities).length === 1 && prefixOpeningCollisions(twoAuthorities)[0].includes('(alpha, beta)')
      ? []
      : [`the same pair is not reported as one prefix opened twice: ${prefixOpeningCollisions(twoAuthorities).join('; ') || 'nothing'}`]),
    ...(codeCollisions(oneAuthority).length === 0 && prefixOpeningCollisions(oneAuthority).length === 0
      ? []
      : ['a prefix one suite opens and a second continues at 20 faulted, which is the shape `M` and `MR` legitimately have']),
    ...(codeCollisions(clashLater).length === 1 && prefixOpeningCollisions(clashLater).length === 0
      ? []
      : ['a clash away from the opening number is not TY17-only, so the two halves are not independent in that direction']),
    ...(codeCollisions(openedTwice).length === 0 && prefixOpeningCollisions(openedTwice).length === 1
      ? []
      : ['one control printed by two suites is not TY18-only, so the two halves are not independent in the other direction']),
    ...(codeCollisions(oneControlManyData).length === 0
      ? []
      : ['one control measured on two subjects was read as two controls sharing a code, which would make every parameterised suite a collision with itself']),
    ...(codeCollisions(roles).length === 0 && prefixOpeningCollisions(roles).length === 0
      ? []
      : ['a role name carrying no code faulted, and roles are printed by a dozen suites on purpose']),
  ];
  const ty19Held = ty19Probes.length === 0;
  say(
    'TY19_A_PLANTED_DUPLICATE_AND_A_PLANTED_SECOND_AUTHORITY_EACH_FAULT_WHILE_FOUR_LEGITIMATE_SHAPES_DO_NOT',
    ty19Held,
    probeDetail(
      ty19Held,
      ty19Probes,
      `the planted pair faults in both ways — ${plantedCodes.length} duplicate code(s) and ` +
        `${prefixOpeningCollisions(twoAuthorities).length} prefix(es) opened twice — while a continued namespace, a ` +
        'clash away from the opening, one control printed twice, a subject-parameterised control and a role name ' +
        'fault only where they should',
    ),
    'the negatives are the load-bearing half and each is a real shape in this tree rather than an invented one: `M` ' +
      'and `MR` continue a namespace across brackets, `IG00` prints one control over twelve data with the subject ' +
      'in brackets, and `CONTROL_…` is a role a dozen suites answer to. A rule that faulted on any of them would ' +
      'need a list of suites to excuse, and the list is the defect being gated for. The two independence clauses ' +
      'are why both halves are landed together: either one alone reports a tree the other would refuse',
  );
}
