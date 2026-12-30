import { refuseNumbersTheFileCannotCarry } from '../../keys.ts';
import { f32 } from '../../core/float32.ts';
import { keyTime } from '../keys-colour.ts';

/** The entry owns the shared key-order diagnostic for all timeline kinds. */
export type RefuseKeyOrder = (where: string, keys: ReadonlyArray<{ t: number }>, i: number, stored: number, storedBefore: number) => never;

// The parser checks the operands. A lag or stagger can still take their
// sum outside float32. Check before keyTime can step +Infinity down to
// the largest finite float or pass -Infinity through as an early key.
export function trackTime(where: string, seconds: number): number {
  if (!Number.isFinite(Math.fround(seconds))) {
    refuseNumbersTheFileCannotCarry(seconds, where, () => 'key time');
  }
  return keyTime(seconds);
}

/** Check the result as well as the input, including values derived after parsing. */
export function trackFloat(where: string, field: string, value: number): number {
  const stored = f32(value);
  if (!Number.isFinite(stored)) refuseNumbersTheFileCannotCarry(value, where, () => field);
  return stored;
}
