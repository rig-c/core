/**
 * The atlas as a data structure: read one, pack one, write one.
 *
 * Until issue #4 rigc had exactly one atlas shape — one part, one page, region
 * covers the page — and one function that wrote it (`buildAtlasText` in
 * [`src/compile.ts`](compile.ts)). That is why the npm keyword `atlas` set an
 * expectation the tool did not meet: nine loose PNGs compiled to `pages=9
 * regions=9`, which is correct, valid, and not what anybody means by an atlas.
 *
 * This module holds the three pieces that were missing, and nothing else:
 *
 *   * `parseAtlasText` — the format read back in, so an atlas somebody else
 *     packed can be an INPUT (`build --atlas-in`);
 *   * `packAtlas` — loose part PNGs arranged onto shared pages (`build --pack`);
 *   * `writeAtlasText` — the one emitter for both shapes, so the unpacked
 *     default and a packed page are written by the same code.
 *
 * ## 🚨 Two invariants this file exists to keep
 *
 * **Packing is an OUTPUT arrangement, never an input contract.** Sizes are still
 * measured from the loose PNGs by `readPngInfo` before anything here runs, the
 * skeleton is compiled from those measurements, and `--pack` changes only where
 * the bytes sit on a page. A packed build's `skeleton.json` is byte-identical to
 * the unpacked one's — that is a property of this split, and the selftest
 * asserts it rather than trusting it.
 *
 * **A packed region is a lossless copy.** Nothing here resamples, scales, trims
 * or rotates: a region's pixels are written to the page unchanged, and the
 * selftest lifts every region back off its page and compares it byte for byte
 * against the loose PNG (`PK02`). See `extrudeCell` for the one thing that has to
 * be ADDED to the page for the render to agree as well, and `PACK_NO_ROTATE` for
 * the field this deliberately does not use.
 *
 * Under `shape: 'polygon'` (issue #1099) the copy is lossless where a region
 * can be SAMPLED: two rectangles may overlap where neither region draws, so a
 * mesh region's rectangle outside its hull may carry a neighbour's texels, and
 * the claim the selftest holds there is that every texel within a tap of what
 * a region draws is its own (`PK79`). See `packAtlas`, *`shape: 'polygon'`*.
 *
 * ⚠️ **The rendered pictures are equal to within one least significant bit, not
 * bit-for-bit, and the difference is arithmetic rather than texels.** Measured: 0
 * to 480 channel samples of 7 to 21 million on the three public fixtures, worst
 * difference **1**, against 22,000 to 60,000 samples and a worst difference of
 * **77** when the gutter is removed — and byte-identical on eleven of the
 * repository's thirteen rigs across 1,101 frames. The two that are not are the
 * two with meshes.
 *
 * 🔬 **Where that last bit is lost, measured (issue #266, follow-up 1).** This
 * paragraph used to say the cause was rigc's own sampling coordinate — `fl(regionX
 * + fl(s · width))` failing to be exact once `regionX > 0` — and that the repair
 * was to sample in region-local coordinates and add the integer page origin to the
 * tap indices. **Both halves are wrong, and the second is unreachable.** Poses of
 * the loose and the packed build of one skeleton, compared coordinate by
 * coordinate as `u · pageWidth − regionX` against the loose `u · pageWidth`:
 *
 *   * on every **region** attachment the difference is **exactly 0**. `regionX`,
 *     `regionWidth` and `pageWidth` are integers and the page is a power of two,
 *     so `u · pageWidth` recovers `regionX + localTexel` with nothing lost —
 *     which is why the eleven region-only rigs are already byte-identical, and
 *     why `PK18` can assert exactness rather than a bound. That holds for the
 *     default power-of-two page only: `pageEdges: 'free'` gives it up, and the
 *     region attachments of a free page sit at the mesh's bound of 1 (`PK72`,
 *     and `packAtlas`, *free*);
 *   * on a **mesh** it is **not** 0 — 88 of 88 coordinates on `gallery/squash`'s
 *     ball, worst 3.15e-5 texels — because `spine-core` stores mesh page UVs in a
 *     **`Float32Array`**. `MeshAttachment.updateRegion` computes `u +
 *     regionUVs[i] · width` and rounds the whole thing to float32, so the low bits
 *     of the scaled coordinate are gone **before rigc reads the array**. The
 *     counterfactual settles which term does it: the same region at page origin
 *     `x = 0` still lands 9.5e-7 texels off the loose value, so it is the `f32(u ·
 *     regionWidth / pageWidth)` scaling and not the origin addition.
 *
 * ⇒ **No change to [`src/render.ts`](render.ts) can recover it**, because it reads
 * `piece.uvs` and the information is not in there. The only routes are for rigc to
 * re-derive mesh page UVs from `MeshAttachment.regionUVs` in double precision —
 * a second opinion about the runtime's own trim and rotation mapping, which
 * `src/render.ts` refuses by name (see `artUvsOf`) — or one part per page, which
 * is the unpacked convention. And the first would be worse than the residual: the
 * renderer is the yardstick `check` measures a candidate against *because* it
 * draws what a runtime draws, and a runtime playing this atlas gets the float32
 * numbers. Making two rigc renders agree by disagreeing with the runtime is the
 * wrong trade. So the bound stays a bound, `PK18` attributes it, and the follow-up
 * is closed as measured rather than done.
 *
 * ## Why a second parser for a format `spine-core` already parses
 *
 * `src/compile.ts` must stay independent of the runtime — that is what keeps the
 * compiler and the gate from checking each other's assumptions — so the importer
 * cannot reach for `TextureAtlas`. The reader below therefore states, for every
 * field the format has, what the runtime reads it as — the page and region
 * fields of `dist/TextureAtlas.js` — including the readings that look like
 * mistakes and are not: the page name is trimmed and a region name is the RAW
 * line, a blank line closes a page block, an entry holds at most four values,
 * and `originalWidth/Height` fall back to `width/height` only when BOTH are
 * zero.
 *
 * A second opinion about a format is a liability, so it is measured rather than
 * asserted: `PKR01` parses every `.atlas` in the example corpus with both this
 * reader and `spine-core`'s `TextureAtlas` and compares every page's name, size
 * and `pma` and every region's eleven fields — 10 atlas files, 132 regions, 3
 * of them rotated, 0 fields apart when this was written (issue #1015). If they
 * ever disagree, that control goes red and this file is wrong.
 */
export {
  type AtlasRegion,
  type AtlasPage,
  type ParsedAtlas,
  pageFootprint,
  readEntry,
  parseAtlasText,
  atlasRegionLookup,
  rewritePageNames,
  canonicalAtlasShape,
} from './atlas/reader.ts';
export { type EmitRegion, type EmitPage, PACK_NO_ROTATE, writeAtlasText } from './atlas/writer.ts';
export {
  DEFAULT_PAGE_SIZE,
  DEFAULT_PADDING,
  PAGE_EDGES,
  type PageEdges,
  DEFAULT_PAGE_EDGES,
  FREE_EDGE_STEP,
  PACK_SHAPES,
  type PackShape,
  DEFAULT_PACK_SHAPE,
  FOOTPRINT_ANCHORS,
  type FootprintAnchors,
  DEFAULT_FOOTPRINT_ANCHORS,
  POLYGON_CANDIDATE_RULES,
  type PackCandidate,
  type PackFootprint,
  type PackInput,
  type PackOptions,
  type Placement,
  type PackedPage,
  type PackResult,
  type PassTally,
  emptyTally,
} from './atlas/packing.ts';
export { type FreePageSearch, type FreePageSearchOptions, freePageSearch } from './atlas/search.ts';
export { placeAtWidth } from './atlas/placement.ts';
export { type CellShape, FOOTPRINT_SLACK, FOOTPRINT_BAND_ROWS, footprintCell } from './atlas/cells.ts';
export { footprintPass } from './atlas/polygon.ts';
export { packFootprints } from './atlas/footprints.ts';
export { extractRegion } from './atlas/pixels.ts';
export { packAtlas } from './atlas/pack.ts';
export { type PageGridReading, pageGridReading, pageGridSaid, pageGridSentence } from './atlas/grid.ts';
