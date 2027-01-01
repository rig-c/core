import { SHARDS_BASE_PATH } from './shard-plan.ts';
import type { RunTally } from './tally.ts';

/** What a run exits with, and the lines it says on the way out. */
interface RunVerdict {
  code: 1 | 2;
  lines: string[];
}

/** How a shard's suites were dealt (issue #1128): how many off the durations base, how many round-robin. */
function shardDealSentence(tally: RunTally): string {
  const merge = new Set(tally.leftToMerge);
  const dealt = tally.registered.filter((key) => !merge.has(key));
  const based = dealt.filter((key) => tally.plan.has(key)).length;
  return `Of the ${dealt.length} suite(s) the shards run, ${based} were dealt longest-first by ${SHARDS_BASE_PATH} and ${dealt.length - based} round-robin.`;
}

/** How a shard ends: its last line says it is one shard and is not a verdict, and it exits 2 when green, 1 when red. */
export function shardVerdict(tally: RunTally): RunVerdict | null {
  if (tally.shard === null) return null;
  const { i, n } = tally.shard;
  const ran = tally.blocks.map((block) => block.key);
  const merge = new Set(tally.leftToMerge);
  const others = tally.skipped.filter((block) => !merge.has(block.key)).length;
  const line =
    `rigc selftest: SHARD ${i}/${n} — not a verdict on the tree. ${ran.length} suite(s) ran [${ran.join(', ')}] over ` +
    `${tally.total} case line(s); ${others} suite(s) are other shards' and ${merge.size} read the whole run, so the merge ` +
    `runs them [${tally.leftToMerge.join(', ')}]. ${shardDealSentence(tally)} The verdict is \`bun selftest.ts --merge <file>…\` over every shard's --tally-out document.`;
  const bad = tally.failures;
  return bad > 0 ? { code: 1, lines: [`rigc selftest: ${bad} control(s) failed`, line] } : { code: 2, lines: [line] };
}

// ---------------------------------------------------------------------------
// a partial run cannot read as green (#937)
// ---------------------------------------------------------------------------
//
// `--only` exists because the whole run is long and anyone iterating on one
// suite reruns all of it to read one section. What it must not become is a
// second way to print a verdict. A green over three suites is a true statement
// about three suites and nothing else, and the summary's shape — `green — N
// deliberate breaks …` — is a statement about the tree. So a partial run never
// reaches the summary: it leaves through `partialVerdict`, whose exit is 2 when
// every named suite is green, 1 when one of them failed (a red found in part is
// a red in the whole, so that verdict IS the tree's), and whose last line says
// the run was partial and names every suite it did not run.

/**
 * The refusal for `--only` names this run never registered, or `null` when
 * there is none — the full run, or a partial one whose every name was found.
 *
 * Read off `registered`, the keys `of` was actually called with, so the list a
 * refusal offers is the registry itself rather than a copy of it. The price is
 * that the refusal comes after the named suites have run rather than before;
 * a name that is a typo leaves the ones spelled right measured and the run red
 * by name, which is the cheaper failure than a list that drifts from `main`.
 */
export function onlyRefusal(tally: RunTally): RunVerdict | null {
  if (tally.only === null) return null;
  const unknown = [...tally.only].filter((name) => !tally.registered.includes(name));
  if (unknown.length === 0) return null;
  return {
    code: 2,
    lines: [
      `rigc selftest: --only names ${unknown.length} suite(s) this run does not register: ` +
        `${unknown.map((name) => `"${name}"`).join(', ')} — nothing under that name was measured`,
      `  the suites this run registers, in the order it runs them: ${tally.registered.join(', ')}`,
    ],
  };
}

/**
 * How a run with `--only` ends, or `null` when it is not partial — no flag, or
 * a flag that named every suite, which is the full run spelled longhand and
 * gets the full run's summary and exit code.
 *
 * Called after the floor, so every suite it counts has been held to it: a
 * skipped suite opened one section and printed one `SKIP`, and a named one
 * ran and printed its cases.
 */
export function partialVerdict(tally: RunTally): RunVerdict | null {
  if (tally.only === null || tally.skipped.length === 0) return null;
  const ran = tally.blocks.map((block) => block.key);
  const skipped = tally.skipped.map((block) => block.key);
  const partial =
    `rigc selftest: PARTIAL run (--only) — not a verdict on the tree. ${ran.length} suite(s) ran ` +
    `[${ran.join(', ')}] over ${tally.total} case line(s); ${skipped.length} suite(s) were not run ` +
    `[${skipped.join(', ')}]. Run \`bun run selftest\` without --only before a pull request.`;
  const bad = tally.failures;
  return bad > 0 ? { code: 1, lines: [`rigc selftest: ${bad} control(s) failed`, partial] } : { code: 2, lines: [partial] };
}
