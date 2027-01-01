import { regionKey, type PieceTexture } from '../render_shared.ts';

/**
 * One piece's UVs in the drawing's own space, for the region it resolved to.
 *
 * ## The two shapes, and why only one needs arithmetic
 *
 * A **mesh** already carries them. `MeshAttachment.regionUVs` are read by
 * `spine-core` as coordinates over the *untrimmed* drawing — that is what its own
 * `u -= region.offsetX / textureWidth` and `width = region.originalWidth /
 * textureWidth` mean — so a mesh's authored UVs are atlas-independent by
 * construction, and so is its geometry: `MeshAttachment.computeWorldVertices`
 * reads `vertices` and bones and never touches the region at all. A mesh
 * therefore has nothing an atlas swap could move except its texels.
 *
 * A **region** is the case issue #199 is about. Its quad is derived from the
 * region rectangle — `RegionAttachment.computeUVs` insets it by `offsetX/offsetY`
 * and sizes it by `region.width/height` over `originalWidth/originalHeight` — so
 * swapping the atlas re-seats the quad as well as the texels. Its four corners
 * span the sub-rectangle of the drawing its own atlas kept, in `spine-core`'s
 * corner order (left-bottom, left-top, right-top, right-bottom, read straight off
 * that function's `uvs` assignments).
 *
 * ⚠️ `undefined` for a region whose own atlas packs it **rotated**: the corner order
 * above is the unrotated one, and `RegionAttachment.computeUVs` assigns a
 * different one at 90°. rigc emits one unrotated part per page and never packs, so
 * no candidate this ships for reaches that branch; a refusal that names itself is
 * better than a fourth opinion about a mapping only three callers have.
 */
interface ArtRegion {
  name: string;
  index: number;
  degrees: number;
  originalWidth: number;
  originalHeight: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

export function artUvsOf(region: ArtRegion, meshUvs: ArrayLike<number> | undefined): PieceTexture | undefined {
  if (meshUvs !== undefined) return { region: regionKey(region), artUvs: Array.from(meshUvs) };
  if (region.degrees !== 0) return undefined;
  const ow = region.originalWidth;
  const oh = region.originalHeight;
  if (!(ow > 0) || !(oh > 0)) return undefined;
  const s0 = region.offsetX / ow;
  const s1 = (region.offsetX + region.width) / ow;
  // `offsetY` is the trim measured from the drawing's BOTTOM and art space runs
  // downwards, so the region's bottom edge is the larger of the two.
  const tBottom = 1 - region.offsetY / oh;
  const tTop = 1 - (region.offsetY + region.height) / oh;
  return { region: regionKey(region), artUvs: [s0, tBottom, s0, tTop, s1, tTop, s1, tBottom] };
}
