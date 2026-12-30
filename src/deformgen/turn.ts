import type { ModelReading, Samples } from './sampling.ts';

/** A cylinder and a sampled surface supply z to the same projection. */
export function projectTurn(
  { setup, count, offsets, round, widen }: Samples,
  kind: 'yaw' | 'pitch',
  degrees: number,
  origin: number | undefined,
  narrowing: boolean,
  radius: number,
  depth: readonly number[] | null,
  outside: (vertex: number, position: number, excess: number) => never,
): ModelReading {
  const about = origin ?? 0;
  const fromDepth = depth !== null;
  const rad = (degrees * Math.PI) / 180;
  const cosMinus1 = Math.cos(rad) - 1;
  const sin = Math.sin(rad);
  // The driving coordinate is the one the axis is perpendicular to: x for a
  // yaw (a vertical axis), y for a pitch (a horizontal one). The other
  // component of every pair is 0, because a turn about an axis moves
  // nothing along it.
  const along = kind === 'yaw' ? 0 : 1;
  for (let v = 0; v < count; v++) {
    const u = setup[2 * v + along] - about;
    // A vertex outside the cylinder has no surface to be painted on, and
    // clamping its depth to 0 would silently evaluate a DIFFERENT model
    // there — a flat edge on a curved part. Refused by name instead: this is
    // FACE §4's "read R off the depth table, never off the PNG" as a check.
    if (!fromDepth && Math.abs(u) > radius) outside(v, setup[2 * v + along], Math.abs(u) - radius);
    // A depth map needs no such check: it states a surface everywhere it
    // covers, and a vertex it does NOT cover was already refused when the
    // mesh was built (`sampleContourDepth`) rather than here, where the
    // sheet is long out of reach.
    const z = fromDepth ? depth[v] : Math.sqrt(radius * radius - u * u);
    const d = (narrowing ? u * cosMinus1 : 0) - z * sin;
    offsets[2 * v + along] = round(widen(d));
    offsets[2 * v + (1 - along)] = 0;
  }
  const identity = (narrowing ? round(cosMinus1) === 0 : true) && round(sin) === 0;
  const identitySpelling = 'degrees 0';
  const sampledTo = fromDepth
    ? `The turn is ${degrees}°, and a projection of it can only vanish where every vertex shares one ` +
      `${kind === 'yaw' ? 'x' : 'y'} AND one depth — check the depth map's sampled range in the mesh report, ` +
      'which is 0 wide when the sheet is flat where this part sits'
    : `The turn is ${degrees}°, and a projection of it can only vanish where every vertex shares one ` +
      `${kind === 'yaw' ? 'x' : 'y'} — check that this attachment's setup geometry is the shape the radius says it is`;
  const c = kind === 'yaw' ? 'x' : 'y';
  const narrowingNote = narrowing ? '' : ' narrowing=false';
  const stated = fromDepth
    ? `depth=true degrees=${degrees}${origin === undefined ? '' : ` about=${about}`}${narrowingNote}`
    : `radius=${radius} degrees=${degrees}${origin === undefined ? '' : ` about=${about}`}${narrowingNote}`;
  const formula = fromDepth
    ? narrowing
      ? `d${c} = (${c}−about)·(cos t − 1) − z·sin t,   z = the vertex's sampled depth`
      : `d${c} = −z·sin t,   z = the vertex's sampled depth`
    : narrowing
      ? `d${c} = (${c}−about)·(cos t − 1) − z·sin t,   z = √(radius² − (${c}−about)²)`
      : `d${c} = −z·sin t,   z = √(radius² − (${c}−about)²)`;
  const derived = [
    `t = ${round(rad)} rad`,
    ...(narrowing ? [`cos t − 1 = ${round(cosMinus1)}`] : []),
    `sin t = ${round(sin)}`,
  ];
  if (fromDepth) {
    const zs = depth;
    let zlo = Infinity;
    let zhi = -Infinity;
    for (const z of zs) {
      if (z < zlo) zlo = z;
      if (z > zhi) zhi = z;
    }
    // The depth range is what a reader checks the amplitude against: the
    // deepest vertex moves `−zhi·sin t`, and that number is the one that
    // either matches the art or does not.
    derived.push(`z ∈ [${round(zlo)}, ${round(zhi)}] over ${zs.length} vertices`);
    derived.push(`deepest shift = −z_max·sin t = ${round(-zhi * sin)}`);
  } else {
    derived.push(`centre shift = −radius·sin t = ${round(-radius * sin)}`);
  }
  return { stated, formula, derived, identity, identitySpelling, sampledTo };
}
