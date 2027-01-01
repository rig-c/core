import type { ModelEditorOrder } from '../../model/records/metadata.ts';

/** A skin as far as its order reads it: its name and its table, keyed by slot. */
export interface OrderedSkin {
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

interface EditorOrders {
  readonly skins: <T extends { name: string }>(skins: readonly T[]) => T[];
  readonly slotKeys: <T>(attachments: Record<string, T>) => Record<string, T>;
  readonly animations: (names: readonly string[]) => string[];
}

export function createDocumentOrders(EDITOR_ORDERS: EditorOrders) {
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

  return { editorOrderOver, fileAnimationOrder, fileSkinOrder };
}
