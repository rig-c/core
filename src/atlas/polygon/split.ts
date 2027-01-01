import type { PassTally, Rect } from '../packing.ts';

/**
 * MaxRects' split of every free rectangle `put` overlaps, then its prune —
 * `packOnePage`'s, over the first `length` entries of `free`, written back in
 * place; returns the new length. Four savings, none of which changes a
 * rectangle or the list's order:
 *
 *   * a free rectangle the placement did not touch is never tested for
 *     containment. Before the split no free rectangle lay inside another (the
 *     prune's own postcondition), and every new piece lies inside the
 *     rectangle it was cut from, so an untouched rectangle inside a new piece
 *     would have lain inside that one — the test `packOnePage` makes for it
 *     always answers "not contained";
 *   * ⭐ (issue #1099, measured on production rigs) a free rectangle narrower
 *     than `minW` or shorter than `minH` is dropped. The caller passes the
 *     least bounding box of every cell the pass places, so such a rectangle can
 *     never be a candidate, and neither can any piece later cut from it (a
 *     piece lies inside the rectangle it was cut from); and a rectangle a
 *     dropped one contains is itself too small. So every rectangle that could
 *     ever be a candidate is kept, in the order the full prune keeps it. What
 *     it removes is the staircase of slivers an irregular hull's bands cut
 *     along its edge: on a production-shaped set (30 regions, 200 to 900 px,
 *     hulls near their rectangles, a `free` page about 2023x2046) the pack took
 *     18.5 s with the slivers kept and spent 95 % of it in this prune. A piece
 *     that would be dropped is not made at all (issue #1165): it takes part in
 *     no test and is not written back, so it changes no other entry's index
 *     order either;
 *   * the edge index (issue #1102), below;
 *   * (issue #1165) the rebuilt list, each entry's side and the edge lists are
 *     kept between calls (`splitNext` and its neighbours) and the list is
 *     written back over itself by index, never emptied and refilled: on the
 *     production rigs the emptying and the pushes that refilled it were most
 *     of this function's time, and none of it was arithmetic.
 */
export function splitFree(free: Rect[], length: number, put: Rect, minW: number, minH: number, edgeIndex: boolean, tally?: PassTally): number {
  const px0 = put.x;
  const py0 = put.y;
  const px1 = put.x + put.w;
  const py1 = put.y + put.h;
  // A touched entry yields at most four pieces.
  if (splitSide.length < length * 4) {
    const capacity = Math.max(64, length * 8);
    splitSide = new Int8Array(capacity);
    splitLeft = new Int32Array(capacity);
    splitRight = new Int32Array(capacity);
    splitAbove = new Int32Array(capacity);
    splitBelow = new Int32Array(capacity);
  }
  const next = splitNext;
  const side = splitSide;
  let n = 0;
  for (let k = 0; k < length; k++) {
    const fr = free[k];
    const fx1 = fr.x + fr.w;
    const fy1 = fr.y + fr.h;
    if (!(px0 < fx1 && px1 > fr.x && py0 < fy1 && py1 > fr.y)) {
      next[n] = fr;
      side[n++] = UNTOUCHED;
      continue;
    }
    if (px0 > fr.x && px0 - fr.x >= minW && fr.h >= minH) {
      next[n] = { x: fr.x, y: fr.y, w: px0 - fr.x, h: fr.h };
      side[n++] = LEFT_OF_PUT;
    }
    if (px1 < fx1 && fx1 - px1 >= minW && fr.h >= minH) {
      next[n] = { x: px1, y: fr.y, w: fx1 - px1, h: fr.h };
      side[n++] = RIGHT_OF_PUT;
    }
    if (py0 > fr.y && fr.w >= minW && py0 - fr.y >= minH) {
      next[n] = { x: fr.x, y: fr.y, w: fr.w, h: py0 - fr.y };
      side[n++] = ABOVE_PUT;
    }
    if (py1 < fy1 && fr.w >= minW && fy1 - py1 >= minH) {
      next[n] = { x: fr.x, y: py1, w: fr.w, h: fy1 - py1 };
      side[n++] = BELOW_PUT;
    }
  }
  // ⭐ The edge index (issue #1102): a piece's containers are looked for only
  // among the entries that share the edge it was cut along. A piece cut from
  // the left of `put` ends at `put.x` and keeps its parent's rows, which meet
  // `put`'s rows (the parent overlapped `put`). A rectangle containing it covers
  // those rows from the piece's left edge to at least `put.x`; if it reached
  // past `put.x` it would overlap `put` — and no entry of `next` does (an
  // untouched rectangle by definition, a piece by construction). So every
  // container of a left piece ENDS at `put.x`; likewise a right piece's starts
  // at `put.x + put.w`, an upper piece's ends at `put.y` and a lower piece's
  // starts at `put.y + put.h`. The test is the full prune's test, asked of the
  // only entries that can answer it yes, so `contained` is the same boolean and
  // the list the same list in the same order. Measured where the footprint
  // pass does work (`fixtures/polypack_shapes.ts`, seed 1105, the searches a
  // `polygon` pack of it runs): 415,916,651 containment tests by the full scan,
  // 15,407,179 by the index, 3.2 s → 2.3 s; with the early stop off as well,
  // 11,928,721,590 → 537,215,014 and 101 s → 14.5 s. `edgeIndex: false` is
  // that scan — every usable entry in `left` — kept so the selftest can hold
  // that the index finds what the scan finds (`PK94`) and for nothing else.
  const left = splitLeft;
  const right = splitRight;
  const above = splitAbove;
  const below = splitBelow;
  let nLeft = 0;
  let nRight = 0;
  let nAbove = 0;
  let nBelow = 0;
  for (let j = 0; j < n; j++) {
    const r = next[j];
    if (r.w < minW || r.h < minH) continue;
    if (!edgeIndex) {
      left[nLeft++] = j;
      continue;
    }
    if (r.x + r.w === px0) left[nLeft++] = j;
    if (r.x === px1) right[nRight++] = j;
    if (r.y + r.h === py0) above[nAbove++] = j;
    if (r.y === py1) below[nBelow++] = j;
  }
  let w = 0;
  let tests = 0;
  for (let i = 0; i < n; i++) {
    const piece = next[i];
    if (piece.w < minW || piece.h < minH) continue;
    const cut = side[i];
    if (cut === UNTOUCHED) {
      free[w++] = piece;
      continue;
    }
    const list = !edgeIndex || cut === LEFT_OF_PUT ? left : cut === RIGHT_OF_PUT ? right : cut === ABOVE_PUT ? above : below;
    const count = !edgeIndex || cut === LEFT_OF_PUT ? nLeft : cut === RIGHT_OF_PUT ? nRight : cut === ABOVE_PUT ? nAbove : nBelow;
    let contained = false;
    for (let t = 0; t < count; t++) {
      const j = list[t];
      if (i === j) continue;
      tests++;
      const other = next[j];
      // On a mutual containment (two identical rectangles) the later index
      // loses, so exactly one survives and it is always the same one.
      if (rectContains(other, piece) && (j < i || !rectContains(piece, other))) {
        contained = true;
        break;
      }
    }
    if (!contained) free[w++] = piece;
  }
  if (tally !== undefined) {
    tally.bandSplits++;
    tally.containmentTests += tests;
    tally.entriesRead += length;
  }
  return w;
}

/** Whether `a` contains `b`. */
function rectContains(a: Rect, b: Rect): boolean {
  return b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;
}

/**
 * `splitFree`'s working storage, kept between calls so a split allocates
 * nothing but the pieces it cuts (issue #1165). `splitFree` is never
 * re-entered and reads no entry past the `n` it wrote this call, so what an
 * earlier call left behind is never read.
 */
const splitNext: Rect[] = [];
let splitSide = new Int8Array(0);
let splitLeft = new Int32Array(0);
let splitRight = new Int32Array(0);
let splitAbove = new Int32Array(0);
let splitBelow = new Int32Array(0);

/** Which side of the placed rectangle a free-list piece was cut from (`splitFree`) — an index into its edge lists. */
const LEFT_OF_PUT = 0;
const RIGHT_OF_PUT = 1;
const ABOVE_PUT = 2;
const BELOW_PUT = 3;
const UNTOUCHED = -1;
