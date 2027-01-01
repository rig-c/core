import { splitPairs } from '../input.ts';
import { agreement, histogram } from '../measures.ts';
import type { DiffAnimationPair, DiffMeasure } from '../report-types.ts';
import type { AnimationFacts } from './facts.ts';

export const FRAME = 1 / 60;

/**
 * The pairing used for `animations.agnostic.*`, or `null` when there is none.
 *
 * ⚠️ A stated pair naming an animation a side does not have is DROPPED and said
 * so in `pairedBy`, rather than silently making the block narrower. `cmdDiff`
 * refuses one by name before this is reached, so through the CLI the branch is
 * unreachable; it exists because a caller of the diff API can state one.
 */
export function pairAnimations(
  a: AnimationFacts,
  b: AnimationFacts,
  stated: readonly DiffAnimationPair[],
): { pairs: DiffAnimationPair[]; pairedBy: string } | null {
  const spell = (p: DiffAnimationPair): string => `${p.candidate}=${p.reference}`;
  if (stated.length > 0) {
    const { usable, dropped } = splitPairs(stated, a.duration, b.duration);
    if (usable.length === 0) return null;
    return {
      pairs: usable,
      pairedBy:
        `paired by --as: ${usable.map(spell).join(', ')}` +
        (dropped.length === 0 ? '' : `; ${dropped.map(spell).join(', ')} named an animation a side does not have and was dropped`),
    };
  }
  if (a.names.length === 1 && b.names.length === 1) {
    const pair = { candidate: a.names[0], reference: b.names[0] };
    return { pairs: [pair], pairedBy: `paired by position: ${spell(pair)}, the one animation each side carries` };
  }
  return null;
}

/**
 * `f` restricted to the animations `label` names, with each one's name replaced
 * by the label — `#0` for the first pair, `#1` for the second.
 *
 * That substitution is the whole of what makes the block name-agnostic: the
 * measures below are the name-matched ones run again over facts whose keys are
 * positions in the pairing. Everything else about them — the tolerance, the
 * denominators, the histogram — is unchanged, which is what lets the two blocks
 * be read against each other.
 */
function underLabels(f: AnimationFacts, label: ReadonlyMap<string, string>): AnimationFacts {
  const keyed = <T>(m: Map<string, T>): Map<string, T> => {
    const out = new Map<string, T>();
    for (const [anim, v] of m) {
      const to = label.get(anim);
      if (to !== undefined) out.set(to, v);
    }
    return out;
  };
  // The name may itself contain "|". Relabel only the first tuple member.
  const prefixed = (m: Map<string, number>): Map<string, number> => {
    const out = new Map<string, number>();
    for (const [k, v] of m) {
      const [anim, kind]: [string, string] = JSON.parse(k);
      const to = label.get(anim);
      if (to === undefined) continue;
      const id = JSON.stringify([to, kind]);
      out.set(id, (out.get(id) ?? 0) + v);
    }
    return out;
  };
  return {
    names: [...label.values()],
    duration: keyed(f.duration),
    kinds: prefixed(f.kinds),
    keys: prefixed(f.keys),
    curves: prefixed(f.curves),
    events: keyed(f.events),
    hasDrawOrder: keyed(f.hasDrawOrder),
    hasDeform: keyed(f.hasDeform),
  };
}

/**
 * The six measures of `animations.agnostic.*`.
 *
 * ⛔ `names` is not among them, by construction — a block that threw the names
 * away cannot then compare them. ⛔ Neither is `count`, which `bones` and
 * `slots` do carry, and the difference is what the block is OVER: those two
 * compare whole rosters, so their agnostic half has the same subject as their
 * name-matched half and restates the count for a reader with one block open.
 * This one is over the PAIRS. A `count` in it would either restate the roster
 * figure — a different subject under the same heading — or count the pairs,
 * which measures the flag rather than the two rigs. The roster figure is
 * `animations.count`, and it is already name-free.
 */
export function agnosticAnimationMeasures(a: AnimationFacts, b: AnimationFacts, pairs: readonly DiffAnimationPair[]): DiffMeasure[] {
  const slot = (i: number): string => `#${i}`;
  const ca = underLabels(a, new Map(pairs.map((p, i) => [p.candidate, slot(i)])));
  const rb = underLabels(b, new Map(pairs.map((p, i) => [p.reference, slot(i)])));
  return [
    agreement(
      'animations.agnostic.duration',
      'each paired animation runs as long (last key time, within one frame)',
      ca.duration,
      rb.duration,
      (x, y) => Math.abs(x - y) <= FRAME,
    ),
    histogram('animations.agnostic.timeline_kinds', 'the same timelines exist in the paired animations', ca.kinds, rb.kinds),
    histogram('animations.agnostic.key_counts', 'those timelines carry as many keys', ca.keys, rb.keys),
    histogram('animations.agnostic.curve_kinds', 'as many linear / stepped / bezier keys', ca.curves, rb.curves),
    agreement(
      'animations.agnostic.draw_order',
      'a draw-order timeline is present or absent alike',
      ca.hasDrawOrder,
      rb.hasDrawOrder,
      (x, y) => x === y,
    ),
    agreement(
      'animations.agnostic.deform',
      'a deform timeline is present or absent alike',
      ca.hasDeform,
      rb.hasDeform,
      (x, y) => x === y,
    ),
  ];
}
