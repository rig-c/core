import { type BoneFilter, InspectError, type SlotFilter } from './contract.ts';
import { globMatcher } from './query.ts';

/** `--bone` / `--hide-bone` against one build's bones: the bones they leave out, each with why. A pattern matching no bone is refused naming the bones there are. */
export function filterOut(bones: ReadonlyArray<{ name: string }>, filter: BoneFilter | undefined, apply: boolean): Map<string, string> {
  const out = new Map<string, string>();
  if (filter === undefined) return out;
  const names = bones.map((b) => b.name);
  const matchers = (flag: string, patterns: readonly string[]): Array<(name: string) => boolean> =>
    patterns.map((p) => {
      const m = globMatcher(p);
      if (!names.some(m)) throw new InspectError(`--${flag} ${JSON.stringify(p)} matches no bone; the bones are [${names.join(', ')}]`);
      return m;
    });
  const include = filter.include === undefined ? null : matchers('bone', filter.include);
  const exclude = filter.exclude === undefined ? null : matchers('hide-bone', filter.exclude);
  if (!apply) return out;
  for (const name of names) {
    if (include !== null && !include.some((m) => m(name))) out.set(name, `not matched by --bone ${filter.include?.join(',')}`);
    else if (exclude !== null && exclude.some((m) => m(name))) out.set(name, `left out by --hide-bone ${filter.exclude?.join(',')}`);
  }
  return out;
}

/**
 * `--overlay-slot` / `--hide-overlay-slot` against one build's slots: the slots
 * whose geometry is not drawn. A pattern matching no slot is refused naming the
 * slots there are — checked even when `apply` is off, so a mutant that ignores
 * the filter still refuses a typo.
 */
export function slotsLeftOut(slots: ReadonlyArray<{ name: string }>, filter: SlotFilter | undefined, apply: boolean): Set<string> {
  const out = new Set<string>();
  if (filter === undefined) return out;
  const names = slots.map((s) => s.name);
  const matchers = (flag: string, patterns: readonly string[]): Array<(name: string) => boolean> =>
    patterns.map((p) => {
      const m = globMatcher(p);
      if (!names.some(m)) throw new InspectError(`--${flag} ${JSON.stringify(p)} matches no slot; the slots are [${names.join(', ')}]`);
      return m;
    });
  const include = filter.include === undefined ? null : matchers('overlay-slot', filter.include);
  const exclude = filter.exclude === undefined ? null : matchers('hide-overlay-slot', filter.exclude);
  if (!apply) return out;
  for (const name of names) {
    if ((include !== null && !include.some((m) => m(name))) || (exclude !== null && exclude.some((m) => m(name)))) out.add(name);
  }
  return out;
}
