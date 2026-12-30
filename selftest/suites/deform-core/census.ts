import { type HookCensus, type Hook, HOOKS } from '../../../tools/survey_hashes.ts';

/** Every census of `rows` summed per hook: calls, exact, and the first off. */
export function dmTotals(censuses: readonly HookCensus[]): Record<Hook, { exact: number; calls: number; first: string | null }> {
  const total = Object.fromEntries(HOOKS.map((h) => [h, { exact: 0, calls: 0, first: null as string | null }])) as Record<Hook, { exact: number; calls: number; first: string | null }>;
  for (const c of censuses) {
    for (const h of HOOKS) {
      total[h].exact += c.hooks[h].exact;
      total[h].calls += c.hooks[h].calls;
      total[h].first ??= c.hooks[h].first;
    }
  }
  return total;
}

export const fmt = (t: { exact: number; calls: number }): string => `${t.exact}/${t.calls}`;
