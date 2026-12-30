/** One part's alpha channel, as the tracer wants it. */
export interface AlphaMask {
  width: number;
  height: number;
  /** One byte per pixel, row major, y down. `width * height` long. */
  alpha: Uint8Array;
}

/** Which pixels of a mask are art, as 1/0 bytes. */
export function artOf(mask: AlphaMask, threshold: number): Uint8Array {
  const out = new Uint8Array(mask.width * mask.height);
  for (let i = 0; i < out.length; i++) out[i] = mask.alpha[i] >= threshold ? 1 : 0;
  return out;
}

/** 4-connected island labels, 1-based; 0 is background. */
export function labelIslands(art: Uint8Array, w: number, h: number): { label: Int32Array; sizes: number[] } {
  const label = new Int32Array(w * h);
  const sizes: number[] = [];
  const stack: number[] = [];
  for (let start = 0; start < art.length; start++) {
    if (!art[start] || label[start]) continue;
    const id = sizes.length + 1;
    let size = 0;
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const at = stack.pop()!;
      size++;
      const x = at % w;
      const y = (at - x) / w;
      const push = (nx: number, ny: number): void => {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) return;
        const to = ny * w + nx;
        if (!art[to] || label[to]) return;
        label[to] = id;
        stack.push(to);
      };
      push(x - 1, y);
      push(x + 1, y);
      push(x, y - 1);
      push(x, y + 1);
    }
    sizes.push(size);
  }
  return { label, sizes };
}

/**
 * A set of pixels plus every background pixel it encloses.
 *
 * Flooded from outside the part, so "enclosed" is decided by REACHABILITY rather
 * than by a winding rule — which is what makes it answer the same question for a
 * mask of one island and a mask of several, and is why the authored-mesh
 * measurement can pass it all the art where the trace passes it one island.
 *
 * `background` is how the flood steps: 4 through edges, 8 through corners too.
 * The trace floods 8 — the dual of its 4-connected island, so background that
 * meets the outside at a corner is outside — and says why where it calls this.
 * The authored-mesh measurement floods 4 by default, as it always has, and 8
 * when its caller asks (issue #1262); the two agree on every mask the trace
 * accepts.
 */
export function fillEnclosed(
  inside: Uint8Array,
  w: number,
  h: number,
  background: 4 | 8,
): { filled: Uint8Array; holePixels: number } {
  const outsideReach = new Uint8Array(w * h);
  const queue: number[] = [];
  const seed = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = y * w + x;
    if (inside[i] || outsideReach[i]) return;
    outsideReach[i] = 1;
    queue.push(i);
  };
  for (let x = 0; x < w; x++) {
    seed(x, 0);
    seed(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    seed(0, y);
    seed(w - 1, y);
  }
  while (queue.length) {
    const i = queue.pop()!;
    const x = i % w;
    const y = (i - x) / w;
    seed(x - 1, y);
    seed(x + 1, y);
    seed(x, y - 1);
    seed(x, y + 1);
    if (background === 8) {
      seed(x - 1, y - 1);
      seed(x + 1, y - 1);
      seed(x - 1, y + 1);
      seed(x + 1, y + 1);
    }
  }
  const filled = new Uint8Array(w * h);
  let holePixels = 0;
  for (let i = 0; i < filled.length; i++) {
    if (inside[i]) filled[i] = 1;
    else if (!outsideReach[i]) {
      filled[i] = 1;
      holePixels++;
    }
  }
  return { filled, holePixels };
}
