import { UsageError } from '../cli/args.ts';
import { constraintAt } from '../rig.ts';
import { arr, isObj, type Json, str } from './json.ts';
import type { DiffAnimationPair } from './report-types.ts';

/** Only declarations are unique. Several timelines may address the same target. */
export function skeletonInput(raw: unknown, side: string): Json {
  if (!isObj(raw)) {
    const found = raw === null ? 'null' : Array.isArray(raw) ? 'an array' : typeof raw;
    throw new UsageError(`DIFF_SKELETON: ${side} is ${found}, expected a skeleton object`);
  }
  for (const group of ['bones', 'slots', 'skins', 'constraints'] as const) {
    const rows = arr(raw[group]);
    const seen = new Set<string>();
    for (let i = 0; i < rows.length; i++) {
      const at = `${side}.${group}[${i}]`;
      const row = rows[i];
      if (!Object.hasOwn(rows, i) || !isObj(row)) {
        throw new UsageError(`DIFF_ENTRY: ${at} is ${Object.hasOwn(rows, i) ? JSON.stringify(row) : 'missing'}, expected an object`);
      }
      // The implicit skin has the same identity used by attachmentFacts.
      const name = str(row.name) ?? (group === 'skins' ? 'default' : null);
      if (name === null) continue;
      const key = group === 'constraints' ? constraintAt(str(row.type) ?? '(none)', name) : name;
      if (seen.has(key)) {
        const repeated = group === 'constraints' ? key : JSON.stringify(name);
        const scope = group === 'constraints' ? 'constraint kind and name' : 'name';
        throw new UsageError(`DIFF_DUPLICATE: ${at} repeats ${repeated}, expected one declaration per ${scope}`);
      }
      seen.add(key);
    }
  }
  return raw;
}

/** Match the CLI's one-to-one rule before a Map can discard a pair. */
export function splitPairs(
  pairs: readonly DiffAnimationPair[],
  candidate: ReadonlyMap<string, number>,
  reference: ReadonlyMap<string, number>,
): { usable: DiffAnimationPair[]; dropped: DiffAnimationPair[] } {
  const usable: DiffAnimationPair[] = [];
  const dropped: DiffAnimationPair[] = [];
  const seen = { candidate: new Set<string>(), reference: new Set<string>() };
  for (let i = 0; i < pairs.length; i++) {
    if (!Object.hasOwn(pairs, i) || !pairs[i]) {
      throw new UsageError(`DIFF_ENTRY: animationPairs[${i}] is missing, expected an animation pair`);
    }
    const pair = pairs[i];
    // An unavailable pair never claims a label, even when one side exists.
    if (!candidate.has(pair.candidate) || !reference.has(pair.reference)) {
      dropped.push(pair);
      continue;
    }
    for (const side of ['candidate', 'reference'] as const) {
      const name = pair[side];
      if (seen[side].has(name)) {
        throw new UsageError(`DIFF_DUPLICATE: animationPairs[${i}] repeats ${side} ${JSON.stringify(name)}, expected one pair per animation`);
      }
      seen[side].add(name);
    }
    usable.push(pair);
  }
  return { usable, dropped };
}
