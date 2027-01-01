import { UsageError } from '../../cli/args.ts';

export function animationEntryError(at: string, value: unknown, expected: string, present = true): UsageError {
  const found = !present ? 'missing'
    : typeof value === 'string' ? JSON.stringify(value)
    : Array.isArray(value) ? 'an array'
    : value !== null && typeof value === 'object' ? 'an object'
    : String(value);
  return new UsageError(`DIFF_ENTRY: ${at} is ${found}, expected ${expected}`);
}
