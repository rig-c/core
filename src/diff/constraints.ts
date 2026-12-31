import { constraintAt } from '../rig.ts';
import { arr, isObj, type Json, objs, str } from './json.ts';
import { agreement, counted, histogram, jaccard, lcs, measure, sectionOf } from './measures.ts';
import { REFS_SPELLED_OUT, refsDisagreement } from './references.ts';
import type { DiffMeasure, DiffSection } from './report-types.ts';

interface ConstraintFact {
  type: string;
  /**
   * Every name the constraint resolves, as `<field>:<name>` and sorted — its
   * wiring: the bones and slots it reads and writes, a slider's animation, and
   * the properties a slider or a transform maps (`property:rotate`,
   * `property:x>y`). See `constraintFacts` for which fields and why.
   */
  refs: string;
  /** The same tokens as a list, for the note that spells a disagreement out. */
  refList: string[];
}

/**
 * Every constraint, keyed the way the format resolves one: by KIND and name.
 *
 * ⚠️ Keyed by the name alone, a skeleton that carries `leg` as an ik constraint
 * and as a transform one — valid Spine, and what `findConstraint(name, type)`
 * exists to tell apart — lost one of the pair out of all five measures below
 * (issue #692). It was invisible rather than wrong: both sides collapse the same
 * way, so the report read 1.000 while its own header line counted one constraint
 * more than `constraints.count` did, measured at 14/14 against 13/13 on the
 * export that made the card.
 *
 * ⭐ **What the wiring is** (issue #1078): every field of a 4.3 constraint whose
 * value is a NAME the parser resolves — `SPEC_COVERAGE.md` §1.4, field by field.
 * `bones`, `bone`, `target`, `source` and `slot` name a bone or a slot; a
 * slider's `animation` names an animation; a slider's `property` and the
 * `from`/`to` keys of a transform's `properties` name the property read and the
 * property written, from a closed set the parser throws outside of. Every other
 * field is a number, a flag or a mode — a value, which this file does not compare
 * on either side of any split; the value walk (`diffSkeletonValues`) does.
 *
 * 🔍 Until #1078 the list stopped at the five bone and slot fields, so an editor
 * import that repointed both sliders of a probe (`yaw -> "5"` came back as
 * `yaw -> "-a"`, issue #1040) read 1.000 on every constraint measure. The two
 * property fields were blinder still: measured on `gallery/look` and `6-arcs-pro`,
 * a slider moved from `rotate` to `x` and a transform remapped from `x>x` to
 * `x>y` moved no measure here and no value in the value walk either (its skip
 * list named `properties`), so nothing in the tree compared them at all. Since
 * issue #1084 the walk reads both, by class (`property/kind`, `properties/FromX/to/ToY`).
 *
 * ⚠️ Absent is no token, never a default: a transform with no `properties` maps
 * nothing, and two sides that both omit a field agree about it. And the tokens
 * are a set, so the order a file writes `properties` in — an object, re-keyed by
 * any writer — is not a difference.
 */
function constraintFacts(root: Json): Map<string, ConstraintFact> {
  const out = new Map<string, ConstraintFact>();
  for (const con of objs(root.constraints)) {
    const name = str(con.name);
    if (name === null) continue;
    const at = constraintAt(str(con.type) ?? '(none)', name);
    const refs = new Set<string>();
    for (const b of arr(con.bones)) {
      const s = str(b);
      if (s !== null) refs.add(`bone:${s}`);
    }
    for (const key of ['bone', 'target', 'source', 'slot', 'animation', 'property'] as const) {
      const s = str(con[key]);
      if (s !== null) refs.add(`${key}:${s}`);
    }
    if (isObj(con.properties)) {
      for (const [from, entry] of Object.entries(con.properties)) {
        const to = isObj(entry) && isObj(entry.to) ? Object.keys(entry.to) : [];
        // A `from` with no `to` maps nothing at runtime, but it is still a
        // statement the file makes, so it is a token of its own rather than
        // silently equal to the key being absent.
        if (to.length === 0) refs.add(`property:${from}>`);
        for (const t of to) refs.add(`property:${from}>${t}`);
      }
    }
    const refList = [...refs].sort();
    out.set(at, { type: str(con.type) ?? '(none)', refs: JSON.stringify(refList), refList });
  }
  return out;
}

/**
 * `constraints.refs`: `agreement` over the constraints, unchanged in what it
 * counts, with a note naming each disagreement and both sides' names — the
 * figure alone says that some constraint is wired differently, and a reader
 * acting on it needs to know which one and to what (issue #1078).
 *
 * The note's two counts partition the misses: a constraint both sides hold whose
 * wiring differs is spelled out, and one only one side holds is counted, since
 * `constraints.names` is the measure that names it.
 */
function constraintRefs(a: Map<string, ConstraintFact>, b: Map<string, ConstraintFact>): DiffMeasure {
  const base = agreement(
    'constraints.refs',
    'each constraint names the same bones, slots, animation and properties',
    a,
    b,
    (x, y) => x.refs === y.refs,
  );
  const differ: string[] = [];
  for (const [at, fact] of a) {
    const other = b.get(at);
    if (other !== undefined && other.refs !== fact.refs) differ.push(refsDisagreement(at, fact, other));
  }
  const missed = base.total - base.matched;
  if (missed === 0) return base;
  const oneSided = missed - differ.length;
  const spelled = differ.slice(0, REFS_SPELLED_OUT);
  const note =
    (differ.length === 0 ? '' : `${differ.length} wired differently: ${spelled.join('; ')}`) +
    (differ.length > spelled.length ? `; …and ${differ.length - spelled.length} more` : '') +
    (oneSided === 0
      ? ''
      : `${differ.length === 0 ? '' : '; '}${oneSided} on one side only, which \`constraints.names\` names`);
  return { ...base, note };
}

/**
 * The constraints in the order the file declares them, by kind and name — the
 * key `constraintFacts` uses, so that `leg` as an ik and as a transform are two
 * entries here as well.
 *
 * 🔍 **Why the order is data** (issue #1085). 4.3 folds every constraint into one
 * array and applies them in its order, so two files with the same constraints
 * wired the same way can pose differently. Measured by reversing the array and
 * posing both through spine-core: `spineboy-pro` moves 98 of its 99 sampled
 * poses, `6-arcs-pro` 8 of 9 and `sack-pro` 8 of 36 (33 of 36 with physics
 * stepped); swapping `aim-torso-ik` and `aim-torso-transform` alone moves the 9
 * samples of `aim`. Before this nothing in the tree compared it — the value walk
 * keys constraints by name, so it is blind to the order by construction.
 *
 * ⚠️ Not every swap poses differently, and the measure does not pretend to know
 * which do: `gallery/look`'s two sliders and `gallery/walk`'s two legs drive
 * disjoint bones and read the same pose either way. A reordering is reported as
 * what the file states, the way `bones.order` reports one.
 */
function constraintOrder(root: Json): string[] {
  const out: string[] = [];
  for (const con of objs(root.constraints)) {
    const name = str(con.name);
    if (name !== null) out.push(constraintAt(str(con.type) ?? '(none)', name));
  }
  return out;
}

export function diffConstraints(c: Json, r: Json): DiffSection {
  const a = constraintFacts(c);
  const b = constraintFacts(r);
  const ao = constraintOrder(c);
  const bo = constraintOrder(r);
  const shared = ao.filter((n) => b.has(n));
  const sharedOther = bo.filter((n) => a.has(n));
  const inOrder = lcs(shared, sharedOther);
  const max = Math.max(a.size, b.size);
  return sectionOf('constraints', [
    measure('constraints.count', 'how many constraints', Math.min(a.size, b.size), Math.max(a.size, b.size)),
    jaccard('constraints.names', 'the constraint names', new Set(a.keys()), new Set(b.keys())),
    histogram(
      'constraints.type_counts',
      'as many of each constraint type',
      counted([...a.values()].map((f) => f.type)),
      counted([...b.values()].map((f) => f.type)),
    ),
    agreement('constraints.type_by_name', 'each constraint is the same type', a, b, (x, y) => x.type === y.type),
    constraintRefs(a, b),
    measure(
      'constraints.order',
      'the constraints are declared, and so applied, in the same order',
      inOrder,
      max,
      [
        ...(inOrder === shared.length ? [] : [outOfOrder(shared, sharedOther)]),
        ...(shared.length === max ? [] : [`${max - shared.length} of the larger roster not on both sides, which \`constraints.names\` names`]),
      ].join('; ') || undefined,
    ),
  ]);
}

/**
 * `constraints.order`'s note when the shared constraints are not in one order:
 * both sides' order of them, candidate first, spelled out to a limit.
 */
function outOfOrder(a: string[], b: string[]): string {
  const spell = (list: string[]): string =>
    list.slice(0, ORDER_SPELLED_OUT).join(', ') + (list.length > ORDER_SPELLED_OUT ? `, …and ${list.length - ORDER_SPELLED_OUT} more` : '');
  return `${a.length - lcs(a, b)} out of order: candidate ${spell(a)}; reference ${spell(b)}`;
}

/** How many constraints `constraints.order`'s note lists per side before it counts the rest. */
const ORDER_SPELLED_OUT = 6;
