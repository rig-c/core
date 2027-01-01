import {
  type DocRecord,
  editJson,
  type Mutant,
  ikProbeChain,
  ikShapeBreak,
  oneA47Line,
} from './dependencies.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const inverseKinematicsMutants: Mutant[] = [
  // ─── an ik constraint muted at rest that nothing switches on (issue #765) ──
  //
  // The overlay fixture declares no ik constraint, so one is forged onto it:
  // the first bone hanging off the root reaches for the root, at `mix` 0, and
  // no animation keys it. It loads clean and `IkConstraint.update` returns on
  // its first line every frame.
  {
    name: 'M75_an_ik_constraint_forged_at_mix_0_that_no_animation_keys',
    origin:
      'the constraint parses, sits in the update cache and moves nothing — and before issue #765 no assertion asked the ' +
      'muted-at-rest question of an ik constraint at all',
    expect: 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT',
    twin: {
      forge: (doc) => {
        const bones = doc.bones as Array<{ name: string; parent?: string }>;
        const bone = bones.find((b) => b.parent === bones[0].name);
        if (bone === undefined) throw new Error('the document hangs no bone off its root');
        (doc.constraints as DocRecord[]).push({ kind: 'ik', name: 'forged_reach', declaredIn: 'rig', bones: [bone.name], target: bones[0].name, mix: 0 });
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const bones = (j as any).bones;
        const bone = bones.find((b: any) => b.parent === bones[0].name);
        if (bone === undefined) throw new Error('the fixture hangs no bone off its root for the mutant to constrain');
        (j as any).constraints = [
          ...((j as any).constraints ?? []),
          { type: 'ik', name: 'forged_reach', bones: [bone.name], target: bones[0].name, mix: 0 },
        ];
      }),
    }),
  },
  // ─── an ik whose `bones` the solver cannot apply as drawn (issue #1205) ────
  //
  // Three breaks on one chain of the fixture, `[a, b, c]` (`ikProbeChain`), each
  // live at mix 1 so the mute clause stays silent and the shape clause is the
  // only A47 line: the three bones, which the runtime's update applies none of;
  // the pair `a, c`, whose solve leaves `b` out; and the pair `c, b`, whose
  // first bone is not above the second at all. The model side's reader refuses
  // each forged document by the constraint's name.
  {
    name: 'M99_an_ik_over_three_bones_moves_nothing',
    origin:
      'issue #1205: the runtime\'s ik update has a case for one bone and one for two, so a constraint over three is in the ' +
      'update cache and applies nothing — measured, every bone where the rig with no constraint has it, and green on both profiles',
    expect: 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT',
    ...ikShapeBreak([{ name: 'forged_shape', pick: (chain) => [...chain] }]),
    holds: (report, broken) => {
      const chain = ikProbeChain((JSON.parse(broken.skeletonText) as { bones: Array<{ name: string; parent?: string }> }).bones);
      return oneA47Line(report, `ik constraint "forged_shape" names 3 bones ("${chain.join('", "')}"); the solver applies one or two`, 'moves nothing');
    },
  },
  {
    name: 'M99b_an_ik_pair_with_a_bone_between_solves_another_triangle',
    origin:
      'issue #1205: the two-bone solve places the second bone through the first\'s matrix from its own local offset, so a bone ' +
      'standing between them is left out — measured 18.95–22.25 off the target in every frame, green on both profiles',
    expect: 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT',
    ...ikShapeBreak([{ name: 'forged_shape', pick: ([a, , c]) => [a, c] }]),
    holds: (report, broken) => {
      const [a, b, c] = ikProbeChain((JSON.parse(broken.skeletonText) as { bones: Array<{ name: string; parent?: string }> }).bones);
      return oneA47Line(report, `ik constraint "forged_shape": "${c}" is not a child of "${a}" ("${b}" stands between)`, 'so the two-bone solve is not of the chain drawn');
    },
  },
  {
    name: 'M99c_an_ik_pair_whose_first_bone_is_not_above_the_second_is_named_with_its_parent',
    origin: 'issue #1205: the same solve, over a pair whose first bone is the second\'s descendant rather than its ancestor',
    expect: 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT',
    ...ikShapeBreak([{ name: 'forged_shape', pick: ([, b, c]) => [c, b] }]),
    holds: (report, broken) => {
      const [a, b, c] = ikProbeChain((JSON.parse(broken.skeletonText) as { bones: Array<{ name: string; parent?: string }> }).bones);
      return oneA47Line(report, `ik constraint "forged_shape": "${b}" is not a child of "${c}" ("${c}" is not above it; its parent is "${a}")`, 'so the two-bone solve is not of the chain drawn');
    },
  },
  {
    name: 'M99d_an_ik_over_one_bone_and_one_over_a_parent_and_its_child_are_accepted',
    origin:
      'issue #1205\'s positive control: the two shapes the solver applies as drawn, on the same chain the three breaks above use, ' +
      'live at mix 1 — a shape rule that refused them would refuse every ik in every corpus measured',
    expect: null,
    // The break only: it fails no moved assertion, so a twin would be one nothing runs (`VF03`).
    mutate: ikShapeBreak([
      { name: 'forged_one', pick: ([a]) => [a] },
      { name: 'forged_pair', pick: ([, b, c]) => [b, c] },
    ]).mutate,
    holds: (report) => {
      const passed = report.passed.includes('A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT');
      return { held: passed, read: `A47 ${passed ? 'PASS' : 'did not pass'} over "forged_one" and "forged_pair"` };
    },
  },
];
/* eslint-enable @typescript-eslint/no-explicit-any */
