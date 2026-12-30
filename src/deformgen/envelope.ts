import type { Samples } from './sampling.ts';

/** The mask has already been sampled in emitted vertex order. */
export function maskWeights(mask: string, levels: readonly number[], round: Samples['round']) {
  const count = levels.length;
  const weights = levels.map((level) => round(level));
  const stated = `mask=${mask}`;
  const formula = 'w = the soft mask\'s level at the vertex, black 0 and white 1';
  const carried = weights.filter((w) => w > 0).length;
  const reach = `The mask "${mask}" weighs ${carried} of ${count} vertices above 0.`;
  return { weights, stated, formula, reach };
}

/** Measure the ramp's reach in the same space the model read. */
export function rampWeights(
  setup: readonly number[], axis: [number, number], from: number, to: number,
  shape: 'linear' | 'smooth', round: Samples['round'],
) {
  const count = setup.length / 2;
  const span = to - from;
  let lo = Infinity;
  let hi = -Infinity;
  const weights = new Array<number>(count);
  for (let v = 0; v < count; v++) {
    const p = axis[0] * setup[2 * v] + axis[1] * setup[2 * v + 1];
    if (p < lo) lo = p;
    if (p > hi) hi = p;
    const u = Math.min(1, Math.max(0, (p - from) / span));
    weights[v] = round(shape === 'linear' ? u : u * u * (3 - 2 * u));
  }
  const stated = `axis=[${axis[0]}, ${axis[1]}] from=${from} to=${to} shape=${shape}`;
  const formula =
    `w = ${shape === 'linear' ? 'u' : 'u²(3 − 2u)'},   u = clamp((axis · position − from) / (to − from), 0, 1)`;
  const reach =
    count === 0
      ? 'The attachment has no vertices.'
      : `Along [${axis[0]}, ${axis[1]}] this attachment's vertices sit at ${round(lo)} to ${round(hi)}, and the ramp ` +
        `rises from ${from} (weight 0) to ${to} (weight 1) — move "from" and "to" onto the part.`;
  return { weights, stated, formula, reach };
}
