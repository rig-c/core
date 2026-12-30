import { ROOT } from '../../support/root.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { timelinePosable } from '../../support/timeline-pose-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { timelineMotion, PHYSICS_TIMELINE_RIG } from '../../support/rig-fixture-variants.ts';
import { type SkeletonData, PhysicsConstraint, Skeleton, AnimationState, AnimationStateData, Physics } from '@esotericsoftware/spine-core';
import { compile } from '../../../src/compile.ts';
import { join, dirname, resolve } from 'node:path';
import { gateProbeArtifacts } from '../../support/probe-build.ts';
import { writeFileSync, readFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { posableFromText } from '../../../src/render.ts';
import { validate, threadedModel } from '../../support/supplier-journal.ts';
import { PHYSICS_POSE_RULES, physicsRuleFor, physicsBasisFor, physicsBasisSays, physicsStepStability } from '../../../src/timelines.ts';
import type { DocRecord } from '../../support/document-skin-probes.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import type { Options } from '../../support/legacy-fixtures.ts';
import { buildWindProbe } from '../../support/physics-render-probes.ts';
import { physicsValue, strengthOnTheStabilityBound, oneStabilityLine } from '../../support/physics-stability-probes.ts';
import { editJson, type Artifacts } from '../../support/artifact-edits.ts';
import type { Say } from './probes.ts';
import type { runPhysicsMix } from './physics-mix.ts';
import type { runSetupBounds } from './setup-bounds.ts';

export function runPhysicsBasis(
  say: Say,
  { mutedRefusal }: ReturnType<typeof runPhysicsMix>,
  { noAnimations, displacedOnce }: ReturnType<typeof runSetupBounds>,
): void {
  // --- each way out of a physics bound states its basis (issue #798) -------
  //
  // A row's `basis` says, per way out, whether the runtime's arithmetic fails
  // there or the value runs and rigc refuses what it does. That is a claim
  // about the runtime, so the runtime is asked: each arm's witness is planted
  // as the constraint's SETUP value in an emitted file, at the arm's own rate,
  // and walked 120 steps from `Physics.reset` under the animation `T100` uses
  // to displace the bone once. Nothing here types a measured number: the
  // witnesses are the rows', and every clause compares a walk with itself.
  const BASIS_STEPS = 120;
  type BasisStep = { x: number; y: number; vx: number; vy: number; boneX: number; boneY: number };
  const basisPosed = (field: string, value: number, fps: number | undefined, strip = false): SkeletonData | null => {
    const probe = writeProbeRig({
      ...PHYSICS_TIMELINE_RIG,
      constraints: PHYSICS_TIMELINE_RIG.constraints.map((constraint) => (fps === undefined ? constraint : { ...constraint, fps })),
    });
    const motionPath = join(probe.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(displacedOnce, null, 2)}\n`);
    const built = compile({ rigPath: probe.rigPath, motionPath, outDir: probe.outDir, imagesDir: probe.dir });
    const skeleton = JSON.parse(built.skeletonText) as Record<string, unknown>;
    const constraints = skeleton.constraints as Array<Record<string, unknown>>;
    for (const constraint of constraints) if (constraint.type === 'physics') constraint[field] = value;
    if (strip) {
      // The twin with no constraint at all: the pose the animation alone gives.
      skeleton.constraints = constraints.filter((constraint) => constraint.type !== 'physics');
      for (const animation of Object.values(skeleton.animations as Record<string, Record<string, unknown>>)) delete animation.physics;
    }
    return posableFromText(`${JSON.stringify(skeleton, null, 2)}\n`, built.atlasText, probe.outDir).data;
  };
  const basisWalk = (data: SkeletonData | null): BasisStep[] => {
    if (data === null) return [];
    const skeleton = new Skeleton(data);
    const state = new AnimationState(new AnimationStateData(data));
    state.setAnimation(0, 'jig', false);
    skeleton.setupPose();
    const out: BasisStep[] = [];
    for (let i = 0; i <= BASIS_STEPS; i++) {
      const dt = i === 0 ? 0 : 1 / 60;
      state.update(dt);
      state.apply(skeleton);
      skeleton.update(dt);
      skeleton.updateWorldTransform(i === 0 ? Physics.reset : Physics.update);
      const constraint = skeleton.findConstraint('jiggle', PhysicsConstraint);
      const tip = skeleton.findBone('tip')!.appliedPose;
      out.push({
        x: constraint?.xOffset ?? 0,
        y: constraint?.yOffset ?? 0,
        vx: constraint?.xVelocity ?? 0,
        vy: constraint?.yVelocity ?? 0,
        boneX: tip.worldX,
        boneY: tip.worldY,
      });
    }
    return out;
  };
  const firstNonFinite = (walk: BasisStep[]): { step: number; field: string } | null => {
    for (let i = 0; i < walk.length; i++) {
      const hit = (Object.entries(walk[i]) as Array<[string, number]>).find(([, v]) => !Number.isFinite(v));
      if (hit) return { step: i, field: hit[0] };
    }
    return null;
  };
  type BasisArm = (typeof PHYSICS_POSE_RULES)[number]['basis'][number];
  const armText = (arm: BasisArm): string => (arm.kind === 'arithmetic' ? arm.expression : arm.does);
  const armWalks = PHYSICS_POSE_RULES.flatMap((rule) =>
    rule.basis.map((arm) => ({ rule, arm, walk: basisWalk(basisPosed(rule.timeline, arm.witness.value, arm.witness.fps)) })),
  );
  /** Every way one arm's stated basis disagrees with the rows and with the walk the runtime did. */
  const basisFaults = (rule: (typeof PHYSICS_POSE_RULES)[number], arm: BasisArm, walk: BasisStep[]): string[] => {
    const label = `${rule.timeline} ${arm.witness.value}${arm.witness.fps === undefined ? '' : ` at ${arm.witness.fps} fps`}`;
    const posed = rule.toPose(arm.witness.value);
    const lost = firstNonFinite(walk);
    const keyRefuses = !(rule.keyOk ?? rule.poseOk)(posed);
    return [
      ...(rule.poseOk(posed) ? [`${label}: the witness is inside the bound, so it witnesses nothing`] : []),
      ...(physicsBasisFor(rule, posed) === arm ? [] : [`${label}: the witness is not the arm's own — another arm, or none, holds for it`]),
      ...(walk.length === BASIS_STEPS + 1 ? [] : [`${label}: walked ${walk.length} step(s), not ${BASIS_STEPS + 1}`]),
      ...(arm.kind === 'arithmetic' && lost === null ? [`${label}: stated arithmetic, and the runtime walked it finite for ${walk.length} step(s)`] : []),
      ...(arm.kind === 'behavioural' && lost !== null ? [`${label}: stated behavioural, and the runtime's ${lost.field} is non-finite at step ${lost.step}`] : []),
      ...(keyRefuses && !rule.why.includes(armText(arm)) ? [`${label}: a key is refused at it and the row's why does not quote the arm`] : []),
      ...(keyRefuses && arm.kind === 'behavioural' && !rule.why.includes("rigc's call") ? [`${label}: a key is refused at it and the why never says it is rigc's call`] : []),
    ];
  };
  const basisProbes = armWalks.flatMap(({ rule, arm, walk }) => basisFaults(rule, arm, walk));
  // The plant: every arm with its kind flipped, texts kept, judged on the same
  // walks. Each arm has to raise exactly one fault of its own, or the clause
  // that reads `kind` is reading nothing.
  const flipped = armWalks.map(({ rule, arm, walk }) => {
    const other: BasisArm =
      arm.kind === 'arithmetic'
        ? { kind: 'behavioural', when: arm.when, witness: arm.witness, does: arm.expression }
        : { kind: 'arithmetic', when: arm.when, witness: arm.witness, expression: arm.does, lines: '' };
    const row = { ...rule, basis: rule.basis.map((one) => (one === arm ? other : one)) };
    return raisedBy(basisFaults(row, other, walk), { was: basisFaults(rule, arm, walk) }).length;
  });
  const flipProbes = flipped.every((n) => n === 1) ? [] : [`flipping each arm's kind raised ${flipped.join(', ')} fault(s), and one each is required`];
  const armLines = armWalks.map(({ rule, arm, walk }) => {
    const lost = firstNonFinite(walk);
    return `${rule.timeline} ${arm.witness.value}${arm.witness.fps === undefined ? '' : `@${arm.witness.fps}fps`} ${arm.kind}: ${lost === null ? `finite over ${walk.length - 1} steps` : `${lost.field} non-finite at step ${lost.step}`}`;
  });
  const basisHeld = basisProbes.length === 0 && flipProbes.length === 0 && armWalks.length > 0;
  say(
    'T113_EVERY_WAY_OUT_OF_A_PHYSICS_BOUND_IS_NON_FINITE_WHERE_ITS_ROW_SAYS_ARITHMETIC_AND_FINITE_WHERE_IT_SAYS_BEHAVIOURAL',
    basisHeld,
    probeDetail(
      basisHeld,
      [...basisProbes, ...flipProbes],
      `${armWalks.length} way(s) out across ${PHYSICS_POSE_RULES.length} row(s), each witness walked through spine-core as a setup value — ` +
        `${armLines.join('; ')}; and each arm with its kind flipped raises one fault of its own`,
      (count) => `${count} clause(s) of the stated bases did not hold:`,
    ),
    'a refusal that says "the runtime cannot use this" of a rig the runtime plays is a sentence an author learns to ' +
      'distrust, and `src/types.ts` said exactly that of all four rows. The kind is a claim about the runtime, so the ' +
      'runtime answers it; the flipped rows are the plant, breaking the data the clause reads rather than the clause',
  );

  // --- a negative mix, on physics and on transform (issue #798) -------------
  //
  // `T105` accepts a transform constraint resting at a negative mix; the
  // physics row refuses one. The row's answer is that neither side is the
  // runtime's arithmetic — both are a signed scale, finite and mirrored — and
  // that each follows the range the runtime DOCUMENTS for its own field. All
  // three halves of that are facts about the runtime, asked of it here.
  const mixRow = physicsRuleFor('mix');
  const mixNegative = mixRow?.basis.find((arm) => arm.when(-1));
  const mirrorAt = mixNegative?.witness.value ?? NaN;
  const [mirrored, straight, unconstrained] = [
    basisWalk(basisPosed('mix', mirrorAt, undefined)),
    basisWalk(basisPosed('mix', -mirrorAt, undefined)),
    basisWalk(basisPosed('mix', 1, undefined, true)),
  ];
  const offsetOf = (walk: BasisStep[], i: number): number => walk[i].boneX - unconstrained[i].boneX;
  const mirrorMoved = straight.filter((_, i) => offsetOf(straight, i) !== 0).length;
  const followMirror = (mixRotate: number): number[] => {
    const dirs = writeProbeRig({
      bones: [
        { name: 'root' },
        { name: 'block', parent: 'root', x: 0, y: 0, length: 12 },
        { name: 'follower', parent: 'root', x: 40, y: 0, length: 20 },
        { name: 'source', parent: 'root', x: 60, y: 0, rotation: 45, length: 20 },
      ],
      constraints: [{ name: 'follow', type: 'transform', bones: ['follower'], source: 'source', properties: { rotate: { to: { rotate: {} } } }, mixRotate }],
    });
    const data = timelinePosable(
      dirs,
      timelineMotion({ duration: 1, loop: false, tracks: [{ bone: 'source', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [60] }] }] }),
    ).data;
    const skeleton = new Skeleton(data);
    const state = new AnimationState(new AnimationStateData(data));
    state.setAnimation(0, data.animations[0].name, false);
    skeleton.setupPose();
    const out: number[] = [];
    for (let i = 0; i <= BASIS_STEPS / 2; i++) {
      state.update(i === 0 ? 0 : 1 / 60);
      state.apply(skeleton);
      skeleton.update(i === 0 ? 0 : 1 / 60);
      skeleton.updateWorldTransform(Physics.update);
      out.push(skeleton.findBone('follower')!.appliedPose.getWorldRotationX());
    }
    return out;
  };
  const [turnedBack, turned] = [followMirror(mirrorAt), followMirror(-mirrorAt)];
  const spineDist = dirname(Bun.resolveSync('@esotericsoftware/spine-core', ROOT));
  const docOf = (file: string, field: string): string =>
    new RegExp(`/\\*\\*\\s*(.*?)\\s*\\*/\\s*${field}: number;`).exec(readFileSync(join(spineDist, file), 'utf8'))?.[1] ?? '(no doc comment)';
  const physicsMixDoc = docOf('PhysicsConstraintPose.d.ts', 'mix');
  const transformMixDoc = docOf('TransformConstraintPose.d.ts', 'mixRotate');
  const PHYSICS_RANGE = '(0+)';
  const TRANSFORM_RANGE = '(unbounded)';
  const negativeProbes = [
    ...(mixNegative === undefined ? ['the mix row has no arm for a negative value'] : []),
    ...(mixNegative?.kind === 'behavioural' ? [] : [`the mix row calls a negative mix ${mixNegative?.kind}, and it poses finite`]),
    ...(mixRow !== undefined && !mixRow.poseOk(mirrorAt) && !(mixRow.keyOk ?? mixRow.poseOk)(mirrorAt) ? [] : [`a mix of ${mirrorAt} is not refused at rest and on a key`]),
    ...([mirrored, straight, unconstrained].every((walk) => walk.length === BASIS_STEPS + 1 && firstNonFinite(walk) === null) ? [] : ['a walk is short or non-finite']),
    ...(mirrored.every((s, i) => s.x === straight[i].x && s.y === straight[i].y) ? [] : [`mix ${mirrorAt} and ${-mirrorAt} integrate different offsets, so mix entered the x/y solve`]),
    ...(mirrored.every((_, i) => Math.sign(offsetOf(mirrored, i)) === -Math.sign(offsetOf(straight, i))) ? [] : [`the bone at mix ${mirrorAt} is not moved against the bone at ${-mirrorAt} on every step`]),
    ...(mirrorMoved > 0 ? [] : [`the bone at mix ${-mirrorAt} never leaves the unconstrained pose, so the mirror compares nothing`]),
    ...(turned.every(Number.isFinite) && turnedBack.every(Number.isFinite) ? [] : ['a transform walk is non-finite']),
    ...(turned.some((r) => r !== 0) && turnedBack.every((r, i) => Math.abs(r + turned[i]) <= 1e-9 * Math.max(1, Math.abs(turned[i])))
      ? []
      : [`the transform at mixRotate ${mirrorAt} does not rotate its bone by the negative of ${-mirrorAt}'s`]),
    ...(physicsMixDoc.includes(PHYSICS_RANGE) ? [] : [`PhysicsConstraintPose.mix is documented "${physicsMixDoc}", not ${PHYSICS_RANGE}`]),
    ...(transformMixDoc.includes(TRANSFORM_RANGE) ? [] : [`TransformConstraintPose.mixRotate is documented "${transformMixDoc}", not ${TRANSFORM_RANGE}`]),
    ...(mixNegative?.kind === 'behavioural' && mixNegative.does.includes(`"a percentage ${PHYSICS_RANGE}"`) && mixNegative.does.includes(`"${TRANSFORM_RANGE.slice(1, -1)}"`)
      ? []
      : ["the negative arm does not quote both documented ranges it rests on"]),
  ];
  const negativeHeld = negativeProbes.length === 0;
  say(
    'T114_A_NEGATIVE_MIX_IS_A_FINITE_MIRROR_ON_PHYSICS_AND_ON_TRANSFORM_AND_EACH_RULE_FOLLOWS_ITS_OWN_DOCUMENTED_RANGE',
    negativeHeld,
    probeDetail(
      negativeHeld,
      negativeProbes,
      `a physics constraint resting at mix ${mirrorAt} integrates the same offsets as one at ${-mirrorAt} and moves its bone against it on ` +
        `all ${mirrored.length} steps (${mirrorMoved} of them off the unconstrained pose), finite throughout; a transform at mixRotate ${mirrorAt} ` +
        `rotates its bone by the negative of ${-mirrorAt}'s, ${turnedBack[turnedBack.length - 1].toFixed(4)}° against ${turned[turned.length - 1].toFixed(4)}°; ` +
        `the runtime documents the physics mix "${physicsMixDoc}" and the transform's "${transformMixDoc}", and the row calls its refusal ` +
        `${mixNegative?.kind}, quoting both`,
      (count) => `${count} clause(s) of the negative mix did not hold:`,
    ),
    'the two constraints disagree about a negative mix and #798 asked which is wrong. Neither is: the arithmetic is the ' +
      'same signed scale on both, so a refusal on arithmetic grounds would be false on both, and each follows the range ' +
      'the runtime documents for its own field. The row has to call that rigc\'s call, and this holds it to it',
  );

  // --- A23's setup sentence is the arm the value took (issue #798) ----------
  //
  // Each witness planted as an emitted file's setup value, gated: the A23
  // sentence has to carry its own arm's basis sentence and no sibling's. The
  // sharpest clause is the one the branch point fails — a setup mix below 0
  // was told "it is muted", which `T114` measures it is not.
  const setupBasisProbes: string[] = [];
  const setupBasisSeen: string[] = [];
  for (const rule of PHYSICS_POSE_RULES) {
    for (const arm of rule.basis) {
      const probe = writeProbeRig({
        ...PHYSICS_TIMELINE_RIG,
        constraints: PHYSICS_TIMELINE_RIG.constraints.map((constraint) => (arm.witness.fps === undefined ? constraint : { ...constraint, fps: arm.witness.fps })),
      });
      const report = gateProbeArtifacts(
        probe,
        noAnimations,
        (skeleton) => {
          for (const constraint of skeleton.constraints as Array<Record<string, unknown>>) if (constraint.type === 'physics') constraint[rule.timeline] = arm.witness.value;
        },
        'spine',
        { forge: (doc) => void (doc.constraints as DocRecord[]).forEach((c) => c.kind === 'physics' && (c[rule.timeline] = arm.witness.value)) },
      );
      const label = `${rule.timeline} ${arm.witness.value}`;
      const named = mutedRefusal(report).filter((detail) => detail.includes(`physics "jiggle" has ${rule.field} `));
      if (named.length !== 1) {
        setupBasisProbes.push(`${label}: ${named.length} A23 sentence(s) naming ${rule.field}, not one — ${mutedRefusal(report).join(' | ')}`);
        continue;
      }
      const siblings = rule.basis.filter((other) => other !== arm && named[0].includes(armText(other)));
      if (!named[0].includes(physicsBasisSays(arm))) setupBasisProbes.push(`${label}: the sentence is not its arm's basis — ${named[0]}`);
      if (siblings.length > 0) setupBasisProbes.push(`${label}: the sentence also says what a sibling way out does — ${named[0]}`);
      if (rule.timeline === 'mix' && arm.witness.value < 0 && named[0].includes('is muted')) setupBasisProbes.push(`${label}: a mirrored constraint is told it is muted — ${named[0]}`);
      setupBasisSeen.push(`${label}: "${named[0]}"`);
    }
  }
  const siblingsDiffer = PHYSICS_POSE_RULES.every((rule) => new Set(rule.basis.map((arm) => physicsBasisSays(arm))).size === rule.basis.length);
  const setupBasisHeld = setupBasisProbes.length === 0 && siblingsDiffer;
  say(
    'T115_A23_SAYS_THE_BASIS_OF_THE_WAY_OUT_A_SETUP_VALUE_TOOK_AND_A_NEGATIVE_MIX_IS_NOT_TOLD_IT_IS_MUTED',
    setupBasisHeld,
    probeDetail(
      setupBasisHeld,
      [...setupBasisProbes, ...(siblingsDiffer ? [] : ['two arms of one row print the same basis sentence, so "no sibling\'s" checks nothing'])],
      `${setupBasisSeen.length} setup value(s), one per way out, each refused once with its own arm's basis and no sibling's — ${setupBasisSeen.join('; ')}`,
      (count) => `${count} clause(s) of the setup sentences did not hold:`,
    ),
    'the setup sentence is the one an import is refused with, so it is the one an author reads without a spec to look ' +
      'at; "it is muted" of a constraint moving its bone against the jiggle sends the author to switch on something ' +
      'that is already on',
  );

  // --- A23's stability clause on the rigs the wind is walked over (issue #1416, part B)
  //
  // The positive control the clause's mutants need beside them, on real
  // physics rather than the overlay probe's one constraint: gallery/look as it
  // ships (`whip`) and CO56's wind probe (six constraints, every branch of the
  // step). Each must gate green with A23 PASSING — the clause read every
  // constraint and found `k` under the bound, which the case prints per
  // constraint — and the same build with its first constraint's strength
  // moved one part in 10⁹ past that constraint's own bound must be refused by
  // A23 exactly once, naming it. The second half is what makes the first a
  // reading rather than a silence: a clause that skipped these rigs would pass
  // them too.
  {
    const work = mkdtempSync(join(harnessTemp(), 'rigc-step-stability-'));
    const probes: string[] = [];
    const seen: string[] = [];
    try {
      // Each compiled here rather than read off a `build`'s directory, so the gate is handed the
      // rig info and declared durations a build hands it; the wind probe is written by its own builder.
      const subjects: Array<{ label: string; opts: Options }> = [];
      mkdirSync(join(work, 'probe'));
      const probe = buildWindProbe(join(work, 'probe'));
      if ('why' in probe) probes.push(probe.why);
      else subjects.push({ label: 'the wind probe', opts: { rigPath: join(work, 'probe', 'rig.json'), motionPath: join(work, 'probe', 'motion.json'), outDir: join(work, 'probe', 'gate') } });
      const look = resolve(ROOT, 'gallery', 'look');
      subjects.push({ label: 'gallery/look', opts: { rigPath: join(look, 'rig.json'), motionPath: join(look, 'motion.json'), outDir: join(work, 'look') } });
      for (const { label, opts } of subjects) {
        const result = compile(opts);
        const { skeletonText, atlasText } = result;
        const out = opts.outDir;
        const modelText = threadedModel(result, atlasText);
        const records = (JSON.parse(skeletonText) as { constraints: Array<Record<string, unknown>> }).constraints.filter((c) => c.type === 'physics');
        if (records.length === 0) {
          probes.push(`${label} declares no physics constraint, so nothing here reads the clause`);
          continue;
        }
        const gateInput = { atlasDir: out, modelText, rig: result.rig, declaredDurations: result.declaredDurations, profile: 'spine' as const };
        const report = validate({ skeletonText, atlasText, ...gateInput });
        if (!report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') || report.failures.length > 0) {
          probes.push(`${label}: A23 ${report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') ? 'passed' : 'did NOT pass'}, ${report.failures.length} failure(s): ${report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`);
        }
        const rows = records.map((c) => {
          const at = physicsStepStability(physicsValue(c, 'strength'), 1 / physicsValue(c, 'mass'), physicsValue(c, 'damping'), 1 / physicsValue(c, 'fps'));
          if (!at.stable) probes.push(`${label}: physics "${String(c.name)}" is past its own bound (k ${at.k} against ${at.bound}) and A23 did not say so`);
          return `${String(c.name)} k ${at.k.toFixed(4)} < ${at.bound.toFixed(4)} (k/bound ${(at.k / at.bound).toFixed(4)})`;
        });
        // The same build, its first constraint moved just past its own bound.
        const name = String(records[0].name);
        const past = strengthOnTheStabilityBound(records[0]) * (1 + 1e-9);
        const brokenText = editJson(skeletonText, (j) => {
          const c = (j as { constraints: Array<Record<string, unknown>> }).constraints.find((x) => x.type === 'physics' && x.name === name);
          if (c !== undefined) c.strength = past;
        });
        const broken: Artifacts = { skeletonText: brokenText, atlasText };
        const refused = validate(
          { ...broken, ...gateInput },
          {
            forge: (doc) => {
              const c = (doc.constraints as DocRecord[]).find((x) => x.kind === 'physics' && x.name === name);
              if (c !== undefined) c.strength = past;
            },
          },
        );
        const said = oneStabilityLine(refused, broken, (n) => `physics "${n}" has strength `);
        if (!said.held) probes.push(`${label}: "${name}" moved one part in 10⁹ past its bound was not refused once by name — ${said.read}`);
        seen.push(`${label}: A23 PASS over ${records.length} constraint(s) — ${rows.join(', ')}; "${name}" one part in 10⁹ past its bound refused once by name`);
      }
      if (seen.length < 2 && probes.length === 0) probes.push(`${seen.length} of the 2 subjects were read`);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
    say(
      'T116_A23_PASSES_GALLERY_LOOK_AND_THE_WIND_PROBE_UNDER_THE_STEP_STABILITY_BOUND_AND_REFUSES_EACH_MOVED_JUST_PAST_IT',
      probes.length === 0,
      probeDetail(probes.length === 0, probes, seen.join('; '), (count) => `${count} clause(s) of the stability control did not hold:`),
      'issue #1416: the clause has mutants on the overlay probe; this is its positive control on the physics rigs CO56 ' +
        'walks under wind, read per constraint, with the planted twin that shows the PASS was a reading and not a skip',
    );
  }
}
