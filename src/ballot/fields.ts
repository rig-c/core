import { BALLOT_LABELS, MAX_CANDIDATES, MIN_CANDIDATES, TIE, TIE_REASON_CODES, WINNER_REASON_CODES } from './protocol.ts';

// In-memory callers can pass holes and prototype properties. Neither is a stored JSON field.
export function own(value: unknown, key: string | number): unknown {
  if (typeof value !== 'object' || value === null || !Object.hasOwn(value, key)) return undefined;
  return (value as Record<string, unknown>)[key];
}

export function show(value: unknown): string {
  if (value === undefined) return 'missing';
  if (Array.isArray(value)) return 'an array';
  if (value !== null && typeof value === 'object') return 'an object';
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

export function mismatch(field: string, found: unknown, required: string): string {
  return `${field} is ${show(found)}, expected ${required}`;
}

export function isDigest(value: unknown): boolean {
  return typeof value === 'string' && /^sha256:[0-9a-f]{64}$/.test(value);
}

// Labels identify panes. Equal content in different panes is legal.
export function coverageProblem(rows: unknown, field: string): string | null {
  if (!Array.isArray(rows)) return mismatch(field, rows, 'an array');
  if (rows.length < MIN_CANDIDATES || rows.length > MAX_CANDIDATES) {
    return mismatch(`${field}.length`, rows.length, `${MIN_CANDIDATES}–${MAX_CANDIDATES}`);
  }
  for (let i = 0; i < rows.length; i++) {
    const row = own(rows, i);
    const label = own(row, 'label');
    if (label !== BALLOT_LABELS[i]) return mismatch(`${field}[${i}].label`, label, show(BALLOT_LABELS[i]));
    const digest = own(row, 'digest');
    if (!isDigest(digest)) return mismatch(`${field}[${i}].digest`, digest, 'sha256:<64 lowercase hex digits>');
  }
  return null;
}

export function reasonCodes(choice: string): readonly string[] {
  return choice === TIE ? TIE_REASON_CODES : WINNER_REASON_CODES;
}
