import { packInputsOf } from '../../support/atlas-fixture-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { optsForFixture } from '../../support/legacy-fixtures.ts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from '../../../src/compile.ts';
import { DEFAULT_PAGE_SIZE, footprintCell, footprintPass } from '../../../src/atlas.ts';
import { POLYPACK_GAIN_SEED, POLYPACK_SEED, polypackShapes } from '../../../fixtures/polypack_shapes.ts';
import { anchorMain } from '../../../tools/pack_anchor.ts';
import { type AnchorSet, type AnchorUnitSpec } from './anchors.ts';
import type { PackerContext } from './context.ts';
import type { checkPolygon } from './polygon.ts';
import type { checkCost } from './cost.ts';

export function checkCandidates(
  { PACK_FIXTURES, inUnits, say }: PackerContext,
  { polyInputs, honestSkeleton, withFootprints, spillInputs, spillSkeleton, areaOfPack, shapeOfPack, polyDir }: ReturnType<typeof checkPolygon>,
  { genRows, replicaShaped, gainShaped, galleryRows, inPackOrder }: ReturnType<typeof checkCost>,
) {
  // --- PK96..PK99: `polygon` as a choice between whole packs (issue #1104) ---
  // Every set this suite packs, under both page edges: the wedge set, the
  // three fixtures, PK86's spill set at --page-size 256, both generated sets
  // and every gallery rig — each packed `rect`, `polygon` under the owned
  // box's anchor alone (`footprintAnchors: 'box'`, the search before #1104),
  // and `polygon` as it packs.
  const polySkeletonOf = (shapes: ReadonlyArray<{ region: string; width: number; height: number; hull: number[] }>): string =>
    JSON.stringify({
      skins: [
        {
          name: 'default',
          attachments: Object.fromEntries(
            shapes.map((sh) => {
              const uvs = sh.hull.map((v, i) => (i % 2 === 0 ? v / sh.width : v / sh.height));
              return [sh.region, { [sh.region]: { type: 'mesh', uvs, hull: uvs.length / 2, triangles: [], vertices: uvs } }];
            }),
          ),
        },
      ],
    });
  const anchorSets: AnchorSet[] = [
    { name: 'wedge set', inputs: polyInputs, skeleton: honestSkeleton, pageSize: DEFAULT_PAGE_SIZE },
    ...PACK_FIXTURES.map(([name, fixture]) => {
      const result = compile(optsForFixture(fixture));
      return { name, inputs: withFootprints(packInputsOf(result.images), result.skeletonText), skeleton: result.skeletonText, pageSize: DEFAULT_PAGE_SIZE };
    }),
    { name: 'PK86 spill set', inputs: spillInputs, skeleton: spillSkeleton, pageSize: 256 },
    { name: genRows[0].what, inputs: replicaShaped, skeleton: polySkeletonOf(polypackShapes(POLYPACK_SEED)), pageSize: DEFAULT_PAGE_SIZE },
    { name: genRows[1].what, inputs: gainShaped, skeleton: polySkeletonOf(polypackShapes(POLYPACK_GAIN_SEED)), pageSize: DEFAULT_PAGE_SIZE },
    ...galleryRows.map((r) => ({ name: `gallery/${r.name}`, inputs: r.inputs, skeleton: r.skeleton, pageSize: DEFAULT_PAGE_SIZE })),
  ];
  // ⚡ Each (set, page edges) row is `anchorRowOf` over values — the pack of
  // one set reads nothing another row wrote — so the rows run as units
  // (issue #1128): in this process at `--jobs 1`, through `inUnits` above it.
  // They come back in this order either way, and the controls below read only
  // what came back.
  const anchorSpecs = anchorSets.flatMap((set) => (['pot', 'free'] as const).map((pageEdges): AnchorUnitSpec => ({ kind: 'anchor-row', set, pageEdges })));
  const anchorRows = inUnits(anchorSpecs);

  // PK96: Σ page area, over every page a pack writes, is never above `rect`'s
  // nor above the owned box's anchor alone on any set — by construction, since
  // both are candidates of the choice — and is below the latter where #1104
  // says it must be: on the replica-shaped set, whose one-anchor pack is the
  // rect pack. The defect it closes is in the population: seed 1105 under
  // `pot`, where the one-anchor pack wrote 8,388,608 texels against rect's
  // 6,291,456.
  const replicaFree = anchorRows.find((r) => r.name === `${genRows[0].what}/free`);
  const sumProbes = [
    ...anchorRows.flatMap((r) => [
      ...(areaOfPack(r.poly) <= areaOfPack(r.rect) ? [] : [`${r.name}: polygon ${shapeOfPack(r.poly)} = ${areaOfPack(r.poly)} is larger than rect ${shapeOfPack(r.rect)} = ${areaOfPack(r.rect)}`]),
      ...(areaOfPack(r.poly) <= areaOfPack(r.box) ? [] : [`${r.name}: polygon ${shapeOfPack(r.poly)} = ${areaOfPack(r.poly)} is larger than the owned box's anchor alone ${shapeOfPack(r.box)} = ${areaOfPack(r.box)}`]),
    ]),
    ...(replicaFree !== undefined && areaOfPack(replicaFree.poly) < areaOfPack(replicaFree.box) ? [] : [`${genRows[0].what}/free: polygon packed no smaller than the owned box's anchor alone, so the second anchor did no work`]),
  ];
  const sumHeld = sumProbes.length === 0;
  const boxOverRect = anchorRows.filter((r) => areaOfPack(r.box) > areaOfPack(r.rect));
  const keptCount = (name: string): number => anchorRows.filter((r) => r.poly.candidate === name).length;
  say(
    'PK96_A_POLYGON_PACK_IS_NEVER_LARGER_IN_PAGE_AREA_THAN_RECT_OR_ONE_ANCHOR_ON_ANY_SET',
    sumHeld,
    probeDetail(
      sumHeld,
      sumProbes,
      `${anchorRows.length} pack(s) over ${anchorSets.length} set(s) under pot and free: kept rect ${keptCount('rect')}, box ${keptCount('box')}, box-else-cell ${keptCount('box-else-cell')}; ` +
        anchorRows.filter((r) => areaOfPack(r.poly) < areaOfPack(r.box)).map((r) => `${r.name} ${areaOfPack(r.box)} -> ${areaOfPack(r.poly)}`).join(', ') +
        `; the owned box's anchor alone larger than rect on ${boxOverRect.map((r) => `${r.name} (${areaOfPack(r.box)} against ${areaOfPack(r.rect)})`).join(', ') || 'none'}`,
    ),
    'issue #1104: no single greedy rule is never-larger — one more candidate position packed the wedge set 7.2 % ' +
      'larger, and a spill\'s first page choosing differently left seed 1105 under pot on two full pages where rect ' +
      'wrote one and a half — so the mode chooses between whole packs on the figure it exists to lower',
  );

  // PK97: the plant. The second anchor dropped — the owned box's anchor alone
  // — puts the replica-shaped set back on the rect pages to the byte, while
  // `polygon` packs it on fewer pages: the control sees the anchor. And the
  // census `tools/pack_anchor.ts` prints, in the tally it reads: one footprint
  // pass of every cell on an empty page of the maximum size refuses candidates
  // for the page edge alone and misses cells a free rectangle held, with the
  // first anchor; with the second, it misses none.
  const replicaShapes = inPackOrder(replicaShaped).map((p) => footprintCell(p.width, p.height, genRows[0].poly.padding, p.footprint));
  const firstBox = footprintPass(replicaShapes, DEFAULT_PAGE_SIZE, DEFAULT_PAGE_SIZE, 'box');
  const firstTwo = footprintPass(replicaShapes, DEFAULT_PAGE_SIZE, DEFAULT_PAGE_SIZE, 'box-else-cell');
  const insetCells = replicaShapes.filter((c) => c.bbox.x !== 0 || c.bbox.y !== 0).length;
  const plantProbes = [
    ...(genRows[0].identical ? [] : [`with the owned box's anchor alone the set packs ${shapeOfPack(genRows[0].box)}, not the rect pack ${shapeOfPack(genRows[0].rect)}`]),
    ...(genRows[0].poly.pages.length < genRows[0].box.pages.length ? [] : [`polygon packs ${shapeOfPack(genRows[0].poly)}, no fewer pages than the owned box's anchor alone (${shapeOfPack(genRows[0].box)})`]),
    ...(firstBox.tally.boxAnchorRefused > 0 && firstBox.tally.missedByAnchor > 0 ? [] : [`the first anchor's pass refused ${firstBox.tally.boxAnchorRefused} candidate(s) for the page edge and missed ${firstBox.tally.missedByAnchor} cell(s), so the census saw nothing to count`]),
    ...(firstTwo.tally.missedByAnchor === 0 && firstTwo.tally.secondAnchorPlaced > 0 ? [] : [`with the second anchor the pass still missed ${firstTwo.tally.missedByAnchor} cell(s) a free rectangle held, placing ${firstTwo.tally.secondAnchorPlaced} at the second`]),
  ];
  const plantSeen = plantProbes.length === 0;
  say(
    'PK97_DROPPING_THE_SECOND_ANCHOR_PUTS_THE_REPLICA_SHAPED_SET_BACK_ON_THE_RECT_PAGES',
    plantSeen,
    probeDetail(
      plantSeen,
      plantProbes,
      `${genRows[0].what}: the owned box's anchor alone ${shapeOfPack(genRows[0].box)}, the rect pack to the byte; polygon ${shapeOfPack(genRows[0].poly)} (${genRows[0].poly.candidate}). ` +
        `One pass of all ${replicaShapes.length} cells (${insetCells} with an inset owned box) on an empty ${DEFAULT_PAGE_SIZE}x${DEFAULT_PAGE_SIZE} page: the first anchor ` +
        `refuses ${firstBox.tally.boxAnchorRefused} candidate(s) for the page edge alone and misses ${firstBox.tally.missedByAnchor} cell(s); with the second, ` +
        `${firstTwo.tally.missedByAnchor} missed, ${firstTwo.tally.secondAnchorPlaced} placed at the second`,
    ),
    'a fix nobody has seen undone is not held: the replica-shaped set is the production rig\'s shape, and on that ' +
      'rig the owned box\'s anchor gave the rect page to the texel — so taking the second anchor away has to give it back',
  );

  // PK98: every sampled texel its own, on every polygon pack above that kept
  // a footprint candidate — PK79's brute force against the hull loops each
  // set's skeleton states (a skeleton written for the generated sets).
  const texelRows = anchorRows.flatMap((r) => (r.texels === null ? [] : [{ name: r.name, reading: r.texels }]));
  const texelProbes = [
    ...texelRows.flatMap((r) => r.reading.wrong.map((w) => `${r.name}: ${w}`)),
    ...(texelRows.some((r) => r.name === `${genRows[0].what}/free`) ? [] : ['the replica-shaped set\'s free pack kept rect, so its two-anchor page was never read']),
  ];
  const texelHeld = texelProbes.length === 0;
  say(
    'PK98_EVERY_REGION_ON_A_KEPT_FOOTPRINT_PACK_KEEPS_THE_TEXELS_IT_DRAWS',
    texelHeld,
    probeDetail(texelHeld, texelProbes, texelRows.map((r) => `${r.name}: ${r.reading.checked} region(s), ${r.reading.texels} texel(s), each its own`).join('; ')),
    'issue #1104: the second anchor is what puts most of a set inside its largest cell\'s rectangle, where a cell drawn ' +
      'whole later could overwrite an earlier region — PK79\'s check on the packs where that happens, not only on its own sets',
  );

  // PK99: determinism. Every polygon pack above made again, and once more
  // from its parts handed over reversed, byte-identical — over a choice that
  // adds a tie (the earlier candidate wins) and a second anchor's tie-break.
  const detProbes = anchorRows.filter((r) => !r.same).map((r) => `${r.name}: the polygon pack made again or from reversed parts DIFFERS`);
  const detHeld = detProbes.length === 0;
  say(
    'PK99_EVERY_POLYGON_PACK_OF_EVERY_SET_IS_BYTE_IDENTICAL_MADE_AGAIN_OR_FROM_REVERSED_PARTS',
    detHeld,
    probeDetail(detHeld, detProbes, `${anchorRows.length} polygon pack(s), each identical made again and from its parts reversed — atlas text and every page's pixels`),
    'A18 compares two compiles byte for byte; a choice between three whole packs is three chances to depend on input order',
  );

  // PK100: the instrument's reaction to a set the packer refuses (issue
  // #1104, the production run). `tools/pack_anchor.ts` over two region sets
  // at --page-size 256, the second holding one region whose cell does not fit
  // the page: the packer refuses that set by name, and the instrument must
  // print it as a REFUSED row carrying the packer's sentence, measure the
  // other, sum over the measured one saying one was refused, and exit 0; over
  // the refused set alone it exits 2. Planted: the refusal let through — the
  // instrument as it was, where one recipe's refusal escaped `map` and the
  // other thirteen printed nothing.
  const square = (w: number, h: number): number[] => [0, 0, w, 0, w, h, 0, h];
  const goodSet = join(polyDir, 'anchor-good.json');
  const badSet = join(polyDir, 'anchor-bad.json');
  writeFileSync(goodSet, JSON.stringify([{ region: 'a', w: 60, h: 40, hull: [30, 4, 56, 36, 4, 36] }, { region: 'b', w: 30, h: 30, hull: square(30, 30) }]));
  writeFileSync(badSet, JSON.stringify([{ region: 'big', w: 300, h: 300, hull: square(300, 300) }, { region: 'c', w: 20, h: 20, hull: square(20, 20) }]));
  const runAnchor = (sets: string[], work: string, refusals: 'row' | 'throw' = 'row'): { code: number | string; out: string[]; err: string[] } => {
    const out: string[] = [];
    const err: string[] = [];
    try {
      const code = anchorMain([...sets.flatMap((p) => ['--regions', p]), '--page-size', '256', '--work', join(polyDir, work)], (l) => out.push(l), (l) => err.push(l), refusals);
      return { code, out, err };
    } catch (e) {
      return { code: `threw ${(e as Error).constructor.name}: ${(e as Error).message.split('\n')[0]}`, out, err };
    }
  };
  const both = runAnchor([goodSet, badSet], 'anchor-both');
  const badOnly = runAnchor([badSet], 'anchor-bad-only');
  const planted = runAnchor([goodSet, badSet], 'anchor-plant', 'throw');
  const refusedLine = both.out.find((l) => l.startsWith('| regions 2 ') && l.includes('REFUSED:')) ?? null;
  const measuredLine = both.out.find((l) => l.startsWith('| regions 1 ') && !l.includes('REFUSED')) ?? null;
  const sumLine = both.out.find((l) => l.startsWith('| **Σ**')) ?? null;
  const anchorProbes = [
    ...(both.code === 0 ? [] : [`two sets, one refused: exit ${String(both.code)}, not 0`]),
    ...(refusedLine !== null && refusedLine.includes('does not fit a 256x256 page') && refusedLine.includes('"big"') ? [] : [`no REFUSED row carrying the packer's sentence for the set holding "big" (${refusedLine ?? 'none'})`]),
    ...(measuredLine !== null ? [] : ['the set the packer accepts was not measured']),
    ...(sumLine !== null && sumLine.includes('over 1 measured set(s); 1 refused') ? [] : [`the Σ row does not say it is over 1 measured set with 1 refused (${sumLine ?? 'none'})`]),
    ...(badOnly.code === 2 ? [] : [`the refused set alone: exit ${String(badOnly.code)}, not 2`]),
    ...(typeof planted.code === 'string' && planted.code.startsWith('threw CompileError') ? [] : [`the plant (refusal let through) did not throw: ${String(planted.code)}`]),
  ];
  const anchorHeld = anchorProbes.length === 0;
  say(
    'PK100_THE_ANCHOR_INSTRUMENT_PRINTS_A_SET_THE_PACKER_REFUSES_AS_A_REFUSED_ROW_AND_MEASURES_THE_REST',
    anchorHeld,
    probeDetail(
      anchorHeld,
      anchorProbes,
      `two sets at --page-size 256: exit ${String(both.code)}; regions 2 REFUSED: ${((refusedLine ?? '').split('REFUSED: ')[1] ?? '').split(' (/')[0]}; Σ row "${(sumLine ?? '').split('|')[1]?.trim() ?? ''}"; ` +
        `the refused set alone exit ${String(badOnly.code)}; planted (the refusal let through): ${String(planted.code).split(' (/')[0]}`,
    ),
    'issue #1104: an instrument that dies on one refused set measures nothing — the production run lost thirteen ' +
      'recipes to one drawing past the page — and the packer\'s refusal is the reason a reader needs, so it is the row',
  );

  return { anchorSpecs };
}
