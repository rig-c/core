import {
  activeBones,
  CORE_BLEND_MODES,
  CoreInputError,
  documentPageLookup,
  drawnRegions,
  meshPageUvs,
  readUvSequences,
  regionPageUvs,
  type CompiledDocument,
  type CoreBlendMode,
  type CoreSlotRow,
  type DrawnRegion,
  type ModelPage,
  type RawDrawn,
  type RawPose,
  type UvSource,
} from '../../src/core/entry.ts';

// ---------------------------------------------------------------------------
// Frame assembly (`frameOf` from `@rig-c/play` `src/posedFrame.ts`)
// ---------------------------------------------------------------------------

export interface PosedClip {
  polygon: number[];
  inverse: boolean;
  convex: boolean;
}

interface PosedSlotCommon {
  slot: string;
  z: number;
  blend: CoreBlendMode;
  tint: [number, number, number, number];
  dark?: [number, number, number];
  clip?: PosedClip;
}

export interface PosedRegion extends PosedSlotCommon {
  kind: 'region';
  region: string;
  corners: number[];
  page: string;
  pma: boolean;
  uvs: number[];
}

export interface PosedMesh extends PosedSlotCommon {
  kind: 'mesh';
  page: string;
  pma: boolean;
  vertices: number[];
  uvs: number[];
  triangles: number[];
  sequence: number;
}

export type PosedSlot = PosedRegion | PosedMesh;

export interface PosedFrame {
  order: PosedSlot[];
}

interface TriangleCache {
  byRef: WeakMap<readonly number[], number[]>;
  lists: number[][];
}

export interface FrameSource {
  doc: CompiledDocument;
  uv: UvSource;
  pages: ReadonlyMap<string, ModelPage>;
  active: ReadonlySet<string>;
  boneOf: ReadonlyMap<string, string>;
  slotIndex: ReadonlyMap<string, number>;
  uvs: WeakMap<object, Map<readonly number[], number[]>>;
  regionUvs: WeakMap<object, number[]>;
  trianglesPost199: Map<string, Map<string, TriangleCache>>;
  trianglesPre199: Map<string, number[][]>;
}

export function buildFrameSource(doc: CompiledDocument, parsed: unknown): FrameSource {
  if (doc.pages === null) throw new CoreInputError(`a ${doc.spec} document has no pages section`);
  const pages = new Map(doc.pages.map((p) => [p.name, p]));
  const boneOf = new Map<string, string>();
  const slotIndex = new Map<string, number>();
  for (let i = 0; i < doc.slots.length; i++) {
    const slot = doc.slots[i];
    boneOf.set(slot.name, slot.bone);
    slotIndex.set(slot.name, i);
  }
  return {
    doc,
    uv: { lookup: documentPageLookup(doc.pages), sequences: readUvSequences(parsed) },
    pages,
    active: activeBones(doc),
    boneOf,
    slotIndex,
    uvs: new WeakMap(),
    regionUvs: new WeakMap(),
    trianglesPost199: new Map(),
    trianglesPre199: new Map(),
  };
}

function channel(value: number | null, slot: string): number {
  if (value === null) throw new CoreInputError(`slot "${slot}": non-finite colour channel`);
  return value;
}

function meshUvs(source: FrameSource, found: DrawnRegion): number[] {
  const art = found.art as readonly number[];
  let byArt = source.uvs.get(found.found);
  if (byArt === undefined) {
    byArt = new Map();
    source.uvs.set(found.found, byArt);
  }
  let kept = byArt.get(art);
  if (kept === undefined) {
    kept = meshPageUvs(found.found.region, found.found.page, art);
    byArt.set(art, kept);
  }
  return kept;
}

function regionUvs(source: FrameSource, found: DrawnRegion): number[] {
  let kept = source.regionUvs.get(found.found);
  if (kept === undefined) {
    kept = regionPageUvs(found.found.region, found.found.page);
    source.regionUvs.set(found.found, kept);
  }
  return kept;
}

function trianglesPost199(source: FrameSource, drawn: RawDrawn): number[] {
  let byAttachment = source.trianglesPost199.get(drawn.slot);
  if (byAttachment === undefined) {
    byAttachment = new Map();
    source.trianglesPost199.set(drawn.slot, byAttachment);
  }
  let cache = byAttachment.get(drawn.attachment);
  if (cache === undefined) {
    cache = { byRef: new WeakMap(), lists: [] };
    byAttachment.set(drawn.attachment, cache);
  }
  const wanted = drawn.triangles;
  const fast = cache.byRef.get(wanted);
  if (fast !== undefined) return fast;
  const frozen = Object.isFrozen(wanted);
  let kept = cache.lists.find((list) => list.length === wanted.length && list.every((v, i) => v === wanted[i]));
  if (kept === undefined) {
    kept = frozen ? (wanted as number[]) : (Object.freeze([...wanted]) as number[]);
    cache.lists.push(kept);
    cache.byRef.set(kept, kept);
  }
  if (frozen) cache.byRef.set(wanted, kept);
  return kept;
}

function trianglesPre199(source: FrameSource, drawn: RawDrawn): number[] {
  const key = `${drawn.slot}\u0000${drawn.attachment}`;
  let lists = source.trianglesPre199.get(key);
  if (lists === undefined) {
    lists = [];
    source.trianglesPre199.set(key, lists);
  }
  const wanted = drawn.triangles;
  let kept = lists.find((list) => list.length === wanted.length && list.every((v, i) => v === wanted[i]));
  if (kept === undefined) {
    kept = [...wanted];
    lists.push(kept);
  }
  return kept;
}

function clipCoverPost199(pose: Pick<RawPose, 'clips' | 'shown' | 'drawOrder'>, active: ReadonlySet<string>): Map<string, PosedClip> {
  const cover = new Map<string, PosedClip>();
  if (pose.clips.length === 0) return cover;
  const polygons = new Map<string, { end: string | null; polygon: number[] }>();
  for (let i = 0; i < pose.clips.length; i++) {
    const c = pose.clips[i];
    polygons.set(c[0], { end: c[2], polygon: c[3] });
  }
  const shownOf = new Map<string, RawPose['shown'][number]>();
  for (let i = 0; i < pose.shown.length; i++) {
    const s = pose.shown[i];
    shownOf.set(s.slot, s);
  }
  let current: { end: string | null; clip: PosedClip } | null = null;
  for (const slot of pose.drawOrder) {
    const shown = shownOf.get(slot);
    const g = shown?.geometry;
    const clip = g?.kind === 'clipping' ? polygons.get(slot) : undefined;
    if (shown !== undefined && g?.kind === 'clipping' && clip !== undefined) {
      if (current !== null && current.end === slot) current = null;
      if (active.has(shown.bone) && current === null) {
        current = { end: clip.end, clip: { polygon: clip.polygon, inverse: g.inverse, convex: g.convex } };
      }
      continue;
    }
    if (current !== null) cover.set(slot, current.clip);
    if (current !== null && current.end === slot) current = null;
  }
  return cover;
}

function clipCoverPre199(pose: Pick<RawPose, 'clips' | 'shown' | 'drawOrder'>, active: ReadonlySet<string>): Map<string, PosedClip> {
  const polygons = new Map(pose.clips.map((c) => [c[0], { end: c[2], polygon: c[3] }]));
  const shownOf = new Map(pose.shown.map((s) => [s.slot, s]));
  const cover = new Map<string, PosedClip>();
  let current: { end: string | null; clip: PosedClip } | null = null;
  for (const slot of pose.drawOrder) {
    const shown = shownOf.get(slot);
    const g = shown?.geometry;
    const clip = g?.kind === 'clipping' ? polygons.get(slot) : undefined;
    if (shown !== undefined && g?.kind === 'clipping' && clip !== undefined) {
      if (current !== null && current.end === slot) current = null;
      if (active.has(shown.bone) && current === null) {
        current = { end: clip.end, clip: { polygon: clip.polygon, inverse: g.inverse, convex: g.convex } };
      }
      continue;
    }
    if (current !== null) cover.set(slot, current.clip);
    if (current !== null && current.end === slot) current = null;
  }
  return cover;
}

/** Current `@rig-c/play` `frameOf` (`play#199`). */
export function frameOfPost199(source: FrameSource, pose: RawPose): PosedFrame {
  const { drawn: regions, why } = drawnRegions(source.doc, pose.shown, pose.drawOrder, source.uv);
  if (regions === null) throw new CoreInputError(`the page UVs are not posed: ${why}`);
  let regionOf: Map<string, DrawnRegion> | null = null;
  let rows: Map<string, CoreSlotRow> | null = null;
  let z: Map<string, number> | null = null;
  const cover = pose.clips.length === 0 ? null : clipCoverPost199(pose, source.active);
  const order: PosedSlot[] = [];
  const drawnList = pose.drawn;
  const slotsList = pose.slots;
  const drawOrderList = pose.drawOrder;
  let regionCursor = 0;
  for (let i = 0; i < drawnList.length; i++) {
    const d = drawnList[i];
    const bone = source.boneOf.get(d.slot);
    if (bone === undefined || !source.active.has(bone)) continue;
    let found: DrawnRegion | undefined;
    if (regionCursor < regions.length && regions[regionCursor].slot === d.slot) {
      found = regions[regionCursor];
      regionCursor++;
    } else {
      if (regionOf === null) {
        regionOf = new Map();
        for (let k = 0; k < regions.length; k++) regionOf.set(regions[k].slot, regions[k]);
      }
      found = regionOf.get(d.slot);
    }
    if (found === undefined) throw new CoreInputError(`slot "${d.slot}" drew "${d.attachment}", and no atlas region was resolved for it`);
    const slotIdx = source.slotIndex.get(d.slot);
    let row: CoreSlotRow | undefined = slotIdx !== undefined && slotIdx < slotsList.length && slotsList[slotIdx][0] === d.slot ? slotsList[slotIdx] : undefined;
    if (row === undefined) {
      if (rows === null) {
        rows = new Map();
        for (let k = 0; k < slotsList.length; k++) rows.set(slotsList[k][0], slotsList[k]);
      }
      row = rows.get(d.slot);
    }
    if (row === undefined) throw new CoreInputError(`slot "${d.slot}" drew and has no slot row`);
    let slotZ: number | undefined = slotIdx !== undefined && slotIdx < drawOrderList.length && drawOrderList[slotIdx] === d.slot ? slotIdx : undefined;
    if (slotZ === undefined) {
      if (z === null) {
        z = new Map();
        for (let k = 0; k < drawOrderList.length; k++) z.set(drawOrderList[k], k);
      }
      slotZ = z.get(d.slot);
    }
    const tint: [number, number, number, number] = [
      channel(row[2], d.slot) * d.colour[0],
      channel(row[3], d.slot) * d.colour[1],
      channel(row[4], d.slot) * d.colour[2],
      channel(row[5], d.slot) * d.colour[3],
    ];
    const darkRow = row[6];
    const clip = cover === null ? undefined : cover.get(d.slot);
    const common = {
      slot: d.slot,
      z: slotZ as number,
      blend: (row[8] ?? CORE_BLEND_MODES[0]) as CoreBlendMode,
      tint,
      ...(darkRow === null ? {} : { dark: [channel(darkRow[0], d.slot), channel(darkRow[1], d.slot), channel(darkRow[2], d.slot)] as [number, number, number] }),
      ...(clip === undefined ? {} : { clip }),
    };
    const page = source.pages.get(found.found.page.name);
    if (d.kind === 'region') {
      order.push({
        ...common,
        kind: 'region',
        region: found.region,
        corners: d.vertices,
        page: found.found.page.name,
        pma: page?.pma === true,
        uvs: regionUvs(source, found),
      });
    } else {
      order.push({
        ...common,
        kind: 'mesh',
        page: found.found.page.name,
        pma: page?.pma === true,
        vertices: d.vertices,
        uvs: meshUvs(source, found),
        triangles: trianglesPost199(source, d),
        sequence: d.sequenceIndex,
      });
    }
  }
  return { order };
}

/** Pre-`play#199` `frameOf` (`@rig-c/play` before PR `#199`). */
export function frameOfPre199(source: FrameSource, pose: RawPose): PosedFrame {
  const { drawn: regions, why } = drawnRegions(source.doc, pose.shown, pose.drawOrder, source.uv);
  if (regions === null) throw new CoreInputError(`the page UVs are not posed: ${why}`);
  const regionOf = new Map(regions.map((r) => [r.slot, r]));
  const rows = new Map<string, CoreSlotRow>(pose.slots.map((row) => [row[0], row]));
  const z = new Map(pose.drawOrder.map((slot, index) => [slot, index]));
  const cover = clipCoverPre199(pose, source.active);
  const order: PosedSlot[] = [];
  for (const d of pose.drawn) {
    const bone = source.boneOf.get(d.slot);
    if (bone === undefined || !source.active.has(bone)) continue;
    const found = regionOf.get(d.slot);
    if (found === undefined) throw new CoreInputError(`slot "${d.slot}" drew "${d.attachment}", and no atlas region was resolved for it`);
    const row = rows.get(d.slot);
    if (row === undefined) throw new CoreInputError(`slot "${d.slot}" drew and has no slot row`);
    const tint: [number, number, number, number] = [
      channel(row[2], d.slot) * d.colour[0],
      channel(row[3], d.slot) * d.colour[1],
      channel(row[4], d.slot) * d.colour[2],
      channel(row[5], d.slot) * d.colour[3],
    ];
    const darkRow = row[6];
    const common = {
      slot: d.slot,
      z: z.get(d.slot) as number,
      blend: (row[8] ?? CORE_BLEND_MODES[0]) as CoreBlendMode,
      tint,
      ...(darkRow === null ? {} : { dark: [channel(darkRow[0], d.slot), channel(darkRow[1], d.slot), channel(darkRow[2], d.slot)] as [number, number, number] }),
      ...(cover.has(d.slot) ? { clip: cover.get(d.slot) as PosedClip } : {}),
    };
    const page = source.pages.get(found.found.page.name);
    if (d.kind === 'region') {
      order.push({
        ...common,
        kind: 'region',
        region: found.region,
        corners: d.vertices,
        page: found.found.page.name,
        pma: page?.pma === true,
        uvs: regionUvs(source, found),
      });
    } else {
      order.push({
        ...common,
        kind: 'mesh',
        page: found.found.page.name,
        pma: page?.pma === true,
        vertices: d.vertices,
        uvs: meshUvs(source, found),
        triangles: trianglesPre199(source, d),
        sequence: d.sequenceIndex,
      });
    }
  }
  return { order };
}
