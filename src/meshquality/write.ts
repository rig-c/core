import type { MeshQualityReport } from './contract.ts';
import { effectiveJson } from './write/effective.ts';
import type { Json } from './write/fields.ts';
import { candidateJson, countsJson, terminationJson } from './write/result.ts';

// Every object of the document is rebuilt below in the order its type states
// its keys, so the bytes depend on the values alone — never on the key order
// an input object happened to be built in (A18's standard; `build-report/1`'s
// precedent in `src/assertions/report.ts`). An optional key is written only
// when it is present.

/**
 * The document's text: two-space JSON and a final newline, every key in the
 * order its type states it, so two reports of one input are byte-identical —
 * nothing in it is a time, a path or a machine's.
 */
export function writeMeshQualityReport(report: MeshQualityReport): string {
  const doc: Json = {
    spec: report.spec,
    operation: report.operation,
    effective: effectiveJson(report.effective),
    poser: report.poser === null ? null : { kind: report.poser.kind, rigcVersion: report.poser.rigcVersion },
    motionRequired: report.motionRequired,
    sourceCounts: countsJson(report.sourceCounts),
    reference: report.reference === null ? null : candidateJson(report.reference),
    candidates: report.candidates.map(candidateJson),
    termination: terminationJson(report.termination),
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}
