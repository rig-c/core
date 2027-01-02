import { readFileSync, writeFileSync } from 'node:fs';
import { meshCompareUnitWork } from '../suites/mesh-compare.ts';
import { allocateUnitWork } from './unit-probe.ts';
import { coreUnitWork, coreUnitWorker, runStates, selftestUnitWork, type SelftestUnitSpec, unitValues } from './core-units.ts';

/**
 * Run a single `--unit <spec.json> <out.json>` worker invocation (issue #1128).
 * Returns once the unit result JSON has been written.
 */
export function runUnitProcess(unit: { input: string; output: string }, jobs: number): void {
  const spec = JSON.parse(readFileSync(unit.input, 'utf8')) as SelftestUnitSpec;
  writeFileSync(
    unit.output,
    JSON.stringify(
      spec.kind === 'core'
        ? coreUnitWork(spec.input)
        : spec.kind === 'core-worker'
          ? coreUnitWorker(spec)
          : spec.kind === 'mesh-compare'
            ? meshCompareUnitWork(spec.unit, { JOBS: jobs, unitValues, runStates })
            : spec.kind === 'ty40-allocate'
              ? allocateUnitWork(spec)
              : selftestUnitWork(spec),
    ),
  );
}
