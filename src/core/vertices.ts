/**
 * The core's third construct: every drawn attachment's world vertices at the
 * setup pose (issue #931, step 2c of issue #380) — the oracle's
 * `setup.attachments` block, a region's four corners and a mesh's vertices,
 * and its `setup.clips` block, a clipping polygon and the slot its clip ends
 * at. It is the first construct where the core's arithmetic meets geometry the
 * compiler measured, so exact equivalence here is also a check on the model.
 *
 * ## How every rule below was fixed
 *
 * By posing hand-written skeletons through `tools/pose_oracle.ts dump`
 * (spine-core 4.3.13, `--skin all`, `--physics none`) and comparing a formula
 * over the core's own world transforms (`./world.ts`) with the rows the dump
 * printed, at tolerance 0 on the oracle's six-decimal grid. The runtime's
 * source was not read. The bone rows read exact in every probe, so every
 * residual below belongs to the attachment rule. The core suite's `CO17`
 * holds a hand-written skeleton of every case against the core at tolerance 0.
 *
 * ## A region's four corners
 *
 * Let `W, H` be the record's `width, height`, `sx, sy` its `scaleX, scaleY`
 * (1 unstated), and `ox, oy, w, h, ow, oh` its atlas rectangle's `offsetX,
 * offsetY, width, height, originalWidth, originalHeight` (`ModelAtlasRect`,
 * issue #935). With `kx = W/ow·sx` and `ky = H/oh·sy`:
 *
 *   x1 = −W/2·sx + ox·kx,   y1 = −H/2·sy + oy·ky,   x2 = x1 + w·kx,   y2 = y1 + h·ky
 *
 * and the corners, in this order, are `(x1,y1) (x1,y2) (x2,y2) (x2,y1)` —
 * bottom-left, upper-left, upper-right, bottom-right, as the oracle's header
 * words them. Each is turned by the record's `rotation` (degrees, pi written
 * as `./world.ts`'s `RUNTIME_PI`), moved by its `x, y` (0 unstated), and
 * carried through the slot bone's world matrix: `a·x + b·y + worldX`,
 * `c·x + d·y + worldY`. Every record field is read as the double the document
 * spells.
 *
 * Measured on 6000 hand-written regions — 70% of them trimmed, atlas `rotate`
 * 0, 90, 180 or 270, placement in ±50, rotation in ±180 and scale in ±2 —
 * each on one of ten bones rotated, scaled, sheared and reflecting, posed
 * four times: field values float32-exact and spelled with five non-float32
 * decimals, each on a page of `scale:` 1 and 0.37 (1500 each):
 *
 * | reading | exact |
 * | --- | ---: |
 * | the rule above, fields as doubles | 6000 of 6000 |
 * | the trim ignored (`w, h` for `ow, oh`, offsets 0) | 1796 of 6000, worst 335.43 units |
 * | the fields read through `Math.fround`, on the non-float32 spellings | 13 of 3000, worst 41 millionths |
 * | the atlas `bounds` taken as transposed at 90 and 270 | 3007 of 6000, worst 1634.26 units |
 *
 * So the page's `scale:` and the atlas's `rotate` do not enter the corners;
 * the rectangle's `width` and `height` are in the drawing's orientation, as
 * `AtlasRegion` in `src/atlas.ts` states.
 *
 * - **A region with a `sequence` draws its setup frame's rectangle.** Four
 *   probes of one three-frame sequence whose frames differ in their trims:
 *   `setup` unstated and `setup: 0` matched frame 0's corners, `setup: 1`
 *   frame 1's and `setup: 2` frame 2's, and no other frame's. The frame is
 *   the model's `sequence.atlas[setup ?? 0]`.
 * - ⛔ **A region whose rectangle is `null` leaves the whole block out, by
 *   name.** `null` is the model's statement that the build had no source for
 *   that region (`ModelRegionAttachment.atlas`); posing it at a trim of 0
 *   would be inventing the four numbers the corners read — the build pair of
 *   issue #931 posed one such document 11.925 world units apart. A block
 *   with one row missing would read as a roster difference, not an absence,
 *   so the block is absent and every such slot is named.
 *
 * ## A mesh's vertices, and a clipping polygon's
 *
 * - Unweighted: each local `x, y` through the slot bone's world matrix plus
 *   its origin.
 * - Weighted: per vertex, the sum over its bindings in order of
 *   `(x·a + y·b + worldX)·weight` and `(x·c + y·d + worldY)·weight`, each
 *   binding's bone looked up BY NAME (`ModelBinding`) — its world, not the
 *   slot bone's.
 * - ⚠️ **Every vertex coordinate, bind coordinate and weight is read through
 *   `Math.fround` first**: the runtime stores a vertex attachment's array as
 *   float32, while it reads a bone's and a region's numbers as the doubles
 *   the text spells (`src/model.ts`'s 🔸). Measured on 1200 meshes over the
 *   ten bones (60% weighted over one to four of them): float32-exact inputs
 *   600 of 600 either way; inputs with five non-float32 decimals 600 of 600
 *   through `Math.fround`, 0 of 600 as doubles (worst 11 millionths). On the
 *   corpus, `gallery/flex`'s weighted meshes and `gallery/squash`'s ball read
 *   1 to 3 millionths off as doubles and exact through `Math.fround`.
 * - A linked mesh is written by the oracle as kind `mesh` under its own name,
 *   and its vertices are its SOURCE mesh's (`skin`, `slot`, `source` in the
 *   model) through the linked mesh's own slot bone: a linked mesh on a
 *   rotated, reflected and sheared bone, sourced from a mesh in another slot
 *   of another skin, read exact.
 * - The atlas does not enter a mesh's vertices, and a mesh's `sequence`
 *   changes none of them.
 * - A clipping polygon follows the mesh rule, and its row's `end` is the
 *   model's `end` slot or `null`: 1200 polygons drawn as the meshes above,
 *   half of them ending at a slot, read exact and with the right end through
 *   `Math.fround` (600 of 600 on each spelling), and 0 of 600 as doubles on
 *   the non-float32 spelling (worst 11 millionths).
 *
 * ## Which slots, and in what order
 *
 * A slot is listed when what it shows at setup (`shownAttachment`, issue
 * #928) is a region, a mesh or a linked mesh (`setup.attachments`) or a
 * clipping polygon (`setup.clips`), whether or not its bone is active — an
 * inactive bone's world is all zeros, and the oracle's ill-conditioned rule
 * excludes it. Rows are in the model's slot order, which is the setup draw
 * order (`ModelSlot`): measured the same order as spine-core's on 19 of 19
 * recipes. A bounding box and a path attachment have no row: the oracle's
 * dump writes no vertices for either, so neither can be posed against it.
 *
 * ## At a sample, and under a deform or a sequence (issue #955)
 *
 * `poseGeometry` poses a sample's attachments the same way, through the
 * sample's bones and in its draw order. A slot a deform timeline moved
 * carries its deform array (`ShownGeometry.deform`): the vertices are the
 * array's (`deformedVertices` in `./deform.ts`) and their coordinates are read
 * AS THEY ARE, not through `Math.fround` again — a lerped deform is a double
 * the runtime does not round (`./deform.ts`'s header: the lerped positions
 * rounded to float32 missed 791 of 800 samples). A region a sequence
 * timeline stepped carries its frame (`ShownGeometry.frame`), and its corners
 * read that frame's rectangle (`CoreRegionGeometry.frames`).
 */
export { meshArraysOf, type CoreGeometry, type CoreMeshGeometry, type CoreRegionGeometry, type MeshArrays, type MeshArraysOf } from './vertices/geometry.ts';
export { poseGeometry, roundedRow, type CoreAttachmentRow, type CoreClipRow, type DrawWalk, type ShownGeometry, type SourceOf } from './vertices/pose.ts';
export { deformedWorldVertices, EXACT_COORDS, worldVertices, type DeformedVertexPoser, type VertexPoser } from './vertices/positions.ts';
export { readGeometry } from './vertices/read.ts';
export { regionCorners, type RegionPoser } from './vertices/region.ts';
export { compileWeightedVertices, compiledDeformedWorldVertices, compiledWeightedOf, compiledWorldVertices, type CompiledBinding, type CompiledWeightedVertices, type WeightedVertices } from './vertices/weighted.ts';
