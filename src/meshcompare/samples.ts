import { artOf } from '../mesh.ts';
import { hypot2 } from '../numeric.ts';
import { uvCarriersWith, type Carrier, type CarrierPlant } from '../meshcarriers.ts';
import type { AttachmentRef } from '../meshquality.ts';
import type { CompareAttachment, ComparePlant } from './contract.ts';
import type { Build, MeshOf } from './build.ts';
import { nameOf } from './input.ts';

/** The predicate epsilon of `segmentsMeet` and `prunePolygon` (`src/mesh.ts`), for a region's closed boundary. */
const ON_BOUNDARY = 1e-9;

export interface Sample {
  uv: [number, number];
  /** Part-local drawing px, y down — where a region's polygon is read. */
  px: [number, number];
  /** An art pixel of the mask grid, or a reference hull vertex. */
  pixel: [number, number] | null;
  vertex: number | null;
}

export function sampleDomain(a: CompareAttachment, m: MeshOf): { samples: Sample[]; art: number } {
  const { mask, frame } = a.art;
  const bits = artOf(mask, a.finalThreshold);
  const out: Sample[] = [];
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) {
      if (!bits[y * mask.width + x]) continue;
      const uv: [number, number] = [(x + 0.5) / mask.width, (y + 0.5) / mask.height];
      out.push({ uv, px: [uv[0] * frame.width, uv[1] * frame.height], pixel: [x, y], vertex: null });
    }
  }
  const art = out.length;
  for (let v = 0; v < m.hull; v++) {
    const uv: [number, number] = [m.uvs[v * 2], m.uvs[v * 2 + 1]];
    out.push({ uv, px: [uv[0] * frame.width, uv[1] * frame.height], pixel: null, vertex: v });
  }
  return { samples: out, art };
}

export function carriersOf(build: Build, role: 'reference' | 'candidate', refs: readonly AttachmentRef[], order: readonly number[],
  samplesOf: readonly { samples: Sample[] }[], plant: ComparePlant | null): Array<Array<Carrier | null>> {
  const carrierPlant: CarrierPlant | null = plant === 'slack-support-unread' || plant === 'narrowest-slack' || plant === 'any-shared-vertex' ? plant : null;
  return order.map((i, k) => {
    const { uvs, triangles } = build.meshes[i];
    return uvCarriersWith(uvs, triangles, samplesOf[k].samples, `${role} "${build.id}", attachment ${nameOf(refs[i])}`, carrierPlant);
  });
}

/** The point a carrier puts the sample at over one pose's world vertices. */
export function carried(c: Carrier, world: readonly number[]): [number, number] {
  const [i0, i1, i2] = c.corners;
  const [l0, l1, l2] = c.bary;
  return [l0 * world[i0 * 2] + l1 * world[i1 * 2] + l2 * world[i2 * 2], l0 * world[i0 * 2 + 1] + l1 * world[i1 * 2 + 1] + l2 * world[i2 * 2 + 1]];
}

/** In or on a closed polygon: on an edge within `ON_BOUNDARY` px, else by an even-odd ray cast. */
export function inClosedPolygon(p: readonly [number, number], poly: ReadonlyArray<readonly [number, number]>): boolean {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = dx * dx + dy * dy;
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
    if (hypot2(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t) <= ON_BOUNDARY) return true;
  }
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
