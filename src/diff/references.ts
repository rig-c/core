import { agreement } from './measures.ts';
import type { DiffMeasure } from './report-types.ts';

/** How many disagreeing constraints `constraints.refs`' note spells out before it counts the rest. */
export const REFS_SPELLED_OUT = 3;

/**
 * One constraint's disagreement, by field: `slider constraint "yaw": animation
 * "5" vs "-a"` — the candidate's names for each field that differs, then the
 * reference's, `none` where a side has none.
 */
export function refsDisagreement(at: string, a: { refList: string[] }, b: { refList: string[] }): string {
  const byField = (f: { refList: string[] }): Map<string, string[]> => {
    const m = new Map<string, string[]>();
    for (const token of f.refList) {
      const colon = token.indexOf(':');
      const field = token.slice(0, colon);
      m.set(field, [...(m.get(field) ?? []), token.slice(colon + 1)]);
    }
    return m;
  };
  const af = byField(a);
  const bf = byField(b);
  const fields = [...new Set([...af.keys(), ...bf.keys()])].sort();
  const spell = (names: string[] | undefined): string =>
    names === undefined ? 'none' : names.map((n) => JSON.stringify(n)).join(', ');
  const parts = fields
    .filter((f) => (af.get(f) ?? []).join(' ') !== (bf.get(f) ?? []).join(' '))
    .map((f) => `${f} ${spell(af.get(f))} vs ${spell(bf.get(f))}`);
  return `${at}: ${parts.join(', ')}`;
}

/**
 * `agreement` over the larger roster on a `refs` string, with the note
 * `constraints.refs` writes: each entry both sides hold whose names differ,
 * field by field and candidate first, then a count of the entries one side holds
 * alone, which `elsewhere` is the measure that names.
 */
export function wiringAgreement<T extends { refs: string; refList: string[] }>(
  id: string,
  what: string,
  a: Map<string, T>,
  b: Map<string, T>,
  label: (key: string) => string,
  elsewhere: string,
): DiffMeasure {
  const base = agreement(id, what, a, b, (x, y) => x.refs === y.refs);
  const missed = base.total - base.matched;
  if (missed === 0) return base;
  const differ: string[] = [];
  for (const [key, fact] of a) {
    const other = b.get(key);
    if (other !== undefined && other.refs !== fact.refs) differ.push(refsDisagreement(label(key), fact, other));
  }
  const oneSided = missed - differ.length;
  const spelled = differ.slice(0, REFS_SPELLED_OUT);
  const note =
    (differ.length === 0 ? '' : `${differ.length} differ: ${spelled.join('; ')}`) +
    (differ.length > spelled.length ? `; …and ${differ.length - spelled.length} more` : '') +
    (oneSided === 0 ? '' : `${differ.length === 0 ? '' : '; '}${oneSided} on one side only, which ${elsewhere} names`);
  return { ...base, note };
}
