/**
 * The gutter words a case line reports under, and what each means to the tally.
 *
 * Measured rather than assumed: these are the only words the harness prints at a
 * two-space indent, and `TY07` refuses any other rather than counting past it.
 * `PASS` and `FAIL` are a case that looked at something; `SKIP` and `INFO` are a
 * suite saying it did not run, which is a HOLE and never a pass, so they are
 * seen and deliberately not counted. (`HOLE` itself is only ever printed in the
 * detail gutter, ten spaces in, so it is not listed here — a branch nothing
 * reaches is not a control.)
 */
export const VERDICT_GUTTER: readonly string[] = ['PASS', 'FAIL'];
export const QUIET_GUTTER: readonly string[] = ['SKIP', 'INFO'];
/**
 * The verdict word a FAILING case prints under, of the two in `VERDICT_GUTTER`.
 *
 * Named rather than spelled at the one place that needs the distinction, and
 * `TY01` holds it to the line `reportCase` actually emits — the same two-sided
 * reason the gutter scan itself is held there: a case line that moved to a
 * different word would take this count down without going red.
 */
export const FAIL_GUTTER = 'FAIL';

/** The gutter word a printed line reports under, or null when it is not a case line. */
export function gutterWord(line: string): string | null {
  const match = /^ {2}([A-Z]+)(?: |$)/.exec(line);
  return match === null ? null : match[1];
}

/**
 * The control a case line names, or null where the line names none — a `SKIP`
 * whose gutter is followed by a sentence rather than a name.
 *
 * Read off the same line `gutterWord` reads, and for the same reason: the name
 * a reader greps for is the one the run PRINTED, so anything holding codes to
 * each other has to take them from there rather than from a table of them.
 */
export function caseName(line: string): string | null {
  const match = /^ {2}[A-Z]+ {2}(\S+)/.exec(line);
  return match === null ? null : match[1].replace(/:$/, '');
}

/** True for the section header every suite opens with. */
export function isSectionHeader(line: string): boolean {
  return /^\n?── .+ ──$/.test(line);
}
