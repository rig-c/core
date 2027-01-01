import { MeshError } from './geometry.ts';
import { artOf, fillEnclosed, labelIslands, type AlphaMask } from './mask.ts';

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

/**
 * Trace the outer boundary of the largest island of art, on the pixel-CORNER
 * lattice.
 *
 * ## Why the corner lattice and not the pixel centres
 *
 * A contour through pixel centres runs half a pixel inside the art all the way
 * round, so the outermost row of every edge falls outside the mesh — a mesh that
 * clips the art by half a pixel everywhere, which is exactly the defect this
 * whole builder has to not have. On the corner lattice the traced polygon
 * encloses every art pixel's full square, so the raw trace clips nothing at all
 * and everything after it is a controlled retreat from that.
 *
 * ## The walk
 *
 * Each art pixel whose neighbour is background contributes one directed "crack"
 * along the shared edge, wound so that the art stays on the walker's right: top
 * edge to +x, right edge to +y, bottom to -x, left to -y. Those cracks form
 * closed loops. Starting at the first art pixel in row order — whose top
 * neighbour is background by construction — and always taking the sharpest
 * clockwise turn available walks the island's outer loop.
 *
 * ⚠️ The clockwise rule is not a preference. At a corner where two art pixels
 * meet diagonally, two cracks leave the same point and the choice decides whether
 * the walk treats the diagonal as connected. Clockwise keeps it disconnected,
 * which is the same 4-connectivity `labelIslands` used — the alternative would
 * trace a boundary for an island the labelling says is two.
 */
export function traceAlphaOutline(
  mask: AlphaMask,
  threshold: number,
): {
  outline: Array<[number, number]>;
  artPixels: number;
  islandPixels: number;
  islands: number;
  holePixels: number;
  /** The filled silhouette: the island plus every transparent pixel it encloses. */
  filled: Uint8Array;
} {
  const { width: w, height: h } = mask;
  const { inside, artPixels, islandPixels, islands } = largestIsland(mask, threshold);

  // The silhouette the walk traces is the island WITH ITS HOLES FILLED, and it is
  // built before the pinch scan because the scan has to read the same pixels the
  // walk does. A corner where two holes meet diagonally is inside the filled
  // silhouette, and the outer outline never visits it; scanning the island
  // before the fill refused such a part for a pinch no outline passes through
  // (issue #1209).
  //
  // ⚠️ A hole is background that no 8-connected path of background reaches from
  // the border, not merely no 4-connected one. The island is 4-connected, so two
  // background pixels that touch only at a corner are connected through it — the
  // same duality the walk's clockwise rule keeps. With a 4-connected flood a
  // transparent pixel that touches the outside only diagonally would read as a
  // hole, the fill would close the pinch at that corner, and the part would trace
  // a region the art does not enclose: that is filling a pinch, not a hole. On
  // every part this function accepts the two floods fill the same pixels — they
  // can only differ across a corner the scan below refuses.
  const { filled, holePixels } = fillEnclosed(inside, w, h, 8);
  const at = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? 0 : filled[y * w + x]);
  const outline = walkSilhouette(w, h, filled, at);
  return { outline, artPixels, islandPixels, islands, holePixels, filled };
}
