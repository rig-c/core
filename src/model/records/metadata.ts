/**
 * The stage the skeleton declares (issue #1026): its origin `x`, `y` and its
 * extent `width`, `height` — the rig spec's `skeleton.width`/`height` (or the
 * manifest's crop), and its `x`/`y` or 0 beside them (issue #578: four fields
 * or none). `null` where the rig declares no stage.
 *
 * ⭐ **Why the model holds it.** `render` and `check` say whether a candidate
 * declares a stage (issue #714), and `A14`/`A19` read its box; until this field
 * the header of `skeleton.json` was the only place the value was written, so a
 * reader of the document had to open the Spine file beside it.
 *
 * 🔁 **And since issue #907 this is the only place it is written.** The Spine
 * emitter used to copy it into the header's `x`, `y`, `width`, `height`,
 * which the format defines as the setup-pose bounding box; the header now
 * carries that box (`headerBoundsOf` in `src/compile.ts`), and every reader of
 * the stage — `A14`, `A19`, `explain` — reads it here.
 */
export interface ModelStage {
  x: number;
  y: number;
  width: number;
  height: number;
  /**
   * Where the stage also travels in the Spine files, when the rig asked for it
   * (`skeleton.stageBox`, issue #1168): the slot and the attachment name of the
   * bounding box `compile` wrote from these four numbers. Absent where the rig
   * did not ask, so no document written before the field existed moves a byte;
   * a `/3` reader that predates it refuses the field by name rather than
   * reading the document without it. `A50_STAGE_BOX_IS_THE_STAGE` reads it on
   * both suppliers.
   */
  box?: ModelStageBox;
}

/** The stage box a rig asked for (`ModelStage.box`): the slot it is in and its attachment name. */
export interface ModelStageBox {
  slot: string;
  attachment: string;
}

/**
 * The orders the Spine file lists two collections in, which are not the
 * model's (issue #1026): `skins` — each skin's name and its slot keys — and
 * `animations`, both in the EDITOR's order. `compile` computes it from the
 * model with the same three functions it hands the Spine emitter
 * (`editorSkinOrder`, `editorSlotKeyOrder`, `editorAnimationOrder` in
 * `src/compile.ts`), so the order stated here and the order `skeleton.json`
 * keys are one computation over one input.
 *
 * ⭐ **Why it is a statement of its own rather than the model's arrays
 * re-sorted.** The model's `skins`, a skin's table and `animations` are in the
 * spec's order on purpose (each field's own doc), and everything that reads
 * them reads that order: a draw-order offset, a binding and a constraint
 * count in the model's arrays; `A18` is held, by `MD04`, to see an animations
 * map inserted in another order; and the model-side suppliers of #1025 put the
 * spec's order through the emitter's rules themselves. Measured on the 19
 * recipes `tools/emit_hashes.ts` generates, writing the arrays in the editor's
 * order would have rewritten 18 of the 19 documents (a skin's slot keys on
 * 18, the animations on 5, where 6,308 leaves move to another index) and told
 * every one of those readers something else; stating the order beside them
 * moves no leaf (`docs/COMPILED_MODEL.md` §9 has both counts).
 *
 * A placeholder's position inside one slot is not here: the emitter keeps a
 * slot's own map as built, which is the model's order already.
 */
export interface ModelEditorOrder {
  /** Every skin, `default` first and the rest by the editor's comparator, each with its table's slot keys in the order the file keys them. */
  skins: Array<{ name: string; slots: string[] }>;
  /** Every animation's name, in the order the file keys `animations`. */
  animations: string[];
}
