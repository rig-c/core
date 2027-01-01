import {
  ANIMATION_ROSTER_ONLY,
  editJson,
  type Mutant,
  SETUP_FROM_THE_BREAK,
  boneTimelineFromTheBreak,
  OVERFLOW_TOKEN,
  leafOf,
  firstAnimationOf,
  plantOverflow,
  plantScaleChain,
  a10Names,
  a10Is,
  a10SaysOnAStaticRig,
} from './dependencies.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const finitePoseMutants: Mutant[] = [
  // ─── a world transform that is not finite at a finite position (issue #882) ─
  //
  // A10 read `worldX` and `worldY` alone, and each row below poses a bone whose
  // position stays finite while a term of its world matrix does not — so every
  // one was gated green on main, and `render` then refused the same file by the
  // bone. Each is planted in the EMITTED skeleton, after compile, because the
  // compiler now refuses a rig-spec number that is not finite by name (#881):
  // through the spec these would be the compiler's catch, and what is under
  // test is the gate on a file rigc did not write. The bone is found
  // structurally — a LEAF, the first bone with a parent that no bone hangs
  // from, because a child offset from a NaN matrix would take its own
  // position to NaN and the old loop would have caught the plant through it.
  {
    name: 'M94_a_leaf_bone_whose_setup_rotation_is_past_the_largest_double',
    origin:
      'rotation 1e309 in the setup pose: cos and sin of Infinity are NaN, so a, b, c and d are NaN while worldX and ' +
      'worldY stay the parent\'s finite numbers — the file loads, the old A10 passed it, render refused it (issue #882)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    twin: SETUP_FROM_THE_BREAK,
    mutate: (a) => ({ ...a, skeletonText: plantOverflow(a.skeletonText, (_j, leaf) => { leaf.rotation = OVERFLOW_TOKEN; }) }),
    holds: (report, broken) => a10Is(report, `the setup pose: bone "${leafOf(broken)}" has a NaN; a world transform is finite`),
  },
  {
    name: 'M95_a_rotate_key_past_the_largest_double_on_a_leaf_bone',
    origin:
      'the same NaN matrix posed by a `rotate` key rather than the setup pose, which is a separate surface: a frame is ' +
      'posed after `state.apply`, so it is the key the frame shows (issue #882)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    twin: boneTimelineFromTheBreak('rotate'),
    mutate: (a) => ({
      ...a,
      skeletonText: plantOverflow(a.skeletonText, (j, leaf) => {
        const animation = (j as any).animations[Object.keys((j as any).animations)[0]];
        animation.bones = animation.bones ?? {};
        animation.bones[leaf.name] = { ...(animation.bones[leaf.name] ?? {}), rotate: [{ time: 0, value: OVERFLOW_TOKEN }] };
      }),
    }),
    holds: (report, broken) => a10Names(report, `animation ${JSON.stringify(firstAnimationOf(broken))} frame 1 of `, `bone "${leafOf(broken)}" has a NaN`),
  },
  {
    // The smallest chain that does it is two bones: one bone's `a` is
    // cos · scaleX, which is finite for any finite scaleX, and a child's is the
    // product of the two. The factor is DERIVED — twice the square root of the
    // largest double, so the product is four times it — rather than a measured
    // literal; measured, 1e154 on both (the card's figure) leaves `a` at 1e308,
    // finite, and that is M96's case, not this one.
    name: 'M95b_a_scale_x_chain_whose_product_overflows_at_the_child',
    origin:
      'a parent and its leaf child each at a finite scaleX whose product passes the largest double: the child\'s a is ' +
      'Infinity and both positions stay finite, so the old A10 passed it (issue #882)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    twin: SETUP_FROM_THE_BREAK,
    mutate: (a) => ({ ...a, skeletonText: plantScaleChain(a.skeletonText, 2 * Math.sqrt(Number.MAX_VALUE)) }),
    holds: (report, broken) =>
      a10Is(report, `the setup pose: bone "${leafOf(broken, true)}" has a Infinity; a world transform is finite`),
  },
  {
    // ⭐ Why A10 reads vertices at all: this bone is finite in all six terms and
    // its region is not. The factor is nine tenths of the square root of the
    // largest double, so the child's a is 0.81 of it — finite — and any corner
    // offset past 1/0.81 ≈ 1.23 px from the bone takes a vertex past it.
    name: 'M96_a_scale_x_chain_finite_at_the_bone_whose_vertices_overflow',
    origin:
      'the chain one step short of M95b: every bone term is finite, every corner of the leaf\'s region is not, and a ' +
      'bone-only read would pass the file the renderer refuses by its vertex (issue #882)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    twin: SETUP_FROM_THE_BREAK,
    mutate: (a) => ({ ...a, skeletonText: plantScaleChain(a.skeletonText, 0.9 * Math.sqrt(Number.MAX_VALUE)) }),
    holds: (report) => a10Names(report, 'the setup pose: slot ', ' vertex ', 'Infinity; a posed vertex is finite'),
  },
  {
    // The positive control for M94–M96: large and finite is not refused.
    name: 'M96b_a_leaf_bone_at_rotation_359_999_and_scale_x_1e100_is_accepted',
    origin: 'every number here is finite and so is every posed term and vertex — A10 must not read big as broken (issue #882)',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: plantOverflow(a.skeletonText, (_j, leaf) => {
        leaf.rotation = 359.999;
        leaf.scaleX = 1e100;
      }),
    }),
    holds: (report) => ({
      held: report.passed.includes('A10_NO_NAN_AFTER_STEPPING'),
      read: report.passed.includes('A10_NO_NAN_AFTER_STEPPING') ? 'A10 ran and held' : 'A10 did not run and hold',
    }),
  },
  // ─── the same plants on a skeleton with nothing to step (issue #902) ────────
  //
  // A10 skipped a skeleton with no animation outright, so each row below was
  // gated green on main and `render` was the first thing to refuse it. The
  // fixture is made static the way a foreign file is: the emitted `animations`
  // key is taken out, after compile, beside the plant. The spec still declares
  // its animations, so A09 fails as well on these — which is A09 measuring
  // what it is for, and not what these rows are about.
  //
  // 🔒 M97's sentence is compared WHOLE and is M94's, because the setup pose is
  // one surface whether or not anything is stepped after it — the two may not
  // say different things about the same bone. The stats line is the other half
  // of the reading: it is where a PASS row, which carries no detail, says that
  // the stepping clause had nothing to step.
  {
    name: 'M97_a_static_rigs_leaf_bone_whose_setup_rotation_is_past_the_largest_double',
    origin:
      'M94 on a skeleton with no animation: A10 skipped such a skeleton whole, so the gate printed SKIP and green under ' +
      'both profiles while `render` refused the file by the bone (issue #902)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    mutate: (a) => ({
      ...a,
      skeletonText: plantOverflow(a.skeletonText, (j, leaf) => {
        delete j.animations;
        leaf.rotation = OVERFLOW_TOKEN;
      }),
    }),
    // A twin per code (issue #1025, cut 4c-5a): A09's, the animations gone; A10's, the setup value as the break states it.
    twin: { byCode: { A09_ANIMATION_DURATION_MATCHES_SPEC: ANIMATION_ROSTER_ONLY, A10_NO_NAN_AFTER_STEPPING: SETUP_FROM_THE_BREAK } },
    holds: (report, broken) =>
      a10SaysOnAStaticRig(report, `the setup pose: bone "${leafOf(broken)}" has a NaN; a world transform is finite`),
  },
  {
    // The two readings a stepped frame gets beyond the world-transform scan,
    // made on the setup pose when it is the only frame there is.
    name: 'M97b_a_static_rigs_leaf_bone_whose_setup_inherit_the_lookup_does_not_resolve',
    origin:
      'a setup `inherit` spelled "NOSCALE" loads as no mode, the bone\'s matrix stays 0 and finite, and on an animated ' +
      'rig A10 names it from the first stepped frame — on a static rig nothing did (issue #902)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    mutate: (a) => ({
      ...a,
      skeletonText: plantOverflow(a.skeletonText, (j, leaf) => {
        delete j.animations;
        leaf.inherit = 'NOSCALE';
      }),
    }),
    // A twin per code (issue #1025, cut 4c-5a): A09's, the animations gone; A10's, the setup value as the break states it.
    twin: { byCode: { A09_ANIMATION_DURATION_MATCHES_SPEC: ANIMATION_ROSTER_ONLY, A10_NO_NAN_AFTER_STEPPING: SETUP_FROM_THE_BREAK } },
    holds: (report, broken) =>
      a10SaysOnAStaticRig(
        report,
        `the setup pose: bone "${leafOf(broken)}" poses inheritance mode undefined — its setup spells inherit "NOSCALE", `,
        false,
      ),
  },
  {
    name: 'M97c_a_static_rigs_slot_whose_setup_colour_is_not_hex',
    origin:
      '`Color.setFromString` stores whatever `parseInt` returns, so a colour of "zzzzzzzz" loads as NaN; on an animated ' +
      'rig A10 names the slot from the first stepped frame — on a static rig nothing did (issue #902)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        delete j.animations;
        (j.slots as Array<Record<string, unknown>>)[0].color = 'zzzzzzzz';
      }),
    }),
    // A twin per code (issue #1025, cut 4c-5a): A09's, the animations gone; A10's, the setup value as the break states it.
    twin: { byCode: { A09_ANIMATION_DURATION_MATCHES_SPEC: ANIMATION_ROSTER_ONLY, A10_NO_NAN_AFTER_STEPPING: SETUP_FROM_THE_BREAK } },
    holds: (report, broken) =>
      a10SaysOnAStaticRig(
        report,
        `the setup pose: slot "${(JSON.parse(broken.skeletonText) as { slots: Array<{ name: string }> }).slots[0].name}" colour is non-finite`,
      ),
  },
];
/* eslint-enable @typescript-eslint/no-explicit-any */
