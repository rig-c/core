/**
 * The compiled model — what `compile` knows about a rig once every name is
 * resolved and every number is on the grid the runtime will read, held apart
 * from the shape any one output format gives it (issue #915, step 1b of #380).
 *
 * ## What it is
 *
 * The record a posing core of rigc's own would read: bones with their inherit
 * modes, slots, every attachment kind rigc builds, skins, constraints, events
 * and animations. It is the neutral side of the census in `docs/COMPILED_MODEL.md`:
 * a value belongs here when any backend posing this rig would need it, and a
 * spelling, a key order or an omission at a parser default belongs to the
 * emitter that writes one format. The Spine emitter (`src/emit_spine.ts`) is its
 * first consumer, and the one that owns every Spine 4.3 byte; the model owns
 * none.
 *
 * ⚠️ **The numbers are exactly the numbers the file holds**, and the emitter
 * copies them without touching one. Which decimal a number is spelled with is
 * model content and not formatting: it is the double spine-core's JSON reader
 * keeps, so it moves the pose (census §4, 19 of 19 builds).
 *
 * 🔸 **"On the float32 grid" holds for the values `f32` produced, not for
 * every number here** (issue #931's measurement, corrected by #935). A bone's
 * transform, a region's placement and size and a key's value are `f32`'d. A
 * generated weight, and the bind and vertex coordinates an ingested rig
 * states, are `r6` or the source's own decimals: on the nineteen recipes
 * `tools/emit_hashes.ts` generates, 503 of 516 bind coordinates of
 * `gallery/flex` and 767 of 792 of `spineboy-pro` are not float32 values. The
 * runtime reads a bone's and a region's numbers as the doubles the text
 * spells, and a vertex attachment's `vertices` (weights and bind coordinates
 * included) into a float32 array; so a reader reproducing the runtime's pose
 * reads vertex arrays and weights through `Math.fround` and every other number
 * as written. Read as doubles, the corpus's weighted meshes pose 1 to 3
 * millionths away from spine-core; read through `Math.fround`, exact.
 *
 * ## What it holds
 *
 * `bones` and `setupWorld` (issue #915, cut 1b); the four vertex-attachment
 * kinds — mesh, path, bounding box, clipping — as records whose weighted
 * vertices name their bone (issue #917, cut 1c); and the remaining structural
 * records (issue #919, cut 1d): `slots`, the region and linked-mesh
 * attachments, `skins` holding every attachment as a model record,
 * `constraints` and `events`; the skeleton's `referenceScale` (issue #958),
 * which wind and gravity act over; and `animations` (issue #921, cut 1e), each a
 * `CompiledAnimation` whose timelines hold the keys the timeline compilers
 * build; and every region's atlas rectangle (issue #935, `ModelAtlasRect`). Every other field is `CompileResult`'s own, carried by reference under
 * the same name (`CarriedFromCompileResult`) until its own cut gives it a
 * model-side form; the skeleton object, its text and the atlas text are emitted
 * artifacts and are not part of the model at all.
 *
 * ⭐ **A weighted vertex names its bone.** Spine's run binds a vertex to a bone by
 * its POSITION in the emitted bone array, and until cut 1c every vertex
 * attachment carried that run from the moment it was built, so five later
 * stages decoded the index back into a bone. The model keeps the binding by
 * name (`ModelBinding`); the Spine emitter turns names into positions once, at
 * emission, against `bones`' order (`emitVertices`). A bone inserted ahead of a
 * mesh then moves the emitted indexes and no binding.
 *
 * 🔸 **Every omission at a parser fallback the constructors made inline is the
 * emitter's now, and the model holds the value.** A slot's setup attachment is
 * `null` rather than absent; a manifest region carries its `x`, `y` and
 * `rotation` at 0; a physics constraint carries every component and parameter
 * the spec stated, at 0 and at the parser's default included; a linked mesh
 * carries the skin, slot and `timelines` flag it resolves through, its own
 * slot, `default` and `true` included. The Spine emitter leaves each of those
 * out where the constructor used to (`src/emit_spine.ts`).
 *
 * ⚠️ **One omission is still the builder's: `path`** on a region, a mesh and a
 * linked mesh. It is present exactly when `attachmentPath` in `compile.ts`
 * returns one — a stated `path` always, one derived from `image` only where the
 * basename differs from the name the attachment carries. That is the value
 * semantics cut 1c kept for a mesh, and it is not a rule the emitter could run
 * on the model: a STATED `path` equal to the name is written today, a DERIVED
 * one equal to it is not, and the record cannot tell the two apart. Holding
 * the region an attachment resolves through always, and moving that omission
 * to the emitter with a flag for which was stated, is a later decision.
 *
 * 🔸 **The atlas's two constants are not model content.** `filter: Linear,
 * Linear` and `pma: false` (`writeAtlasText` in `src/atlas.ts`) are a sampling
 * hint and an alpha convention the Spine backend chooses and no input states —
 * the census's two `open` rows (docs/COMPILED_MODEL.md §5), decided at cut 1d:
 * they are the atlas emitter's constants, and the model does not carry them.
 *
 * 📄 **It is written as a document** (issue #922, cut 1f): `modelDocument` below
 * spells it as `rigc-compiled/2` (`/1` until issue #1016 added `pages`), and
 * `build` writes that text into `--out` as `skeleton.model.json` beside the
 * Spine files, after the gate, like them.
 */

export { type ModelBone, type CarriedFromCompileResult, type ModelBinding, type ModelVertices, type ModelSequence, type ModelAtlasRect, type ModelRegionSequence, type ModelMeshAttachment, type ModelBoundingBoxAttachment, type ModelClippingAttachment, type ModelPathAttachment, type ModelVertexAttachment, type ModelRegionAttachment, type ModelLinkedMeshAttachment, type SkinTableEntry, type SkinTable, isModelVertexAttachment, type ModelSlot, type ModelSkin, type ModelConstraintKind, type ModelConstraint, type ModelEvent, type ModelKey, type ModelTimelines, type ModelAttachmentTimelines, type CompiledAnimation, type ModelStage, type ModelStageBox, type ModelEditorOrder, type CompiledModel } from './model/records.ts';
export { MODEL_DOCUMENT_SPEC, MODEL_DOCUMENT_FILE, MODEL_STAGE_FIELDS, MODEL_STAGE_BOX_FIELDS, modelDocument } from './model/document.ts';
export { type ModelPageRegion, type ModelPage, MODEL_PAGE_FIELDS, MODEL_PAGE_REGION_FIELDS, pagesOfAtlas, ATLAS_SCALE_LINE } from './model/atlas.ts';
export { spineFileSha256 } from './model/digest.ts';
