import { f32 } from '../../core/float32.ts';
import type { DepthMap } from '../../depth.ts';
import { CompileError } from '../../errors.ts';
import { sheetRatio, type SheetGrid } from './grid.ts';

export function measureDepthCoverage(
  image: string,
  where: string,
  kind: 'contour' | 'grid' | 'authored',
  points: ReadonlyArray<readonly [number, number]>,
  partAlpha: Uint8Array | { unlocated: string },
  grid: SheetGrid,
  map: DepthMap,
  cover: Uint8Array,
  opaqueEverywhere: boolean,
): number {
  const { partWidth, partHeight } = grid;
  const [toSheetX, toSheetY] = sheetRatio(grid);
  // Every texel a bilinear tap touches has to be covered, not just the nearest
  // one: a vertex half a pixel outside the sheet blends real depth with the
  // background and lands somewhere neither states.
  //
  // 🔒 One walk, one footprint, two readings. `cover` is the SHEET's alpha and
  // decides a refusal; `partAlpha` is the PART's and decides a count. They are
  // deliberately the same four taps and the same clamp — the second is the
  // first's instinct applied to the other input (issue #449), and writing it as
  // a second loop is how the two would come to disagree about which texels a
  // vertex reads. On a `scale:` page the two inputs are on two grids (#762),
  // so the one footprint is placed on each: the sheet's at the vertex's
  // drawing position, the part's at its texel position — the same point of
  // the picture. Everywhere else the two placements are one.
  const sheetWidth = map.width;
  const sheetHeight = map.height;
  const clampTo = (n: number) => (i: number): number => (i < 0 ? 0 : i > n - 1 ? n - 1 : i);
  const cx = clampTo(partWidth);
  const cy = clampTo(partHeight);
  const sx = clampTo(sheetWidth);
  const sy = clampTo(sheetHeight);
  const uncovered: number[] = [];
  let undrawn = 0;
  for (let v = 0; v < points.length; v++) {
    const x0 = Math.floor(points[v][0] - 0.5);
    const y0 = Math.floor(points[v][1] - 0.5);
    const sx0 = Math.floor(points[v][0] * toSheetX - 0.5);
    const sy0 = Math.floor(points[v][1] * toSheetY - 0.5);
    let covered = true;
    let drawn = true;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const at = cy(y0 + dy) * partWidth + cx(x0 + dx);
      if (cover[sy(sy0 + dy) * sheetWidth + sx(sx0 + dx)] !== 255) covered = false;
      // Zero, not a threshold: "the part image draws nothing here" is a fact
      // about the file, and any other cut-off would be rigc deciding how faint
      // a texel has to be before it stops counting as art.
      if (partAlpha instanceof Uint8Array && partAlpha[at] === 0) drawn = false;
    }
    if (!opaqueEverywhere && !covered) uncovered.push(v);
    if (!drawn) undrawn++;
  }
  if (uncovered.length > 0) {
    const first = uncovered[0];
    // The two topologies run out of sheet for different reasons, and a message
    // that explains the wrong one sends the author to the wrong fix.
    const why =
      kind === 'contour'
        ? 'A contour mesh puts every vertex ON the silhouette and pushes it out by the margin, so a sheet cut to ' +
          'the art stops short of every one of them. Dilate the sheet past the mesh margin, or lower the margin.'
        : kind === 'authored'
          ? 'The authored setup vertices reach outside the sheet coverage. Extend the sheet to cover their bilinear taps, or correct the setup geometry.'
          : 'A grid spans the whole part window, corners included, while a sheet is usually cut to the art — so the ' +
          'lattice reaches past it wherever the art does not fill the window. Dilate the sheet to the window, or ' +
          'state "us"/"vs" that keep the lattice inside the art.';
    throw new CompileError(
      `${where}: the depth map "${image}" does not cover ${uncovered.length} of the mesh's ${points.length} ` +
        `vertices — the first is vertex ${first} at (${points[first][0]}, ${points[first][1]})` +
        // On a `scale:` page that position is in the page's texels and the sheet
        // is the drawing's (issue #762), so the pixel of the sheet is named too.
        (grid.scaled === undefined
          ? ''
          : ` in the page's texels, pixel (${f32(points[first][0] * toSheetX)}, ${f32(points[first][1] * toSheetY)}) of ` +
            'the drawing-sized sheet') +
        `. ${why} ` +
        'Sampling anyway would give those vertices the sheet\'s background depth and fold them away from the turn.', 'CE_COMPILE_DEPTH_COVERAGE_INCOMPLETE',
    );
  }

  return undrawn;
}
