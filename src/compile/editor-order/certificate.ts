import { CompileError } from '../../errors.ts';

export type EditorNameOrder = (a: string, b: string) => number | { kind: string; because: string; repair: string };
export type EditorNamesInOrder = ReturnType<typeof createEditorNameOrder>;

/** How many pairs a refusal spells out before it starts counting them instead. */
const PAIRS_SPELLED_OUT = 8;

/**
 * What one collection's order refusal has to say that the others' do not: what
 * it is counting pairs of, and what an order rigc got wrong would cost.
 *
 * Two collections share the walk below because they share the defect — a
 * name-keyed collection whose ORDINAL is a reference in the format's binary half
 * — and they must not share the sentence, because the stakes are different and a
 * reader acts on both.
 *
 * ⚠️ They DO share the certificate, and that is a measurement rather than a
 * convenience: `order` was a field here until issue #728, because `skins` and
 * `animations` had been measured to different depths. Probes 4 and 5 carried one
 * name list as both collections and both came back in one order, so a second
 * comparator would now be a second reading of one measured fact.
 */
interface OrderedCollection {
  /** Plural, for "N pair(s) of …": `animation names`, `skin names`. */
  noun: string;
  /** Why rigc has an opinion, and what the probes leave open. Ends on a space. */
  why: string;
}

const ANIMATION_ORDER: OrderedCollection = {
  noun: 'animation names',
  why:
    'rigc keys the emitted "animations" object in ' +
    "the Spine editor's own comparator, read off five round trips through a licensed 4.3.26 editor (#728) — " +
    'case folded upward, digit runs read as numbers, spaces skipped, leaves before folders at the root and ' +
    'folders before leaves inside one, and a remaining tie left in the order this spec declares. Each pair ' +
    'below is one those round trips leave open. A ' +
    "slider's animation is an ORDINAL in the format's binary half, and an editor that keys these differently " +
    'repoints every slider whose animation moves index — silently, in a file that still parses (#535). ',
};

const SKIN_ORDER: OrderedCollection = {
  noun: 'skin names',
  why:
    'rigc writes the emitted "skins" array with "default" first and the rest in the same comparator the ' +
    '"animations" object is keyed in — one comparator, measured on round trips that carried one name list as ' +
    'both collections (#728) — and each pair below is one those round trips leave open. A skin is an ORDINAL ' +
    "in the format's binary half — " +
    '`skins[readInt()]` for an attachment timeline, `skins[skinIndex]` for a linked mesh — so an editor that ' +
    'writes them in another order repoints every such reference, silently, in a file that still parses. ',
};

/**
 * Refuse a set of names the editor could write in an order rigc did not emit,
 * and hand back the verdict for every pair that survived — the check that lets
 * `editorAnimationOrder` and `editorSkinOrder` sort by a measured family without
 * choosing a member of it.
 *
 * It is deliberately **not** conditional on anything: not on the rig declaring a
 * slider, and not on whether the editor is downstream of it, which a rig spec
 * does not state (the one declaration that did, `invariants.editorRoundTrip`,
 * was retired in issue #1196). A slider is what makes the difference bite today,
 * but the emitted order is a claim about the editor either way, and a check that
 * only ran for some rigs would make the claim hold for some and not others with
 * nothing in the file saying which — adding the slider would then be the edit
 * that refuses a rig that built yesterday. What issue #543 changed is the size of what is claimed, not who it is
 * claimed for.
 *
 * ⚠️ `what` is a parameter and not a second copy of this walk because issue #541
 * found the same defect in a second collection, and a copied loop is how the two
 * come to check different things. It carries the SENTENCE and no longer the
 * comparator: #728 measured that one comparator orders both collections, so the
 * certificate below is one function and there is nowhere left for two readings of
 * it to diverge.
 */
function refuseNamesTheEditorCouldKeyDifferently(
  names: readonly string[],
  what: OrderedCollection,
  editorNameOrder: EditorNameOrder,
): Map<string, Map<string, number>> {
  const verdicts = new Map<string, Map<string, number>>();
  const put = (x: string, y: string, v: number): void => {
    const row = verdicts.get(x) ?? new Map<string, number>();
    row.set(y, v);
    verdicts.set(x, row);
  };
  const found: string[] = [];
  for (let i = 0; i < names.length; i++) {
    put(names[i], names[i], 0);
    for (let j = i + 1; j < names.length; j++) {
      const verdict = editorNameOrder(names[i], names[j]);
      if (typeof verdict === 'number') {
        put(names[i], names[j], verdict);
        put(names[j], names[i], -verdict);
      } else {
        found.push(`"${names[i]}" / "${names[j]}" (${verdict.kind}) — ${verdict.because}; ${verdict.repair}`);
      }
    }
  }
  if (!found.length) return verdicts;
  const spelled = found.slice(0, PAIRS_SPELLED_OUT);
  throw new CompileError(
    `${found.length} pair(s) of ${what.noun} have no one order: ${what.why}` +
      `${spelled.join('. ')}` +
      (found.length > spelled.length ? `. …and ${found.length - spelled.length} more pair(s)` : ''), 'CE_COMPILE_EDITOR_NAME_ORDER_AMBIGUOUS',
  );
}

export function createEditorNameOrder(editorNameOrder: EditorNameOrder) {
  /**
   * The order the editor writes a list of skin or animation names in, refusing by
   * name every pair the five round trips leave open.
   *
   * ⭐ The sort is the refusal's own OUTPUT rather than a second reading of the
   * same names: the walk visits every pair and hands back the verdict it certified
   * for each, so "the order rigc emits" and "the order rigc checked" cannot drift
   * into two readings the way a shared comparator still can. The verdict map is
   * nested rather than keyed on a joined string — any character it could join on is
   * one a name is allowed to contain, and two pairs that collided would silently
   * share one verdict.
   *
   * 🔒 Exported because it is what the stored probes are re-derived against. Both
   * emitters are this function with a collection's own sentence attached, so a
   * control that sorts a probe's input list with it is measuring the emit rather
   * than a second implementation of it.
   */
  function editorNamesInOrder(names: readonly string[], collection: 'animations' | 'skins'): string[] {
    const verdicts = refuseNamesTheEditorCouldKeyDifferently(
      names,
      collection === 'skins' ? SKIN_ORDER : ANIMATION_ORDER,
      editorNameOrder,
    );
    return [...names].sort((a, b) => verdicts.get(a)?.get(b) ?? 0);
  }

  return editorNamesInOrder;
}
