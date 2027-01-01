import { ASSERTION_KIND, kindRunsUnder, resolveProfile } from '../assertions/kinds.ts';
import { SKIP_NO_SKELETON } from '../assertions/reasons.ts';
import { verdictHarness } from '../assertions/harness.ts';
import type { Suppliers, ValidateInput, ValidateReport } from './checks/contracts.ts';
import { runRawChecks } from './checks/raw.ts';
import { runLoadedChecks } from './checks/loaded.ts';

export type { ValidateInput, ValidateReport };

export function runChecks(input: ValidateInput, suppliers: Suppliers, assertionNames: readonly string[]): ValidateReport {
  // Refuse unknown and removed profiles before choosing policy or writing a report (issue #1668).
  const profile = resolveProfile(input.profile, 'validate');
  const harness = verdictHarness(profile, ASSERTION_KIND, 'validate');
  const { raw, roundTrip } = runRawChecks(input, suppliers, harness);
  runLoadedChecks(input, suppliers, harness, profile, raw, roundTrip);

  const { failures, passed, skipped, profileSkipped, stats, fail, skip } = harness;
  // --- every assertion leaves a row ----------------------------------------
  const reported = new Set<string>([
    ...passed,
    ...failures.map((f) => f.assertion),
    ...skipped.map((s) => s.assertion),
    ...profileSkipped.map((p) => p.assertion),
  ]);
  for (const name of assertionNames) {
    if (reported.has(name)) continue;
    const kind = ASSERTION_KIND[name];
    if (kind !== 'validity' && !kindRunsUnder(kind, profile)) profileSkipped.push({ assertion: name, kind });
    else if (!roundTrip) skip(name, SKIP_NO_SKELETON);
    else {
      fail(
        name,
        'the assertion left no row: its body was never reached, and the round trip that would explain that ' +
          'succeeded. A guard above returned before the call — find it and make it a SKIP naming what was absent',
      );
    }
  }

  return { failures, passed, skipped, profileSkipped, profile, stats };
}
