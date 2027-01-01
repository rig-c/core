import { depthDigest, sampleLevel } from '../../depth.ts';
import { CompileError } from '../../errors.ts';
import type { MeshVertexWeight } from '../../mesh.ts';
import type { RigSoftRegion } from '../../rig.ts';
import type { AttachmentContext } from '../attachment-context.ts';
import { sheetRatio, type SheetGrid } from './grid.ts';
import { readGreySheet } from './read-sheet.ts';

/**
 * Read a soft-region mask and turn it into mesh weights on a second bone.
 *
 * ⭐ The level IS the weight — black still, white carried — sampled at each
 * vertex with the same bilinear the depth map uses, so a painted falloff
 * reaches the mesh as a painted falloff. The remainder always stays on the slot
 * bone, so every vertex closes at 1 by construction rather than by A20 catching
 * it later.
 *
 * 🚨 This was a DEPTH THRESHOLD for one day and that was wrong: softness and
 * prominence are different properties, the most prominent thing on a face is
 * the nose, and a nose does not wobble. See `RigSoftRegion` for the whole of
 * that correction.
 */
export function softRegionWeights(
  spec: RigSoftRegion,
  points: ReadonlyArray<readonly [number, number]>,
  grid: SheetGrid,
  where: string,
  ctx: AttachmentContext,
): { weights: MeshVertexWeight[][]; levels: number[]; bone: string; mask: string; digest: string; carried: number; ramped: number } {
  const { bone } = spec;
  if (typeof bone !== 'string' || bone.length === 0) {
    throw new CompileError(`${where}: the "soft" block has no "bone"; it is the bone the soft region is carried by`, 'CE_COMPILE_SOFT_BONE_MISSING');
  }
  if (!ctx.bones.some((b) => b.name === bone)) {
    throw new CompileError(
      `${where}: "soft" names bone "${bone}", which this rig does not declare. rigc binds a region to a bone that ` +
        'already exists rather than creating one — a bone a physics constraint has to target is part of the ' +
        'skeleton, not a side effect of a mesh.', 'CE_COMPILE_SOFT_BONE_UNKNOWN',
    );
  }
  if (bone === ctx.anchorBone) {
    throw new CompileError(
      `${where}: "soft" names "${bone}", which is this slot's own bone. Carrying the region with the bone the rest ` +
        'of the mesh is already pinned to moves nothing — a soft region needs a bone that can move independently, ' +
        'which is what a physics constraint is put on.', 'CE_COMPILE_SOFT_BONE_IS_ANCHOR',
    );
  }
  const { map: sheet } = readGreySheet(spec.mask, 'soft', grid, where, ctx);
  // Read at the drawing's position on a `scale:` page, as the depth map is (issue #762).
  const [toSheetX, toSheetY] = sheetRatio(grid);
  let carried = 0;
  let ramped = 0;
  const levels: number[] = [];
  const weights = points.map(([x, y]) => {
    const w = sampleLevel(sheet, x * toSheetX, y * toSheetY) / 255;
    levels.push(w);
    if (w >= 1) carried++;
    else if (w > 0) ramped++;
    if (w <= 0) return [{ bone: 'anchor', weight: 1 }] as MeshVertexWeight[];
    if (w >= 1) return [{ bone: 'control', control: 0, weight: 1 }] as MeshVertexWeight[];
    return [
      { bone: 'anchor', weight: 1 - w },
      { bone: 'control', control: 0, weight: w },
    ] as MeshVertexWeight[];
  });
  if (carried === 0 && ramped === 0) {
    throw new CompileError(
      `${where}: the soft mask "${spec.mask}" carries no vertex of this mesh — every one of its ${points.length} ` +
        'vertices samples black. A region that moves nothing is a physics constraint with nothing on the end of it; ' +
        'check that the mask is painted where the mesh actually is, and that it is white where the art is soft.', 'CE_COMPILE_SOFT_MASK_INERT',
    );
  }
  return { weights, levels, bone, mask: spec.mask, digest: depthDigest(sheet), carried, ramped };
}
