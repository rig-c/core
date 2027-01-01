import { resolveFlagPairs } from '../pair_entry.ts';
import { type PassPair, PassThroughError } from './types.ts';

/**
 * `--pass-through`'s value — `<cloth>:<leg>[,<cloth>:<leg>…]` — read against
 * the skeleton's slots, or refused naming the entry: an empty entry, one with no
 * `:` or no `:` split into two known slots, an ambiguous `:` split (naming each
 * reading), an empty name, a slot the skeleton does not have (with the slots it
 * does), and a pair named twice. A cloth paired with itself is read, not
 * refused: a slot never draws over itself, so it reads 0 frames and says why.
 *
 * The order is the declaration: the first name is the cloth, which must draw over
 * the second for a frame to be read. `a:b` and `b:a` are two readings, never one
 * read both ways.
 */
export function readPassPairs(raw: string, slots: readonly string[]): PassPair[] {
  const resolved = resolveFlagPairs(
    raw,
    slots,
    {
      flag: '--pass-through',
      form: '<cloth slot>:<leg slot>[,<cloth slot>:<leg slot>…]',
      noun: 'slots',
      emptyRoles: ['cloth slot', 'leg slot'],
      unknownRoles: ['cloth slot', 'leg slot'],
    },
    (message) => new PassThroughError(message),
  );
  const pairs: PassPair[] = [];
  for (let i = 0; i < resolved.length; i++) {
    const [cloth, leg] = resolved[i];
    const again = pairs.findIndex((p) => p.cloth === cloth && p.leg === leg);
    if (again >= 0) throw new PassThroughError(`--pass-through: entry ${i} names "${cloth}:${leg}" again — entry ${again} already reads it`);
    pairs.push({ cloth, leg });
  }
  return pairs;
}
