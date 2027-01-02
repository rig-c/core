/**
 * Packing measurement and `--trace-regions` evaluation for `tools/pack_anchor.ts`.
 */
import {
  emptyTally,
  footprintCell,
  footprintPass,
  packAtlas,
  type PackCandidate,
  type PackInput,
  type PackResult,
  type PageEdges,
  type PassTally,
} from '../../src/atlas.ts';
import { CompileError } from '../../src/errors.ts';
import { CONTOUR_GENERATOR_DEFAULTS, tracedSet, type Tightness, type TracedSet } from '../trace_footprint.ts';
import {
  ANCHOR_COLUMNS,
  AnchorInputError,
  type AnchorColumn,
  type AnchorRow,
  type EdgeRow,
  type PageSet,
  type SearchCost,
  type TracedPack,
  type TracedRow,
} from './types.ts';

/** The packer's own order (`packOrder` in src/atlas.ts): longest side, then area, then name. */
function inPackOrder(parts: readonly PackInput[]): PackInput[] {
  return parts
    .slice()
    .sort((a, b) => Math.max(b.width, b.height) - Math.max(a.width, a.height) || b.width * b.height - a.width * a.height || (a.region < b.region ? -1 : a.region > b.region ? 1 : 0));
}

function pageSet(pack: PackResult): PageSet {
  return { pages: pack.pages.map((p) => `${p.width}x${p.height}`).join('+'), area: pack.pages.reduce((n, p) => n + p.width * p.height, 0) };
}

function samePack(a: PackResult, b: PackResult): boolean {
  if (a.atlasText !== b.atlasText || a.pages.length !== b.pages.length) return false;
  return a.pages.every((p, i) => p.plate.data.length === b.pages[i].plate.data.length && p.plate.data.every((v, k) => v === b.pages[i].plate.data[k]));
}

function costOfTally(tally: PassTally): SearchCost {
  return { splits: tally.rectPlaced + tally.bandSplits, tally };
}

export function refusedRow(name: string, why: string): AnchorRow {
  return { name, refused: why, cells: 0, meshCells: 0, insets: [], duplicates: 0, firstPass: { refused: 0, missed: 0, placed: 0 }, free: null, pot: null, cost: null, deterministic: null };
}

/** The row for one set of pack inputs. */
export function anchorRow(name: string, inputs: readonly PackInput[], padding: number, pageSize: number, duplicates = 0): AnchorRow {
  const sorted = inPackOrder(inputs);
  const shapes = sorted.map((p) => footprintCell(p.width, p.height, padding, p.footprint));
  const insets: Array<[number, number]> = [];
  for (const s of shapes) if (s.bbox.x !== 0 || s.bbox.y !== 0) insets.push([s.bbox.x, s.bbox.y]);
  const first = footprintPass(shapes, pageSize, pageSize, 'box');
  let deterministic = true;
  const costs = { rect: emptyTally(), polygon: {} as Record<AnchorColumn, PassTally> };
  const edgeRow = (pageEdges: PageEdges): EdgeRow => {
    const base = { pageEdges, padding, pageSize };
    const counted = pageEdges === 'free';
    const rect = packAtlas(inputs.slice(), { ...base, ...(counted ? { tally: costs.rect } : {}) });
    const sets = {} as Record<AnchorColumn, PageSet>;
    let kept: PackCandidate = 'rect';
    for (const column of ANCHOR_COLUMNS) {
      const opts = { ...base, shape: 'polygon' as const, ...(column === 'polygon' ? {} : { footprintAnchors: column }) };
      const tally = emptyTally();
      const pack = packAtlas(inputs.slice(), { ...opts, ...(counted ? { tally } : {}) });
      if (counted) costs.polygon[column] = tally;
      if (!samePack(pack, packAtlas(inputs.slice(), opts)) || !samePack(pack, packAtlas(inputs.slice().reverse(), opts))) deterministic = false;
      sets[column] = pageSet(pack);
      if (column === 'polygon') kept = pack.candidate;
    }
    return { rect: pageSet(rect), polygon: sets, kept };
  };
  const free = edgeRow('free');
  const pot = edgeRow('pot');
  const polygonCost = {} as Record<AnchorColumn, SearchCost>;
  for (const column of ANCHOR_COLUMNS) polygonCost[column] = costOfTally(costs.polygon[column]);
  return {
    name,
    refused: null,
    cells: shapes.length,
    meshCells: shapes.filter((s) => !s.whole).length,
    insets,
    duplicates,
    firstPass: { refused: first.tally.boxAnchorRefused, missed: first.tally.missedByAnchor, placed: first.rects.filter((r) => r !== null).length },
    free,
    pot,
    cost: { rect: costOfTally(costs.rect), polygon: polygonCost },
    deterministic,
  };
}

/**
 * A set's row, or its REFUSED row when the packer refuses the set — the
 * packer's sentence as the reason. `refusals: 'throw'` lets the refusal
 * escape instead, which is the selftest's plant (`PK100`) and nothing else.
 */
export function measuredRow(name: string, inputs: () => readonly PackInput[], padding: number, pageSize: number, duplicates = 0, refusals: 'row' | 'throw' = 'row'): AnchorRow {
  try {
    return anchorRow(name, inputs(), padding, pageSize, duplicates);
  } catch (err) {
    if (refusals === 'row' && (err instanceof CompileError || err instanceof AnchorInputError)) return refusedRow(name, err.message);
    throw err;
  }
}

/**
 * A set's parts with every region-kind region traced and converted in memory
 * (`tracedSet`) and every other region's footprint as `packFootprints` reads it.
 * Note: callers such as `PK101`–`PK104` pass an empty `scales` map expecting
 * scale 1 when absent.
 */
export function tracedInputs(
  inputs: readonly PackInput[],
  skeletonText: string,
  scales: ReadonlyMap<string, number>,
  tightness: Tightness,
  drop = false,
): { parts: PackInput[]; traced: TracedSet } {
  const traced = tracedSet(
    skeletonText,
    inputs.map((p) => ({ region: p.region, absPath: p.absPath, width: p.width, height: p.height, pageScale: scales.get(p.region) ?? 1 })),
    tightness,
    drop,
  );
  const parts = inputs.map((p): PackInput => {
    const footprint = traced.footprints.get(p.region) ?? undefined;
    const bare = { region: p.region, absPath: p.absPath, width: p.width, height: p.height };
    return footprint === undefined ? bare : { ...bare, footprint };
  });
  return { parts, traced };
}

/** One tightness's `polygon` packs of a set's `tracedInputs`, under both page edges. */
export function tracedPack(
  inputs: readonly PackInput[],
  skeletonText: string,
  scales: ReadonlyMap<string, number>,
  tightness: Tightness,
  padding: number,
  pageSize: number,
  drop = false,
): TracedPack {
  const { parts, traced } = tracedInputs(inputs, skeletonText, scales, tightness, drop);
  let deterministic = true;
  const edge = (pageEdges: PageEdges): PageSet & { kept: PackCandidate } => {
    const opts = { pageEdges, padding, pageSize, shape: 'polygon' as const };
    const pack = packAtlas(parts.slice(), opts);
    if (!samePack(pack, packAtlas(parts.slice(), opts)) || !samePack(pack, packAtlas(parts.slice().reverse(), opts))) deterministic = false;
    return { ...pageSet(pack), kept: pack.candidate };
  };
  const free = edge('free');
  const pot = edge('pot');
  return { regionKind: traced.regionKind, byContour: traced.byContour, refused: traced.refused, free, pot, deterministic };
}

/** Both tightnesses of a built set, the mesher's at `tolerance`; the seconds each took go to `warn`. */
export function tracedRow(
  name: string,
  inputs: readonly PackInput[],
  skeletonText: string,
  scales: ReadonlyMap<string, number>,
  tolerance: number,
  padding: number,
  pageSize: number,
  warn: (line: string) => void = () => {},
): TracedRow {
  const t0 = performance.now();
  const lattice = tracedPack(inputs, skeletonText, scales, { kind: 'lattice' }, padding, pageSize);
  const t1 = performance.now();
  const mesher = tracedPack(inputs, skeletonText, scales, { kind: 'mesher', tolerance }, padding, pageSize);
  const t2 = performance.now();
  warn(`pack_anchor: ${name} traced:0 ${((t1 - t0) / 1000).toFixed(1)} s, traced:t=${tolerance} ${((t2 - t1) / 1000).toFixed(1)} s`);
  return { tolerance, margin: CONTOUR_GENERATOR_DEFAULTS.margin, maxVertices: CONTOUR_GENERATOR_DEFAULTS.maxVertices, lattice, mesher };
}
