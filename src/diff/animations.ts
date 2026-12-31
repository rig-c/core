import { UsageError } from '../cli/args.ts';
import { walkTimelines } from '../timelines.ts';
import { splitPairs } from './input.ts';
import { arr, isObj, type Json, num, objs, str } from './json.ts';
import { agreement, atPlaces, histogram, jaccard, measure, RATE_PLACES, rateAgreement, sectionOf } from './measures.ts';
import type { DiffAnimationPair, DiffMeasure, DiffSection } from './report-types.ts';

const FRAME = 1 / 60;

interface AnimationFacts {
  names: string[];
  /** `<anim>` -> last key time. Skeleton JSON has no duration field. */
  duration: Map<string, number>;
  /** `[animation, kind]` -> number of timelines. */
  kinds: Map<string, number>;
  /** `[animation, kind]` -> number of keys. */
  keys: Map<string, number>;
  /** `[animation, curve shape]` -> number of keys with that curve. */
  curves: Map<string, number>;
  events: Map<string, number>;
  hasDrawOrder: Map<string, boolean>;
  hasDeform: Map<string, boolean>;
}

function animationFacts(root: Json, side: string): AnimationFacts {
  const facts: AnimationFacts = {
    names: [],
    duration: new Map(),
    kinds: new Map(),
    keys: new Map(),
    curves: new Map(),
    events: new Map(),
    hasDrawOrder: new Map(),
    hasDeform: new Map(),
  };
  if (!isObj(root.animations)) return facts;
  const bump = (m: Map<string, number>, k: string, by = 1) => m.set(k, (m.get(k) ?? 0) + by);
  for (const [anim, body] of Object.entries(root.animations)) {
    facts.names.push(anim);
    facts.duration.set(anim, 0);
    facts.events.set(anim, 0);
    facts.hasDrawOrder.set(anim, false);
    facts.hasDeform.set(anim, false);

    // A walk path is a display string. A dot in a shot name cannot delimit it.
    walkTimelines({ animations: { [anim]: body } }, (path, kind, name, keys) => {
      // Keep the timeline kind and leave the target to the wiring measures.
      const timeline = JSON.stringify([anim, `${kind}.${name}`]);
      bump(facts.kinds, timeline);
      bump(facts.keys, timeline, keys.length);
      if (kind === 'drawOrder' || kind === 'drawOrderFolder') facts.hasDrawOrder.set(anim, true);
      if (kind === 'attachment' && name === 'deform') facts.hasDeform.set(anim, true);
      if (kind === 'event') bump(facts.events, anim, keys.length);
      for (const [i, key] of keys.entries()) {
        const at = `${side}.animations.${path}[${i}]`;
        if (!Object.hasOwn(keys, i) || !isObj(key)) {
          throw new UsageError(`DIFF_ENTRY: ${at} is ${Object.hasOwn(keys, i) ? JSON.stringify(key) : 'missing'}, expected a key object`);
        }
        const time = num(key.time, `${at}.time`) ?? 0;
        if (!Number.isFinite(Math.fround(time))) {
          throw new UsageError(`DIFF_NUMBER: ${at}.time is ${time}, expected a finite float32 key time`);
        }
        if (time > (facts.duration.get(anim) ?? 0)) facts.duration.set(anim, time);
        const curve = key.curve;
        const shape = curve === undefined ? 'linear' : curve === 'stepped' ? 'stepped' : Array.isArray(curve) ? 'bezier' : 'other';
        bump(facts.curves, JSON.stringify([anim, shape]));
      }
    });
  }
  return facts;
}

/**
 * The names the animations resolve, as two multisets of tokens (issue #1085).
 *
 * `animationFacts` keeps each timeline's kind and drops its target on purpose —
 * a candidate's own vocabulary would otherwise be counted against it a second
 * time inside `timeline_kinds` (#21) — and reads no key's contents beyond its
 * time and curve. So until this, a bone timeline moved onto another bone, an
 * attachment key naming another attachment, a draw-order key naming another slot
 * and an event key firing another event each moved no measure in this file, and
 * every one of them poses or draws differently: measured on public builds
 * through spine-core, a retargeted bone timeline moves 7 of `gallery/look`'s 27
 * sampled poses, two slots' attachment keys swapped move 9 of `spineboy-pro`'s
 * 99, a draw-order offset moved to the next slot moves 9 of `spineboy-ess`'s 72
 * and an event key renamed to a second event moves the event block of one sample.
 *
 * - `targets`: one token per timeline, `<animation>|<group>|<target>` — the
 *   bone, slot or constraint it keys, a deform's or sequence's
 *   `skin/slot/attachment`, and each slot a draw-order folder holds. The
 *   timeline's own kind is left out on purpose: it is `timeline_kinds`'
 *   subject, and a rotate keyed as a scale on the same bone moves that measure
 *   and must not move this one too.
 * - `keyed`: one token per name a KEY carries, with its position in the
 *   timeline — an attachment key's attachment (`(none)` for a key that clears
 *   the slot), each draw-order offset's slot, an event key's event.
 *
 * Both are names, so both are name-matched, and a candidate with its own names
 * reads low here exactly as it does on `names` — the name-agnostic block is
 * where that rig is read. ⚠️ No key VALUE is read: a key's time, an offset's
 * distance and an event's payload are the value walk's.
 */
interface AnimationRefs {
  targets: Map<string, number>;
  keyed: Map<string, number>;
}

/** The physics group's empty name, which applies a timeline to every physics constraint. */
const EVERY_PHYSICS_CONSTRAINT = '(every physics constraint)';

function animationRefs(root: Json): AnimationRefs {
  const targets = new Map<string, number>();
  const keyed = new Map<string, number>();
  const bump = (m: Map<string, number>, ...parts: (string | null)[]): void => {
    const key = JSON.stringify(parts);
    m.set(key, (m.get(key) ?? 0) + 1);
  };
  if (!isObj(root.animations)) return { targets, keyed };
  for (const [anim, body] of Object.entries(root.animations)) {
    if (!isObj(body)) continue;
    for (const group of ['bones', 'slots', 'path', 'physics', 'slider'] as const) {
      const held = body[group];
      if (!isObj(held)) continue;
      for (const [target, timelines] of Object.entries(held)) {
        if (!isObj(timelines)) continue;
        for (const [timeline, keys] of Object.entries(timelines)) {
          if (!Array.isArray(keys)) continue;
          bump(targets, anim, group, target);
          if (group === 'slots' && timeline === 'attachment') {
            keys.forEach((key, i) => {
              if (isObj(key)) bump(keyed, anim, `attachment key ${i}`, target, str(key.name));
            });
          }
        }
      }
    }
    for (const group of ['ik', 'transform'] as const) {
      const held = body[group];
      if (!isObj(held)) continue;
      for (const [target, keys] of Object.entries(held)) if (Array.isArray(keys)) bump(targets, anim, group, target);
    }
    if (isObj(body.attachments)) {
      for (const [skin, bySlot] of Object.entries(body.attachments)) {
        if (!isObj(bySlot)) continue;
        for (const [slot, byAttachment] of Object.entries(bySlot)) {
          if (!isObj(byAttachment)) continue;
          for (const [attachment, timelines] of Object.entries(byAttachment)) {
            if (!isObj(timelines)) continue;
            for (const keys of Object.values(timelines)) {
              if (Array.isArray(keys)) bump(targets, anim, 'attachments', skin, slot, attachment);
            }
          }
        }
      }
    }
    const offsets = (label: string, keys: unknown): void => {
      arr(keys).forEach((key, i) => {
        if (!isObj(key)) return;
        for (const offset of objs(key.offsets)) bump(keyed, anim, `${label} key ${i}`, str(offset.slot));
      });
    };
    offsets('drawOrder', body.drawOrder);
    objs(body.drawOrderFolder).forEach((folder, f) => {
      for (const slot of arr(folder.slots)) bump(targets, anim, `drawOrderFolder ${f}`, str(slot));
      offsets(`drawOrderFolder ${f}`, folder.keys);
    });
    arr(body.events).forEach((key, i) => {
      if (isObj(key)) bump(keyed, anim, `event key ${i}`, str(key.name));
    });
  }
  return { targets, keyed };
}

// Keep the original note spelling separate from the tuple used for equality.
// Both a literal "(none)" and a cleared attachment are valid keys.
function tokenLabel(key: string): string {
  const [anim, group, ...names]: [string, string, ...(string | null)[]] = JSON.parse(key);
  const target = group === 'physics' && names[0] === ''
    ? EVERY_PHYSICS_CONSTRAINT
    : names.map((name) => name ?? '(none)').join(group === 'attachments' ? '/' : ': ');
  return `${anim}|${group}|${target}`;
}

/** How many tokens a names histogram's note spells out per side before it counts the rest. */
const TOKENS_SPELLED_OUT = 3;

/**
 * `histogram`, with a note naming what each side holds that the other does not —
 * the figure alone says some name moved, and a reader acting on it needs which.
 */
function namesHistogram(id: string, what: string, a: Map<string, number>, b: Map<string, number>): DiffMeasure {
  const base = histogram(id, what, a, b);
  if (base.matched === base.total) return base;
  // A token one side holds more often than the other, with how many more — a
  // bone keyed by three timelines on one side and one on the other is `×2`.
  // Two different tuples may print the same label. Show the tuple itself only
  // for that collision, so the note still tells the two readings apart.
  const labels = new Map<string, string>();
  const ambiguous = new Set<string>();
  for (const keys of [a.keys(), b.keys()]) {
    for (const key of keys) {
      const label = tokenLabel(key);
      if (labels.has(label) && labels.get(label) !== key) ambiguous.add(label);
      labels.set(label, key);
    }
  }
  const only = (x: Map<string, number>, y: Map<string, number>): string[] => {
    const out: string[] = [];
    for (const [k, v] of x) {
      const extra = v - (y.get(k) ?? 0);
      if (extra <= 0) continue;
      const label = tokenLabel(k);
      out.push(`${ambiguous.has(label) ? k : JSON.stringify(label)}${extra > 1 ? ` ×${extra}` : ''}`);
    }
    return out;
  };
  const spell = (side: string, list: string[]): string =>
    list.length === 0
      ? ''
      : `${side} only: ${list.slice(0, TOKENS_SPELLED_OUT).join(', ')}` +
        (list.length > TOKENS_SPELLED_OUT ? `, …and ${list.length - TOKENS_SPELLED_OUT} more` : '');
  const parts = [spell('candidate', only(a, b)), spell('reference', only(b, a))].filter((p) => p !== '');
  return { ...base, note: `${base.total - base.matched} differ — ${parts.join('; ')}` };
}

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

function keyingTotals(f: AnimationFacts): KeyingTotals {
  const sum = (m: Map<string, number>): number => [...m.values()].reduce((x, y) => x + y, 0);
  return { keys: sum(f.keys), timelines: sum(f.kinds), seconds: sum(f.duration) };
}

/**
 * The pairing used for `animations.agnostic.*`, or `null` when there is none.
 *
 * ⚠️ A stated pair naming an animation a side does not have is DROPPED and said
 * so in `pairedBy`, rather than silently making the block narrower. `cmdDiff`
 * refuses one by name before this is reached, so through the CLI the branch is
 * unreachable; it exists because a caller of the diff API can state one.
 */
function pairAnimations(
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
function agnosticAnimationMeasures(a: AnimationFacts, b: AnimationFacts, pairs: readonly DiffAnimationPair[]): DiffMeasure[] {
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

export function diffAnimations(c: Json, r: Json, pairsStated: readonly DiffAnimationPair[]): DiffSection {
  const a = animationFacts(c, 'candidate');
  const b = animationFacts(r, 'reference');
  const at = keyingTotals(a);
  const bt = keyingTotals(b);
  const paired = pairAnimations(a, b, pairsStated);
  const refsA = animationRefs(c);
  const refsB = animationRefs(r);
  const perSecond = (t: KeyingTotals): number => (t.seconds === 0 ? 0 : t.keys / t.seconds);
  const perTimeline = (t: KeyingTotals): number => (t.timelines === 0 ? 0 : t.keys / t.timelines);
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
  // Absent unless something pairs them — see `pairAnimations` and the header's
  // point 3. `undefined` and not `[]`: a block with no measures in it prints a
  // vacuous `mean 1.000 over 0 measures`, which is the false green this whole
  // file is built to refuse, and `movedAgnosticMeasures` cannot tell it from a
  // block that agreed about everything.
  paired === null ? undefined : agnosticAnimationMeasures(a, b, paired.pairs),
  // ── reported (issue #20) ────────────────────────────────────────────────
  //
  // 🔍 What #20 asked and what was actually wrong. The issue proposed making key
  // density OBSERVABLE — 24/30 fps reference renders, or a hint in the brief —
  // and both routes were measured before either was built (the figures are in
  // [BENCHMARK.md](../../docs/BENCHMARK.md), *Key density*). Neither works, and the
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
  [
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
  ],
  paired?.pairedBy);
}
