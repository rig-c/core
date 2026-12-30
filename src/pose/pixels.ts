import { Plate } from '../../tools/plate.ts';

/** Mean absolute channel distance, 0..255, within which a frame pixel counts as background. */
export const BACKGROUND_TOLERANCE = 10;

/** Share of the frame's border ring one colour must hold before it is called the background. */
export const BACKGROUND_BORDER_SHARE = 0.6;

export interface PoseBackground {
  kind: 'transparent' | 'colour' | 'unknown';
  /** The background colour, when there is one. */
  colour: [number, number, number] | null;
  /** Share of the one-pixel border ring that agreed with the verdict, 0..1. */
  borderShare: number;
  /** Share of the frame that counts as material, 0..1. */
  materialShare: number;
}

// ---------------------------------------------------------------------------
// pixels
// ---------------------------------------------------------------------------

/** One rung of a plate pyramid, flattened for the inner loops. */
export interface Level {
  data: Uint8Array;
  width: number;
  height: number;
  /** Full-resolution pixels per pixel of this level. */
  reduction: number;
}

export function levelOf(plate: Plate, reduction: number): Level {
  return { data: plate.data, width: plate.width, height: plate.height, reduction };
}

/**
 * Box-filter one plate down by two.
 *
 * RGB is averaged **weighted by alpha** and alpha plainly: averaging colour
 * straight would drag every edge pixel toward whatever the transparent
 * neighbour happens to store, which for a cut-out part is usually black.
 */
export function halvePlate(src: Plate): Plate {
  const w = Math.max(1, src.width >> 1);
  const h = Math.max(1, src.height >> 1);
  const out = new Plate(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sa = 0;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let n = 0;
      for (let dy = 0; dy < 2; dy++) {
        const sy = Math.min(src.height - 1, y * 2 + dy);
        for (let dx = 0; dx < 2; dx++) {
          const sx = Math.min(src.width - 1, x * 2 + dx);
          const i = (sy * src.width + sx) * 4;
          const a = src.data[i + 3];
          sa += a;
          sr += src.data[i] * a;
          sg += src.data[i + 1] * a;
          sb += src.data[i + 2] * a;
          n++;
        }
      }
      const o = (y * w + x) * 4;
      out.data[o + 3] = Math.round(sa / n);
      if (sa > 0) {
        out.data[o] = Math.round(sr / sa);
        out.data[o + 1] = Math.round(sg / sa);
        out.data[o + 2] = Math.round(sb / sa);
      }
    }
  }
  return out;
}

/** `plate`, then every halving of it down to `minLongSide`, capped at `maxLevels`. */
export function pyramid(plate: Plate, maxLevels: number, minLongSide: number): Plate[] {
  const out = [plate];
  while (out.length <= maxLevels) {
    const top = out[out.length - 1];
    if (Math.max(top.width, top.height) <= minLongSide) break;
    if (top.width < 2 || top.height < 2) break;
    out.push(halvePlate(top));
  }
  return out;
}

/**
 * What the frame's background is, read off its one-pixel border ring.
 *
 * ⭐ Why the background matters at all: without it, a grey part placed on grey
 * emptiness scores as well as a grey part placed on the grey figure, and the
 * whole silhouette signal is gone. With it, "the frame has nothing here" is the
 * maximum error rather than a lucky colour match.
 *
 * A border that is not dominated by one colour is reported `unknown` rather than
 * guessed at — the objective then reduces to plain colour matching, which is a
 * weaker instrument, and the report says so instead of quietly being weaker.
 */
export function readBackground(frame: Plate): PoseBackground {
  const w = frame.width;
  const h = frame.height;
  let ringCount = 0;
  let transparent = 0;
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  const visit = (x: number, y: number): void => {
    const i = (y * w + x) * 4;
    ringCount++;
    if (frame.data[i + 3] < 8) {
      transparent++;
      return;
    }
    const r = frame.data[i];
    const g = frame.data[i + 1];
    const b = frame.data[i + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const cell = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    cell.n++;
    cell.r += r;
    cell.g += g;
    cell.b += b;
    buckets.set(key, cell);
  };
  for (let x = 0; x < w; x++) {
    visit(x, 0);
    if (h > 1) visit(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    visit(0, y);
    if (w > 1) visit(w - 1, y);
  }
  if (ringCount === 0) return { kind: 'unknown', colour: null, borderShare: 0, materialShare: 1 };
  if (transparent / ringCount >= 0.5) {
    return { kind: 'transparent', colour: null, borderShare: transparent / ringCount, materialShare: 0 };
  }
  let best: { n: number; r: number; g: number; b: number } | null = null;
  for (const cell of buckets.values()) if (best === null || cell.n > best.n) best = cell;
  if (best === null || best.n / ringCount < BACKGROUND_BORDER_SHARE) {
    return { kind: 'unknown', colour: null, borderShare: best ? best.n / ringCount : 0, materialShare: 1 };
  }
  return {
    kind: 'colour',
    colour: [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)],
    borderShare: best.n / ringCount,
    materialShare: 0,
  };
}

/**
 * The frame as the objective reads it: the frame's own RGB, with alpha rewritten
 * to mean **how much material is here** rather than how opaque the file is.
 *
 * Keeping it in a `Plate` is what lets the pyramid, `bilinear` and the nearest
 * lookup all be the ones this repository already has.
 */
export function materialPlate(frame: Plate, background: PoseBackground): { plate: Plate; share: number } {
  const out = new Plate(frame.width, frame.height);
  let material = 0;
  const bg = background.colour;
  for (let i = 0; i < frame.data.length; i += 4) {
    const a = frame.data[i + 3];
    out.data[i] = frame.data[i];
    out.data[i + 1] = frame.data[i + 1];
    out.data[i + 2] = frame.data[i + 2];
    let m: number;
    if (background.kind === 'transparent') {
      m = a;
    } else if (background.kind === 'colour' && bg !== null) {
      const d = (Math.abs(frame.data[i] - bg[0]) + Math.abs(frame.data[i + 1] - bg[1]) + Math.abs(frame.data[i + 2] - bg[2])) / 3;
      m = d > BACKGROUND_TOLERANCE ? a : 0;
    } else {
      m = a;
    }
    out.data[i + 3] = m;
    material += m / 255;
  }
  return { plate: out, share: material / Math.max(1, frame.width * frame.height) };
}

/** The box the part's material occupies, in part pixels. `null` when there is none. */
export function materialBox(part: Plate): { minX: number; minY: number; maxX: number; maxY: number; weight: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let weight = 0;
  for (let y = 0; y < part.height; y++) {
    for (let x = 0; x < part.width; x++) {
      const a = part.data[(y * part.width + x) * 4 + 3];
      if (a === 0) continue;
      weight += a / 255;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (weight === 0) return null;
  return { minX, minY, maxX: maxX + 1, maxY: maxY + 1, weight };
}

/**
 * The part's texture figure: the mean colour step between neighbouring material
 * pixels, 0..1, in the residual's own units.
 *
 * Every pair of a pixel and its right or lower neighbour, both with material,
 * contributes its mean absolute channel difference over 255, weighted by the
 * smaller of the two alphas. A part filled with one colour reads exactly 0.
 *
 * ⭐ Why this figure rather than a colour variance: it is, to first order, what a
 * one-pixel shift costs. Moving a part by a pixel inside material that continues
 * under it compares each of its pixels against its neighbour's colour, so the
 * residual rises by about this much per pixel of shift — and a part whose
 * residual cannot rise when it moves cannot be told apart from itself moved.
 * A variance does not see that: a part half one colour and half another has a
 * large variance and one edge. The silhouette is deliberately not counted — it
 * is what the material term already reads, and only where the frame is ground.
 */
export function partTexture(part: Plate): number {
  const w = part.width;
  const d = part.data;
  let weight = 0;
  let acc = 0;
  const pair = (i: number, j: number): void => {
    const k = Math.min(d[i + 3], d[j + 3]) / 255;
    if (k <= 0) return;
    weight += k;
    acc += (k * (Math.abs(d[i] - d[j]) + Math.abs(d[i + 1] - d[j + 1]) + Math.abs(d[i + 2] - d[j + 2]))) / 765;
  };
  for (let y = 0; y < part.height; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i + 3] === 0) continue;
      if (x + 1 < w) pair(i, i + 4);
      if (y + 1 < part.height) pair(i, i + w * 4);
    }
  }
  return weight === 0 ? 0 : acc / weight;
}

// ---------------------------------------------------------------------------
// the objective
// ---------------------------------------------------------------------------

/**
 * The part, reduced to a list of coloured offsets from its anchor.
 *
 * Offsets are in **full-resolution part pixels** whatever mip they were read
 * from, so one sample set is valid at every search level: the level only decides
 * what the offsets get divided by on the way in.
 */
export interface Samples {
  u: Float64Array;
  v: Float64Array;
  r: Float64Array;
  g: Float64Array;
  b: Float64Array;
  w: Float64Array;
  count: number;
  weight: number;
}

const EMPTY_SAMPLES: Samples = {
  u: new Float64Array(0),
  v: new Float64Array(0),
  r: new Float64Array(0),
  g: new Float64Array(0),
  b: new Float64Array(0),
  w: new Float64Array(0),
  count: 0,
  weight: 0,
};

/**
 * Pick at most `cap` of a mip's material pixels, by a fixed stride over the
 * material list.
 *
 * Deterministic on purpose — `src/` has no randomness, and a sampler that
 * shuffled would make two runs of the same command disagree in the last decimal
 * of every residual.
 */
export function buildSamples(mip: Plate, reduction: number, anchorX: number, anchorY: number, cap: number): Samples {
  const idx: number[] = [];
  for (let y = 0; y < mip.height; y++) {
    for (let x = 0; x < mip.width; x++) {
      if (mip.data[(y * mip.width + x) * 4 + 3] > 0) idx.push(y * mip.width + x);
    }
  }
  if (idx.length === 0) return EMPTY_SAMPLES;
  const count = Math.min(cap, idx.length);
  const s: Samples = {
    u: new Float64Array(count),
    v: new Float64Array(count),
    r: new Float64Array(count),
    g: new Float64Array(count),
    b: new Float64Array(count),
    w: new Float64Array(count),
    count,
    weight: 0,
  };
  for (let k = 0; k < count; k++) {
    const at = idx[Math.floor((k * idx.length) / count)];
    const px = at % mip.width;
    const py = (at - px) / mip.width;
    const i = at * 4;
    s.u[k] = (px + 0.5) * reduction - anchorX;
    s.v[k] = (py + 0.5) * reduction - anchorY;
    s.r[k] = mip.data[i];
    s.g[k] = mip.data[i + 1];
    s.b[k] = mip.data[i + 2];
    s.w[k] = mip.data[i + 3] / 255;
    s.weight += s.w[k];
  }
  return s;
}

/** Error of one part pixel against the level, nearest neighbour. 1 outside the canvas. */
export function errNearest(level: Level, x: number, y: number, pr: number, pg: number, pb: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= level.width || iy >= level.height) return 1;
  const i = (iy * level.width + ix) * 4;
  const m = level.data[i + 3] / 255;
  if (m <= 0) return 1;
  const d = (Math.abs(level.data[i] - pr) + Math.abs(level.data[i + 1] - pg) + Math.abs(level.data[i + 2] - pb)) / 765;
  return m * d + (1 - m);
}
