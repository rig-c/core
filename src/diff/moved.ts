import type { DiffMeasure, DiffReport } from './report-types.ts';

/**
 * Every NAME-MATCHED measure that is not a perfect match, by id. What a test
 * asserts on.
 *
 * The name-agnostic reports are deliberately not folded in here. They are a
 * separate comparison with its own measure set, and a single flattened list
 * would make one edit's footprint depend on how many measures the other report
 * happens to define — which is the opposite of what these assertions are for.
 * `movedAgnosticMeasures` is the other half, and a case pins both.
 */
export function movedMeasures(report: DiffReport): string[] {
  return report.sections.flatMap((s) => s.measures.filter((m) => m.ratio < 1).map((m) => m.id));
}

/** The same, over the name-agnostic reports. Empty when every shape agrees. */
export function movedAgnosticMeasures(report: DiffReport): string[] {
  return report.sections.flatMap((s) => (s.nameAgnostic?.measures ?? []).filter((m) => m.ratio < 1).map((m) => m.id));
}

/**
 * The same, over the reported measures.
 *
 * A third list rather than a third of one flattened list, for the reason
 * `movedAgnosticMeasures` gives: a case's expectation should not depend on how
 * many measures a different report happens to define. Pinned on every case and
 * not only the ones about a mesh or a curve — a figure nothing asserts on is a
 * figure that can quietly stop moving, and these gate nothing, so nothing else
 * would notice.
 */
export function movedReportedMeasures(report: DiffReport): string[] {
  return [...report.sections.flatMap((s) => s.reported?.measures ?? []), ...report.header.measures]
    .filter((m) => m.ratio < 1)
    .map((m) => m.id);
}

/** Every value measure that is not a perfect match, by id. What a test asserts on. */
export function movedValueMeasures(measures: DiffMeasure[]): string[] {
  return measures.filter((m) => m.ratio < 1).map((m) => m.id);
}
