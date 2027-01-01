/**
 * The `n` known names nearest to `asked`, case aside: a name it is the start of
 * (or, from three characters, a part of) first; then by edit distance less the
 * prefix the two share, so `A00_MODEL_READ` is nearer `A00_MODEL_REGIONS_ON_PAGES`
 * than a short name a few edits away; then by name.
 */
export function nearestNames(asked: string, known: readonly string[], n = 3): string[] {
  const key = asked.toUpperCase();
  const shared = (name: string): number => {
    let k = 0;
    while (k < key.length && k < name.length && key[k] === name[k]) k++;
    return k;
  };
  const score = (name: string): number =>
    name.toUpperCase().startsWith(key) || (key.length >= 3 && name.toUpperCase().includes(key)) ? -Infinity : editDistance(key, name.toUpperCase()) - shared(name.toUpperCase());
  return [...new Set(known)]
    .map((name) => ({ name, d: score(name) }))
    .sort((a, b) => a.d - b.d || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .slice(0, n)
    .map((x) => x.name);
}

function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
