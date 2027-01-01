import type ts from 'typescript-api';
import { probeDetail } from '../../support/report.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { RunTally } from '../run-tally.ts';
import type { TallyHarnessSources } from '../../support/harness-sources.ts';
import type { CorpusCaseVerdict } from '../../suites/core.ts';
import { scanCorpusFloors } from './core-floor-scan.ts';
import type { CorpusScan } from './corpus-scan.ts';
import type { TallyReporter } from './gutter.ts';

export interface CoreCorpusControls {
  corpusCaseVerdict(probes: readonly string[], floors: ReadonlySet<string>, hole: string | null): CorpusCaseVerdict;
  corpusHoleLines(name: string, probes: readonly string[]): string[];
  CORE_CORPUS_CASES: readonly { name: string; verdict: CorpusCaseVerdict; absent: boolean }[];
  coreSuiteSourcePlant(body: string): TallyHarnessSources;
  coreCorpusReading(cases: ReadonlyArray<{ name: string; verdict: CorpusCaseVerdict }>): string;
  findTallySuiteFunction(sources: TallyHarnessSources, name: string): ts.FunctionDeclaration | undefined;
}

export function checkCoreCorpus(
  live: RunTally,
  harnessSources: TallyHarnessSources,
  corpus: Pick<CorpusScan, 'readers' | 'silent'>,
  holeWord: string,
  say: TallyReporter,
  { corpusCaseVerdict, corpusHoleLines, CORE_CORPUS_CASES, coreSuiteSourcePlant, coreCorpusReading, findTallySuiteFunction }: CoreCorpusControls,
): void {
  // --- TY22: the core suite names an absent corpus as a HOLE, and a present corpus that reaches nothing stays a FAIL --
  //
  // Issue #1004. `TY20` held that every corpus suite CARRIES the HOLE sentence,
  // and the core suite did — while four of its controls printed FAIL with the
  // corpus absent, one of them with "HOLE" inside its own FAIL line, and the run
  // exited 1 where every other corpus suite leaves it green with its holes
  // listed. A sentence in the suite is not a verdict of the case.
  //
  // ⚠️ Not a child run with the corpus hidden. The core suite alone is about a
  // minute on CI and longer here, and a child run would pay it again on every
  // run while hiding the corpus through a hook this file does not have. So the
  // rule is held in three pieces that a run can afford, each planted:
  //   1. the verdict, on miniatures of the six states — the two a corpus decides
  //      apart (a floor unmet with it present is FAIL, absent is HOLE) and the
  //      one it must not rescue (a real fault beside a floor, absent, is FAIL);
  //   2. what a HOLE prints, observed by a tally: a SKIP and the HOLE sentence,
  //      no PASS or FAIL line — so a HOLE is never counted as a pass anywhere;
  //   3. the suite's source: every floor goes through `corpusFloor` and every
  //      control holding one reports through `sayCorpus`, so a floor written
  //      the old way — which is how the four arrived — is named here on every
  //      machine, corpus or not, rather than on the next run without one.
  // And the live half reads this run: with `examples/` on disk no core control
  // may print a HOLE, and without it the ones that did are named below.
  const FLOOR = 'no compared row draws under a clip, so the gate held nothing';
  const DIFF = 'gallery/planted: setup.clipped DIFF — a vertex moved';
  const NOTE = 'HOLE: no /planted/examples — run `bun run fetch-examples`; the editor exports are not in these recipes';
  const floors: ReadonlySet<string> = new Set([FLOOR]);
  const states: Array<[string, string[], string | null, CorpusCaseVerdict]> = [
    ['green, corpus present', [], null, 'PASS'],
    ['green, corpus absent', [], NOTE, 'PASS'],
    ['a floor unmet, corpus present', [FLOOR], null, 'FAIL'],
    ['a floor unmet, corpus absent', [FLOOR], NOTE, 'HOLE'],
    ['a floor and a DIFF, corpus absent', [FLOOR, DIFF], NOTE, 'FAIL'],
    ['a DIFF alone, corpus absent', [DIFF], NOTE, 'FAIL'],
  ];
  const verdictProbes = states.flatMap(([label, probes, hole, want]) => {
    const got = corpusCaseVerdict(probes, floors, hole);
    return got === want ? [] : [`${label}: ${got}, where ${want} belongs`];
  });

  const holeTally = new RunTally();
  const holeLines = corpusHoleLines('ZZ01_A_PLANTED_CONTROL', [FLOOR]);
  for (const line of holeLines) holeTally.observe(line);
  const lineProbes = [
    ...(holeTally.total === 0 ? [] : [`a HOLE printed ${holeTally.total} PASS or FAIL line(s), so it would be counted as a case`]),
    ...((holeTally.gutter.get('SKIP') ?? 0) === 1 ? [] : [`a HOLE printed ${holeTally.gutter.get('SKIP') ?? 0} SKIP line(s), not one`]),
    ...(holeLines.some((line) => line.includes(`This is a ${holeWord} in this run, not a pass`)) ? [] : ['a HOLE does not print the sentence every corpus suite prints']),
    ...(holeLines.some((line) => line.includes(FLOOR)) ? [] : ['a HOLE does not name the floor it left unmet']),
  ];

  const floorScan = (sources: TallyHarnessSources, suite: string) =>
    scanCorpusFloors(findTallySuiteFunction(sources, suite), suite);
  const miniature = (body: string): string => `function aSuite(): number {\n  {\n    const probes: string[] = [];\n${body}\n  }\n  return 0;\n}\n`;
  const floorMiniature = (text: string, suite: string) => floorScan(new Map([['selftest.ts', text]]), suite);
  const routed = floorMiniature(miniature("    probes.push(corpusFloor('x'));\n    sayCorpus('ZZ01_A', probes, 'c', 'w');"), 'aSuite');
  const oldPush = floorMiniature(miniature("    probes.push(`x${examplesHole === null ? '' : examplesHole}`);\n    say('ZZ01_A', probes.length === 0, 'd', 'w');"), 'aSuite');
  const plainSay = floorMiniature(miniature("    probes.push(corpusFloor('x'));\n    say('ZZ01_A', probes.length === 0, 'd', 'w');"), 'aSuite');
  // Issue #1133: a control kept in the parent sits under `if (parent)`, and a unit's inside `unit(…)`; a floor reported through plain say is named in each.
  const wrapped = (open: string, close: string): string =>
    `function aSuite(): number {\n  ${open}\n    const probes: string[] = [];\n    probes.push(corpusFloor('x'));\n    say('ZZ01_A', probes.length === 0, 'd', 'w');\n  ${close}\n  return 0;\n}\n`;
  const shapes: Array<[string, string, string]> = [
    ['under if (parent)', 'if (parent) {', '}'],
    ['inside a unit of one control', "unit('ZZ01', () => {", '});'],
    ['inside a group of units', "unit('ZZ01+ZZ02', () => {\n  {", '}\n  });'],
  ];
  const shapeProbes = shapes.flatMap(([label, open, close]) => {
    const read = floorMiniature(wrapped(open, close), 'aSuite');
    return read.problems.length === 1 && read.floors === 1 ? [] : [`a floor reported through plain say ${label} read as ${read.floors} floor(s) and [${read.problems.join('; ')}]`];
  });
  const goodFloor = "    probes.push(corpusFloor('x'));\n    sayCorpus('ZZ01_A', probes, 'c', 'w');";
  const movedRouted = floorScan(coreSuiteSourcePlant(goodFloor), 'runCoreSuite');
  const movedPlain = floorScan(coreSuiteSourcePlant(goodFloor.replace('sayCorpus(', 'say(')), 'runCoreSuite');
  const real = floorScan(harnessSources, 'runCoreSuite');
  const scanProbes = [
    ...(movedRouted.floors === 1 && movedRouted.problems.length === 0 && movedPlain.floors === 1 &&
      movedPlain.problems.length === 1 && movedPlain.problems[0].includes('selftest/suites/core.ts:')
      ? []
      : [`a moved core control reported ${movedRouted.floors} floor(s) and [${movedRouted.problems}] before changing its reporter, ${movedPlain.floors} and [${movedPlain.problems}] after`]),
    ...(routed.problems.length === 0 && routed.floors === 1 ? [] : [`a floor routed through both helpers read as ${routed.floors} floor(s) and [${routed.problems.join('; ')}]`]),
    ...(oldPush.problems.length === 1 ? [] : [`a floor pushed with the hole note by hand read as [${oldPush.problems.join('; ')}]`]),
    ...(plainSay.problems.length === 1 ? [] : [`a floor reported through plain say read as [${plainSay.problems.join('; ')}]`]),
    ...shapeProbes,
    ...real.problems.map((p) => `runCoreSuite: ${p}`),
    ...floorProbes([[real.floors, 1, `${real.floors} corpus floor(s) were found in runCoreSuite`]], 'a scan that stopped matching would report the suite clean over nothing'),
  ];

  const coreRan = live.blocks.some((b) => b.key === 'core' && b.ran);
  const corpusAbsent = CORE_CORPUS_CASES.some((c) => c.absent);
  const onDiskHoles = CORE_CORPUS_CASES.filter((c) => !c.absent && c.verdict === 'HOLE').map((c) => c.name.split('_')[0]);
  const liveProbes = [
    ...(coreRan && CORE_CORPUS_CASES.length === 0 ? ['the core suite ran and no control reported through sayCorpus'] : []),
    ...(onDiskHoles.length > 0 ? [`with examples/ on disk, [${onDiskHoles.join(', ')}] printed a HOLE, where an unmet floor is a FAIL`] : []),
    ...(CORE_CORPUS_CASES.some((c) => c.absent !== corpusAbsent) ? ['the core controls disagree on whether the corpus is absent'] : []),
    ...(corpus.readers.has('runCoreSuite') && !corpus.silent.includes('runCoreSuite') ? [] : ['TY20 does not list runCoreSuite as a corpus suite that reports its absence']),
  ];
  const liveWords = !coreRan
    ? 'the core suite did not run in this run, so the live half read nothing'
    : `this run, with examples/ ${corpusAbsent ? 'absent' : 'on disk'}: ${coreCorpusReading(CORE_CORPUS_CASES)}`;

  const ty22Probes = [...verdictProbes, ...lineProbes, ...scanProbes, ...liveProbes];
  const ty22Held = ty22Probes.length === 0;
  say(
    'TY22_THE_CORE_SUITE_NAMES_AN_ABSENT_CORPUS_AS_A_HOLE_AND_KEEPS_A_PRESENT_CORPUS_THAT_REACHES_NOTHING_A_FAIL',
    ty22Held,
    probeDetail(
      ty22Held,
      ty22Probes,
      `the verdict on ${states.length} miniature states — a floor unmet is FAIL with the corpus present and HOLE ` +
        'without it, and a DIFF beside it is FAIL either way; a HOLE prints one SKIP line and the HOLE sentence and no ' +
        `case line; runCoreSuite writes ${real.floors} corpus floor(s), every one through corpusFloor inside a control ` +
        'reporting through sayCorpus, while a floor pushed with the hole note by hand and one reported through plain ' +
        `say are each named, the second at the top level, ${shapes.map(([label]) => label).join(', ').replace(/, ([^,]*)$/, ' and $1')}; a reporter changed in the moved suite is named at ${movedPlain.problems[0]}; TY20 lists runCoreSuite; ${liveWords}`,
    ),
    'issue #1004: two states printed the same FAIL — a corpus on the machine that reaches nothing, which is the ' +
      "tree's fault, and a corpus not on the machine, which is the run's state and a HOLE in every other corpus " +
      "suite. The plants are two-sided on purpose: a helper that turned every absent-corpus FAIL into a HOLE would " +
      'hide a gallery row reading DIFF on a fresh clone, and one that ignored the corpus would put the fresh ' +
      "clone's run back at exit 1",
  );
}
