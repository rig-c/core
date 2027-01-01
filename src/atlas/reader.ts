export type { AtlasPage, AtlasRegion, ParsedAtlas } from './reader/types.ts';
export { pageFootprint, atlasRegionLookup } from './reader/regions.ts';
export { readEntry } from './reader/entries.ts';
export { parseAtlasText } from './reader/parse.ts';
export { rewritePageNames, canonicalAtlasShape } from './reader/text.ts';
