import type { ClipShape, ShapeClipper } from '../core/clipping.ts';
import { CoreInputError } from '../core/index.ts';
import type { RawDrawn, RawPose } from '../core/raw.ts';
import type { DrawnRegion } from '../core/uvs.ts';
import type { Piece, PieceTexture } from '../render_shared/pose.ts';
import type { DrawOptions } from '../render_shared/poser.ts';
import { checkUvs } from './arrays.ts';
import type { CoreInput, TextureRegion } from './pages.ts';

/**
 * `Mesh.source` of a clipped piece (issue #964): for each drawn triangle, in
 * order, its source triangle's world corners and page UVs — and, with
 * `artUvs`, their original-art UVs — six numbers each, read off the UNCLIPPED
 * piece's own arrays. `sources[i]` is the source triangle of drawn triangle `i`
 * (an index into `triangles` by threes). The rasteriser samples a drawn
 * triangle at that source triangle's affine map, so the pixels do not depend on
 * which convex pieces a clipper cut.
 */
export function clipSourceOf(
  world: ArrayLike<number>,
  uvs: ArrayLike<number>,
  triangles: ArrayLike<number>,
  sources: readonly number[],
  artUvs?: ArrayLike<number>,
): { world: number[]; uvs: number[]; artUvs: number[] | undefined } {
  const w: number[] = [];
  const u: number[] = [];
  const a: number[] | undefined = artUvs === undefined ? undefined : [];
  for (const t of sources) {
    for (let k = 0; k < 3; k++) {
      const i = triangles[3 * t + k];
      w.push(world[2 * i], world[2 * i + 1]);
      u.push(uvs[2 * i], uvs[2 * i + 1]);
      if (a !== undefined && artUvs !== undefined) a.push(artUvs[2 * i], artUvs[2 * i + 1]);
    }
  }
  return { world: w, uvs: u, artUvs: a };
}

/** `regionKey` in `src/render.ts`: the trimmed name and the sequence index — the key a substitution matches on. */
function regionKey(region: TextureRegion): string {
  return `${region.name.trim()}#${region.index}`;
}

/** `artUvsOf` in `src/render.ts`, over rigc's atlas reader: a mesh's own UVs, a region's kept rectangle in the drawing's space. */
function artUvsOf(drawn: RawDrawn, region: TextureRegion): PieceTexture | undefined {
  if (drawn.kind === 'mesh') return { region: regionKey(region), artUvs: [...drawn.uvs] };
  if (region.degrees !== 0) return undefined;
  const ow = region.originalWidth;
  const oh = region.originalHeight;
  if (!(ow > 0) || !(oh > 0)) return undefined;
  const s0 = region.offsetX / ow;
  const s1 = (region.offsetX + region.width) / ow;
  const tBottom = 1 - region.offsetY / oh;
  const tTop = 1 - (region.offsetY + region.height) / oh;
  const artUvs = [s0, tBottom, s0, tTop, s1, tTop, s1, tBottom];
  checkUvs(drawn.slot, region.name, 'art', artUvs);
  return { region: regionKey(region), artUvs };
}

/**
 * The clip polygon over each slot of the draw order, where a clip covers it —
 * the core's walk (`poseClipped` in `../core/clipping.ts`) restated to pair a
 * slot with its polygon; `clippedPieces` holds its answer to the core's own
 * rows.
 */
function clipCover(pose: RawPose, active: ReadonlySet<string>): Map<string, ClipShape> {
  const polygons = new Map(pose.clips.map((c) => [c[0], { end: c[2], polygon: c[3] }]));
  const kinds = new Map(pose.shown.map((s) => [s.slot, s]));
  const cover = new Map<string, ClipShape>();
  let current: { end: string | null; shape: ClipShape } | null = null;
  for (const slot of pose.drawOrder) {
    const shown = kinds.get(slot);
    const g = shown?.geometry;
    const clip = g?.kind === 'clipping' ? polygons.get(slot) : undefined;
    if (shown !== undefined && g?.kind === 'clipping' && clip !== undefined) {
      if (current !== null && current.end === slot) current = null;
      if (active.has(shown.bone) && current === null) current = { end: clip.end, shape: { polygon: clip.polygon, inverse: g.inverse, convex: g.convex } };
      continue;
    }
    if (current !== null) cover.set(slot, current.shape);
    if (current !== null && current.end === slot) current = null;
  }
  return cover;
}

/** The drawables of one core pose, in draw order — `drawPieces` in `src/render.ts`, read off the raw pose. */
export function pieces(
  input: CoreInput,
  pose: RawPose,
  draw: DrawOptions,
  regions: Map<string, DrawnRegion>,
  tintOf: (d: RawDrawn) => [number, number, number, number],
  darkOf: (d: RawDrawn) => [number, number, number] | undefined,
  through: ShapeClipper,
): Piece[] {
  const named = draw.subset === undefined ? undefined : new Set(draw.subset.names);
  const cover = draw.unclipped ? new Map<string, ClipShape>() : clipCover(pose, new Set(pose.bones.filter((b) => b.active).map((b) => b.name)));
  const rows = new Map(pose.clipped.map((row) => [row[0], row]));
  if (!draw.unclipped) {
    const walked = [...cover.keys()].filter((slot) => pose.drawn.some((d) => d.slot === slot)).join();
    const cored = pose.clipped.map((row) => row[0]).join();
    if (walked !== cored) throw new Error(`the clip cover [${walked}] is not the core's clipped roster [${cored}] — the two walks disagree`);
  }
  const out: Piece[] = [];
  for (const d of pose.drawn) {
    const drawn = draw.subset === undefined || named === undefined || named.has(d.slot) === (draw.subset.mode === 'slots');
    if (!drawn) continue;
    const found = regions.get(d.slot);
    if (found === undefined) throw new CoreInputError(`slot "${d.slot}" drew "${d.attachment}", and no atlas region was resolved for it`);
    const uvs = input.arrays.uvs(found);
    const atlasRegion = draw.texture ? input.region(found.region) : null;
    if (draw.texture && atlasRegion === null) throw new CoreInputError(`slot "${d.slot}": atlas region "${found.region}" is not in the atlas`);
    const texture = atlasRegion === null ? undefined : artUvsOf(d, atlasRegion);
    const common = { tint: tintOf(d), dark: darkOf(d), slot: d.slot, page: found.found.page.name,
      ...(draw.regionInfo && d.kind === 'region' ? { regionInfo: { attachment: d.attachment, region: found.region, index: input.region(found.region)?.index ?? -1, width: found.found.region.width, height: found.found.region.height } } : {}),
    };
    const world = [...d.vertices];
    const piece: Piece =
      d.kind === 'mesh'
        ? { kind: 'mesh', ...common, texture, world, uvs, triangles: input.arrays.triangles(d) }
        : { kind: 'region', ...common, texture, world, uvs };
    const shape = cover.get(d.slot);
    out.push(shape === undefined ? piece : clippedPiece(piece, d, shape, uvs, rows.get(d.slot), through));
  }
  return out;
}

// Clipped rows contain dense numeric arrays. As with join(), either sign of zero compares equal.
function sameClipNumbers(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i] && !Object.is(a[i], b[i])) return false;
  }
  return true;
}

/**
 * `piece` cut by the clip over it, over the page UVs (see `poser.ts`, *The clip*),
 * or `piece` itself when the clipper cut nothing — `clippedPiece` in
 * `src/render.ts`. The cut's vertices, triangles and verdict are held to the
 * core's own row for the slot.
 */
function clippedPiece(piece: Piece, d: RawDrawn, shape: ClipShape, uvs: number[], row: RawPose['clipped'][number] | undefined, through: ShapeClipper): Piece {
  const cut = through(shape, d.vertices, d.triangles, uvs);
  if (cut === null) throw new Error(`slot "${d.slot}": the clip over it is one the core does not draw, and the raw pose carried it — a defect in src/render_core.ts`);
  if (row === undefined || (row[2] === 1) !== cut.clipped || !sameClipNumbers(row[3], cut.vertices) || !sameClipNumbers(row[5], cut.triangles)) {
    throw new Error(`slot "${d.slot}": the clip over the page UVs cut other geometry than the core's clipped row — a defect in src/render_core.ts`);
  }
  if (!cut.clipped) return piece;
  let texture = piece.texture;
  const source = clipSourceOf(d.vertices, uvs, d.triangles, cut.sources, texture?.artUvs);
  if (texture !== undefined) {
    const art = through(shape, d.vertices, d.triangles, texture.artUvs);
    if (art === null || art.uvs.length !== cut.uvs.length) {
      throw new Error(
        `slot "${piece.slot}": the clip cut ${cut.uvs.length / 2} vertices for the page UVs and ` +
          `${(art?.uvs.length ?? 0) / 2} for the original-art UVs over the same geometry`,
      );
    }
    texture = { region: texture.region, artUvs: art.uvs, sourceArtUvs: source.artUvs };
  }
  const { tint, dark, slot, page } = piece;
  return { kind: 'mesh', tint, dark, slot, page, texture, world: cut.vertices, uvs: cut.uvs, triangles: cut.triangles, source: { world: source.world, uvs: source.uvs } };
}
