import {
  physicsStepStability,
  PHYSICS_DEFAULTS,
  type DocRecord,
  docAnimationConstraints,
  editJson,
  physicsValue,
  strengthOnTheStabilityBound,
  oneStabilityLine,
  type Mutant,
  docConstraint,
  a23LinesSay,
  dampingAt1Says,
  DAMPING_JUST_BELOW_1,
  FPS_WHERE_THE_DECAY_ROUNDS_TO_1,
} from './dependencies.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const physicsTimelineAndStabilityMutants: Mutant[] = [
  // ─── a physics TIMELINE key the runtime cannot use (issue #610) ──────────
  //
  // A23's second arm. `iris_settle` drives `iris_aperture`, which is the mesh
  // control bone, so this is the shape the assertion was written for: the
  // constraint's setup pose is correct and an animation keys it into a state the
  // integrator cannot use. The pair is two-sided on purpose — widening A23 to
  // read timeline keys moves the risk from "it never fires" to "it fires on
  // correct data", and the editor's own corpus keys the accepted value.
  {
    name: 'M47_physics_timeline_keys_zero_mass',
    origin:
      'the pose holds 1/mass, so a keyed 0 is an infinite massInverse and every velocity goes NaN. Before this ' +
      'arm the only thing that said anything was A10, from the BONE, naming no animation, constraint or key (issue #610)',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const name = docConstraint(doc, 'physics').name;
        docAnimationConstraints(doc, 'shut_once').physics = [{ name, timelines: [{ name: 'mass', keys: [{ time: 0, value: 0 }] }] }];
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { mass: [{ time: 0, value: 0 }] } };
      }),
    }),
  },
  {
    name: 'M48_physics_timeline_mutes_the_constraint_and_is_accepted',
    origin:
      'the runtime opens `update` with `if (mix === 0) return;` and the editor\'s `sack-pro` export keys mix to 0 on ' +
      '24 of its 36 mix keys — carrying the setup pose\'s `mix > 0` onto keys would refuse correct data 24 times (issue #610)',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { mix: [{ time: 0, value: 0 }] } };
      }),
    }),
  },
  // ─── the step itself has to settle (issue #1416, part B) ──────────────────
  //
  // Every value below is inside its own `PHYSICS_POSE_RULES` row, which is why
  // each of these built green before: the fault is the joint condition
  // `strength·massInverse·step² < 2·(1 + damping^(60·step))`. [measured] on the
  // issue's grid, a rig past it runs past 10⁶ units under a unit gust — most of
  // them with no gust at all — identically on spine-core.
  {
    name: 'M100_physics_at_5_fps_runs_away_on_the_runtimes_own_defaults',
    origin:
      'strength 100, mass 1 and damping 0.85 are the parser\'s defaults and each is inside its own bound; at fps 5 the ' +
      'step is 0.2 s and k is 4 against a bound of 2.28, so one push grows without bound — and A23 and A10 passed it (#1416)',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const c = docConstraint(doc, 'physics');
        Object.assign(c, { fps: 5, strength: PHYSICS_DEFAULTS.strength, mass: PHYSICS_DEFAULTS.mass, damping: PHYSICS_DEFAULTS.damping });
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        c.fps = 5;
        delete c.strength;
        delete c.mass;
        delete c.damping;
      }),
    }),
    holds: (report, broken) => oneStabilityLine(report, broken, (name) => `physics "${name}" has strength `),
  },
  {
    name: 'M101_physics_light_mass_and_stiff_spring_run_away_at_60_fps',
    origin:
      'the light-mass route needs no low fps: mass 0.01 is massInverse 100, and strength 400 makes k 11.1 against 3.70 ' +
      'at 60 fps — 4.9e231 units in 6 s under a gust of [0, 1], every gate green (#1416)',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void Object.assign(docConstraint(doc, 'physics'), { mass: 0.01, strength: 400 }) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        Object.assign((j as any).constraints.find((x: any) => x.type === 'physics'), { mass: 0.01, strength: 400 });
      }),
    }),
    holds: (report, broken) => oneStabilityLine(report, broken, (name) => `physics "${name}" has strength `),
  },
  {
    name: 'M102_physics_strength_just_past_the_stability_bound',
    origin:
      'the near miss from above: the fixture\'s own fps, mass and damping, and the strength that puts k on the bound ' +
      'nudged up by one part in 10⁹ — a margin tuned into the clause would let this through',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const c = docConstraint(doc, 'physics');
        c.strength = strengthOnTheStabilityBound(c) * (1 + 1e-9);
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        c.strength = strengthOnTheStabilityBound(c) * (1 + 1e-9);
      }),
    }),
    holds: (report, broken) => oneStabilityLine(report, broken, (name) => `physics "${name}" has strength `),
  },
  {
    name: 'M102b_physics_strength_just_inside_the_stability_bound_is_accepted',
    origin:
      'the near miss from below, the same edge nudged down by one part in 10⁹: a stable step, if barely, and a clause ' +
      'that refused it would be refusing a number that settles',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        c.strength = strengthOnTheStabilityBound(c) * (1 - 1e-9);
      }),
    }),
  },
  {
    // ⚠️ It stood at damping 1 and k exactly 4 until issue #1422, when the damping
    // row stopped admitting 1 and that rig became the row's to refuse rather than
    // this clause's. d = 0 is the other end the row admits, and puts the edge at
    // k = 2, where the step map is [[−1, 1], [0, 0]].
    name: 'M102c_physics_exactly_on_the_bound_at_damping_0_is_refused',
    origin:
      'the bound is strict: at damping 0 and k exactly 2 the step map has trace −1 and determinant 0, so its eigenvalues ' +
      'are −1 and 0 and the offset flips sign every step without settling. fps 4 makes the step 0.25 and every product ' +
      'exact, so k is 2 to the bit',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const c = docConstraint(doc, 'physics');
        Object.assign(c, { fps: 4, damping: 0, mass: 1 });
        c.strength = strengthOnTheStabilityBound(c);
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        Object.assign(c, { fps: 4, damping: 0, mass: 1 });
        c.strength = strengthOnTheStabilityBound(c);
      }),
    }),
    holds: (report, broken) => {
      const said = oneStabilityLine(report, broken, (name) => `physics "${name}" has strength `);
      const c = (JSON.parse(broken.skeletonText) as { constraints: Array<Record<string, unknown>> }).constraints.find((x) => x.type === 'physics');
      const at =
        c === undefined
          ? undefined
          : physicsStepStability(physicsValue(c, 'strength'), 1 / physicsValue(c, 'mass'), physicsValue(c, 'damping'), 1 / physicsValue(c, 'fps'));
      const onIt = at !== undefined && at.k === at.bound;
      return { held: said.held && onIt, read: `${said.read}; k ${onIt ? 'equals' : 'does NOT equal'} the bound` };
    },
  },
  {
    name: 'M103_physics_strength_key_past_the_stability_bound',
    origin:
      'the setup pose settles and an animation keys strength past the bound: each key is inside the strength row ' +
      '(>= 0), so only the joint reading of the key against the setup mass, damping and fps can name it (#1416)',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const c = docConstraint(doc, 'physics');
        docAnimationConstraints(doc, 'shut_once').physics = [
          { name: c.name, timelines: [{ name: 'strength', keys: [{ time: 0.25, value: strengthOnTheStabilityBound(c) * (1 + 1e-6) }] }] },
        ];
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        (j as any).animations.shut_once.physics = { [c.name]: { strength: [{ time: 0.25, value: strengthOnTheStabilityBound(c) * (1 + 1e-6) }] } };
      }),
    }),
    holds: (report, broken) => {
      const c = (JSON.parse(broken.skeletonText) as { constraints: Array<Record<string, unknown>> }).constraints.find((x) => x.type === 'physics');
      if (c === undefined) return { held: false, read: 'the broken skeleton declares no physics constraint' };
      return oneStabilityLine(report, broken, (name) => `animation "shut_once" can pose physics "${name}" at strength `, {
        strength: strengthOnTheStabilityBound(c) * (1 + 1e-6),
        time: '0.250000',
      });
    },
  },
  {
    name: 'M103b_physics_strength_key_just_inside_the_stability_bound_is_accepted',
    origin:
      'the keyed near miss from below — one part in 10⁶, wider than the edge mutants\' because a key is stored as a ' +
      'float32 — so the keyed arm is shown to read the bound and not "any key above setup"',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        (j as any).animations.shut_once.physics = { [c.name]: { strength: [{ time: 0.25, value: strengthOnTheStabilityBound(c) * (1 - 1e-6) }] } };
      }),
    }),
  },
  // ─── damping 1, and strength held at 0 for a whole animation (issue #1422) ───
  //
  // Both were accepted before: 1 sat inside the damping row from #794, and a
  // strength key of 0 is accepted from #727 because a later key pulls the offset
  // back. [measured on the issue] two identical damping-1 links on one chain grow
  // linearly without limit, and an animation that keys strength 0 and nothing
  // else grows the offset linearly for as long as it plays.
  {
    name: 'M104_physics_damping_1_at_rest_is_refused',
    origin:
      'at 1 the decay damping^(60·step) is 1 at every rate, so the step\'s eigenvalues lie on the unit circle and nothing ' +
      'a push puts in ever dies out — inside the row from #794 until #1422',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void (docConstraint(doc, 'physics').damping = 1) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.find((x: any) => x.type === 'physics').damping = 1;
      }),
    }),
    holds: (report) => a23LinesSay(report, ['physics "iris_settle" has damping 1; must be inside [0, 1)'], [dampingAt1Says()]),
  },
  {
    name: 'M104b_physics_damping_key_of_1_is_refused',
    origin: 'the same value keyed: a span at damping 1 never decays either, and the key arm reads the same row',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const name = docConstraint(doc, 'physics').name;
        docAnimationConstraints(doc, 'shut_once').physics = [{ name, timelines: [{ name: 'damping', keys: [{ time: 0, value: 1 }] }] }];
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { damping: [{ time: 0, value: 1 }] } };
      }),
    }),
    holds: (report) =>
      a23LinesSay(report, ['animation "shut_once" physics "iris_settle" damping key at t=0.000000s is 1; must be inside [0, 1)'], [dampingAt1Says()]),
  },
  {
    name: 'M104c_physics_coupled_pair_at_damping_1_is_refused_once_per_link',
    origin:
      'the measured victim of #1422: two links on one chain, both at damping 1 and stepping alike, the parent\'s ' +
      'undamped swing driving the child at its own frequency — the offset grew 6.03e3 at 60 s to 6.09e4 at 600 s. ' +
      'Each link states the value, so each is named once, by its own name',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const child = docConstraint(doc, 'physics');
        child.damping = 1;
        (doc.constraints as DocRecord[]).unshift({ ...child, name: 'iris_swing', bone: 'iris', damping: 1 });
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const child = (j as any).constraints.find((x: any) => x.type === 'physics');
        child.damping = 1;
        (j as any).constraints.unshift({ ...child, name: 'iris_swing', bone: 'iris', damping: 1 });
      }),
    }),
    holds: (report) =>
      a23LinesSay(
        report,
        ['physics "iris_swing" has damping 1; must be inside [0, 1)', 'physics "iris_settle" has damping 1; must be inside [0, 1)'],
        [dampingAt1Says()],
      ),
  },
  {
    name: 'M104d_physics_damping_just_below_1_is_accepted',
    origin:
      'the near miss under the new end: 0.999999 decays, if slowly — its eigenvalues are inside the circle — and a ' +
      'clause that refused it would be refusing a number that settles',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.find((x: any) => x.type === 'physics').damping = 0.999999;
      }),
    }),
  },
  {
    name: 'M104e_physics_damping_below_1_whose_decay_rounds_to_1_is_refused',
    origin:
      'the row reads the value and the step reads the decay: the largest double below 1 passes the row, and at a high ' +
      'enough rate the runtime\'s own damping ** (60 * step) is exactly 1 — the fault 1 is refused for, reached by rounding',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void Object.assign(docConstraint(doc, 'physics'), { damping: DAMPING_JUST_BELOW_1, fps: FPS_WHERE_THE_DECAY_ROUNDS_TO_1 }) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        Object.assign((j as any).constraints.find((x: any) => x.type === 'physics'), { damping: DAMPING_JUST_BELOW_1, fps: FPS_WHERE_THE_DECAY_ROUNDS_TO_1 });
      }),
    }),
    holds: (report) =>
      a23LinesSay(
        report,
        [`physics "iris_settle" has damping ${DAMPING_JUST_BELOW_1} at fps ${FPS_WHERE_THE_DECAY_ROUNDS_TO_1} — damping^(60·step) = 1 as the runtime forms it`],
        ['reached here by rounding'],
      ),
  },
  {
    name: 'M104f_physics_the_same_damping_one_fps_lower_is_accepted',
    origin: 'the rounding mutant\'s control: the same damping one rate lower, where the decay is still below 1',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        Object.assign((j as any).constraints.find((x: any) => x.type === 'physics'), { damping: DAMPING_JUST_BELOW_1, fps: FPS_WHERE_THE_DECAY_ROUNDS_TO_1 - 1 });
      }),
    }),
  },
  {
    name: 'M105_physics_strength_held_at_0_for_the_whole_animation',
    origin:
      'every key 0 from t=0 and nothing after to pull the offset back: [measured on #1422] the offset grew exactly ' +
      'linearly for the 600 s walk, and A10\'s walk of the animation\'s own length saw a finite number',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const name = docConstraint(doc, 'physics').name;
        docAnimationConstraints(doc, 'shut_once').physics = [
          { name, timelines: [{ name: 'strength', keys: [{ time: 0, value: 0 }, { time: 0.4, value: 0 }] }] },
        ];
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { strength: [{ time: 0, value: 0 }, { time: 0.4, value: 0 }] } };
      }),
    }),
    holds: (report) =>
      a23LinesSay(report, ['animation "shut_once" poses physics "iris_settle" strength 0 at every time it plays'], ['nothing pulls it back', 'this animation has none']),
  },
  {
    name: 'M105b_physics_strength_key_of_0_with_a_later_key_above_0_is_accepted',
    origin: '#727\'s release, kept: a span at 0 and a later key that pulls the offset back',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { strength: [{ time: 0, value: 0 }, { time: 0.3, value: 100 }] } };
      }),
    }),
  },
  {
    name: 'M105c_physics_strength_keys_of_0_after_t_0_are_accepted',
    origin: 'before its first key a timeline poses the setup strength, which pulls the offset back on every play',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { strength: [{ time: 0.1, value: 0 }, { time: 0.4, value: 0 }] } };
      }),
    }),
  },
  {
    name: 'M105d_physics_strength_keys_of_0_joined_by_a_lifting_curve_are_accepted',
    origin: 'two keys of 0 whose Bézier rises above 0 between them pose a strength above 0 there, so the clause reads samples, not keys',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = {
          [name]: { strength: [{ time: 0, value: 0, curve: [0.1, 50, 0.3, 50] }, { time: 0.4, value: 0 }] },
        };
      }),
    }),
  },
];
/* eslint-enable @typescript-eslint/no-explicit-any */
