/**
 * The draw's last input the core lacked (issue #967, step 3c of issue #380):
 * each drawn attachment's atlas PAGE and its PAGE UVs — the oracle's `uvs`
 * block, what `src/render.ts`'s `pieceOf` reads off `sequence.regions[index]`
 * and `sequence.getUVs(index)` — and `MeshAttachment.computeUVs`'s job, the
 * mapping texture substitution calls, as pure functions.
 *
 * The page layout is not a model record (`ModelAtlasRect`'s 🔸 in
 * `src/model.ts`: the page, `x`, `y` and `rotate` are the packer's
 * arrangement, not the drawing). It reaches these rules as a lookup
 * (`UvLookup`), so nothing here links the runtime or opens a file: since
 * issue #1016 from the document's own `pages` section, which `build` spells
 * from the atlas it writes (`documentPageLookup`); for a
 * `rigc-compiled/1` document, which has none, from the atlas beside it, read
 * by rigc's own reader (`parseAtlasText` and `atlasRegionLookup` in
 * `src/atlas.ts`).
 */

export { computeUvs, documentPageLookup, meshPageUvs, regionPageUvs } from './uvs/page.ts';
export type { UvLookup, UvPage, UvReading, UvRegion } from './uvs/page.ts';
export { frameRegionName, readUvSequences } from './uvs/sequences.ts';
export type { UvSequence, UvSequences } from './uvs/sequences.ts';
export { drawnRegions, poseUvs } from './uvs/draw.ts';
export type { CoreUvRow, DrawnRegion, UvSource } from './uvs/draw.ts';
export { shownAtSample, shownAtSetup, steppedUvsWhy } from './uvs/shown.ts';
