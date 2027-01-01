/** The command a pointer names — `rigc` here, `rig-parts` in the sibling package. */
export const GUIDE_BIN = 'rigc';

/** The guide, relative to the package root — what every read is a slice of. */
export const GUIDE_FILE = 'docs/AUTHORING.md';

/**
 * The shipped documents a rule's row may live in other than the guide, and the
 * heading that opens the one table of rules each holds. Only a code with no row
 * in the guide is looked for here (issue #1397, change 7).
 */
export const GUIDE_RULE_TABLES_ELSEWHERE: ReadonlyArray<{ file: string; heading: string }> = [
  { file: 'docs/INGEST.md', heading: '#### Every finding code' },
];

/**
 * The end of every failure line that names a rule: ` (see rigc guide <RULE>)` —
 * that text, that spacing. The one writer of it; `failLine` and the finding
 * line are the two callers that put it on a line.
 */
export function guidePointer(rule: string): string {
  return ` (see ${GUIDE_BIN} guide ${rule})`;
}

/** Legacy library callers may construct an uncoded error; their pointer remains the compile section. */
export const COMPILE_ERROR_SECTION = '§5.1';

/** The original prefix and message, followed by this site's stable code (or the legacy section). */
export function compileErrorLine(message: string, code?: string): string {
  return `rigc compile error: ${message}${guidePointer(code ?? COMPILE_ERROR_SECTION)}`;
}

/** A refusal naming its rule, unindented, as `guide` prints its own: `FAIL  <RULE>: <detail> (see rigc guide <RULE>)`. */
export function refusalLine(rule: string, detail: string): string {
  return `FAIL  ${rule}: ${detail}${guidePointer(rule)}`;
}

/** A failure line as every gate prints it: the report's two-space gutter, then the refusal line. */
export function failLine(rule: string, detail: string): string {
  return `  ${refusalLine(rule, detail)}`;
}

/**
 * The two rules `guide` itself refuses by (HQ's ruling on rig-c/parts#343, the printed form): a name no row
 * carries, and an address no section has. Each has its row in the guide, like every other rule a line can name.
 */
export const GUIDE_RULE_KNOWN = 'GUIDE_RULE_KNOWN';
export const GUIDE_SECTION_KNOWN = 'GUIDE_SECTION_KNOWN';
export const GUIDE_RULES: readonly string[] = [GUIDE_RULE_KNOWN, GUIDE_SECTION_KNOWN];

/** What `guide` answers: the lines to print, or the refusal's rule and detail (stderr, exit 1). */
export type GuideAnswer = { ok: true; lines: string[] } | { ok: false; rule: string; detail: string };
