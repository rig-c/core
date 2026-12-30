import { packInputsOf } from '../../support/atlas-fixture-probes.ts';
import { refusalOf } from '../../support/build-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { ROOT } from '../../support/root.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { optsForFixture } from '../../support/legacy-fixtures.ts';
import { buildRootIn } from '../../support/omission-builds.ts';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from '../../../src/compile.ts';
import {
  DEFAULT_PADDING,
  freePageSearch,
  packAtlas,
  type PackInput,
  FOOTPRINT_SLACK,
  footprintCell,
  packFootprints,
} from '../../../src/atlas.ts';
import { Plate, readPlate } from '../../../tools/plate.ts';
import { footprintTexelsWrong, packedFootprintFindings, type Texel2, loopDistance } from './footprints.ts';
import type { PackerContext } from './context.ts';
import type { checkFreeEdges } from './free-edges.ts';

/** PK78–PK86 build polygon fixtures reused by the later search and anchor checks. */
export function checkPolygon(
  { PACK_FIXTURES, say, OVERLAY }: PackerContext,
  { samePack, freeInputs, edgesBase }: ReturnType<typeof checkFreeEdges>,
) {
  // The default is untouched — every control above packs `rect`, and EH06 holds
  // the gallery's bytes — so these hold the opt-in. A set is built here whose
  // two answers are far apart: a 200x200 wedge whose mesh draws its upper-left
  // half, four 50x50 tiles, and a 40x40 gem whose mesh draws a diamond in its
  // middle (so its cell reaches past what it owns, over its neighbours). The
  // skeleton beside it is a minimal Spine file naming each part, so the
  // footprints come out of `packFootprints` exactly as a build's do, and the
  // checks read them back with their own reader (`drawnLoops`).
  const polyDir = mkdtempSync(join(harnessTemp(), 'rigc-polygon-pack-'));
  const polyPart = (region: string, width: number, height: number, draws: (x: number, y: number) => boolean, n: number): PackInput => {
    const plate = new Plate(width, height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) plate.set(x, y, draws(x, y) ? [(x * 7 + n * 40) % 256, (y * 5 + n * 70) % 256, (x ^ y) % 256, 255] : [0, 0, 0, 0]);
    }
    const absPath = join(polyDir, `${region}.png`);
    plate.writePng(absPath);
    return { region, absPath, width, height };
  };
  const polyParts = [
    polyPart('wedge', 200, 200, (x, y) => x + y < 200, 0),
    ...['a', 'b', 'c', 'd'].map((s, i) => polyPart(`tile_${s}`, 50, 50, () => true, i + 1)),
    polyPart('gem', 40, 40, (x, y) => Math.abs(x - 20) + Math.abs(y - 20) < 10, 6),
  ];
  const polySkeleton = (wedgeUvs: number[]): string =>
    JSON.stringify({
      skins: [
        {
          name: 'default',
          attachments: {
            w: { wedge: { type: 'mesh', uvs: wedgeUvs, hull: wedgeUvs.length / 2, triangles: [0, 1, 2], vertices: wedgeUvs } },
            g: { gem: { type: 'mesh', uvs: [0.5, 0.25, 0.75, 0.5, 0.5, 0.75, 0.25, 0.5], hull: 4, triangles: [0, 1, 2, 0, 2, 3], vertices: [0, 0, 0, 0, 0, 0, 0, 0] } },
            ta: { tile_a: {} },
            tb: { tile_b: {} },
            tc: { tile_c: {} },
            td: { tile_d: {} },
          },
        },
      ],
    });
  const WEDGE = [0, 0, 1, 0, 0, 1];
  const honestSkeleton = polySkeleton(WEDGE);
  const withFootprints = (inputs: readonly PackInput[], skeletonText: string): PackInput[] => {
    const sizes = new Map(inputs.map((p) => [p.region, { width: p.width, height: p.height }]));
    const feet = packFootprints(skeletonText, (region) => sizes.get(region));
    return inputs.map((p) => {
      const f = feet.get(p.region) ?? undefined;
      return f === undefined ? { ...p } : { ...p, footprint: f };
    });
  };
  const polyInputs = withFootprints(polyParts, honestSkeleton);
  const shapeOfPack = (r: { pages: ReadonlyArray<{ width: number; height: number }> }): string => r.pages.map((p) => `${p.width}x${p.height}`).join('+');
  const areaOfPack = (r: { pages: ReadonlyArray<{ width: number; height: number }> }): number => r.pages.reduce((n, p) => n + p.width * p.height, 0);

  // PK78: determinism, and the gain it is determinism OF. Two packs of the set,
  // the second handed its parts reversed, under both page edges; and against
  // each the `rect` pack of the same parts, which the polygon page must not
  // exceed on any set and must beat on this one — a mode that never moved a
  // region would be determinism over nothing.
  const polyRows = (['pot', 'free'] as const).map((pageEdges) => {
    const a = packAtlas(polyInputs, { pageEdges, shape: 'polygon' });
    const b = packAtlas(polyInputs.slice().reverse(), { pageEdges, shape: 'polygon' });
    const rect = packAtlas(polyInputs, { pageEdges, shape: 'rect' });
    return { pageEdges, a, rect, same: samePack(a, b) };
  });
  const fixtureRows = PACK_FIXTURES.flatMap(([name, fixture]) => {
    const result = compile(optsForFixture(fixture));
    const inputs = withFootprints(packInputsOf(result.images), result.skeletonText);
    return (['pot', 'free'] as const).map((pageEdges) => {
      const poly = packAtlas(inputs, { pageEdges, shape: 'polygon' });
      const again = packAtlas(inputs.slice().reverse(), { pageEdges, shape: 'polygon' });
      const rect = packAtlas(inputs, { pageEdges });
      return { name: `${name}/${pageEdges}`, poly, rect, same: samePack(poly, again), meshes: inputs.filter((i) => i.footprint !== undefined).length };
    });
  });
  say(
    'PK78_TWO_POLYGON_PACKS_ARE_BYTE_IDENTICAL_AND_NONE_IS_LARGER_THAN_THE_RECT_PACK',
    polyRows.every((r) => r.same && areaOfPack(r.a) < areaOfPack(r.rect)) &&
      fixtureRows.every((r) => r.same && areaOfPack(r.poly) <= areaOfPack(r.rect)),
    polyRows
      .map((r) => `wedge set/${r.pageEdges}: polygon ${shapeOfPack(r.a)} against rect ${shapeOfPack(r.rect)}, ${r.same ? 'the reversed pack identical' : 'the reversed pack DIFFERENT'}`)
      .concat(fixtureRows.map((r) => `${r.name} (${r.meshes} mesh region(s)): polygon ${shapeOfPack(r.poly)} against rect ${shapeOfPack(r.rect)}, ${r.same ? 'identical' : 'DIFFERENT'} reversed`))
      .join('; '),
    'issue #1099: A18 compares two compiles byte for byte, and the footprint pass adds a free list split by masks; ' +
      'and the mode is opt-in on the promise that it never costs a page — each pass is run against the rectangle ' +
      'pass on the same page and the better kept, so a larger polygon page is a broken promise, not a trade',
  );

  // PK79: losslessness where the mode can lose it. Every region's texels
  // within one texel of what it draws are its own, on every polygon pack above —
  // the reach of a bilinear tap anywhere inside the footprint. Planted: the
  // same placements drawn by a packer that lets a later cell overwrite an
  // earlier region (every cell whole, in packing order — the first pass alone),
  // which the gem's cell, reaching past its diamond, does over a tile it was
  // placed beside.
  const polyFree = polyRows[1].a;
  const naivePages = (r: ReturnType<typeof packAtlas>, inputs: readonly PackInput[]): Plate[] =>
    r.pages.map((page, index) => {
      const plate = new Plate(page.width, page.height);
      for (const place of r.placements.filter((p) => p.page === index)) {
        const input = inputs.find((i) => i.region === place.region);
        if (input === undefined) continue;
        const source = readPlate(input.absPath);
        for (let cy = 0; cy < source.height + 2 * r.padding; cy++) {
          for (let cx = 0; cx < source.width + 2 * r.padding; cx++) {
            const sx = Math.max(0, Math.min(source.width - 1, cx - r.padding));
            const sy = Math.max(0, Math.min(source.height - 1, cy - r.padding));
            plate.set(place.x - r.padding + cx, place.y - r.padding + cy, source.get(sx, sy));
          }
        }
      }
      return plate;
    });
  const ownRows = [
    ...polyRows.map((r) => ({ name: `wedge set/${r.pageEdges}`, pack: r.a, skeleton: honestSkeleton, inputs: polyInputs })),
    ...PACK_FIXTURES.map(([name, fixture]) => {
      const result = compile(optsForFixture(fixture));
      const inputs = withFootprints(packInputsOf(result.images), result.skeletonText);
      return { name: `${name}/free`, pack: packAtlas(inputs, { pageEdges: 'free', shape: 'polygon' }), skeleton: result.skeletonText, inputs };
    }),
  ].map((row) => ({ ...row, reading: footprintTexelsWrong(row.pack.pages.map((p) => p.plate), row.pack.atlasText, row.skeleton, row.inputs, row.pack.padding) }));
  const ownWrong = ownRows.flatMap((r) => r.reading.wrong.map((w) => `${r.name}: ${w}`));
  const naive = footprintTexelsWrong(naivePages(polyFree, polyInputs), polyFree.atlasText, honestSkeleton, polyInputs, polyFree.padding);
  const ownProbes = [
    ...ownWrong,
    ...(naive.wrong.length === 0 ? ['the later-wins plant overwrote no region the check could see'] : []),
  ];
  const ownHeld = ownProbes.length === 0;
  say(
    'PK79_EVERY_REGION_ON_A_POLYGON_PAGE_KEEPS_THE_TEXELS_IT_DRAWS',
    ownHeld,
    probeDetail(
      ownHeld,
      ownProbes,
      ownRows.map((r) => `${r.name}: ${r.reading.checked} region(s), ${r.reading.texels} texel(s) within reach of a footprint, each its own`).join('; ') +
        `; planted later-wins drawing of wedge set/free: ${naive.wrong.length} region(s) named — ${naive.wrong.slice(0, 2).join('; ')}`,
    ),
    'issue #1099: under `polygon` two cells may overlap, so the page can no longer be lifted back region by region ' +
      '(PK02) — what is left of losslessness is that no texel a region can sample is anybody else\'s, and a drawing ' +
      'order that let the later cell win would break exactly that while every placement stayed legal',
  );

  // PK80: the footprint check, and the plant it exists for. The honest packs
  // above hold no two footprints that meet or come within the padding, with
  // their rectangles overlapping (that is the mode). Planted: the wedge handed
  // to the packer as drawing only its corner — a footprint smaller than its
  // hull, the alpha contour's mistake the card rejects — so tiles land inside
  // the hull the file's UVs state, and the check names the wedge and a tile.
  const understated = withFootprints(polyParts, polySkeleton([0, 0, 0.5, 0, 0, 0.5]));
  const plantPack = packAtlas(understated, { pageEdges: 'free', shape: 'polygon' });
  const honestReadings = ownRows.map((r) => ({ name: r.name, reading: packedFootprintFindings(r.pack.atlasText, r.skeleton, r.pack.padding) }));
  const plantReading = packedFootprintFindings(plantPack.atlasText, honestSkeleton, plantPack.padding);
  const hullProbes = [
    ...honestReadings.flatMap((r) => r.reading.findings.map((f) => `${r.name}: ${f}`)),
    ...(honestReadings[1].reading.rectanglesOverlapping === 0 ? ['the honest wedge set overlaps no two rectangles, so the check had no mode to hold'] : []),
    ...(plantReading.findings.some((f) => f.includes('"wedge"') && f.includes('"tile_') && f.includes('meet')) ? [] : [`the understated wedge was not named: ${JSON.stringify(plantReading.findings.slice(0, 2))}`]),
  ];
  const hullHeld = hullProbes.length === 0;
  say(
    'PK80_A_NEIGHBOUR_INSIDE_A_HULL_IS_NAMED_BY_THE_FOOTPRINT_CHECK',
    hullHeld,
    probeDetail(
      hullHeld,
      hullProbes,
      honestReadings.map((r) => `${r.name}: ${r.reading.pairs} pair(s), ${r.reading.rectanglesOverlapping} with rectangles overlapping, none of whose footprints meet`).join('; ') +
        `; planted wedge footprint at a quarter of its hull: ${plantReading.findings.length} finding(s) — ${plantReading.findings[0] ?? 'none'}`,
    ),
    'issue #1099: the hull is the honest boundary because a mesh samples every texel its triangles cover, ' +
      'transparent ones included; a packer that trusted anything smaller would draw a neighbour into the mesh, and ' +
      'the check the gate will make (A49, the second landing) has to see it from the files alone',
  );

  // PK81: the padding between footprints. Each footprint keeps `padding` of its
  // own, so two are at least twice that apart — today's rule between two
  // rectangles. Planted: the same parts packed by a footprint test that drops
  // the padding (packed at `--padding 0`) and read against the padding 2 the
  // honest pack states.
  const unpadded = packAtlas(polyInputs, { pageEdges: 'free', shape: 'polygon', padding: 0 });
  const unpaddedReading = packedFootprintFindings(unpadded.atlasText, honestSkeleton, DEFAULT_PADDING);
  const closest = Math.min(...honestReadings.map((r) => r.reading.closest));
  const padProbes = [
    ...(closest >= 2 * DEFAULT_PADDING ? [] : [`two honest footprints are ${closest.toFixed(4)} texels apart, under twice the padding`]),
    ...(unpaddedReading.findings.some((f) => f.includes(`closer than the padding ${DEFAULT_PADDING}`) || f.includes('meet')) ? [] : ['the unpadded pack was not named']),
  ];
  const padHeld = padProbes.length === 0;
  say(
    'PK81_FOOTPRINTS_KEEP_TWICE_THE_PADDING_APART',
    padHeld,
    probeDetail(
      padHeld,
      padProbes,
      `closest two footprints over ${honestReadings.length} polygon pack(s): ${closest.toFixed(4)} texels at --padding ${DEFAULT_PADDING}; ` +
        `planted padding-free footprint test: ${unpaddedReading.findings.length} finding(s) — ${unpaddedReading.findings[0] ?? 'none'}`,
    ),
    'issue #1099: the padding is what the edge extension and a bilinear tap are given room in, and the card keeps it ' +
      'between footprints as it is kept between rectangles; a footprint test that forgot it would put two drawings ' +
      'within one tap of each other while every hull stayed clear',
  );

  // PK82: a pack with nothing to gain is the rect pack, byte for byte — the
  // three 300x300 parts of PK70, the same three with the first drawn by a mesh
  // whose hull is its whole rectangle, and the overlay fixture's parts with
  // every footprint stripped, under both page edges.
  const fullHull = freeInputs.map((input, i) => (i === 0 ? { ...input, footprint: { polygons: [[0, 0, input.width, 0, input.width, input.height, 0, input.height]] } } : input));
  const rectOnly = [
    ['three-part set', freeInputs],
    ['three-part set, one hull its whole rectangle', fullHull],
    ['overlay fixture, no footprint', packInputsOf(compile(optsForFixture(OVERLAY)).images)],
  ] as const;
  const sameRows = rectOnly.flatMap(([what, inputs]) =>
    (['pot', 'free'] as const).map((pageEdges) => {
      const rect = packAtlas(inputs, { pageEdges });
      const poly = packAtlas(inputs, { pageEdges, shape: 'polygon' });
      return { what: `${what}/${pageEdges}`, same: samePack(rect, poly), shape: shapeOfPack(rect) };
    }),
  );
  say(
    'PK82_A_PACK_WITH_NO_MESH_FOOTPRINT_IS_THE_SAME_UNDER_BOTH_SHAPES',
    sameRows.every((r) => r.same),
    sameRows.map((r) => `${r.what} (${r.shape}): ${r.same ? 'atlas text and page pixels identical' : 'DIFFERENT'}`).join('; '),
    'issue #1099: a rectangle footprint is the cell, so the footprint test between two of them is today\'s test and ' +
      'the pass must make today\'s decisions — a rig with no mesh that moved under `polygon` would be a second packer ' +
      'wearing the first one\'s name',
  );

  // PK83: the pack line names the mode at its end, under both shapes, through
  // the CLI — appended after `page edges free` when that is set, because a
  // reader takes the line whole — and a polygon build passes A18 on its packed
  // atlas, the second independent compile+pack.
  const lineOf = (run: { stdout: string }): string => run.stdout.split('\n').find((line) => line.includes('  pack: ')) ?? '(no pack line)';
  const meshBase = ['build', '--rig', OVERLAY.rigPath, '--motion', OVERLAY.motionPath, ...(OVERLAY.manifestPath === undefined ? [] : ['--manifest', OVERLAY.manifestPath]), '--out', join(buildRootIn(OVERLAY.dir, 'rigc-polygon-pack-'), 'cli')];
  const lineRuns = [
    ['--pack', runCli([...edgesBase, '--pack']), /, padding \d+, shape rect$/],
    ['--pack --pack-shape rect', runCli([...edgesBase, '--pack', '--pack-shape', 'rect']), /, padding \d+, shape rect$/],
    ['--pack --pack-shape polygon', runCli([...meshBase, '--pack', '--pack-shape', 'polygon']), /, padding \d+, shape polygon$/],
    ['--pack --page-edges free --pack-shape polygon', runCli([...meshBase, '--pack', '--page-edges', 'free', '--pack-shape', 'polygon']), /, padding \d+, page edges free, shape polygon$/],
  ] as const;
  const lineProbes = lineRuns.flatMap(([flags, run, want]) => {
    const line = lineOf(run).trimEnd();
    const a18 = run.stdout.split('\n').filter((l) => l.includes('A18_DETERMINISTIC_EMIT'));
    return [
      ...(run.status === 0 ? [] : [`${flags} exited ${String(run.status)}: ${run.stderr.split('\n')[0]}`]),
      ...(want.test(line) ? [] : [`${flags}: the pack line is ${JSON.stringify(line)}`]),
      ...(a18.length === 2 && a18.every((l) => l.includes('PASS')) ? [] : [`${flags}: A18 rows ${JSON.stringify(a18.map((l) => l.trim()))}`]),
    ];
  });
  const lineHeld = lineProbes.length === 0;
  say(
    'PK83_THE_PACK_LINE_ENDS_WITH_THE_SHAPE_UNDER_BOTH_SHAPES',
    lineHeld,
    probeDetail(lineHeld, lineProbes, lineRuns.map(([flags, run]) => `${flags}: ${lineOf(run).trim()}`).join('; ') + '; A18 PASS on both gates of each'),
    'issue #1099: rig-parts reads the pack line whole (`CHECK_PACK_LINE_READS`), so the field is appended rather ' +
      'than inserted, and it is printed under the default too, so a reader never infers the mode from an absent word',
  );

  // PK84: the flag is refused by name at both doors, as `--page-edges` is.
  const shapeTypo = runCli([...edgesBase, '--pack', '--pack-shape', 'poly']);
  const shapeUnpacked = runCli([...edgesBase, '--pack-shape', 'polygon']);
  const shapeApi = refusalOf(() => packAtlas(freeInputs, { shape: 'poly' as 'rect' }));
  const shapeProbes = [
    shapeTypo.status === 2 && shapeTypo.stderr.includes('--pack-shape "poly"') && shapeTypo.stderr.includes('rect, polygon')
      ? null
      : `--pack-shape poly exited ${String(shapeTypo.status)}: ${shapeTypo.stderr.split('\n')[0]}`,
    shapeUnpacked.status === 2 && shapeUnpacked.stderr.includes('--pack-shape only means something with --pack')
      ? null
      : `--pack-shape without --pack exited ${String(shapeUnpacked.status)}: ${shapeUnpacked.stderr.split('\n')[0]}`,
    shapeApi !== null && shapeApi.includes('"poly"') && shapeApi.includes('rect, polygon') ? null : `packAtlas said: ${String(shapeApi)}`,
  ].filter((m): m is string => m !== null);
  const shapeHeld = shapeProbes.length === 0;
  say(
    'PK84_PACK_SHAPE_IS_REFUSED_BY_NAME_UNKNOWN_OR_WITHOUT_PACK',
    shapeHeld,
    probeDetail(shapeHeld, shapeProbes, `${shapeTypo.stderr.split('\n')[0]} (exit ${String(shapeTypo.status)}); ${shapeUnpacked.stderr.split('\n')[0]} (exit ${String(shapeUnpacked.status)}); packAtlas: ${String(shapeApi)}`),
    'a typo that fell back to `rect` would hand the caller who asked for the denser page the looser one, green, and ' +
      'a shape given without a pack would be a flag that did nothing',
  );

  // PK85: the footprint set is exact where the coordinates are, and rounds only
  // outward where they are not. `footprintCell` against a brute-force reference
  // — a texel is owned when its square grown by `reach` meets the CLOSED
  // polygon — on dyadic polygons, where every double in both is exact: a wedge
  // whose edge runs through texel corners, a diamond, an inset rectangle whose
  // edges sit exactly `reach` from a row of texels, and the whole rectangle,
  // which must come back as the cell itself. Then a polygon with 7-decimal UVs,
  // as `skeleton.json` writes them, where the set may only grow. The planted
  // reference treats contact as apart (the OPEN polygon), and must disagree on
  // the inset rectangle — so the reference can tell the reading that lets two
  // footprints touch.
  const PROBE_W = 16;
  const PROBE_H = 12;
  const reachOf = Math.max(DEFAULT_PADDING, 1);
  const probeCell = { w: PROBE_W + 2 * DEFAULT_PADDING, h: PROBE_H + 2 * DEFAULT_PADDING };
  const referenceSet = (polygon: number[]): Uint8Array => {
    const loop: Texel2[] = [];
    for (let i = 0; i < polygon.length; i += 2) loop.push([polygon[i] + DEFAULT_PADDING, polygon[i + 1] + DEFAULT_PADDING]);
    const set = new Uint8Array(probeCell.w * probeCell.h);
    for (let y = 0; y < probeCell.h; y++) {
      for (let x = 0; x < probeCell.w; x++) {
        const box: Texel2[] = [[x - reachOf, y - reachOf], [x + 1 + reachOf, y - reachOf], [x + 1 + reachOf, y + 1 + reachOf], [x - reachOf, y + 1 + reachOf]];
        set[y * probeCell.w + x] = loopDistance(box, loop) === 0 ? 1 : 0;
      }
    }
    return set;
  };
  // The planted reading, for an axis-aligned rectangle only: owned when the
  // grown square and the rectangle share INTERIOR — strict inequalities, so a
  // square that only touches the rectangle is apart.
  const openRectSet = ([x0, y0, x1, y1]: [number, number, number, number]): Uint8Array => {
    const set = new Uint8Array(probeCell.w * probeCell.h);
    for (let y = 0; y < probeCell.h; y++) {
      for (let x = 0; x < probeCell.w; x++) {
        const inside = x - reachOf < x1 + DEFAULT_PADDING && x0 + DEFAULT_PADDING < x + 1 + reachOf && y - reachOf < y1 + DEFAULT_PADDING && y0 + DEFAULT_PADDING < y + 1 + reachOf;
        set[y * probeCell.w + x] = inside ? 1 : 0;
      }
    }
    return set;
  };
  const dyadic: Array<[string, number[]]> = [
    ['wedge through texel corners', [0, 0, 16, 0, 0, 12]],
    ['diamond', [8, 1, 15, 6, 8, 11, 1, 6]],
    ['inset rectangle', [4, 3, 12, 3, 12, 9, 4, 9]],
    ['whole rectangle', [0, 0, 16, 0, 16, 12, 0, 12]],
  ];
  const exactProbes: string[] = [];
  const exactSaid: string[] = [];
  for (const [what, polygon] of dyadic) {
    const cell = footprintCell(PROBE_W, PROBE_H, DEFAULT_PADDING, { polygons: [polygon] });
    const want = referenceSet(polygon);
    let differ = 0;
    for (let k = 0; k < want.length; k++) if (want[k] !== cell.mask[k]) differ++;
    const owned = cell.mask.reduce((n, v) => n + v, 0);
    if (differ > 0) exactProbes.push(`${what}: ${differ} texel(s) differ from the closed reference`);
    if (what === 'whole rectangle' && !cell.whole) exactProbes.push('the whole rectangle did not come back as the cell');
    exactSaid.push(`${what} ${owned}/${want.length}`);
  }
  const decimal = [0.1234567, 0.0416667, 0.9583333, 0.3333333, 0.6666667, 0.9583333, 0.0416667, 0.6666667].map((n, i) => n * (i % 2 === 0 ? PROBE_W : PROBE_H));
  const decimalCell = footprintCell(PROBE_W, PROBE_H, DEFAULT_PADDING, { polygons: [decimal] });
  const decimalWant = referenceSet(decimal);
  let missing = 0;
  let extra = 0;
  for (let k = 0; k < decimalWant.length; k++) {
    if (decimalWant[k] === 1 && decimalCell.mask[k] === 0) missing++;
    if (decimalWant[k] === 0 && decimalCell.mask[k] === 1) extra++;
  }
  if (missing > 0) exactProbes.push(`the 7-decimal polygon's set is missing ${missing} texel(s) the closed reference owns`);
  const open = openRectSet([4, 3, 12, 9]);
  const closedInset = footprintCell(PROBE_W, PROBE_H, DEFAULT_PADDING, { polygons: [dyadic[2][1]] });
  let openDiffer = 0;
  for (let k = 0; k < open.length; k++) if (open[k] !== closedInset.mask[k]) openDiffer++;
  if (openDiffer === 0) exactProbes.push('the open reference agreed with the set on the inset rectangle, so contact was never tested');
  const exactHeld = exactProbes.length === 0;
  say(
    'PK85_THE_FOOTPRINT_SET_IS_EXACT_ON_DYADIC_POLYGONS_AND_ONLY_GROWS_ELSEWHERE',
    exactHeld,
    probeDetail(
      exactHeld,
      exactProbes,
      `a ${PROBE_W}x${PROBE_H} region at --padding ${DEFAULT_PADDING}, owned/cell texels equal to the closed reference: ${exactSaid.join(', ')}; ` +
        `7-decimal polygon: ${missing} missing, ${extra} extra (FOOTPRINT_SLACK ${FOOTPRINT_SLACK}); planted open reference: ${openDiffer} texel(s) apart on the inset rectangle`,
    ),
    'issue #1099: the brief\'s rule is that a rounding which lets two footprints touch is a defect — so the set is ' +
      'held to the closed polygon where doubles are exact, and allowed only to grow where they are not',
  );

  // PK86: a polygon pack that spills. Which parts share a page is decided at
  // the largest page, and each spilled page is then re-searched for its own
  // smallest size. The `free` search skipped a width when the cells' AREA
  // exceeded it — true of disjoint rectangles and false of overlapping cells —
  // so a spilled page whose cells overlapped was refused as fitting no page
  // (measured first on a 48-region production rig: `rect` exit 0, `polygon`
  // `page 1 of the spill holds 25 region(s) that no page fits`). The bound is
  // the texels the cells OWN, which are disjoint. Held on a set that spills —
  // a 250x250 wedge and ten 50x50 tiles at --page-size 256 — under both page
  // edges, with no more pages than `rect`; on two gallery rigs that spill at
  // --page-size 1024 through the CLI, with as many pages as `rect`; and the
  // bound itself: the first polygon page's cells, handed to `freePageSearch`
  // without their shapes (the cell-area bound), find no page.
  const spillParts = [polyPart('wedge250', 250, 250, (x, y) => x + y < 250, 0), ...Array.from({ length: 10 }, (_, i) => polyPart(`spill_${i}`, 50, 50, () => true, i + 1))];
  const spillSkeleton = JSON.stringify({
    skins: [
      {
        name: 'default',
        attachments: Object.fromEntries([
          ['w', { wedge250: { type: 'mesh', uvs: WEDGE, hull: 3, triangles: [0, 1, 2], vertices: WEDGE } }],
          ...Array.from({ length: 10 }, (_, i) => [`s${i}`, { [`spill_${i}`]: {} }]),
        ]),
      },
    ],
  });
  const spillInputs = withFootprints(spillParts, spillSkeleton);
  const spillProbes: string[] = [];
  const spillSaid: string[] = [];
  for (const pageEdges of ['pot', 'free'] as const) {
    const rect = packAtlas(spillInputs, { pageSize: 256, pageEdges });
    let poly: ReturnType<typeof packAtlas> | null = null;
    try {
      poly = packAtlas(spillInputs, { pageSize: 256, pageEdges, shape: 'polygon' });
    } catch (err) {
      spillProbes.push(`${pageEdges}: the polygon pack threw ${(err as Error).message}`);
    }
    if (poly === null) continue;
    if (rect.pages.length < 2) spillProbes.push(`${pageEdges}: the rect pack did not spill (${shapeOfPack(rect)}), so nothing here is a spill`);
    if (poly.pages.length > rect.pages.length) spillProbes.push(`${pageEdges}: polygon wrote ${poly.pages.length} page(s) where rect wrote ${rect.pages.length}`);
    const owned = footprintTexelsWrong(poly.pages.map((pg) => pg.plate), poly.atlasText, spillSkeleton, spillInputs, poly.padding);
    if (owned.wrong.length > 0) spillProbes.push(`${pageEdges}: ${owned.wrong.join('; ')}`);
    spillSaid.push(`${pageEdges}: rect ${shapeOfPack(rect)}, polygon ${shapeOfPack(poly)}`);
    if (pageEdges === 'free') {
      const first = poly.placements.filter((pl) => pl.page === 0);
      const cells = first.map((pl) => ({ w: pl.width + 2 * poly.padding, h: pl.height + 2 * poly.padding }));
      const shapes = first.map((pl) => footprintCell(pl.width, pl.height, poly.padding, spillInputs.find((i) => i.region === pl.region)?.footprint));
      const byOwned = freePageSearch(cells, 256, shapes).page;
      const byCells = freePageSearch(cells, 256).page;
      const cellArea = cells.reduce((n, c) => n + c.w * c.h, 0);
      if (byOwned === null) spillProbes.push('the first polygon page re-searched with its shapes found no page');
      if (cellArea <= 256 * 256) spillProbes.push(`the first polygon page's cells cover ${cellArea} texels, within the page, so a cell-area bound would not have refused it`);
      if (byCells !== null) spillProbes.push(`the first polygon page re-searched by cell area found ${byCells.width}x${byCells.height}, so the plant does not reach the bound`);
      spillSaid.push(`its first page's ${first.length} cells cover ${cellArea} texels of cell over a 256x256 = 65536 page: searched by what they own, ${byOwned === null ? 'none' : `${byOwned.width}x${byOwned.height}`}; by their cells' area (the planted bound), ${byCells === null ? 'no page' : `${byCells.width}x${byCells.height}`}`);
    }
  }
  for (const name of ['look', 'portrait']) {
    const counts = (['rect', 'polygon'] as const).map((shape) => {
      const run = runCli([
        'build', '--rig', join(ROOT, 'gallery', name, 'rig.json'), '--motion', join(ROOT, 'gallery', name, 'motion.json'),
        '--out', join(polyDir, `spill-${name}-${shape}`), '--pack', '--page-size', '1024', '--page-edges', 'free', '--pack-shape', shape,
      ]);
      if (run.status !== 0) spillProbes.push(`gallery/${name} --pack-shape ${shape} --page-size 1024 exited ${String(run.status)}: ${run.stderr.split('\n')[0]}`);
      return run.stdout.split('\n').filter((line) => line.includes('  pack: ')).length;
    });
    if (counts[0] < 2) spillProbes.push(`gallery/${name} at --page-size 1024 wrote ${counts[0]} rect page(s), so it does not spill`);
    if (counts[1] > counts[0]) spillProbes.push(`gallery/${name}: polygon wrote ${counts[1]} page(s) where rect wrote ${counts[0]}`);
    spillSaid.push(`gallery/${name} at --page-size 1024: ${counts[0]} rect page(s), ${counts[1]} polygon page(s)`);
  }
  const spillHeld = spillProbes.length === 0;
  say(
    'PK86_A_POLYGON_PACK_THAT_SPILLS_WRITES_NO_MORE_PAGES_THAN_RECT',
    spillHeld,
    probeDetail(spillHeld, spillProbes, spillSaid.join('; ')),
    'issue #1099: a production rig of 48 regions spilled under `rect` and was refused under `polygon` — the area ' +
      'bound of the `free` search assumed cells never overlap, which is the one assumption the mode removes',
  );

  return { withFootprints, polyDir, areaOfPack, shapeOfPack, polyInputs, honestSkeleton, spillInputs, spillSkeleton };
}
