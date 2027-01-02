import { type CorePlant } from '../../../../src/core/index.ts';
import { regionCorners, worldVertices, type VertexPoser } from '../../../../src/core/vertices.ts';
import { modelOf } from './slots.ts';

// The attachments' world vertices (issue #931). One hand-written skeleton, written once as the Spine file and
// once as the model, holds every case the corpus does not reach — read by CO15, posed by CO17.
/** Five decimals that are not float32 values — the spelling that tells a double reading from a float32 one. */
export const probeBones = [
  { name: 'root', x: 3.5, y: -2.25, rotation: 7 },
  { name: 'turned', parent: 'root', x: 12.3, y: 4.1, rotation: 30, scaleX: 1.5, scaleY: 0.75, shearX: 10, shearY: -5 },
  { name: 'mirrored', parent: 'turned', x: -8.2, y: 6.6, rotation: 20, scaleX: -1.25 },
  { name: 'flipped', parent: 'root', x: 10, y: -20, rotation: -45, scaleY: -0.8, shearY: 25 },
  { name: 'plain', parent: 'root', x: -30, y: 11 },
];
/** Trimmed rectangles: the region's own, and a three-frame sequence whose frames differ in their trims. */
export const trimmedRect = { width: 30, height: 14, offsetX: 5, offsetY: 3, originalWidth: 44, originalHeight: 26 };
export const mirrorRect = { width: 9, height: 20, offsetX: 1, offsetY: 7, originalWidth: 12, originalHeight: 30 };
export const frames = [
  { width: 30, height: 20, offsetX: 0, offsetY: 0, originalWidth: 30, originalHeight: 20 },
  { width: 10, height: 8, offsetX: 5, offsetY: 3, originalWidth: 30, originalHeight: 20 },
  { width: 22, height: 12, offsetX: 1, offsetY: 7, originalWidth: 30, originalHeight: 20 },
];
export const rectLine = (name: string, r: typeof trimmedRect, rotate = 0): string =>
  `${name}\n\tbounds: 0, 0, ${r.width}, ${r.height}\n\toffsets: ${r.offsetX}, ${r.offsetY}, ${r.originalWidth}, ${r.originalHeight}\n${rotate === 0 ? '' : `\trotate: ${rotate}\n`}`;
// The page is scaled and the trimmed region turned on it: neither enters the corners (the header of src/core/vertices.ts).
export const probeAtlas = `page.png\n\tsize: 512, 512\n\tscale: 0.5\n${rectLine('trimmed', trimmedRect, 90)}${rectLine('mirror', mirrorRect)}${frames.map((f, i) => rectLine(`seq${i + 1}`, f)).join('')}m\n\tbounds: 0, 0, 10, 10\n`;
export const weighted = [
  [{ bone: 'turned', x: 310.12345, y: -203.33337, weight: 0.33333 }, { bone: 'mirrored', x: -404.44441, y: 177.77771, weight: 0.33333 }, { bone: 'flipped', x: 272.71828, y: 314.14159, weight: 0.33334 }],
  [{ bone: 'mirrored', x: 141.41421, y: -173.20508, weight: 0.6 }, { bone: 'flipped', x: -606.06061, y: 230.10301, weight: 0.4 }],
  [{ bone: 'turned', x: 257.72157, y: 980.66501, weight: 1 }],
];
export const spineWeighted = weighted.flatMap((v) => [v.length, ...v.flatMap((b) => [probeBones.findIndex((x) => x.name === b.bone), b.x, b.y, b.weight])]);
export const localXy = [100.1, 200.2, 430.00001, 0.00003, 412.12345, 470.70007];
export const meshKeysOf = (n: number): { uvs: number[]; triangles: number[]; hull: number; width: number; height: number } => ({ uvs: new Array<number>(2 * n).fill(0.5), triangles: [0, 1, 2], hull: n, width: 10, height: 10 });
/** Per slot: its bone, its placeholder, the Spine record and the model record; `skin` when not the default. */
export const probeSlots: Array<{ slot: string; bone: string; spine: Record<string, unknown>; model: Record<string, unknown>; skin?: string }> = [
  { slot: 'weighted', bone: 'plain', spine: { type: 'mesh', path: 'm', vertices: spineWeighted, ...meshKeysOf(3) }, model: { kind: 'mesh', path: 'm', ...meshKeysOf(3), vertices: { weighted: true, bindings: weighted }, edges: [] } },
  { slot: 'unweighted', bone: 'flipped', spine: { type: 'mesh', path: 'm', vertices: localXy, ...meshKeysOf(3) }, model: { kind: 'mesh', path: 'm', ...meshKeysOf(3), vertices: { weighted: false, xy: localXy }, edges: [] } },
  { slot: 'trimmed', bone: 'turned', spine: { path: 'trimmed', x: 3.33333, y: -1.11111, rotation: 17.77777, scaleX: 1.30001, scaleY: 0.70003, width: 88.12345, height: 52.54321 }, model: { kind: 'region', path: 'trimmed', x: 3.33333, y: -1.11111, rotation: 17.77777, scaleX: 1.30001, scaleY: 0.70003, width: 88.12345, height: 52.54321, atlas: trimmedRect } },
  { slot: 'mirror', bone: 'mirrored', spine: { path: 'mirror', scaleX: -1.5, rotation: -33, width: 24, height: 60 }, model: { kind: 'region', path: 'mirror', scaleX: -1.5, rotation: -33, width: 24, height: 60, atlas: mirrorRect } },
  { slot: 'sequenced', bone: 'flipped', spine: { path: 'seq', x: 3, width: 60, height: 40, sequence: { count: 3, start: 1, setup: 2 } }, model: { kind: 'region', path: 'seq', x: 3, width: 60, height: 40, sequence: { count: 3, start: 1, setup: 2, atlas: frames } } },
  { slot: 'linked', bone: 'mirrored', skin: 'other', spine: { type: 'linkedmesh', path: 'm', source: 'a', slot: 'weighted', width: 10, height: 10 }, model: { kind: 'linkedmesh', path: 'm', source: 'a', skin: 'default', slot: 'weighted', timelines: true, width: 10, height: 10 } },
  { slot: 'clipEnds', bone: 'turned', spine: { type: 'clipping', end: 'unweighted', vertexCount: 3, vertices: [101.1, 0.00003, 333.33331, 101.3, 0, 222.22227] }, model: { kind: 'clipping', end: 'unweighted', vertexCount: 3, vertices: { weighted: false, xy: [101.1, 0.00003, 333.33331, 101.3, 0, 222.22227] } } },
  { slot: 'clipWeighted', bone: 'plain', spine: { type: 'clipping', vertexCount: 3, vertices: spineWeighted }, model: { kind: 'clipping', vertexCount: 3, vertices: { weighted: true, bindings: weighted } } },
  { slot: 'box', bone: 'turned', spine: { type: 'boundingbox', vertexCount: 3, vertices: [0, 0, 1, 0, 1, 1] }, model: { kind: 'boundingbox', vertexCount: 3, vertices: { weighted: false, xy: [0, 0, 1, 0, 1, 1] } } },
];
export const probeTables = (side: 'spine' | 'model', skin: string): Record<string, Record<string, Record<string, unknown>>> =>
  Object.fromEntries(probeSlots.filter((p) => (p.skin ?? 'default') === skin).map((p) => [p.slot, { a: p[side] }]));
export const probeSkeleton = JSON.stringify({
  skeleton: { spine: '4.3.13' }, bones: probeBones, slots: probeSlots.map((p) => ({ name: p.slot, bone: p.bone, attachment: 'a' })),
  skins: ['default', 'other'].map((name) => ({ name, attachments: probeTables('spine', name) })), animations: {},
});
export const probeModelText = modelOf({
  bones: probeBones, slots: probeSlots.map((p) => ({ name: p.slot, bone: p.bone, setup: 'a' })),
  skins: ['default', 'other'].map((name) => ({ name, bones: [], constraints: {}, attachments: probeTables('model', name) })),
});
/** The probe's model with one record replaced — a plant for CO15 and CO17. */
export const probeWith = (slot: string, edit: (record: Record<string, unknown>) => void): string => {
  const doc = JSON.parse(probeModelText) as { skins: Array<{ attachments: Record<string, Record<string, Record<string, unknown>>> }> };
  for (const skin of doc.skins) if (skin.attachments[slot] !== undefined) edit(skin.attachments[slot].a);
  return JSON.stringify(doc);
};
/** The core's vertex reading, planted: the stored numbers read as the doubles the text spells — the reading the float32 measurement rejects. */
export const asDoubles: VertexPoser = (v, bone, world) => {
  const out: number[] = [];
  if (!v.weighted) {
    for (let i = 0; i + 1 < v.xy.length; i += 2) out.push(v.xy[i] * bone.a + v.xy[i + 1] * bone.b + bone.worldX, v.xy[i] * bone.c + v.xy[i + 1] * bone.d + bone.worldY);
    return out;
  }
  for (const influences of v.bindings) {
    let wx = 0;
    let wy = 0;
    for (const b of influences) {
      const t = world.get(b.bone) ?? bone;
      wx += (b.x * t.a + b.y * t.b + t.worldX) * b.weight;
      wy += (b.x * t.c + b.y * t.d + t.worldY) * b.weight;
    }
    out.push(wx, wy);
  }
  return out;
};
/** The core's vertex reading, planted: every weighted vertex's first binding's weight scaled by 1.25. */
export const scaledWeight: VertexPoser = (vertices, bone, world) =>
  worldVertices(vertices.weighted ? { weighted: true, bindings: vertices.bindings.map((v) => v.map((b, j) => (j === 0 ? { ...b, weight: b.weight * 1.25 } : b))) } : vertices, bone, world);
/** The core's region corners, planted: the four corners rotated one place (upper-left first). */
export const rotatedCorners: CorePlant['region'] = (region, bone) => {
  const c = regionCorners(region, bone);
  return [...c.slice(2), ...c.slice(0, 2)];
};
