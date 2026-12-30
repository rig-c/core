import { probeDetail } from '../../support/report.ts';
import { runtimeCurveLengths, pathChainOf } from '../../support/path-curve-probes.ts';
import { readPathLengths, chordCurveLengths, pathFloat } from './path-geometry.ts';
import type { createContext } from './context.ts';

export function runCurves({ say }: ReturnType<typeof createContext>): void {
  // --- the arc lengths ARE the runtime's own measurement (issue #560) --------
  //
  // Two shapes, one control each, both built the same way: anchor the
  // transcription to the real `PathConstraint` on the runtime's own chain, then
  // read the emitted figure off the chain the COMPILER measured — which for this
  // fixture is the emitted vertices themselves, because its path slot hangs off
  // `root` at the origin.
  const arcLengthProbes = (what: string, closed: boolean): string[] => {
    const read = readPathLengths(closed);
    const probes: string[] = [];
    // 1. The transcription is the runtime's, proved against the runtime.
    const onRuntimeChain = runtimeCurveLengths(read.world);
    if (onRuntimeChain.length !== read.curves.length) {
      probes.push(
        `${what}: the transcription measured ${onRuntimeChain.length} curve(s) on the chain PathConstraint ` +
          `measured ${read.curves.length} on, so nothing below is comparing the same curves`,
      );
    }
    for (let i = 0; i < Math.min(onRuntimeChain.length, read.curves.length); i++) {
      if (!Object.is(onRuntimeChain[i], read.curves[i])) {
        probes.push(
          `${what}: on PathConstraint's OWN world chain the transcription gives curve ${i} = ` +
            `${onRuntimeChain[i].toPrecision(17)} where PathConstraint.curves holds ` +
            `${read.curves[i].toPrecision(17)} — the two are not the same computation`,
        );
      }
    }
    // 2. The emitted figure is that computation on the compiler's own chain —
    //    the CLOSED one on both shapes since issue #804, because the array is
    //    `vertexCount / 3` long on both and an open path's last entry is the
    //    wrap-around curve. The open chain is its prefix, so every entry the
    //    runtime reads is compared exactly as before.
    const chain = pathChainOf(read.vertices, true);
    const want = runtimeCurveLengths(chain);
    const chord4 = chordCurveLengths(chain, 4);
    const chord64 = chordCurveLengths(chain, 64);
    if (read.emitted.length !== want.length) {
      probes.push(`${what}: rigc emitted ${read.emitted.length} length(s) for ${want.length} curve(s)`);
    }
    let separated = 0;
    for (let i = 0; i < Math.min(read.emitted.length, want.length); i++) {
      if (pathFloat(read.emitted[i]) !== pathFloat(want[i])) {
        probes.push(
          `${what}: curve ${i} was emitted as ${read.emitted[i]} (float ${pathFloat(read.emitted[i])}) where ` +
            `PathConstraint's forward difference measures ${want[i].toPrecision(17)} (float ${pathFloat(want[i])}) — ` +
            `a 4-chord sum would give ${chord4[i].toPrecision(17)} and a 64-chord sum ${chord64[i].toPrecision(17)}`,
        );
      }
      if (pathFloat(want[i]) !== pathFloat(chord64[i])) separated++;
    }
    // 3. The fixture still discriminates: a control that cannot tell the
    //    runtime's computation from the sampler #560 replaced, at the precision
    //    the file carries, is checking nothing. ⚠️ The 64-chord sum and not the
    //    4-chord one, since issue #716: the 4-chord sum agrees with the forward
    //    difference to about nine significant digits, below a float32's, so an
    //    emitted file — the editor's or, now, rigc's — separates the two only
    //    where they straddle a float's boundary, and clause 1 is what pins the
    //    transcription at double precision.
    if (separated === 0) {
      probes.push(
        `${what}: no curve of this fixture separates the forward difference from a 64-chord sum at the emitted ` +
          'float precision, so the comparison above would pass on that sampler as well — the fixture has stopped ' +
          'discriminating',
      );
    }
    return probes;
  };
  const ARC_LENGTH_ORIGIN =
    'issue #560. `lengths` is not a measurement of the Bezier, it is the number the field\'s consumer computes when ' +
    'it is not given one, and the consumer is `PathConstraint`. rigc ran a 64-chord sum instead — closer to ' +
    'calculus, 0.70 % away from the runtime, and worth 4.96 px mean MAE on the round trip of a rig with a path ' +
    'constraint on it. ⭐ The negative half is the point: a 4-chord sum agrees with the forward difference to ' +
    'about nine significant digits, which no emitted file can resolve because float32 cannot hold it — so the ' +
    'transcription is asserted against the runtime\'s own chain at double precision, and the emitted lengths at the ' +
    'float the file carries (issue #716: under the six decimals rigc emitted until then, the file could resolve it)';
  const ARC_LENGTH_CLEAN =
    'the selftest\'s forward difference (runtimeCurveLengths) reproduces PathConstraint.curves bit for bit on the runtime\'s ' +
    'own posed chain, and every emitted length is that same computation on the compiler\'s chain, on the same ' +
    'float32 — with at least one curve where the 64-chord sum #560 replaced lands on a different float';
  const openArc = arcLengthProbes('open path', false);
  const openArcHeld = openArc.length === 0;
  say(
    'PS67_AN_OPEN_PATHS_ARC_LENGTHS_ARE_THE_RUNTIMES_OWN_FORWARD_DIFFERENCE_NOT_A_SAMPLER_THAT_AGREES',
    openArcHeld,
    probeDetail(openArcHeld, openArc, ARC_LENGTH_CLEAN),
    ARC_LENGTH_ORIGIN,
  );
  const closedArc = arcLengthProbes('closed path', true);
  const closedArcHeld = closedArc.length === 0;
  say(
    'PS68_A_CLOSED_PATHS_ARC_LENGTHS_ARE_THE_SAME_COMPUTATION_OVER_THE_WRAPPED_CHAIN',
    closedArcHeld,
    probeDetail(closedArcHeld, closedArc, ARC_LENGTH_CLEAN),
    `${ARC_LENGTH_ORIGIN}. The closed shape is a separate case because the chain it measures is a different one — ` +
      'the runtime rotates the points by one and repeats the first knot at the end, so a compiler that got the ' +
      'wrap-around curve wrong would still reproduce every open path it was ever shown',
  );

  // `PS69` stood here: ONE entry per curve the constraint reads, and the editor
  // writing one more on an open path. Issue #804 retired it by making rigc write
  // the editor's count — `vertexCount / 3` on both shapes — which `PS187` holds,
  // keeping the clause that mattered: never an entry SHORT of what is read.
}
