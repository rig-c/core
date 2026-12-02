// ---------------------------------------------------------------------------
// the seeded generator every random population draws from (issue #952)
// ---------------------------------------------------------------------------

/**
 * The selftest's seeded generator: Marsaglia's xorshift32 with the shift
 * triple (13, 17, 5) — "Xorshift RNGs", Journal of Statistical Software 8(14),
 * 2003, which lists that triple among the full-period ones. The step is a
 * bijection on the 2^32 − 1 nonzero 32-bit states with all of them on one
 * cycle, so the period is 2^32 − 1 = 4,294,967,295 from every seed — walked
 * once from state 1 back to state 1 in 4,294,967,295 steps when this was
 * written — and, the draw being the state, no two draws within a period are
 * equal. The seed enters through murmur3's 32-bit finaliser (`fmix32`), itself
 * a bijection with 0 its one fixed point, so neighbouring seeds (95621,
 * 95622, …) do not start on neighbouring states, whose first draws the linear
 * step would keep correlated. Every operation is a 32-bit integer operation
 * (`^`, `<<`, `>>>`, `Math.imul`) and the draw is the state over 2^32, exact
 * in a double: one seed is one sequence on every machine (`RG02`).
 *
 * ⚠️ What it replaced (issue #952): `s = (s * 1103515245 + 12345) % 2^31`
 * carried in doubles, copied three times. The product reaches 2^61, past the
 * 53 bits a double holds exactly, so the multiplication rounded and the map
 * was not the LCG its constants name (period 2^31): from every seed the file
 * used, the orbit fell within 927 to 8,888 draws into one cycle of 10,466
 * states, so a population drawing more than that re-drew its own sequence —
 * the constraint populations of 1,200, 400 and 900 rigs held 437, 102 and 176
 * distinct rigs. `RG03` holds the old map to the probe this one passes.
 *
 * Each generator made here is recorded with the draws taken from it, so that
 * `RG01` measures the populations that actually ran rather than a list kept
 * beside them.
 */
let SEEDED_DRAWS: Array<{ seed: number; draws: number }>;

function initializeSeededDraws(): void {
  SEEDED_DRAWS = [];
}
const XORSHIFT32_PERIOD = 2 ** 32 - 1;

/** murmur3's 32-bit finaliser: a bijection on 32-bit integers, 0 its fixed point. */
function fmix32(h: number): number {
  h >>>= 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** One xorshift32 step (13, 17, 5) on a nonzero 32-bit state. */
function xorshift32Step(x: number): number {
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  return x >>> 0;
}

/** The first state of a seed, or a refusal naming it: 0 is the step's fixed point, and a seed past 32 bits would be read as another. */
function seededState(seed: number): number {
  if (!Number.isInteger(seed) || seed < 1 || seed > XORSHIFT32_PERIOD) {
    throw new Error(`seededRandom: seed ${seed} is not an integer from 1 to ${XORSHIFT32_PERIOD} — 0 is xorshift32's fixed point, where every draw is 0, and a seed past 32 bits would be read as another seed`);
  }
  return fmix32(seed);
}

/** The draws of one seed in (0, 1), not recorded — what the `RG` controls probe with. */
function unrecordedRandom(seed: number): () => number {
  let x = seededState(seed);
  return () => {
    x = xorshift32Step(x);
    return x / 4294967296;
  };
}

/** The draws of one seed in (0, 1), recorded in `SEEDED_DRAWS` — what every population in this file draws from. */
function seededRandom(seed: number): () => number {
  const draw = unrecordedRandom(seed);
  const record = { seed, draws: 0 };
  SEEDED_DRAWS.push(record);
  return () => {
    record.draws += 1;
    return draw();
  };
}

export { initializeSeededDraws, seededRandom, SEEDED_DRAWS, unrecordedRandom, XORSHIFT32_PERIOD };
