/**
 * Build readers and region measurement for `tools/hull_ceiling.ts`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseAtlasText, type AtlasPage, type AtlasRegion } from '../../src/atlas.ts';
import { findSelfIntersection, prunePolygon, signedArea } from '../../src/mesh.ts';
import { resolveWrittenPath } from '../../src/written_path.ts';
import { readPlate, type Plate } from '../plate.ts';
import { clipToRect, regionWindow, traceContour, windowCounts } from './geometry.ts';
import {
  CeilingInputError,
  type BuildMeasure,
  type Json,
  type MeasureOptions,
  type PageMeasure,
  type Point,
  type RegionMeasure,
  type RegionResolver,
  type Sampler,
} from './types.ts';

export const runtimeRegion: RegionResolver = (key, att) =>
  typeof att.path === 'string' ? { region: att.path, by: 'path' } : typeof att.name === 'string' ? { region: att.name, by: 'name' } : { region: key, by: 'key' };

function isRecord(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** A sequence's frame names: `path + (start + i)` padded to `digits` (start 1, digits 0 when absent — the parser's defaults). */
function sequenceRegions(path: string, seq: unknown): string[] {
  if (!isRecord(seq)) return [path];
  const count = typeof seq.count === 'number' ? seq.count : 0;
  const start = typeof seq.start === 'number' ? seq.start : 1;
  const digits = typeof seq.digits === 'number' ? seq.digits : 0;
  return Array.from({ length: count }, (_v, i) => path + String(start + i).padStart(digits, '0'));
}

function hullOf(att: Json): Point[] | null {
  const uvs = att.uvs;
  const hull = att.hull;
  if (!Array.isArray(uvs) || typeof hull !== 'number') return null;
  const out: Point[] = [];
  for (let i = 0; i < hull; i++) out.push([Number(uvs[2 * i]), Number(uvs[2 * i + 1])]);
  return out;
}

/**
 * Every attachment in every skin that samples the atlas, its region resolved
 * by `resolve`.
 *
 * A LINK is a `mesh` or `linkedmesh` carrying a non-empty `source` — the
 * parser's test, which src/ingest.ts states (`linked`, issue #691): a
 * `linkedmesh` with no `source` is read as an ordinary mesh. Its geometry is
 * the attachment keyed `source` in the slot `slot` names (default: its own) of
 * the skin `skin` names (default: the default skin, `"default"`); its region is
 * its own. A source that is not there refuses the build by name — the gate
 * resolved it, so a miss is this reader's.
 */
export function samplersOf(skeleton: Json, resolve: RegionResolver = runtimeRegion): Sampler[] {
  const skins = Array.isArray(skeleton.skins) ? skeleton.skins.filter(isRecord) : [];
  const find = (skin: string, slot: string, key: string): Json | null => {
    const s = skins.find((k) => k.name === skin);
    const atts = s !== undefined && isRecord(s.attachments) ? s.attachments[slot] : undefined;
    const att = isRecord(atts) ? atts[key] : undefined;
    return isRecord(att) ? att : null;
  };
  const out: Sampler[] = [];
  for (const skin of skins) {
    if (!isRecord(skin.attachments)) continue;
    for (const [slot, atts] of Object.entries(skin.attachments)) {
      if (!isRecord(atts)) continue;
      for (const [key, att] of Object.entries(atts)) {
        if (!isRecord(att)) continue;
        const type = typeof att.type === 'string' ? att.type : 'region';
        if (type !== 'region' && type !== 'mesh' && type !== 'linkedmesh') continue;
        const { region, by } = resolve(key, att);
        const regions = sequenceRegions(region, att.sequence);
        const linked = typeof att.source === 'string' && att.source.length > 0;
        if (type === 'region') out.push({ kind: 'region', regions, by, hullUv: null });
        else if (!linked) out.push({ kind: 'mesh', regions, by, hullUv: hullOf(att) });
        else {
          const at = { skin: typeof att.skin === 'string' ? att.skin : 'default', slot: typeof att.slot === 'string' ? att.slot : slot, key: att.source as string };
          const source = find(at.skin, at.slot, at.key);
          if (source === null) {
            throw new CeilingInputError(`linked mesh "${key}" in skin "${String(skin.name)}" slot "${slot}" takes its geometry from "${at.key}" in skin "${at.skin}" slot "${at.slot}", which is not there`);
          }
          out.push({ kind: 'linked', regions, by, hullUv: hullOf(source) });
        }
      }
    }
  }
  return out;
}

/** A mesh hull in the drawing's texels (y down from the drawing's top), pruned; null when it crosses or touches itself. */
function hullInDrawing(hullUv: Point[], r: AtlasRegion): Point[] | null {
  const poly = prunePolygon(hullUv.map(([u, v]): Point => [u * r.originalWidth, v * r.originalHeight]));
  return poly.length < 3 || findSelfIntersection(poly) !== null ? null : poly;
}

function sameHull(a: Point[], b: Point[]): boolean {
  return a.length === b.length && a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1]);
}

/** The pages of an atlas file, decoded; a refusal names the page. */
function readPages(atlasPath: string, pages: readonly AtlasPage[]): Map<string, Plate> {
  const out = new Map<string, Plate>();
  for (const page of pages) {
    const file = resolveWrittenPath(dirname(atlasPath), page.name);
    if (!existsSync(file)) throw new CeilingInputError(`page "${page.name}" is not on disk`);
    const plate = readPlate(file);
    if (plate.width !== page.width || plate.height !== page.height) {
      throw new CeilingInputError(`page "${page.name}" declares ${page.width}x${page.height} and its file is ${plate.width}x${plate.height}`);
    }
    out.set(page.name, plate);
  }
  return out;
}

/** Σ rectangle of every region on an atlas's pages over the pages' area. */
export function coveredOf(atlasPath: string): number {
  const parsed = parseAtlasText(readFileSync(atlasPath, 'utf8'));
  const area = parsed.pages.reduce((n, p) => n + p.width * p.height, 0);
  const rects = parsed.regions.reduce((n, r) => n + r.width * r.height, 0);
  return rects / area;
}

/** One build's regions measured. */
export function measureBuild(out: string, opts: MeasureOptions = {}): BuildMeasure {
  const trace = opts.trace ?? traceContour;
  const skeleton = JSON.parse(readFileSync(join(out, 'skeleton.json'), 'utf8')) as Json;
  const atlasPath = join(out, 'skeleton.atlas');
  if (!existsSync(atlasPath)) throw new CeilingInputError('the build wrote no skeleton.atlas');
  const parsed = parseAtlasText(readFileSync(atlasPath, 'utf8'));
  const plates = readPages(atlasPath, parsed.pages);
  const pages: PageMeasure[] = parsed.pages.map((p) => {
    const plate = plates.get(p.name) as Plate;
    let opaque = 0;
    for (let i = 3; i < plate.data.length; i += 4) if (plate.data[i] > 0) opaque++;
    return { name: p.name, width: p.width, height: p.height, opaque };
  });
  const byName = new Map<string, { page: AtlasPage; index: number; region: AtlasRegion }>();
  parsed.pages.forEach((page, index) => {
    for (const region of page.regions) if (!byName.has(region.name.trim())) byName.set(region.name.trim(), { page, index, region });
  });

  const samplers = samplersOf(skeleton, opts.resolve ?? runtimeRegion);
  const attachments = { region: 0, mesh: 0, linked: 0 };
  const uses = new Map<string, Sampler[]>();
  for (const s of samplers) {
    attachments[s.kind]++;
    for (const name of s.regions) uses.set(name, [...(uses.get(name) ?? []), s]);
  }
  const measures: RegionMeasure[] = [];
  for (const name of [...uses.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const using = uses.get(name) ?? [];
    const hit = byName.get(name);
    if (hit === undefined) {
      throw new CeilingInputError(`an attachment samples region "${name}" (reached by its ${[...new Set(using.map((s) => s.by))].sort().join(', ')}), which the atlas does not list`);
    }
    const { page, index, region } = hit;
    const kind: 'region' | 'mesh' = using.every((s) => s.kind !== 'region') ? 'mesh' : 'region';
    const mask = regionWindow(plates.get(page.name) as Plate, region);
    const rect = region.width * region.height;
    const top = region.originalHeight - region.offsetY - region.height;
    let meshHull: number | null = null;
    let meshFallback: RegionMeasure['meshFallback'] = null;
    let drawn: Point[] | null = null;
    if (kind === 'mesh') {
      const hulls = using.map((s) => s.hullUv);
      const first = hulls[0];
      if (first === null || first === undefined || hulls.some((h) => h === null || !sameHull(h, first))) meshFallback = 'hulls differ';
      else {
        const poly = hullInDrawing(first, region);
        if (poly === null) meshFallback = 'self-intersecting';
        else {
          const clipped = clipToRect(poly, region.offsetX, top, region.offsetX + region.width, top + region.height);
          meshHull = clipped.length < 3 ? 0 : Math.abs(signedArea(clipped));
          drawn = poly.map(([x, y]): Point => [x - region.offsetX, y - top]);
        }
      }
    }
    const counts = windowCounts(mask, drawn);
    const traced = trace(mask);
    if ('area' in traced && traced.islands === 1 && traced.area !== counts.silhouette) {
      throw new CeilingInputError(
        `region "${name}": the tracer's outline encloses ${traced.area} texels and the silhouette counts ${counts.silhouette} — ` +
          'one island traced on the corner lattice encloses exactly its filled texels, so one of the two readings is wrong',
      );
    }
    measures.push({
      name,
      page: page.name,
      pageIndex: index + 1,
      degrees: region.degrees,
      kind,
      resolvedBy: [...new Set(using.map((s) => s.by))].sort(),
      rect,
      meshHull,
      meshFallback,
      silhouette: counts.silhouette,
      traced,
      convex: counts.convex,
      opaque: counts.opaque,
      opaqueDrawn: counts.opaqueDrawn,
    });
  }
  return { measures, pages, attachments };
}
