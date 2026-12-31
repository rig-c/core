import { CheckError } from '../error.ts';

export const f2 = (n: number): string => n.toFixed(2);

export function refuse(path: string, value: unknown, expected: string): never {
  const found = typeof value === 'string' ? JSON.stringify(value)
    : value !== null && typeof value === 'object' ? (Array.isArray(value) ? 'array' : 'object') : String(value);
  throw new CheckError(`check report ${path}: found ${found}, expected ${expected}`);
}

/** Check computed figures as well as inputs. toFixed prints infinities without throwing. */
export function finite(path: string, value: number): number {
  if (!Number.isFinite(value)) refuse(path, value, 'a finite number');
  return value;
}
