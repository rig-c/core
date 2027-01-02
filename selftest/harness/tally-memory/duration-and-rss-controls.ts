import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { RunTally, originDurationFaults, wallSoFar } from '../run-tally.ts';
import { gutterWord } from '../tally-cases.ts';
import {
  DURATION_LINE,
  MEMORY_BASE_SPEC,
  MEMORY_MARGIN,
  type MemoryBaseEntry,
  type SuiteRss,
  bunLineOf,
  durationFaults,
  durationLine,
  highWaterOf,
  memoryBaseText,
  memoryCeiling,
  parseMemoryBase,
  printedMemory,
} from '../tally-resources.ts';
import { probeDetail, reportCase } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';

type MemorySay = (name: string, ok: boolean, detail: string, why: string) => void;

export function checkDurationAndRssControls(live: RunTally, say: MemorySay): void {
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

  }
}
