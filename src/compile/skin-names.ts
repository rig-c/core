import { type SkinTableEntry } from '../model.ts';
import { type RigAttachment, type RigSkinParts } from '../rig.ts';
import { DEFAULT_SKIN } from './editor-order.ts';
import { CompileError } from '../errors.ts';

// ---------------------------------------------------------------------------
// attachment names, and the one placeholder shape the editor cannot hold
// ---------------------------------------------------------------------------

/**
 * An attachment as the builder made it, with the spec's own `name` put on it —
 * or unchanged, where the spec states none.
 *
 * ## rigc derives no name (issue #796)
 *
 * `readAttachment` reads `name = getValue(map, "name", placeholder)`
 * (`SkeletonJson.js:526`), so an entry that states no `name` is named by its
 * placeholder and one that states a name is named by it: the runtime's
 * `Attachment.name`, which a consumer reads off `slot.attachment.name`. That is
 * the whole of what the field does. Nothing in the format resolves by it — a
 * skin's table, a slot's setup `attachment`, an attachment or deform timeline and
 * a linked mesh's `source` are keyed by the placeholder (`:415-418`, `:433`,
 * `:1140`) — so the field is emitted exactly when the spec states it, verbatim,
 * and never composed.
 *
 * 🚨 **It used to be composed, and the composition was measured wrong on
 * production data.** Issue #541 (landed by #552) wrote `"<skin>/<placeholder>"`
 * for every placeholder more than one skin fills, on the reading that *"the
 * editor requires attachment names to be unique — because a linked mesh resolves
 * its parent by name"*. Both halves fail a measurement:
 *
 * - **A linked mesh resolves its source by skin, slot and KEY.** Measured through
 *   spine-core 4.3.13: two skins each fill placeholder `C` with a different mesh
 *   and no `name`, both load named `C`, and a link in the second skin with
 *   `source: "C", skin: <second>` binds the SECOND skin's mesh; the same link
 *   with `skin: <first>` binds the first. A link whose `source` spells its
 *   source's stated name rather than its key throws `Source mesh not found`.
 * - **The editor imports the uncomposed shape.** A production rig whose
 *   placeholders are each filled by two named skins, meshes and linked meshes
 *   among them, imported through Spine 4.3.26 with every composed name stripped
 *   — exit 0 and a project written (#796). It is the shape that editor exported
 *   in the first place.
 *
 * What #541 actually bisected was a rig whose DEFAULT skin filled the contested
 * placeholder beside the named ones (`default` + one named skin was its smallest
 * refusing variant), and that shape is refused here on its own measurement —
 * `refuseDefaultSkinContest` — which never depended on the composition.
 *
 * ⚠️ `path` is not touched. It stays the builder's — stated, or derived from
 * `image` against the name the attachment will carry (`attachmentPath`) — and
 * its default is the parser's, `path = getValue(map, "path", name)`
 * (`:529`, `:560`), so a stated name with no `path` resolves the region that
 * name spells.
 *
 * 🔸 `name` is written FIRST: the editor writes it ahead of `type` on every
 * named attachment of the production set #796 was measured on (all of them
 * meshes), and it is the key the parser reads first. No region, polygon or link
 * with a name was in that set, so for those types the position is the same
 * choice rather than a second measurement.
 */
export function withStatedName(att: SkinTableEntry, stated: RigAttachment): SkinTableEntry {
  const name = (stated as { name?: string }).name;
  return name === undefined ? att : { name, ...att };
}

/**
 * Refuse a placeholder that the **default** skin and a named skin both fill.
 *
 * 🚨 This is issue #567 and it is not a naming problem, which took two editor
 * round trips to establish because each of them looked like one.
 *
 * ## What the editor's model is, bracketed by two trips
 *
 * Both on Spine **4.3.26**, on a rig whose three skins fill one placeholder
 * `patch` from three PNGs of three sizes, with a second slot `block` that one
 * skin fills as the fixed point.
 *
 * **Trip 7 — the default skin's attachment given a name of its own**
 * (`"name": "default/patch"`, as issue #552 emitted it). The editor IMPORTS it,
 * and exports the default skin's entry re-keyed by that name:
 *
 *     built     "default": { "patch": { "patch":         { "name": "default/patch", … } } }
 *     exported  "default": { "patch": { "default/patch": {                          … } } }
 *
 * The editor's default skin holds no skin placeholders — an attachment there
 * hangs on the slot and is known by its name alone — so the name becomes the
 * key. The slot's setup `attachment: "patch"` then resolves in no default-skin
 * key and the default skin draws NOTHING: `check` read mean MAE 98.52 with
 * `drewSlots: 0` on the `patch` chain while `validate --profile spine` stayed
 * green, because the file is well-formed and only the editor's model says what
 * a key means.
 *
 * **Trip 8 — the default skin's attachment left as its placeholder** (no `name`,
 * the obvious repair). The editor REFUSES the import:
 *
 *     ERROR: Unable to import skeleton.
 *     Cause: [error] Error reading attachment: mike/patch (nSX)
 *     Cause: [error] Multiple attachments have the same name:
 *     patch
 *     patch
 *
 * The default skin's attachment `patch` hangs on the slot; the named skins'
 * placeholder `patch` is that slot's other child. **In one slot, a default-skin
 * attachment name and a named skin's placeholder name are the same namespace.**
 *
 * ⇒ The two trips close the case: name it and the setup attachment resolves
 * nowhere, do not name it and the import is refused. **The editor has no
 * representation for a placeholder the default skin and a named skin both
 * fill** — its own convention is shared art in the default skin, per-skin art in
 * placeholders, and a slot's one setup `attachment` string naming one or the
 * other. There is no third spelling to find, so this is a `CompileError` and not
 * a scheme, in the shape issue #543 used: refuse by name and say what to do.
 *
 * 🔒 **Why it outlived the composition it was written beside (#796).** Both
 * trips are about the default skin's entry, and neither needs a name to be
 * composed for anything to fail: trip 8 is the uncomposed spelling, and trip 7
 * is exactly what a spec stating a `name` on that entry would now emit. So the
 * refusal stands on its own two measurements, and a stated `name` does not lift
 * it. What it never covered — two or more NAMED skins filling one placeholder —
 * is the shape the editor exports itself, and it is emitted as stated.
 */
function refuseDefaultSkinContest(slotName: string, placeholder: string, skins: readonly string[]): never {
  const named = skins.filter((skin) => skin !== DEFAULT_SKIN);
  throw new CompileError(
    `slot "${slotName}": placeholder "${placeholder}" is filled by the "${DEFAULT_SKIN}" skin AND by ` +
      `${named.length === 1 ? 'skin' : 'skins'} ${named.map((skin) => `"${skin}"`).join(', ')}, and the Spine ` +
      'editor has no way to hold that. Measured on 4.3.26 in both spellings: give the default skin\'s attachment a ' +
      'name of its own and the editor re-keys it by that name on export, so the slot\'s setup attachment ' +
      `"${placeholder}" resolves in no default-skin key and the default skin draws nothing; leave it as the ` +
      'placeholder and the import is refused outright with ' +
      `"Multiple attachments have the same name: ${placeholder} ${placeholder}", because a default-skin attachment ` +
      "hangs on the slot beside the named skins' placeholder of that name. Move the default skin's entry for this " +
      `slot into a named skin — call it "base" — so every skin filling "${placeholder}" is a named one. Two or more ` +
      'named skins sharing a placeholder is the shape the editor exports itself, and it needs no `name` (#796).', 'CE_COMPILE_DEFAULT_SKIN_PLACEHOLDER_CONFLICT',
  );
}

/**
 * Walk every `(slot, placeholder)` pair more than one skin fills, and refuse the
 * one shape among them the editor has no representation for: a pair the
 * **default** skin is one of the fillers of (`refuseDefaultSkinContest`).
 *
 * Every other contested pair is legal as it stands and is emitted exactly as
 * the spec states it — the same placeholder key in each skin, each entry named
 * by its own `name` or by that key (issue #796). This function decides nothing
 * about names; until #796 it also composed and collision-checked
 * `<skin>/<placeholder>`, and both went with the composition.
 */
export function refuseDefaultSkinContests(skinNames: readonly string[], skinParts: Map<string, RigSkinParts>): void {
  /** slot -> placeholder -> the skins that fill it, in declaration order. */
  const fillers = new Map<string, Map<string, string[]>>();
  for (const skinName of skinNames) {
    for (const [slotName, placeholders] of Object.entries(skinParts.get(skinName)!.attachments)) {
      const perSlot = fillers.get(slotName) ?? new Map<string, string[]>();
      for (const placeholder of Object.keys(placeholders)) {
        perSlot.set(placeholder, [...(perSlot.get(placeholder) ?? []), skinName]);
      }
      fillers.set(slotName, perSlot);
    }
  }
  for (const [slotName, perSlot] of fillers) {
    for (const [placeholder, skins] of perSlot) {
      if (skins.length > 1 && skins.includes(DEFAULT_SKIN)) refuseDefaultSkinContest(slotName, placeholder, skins);
    }
  }
}
