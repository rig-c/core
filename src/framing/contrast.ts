import type { Plate, RGBA } from '../../tools/plate.ts';

/** Validate a scan once, keeping the per-pixel predicates free of shape checks. */
export function rgbaLength(where: string, width: number, height: number): number {
  const bytes = width * height * 4;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || !Number.isSafeInteger(bytes)) {
    throw new Error(`${where} size is ${width}x${height}, expected positive integer dimensions with a safe RGBA byte count`);
  }
  return bytes;
}

export function checkPlate(where: string, plate: Plate): void {
  const bytes = rgbaLength(where, plate.width, plate.height);
  if (!(plate.data instanceof Uint8Array) || plate.data.length !== bytes) {
    throw new Error(`${where} RGBA buffer has ${plate.data?.length} entries, expected ${bytes} Uint8Array bytes for ${plate.width}x${plate.height}`);
  }
}

export function checkBackground(background: RGBA): void {
  if (background.length !== 4) throw new Error(`framing background has ${background.length} channels, expected 4 RGBA channels`);
  for (let i = 0; i < 4; i++) {
    const value = background[i];
    if (!Number.isFinite(value) || value < 0 || value > 255) {
      throw new Error(`framing background[${i}] is ${value}, expected a finite channel in 0..255`);
    }
  }
}

/** How far a channel must move for a pixel to count as "not background". */
export const BACKGROUND_TOLERANCE = 8;

/**
 * How far a pixel is from the background, as the largest channel difference.
 *
 * Used two ways, and they have to be the same function or the two uses disagree
 * about where an edge is: as a threshold (`isContent`) and as a weight (the
 * sub-pixel edge estimate below).
 */
export function backgroundDistance(plate: Plate, x: number, y: number, background: RGBA): number {
  const [r, g, b] = plate.get(x, y);
  return Math.max(
    Math.abs(r - background[0]),
    Math.abs(g - background[1]),
    Math.abs(b - background[2]),
  );
}

export function isContent(plate: Plate, x: number, y: number, background: RGBA): boolean {
  return backgroundDistance(plate, x, y, background) > BACKGROUND_TOLERANCE;
}

/**
 * Where a shape stops, as opposed to where it is faintly visible.
 *
 * ## Why the content box does not use `BACKGROUND_TOLERANCE`
 *
 * `BACKGROUND_TOLERANCE` answers "is there anything here at all", at about 3 % of
 * a channel, and that is the right question for the union alpha and for
 * connected components. It is the wrong question for an *edge*, because the two
 * sides of this comparison do not render edges the same way: the reference frames
 * are drawn from the example's packed atlas, which for several rungs ships at
 * `scale: 0.5`, while the candidate is compiled from the loose full-size PNGs.
 * Same geometry, softer ramp — and at a 3 % threshold the softer ramp reaches
 * further out.
 *
 * Measured on rung 3's mechanical transcription, where the two sides are the same
 * skeleton and the true answer is "identical": at tolerance 8 the left edges
 * disagreed by **0.36 px**, which is enough to double the reported MAE.
 *
 * A blurred step crosses **half** its own contrast at the position of the
 * original step, whatever the blur — so the box is taken at half of a robust
 * estimate of a solid pixel's contrast, and the same disagreement drops to
 * **0.01 px**. The level is derived from the reference frames and used on both
 * sides, so it is one number rather than two that can drift apart.
 */
export const EDGE_FRACTION = 0.5;
/** Which quantile of the content's contrast counts as "a solid pixel". */
export const CONTENT_QUANTILE = 0.75;

/** Pooled contrast of everything that is not background, as a 0..255 histogram. */
export class ContrastHistogram {
  private readonly bins = new Float64Array(256);
  private counted = 0;

  add(plate: Plate, background: RGBA): void {
    checkPlate('ContrastHistogram plate', plate);
    checkBackground(background);
    for (let y = 0; y < plate.height; y++) {
      for (let x = 0; x < plate.width; x++) {
        const d = backgroundDistance(plate, x, y, background);
        if (d <= BACKGROUND_TOLERANCE) continue;
        this.bins[Math.min(255, Math.round(d))]++;
        this.counted++;
      }
    }
  }

  /** The half-maximum level, or the bare tolerance when nothing was counted. */
  level(): number {
    if (this.counted === 0) return BACKGROUND_TOLERANCE;
    const target = this.counted * CONTENT_QUANTILE;
    let seen = 0;
    for (let d = 0; d < 256; d++) {
      seen += this.bins[d];
      if (seen >= target) return Math.max(BACKGROUND_TOLERANCE, d * EDGE_FRACTION);
    }
    return BACKGROUND_TOLERANCE;
  }
}
