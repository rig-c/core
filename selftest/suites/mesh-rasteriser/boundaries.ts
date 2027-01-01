import { reportCase } from '../../support/report.ts';
import { MeshError, rasteriseTriangles } from '../../../src/mesh.ts';
import { artRastersOf, stepRastersOf } from '../../../src/meshrasters.ts';
import { bilinear, bilinearChannels, rasterisePiece } from '../../../src/render_shared/raster.ts';
import type { Mesh, Piece, Quad } from '../../../src/render_shared/pose.ts';
import { Plate } from '../../../tools/plate.ts';

/** Exercise the package entry directly, before mesh quality can validate the inputs for it. */
export function rasterBoundaries(): number {
  let bad = 0;
  const mask = { width: 3, height: 3, alpha: new Uint8Array(9).fill(255) };
  const art = { mask, threshold: 1, frame: { width: 3, height: 3, pageScale: 1, space: 'part-local-drawing-px-y-down', conversion: 'texels = px * pageScale' } } as const;
  const points: [number, number][] = [[0, 0], [3, 0], [3, 3], [0, 3]];
  const steps = stepRastersOf(artRastersOf(art));
  const triangle = [0, 1, 2];
  const first = steps.coverage(points, triangle).covered.slice();
  type Probe = [field: string, read: () => unknown];
  const refuse = (name: string, code: string, cases: Probe[], why: string): void => {
    const misses: string[] = [];
    for (const [field, read] of cases) {
      try {
        read();
        misses.push(`${field} accepted`);
      } catch (err) {
        if (!(err instanceof MeshError && err.message.startsWith(code + ':') && err.message.includes(field) && err.message.includes('required'))) {
          misses.push(`${field} got ${String(err)}`);
        }
      }
    }
    bad += reportCase(name, misses.length === 0, misses.join(', ') || `${cases.length} refused by ${code} with the field and requirement`, why);
  };
  const withMask = (patch: Partial<typeof mask>) => artRastersOf({ ...art, mask: { ...mask, ...patch } });
  refuse('MR12_THE_GRID_AND_ALPHA_BYTES_AGREE', 'REDUCE_MASK_SIZE', [
    ['0x3', () => withMask({ width: 0 }).artCount()],
    ['3x-1', () => withMask({ height: -1 }).artBits()],
    ['NaNx3', () => withMask({ width: NaN }).fills()],
    ['3xInfinity', () => withMask({ height: Infinity }).islands()],
    ['1.5x3', () => withMask({ width: 1.5 }).toFilled(4)],
    ['8 bytes', () => withMask({ alpha: mask.alpha.slice(1) }).artCount()],
    ['10 bytes', () => withMask({ alpha: new Uint8Array(10) }).traced()],
    ['8 bytes', () => stepRastersOf(withMask({ alpha: mask.alpha.slice(1) })).coverage(points, triangle)],
  ], 'a missing alpha byte reads as transparent, and a fractional grid silently loses a pixel');
  refuse('MR13_THRESHOLD_MUST_SELECT_ART_BY_A_BYTE', 'REDUCE_THRESHOLD_RANGE', [
    ['NaN', () => artRastersOf({ ...art, threshold: NaN }).artCount()],
  ], 'a comparison with NaN erases even solid art');
  refuse('MR14_TRACING_REQUIRES_A_SCALE', 'RASTER_SCALE', [
    ['pageScale', () => artRastersOf({ ...art, frame: { ...art.frame, pageScale: 0 } }).traced()],
  ], 'an outline divided by zero cannot describe a drawing');
  const sparse = triangle.slice();
  delete sparse[1];
  refuse('MR15_COVERAGE_READS_COMPLETE_INDEX_TRIPLES', 'RASTER_TRIANGLES', [
    ['length 4', () => steps.coverage(points, [...triangle, 3])],
    ['triangles[1]', () => steps.coverage(points, sparse)],
    ['triangles[2]', () => steps.coverage(points, [0, 1, points.length])],
    ['triangles[2]', () => steps.coverage(points, [0, 1, 1.5])],
    ['triangles[0]', () => steps.coverage(points, [-1, 1, 2])],
  ], 'dropping a trailing index silently measures another mesh');
  refuse('MR16_COVERAGE_READS_FINITE_PAIRS', 'RASTER_POINT', [
    ['points[0]', () => steps.coverage(new Array(3), triangle)],
    ['points[2]', () => steps.coverage([[0, 0], [3, 0], [NaN, 3]], triangle)],
  ], 'a non-finite box skips the triangle without touching a pixel');
  refuse('MR17_THE_REGION_PIXEL_SET_STAYS_ON_THE_GRID', 'RASTER_PIXELS', [
    ['pixels[0]', () => steps.regionPixels(points, () => Int32Array.of(-1))],
    ['pixels[1]', () => steps.regionPixels(points, () => Int32Array.of(1, 1))],
    ['pixels[0]', () => steps.regionFill(points, {
      pixels: Int32Array.of(mask.alpha.length), hull: points, points, centre: () => [0, 0], inHull: () => true, distance: () => 0,
    })],
  ], 'an invalid pixel can otherwise be cached or returned as evidence inside the hull');
  const square = [...triangle, 0, 2, 3];
  const next = steps.coverage(points, square);
  const expected = rasteriseTriangles(points, triangle, mask.width, mask.height);
  const kept = first.every((v, i) => v === expected[i]) && next.coveredArt === mask.alpha.length && steps.tally.readings === 2 && steps.tally.carried === 1;
  const empty = steps.coverage(points, [0, 1, 1]).anyCovered;
  const outside = steps.coverage([[4, 4], [4, 5], [5, 5]], triangle).anyCovered;
  bad += reportCase('MR18_REFUSAL_PRESERVES_THE_LAST_READING_AND_CLIPPING', kept && !empty && !outside,
    `carried square intact ${kept}, degenerate covered ${empty}, off-grid covered ${outside}`,
    'a refused reading must leave the previous one available to carry, and a zero-area or clipped triangle still covers nothing');
  return bad + pieceBoundaries();
}

/** The colour sampler and piece reader have no coverage mask to validate their inputs. */
function pieceBoundaries(): number {
  const page = new Plate(1, 1);
  page.set(0, 0, [20, 40, 80, 255]);
  const quad: Quad = {
    kind: 'region', slot: '__proto__', page: 'constructor', tint: [1, 1, 1, 1],
    world: [0, 0, 0, 2, 2, 2, 2, 0], uvs: [0, 0, 0, 1, 1, 1, 1, 0],
  };
  const mesh: Mesh = { ...quad, kind: 'mesh', triangles: [0, 1, 2, 2, 3, 0] };
  const misses: string[] = [];
  let pixels = 0;
  const draw = (piece: Piece, project = (x: number, y: number): [number, number] => [x, y]) => rasterisePiece(page, piece, project, { width: 2, height: 2 }, (_x, _y, ...rgba) => {
    pixels++;
    if (rgba.join() !== '20,40,80,255') misses.push(`unexpected sample [${rgba}]`);
  });
  const refuses = (read: () => unknown, fragment: string) => {
    const before = pixels;
    try {
      read();
      misses.push(`accepted input requiring ${fragment}`);
    } catch (err) {
      if (!(err instanceof Error && err.message.includes(fragment))) misses.push(`expected ${fragment}, got ${String(err)}`);
    }
    if (pixels !== before) misses.push(`emitted ${pixels - before} pixels before refusing ${fragment}`);
  };
  draw(quad);
  draw(mesh);
  draw({ ...mesh, triangles: [0, 1, 1] });
  if (pixels !== 8) misses.push(`quad, mesh and degenerate triangle drew ${pixels} pixels, expected 4 + 4 + 0`);
  refuses(() => draw({ ...mesh, triangles: [0, 1, 2, 0] }), 'index triplets');
  for (const bad of [-1, 4, 1.5, NaN]) {
    refuses(() => draw({ ...mesh, triangles: [0, 1, 2, 2, 3, bad] }), `triangles[5] is ${bad}`);
  }
  refuses(() => bilinear(page, NaN, 0), 'finite texel coordinates');
  refuses(() => bilinearChannels(page, 0, Infinity), 'finite texel coordinates');
  refuses(() => draw(quad, () => [NaN, 0]), 'finite pixel coordinates');
  refuses(() => draw(mesh, () => [0, Infinity]), 'finite pixel coordinates');
  refuses(() => draw({ ...quad, uvs: [0, 0, 0, 1, 1] }), 'finite texel coordinates');
  refuses(() => draw({ ...mesh, uvs: [Infinity, 0, 0, 1, 1, 1, 1, 0] }), 'finite texel coordinates');
  return reportCase('MR19_PIECES_REFUSE_BAD_TRIANGLES_AND_NONFINITE_SAMPLES', misses.length === 0,
    misses.join(', ') || 'two solid squares drawn once each, degenerate triangle empty, malformed triples and non-finite samples refused',
    'An invalid index silently loses a triangle and a non-finite tap can send NaN to the pixel consumer.');
}
