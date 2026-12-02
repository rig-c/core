import { probeDetail, reportCase } from '../support/report.ts';

interface PartialTally {
  readonly only: ReadonlySet<string> | null;
  readonly shard: { readonly i: number; readonly n: number } | null;
  readonly blocks: readonly unknown[];
  readonly skipped: readonly { readonly key: string }[];
  readonly everyBlock: readonly unknown[];
  readonly gutter: ReadonlyMap<string, number>;
  readonly total: number;
  readonly parts: readonly unknown[];
  observe(line: string): void;
  of(key: string, suite: () => number, reads: { live: boolean }): number;
}

interface RunVerdict {
  code: 1 | 2;
  lines: string[];
}

interface PartialRunReferences<Tally extends PartialTally> {
  RunTally: new (only: ReadonlySet<string> | null) => Tally;
  tallyFaults: (
    blocks: Tally['everyBlock'],
    gutter: ReadonlyMap<string, number>,
    controls: number,
    parts: Tally['parts'],
  ) => string[];
  onlyRefusal: (tally: Tally) => RunVerdict | null;
  partialVerdict: (tally: Tally) => RunVerdict | null;
}

/**
 * `--only` against a miniature run of three suites, and the live run against
 * the full run it claims to be (issue #937).
 *
 * The miniature is driven through a real `RunTally` with `console.log` routed
 * into it the way `main` routes it, for `TY15`'s reason: the skip is a thing
 * the tally PRINTS and then counts, and a table of synthetic blocks would
 * assert the count without the printing.
 */
export function runPartialRunSuite<RunTally extends PartialTally>(
  live: RunTally,
  { RunTally, tallyFaults, onlyRefusal, partialVerdict }: PartialRunReferences<RunTally>,
): number {
  console.log('\n── a partial run cannot read as green (issue #937) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const KEYS = ['alpha', 'beta', 'gamma'];
  const miniature = (only: ReadonlySet<string> | null, failing: string | null = null, live: string | null = null): {
    tally: RunTally;
    called: string[];
    lines: string[];
  } => {
    const tally = new RunTally(only);
    const called: string[] = [];
    const lines: string[] = [];
    const real = console.log;
    console.log = (...args: unknown[]): void => {
      const line = args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' ');
      lines.push(line);
      tally.observe(line);
    };
    try {
      for (const key of KEYS) {
        tally.of(key, () => {
          called.push(key);
          console.log(`\n── ${key} ──`);
          return reportCase(`PROBE_${key}`, key !== failing, 'a detail line', 'an origin line');
        }, { live: key === live });
      }
    } finally {
      console.log = real;
    }
    return { tally, called, lines };
  };
  const skipLine = (key: string): string => `  SKIP  ${key}: not run — --only`;
  const lastLine = (verdict: RunVerdict | null): string => verdict?.lines[verdict.lines.length - 1] ?? 'no verdict';

  // --- RT01: a partial run skips every suite it was not given, by name -------
  const partial = miniature(new Set(['beta']));
  const partialFloor = tallyFaults(partial.tally.everyBlock, partial.tally.gutter, partial.tally.total, partial.tally.parts);
  const partialEnd = partialVerdict(partial.tally);
  const rt01Probes = [
    ...(partial.called.join() === 'beta' ? [] : [`the suites actually called were [${partial.called.join(', ')}], not [beta]`]),
    ...['alpha', 'gamma']
      .filter((key) => !partial.lines.includes(skipLine(key)))
      .map((key) => `"${key}" printed no line "${skipLine(key).trim()}"`),
    ...(partial.lines.some((line) => line.startsWith('  PASS  PROBE_beta')) ? [] : ['the named suite\'s case line is not in the output']),
    ...(partialFloor.length === 0 ? [] : [`the floor faulted: ${partialFloor.join('; ')}`]),
    ...(partialEnd?.code === 2 ? [] : [`the run would exit ${partialEnd?.code ?? 'through the full summary'}, not 2`]),
    ...(lastLine(partialEnd).includes('PARTIAL') && lastLine(partialEnd).includes('[alpha, gamma]')
      ? []
      : [`the last line does not say partial and name [alpha, gamma]: ${lastLine(partialEnd)}`]),
    ...(onlyRefusal(partial.tally) === null ? [] : ['a name the run registers was refused']),
  ];
  say(
    'RT01_A_PARTIAL_RUN_SKIPS_EVERY_UNNAMED_SUITE_BY_NAME_AND_EXITS_2_WHEN_GREEN',
    rt01Probes.length === 0,
    probeDetail(
      rt01Probes.length === 0,
      rt01Probes,
      `--only beta over [${KEYS.join(', ')}] called [${partial.called.join(', ')}], printed ` +
        `${partial.tally.skipped.length} SKIP section(s) the floor accepts, and ends with exit ${partialEnd?.code ?? 'none'} ` +
        `on: ${lastLine(partialEnd)}`,
    ),
    'a green over the suites a caller named is true of those suites only, so the one exit it may not have is 0 and ' +
      'the one line it may not print is the summary, whose shape is a statement about the whole tree',
  );

  // --- RT02: a named suite that fails is still red, and still partial -------
  const red = miniature(new Set(['beta']), 'beta');
  const redEnd = partialVerdict(red.tally);
  say(
    'RT02_A_NAMED_SUITE_THAT_FAILS_IN_A_PARTIAL_RUN_EXITS_1_AND_STILL_SAYS_PARTIAL',
    redEnd?.code === 1 && redEnd.lines[0] === 'rigc selftest: 1 control(s) failed' && lastLine(redEnd).includes('PARTIAL'),
    `the same run with PROBE_beta failing ends with exit ${redEnd?.code ?? 'none'} on ` +
      `[${redEnd?.lines.join(' | ') ?? 'nothing'}]`,
    'a failure found in part is a failure in the whole, so red is the one verdict a partial run can give about the ' +
      'tree; it keeps the partial sentence so the failures counted are not read as every failure there is',
  );

  // --- RT03: a name the run does not register is refused, with the registry --
  const typo = miniature(new Set(['beta', 'delta']));
  const typoEnd = onlyRefusal(typo.tally);
  say(
    'RT03_A_SUITE_NAME_THE_RUN_DOES_NOT_REGISTER_IS_REFUSED_WITH_THE_REGISTRY',
    typoEnd?.code === 2 &&
      typoEnd.lines[0].includes('"delta"') &&
      !typoEnd.lines[0].includes('"beta"') &&
      typoEnd.lines.some((line) => line.endsWith(`in the order it runs them: ${KEYS.join(', ')}`)),
    `--only beta,delta is refused with exit ${typoEnd?.code ?? 'none'}: [${typoEnd?.lines.join(' | ') ?? 'not refused'}]`,
    'an unknown name read as "nothing to run" would turn a typo into a run that skipped the one suite its caller ' +
      'wanted, and a refusal without the list sends the caller to read `main` for the spelling',
  );

  // --- RT04: the flag's existence changes nothing about the full run --------
  const full = miniature(null);
  const longhand = miniature(new Set(KEYS));
  const rt04Probes = [
    ...(full.called.join() === KEYS.join() ? [] : [`the full miniature called [${full.called.join(', ')}]`]),
    ...(full.tally.skipped.length === 0 && longhand.tally.skipped.length === 0 ? [] : ['a full run skipped a suite']),
    ...(partialVerdict(full.tally) === null && onlyRefusal(full.tally) === null ? [] : ['the run without --only ends through the partial path']),
    ...(partialVerdict(longhand.tally) === null && onlyRefusal(longhand.tally) === null
      ? []
      : ['--only naming every suite ends through the partial path rather than the full summary']),
    ...(full.lines.join('\n') === longhand.lines.join('\n') && JSON.stringify(full.tally.blocks) === JSON.stringify(longhand.tally.blocks)
      ? []
      : ['--only naming every suite printed or tallied differently from no flag at all']),
    ...(live.only !== null || live.shard !== null || live.skipped.length === 0 ? [] : [`the live full run skipped [${live.skipped.map((one) => one.key).join(', ')}]`]),
  ];
  say(
    'RT04_THE_FULL_RUN_IS_THE_SAME_RUN_WITH_THE_FLAG_ABSENT_OR_NAMING_EVERY_SUITE',
    rt04Probes.length === 0,
    probeDetail(
      rt04Probes.length === 0,
      rt04Probes,
      `no flag and --only ${KEYS.join(',')} print the same ${full.lines.length} line(s), tally the same blocks, skip ` +
        'nothing and end through the full summary; the live run is ' +
        (live.shard !== null
          ? `shard ${live.shard.i}/${live.shard.n}, with ${live.skipped.length} suite(s) left to the other shards and the merge`
          : live.only === null
            ? `full, with ${live.skipped.length} suite(s) skipped`
            : `partial (--only ${[...live.only].join(',')})`),
    ),
    'the negative control RT01 needs: a harness that skipped or went partial on every run would pass RT01 and ' +
      'fail here, and the live half is what says the run reading this line is the one its summary describes',
  );

  // --- RT05: a suite that reads the run is not run over an empty one --------
  const alone = miniature(new Set(['gamma']), null, 'gamma');
  const paired = miniature(new Set(['alpha', 'gamma']), null, 'gamma');
  const aloneSkip = alone.lines.find((line) => line.startsWith('  SKIP  gamma:')) ?? 'no SKIP line';
  const rt05Probes = [
    ...(alone.called.length === 0 ? [] : [`named alone, the live suite was called anyway: [${alone.called.join(', ')}]`]),
    ...(aloneSkip.includes('measures the run it is part of') ? [] : [`its SKIP line does not give the reason: ${aloneSkip}`]),
    ...(lastLine(partialVerdict(alone.tally)).includes('[alpha, beta, gamma]') ? [] : ['the partial line does not list it as not run']),
    ...(paired.called.join() === 'alpha,gamma' ? [] : [`named after "alpha" it was not run: [${paired.called.join(', ')}]`]),
  ];
  say(
    'RT05_A_SUITE_THAT_MEASURES_THE_RUN_IS_SKIPPED_BY_NAME_WHEN_NOTHING_RAN_BEFORE_IT',
    rt05Probes.length === 0,
    probeDetail(
      rt05Probes.length === 0,
      rt05Probes,
      `--only gamma with gamma reading the run calls [${alone.called.join(', ')}] and prints "${aloneSkip.trim()}"; ` +
        `--only alpha,gamma calls [${paired.called.join(', ')}]`,
    ),
    'measured before the rule: `--only run-tally` printed TY02 red and then threw out of TY08 with a stack trace, ' +
      'because both read the suites tallied before them and there were none — a crash is not a message, and the ' +
      'suite IS runnable once one earlier suite is named beside it',
  );

  return bad;
}
