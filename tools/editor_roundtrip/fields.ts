/** What a JSON value is, in the words a refusal names it by: `null`, `an array`, `a number`, … */
export function jsonKind(value: unknown): string {
  if (value === undefined) return 'no value';
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  return typeof value === 'object' ? 'an object' : `a ${typeof value}`;
}

/** True for the one JSON kind a skeleton file and each of its records is: a plain object. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class FieldError extends Error {}

export function recordAt(value: unknown, at: string): Record<string, unknown> {
  if (!isRecord(value)) throw new FieldError(`${at} holds ${jsonKind(value)}, expected an object`);
  return value;
}

export function arrayAt(value: unknown, at: string): unknown[] {
  if (!Array.isArray(value)) throw new FieldError(`${at} holds ${jsonKind(value)}, expected an array`);
  return value;
}

export function stringAt(value: unknown, at: string): string {
  if (typeof value !== 'string') throw new FieldError(`${at} holds ${jsonKind(value)}, expected a string`);
  return value;
}

export function numberAt(value: unknown, at: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new FieldError(`${at} holds ${typeof value === 'number' ? String(value) : jsonKind(value)}, expected a finite number`);
  }
  return value;
}
