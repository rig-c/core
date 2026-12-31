/**
 * Splitting an authored mesh into its pieces (issue #1414, item 2).
 *
 * One mesh is one outline: `hull` is read off the triangles, and a triangle list
 * whose outline is not one closed loop is refused at compile (`traceOutline`). So
 * an author who deletes the triangles that bridged two islands — two legs joined
 * by transparent cells, say — is left with a mesh no build accepts, and the only
 * way forward is one mesh per island: its UVs, its weights, its triangles and
 * every deform key that moved it, renumbered. This module writes that proposal
 * from the two spec files, and nothing else.
 *
 * ⭐ **A piece is a set of triangles connected through shared vertices**, and
 * nothing else decides it: no distance, no art, no threshold. Two triangles that
 * touch at one vertex are one piece (and that piece is then refused for its pinch
 * by the outline rule, exactly as the compiler would refuse it); two that share
 * nothing are two. A vertex no triangle names draws nothing in either rig, so it
 * belongs to no piece and is dropped, by name.
 *
 * 🔒 **Nothing in the proposal is a value the spec did not state.** Every piece's
 * vertices carry the original's `uvs` and `weights` (or `vertices`) entries
 * unchanged; its triangles are the original's, renumbered; its deform runs are the
 * original's numbers at their new indices, with a `0` wherever the new array has
 * a slot the original run did not cover — which is what the original array held
 * there, because the parser fills everything outside a run with zero (AUTHORING
 * §4.11: a key is a sparse edit, and both encodings are offsets from setup). So a
 * piece poses exactly as its vertices did inside the original mesh; the selftest
 * holds that at tolerance 0, frame by frame, on both posers.
 *
 * Where the pieces go, and why there:
 *
 *   - **The first piece stays in the original slot, under the original
 *     placeholder.** Everything that names the slot — its setup attachment, its
 *     colour and attachment timelines, a clip's range, a stage box — keeps
 *     meaning what it meant, so the proposal edits the fewest lines it can.
 *   - **Piece k (k ≥ 2) gets a new slot `<slot>_<k>`** (`pieceSlotName`), on the
 *     same bone with the same colour, dark colour and blend, placed directly after
 *     the original in the slot list — which is the draw order — and filled under
 *     the SAME placeholder, so the attachment's `name`, `path` and `image` resolve
 *     exactly as before. A derived name that is already a slot is refused by name;
 *     the compiler would refuse the duplicate, and a different spelling would be a
 *     name this module made up.
 *   - **Pieces are numbered by their first triangle in the list**, which is the
 *     order the original drew them in: Spine draws a mesh's triangles in list
 *     order, so piece 1 is under piece 2 wherever they overlap. When the pieces'
 *     triangles interleave in the list that is not the whole truth, and the
 *     proposal says so rather than staying silent about it.
 *
 * A piece's vertices keep their original relative order when that order already
 * lists the piece's outline first and in order; otherwise they are renumbered the
 * way the hull refusal asks — the outline walk first, then the interior in
 * original order — so every piece builds without a second hand edit.
 *
 * ⛔ What the proposal refuses rather than guesses, each by name: a generated
 * mesh (its generator builds one outline by construction), a `sequence`, a raw
 * `boneIndexing` run, a deform key stated as a `transform` model (it is evaluated
 * over the attachment's whole geometry, and splitting changes the geometry it
 * reads), the slot filled in another skin, a linked mesh borrowing this one, a
 * clip whose range ends at this slot, a draw-order key or a slot-property group
 * track naming the slot, and a sequence timeline on the attachment. Each would
 * need a decision the spec does not state.
 *
 * Pure: no clock, no randomness, no file system. The CLI (`rigc split`) reads and
 * writes the files; this module maps one pair of parsed specs to another.
 */
export {
  SplitError, SPLIT_SPEC, pieceSlotName, shellWord,
  type SplitRequest, type SplitPlant, type SplitPieceRecord, type SplitRecord, type SplitResult,
} from './meshsplit/contract.ts';
export { meshPieces, type MeshPieces } from './meshsplit/topology.ts';
export { splitMesh } from './meshsplit/split.ts';
