import { packInputsOf } from '../../support/atlas-fixture-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compile } from '../../../src/compile.ts';
import {
  DEFAULT_PAGE_SIZE,
  freePageSearch,
  packAtlas,
  type PackInput,
  emptyTally,
  footprintCell,
  type FootprintAnchors,
  type PassTally,
} from '../../../src/atlas.ts';
import { POLYPACK_GAIN_SEED, POLYPACK_SEED, polypackShapes, writePolypackInputs } from '../../../fixtures/polypack_shapes.ts';
import type { PackerContext } from './context.ts';
import type { checkFreeEdges } from './free-edges.ts';
import type { checkPolygon } from './polygon.ts';

export function checkCost(
  { say }: PackerContext,
  { samePack }: ReturnType<typeof checkFreeEdges>,
  { polyDir, areaOfPack, shapeOfPack, withFootprints }: ReturnType<typeof checkPolygon>,
) {
  // --- PK92..PK95: what the polygon pack costs (issue #1102) -----------------
  // A production rig of 31 meshes packed `polygon` in 1,764 s against `rect`'s
  // 19 s, the same pages. Its silhouette is private; `fixtures/polypack_shapes.ts`
  // generates sets of its size bands and hull-vertex range from a seed. The
  // cost is held as an operation count, not a clock — the tree times nothing
  // in this file (`src/` is clock-free and a timing control would be the one
  // nondeterministic verdict here). The unit is a free-list split: one per
  // cell a rectangle pass places, one per band of every cell a footprint pass
  // places (`PassTally`). Every search a pack runs is rebuilt from the
  // exported search, as PK86 does: the single-page search over every part,
  // and — when the pack spilled — each page's own search over its parts.
  const polyGenDir = join(polyDir, 'polypack');
  const replicaShaped = writePolypackInputs(join(polyGenDir, `seed-${POLYPACK_SEED}`), polypackShapes(POLYPACK_SEED));
  const gainShaped = writePolypackInputs(join(polyGenDir, `seed-${POLYPACK_GAIN_SEED}`), polypackShapes(POLYPACK_GAIN_SEED));
  const inPackOrder = <T extends { region: string; width: number; height: number }>(parts: readonly T[]): T[] =>
    parts.slice().sort((a, b) => Math.max(b.width, b.height) - Math.max(a.width, a.height) || b.width * b.height - a.width * a.height || (a.region < b.region ? -1 : a.region > b.region ? 1 : 0));
  const searchesOf = (inputs: readonly PackInput[], pack: ReturnType<typeof packAtlas>): PackInput[][] =>
    pack.pages.length === 1
      ? [inputs.slice()]
      : [inputs.slice(), ...pack.pages.map((_, i) => inputs.filter((p) => pack.placements.some((pl) => pl.page === i && pl.region === p.region)))];
  type SearchCost = { splits: number; footprintPlaced: number; containmentTests: number; pages: string[] };
  const costOf = (inputs: readonly PackInput[], pack: ReturnType<typeof packAtlas>, shape: 'rect' | 'polygon', options: { stopAtMiss?: boolean; edgeIndex?: boolean; anchors?: FootprintAnchors } = {}): SearchCost => {
    const out: SearchCost = { splits: 0, footprintPlaced: 0, containmentTests: 0, pages: [] };
    for (const set of searchesOf(inputs, pack)) {
      const sorted = inPackOrder(set);
      const cells = sorted.map((p) => ({ w: p.width + 2 * pack.padding, h: p.height + 2 * pack.padding }));
      const shapes = shape === 'polygon' ? sorted.map((p) => footprintCell(p.width, p.height, pack.padding, p.footprint)) : undefined;
      const search = freePageSearch(cells, DEFAULT_PAGE_SIZE, shapes, options);
      out.splits += search.tally.rectPlaced + search.tally.bandSplits;
      out.footprintPlaced += search.tally.footprintPlaced;
      out.containmentTests += search.tally.containmentTests;
      out.pages.push(search.page === null ? 'none' : `${search.page.width}x${search.page.height}@${search.page.rects.map((r) => `${r.x},${r.y}`).join(';')}`);
    }
    return out;
  };
  const genRows = ([['replica-shaped', POLYPACK_SEED, replicaShaped], ['gain-shaped', POLYPACK_GAIN_SEED, gainShaped]] as const).map(([what, seed, inputs]) => {
    const rect = packAtlas(inputs, { pageEdges: 'free' });
    const poly = packAtlas(inputs, { pageEdges: 'free', shape: 'polygon' });
    const again = packAtlas(inputs.slice().reverse(), { pageEdges: 'free', shape: 'polygon' });
    // The owned box's anchor alone — the search before issue #1104, the one
    // the rig this set stands for was packed by (PK97's plant).
    const box = packAtlas(inputs, { pageEdges: 'free', shape: 'polygon', footprintAnchors: 'box' });
    return { what: `${what} set (seed ${seed}, ${inputs.length} meshes)`, inputs, rect, poly, box, same: samePack(poly, again), identical: samePack(rect, box) };
  });

  // PK92: on both generated sets the polygon pack is the rect pack or a
  // smaller one, and deterministic. The replica-shaped set is the shape it
  // stands for under the search the rig was packed by — the owned box's
  // anchor alone, before issue #1104: two pages, the rect pages to the byte,
  // since its largest region's mesh draws a small part of it and that anchor
  // cannot place the region on an empty page (its owned box does not start
  // at its cell's corner). Both sets pack smaller as `polygon` now packs them.
  const genProbes = genRows.flatMap((r) => [
    ...(r.same ? [] : [`${r.what}: the reversed polygon pack DIFFERS`]),
    ...(areaOfPack(r.poly) <= areaOfPack(r.rect) ? [] : [`${r.what}: polygon ${shapeOfPack(r.poly)} is larger than rect ${shapeOfPack(r.rect)}`]),
  ]);
  if (genRows[0].rect.pages.length < 2 || !genRows[0].identical) genProbes.push(`the replica-shaped set did not spill to identical packs under the owned box's anchor alone (rect ${shapeOfPack(genRows[0].rect)}, polygon ${shapeOfPack(genRows[0].box)}), so it is not the shape it stands for`);
  for (const r of genRows) if (areaOfPack(r.poly) >= areaOfPack(r.rect)) genProbes.push(`${r.what} gained nothing (rect ${shapeOfPack(r.rect)}, polygon ${shapeOfPack(r.poly)}), so no footprint pass did work`);
  const genHeld = genProbes.length === 0;
  say(
    'PK92_A_PRODUCTION_SHAPED_SET_PACKS_NO_LARGER_UNDER_POLYGON',
    genHeld,
    probeDetail(
      genHeld,
      genProbes,
      genRows.map((r) => `${r.what}: rect ${shapeOfPack(r.rect)} = ${areaOfPack(r.rect)}, polygon ${shapeOfPack(r.poly)} = ${areaOfPack(r.poly)} (${r.poly.candidate}), the reversed pack identical; the owned box's anchor alone ${shapeOfPack(r.box)} = ${areaOfPack(r.box)}${r.identical ? ', the rect pack to the byte' : ''}`).join('; '),
    ),
    'issue #1102: the set the cost is held on has to be the shape that cost — few regions, a few of them large, a ' +
      'spill — and a pack that moved nothing would hold the cost of a mode doing nothing, so the second set is one it wins on',
  );

  // PK93: the bound, read again for issue #1104. It was ten times rect's
  // splits on a set where every footprint pass was thrown away; with the
  // second anchor the passes place, and `polygon` runs three whole packs
  // (rect, the owned box's anchor, the second anchor) and keeps the smallest.
  // The unit is now every search the pack runs, the spill's assignment pass
  // included (`PackOptions.tally`). The shape that matters is the production
  // rig's — a set that spills under `rect`, where the polygon pack does its
  // work — which this set stands for: measured 13.6x here, and the replica of
  // that rig 14.6–16.4x per rule (so about 18x for the three). Sets that fit
  // one rect page read up to 126x, because rect's one search is cheap there,
  // not because the polygon pack is: the ratio is a ratio to the denominator.
  // 25x sits above the production figures with room and an order of magnitude
  // under the pathology #1102 removed (PK95: about 190x).
  const COST_BOUND = 25;
  const packCost = (inputs: readonly PackInput[], options: Parameters<typeof packAtlas>[1]): { splits: number; tally: PassTally } => {
    const tally = emptyTally();
    packAtlas(inputs.slice(), { ...options, tally });
    return { splits: tally.rectPlaced + tally.bandSplits, tally };
  };
  const rectCost = packCost(replicaShaped, { pageEdges: 'free' });
  const polyCost = packCost(replicaShaped, { pageEdges: 'free', shape: 'polygon' });
  const boundHeld = rectCost.splits > 0 && polyCost.splits <= COST_BOUND * rectCost.splits;
  say(
    'PK93_THE_POLYGON_PACK_OF_A_PRODUCTION_SHAPED_SET_COSTS_WITHIN_TWENTY_FIVE_TIMES_RECT',
    boundHeld,
    `${genRows[0].what}: rect ${rectCost.splits} free-list split(s) over every search its pack ran, polygon ${polyCost.splits} over its three ` +
      `candidate packs (${polyCost.tally.footprintPlaced} cell(s) placed by footprint passes), ${(polyCost.splits / rectCost.splits).toFixed(2)}x; bound ${COST_BOUND}x = ${COST_BOUND * rectCost.splits}`,
    'issue #1102: before it the single-page search ran a full footprint pass at every width although nothing fits, and ' +
      'each one was thrown away — on the rig that was 1,764 s against 19 s; issue #1104: a search that now places costs ' +
      'what placing costs, so the bound is read against the production shape it is for, not the discarded work it was set on',
  );

  // PK94: the savings move no page. On every gallery rig (the seven whose
  // rect bytes `EH06` holds), packed `polygon` on a `free` page, the page and
  // every placement the pack wrote are what the search finds with both savings
  // off — every footprint pass run to its end, every prune scanning the whole
  // free list — and the edge index prunes with fewer containment tests
  // wherever a footprint pass did work. And on the replica-shaped set, whose
  // passes miss, the same with the early stop off.
  const galleryDir = resolve(ROOT, 'gallery');
  const galleryRows = readdirSync(galleryDir)
    .sort()
    .filter((n) => existsSync(join(galleryDir, n, 'rig.json')) && existsSync(join(galleryDir, n, 'motion.json')))
    .map((name) => {
      const result = compile({ rigPath: join(galleryDir, name, 'rig.json'), motionPath: join(galleryDir, name, 'motion.json'), outDir: join(polyGenDir, `gallery-${name}`) });
      const inputs = withFootprints(packInputsOf(result.images), result.skeletonText);
      const pack = packAtlas(inputs, { pageEdges: 'free', shape: 'polygon' });
      // The search of the candidate the pack kept (issue #1104): rect's, or
      // one footprint rule's.
      const kept = pack.candidate === 'rect' ? ('rect' as const) : ('polygon' as const);
      const rule = pack.candidate === 'rect' ? undefined : pack.candidate;
      const on = costOf(inputs, pack, kept, { anchors: rule });
      const off = costOf(inputs, pack, kept, { stopAtMiss: false, edgeIndex: false, anchors: rule });
      const written = `${pack.pages.map((p) => `${p.width}x${p.height}`).join('+')}`;
      return { name, inputs, skeleton: result.skeletonText, pack, on, off, written, meshes: inputs.filter((i) => i.footprint !== undefined).length };
    });
  const replicaBoxOn = costOf(replicaShaped, genRows[0].box, 'polygon', { anchors: 'box' });
  const replicaBoxOff = costOf(replicaShaped, genRows[0].box, 'polygon', { stopAtMiss: false, anchors: 'box' });
  const keepProbes = [
    ...galleryRows.flatMap((r) => [
      ...(r.on.pages.join('|') === r.off.pages.join('|') ? [] : [`gallery/${r.name}: the search with the savings off finds ${r.off.pages.join(' | ')} where the pack's finds ${r.on.pages.join(' | ')}`]),
      ...(r.pack.pages.length === 1 && r.on.pages[0].startsWith(`${r.written}@`) ? [] : [`gallery/${r.name}: the pack wrote ${r.written}, the search finds ${r.on.pages[0]}`]),
      ...(r.off.containmentTests > 0 && r.on.containmentTests >= r.off.containmentTests ? [`gallery/${r.name}: the edge index made ${r.on.containmentTests} containment test(s), the full scan ${r.off.containmentTests}`] : []),
    ]),
    ...(galleryRows.some((r) => r.off.containmentTests > 0) ? [] : ['no gallery rig ran a footprint pass that pruned, so the edge index was never asked']),
    ...(replicaBoxOff.pages.join('|') === replicaBoxOn.pages.join('|') ? [] : [`${genRows[0].what}, the owned box's anchor alone: with the early stop off the searches find ${replicaBoxOff.pages.join(' | ')}`]),
  ];
  const keepHeld = keepProbes.length === 0;
  say(
    'PK94_THE_COST_SAVINGS_MOVE_NO_PAGE_ON_THE_GALLERY_OR_THE_GENERATED_SET',
    keepHeld,
    probeDetail(
      keepHeld,
      keepProbes,
      galleryRows.map((r) => `gallery/${r.name} (${r.meshes} mesh region(s)): ${r.written}, the same with the savings off; containment tests ${r.on.containmentTests} against ${r.off.containmentTests}`).join('; ') +
        `; ${genRows[0].what}, the owned box's anchor alone (every pass missing a cell): the same ${replicaBoxOff.pages.length} search(es) with the early stop off`,
    ),
    'issue #1102: a cost fix is admitted on the argument that no decision changes — the early stop drops only what a ' +
      'page search throws away, the edge index asks the containment test of the only entries that can answer yes — ' +
      'and the argument is held here by the answer it predicts, on every rig whose bytes are already held',
  );

  // PK95: the plant. The replica-shaped set's polygon pack with the early
  // stop off — the code before issue #1102 — makes more free-list splits than
  // the bound allows, so PK93 measures the saving it exists for.
  const replicaOff = packCost(replicaShaped, { pageEdges: 'free', shape: 'polygon', stopAtMiss: false });
  const plantHeld = replicaOff.splits > COST_BOUND * rectCost.splits;
  say(
    'PK95_A_POLYGON_SEARCH_WITHOUT_THE_EARLY_STOP_IS_PAST_THE_BOUND',
    plantHeld,
    `${genRows[0].what}, every footprint pass run to its end: ${replicaOff.splits} free-list split(s) ` +
      `(${replicaOff.tally.footprintPlaced} cell(s) placed by footprint passes) against the bound ${COST_BOUND * rectCost.splits}, ` +
      `${(replicaOff.splits / rectCost.splits).toFixed(1)}x rect`,
    'a bound nobody has seen fail is not a bound: this is the work every width of a search that cannot fit one page ' +
      'did and discarded, measured in the unit PK93 holds',
  );

  return { genRows, replicaShaped, gainShaped, galleryRows, inPackOrder, polyGenDir };
}
