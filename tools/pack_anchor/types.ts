/**
 * Shared constants and types for `tools/pack_anchor.ts`.
 */
import { FOOTPRINT_ANCHORS, type FootprintAnchors, type PackCandidate, type PassTally } from '../../src/atlas.ts';

export const PACK_ANCHOR_SPEC = 'pack-anchor/1';

/** A refusal about an input — the command exits 2 on it. */
export class AnchorInputError extends Error {}

/** One pack's pages. */
export interface PageSet {
  pages: string;
  area: number;
}

/**
 * A column of the table: one footprint rule alone (`footprintAnchors` set), or
 * `polygon` as it packs — the whole pack of least Σ area among `rect` and
 * `POLYGON_CANDIDATE_RULES` (`packAtlas`).
 */
export type AnchorColumn = FootprintAnchors | 'polygon';
export const ANCHOR_COLUMNS: readonly AnchorColumn[] = [...FOOTPRINT_ANCHORS, 'polygon'];

/** What one edge mode's packs found: `rect`, and every column. */
export interface EdgeRow {
  rect: PageSet;
  polygon: Record<AnchorColumn, PageSet>;
  /** Which whole pack `polygon` kept. */
  kept: PackCandidate;
}

/** Free-list splits over every search a pack ran (`PackOptions.tally`), and what its footprint passes counted. */
export interface SearchCost {
  splits: number;
  tally: PassTally;
}

export interface AnchorRow {
  name: string;
  refused: string | null;
  cells: number;
  meshCells: number;
  /** Cells whose owned box is inset from the cell's corner, in packing order: `[dx, dy]`. */
  insets: Array<[number, number]>;
  /** Regions of the atlas skipped as a later region of a name already packed. */
  duplicates: number;
  firstPass: { refused: number; missed: number; placed: number };
  free: EdgeRow | null;
  pot: EdgeRow | null;
  cost: { rect: SearchCost; polygon: Record<AnchorColumn, SearchCost> } | null;
  deterministic: boolean | null;
  /** `--trace-regions` only (the key is absent without the flag): the set packed with its region-kind regions by their traced contour. */
  traced?: TracedRow;
}

/** One tightness's `polygon` pack with every region-kind region converted in memory (`tracedSet`). */
export interface TracedPack {
  /** Region-kind regions among the set's parts, and how many of them pack by a contour. */
  regionKind: number;
  byContour: number;
  /** Why the others keep their rectangle, by name. */
  refused: Record<string, number>;
  free: PageSet & { kept: PackCandidate };
  pot: PageSet & { kept: PackCandidate };
  /** Both packs made again, and from reversed parts, byte-identical. */
  deterministic: boolean;
}

/** `--trace-regions <tolerance>`: the two tightnesses (`Tightness`) and the mesher's parameters the second ran at. */
export interface TracedRow {
  tolerance: number;
  margin: number;
  maxVertices: number;
  lattice: TracedPack;
  mesher: TracedPack;
}
