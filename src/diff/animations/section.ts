import type { Json } from '../json.ts';
import { agreement, histogram, jaccard, measure, sectionOf } from '../measures.ts';
import type { DiffAnimationPair, DiffSection } from '../report-types.ts';
import { densityMeasures, keyingTotals } from './density.ts';
import { animationFacts } from './facts.ts';
import { agnosticAnimationMeasures, FRAME, pairAnimations } from './pairing.ts';
import { animationRefs, namesHistogram } from './references.ts';

export function diffAnimations(c: Json, r: Json, pairsStated: readonly DiffAnimationPair[]): DiffSection {
  const a = animationFacts(c, 'candidate');
  const b = animationFacts(r, 'reference');
  const at = keyingTotals(a);
  const bt = keyingTotals(b);
  const paired = pairAnimations(a, b, pairsStated);
  const refsA = animationRefs(c, 'candidate');
  const refsB = animationRefs(r, 'reference');
  return sectionOf('animations', [
    measure('animations.count', 'how many animations', Math.min(a.names.length, b.names.length), Math.max(a.names.length, b.names.length)),
    jaccard('animations.names', 'the animation names', new Set(a.names), new Set(b.names)),
    agreement(
      'animations.duration',
      'each animation runs as long (last key time, within one frame)',
      a.duration,
      b.duration,
      (x, y) => Math.abs(x - y) <= FRAME,
    ),
    histogram('animations.timeline_kinds', 'the same timelines exist', a.kinds, b.kinds),
    histogram('animations.key_counts', 'those timelines carry as many keys', a.keys, b.keys),
    histogram('animations.curve_kinds', 'as many linear / stepped / bezier keys', a.curves, b.curves),
    histogram('animations.event_keys', 'as many event firings', a.events, b.events),
    agreement('animations.draw_order', 'a draw-order timeline is present or absent alike', a.hasDrawOrder, b.hasDrawOrder, (x, y) => x === y),
    agreement('animations.deform', 'a deform timeline is present or absent alike', a.hasDeform, b.hasDeform, (x, y) => x === y),
    namesHistogram(
      'animations.targets',
      'each timeline keys the same bone, slot, constraint or attachment',
      refsA.targets,
      refsB.targets,
    ),
    namesHistogram(
      'animations.keyed_names',
      'each key names the same attachment, draw-order slot or event',
      refsA.keyed,
      refsB.keyed,
    ),
  ],
  // ── the same two skeletons' shots, paired rather than named (issue #720) ──
  //
  // Absent unless something pairs them — see `pairAnimations`.
  // `undefined` and not `[]`: a block with no measures in it prints a
  // vacuous `mean 1.000 over 0 measures`, which is the false green this whole
  // file is built to refuse, and `movedAgnosticMeasures` cannot tell it from a
  // block that agreed about everything.
  paired === null ? undefined : agnosticAnimationMeasures(a, b, paired.pairs),
  densityMeasures(at, bt),
  paired?.pairedBy);
}
