import type { Plate } from '../../tools/plate.ts';

// ---------------------------------------------------------------------------
// packing
// ---------------------------------------------------------------------------

/**
 * What `--page-size` defaults to: the largest edge a page may have.
 *
 * 2048 rather than the Spine packer's 1024, and the corpus is the reason. A
 * ceiling of 1024 refuses four of the thirteen rigs in this repository whose art
 * is on disk — `1-weight-and-mass`'s `ground-bg` is 1251x394 and `6-arcs`'s
 * `platform` is 1064x396, because the shipped examples pack at `scale: 0.5` and
 * the loose sources are twice the packed size. A default that cannot pack the
 * project's own examples is the wrong default.
 *
 * It costs nothing on small rigs: this is a CEILING, and `packAtlas` writes the
 * smallest power-of-two page the set actually fits (a two-part rig gets 1024x256,
 * not 2048x2048). 2048 is also inside every GL implementation's guaranteed
 * maximum texture size that any consumer of a Spine atlas runs on.
 */
export const DEFAULT_PAGE_SIZE = 2048;
/** What `--padding` defaults to. See `extrudeCell` for why it is not 0 and not 1. */
export const DEFAULT_PADDING = 2;

/**
 * What a packed page's edges may be — `--page-edges`. See `packAtlas`, *Page size*.
 *
 * `pot` is the default and the only value until issue #860: both edges are powers
 * of two. `free` lets the width be any whole number of pixels and the height
 * whatever the placement needs. What `free` costs is measured rather than
 * conceded: a region attachment's sampling coordinate stops being exact and moves
 * to `PK05`'s bound of one least significant bit, the bound a mesh already had.
 */
export const PAGE_EDGES = ['pot', 'free'] as const;
export type PageEdges = (typeof PAGE_EDGES)[number];
export const DEFAULT_PAGE_EDGES: PageEdges = 'pot';
/**
 * The step a `free` page's width is tried on: **1, every width** (issue #872).
 * See `smallestFreePageFor` for the search and `packAtlas`, *Page size*, for
 * what it buys.
 *
 * It was 32 until #872, and the grid was the cost. On twelve region sets (two
 * painting rigs and ten production rigs of 20 to 22 parts) the 32-px grid's page
 * was larger than the every-width page on eleven, by up to 11.38 % (P5: 1344x1768
 * against 1427x1495). Finer fixed steps and coarse-to-fine searches were measured
 * against the every-width page too, and none of them is safe: the area as a
 * function of the width has minima one pixel wide, so a step-4 grid refined
 * over ±3 px of its best four widths still misses one (the fetched
 * `5-squash-and-stretch` atlas: 867x415 against 863x415), and the coarse-to-fine
 * search that was exact on all twelve sets missed by 0.82 % on the first
 * held-out atlas it met. Every width is exact by construction; what keeps it
 * cheap is the two bounds `smallestFreePageFor` prunes with, and they are exact
 * too.
 *
 * Kept as a named constant rather than deleted because it is importable, and a
 * reader of the old value should find the new one rather than a missing name.
 */
export const FREE_EDGE_STEP = 1;

/**
 * What a packed region's rectangle may share with its neighbours' — `--pack-shape`
 * (issue #1099, stage 1 of #1093). See `packAtlas`, *`shape: 'polygon'`*.
 *
 * `rect` is the default and is the packer exactly as it was before the option
 * existed: no two cells overlap. `polygon` packs every region whose every
 * attachment is a mesh by that mesh's emitted hull, so two rectangles may
 * overlap where neither region's footprint is; a region attachment's footprint
 * stays its rectangle, because it draws its whole quad.
 */
export const PACK_SHAPES = ['rect', 'polygon'] as const;
export type PackShape = (typeof PACK_SHAPES)[number];
export const DEFAULT_PACK_SHAPE: PackShape = 'rect';

/**
 * Where a `polygon` candidate may put a cell against the free rectangle it is
 * placed in (issue #1104) — `packOnePageByFootprint`, *Candidates*.
 *
 * `box` puts the cell's owned box on the free rectangle's corner — the only
 * rule before #1104. The other three may also put the cell's own corner there
 * (`packOnePageByFootprint`, *Candidates*):
 *
 *   * `box-or-cell` — on every free rectangle;
 *   * `box-else-cell` — only on a free rectangle where the owned box's anchor
 *     would put the cell off the page;
 *   * `best-of` — the footprint pass run with `box` and with `box-or-cell` on
 *     the same page and the better kept (more cells, then the higher bottom
 *     edge, then `box`), as `placePass` keeps the better of `rect` and a
 *     footprint pass.
 *
 * No single rule is never-larger than `box` — `box-or-cell` packs `PK78`'s
 * wedge set 7.2 % larger — so `polygon` does not pick one: it packs the whole
 * set as `rect`, under `box` and under `box-else-cell` and keeps the least Σ
 * page area (`POLYGON_CANDIDATE_RULES`, `packAtlas`). `box-else-cell` is the
 * third candidate on measurement: over 96 packs (seeds 1100–1124, the tree's
 * 21 sets, the wedge and spill sets, `pot` and `free`) the choice with it sums
 * to 212,607,001 texels, with `best-of` 214,407,755 and with `box-or-cell` the
 * same. `best-of` is never worse than `box` on one page, but against
 * `box-else-cell` it gives the smaller pack on 12 of the 27 sets where the two
 * differ and the larger on 15 — neither dominates, and the sum decides.
 *
 * The CLI never sets one rule; `PackOptions.footprintAnchors` is the instrument's and the plant's.
 */
export const FOOTPRINT_ANCHORS = ['box', 'box-or-cell', 'box-else-cell', 'best-of'] as const;
export type FootprintAnchors = (typeof FOOTPRINT_ANCHORS)[number];
/** The rule a footprint search uses when it is given none — `freePageSearch`'s and `footprintPass`'s callers outside `packAtlas`. */
export const DEFAULT_FOOTPRINT_ANCHORS: FootprintAnchors = 'box';
/** The footprint rules `polygon` packs under besides `rect`, in the order a tie goes to (`packAtlas`). */
export const POLYGON_CANDIDATE_RULES: readonly FootprintAnchors[] = ['box', 'box-else-cell'];
/** Which whole pack a `polygon` pack kept: `rect`'s, or one footprint rule's. */
export type PackCandidate = 'rect' | FootprintAnchors;

/**
 * The part of a region its attachments draw, in the region's own texels — x
 * right and y down from the drawing's top-left corner, so `(u · width, v ·
 * height)` for a mesh UV `(u, v)`. Each polygon is a flat `[x0, y0, x1, y1, …]`
 * loop, closed from its last vertex back to its first: a mesh's hull loop, and
 * each of its triangles. Absent on a `PackInput`, the footprint is the whole
 * rectangle, which is what every region attachment's is.
 */
export interface PackFootprint {
  polygons: ReadonlyArray<readonly number[]>;
}

/** The part a page is packed from: its region name and its pixels. */
export interface PackInput {
  region: string;
  /** Absolute path, for the message that names a part the pack could not fit. */
  absPath: string;
  width: number;
  height: number;
  /**
   * Already-drawn pixels (`render --sheet`), used in place of `readPlate(absPath)`
   * when given so an in-memory crop is not written out only to be read back in.
   */
  plate?: Plate;
  /**
   * What the region's attachments draw (`packFootprints`), read only under
   * `shape: 'polygon'`. Absent means the rectangle.
   */
  footprint?: PackFootprint;
}

export interface PackOptions {
  /** Largest page edge. The page actually written is the smallest power of two that holds the pack. */
  pageSize?: number;
  /** Gutter each region reserves on every side. */
  padding?: number;
  /** Page filenames are `<stem>.png`, `<stem>2.png`, … — libgdx's own numbering. */
  pageStem?: string;
  /** What the page's edges may be (default `pot`). See `PAGE_EDGES`. */
  pageEdges?: PageEdges;
  /** What two rectangles may share (default `rect`). See `PACK_SHAPES`. */
  shape?: PackShape;
  /**
   * One footprint rule alone instead of `polygon`'s choice between whole packs
   * (`FOOTPRINT_ANCHORS`) — for `tools/pack_anchor.ts` and the selftest's plant
   * (`PK97`); the CLI never sets it. Absent, `polygon` keeps the least Σ page
   * area of `rect` and `POLYGON_CANDIDATE_RULES`.
   */
  footprintAnchors?: FootprintAnchors;
  /** Where to count what every search the pack runs placed (`PassTally`) — the controls' and the instrument's cost reading. */
  tally?: PassTally;
  /**
   * `false` runs every footprint pass of every search to its end — issue
   * #1102's early stop off, for the selftest's plant (`PK95`) only. The pages are
   * the same either way (`PK94`); only the cost differs.
   */
  stopAtMiss?: boolean;
  /**
   * `false` splits every band of every cell a footprint pass places over the
   * whole free list — issue #1165's partition off (`splitFreeByCell`), for the
   * selftest's plant (`PK106`) only. The pages are the same either way; only
   * the cost differs.
   */
  partition?: boolean;
}

/** Where one region landed. `x`/`y` are the REGION's own corner, not its cell's. */
export interface Placement {
  region: string;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PackedPage {
  /** The page's filename, which is also its name in the atlas text. */
  name: string;
  width: number;
  height: number;
  /** The page's pixels, ready to `writePng`. */
  plate: Plate;
  /** Fraction of the page area the regions themselves cover, 0..1. */
  occupancy: number;
}

export interface PackResult {
  pages: PackedPage[];
  /** Every placement, in the packer's own (sorted) order. */
  placements: Placement[];
  /** The atlas text for the packed pages. */
  atlasText: string;
  padding: number;
  /** The shape the pack was made under — what the `pack:` line's last field states. */
  shape: PackShape;
  /** The whole pack that was kept: `rect` under `shape: 'rect'`, and under `polygon` the candidate of least Σ page area (`packAtlas`). */
  candidate: PackCandidate;
}

/** A free rectangle in the MaxRects free list. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * What a page search's passes placed, by kind — the operation count a search's
 * cost is held by (`PK93`), since a footprint placement splits the free list
 * once per band of what the cell owns and a rectangle placement once.
 */
export interface PassTally {
  /** Cells placed by rectangle passes (`packOnePage`). */
  rectPlaced: number;
  /** Cells placed by footprint passes (`packOnePageByFootprint`). */
  footprintPlaced: number;
  /** Free-list splits the footprint passes made — one per band of every cell they placed (`splitFree`). */
  bandSplits: number;
  /** Containment tests the footprint passes' prune made (`splitFree`). */
  containmentTests: number;
  /**
   * Free-list entries the footprint passes' splits read: the list's length at
   * every band split, and once per placed cell the whole list the partition
   * reads (`splitFreeByCell`) — the work issue #1165 measured, held by `PK106`.
   */
  entriesRead: number;
  /**
   * Free rectangles that held a cell's owned box and were refused as its
   * first-anchor candidate only because the cell, anchored there, would leave
   * the page — at negative x or y, or past the right or bottom edge (issue
   * #1104, `tools/pack_anchor.ts`).
   */
  boxAnchorRefused: number;
  /** Cells a footprint pass missed although some free rectangle held their owned box. */
  missedByAnchor: number;
  /** Cells a footprint pass placed at the second anchor — the cell's own corner on the free rectangle's — under a candidate rule that has one (`FOOTPRINT_ANCHORS`). */
  secondAnchorPlaced: number;
}

/** A tally with nothing counted. */
export function emptyTally(): PassTally {
  return { rectPlaced: 0, footprintPlaced: 0, bandSplits: 0, containmentTests: 0, entriesRead: 0, boxAnchorRefused: 0, missedByAnchor: 0, secondAnchorPlaced: 0 };
}
