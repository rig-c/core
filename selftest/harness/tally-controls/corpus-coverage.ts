import { probeDetail } from '../../support/report.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { tallyHarnessBindings } from '../tally-source.ts';
import { scanCorpusSuites, type CorpusScan } from './corpus-scan.ts';
import type { TallyReporter } from './gutter.ts';

export function checkCorpusCoverage(bindings: ReturnType<typeof tallyHarnessBindings>, holeWord: string, say: TallyReporter): CorpusScan {
  const corpus = scanCorpusSuites(bindings, holeWord);
  const ty20Probes = [
    ...corpus.unresolved.map((suite) => `the registered suite ${suite} has no declaration in the harness sources`),
    ...corpus.silent.map(
      (suite) =>
        `${suite} reaches a path built under \`examples/\` through ${(corpus.readers.get(suite) ?? []).join(', ')} and ` +
        'prints no HOLE, so an absent corpus takes its measurement down without a word',
    ),
    ...floorProbes(
      [
        [corpus.declarations, 1, `${corpus.declarations} top-level declaration(s) were read from the harness`],
        [corpus.registered.length, 1, `${corpus.registered.length} suite(s) were found registered with the tally`],
        [corpus.readers.size, 1, `${corpus.readers.size} registered suite(s) reach a path built under \`examples/\``],
      ],
      'a walk that stopped matching would report a clean tree over nothing at all',
    ),
  ];
  const ty20Held = ty20Probes.length === 0;
  say(
    'TY20_EVERY_SUITE_THAT_READS_THE_EXAMPLE_CORPUS_REPORTS_ITS_ABSENCE_AS_A_HOLE',
    ty20Held,
    probeDetail(
      ty20Held,
      ty20Probes,
      `${corpus.registered.length} suite(s) registered with the tally, ${corpus.readers.size} of which reach a path ` +
        `built under \`examples/\` — ${[...corpus.readers.keys()].sort().join(', ')} — and every one of them carries ` +
        'the HOLE sentence it prints when the corpus is not on disk',
    ),
    'this is what the header stopped counting: the list is printed by the run that derived it, so nothing states a ' +
      'number anybody has to trust. The floors are the two-sided half — the population comes off the registry and ' +
      'the corpus comes off path literals, and either scan going quiet would report every suite clean',
  );

  // --- TY21: the corpus scan planted, and the shapes it must not fault on ---
  //
  // On miniatures rather than the real file, for `TY11`'s reason. What they
  // carry is the one defect and the four ways a declaration is NOT it: the HOLE
  // printed, the corpus reached through a constant rather than in the body, the
  // directory named in order to be SKIPPED, and a registry the walk cannot find.
  const corpusMiniature = (declarations: string, body: string, registration: string): string =>
    [
      declarations,
      'function aSuite(): number {',
      body,
      '  return 0;',
      '}',
      'function main(): void {',
      `  ${registration}`,
      '}',
      '',
      'main();',
      '',
    ].join('\n');
  const REACHES = "  const dir = resolve(here, 'examples/6-arcs/export');\n  if (!existsSync(dir)) return 0;";
  const SAYS_SO = `\n  console.log('          ⚠️ This is a ${holeWord} in this run, not a pass.');`;
  const REGISTERED = "tally.of('a-suite', aSuite);";
  const scanOneCorpus = (text: string): CorpusScan => scanCorpusSuites(tallyHarnessBindings(new Map([['selftest.ts', text]])), holeWord);
  const silentPlant = scanOneCorpus(corpusMiniature('', REACHES, REGISTERED));
  const reportingPlant = scanOneCorpus(corpusMiniature('', REACHES + SAYS_SO, REGISTERED));
  const wrappedPlant = scanOneCorpus(corpusMiniature('', REACHES, "tally.of('a-suite', () => aSuite());"));
  const constantPlant = scanOneCorpus(
    corpusMiniature(
      "const PLANTED_CORPUS = resolve(here, 'examples/6-arcs/export');",
      '  if (!existsSync(PLANTED_CORPUS)) return 0;',
      REGISTERED,
    ),
  );
  const skippingPlant = scanOneCorpus(
    corpusMiniature('', "  for (const name of readdirSync(here)) if (name === 'examples') continue;", REGISTERED),
  );
  const unregisteredPlant = scanOneCorpus(corpusMiniature('', REACHES, "console.log('nothing was registered');"));
  const corpusRunner = "import { aSuite as moved } from './selftest/suites/a.ts';\nfunction main() { tally.of('a-suite', () => moved()); }\nfunction simulation() { tally.of('simulation-only', unbound); }\n";
  const movedSuite = (body: string): CorpusScan => scanCorpusSuites(tallyHarnessBindings(new Map([
    ['selftest.ts', corpusRunner],
    ['selftest/suites/a.ts', "import { pathForCorpus as pathFor } from '../helpers/corpus.ts';\nexport function aSuite() {\n  pathFor();\n" + body + '\n}\n'],
    ['selftest/helpers/corpus.ts', "export function pathForCorpus() { console.log('HOLE'); return resolve(here, 'examples'); }\n"],
    ['selftest_unrelated.ts', "export function pathFor() { return join(here, 'examples/unrelated'); }\n"],
  ])), holeWord);
  const movedSilent = movedSuite('');
  const movedReporting = movedSuite(SAYS_SO);
  const movedThrough = movedSilent.readers.get('aSuite')?.join();
  const ty21Probes = [
    ...(movedSilent.registered.join() === 'aSuite' && movedThrough === 'pathForCorpus' &&
      movedSilent.silent.join() === 'aSuite' && movedReporting.readers.get('aSuite')?.join() === movedThrough &&
      movedReporting.silent.length === 0 && movedSilent.unresolved.length === 0 && movedReporting.unresolved.length === 0
      ? []
      : [`the moved suite reached [${movedThrough ?? ''}] and reported these silent suites before and after adding its own HOLE: [${movedSilent.silent}], [${movedReporting.silent}]`]),
    ...(silentPlant.silent.join() === 'aSuite' ? [] : [`a suite building a corpus path with no HOLE was named [${silentPlant.silent.join(', ')}]`]),
    ...(reportingPlant.readers.size === 1 && reportingPlant.silent.length === 0
      ? []
      : [
          `the same suite with the HOLE sentence was read as ${reportingPlant.readers.size} reader(s) and ` +
            `${reportingPlant.silent.length} silent one(s)`,
        ]),
    ...(wrappedPlant.silent.join() === 'aSuite' ? [] : [`the arrow spelling of the registration was read as [${wrappedPlant.silent.join(', ')}]`]),
    ...(constantPlant.silent.join() === 'aSuite' && constantPlant.readers.get('aSuite')?.join() === 'PLANTED_CORPUS'
      ? []
      : [`the corpus reached through a constant was attributed to [${constantPlant.readers.get('aSuite')?.join(', ') ?? 'nothing'}]`]),
    ...(skippingPlant.readers.size === 0 && skippingPlant.registered.join() === 'aSuite'
      ? []
      : [`a suite naming \`examples\` only to skip it was read as ${skippingPlant.readers.size} corpus reader(s)`]),
    ...(unregisteredPlant.registered.length === 0 && unregisteredPlant.readers.size === 0
      ? []
      : [`a file registering no suite was read as ${unregisteredPlant.registered.length} registration(s)`]),
  ];
  const ty21Held = ty21Probes.length === 0;
  say(
    'TY21_A_SUITE_READING_THE_CORPUS_WITHOUT_A_HOLE_FAULTS_WHILE_ONE_THAT_SKIPS_IT_BY_NAME_DOES_NOT',
    ty21Held,
    probeDetail(
      ty21Held,
      ty21Probes,
      `a miniature suite resolving \`examples/6-arcs/export\` faults as [${silentPlant.silent.join(', ')}] and so does ` +
        `the same body registered through an arrow [${wrappedPlant.silent.join(', ')}] and the same path held in a ` +
        `constant [${constantPlant.silent.join(', ')}] via ${constantPlant.readers.get('aSuite')?.join(', ') ?? 'nothing'}; ` +
        `the same suite printing the HOLE sentence faults in no way (${reportingPlant.readers.size} reader(s), ` +
        `${reportingPlant.silent.length} silent), a suite naming \`examples\` only to SKIP it is no reader ` +
        `(${skippingPlant.readers.size}) while still being registered (${skippingPlant.registered.join(', ')}), and a ` +
        `file registering nothing reports ${unregisteredPlant.registered.length} registration(s) rather than a clean tree; ` +
        `the unchanged runner imports a suite reaching the corpus through ${movedThrough}; the suite is silent ` +
        `before and after adding its own HOLE: [${movedSilent.silent}], [${movedReporting.silent}]`,
    ),
    'the skipping case is the sharpest negative and the reason the scan wants a path BUILDER rather than the ' +
      "directory's name: `everySpec` walks this repository for its committed specs and steps over `examples` by " +
      'name, and a scan reading characters would enrol every suite that calls it. The constant case is the hop the ' +
      'real tree needs: most of the corpus suites hold the path in a constant declared nowhere near the body ' +
      'that reads it, so a walk stopping at the body would see almost none of them',
  );

  return corpus;
}
