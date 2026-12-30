import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { RUN_STAMP_FILE } from '../../src/cli/run_stamp.ts';

/** What the comparison holds equal: every file each entry's build of the fixture writes, by name. */
export const CORE_OUT = 'core-build';
export const FULL_OUT = 'build';

/** Where the core entry's build writes its `--report` (issue #1213): beside `--out`, never in it. */
export const CORE_REPORT = 'core-build.report.json';

/** The `spec` the installed build's report has to carry — spelled here rather than imported, since the smoke reads the install, not the tree. */
export const BUILD_REPORT_SPEC_SEEN = 'build-report/1';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * What is wrong with the installed core build's `--report` document, read
 * against the lines the same build printed: it has to be there and parse, say
 * `build-report/1`, `build` and the `model` supplier, and carry one gate per
 * summary line printed, each with that line's figures. Empty when it holds.
 */
export function coreReportProblems(path: string, printed: string): string[] {
  if (!existsSync(path)) return ['no document was written'];
  let doc: unknown;
  try {
    doc = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    return [`the document does not parse: ${(err as Error).message}`];
  }
  if (!isRecord(doc)) return ['the document must be an object'];
  const problems: string[] = [];
  if (doc.spec !== BUILD_REPORT_SPEC_SEEN) problems.push(`spec is ${JSON.stringify(doc.spec)}, not "${BUILD_REPORT_SPEC_SEEN}"`);
  if (doc.command !== 'build') problems.push(`command is ${JSON.stringify(doc.command)}, not "build"`);
  if (doc.supplier !== 'model') problems.push(`supplier is ${JSON.stringify(doc.supplier)}, not "model" — this entry links no spine-core`);
  const summaries = [...printed.matchAll(/(\d+) assertions: (\d+) measured \((\d+) passed, (\d+) failed\), (\d+) skipped/g)].map((m) => m.slice(1, 6).map(Number));
  if (!Array.isArray(doc.gates)) return [...problems, 'gates must be an array'];
  const gates: unknown[] = doc.gates;
  if (gates.length !== summaries.length || summaries.length === 0) problems.push(`${gates.length} gate(s) in the document and ${summaries.length} summary line(s) printed`);
  gates.forEach((g, i) => {
    const said = summaries[i];
    if (!isRecord(g) || !isRecord(g.summary)) {
      problems.push(`gate ${i + 1}'s summary must be an object`);
      return;
    }
    const s = g.summary;
    const held = [s.assertions, s.measured, s.passed, s.failed, s.skipped];
    // Joining before comparison coerces strings and one-element arrays into counts.
    if (!held.every((n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && !Object.is(n, -0))) {
      const values = held.map((n) => Object.is(n, -0) ? '-0' : JSON.stringify(n) ?? 'missing');
      problems.push(`gate ${i + 1}'s summary requires five nonnegative integer counts, found ${values.join(',')}`);
    } else if (said !== undefined && held.some((n, j) => n !== said[j])) {
      problems.push(`gate ${i + 1}'s summary is ${held.join(',')} and its line says ${said.join(',')}`);
    }
  });
  return problems;
}

/**
 * Every file in two build directories, compared by name and then byte for
 * byte: one line per difference, naming the file, both sizes and the first
 * byte at which they part. Empty when the two hold the same files with the
 * same bytes. The stamp remains in the name comparison and is excluded only from bytes.
 */
export function sameBuild(core: string, full: string): { differences: string[]; files: Array<{ file: string; bytes: number }> } {
  const listed = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).filter((f) => statSync(join(dir, f)).isFile()).sort() : []);
  const a = listed(core);
  const b = listed(full);
  const differences: string[] = [];
  const files: Array<{ file: string; bytes: number }> = [];
  for (const file of a.filter((f) => !b.includes(f))) differences.push(`${CORE_OUT}/${file} has no counterpart in ${FULL_OUT}/`);
  for (const file of b.filter((f) => !a.includes(f))) differences.push(`${FULL_OUT}/${file} has no counterpart in ${CORE_OUT}/`);
  for (const file of a.filter((f) => f !== RUN_STAMP_FILE && b.includes(f))) {
    const x = readFileSync(join(core, file));
    const y = readFileSync(join(full, file));
    if (x.equals(y)) {
      files.push({ file, bytes: x.length });
      continue;
    }
    let at = 0;
    while (at < x.length && at < y.length && x[at] === y[at]) at += 1;
    differences.push(`${file}: ${CORE_OUT}/ holds ${x.length} byte(s) and ${FULL_OUT}/ ${y.length}, first differing at byte ${at}`);
  }
  return { differences, files };
}
