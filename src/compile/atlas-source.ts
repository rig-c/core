/**
 * Where a part's pixels come from: a loose PNG or a region of a packed atlas.
 * The output layout and the readers of part pixels share this entry point.
 */
export { buildAtlasText, relativeImagesPath, skeletonImagesPath } from './atlas-source/layout.ts';
export { readAtlasIn } from './atlas-source/read-pack.ts';
export { resolveFromAtlas } from './atlas-source/resolve-region.ts';
export { fromLoosePng, partPlate, plateAlpha } from './atlas-source/part-pixels.ts';
