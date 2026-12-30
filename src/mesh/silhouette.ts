import { MeshError } from './geometry.ts';
import { artOf, labelIslands, type AlphaMask } from './mask.ts';

export function requireMaskSize(mask: AlphaMask): void {
  const { width: w, height: h } = mask;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) throw new MeshError(`bad part size ${w}x${h}`);
  if (mask.alpha.length !== w * h) {
    throw new MeshError(`the alpha mask holds ${mask.alpha.length} bytes for a ${w}x${h} part`);
  }
}

export function largestIsland(mask: AlphaMask, threshold: number) {
  requireMaskSize(mask);
  const { width: w, height: h } = mask;
  const art = artOf(mask, threshold);
  let artPixels = 0;
  for (const bit of art) artPixels += bit;
  if (artPixels === 0) {
    throw new MeshError(`no pixel of the ${w}x${h} part reaches alpha ${threshold}; there is no silhouette to trace`);
  }
  const { label, sizes } = labelIslands(art, w, h);
  let biggest = 1;
  for (let i = 0; i < sizes.length; i++) if (sizes[i] > sizes[biggest - 1]) biggest = i + 1;
  const inside = new Uint8Array(w * h);
  for (let i = 0; i < inside.length; i++) inside[i] = label[i] === biggest ? 1 : 0;
  return { inside, artPixels, islandPixels: sizes[biggest - 1], islands: sizes.length };
}

/** Cracks run clockwise on screen (y down): +x, +y, -x, -y. */
const CRACK_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

export function walkSilhouette(w: number, h: number, filled: Uint8Array, at: (x: number, y: number) => number): Array<[number, number]> {
  /** Outgoing cracks at one lattice corner, as direction indices. */
  const outgoing = (cx: number, cy: number): number[] => {
    const dirs: number[] = [];
    if (at(cx, cy) && !at(cx, cy - 1)) dirs.push(0); // this pixel's top edge
    if (at(cx - 1, cy) && !at(cx, cy)) dirs.push(1); // left neighbour's right edge
    if (at(cx - 1, cy - 1) && !at(cx - 1, cy)) dirs.push(2); // upper-left's bottom edge
    if (at(cx, cy - 1) && !at(cx - 1, cy - 1)) dirs.push(3); // upper's left edge
    return dirs;
  };

  // A DIAGONAL PINCH is refused before the walk, not during it. At a corner where
  // two pixels of the filled silhouette meet diagonally with background on the
  // other diagonal, two cracks leave the same point — so the boundary is not a
  // set of simple loops any more, and whichever pairing the walk chooses it
  // either passes through one point twice or leaves part of the outline
  // untraced. Both are silent: the second one produces a perfectly valid mesh of
  // the wrong region. Scanning for it costs one pass and names the pixel corner.
  // Background here is what the fill left, so both pixels on that diagonal are
  // reached from outside the part: the corner is on the outer outline itself.
  // The remedy names a direction for each outcome because a threshold moves art
  // one way only: raising it removes pixels, which can open a pinch and never
  // close one, and lowering it adds them.
  for (let cy = 0; cy <= h; cy++) {
    for (let cx = 0; cx <= w; cx++) {
      const tl = at(cx - 1, cy - 1);
      const tr = at(cx, cy - 1);
      const bl = at(cx - 1, cy);
      const br = at(cx, cy);
      if ((tl && br && !tr && !bl) || (tr && bl && !tl && !br)) {
        throw new MeshError(
          `the alpha silhouette pinches to a single point at pixel corner (${cx},${cy}), where two parts of the art ` +
            'meet diagonally — one outline cannot pass through one point twice. Move the alpha threshold so the ' +
            'pinch opens (raise it) or closes (lower it), or author the geometry as weights',
        );
      }
    }
  }

  // The first filled pixel in row order is an island pixel: a hole's upper
  // neighbour is never background the border reaches, so no hole sits on the
  // silhouette's top row.
  let startAt = -1;
  for (let i = 0; i < filled.length; i++) {
    if (filled[i]) {
      startAt = i;
      break;
    }
  }
  const sx = startAt % w;
  const sy = (startAt - sx) / w;
  // With no pinch anywhere, every corner has at most one outgoing crack, so the
  // boundary is a simple loop and this walk traces it. The holes have no loop
  // of their own to enter, because the walk reads the filled silhouette: their
  // pixels are inside the outline and draw nothing, and `holePixels` counts them.
  const outline: Array<[number, number]> = [];
  let cx = sx;
  let cy = sy;
  let dir = 0;
  const limit = 2 * (w + 1) * (h + 1) + 8;
  for (let step = 0; ; step++) {
    if (step > limit) throw new MeshError('the alpha trace did not close; the mask is not a closed region');
    outline.push([cx, cy]);
    cx += CRACK_DIRS[dir][0];
    cy += CRACK_DIRS[dir][1];
    if (cx === sx && cy === sy) break;
    const dirs = outgoing(cx, cy);
    // Sharpest clockwise turn first: right, straight, left. A reversal is not
    // reachable on a crack set, so its absence is not a case to handle.
    const next = [(dir + 1) % 4, dir, (dir + 3) % 4].find((d) => dirs.includes(d));
    if (next === undefined) {
      throw new MeshError(`the alpha trace reached a dead end at corner (${cx},${cy}); the mask is not a closed region`);
    }
    dir = next;
  }
  return outline;
}
