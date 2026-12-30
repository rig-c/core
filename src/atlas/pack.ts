import { CompileError } from '../errors.ts';
import { Plate, readPlate } from '../../tools/plate.ts';
import { type EmitPage, writeAtlasText } from './writer.ts';
import {
  DEFAULT_PAGE_SIZE,
  DEFAULT_PADDING,
  PAGE_EDGES,
  DEFAULT_PAGE_EDGES,
  PACK_SHAPES,
  DEFAULT_PACK_SHAPE,
  POLYGON_CANDIDATE_RULES,
  type PackCandidate,
  type PackInput,
  type PackOptions,
  type Placement,
  type PackedPage,
  type PackResult,
} from './packing.ts';
import { floorPowerOfTwo } from './search.ts';
import { type CellShape, footprintCell } from './cells.ts';
import { extrudeOwned, extrudeCell } from './pixels.ts';
import { type PackLayout, layoutPack } from './layout.ts';

/**
 * The packing order, and it is stated rather than inherited.
 *
 * Descending by long side then by area is what makes a shelf packer behave; the
 * name is the final tie-break so that two parts of identical size always pack in
 * the same order. Region names are unique within a compile (a region name IS the
 * PNG basename, and `addImage` refuses a duplicate), so this is a TOTAL order —
 * which is the property `sort` needs for its result not to depend on the order
 * it was handed. `Bun.Glob` and `readdirSync` are both unsorted; nothing here
 * relies on the caller having sorted anything.
 */
function packOrder(a: PackInput, b: PackInput): number {
  const longA = Math.max(a.width, a.height);
  const longB = Math.max(b.width, b.height);
  if (longA !== longB) return longB - longA;
  const areaA = a.width * a.height;
  const areaB = b.width * b.height;
  if (areaA !== areaB) return areaB - areaA;
  return a.region < b.region ? -1 : a.region > b.region ? 1 : 0;
}

/**
 * Pack these parts onto shared pages.
 *
 * ## Page size
 *
 * `pageSize` is a MAXIMUM, not the size written. Both page edges are powers of
 * two and the pack is tried at every power-of-two pair up to that maximum, in
 * order of increasing area, so a four-part rig gets a 128x64 page rather than a
 * megabyte of transparency. Powers of two are not decoration: `region.x /
 * page.width` is the sampling coordinate every texel is read through, and a
 * power-of-two denominator makes that division exact in binary floating point —
 * which is what keeps a packed region's samples on the same grid as the unpacked
 * page's. With a non-power-of-two page the region origin itself would round, and
 * the one-bit residual described in this file's header would be two roundings
 * deep instead of one.
 *
 * Only when the whole set will not fit one page at the maximum does it spill.
 * **Which parts share a page is then decided at the maximum size** — that is what
 * makes the boundary deterministic — **and each page is written at the smallest
 * power-of-two pair that holds the cells assigned to it** (issue #266). So the
 * rule is the same one either way: the page written is the smallest that holds
 * what is on it. A spill used to write `pageSize x pageSize` for every page,
 * which charged a set that overflowed by one small part a second full page of
 * transparency — 4 MiB of decoded RAM at the 2048 default. A single part whose
 * cell is bigger than the maximum is refused by name — silently splitting one
 * drawing across two pages is not a thing the format can express.
 *
 * ## `pageEdges: 'free'` — a page sized to the parts rather than to a power of two (issue #860)
 *
 * Opt-in, and the default stays `pot`: every runtime accepts a power-of-two page
 * and the editor's own packer writes one by default — 9 of the 10 atlases in the
 * fetched `examples/` corpus are power-of-two on both edges. Under `free` the
 * search is `smallestFreePageFor`: every width from the widest cell up (issue
 * #872; a 32-px grid until then), the height the placement needs, least area
 * first, then squarer, then narrower, with two exact bounds that keep it cheap. Everything
 * else is shared — the MaxRects pass, the packing order, the spill rule (which
 * parts share a page is still decided at `maxEdge x maxEdge`) and `--page-size`
 * as the ceiling on both edges, floored to a power of two exactly as under `pot`.
 *
 * What it buys and what it costs, observed on two 20- and 22-part painting rigs:
 * the page goes from 1024x2048 to 967x1338 (2,097,152 to 1,293,846 texels,
 * -38.3 %) and from 512x2048 to 479x1166 (1,048,576 to 558,514, -46.7 %). Under
 * the 32-px grid #860 shipped with they were 1888x697 (-37.3 %) and 480x1166
 * (-46.6 %). The cost is the exactness the paragraph above describes:
 * `x / pageWidth` is no longer exact, so a REGION attachment's sampling
 * coordinate joins a mesh's at `PK05`'s bound of one least significant bit
 * against the loose build. It does not go past it, and no region's bytes change
 * (`PK02`'s lift-back holds under both).
 *
 * ## `shape: 'polygon'` — rectangles that overlap where nothing is drawn (issue #1099)
 *
 * Opt-in, and the default stays `rect`, which is this function exactly as it
 * was before the option: under `rect` no footprint is computed and every pass
 * is `packOnePage`. Under `polygon` every input carries the footprint its
 * attachments draw (`packFootprints`: a mesh's emitted hull, a region
 * attachment's rectangle), and:
 *
 *   * **what a cell owns** is `footprintCell`'s set — the footprint grown by the
 *     padding, clipped to the cell; two cells may overlap when they own no texel
 *     in common, which between two rectangles is `rect`'s rule and between any
 *     two footprints keeps them `2 · padding` apart (`CellShape`);
 *   * **the placement** is `packOnePageByFootprint`, MaxRects with the free list
 *     split by what each cell owns, run beside the rectangle pass on every page
 *     tried and kept only when it is better (`placePass`);
 *   * **the pack written** is the least Σ page area — over every page, a spill's
 *     included — of three whole packs: `rect`'s, the footprint pack under the
 *     owned box's anchor, and under `box-else-cell` (issue #1104), the earlier
 *     on a tie. So a `polygon` pack is never larger in page area than `rect`'s
 *     on any set, by construction, and a set with no mesh footprint is `rect`'s
 *     pack to the byte (`PK82`). The per-page rule alone never promised that
 *     across a spill: seed 1105 under `pot` packed 8,388,608 texels against
 *     `rect`'s 6,291,456 before it (`PK96`). It costs the three packs' searches
 *     — no search is shared, since a free search's bounds depend on the best
 *     page its own passes found;
 *   * **the pixels** are drawn in two passes: every cell whole in packing order,
 *     as under `rect`, then every region's owned texels again with its own
 *     values. The owned sets are disjoint, so the second pass's order decides
 *     nothing and every texel a region can sample is its own (`PK79`); a texel
 *     nobody owns carries the last cell drawn over it, which nothing samples.
 *
 * What it costs is measured, not conceded: a region that moves samples through
 * a different `x / pageWidth`, so on the two gallery rigs whose pack moved,
 * 207 and 36 channel samples differ from the `rect` render, every one by 1 —
 * the bit two `rect` packs of the same rig differ by when one is `pot` and one
 * `free` (155 and 44). `--page-edges`, the width search and the spill rule are
 * unchanged.
 *
 * ⚠️ `pot` is not the smaller answer's poor relation, and its search was never
 * "double until it fits": it tries every power-of-two pair in order of area.
 * On both rigs above the cells' own area (1,206,755 and 540,793 texels at
 * padding 2) already exceeds the next power-of-two page down, so no `pot`
 * packer could do better; the only lever left was the power of two itself.
 */
export function packAtlas(inputs: PackInput[], opts: PackOptions = {}): PackResult {
  const pageSize = opts.pageSize ?? DEFAULT_PAGE_SIZE;
  const padding = opts.padding ?? DEFAULT_PADDING;
  const stem = opts.pageStem ?? 'skeleton';
  const pageEdges = opts.pageEdges ?? DEFAULT_PAGE_EDGES;
  if (!PAGE_EDGES.includes(pageEdges)) {
    throw new CompileError(`--page-edges ${JSON.stringify(String(opts.pageEdges))}; known values: ${PAGE_EDGES.join(', ')}`, 'CE_ATLAS_PAGE_EDGES_VALUE');
  }
  const shape = opts.shape ?? DEFAULT_PACK_SHAPE;
  if (!PACK_SHAPES.includes(shape)) {
    throw new CompileError(`--pack-shape ${JSON.stringify(String(opts.shape))}; known values: ${PACK_SHAPES.join(', ')}`, 'CE_ATLAS_PACK_SHAPE_VALUE');
  }
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new CompileError(`--page-size must be a positive integer, got ${String(opts.pageSize)}`, 'CE_ATLAS_PAGE_SIZE_POSITIVE_INTEGER');
  }
  if (!Number.isInteger(padding) || padding < 0) {
    throw new CompileError(`--padding must be a non-negative integer, got ${String(opts.padding)}`, 'CE_ATLAS_PADDING_NONNEGATIVE_INTEGER');
  }
  if (inputs.length === 0) throw new CompileError('nothing to pack: this compile emitted no images', 'CE_ATLAS_IMAGES_REQUIRED');

  // Padding can hide a non-positive image size. Check the source before
  // forming cells, and keep a one-to-one key for the drawing pass.
  const byRegion = new Map<string, PackInput>();
  for (const input of inputs) {
    const { region, width, height } = input;
    if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1) {
      throw new CompileError(
        `region "${region}" measures ${width}x${height}; packing requires positive integer dimensions`,
        'CE_ATLAS_REGION_DIMENSIONS',
      );
    }
    if (byRegion.has(region)) {
      throw new CompileError(
        `region "${region}" occurs more than once; packing requires a unique name for each image`,
        'CE_ATLAS_REGION_DUPLICATE',
      );
    }
    byRegion.set(region, input);
  }
  const maxEdge = floorPowerOfTwo(pageSize);

  const sorted = inputs.slice().sort(packOrder);
  const cells = sorted.map((input) => ({ w: input.width + 2 * padding, h: input.height + 2 * padding }));

  for (let i = 0; i < sorted.length; i++) {
    if (cells[i].w <= maxEdge && cells[i].h <= maxEdge) continue;
    throw new CompileError(
      `"${sorted[i].region}" is ${sorted[i].width}x${sorted[i].height} and with --padding ${padding} needs a ` +
        `${cells[i].w}x${cells[i].h} cell, which does not fit a ${maxEdge}x${maxEdge} page ` +
        `(${sorted[i].absPath}). Raise --page-size, lower --padding, or leave this build unpacked — a packer ` +
        'cannot split one drawing across two pages.', 'CE_ATLAS_REGION_EXCEEDS_PAGE',
    );
  }

  // `polygon` only: every cell's protected set. Under `rect` there are none and
  // every pass below is the rectangle pass, the code it was before #1099.
  const shapes =
    shape === 'polygon' ? sorted.map((input) => footprintCell(input.width, input.height, padding, input.footprint)) : undefined;

  // ⭐ `polygon` is a choice between whole packs (issue #1104), made on the
  // one figure the mode exists to lower — the sum of the pages' areas — and
  // made over every page, a spill's included. The candidates, in order: the
  // rectangle pack (`rect`'s own, to the byte); the footprint pack with the
  // owned box's anchor (`box`); and the footprint pack that may also put a
  // cell's own corner where the first anchor would leave the page
  // (`box-else-cell`). The least Σ area wins, the earlier candidate on a tie.
  // So a `polygon` pack is never larger than `rect`'s, nor than the one-anchor
  // pack, on any set — by construction, across a spill as well as on one page,
  // which no single greedy rule gives: one more candidate position placed
  // PK78's gem differently and every tile after it (one page 7.2 % larger),
  // and the first page of a spill choosing differently left seed 1105 under
  // `pot` on two 2048x2048 pages against `rect`'s 2048x2048 + 1024x2048.
  // `footprintAnchors` names one rule alone instead (the instrument, the plant).
  const candidates: Array<{ name: PackCandidate; layout: PackLayout }> = [];
  if (shapes === undefined) candidates.push({ name: 'rect', layout: layoutPack(sorted, cells, undefined, maxEdge, pageEdges, padding, 'box', opts.tally, opts.stopAtMiss ?? true, opts.partition ?? true) });
  else if (opts.footprintAnchors !== undefined) candidates.push({ name: opts.footprintAnchors, layout: layoutPack(sorted, cells, shapes, maxEdge, pageEdges, padding, opts.footprintAnchors, opts.tally, opts.stopAtMiss ?? true, opts.partition ?? true) });
  else {
    candidates.push({ name: 'rect', layout: layoutPack(sorted, cells, undefined, maxEdge, pageEdges, padding, 'box', opts.tally, opts.stopAtMiss ?? true, opts.partition ?? true) });
    for (const rule of POLYGON_CANDIDATE_RULES) candidates.push({ name: rule, layout: layoutPack(sorted, cells, shapes, maxEdge, pageEdges, padding, rule, opts.tally, opts.stopAtMiss ?? true, opts.partition ?? true) });
  }
  const areaOf = (layout: PackLayout): number => layout.pageSizes.reduce((n, p) => n + p.width * p.height, 0);
  let chosen = candidates[0];
  for (const c of candidates) if (areaOf(c.layout) < areaOf(chosen.layout)) chosen = c;
  const { perPage, pageSizes, placements } = chosen.layout;

  // Draw. Reading each source once, in packing order, keeps the decode count at
  // one per part whatever the page layout turned out to be.
  const shapeByRegion = new Map<string, CellShape>();
  if (shapes !== undefined) sorted.forEach((input, i) => shapeByRegion.set(input.region, shapes[i]));
  const pages: PackedPage[] = [];
  const emitPages: EmitPage[] = [];
  perPage.forEach((onPage, index) => {
    const { width: pageW, height: pageH } = pageSizes[index];
    const plate = new Plate(pageW, pageH);
    let covered = 0;
    /** `polygon` only: each region's source and protected set, for the second pass. */
    const owners: Array<{ source: Plate; place: Placement; shape: CellShape }> = [];
    for (const place of onPage) {
      const input = byRegion.get(place.region)!;
      const source = input.plate ?? readPlate(input.absPath);
      if (source.width !== input.width || source.height !== input.height) {
        // The size in the atlas came from the PNG's IHDR (`readPngInfo`); this is
        // the decoded image. They disagreeing means the file changed between the
        // two reads, or one of the two readers is wrong about it.
        throw new CompileError(
          `"${place.region}" measured ${input.width}x${input.height} from its PNG header and decodes to ` +
            `${source.width}x${source.height} (${input.absPath})`, 'CE_ATLAS_IMAGE_DIMENSIONS_CHANGED',
        );
      }
      extrudeCell(plate, source, place.x - padding, place.y - padding, padding);
      covered += place.width * place.height;
      const owned = shapeByRegion.get(place.region);
      if (owned !== undefined) owners.push({ source, place, shape: owned });
    }
    // `polygon`'s second pass. The first wrote every cell whole, in packing
    // order, so where two cells overlap the later one's texels lie on top; this
    // one writes each region's protected set again, with its own values. The
    // sets are pairwise disjoint (the footprint test), so the order of this pass
    // decides nothing, and every texel a region owns ends as its own: a texel
    // under some region's footprint carries that region's value, and a texel
    // under none carries the last cell drawn over it.
    // Every region, a whole cell's included: a rectangle's texels are what a
    // later mesh's cell is most likely to have been drawn over. A page whose
    // every cell is whole had no overlap to undo and is left as the first pass
    // drew it, which is `rect`'s page.
    if (owners.some((o) => !o.shape.whole)) {
      for (const { source, place, shape: owned } of owners) extrudeOwned(plate, source, place.x - padding, place.y - padding, padding, owned);
    }
    const name = index === 0 ? `${stem}.png` : `${stem}${index + 1}.png`;
    pages.push({ name, width: pageW, height: pageH, plate, occupancy: covered / (pageW * pageH) });
    emitPages.push({
      name,
      width: pageW,
      height: pageH,
      // Within a page, regions are listed by name. Placement order is equally
      // deterministic; a name order makes two packs of the same set diffable
      // even when a part changed size and moved.
      regions: onPage
        .slice()
        .sort((a, b) => (a.region < b.region ? -1 : a.region > b.region ? 1 : 0))
        .map((place) => ({
          name: place.region,
          x: place.x,
          y: place.y,
          width: place.width,
          height: place.height,
          // No trim: `offsets` states the drawing's full size and a zero inset,
          // which is what makes a region's own width/height the attachment's.
          offsetX: 0,
          offsetY: 0,
          originalWidth: place.width,
          originalHeight: place.height,
        })),
    });
  });

  return { pages, placements, atlasText: writeAtlasText(emitPages), padding, shape, candidate: chosen.name };
}
