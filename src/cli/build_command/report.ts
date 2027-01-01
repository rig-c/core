import { existsSync, lstatSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';
import { UsageError } from '../args.ts';
import { realDir, realKeepingName, spelledKeepingName } from '../run_stamp.ts';
import { BUILD_REPORT_SPEC, type BuildReportDocument, type BuildReportGate, type BuildReportSupplier, buildReportText, type PackPageFigures } from '../../assertions/report.ts';

/**
 * A `--report` in the making: where it goes, and what the run has stated so
 * far — every gate's lists and every `pack:` line's figures, recorded where
 * the line is printed and from the values it is printed from. `write` spells
 * the document (`buildReportText`) and writes it; nothing else in it is read
 * off the disk, the clock or the machine.
 */
export interface BuildReport {
  path: string;
  command: BuildReportDocument['command'];
  supplier: BuildReportSupplier;
  gates: BuildReportGate[];
  pack: PackPageFigures[] | null;
}

/** The document a recorded run states, keys in the order the spec writes them. */
export function buildReportDocument(record: BuildReport): BuildReportDocument {
  return { spec: BUILD_REPORT_SPEC, command: record.command, supplier: record.supplier, gates: record.gates, pack: record.pack };
}

/** Write what the run stated to `--report`. Called when a gate has reached its verdict: before a red gate's exit, after a green build's last write. */
export function writeBuildReport(record: BuildReport): void {
  writeFileSync(record.path, buildReportText(buildReportDocument(record)));
}

/**
 * `--report <file>` read for a command whose build goes into `outDir`: the
 * file resolved against the working directory, refused by name when it is
 * inside `outDir` or is `outDir` — the build's directory holds the files A18
 * and `emit_hashes` hold byte-identical, and a report there would be a file of
 * the build that is not the build — and refused when a directory stands at the
 * path. A file already at the path is removed here, before anything is
 * compiled, so the file at `--report` is always this run's: a run that reaches
 * no gate (a usage refusal after this point, a compile error, a repack refused
 * before or after its gate) leaves no document rather than an earlier run's.
 * `null` when the flag is absent.
 */
export function readReportFlag(flags: Record<string, string>, command: BuildReport['command'], outDir: string, supplier: BuildReportSupplier): BuildReport | null {
  return prepareReport(flags, command, outDir, supplier, []);
}

interface ReportInput {
  role: string;
  path: string;
}

/** Protect the resolved recipe files before the stale report can be removed. */
export function readOwnBuildReport(flags: Record<string, string>, outDir: string, supplier: BuildReportSupplier, inputs: readonly ReportInput[]): BuildReport | null {
  return prepareReport(flags, 'build', outDir, supplier, inputs);
}

function prepareReport(flags: Record<string, string>, command: BuildReport['command'], outDir: string, supplier: BuildReportSupplier, inputs: readonly ReportInput[]): BuildReport | null {
  const raw = flags.report;
  if (raw === undefined) return null;
  // Whether the report sits inside `--out` is a filesystem question, answered through links on every platform
  // (issue #1773); the path handed on (and written into `run.json`'s `outputs`) follows `LINK_RULE`, as `outDir`
  // does (issue #1775).
  const reportEntry = realKeepingName(raw);
  const within = relative(realDir(outDir), reportEntry);
  if (!isAbsolute(within) && within !== '..' && !within.startsWith(`..${sep}`)) {
    throw new UsageError(
      `--report ${raw} is inside --out ${outDir}: the report is written beside a build, never into it — --out holds the build's own files, ` +
        'which A18 and emit_hashes hold byte-identical. Name a path outside --out',
    );
  }
  const path = spelledKeepingName(raw);
  if (existsSync(path) && statSync(path).isDirectory()) throw new UsageError(`--report ${raw} is a directory; it takes the path of the file to write`);
  if (inputs.length > 0) {
    const input = replacedInput(reportEntry, inputs);
    if (input !== undefined) {
      throw new UsageError(`--report ${raw} would replace the ${input.role} input ${input.path}. Name a separate report file`);
    }
  }
  rmSync(path, { force: true });
  return { path, command, supplier, gates: [], pack: null };
}

function replacedInput(report: string, inputs: readonly ReportInput[]): ReportInput | undefined {
  // The report replaces its own directory entry. A separate symlink to an
  // input is safe to replace, but an input symlink can depend on the report path.
  const entry = lstatSync(report, { throwIfNoEntry: false });
  const target = entry !== undefined && !entry.isSymbolicLink() ? realpathSync(report) : undefined;
  return inputs.find(({ path }) => {
    if (relative(report, realKeepingName(path)) === '') return true;
    if (target !== undefined) return existsSync(path) && relative(target, realpathSync(path)) === '';
    if (!entry?.isSymbolicLink()) return false;
    const inputEntry = lstatSync(path, { throwIfNoEntry: false });
    return inputEntry?.dev === entry.dev && inputEntry.ino === entry.ino;
  });
}
