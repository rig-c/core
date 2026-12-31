import { createHash } from 'node:crypto';
import { DepthError, finiteNumber, validateZScale } from './inputs.ts';

/** Which end of the range is closest to the viewer. */
export type DepthNear = 'white' | 'black';

/**
 * The curve applied between "nearness in 0..1" and the value `zScale` multiplies.
 *
 * Stated in full rather than left partly defaulted, so the report can print the
 * curve a consumer has to match without a reader having to know which fields
 * were written and which were filled in.
 */
export interface DepthTone {
  /** Applied to the 0..1 nearness. 1 is a straight line. */
  gamma: number;
  /** Fanned about 0.5. 1 leaves the range alone. */
  contrast: number;
  /** Added after the fan. 0 leaves the midpoint alone. */
  bias: number;
}

/** The curve that changes nothing — what an unstated tone block means. */
export const DEPTH_TONE_IDENTITY: DepthTone = { gamma: 1, contrast: 1, bias: 0 };

export interface DepthMap {
  width: number;
  height: number;
  /** One level per pixel, row major, y down, 0..255. */
  level: Uint8Array;
}

/**
 * Refuse a tone block that cannot describe a curve.
 *
 * `gamma` and `contrast` at or below 0 are the two that matter: a gamma of 0
 * maps every level to 1 and a contrast of 0 maps every level to the midpoint,
 * so both turn a depth map into a constant — a flat part with a file behind it,
 * which is precisely the silence this feature exists to remove.
 */
export function validateTone(tone: DepthTone, where: string): void {
  const finite = (n: number, field: string): void => {
    if (typeof n !== 'number' || !Number.isFinite(n)) {
      throw new DepthError(`${where}: depth tone "${field}" is ${typeof n === 'number' ? String(n) : JSON.stringify(n)}; it is a finite number`);
    }
  };
  finite(tone.gamma, 'gamma');
  finite(tone.contrast, 'contrast');
  finite(tone.bias, 'bias');
  if (tone.gamma <= 0) {
    throw new DepthError(
      `${where}: depth tone "gamma" is ${tone.gamma}; a gamma at or below 0 maps every level to the same nearness, ` +
        'so the map would describe a flat part. It is a positive number, and 1 is the straight line.',
    );
  }
  if (tone.contrast <= 0) {
    throw new DepthError(
      `${where}: depth tone "contrast" is ${tone.contrast}; a contrast at or below 0 collapses the range onto the ` +
        'midpoint (or turns it inside out), so the map would describe a flat part. It is a positive number, and 1 ' +
        'leaves the range alone.',
    );
  }
}

export function checkMap(map: DepthMap): void {
  const { width, height, level } = map;
  if (!Number.isSafeInteger(width) || width <= 0 || !Number.isSafeInteger(height) || height <= 0) {
    throw new DepthError(`depth map is ${width}x${height}; expected positive integer dimensions`);
  }
  if (!(level instanceof Uint8Array) || level.length !== width * height) {
    throw new DepthError(`depth map has ${level?.length} levels; expected one byte per pixel for ${width}x${height}`);
  }
}

/**
 * Bilinear sample of the raw level at a part-local pixel position, y down.
 *
 * Pixel `i` covers `[i, i+1)` and its centre is at `i + 0.5`, so a position is
 * converted to centre space before interpolating — sampling at `i` without that
 * shift reads a value half a pixel off, which is invisible on a smooth sheet
 * and wrong at every edge. Positions outside the map clamp to the edge texel,
 * the same as a GPU's clamp-to-edge; a vertex out there is a separate refusal
 * the caller makes, and clamping here keeps this function total.
 */
export function sampleLevel(map: DepthMap, x: number, y: number): number {
  checkMap(map);
  finiteNumber(x, 'depth sample x');
  finiteNumber(y, 'depth sample y');
  const { width: w, height: h, level } = map;
  const u = x - 0.5;
  const v = y - 0.5;
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const fx = u - x0;
  const fy = v - y0;
  const cx = (i: number): number => (i < 0 ? 0 : i > w - 1 ? w - 1 : i);
  const cy = (j: number): number => (j < 0 ? 0 : j > h - 1 ? h - 1 : j);
  const x0c = cx(x0);
  const x1c = cx(x0 + 1);
  const y0c = cy(y0);
  const y1c = cy(y0 + 1);
  const l00 = level[y0c * w + x0c];
  const l10 = level[y0c * w + x1c];
  const l01 = level[y1c * w + x0c];
  const l11 = level[y1c * w + x1c];
  const top = l00 + (l10 - l00) * fx;
  const bottom = l01 + (l11 - l01) * fx;
  return top + (bottom - top) * fy;
}

/** A raw level in 0..255 to a nearness in 0..1, `near` applied and the curve run. */
export function toneLevel(rawLevel: number, near: DepthNear, tone: DepthTone): number {
  validateTone(tone, 'depth sample');
  finiteNumber(rawLevel, 'depth sample level');
  const nearness = near === 'white' ? rawLevel / 255 : 1 - rawLevel / 255;
  const curved = (Math.pow(nearness, tone.gamma) - 0.5) * tone.contrast + 0.5 + tone.bias;
  return curved < 0 ? 0 : curved > 1 ? 1 : curved;
}

/**
 * The whole chain at one position: sample, `near`, curve, scale.
 *
 * The four steps are the four places two implementations of one model can drift
 * apart, which is why the depth facade fixes their order and this function is
 * the only thing that runs them.
 */
export function sampleDepth(
  map: DepthMap,
  x: number,
  y: number,
  near: DepthNear,
  tone: DepthTone,
  zScale: number,
): number {
  validateZScale(zScale, 'depth sample');
  return toneLevel(sampleLevel(map, x, y), near, tone) * zScale;
}

/**
 * A digest of the map's pixels, so a claim can name the sheet it was made from.
 *
 * Over the levels alone, not the PNG file: the same depth re-encoded at a
 * different compression level is the same map, and a digest that changed with
 * the encoder would make provenance unfalsifiable in the direction that
 * matters — two runs the reader believes differ when they do not.
 */
export function depthDigest(map: DepthMap): string {
  checkMap(map);
  const h = createHash('sha256');
  const header = new Uint8Array(8);
  new DataView(header.buffer).setUint32(0, map.width);
  new DataView(header.buffer).setUint32(4, map.height);
  h.update(header);
  h.update(map.level);
  return h.digest('hex').slice(0, 16);
}
