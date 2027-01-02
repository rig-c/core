import type { qualityFixtures } from './fixtures.ts';
import { runFeatureLineBaseline } from './feature-lines/baseline.ts';
import { runNamedLines } from './feature-lines/named-lines.ts';
import { runExplainKept } from './feature-lines/explain-kept.ts';

export function runFeatureLines(fixtures: ReturnType<typeof qualityFixtures>): void {
  const baseline = runFeatureLineBaseline(fixtures);
  const named = runNamedLines(fixtures, baseline);
  runExplainKept(fixtures, baseline, named);
}
