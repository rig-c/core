import { packAtlas, type PackInput } from '../../../src/atlas.ts';
import { footprintTexelsWrong } from './footprints.ts';

/** Two packs that are one pack: the same atlas text and every page's pixels. */
function packsSame(a: ReturnType<typeof packAtlas>, b: ReturnType<typeof packAtlas>): boolean {
  return a.atlasText === b.atlasText && a.pages.length === b.pages.length && a.pages.every((p, i) => p.plate.data.every((v, k) => v === b.pages[i].plate.data[k]));
}

/** One set PK96–PK99 pack: values only, so it crosses a process boundary as JSON (issue #1128). */
export interface AnchorSet {
  name: string;
  inputs: PackInput[];
  skeleton: string;
  pageSize: number;
}

/** What a pack is reduced to for PK96–PK99: every page's size and the candidate kept. */
interface PackFigures {
  pages: Array<{ width: number; height: number }>;
  candidate: ReturnType<typeof packAtlas>['candidate'];
}

/** One (set, page edges) row of PK96–PK99, as the controls read it. */
export interface AnchorRow {
  name: string;
  pageEdges: 'pot' | 'free';
  rect: PackFigures;
  box: PackFigures;
  poly: PackFigures;
  same: boolean;
  texels: { checked: number; texels: number; wrong: string[] } | null;
}

/**
 * One row of PK96–PK99 (issue #1104): the set packed `rect`, `polygon` under the
 * owned box's anchor alone, and `polygon` as it packs — made again and from its
 * parts reversed for PK99, and the brute force over the polygon pack for PK98.
 *
 * ⚡ Module-level and over values (issue #1128) so the same code runs in this
 * process at `--jobs 1` and in a unit process above it (`selftestUnit`): it
 * reads nothing but its arguments and the part PNGs their `absPath`s name,
 * writes nothing, records no seeded draw and makes no `validate` call — the
 * three things a child's process would keep from the parent's run state.
 *
 * 🧮 Each row keeps the FIGURES its controls compare — every page's size and
 * the candidate kept — and never a pack's decoded pages (issue #1121): held
 * whole, five packs per set and page edge put about 140 packs of pages in
 * memory at once, the packer suite's +1.3 GB peak. The two readings that need
 * a pack's pixels are taken here, while its pages are still in hand: PK99's
 * sameness, and PK98's brute force over the polygon pack.
 */
export function anchorRowOf(set: AnchorSet, pageEdges: 'pot' | 'free'): AnchorRow {
  const figuresOf = (r: ReturnType<typeof packAtlas>): PackFigures => ({
    pages: r.pages.map((p) => ({ width: p.width, height: p.height })),
    candidate: r.candidate,
  });
  const base = { pageEdges, pageSize: set.pageSize };
  const name = `${set.name}/${pageEdges}`;
  const rect = figuresOf(packAtlas(set.inputs, base));
  const box = figuresOf(packAtlas(set.inputs, { ...base, shape: 'polygon', footprintAnchors: 'box' }));
  const packed = packAtlas(set.inputs, { ...base, shape: 'polygon' });
  const same = packsSame(packed, packAtlas(set.inputs, { ...base, shape: 'polygon' })) && packsSame(packed, packAtlas(set.inputs.slice().reverse(), { ...base, shape: 'polygon' }));
  const texels = packed.candidate === 'rect' ? null : footprintTexelsWrong(packed.pages.map((p) => p.plate), packed.atlasText, set.skeleton, set.inputs, packed.padding);
  return { name, pageEdges, rect, box, poly: figuresOf(packed), same, texels };
}

/** A pack row's unit (issue #1128): the set and the page edges, both values. */
export type AnchorUnitSpec = { kind: 'anchor-row'; set: AnchorSet; pageEdges: 'pot' | 'free' };
