import { buildContourRig, CONTOUR_MOTION, DEPTH_Z_SCALE } from '../../support/contour-probes.ts';
import { A39 } from '../../support/mesh-geometry-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { validate, threadedModel } from '../../support/supplier-journal.ts';
import { turnDisplacement, type FoldLimit } from '../../../src/depth.ts';
import { checkCeilingDiagnostics } from './ceiling-diagnostics.ts';
import { checkCeilingTies } from './ceiling-ties.ts';
import type { Say } from './shared.ts';

export function checkTurnCeilings(say: Say): void {
  // --- the turn ceiling: the angle the sheet supports, said BEFORE a key ----
  //
  // A `yaw` moves each vertex to `x' = u·cos t − z·sin t`, so a triangle's
  // doubled signed area is linear in the two trig terms — `2A₀·cos t −
  // 2A_yaw·sin t`, where `A_yaw` is the setup area with z substituted for u —
  // and it crosses zero at `tan t = A₀/A_yaw`, exactly. The compiler now
  // reports the smallest such angle over the mesh, per axis and per direction.
  //
  // 🚨 The number is worth nothing unless it is the angle `A39` actually fires
  // at. Two derivations of one wall drift, and the compiler's runs on part
  // geometry while the gate's runs on the posed artifact through spine-core.
  // TC01 is what holds them together, and it is deliberately two-sided on all
  // FOUR ceilings, each of which lands on a DIFFERENT triangle (32, 46, 117, 9
  // on this fixture) — four independent readings, not one printed four times.
  //
  // Run red first, three ways:
  //   - y flipped in the bind mapping: 2/4. The yaw pair is unmoved and the
  //     pitch pair swaps, which is the whole reason this is not a yaw-only
  //     suite. ⚠️ Both ANGLES stayed identical on a symmetric dome, so the half
  //     that caught it is the triangle the report names, not the number.
  //   - the mapping dropped entirely: also 2/4, and only through the same
  //     channel — this fixture's part is at its native size, so the scale
  //     factor is 1 and dropping it is nothing but that y flip.
  //   - positions scaled by 3 with the y direction kept: 0/4, all four wrong
  //     and three of the four naming the wrong triangle too. This is the one
  //     that proves the unit relationship is guarded, and it had to be written
  //     specially, because the first two hid behind one channel.
  //
  // A fourth control comparing the ceiling at two `zScale`s against
  // `atan(tan t / 2)` was written and REMOVED: it is a self-comparison against
  // the same closed form the code runs, it passed the third mutant, and TC01
  // already pins the same quantity to 0.01° against an independent
  // implementation. Folding it in would have grown the pass count and checked
  // nothing new.
  const ceilingRig = (
    sheetKind: 'dome' | 'ramp' | 'flat',
    depth: Record<string, unknown>,
    motion?: Record<string, unknown>,
  ) =>
    buildContourRig(
      { type: 'mesh', image: 'blob.png', generator: { kind: 'grid', cols: 9, rows: 9, depth } },
      { depth: { kind: sheetKind }, invariants: { meshSlots: 1, meshTriangles: 200 }, motion },
    );
  const sheet = { image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE };
  const turnMotion = (kind: 'yaw' | 'pitch', degrees: number): Record<string, unknown> => ({
    ...CONTOUR_MOTION,
    animations: {
      turn: {
        duration: 1,
        tracks: [],
        deform: [{ slot: 'blob', attachment: 'blob', keys: [{ t: 1, transform: { kind, depth: true, degrees } }] }],
      },
    },
  });
  const gateAt = (kind: 'yaw' | 'pitch', degrees: number) => {
    const build = ceilingRig('dome', sheet, turnMotion(kind, degrees));
    return validate({
      skeletonText: build.result.skeletonText,
      atlasText: build.result.atlasText,
      atlasDir: build.opts.outDir,
      declaredDurations: build.result.declaredDurations,
      modelText: threadedModel(build.result, build.result.atlasText),
      rig: build.result.rig,
      profile: 'rig-play',
    });
  };

  const reported = ceilingRig('dome', sheet).result.meshes[0].depth?.ceiling;
  type Axis = ['yaw' | 'pitch', '+' | '-', FoldLimit | null];
  const axes: Axis[] = reported
    ? [
        ['yaw', '+', reported.yaw.positive],
        ['yaw', '-', reported.yaw.negative],
        ['pitch', '+', reported.pitch.positive],
        ['pitch', '-', reported.pitch.negative],
      ]
    : [];
  // A margin, not an epsilon: the two sides evaluate in different arithmetic
  // (part geometry here, a posed spine-core skeleton there) and the claim is
  // that the wall is in the same place, not that two floats agree.
  //
  // ⭐ 0.01° is chosen rather than picked: swept down, this suite still holds
  // at **0.001°** and separates at 0.0001°, so the margin is ten times the
  // measured disagreement between the two implementations. Tightening it
  // further would be testing float noise, and loosening it costs
  // discrimination — a systematic error smaller than the margin passes.
  const NUDGE = 0.01;
  const verdicts: string[] = [];
  let held = 0;
  for (const [kind, sign, limit] of axes) {
    if (limit === null) continue;
    const dir = sign === '+' ? 1 : -1;
    const under = gateAt(kind, dir * (limit.degrees - NUDGE));
    const over = gateAt(kind, dir * (limit.degrees + NUDGE));
    const overHit = over.failures.find((f) => f.assertion === A39);
    // The triangle the report NAMED has to be among the ones the gate names,
    // which is the half that a coincidentally-similar angle cannot satisfy.
    const named = overHit ? new RegExp(`triangle ${limit.triangle} \\[${limit.ids.join(',')}\\]`).test(overHit.detail) : false;
    const ok = !under.failures.some((f) => f.assertion === A39) && overHit !== undefined && named;
    if (ok) held++;
    verdicts.push(
      `${kind}${sign}${limit.degrees.toFixed(3)}° -> ` +
        `${under.failures.some((f) => f.assertion === A39) ? 'FOLDS under (wrong)' : 'green under'}, ` +
        `${overHit === undefined ? 'green over (wrong)' : named ? `refused over on triangle ${limit.triangle}` : 'refused over on ANOTHER triangle'}`,
    );
  }
  say(
    'TC01_THE_REPORTED_CEILING_IS_THE_ANGLE_A39_FIRES_AT_ON_THE_TRIANGLE_IT_NAMES',
    axes.length === 4 && held === axes.filter(([, , l]) => l !== null).length && held > 0,
    `${held}/${axes.filter(([, , l]) => l !== null).length} ceiling(s) held at ±${NUDGE}°: ${verdicts.join('; ')}`,
    'the compiler measures this wall from part geometry and A39 measures it from a posed artifact through spine-core; ' +
      'two derivations of one number drift, and a ceiling that is not the angle the gate refuses at is worse than none',
  );

  // A flat sheet has no gradient anywhere, so `A₀·cos t` is the whole area
  // and nothing folds short of a right angle. `none` is a different claim
  // from a large number and has to be reachable, or every "no ceiling" the
  // report ever prints is really an unmeasured one.
  const flat = ceilingRig('dome', sheet).result.meshes[0].depth?.ceiling;
  const flatCeiling = ceilingRig('flat', sheet).result.meshes[0].depth?.ceiling;
  // ⚠️ The clause said `all four ceilings` and alternated on ONE of them
  // (issue #638) — `CF17`'s shape: a branch the term selects, over a sentence
  // a different term decides. Planted with the flat sheet given a gradient in
  // y alone, the pitch ceilings appeared, `yaw.positive` stayed null, and the
  // line printed `all four ceilings null` on the run where two were not.
  const CEILING_SIDES = [
    ['yaw', 'positive'],
    ['yaw', 'negative'],
    ['pitch', 'positive'],
    ['pitch', 'negative'],
  ] as const;
  const flatFolded =
    flatCeiling === undefined ? [] : CEILING_SIDES.filter(([axis, side]) => flatCeiling[axis][side] !== null);
  say(
    'TC02_A_SHEET_WITH_NO_GRADIENT_REPORTS_NO_CEILING_RATHER_THAN_A_LARGE_ONE',
    flatCeiling !== undefined &&
      flatCeiling.yaw.positive === null &&
      flatCeiling.yaw.negative === null &&
      flatCeiling.pitch.positive === null &&
      flatCeiling.pitch.negative === null &&
      flatCeiling.measured > 0 &&
      flat?.yaw.positive != null,
    `a flat sheet: ${flatCeiling?.measured} triangle(s) measured, ` +
      `${flatFolded.length === 0 ? 'all four ceilings null' : `${4 - flatFolded.length} of four ceilings null — ${flatFolded.map(([axis, side]) => `${axis}.${side}`).join(', ')} folded`}` +
      `; the dome beside it reports ` +
      `yaw +${flat?.yaw.positive?.degrees.toFixed(2)}°, so the null is the sheet and not the reader`,
    'an assertion with nothing to measure reports SKIP and never a pass — the same rule for a figure: a sheet that ' +
      'cannot fold anything must say so, and printing 90° would be quoting a limit nothing measured',
  );

  // ⭐ Rewritten by its own red run, which is why it is the sharper claim.
  // It first asserted only that the two axes "differ" on a sheet rising in x,
  // and the pitch ceiling came back NULL — not different, absent. That is
  // arithmetic, not an accident: a `pitch` substitutes z into the y slot, so
  // `A_pitch = Δx_b·Δz_c − Δx_c·Δz_b`, and on a sheet where `z = kx` every
  // `Δz` is `kΔx`, which makes that expression identically ZERO. **A depth
  // that varies linearly along one axis cannot fold the other, at any angle.**
  //
  // So the control states the exact zero and puts the dome beside it as the
  // positive control: a reader that always returned null for a pitch would
  // satisfy the first half and fail the second.
  const ramp = ceilingRig('ramp', sheet).result.meshes[0].depth?.ceiling;
  const dome = ceilingRig('dome', sheet).result.meshes[0].depth?.ceiling;
  say(
    'TC03_A_DEPTH_LINEAR_ALONG_ONE_AXIS_CANNOT_FOLD_THE_OTHER_AT_ANY_ANGLE',
    ramp !== undefined &&
      ramp.yaw.positive !== null &&
      ramp.pitch.positive === null &&
      ramp.pitch.negative === null &&
      dome?.pitch.positive != null,
    `a sheet rising linearly in x: yaw +${ramp?.yaw.positive?.degrees.toFixed(3)}° and pitch ` +
      `${ramp?.pitch.positive === null && ramp.pitch.negative === null ? 'unfoldable on both sides, as A_pitch is identically zero' : 'FOLDABLE, which the arithmetic forbids'}; ` +
      `the dome beside it folds a pitch at +${dome?.pitch.positive?.degrees.toFixed(3)}°, so the null is the sheet`,
    'the two axes substitute z into different slots of the same area, and a reader that computed one and reported ' +
      'it twice — or one that returned null for the axis it never implemented — passes every other control here',
  );

  checkCeilingDiagnostics(say);
  checkCeilingTies(say, turnMotion, NUDGE);

  // TC08 — with `"narrowing": false` (issue #1584), the deformed area is
  // `A₀ − A_axis·sin t` (not `A₀·cos t − A_axis·sin t`), so the ceiling is
  // `asin(|A₀ / A_axis|)` for `|A₀ / A_axis| < 1` and triangles with
  // `|A₀ / A_axis| >= 1` do not fold at any real angle.
  const turnMotionNoNarrow = (kind: 'yaw' | 'pitch', degrees: number): Record<string, unknown> => ({
    ...CONTOUR_MOTION,
    animations: {
      turn: {
        duration: 1,
        tracks: [],
        deform: [{ slot: 'blob', attachment: 'blob', keys: [{ t: 1, transform: { kind, depth: true, degrees, narrowing: false } }] }],
      },
    },
  });
  const bothNoNarrowMotion: Record<string, unknown> = {
    ...CONTOUR_MOTION,
    animations: {
      turn_yaw: {
        duration: 1,
        tracks: [],
        deform: [{ slot: 'blob', attachment: 'blob', keys: [{ t: 1, transform: { kind: 'yaw', depth: true, degrees: 5, narrowing: false } }] }],
      },
      turn_pitch: {
        duration: 1,
        tracks: [],
        deform: [{ slot: 'blob', attachment: 'blob', keys: [{ t: 1, transform: { kind: 'pitch', depth: true, degrees: 5, narrowing: false } }] }],
      },
    },
  };
  const gateAtNoNarrow = (kind: 'yaw' | 'pitch', degrees: number) => {
    const build = ceilingRig('dome', sheet, turnMotionNoNarrow(kind, degrees));
    return validate({
      skeletonText: build.result.skeletonText,
      atlasText: build.result.atlasText,
      atlasDir: build.opts.outDir,
      declaredDurations: build.result.declaredDurations,
      modelText: threadedModel(build.result, build.result.atlasText),
      rig: build.result.rig,
      profile: 'rig-play',
    });
  };
  const reportedNoNarrow = ceilingRig('dome', sheet, bothNoNarrowMotion).result.meshes[0].depth?.ceiling;
  const noNarrowAxes: Array<['yaw' | 'pitch', '+' | '-', FoldLimit | null, FoldLimit | null]> =
    reported && reportedNoNarrow
      ? [
          ['yaw', '+', reportedNoNarrow.yaw.positive, reported.yaw.positive],
          ['yaw', '-', reportedNoNarrow.yaw.negative, reported.yaw.negative],
          ['pitch', '+', reportedNoNarrow.pitch.positive, reported.pitch.positive],
          ['pitch', '-', reportedNoNarrow.pitch.negative, reported.pitch.negative],
        ]
      : [];
  const tc08Probes: string[] = [];
  const tc08Verdicts: string[] = [];
  if (noNarrowAxes.length !== 4) tc08Probes.push('dome ceiling with narrowing=false was not reported');
  for (const [kind, sign, limit, atanLimit] of noNarrowAxes) {
    if (limit === null || atanLimit === null) {
      tc08Probes.push(`${kind}${sign}: missing ceiling (${limit?.degrees ?? 'null'} vs atan ${atanLimit?.degrees ?? 'null'})`);
      continue;
    }
    // Planted mutant check: a ceiling reader that ignores `narrowing: false`
    // and reports the `atan` ceiling is strictly smaller than `asin` on every
    // side (`asin(r) > atan(r)` for `0 < r < 1`) and counts triangles with
    // `|A₀ / A_axis| >= 1` as foldable.
    if (!(limit.degrees > atanLimit.degrees && limit.count < atanLimit.count)) {
      tc08Probes.push(
        `${kind}${sign}: narrowing=false reported ${limit.degrees}° over ${limit.count} triangle(s) where atan reported ${atanLimit.degrees}° over ${atanLimit.count}`,
      );
    }
    const dir = sign === '+' ? 1 : -1;
    const under = gateAtNoNarrow(kind, dir * (limit.degrees - NUDGE));
    const over = gateAtNoNarrow(kind, dir * (limit.degrees + NUDGE));
    const overHit = over.failures.find((f) => f.assertion === A39);
    const named = overHit ? new RegExp(`triangle ${limit.triangle} \\[${limit.ids.join(',')}\\]`).test(overHit.detail) : false;
    if (under.failures.some((f) => f.assertion === A39)) tc08Probes.push(`${kind}${sign}: A39 fired ${NUDGE}° under ${limit.degrees}°`);
    if (overHit === undefined) tc08Probes.push(`${kind}${sign}: A39 stayed green ${NUDGE}° over ${limit.degrees}°`);
    else if (!named) tc08Probes.push(`${kind}${sign}: A39 named ${overHit.detail} instead of triangle ${limit.triangle}`);
    tc08Verdicts.push(`${kind}${sign}${limit.degrees.toFixed(3)}° (atan ${atanLimit.degrees.toFixed(3)}°, ${limit.count}/${atanLimit.count} tris)`);
  }
  // Also verify `turnDisplacement` with `narrowing = false` equals `-z * sin t` to tolerance 0,
  // and a mutant keeping `u * (cos t - 1)` disagrees by `|u * (cos t - 1)|`.
  const dispRad = (18 * Math.PI) / 180;
  const dispGot = turnDisplacement(40, 25, dispRad, false);
  const dispWant = -25 * Math.sin(dispRad);
  const dispMutant = turnDisplacement(40, 25, dispRad, true);
  if (dispGot !== dispWant) tc08Probes.push(`turnDisplacement(40, 25, 18°, false) returned ${dispGot}, wanted ${dispWant}`);
  if (dispMutant === dispWant) tc08Probes.push('planted narrowing=true mutant agreed with narrowing=false on u=40');
  let mixedDomeRefusal: string | null = null;
  try {
    ceilingRig('dome', sheet, {
      ...CONTOUR_MOTION,
      animations: {
        turn_b: {
          duration: 1,
          tracks: [],
          deform: [{ slot: 'blob', attachment: 'blob', keys: [{ t: 1, transform: { kind: 'yaw', depth: true, degrees: 5 } }] }],
        },
        turn_a: {
          duration: 1,
          tracks: [],
          deform: [{ slot: 'blob', attachment: 'blob', keys: [{ t: 1, transform: { kind: 'yaw', depth: true, degrees: 5, narrowing: false } }] }],
        },
      },
    });
  } catch (err) {
    mixedDomeRefusal = (err as Error).message;
  }
  if (
    mixedDomeRefusal === null ||
    !/deform default\/blob\/blob keys "yaw" with narrowing=false in animation "turn_a" and with narrowing=true in animation "turn_b"/.test(
      mixedDomeRefusal,
    )
  ) {
    tc08Probes.push(`mixed narrowing across animations on default/blob/blob refusal was ${JSON.stringify(mixedDomeRefusal)}`);
  }
  const tc08Held = tc08Probes.length === 0;
  say(
    'TC08_NARROWING_FALSE_RECOMPUTES_THE_CEILING_AS_ASIN_AND_MATCHES_A39',
    tc08Held,
    probeDetail(
      tc08Held,
      tc08Probes,
      `4/4 asin ceiling(s) strictly above atan and held by A39 at ±${NUDGE}° (${tc08Verdicts.join('; ')}); ` +
        `turnDisplacement(40, 25, 18°, false) = ${dispGot.toFixed(6)} (diff ${Math.abs(dispGot - dispWant)}, mutant diff ${Math.abs(dispMutant - dispWant).toFixed(6)})`,
    ),
    'issue #1584: without the u·(cos t − 1) term the deformed area is A₀ − A_axis·sin t, so a ceiling left on ' +
      'atan(|A₀ / A_axis|) would report a lower angle than the one A39 actually refuses at',
  );
}
