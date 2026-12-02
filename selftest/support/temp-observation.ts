import { readdirSync } from 'node:fs';

/** The `rigc-*` entries directly inside `dir`, by prefix — the name less the six characters `mkdtemp` appends (issue #1137, `TY39`). */
function tempCensus(dir: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const name of readdirSync(dir).sort()) {
    if (!name.startsWith('rigc-')) continue;
    const prefix = /^(.*-)[A-Za-z0-9]{6}$/.exec(name)?.[1] ?? name;
    counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
  }
  return counts;
}

/** Every prefix that has more entries `after` than `before`, as `<prefix> +<n>`, in prefix order. */
function tempGrowth(before: ReadonlyMap<string, number>, after: ReadonlyMap<string, number>): string[] {
  return [...after]
    .filter(([prefix, count]) => count > (before.get(prefix) ?? 0))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([prefix, count]) => `${prefix} +${count - (before.get(prefix) ?? 0)}`);
}

export { tempCensus, tempGrowth };
