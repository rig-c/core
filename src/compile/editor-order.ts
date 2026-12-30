import { CompileError } from '../errors.ts';
import type { ModelEditorOrder } from '../model.ts';

/**
 * The skin the editor keeps at index 0 whatever its name sorts as — and the one
 * skin that may not share a placeholder with a named skin
 * (`refuseDefaultSkinContest`).
 *
 * Not part of the public API since #796: `ingest` read it to know which contested entries got
 * no composed name, and nothing is composed any more.
 */
export const DEFAULT_SKIN = 'default';

/** What separates a folder from what it holds, in a skin or an animation name. */
export const NAME_FOLDER = '/';

/**
 * The order an object filled with `names`, in that order, lists its keys in —
 * the order a JSON object keyed by them is spelled in, and the order
 * spine-core reads it in: every array-index name (`5`, `10`; not `01`, `-a`,
 * `2b`) first, ascending, then the rest as filled (issue #1034).
 *
 * ⭐ It is the rule for EVERY object the Spine file keys by a name, not only
 * `animations`: the emitter fills each such object in the model's order — an
 * animation's `slots`, `bones`, `ik`, `transform`, `path`, `physics` and
 * `slider` groups and its `attachments` at all three levels (skin, slot,
 * attachment) — so a reader walking one of them in the file's order walks
 * this over the model's order (`src/deformstructure.ts`'s deform timelines,
 * `src/assertions/model/constraints.ts`'s constraint timelines). Measured on a
 * build whose `ik` group keys `leg_f_ik` then `5`: the file and spine-core list
 * `5, leg_f_ik`.
 */
export function keyedOrder(names: readonly string[]): string[] {
  const keyed: Record<string, true> = {};
  for (const name of names) keyed[name] = true;
  return Object.keys(keyed);
}

/** A skin as far as its order reads it: its name and its table, keyed by slot. */
interface OrderedSkin {
  name: string;
  attachments: Readonly<Record<string, unknown>>;
}

/** What a reader of a model document holds that the file's orders are read or derived from: `CompiledDocument`'s fields. */
export interface OrderedDocument {
  skins: readonly OrderedSkin[];
  animations: readonly { name: string }[];
  stated: { editorOrder: ModelEditorOrder } | null;
}

/**
 * `skins` in the order `order` lists them (`fileSkinOrder`), each
 * with its slot keys in that order. The k-th entry of a name is the k-th skin
 * of that name, so two skins answering to one name — a defect another check
 * names — are neither merged nor dropped. A skin `order` does not list, or an
 * entry naming no skin left, is this caller's defect (`readModel` refuses an
 * `editorOrder` that is not a permutation of the document's skins), so it
 * throws rather than walking a guess.
 */
export function skinsInFileOrder<T extends { name: string }>(skins: readonly T[], order: ModelEditorOrder['skins']): Array<{ skin: T; slots: readonly string[] }> {
  const left = [...skins];
  const out: Array<{ skin: T; slots: readonly string[] }> = [];
  for (const entry of order) {
    const at = left.findIndex((skin) => skin.name === entry.name);
    if (at < 0) throw new Error(`internal: the file's skin order names skin "${entry.name}", which no skin left in the walk answers to`);
    out.push({ skin: left[at], slots: entry.slots });
    left.splice(at, 1);
  }
  if (left.length > 0) throw new Error(`internal: the file's skin order leaves out skin(s) ${left.map((skin) => `"${skin.name}"`).join(', ')}`);
  return out;
}

/** Bind both the model and the emitter to the same measured comparator. */
export function createEditorOrders(
  editorNameOrder: (a: string, b: string) => number | { kind: string; because: string; repair: string },
) {
  /**
   * The order the emitted `animations` object is keyed in: **the Spine editor's own
   * comparator, read off five JSON round trips through a licensed 4.3.26 editor**
   * (issue #728) — with a name set refused only where those round trips leave the
   * pair's order open.
   *
   * ⚠️ This emitted **codepoint** order until issue #543 and a *family* of natural
   * case-insensitive comparators until #728, and both refusals were the thing that
   * made the emitted order agree with the editor: every pair the candidates could
   * order differently was a `CompileError`. That is sound and it over-refuses by
   * construction, because the quantifier stands in for a measurement — so a rig
   * with a folder in a name, an accent, a capital or a space in it was refused
   * rather than emitted in the order the editor returns. Measuring the comparator
   * instead moves the refusal onto what is still open, and moves no byte: on every
   * set the old rule accepted, the two orders are the same, which is why this is
   * invisible to every rig in the tree.
   *
   * ## Why the emitter has an opinion about this at all
   *
   * A `slider` constraint names the animation it applies, and in JSON that is a
   * name on both sides. The **binary** format is where the same reference is an
   * ordinal — `SkeletonBinary.js`: `constraint.animation = animations[readInt()]`
   * — and an editor whose own model holds that ordinal reads the name at import
   * and writes back whatever now stands at that position. Round-tripped through a
   * licensed editor (data version 4.3.26), `gallery/look` went in as
   * `turn, tilt, sweep` with `yaw -> "turn"` and came back as `sweep, tilt, turn`
   * with **`yaw -> "sweep"`** (issue #535). Nothing in the returned file says so;
   * it parses, it validates, and it applies the wrong animation.
   *
   * ⭐ The second slider is the control that names the mechanism rather than a
   * second victim: `tilt` survived because it sat at index 1 in *both* orderings
   * and index 1 is called `tilt` in both.
   *
   * ⇒ Emitting in the editor's own order makes its re-sort a no-op, so no index
   * moves and no reference is repointed. Measured on the same rig through the
   * same editor: mean absolute error over the re-rendered frames fell from
   * 10.4655 / 8.4961 / 8.7140 to 0.3035 / 0.0769 / 0.0588, and `yaw -> "turn"`
   * came back intact.
   *
   * ## What the editor's comparator is, and which parts of it are known
   *
   * ⚠️ This comment used to say that codepoint order "is what every editor-authored
   * file on hand is in", and that sentence was false when it was written. The
   * counterexample ships with the tests: `examples/spineboy/export/spineboy-pro.json`
   * keys `portal-flare9` **before** `portal-flare10` — in its default skin's
   * attachment map and in two of `portal`'s timeline maps — and no codepoint sort
   * produces that.
   *
   * 🔢 The survey behind that, stated so it can be re-taken rather than believed:
   * over the 12 skeletons in `examples/`, take **every object the format keys by a
   * NAME that carries more than one key** — `animations` and `events`; each skin's
   * `attachments` map and each per-slot map inside it; each animation's `bones`,
   * `slots`, `ik`, `transform`, `path`, `physics`, `events`, and its deform
   * `attachments` at **all three** of its levels (skin, then slot, then attachment
   * name). Arrays are excluded because the editor leaves them alone. That is
   * **105** collections, of which **102** are consistent with a codepoint sort and
   * **3** are not; all 12 natural comparators and all 8 `Intl.Collator`
   * configurations tried reproduce every one of the 105.
   *
   * ⚠️ The deform clause is the whole of what makes it 105 rather than 104, and it
   * is one collection: `animations.hoverboard.attachments.default` in
   * `spineboy-pro.json`, whose four keys are slot names. Counting the skin level
   * of a deform block and stopping there needs an exception the sentence above
   * cannot state — every level of it is keyed by a name, and the editor re-keys
   * each one — so the rule is "every level", and that collection is in.
   *
   * The editor was then measured directly (issue #539). Two rigs, each varying one
   * axis: `Turn, sweep, wave` came back `sweep, Turn, wave`, and
   * `turn10, turn2, zoom` came back `turn2, turn10, zoom`. The intersection leaves
   * one hypothesis — **natural order, case-insensitive** — and that is a *family*
   * of comparators rather than one, which is why #543 refused every pair the family
   * could disagree about rather than choosing a member of it.
   *
   * ⇒ 🔑 **Issue #728 replaced the quantifier with an oracle.** Five name sets went
   * through the licensed 4.3.26 editor as JSON and came back as JSON, and they are
   * in the tree: `fixtures/editor-order/probe{1..5}.{in,out}.json`. They are the
   * only source of what follows, and nothing here is typed from memory —
   * `editorNameOrder` reproduces every one of the ten orders they hold (five skin
   * lists, five animation lists), which the selftest re-derives from the files.
   *
   * What the ten orders establish, each clause with the pair that shows it:
   *
   * - **Case is folded, and folded UP.** `_x` comes back after `z` (`_` is 0x5F —
   *   above `Z`, below `a`), and `ä, é, ß` in that order (0xC4 < 0xC9 < 0xDF). The
   *   fold is per character and only where the character has a single-character
   *   upper case: `ß` is returned at 0xDF, which is where it sorts unfolded, and
   *   **not** among the `S`s — so `toUpperCase()` on the whole string, which writes
   *   `SS`, is refuted.
   * - **A run of digits compares as a number**, at any position and after any
   *   script: `x2 < x10`, `2 < 10`, `中2 < 中10`.
   * - **Two runs that are the same number are deferred, not decided.** `a01` comes
   *   back before `a1b`, so the comparison walked past the equal runs; and `a1`
   *   before `a01`, so the deferred difference — leading zeros later — is what
   *   breaks the tie at the end.
   * - **A space is skipped for the comparison** and the name with fewer of them
   *   wins the tie: `bc < b c = B C < b  c`. The tie-break ORDER is measured too:
   *   `a 1` comes back before `a01`, which fewer-spaces-first would reverse.
   * - **Everything else is code point order after folding**, and punctuation is not
   *   ignorable: `a-1, a.1, a1 … a1b, a_1` places three separate marks by their own
   *   code points, which no punctuation-ignoring collator produces.
   * - **A remaining tie keeps FILE ORDER** (`turn, Turn, TURN`; `b c, B C`; `e, E`;
   *   `x2, X2`; `Mango, mango`). ⭐ So a pair the comparator cannot separate is
   *   *known* rather than ambiguous: the emitted order is the spec's own
   *   declaration order and the editor keeps it, which is why a case-only pair is
   *   no longer refused.
   * - **Folders**: at the root, leaves then folders; inside a folder, sub-folders
   *   then leaves; siblings at every level by the rule above. `h` comes back before
   *   `f/sub1/…`, and `f/sub1/x` before `f/leafA`.
   * - **`skins` and `animations` came back in the same order** — probes 4 and 5
   *   carried one name list as both collections, and both came back identically.
   *   One comparator, measured, which is what lets the two share one certificate.
   *
   * 🔒 The emitted key order is still the one claim in the emitter no gate can see.
   * spine-core reads back everything else rigc writes; it does not sort. What
   * replaces an oracle here is a stored one: the editor's own outputs, in the tree.
   *
   * ⭐ The two-sided result is on editor-written data. Sorting each of the 105
   * collections above by `editorNameOrder` reproduces **105 of 105** — including
   * the three no codepoint sort can — and refuses **none** of them.
   *
   * The comparator is hand-rolled and locale-independent, which `A18` requires:
   * `localeCompare` would make the emitted bytes a property of the machine.
   *
   * Handed to the Spine emitter as its `AnimationOrder` (issue #921): it takes
   * the model's names and `emitAnimations` keys the object in the order this
   * returns, so the refusal below is raised there, inside `compile`, in these
   * words. Exported so the selftest hands it to the emitter the way the assembly
   * does (`MA03`, `MA08`).
   *
   * 🔢 **It returns the order the FILE keys, which is the comparator's order
   * with every integer-like name first** (issue #1034). `animations` is a JSON
   * object, and an object lists a key that is an array index (`5`, `10` — not
   * `01`, `-a` or `2b`) before every other key, in ascending order, whatever
   * order it was filled in. Measured on a probe keying `5, -a, 10, 2b, 01`: the
   * comparator orders `-a, 01, 2b, 5, 10`, and `skeleton.json`, spine-core's
   * `animations` and the `/3` document's `editorOrder` all list
   * `5, 10, -a, 01, 2b`. The emitter keys the object either way, so no byte
   * moves; what moves is every READER of a `rigc-compiled/2` or `/1` document,
   * which derives the file's order by calling this function and was handed the
   * comparator's list (`fileAnimationOrder` below). The comparator's own list is
   * `editorNamesInOrder(names, 'animations')`. Skins are an array and keep the
   * comparator's order (`editorSkinOrder`), and a skin's slot keys come back as
   * an object's keys (`editorSlotKeyOrder`), which are the file's already.
   */
  function editorAnimationOrder(names: readonly string[]): string[] {
    return keyedOrder(editorNamesInOrder(names, 'animations'));
  }

  /** Where a slider's animation stands in the file and after the editor's re-sort, when the two differ (`sliderAnimationTheEditorRepoints`). */
  interface RepointedSlider {
    /** The animation's index in the order the file keys (`editorAnimationOrder`). */
    fileIndex: number;
    /** Its index in the comparator's order, which the editor re-sorts the object into. */
    editorIndex: number;
    /** The animation the editor puts at `fileIndex` — the one the slider comes back naming. */
    becomes: string;
    /** The array-index names the file lists ahead of the comparator's order. */
    indexNames: string[];
  }

  /**
   * Whether an editor import moves a slider off `animation` — `null` when it does
   * not (issue #1040).
   *
   * 🔁 **Measured, not inferred.** The editor holds a slider's animation by its
   * INDEX in the text's order and re-sorts the `animations` object into its
   * comparator's order (#535). Since #1034 the file's order is the comparator's
   * with every array-index name (`5`, `10`) first, because a JSON object lists
   * those keys first however it was filled. On 2026-10-02 a build keying
   * `5, 10, -a, 01, 2b` went through Spine 4.3.26 and came back
   * `-a, 01, 2b, 5, 10`, with `yaw -> "5"` returned as `yaw -> "-a"` (index 0
   * before and after) and `tilt -> "-a"` as `tilt -> "2b"` (index 2). So the
   * slider moves exactly when its animation's index differs between the two
   * orders, and only then: an array-index name elsewhere in the list repoints
   * nothing, and is not refused.
   *
   * A name set the comparator cannot order is R10's refusal, raised when the
   * animations are emitted; this check has no order to read there and says
   * nothing rather than raising it a second time in other words.
   */
  function sliderAnimationTheEditorRepoints(animation: string, names: readonly string[]): RepointedSlider | null {
    let sorted: string[];
    try {
      sorted = editorNamesInOrder(names, 'animations');
    } catch (err) {
      if (err instanceof CompileError) return null;
      throw err;
    }
    const file = keyedOrder(sorted);
    const fileIndex = file.indexOf(animation);
    if (sorted[fileIndex] === animation) return null;
    // An array-index name is one an object lists ahead of a key it was given first — the language's rule, not a restatement of it.
    const indexNames = file.filter((name) => keyedOrder(['\u0000', name])[0] === name);
    return { fileIndex, editorIndex: sorted.indexOf(animation), becomes: sorted[fileIndex], indexNames };
  }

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
    );
    return [...names].sort((a, b) => verdicts.get(a)?.get(b) ?? 0);
  }

  /**
   * The order the emitted `skins` array is written in: **`default` first, then the
   * rest in the order the editor was measured returning them** — with every pair
   * refused on which a comparator consistent with that measurement could disagree.
   *
   * ## Why the emitter has an opinion about this at all
   *
   * The same reason it has one about `animations` (#535), in the collection nobody
   * had checked. `SkeletonBinary` addresses skins by ORDINAL — `skins[readInt()]`
   * for an attachment timeline, `skins[linkedMesh.skinIndex]` for a linked mesh —
   * so an editor that writes this array in another order repoints every such
   * reference, silently, in a file that still parses.
   *
   * ⚠️ `src/types.ts` said for two releases that `skins` was one of the arrays an
   * editor leaves alone, and #544 softened that to *unmeasured* rather than
   * retracting it. Issue #541 measured it: a rig built `default, zulu, mike,
   * alpha` exported `default, alpha, mike, zulu`. Three arrays — `bones` (30),
   * `slots` (24), `constraints` (3) — had come back element for element, and the
   * belief was a generalisation off those three.
   *
   * ## What is measured, and it is two separate facts
   *
   * - **`default` is pinned, not sorted.** `alpha` sorts before `default` under
   *   every candidate comparator and came back *after* it (#541). The stored
   *   probes say it again on names nothing else could explain: probe 1 declares the
   *   skins `2` and `10` and probe 3 declares `A`, each of which folds to a
   *   character below `D`, and all three came back **after** `default`. `default`
   *   is a fixed name in the format — the runtime's own `defaultSkin` is index 0 —
   *   so a skin renamed away from it is an ordinary name and sorts as one.
   * - **The rest are ordered by the same comparator `animations` uses.** ⚠️ This
   *   was the open question until #728, and the answer is measured rather than
   *   inferred: probes 4 and 5 carried one name list as both collections and both
   *   came back in one order. `measuredSkinOrder`, which certified a skin pair only
   *   where the natural family and plain codepoint agreed — because nothing had
   *   ruled codepoint out for skins — is retired by that, together with the two
   *   refusals it alone raised.
   *
   * ⇒ Every skin name in this tree is lower-case ASCII without digits, so no
   * emitted byte moves and no rig is refused. What moves is the claim, and what
   * stops being refused is a rig with capitals, folders or digits in its skins.
   *
   * Exported, with `editorSlotKeyOrder`, because the Spine emitter applies both
   * (`emitSkins` takes them as its `EditorOrder`, issue #919) and the selftest
   * hands them to it the way the assembly does (`MS07`, `MS08`).
   */
  function editorSkinOrder<T extends { name: string }>(skins: readonly T[]): T[] {
    const pinned = skins.filter((skin) => skin.name === DEFAULT_SKIN);
    const rest = skins.filter((skin) => skin.name !== DEFAULT_SKIN);
    // Ranked rather than looked up by name: two skins answering to one name are a
    // defect another check names, and a lookup would silently drop one of them.
    // Equal ranks leave the pair where the spec put it, which is what a tie means.
    const rank = new Map(editorNamesInOrder(rest.map((skin) => skin.name), 'skins').map((name, at) => [name, at]));
    return [...pinned, ...[...rest].sort((a, b) => (rank.get(a.name) ?? 0) - (rank.get(b.name) ?? 0))];
  }

  /**
   * A skin's `attachments` map keyed in the editor's order of its SLOT names —
   * the comparator `animations` and `skins` use — rather than the draw order the
   * table is built in (issue #716).
   *
   * 🔬 Measured twice, from both directions. The editor's export of a rigc build
   * (`gallery/look`, 4.3.26) returned a skin's 24 slot keys sorted (§10.1 of the
   * guide), and over the twelve exports under `examples/` every skin's slot keys
   * are in this comparator's order — 12 of 12, `spineboy-pro`'s
   * `portal-flare9, portal-flare10` among them, which codepoint would reverse.
   * rigc wrote draw order, and 11 of the twelve rebuilds keyed a skin differently
   * from the export they were rebuilt from.
   *
   * ⚠️ **Unlike `skins` and `animations`, nothing here is refused.** Those two are
   * ordinals in the binary half, so an order rigc cannot certify is a reference it
   * cannot certify. A slot key is read by name (`SkeletonJson` resolves each one
   * with `findSlot`) and is no reference at all, so an order the comparator leaves
   * open is a text rigc cannot promise, not a rig that is wrong — and a key's
   * position is never a verdict. Such a map keeps rigc's order WHOLE, never
   * partly sorted:
   *
   * - a pair the comparator leaves open (`editorNameOrder`'s number, separator and
   *   folder cases). Since #791 a name carrying U+3000 or a full-width digit is
   *   not one: the comparator folds both first (`EDITOR_NAME_FOLD`), which is
   *   what a production map of 95 slot keys was measured to need, so such a map
   *   is sorted where it used to be kept whole — or, with only full-width digits
   *   in it, sorted with the digits at their code points;
   * - any slot name holding `/`. The folder rule was measured on skin and
   *   animation names, which the editor files in folders; slots it files under
   *   bones, and no round trip carried a slot name with a `/` in it.
   *
   * The per-slot maps inside are left as built: their order is the rig's own, the
   * twelve rebuilds already match the exports there (0 of 141 differ), and an
   * attachment name holding `/` is the common case the folder question would
   * have to answer first.
   */
  function editorSlotKeyOrder<T>(attachments: Record<string, T>): Record<string, T> {
    const names = Object.keys(attachments);
    if (names.some((name) => name.includes(NAME_FOLDER))) return attachments;
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        if (typeof editorNameOrder(names[i], names[j]) !== 'number') return attachments;
      }
    }
    const ordered: Record<string, T> = {};
    for (const name of [...names].sort((a, b) => editorNameOrder(a, b) as number)) ordered[name] = attachments[name];
    return ordered;
  }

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

  /**
   * The editor's orders, as `compile` hands them to the Spine emitter and as
   * `compileModel` states them in the model (`editorOrder`, issue #1026) — one
   * object, so the two cannot be handed different functions.
   */
  const EDITOR_ORDERS = { skins: editorSkinOrder, slotKeys: editorSlotKeyOrder, animations: editorAnimationOrder } as const;

  /**
   * The orders the Spine file lists `skins`, each skin's slot keys and
   * `animations` in, over a model's skins and animation names: `EDITOR_ORDERS`,
   * the functions `compile` hands the emitter, so this is the emitted order by
   * construction rather than a second statement of it (issue #1034). `compileModel`
   * states it in the model (`editorOrder`); `fileAnimationOrder` and `fileSkinOrder` derive it for a
   * document that does not state it. A name set the editor could key two ways is
   * refused here by name, as at emission.
   */
  function editorOrderOver(skins: readonly OrderedSkin[], animations: readonly string[]): ModelEditorOrder {
    return { skins: editorSkinsOver(skins), animations: EDITOR_ORDERS.animations(animations) };
  }

  /** `editorOrderOver`'s skins alone: each skin's name and slot keys, in the file's order. */
  function editorSkinsOver(skins: readonly OrderedSkin[]): ModelEditorOrder['skins'] {
    return EDITOR_ORDERS.skins(skins).map((skin) => ({ name: skin.name, slots: Object.keys(EDITOR_ORDERS.slotKeys(skin.attachments)) }));
  }

  /**
   * The order the Spine file lists a model document's animations in — the one
   * place a reader of the document gets it (issue #1034), with
   * `fileSkinOrder` its sibling for the skins and their slot keys.
   *
   * - A `rigc-compiled/3` document STATES it (`editorOrder`, issue #1026), and
   *   that statement is the one source: nothing derives it beside the document.
   * - A `/2` or `/1` document does not, and it is derived by the emitter's own
   *   rule over the document's names (`EDITOR_ORDERS`, as `editorOrderOver`
   *   runs it) — the file's order for every name, integer-like ones included
   *   (`editorAnimationOrder`'s 🔢). A name set the editor could key two ways is
   *   refused by name (`CompileError`), as at emission.
   */
  function fileAnimationOrder(doc: OrderedDocument): readonly string[] {
    return doc.stated !== null ? doc.stated.editorOrder.animations : EDITOR_ORDERS.animations(doc.animations.map((a) => a.name));
  }

  /** `fileAnimationOrder`'s sibling: the skins, each with its slot keys, in the order the Spine file lists them — stated by a `/3` document, derived for a `/2` or `/1` one. */
  function fileSkinOrder(doc: OrderedDocument): ModelEditorOrder['skins'] {
    return doc.stated !== null ? doc.stated.editorOrder.skins : editorSkinsOver(doc.skins);
  }

  return {
    EDITOR_ORDERS, sliderAnimationTheEditorRepoints,
    editorAnimationOrder, editorNamesInOrder, editorSkinOrder, editorSlotKeyOrder,
    editorOrderOver, fileAnimationOrder, fileSkinOrder,
  };
}
