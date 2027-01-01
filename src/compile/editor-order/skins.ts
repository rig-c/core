import { DEFAULT_SKIN, NAME_FOLDER } from './keys.ts';
import type { EditorNameOrder, EditorNamesInOrder } from './certificate.ts';

export function createSkinOrders(editorNameOrder: EditorNameOrder, editorNamesInOrder: EditorNamesInOrder) {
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
    names.sort((a, b) => editorNameOrder(a, b) as number);
    return Object.fromEntries(names.map((name) => [name, attachments[name]] as const));
  }

  return { editorSkinOrder, editorSlotKeyOrder };
}
