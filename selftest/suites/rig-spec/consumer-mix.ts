import { type ProbeDirs } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { reportCase, probeDetail } from '../../support/report.ts';
import { PHYSICS_TIMELINE_RIG } from '../../support/rig-fixture-variants.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { compile, CompileError } from '../../../src/compile.ts';
import { type CompileResult } from '../../../src/types.ts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function checkConsumerMix(): number {
  let bad = 0;
  // --- invariants.consumerDrivenMix, read and refused by name (issue #784) --
  //
  // The second field in `invariants` that turns a check off, so its shape is
  // held to `deformMayFold`'s standard: every way an entry can exempt nothing
  // while reading like it worked is a refusal naming the entry.
  {
    const DRIVEN_BONES = [
      { name: 'root' },
      { name: 'block', parent: 'root', x: 0, y: 0, length: 12 },
      { name: 'upper', parent: 'root', x: 0, y: 0, length: 20 },
      { name: 'goal', parent: 'root', x: 10, y: 30 },
    ];
    const reach = { name: 'reach', type: 'ik', bones: ['upper'], target: 'goal', mix: 0 };
    const aim = { name: 'reach', type: 'transform', bones: ['block'], source: 'goal', properties: { rotate: { to: { rotate: {} } } }, mixRotate: 0 };
    const drivenRig = (constraints: unknown[], entries: unknown): ProbeDirs =>
      writeProbeRig({ bones: DRIVEN_BONES, constraints, invariants: { consumerDrivenMix: entries } });
    const compiledWith = (dirs: ProbeDirs): { rig: CompileResult['rig'] | null; message: string | null } => {
      const motionPath = join(dirs.dir, 'probe.motion.json');
      writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
      try {
        return { rig: compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir }).rig, message: null };
      } catch (err) {
        return { rig: null, message: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}` };
      }
    };

    const both = compiledWith(
      drivenRig([reach, aim], [
        { constraint: 'reach', type: 'ik', why: 'turned on from code' },
        { constraint: 'reach', type: 'transform', why: 'turned on from code' },
      ]),
    );
    const carried = both.rig?.consumerDrivenMix ?? [];
    const parsed =
      carried.length === 2 &&
      carried[0].type === 'ik' &&
      carried[1].type === 'transform' &&
      carried.every((entry) => entry.constraint === 'reach' && entry.why === 'turned on from code');
    bad += reportCase(
      'RF77_A_CONSUMER_DRIVEN_DECLARATION_PARSES_AND_REACHES_THE_GATE_ONE_ENTRY_PER_KIND',
      parsed,
      both.message ?? `an ik and a transform both called "reach", each declared: the rig info carries ${JSON.stringify(carried)}`,
      'the entry names the constraint AND its type because a constraint resolves by name and type (#692) — an ik and ' +
        'a transform may share a name, and a declaration keyed by name alone would exempt both or guess which',
    );

    const refusals: Array<{ what: string; message: string | null; wants: string[] }> = [
      {
        what: 'a name no constraint has',
        message: compiledWith(drivenRig([reach], [{ constraint: 'raech', type: 'ik', why: 'x' }])).message,
        wants: ['invariants.consumerDrivenMix names ik constraint "raech"', 'does not declare', 'exempts nothing'],
      },
      {
        what: 'a name declared under the other kind',
        message: compiledWith(drivenRig([reach], [{ constraint: 'reach', type: 'transform', why: 'x' }])).message,
        wants: ['names transform constraint "reach"', '"reach" is declared as an ik constraint', 'by name AND type'],
      },
      {
        what: 'the same entry twice',
        message: compiledWith(
          drivenRig([reach], [{ constraint: 'reach', type: 'ik', why: 'x' }, { constraint: 'reach', type: 'ik', why: 'x' }]),
        ).message,
        wants: ['names ik constraint "reach" twice'],
      },
      {
        what: 'a blank why',
        message: compiledWith(drivenRig([reach], [{ constraint: 'reach', type: 'ik', why: '  ' }])).message,
        wants: ['entry for ik constraint "reach" needs a "why"', 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT'],
      },
      {
        what: 'a key nothing reads',
        message: compiledWith(drivenRig([reach], [{ constraint: 'reach', type: 'ik', why: 'x', mix: 1 }])).message,
        wants: ['invariants.consumerDrivenMix[0]', '"mix"'],
      },
    ];
    const missed = refusals.filter(({ message, wants }) => message === null || !wants.every((w) => message.includes(w)));
    bad += reportCase(
      'RF78_A_CONSUMER_DRIVEN_ENTRY_THAT_RESOLVES_TO_NOTHING_IS_REFUSED_BY_NAME',
      missed.length === 0,
      probeDetail(
        missed.length === 0,
        missed.map(({ what, message, wants }) => `${what} does not say ${JSON.stringify(wants)}: ${message ?? 'it compiled'}`),
        refusals.map(({ what, message }) => `${what}: ${message}`).join('\n          '),
        (count) => `${count} entry shape(s) not refused as themselves:`,
      ),
      'a typo in a constraint name would exempt nothing and gate everything, which reads exactly like the exemption ' +
        'working; and an exemption with no reason is unreviewable the next time somebody reads the rig',
    );

    // Per kind, and the argument is the same for all three: each has its own
    // muted-at-rest rule (A23 physics, A36 path, A37 slider), none of them reads
    // this declaration, so an entry naming one would switch nothing off. The
    // physics rig is the tree's own, so the constraint exists and the refusal is
    // about the kind rather than a missing name.
    const kinds = ['physics', 'path', 'slider'].map((type) => ({
      type,
      message: compiledWith(
        writeProbeRig({ ...PHYSICS_TIMELINE_RIG, invariants: { consumerDrivenMix: [{ constraint: 'jiggle', type, why: 'x' }] } }),
      ).message,
    }));
    const kindMissed = kinds.filter(
      ({ type, message }) =>
        message === null ||
        !message.includes(`has type "${type}"`) ||
        !message.includes('only "ik" and "transform" read this declaration') ||
        !message.includes('exempt nothing'),
    );
    const physicsNamed = kinds[0].message?.includes('the rig declares "jiggle" as a physics constraint') === true;
    bad += reportCase(
      'RF79_A_CONSUMER_DRIVEN_ENTRY_ON_A_PHYSICS_PATH_OR_SLIDER_CONSTRAINT_IS_REFUSED_AS_EXEMPTING_NOTHING',
      kindMissed.length === 0 && physicsNamed,
      probeDetail(
        kindMissed.length === 0 && physicsNamed,
        [
          ...kindMissed.map(({ type, message }) => `type "${type}": ${message ?? 'it compiled'}`),
          ...(physicsNamed ? [] : ['the physics refusal does not say what the rig declares "jiggle" as']),
        ],
        kinds.map(({ type, message }) => `${type}: ${message}`).join('\n          '),
        (count) => `${count} kind(s) not refused:`,
      ),
      'each of the three has a mix and its own muted-at-rest rule, so "has no mix" is not the argument — the argument ' +
        'is that A23, A36 and A37 read no declaration, and an entry the gate never reads is a key nothing reads (#545)',
    );
  }

  return bad;
}
