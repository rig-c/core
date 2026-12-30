import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type CaseContext, mkdirIn } from './case-context.ts';
import { ROOT, RUNTIME } from './package.ts';
import { childExit, onPath, type Ran } from './child.ts';
import { RIG_SPEC } from './fixture.ts';
import { OBSERVED_SYMBOLS } from './observed-symbols.ts';
import { NAMED_EXPORTS, NOTHING_ENTRIES, PRIVATE_DEEP_PATHS } from './import-surface.ts';
import { EXPORTS_CHILD_FAILURES_FILE, EXPORTS_PROBE_SOURCE } from './exports-probe.ts';
import { typecheckerOnce } from './tools.ts';
import { runsRuntimeFreeTypecheck } from './plant-targets.ts';

export function probeImports(ctx: CaseContext, paths: string[]): (...args: string[]) => Ran {
  const { home, run, recordChild, fault, result } = ctx;
  const { notes } = result;
  // The import surface (issue #859), from the install: every `exports` entry
  // rigc names, the deep paths a dependant was seen importing, and every path
  // the tarball carries. A checkout cannot see any of this — a relative import
  // never reads `exports` — which is why it is here and not in the selftest.
  writeFileSync(
    join(home, 'exports_probe.json'),
    `${JSON.stringify({ named: NAMED_EXPORTS, symbols: OBSERVED_SYMBOLS, runtime: RUNTIME, rig: RIG_SPEC, deep: PRIVATE_DEEP_PATHS, paths }, null, 2)}\n`,
  );
  writeFileSync(join(home, 'exports_probe.mjs'), EXPORTS_PROBE_SOURCE);
  const runExportsProbe = (...args: string[]): Ran => {
    const ran = run('bun', [join(home, 'exports_probe.mjs'), ...args], home);
    // Keep nested records out of the streams the probe uses to decide its verdict.
    const report = join(home, EXPORTS_CHILD_FAILURES_FILE);
    if (existsSync(report)) {
      for (const line of readFileSync(report, 'utf8').trimEnd().split('\n')) recordChild(line);
      rmSync(report);
    }
    return ran;
  };
  const exportsRan = runExportsProbe();
  result.output += exportsRan.out;
  const exportsBad = exportsRan.out.split('\n').filter((line) => line.startsWith('EXPORT_BAD '));
  const exportsCounts = /^EXPORT_COUNTS (.+)$/m.exec(exportsRan.out)?.[1];
  for (const line of exportsBad) {
    fault('exports', `SMOKE_EXPORTS_RESOLVE_FROM_THE_INSTALL: ${line.slice('EXPORT_BAD '.length)}`);
  }
  if (exportsCounts === undefined || (exportsRan.status !== 0 && exportsBad.length === 0)) {
    fault(
      'exports',
      `SMOKE_EXPORTS_RESOLVE_FROM_THE_INSTALL: the import probe ${childExit(exportsRan)} without a verdict, so nothing was resolved. ${exportsRan.out.trim().slice(0, 2000)}`,
    );
  } else if (exportsBad.length === 0) {
    notes.push(`exports: ${exportsCounts}`);
    const preflight = /^SEGMENTS_PREFLIGHT (.+)$/m.exec(exportsRan.out)?.[1];
    if (preflight === undefined) fault('exports', 'SMOKE_EXPORTS_RESOLVE_FROM_THE_INSTALL: the segments preflight produced no compiler comparison');
    else notes.push(`segments preflight: ${preflight}`);
  }
  return runExportsProbe;
}

export function probeRuntimeFreeImports(ctx: CaseContext, runExportsProbe: (...args: string[]) => Ran, typecheckedCases: readonly string[]): void {
  const { home, spec, timePhase, run, recordChild, fault, result } = ctx;
  const { notes } = result;
  // What each observed entry needs installed beside it (issues #1167, #1679),
  // read from this install with the runtime gone: RELEASING.md *The import
  // surface* states it beside the entry, and both halves — loading without
  // the runtime and type-checking a one-line dependant importing each
  // runtime-free entry with no @esotericsoftware/* present — are held here.
  const bareRan = runExportsProbe('without-runtime');
  result.output += bareRan.out;
  const bareBad = bareRan.out.split('\n').filter((line) => line.startsWith('EXPORT_BAD '));
  const bareCounts = /^EXPORT_COUNTS (.+)$/m.exec(bareRan.out)?.[1];
  for (const line of bareBad) fault('exports-without-runtime', `SMOKE_ENTRIES_STATE_WHAT_THEY_NEED: ${line.slice('EXPORT_BAD '.length)}`);
  if (bareCounts === undefined || (bareRan.status !== 0 && bareBad.length === 0)) {
    fault(
      'exports-without-runtime',
      `SMOKE_ENTRIES_STATE_WHAT_THEY_NEED: the import probe without ${RUNTIME} ${childExit(bareRan)} without a verdict. ${bareRan.out.trim().slice(0, 2000)}`,
    );
  }
  if (runsRuntimeFreeTypecheck(spec.plant)) {
    const tsc = typecheckerOnce(timePhase, run);
    const nodeForTsc = onPath('node', recordChild);
    for (const f of tsc.faults) fault('exports-without-runtime', f);
    if (nodeForTsc === null) fault('exports-without-runtime', 'SMOKE_ENTRIES_STATE_WHAT_THEY_NEED: `node` is not on PATH, and `tsc` runs on it');
    let typechecked = 0;
    if (tsc.faults.length === 0 && nodeForTsc !== null) {
      const tcDir = mkdirIn(home, 'exports-typecheck');
      const files = NOTHING_ENTRIES.map((row, index) => {
        const file = `dependant_${index}.ts`;
        writeFileSync(join(tcDir, file), `import '${row.spec}';\n`);
        return file;
      });
      const writeTsconfig = (targetFiles: string[]): string => {
        const cfg = join(tcDir, 'tsconfig.json');
        writeFileSync(
          cfg,
          `${JSON.stringify(
            {
              extends: join(ROOT, 'tsconfig.json'),
              compilerOptions: { typeRoots: tsc.typeRoots },
              include: [],
              files: targetFiles,
            },
            null,
            2,
          )}\n`,
        );
        return cfg;
      };
      const allRan = run('node', [tsc.js, '-p', writeTsconfig(files)], tcDir);
      result.output += allRan.out;
      if (allRan.status === 0) {
        typechecked = NOTHING_ENTRIES.length;
      } else {
        for (const [index, row] of NOTHING_ENTRIES.entries()) {
          const oneRan = run('node', [tsc.js, '-p', writeTsconfig([files[index]])], tcDir);
          result.output += oneRan.out;
          if (oneRan.status === 0) {
            typechecked += 1;
          } else {
            const errors = oneRan.out.split('\n').filter((line) => /error TS\d+:/.test(line));
            const first = (errors[0] ?? oneRan.out.trim().split('\n')[0] ?? '(no diagnostic)').trim();
            fault(
              'exports-without-runtime',
              `SMOKE_ENTRIES_STATE_WHAT_THEY_NEED: ${row.spec}: tsc ${tsc.version} on \`import '${row.spec}';\` without ${RUNTIME} ${childExit(oneRan)} (${errors.length} error(s); first: ${first}), and RELEASING.md *The import surface* states this entry needs nothing installed beside the package`,
            );
          }
        }
        if (typechecked === NOTHING_ENTRIES.length) {
          fault(
            'exports-without-runtime',
            `SMOKE_ENTRIES_STATE_WHAT_THEY_NEED: tsc ${tsc.version} without ${RUNTIME} ${childExit(allRan)}: ${allRan.out.trim().slice(0, 1500)}`,
          );
        }
      }
      rmSync(tcDir, { recursive: true, force: true });
    }
    if (bareCounts !== undefined && bareBad.length === 0 && typechecked === NOTHING_ENTRIES.length) {
      notes.push(`exports: ${bareCounts}, ${typechecked}/${NOTHING_ENTRIES.length} runtime-free entr(ies) type-checked (tsc ${tsc.version})`);
    }
  } else if (bareCounts !== undefined && bareBad.length === 0) {
    notes.push(`exports: ${bareCounts}; runtime-free type-check not run here (run in ${typecheckedCases.join(', ')})`);
  } else {
    notes.push(`exports: runtime-free type-check not run here (run in ${typecheckedCases.join(', ')})`);
  }
}
