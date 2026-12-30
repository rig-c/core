import { UNIT_PEAKS_TAKEN, RunTally, originDurationFaults, wallSoFar } from './run-tally.ts';
import { gutterWord, type SuiteBlock } from './tally-cases.ts';
import {
  type UnitPeak,
  DURATION_LINE,
  type SuiteRss,
  suiteChildren,
  megabytes,
  durationLine,
  printedMemory,
  durationFaults,
  MEMORY_BASE_PATH,
  MEMORY_BASE_SPEC,
  MEMORY_BASE_SPEC_V2,
  MEMORY_BASE_SPEC_V1,
  MEMORY_MARGIN,
  CHILDREN_MARGIN,
  childrenBound,
  TY40_PLANT_OVER_MB,
  TY40_PLANT_LIMIT_MB,
  type MemoryBaseEntry,
  type MemoryBaseRow,
  type MemoryBase,
  bunLineOf,
  memoryRowName,
  memoryRuntimeName,
  memoryRowOf,
  memoryRowHole,
  memoryHoleLines,
  readMemoryBase,
  parseMemoryBase,
  memoryBaseText,
  highWaterOf,
  type SuiteChildrenHeld,
  childrenHeldText,
  childrenCeiling,
  memoryCeiling,
  ty26Verdict,
} from './tally-resources.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT } from '../support/root.ts';
import {
  type AllocateUnitSpec, type AllocateUnitValue, type UnitFootprint, footprintOf,
  type RunUnits, type ParallelUnit, type UnitResult, type UnitCalibration,
} from './unit-probe.ts';

export function checkTallyMemory(
  live: RunTally,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { JOBS, unitValues, maxRssScale, PROCESS_RESOURCE_USAGE, UNIT_DRIVER, inParallel, CALIBRATION_BYTES, spawnMaxRssScale }: {
    JOBS: number;
    unitValues(specs: readonly AllocateUnitSpec[], jobs: number): unknown[];
    maxRssScale(rawMaxRss: number, rssBytes: number): 1 | 1024 | null;
    PROCESS_RESOURCE_USAGE: (() => { maxRSS: number }) | null;
    UNIT_DRIVER: string;
    inParallel: RunUnits;
    CALIBRATION_BYTES: number;
    spawnMaxRssScale(calibration: UnitCalibration | undefined): { scale: 1 | 1024 | null; why: string };
  },
): void {
  // --- TY23: every suite this run called printed what it took ---------------
  //
  // Issue #1116. A duration is read back off the line the suite's section ends
  // with, for the reason every count here is: what a reader of the log sees is
  // the record, and a clock reading nobody printed is not one. Driven through a
  // real timed tally with `console.log` routed into it, because the line is a
  // thing the tally PRINTS and then reads, and a table of synthetic durations
  // would assert the reading without the printing.
  {
    const timedMiniature = (
      drop: string | null,
      unmeasured: string | null = null,
      rewrite: { key: string; edit: (line: string) => string } | null = null,
    ): { tally: RunTally; lines: string[] } => {
      const tally = new RunTally();
      tally.timed = true;
      const lines: string[] = [];
      const real = console.log;
      console.log = (...args: unknown[]): void => {
        const line = args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' ');
        if (drop !== null && line.startsWith(`  suite ${drop}:`)) return;
        // The RSS plant: the duration line printed with its RSS clause cut off.
        const cut = unmeasured !== null && line.startsWith(`  suite ${unmeasured}:`) ? line.replace(/, rss .*$/, '') : line;
        // TY24's plants: one suite's line edited after it was measured (issue #1121).
        const printed = rewrite !== null && cut.startsWith(`  suite ${rewrite.key}:`) ? rewrite.edit(cut) : cut;
        lines.push(printed);
        tally.observe(printed);
      };
      try {
        for (const key of ['alpha', 'beta']) {
          tally.of(key, () => {
            console.log(`\n── ${key} ──`);
            return reportCase(`PROBE_${key}`, true, 'a detail line', 'an origin line');
          });
        }
      } finally {
        console.log = real;
      }
      return { tally, lines };
    };
    const whole = timedMiniature(null);
    const dropped = timedMiniature('beta');
    const faultsOf = (t: RunTally): string[] => durationFaults(t.blocks, t.seconds, t.printedSeconds, performance.now() / 1000, t.rss, t.printedRss);
    const wholeFaults = faultsOf(whole.tally);
    const droppedFaults = faultsOf(dropped.tally);
    const rssless = timedMiniature(null, 'alpha');
    const rsslessFaults = faultsOf(rssless.tally);
    // Forged rather than timed: the miniature's suites take microseconds, and a sum past the wall needs figures a
    // reader can check by eye — two suites of 2 s and 3 s inside a run that says it lasted 4 s.
    const forged = new Map([['alpha', 2], ['beta', 3]]);
    const forgedRss = new Map([['alpha', { after: 100, delta: 0 }], ['beta', { after: 100, delta: 0 }]]);
    const doubled = durationFaults(whole.tally.blocks, forged, forged, 4, forgedRss, forgedRss);
    const sample = durationLine('a suite (with a spaced key)', 3, 1.25, { after: 512, delta: -3 });
    const sampleRead = DURATION_LINE.exec(sample);
    // On a merge (issue #1116) the suites so far ran in several processes, each held to its own wall, and the
    // wall they could have spent is every shard's and the merge's own so far.
    const wallNow = wallSoFar(live, performance.now() / 1000);
    const liveFaults = originDurationFaults(live, performance.now() / 1000);
    const liveRss = [...live.rss.values()];
    const liveSum = [...live.seconds.values()].reduce((sum, s) => sum + s, 0);
    const probes = [
      ...(gutterWord(sample) === null && sampleRead?.[1] === 'a suite (with a spaced key)' && sampleRead[4] === '512' && sampleRead[5] === '-3'
        ? []
        : [`the duration line "${sample}" is read as a case line, or not read back to its key and RSS`]),
      ...(rsslessFaults.length === 1 && rsslessFaults[0].includes('"alpha"') && rsslessFaults[0].includes('no RSS')
        ? []
        : [`the miniature with alpha's RSS cut off its duration line is not named by it: ${rsslessFaults.join('; ') || 'nothing'}`]),
      ...(whole.lines.filter((line) => DURATION_LINE.test(line)).length === 2 && wholeFaults.length === 0
        ? []
        : [`a timed miniature of two suites printed ${whole.lines.filter((line) => DURATION_LINE.test(line)).length} duration line(s) and faulted: ${wholeFaults.join('; ') || 'nothing'}`]),
      ...(droppedFaults.length === 1 && droppedFaults[0].includes('"beta"') && droppedFaults[0].includes('no duration line')
        ? []
        : [`the same miniature with beta's duration line taken out of the log is not named by it: ${droppedFaults.join('; ') || 'nothing'}`]),
      ...(doubled.length === 1 && doubled[0].includes('timed twice') ? [] : [`durations above the wall are not named: ${doubled.join('; ') || 'nothing'}`]),
      ...(live.timed ? [] : ['the live run is not timed, so no suite of it printed a duration']),
      ...liveFaults.map((fault) => `this run: ${fault}`),
    ];
    const held = probes.length === 0;
    say(
      'TY23_EVERY_SUITE_THIS_RUN_CALLED_PRINTED_ITS_DURATION_AND_RSS_AND_THE_SUM_FITS_THE_WALL',
      held,
      probeDetail(
        held,
        probes,
        `the ${live.blocks.length} suite(s) this run has called so far each printed a duration the clock agrees with ` +
          `and the RSS the process read after it (${liveRss.length === 0 ? 'none' : `${Math.min(...liveRss.map((r) => r.after))}–${Math.max(...liveRss.map((r) => r.after))} MB`}), ` +
          `summing to ${liveSum.toFixed(1)} s of the ${wallNow.toFixed(1)} s ${live.replay === null ? 'the process has' : "the shards' processes and the merge's have"} run, so ` +
          `${(wallNow - liveSum).toFixed(1)} s so far lies outside every finished suite — this one's own time included; a miniature with one ` +
          `suite's duration line taken out of its log is named — ${droppedFaults[0] ?? 'nothing'} — one with a line cut ` +
          `before its RSS is named — ${rsslessFaults[0] ?? 'nothing'} — and durations ` +
          `summing past the wall are named — ${doubled[0] ?? 'nothing'}`,
      ),
      'issue #1116: nothing in the run said where its time or its memory went, so the heavy suites were a guess and a ' +
        'change meant to lighten the run could not be measured. The sum is held to the wall because suites run one after ' +
        'another in one process, so their seconds are disjoint slices of it; the remainder is the overhead, printed ' +
        'rather than bounded, because a bound on it would be a figure nobody derived',
    );

    // --- TY24: every suite this run called printed its heap and external ----
    //
    // Issue #1121. The RSS alone cannot say whether a suite kept what it grew or
    // left the pages with the allocator, so each line carries the live heap and
    // the external buffers too, read back off the line and held to the reading
    // exactly as the RSS is. Plants through the same timed miniature: one line
    // cut after its RSS clause, one line whose heap figure is edited after it
    // was measured.
    const heapless = timedMiniature(null, null, { key: 'beta', edit: (line) => line.replace(/, heap .*$/, '') });
    const heaplessFaults = faultsOf(heapless.tally);
    const forgedHeap = timedMiniature(null, null, {
      key: 'alpha',
      edit: (line) => line.replace(/, heap (\d+) MB/, (_whole, mb: string) => `, heap ${Number(mb) + 1} MB`),
    });
    const forgedHeapFaults = faultsOf(forgedHeap.tally);
    const heapSample = durationLine('a suite (with a spaced key)', 3, 1.25, { after: 512, delta: -3, heap: 140, heapDelta: -7, ext: 9 });
    const heapRead = DURATION_LINE.exec(heapSample);
    const heapReadBack = heapRead === null ? null : printedMemory(heapRead);
    const liveHeaps = [...live.printedRss.values()].filter((r) => r.heap !== undefined);
    const ty24Probes = [
      ...(gutterWord(heapSample) === null &&
      heapRead?.[1] === 'a suite (with a spaced key)' &&
      heapReadBack?.heap === 140 &&
      heapReadBack.heapDelta === -7 &&
      heapReadBack.ext === 9 &&
      heapReadBack.after === 512
        ? []
        : [`the duration line "${heapSample}" is read as a case line, or not read back to its heap and external figures`]),
      ...(wholeFaults.length === 0 && whole.lines.filter((line) => DURATION_LINE.exec(line)?.[6] !== undefined).length === 2
        ? []
        : ['a timed miniature of two suites did not print a heap clause on both duration lines']),
      ...(heaplessFaults.length === 1 && heaplessFaults[0].includes('"beta"') && heaplessFaults[0].includes('no heap')
        ? []
        : [`the miniature with beta's heap cut off its duration line is not named by it: ${heaplessFaults.join('; ') || 'nothing'}`]),
      ...(forgedHeapFaults.length === 1 && forgedHeapFaults[0].includes('"alpha"') && forgedHeapFaults[0].includes('printed heap')
        ? []
        : [`the miniature with alpha's heap edited after it was measured is not named by it: ${forgedHeapFaults.join('; ') || 'nothing'}`]),
      ...(!live.timed || liveHeaps.length === live.blocks.length
        ? []
        : [`this run: ${live.blocks.length - liveHeaps.length} of the ${live.blocks.length} suite(s) called printed no heap`]),
      ...(live.collects || !live.timed ? [] : ['the live run does not collect before it reads the heap, so the heap it prints counts garbage']),
    ];
    const ty24Held = ty24Probes.length === 0;
    say(
      'TY24_EVERY_SUITE_THIS_RUN_CALLED_PRINTED_ITS_HEAP_AND_EXTERNAL_BESIDE_ITS_RSS',
      ty24Held,
      probeDetail(
        ty24Held,
        ty24Probes,
        `the ${liveHeaps.length} suite(s) this run has called so far each printed the heap after a forced collection ` +
          `(${liveHeaps.length === 0 ? 'none' : `${Math.min(...liveHeaps.map((r) => r.heap ?? 0))}–${Math.max(...liveHeaps.map((r) => r.heap ?? 0))} MB`}) ` +
          `and the external buffers beside the RSS, each agreeing with the reading; a miniature with one line cut after ` +
          `its RSS is named — ${heaplessFaults[0] ?? 'nothing'} — and one whose heap was edited after it was measured is ` +
          `named — ${forgedHeapFaults[0] ?? 'nothing'}`,
      ),
      'issue #1121: the run ended near 6 GB resident and the RSS column could not say which suites kept that memory and ' +
        'which left pages with the allocator; the heap after a forced collection bounds what is still reachable, so a ' +
        'suite whose heap falls back while its RSS stays is not retaining, and one whose heap stays high is the suspect',
    );

    // --- TY25: the memory ceiling names a run that retains, by suite ---------
    //
    // Issue #1121. The plant has to RETAIN, in a process whose high-water is
    // its own, so it runs in two children rather than in this run — retaining
    // pages here would raise the live run's own mark for every suite after it.
    // Each child runs three "suites": two decode the same page again and again,
    // and in the second of them a module-level array the plant fills keeps every
    // decoded page; the third allocates nothing. The child that keeps nothing is
    // the base, the planted one is held to it through `memoryCeiling`, and the
    // fault has to name the planted suite. ⚠️ The third is idle on purpose, and
    // the reason is measured: with a third suite decoding as the first did, the
    // fault named THAT suite (+111 MB) — churn after a retention cannot reuse the
    // retained pages, so it raises the mark again. The fault names the largest
    // growth, which is the retainer when nothing after it churns past it; the
    // RSS table above the fault is where the run says the rest.
    //
    // 🐧 The plant is SIZED off the base child, not fixed, because a fixed count
    // was measured to clear the bound on one allocator and not on another: 24
    // retained 1024² pages (96 MB) ended macOS's planted child at 238 MB against
    // a base of 130 (bound 182), and Linux CI's at 181 MB against a base of 136
    // (bound 191) — red. So the base child runs first and the planted one keeps
    // pages until what it holds exceeds twice the base child's high-water; with
    // a margin of 1.4 that leaves the planted final above the bound by at least
    // 0.6 × base on any allocator that keeps live pages resident at all.
    const PAGE_SIDE = 1024;
    const pageMegabytes = (PAGE_SIDE * PAGE_SIDE * 4) / (1024 * 1024);
    const plantChild = (retainPages: number): { rows: Array<{ key: string; rss: number }> } | string => {
      const retain = retainPages > 0;
      const code = [
        `import { Plate, encodePng, decodePng } from ${JSON.stringify(join(ROOT, 'tools', 'plate.ts'))};`,
        'const PLANTED_RETAINED_PAGES: Plate[] = [];',
        `const side = ${PAGE_SIDE};`,
        'const png = encodePng(side, side, new Plate(side, side).data);',
        'const rows: Array<{ key: string; rss: number }> = [];',
        "for (const key of ['decode-before', 'decode-planted', 'idle-after']) {",
        `  for (let i = 0; i < (key === 'idle-after' ? 0 : key === 'decode-planted' ? ${Math.max(24, retainPages)} : 24); i++) {`,
        '    const page = decodePng(png);',
        `    if (${retain ? 'true' : 'false'} && key === 'decode-planted') PLANTED_RETAINED_PAGES.push(page);`,
        '  }',
        '  Bun.gc(true);',
        '  rows.push({ key, rss: Math.round(process.memoryUsage().rss / (1024 * 1024)) });',
        '}',
        'console.log(JSON.stringify({ rows, held: PLANTED_RETAINED_PAGES.length }));',
      ].join('\n');
      const ran = spawnSync(process.execPath, ['-e', code], { cwd: ROOT, encoding: 'utf8' });
      if (ran.status !== 0) return `the ${retain ? 'planted' : 'base'} child exited ${String(ran.status)}: ${(ran.stderr ?? '').trim().slice(0, 300)}`;
      return JSON.parse(ran.stdout.trim().split('\n').pop() ?? '{}') as { rows: Array<{ key: string; rss: number }> };
    };
    const rssOf = (rows: Array<{ key: string; rss: number }>): Map<string, SuiteRss> =>
      new Map(rows.map((row, i) => [row.key, { after: row.rss, delta: row.rss - (i === 0 ? row.rss : rows[i - 1].rss) }]));
    const baseChild = plantChild(0);
    const plantPages = typeof baseChild === 'string' ? 0 : Math.ceil((2 * highWaterOf(rssOf(baseChild.rows))) / pageMegabytes) + 1;
    const plantedChild = typeof baseChild === 'string' ? 'the planted child was not run: the base child it is sized from failed' : plantChild(plantPages);
    const ty25Probes: string[] = [];
    let ty25Words = '';
    if (typeof baseChild === 'string') ty25Probes.push(baseChild);
    if (typeof plantedChild === 'string') ty25Probes.push(plantedChild);
    if (typeof baseChild !== 'string' && typeof plantedChild !== 'string') {
      // Each child prints one row per suite, so its high-water is the largest
      // row — read the way the live run's is, through `highWaterOf`; with
      // nothing freed after the planted suite it is also the child's final.
      const baseFinal = highWaterOf(rssOf(baseChild.rows));
      const plantedFinal = highWaterOf(rssOf(plantedChild.rows));
      const entry: MemoryBaseEntry = { highWater: baseFinal, suites: baseChild.rows.length, bun: Bun.version };
      const clean = memoryCeiling(rssOf(baseChild.rows), entry, 'plant');
      const planted = memoryCeiling(rssOf(plantedChild.rows), entry, 'plant');
      const none = memoryCeiling(rssOf(plantedChild.rows), undefined, 'plant');
      const kept = memoryBaseText({ spec: MEMORY_BASE_SPEC, rows: [{ platform: 'zeta', bunLine: bunLineOf(entry.bun) ?? entry.bun, entry }] }, 'alpha', entry);
      const keptRead = parseMemoryBase(kept);
      ty25Probes.push(
        ...(clean.verdict === 'held' ? [] : [`the base child held to its own figure reads ${clean.verdict}: ${clean.faults.join('; ')}`]),
        ...(planted.verdict === 'over' && planted.faults.length === 1 && planted.faults[0].includes('"decode-planted"')
          ? []
          : [`the child that kept every decoded page of one suite (high-water ${plantedFinal} MB against the bound ${planted.bound ?? 'none'} MB) is not named by suite: ${planted.verdict} ${planted.faults.join('; ')}`]),
        ...(none.verdict === 'no base' && none.faults.length === 0 ? [] : [`no base reads ${none.verdict}, where it is no verdict at all`]),
        ...(keptRead.rows.map((row) => row.platform).join() === 'alpha,zeta' && keptRead.spec === MEMORY_BASE_SPEC
          ? []
          : [`writing one platform's base did not keep the other's, in key order: ${keptRead.rows.map((row) => row.platform).join(', ')}`]),
      );
      ty25Words =
        `a child decoding the same ${PAGE_SIDE}² page 24 times in each of two suites and idle in a third reaches ${baseFinal} MB and is held under its own ` +
        `bound (${clean.bound ?? '?'} MB, × ${MEMORY_MARGIN}); the same child keeping ${plantPages} page(s) (${plantPages * pageMegabytes} MB, over twice the base) ` +
        'of one suite in a module-level array ' +
        `reaches ${plantedFinal} MB and is named — ${planted.faults[0] ?? 'nothing'} — while no base gives no verdict and writing one ` +
        "platform's base keeps every other platform's";
    }
    const ty25Held = ty25Probes.length === 0;
    say(
      'TY25_THE_MEMORY_CEILING_NAMES_A_RUN_THAT_RETAINS_ONE_SUITES_DECODED_PAGES_BY_THE_SUITE',
      ty25Held,
      probeDetail(ty25Held, ty25Probes, ty25Words),
      'issue #1121: the run reached 4.5 GB resident and nothing turned it red, so a suite added later that retains its ' +
        'pages would have made the machine slow rather than the run red; a ceiling nobody has seen fire is not a ceiling',
    );

    // --- TY26: this run is under its platform's ceiling so far ---------------
    //
    // The live half. The whole run's high-water is held at its end, after the tables
    // (`memoryCeiling` in `main`); here the high-water every suite so far has
    // printed is held to the same bound, so a run that is already over says so
    // inside the suite that measures the run. No row for this platform and
    // this Bun's line (issue #1490) is a SKIP and a HOLE naming the command
    // that writes one, never a pass and never a FAIL.
    {
      const base = readMemoryBase(ROOT);
      const sofar = Math.max(0, ...[...live.printedRss.values()].map((r) => r.after));
      const verdict = ty26Verdict(base, process.platform, Bun.version, sofar);
      if (verdict.hole !== null) {
        for (const line of memoryHoleLines('TY26_THIS_RUN_IS_UNDER_ITS_PLATFORMS_MEMORY_CEILING', verdict.hole, `this run's high-water is ${sofar} MB so far`)) console.log(line);
      } else {
        const { entry, bound } = verdict;
        const ty26Probes = verdict.probes;
        const ty26Held = ty26Probes.length === 0;
        say(
          'TY26_THIS_RUN_IS_UNDER_ITS_PLATFORMS_MEMORY_CEILING',
          ty26Held,
          probeDetail(
            ty26Held,
            ty26Probes,
            `the ${memoryRuntimeName(process.platform, Bun.version)} row (this run's Bun is ${Bun.version}) holds a base high-water of ${entry.highWater} MB over ${entry.suites} suite(s) on bun ${entry.bun}, so the bound is ${bound} MB ` +
              `(× ${MEMORY_MARGIN}); the high-water every suite so far printed is ${sofar} MB, and the whole run's is held to the same bound after the tables`,
          ),
          'issue #1121: a per-suite bound would bound the order suites run in, since a suite grows the resident set only past ' +
            'the mark an earlier one left; the final figure is that mark whichever suite set it',
        );
      }
    }

    // --- TY47–TY49: the memory base is a runtime's, row by row (issue #1490) --
    //
    // On linux the same tree peaked at 1,870 MB on Bun 1.2.0 (then the declared
    // minimum) against a 1,853 MB bound written on 1.4.2, whose own nine runs
    // of one day read 1,451–1,699 MB: red on the runtime alone. So a row is one
    // platform's AND one Bun release line's, and `TY26`, `TY40` and the ceiling
    // after the tables hold a run to the row of its own runtime. The three
    // controls drive that selection under planted runtimes through the same
    // functions the live run calls (`ty26Verdict`, `memoryRowOf`,
    // `memoryRowHole`, `memoryCeiling`, `childrenCeiling`, `memoryBaseText`,
    // `parseMemoryBase`), over a planted base of rows no real runtime has.
    {
      const PLANT = 'ty47-platform';
      const rowAt = (platform: string, bun: string, highWater: number, core?: number): MemoryBaseRow => ({
        platform,
        bunLine: bunLineOf(bun) ?? bun,
        entry: { highWater, suites: 9, bun, ...(core === undefined ? {} : { children: { jobs: 4, suites: { core } } }) },
      });
      const planted: MemoryBase = { spec: MEMORY_BASE_SPEC, rows: [rowAt(PLANT, '1.2.0', 1500, 900), rowAt(PLANT, '1.4.2', 1000, 600), rowAt('ty47-other', '1.4.2', 100, 50)] };
      const parentRun = (mb: number): Map<string, SuiteRss> => new Map([['ty47-suite', { after: mb, delta: mb }]]);
      const childRun = (mb: number): Map<string, SuiteRss> => new Map([['core', { after: 0, delta: 0, children: { highWater: mb, unit: 'ty47 child' } }]]);

      // TY47 (a): a peak one MB over the selected row's bound fires on that runtime, at the bound it does not, and the other line's bound is not the one read.
      {
        const probes: string[] = [];
        const read: string[] = [];
        for (const [bun, other] of [
          ['1.4.2', '1.2.0'],
          ['1.2.0', '1.4.2'],
        ] as const) {
          const runtime = memoryRuntimeName(PLANT, bun);
          const row = memoryRowOf(planted, PLANT, bun);
          const otherRow = memoryRowOf(planted, PLANT, other);
          if (row === undefined || otherRow === undefined) {
            probes.push(`the planted ${runtime} row was not selected`);
            continue;
          }
          const bound = Math.floor(row.highWater * MEMORY_MARGIN);
          const over = ty26Verdict(planted, PLANT, bun, bound + 1);
          const at = ty26Verdict(planted, PLANT, bun, bound);
          if (over.hole !== null || over.probes.length !== 1 || !over.probes[0].includes(`${bound + 1} MB`) || !over.probes[0].includes(`${runtime} bound of ${bound} MB`)) {
            probes.push(`a high-water of ${bound + 1} MB under bun ${bun}, one over the ${runtime} bound of ${bound} MB, reads ${JSON.stringify(over)}`);
          }
          if (at.hole !== null || at.probes.length !== 0) probes.push(`a high-water at the ${runtime} bound of ${bound} MB reads ${JSON.stringify(at)}`);
          // The other line's bound, crossed: on this runtime it is no verdict of its own unless it crosses this row's too.
          const otherBound = Math.floor(otherRow.highWater * MEMORY_MARGIN);
          const crossed = ty26Verdict(planted, PLANT, bun, otherBound + 1);
          const wantOver = otherBound + 1 > bound;
          if (crossed.hole !== null || (crossed.probes.length > 0) !== wantOver) {
            probes.push(`${otherBound + 1} MB, one over the ${memoryRuntimeName(PLANT, other)} bound, under bun ${bun} reads ${JSON.stringify(crossed)} where the ${runtime} bound of ${bound} MB makes it ${wantOver ? 'over' : 'held'}`);
          }
          // The ceiling after the tables and the children's, through the row the same selection hands them.
          const final = memoryCeiling(parentRun(bound + 1), row, runtime);
          if (final.verdict !== 'over' || !final.faults[0]?.includes(`${runtime} bound of ${bound} MB`)) probes.push(`the whole run's ceiling over ${bound + 1} MB under bun ${bun} reads ${final.verdict}: ${final.faults.join('; ')}`);
          const figure = row.children?.suites.core ?? 0;
          const childBound = childrenBound(figure);
          const child = childrenCeiling(childRun(childBound + 1), row, runtime);
          const childAt = childrenCeiling(childRun(childBound), row, runtime);
          if (child.verdict !== 'over' || !child.faults[0]?.includes(`${runtime} bound of ${childBound} MB`)) probes.push(`a core child of ${childBound + 1} MB under bun ${bun} reads ${child.verdict}: ${child.faults.join('; ')}`);
          if (childAt.verdict !== 'held') probes.push(`a core child at the ${runtime} bound of ${childBound} MB reads ${childAt.verdict}`);
          read.push(`${runtime}: ${bound + 1} MB is named over ${bound} (${row.highWater} × ${MEMORY_MARGIN}) and ${bound} is not, a core child of ${childBound + 1} MB over ${childBound} (${figure} × ${CHILDREN_MARGIN}), ${otherBound + 1} MB ${wantOver ? 'over' : 'held'}`);
        }
        const held = probes.length === 0;
        say(
          'TY47_A_PLANTED_PEAK_OVER_ITS_RUNTIMES_ROW_IS_NAMED_UNDER_THAT_RUNTIME_AND_ANOTHER_LINES_BOUND_IS_NOT_READ',
          held,
          probeDetail(held, probes, `over a planted base of two Bun lines of one platform: ${read.join('; ')}`),
          'issue #1490: with the base keyed by runtime, the bound a run is held to is chosen before it is read, so a selection that fell to the wrong row or to none ' +
            'would turn a gate into a SKIP everywhere; the plant is the growth the rule claims to see, on each line',
        );
      }

      // TY48 (b): a runtime with no row is the HOLE — a SKIP gutter and the sentence naming the runtime and the command — never a pass and never a FAIL, whatever the figure.
      {
        const probes: string[] = [];
        const name = 'TY48_A_RUNTIME_WITH_NO_ROW_IS_A_SKIP_AND_A_HOLE_NAMING_IT_AND_THE_WRITER_NEVER_A_PASS_OR_A_FAIL';
        const huge = 1_000_000;
        const holes: Array<[string, MemoryBase | null, string, string, readonly string[]]> = [
          ['a Bun line with no row', planted, PLANT, '9.9.0', [`none for ${memoryRowName(PLANT, '9.9')}`, "this run's Bun is 9.9.0", `holds rows for ${memoryRowName(PLANT, '1.2')}, ${memoryRowName(PLANT, '1.4')}`]],
          ['a platform with no row', planted, 'ty48-nowhere', '1.4.2', [`none for ${memoryRowName('ty48-nowhere', '1.4')}`]],
          ['no base file', null, PLANT, '1.4.2', [`there is no ${MEMORY_BASE_PATH}`]],
          ['a version with no major.minor', planted, PLANT, 'canary', ['bun canary, a version with no major.minor']],
        ];
        const read: string[] = [];
        for (const [what, base, platform, bun, wants] of holes) {
          const verdict = ty26Verdict(base, platform, bun, huge);
          if (verdict.hole === null) {
            probes.push(`${what} (${memoryRuntimeName(platform, bun)}) is held to a row: ${JSON.stringify(verdict)}`);
            continue;
          }
          const missing = [...wants, '`bun selftest.ts --memory-base`'].filter((w) => !verdict.hole?.includes(w));
          if (missing.length > 0) probes.push(`${what}: the HOLE ${JSON.stringify(verdict.hole)} does not say ${missing.map((w) => JSON.stringify(w)).join(', ')}`);
          if (memoryRowHole(base, platform, bun) !== verdict.hole) probes.push(`${what}: TY26's HOLE and TY40's differ`);
          const lines = memoryHoleLines(name, verdict.hole);
          const gutters = lines.map((line) => /^ {2}(PASS|FAIL|SKIP) {2}/.exec(line)?.[1] ?? null);
          if (gutters[0] !== 'SKIP' || gutters[1] !== null || !lines[1].startsWith('          ⚠️ HOLE: ')) probes.push(`${what}: the lines print gutters ${JSON.stringify(gutters)}: ${JSON.stringify(lines)}`);
          const row = memoryRowOf(base, platform, bun);
          const final = memoryCeiling(parentRun(huge), row, memoryRuntimeName(platform, bun));
          const child = childrenCeiling(childRun(huge), row, memoryRuntimeName(platform, bun));
          if (final.verdict !== 'no base' || final.faults.length > 0 || child.verdict !== 'no base' || child.faults.length > 0) {
            probes.push(`${what}: the ceilings after the tables read ${final.verdict} and ${child.verdict} over ${huge} MB, where they are no verdict`);
          }
          read.push(`${what} -> ${verdict.hole.slice(0, verdict.hole.indexOf(' — '))}`);
        }
        // The other side: a runtime that has its row is no HOLE.
        if (memoryRowHole(planted, PLANT, '1.4.2') !== null) probes.push(`${memoryRuntimeName(PLANT, '1.4.2')} has its row and still reads a HOLE`);
        const held = probes.length === 0;
        say(
          name,
          held,
          probeDetail(held, probes, `under ${huge} MB, each of these is a SKIP line and a HOLE line, and the ceilings after the tables no verdict: ${read.join('; ')}; a runtime with its row is no HOLE`),
          'issue #1490: on Bun 1.2.0 (then the declared minimum), TY26 and TY40 were red against a base written on 1.4.2 — a gate nobody can keep there; ' +
            'with no row for the runtime the honest verdict is that nothing was measured, which a PASS would hide and a FAIL would blame on the tree',
        );
      }

      // TY49 (c): the row is the Bun's major.minor, not its full version — 1.4.9 is held to the 1.4 row, 1.40.1 to 1.40's, 1.5.0 to none — and only the writer makes it.
      {
        const probes: string[] = [];
        const lines: MemoryBase = { spec: MEMORY_BASE_SPEC, rows: [rowAt(PLANT, '1.3.11', 300), rowAt(PLANT, '1.4.2', 1000), rowAt(PLANT, '1.40.0', 5000)] };
        for (const [bun, want] of [
          ['1.4.9', 1000],
          ['1.4.2', 1000],
          ['1.4.0-canary.3+abc', 1000],
          ['1.40.1', 5000],
          ['1.3.11', 300],
          ['1.5.0', null],
          ['1', null],
        ] as const) {
          const got = memoryRowOf(lines, PLANT, bun)?.highWater ?? null;
          if (got !== want) probes.push(`bun ${bun} selects the row holding ${String(got)} MB where the ${want === null ? 'rule is none' : `row of its line holds ${want} MB`}`);
        }
        // The writer replaces the row of the written Bun's line — a 1.4.9 run's row is the 1.4 row, not a new one — and keeps the rest, in line order.
        const rewritten = parseMemoryBase(memoryBaseText(lines, PLANT, { highWater: 1111, suites: 9, bun: '1.4.9' }));
        const shape = rewritten.rows.map((row) => `${row.bunLine}:${row.entry.highWater}:${row.entry.bun}`).join(', ');
        if (shape !== '1.3:300:1.3.11, 1.4:1111:1.4.9, 1.40:5000:1.40.0') probes.push(`a 1.4.9 run's row, written over the planted rows, reads ${shape}`);
        // The reader refuses a row whose line is not its own Bun's (typed, not written) and two rows of one line.
        const refusals: Array<[string, string, string]> = [
          ['a typed bunLine', JSON.stringify({ spec: MEMORY_BASE_SPEC, rows: [{ platform: PLANT, bunLine: '1.5', highWater: 9, suites: 1, bun: '1.4.2' }] }), 'so this row was typed'],
          ['two rows of one line', JSON.stringify({ spec: MEMORY_BASE_SPEC, rows: [1, 2].map((n) => ({ platform: PLANT, bunLine: '1.4', highWater: 9, suites: 1, bun: `1.4.${n}` })) }), `holds two rows for ${memoryRowName(PLANT, '1.4')}`],
          ['a row with no major.minor', JSON.stringify({ spec: MEMORY_BASE_SPEC, rows: [{ platform: PLANT, bunLine: '1.4', highWater: 9, suites: 1, bun: 'x' }] }), 'states no Bun version with a major.minor'],
        ];
        const refused: string[] = [];
        for (const [what, text, words] of refusals) {
          try {
            parseMemoryBase(text);
            probes.push(`${what} was read`);
          } catch (err) {
            if ((err as Error).message.includes(words)) refused.push(what);
            else probes.push(`${what} was refused as ${JSON.stringify((err as Error).message)}, not by "${words}"`);
          }
        }
        // A `/2` document, keyed by platform alone, reads as one row per entry of its own Bun's line, and the writer writes it back as `/3`.
        const v2 = JSON.stringify({ spec: MEMORY_BASE_SPEC_V2, platforms: { [PLANT]: { highWater: 1000, suites: 9, bun: '1.4.2' }, 'ty49-other': { highWater: 50, suites: 9, bun: '1.3.11' } } });
        const migrated = parseMemoryBase(v2);
        const back = parseMemoryBase(memoryBaseText(migrated, PLANT, { highWater: 1000, suites: 9, bun: '1.4.2' }));
        const migratedShape = back.rows.map((row) => `${memoryRowName(row.platform, row.bunLine)}:${row.entry.highWater}`).join(', ');
        if (back.spec !== MEMORY_BASE_SPEC || migratedShape !== `${memoryRowName(PLANT, '1.4')}:1000, ${memoryRowName('ty49-other', '1.3')}:50`) {
          probes.push(`a ${MEMORY_BASE_SPEC_V2} document reads and writes back as ${back.spec} ${migratedShape}`);
        }
        const held = probes.length === 0;
        say(
          'TY49_A_RUNS_ROW_IS_ITS_BUNS_MAJOR_MINOR_NOT_ITS_FULL_VERSION_AND_ONLY_THE_WRITER_KEYS_ONE',
          held,
          probeDetail(
            held,
            probes,
            `over rows of bun 1.3, 1.4 and 1.40: 1.4.9, 1.4.2 and a 1.4 canary select 1.4's, 1.40.1 selects 1.40's, 1.3.11 1.3's, and 1.5.0 and "1" none; ` +
              `a 1.4.9 run's write replaces the 1.4 row and keeps the rest in line order (${shape}); the reader refuses ${refused.join(', ')}; ` +
              `a ${MEMORY_BASE_SPEC_V2} document reads as rows of its entries' own lines and writes back as ${MEMORY_BASE_SPEC} (${migratedShape})`,
          ),
          'issue #1490: keyed by the full version, every patch release would be a row nobody has written and the control a SKIP on it; ' +
            'keyed by the platform alone, the declared minimum was red on the runtime; and a key typed by hand would go stale like any hand-kept table',
        );
      }
    }

    // --- TY40: each suite's children are held under that suite's own figure, and a planted child is named (#1143, #1166) --
    //
    // `TY26` reads this process; since #1129 and #1136 the heaviest work runs in
    // `--unit` children it cannot see. The live half holds each suite so far
    // that measured a child to that suite's tracked figure × `CHILDREN_MARGIN`
    // (issue #1166: one figure per suite, written only by a writer, moved only by
    // `--reset-children-base`). The plant runs the run's own path —
    // `unitValues` → `inParallel` → the driver — over `TY40`'s scratch unit
    // kind: one unit holding a stated amount beside one holding nothing, read as
    // children of the suite with the largest figure. The ceiling has to name the
    // planted unit, with its figure and its suite, by the label the suite line
    // would print.
    //
    // 🎯 The plant is sized AT the growth the rule claims to see: the heaviest
    // suite's bound plus `TY40_PLANT_OVER_MB`, the smallest whole MB over it —
    // not a margin past it. Then each tracked suite's figure is replayed through
    // `childrenCeiling` itself: a child one MB over its bound is named by suite,
    // one at its bound is not, and a suite the base holds no figure for is
    // listed as held to nothing rather than dropped.
    //
    // 🔒 The plant is sized from the BASE ENTRY alone, and bounded by
    // `TY40_PLANT_LIMIT_MB`. With no figures it does not run and the control is
    // a SKIP that says so. PR #1145 sized it off the run's own children's
    // reading, and on Linux that reading was 1,024x the truth: the plant asked
    // for hundreds of GB, `Buffer.alloc` threw, and the merge job on main died
    // of the control (issue #1143). A refused allocation and a unit that did not
    // complete are both read as the plant's fault.
    //
    // ⚠️ Their peaks are taken back out of `UNIT_PEAKS_TAKEN` once read: the
    // plant's child is deliberate, and left in it would become `run-tally`'s
    // own children's high-water — the reading the plant exists to test.
    //
    // 🔍 A reading of the plant below what the plant held is not a verdict on
    // the tree (issue #1185). The driver's figure is a resident-set high-water,
    // and under memory pressure macOS compresses the plant's pages out of the
    // resident set as it writes them: holding 1,397 MB the plant read 610–1,217
    // MB beside a sibling holding 8–16 GB, while `/usr/bin/footprint` counted
    // 1,410. Such a run did not register the plant, so whether the rule names
    // it cannot be concluded: a SKIP that states the figure held, the figure
    // read, the platform and what the unit read of its own footprint — never a
    // FAIL of the tree, never a PASS. Everything else here keeps running and
    // keeps failing. The verdict is held both ways on every run by forged
    // readings through the same judgement: one byte under what was held is that
    // SKIP, what was held is named.
    {
      const probes: string[] = [];
      let plantWords = '';
      let plantUnread: string | null = null;
      let unitWord = 'not read here: no plant child ran';
      const name = 'TY40_THE_RUNS_CHILDREN_ARE_UNDER_ITS_PLATFORMS_CHILDREN_CEILING_AND_A_PLANTED_UNIT_IS_NAMED_BY_ITS_FIGURE';
      const skipLine = (reason: string): string => `  SKIP  ${name}: ${reason}`;
      const jobs = Math.max(2, JOBS);
      const base = readMemoryBase(ROOT);
      // Issue #1490: this runtime's row — its platform's and its Bun line's — or the HOLE, never another runtime's figures.
      const entry = memoryRowOf(base, process.platform, Bun.version);
      const rowHole = memoryRowHole(base, process.platform, Bun.version);
      const children = entry?.children;
      const unreadV1 = base?.unreadV1?.includes(memoryRuntimeName(process.platform, Bun.version)) === true;
      const taken = UNIT_PEAKS_TAKEN.length;
      const peakOf = (label: string): UnitPeak | undefined => UNIT_PEAKS_TAKEN.slice(taken).find((p) => p.label === label);
      const suiteOf = (peaks: UnitPeak[]): SuiteRss => {
        const r: SuiteRss = { after: 0, delta: 0 };
        const c = suiteChildren(peaks);
        if (c !== undefined) r.children = c;
        return r;
      };
      // The suite with the largest figure (the first by name on a tie): the plant is read as its child.
      const heaviest =
        children === undefined
          ? undefined
          : Object.keys(children.suites)
              .sort()
              .reduce<string | undefined>((top, suite) => (top === undefined || children.suites[suite] > children.suites[top] ? suite : top), undefined);
      const boundsWords =
        children === undefined
          ? ''
          : Object.keys(children.suites)
              .sort()
              .map((suite) => `${suite} ${children.suites[suite]} → ${childrenBound(children.suites[suite])} MB`)
              .join(', ');
      if (entry === undefined || children === undefined || heaviest === undefined) {
        plantWords =
          `the plant did not run: it is sized from the ${memoryRuntimeName(process.platform, Bun.version)} row's children's figures alone, and ${MEMORY_BASE_PATH} holds none` +
          (unreadV1 ? ` it reads — its ${process.platform} entry carries a ${MEMORY_BASE_SPEC_V1} figure, one per platform, where ${MEMORY_BASE_SPEC} holds one per suite` : '');
      } else {
        const plantFigure = children.suites[heaviest];
        const ceiling = childrenBound(plantFigure);
        const plantMegabytes = ceiling + TY40_PLANT_OVER_MB;
        const plantLabel = `TY40 plant holding ${plantMegabytes} MB`;
        const besideLabel = 'TY40 beside the plant holding 0 MB';
        // The rule over every tracked figure, through `childrenCeiling` itself: one MB over a suite's bound is named by suite, its bound is not.
        const forged = (suite: string, highWater: number): Map<string, SuiteRss> => new Map([[suite, { after: 0, delta: 0, children: { highWater, unit: `forged ${suite} child` } }]]);
        for (const suite of Object.keys(children.suites).sort()) {
          const bound = childrenBound(children.suites[suite]);
          const over = childrenCeiling(forged(suite, bound + 1), entry, 'plant');
          const at = childrenCeiling(forged(suite, bound), entry, 'plant');
          if (over.verdict !== 'over' || over.faults.length !== 1 || !over.faults[0].includes(`"${suite}"`) || !over.faults[0].includes(`${bound + 1} MB`) || !over.faults[0].includes(`bound of ${bound} MB`)) {
            probes.push(`a "${suite}" child of ${bound + 1} MB, one over its bound of ${bound} MB, is not named by suite and figure: ${over.verdict} ${over.faults.join('; ')}`);
          }
          if (at.verdict !== 'held') probes.push(`a "${suite}" child at its bound of ${bound} MB reads ${at.verdict}: ${at.faults.join('; ')}`);
        }
        const unheldSuite = 'ty40-no-figure';
        const unheld = childrenCeiling(forged(unheldSuite, ceiling + 1), entry, 'plant');
        if (unheld.verdict !== 'held' || unheld.faults.length > 0 || unheld.suites.length !== 1 || unheld.suites[0].bound !== null || unheld.suites[0].suite !== unheldSuite) {
          probes.push(`a suite the base holds no figure for reads ${unheld.verdict} with ${JSON.stringify(unheld.suites)}, where it is listed with no bound and no fault`);
        }
        if (plantMegabytes > TY40_PLANT_LIMIT_MB) {
          probes.push(
            `the plant would hold ${plantMegabytes} MB (the ${process.platform} "${heaviest}" bound of ${ceiling} MB + ${TY40_PLANT_OVER_MB}), over its limit of ${TY40_PLANT_LIMIT_MB} MB, ` +
              "so it was not run — that suite's children's figure has outgrown what a plant may ask a runner for; raise the limit with its reason or lower the children",
          );
        } else {
          try {
            const values = unitValues(
              [
                { kind: 'ty40-allocate', megabytes: plantMegabytes, label: plantLabel },
                { kind: 'ty40-allocate', megabytes: 0, label: besideLabel },
              ],
              jobs,
            ) as AllocateUnitValue[];
            const refused = values.flatMap((v, k) => (v.refused === undefined ? [] : [`${k === 0 ? plantLabel : besideLabel}: ${v.refused}`]));
            const plant = peakOf(plantLabel);
            const beside = peakOf(besideLabel);
            if (refused.length > 0) {
              probes.push(`the plant could not allocate what it states — ${refused.join('; ')}`);
            } else if (plant === undefined || beside === undefined) {
              probes.push(`the driver handed back no peak for ${plant === undefined ? 'the planted unit' : 'the unit beside it'}`);
            } else {
              unitWord = plant.scale === 1 ? 'bytes' : 'KiB';
              const cleanRun = new Map([[heaviest, suiteOf([beside])], ['ty40-idle', suiteOf([])]]);
              const plantedRun = new Map([[heaviest, suiteOf([beside, plant])]]);
              const clean = childrenCeiling(cleanRun, entry, 'plant');
              const noBase = childrenCeiling(plantedRun, { highWater: entry.highWater, suites: entry.suites, bun: entry.bun }, 'plant');
              const noChildren = childrenCeiling(new Map([['ty40-idle', suiteOf([])]]), entry, 'plant');
              if (clean.verdict !== 'held') probes.push(`the unit holding nothing, held to the ${process.platform} "${heaviest}" figure, read ${clean.verdict}: ${clean.faults.join('; ')}`);
              // Issue #1185: what the plant held is what its unit reports writing (one byte per 4 KiB), never the figure it was asked for.
              const heldBytes = values[0].touched * 4096;
              const mb = (bytes: number): string => `${megabytes(bytes)} MB (${bytes} bytes)`;
              const unresidentWords = (u: UnitFootprint | undefined): string =>
                u === undefined
                  ? "the unit's own resident set after its writes was not below them, so it took no reading that counts compressed pages"
                  : u.footprintBytes !== null
                    ? `the unit's own resident set after its writes was ${mb(u.rssBytes)}, and its phys_footprint, which counts compressed and swapped pages, ${mb(u.footprintBytes)}` +
                      (u.peakBytes === null ? '' : `, peak ${mb(u.peakBytes)}`) +
                      ' (/usr/bin/footprint, read by the unit)'
                    : `the unit's own resident set after its writes was ${mb(u.rssBytes)}, and ${u.why}`;
              // The judgement on one reading of the plant: unread when its peak is below what it held, else named — or the faults saying why not.
              const judgePlant = (p: UnitPeak, value: AllocateUnitValue): { unread: string | null; named: string; faults: string[] } => {
                if (p.peakBytes < value.touched * 4096) {
                  return {
                    unread:
                      `the plant held ${mb(value.touched * 4096)} and the driver read its peak as ${mb(p.peakBytes)} through Bun.spawn's maxRSS on ${process.platform} — ` +
                      `below what it held, so the reading did not register the plant and whether a "${heaviest}" child one MB over its bound of ${ceiling} MB is named ` +
                      'cannot be concluded on this run (issue #1185, measured on macOS: under memory pressure the compressor takes written pages out of the resident set, which is all maxRSS counts); ' +
                      unresidentWords(value.unresident),
                    named: '',
                    faults: [],
                  };
                }
                const run = childrenCeiling(new Map([[heaviest, suiteOf([beside, p])]]), entry, 'plant');
                const named = run.verdict === 'over' && run.faults.length === 1 && run.faults[0].includes(`"${plantLabel}"`) && run.faults[0].includes(`"${heaviest}"`) && run.faults[0].includes(`${megabytes(p.peakBytes)} MB`);
                return {
                  unread: null,
                  named: run.faults[0] ?? 'nothing',
                  faults: named ? [] : [`the unit holding ${plantMegabytes} MB (peak ${megabytes(p.peakBytes)} MB, "${heaviest}" bound ${ceiling} MB) is not named by unit, suite and figure: ${run.verdict} ${run.faults.join('; ')}`],
                };
              };
              const real = judgePlant(plant, values[0]);
              if (heldBytes !== plantMegabytes * 1024 * 1024) probes.push(`the plant's unit reports writing ${mb(heldBytes)} where it was asked for ${plantMegabytes} MB`);
              if (real.unread === null) probes.push(...real.faults);
              else plantUnread = real.unread;
              // The verdict held both ways, through the same judgement, on every run: a peak one byte under what was held is the SKIP; a peak at it is named.
              const forgedSkip = (peakBytes: number, value: AllocateUnitValue, wants: readonly string[], what: string): string => {
                const forged = judgePlant({ ...plant, peakBytes }, value);
                const line = forged.unread === null ? null : skipLine(forged.unread);
                if (line === null || !line.startsWith(`  SKIP  ${name}: `) || !wants.every((w) => line.includes(w))) {
                  probes.push(`${what} is not the SKIP naming ${wants.map((w) => JSON.stringify(w)).join(', ')}: ${line ?? `read as ${forged.faults.length === 0 ? 'named' : forged.faults.join('; ')}`}`);
                  return '';
                }
                return line;
              };
              const plainValue: AllocateUnitValue = { megabytes: values[0].megabytes, touched: values[0].touched };
              const oneUnder = forgedSkip(heldBytes - 1, plainValue, [`held ${mb(heldBytes)}`, `as ${mb(heldBytes - 1)}`, `on ${process.platform}`], 'a peak one byte under what the plant held');
              const compressedLike: AllocateUnitValue = { ...plainValue, unresident: { rssBytes: beside.peakBytes, footprintBytes: heldBytes + beside.peakBytes, peakBytes: heldBytes + beside.peakBytes, why: '' } };
              forgedSkip(beside.peakBytes, compressedLike, [`held ${mb(heldBytes)}`, `as ${mb(beside.peakBytes)}`, `phys_footprint, which counts compressed and swapped pages, ${mb(heldBytes + beside.peakBytes)}`], 'a peak at the unit beside it with a footprint at what was held');
              const atHeld = judgePlant({ ...plant, peakBytes: heldBytes }, plainValue);
              if (atHeld.unread !== null || atHeld.faults.length > 0) probes.push(`a peak at what the plant held, ${mb(heldBytes)}, is not named: ${atHeld.unread ?? atHeld.faults.join('; ')}`);
              const footprintTable: ReadonlyArray<readonly [string, number | null, number | null]> = [
                ['    phys_footprint: 1410 MB\n    phys_footprint_peak: 1410 MB\n', 1410 * 1024 * 1024, 1410 * 1024 * 1024],
                ['    phys_footprint: 1328 KB\n    phys_footprint_peak: 1.5 GB\n', 1328 * 1024, Math.round(1.5 * 1024 * 1024 * 1024)],
                ['    phys_footprint_peak: 1410 MB\n', null, 1410 * 1024 * 1024],
                ['nothing it reads\n', null, null],
              ];
              for (const [text, footprintBytes, peakBytes] of footprintTable) {
                const got = footprintOf(text);
                if (got.footprintBytes !== footprintBytes || got.peakBytes !== peakBytes) probes.push(`footprintOf(${JSON.stringify(text)}) reads ${JSON.stringify(got)} where it is ${JSON.stringify({ footprintBytes, peakBytes })}`);
              }
              if (noBase.verdict !== 'no base' || noBase.faults.length > 0) probes.push(`an entry with no children's figures reads ${noBase.verdict}, where it is no verdict at all`);
              if (noChildren.verdict !== 'no children' || noChildren.faults.length > 0) probes.push(`a run that measured no child reads ${noChildren.verdict}, where it is no verdict at all`);
              // The line states the figure and the unit, and reads back as what was measured; one that drops them is named.
              const plantedRss = plantedRun.get(heaviest) ?? { after: 0, delta: 0 };
              const line = durationLine('ty40-planted', 2, 0.1, plantedRss);
              const read = DURATION_LINE.exec(line);
              const readBack = read === null ? null : printedMemory(read);
              if (readBack?.children?.highWater !== megabytes(plant.peakBytes) || readBack.children.unit !== plantLabel) {
                probes.push(`the suite line ${JSON.stringify(line)} reads back as ${JSON.stringify(readBack?.children ?? null)}`);
              }
              const block: SuiteBlock = { key: 'ty40-planted', ran: true, controls: 2, quiet: 0, headers: 1, fails: 0, returned: 0, names: [] };
              const dropped = durationFaults([block], new Map([['ty40-planted', 0.1]]), new Map([['ty40-planted', 0.1]]), 1, new Map([['ty40-planted', plantedRss]]), new Map([['ty40-planted', { after: 0, delta: 0 }]]));
              if (!dropped.some((fault) => fault.includes('printed no children') && fault.includes(plantLabel))) {
                probes.push(`a line that dropped the children's figure was not named: ${dropped.join('; ') || 'no fault'}`);
              }
              const kept = parseMemoryBase(memoryBaseText({ spec: MEMORY_BASE_SPEC, rows: [{ platform: 'zeta', bunLine: '1.0', entry: { highWater: 9, suites: 1, bun: '1.0.0' } }] }, 'alpha', entry));
              const keptRow = (platform: string): MemoryBaseEntry | undefined => kept.rows.find((row) => row.platform === platform)?.entry;
              if (JSON.stringify(keptRow('alpha')?.children) !== JSON.stringify(children) || keptRow('zeta')?.children !== undefined || kept.spec !== MEMORY_BASE_SPEC) {
                probes.push(`writing the children's figures for one platform did not keep them, or touched another's: ${JSON.stringify(kept)}`);
              }
              const restWords =
                "each tracked suite's child one MB over its bound is named and one at it is not, " +
                "a suite with no figure is listed as held to nothing, an entry with no children's figures and a run with no child give no verdict, " +
                "the suite line carries the unit and its figure and one that drops them is named, and writing one platform's figures keeps every other platform's";
              const sizedWords =
                `sized from the base alone at the growth the rule names (the "${heaviest}" figure ${plantFigure} MB × ${CHILDREN_MARGIN} = ${ceiling} MB, ` +
                `+ ${TY40_PLANT_OVER_MB}, under its limit of ${TY40_PLANT_LIMIT_MB} MB)`;
              plantWords =
                real.unread !== null
                  ? `${real.unread}; the plant was ${sizedWords}, and the rest of this control ran: ${restWords}`
                  : `the plant held — ${sizedWords}, the unit holding ${plantMegabytes} MB ` +
                    `beside one holding nothing (${megabytes(beside.peakBytes)} MB) peaks at ${megabytes(plant.peakBytes)} MB through the driver at --jobs ${jobs} and is named over the bound ` +
                    `of ${ceiling} MB — ${real.named} — while ${restWords}; a peak at what the plant held is named and one a byte under it is not a verdict (issue #1185) — ` +
                    `forged, it reads ${JSON.stringify(oneUnder.trim())}`;
            }
          } catch (err) {
            probes.push(`the plant's units did not complete, so the plant is at fault rather than the run: ${(err as Error).message.slice(0, 400)}`);
          } finally {
            UNIT_PEAKS_TAKEN.length = taken;
          }
        }
      }
      const scaleProbes = [
        [294748160, 294404096, 1],
        [287840, 294404096, 1024],
        [21725184, 21741568, 1],
        [1, 1e9, null],
        [0, 1e8, null],
      ] as const;
      for (const [raw, rss, want] of scaleProbes) {
        if (maxRssScale(raw, rss) !== want) probes.push(`maxRssScale(${raw}, ${rss}) reads ${String(maxRssScale(raw, rss))} where it is ${String(want)}`);
      }
      // Issue #1482: on a Bun with no `process.resourceUsage` this process's own maxRSS cannot be read, and this
      // control is a SKIP naming that rather than a pass over the rest.
      const ownUnread = PROCESS_RESOURCE_USAGE === null ? `process.resourceUsage is absent on Bun ${Bun.version}, so this process's own maxRSS unit was not read` : null;
      if (PROCESS_RESOURCE_USAGE !== null) {
        const ownRaw = PROCESS_RESOURCE_USAGE().maxRSS;
        const ownScale = maxRssScale(ownRaw, process.memoryUsage().rss);
        if (ownScale === null) probes.push(`this process's maxRSS ${ownRaw} beside its rss ${process.memoryUsage().rss} bytes reads as neither bytes nor KiB`);
      }
      // The live half: every suite so far that measured a child, under its own figure.
      const sofar = childrenCeiling(live.printedRss, entry, memoryRuntimeName(process.platform, Bun.version));
      probes.push(...sofar.faults);
      const unheldSoFar = sofar.verdict === 'held' ? sofar.suites.filter((s) => s.bound === null) : [];
      const soFarWords = (suites: readonly SuiteChildrenHeld[]): string => suites.map((s) => `"${s.suite}" ${s.highWater} MB ("${s.unit}")`).join(', ');
      const sofarSkips = sofar.verdict === 'no base' || sofar.verdict === 'no children' || unheldSoFar.length > 0;
      if (probes.length === 0 && rowHole !== null) {
        // Issue #1490: no row for this runtime — the HOLE, before any other reason this control could not conclude.
        for (const line of memoryHoleLines(name, rowHole, `${ownUnread === null ? '' : `${ownUnread}; `}${plantWords || 'no plant was read'}`)) console.log(line);
      } else if (probes.length === 0 && ownUnread !== null) {
        console.log(`  SKIP  ${name}: ${ownUnread} — a HOLE in this run, not a pass; the rest of this control ran and found nothing: ${plantWords || 'no plant was read'}`);
      } else if (probes.length === 0 && !sofarSkips && plantUnread !== null) {
        console.log(
          skipLine(
            `${plantWords}; each suite so far that measured a child is under its own bound: ${childrenHeldText(sofar.suites, process.platform) || 'none'}, ` +
              `and the whole run's are held the same way after the tables; Bun.spawn's maxRSS reads in ${unitWord} on ${process.platform}`,
          ),
        );
      } else if (probes.length === 0 && sofarSkips) {
        console.log(
          `  SKIP  ${name}: ` +
            (sofar.verdict === 'no base'
              ? `${MEMORY_BASE_PATH} holds no children's figures for ${process.platform}` +
                (unreadV1 ? ` that this selftest reads — its entry carries a ${MEMORY_BASE_SPEC_V1} figure, one per platform, where ${MEMORY_BASE_SPEC} holds one per suite (issue #1166)` : '') +
                `, so this run's children${sofar.suites.length === 0 ? '' : ` (so far ${soFarWords(sofar.suites)})`} are held to nothing — ` +
                'write them with `bun selftest.ts --memory-base` on a green one-process full run at --jobs 2 or more, or `bun selftest.ts --merge <file>… --memory-base-children [<file>]` over a green run\'s shard documents'
              : sofar.verdict === 'no children'
                ? `no suite before this one measured a child's peak (--jobs ${JOBS}${JOBS === 1 ? ': the sequential path reads none' : ''}), so the ${process.platform} children's bounds (${boundsWords}) are held over nothing`
                : `${soFarWords(unheldSoFar)} measured a child and the ${process.platform} base holds no figure for ${unheldSoFar.length === 1 ? 'that suite' : 'those suites'}, so ${unheldSoFar.length === 1 ? 'it is' : 'they are'} held to nothing ` +
                  `(held: ${childrenHeldText(sofar.suites.filter((s) => s.bound !== null), process.platform) || 'none'}) — a writer adds a suite's figure when the base holds none: ` +
                  "commit the linux one from the merge's selftest-memory-base artifact, or write darwin's with `bun selftest.ts --memory-base`") +
            `; ${plantWords}; Bun.spawn's maxRSS reads in ${unitWord} on ${process.platform}`,
        );
      } else {
        const held = probes.length === 0;
        say(
          name,
          held,
          probeDetail(
            held,
            probes,
            `the ${process.platform} base's children's figures at --jobs ${children?.jobs ?? '?'} × ${CHILDREN_MARGIN} are the bounds ${boundsWords || '?'}; ` +
              `each suite so far that measured a child is under its own: ${childrenHeldText(sofar.suites, process.platform) || 'none'}, ` +
              `and the whole run's are held the same way after the tables; ${plantWords}; Bun.spawn's maxRSS reads in ${unitWord} on ${process.platform}`,
          ),
          "issue #1143: the ceiling read one process while the heaviest work ran in --unit children it could not see (core's workers near 1 GB each), " +
            "so a unit that doubled its memory passed every control and a CI shard would die of the runner's limit with no line naming the unit; " +
            "issue #1166: one figure per platform, ratcheted to the noise's top, let a packer child grow 167 % before anything named it",
        );
      }
    }

    // --- TY42: a known child reads its known size through the driver, and a driver reporting a wrong scale is named (#1143) --
    //
    // The control that was missing when PR #1145 merged: nothing held a child
    // whose size is KNOWN, so a figure 1,024x the truth printed on Linux and
    // the only control that could have judged it was a SKIP there. A `bun -e`
    // child that allocates and touches 256 MiB runs through the real path —
    // `inParallel`, the driver, its calibration child, the normalisation — and
    // its peak has to read inside [256 MiB, 1 GiB) on every platform: never
    // below what it touched, and under four times it, which no `bun -e` load
    // reaches (darwin, measured: 294,535,168 bytes). The plants are drivers
    // that report the unit's figure ×1,024 and ÷1,024 — the two ways a scale
    // read through the wrong API goes wrong — each read by name with the
    // figure, and a calibration that reads neither unit leaves the peak
    // unread rather than guessed. No base is read, so it runs everywhere.
    {
      const probes: string[] = [];
      const mib = 1024 * 1024;
      const low = 256 * mib;
      const high = 1024 * mib;
      const known = 'TY42 child holding 256 MiB';
      const idle = 'TY42 child holding nothing';
      const hold = (n: number): string =>
        `const b = Buffer.alloc(${n} * 1024 * 1024); let t = 0; for (let i = 0; i < b.length; i += 4096) { b[i] = 1; t += b[i]; } if (t !== Math.ceil(b.length / 4096)) process.exit(3);`;
      const units: ParallelUnit[] = [
        { argv: [process.execPath, '-e', hold(256)], cwd: ROOT, label: known },
        { argv: [process.execPath, '-e', hold(0)], cwd: ROOT, label: idle },
      ];
      const figure = (bytes: number): string => `${bytes} bytes (${(bytes / mib).toFixed(1)} MiB)`;
      // What the known child read, or `null` when it read inside the window.
      const knownFault = (results: readonly UnitResult[], driver: string): string | null => {
        const r = results[0];
        if (r === undefined) return `${driver}: no result for "${known}"`;
        if (r.status !== 0) return `${driver}: "${known}" exited ${String(r.status)}: ${r.stderr.trim().slice(0, 200)}`;
        if (r.peakBytes === null) return `${driver}: "${known}" read no peak (scale ${String(r.scale)})`;
        if (r.peakBytes < low || r.peakBytes >= high) return `${driver}: "${known}" read ${figure(r.peakBytes)} at scale ${String(r.scale)}, outside [256 MiB, 1 GiB)`;
        return null;
      };
      const planted = (from: string, to: string): string => {
        const source = UNIT_DRIVER.split(from).join(to);
        if (source === UNIT_DRIVER) probes.push(`the plant replacing ${JSON.stringify(from)} changed nothing in the driver, so it plants nothing`);
        return source;
      };
      const unitRead = 'maxRss: usage === undefined ? null : Number(usage.maxRSS)';
      const calibrationRead = 'maxRss: child.exitCode === 0 && usage !== undefined ? Number(usage.maxRSS) : null';
      const taken = UNIT_PEAKS_TAKEN.length;
      let realWords = '';
      const plantWords: string[] = [];
      try {
        const real = inParallel(units, Math.max(2, JOBS));
        const realFault = knownFault(real, 'the driver');
        if (realFault !== null) probes.push(realFault);
        const r = real[0];
        const c = r?.calibration ?? null;
        if (c === null) probes.push('the driver handed back no calibration');
        if (real[1]?.status !== 0) probes.push(`"${idle}" exited ${String(real[1]?.status)}`);
        realWords =
          `"${known}" read ${r?.peakBytes === null || r?.peakBytes === undefined ? 'nothing' : figure(r.peakBytes)} at scale ${String(r?.scale)} through the driver, ` +
          `its calibration child holding ${c?.bytes ?? '?'} bytes reported maxRSS ${String(c?.maxRss ?? '?')} in ${c === null ? '?' : c.ms.toFixed(1)} ms`;
        for (const [name, to] of [
          ['×1,024', `${unitRead} * 1024`],
          ['÷1,024', `${unitRead} / 1024`],
        ] as const) {
          const fault = knownFault(inParallel(units, 2, planted(unitRead, to)), `the driver reporting ${name}`);
          if (fault === null || !fault.includes(`"${known}"`) || !fault.includes(' bytes (')) {
            probes.push(`the driver reporting the unit's figure ${name} was not read by name and figure: ${fault ?? 'it read inside the window'}`);
          } else {
            plantWords.push(fault);
          }
        }
        const unread = inParallel(units, 2, planted(calibrationRead, `${calibrationRead.replace(' : null', ' * 64 : null')}`));
        const unreadFault = knownFault(unread, 'the driver whose calibration reads 64x');
        if (unread.some((u) => u.peakBytes !== null || u.scale !== null) || unreadFault === null || !unreadFault.includes('read no peak')) {
          probes.push(`a calibration reading neither unit was not left unread: ${unread.map((u) => `peak ${String(u.peakBytes)} scale ${String(u.scale)}`).join(', ')}`);
        } else {
          plantWords.push(unreadFault);
        }
      } catch (err) {
        probes.push(`the known child's batch did not complete: ${(err as Error).message.slice(0, 400)}`);
      } finally {
        UNIT_PEAKS_TAKEN.length = taken;
      }
      const table: ReadonlyArray<readonly [UnitCalibration | undefined, 1 | 1024 | null]> = [
        [{ bytes: CALIBRATION_BYTES, maxRss: 93175808, exit: 0, ms: 0 }, 1],
        [{ bytes: CALIBRATION_BYTES, maxRss: 90992, exit: 0, ms: 0 }, 1024],
        [{ bytes: CALIBRATION_BYTES, maxRss: CALIBRATION_BYTES / 2, exit: 0, ms: 0 }, null],
        [{ bytes: CALIBRATION_BYTES, maxRss: CALIBRATION_BYTES * 64, exit: 0, ms: 0 }, null],
        [{ bytes: CALIBRATION_BYTES, maxRss: 1, exit: 0, ms: 0 }, null],
        [{ bytes: CALIBRATION_BYTES, maxRss: null, exit: 3, ms: 0 }, null],
        [undefined, null],
      ];
      for (const [calibration, want] of table) {
        const got = spawnMaxRssScale(calibration).scale;
        if (got !== want) probes.push(`spawnMaxRssScale(${JSON.stringify(calibration ?? null)}) reads ${String(got)} where it is ${String(want)}`);
      }
      const held = probes.length === 0;
      say(
        'TY42_A_KNOWN_256_MIB_CHILD_READS_INSIDE_256_MIB_TO_1_GIB_AND_A_DRIVER_REPORTING_A_WRONG_SCALE_IS_NAMED_BY_ITS_FIGURE',
        held,
        probeDetail(held, probes, `${realWords}; planted — ${plantWords.join('; ')}; the calibration's windows read bytes, KiB and the five readings that are neither`),
        "issue #1143: PR #1145 read a child's maxRSS scale off the driver's own Node reading (KiB on Linux) and applied it to Bun.spawn's (bytes there), " +
          'so CI printed core children high-water 736924 MB, and the one control that could judge it was a SKIP — this one needs no base and runs everywhere',
      );
    }
  }
}
