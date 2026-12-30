export class UsageError extends Error {}

/**
 * A usage error that is one required flag missing from a spelled-out cut —
 * printed as its one line and exit 2, without the usage block under it (issue
 * #1466). The catalogue under `--out is required` buried the only line that
 * said what to add, which is `PoseError`'s reason for printing alone. Still a
 * `UsageError`, so every reader that asks whether an invocation was refused
 * reads it as one.
 */
export class MissingFlagError extends UsageError {}

// ---------------------------------------------------------------------------
// argument parsing
// ---------------------------------------------------------------------------

/**
 * The flags that are switches rather than `--flag value` pairs.
 *
 * Listed by name rather than inferred from "the next argument looks like a
 * flag": inferring it would turn `--out --json report.json` — a real typo, a
 * missing value — into a silently accepted switch plus a stray positional.
 *
 * ⚠️ This set and `FLAG_VALUES` are two halves of one statement, and they are
 * the halves a reader and the parser read separately: a flag absent from
 * `FLAG_VALUES` is printed bare in every usage line and flag table, and a flag
 * present here is the only kind the parser will accept bare. `all-bones` was in
 * one half and not the other for two releases — documented bare in `bonedist`'s
 * usage line, in the shared flag table, and in the hint `src/bonedist.ts` prints
 * under a truncated bone table, while the parser fell through to the value
 * branch and answered the caller who followed that hint with `rigc: --all-bones
 * needs a value` (issue #328). `CLI10`/`CLI11` in `selftest.ts` now hold the two
 * halves together by reading `--help` rather than by naming a flag.
 */
export const BOOLEAN_FLAGS: ReadonlySet<string> = new Set(['all', 'all-frames', 'all-bones', 'help', 'copy-images', 'again', 'pack', 'copy', 'geometry', 'seam-cells', 'folds', 'extremes', 'extremes-only', 'overlaps', 'sheet', 'loop-seam', 'accept-skeleton-differences', 'keep-pages', 'dim']);

/**
 * The flags a command is allowed to spell more than once.
 *
 * `vote --candidate` is, because a ballot is *by definition* several
 * candidates; `preview --candidate` is, because a pane per candidate on one
 * page is what an agent otherwise builds by hand (issue #837); and `diff --as`
 * is, because a skeleton has as many shots as it has and one pairing per flag is the only spelling that keeps each pair a pair
 * (issue #720). Everywhere else a repeat is a mistake and is refused: `check
 * --candidate a --candidate b` used to take `b` silently, which is a report
 * about a rig the caller did not think they were asking about.
 */
export const REPEATABLE_FLAGS: Record<string, ReadonlySet<string>> = {
  vote: new Set(['candidate']),
  diff: new Set(['as']),
  preview: new Set(['candidate']),
};

/**
 * `--flag value` pairs plus the leftover positionals, in order.
 *
 * `lists` carries every occurrence of every flag and `flags` carries the last
 * one, so a command that wants a repeated flag reads `lists` and the ones that
 * do not are untouched by the addition. A name check runs before reading the
 * value so a misspelt flag can be refused even when it has no value.
 */
export function parseArgs(
  argv: string[],
  repeatable: ReadonlySet<string> = new Set(),
  checkFlagName?: (name: string) => void,
): { flags: Record<string, string>; lists: Record<string, string[]>; positional: string[] } {
  const flags: Record<string, string> = Object.create(null);
  const lists: Record<string, string[]> = Object.create(null);
  const positional: string[] = [];
  const take = (name: string, value: string): void => {
    if (flags[name] !== undefined && !repeatable.has(name)) {
      throw new UsageError(
        `--${name} was given more than once (${JSON.stringify(flags[name])} then ${JSON.stringify(value)}); ` +
          'this command takes it once',
      );
    }
    flags[name] = value;
    (lists[name] ??= []).push(value);
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const name = arg.slice(2, eq === -1 ? undefined : eq);
      checkFlagName?.(name);
      if (eq !== -1) {
        take(name, arg.slice(eq + 1));
      } else if (BOOLEAN_FLAGS.has(name)) {
        take(name, 'true');
      } else {
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('--')) throw new UsageError(`${arg} needs a value`);
        take(name, next);
        i++;
      }
    } else {
      positional.push(arg);
    }
  }
  return { flags, lists, positional };
}
