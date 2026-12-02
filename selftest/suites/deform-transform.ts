import { skirtFixture, SKIRT_PLATE } from '../../fixtures/public.ts';
import { blendRig, BLEND_WORLD, BLEND_B_SHARE } from '../support/blended-weight-probes.ts';
import { refusalOf } from '../support/build-probes.ts';
import { type ContourBuild, buildContourRig, CONTOUR_MOTION, CONTOUR_H } from '../support/contour-probes.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { A39, worldVertex } from '../support/mesh-geometry-probes.ts';
import { gateProbeArtifacts } from '../support/probe-build.ts';
import { refusal } from '../support/probe-refusal.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { timelineMotion } from '../support/rig-fixture-variants.ts';
import { threadedModel, validate, modelInputOf } from '../support/supplier-journal.ts';
import { TIMELINE_RIG, deformKeysOf, poseAtSample } from '../support/timeline-pose-probes.ts';
import { buildTurnRig, turnRow, TURN_R, TURN_ROWS, TURN_COLUMNS, gateTurn, turnRefusal } from '../support/weighted-turn-probes.ts';
import { validateModel } from '../../src/assertions/model/index.ts';
import { compile, f32, CompileError, headerBoxNumber } from '../../src/compile.ts';
import { readModel } from '../../src/core/index.ts';
import { checkEnvelopeWeights, DEFORM_ENVELOPE_SHAPES, evaluateDeformEnvelope } from '../../src/deformgen.ts';
import { foldedAt, setupReading } from '../../src/folds.ts';
import { modelDocument } from '../../src/model.ts';
import { type Posable, posableFromText } from '../../src/render.ts';
import { computeWorldTransforms } from '../../src/transform.ts';
import type { CompileResult } from '../../src/types.ts';
import { Plate } from '../../tools/plate.ts';
import { loadOracleData, type OracleOptions, dumpSkeleton, coreDump, uvSourceOf, compareDumps } from '../../tools/pose_oracle.ts';
import { Skeleton, Physics, AnimationState, AnimationStateData, MeshAttachment } from '@esotericsoftware/spine-core';
import { writeFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The emitted deform run of one key, read off the compiled skeleton.
 *
 * Read from the artifact rather than from the report `explain` prints, because
 * "the report agrees with the file" is exactly the claim under test.
 */
function emittedDeformRun(result: CompileResult, animation: string, slot: string, key: number): number[] {
  const attachments = (result.skeleton.animations[animation] as { attachments?: Record<string, Record<string, Record<string, { deform: Array<{ vertices?: number[] }> }>>> })
    .attachments!;
  return attachments.default[slot][slot].deform[key].vertices ?? [];
}

/** The rotation `armB` is keyed to at t=1, in the track's own delta units. */
const BLEND_B_TURN = 25;

/** The model DT09 and DT10 state. Every corner moves, including the origin one. */
const BLEND_TRANSFORM = { kind: 'affine', scale: [1.4, 0.8], about: [-5, -3] };

/** `[dx, dy]` the stated affine gives a vertex sitting at `(x, y)`, derived here. */
function blendDisplacement(x: number, y: number): [number, number] {
  const [sx, sy] = BLEND_TRANSFORM.scale;
  const [ax, ay] = BLEND_TRANSFORM.about;
  return [(sx - 1) * (x - ax), (sy - 1) * (y - ay)];
}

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

  // --- DT09/DT10: a model over a mesh two bones share (issue #389) ----------
  //
  // The refusal DT05 used to assert said a multi-bone attachment has "no single
  // space to evaluate a model in". True of the deform ARRAY, false of the model:
  // the vertex has one setup world position whatever its weighting, and a world
  // displacement `D` written into influence `i` as `Mᵢ⁻¹·D` composes back to
  // `D · Σ wᵢ = D`. These two cases are what makes that a measurement.
  //
  // 🚨 spine-core is the oracle and nothing here compares the compiler with
  // itself. Every expected number below is either READ off the posed skeleton
  // (the setup world position of each vertex, the world rotation each bone is
  // actually in) or derived in this file from the affine's own definition
  // (`blendDisplacement`). ⚠️ `TC04` was deleted for being the other thing — a
  // reading checked against the same closed form the code runs — and the shape
  // to avoid is exactly that.
  const blendDirs = writeProbeRig(blendRig());
  const blendMotion = (tracks: Array<Record<string, unknown>>): Record<string, unknown> =>
    timelineMotion({
      duration: 1,
      loop: false,
      tracks,
      deform: [{ slot: 'band', attachment: 'band', keys: [{ t: 0 }, { t: 1, transform: BLEND_TRANSFORM }] }],
    });
  /** Compile the blended quad, optionally forge the artifact, and load it. */
  const blendPosable = (
    motion: Record<string, unknown>,
    mutate?: (skeleton: Record<string, unknown>, built: CompileResult) => void,
  ): Posable => {
    const motionPath = join(blendDirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
    const built = compile({ rigPath: blendDirs.rigPath, motionPath, outDir: blendDirs.outDir, imagesDir: blendDirs.dir });
    let text = built.skeletonText;
    if (mutate) {
      const skeleton = JSON.parse(text) as Record<string, unknown>;
      mutate(skeleton, built);
      text = `${JSON.stringify(skeleton, null, 2)}\n`;
    }
    return posableFromText(text, built.atlasText, blendDirs.outDir);
  };
  /** Where every vertex sits at t=0 and at t=1, posed by spine-core. */
  const blendMoves = (posable: Posable): Array<{ setup: [number, number]; moved: [number, number] }> => {
    const before = poseAtSample(posable.data, 'move', 1, 0);
    const after = poseAtSample(posable.data, 'move', 1, 1);
    return BLEND_WORLD.map((_, v) => ({ setup: worldVertex(before, 'band', v), moved: worldVertex(after, 'band', v) }));
  };

  const still = blendMoves(blendPosable(blendMotion([])));
  // The claim: with every bone still in its setup pose, each vertex lands at its
  // own setup world position plus the displacement the affine states THERE. The
  // setup position is spine-core's; the displacement is this file's arithmetic.
  const stillErrors = still.map(({ setup, moved }) => {
    const [dx, dy] = blendDisplacement(setup[0], setup[1]);
    return Math.hypot(moved[0] - (setup[0] + dx), moved[1] - (setup[1] + dy));
  });
  const stillWorst = Math.max(...stillErrors);
  say(
    'DT09_A_MODEL_OVER_A_TWO_BONE_MESH_LANDS_EVERY_VERTEX_WHERE_THE_CLOSED_FORM_SAYS',
    stillWorst < 2e-3 && still.length === 4,
    still
      .map(({ setup, moved }, v) => {
        const [dx, dy] = blendDisplacement(setup[0], setup[1]);
        return (
          `v${v} (armB ${BLEND_B_SHARE[v]}) setup (${setup[0].toFixed(3)}, ${setup[1].toFixed(3)}) + ` +
          `(${dx.toFixed(3)}, ${dy.toFixed(3)}) -> posed (${moved[0].toFixed(3)}, ${moved[1].toFixed(3)}), ` +
          `off by ${stillErrors[v].toExponential(2)}`
        );
      })
      .join(' | '),
    'the compiler writes one Mᵢ⁻¹·D pair per INFLUENCE and the runtime sums them; the only way to know it summed ' +
      'back to D is to let spine-core do the summing',
  );

  // And the half the arithmetic is actually FOR: when a bone moves, the
  // displacement is carried by the same blend the vertex is. `armA` does not
  // move, so its share of the displacement stays `D`; `armB` turns, so its share
  // arrives rotated by however far it turned — and the rotation is read off the
  // posed bone rather than assumed from the track's own number, because a
  // `rotate` key is a delta on the setup rotation and this case must not depend
  // on remembering that.
  //
  // ⚠️ The vertex is carried by the turning bone as well, so the displacement
  // has to be isolated: the SAME bone track is compiled twice, once with the
  // deform key and once without, and what is measured is the difference between
  // the two at the same time. Reading it off one build would measure the bone
  // move and the deform together and call the sum the deform.
  const carriedTracks = [{ bone: 'armB', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [BLEND_B_TURN] }] }];
  const carriedWith = blendPosable(blendMotion(carriedTracks));
  const carriedWithout = blendPosable(timelineMotion({ duration: 1, loop: false, tracks: carriedTracks }));
  const boneBefore = poseAtSample(carriedWithout.data, 'move', 1, 0);
  const boneAfter = poseAtSample(carriedWithout.data, 'move', 1, 1);
  const deformed = poseAtSample(carriedWith.data, 'move', 1, 1);
  const turned =
    boneAfter.findBone('armB')!.appliedPose.getWorldRotationX() - boneBefore.findBone('armB')!.appliedPose.getWorldRotationX();
  const turnedRad = (turned * Math.PI) / 180;
  const carriedErrors = BLEND_WORLD.map((_, v) => {
    const setup = worldVertex(boneBefore, 'band', v);
    const [dx, dy] = blendDisplacement(setup[0], setup[1]);
    // armB's share of the displacement turns with armB; armA's does not.
    const b = BLEND_B_SHARE[v];
    const rx = dx * Math.cos(turnedRad) - dy * Math.sin(turnedRad);
    const ry = dx * Math.sin(turnedRad) + dy * Math.cos(turnedRad);
    const want: [number, number] = [(1 - b) * dx + b * rx, (1 - b) * dy + b * ry];
    const plain = worldVertex(boneAfter, 'band', v);
    const moved = worldVertex(deformed, 'band', v);
    const got: [number, number] = [moved[0] - plain[0], moved[1] - plain[1]];
    return { v, got, want, off: Math.hypot(got[0] - want[0], got[1] - want[1]) };
  });
  const carriedWorst = Math.max(...carriedErrors.map((e) => e.off));
  say(
    'DT10_A_MOVING_BONE_CARRIES_ITS_SHARE_OF_THE_DISPLACEMENT',
    carriedWorst < 2e-3 && Math.abs(turned - BLEND_B_TURN) < 1e-3,
    `armB turned ${turned.toFixed(4)}°; ` +
      carriedErrors
        .map(
          (e) =>
            `v${e.v} (armB ${BLEND_B_SHARE[e.v]}) moved (${e.got[0].toFixed(3)}, ${e.got[1].toFixed(3)}) against ` +
            `(${e.want[0].toFixed(3)}, ${e.want[1].toFixed(3)}), off by ${e.off.toExponential(2)}`,
        )
        .join(' | '),
    'this is the behaviour the issue claims over an approximation of it: the vertex fully on the turning bone takes ' +
      'the displacement rotated, the vertex fully off it takes the displacement unturned, and the two shared corners ' +
      'take the weighted blend of both — with no key anywhere stating any of that',
  );

  // --- DT11: the two ways the expansion goes wrong, and DT09 seeing them ----
  //
  // 🚨 A gate nobody has seen fail is not a gate, and DT09 measures a difference
  // of a few pixels — a measurement that generous has to be shown rejecting
  // something. The two mutants are the two mistakes the expansion invites, and
  // they are forged into the ARTIFACT rather than into the compiler so they run
  // on every selftest instead of living in a comment:
  //
  //   one influence  — the displacement written into a vertex's FIRST pair and
  //                    zeros into the rest. The single-influence corners are
  //                    untouched, so this is only visible on the shared ones,
  //                    which is why the fixture has two of them.
  //   no inverse     — the world displacement written into every pair verbatim.
  //                    The runtime then applies each bone's rotation TO it
  //                    instead of undoing it, so the corner on the 60° bone is
  //                    off by the whole turn.
  //
  // ⚠️ Neither is refused by a validator assertion and neither could be: both
  // produce a well-formed rig of the right length, and only the compiler knows
  // which deformation was asked for. That is what makes this control the gate
  // rather than an illustration of one.
  const blendInfluenceCounts = (skeleton: Record<string, unknown>): number[] => {
    const skins = skeleton.skins as Array<{ attachments: { band: { band: { vertices: number[] } } } }>;
    const run = skins[0].attachments.band.band.vertices;
    const counts: number[] = [];
    for (let i = 0; i < run.length; ) {
      const n = run[i++];
      counts.push(n);
      i += n * 4;
    }
    return counts;
  };
  const blendDeformKey = (skeleton: Record<string, unknown>): { vertices: number[] } => {
    const animations = skeleton.animations as Record<
      string,
      { attachments: { default: { band: { band: { deform: Array<{ vertices?: number[] }> } } } } }
    >;
    return animations.move.attachments.default.band.band.deform[1] as { vertices: number[] };
  };
  const worstOf = (posable: Posable): number =>
    Math.max(
      ...blendMoves(posable).map(({ setup, moved }) => {
        const [dx, dy] = blendDisplacement(setup[0], setup[1]);
        return Math.hypot(moved[0] - (setup[0] + dx), moved[1] - (setup[1] + dy));
      }),
    );
  const oneInfluence = worstOf(
    blendPosable(blendMotion([]), (skeleton) => {
      const counts = blendInfluenceCounts(skeleton);
      const key = blendDeformKey(skeleton);
      const kept: number[] = [];
      for (let v = 0, k = 0; v < counts.length; v++) {
        for (let n = 0; n < counts[v]; n++, k++) kept.push(n === 0 ? key.vertices[2 * k] : 0, n === 0 ? key.vertices[2 * k + 1] : 0);
      }
      key.vertices = kept;
    }),
  );
  const noInverse = worstOf(
    blendPosable(blendMotion([]), (skeleton, built) => {
      const counts = blendInfluenceCounts(skeleton);
      const key = blendDeformKey(skeleton);
      // `offsets` is the model's own per-vertex world displacement — the very
      // thing the inverse is supposed to be applied to.
      const displacement = built.deformTransforms[0].offsets;
      const raw: number[] = [];
      for (let v = 0; v < counts.length; v++) {
        for (let n = 0; n < counts[v]; n++) raw.push(displacement[2 * v], displacement[2 * v + 1]);
      }
      key.vertices = raw;
    }),
  );
  say(
    'DT11_THE_EXPANSION_IS_RED_FIRST_ON_ONE_INFLUENCE_AND_ON_A_MISSING_INVERSE',
    // ⚠️ The third clause is the one that keeps the first two apart. Both
    // mutants are worst on the same vertex, and at a bone angle of 60° they are
    // worst by exactly the same amount — one number standing for two checks.
    oneInfluence > 0.5 && noInverse > 0.5 && Math.abs(oneInfluence - noInverse) > 0.5 && stillWorst < 2e-3,
    `the honest build is off by ${stillWorst.toExponential(2)}; writing D into one influence only is off by ` +
      `${oneInfluence.toFixed(4)}; writing D with no bone inverse is off by ${noInverse.toFixed(4)}`,
    'both mutants load, gate and animate — the deform array is the right length and every number in it is finite, so ' +
      'nothing but a measurement of where the vertices actually go can tell them from the correct run',
  );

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

/** Authored three-bone strip: the oracle reads the emitted binds and runtime
 * matrices, projects independently, then poses the transcribed offsets. No
 * compiler sampler, transform evaluator or inverse helper supplies a number. */
function runAuthoredDepthCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-authored-depth-'));
  const width = 32, height = 80, scale = 12;
  const art = new Plate(width, height), sheet = new Plate(width, height);
  const level = (x: number, y: number): number => 40 + 3 * x + y;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    art.set(x, y, (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0 ? [60, 90, 120, 255] : [180, 190, 210, 255]);
    const l = level(x, y); sheet.set(x, y, [l, l, l, 255]);
  }
  for (const [i, letter] of [...'PLACEHOLDER'].entries()) art.text(letter, 1, i * 7, 1, [240, 110, 50, 255]);
  art.writePng(join(dir, 'strip.png')); sheet.writePng(join(dir, 'depth.png'));
  const bones = [
    { name: 'root', x: 21, y: 37, rotation: 23, scaleX: 1.2, scaleY: 0.8 },
    { name: 'strand0', parent: 'root', x: 3, y: -2, rotation: 17 },
    { name: 'strand1', parent: 'strand0', y: -10, rotation: -31, scaleX: 0.9, scaleY: 1.1 },
    { name: 'strand2', parent: 'strand1', y: -10, rotation: 26 },
  ];
  const setupBones = computeWorldTransforms(bones);
  const anchor = setupBones.get('strand0')!;
  const points = [[-6, 0], [-6, -8], [-6, -16], [-6, -24], [6, -24], [6, -16], [6, -8], [6, 0]];
  const triangles = [0, 1, 6, 0, 6, 7, 1, 2, 5, 1, 5, 6, 2, 3, 4, 2, 4, 5];
  const shares = [[1, 0, 0], [0.5, 0.5, 0], [0, 0.5, 0.5], [0, 0, 1]];
  const weights = points.map(([x, y], v) => shares[Math.min(v, 7 - v)].flatMap((weight, b) => {
    if (weight === 0) return [];
    const bone = `strand${b}`, m = setupBones.get(bone)!;
    const px = anchor.worldX + x - m.worldX, py = anchor.worldY + y - m.worldY;
    const det = m.a * m.d - m.b * m.c;
    return [{ bone, x: (px * m.d - py * m.b) / det, y: (py * m.a - px * m.c) / det, weight }];
  }));
  const attachment = { type: 'mesh', image: 'strip.png', width, height, uvs: points.flatMap(([x, y]) => [(width / 2 - x) / width, (height / 2 - y) / height]), triangles, weights, hull: 8,
    depth: { image: 'depth.png', near: 'white', zScale: scale } };
  const rig = { spec: 'rigc-rig/1', name: 'depth_probe', skeleton: { width: 96, height: 128 }, bones,
    slots: [{ name: 'strand', bone: 'strand0', attachment: 'strand' }],
    skins: { default: { strand: { strand: attachment } } } };
  const rigPath = join(dir, 'rig.json'), motionPath = join(dir, 'motion.json');
  const outDir = join(dir, 'spine');
  const tracks = bones.slice(1).map((b, i) => ({ bone: b.name, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [[11, -19, 27][i]] }] }));
  const build = (kind: 'yaw' | 'pitch', degrees: number, narrowing: boolean, run?: number[], chain = true): CompileResult => {
    writeFileSync(rigPath, JSON.stringify(rig));
    writeFileSync(motionPath, JSON.stringify({ spec: 'rigc-motion/1', archetype: rig.name, cut: rig.name, easings: {},
      animations: { move: { duration: 1, loop: false, tracks: chain ? tracks : [],
        deform: [{ slot: 'strand', attachment: 'strand', keys: [{ t: 0 }, { t: 1,
          ...(run === undefined ? { transform: { kind, depth: true, degrees, narrowing } } : { vertices: run }) }] }] } } }));
    return compile({ rigPath, motionPath, imagesDir: dir, outDir });
  };
  const first = build('yaw', 0, true);
  const posable = (b: CompileResult): Posable => posableFromText(b.skeletonText, b.atlasText, outDir);
  const rest = new Skeleton(posable(first).data); rest.setupPose(); rest.updateWorldTransform(Physics.reset);
  type Bind = { bone: number; x: number; y: number; weight: number };
  const emitted = first.skeleton.skins[0].attachments.strand.strand;
  if (!('type' in emitted) || emitted.type !== 'mesh' || !('vertices' in emitted)) throw new Error('the authored strip emitted no mesh vertices');
  const raw = emitted.vertices;
  const binds: Bind[][] = [];
  for (let at = 0; at < raw.length;) {
    const count = raw[at++], row: Bind[] = [];
    for (let i = 0; i < count; i++, at += 4) row.push({ bone: raw[at], x: raw[at + 1], y: raw[at + 2], weight: raw[at + 3] });
    binds.push(row);
  }
  const world = (row: Bind[], pose: Skeleton): [number, number] => {
    let x = 0, y = 0;
    for (const b of row) { const m = pose.bones[b.bone].appliedPose;
      x += (m.a * b.x + m.b * b.y + m.worldX) * b.weight;
      y += (m.c * b.x + m.d * b.y + m.worldY) * b.weight;
    } return [x, y];
  };
  const origin = rest.findBone('strand0')!.appliedPose;
  // An affine sheet has an independent exact interpolant in pixel-centre
  // coordinates. Clamp first; no production bilinear or tone function is read.
  const oracle = (kind: 'yaw' | 'pitch', degrees: number, narrowing: boolean, plant = '', pose = rest, rows = binds): number[] => {
    const radians = degrees * Math.PI / 180;
    return rows.flatMap((row) => {
      const xy = world(row, pose);
      const px = xy[0] - (plant === 'origin' ? 0 : origin.worldX) + width / 2;
      const py = height / 2 - (xy[1] - (plant === 'origin' ? 0 : origin.worldY));
      const l = 40 + 3 * Math.max(0, Math.min(width - 1, px - 0.5)) + Math.max(0, Math.min(height - 1, py - 0.5));
      const z = l / 255 * scale;
      const u = xy[kind === 'yaw' ? 0 : 1];
      const projected = (narrowing ? u * Math.cos(radians) : u) - z * Math.sin(radians);
      const d = f32(Math.round((projected - u) * 1e6) / 1e6);
      const [dx, dy] = kind === 'yaw' ? [d, 0] : [0, d];
      return row.flatMap((b) => {
        if (plant === 'inverse') return [f32(dx), f32(dy)];
        const m = rest.bones[b.bone].appliedPose, det = m.a * m.d - m.b * m.c;
        return [f32((dx * m.d - dy * m.b) / det), f32((dy * m.a - dx * m.c) / det)];
      });
    });
  };
  const failures: string[] = [];
  let comparisons = 0;
  for (const kind of ['yaw', 'pitch'] as const) for (const degrees of [-15, 0, 15]) for (const narrowing of [true, false]) {
    const b = build(kind, degrees, narrowing), want = oracle(kind, degrees, narrowing);
    const got = emittedDeformRun(b, 'move', 'strand', 1);
    // An all-zero key is emitted as the reset/empty run by both spellings.
    if (JSON.stringify(got.map(Math.fround)) !== JSON.stringify(want.map(Math.fround))) failures.push(`${kind}/${degrees}/${narrowing}: run differs`);
    const expected = build(kind, degrees, narrowing, want);
    const actualPose = poseAtSample(posable(b).data, 'move', 30, 30);
    const expectedPose = poseAtSample(posable(expected).data, 'move', 30, 30);
    for (let v = 0; v < binds.length; v++) {
      const a = worldVertex(actualPose, 'strand', v), e = worldVertex(expectedPose, 'strand', v);
      if (a[0] !== e[0] || a[1] !== e[1]) failures.push(`${kind}/${degrees}/${narrowing}/v${v}: pose differs`);
      comparisons += 2;
    }
  }
  say('AD00_AUTHORED_DEPTH_CHAIN_EQUALS_INDEPENDENT_PROJECTION_AT_TOLERANCE_ZERO', failures.length === 0,
    `${comparisons} posed coordinates, 12 runs; ${failures.join('; ') || 'all equal at tolerance 0'}`,
    'setup positions, part origin, both axes and narrowing must survive three transformed bones; the expected run is independently projected and posed');
  const positive = build('yaw', 15, true), good = oracle('yaw', 15, true);
  const moved = poseAtSample(posable(positive).data, 'move', 30, 30);
  const plants = [oracle('yaw', 15, true, 'origin'), oracle('yaw', 15, true, 'inverse'), oracle('yaw', 15, true, '', moved)];
  const rejected = plants.map((p) => JSON.stringify(p) !== JSON.stringify(good));
  say('AD01_WRONG_ORIGIN_NO_INVERSE_AND_POSED_SAMPLING_ARE_REJECTED', rejected.every(Boolean), JSON.stringify(rejected),
    'a positive result alone cannot distinguish a copied oracle; each distinct coordinate mistake must disagree');
  // Physics is stepped by the official runtime on both independently authored
  // tables; its measured motion must be nonzero and composition bit-identical.
  const physics = { type: 'physics', name: 'strand_physics', bone: 'strand2', rotate: 1, inertia: 0.5, strength: 80, damping: 0.85, mass: 1, mix: 1 };
  const physicsRig = rig as typeof rig & { constraints?: Array<typeof physics> };
  physicsRig.constraints = [physics];
  const pb = build('pitch', -15, false), pe = build('pitch', -15, false, oracle('pitch', -15, false));
  const pa = poseAtSample(posable(pb).data, 'move', 60, 60), px = poseAtSample(posable(pe).data, 'move', 60, 60);
  delete physicsRig.constraints;
  const noPhysics = poseAtSample(posable(build('pitch', -15, false)).data, 'move', 60, 60);
  let offsetAt = 0;
  const independentRun = oracle('pitch', -15, false);
  const manual = binds.map((row) => {
    let x = 0, y = 0;
    for (const b of row) {
      const m = pa.bones[b.bone].appliedPose;
      const vx = Math.fround(b.x) + Math.fround(independentRun[offsetAt++]);
      const vy = Math.fround(b.y) + Math.fround(independentRun[offsetAt++]);
      x += (vx * m.a + vy * m.b + m.worldX) * Math.fround(b.weight);
      y += (vx * m.c + vy * m.d + m.worldY) * Math.fround(b.weight);
    }
    return [x, y];
  });
  const manualEqual = manual.every((xy, v) => JSON.stringify(xy) === JSON.stringify(worldVertex(pa, 'strand', v)));
  const physicsEqual = binds.every((_, v) => JSON.stringify(worldVertex(pa, 'strand', v)) === JSON.stringify(worldVertex(px, 'strand', v)));
  const physicsMoved = binds.some((_, v) => JSON.stringify(worldVertex(pa, 'strand', v)) !== JSON.stringify(worldVertex(noPhysics, 'strand', v)));
  say('AD02_CHAIN_PHYSICS_COMPOSES_WITH_THE_INDEPENDENT_DEPTH_TABLE', physicsEqual && physicsMoved && manualEqual,
    `identical=${physicsEqual}, independent posed sum=${manualEqual}, physics changes vertices=${physicsMoved}`, 'physics must remain active and compose with the turn rather than replacing or cancelling it');
  // On this affine field, zScale=2*255 makes |dz/dy|=2 and
  // |dz/dx|=6, so both axes have a finite no-narrowing ceiling.
  // The +/-15 composition controls above retain their separate scale.
  attachment.depth.zScale = 2 * 255;
  const ceilingFailures: string[] = [];
  let ceilingChecks = 0;
  for (const kind of ['yaw', 'pitch'] as const) for (const narrowing of [true, false]) {
    const control = build(kind, 0, narrowing, undefined, false);
    for (const side of ['positive', 'negative'] as const) {
      const limit = control.meshes[0].depth!.ceiling[kind][side];
      if (limit === null) continue;
      const sign = side === 'positive' ? 1 : -1;
      for (const [delta, fold] of [[-0.01, false], [0.01, true]] as const) {
        const b = build(kind, sign * (limit.degrees + delta), narrowing, undefined, false);
        const input = { skeletonText: b.skeletonText, atlasText: b.atlasText, atlasDir: outDir, modelText: threadedModel(b, b.atlasText)!, rig: b.rig, declaredDurations: b.declaredDurations, profile: 'rig-play' as const };
        const spine = validate(input), core = validateModel(modelInputOf(input, input.modelText));
        ceilingChecks++;
        const refused = (r: { failures: ReadonlyArray<{ assertion: string }> }): boolean => r.failures.some((f) => f.assertion === A39);
        if (refused(spine) !== fold || refused(core) !== fold) ceilingFailures.push(`${kind}/${side}/${narrowing}/${delta}: ${refused(spine)}/${refused(core)}`);
      }
    }
  }
  say('AD03_WEIGHTED_TURN_CEILING_AND_BOTH_A39_SUPPLIERS_AGREE', ceilingFailures.length === 0 && ceilingChecks > 0,
    ceilingFailures.join('; ') || `${ceilingChecks} checks: both sides of every finite yaw/pitch ceiling agree on both suppliers`,
    'the ceiling is a setup-world report; the artifact-side winding gate must see each predicted fold');
  attachment.depth.zScale = scale;
  const refusals: string[] = [];
  const refuse = (label: string, edit: () => void, restore: () => void, code: string): void => {
    edit(); let found = '';
    try { build('yaw', 15, true); } catch (error) { found = error instanceof CompileError ? error.code ?? error.message : String(error); }
    finally { restore(); }
    if (found !== code) refusals.push(`${label}: ${found || 'accepted'}`);
  };
  refuse('size', () => { new Plate(width - 1, height).writePng(join(dir, 'depth.png')); }, () => sheet.writePng(join(dir, 'depth.png')), 'CE_COMPILE_GREY_SHEET_SIZE_MISMATCH');
  const image = attachment.image;
  refuse('image', () => { delete (attachment as { image?: string }).image; }, () => { attachment.image = image; }, 'CE_COMPILE_DEPTH_IMAGE_REQUIRED');
  const generated = attachment as typeof attachment & { generator?: { kind: string; cols: number; rows: number } };
  refuse('generator', () => { generated.generator = { kind: 'grid', cols: 2, rows: 2 }; }, () => { delete generated.generator; }, 'CE_COMPILE_MESH_AUTHORED_AND_GENERATED');
  say('AD04_AUTHORED_DEPTH_REFUSES_SIZE_MISMATCH_AND_MISSING_IMAGE_BY_NAME', refusals.length === 0, refusals.join('; ') || 'size, image and mixed geometry refused by name',
    'a sheet belongs to one part grid and cannot silently sample another image or geometry');
  const mutable = attachment as { weights?: typeof weights; vertices?: number[]; depth?: typeof attachment.depth; uvs?: number[]; triangles?: number[]; generator?: { kind: string; cols: number; rows: number } };
  const originalUvs = attachment.uvs;
  const originalTriangles = attachment.triangles;
  refuse('generator depth location', () => {
    delete mutable.weights; delete mutable.uvs; delete mutable.triangles;
    mutable.generator = { kind: 'grid', cols: 2, rows: 2 };
  }, () => {
    mutable.weights = weights; mutable.uvs = originalUvs; mutable.triangles = originalTriangles; delete mutable.generator;
  }, 'CE_COMPILE_DEPTH_AUTHORED_REQUIRED');
  say('AD05_ATTACHMENT_DEPTH_BESIDE_A_GENERATOR_IS_REFUSED', refusals.length === 0,
    refusals.join('; ') || 'top-level depth on generated geometry refused by name',
    'the new spelling cannot be silently ignored or override a generator sheet');
  const rigidFailures: string[] = [];
  const rigidRows = points.map(([x, y]) => [{ bone: rest.bones.indexOf(rest.findBone('strand0')!), x, y, weight: 1 }]);
  const depthSpec = attachment.depth;
  let rigidCoordinates = 0;
  for (const weighted of [false, true]) {
    if (weighted) mutable.weights = points.map(([x, y]) => [{ bone: 'strand0', x, y, weight: 1 }]);
    else { delete mutable.weights; mutable.vertices = points.flat(); }
    for (const kind of ['yaw', 'pitch'] as const) for (const degrees of [-15, 15]) for (const narrowing of [true, false]) {
      const b = build(kind, degrees, narrowing);
      const want = oracle(kind, degrees, narrowing, '', rest, rigidRows);
      const expected = build(kind, degrees, narrowing, want);
      if (JSON.stringify(emittedDeformRun(b, 'move', 'strand', 1)) !== JSON.stringify(want)) rigidFailures.push(`${weighted}/${kind}/${degrees}/${narrowing}: run differs`);
      const a = poseAtSample(posable(b).data, 'move', 30, 30), e = poseAtSample(posable(expected).data, 'move', 30, 30);
      for (let v = 0; v < points.length; v++) {
        if (JSON.stringify(worldVertex(a, 'strand', v)) !== JSON.stringify(worldVertex(e, 'strand', v))) rigidFailures.push(`${weighted}/${kind}/v${v}: pose differs`);
        rigidCoordinates += 2;
      }
    }
    const withSheet = build('yaw', 0, true, points.flatMap(() => [0, 0]));
    delete mutable.depth;
    const withoutSheet = build('yaw', 0, true, points.flatMap(() => [0, 0]));
    if (withSheet.skeletonText !== withoutSheet.skeletonText || withSheet.atlasText !== withoutSheet.atlasText) rigidFailures.push(`${weighted}: an unread sheet moved output bytes`);
    mutable.depth = depthSpec;
    delete mutable.vertices;
  }
  mutable.weights = weights;
  say('AD06_UNWEIGHTED_AND_RIGID_WEIGHTED_DEPTH_USE_WORLD_AND_UNREAD_SHEETS_MOVE_NO_BYTES', rigidFailures.length === 0,
    `${rigidCoordinates} posed coordinates at tolerance 0; ${rigidFailures.join('; ') || 'both rigid encodings and inert-sheet byte controls agree'}`,
    'one bone still has a transformed bind frame, so the world-depth path must also invert that frame; an unread sheet must change no emitted skeleton or atlas byte');

}

/**
 * The wave the envelope cases ripple the skirt probe with: it reads `x` and
 * displaces `y`, so un-enveloped every vertex of a column moves by the same
 * amount — the waist included, which is what the envelope is for — and the
 * model alone preserves every triangle's area (a vertical shear).
 */
const ENVELOPE_WAVE = { kind: 'wave', amplitude: 6, wavelength: 64, phase: 90, along: 'x', axis: 'y' } as const;

/**
 * A deform `transform` under an envelope (issue #1413), on the public skirt
 * probe (`skirtFixture`) — the `EN` controls, appended to the deform-transform
 * suite because an envelope is a field of that suite's construct.
 *
 * ⭐ The bars were posted on the issue before this was built, and each case
 * names the one it answers. The reading at the heart of them — EN01's — is
 * taken off the POSED skeleton through spine-core, compared with the same key
 * built without the envelope, and it is then pointed at two forged tables
 * (the envelope applied twice, and not at all) that load, gate and animate,
 * so the reading is seen to go red on exactly the defects it exists for.
 *
 * The waist and the hem are lattice rows of the probe, derived from the
 * fixture's own hip and cell rather than written here: two cells under the
 * plate's top edge and two over its bottom edge.
 */
function runDeformEnvelopeCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const probe = skirtFixture();
  const rigSpec = JSON.parse(readFileSync(probe.rigPath, 'utf8')) as {
    bones: Array<{ name: string; y?: number }>;
    skins: { default: { skirt: { skirt: { generator: { cell: number } } } } };
  };
  const hipY = rigSpec.bones.find((b) => b.name === 'hip')?.y ?? Number.NaN;
  const cell = rigSpec.skins.default.skirt.skirt.generator.cell;
  const waist = hipY - 2 * cell;
  const hem = hipY - SKIRT_PLATE.height + 2 * cell;
  const RAMP = { axis: [0, 1], from: waist, to: hem, shape: 'smooth' };
  const baseMotion = JSON.parse(readFileSync(probe.motionPath, 'utf8')) as Record<string, unknown>;
  let builds = 0;
  /** The probe with one animation, `ripple`: the setup pose at 0 and this transform at 1. */
  const build = (transform: Record<string, unknown>, rigPath = probe.rigPath): CompileResult => {
    const motionPath = join(probe.dir, `envelope_${builds++}.motion.json`);
    const ripple = { duration: 1, loop: false, tracks: [], deform: [{ slot: 'skirt', attachment: 'skirt', keys: [{ t: 0 }, { t: 1, transform }] }] };
    writeFileSync(motionPath, `${JSON.stringify({ ...baseMotion, animations: { ripple } }, null, 2)}\n`);
    return compile({ rigPath, motionPath, outDir: probe.outDir, imagesDir: probe.imagesDir });
  };
  const refusedWith = (transform: Record<string, unknown>): string | null => refusalOf(() => build(transform));
  /** A refusal without the temp path and key location it opens with, which say where and not what. */
  const unlocated = (message: string): string => message.replace(/^[^\n]*?\.json: (?:animation "[^"]*" deform [^ ]+ \(t=[^)]*\): )?/, '');
  /** Every vertex of the skirt mesh in world `x, y`, posed by spine-core at `time` with no physics step. */
  const posed = (skeletonText: string, atlasText: string, time: number): number[] => {
    const data = loadOracleData(skeletonText, atlasText, 'the envelope probe');
    const skeleton = new Skeleton(data);
    const state = new AnimationState(new AnimationStateData(data));
    state.setAnimation(0, 'ripple', false);
    skeleton.setupPose();
    state.update(time);
    state.apply(skeleton);
    skeleton.updateWorldTransform(Physics.none);
    const slot = skeleton.slots.find((s) => s.data.name === 'skirt');
    const mesh = slot?.appliedPose.attachment;
    if (slot === undefined || !(mesh instanceof MeshAttachment)) throw new Error('the skirt slot shows no mesh');
    const world = new Array<number>(mesh.worldVerticesLength).fill(0);
    mesh.computeWorldVertices(skeleton, slot, 0, mesh.worldVerticesLength, world, 0, 2);
    return world;
  };

  // --- EN01 (Bar 1): 0 at and above the waist, whole at the hem, w × the offset between --
  let plain: CompileResult | null = null;
  let enveloped: CompileResult | null = null;
  let setupError = '';
  try {
    plain = build({ ...ENVELOPE_WAVE });
    enveloped = build({ ...ENVELOPE_WAVE, envelope: RAMP });
  } catch (err) {
    setupError = (err as Error).message;
  }
  const weights = enveloped?.deformTransforms[0]?.envelope?.weights ?? [];
  /**
   * The reading Bar 1 states, over a skeleton built with the envelope (or a
   * forgery of one), posed by spine-core against the same key built without
   * it. Each entry is a vertex where the claim did not hold.
   */
  const reading = (skeletonText: string): { probes: string[]; above: number; atHem: number; between: number; worst: number } => {
    const out = { probes: [] as string[], above: 0, atHem: 0, between: 0, worst: 0 };
    if (plain === null || enveloped === null) return { ...out, probes: [`the probe did not build: ${setupError}`] };
    const setup = posed(skeletonText, enveloped.atlasText, 0);
    const at = posed(skeletonText, enveloped.atlasText, 1);
    const plainSetup = posed(plain.skeletonText, plain.atlasText, 0);
    const plainAt = posed(plain.skeletonText, plain.atlasText, 1);
    for (let v = 0; v < setup.length / 2; v++) {
      const y = setup[2 * v + 1];
      const [px, py] = [at[2 * v] - setup[2 * v], at[2 * v + 1] - setup[2 * v + 1]];
      const [ux, uy] = [plainAt[2 * v] - plainSetup[2 * v], plainAt[2 * v + 1] - plainSetup[2 * v + 1]];
      if (y >= waist) {
        out.above++;
        if (px !== 0 || py !== 0) out.probes.push(`v${v} at y=${y} is at or above the waist ${waist} and moved (${px}, ${py})`);
      } else if (y <= hem) {
        out.atHem++;
        if (px !== ux || py !== uy) out.probes.push(`v${v} at y=${y} is at the hem and moved (${px}, ${py}), not the un-enveloped (${ux}, ${uy})`);
      } else {
        out.between++;
        const w = weights[v];
        const off = Math.hypot(px - w * ux, py - w * uy);
        out.worst = Math.max(out.worst, off);
        if (!(off <= 1e-4)) out.probes.push(`v${v} at y=${y} moved (${px}, ${py}), ${off.toExponential(3)} from ${w} × (${ux}, ${uy})`);
      }
    }
    return out;
  };
  {
    const probes: string[] = [];
    let detail = '';
    try {
      if (plain === null || enveloped === null) throw new Error(setupError);
      const honest = reading(enveloped.skeletonText);
      probes.push(...honest.probes.slice(0, 6));
      if (honest.above === 0 || honest.atHem === 0 || honest.between === 0) probes.push(`the probe has ${honest.above} vertices above the waist, ${honest.atHem} at the hem and ${honest.between} between — a band with none measures nothing`);
      // The arithmetic, to the float: every emitted displacement is the model's
      // grid of the weight times the un-enveloped one, and the weight is the
      // stated curve at the vertex's setup position as spine-core places it
      // (within one step of the 1e-6 grid the weight is quantised on).
      const p = plain.deformTransforms[0];
      const e = enveloped.deformTransforms[0];
      const unexact = e.offsets.filter((d, i) => d !== headerBoxNumber(weights[i >> 1] * p.offsets[i])).length;
      if (unexact > 0) probes.push(`${unexact} emitted number(s) are not the grid of weight × the un-enveloped offset`);
      const setup = posed(enveloped.skeletonText, enveloped.atlasText, 0);
      let curveWorst = 0;
      for (let v = 0; v < weights.length; v++) {
        const u = Math.min(1, Math.max(0, (setup[2 * v + 1] - waist) / (hem - waist)));
        curveWorst = Math.max(curveWorst, Math.abs(weights[v] - u * u * (3 - 2 * u)));
      }
      if (!(curveWorst <= 1e-6)) probes.push(`a weight is ${curveWorst.toExponential(3)} from u²(3 − 2u) at the vertex spine-core places`);
      // Without the envelope the same key moves the waist.
      const plainSetup = posed(plain.skeletonText, plain.atlasText, 0);
      const plainAt = posed(plain.skeletonText, plain.atlasText, 1);
      let waistMoved = 0;
      for (let v = 0; v < plainSetup.length / 2; v++) {
        if (plainSetup[2 * v + 1] >= waist && (plainAt[2 * v] !== plainSetup[2 * v] || plainAt[2 * v + 1] !== plainSetup[2 * v + 1])) waistMoved++;
      }
      if (waistMoved === 0) probes.push('without the envelope the waist does not move, so the probe cannot show the envelope holding it');
      detail =
        `skirt probe, ${weights.length} vertices, wave ${ENVELOPE_WAVE.amplitude}px along x under a smooth ramp from the waist y=${waist} to the hem y=${hem}: ` +
        `${honest.above} at or above the waist moved exactly 0, ${honest.atHem} at the hem moved exactly the un-enveloped offset, ` +
        `${honest.between} between within ${honest.worst.toExponential(2)} of w × it as posed by spine-core; every emitted displacement is ` +
        `the grid of w × the un-enveloped one (${e.offsets.length} numbers, exact) and every w is u²(3 − 2u) at spine-core's setup position within ${curveWorst.toExponential(2)}; ` +
        `without the envelope ${waistMoved} vertices at or above the waist move`;
    } catch (err) {
      probes.push(`the probe did not build or pose: ${(err as Error).message}`);
    }
    say(
      'EN01_AN_ENVELOPE_HOLDS_THE_WAIST_MOVES_THE_HEM_WHOLE_AND_SCALES_BETWEEN',
      probes.length === 0,
      probeDetail(probes.length === 0, probes, detail),
      'issue #1413 Bar 1: a wave on a skirt ripples the waistband too, so "only the hem ripples" could not be written as a model — ' +
        'read off the posed skeleton, against the same key without the envelope',
    );
  }

  // --- EN02 (Bar 3): the reading goes red on the envelope applied twice, and not at all --
  {
    const probes: string[] = [];
    let detail = '';
    try {
      if (plain === null || enveloped === null) throw new Error(setupError);
      // Twice: every influence pair of vertex v multiplied by w once more —
      // the table a second application would write, through the same bone
      // inverses (a pair is linear in its displacement).
      const skeleton = JSON.parse(enveloped.skeletonText) as Record<string, unknown>;
      const mesh = ((skeleton.skins as Array<{ attachments: Record<string, Record<string, { vertices: number[] }>> }>)[0]).attachments.skirt.skirt;
      const counts: number[] = [];
      for (let i = 0; i < mesh.vertices.length; ) {
        const n = mesh.vertices[i++];
        counts.push(n);
        i += n * 4;
      }
      const key = deformKeysOf((skeleton.animations as Record<string, Record<string, unknown>>).ripple, 'skirt')[1];
      const run = key.vertices as number[];
      const twiceRun: number[] = [];
      for (let v = 0, k = 0; v < counts.length; v++) {
        for (let n = 0; n < counts[v]; n++, k++) twiceRun.push(headerBoxNumber(weights[v] * run[2 * k]), headerBoxNumber(weights[v] * run[2 * k + 1]));
      }
      key.vertices = twiceRun;
      const twice = reading(`${JSON.stringify(skeleton, null, 2)}\n`);
      const none = reading(plain.skeletonText);
      const twiceGate = validate({
        skeletonText: `${JSON.stringify(skeleton, null, 2)}\n`,
        atlasText: enveloped.atlasText,
        atlasDir: probe.outDir,
        declaredDurations: enveloped.declaredDurations,
        modelText: threadedModel(enveloped, enveloped.atlasText),
        rig: enveloped.rig,
        profile: 'spine',
      });
      if (twice.probes.length === 0) probes.push('the envelope applied twice read green');
      if (none.probes.length === 0) probes.push('the envelope left out read green');
      const loadsClean = twiceGate.failures.filter((f) => f.assertion !== 'A18_DETERMINISTIC_EMIT' && f.assertion !== 'A00_ROUNDTRIP_PARSE' && !f.assertion.startsWith('A39'));
      detail =
        `applied twice: ${twice.probes.length} vertex(es) red, first ${JSON.stringify(twice.probes[0] ?? '')}; left out: ${none.probes.length} red, first ` +
        `${JSON.stringify(none.probes[0] ?? '')}; the twice-applied table gates with [${twiceGate.failures.map((f) => f.assertion).join(', ') || 'nothing'}]` +
        (loadsClean.length === 0 ? ' — a table the round trip loads, which only a reading of where the vertices go can tell from the right one' : '');
    } catch (err) {
      probes.push(`the plants did not build or pose: ${(err as Error).message}`);
    }
    say(
      'EN02_THE_ENVELOPE_APPLIED_TWICE_OR_NOT_AT_ALL_IS_RED',
      probes.length === 0,
      probeDetail(probes.length === 0, probes, detail),
      'issue #1413 Bar 3: both plants load and animate, so a reading that cannot tell them from the honest table is no reading',
    );
  }

  // --- EN03 (Bar 3): A39 and the fold reading judge the ENVELOPED geometry --
  //
  // A wave that reads x and displaces y is a vertical shear and cannot fold a
  // triangle at any amplitude; an envelope that rises over one cell is what
  // lets the row under it move past the row over it. So the same amplitude
  // with and without the envelope is the pair that says the gate sees what the
  // envelope did, not the model.
  {
    const probes: string[] = [];
    let detail = '';
    try {
      const steep = { axis: [0, 1], from: waist - 4 * cell, to: waist - 5 * cell, shape: 'linear' };
      const tall = { ...ENVELOPE_WAVE, amplitude: 2 * cell };
      const folded = build({ ...tall, envelope: steep });
      const sheared = build({ ...tall });
      const gateOf = (result: CompileResult): ReturnType<typeof validate> =>
        validate({
          skeletonText: result.skeletonText,
          atlasText: result.atlasText,
          atlasDir: probe.outDir,
          declaredDurations: result.declaredDurations,
          modelText: threadedModel(result, result.atlasText),
          rig: result.rig,
          profile: 'rig-play',
        });
      const foldedGate = gateOf(folded);
      const shearedGate = gateOf(sheared);
      const honestGate = enveloped === null ? null : gateOf(enveloped);
      const foldHit = foldedGate.failures.filter((f) => f.assertion === A39);
      const foldsOfBuild = (result: CompileResult): number => {
        const data = loadOracleData(result.skeletonText, result.atlasText, 'the envelope probe');
        const slot = data.findSlot('skirt');
        const mesh = data.defaultSkin?.getAttachment(slot?.index ?? -1, 'skirt');
        if (!(mesh instanceof MeshAttachment)) throw new Error('the skirt shows no mesh');
        const rest = { slot: 'skirt', attachment: 'skirt', kind: 'mesh' as const, vertices: posed(result.skeletonText, result.atlasText, 0), triangles: Array.from(mesh.triangles) };
        return foldedAt(rest, setupReading(rest), posed(result.skeletonText, result.atlasText, 1)).length;
      };
      const readFolded = foldsOfBuild(folded);
      const readSheared = foldsOfBuild(sheared);
      const readHonest = enveloped === null ? -1 : foldsOfBuild(enveloped);
      if (foldHit.length !== 1 || !/skirt/.test(foldHit[0]?.detail ?? '')) probes.push(`A39 on the folding envelope: ${foldHit.length} failure(s) naming ${JSON.stringify(foldHit[0]?.detail ?? '')}`);
      if (shearedGate.failures.length !== 0 || !shearedGate.passed.includes(A39)) probes.push(`the same wave without the envelope gates with [${shearedGate.failures.map((f) => f.assertion).join(', ')}]`);
      if (honestGate === null || honestGate.failures.length !== 0 || !honestGate.passed.includes(A39)) probes.push(`the honest envelope gates with [${honestGate?.failures.map((f) => f.assertion).join(', ') ?? 'no build'}]`);
      if (readFolded === 0) probes.push('the fold reading finds no folded triangle under the folding envelope');
      if (readSheared !== 0 || readHonest !== 0) probes.push(`the fold reading finds ${readSheared} without the envelope and ${readHonest} under the honest one`);
      detail =
        `a ${tall.amplitude}px wave under a linear ramp one cell long (y ${steep.from} to ${steep.to}): A39 names it — ${(foldHit[0]?.detail ?? '').slice(0, 220)} — ` +
        `and the fold reading counts ${readFolded} turned triangle(s) at t=1; the same wave with no envelope gates green with A39 passed and reads ${readSheared}; ` +
        `the honest smooth ramp gates green and reads ${readHonest}`;
    } catch (err) {
      probes.push(`the fold plant did not build or pose: ${(err as Error).message}`);
    }
    say(
      'EN03_A39_AND_THE_FOLD_READING_NAME_A_FOLD_ONLY_THE_ENVELOPE_MADE',
      probes.length === 0,
      probeDetail(probes.length === 0, probes, detail),
      'issue #1413 Bar 3: the gate sees the emitted numbers and nothing about where they came from — so an envelope has to be judged, not trusted',
    );
  }

  // --- EN04 (Bar 5): rigc's core and spine-core pose the enveloped key identically --
  {
    const probes: string[] = [];
    let detail = '';
    try {
      if (enveloped === null) throw new Error(setupError);
      const modelText = modelDocument(enveloped.model, enveloped.skeletonText, enveloped.atlasText);
      const options: OracleOptions = { phase: 'grid', samples: 9, skin: 'all', physics: 'none', dt: null };
      const spine = dumpSkeleton(loadOracleData(enveloped.skeletonText, enveloped.atlasText, 'the envelope probe'), options);
      const core = coreDump(readModel(modelText, 'the envelope probe'), options, {}, uvSourceOf(enveloped.atlasText, modelText));
      const compared = compareDumps(spine, core, { xy: 0, m: 0 });
      const vertices = compared.rows.reduce((s, r) => s + r.vertices, 0);
      if (!compared.identical || compared.skipped.length > 0) probes.push(compared.identical ? `IDENTICAL skipping [${compared.skipped.join('; ')}]` : `DIFF — ${compared.first}`);
      if (vertices === 0) probes.push('no vertex was compared');
      detail = `the enveloped ripple over ${options.samples} samples: rigc's core and spine-core IDENTICAL at tolerance 0 over ${vertices} vertex-sample(s) — the envelope is in the table, so the runtime does nothing new`;
    } catch (err) {
      probes.push(`the comparison did not run: ${(err as Error).message}`);
    }
    say(
      'EN04_BOTH_POSERS_POSE_THE_ENVELOPED_KEY_IDENTICALLY',
      probes.length === 0,
      probeDetail(probes.length === 0, probes, detail),
      'issue #1413 Bar 5: the envelope is baked into the emitted deform table, so both posers read the same numbers',
    );
  }

  // --- EN05 (Bar 2): every envelope that cannot mean what it says is refused by name --
  {
    const cases: Array<[string, string | null, RegExp]> = [
      ['positions that coincide', refusedWith({ ...ENVELOPE_WAVE, envelope: { ...RAMP, to: waist } }), new RegExp(`"envelope.from" and "envelope.to" are both ${waist}`)],
      ['an axis that is not a unit direction', refusedWith({ ...ENVELOPE_WAVE, envelope: { ...RAMP, axis: [0, 2] } }), /"envelope.axis" is \[0, 2\], whose length is 2; it is a unit direction/],
      ['an axis that is not a pair', refusedWith({ ...ENVELOPE_WAVE, envelope: { ...RAMP, axis: [1] } }), /"envelope.axis" is \[1\]; it is a pair/],
      ['a shape outside the two', refusedWith({ ...ENVELOPE_WAVE, envelope: { ...RAMP, shape: 'cubic' } }), /"envelope.shape" is "cubic"; it is one of "linear", "smooth"/],
      ['a ramp with no "from"', refusedWith({ ...ENVELOPE_WAVE, envelope: { axis: [0, 1], to: hem, shape: 'smooth' } }), /"envelope.from" is undefined/],
      ['a mask on a mesh with no soft block', refusedWith({ ...ENVELOPE_WAVE, envelope: { mask: 'skirt_soft.png' } }), /"envelope.mask" is "skirt_soft.png", and this attachment has no "soft" block, so the mask names nothing/],
      ['a ramp beside a mask', refusedWith({ ...ENVELOPE_WAVE, envelope: { ...RAMP, mask: 'skirt_soft.png' } }), /states "mask" "skirt_soft.png" beside the ramp's "axis", "from", "to", "shape"/],
      ['an envelope stating nothing', refusedWith({ ...ENVELOPE_WAVE, envelope: {} }), /which states no weight at all/],
      ['an unknown field', refusedWith({ ...ENVELOPE_WAVE, envelope: { ...RAMP, falloff: 2 } }), /falloff/],
      ['an axis of the wrong type', refusedWith({ ...ENVELOPE_WAVE, envelope: { ...RAMP, axis: 'y' } }), /envelope\.axis/],
      ['a ramp wholly past the part', refusedWith({ ...ENVELOPE_WAVE, envelope: { ...RAMP, from: hem - SKIRT_PLATE.height, to: hem - 2 * SKIRT_PLATE.height } }), /weighs every one of them 0 — so the key states a deformation and emits the identity/],
      ['a ramp the part never enters', refusedWith({ ...ENVELOPE_WAVE, envelope: { ...RAMP, from: hipY + 2 * SKIRT_PLATE.height, to: hipY + SKIRT_PLATE.height } }), /it changes no emitted number: every vertex the model moves takes weight 1/],
    ];
    // The weight check: nothing a spec states reaches it (a ramp clamps and
    // both shapes map [0, 1] onto itself; a mask is a sampled level), so it is
    // handed the weight no envelope produces — and the shapes are swept past
    // both ends to show they stay inside.
    const planted = refusalOf(() => checkEnvelopeWeights([0, 0.5, 1.2], 'envelope.shape', 'planted'));
    cases.push(['a weight outside [0, 1], planted', planted, /"envelope.shape" weighs vertex 2 at 1.2; an envelope's weight is in \[0, 1\]/]);
    const missed = cases.filter(([, got, want]) => got === null || !want.test(got));
    say(
      'EN05_AN_ENVELOPE_THAT_CANNOT_MEAN_WHAT_IT_SAYS_IS_REFUSED_BY_NAME',
      missed.length === 0,
      missed.length === 0
        ? `${cases.length} refusals, each naming the field and the value: ${cases.map(([label, got]) => `${label} -> ${JSON.stringify(unlocated(got ?? '').slice(0, 240))}`).join(' | ')}`
        : missed.map(([label, got, want]) => `${label}: expected ${want}, got ${got === null ? 'a clean compile' : JSON.stringify(got)}`).join(' | '),
      'issue #1413 Bar 2: an envelope that compiles to something other than what it states is a reader\'s false lead about which model shaped the run',
    );
  }

  // --- EN06: a mask envelope weighs each vertex by the soft mask it was built with --
  {
    const probes: string[] = [];
    let detail = '';
    try {
      const softBuild = (transform: Record<string, unknown> | null): ContourBuild =>
        buildContourRig(
          { type: 'mesh', image: 'blob.png', generator: { kind: 'grid', cols: 7, rows: 7, soft: { bone: 'wobble', mask: 'blob_soft.png' } } },
          {
            softmask: { kind: 'softmask' },
            bones: [{ name: 'wobble', parent: 'blob', x: 0, y: 0 }],
            motion: {
              ...CONTOUR_MOTION,
              animations: transform === null ? {} : { ripple: { duration: 1, loop: false, tracks: [], deform: [{ slot: 'blob', attachment: 'blob', keys: [{ t: 0 }, { t: 1, transform }] }] } },
            },
          },
        );
      const wave = { kind: 'wave', amplitude: 3, wavelength: 4 * CONTOUR_H, phase: 90, along: 'y', axis: 'x' };
      const masked = softBuild({ ...wave, envelope: { mask: 'blob_soft.png' } }).result;
      const bare = softBuild({ ...wave }).result;
      const e = masked.deformTransforms[0];
      const p = bare.deformTransforms[0];
      const w = e.envelope?.weights ?? [];
      // The weight is the level the soft region's own binding carries: read
      // each vertex's weight on `wobble` off the emitted attachment.
      const skeleton = JSON.parse(masked.skeletonText) as { bones: Array<{ name: string }>; skins: Array<{ attachments: { blob: { blob: { vertices: number[] } } } }> };
      const wobble = skeleton.bones.findIndex((b) => b.name === 'wobble');
      const carried: number[] = [];
      const run = skeleton.skins[0].attachments.blob.blob.vertices;
      for (let i = 0; i < run.length; ) {
        const n = run[i++];
        let on = 0;
        for (let k = 0; k < n; k++) if (run[i + 4 * k] === wobble) on = run[i + 4 * k + 3];
        carried.push(on);
        i += n * 4;
      }
      const bindingWorst = Math.max(...w.map((x, v) => Math.abs(x - carried[v])));
      const unexact = e.offsets.filter((d, i) => d !== headerBoxNumber(w[i >> 1] * p.offsets[i])).length;
      const otherFile = refusalOf(() => softBuild({ ...wave, envelope: { mask: 'other_soft.png' } }));
      if (w.length === 0 || w.length !== carried.length) probes.push(`${w.length} weights for ${carried.length} vertices`);
      if (!(bindingWorst <= 1e-6)) probes.push(`a weight is ${bindingWorst} from the vertex's binding to "wobble"`);
      if (unexact > 0) probes.push(`${unexact} emitted number(s) are not the grid of weight × the un-enveloped offset`);
      if (!(e.envelope !== undefined && e.envelope.zero > 0 && e.envelope.full > 0)) probes.push('the mask weighs no vertex 0 or none 1, so the probe does not span the mask');
      if (otherFile === null || !/"envelope.mask" is "other_soft.png", and this attachment's soft mask is "blob_soft.png", so the mask names nothing it was built with/.test(otherFile)) {
        probes.push(`a mask naming another file: ${JSON.stringify(otherFile)}`);
      }
      detail =
        `grid 7x7 carried by "wobble" through blob_soft.png: ${w.length} weights, ${e.envelope?.zero} at 0 and ${e.envelope?.full} at 1, each within ` +
        `${bindingWorst.toExponential(2)} of that vertex's emitted weight on "wobble"; every emitted displacement the grid of w × the un-enveloped one; ` +
        `a mask naming another file -> ${JSON.stringify(unlocated(otherFile ?? '').slice(0, 240))}`;
    } catch (err) {
      probes.push(`the soft probe did not build: ${(err as Error).message}`);
    }
    say(
      'EN06_A_MASK_ENVELOPE_WEIGHS_EACH_VERTEX_BY_THE_SOFT_MASK_IT_WAS_BUILT_WITH',
      probes.length === 0,
      probeDetail(probes.length === 0, probes, detail),
      'issue #1413: the second form the card names — a soft mask (§3.4.6) is already a sampled level per vertex, so the weight is that number and nothing else',
    );
  }

  // --- EN07: the two shapes stay in [0, 1] on both sides of the ramp, and absent is untouched --
  {
    const probes: string[] = [];
    const sweep = Array.from({ length: 41 }, (_, i) => waist + (i - 10) * (hem - waist) / 20);
    const setup = sweep.flatMap((y) => [0, y]);
    for (const shape of DEFORM_ENVELOPE_SHAPES) {
      let report: ReturnType<typeof evaluateDeformEnvelope>;
      try {
        report = evaluateDeformEnvelope({ ...RAMP, shape }, setup, null, headerBoxNumber, 'sweep');
      } catch (err) {
        probes.push(`${shape}: the sweep was refused: ${(err as Error).message}`);
        continue;
      }
      const outside = report.weights.filter((x) => !(x >= 0 && x <= 1));
      if (outside.length > 0) probes.push(`${shape}: ${outside.length} weight(s) outside [0, 1]`);
      if (report.weights[0] !== 0 || report.weights[10] !== 0 || report.weights[30] !== 1 || report.weights[40] !== 1) {
        probes.push(`${shape}: before "from" ${report.weights[0]}, at it ${report.weights[10]}, at "to" ${report.weights[30]}, past it ${report.weights[40]}`);
      }
      for (let i = 11; i <= 30; i++) if (!(report.weights[i] >= report.weights[i - 1])) probes.push(`${shape}: falls between sample ${i - 1} and ${i}`);
    }
    let bareSame = false;
    try {
      bareSame = plain !== null && JSON.stringify(build({ ...ENVELOPE_WAVE }).skeletonText) === JSON.stringify(plain.skeletonText) && plain.deformTransforms[0].envelope === undefined;
    } catch (err) {
      probes.push(`the bare build did not compile: ${(err as Error).message}`);
    }
    if (!bareSame) probes.push('a key with no envelope did not rebuild byte for byte, or reported an envelope');
    say(
      'EN07_CONTROL_BOTH_SHAPES_STAY_IN_THE_UNIT_INTERVAL_AND_NO_ENVELOPE_IS_NO_CHANGE',
      probes.length === 0,
      probeDetail(
        probes.length === 0,
        probes,
        `${DEFORM_ENVELOPE_SHAPES.join(' and ')} over 41 positions from half a ramp before "from" to half past "to": 0 up to "from", 1 from "to" on, ` +
          'rising in between, never outside [0, 1]; a key with no envelope rebuilds byte for byte and reports none',
      ),
      'issue #1413 Bar 2 and Bar 4: the weight check above is unreachable from a spec, and this says why — the clamp and the two curves — while the hash bases hold the absent half on the gallery',
    );
  }
}

export { runDeformTransformSuite };
