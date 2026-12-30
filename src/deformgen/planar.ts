import type { ModelReading, Samples } from './sampling.ts';

export function sampleAffine(
  { setup, count, offsets, round, widen, enveloped }: Samples,
  scale: [number, number],
  origin: [number, number] | undefined,
  det: number,
): ModelReading {
  const about = origin ?? [0, 0];
  for (let v = 0; v < count; v++) {
    offsets[2 * v] = round(widen((scale[0] - 1) * (setup[2 * v] - about[0])));
    offsets[2 * v + 1] = round(widen((scale[1] - 1) * (setup[2 * v + 1] - about[1])));
  }
  const identity = round(scale[0] - 1) === 0 && round(scale[1] - 1) === 0;
  const identitySpelling = 'scale [1, 1]';
  const sampledTo =
    `A scale about a fixed point moves nothing that SITS on it, so every vertex this attachment has lies at ` +
    `about=[${about[0]}, ${about[1]}] on the axis the scale changes — the geometry has collapsed onto the point ` +
    'the key holds still';
  const stated = `scale=[${scale[0]}, ${scale[1]}]${origin === undefined ? '' : ` about=[${about[0]}, ${about[1]}]`}`;
  const formula = 'dx = (sx − 1)·(x − ax),   dy = (sy − 1)·(y − ay)';
  const derived = [
    `sx − 1 = ${round(scale[0] - 1)}`,
    `sy − 1 = ${round(scale[1] - 1)}`,
    !enveloped
      ? `det = sx·sy = ${round(det)} > 0, so no triangle can reverse`
      : `det = sx·sy = ${round(det)} > 0 un-enveloped; the envelope weighs each vertex alone, so the keyed map is not affine and A39 measures it`,
  ];
  return { stated, formula, derived, identity, identitySpelling, sampledTo };
}

export function sampleWave(
  { setup, count, offsets, round, widen }: Samples,
  along: 0 | 1, axis: 0 | 1, amplitude: number, wavelength: number, phase: number,
): ModelReading {
  const phaseRad = (phase * Math.PI) / 180;
  const k = (2 * Math.PI) / wavelength;
  for (let v = 0; v < count; v++) {
    const d = amplitude * Math.sin(k * setup[2 * v + along] + phaseRad);
    offsets[2 * v + axis] = round(widen(d));
    offsets[2 * v + (1 - axis)] = 0;
  }
  const an = along === 0 ? 'x' : 'y';
  const identity = round(amplitude) === 0;
  const identitySpelling = 'amplitude 0';
  // The sampling fact, measured off the array this call was handed rather
  // than inferred from a topology the compiler does not have: it knows which
  // coordinates it read, not where anybody's rows are. The smallest gap
  // between two distinct ones is the finest detail the geometry can carry,
  // and the ratio to it is the rule `gallery/nod`'s README states.
  const distinct = [...new Set(Array.from({ length: count }, (_, v) => setup[2 * v + along]))].sort((p, q) => p - q);
  let gap = Infinity;
  for (let i = 1; i < distinct.length; i++) gap = Math.min(gap, distinct[i] - distinct[i - 1]);
  const sampledTo =
    distinct.length < 2
      ? `Every vertex sits at ${an}=${distinct[0]}, so one value of the sinusoid covers the whole attachment and ` +
        'this phase is where that one value crosses zero. A wave needs the coordinate it reads to VARY across the ' +
        'geometry; a part that displaces as a whole is a bone, not a deform'
      : `The closest two distinct ${an} coordinates in this attachment are ${round(gap)} apart, and a sinusoid has ` +
        `to be sampled to exist: a wavelength of at least 4x that (${round(4 * gap)}) to read as a wave at all and ` +
        `8x (${round(8 * gap)}) to read as a curve, where this key states ${round(wavelength / gap)}x. At 2x every ` +
        'sample lands on the same pair of phases, and at the zero crossings that pair is (0, 0). `gallery/nod`\'s ' +
        'README carries that rule and the measured table behind it';
  const stated = `amplitude=${amplitude} wavelength=${wavelength} phase=${phase} along=${an} axis=${axis === 0 ? 'x' : 'y'}`;
  const formula = `d${axis === 0 ? 'x' : 'y'} = amplitude · sin(2π·${an}/wavelength + phase)`;
  const derived = [`2π/wavelength = ${round(k)} rad per unit`, `phase = ${round(phaseRad)} rad`];
  return { stated, formula, derived, identity, identitySpelling, sampledTo };
}

export function sampleBend(
  { setup, count, offsets, round, widen, enveloped }: Samples,
  along: 0 | 1, axis: 0 | 1, amount: number, from: number, to: number, power: number,
): ModelReading {
  const span = to - from;
  let reach = 0;
  for (let v = 0; v < count; v++) {
    const u = (setup[2 * v + along] - from) / span;
    if (Math.abs(u) > reach) reach = Math.abs(u);
    offsets[2 * v + axis] = round(widen(amount * u ** power));
    offsets[2 * v + (1 - axis)] = 0;
  }
  const an = along === 0 ? 'x' : 'y';
  const identity = round(amount) === 0;
  const identitySpelling = 'amount 0';
  // `u` is 0 at `from` and 1 at `to`, so the two ways a stated bend vanishes
  // are both statements about where the geometry sits in that span — and
  // both are measured here rather than guessed.
  const sampledTo =
    reach === 0
      ? `Every vertex sits at ${an}=${from}, which is "from" — the end the bend is anchored at, where the ` +
        'displacement is 0 by construction. The span the key names does not cross the part it is keyed on'
      : `The furthest any vertex reaches into the span is u=${round(reach)} of 1, and u^${power} of that is ` +
        `${(reach ** power).toExponential(3)} — so the part occupies only the flat end of the curve. Move "to" to ` +
        'where the geometry actually ends, or lower the power';
  const stated = `amount=${amount} from=${from} to=${to} power=${power} along=${an} axis=${axis === 0 ? 'x' : 'y'}`;
  const formula = `d${axis === 0 ? 'x' : 'y'} = amount · u^${power},   u = (${an} − from) / (to − from)`;
  const derived = [
    `span = to − from = ${round(span)}`,
    power === 1 && !enveloped
      ? 'power 1 is an affine shear (det = 1), so no triangle can reverse'
      : power === 1
        ? 'power 1 is an affine shear (det = 1) un-enveloped; the envelope weighs each vertex alone, so the keyed map is not affine and A39 measures it'
      : `power ${power} is not affine — the gradient at u is ${power}·amount·u^${power - 1}/span, so it is 0 at "from"`,
  ];
  return { stated, formula, derived, identity, identitySpelling, sampledTo };
}
