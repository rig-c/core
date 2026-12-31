import type { ModelAtlasRect } from '../../model.ts';
import { CoreInputError } from '../index/schema.ts';
import { RUNTIME_PI, type CoreWorld } from '../world.ts';
import type { CoreRegionGeometry } from './geometry.ts';

const RAD = RUNTIME_PI / 180;

/** What computes a region's corners in the slot bone's world: `regionCorners` unless a caller passes another. */
export type RegionPoser = (region: CoreRegionGeometry & { atlas: ModelAtlasRect }, bone: CoreWorld) => number[];

/** A region's four corners in world units — `../vertices.ts`'s rule. */
export function regionCorners(region: CoreRegionGeometry & { atlas: ModelAtlasRect }, bone: CoreWorld): number[] {
  return cornersOf(region, bone);
}

export function cornersOf(region: CoreRegionGeometry & { atlas: ModelAtlasRect }, bone: CoreWorld, shown?: { slot: string; name: string }): number[] {
  const { width: W, height: H } = region;
  const sx = region.scaleX ?? 1;
  const sy = region.scaleY ?? 1;
  const r = region.atlas;
  if (r.originalWidth === 0 || r.originalHeight === 0) {
    const where = shown === undefined ? 'region' : `slot "${shown.slot}" region "${shown.name}"`;
    const field = r.originalWidth === 0 ? 'originalWidth' : 'originalHeight';
    throw new CoreInputError(`${where}: atlas.${field} is 0, expected a nonzero source dimension`);
  }
  const kx = (W / r.originalWidth) * sx;
  const ky = (H / r.originalHeight) * sy;
  const x1 = (-W / 2) * sx + r.offsetX * kx;
  const y1 = (-H / 2) * sy + r.offsetY * ky;
  const x2 = x1 + r.width * kx;
  const y2 = y1 + r.height * ky;
  const angle = (region.rotation ?? 0) * RAD;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const x = region.x ?? 0;
  const y = region.y ?? 0;
  const out: number[] = [];
  for (const [px, py] of [[x1, y1], [x1, y2], [x2, y2], [x2, y1]]) {
    // The operation order is measured to the bit (issue #966): the placement is added to the cosine term before the sine term is taken off — `px·cos − py·sin + x` reads 1 ulp off on 748 attachment-samples of six corpus rows.
    const lx = px * cos + x - py * sin;
    const ly = py * cos + y + px * sin;
    out.push(bone.a * lx + bone.b * ly + bone.worldX, bone.c * lx + bone.d * ly + bone.worldY);
  }
  return out;
}
