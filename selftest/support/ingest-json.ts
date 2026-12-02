/** `typeof x === 'object'` narrowed to a JSON object, for the path walk below. */
function isIngestObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Where two parsed skeletons differ, as field paths.
 *
 * ⭐ A byte comparison says *whether*; this says *what*, which is what makes a
 * mutant's case able to name the field it planted rather than assert that
 * something somewhere moved. Capped, because a defect at the head of an array
 * would otherwise print every element after it.
 */
function differingJsonPaths(a: unknown, b: unknown, at = '', out: string[] = [], cap = 12): string[] {
  if (out.length >= cap) return out;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) {
      out.push(`${at}: ${JSON.stringify(a)?.slice(0, 40)} vs ${JSON.stringify(b)?.slice(0, 40)}`);
      return out;
    }
    if (a.length !== b.length) out.push(`${at}: ${a.length} entries vs ${b.length}`);
    for (let i = 0; i < Math.max(a.length, b.length) && out.length < cap; i++) {
      differingJsonPaths(a[i], b[i], `${at}[${i}]`, out, cap);
    }
    return out;
  }
  if (isIngestObject(a) && isIngestObject(b)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (out.length >= cap) break;
      differingJsonPaths(a[key], b[key], at === '' ? key : `${at}.${key}`, out, cap);
    }
    return out;
  }
  if (JSON.stringify(a) !== JSON.stringify(b)) out.push(`${at}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
  return out;
}

export { isIngestObject, differingJsonPaths };
