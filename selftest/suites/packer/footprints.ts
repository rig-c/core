import { parseAtlasText, type PackInput } from '../../../src/atlas.ts';
import { Plate, readPlate } from '../../../tools/plate.ts';

// ---------------------------------------------------------------------------
// polygon packing — the footprints a pack keeps apart (issue #1099)
// ---------------------------------------------------------------------------
//
// ⭐ Read here from the two files a build writes, by a reader of its own and not
// by `packFootprints`: the packer and this check must not share the reading
// they are held to agree on. What a region's attachments draw is its hull loop
// — the mesh's first `hull` UVs over the region's own size — or, for any
// region a region attachment names, its whole rectangle.

/** A point in texels. */
export type Texel2 = [number, number];

const isRecordValue = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * What each region of a build draws, in the region's own texels (x right, y
 * down from the drawing's top-left): `'rect'`, or the hull loops of the meshes
 * that sample it. The region an attachment samples is its `path`, else its
 * `name`, else its key; a linked mesh draws its `source`'s hull over its own
 * region; a sequence samples `name + (start + frame)` padded to `digits`.
 */
function drawnLoops(skeletonText: string, sizeOf: (region: string) => { width: number; height: number } | undefined): Map<string, 'rect' | Texel2[][]> {
  const doc: unknown = JSON.parse(skeletonText);
  const skins = isRecordValue(doc) && Array.isArray(doc.skins) ? doc.skins.filter(isRecordValue) : [];
  const out = new Map<string, 'rect' | Texel2[][]>();
  const mark = (region: string, loop: number[] | null): void => {
    const held = out.get(region);
    if (held === 'rect') return;
    const size = sizeOf(region);
    if (loop === null || size === undefined) {
      out.set(region, 'rect');
      return;
    }
    const points: Texel2[] = [];
    for (let i = 0; i + 1 < loop.length; i += 2) points.push([loop[i] * size.width, loop[i + 1] * size.height]);
    if (held === undefined) out.set(region, [points]);
    else held.push(points);
  };
  for (const skin of skins) {
    if (!isRecordValue(skin.attachments)) continue;
    for (const [slot, table] of Object.entries(skin.attachments)) {
      if (!isRecordValue(table)) continue;
      for (const [key, att] of Object.entries(table)) {
        if (!isRecordValue(att)) continue;
        const type = att.type ?? 'region';
        if (type !== 'region' && type !== 'mesh' && type !== 'linkedmesh') continue;
        const base = typeof att.path === 'string' ? att.path : typeof att.name === 'string' ? att.name : key;
        const seq = att.sequence;
        const regions = isRecordValue(seq) && typeof seq.count === 'number'
          ? Array.from({ length: seq.count }, (_, f) => base + String((typeof seq.start === 'number' ? seq.start : 1) + f).padStart(typeof seq.digits === 'number' ? seq.digits : 0, '0'))
          : [base];
        let geometry: Record<string, unknown> | undefined;
        if (type === 'mesh') geometry = att;
        if (type === 'linkedmesh') {
          const host = skins.find((s) => s.name === (typeof att.skin === 'string' ? att.skin : 'default'));
          const hostTable = host !== undefined && isRecordValue(host.attachments) ? host.attachments[typeof att.slot === 'string' ? att.slot : slot] : undefined;
          const source = isRecordValue(hostTable) ? hostTable[typeof att.source === 'string' ? att.source : String(att.parent)] : undefined;
          geometry = isRecordValue(source) ? source : undefined;
        }
        const uvs = geometry?.uvs;
        const hull = geometry?.hull;
        const loop = Array.isArray(uvs) && typeof hull === 'number' ? uvs.slice(0, 2 * hull).map(Number) : null;
        for (const region of regions) mark(region, loop);
      }
    }
  }
  return out;
}

const cross2 = (o: Texel2, a: Texel2, b: Texel2): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const between = (a: number, x: number, b: number): boolean => Math.min(a, b) <= x && x <= Math.max(a, b);

/** Whether two closed segments share a point. */
function segmentsMeet(p1: Texel2, p2: Texel2, p3: Texel2, p4: Texel2): boolean {
  const d1 = cross2(p3, p4, p1);
  const d2 = cross2(p3, p4, p2);
  const d3 = cross2(p1, p2, p3);
  const d4 = cross2(p1, p2, p4);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const on = (a: Texel2, q: Texel2, b: Texel2): boolean => between(a[0], q[0], b[0]) && between(a[1], q[1], b[1]);
  return (d1 === 0 && on(p3, p1, p4)) || (d2 === 0 && on(p3, p2, p4)) || (d3 === 0 && on(p1, p3, p2)) || (d4 === 0 && on(p1, p4, p2));
}

function pointSegmentDistance(p: Texel2, a: Texel2, b: Texel2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Even-odd: whether `p` is inside the closed loop's interior. */
function insideLoop(p: Texel2, loop: readonly Texel2[]): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i];
    const [xj, yj] = loop[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The Euclidean distance between two closed polygons, 0 when they meet (an edge in common, or one inside the other). */
export function loopDistance(a: readonly Texel2[], b: readonly Texel2[]): number {
  let best = Infinity;
  for (let i = 0; i < a.length; i++) {
    const a0 = a[i];
    const a1 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      const b0 = b[j];
      const b1 = b[(j + 1) % b.length];
      if (segmentsMeet(a0, a1, b0, b1)) return 0;
      best = Math.min(best, pointSegmentDistance(a0, b0, b1), pointSegmentDistance(a1, b0, b1), pointSegmentDistance(b0, a0, a1), pointSegmentDistance(b1, a0, a1));
    }
  }
  if (insideLoop(a[0], b) || insideLoop(b[0], a)) return 0;
  return best;
}

/** What `packedFootprintFindings` measured. */
interface FootprintReading {
  /** Regions read, and how many of them are hulls. */
  regions: number;
  hulls: number;
  /** Pairs of regions on one page, and how many of those pairs' RECTANGLES overlap — what the mode is for. */
  pairs: number;
  rectanglesOverlapping: number;
  /** The least distance between two footprints on one page, in texels. */
  closest: number;
  findings: string[];
}

/**
 * The geometric check the gate of issue #1099 will make (`A49`, a second
 * landing), written here first so that landing reuses it: on every page of a
 * packed atlas, no two regions' drawn footprints — a mesh region's hull in page
 * texels, read from its UVs and the region's bounds; a region attachment's
 * rectangle — meet, and none comes closer to another than `padding`. A finding
 * names the page, both regions and the distance.
 *
 * Exact where it can be: whether two footprints meet is decided by orientation
 * tests on the coordinates as given, and the distance is the least
 * point-to-segment distance in doubles, read against `padding` with no margin.
 */
export function packedFootprintFindings(atlasText: string, skeletonText: string, padding: number): FootprintReading {
  const parsed = parseAtlasText(atlasText);
  const sizes = new Map(parsed.regions.map((r) => [r.name.trim(), { width: r.originalWidth, height: r.originalHeight }]));
  const drawn = drawnLoops(skeletonText, (region) => sizes.get(region));
  const out: FootprintReading = { regions: 0, hulls: 0, pairs: 0, rectanglesOverlapping: 0, closest: Infinity, findings: [] };
  for (const page of parsed.pages) {
    const feet = page.regions.map((region) => {
      const name = region.name.trim();
      const top = region.originalHeight - region.offsetY - region.height;
      const rect: Texel2[] = [
        [region.x, region.y],
        [region.x + region.width, region.y],
        [region.x + region.width, region.y + region.height],
        [region.x, region.y + region.height],
      ];
      const loops = drawn.get(name);
      out.regions++;
      if (loops === undefined || loops === 'rect' || region.degrees !== 0) return { name, rect, loops: [rect] };
      out.hulls++;
      return { name, rect, loops: loops.map((loop) => loop.map(([x, y]): Texel2 => [region.x + x - region.offsetX, region.y + y - top])) };
    });
    for (let i = 0; i < feet.length; i++) {
      for (let j = i + 1; j < feet.length; j++) {
        const a = feet[i];
        const b = feet[j];
        out.pairs++;
        const [ax0, ay0] = a.rect[0];
        const [ax1, ay1] = a.rect[2];
        const [bx0, by0] = b.rect[0];
        const [bx1, by1] = b.rect[2];
        if (ax0 < bx1 && bx0 < ax1 && ay0 < by1 && by0 < ay1) out.rectanglesOverlapping++;
        let d = Infinity;
        for (const la of a.loops) for (const lb of b.loops) d = Math.min(d, loopDistance(la, lb));
        out.closest = Math.min(out.closest, d);
        if (d === 0) out.findings.push(`page "${page.name}": the footprints of "${a.name}" and "${b.name}" meet`);
        else if (d < padding) out.findings.push(`page "${page.name}": the footprints of "${a.name}" and "${b.name}" are ${d.toFixed(4)} texels apart, closer than the padding ${padding}`);
      }
    }
  }
  return out;
}

/**
 * Every region whose page texels within one texel of what it draws are not
 * its own — the values `extrudeCell` gives its cell: the plate's texel, the
 * edge extended into the gutter. One texel is where a bilinear tap anywhere
 * inside a footprint can reach, so a region that passes draws on the page what
 * it drew loose. Brute force over every cell texel, and independent of the
 * packer's own protected sets: a texel's square grown by one texel on every
 * side is tested against each hull loop (a loop vertex inside it, its centre
 * inside the loop, or an edge crossing it); a rectangle region is held to its
 * whole cell.
 */
export function footprintTexelsWrong(pages: readonly Plate[], atlasText: string, skeletonText: string, inputs: readonly PackInput[], padding: number): { checked: number; texels: number; wrong: string[] } {
  const parsed = parseAtlasText(atlasText);
  const sizes = new Map(parsed.regions.map((r) => [r.name.trim(), { width: r.originalWidth, height: r.originalHeight }]));
  const drawn = drawnLoops(skeletonText, (region) => sizes.get(region));
  const wrong: string[] = [];
  let checked = 0;
  let texels = 0;
  parsed.pages.forEach((page, p) => {
    const plate = pages[p];
    for (const region of page.regions) {
      const name = region.name.trim();
      const input = inputs.find((i) => i.region === name);
      if (input === undefined) {
        wrong.push(`${name} (no such part)`);
        continue;
      }
      checked++;
      const source = readPlate(input.absPath);
      const loops = drawn.get(name);
      const hulls = loops === undefined || loops === 'rect' ? null : loops.map((loop) => loop.map(([x, y]): Texel2 => [x + padding, y + padding]));
      const reaches = (cx: number, cy: number): boolean => {
        if (hulls === null) return true;
        const box: Texel2[] = [[cx - 1, cy - 1], [cx + 2, cy - 1], [cx + 2, cy + 2], [cx - 1, cy + 2]];
        return hulls.some((loop) => loopDistance(box, loop) === 0);
      };
      let first: string | null = null;
      for (let cy = 0; cy < source.height + 2 * padding && first === null; cy++) {
        for (let cx = 0; cx < source.width + 2 * padding && first === null; cx++) {
          if (!reaches(cx, cy)) continue;
          texels++;
          const sx = Math.max(0, Math.min(source.width - 1, cx - padding));
          const sy = Math.max(0, Math.min(source.height - 1, cy - padding));
          const want = source.get(sx, sy);
          const got = plate.get(region.x - padding + cx, region.y - padding + cy);
          if (want.some((v, c) => v !== got[c])) first = `${name} (cell texel ${cx},${cy}: page ${got.join(',')} where its own is ${want.join(',')})`;
        }
      }
      if (first !== null) wrong.push(first);
    }
  });
  return { checked, texels, wrong };
}
