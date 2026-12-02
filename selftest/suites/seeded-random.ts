import { probeDetail, reportCase } from '../support/report.ts';
import { SEEDED_DRAWS, unrecordedRandom, XORSHIFT32_PERIOD } from '../support/seeded-draws.ts';

/** The generator this one replaced, kept as `RG03`'s plant: the float64 product rounds past 2^53. */
function replacedLcg(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

/** The first draw (1-based) equal to an earlier one within `length` draws, or null — the probe `RG01` passes and `RG03` fails. */
function firstRepeatedDraw(draw: () => number, length: number): number | null {
  const seen = new Set<number>();
  for (let i = 1; i <= length; i++) {
    const v = draw();
    if (seen.has(v)) return i;
    seen.add(v);
  }
  return null;
}

/** The replaced map's first repeated draw from a seed (1-based), by Brent's cycle search on its states — no bound assumed. */
function replacedFirstRepeat(seed: number): { tail: number; period: number } {
  const step = (s: number): number => (s * 1103515245 + 12345) % 2147483648;
  let power = 1;
  let lambda = 1;
  let tortoise = step(seed);
  let hare = step(tortoise);
  while (tortoise !== hare) {
    if (power === lambda) {
      tortoise = hare;
      power *= 2;
      lambda = 0;
    }
    hare = step(hare);
    lambda += 1;
  }
  let t = step(seed);
  let h = step(seed);
  for (let i = 0; i < lambda; i++) h = step(h);
  let tail = 0;
  while (t !== h) {
    t = step(t);
    h = step(h);
    tail += 1;
  }
  return { tail, period: lambda };
}

/** xorshift32 from its definition in BigInt arithmetic — a second implementation sharing no code with the one above. */
function bigintXorshift(seed: number, shifts: readonly [bigint, bigint, bigint] = [13n, 17n, 5n]): () => number {
  const M = 0xffffffffn;
  let h = BigInt(seed) & M;
  h ^= h >> 16n;
  h = (h * 0x85ebca6bn) & M;
  h ^= h >> 13n;
  h = (h * 0xc2b2ae35n) & M;
  h ^= h >> 16n;
  let x = h;
  return () => {
    x = (x ^ (x << shifts[0])) & M;
    x = x ^ (x >> shifts[1]);
    x = (x ^ (x << shifts[2])) & M;
    return Number(x) / 4294967296;
  };
}

/** `n` draws as their float64 bytes. */
function drawBytes(draw: () => number, n: number): Buffer {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = draw();
  return Buffer.from(out.buffer);
}

/**
 * The generator's own suite (issue #952). Registered after every suite that
 * draws, so `RG01` reads the draws the run actually took; a partial run that
 * ran none of them prints `RG01` as a SKIP and a HOLE.
 */
export function runSeededRandomSuite(): number {
  console.log('\n── seeded-random: every random population draws from xorshift32, whose period exceeds every population (issue #952) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const bySeed = new Map<number, { instances: number; draws: number; most: number }>();
  for (const r of SEEDED_DRAWS) {
    const was = bySeed.get(r.seed) ?? { instances: 0, draws: 0, most: 0 };
    bySeed.set(r.seed, { instances: was.instances + 1, draws: was.draws + r.draws, most: Math.max(was.most, r.draws) });
  }
  const seeds = [...bySeed.keys()].sort((a, b) => a - b);
  // Each seed in use is drawn past both what the run took from it and the replaced map's first repeat from it.
  const reach = new Map(seeds.map((s) => {
    const old = replacedFirstRepeat(s);
    return [s, { length: Math.max(bySeed.get(s)?.most ?? 0, old.tail + old.period + 1), old }] as const;
  }));

  // --- RG01: every seed the run drew from, drawn past the old period and past its use, repeats nothing --
  if (seeds.length === 0) {
    console.log('  SKIP  RG01 did not run: no suite in this run drew from seededRandom (name core or deform-core beside seeded-random in --only).');
    console.log('          ⚠️ This is a HOLE in this run, not a pass — that no population re-drew its own sequence was not measured here.');
  } else {
    const probes: string[] = [];
    let longest = { seed: 0, draws: 0 };
    let total = 0;
    let probed = 0;
    for (const s of seeds) {
      const use = bySeed.get(s);
      const r = reach.get(s);
      if (use === undefined || r === undefined) continue;
      total += use.draws;
      if (use.most > longest.draws) longest = { seed: s, draws: use.most };
      if (use.most >= XORSHIFT32_PERIOD) probes.push(`seed ${s}: one generator drew ${use.most} times, not below the period ${XORSHIFT32_PERIOD}`);
      const at = firstRepeatedDraw(unrecordedRandom(s), r.length);
      probed += r.length;
      if (at !== null) probes.push(`seed ${s}: draw ${at} of ${r.length} repeats an earlier one`);
    }
    const ok = probes.length === 0;
    say(
      'RG01_EVERY_SEED_THE_RUN_DREW_FROM_REPEATS_NOTHING_PAST_THE_OLD_PERIOD_AND_ITS_OWN_USE',
      ok,
      probeDetail(ok, probes, `${SEEDED_DRAWS.length} generator(s) over ${seeds.length} seed(s) took ${total} draws this run, the most from one generator ${longest.draws} (seed ${longest.seed}); each seed drawn afresh to the larger of its own use and the replaced map's first repeat from it — ${probed} draws in all — and not one draw equals an earlier one of its seed; the period is ${XORSHIFT32_PERIOD}`),
      'issue #952: the replaced generator fell into one cycle of 10,466 states from every seed, so a population drawing more re-drew itself and counted the same rig more than once. Read off the generators the run made, not off a list of seeds kept beside them',
    );
  }

  // --- RG02: one seed is one sequence — two generators, and a second implementation, byte for byte --
  {
    const probes: string[] = [];
    const REFERENCE_DRAWS = 4096;
    // A seed's reach by the rule `reach` applies: the run's own use of it, else the replaced map's first repeat from it.
    const reachOf = (s: number): number => {
      const known = reach.get(s)?.length;
      if (known !== undefined) return known;
      const old = replacedFirstRepeat(s);
      return old.tail + old.period + 1;
    };
    // Issue #998: a seed whose reach is below the reference length was drawn over fewer draws than the reference
    // and read as a disagreement that did not exist. The first such seed from 1 is found here rather than typed,
    // and compared like every other seed — it has to read green.
    let short = 1;
    while (reachOf(short) >= REFERENCE_DRAWS) short += 1;
    const fixed = [1, short, XORSHIFT32_PERIOD];
    const all = [...new Set([...fixed, ...seeds])].sort((a, b) => a - b);
    // Every seed is drawn over the larger of its reach and the reference length, and its BigInt twin over the same
    // count: the first REFERENCE_DRAWS of every seed are compared however short its reach, and so is every draw
    // its reach carries past them.
    const drawn = (s: number): number => Math.max(reachOf(s), REFERENCE_DRAWS);
    const differs = (bytes: Buffer, twin: () => number): boolean => !bytes.equals(drawBytes(twin, bytes.length / 8));
    let compared = 0;
    let longest = { seed: 0, n: 0 };
    for (const s of all) {
      const n = drawn(s);
      const a = drawBytes(unrecordedRandom(s), n);
      const b = drawBytes(unrecordedRandom(s), n);
      if (!a.equals(b)) probes.push(`seed ${s}: two generators differ within ${n} draws`);
      if (differs(a, bigintXorshift(s))) probes.push(`seed ${s}: the BigInt implementation differs within ${n} draws`);
      compared += n;
      if (n > longest.n) longest = { seed: s, n };
    }
    // The plants: each must disagree, or the comparison measures nothing where it claims to.
    // The reference with one shift changed.
    const plantedShift = drawBytes(bigintXorshift(1, [12n, 17n, 5n]), REFERENCE_DRAWS);
    const planted = plantedShift.equals(drawBytes(unrecordedRandom(1), REFERENCE_DRAWS));
    if (planted) probes.push('the BigInt reference with shift 13 made 12 still agrees with the generator');
    // The twin wrong at one draw alone, halved there.
    const wrongAt = (twin: () => number, at: number): (() => number) => {
      let i = 0;
      return () => {
        i += 1;
        const v = twin();
        return i === at ? v / 2 : v;
      };
    };
    // Past the short seed's own reach, at the last reference draw — what comparing over the reach alone would miss.
    const shortReach = reachOf(short);
    if (!differs(drawBytes(unrecordedRandom(short), drawn(short)), wrongAt(bigintXorshift(short), REFERENCE_DRAWS))) {
      probes.push(`seed ${short} (reach ${shortReach}): the BigInt twin wrong at draw ${REFERENCE_DRAWS} alone still agrees`);
    }
    // Past the reference length, at the last draw of the longest reach — what comparing over the reference alone would miss.
    if (longest.n <= REFERENCE_DRAWS) {
      probes.push(`no seed reaches past ${REFERENCE_DRAWS} draws, so a disagreement beyond them could not be planted`);
    } else if (!differs(drawBytes(unrecordedRandom(longest.seed), longest.n), wrongAt(bigintXorshift(longest.seed), longest.n))) {
      probes.push(`seed ${longest.seed}: the BigInt twin wrong at draw ${longest.n} alone, its last, still agrees`);
    }
    const ok = probes.length === 0;
    say(
      'RG02_ONE_SEED_IS_ONE_SEQUENCE_BYTE_FOR_BYTE_AND_A_SECOND_IMPLEMENTATION_AGREES',
      ok,
      probeDetail(ok, probes, `${all.length} seed(s) — 1, ${short} (the first whose reach, ${shortReach} draws, is below ${REFERENCE_DRAWS}), ${XORSHIFT32_PERIOD} and every seed this run drew from — each drawn twice to the same float64 bytes over the larger of its reach and ${REFERENCE_DRAWS}, ${compared} draws in all, and every one of them equal to a BigInt implementation written from the definition; that implementation disagrees with its first shift 12 instead of 13, wrong at draw ${REFERENCE_DRAWS} of seed ${short} alone, and wrong at draw ${longest.n} of seed ${longest.seed} alone`),
      'determinism is a contract (A18\'s rule for the selftest\'s own inputs): the same seed has to be the same population on every machine, and a 32-bit integer step whose draw is exact in a double is what makes that true; the BigInt twin shares no operator with it',
    );
  }

  // --- RG03: the plant — the replaced map, under RG01's probe, repeats on every seed --
  {
    const probes: string[] = [];
    const checked = seeds.length > 0 ? seeds : [1, 7, 9381, 12345];
    const cycles = new Set<number>();
    let earliest = { seed: 0, at: Number.POSITIVE_INFINITY };
    let latest = { seed: 0, at: 0 };
    for (const s of checked) {
      const old = reach.get(s)?.old ?? replacedFirstRepeat(s);
      const length = reach.get(s)?.length ?? old.tail + old.period + 1;
      const at = firstRepeatedDraw(replacedLcg(s), length);
      cycles.add(old.period);
      if (at === null) probes.push(`seed ${s}: the replaced map repeated nothing within ${length} draws`);
      else {
        if (at !== old.tail + old.period + 1) probes.push(`seed ${s}: the probe found the repeat at draw ${at}, the cycle search at ${old.tail + old.period + 1}`);
        if (at < earliest.at) earliest = { seed: s, at };
        if (at > latest.at) latest = { seed: s, at };
      }
    }
    const ok = probes.length === 0;
    say(
      'RG03_THE_REPLACED_GENERATOR_REPEATS_UNDER_THE_SAME_PROBE_ON_EVERY_SEED',
      ok,
      probeDetail(ok, probes, `the replaced \`(s * 1103515245 + 12345) % 2^31\` in doubles, over ${checked.length} seed(s): each repeats at the draw the cycle search predicts, from draw ${earliest.at} (seed ${earliest.seed}) to draw ${latest.at} (seed ${latest.seed}), onto cycle length(s) ${[...cycles].sort((a, b) => a - b).join(', ')} — the probe RG01 passes is red on it`),
      'a gate nobody has seen fail is not a gate: RG01\'s probe is only worth its green if it goes red on the generator the card measured, at the draw a second method (Brent\'s cycle search) predicts',
    );
  }

  // --- RG04: a seed that is not a 32-bit nonzero integer is refused by name --
  {
    const probes: string[] = [];
    const refusals: string[] = [];
    for (const s of [0, -1, 1.5, 2 ** 32, Number.NaN]) {
      try {
        unrecordedRandom(s);
        probes.push(`seed ${s} was accepted`);
      } catch (err) {
        const message = (err as Error).message;
        if (!message.startsWith(`seededRandom: seed ${s} is not an integer from 1 to ${XORSHIFT32_PERIOD}`)) probes.push(`seed ${s} refused as "${message}"`);
        else refusals.push(String(s));
      }
    }
    for (const s of [1, XORSHIFT32_PERIOD]) {
      try {
        const v = unrecordedRandom(s)();
        if (!(v > 0 && v < 1)) probes.push(`seed ${s}'s first draw is ${v}, not in (0, 1)`);
      } catch (err) {
        probes.push(`seed ${s} was refused: ${(err as Error).message}`);
      }
    }
    const ok = probes.length === 0;
    say(
      'RG04_A_SEED_THAT_IS_NOT_A_NONZERO_32_BIT_INTEGER_IS_REFUSED_BY_NAME',
      ok,
      probeDetail(ok, probes, `seeds ${refusals.join(', ')} each refused naming the seed and the range; 1 and ${XORSHIFT32_PERIOD}, the range's ends, accepted with a first draw inside (0, 1)`),
      'never invent a value: seed 0 would be a generator drawing 0 for ever, and a seed past 32 bits would silently be another seed — both are refused by name rather than mapped to something nearby',
    );
  }
  return bad;
}
