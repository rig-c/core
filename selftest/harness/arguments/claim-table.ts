/** How many arguments follow a flag on the command line, as its reader takes them (issue #1174). */
export type FlagArity = 'none' | 'one' | 'optional' | 'two' | 'one or more';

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

/** The line `--help` prints above `flagTableText()`. */
export const HELP_HEADER = 'bun selftest.ts [argument…] takes these arguments, and refuses any other by name before it runs anything:';

/** The table as `--help`, a refusal and CONTRIBUTING.md print it: one line per row, in the table's order. */
export function flagTableText(flags: readonly HarnessFlag[]): string {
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
export interface UnclaimedArgument {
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
export function unclaimedArguments(argv: readonly string[], flags: readonly HarnessFlag[]): UnclaimedArgument[] {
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
export function editDistanceUpTo2(a: string, b: string): number {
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
export function unclaimedLine(entry: UnclaimedArgument, flags: readonly HarnessFlag[]): string {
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
