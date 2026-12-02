import type { ModelTwin, SingleTwin } from './supplier-journal.ts';

/**
 * Why a blank line inside a page block has no model-side twin (issue #1025, cut
 * 4c-1): it is the atlas TEXT's line layout, A07's subject. A08 fires on it only
 * as a consequence — the runtime reads the region line after the blank as a
 * page declaring no size, so the region it named is gone — and the document's
 * `pages` section cannot state that reading: forged through the section's own
 * writer (`ATLAS_EDIT_TWIN`), `readModel` refuses the document for that page's
 * size of 0 (`pages[1] …: width is 0, not a positive finite number`, measured on
 * M08 and S107), a refusal that names the page and not the attachment A08 names.
 */
const BLANK_LINE_LAYOUT_ONLY: ModelTwin = {
  encodingOnly:
    "a blank line inside a page block is the atlas text's layout (A07's subject); the page the runtime reads after it declares no size, which the document's pages cannot state — the reader refuses that page's size of 0 by the page's name, not the attachment's",
};

/** A twin's way into a document: one animation's timelines on one slot, as the document lists them (`[{ name, keys }]`, in order). */
type DocTimeline = { name: string; keys: Array<Record<string, unknown>> };

function docSlotTimelines(doc: Record<string, unknown>, animation: string, slot: string): DocTimeline[] {
  const animations = doc.animations as Array<{ name: string; slots: Array<{ name: string; timelines: DocTimeline[] }> }>;
  const entry = animations.find((a) => a.name === animation)?.slots.find((x) => x.name === slot);
  if (entry === undefined) throw new Error(`the document keys no slot "${slot}" in animation "${animation}"`);
  return entry.timelines;
}

/** The keys of one timeline of `docSlotTimelines`, named. */
function docKeys(timelines: DocTimeline[], name: string): Array<Record<string, unknown>> {
  const found = timelines.find((t) => t.name === name);
  if (found === undefined) throw new Error(`the slot keys no "${name}" timeline in the document`);
  return found.keys;
}

/** A slot taken out of the document — its record and the editor order's slot lists — the twin of a Spine break that deletes it from the `slots` array (`O26`); a slot a skin fills cannot be dropped this way. */
function docDropSlot(doc: Record<string, unknown>, name: string): void {
  for (const skin of doc.skins as Array<{ attachments: Record<string, unknown> }>) {
    if (name in skin.attachments) throw new Error(`the document's skins fill slot "${name}", so dropping only its record is not the break`);
  }
  doc.slots = (doc.slots as Array<{ name: string }>).filter((s) => s.name !== name);
  const order = doc.editorOrder as { skins: Array<{ slots: string[] }> } | undefined;
  for (const skin of order?.skins ?? []) skin.slots = skin.slots.filter((s) => s !== name);
}

/**
 * A twin that edits the keys of one slot timeline of one animation, as the
 * document lists them (issue #1025, cut 4c-3) — the same keys the break edits
 * in the Spine file, in the document's spelling, which for a slot timeline is
 * the file's (`light`, `dark`, `color`, `value`, `time`).
 */
function docSlotKeysTwin(animation: string, slot: string, timeline: string, edit: (keys: Array<Record<string, unknown>>) => void): ModelTwin {
  return { forge: (doc) => edit(docKeys(docSlotTimelines(doc, animation, slot), timeline)) };
}

/**
 * Why a break of A09's roster has no model-side twin (issue #1054). The rows
 * that take the Spine file's `animations` out (`M97`, `M97b`, `M97c`) fire A09's
 * "the spec declares X but the skeleton has none", and `S03`'s stray animation
 * its "the skeleton has X with no spec entry": both clauses compare two
 * rosters — the motion spec's declared animations, which `validate()` is
 * handed, and the ones the Spine file holds. Until #1054 the model side was
 * handed the spec's roster too and its twin took the document's animations out
 * beside it. Now the model side reads the declared durations off the document
 * itself, where each animation is stated once with its declared duration on
 * it, so a document cannot state an animation declared and absent, or present
 * and undeclared — forged either way, the declared roster moves with the held
 * one, measured: the twin read SKIP and PASS where spine-core read FAIL. A10's
 * half of the `M97` rows keeps its twin (`SETUP_FROM_THE_BREAK`).
 */
const ANIMATION_ROSTER_ONLY: SingleTwin = {
  encodingOnly:
    "A09's roster clauses compare the motion spec's declared animations with the ones the Spine file holds; the document states each animation once, with its declared duration on it, and the model side reads both off it (issue #1054), so a declared animation the file lacks, or one the file holds and nobody declared, is a disagreement between the spec and the file that no document can state",
};

export { ANIMATION_ROSTER_ONLY, BLANK_LINE_LAYOUT_ONLY, docDropSlot, docKeys, docSlotKeysTwin, docSlotTimelines };
export type { DocTimeline };

/** One animation's constraint timelines, as the document groups them (`ik`, `transform`, `path`, `physics`, `slider`). */
function docAnimationConstraints(doc: Record<string, unknown>, animation: string): Record<string, unknown[]> {
  const found = (doc.animations as Array<{ name: string; constraints: Record<string, unknown[]> }>).find((a) => a.name === animation);
  if (found === undefined) throw new Error(`the document has no animation "${animation}"`);
  return found.constraints;
}

export { docAnimationConstraints };
