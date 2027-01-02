/**
 * Canonical JSON, hashing, ordering, and value-comparison helpers for `tools/survey_hashes.ts`.
 */
import { createHash } from 'node:crypto';
import { HashesInputError } from '../emit_hashes.ts';

/** UTF-16 code-unit order, never the locale's. */
export function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export const sha = (text: string): string => createHash('sha256').update(text).digest('hex');

/** Both sides equal to the bit: `Object.is` on every number, element by element on an array, `===` on anything else. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Object.is(a, b);
  if ((Array.isArray(a) || a instanceof Float32Array) && (Array.isArray(b) || b instanceof Float32Array)) {
    if (a.length !== b.length || (a instanceof Float32Array) !== (b instanceof Float32Array)) return false;
    for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
    return true;
  }
  return a === b;
}

/** Where two answers first part, for a finding. */
export function partWays(a: unknown, b: unknown): string {
  if ((Array.isArray(a) || a instanceof Float32Array) && (Array.isArray(b) || b instanceof Float32Array)) {
    if (a.length !== b.length) return `${a.length} value(s) against ${b.length}`;
    for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return `value ${i}: ${a[i]} against ${b[i]}`;
    return `a float32 row against a double row`;
  }
  return `${JSON.stringify(a)} against ${JSON.stringify(b)}`;
}

/** Canonical JSON: keys sorted by UTF-16 code unit, `-0` preserved, non-finite values spelled as strings, top-level `source` omitted. */
export function canonicalJson(value: unknown, top = true): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number') {
    if (Object.is(value, -0)) return '-0';
    if (!Number.isFinite(value)) return JSON.stringify(String(value));
    return JSON.stringify(value);
  }
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v, false)).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((k) => record[k] !== undefined && !(top && k === 'source'))
      .sort(byCodeUnit);
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k], false)}`).join(',')}}`;
  }
  throw new HashesInputError(`canonicalJson: a ${typeof value} is not JSON`);
}

/** The `DEFORM` block of an `explain` stdout: from its header to the first empty line after it. */
export function deformBlockOf(stdout: string): string[] {
  const lines = stdout.split('\n');
  const start = lines.findIndex((l) => l.startsWith('deform  ('));
  if (start < 0) return [];
  const out: string[] = [];
  for (let i = start; i < lines.length && lines[i] !== ''; i++) out.push(lines[i]);
  return out;
}
