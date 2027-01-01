import { CompileError } from '../../errors.ts';
import { keyedOrder } from './keys.ts';
import type { EditorNamesInOrder } from './certificate.ts';

/** Where a slider's animation stands in the file and after the editor's re-sort, when the two differ (`sliderAnimationTheEditorRepoints`). */
export interface RepointedSlider {
  /** The animation's index in the order the file keys (`editorAnimationOrder`). */
  fileIndex: number;
  /** Its index in the comparator's order, which the editor re-sorts the object into. */
  editorIndex: number;
  /** The animation the editor puts at `fileIndex` — the one the slider comes back naming. */
  becomes: string;
  /** The array-index names the file lists ahead of the comparator's order. */
  indexNames: string[];
}

export function createAnimationOrders(editorNamesInOrder: EditorNamesInOrder) {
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
   * comparator's list (`fileAnimationOrder`). The comparator's own list is
   * `editorNamesInOrder(names, 'animations')`. Skins are an array and keep the
   * comparator's order (`editorSkinOrder`), and a skin's slot keys come back as
   * an object's keys (`editorSlotKeyOrder`), which are the file's already.
   */
  function editorAnimationOrder(names: readonly string[]): string[] {
    return keyedOrder(editorNamesInOrder(names, 'animations'));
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

  return { editorAnimationOrder, sliderAnimationTheEditorRepoints };
}
