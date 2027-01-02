import { CoreInputError, readModel } from '../../src/core/index.ts';
import { MODEL_SUPPLY, MOVED_ASSERTIONS, type ModelReport, type ModelValidateInput } from '../../src/assertions/model/index.ts';
import { reportLines, type ValidateReport } from '../../src/validate.ts';

/**
 * The classes of input the core documents refusing by name (issue #1025, cut
 * 4c-5a), each a sentence's opening and the place that writes it and says why.
 */
export const DOCUMENTED_CORE_REFUSALS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^the raw setup pose leaves setup\.bones out \(/, 'a block the oracle\'s core dump names absent at setup (`poseRawSetup` in src/core/raw.ts, `constraintsAbsentWhy`)'],
  [/^the raw walk leaves the bones out: /, 'a block the core leaves out of a walk (`walkIn` in src/core/raw.ts)'],
];

/** The documented class a core refusal's sentence belongs to, or `null` for one no class documents. */
export function documentedCoreRefusal(sentence: string): string | null {
  return DOCUMENTED_CORE_REFUSALS.find(([opening]) => opening.test(sentence))?.[1] ?? null;
}

/**
 * The refusal behind a model-side line set, or `null`.
 */
export function coreRefusalOf(
  code: string,
  modelLines: readonly string[],
  modelText: string,
  input: ModelValidateInput,
): { why: string; route: string } | null {
  if (modelLines.length !== 1 || !modelLines[0].startsWith(`  FAIL  ${code}: threw: `)) return null;
  const moved = MOVED_ASSERTIONS.find((m) => m.code === code);
  if (moved === undefined) return null;
  let read: { doc: ReturnType<typeof readModel>; json: Record<string, unknown> };
  try {
    read = { doc: readModel(modelText), json: JSON.parse(modelText) as Record<string, unknown> };
  } catch {
    return null;
  }
  try {
    moved.run({ fail: () => {}, skip: () => {}, stats: {} }, read, input, MODEL_SUPPLY);
  } catch (err) {
    if (!(err instanceof CoreInputError)) return null;
    const route = documentedCoreRefusal(err.message);
    return route === null ? null : { why: err.message, route };
  }
  return null;
}

const lineCode = (line: string): string | null => /^ {2}(?:PASS|SKIP|PROF|FAIL) {2}([A-Z0-9_]+)/.exec(line)?.[1] ?? null;

/** One code's lines in a report, as `reportLines` prints them. */
export function codeLines(report: ValidateReport | ModelReport, code: string): string[] {
  return reportLines(report as ValidateReport).filter((line) => lineCode(line) === code);
}

/** Group pre-rendered report lines by assertion code once per report. */
export function indexReportLines(report: ValidateReport | ModelReport): Map<string, string[]> {
  const byCode = new Map<string, string[]>();
  for (const line of reportLines(report as ValidateReport)) {
    const code = lineCode(line);
    if (code === null) continue;
    const bucket = byCode.get(code);
    if (bucket === undefined) byCode.set(code, [line]);
    else bucket.push(line);
  }
  return byCode;
}
