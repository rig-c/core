import { basename } from 'node:path';
import { SYSTEM_TEMP } from '../support/harness-temp.ts';
import { STALE_ROOT_AGE_HOURS, sweepStaleRoots } from '../support/stale-roots.ts';
import { SUPPLIERS } from '../support/supplier-journal.ts';
import { runStates } from './core-units.ts';
import {
  MergeReplay,
  mergeRefusals,
  readShardDocuments,
  readShardsBase,
  type RunTally,
  shardPlan,
} from './run-tally.ts';
import { caseName, gutterWord, VERDICT_GUTTER } from './tally-cases.ts';

/**
 * Remove stale `rigc-selftest-` temp roots before creating this run's own root
 * (issue #1156). Runs only in the parent process, never in a `--unit` child,
 * and logs exclusively on stderr so stdout stays independent of `tmpdir()`.
 */
export function sweepStaleRunTemp(): void {
  const swept = sweepStaleRoots(SYSTEM_TEMP, Date.now(), STALE_ROOT_AGE_HOURS * 3600 * 1000);
  if (swept.removed.length > 0) {
    console.error(
      `selftest: removed ${swept.removed.length} rigc-selftest- root(s) untouched for more than ${STALE_ROOT_AGE_HOURS} h from ${SYSTEM_TEMP}, ` +
        `${(swept.bytes / 1048576).toFixed(1)} MB of files, left by runs killed by a signal`,
    );
  }
  for (const failure of swept.failed) console.error(`selftest: could not remove a stale rigc-selftest- root, ${failure}`);
}

/** Configure `tally` for a `--shard <i>/<n>` run against the tracked durations base. */
export function prepareShardRun(tally: RunTally, runnerDir: string, shard: { i: number; n: number }): void {
  tally.shard = shard;
  tally.states = runStates();
  // Issue #1128: dealt longest-first over the tracked durations base; a suite it lacks, round-robin.
  tally.plan = shardPlan(readShardsBase(runnerDir), shard.n);
}

/**
 * Validate and load shard documents for a `--merge` run (issue #1116), printing
 * one summary line per shard. Exits 2 when the documents are not one run.
 */
export function prepareMergeRun(tally: RunTally, files: readonly string[], source: string): void {
  const read = readShardDocuments(files);
  const refusals = [...read.refusals, ...(read.refusals.length === 0 ? mergeRefusals(read.given, source) : [])];
  if (refusals.length > 0) {
    console.error(`rigc selftest: --merge refused ${files.length} document(s) — they are not one run's shards:`);
    for (const refusal of refusals) console.error(`  ${refusal}`);
    process.exit(2);
  }
  const replay = new MergeReplay(read.given, true);
  tally.replay = replay;
  tally.states = runStates();
  for (const doc of replay.docs) tally.absorbOutside(doc.outside);
  replay.docs.forEach((doc, from) => {
    const fails = doc.run.reduce((sum, record) => sum + record.block.fails, 0);
    const cases = doc.run.reduce((sum, record) => sum + record.block.controls, 0);
    console.log(
      `merge: ${replay.label(from)} — ${basename(replay.files[from])}: ${doc.run.length} suite(s) run over ${cases} case line(s), ` +
        `${fails} FAIL, wall ${doc.wallSeconds.toFixed(1)} s, final rss ${doc.finalRss} MB, high-water ${doc.highWater} MB, exit ${doc.exit} (${doc.platform}, bun ${doc.bun})`,
    );
  });
}

/**
 * Intercept `console.log` while suites execute so `RunTally` observes every
 * printed line and `SUPPLIERS` attributes findings to the next case line.
 */
export function installSuiteConsoleHook(tally: RunTally): () => void {
  const printLine = console.log;
  console.log = (...args: unknown[]): void => {
    const line = args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' ');
    tally.observe(line);
    // The supplier check attributes what it found to the case the call was made for: the next case line printed.
    const word = gutterWord(line);
    const name = word !== null && VERDICT_GUTTER.includes(word) ? caseName(line) : null;
    if (name !== null) SUPPLIERS.caseLine(name);
    printLine(...args);
  };
  return () => {
    console.log = printLine;
  };
}
