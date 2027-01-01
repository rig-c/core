/**
 * What the deform survey reads of a skeleton's STRUCTURE — as opposed to what
 * it reads off a posed one — behind one interface, and the model document's
 * implementation of it (issue #1019, step 4b of issue #380).
 *
 * ## Why there are two readers
 *
 * The survey (`src/deformmeasure.ts`) poses a skeleton and measures what each
 * deform key does to it, and its posing has run through rigc's own core since
 * issue #969. Everything else it read was still spine-core's: the animations
 * and their deform timelines, each key's time and expanded vertex array, the
 * runtime's curve storage, which slot a timeline names and which other slots it
 * reaches, which skin holds the mesh, and each slider's settings — so `explain`
 * on a rigc build parsed the pair through the runtime to learn what the model
 * document it carries already states. This module states those reads once
 * (`SurveyStructure`), and gives the model document's reading of them
 * (`modelStructure`). The runtime's reading stays in `src/deformmeasure.ts`,
 * which links spine-core; the survey's body is written once, against the
 * interface, and the survey's record names which pair it ran through.
 *
 * ## What the model states, and what is derived from it — each rule measured
 *
 * Every read below was compared with spine-core's, value for value at
 * tolerance 0 (`tools/survey_hashes.ts structure` over the nineteen recipes
 * `tools/emit_hashes.ts` generates; the deform-core suite's `DM12` over the
 * gallery's builds and 80 hand-written rigs — sliders, second skins and linked
 * meshes in slots of their own among them). Where the model holds the
 * runtime's value as it is, the reader passes it on; where it holds the value
 * the runtime COMPUTED from, the computation is one rigc already runs — the
 * core's, measured against the runtime for posing, or the emitter's own order —
 * and not a second copy. Each derivation, with how often the stated value alone
 * would have been the runtime's on the nineteen:
 *
 * - **A key's time** is the float32 of the stated time (`CoreDeformKey.time`,
 *   which the core's reader stores) — the runtime's `frames` are a
 *   `Float32Array`. The stated double was the runtime's on 43 of 88 keys.
 * - **A key's vertex array** is what the runtime holds for the key, not the
 *   run the document states: positions unweighted (each the float32 sum of the
 *   setup coordinate and the offset), offsets weighted (each float32), the run
 *   placed at its `offset` into the attachment's whole array and zeros (setup
 *   positions, unweighted) around it — `heldArray` in `./core/deform.ts`. The
 *   stated run was the runtime's array on 0 of 88.
 * - **A Bézier segment's polyline** is the nine points the runtime samples into
 *   its curve storage: the cubic through the key's four handles, from the key's
 *   stated time at fraction 0 to the next key's at a far end of `0.99999999` —
 *   `bezierPolyline` with `DEFORM_CURVE_END`, the core's deform curve. The four
 *   handles are, of course, never the eighteen numbers (0 of 23).
 * - **The animations' order** is the Spine file's, which is not the model's:
 *   the emitter keys `animations` in the editor's order over the model's names
 *   (`editorAnimationOrder` in `src/compile.ts`, the one call `emitAnimations`
 *   is handed), and the survey iterates the file's order. The model's own order
 *   was the file's on 14 of 19 rows. Since issue #1026 a `rigc-compiled/3`
 *   document states that order (`editorOrder.animations`, computed by the
 *   same function at compile time) and the survey reads it; a `/2` or `/1`
 *   document's is derived by that function (`fileAnimationOrder`), which
 *   since issue #1034 returns the file's order — integer-like names first, as
 *   an object keys them, where the comparator alone put `-a` before `5`.
 * - **An animation's deform timelines** are in the order the file keys them:
 *   the model's, with each of the three levels (skin, slot, attachment) put
 *   through `keyedOrder` (`attachmentTimelinesInFileOrder`, issue #1034) —
 *   the model's own order on every name that is not integer-like. The sliders
 *   the file keeps from the model.
 * - **The skins** are in the file's order (`fileSkinOrder`, issue #1034): the
 *   order a `/3` document states, else the emitter's `editorSkinOrder`. This
 *   said, until #1034, that the file keeps a skin's order from the model; the
 *   emitter sorts the skins (`default` first, the rest by the editor's
 *   comparator), and a probe declaring `default, 5, 10, -a, 2b, 01` read
 *   `default, -a, 01, 2b, 5, 10` off spine-core and the declared order off the
 *   model — no row had carried a set the comparator moves.
 * - **A slider's duration** is the runtime's (`CoreAnimationTimelines.duration`:
 *   the last key time of every timeline, float32), not the document's declared
 *   one, which was the runtime's on 1 of 2.
 * - **The slots a deform reaches besides its own** (`timelineSlots`) are the
 *   slots of every linked mesh whose source is the deformed record and which
 *   plays its timelines (`timelines: true`) — the rule `./core/deform.ts`'s
 *   *Which slot a deform timeline moves* measured. The survey reads them as a
 *   set: whether any of them draws the mesh, and their slot timelines' key
 *   times. No corpus row has one; `DM12`'s linked rigs do, on 20 of 20.
 *
 * ⛔ Nothing here defaults a value the document does not state: a record the
 * timeline names that the document does not hold, or an order the editor's
 * comparator cannot settle, is a `CoreInputError` naming it — and the survey's
 * seam then falls back to spine-core naming why, as the posing does.
 *
 * ## Purity
 *
 * Nothing from the Spine runtime package: what the runtime reader needs to
 * carry beside these handles (the parsed objects themselves) is kept by that
 * reader, in `src/deformmeasure.ts`.
 */
export type {
  SurveyAnimation,
  SurveyCurve,
  SurveyDeformTimeline,
  SurveyMesh,
  SurveyRecord,
  SurveySkin,
  SurveySlider,
  SurveyStructure,
} from './deformstructure/types.ts';
export { modelStructure } from './deformstructure/model.ts';
