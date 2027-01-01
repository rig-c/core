import { atPlaces, RATE_PLACES, rateAgreement } from '../measures.ts';
import type { DiffMeasure } from '../report-types.ts';
import type { AnimationFacts } from './facts.ts';

/**
 * What a side's keying costs, in the two shapes that separate the two ways a
 * key total can differ: more timelines, or more keys inside a timeline.
 *
 * Every number here is already collected by `animationFacts` — this only sums
 * it. `seconds` is the sum of each animation's last key time, which is what
 * `animations.duration` compares, because skeleton JSON carries no duration
 * field of its own.
 */
interface KeyingTotals {
  keys: number;
  timelines: number;
  seconds: number;
}

export function keyingTotals(f: AnimationFacts): KeyingTotals {
  const sum = (m: Map<string, number>): number => [...m.values()].reduce((x, y) => x + y, 0);
  return { keys: sum(f.keys), timelines: sum(f.kinds), seconds: sum(f.duration) };
}

// ── reported (issue #20) ────────────────────────────────────────────────
//
// 🔍 What #20 asked and what was actually wrong. The issue proposed making key
// density OBSERVABLE — 24/30 fps reference renders, or a hint in the brief —
// and both routes were measured before either was built (the figures are in
// [BENCHMARK.md](../../../docs/BENCHMARK.md), *Key density*). Neither works, and the
// reason is the same one twice: **the two keyings render the same pictures.**
// A candidate that lays extra keys along the curve the reference already
// describes poses identically at every instant, so a higher sampling rate
// samples the same curve more often and sees the same thing — the frames'
// rate is not the ceiling, the pixels are. And a hint in the brief does not
// make density observable; it makes it TOLD, which turns a scored measure into
// an input and would be a reference-side value of a scored row landing in an
// allowed-reading surface — the exact text LADDER.md's honesty rule seals.
//
// ⭐ So what the issue found is a REPORTING defect, and it is here.
// `animations.key_counts` is a histogram intersection over
// `max(candidate, reference)`, so **it cannot say which side is the bigger
// one**: rung 4 read 421/1339 for a candidate carrying three times the
// reference's keys, and that figure is indistinguishable from one carrying a
// third of them. The author read it as a gap and left it, correctly, because
// nothing in the report said "over-keyed". These two measures say so, with
// their conventions, in the direction the ratio drops.
//
// Two figures and not one, because a key total can differ two ways and the
// repairs are opposite: `key_density` moves when the shot is keyed harder,
// `keys_per_timeline` when each timeline is, and a candidate with the
// reference's density spread over twice the timelines shows up on the second
// alone. 🚫 Neither gates — GATE.md's *What never gates* names key density
// outright, and gate v2.3 (#153) settled that a clause does not read a figure
// the authoring loop cannot see.
export function densityMeasures(at: KeyingTotals, bt: KeyingTotals): DiffMeasure[] {
  const perSecond = (t: KeyingTotals): number => (t.seconds === 0 ? 0 : t.keys / t.seconds);
  const perTimeline = (t: KeyingTotals): number => (t.timelines === 0 ? 0 : t.keys / t.timelines);
  return [
    rateAgreement(
      'animations.key_density',
      'how hard the shot is keyed, as keys per second',
      'keys/s',
      perSecond(at),
      perSecond(bt),
      `Convention: every key of every timeline (${at.keys} vs ${bt.keys}) over the summed last-key time of ` +
        `every animation (${atPlaces(at.seconds)}s vs ${atPlaces(bt.seconds)}s), compared as min/max at ${RATE_PLACES} decimal places.`,
    ),
    rateAgreement(
      'animations.keys_per_timeline',
      'how hard each timeline is keyed, as keys per timeline',
      'keys/timeline',
      perTimeline(at),
      perTimeline(bt),
      `Convention: every key of every timeline (${at.keys} vs ${bt.keys}) over the number of timelines that exist ` +
        `(${at.timelines} vs ${bt.timelines}), compared as min/max at ${RATE_PLACES} decimal places. Read beside ` +
        '`key_density`: this one alone moving means the same keying spread over a different number of timelines.',
    ),
  ];
}
