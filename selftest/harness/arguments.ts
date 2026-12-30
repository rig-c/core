/**
 * rigc selftest — proof that the validator can go RED.
 *
 * A gate nobody has seen fail is not a gate. There are at least six ways to write
 * a wrong skeleton that Spine's own parser accepts without a murmur, so this file
 * takes real compiled artifacts, breaks them one way at a time, and asserts that
 * the named assertion fires for each break.
 *
 * There is a positive control for every suite too (the pristine artifacts must
 * come back with zero failures) — without it a validator that failed everything
 * would look like a validator that worked. A check with no positive control
 * manufactures false greens.
 *
 *   bun selftest.ts                      the public suite: everything below
 *   bun selftest.ts --help               every argument it takes, from the one
 *                                        table its readers answer to
 *                                        (`HARNESS_FLAGS`); any other is refused
 *                                        by name before anything runs
 *   RIGC_EMIT_HASHES_BASE=<hashes.json> bun selftest.ts
 *                                        the step-1 gates (MB07, MV09, MS12, MA12,
 *                                        MD07) held to that fuller base document
 *                                        instead of the tracked gallery base,
 *                                        tools/emit_hashes.base.json (issue #930)
 *
 * ## The public suite runs on fixtures this file generates
 *
 * ⭐ A break has to be aimed at something real to be a break at all: a mutant
 * names an attachment, a bone, an animation, and edits it. That used to make this
 * suite fixture-bound to one private project's art — a gate a fresh clone could
 * not run, which is the tool's central claim left undemonstrable by anybody who
 * did not already have the fixtures.
 *
 * So the fixtures are written fresh into a temp directory on every run, by
 * [`fixtures/public.ts`](fixtures/public.ts). Nine of them, one per shape the
 * assertions care about: `overlay_probe`, `articulated_probe`,
 * `contained_probe`, `segments_probe` (with no manifest), `skirt_probe`,
 * `pass_through_probe`, `leg_stop_probe`, `overlap_probe` and `preroll_probe`. Two further suites build their own even smaller rigs inline
 * (static rigs, draw-order timelines).
 *
 * Other suites measure against the official Spine example corpus that
 * `bun run fetch-examples` downloads. How many is deliberately not stated here.
 * The count that used to close this sentence said `two`; when it was finally
 * measured the corpus-absent run printed a HOLE under seven suite headers, and
 * an EIGHTH suite turned out to read the corpus without printing one at all
 * (issue #617) — so the figure was wrong, and the thing it was wrong about was
 * not the one anybody was counting. The run prints the list itself now, because
 * a suite that reads the corpus reports its absence BY NAME — a HOLE, never a
 * pass — and `TY20` holds those two readings of the tree against each other.
 *
 * ## What `--cuts` adds
 *
 * A cuts table is a project's own registry of cuts with measured art behind them.
 * When one is supplied, an EXTRA suite compiles every cut in it and holds the
 * result to the same gate — a regression test for the owning project, run against
 * the real geometry the fixtures only stand in for. Without one, that suite says
 * it was skipped and the run still passes on the public suite alone.
 *
 * ## What `--only` does, and why it always exits non-zero
 *
 * The whole run is long, and anyone iterating on one suite needs one section.
 * `--only core,run-tally` runs the named suites exactly as the full run does,
 * in the full run's order. A name is the key `main` registers the suite under
 * (`tally.of('core', …)`), not its section's title; a name that matches none is
 * refused with every key listed. Every other suite opens its section and prints one
 * `SKIP  <suite>: not run — --only` line, so the floor holds it like any suite
 * that did not run. The run then ends WITHOUT the summary: its last line says
 * it was partial and names every suite it skipped, and it exits 2 even when
 * every named suite is green. A partial green is a true statement about the
 * suites named and none about the tree, and the summary's shape is a statement
 * about the tree. A named suite that fails exits 1 as it would in the full run:
 * a red found in part is a red in the whole. `--only` naming every suite is the
 * full run and ends like one. `run-tally` measures the run it is part of, so it
 * is skipped with that reason unless a suite before it printed a case — name
 * one beside it, as above. It is a development aid — the full run, with no
 * `--only`, is the verdict, and it is what a pull request is checked by.
 *
 * ## What every suite prints at its end
 *
 * One line under the suite's last case — `suite <key>: <n> case line(s), <t> s,
 * rss <MB> MB (<±MB> MB), heap <MB> MB (<±MB> MB), ext <MB> MB` — its seconds
 * off a clock around its call and the process's resident set after it with the
 * suite's own change to it (issue #1116), then the JS heap and the external
 * buffers after a forced collection (issue #1121) — an upper bound on what the
 * suite RETAINED, which is what tells retention from pages the allocator holds.
 * Before the verdict line the run prints the heaviest suites by time, by RSS
 * growth and by heap growth, and its wall time less every suite's own as the
 * harness's overhead. `TY23` holds every suite the run called to a printed
 * line of the time and the RSS, and `TY24` to the heap and external figures.
 * The run's high-water RSS is then held under its runtime's tracked base
 * (`tools/selftest_memory.base.json`, one row per platform and Bun release
 * line, written by `--memory-base`) times a stated margin; `TY25` plants a
 * retaining suite against it and `TY26` holds the live run, as a SKIP and a
 * HOLE naming the runtime and the command where it has no row (issue #1490;
 * `TY47`–`TY49` hold the row's selection, the HOLE and the major.minor key).
 * A suite that ran units through `inParallel` ends its line with `children
 * high-water <MB> MB (<unit>)` — the largest peak of any child it started, as
 * the driver read it of the child (issue #1143) — and each suite's is held
 * under that suite's own children's figure in the same base, × a margin sized
 * on CI's spread (issue #1166): `TY40` holds the live run, and its plant, a
 * unit holding one MB over the heaviest suite's bound, is named by label — or,
 * when the driver read the plant's peak below what it held (macOS under memory
 * pressure, issue #1185), `TY40` is a SKIP stating both figures, never a FAIL.
 *
 * ## What `--shard` and `--merge` do
 *
 * `--shard i/n` runs the suites dealt to shard `i` — longest-first over the
 * per-suite seconds in `tools/selftest_shards.base.json` (written by `--merge …
 * --shards-base`), and round-robin by registration index for a suite the base
 * has no entry for (issue #1128) — exactly as the full run runs them, prints one
 * `SKIP … — --shard` line for each of the rest, and ends like `--only`: exit 2
 * when green, 1 when red, never the summary. With `--tally-out` it writes a
 * document of every suite it ran — the block the floor holds, the gutter, the
 * printed time and memory, the value the suite handed back, its FAIL lines and
 * its share of the run state later suites read. `--merge` refuses by name a set
 * of documents that is not one run's shards each once, then replays the run:
 * each registration reads its block off the shard that ran it, and the three
 * suites that read the whole run (`whole: true` where they are registered —
 * `seeded-random`, `run-tally`, `verdict-suppliers`) are called by the merge
 * after every earlier suite's share has been applied. The floor, the tables,
 * the verdict and the summary are then this file's one-process code over the
 * replayed numbers; each shard's high-water is held to the memory ceiling as
 * its own process. `TY27`–`TY31` hold the shard, the merge's equality with one
 * process at n = 1 and n = 3, its refusals, a red shard and an unrun suite;
 * `TY34`–`TY35` the deal and shards dealt two ways. `--tally-out <file>` beside
 * `--merge` writes the merged run's document — the commit, every shard's exit,
 * the merge's exit and the census — on every way a merge that read its
 * documents ends (issue #1249); `scripts/prepublish_gate.ts` reads it, and
 * `TY46` holds that reader to the writer's own document. `--memory-base-children
 * [<file>]` has a green merge write the children's half of its platform's
 * memory-base entry off the shards' documents, leaving the parent's (issue
 * #1144); `TY41` holds that write to the documents and a red merge to none.
 * Both writers keep every tracked children's figure whatever the run read and
 * say so beside the run's, add one only for a suite the base lacks, and only
 * `--reset-children-base` moves one, up or down (issue #1166); `TY43` holds
 * every case.
 *
 * ## What `--jobs` does
 *
 * A suite's independent units — `render-hashes`' `render_hashes.ts` runs and
 * CLI batches, `packer`'s packs by set, `core`'s posing-heavy controls,
 * `mesh-compare`'s runs of controls — run up to `--jobs` at once through
 * `inParallel` (issues #1128, #1133, #1300), and the suite prints its case lines
 * after every unit has finished, in the sequential order, so the log is one text
 * at any `--jobs`. `TY32` holds the flag's refusals, `TY33` the order and a
 * plant that interleaves units' lines, `RH08`, `PK105`, `CO41`–`CO42` and
 * `MQ143` the four suites' units.
 */
import { type ShardSpec } from './run-tally.ts';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { type CutTable } from '../suites/registered-cut.ts';

/** How many arguments follow a flag on the command line, as its reader takes them (issue #1174). */
type FlagArity = 'none' | 'one' | 'optional' | 'two' | 'one or more';

/** One argument the harness takes: a row of `HARNESS_FLAGS`. */
export interface HarnessFlag {
  /** The one spelling a reader reads. */
  spelling: string;
  /** What follows it, as the table prints it; '' when nothing does. */
  values: string;
  /**
   * What the claim pass takes after the flag: `one` the next argument whatever
   * it is, `two` the next two, `optional` the next unless it starts with `--`,
   * `one or more` every following argument up to the next that starts with
   * `--`. The readers refuse a missing or `--` value before the claim pass runs,
   * so this is the reading they make of a line they accepted.
   */
  arity: FlagArity;
  /** The environment variable its reader also reads, or ''. */
  environment: string;
  /** `caller` for a person or CI; `parent` for a flag a run passes a process it starts. */
  passedBy: 'caller' | 'parent';
  meaning: string;
}

export function readHarnessArguments(HARNESS_FLAGS: readonly HarnessFlag[]) {
  /** The line `--help` prints above `flagTableText()`. */
  const HELP_HEADER = 'bun selftest.ts [argument…] takes these arguments, and refuses any other by name before it runs anything:';

  /** The spellings the readers have named, in the order they named them (`readerOf`). */
  const FLAGS_READ = new Set<string>();

  /**
   * The row a reader reads, by its spelling — refused, exit 2, when the table has
   * none, because a reader of a flag the table does not list is one whose flag
   * the claim pass would refuse (issue #1174).
   */
  function readerOf(spelling: string): HarnessFlag {
    const row = HARNESS_FLAGS.find((flag) => flag.spelling === spelling);
    if (row === undefined) {
      console.error(`selftest: a reader reads ${spelling}, which HARNESS_FLAGS has no row for; add its row, or the claim pass refuses every line that gives it`);
      process.exit(2);
    }
    FLAGS_READ.add(spelling);
    return row;
  }

  /** The table as `--help`, a refusal and CONTRIBUTING.md print it: one line per row, in the table's order. */
  function flagTableText(flags: readonly HarnessFlag[] = HARNESS_FLAGS): string {
    const left = flags.map((flag) => (flag.values === '' ? flag.spelling : `${flag.spelling} ${flag.values}`));
    const width = Math.max(...left.map((text) => text.length));
    return flags
      .map((flag, k) => {
        // A flag that takes no value has a switch for a variable, and its reader takes 1 (`parseKeepTemp`).
        const variable = flag.environment === '' ? [] : [`or ${flag.environment}=${flag.arity === 'none' ? '1' : flag.values}`];
        const notes = [...variable, ...(flag.passedBy === 'parent' ? ['passed by a run to a process it starts'] : [])];
        return `  ${left[k].padEnd(width)}  ${flag.meaning}${notes.length === 0 ? '' : ` (${notes.join('; ')})`}`;
      })
      .join('\n');
  }

  /** One argument the claim pass did not claim: its 1-based position, the argument as given, and why. */
  interface UnclaimedArgument {
    at: number;
    argument: string;
    repeated: boolean;
  }

  /**
   * Walk `argv` by the table (issue #1174): a row's spelling claims itself and
   * the values its arity takes, and everything else is unclaimed — an unknown
   * argument, a stray positional, or a flag given again (every reader reads the
   * first; a repeat, and its values, are read by none). Pure, so `TY45` holds the
   * arities without starting a process.
   */
  function unclaimedArguments(argv: readonly string[], flags: readonly HarnessFlag[] = HARNESS_FLAGS): UnclaimedArgument[] {
    const unclaimed: UnclaimedArgument[] = [];
    const seen = new Set<string>();
    for (let k = 0; k < argv.length; k++) {
      const row = flags.find((flag) => flag.spelling === argv[k]);
      if (row === undefined) {
        unclaimed.push({ at: k + 1, argument: argv[k], repeated: false });
        continue;
      }
      if (seen.has(row.spelling)) unclaimed.push({ at: k + 1, argument: argv[k], repeated: true });
      seen.add(row.spelling);
      const isValue = (j: number): boolean => j < argv.length && !argv[j].startsWith('--');
      if (row.arity === 'one') k = Math.min(k + 1, argv.length - 1);
      else if (row.arity === 'two') k = Math.min(k + 2, argv.length - 1);
      else if (row.arity === 'optional' && isValue(k + 1)) k++;
      else if (row.arity === 'one or more') while (isValue(k + 1)) k++;
    }
    return unclaimed;
  }

  /** The optimal-string-alignment distance between `a` and `b` capped at 2: one insertion, deletion, substitution or swap of neighbours is 1. */
  function editDistanceUpTo2(a: string, b: string): number {
    if (Math.abs(a.length - b.length) > 2) return 2;
    const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return Math.min(d[a.length][b.length], 2);
  }

  /**
   * The refusal line for one unclaimed argument. It names a flag only when the
   * rule leaves no choice: `<flag>=<value>` where `<flag>` is a row, or one edit
   * (`editDistanceUpTo2`) from exactly one row's spelling — two as near, and it
   * names neither.
   */
  function unclaimedLine(entry: UnclaimedArgument, flags: readonly HarnessFlag[] = HARNESS_FLAGS): string {
    const given = `argument ${entry.at}, ${JSON.stringify(entry.argument)},`;
    if (entry.repeated) return `selftest: ${given} gives ${entry.argument} a second time; every reader reads the first, so give it once`;
    const equals = /^(-[^=]*)=/.exec(entry.argument);
    const joined = equals === null ? undefined : flags.find((flag) => flag.spelling === equals[1]);
    if (joined !== undefined) {
      const how = joined.arity === 'none' ? 'takes no value' : 'takes its value as the next argument, not after =';
      return `selftest: ${given} is not an argument this harness takes; ${joined.spelling} ${how}`;
    }
    const near = flags.filter((flag) => editDistanceUpTo2(entry.argument, flag.spelling) === 1);
    return `selftest: ${given} is not an argument this harness takes${near.length === 1 ? `; one edit from ${near[0].spelling}` : ''}`;
  }

  /**
   * The cuts table, if one was named. `null` is a normal outcome, not a failure:
   * the public suite does not need it and the extra suite says so out loud.
   *
   * ⚠️ A path that was NAMED and is not there is a different thing entirely, and it
   * exits 2. Treating a typo as "no cuts file" would mean the one caller who asked
   * for the extra suite is the one caller who silently does not get it.
   */
  function readCutTable(): { file: string; dir: string; table: CutTable } | null {
    const argv = process.argv.slice(2);
    const cuts = readerOf('--cuts');
    const flag = argv.indexOf(cuts.spelling);
    let named: string | null = null;
    if (flag !== -1) {
      const value = argv[flag + 1];
      if (!value) {
        console.error('selftest: --cuts needs a path');
        process.exit(2);
      }
      named = resolve(value);
    } else if (process.env[cuts.environment]) {
      named = resolve(process.env[cuts.environment] ?? '');
    }
    if (named === null) return null;
    if (!existsSync(named)) {
      console.error(`selftest: --cuts named ${named}, which does not exist`);
      process.exit(2);
    }
    return { file: named, dir: dirname(named), table: JSON.parse(readFileSync(named, 'utf8')) as CutTable };
  }

  const CUTS = readCutTable();

  /**
   * The suites `--only` names, or `null` when the flag is absent and this is the
   * full run (issue #937).
   *
   * ⚠️ Every malformed spelling exits 2 here rather than being read generously: a
   * flag with no value, an empty name between commas, a name given twice, the flag
   * given twice. Each is a run whose caller meant something this parser would
   * otherwise have to guess, and the guess would decide which suites a verdict
   * covers. Whether a name is one this file registers is NOT decided here: the
   * registry is the sequence of `tally.of` calls in `main`, and a second list of
   * suite names kept beside it is the hand-kept table this file refuses. So an
   * unknown name is refused once the registry has been walked (`onlyRefusal`).
   */
  function readOnlyList(argv: readonly string[]): ReadonlySet<string> | null {
    const { spelling } = readerOf('--only');
    const at = argv.indexOf(spelling);
    if (at === -1) return null;
    if (argv.indexOf(spelling, at + 1) !== -1) {
      console.error('selftest: --only was given twice; name every suite in one comma-separated list');
      process.exit(2);
    }
    const value = argv[at + 1];
    if (value === undefined || value.startsWith('--')) {
      console.error('selftest: --only needs a comma-separated list of suite names, e.g. --only core,run-tally');
      process.exit(2);
    }
    const refusals: string[] = [];
    const seen = new Set<string>();
    for (const name of value.split(',')) {
      if (name === '') refusals.push(`--only ${value} holds an empty name between its commas`);
      else if (seen.has(name)) refusals.push(`--only ${value} names the suite "${name}" twice`);
      seen.add(name);
    }
    if (refusals.length > 0) {
      for (const refusal of refusals) console.error(`selftest: ${refusal}`);
      process.exit(2);
    }
    return seen;
  }

  const ONLY = readOnlyList(process.argv.slice(2));

  /**
   * Whether this run writes its platform's entry of the memory base when it ends
   * green (issue #1121, `TY26`). Refused beside `--only`: a partial run's final
   * RSS is the high-water of the suites it ran, not of the run the base stands for.
   */
  const WRITE_MEMORY_BASE = ((): boolean => {
    const argv = process.argv.slice(2);
    if (!argv.includes(readerOf('--memory-base').spelling)) return false;
    if (ONLY !== null) {
      console.error('selftest: --memory-base writes the high-water RSS of the FULL run; it cannot be given with --only');
      process.exit(2);
    }
    return true;
  })();

  /**
   * `--shard`'s value read as `i/n`, or the refusal naming what is wrong with it.
   * Pure, so `TY27` can hold every refusal by name without starting a process.
   *
   * ⚠️ Read strictly, for `readOnlyList`'s reason: `0/3`, `4/3`, `1/0`, `1.5/3`,
   * `+1/3`, `1/3/2` and ` 1/3` are each a caller who meant something, and a
   * generous reading would decide which suites a shard covers by guessing.
   */
  function parseShardSpec(value: string): ShardSpec | string {
    const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(value);
    if (match === null) {
      return `--shard ${JSON.stringify(value)} is not <i>/<n> with i and n whole numbers from 1, e.g. --shard 2/3`;
    }
    const i = Number(match[1]);
    const n = Number(match[2]);
    if (i > n) return `--shard ${value} names shard ${i} of ${n}; a shard's i runs from 1 to n`;
    return { i, n };
  }

  /**
   * The value a flag names, from the command line or else from its environment
   * variable — `RIGC_CUTS`'s precedent, and the reason CI's step can stay
   * `bun run selftest` (`CUR112` holds that exact line) while each matrix job
   * names its own shard. `null` when neither names one; a flag with no value
   * exits 2.
   */
  function flagOrEnvironment(argv: readonly string[], row: HarnessFlag): string | null {
    const { spelling: flag, environment: variable } = row;
    const at = argv.indexOf(flag);
    if (at !== -1) {
      if (argv.indexOf(flag, at + 1) !== -1) {
        console.error(`selftest: ${flag} was given twice`);
        process.exit(2);
      }
      const value = argv[at + 1];
      if (value === undefined || value.startsWith('--')) {
        console.error(`selftest: ${flag} needs a value`);
        process.exit(2);
      }
      return value;
    }
    const fromEnvironment = process.env[variable];
    return fromEnvironment === undefined || fromEnvironment === '' ? null : fromEnvironment;
  }

  /**
   * `--shard <i>/<n>` (or `RIGC_SHARD`): this process runs the suites dealt to
   * shard `i` — longest-first over `SHARDS_BASE_PATH`, round-robin by
   * registration index where the base has no entry (issue #1128) — exactly as
   * the full run runs them, and none of the rest (issue #1116). Refused beside `--only` (two
   * ways of choosing suites, and a run choosing by both would be choosing by
   * neither) and beside `--memory-base` (a shard's high-water is not the run's).
   */
  const SHARD = ((): ShardSpec | null => {
    const value = flagOrEnvironment(process.argv.slice(2), readerOf('--shard'));
    if (value === null) return null;
    const read = parseShardSpec(value);
    if (typeof read === 'string') {
      console.error(`selftest: ${read}`);
      process.exit(2);
    }
    if (ONLY !== null) {
      console.error('selftest: --shard and --only both choose which suites run; give one of them');
      process.exit(2);
    }
    if (WRITE_MEMORY_BASE) {
      console.error("selftest: --memory-base writes the high-water RSS of the FULL run; a shard's is the high-water of the suites it ran");
      process.exit(2);
    }
    return read;
  })();

  /**
   * `--tally-out <file>` (or `RIGC_TALLY_OUT`): where this process writes its
   * tally document. Under `--shard`, the shard's — the one thing `--merge` reads.
   * Under `--merge` (issue #1249), the merged run's: the commit, the shards'
   * exits and the census `scripts/prepublish_gate.ts` holds before it accepts a
   * sharded run in place of the one-process selftest a publish would otherwise
   * run. Refused with neither: a one-process run's tally is its summary.
   */
  const TALLY_OUT = ((): string | null => {
    const value = flagOrEnvironment(process.argv.slice(2), readerOf('--tally-out'));
    if (value === null) return null;
    if (SHARD === null && !process.argv.slice(2).includes('--merge')) {
      console.error("selftest: --tally-out writes a shard's or a merge's tally document; it needs --shard <i>/<n> (or RIGC_SHARD) or --merge <file>…");
      process.exit(2);
    }
    return resolve(value);
  })();

  /**
   * `--merge <file>…`: the shard documents whose merge is the verdict (issue
   * #1116) — every argument after the flag up to the next `--` flag. Refused
   * beside any flag that chooses or measures suites in this process: the merge
   * reads what the shards ran, and runs only the suites that read the whole run.
   */
  const MERGE = ((): string[] | null => {
    const argv = process.argv.slice(2);
    const at = argv.indexOf(readerOf('--merge').spelling);
    if (at === -1) return null;
    const files: string[] = [];
    for (let k = at + 1; k < argv.length && !argv[k].startsWith('--'); k++) files.push(resolve(argv[k]));
    if (files.length === 0) {
      console.error('selftest: --merge needs the shard documents, e.g. --merge shard-1.json shard-2.json shard-3.json');
      process.exit(2);
    }
    for (const [flag, given] of [['--only', ONLY !== null], ['--shard', SHARD !== null], ['--memory-base', WRITE_MEMORY_BASE]] as const) {
      if (given) {
        // Issue #1144: the children's half is a merge's to write, under its own flag; the parent's is not.
        const children = flag === '--memory-base' ? " — a merge writes only the children's half of the memory base, with --memory-base-children [<file>]" : '';
        console.error(`selftest: --merge reads the shards' documents and cannot be given with ${flag}${children}`);
        process.exit(2);
      }
    }
    return files;
  })();
  /**
   * `--shards-base [<file>]` (issue #1128): a green merge writes the durations
   * base off its own per-suite seconds — the durations the next `--shard` deals
   * from — to `<file>`, or to `SHARDS_BASE_PATH` when no file follows the flag
   * (CI names a file under its temp directory and uploads it, so the tracked base
   * can be rewritten from CI's own seconds). Refused without `--merge`: one
   * process's or one shard's seconds are not the run's. It changes nothing else:
   * the file is written after the verdict and the memory ceiling, so a red merge
   * exits red before it and writes nothing.
   */
  const WRITE_SHARDS_BASE = ((): string | null => {
    const argv = process.argv.slice(2);
    const at = argv.indexOf(readerOf('--shards-base').spelling);
    if (at === -1) return null;
    if (MERGE === null) {
      console.error("selftest: --shards-base writes the durations base off a merged run's per-suite seconds; it needs --merge <file>…");
      process.exit(2);
    }
    if (argv.indexOf('--shards-base', at + 1) !== -1) {
      console.error('selftest: --shards-base was given twice');
      process.exit(2);
    }
    const named = argv[at + 1];
    // '' stands for the tracked path, resolved where it is written (`SHARDS_BASE_PATH` is declared further down).
    return named === undefined || named.startsWith('--') ? '' : resolve(named);
  })();
  /**
   * `--memory-base-children [<file>]` (issue #1144): a green merge writes the
   * CHILDREN'S half of its platform's memory-base entry — `children: {highWater,
   * jobs}`, the largest child any suite of the merged run measured and the
   * `--jobs` the processes that measured it ran at — to `<file>`, or over
   * `MEMORY_BASE_PATH` when no file follows the flag (CI names a file under its
   * temp directory and uploads it). The entry's parent half — `highWater`,
   * `suites`, `bun` — is kept as the one-process run wrote it, because a shard's
   * high-water is not the run's; a child's peak is the same whichever process
   * started it, so the largest over the shards' documents is the run's.
   *
   * Its own flag rather than `--memory-base` under `--merge`, because that
   * refusal stays true: `--memory-base` writes both halves off ONE process, and
   * a merge has no one process whose high-water is the run's. Refused without
   * `--merge`: a one-process run writes both halves with `--memory-base`, and a
   * shard's children are a share of the run. It changes nothing else: the file
   * is written after the verdict and the memory ceiling, so a red merge exits red
   * before it and writes nothing, and `mergedChildrenBase` refuses a red tally
   * itself as well (`TY41`).
   */
  const WRITE_CHILDREN_BASE = ((): string | null => {
    const argv = process.argv.slice(2);
    const at = argv.indexOf(readerOf('--memory-base-children').spelling);
    if (at === -1) return null;
    if (MERGE === null) {
      console.error(
        "selftest: --memory-base-children writes the children's half of the memory base off a merged run's shard documents; it needs --merge <file>… " +
          '(a one-process full run writes both halves with --memory-base)',
      );
      process.exit(2);
    }
    if (argv.indexOf('--memory-base-children', at + 1) !== -1) {
      console.error('selftest: --memory-base-children was given twice');
      process.exit(2);
    }
    const named = argv[at + 1];
    // '' stands for the tracked path, resolved where it is written (`MEMORY_BASE_PATH` is declared further down).
    return named === undefined || named.startsWith('--') ? '' : resolve(named);
  })();
  /**
   * `--reset-children-base` (issues #1151, #1166): the one spelling under which
   * a writer of the children's figures — `--memory-base` or
   * `--memory-base-children` — moves a tracked figure, up or down, or replaces
   * figures read at another `--jobs`. Without it both writers keep every tracked
   * figure whatever the run read (`writtenChildren`), add one only for a suite
   * the base holds none for, and their line says which they kept beside this
   * run's. A companion rather than a value of either flag:
   * `--memory-base` takes no value, `--memory-base-children`'s value is a path,
   * and the shards base's writer has no such rule, so a bare `--reset` would read
   * as resetting something it does not. Refused without either writer, since it
   * would then change nothing — a caller who typed it expected a write.
   */
  const RESET_CHILDREN_BASE = ((): boolean => {
    const argv = process.argv.slice(2);
    const at = argv.indexOf(readerOf('--reset-children-base').spelling);
    if (at === -1) return false;
    if (argv.indexOf('--reset-children-base', at + 1) !== -1) {
      console.error('selftest: --reset-children-base was given twice');
      process.exit(2);
    }
    if (!WRITE_MEMORY_BASE && WRITE_CHILDREN_BASE === null) {
      console.error(
        "selftest: --reset-children-base lets a writer of the children's memory base move a tracked figure, up or down, or replace figures read at another --jobs; " +
          'it needs --memory-base (a green one-process full run) or --merge <file>… --memory-base-children [<file>], and without either it writes nothing',
      );
      process.exit(2);
    }
    return true;
  })();
  // Read once, above; a child this run starts is not a shard of it.
  delete process.env.RIGC_SHARD;
  delete process.env.RIGC_TALLY_OUT;

  /**
   * `--jobs`'s value read as a whole number from 1, or the refusal naming what is
   * wrong with it (issue #1128). Pure, so `TY32` holds every refusal by name.
   * Read strictly for `parseShardSpec`'s reason: `0`, `-1`, `x`, `1.5`, `+2` and
   * ` 2` are each a caller who meant something a generous reading would guess.
   */
  function parseJobs(value: string): number | string {
    if (!/^[1-9]\d*$/.test(value)) return `--jobs ${JSON.stringify(value)} is not a whole number of concurrent units from 1, e.g. --jobs 2`;
    return Number(value);
  }

  /**
   * `--jobs <n>` (or `RIGC_JOBS`): how many of a suite's independent units run
   * at once (issue #1128) — the units `inParallel` is handed, today the heavy
   * subprocesses of `render-hashes`, the packs by set of `packer` and the
   * posing-heavy controls of `core` (issue #1133). Absent, the
   * machine's cores as Bun reports them, never under 1. `--jobs 1` is the run as
   * it was before the flag existed: every unit in order, in this process's turn.
   *
   * 🔒 Whatever `n`, the printed log is the same text (`TY33`, `RH08`, `PK105`, `CO41`):
   * a unit prints nothing, the suite prints its case lines after every unit it
   * reads has finished, in the order the sequential run prints them.
   */
  const JOBS = ((): number => {
    const value = flagOrEnvironment(process.argv.slice(2), readerOf('--jobs'));
    if (value === null) return Math.max(1, Math.floor(navigator.hardwareConcurrency || 1));
    const read = parseJobs(value);
    if (typeof read === 'string') {
      console.error(`selftest: ${read}`);
      process.exit(2);
    }
    return read;
  })();

  /**
   * `--unit <spec.json> <out.json>`: this process is one unit `inUnits` handed
   * out (issue #1128) — it runs that unit's work and writes its value, and runs
   * no suite. Not a flag for a person; it is how a pack in another process is
   * the same code as a pack in this one.
   */
  const UNIT = ((): { input: string; output: string } | null => {
    const argv = process.argv.slice(2);
    const at = argv.indexOf(readerOf('--unit').spelling);
    if (at === -1) return null;
    const input = argv[at + 1];
    const output = argv[at + 2];
    if (input === undefined || output === undefined || input.startsWith('--') || output.startsWith('--')) {
      console.error('selftest: --unit needs <spec.json> <out.json>; it is how a suite hands one of its units to another process');
      process.exit(2);
    }
    return { input, output };
  })();

  /**
   * `--keep-temp` (or `RIGC_KEEP_TEMP=1`) read strictly (issue #1137): `true` to
   * keep this process's temp root, `false` for the default, or the refusal naming
   * the spelling — `parseJobs`' reason: `--keep-temp=1`, `--keep-temps`,
   * `RIGC_KEEP_TEMP=yes` are each a caller who meant something, and a generous
   * reading would decide by guessing whether the run cleans up. Pure, so `TY39`
   * holds every refusal by name without starting a process.
   */
  function parseKeepTemp(argv: readonly string[], fromEnvironment: string | undefined): boolean | string {
    const spelled = argv.filter((arg) => /^--keep[-_]?temp/i.test(arg));
    for (const arg of spelled) if (arg !== '--keep-temp') return `${JSON.stringify(arg)} is not --keep-temp, which is spelled exactly so and takes no value`;
    if (spelled.length > 1) return '--keep-temp was given twice';
    if (fromEnvironment !== undefined && fromEnvironment !== '' && fromEnvironment !== '1') {
      return `RIGC_KEEP_TEMP=${JSON.stringify(fromEnvironment)} is not 1; set it to 1 to keep this run's temp root, or leave it unset`;
    }
    return spelled.length === 1 || fromEnvironment === '1';
  }

  /**
   * Whether this process keeps its temp root when it ends (issue #1137). Read
   * once and taken out of the environment: a child this run starts — a `--unit`
   * process, a selftest a control starts — removes its own root unless it is
   * asked by its own command line.
   */
  const KEEP_TEMP = ((): boolean => {
    const read = parseKeepTemp(process.argv.slice(2), process.env[readerOf('--keep-temp').environment]);
    if (typeof read === 'string') {
      console.error(`selftest: ${read}`);
      process.exit(2);
    }
    return read;
  })();
  delete process.env.RIGC_KEEP_TEMP;

  return {
    CUTS, ONLY, WRITE_MEMORY_BASE, SHARD, TALLY_OUT, MERGE, WRITE_SHARDS_BASE,
    WRITE_CHILDREN_BASE, RESET_CHILDREN_BASE, JOBS, UNIT, KEEP_TEMP,
    FLAGS_READ, readerOf, flagTableText, unclaimedArguments, unclaimedLine,
    parseShardSpec, parseJobs, parseKeepTemp, HELP_HEADER,
  };
}
