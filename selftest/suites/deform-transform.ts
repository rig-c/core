import { blendRig } from '../support/blended-weight-probes.ts';
import { refusalOf } from '../support/build-probes.ts';
import { A39 } from '../support/mesh-geometry-probes.ts';
import { gateProbeArtifacts } from '../support/probe-build.ts';
import { refusal } from '../support/probe-refusal.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { timelineMotion } from '../support/rig-fixture-variants.ts';
import { TIMELINE_RIG, deformKeysOf } from '../support/timeline-pose-probes.ts';
import { buildTurnRig, turnRow, TURN_R, TURN_ROWS, TURN_COLUMNS, gateTurn, turnRefusal } from '../support/weighted-turn-probes.ts';
import { compile } from '../../src/compile.ts';
import { emittedDeformRun } from './deform-transform/emitted-run.ts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runAuthoredDepthCases } from './deform-transform/authored-depth.ts';
import { runDeformEnvelopeCases } from './deform-transform/envelope.ts';
import { BLEND_TRANSFORM, runBlendCases } from './deform-transform/blend.ts';

/**
 * A deform key stated as a MODEL, and the four rules that keep it one (#294).
 *
 * ⭐ The control the whole suite rests on is DT00: the fixture derives
 * `x·(cos t − 1) − z·sin t` from docs/FACE.md §1 itself (`turnRow`), the
 * compiler derives it in `src/deformgen.ts` from the same line, and the two have
 * to emit **the same bytes**. That is the only check that can tell a correct
 * generator from a plausible one — a generator compared against its own output
 * proves nothing, and a literal table here would be the measured number this
 * file's rules forbid.
 *
 * The rest are refusals, and each one is a silent wrong answer if it does not
 * fire: a model plus a hand-written run is two answers to one question; a model
 * on part of a run leaves a step at the run's edge (issue #313's other half); a
 * radius smaller than the part evaluates a flat edge on a curved surface; and an
 * affine with a non-positive determinant folds every triangle at once.
 */
function runDeformTransformSuite(): number {
  const dirs = writeProbeRig(TIMELINE_RIG);
  let bad = 0;
  console.log('\n── deform keys from a stated transform (#294) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  // --- DT00: the control — stated and transcribed emit the same bytes -------
  const transcribed = buildTurnRig(turnRow(12));
  const stated = buildTurnRig([], { transform: { kind: 'yaw', radius: TURN_R, degrees: 12 } });
  const sameBytes = transcribed.result.skeletonText === stated.result.skeletonText;
  const statedRun = emittedDeformRun(stated.result, 'turn', 'head', 1);
  say(
    'DT00_CONTROL_A_STATED_YAW_EMITS_THE_TRANSCRIBED_TABLE_BYTE_FOR_BYTE',
    sameBytes && statedRun.length === TURN_ROWS.length * TURN_COLUMNS.length * 2,
    sameBytes
      ? `${statedRun.length} numbers over ${TURN_ROWS.length}x${TURN_COLUMNS.length} vertices, and the two skeletons are ` +
          `identical; the row the fixture derived is [${turnRow(12).filter((_, i) => i % 2 === 0).join(', ')}]`
      : 'the stated model and the transcribed table emitted DIFFERENT skeletons',
    'the generator has to reproduce the closed form docs/FACE.md §1 states, and the only honest comparison is against ' +
      'a table this file derived independently',
  );

  // --- DT01: the model is not a way past the gate --------------------------
  //
  // A generated key is gated like any other, and the fold angle is a property of
  // the GRID rather than of how the numbers were written: the same projection
  // past the same angle has to fire A39 whichever spelling produced it.
  const statedGreen = gateTurn(stated);
  const statedFolded = gateTurn(buildTurnRig([], { transform: { kind: 'yaw', radius: TURN_R, degrees: 40 } }));
  const foldHit = statedFolded.failures.filter((f) => f.assertion === A39);
  say(
    'DT01_A_GENERATED_KEY_IS_GATED_LIKE_ANY_OTHER',
    statedGreen.failures.length === 0 && statedGreen.passed.includes(A39) && foldHit.length === 1,
    `12° stated: ${statedGreen.failures.length} failures with ${A39} ${statedGreen.passed.includes(A39) ? 'PASSED' : 'ABSENT'}; ` +
      `40° stated: ${foldHit.length} ${A39} failure(s) — ${foldHit[0]?.detail ?? '(none)'}`,
    'a construct that let a fold through because the numbers were generated rather than typed would be worse than the ' +
      'transcription it replaces',
  );

  // --- DT02: the other three closed forms, each derived here too ------------
  //
  // `flat` is the unweighted 4-vertex mesh at (0,0), (12,0), (12,8), (0,8), so
  // every expected value below is arithmetic a reader can do in their head.
  const runOf = (transform: Record<string, unknown>): number[] => {
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        timelineMotion({
          duration: 1,
          loop: false,
          tracks: [],
          deform: [{ slot: 'flat', attachment: 'flat', keys: [{ t: 0 }, { t: 1, transform }] }],
        }),
        null,
        2,
      )}\n`,
    );
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    return emittedDeformRun(built, 'move', 'flat', 1);
  };
  const FLAT: Array<[number, number]> = [
    [0, 0],
    [12, 0],
    [12, 8],
    [0, 8],
  ];
  const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;
  const affineWant = FLAT.flatMap(([x, y]) => [round6((2 - 1) * x), round6((0.5 - 1) * y)]);
  const waveWant = FLAT.flatMap(([x]) => [0, round6(3 * Math.sin((2 * Math.PI * x) / 48))]);
  const bendWant = FLAT.flatMap(([, y]) => [round6(5 * (y / 8) ** 2), 0]);
  const affineGot = runOf({ kind: 'affine', scale: [2, 0.5] });
  const waveGot = runOf({ kind: 'wave', amplitude: 3, wavelength: 48, phase: 0, along: 'x', axis: 'y' });
  const bendGot = runOf({ kind: 'bend', amount: 5, from: 0, to: 8, power: 2, along: 'y', axis: 'x' });
  const same = (a: number[], b: number[]): boolean => a.length === b.length && a.every((n, i) => n === b[i]);
  say(
    'DT02_AFFINE_WAVE_AND_BEND_EVALUATE_THE_CLOSED_FORMS_THEY_STATE',
    same(affineGot, affineWant) && same(waveGot, waveWant) && same(bendGot, bendWant),
    `affine scale [2, 0.5] -> [${affineGot.join(', ')}]; wave 3px/48px along x -> [${waveGot.join(', ')}]; ` +
      `bend 5px from y=0 to y=8 power 2 -> [${bendGot.join(', ')}]`,
    'each kind ships because a worked example needed it — affine for gallery/squash, bend for gallery/flex, yaw for ' +
      'gallery/portrait — and a kind whose arithmetic nothing checks is a table with extra steps',
  );

  // --- DT03: a model and a run are two answers to one question -------------
  const both = refusal(dirs, timelineMotion({
    duration: 1,
    loop: false,
    tracks: [],
    deform: [{ slot: 'flat', attachment: 'flat', keys: [{ t: 0 }, { t: 1, transform: { kind: 'affine', scale: [2, 1] }, vertices: [1, 1, 1, 1, 1, 1, 1, 1] }] }],
  }));
  const partial = refusal(dirs, timelineMotion({
    duration: 1,
    loop: false,
    tracks: [],
    deform: [{ slot: 'flat', attachment: 'flat', keys: [{ t: 0 }, { t: 1, fromVertex: 1, transform: { kind: 'affine', scale: [2, 1] } }] }],
  }));
  say(
    'DT03_A_TRANSFORM_WITH_A_RUN_OR_A_START_INDEX_IS_REFUSED',
    both !== null && /both a "transform" and a "vertices" run/.test(both) && partial !== null && /always starts at deform index 0/.test(partial),
    `with a run: ${JSON.stringify(both)}; with a start index: ${JSON.stringify(partial)}`,
    'a model applied to part of an attachment leaves a step at the end of its run, which is one half of the defect ' +
      'issue #313 records — the other half being that nothing measured it',
  );

  // --- DT04: the parameters that would evaluate a different model ----------
  const smallRadius = refusalOf(() => buildTurnRig([], { transform: { kind: 'yaw', radius: 100, degrees: 12 } }));
  const mirrored = refusal(dirs, timelineMotion({
    duration: 1,
    loop: false,
    tracks: [],
    deform: [{ slot: 'flat', attachment: 'flat', keys: [{ t: 0 }, { t: 1, transform: { kind: 'affine', scale: [-1, 1] } }] }],
  }));
  const stretchNotBend = refusal(dirs, timelineMotion({
    duration: 1,
    loop: false,
    tracks: [],
    deform: [{ slot: 'flat', attachment: 'flat', keys: [{ t: 0 }, { t: 1, transform: { kind: 'bend', amount: 5, from: 0, to: 8, along: 'y', axis: 'y' } }] }],
  }));
  const unknownKind = refusal(dirs, timelineMotion({
    duration: 1,
    loop: false,
    tracks: [],
    deform: [{ slot: 'flat', attachment: 'flat', keys: [{ t: 0 }, { t: 1, transform: { kind: 'twist', degrees: 4 } }] }],
  }));
  const noAmount = refusal(dirs, timelineMotion({
    duration: 1,
    loop: false,
    tracks: [],
    deform: [{ slot: 'flat', attachment: 'flat', keys: [{ t: 0 }, { t: 1, transform: { kind: 'bend', from: 0, to: 8, along: 'y', axis: 'x' } }] }],
  }));
  say(
    'DT04_A_PARAMETER_THAT_WOULD_EVALUATE_A_DIFFERENT_MODEL_IS_REFUSED_BY_NAME',
    smallRadius !== null &&
      /past it/.test(smallRadius) &&
      mirrored !== null &&
      /determinant/.test(mirrored) &&
      stretchNotBend !== null &&
      /the same coordinate/.test(stretchNotBend) &&
      unknownKind !== null &&
      /this spec evaluates/.test(unknownKind) &&
      noAmount !== null &&
      /"amount" is undefined/.test(noAmount),
    `radius inside the part: ${JSON.stringify(smallRadius)} | mirroring affine: ${JSON.stringify(mirrored)} | ` +
      `a bend that reads and displaces one axis: ${JSON.stringify(stretchNotBend)} | unknown kind: ${JSON.stringify(unknownKind)} | ` +
      `a field the spec did not state: ${JSON.stringify(noAmount)}`,
    'a radius smaller than the part would clamp its depth to 0 and evaluate a FLAT edge on a curved surface, and a ' +
      'non-positive determinant reverses every triangle at once — both are wrong answers rather than failures',
  );

  // --- DT05: a weighted attachment, and the one weighting a model refuses ---
  //
  // `bound`'s vertex 2 carries two bones. That was refused until issue #389 —
  // "no single space to evaluate a model in", which is true of the deform ARRAY
  // and false of the model — and it now compiles, with DT09/DT10 measuring where
  // its vertices land. What survives is the case the arithmetic does not cover:
  // `Σ wᵢ · Mᵢ · Mᵢ⁻¹ · D` is `D · Σ wᵢ`, so a vertex whose weights do not close
  // at 1 has no displacement that lands it where the model says, and 1e-3 is
  // `A20_MESH_WEIGHTS_COHERENT`'s own tolerance rather than a second one.
  const openWeights = refusalOf(() => {
    const short = writeProbeRig(blendRig(1));
    const motionPath = join(short.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        timelineMotion({
          duration: 1,
          loop: false,
          tracks: [],
          deform: [{ slot: 'band', attachment: 'band', keys: [{ t: 0 }, { t: 1, transform: BLEND_TRANSFORM }] }],
        }),
        null,
        2,
      )}\n`,
    );
    compile({ rigPath: short.rigPath, motionPath, outDir: short.outDir, imagesDir: short.dir });
  });
  const weightedControl = timelineMotion({
    duration: 1,
    loop: false,
    tracks: [],
    deform: [{ slot: 'bound', attachment: 'bound', keys: [{ t: 0 }, { t: 1, fromVertex: 1, vertices: [3, -3] }] }],
  });
  // 🚨 And the length of that attachment's deform array, which was wrong: the
  // emitted weight run is `boneCount` then `boneIndex, x, y, weight` per
  // influence — 5 numbers for a one-bone vertex — so `vertices.length / 3`
  // measured `bound` at 16 rather than 10 and let a 12-number run through. That
  // is the overrun A35 exists for, arriving in silence.
  const weightedOverrun = refusal(dirs, timelineMotion({
    duration: 1,
    loop: false,
    tracks: [],
    deform: [{ slot: 'bound', attachment: 'bound', keys: [{ t: 0 }, { t: 1, offset: 0, vertices: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] }] }],
  }));
  say(
    'DT05_A_WEIGHTED_ATTACHMENT_IS_MEASURED_AND_REFUSED_IN_INFLUENCES',
    openWeights !== null &&
      /weights sum to 0.9000 rather than 1/.test(openWeights) &&
      /A20_MESH_WEIGHTS_COHERENT/.test(openWeights) &&
      weightedOverrun !== null &&
      /deform array is 10 long \(5 bone influences\)/.test(weightedOverrun),
    `a model over weights that do not close at 1: ${JSON.stringify(openWeights)} | a 12-number run: ${JSON.stringify(weightedOverrun)}`,
    "`bound` has 4 vertices and 5 influences, so its array is 10 long; measuring it as vertices.length / 3 gave 16 and " +
      'made the overrun bar 6 numbers too wide on every weighted mesh in the repository',
  );

  // And the gate's own side of the same encoding: A35 re-derives the length from
  // the emitted file, and it had the same defect. Reached through the artifact
  // because the compiler now refuses the run before it is written.
  const weightedGateOverrun = gateProbeArtifacts(
    dirs,
    weightedControl,
    (skeleton) => {
      const animations = skeleton.animations as Record<string, Record<string, unknown>>;
      deformKeysOf(animations.move, 'bound')[1].vertices = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
    },
    'spine',
    // The break is A35's, which has not moved; what fires A47 and A48 here is the
    // probe's own muted ik and transform constraint, which the break does not
    // touch — so the document as it was built is their twin (issue #1025).
    { forge: () => undefined },
  );
  const gateHit = weightedGateOverrun.failures.filter((f) => f.assertion === 'A35_DEFORM_KEYS_FIT_THE_ATTACHMENT');
  say(
    'DT06_A35_MEASURES_A_WEIGHTED_ARRAY_IN_INFLUENCES_TOO',
    gateHit.length === 1 && gateHit[0].detail.includes('2..14') && gateHit[0].detail.includes('10-long'),
    gateHit.length === 0
      ? 'A35 accepted a run covering 2..14 of a 10-long deform array'
      : gateHit.map((f) => f.detail).join(' | '),
    'A35 read the raw weight run as three numbers per influence, which it is only AFTER the parser unpacks it — so ' +
      "the assertion built to catch a dropped tail measured `bound`'s array at 16 and would not have caught this one",
  );

  // --- DT07: a model the geometry sampled to nothing (issue #350) -----------
  //
  // `flat` is (0,0), (12,0), (12,8), (0,8), so it has exactly TWO distinct x
  // coordinates 12 apart — a sinusoid of wavelength 12 puts every one of them on
  // a zero crossing, which is `gallery/nod`'s ear at `wavelength 80` on 40-unit
  // rows with the numbers small enough to check by eye. The bend is the other
  // route to the same run: a span the part barely enters, where `u^power` is
  // real arithmetic that quantises to nothing.
  const wavedToNothing = refusal(dirs, timelineMotion({
    duration: 1,
    loop: false,
    tracks: [],
    deform: [{ slot: 'flat', attachment: 'flat', keys: [{ t: 0 }, { t: 1, transform: { kind: 'wave', amplitude: 3, wavelength: 12, phase: 0, along: 'x', axis: 'y' } }] }],
  }));
  const bentToNothing = refusal(dirs, timelineMotion({
    duration: 1,
    loop: false,
    tracks: [],
    deform: [{ slot: 'flat', attachment: 'flat', keys: [{ t: 0 }, { t: 1, transform: { kind: 'bend', amount: 5, from: 0, to: 800, power: 20, along: 'y', axis: 'x' } }] }],
  }));
  say(
    'DT07_A_STATED_MODEL_THAT_EVALUATES_TO_AN_ALL_ZERO_RUN_IS_REFUSED',
    wavedToNothing !== null &&
      /every one of this attachment's 4 vertices evaluates to an offset of 0/.test(wavedToNothing) &&
      /are 12 apart/.test(wavedToNothing) &&
      /at least 4x that \(48\)/.test(wavedToNothing) &&
      bentToNothing !== null &&
      /u=0.01 of 1/.test(bentToNothing),
    `a 3px wave whose every sample is a zero crossing: ${JSON.stringify(wavedToNothing)} | ` +
      `a 5px bend over a span the part barely enters: ${JSON.stringify(bentToNothing)}`,
    'both keys state a deformation, emit a run of zeros and GATE GREEN before this refusal — A35 is right that the ' +
      'run fits and A39 is right that no triangle moved, so the compiler is the only place it can be said (issue ' +
      '#350, found on the sixth gallery example)',
  );

  // And the other side of it, which is the whole distinguishing condition: a key
  // that MEANS the identity states it in its own parameters, and those still
  // compile — emitting exactly the same all-zero run. Without this control the
  // refusal above would be indistinguishable from "an all-zero run is refused",
  // which would break every honest way of writing "hold the setup pose" with a
  // model. `degrees: 360` is the one worth having: `sin t` there is −2.4e−16 in
  // float64, so a refusal testing `degrees !== 0` rather than the ROUNDED
  // scalars would refuse a whole revolution and be very hard to explain.
  // Caught rather than thrown: a refusal here is the failure this case is FOR,
  // and letting it abort the process would take every suite after this one with
  // it — a red that hides the rest of the run is worse feedback than a FAIL line.
  const identityRun = (label: string, transform: Record<string, unknown>): [string, number[] | string] => {
    try {
      return [label, runOf(transform)];
    } catch (err) {
      return [label, `REFUSED: ${err instanceof Error ? err.message : String(err)}`];
    }
  };
  const identityRuns: Array<[string, number[] | string]> = [
    identityRun('affine scale [1, 1]', { kind: 'affine', scale: [1, 1] }),
    identityRun('wave amplitude 0', { kind: 'wave', amplitude: 0, wavelength: 48, phase: 0, along: 'x', axis: 'y' }),
    identityRun('bend amount 0', { kind: 'bend', amount: 0, from: 0, to: 8, power: 2, along: 'y', axis: 'x' }),
    identityRun('yaw degrees 0', { kind: 'yaw', radius: 170, degrees: 0 }),
    identityRun('yaw degrees 360', { kind: 'yaw', radius: 170, degrees: 360 }),
  ];
  const allIdentity = identityRuns.every(
    ([, run]) => Array.isArray(run) && run.length === 8 && run.every((n) => n === 0),
  );
  say(
    'DT08_CONTROL_A_TRANSFORM_THAT_STATES_THE_IDENTITY_STILL_COMPILES',
    allIdentity,
    identityRuns.map(([label, run]) => `${label} -> ${Array.isArray(run) ? `[${run.join(', ')}]` : run}`).join(' | '),
    'the refusal above is about WHERE the identity is stated, not about the run being zero: a key whose parameters ' +
      'say `degrees: 0` or `amplitude: 0` means the setup pose and has to keep compiling, and it is what makes ' +
      "`explain`'s \"this key IS the setup pose\" line true of every transform key that can still reach it",
  );

  runBlendCases(say);

  // --- DT12: `"narrowing": false` on `yaw` and `pitch` (issue #1584) --------
  const noNarrowRow = (degrees: number): number[] => {
    const t = (degrees * Math.PI) / 180;
    return TURN_COLUMNS.flatMap((x) => {
      const z = Math.sqrt(TURN_R * TURN_R - x * x);
      return [round6(-z * Math.sin(t)), 0];
    });
  };
  const noNarrowTranscribed = buildTurnRig(noNarrowRow(12));
  const noNarrowStated = buildTurnRig([], { transform: { kind: 'yaw', radius: TURN_R, degrees: 12, narrowing: false } });
  const noNarrowRun = emittedDeformRun(noNarrowStated.result, 'turn', 'head', 1);
  const noNarrowMeta = noNarrowStated.result.deformTransforms[0];
  const pitchNoNarrowRun = runOf({ kind: 'pitch', radius: 20, degrees: 30, narrowing: false });
  const pitchNoNarrowWant = [0, 0, 8, 8].flatMap((y) => [0, round6(-Math.sqrt(20 * 20 - y * y) * Math.sin((30 * Math.PI) / 180))]);
  // Mutant: keeping the narrowing term while claiming `"narrowing": false` (`statedRun` vs `noNarrowRun`).
  const mutantMaxDiff = Math.max(...statedRun.map((v, i) => Math.abs(v - (noNarrowRun[i] ?? NaN))));
  const nonBoolNarrowing = turnRefusal({ transform: { kind: 'yaw', radius: TURN_R, degrees: 12, narrowing: 'no' } });
  const bendNarrowing = turnRefusal({
    transform: { kind: 'bend', axis: 'y', along: 'x', from: -100, to: 100, amount: 10, power: 2, narrowing: false },
  });
  const mixedNarrowing = turnRefusal({
    deformKeys: [
      { t: 0 },
      { t: 0.5, transform: { kind: 'yaw', radius: TURN_R, degrees: 12, narrowing: false } },
      { t: 1, transform: { kind: 'yaw', radius: TURN_R, degrees: -12 } },
    ],
  });
  const dt12Probes: string[] = [
    ...(noNarrowStated.result.skeletonText === noNarrowTranscribed.result.skeletonText
      ? []
      : ['yaw narrowing=false skeleton differs from the transcribed -z·sin t table']),
    ...(noNarrowMeta?.formula === 'dx = −z·sin t,   z = √(radius² − (x−about)²)' && noNarrowMeta.stated.includes('narrowing=false')
      ? []
      : [`deformTransforms[0] reported formula=${noNarrowMeta?.formula} stated=${noNarrowMeta?.stated}`]),
    ...(JSON.stringify(pitchNoNarrowRun) === JSON.stringify(pitchNoNarrowWant)
      ? []
      : [`pitch narrowing=false emitted ${JSON.stringify(pitchNoNarrowRun)}, wanted ${JSON.stringify(pitchNoNarrowWant)}`]),
    ...(mutantMaxDiff > 1
      ? []
      : [`planted mutant keeping u·(cos t − 1) differed by at most ${mutantMaxDiff} from narrowing=false`]),
    ...(nonBoolNarrowing !== null && /narrowing.*a boolean \(true or false\)/.test(nonBoolNarrowing)
      ? []
      : [`non-boolean narrowing refusal was ${JSON.stringify(nonBoolNarrowing)}`]),
    ...(bendNarrowing !== null && /has a key this compiler does not read: "narrowing"/.test(bendNarrowing)
      ? []
      : [`narrowing on bend refusal was ${JSON.stringify(bendNarrowing)}`]),
    ...(mixedNarrowing !== null &&
    /deform default\/head\/head keys "yaw" with narrowing=false in animation "turn" and with narrowing=true in animation "turn"/.test(
      mixedNarrowing,
    )
      ? []
      : [`mixed narrowing on one attachment/axis refusal was ${JSON.stringify(mixedNarrowing)}`]),
  ];
  const dt12Held = dt12Probes.length === 0;
  say(
    'DT12_NARROWING_FALSE_EVALUATES_MINUS_Z_SIN_T_AND_REFUSES_NON_BOOLEAN_OR_WRONG_KIND',
    dt12Held,
    probeDetail(
      dt12Held,
      dt12Probes,
      `yaw narrowing=false emits the exact -z·sin t table (${noNarrowRun.length} numbers, formula "${noNarrowMeta?.formula}", ` +
        `stated "${noNarrowMeta?.stated}"); pitch narrowing=false emits [${pitchNoNarrowRun.join(', ')}] (diff 0); ` +
        `the mutant keeping u·(cos t − 1) is off by ${mutantMaxDiff.toFixed(6)}; non-boolean, bend and mixed narrowing refused`,
    ),
    'issue #1584: an asymmetric part whose carrier rotates in setup x/y does not foreshorten across the turn axis ' +
      'the way a symmetric shell does, so `"narrowing": false` drops `u·(cos t − 1)` and keeps `−z·sin t` alone',
  );

  runAuthoredDepthCases(say);
  runDeformEnvelopeCases(say);
  return bad;
}

export { runDeformTransformSuite };
