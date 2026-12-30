import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { PHYSICS_TIMELINE_RIG } from '../../support/rig-fixture-variants.ts';
import { type SkeletonData, PhysicsConstraint, Skeleton, AnimationState, AnimationStateData, Physics } from '@esotericsoftware/spine-core';
import { compile, CompileError } from '../../../src/compile.ts';
import { join } from 'node:path';
import type { ProbeDirs } from '../../support/probe-refusal.ts';
import { gateProbeArtifacts } from '../../support/probe-build.ts';
import { posableFromText } from '../../../src/render.ts';
import { validate } from '../../support/supplier-journal.ts';
import type { DocRecord } from '../../support/document-skin-probes.ts';
import { type Say, gateProbeOrRefusal, docPhysicsKeys } from './probes.ts';
import type { runStrength } from './strength.ts';
import type { runSetupBounds } from './setup-bounds.ts';

export function runDamping(
  say: Say,
  { spanMotion }: ReturnType<typeof runStrength>,
  { restingDamping, dampingRow }: ReturnType<typeof runSetupBounds>,
): void {
  // --- `damping` at the two ends of its bound (issues #794, #1422) ----------
  //
  // The decay is `damping ** (60 * step)`, and at the two ends that is 1 and 0
  // for every positive exponent, which is every rate `fps` can name. So 1 is a
  // velocity that never decays and 0 one zeroed on every step, both finite.
  // #794 took both inside as rigs an author can mean; #1422 took 1 back out,
  // because a step whose decay is 1 has its eigenvalues on the unit circle and
  // a chain of such links was measured resonating without limit. 0 follows the
  // bone with no overshoot and stays in. 4.2's own parser reads an omitted
  // `damping` as 1, so a rig migrated from 4.2 that keys "the default" states
  // exactly the number now refused. The rates are #748's pair plus 30, whose
  // exponent is whole and not 1. Every clause compares two walks of this run or
  // a verdict with a verdict, so no measured figure is typed; `JUST_OUTSIDE` is
  // the distance the probes stand past each end, a choice and not a reading.
  const END_RATES = [60, 45, 30] as const;
  const JUST_OUTSIDE = 1e-4;
  const END_STEPS = 120;
  /** The span motion's displacement and reset, with `damping` keyed flat at `keyed` — or not keyed at all. */
  const endMotion = (keyed: number | null): Record<string, unknown> => {
    const motion = spanMotion('damping', restingDamping, restingDamping, 1, 3) as {
      animations: { jig: { duration: number; tracks: Array<Record<string, unknown>> } };
    };
    const jig = motion.animations.jig;
    const tracks = jig.tracks.filter((track) => track.property !== 'damping');
    if (keyed !== null) tracks.push({ physics: 'jiggle', property: 'damping', keys: [{ t: 0, v: [keyed] }, { t: jig.duration, v: [keyed] }] });
    return { ...motion, animations: { jig: { ...jig, tracks } } };
  };
  const endProbe = (setup: number, fps: number): ProbeDirs =>
    writeProbeRig({
      ...PHYSICS_TIMELINE_RIG,
      constraints: PHYSICS_TIMELINE_RIG.constraints.map((constraint) => ({ ...constraint, damping: setup, fps })),
    });
  type EndStep = { x: number; y: number; vx: number; vy: number; damping: number };
  /** The constraint's offset, velocity and posed damping per step, from `Physics.reset`, the way a player walks it. */
  const endWalk = (data: SkeletonData | null): EndStep[] => {
    if (data === null) return [];
    const skeleton = new Skeleton(data);
    const state = new AnimationState(new AnimationStateData(data));
    state.setAnimation(0, 'jig', false);
    skeleton.setupPose();
    const out: EndStep[] = [];
    for (let i = 0; i <= END_STEPS; i++) {
      const dt = i === 0 ? 0 : 1 / 60;
      state.update(dt);
      state.apply(skeleton);
      skeleton.update(dt);
      skeleton.updateWorldTransform(i === 0 ? Physics.reset : Physics.update);
      const constraint = skeleton.findConstraint('jiggle', PhysicsConstraint)!;
      out.push({ x: constraint.xOffset, y: constraint.yOffset, vx: constraint.xVelocity, vy: constraint.yVelocity, damping: constraint.pose.damping });
    }
    return out;
  };
  /** Build one rig through the whole gate, and walk what it emitted; `faults` is every way it was not green. */
  // `refusedBy`, where given, is the opening of the one A23 line the gate must
  // print instead of passing (issue #1422) — the walk is still taken, because
  // what the value DOES is measured whether or not the gate accepts it.
  const endRun = (setup: number, keyed: number | null, fps: number, refusedBy?: string): { faults: string[]; walk: EndStep[] } => {
    const probe = endProbe(setup, fps);
    const gate = gateProbeOrRefusal(probe, endMotion(keyed), []);
    if (gate.refused !== null || gate.report === null) return { faults: [`refused — ${gate.refused}`], walk: [] };
    const failures = gate.report.failures;
    const faults =
      refusedBy === undefined
        ? failures.map((f) => `${f.assertion}: ${f.detail}`)
        : failures.length === 1 && failures[0].assertion === 'A23_PHYSICS_CONSTRAINT_EFFECTIVE' && failures[0].detail.startsWith(refusedBy)
          ? []
          : [`not refused by exactly one A23 line opening "${refusedBy}": ${failures.map((f) => `${f.assertion}: ${f.detail}`).join(' | ') || 'nothing failed'}`];
    if (refusedBy === undefined && !gate.report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE')) faults.push('A23 did not pass');
    const built = compile({ rigPath: probe.rigPath, motionPath: join(probe.dir, 'probe.motion.json'), outDir: probe.outDir, imagesDir: probe.dir });
    const walk = endWalk(posableFromText(built.skeletonText, built.atlasText, probe.outDir).data);
    if (walk.length !== END_STEPS + 1) faults.push(`walked ${walk.length} step(s), not ${END_STEPS + 1}`);
    const lost = walk.findIndex((s) => ![s.x, s.y, s.vx, s.vy].every(Number.isFinite));
    if (lost >= 0) faults.push(`non-finite from step ${lost}`);
    return { faults, walk };
  };
  const latePeak = (walk: EndStep[]): number => Math.max(...walk.slice(-30).map((s) => Math.max(Math.abs(s.x), Math.abs(s.y))));
  const movingSteps = (walk: EndStep[]): number => walk.slice(1).filter((s) => s.vx !== 0 || s.vy !== 0).length;
  const twins = END_RATES.map((fps) => endRun(restingDamping, null, fps));

  // T109 — a setup `damping` of 1: refused at every rate, and still finite, and it never decays.
  //
  // ⚠️ Green at every rate from #794 to #1422, and the gate half is what moved:
  // the walk half is the arm's own `behavioural` claim, unchanged — the runtime
  // plays 1 finitely and the jiggle never decays. What #1422 measured is what
  // that costs: on a chain of such links nothing dies out and they resonate.
  const heldProbes: string[] = [];
  const heldSeen: string[] = [];
  END_RATES.forEach((fps, i) => {
    const run = endRun(1, null, fps, `physics "jiggle" has damping 1; must be ${dampingRow?.states}`);
    heldProbes.push(...run.faults.map((f) => `${fps} fps: ${f}`), ...twins[i].faults.map((f) => `${fps} fps, the ${restingDamping} twin: ${f}`));
    if (run.walk.some((s) => s.damping !== 1)) heldProbes.push(`${fps} fps: the runtime posed a damping other than 1`);
    if (!(latePeak(run.walk) > latePeak(twins[i].walk))) {
      heldProbes.push(`${fps} fps: the last 30 steps peak at ${latePeak(run.walk)}, not above the ${restingDamping} twin's ${latePeak(twins[i].walk)}`);
    }
    heldSeen.push(`${fps} fps late peak ${latePeak(run.walk).toFixed(4)} against ${latePeak(twins[i].walk).toFixed(4)}`);
  });
  const heldOk = heldProbes.length === 0;
  say(
    'T109_A_SETUP_DAMPING_OF_1_IS_REFUSED_BY_A23_AT_EVERY_RATE_AND_STILL_WALKS_FINITE_AND_NEVER_DECAYS',
    heldOk,
    probeDetail(
      heldOk,
      heldProbes,
      `damping 1 at ${END_RATES.join(', ')} fps: refused by exactly one A23 line naming the row's bound, ${END_STEPS} steps ` +
        `from Physics.reset finite, and the last 30 steps still swing wider than the rig at its own ${restingDamping}: ${heldSeen.join('; ')}`,
      (count) => `${count} clause(s) of a refused, held jiggle did not hold:`,
    ),
    '`1 ** (60 * step)` is 1 at every rate, so the velocity is multiplied by 1 and the jiggle never decays — finite, so ' +
      'the refusal is rigc\'s call and the walk is what keeps its arm `behavioural`. It was accepted as a choice until ' +
      '#1422 measured two such links on one chain resonating without limit: a step on the unit circle is not a rig that ' +
      'holds its jiggle, it is one that keeps every push',
  );

  // T110 — a setup `damping` of 0: green, finite, and the velocity is zero after every step.
  const killedProbes: string[] = [];
  END_RATES.forEach((fps, i) => {
    const run = endRun(0, null, fps);
    killedProbes.push(...run.faults.map((f) => `${fps} fps: ${f}`));
    if (movingSteps(run.walk) !== 0) killedProbes.push(`${fps} fps: ${movingSteps(run.walk)} step(s) end with a velocity other than 0`);
    // The probe's own positive control: the same reading sees a velocity on the twin, so a 0 above is a reading.
    if (movingSteps(twins[i].walk) === 0) killedProbes.push(`${fps} fps: the ${restingDamping} twin reads no velocity either, so the walk reads nothing`);
  });
  const killedOk = killedProbes.length === 0;
  say(
    'T110_A_SETUP_DAMPING_OF_0_BUILDS_GREEN_AND_ZEROES_THE_VELOCITY_ON_EVERY_STEP_AT_EVERY_RATE',
    killedOk,
    probeDetail(
      killedOk,
      killedProbes,
      `damping 0 at ${END_RATES.join(', ')} fps: gated green with A23 passing, ${END_STEPS} steps finite, and 0 of ` +
        `${END_STEPS} steps end with a velocity, where the ${restingDamping} twin's walk ends ${twins.map((t) => movingSteps(t.walk)).join(', ')} with one`,
      (count) => `${count} clause(s) of a zeroed velocity did not hold:`,
    ),
    '`0 ** (60 * step)` is 0 for every positive exponent, so every velocity is zeroed after it moves the offset once: ' +
      'the offset follows the bone with no overshoot, which is a rig and not a fault',
  );

  // T111 — a key of 0 over a setup of 0.85 compiles and poses; a key of 1 is refused (issue #1422);
  // A23 reads the key, naming 0 moved just below its end and 1 planted as it is.
  const keyedProbes: string[] = [];
  const keyedSeen: string[] = [];
  END_RATES.forEach((fps) => {
    const run = endRun(restingDamping, 0, fps);
    keyedProbes.push(...run.faults.map((f) => `key 0 at ${fps} fps: ${f}`));
    if (run.walk.length > 0 && run.walk.some((s) => s.damping !== 0)) keyedProbes.push(`key 0 at ${fps} fps: the runtime did not pose the key`);
  });
  // The compiler refuses a key of 1 by the same row, with the arm's reason.
  const keyedOne = gateProbeOrRefusal(endProbe(restingDamping, END_RATES[0]), endMotion(1), []);
  const oneSays = keyedOne.refused ?? '';
  if (!oneSays.includes(`damping key at t=0 is 1; must be ${dampingRow?.statesKeyed}`) || !oneSays.includes('lie ON the unit circle')) {
    keyedProbes.push(`a key of 1 was not refused by the compiler with the row's bound and its reason at 1: ${keyedOne.refused ?? 'it compiled'}`);
  } else keyedSeen.push(`the compiler refuses a key of 1: "${oneSays.slice(0, 90)}…"`);
  // A23 reads the key: the emitted key of 0, planted at 1 and just below 0. A
  // refusal is a string rather than a throw, for `spanPosable`'s reason: a
  // re-narrowed bound refuses the spec this plant starts from, and a throw
  // would take the suite down instead of printing this line red.
  for (const planted of [1, 0 - JUST_OUTSIDE]) {
    let report: ReturnType<typeof validate> | null = null;
    let plantRefused: string | null = null;
    try {
      report = gateProbeArtifacts(
        endProbe(restingDamping, END_RATES[0]),
        endMotion(0),
        (skeleton) => {
          const physics = (skeleton.animations as Record<string, Record<string, unknown>>).jig.physics as Record<string, Record<string, Array<Record<string, unknown>>>>;
          for (const key of physics.jiggle.damping) key.value = planted;
        },
        'spine',
        { forge: (doc) => void docPhysicsKeys(doc, 'jig', 'jiggle', 'damping').forEach((key) => (key.value = planted)) },
      );
    } catch (err) {
      plantRefused = err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }
    if (report === null) {
      keyedProbes.push(`the key of 0 could not be compiled to plant ${planted} on: ${plantRefused}`);
      continue;
    }
    const named = report.failures.filter(
      (f) =>
        f.assertion === 'A23_PHYSICS_CONSTRAINT_EFFECTIVE' &&
        f.detail.includes('animation "jig" physics "jiggle" damping key at t=') &&
        f.detail.includes(`; must be ${dampingRow?.statesKeyed}`),
    );
    if (named.length === 0) keyedProbes.push(`the key planted at ${planted} in the emitted file was not named by A23`);
    else keyedSeen.push(`${planted}: "${named[0].detail.slice(0, 120)}…"`);
  }
  const keyedOk = keyedProbes.length === 0;
  say(
    'T111_A_DAMPING_KEY_OF_0_COMPILES_AND_POSES_A_KEY_OF_1_IS_REFUSED_AND_A23_NAMES_EITHER_PLANTED_IN_A_FILE',
    keyedOk,
    probeDetail(
      keyedOk,
      keyedProbes,
      `a key of 0 over a setup of ${restingDamping}, at ${END_RATES.join(', ')} fps: compiled, gated green, posed by the ` +
        `runtime at 0 on every step and finite; ${keyedSeen.join('; ')}`,
      (count) => `${count} clause(s) of the keyed ends did not hold:`,
    ),
    'a key is where a rig migrated from 4.2 states 1, so it is refused where it is written — by the compiler, with the ' +
      'row\'s reason — and named where it is not, by A23 in a file rigc did not write. The half that proves A23 reads ' +
      'the key at all is the plant: an arm that stopped reading timelines would pass both for the wrong reason',
  );

  // T112 — A23's setup sentence at either end reads its bound off the row.
  const setupProbes: string[] = [];
  const setupSeen: string[] = [];
  const plantSetup = (value: number, fires = false): ReturnType<typeof validate> =>
    gateProbeArtifacts(
      endProbe(restingDamping, END_RATES[0]),
      endMotion(null),
      (skeleton) => {
        const constraints = skeleton.constraints as Array<Record<string, unknown>>;
        for (const constraint of constraints) if (constraint.type === 'physics') constraint.damping = value;
      },
      'spine',
      // The same setup value planted into the document (issue #1025); only beside a break that fires.
      fires ? { forge: (doc) => void (doc.constraints as DocRecord[]).forEach((c) => c.kind === 'physics' && (c.damping = value)) } : undefined,
    );
  for (const value of [1 + JUST_OUTSIDE, 1, 0 - JUST_OUTSIDE]) {
    const hits = plantSetup(value, true).failures.filter((f) => f.assertion === 'A23_PHYSICS_CONSTRAINT_EFFECTIVE');
    const named = hits.filter((f) => f.detail.includes('physics "jiggle" has damping ') && f.detail.includes(`; must be ${dampingRow?.states}`));
    if (named.length === 0) setupProbes.push(`a setup damping of ${value}: ${hits.length} A23 failure(s), none naming the row's bound — ${hits.map((f) => f.detail).join(' | ')}`);
    else setupSeen.push(`"${named[0].detail}"`);
  }
  for (const value of [0]) {
    const report = plantSetup(value);
    if (report.failures.length !== 0 || !report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE')) {
      setupProbes.push(`a setup damping of ${value} planted in the emitted file: ${report.failures.map((f) => `${f.assertion}: ${f.detail}`).join(' | ') || 'A23 did not pass'}`);
    }
  }
  const setupOk = setupProbes.length === 0;
  say(
    'T112_A23_PASSES_A_SETUP_DAMPING_OF_0_IN_A_FILE_RIGC_DID_NOT_WRITE_AND_NAMES_THE_ROWS_BOUND_AT_1_AND_JUST_PAST_EITHER_END',
    setupOk,
    probeDetail(
      setupOk,
      setupProbes,
      `planted as the setup pose of an emitted file, 0 gates green, and 1 and ${JUST_OUTSIDE} past either end read ${setupSeen.join('; ')}`,
      (count) => `${count} clause(s) of the setup arm did not hold:`,
    ),
    'an import is judged by A23 alone, so the setup arm has to take the same two ends the compiler does, and say the ' +
      'bound the row states rather than a sentence of its own that can drift from it — which is how "outside (0,1) it ' +
      'never settles" once refused 0 with a reason that is false of it. 1 is refused again since #1422, by the row and ' +
      'with the row\'s own reason, which is what this reads',
  );
}
