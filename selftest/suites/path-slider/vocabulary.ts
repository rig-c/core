import { writeProbeRig } from '../../support/probe-rig.ts';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { compile } from '../../../src/compile.ts';
import { posableFromText } from '../../../src/render.ts';
import {
  Skeleton, PathConstraint, Slider, type SkeletonData, PhysicsConstraint, PhysicsConstraintPose,
  Inherit, Property,
} from '@esotericsoftware/spine-core';
import { probeDetail } from '../../support/report.ts';
import { validate, threadedModel } from '../../support/supplier-journal.ts';
import { PROBE_DEFAULT_SKIN } from './slider-pair.ts';
import type { createContext } from './context.ts';
import type { runGrid } from './grid.ts';
import type { runDials } from './dials.ts';
import type { runTargets, SharedTargetKind } from './shared-targets.ts';
import type { runWorld } from './world-and-driven-dials.ts';

export function runVocabulary(
  { say }: ReturnType<typeof createContext>,
  { GRID_DURATION }: ReturnType<typeof runGrid>,
  { dialConstraint, skeletonPosedAt }: ReturnType<typeof runDials>,
  {
    kindFloatFloor, SLIDER_KIND_DIALS, steppedKeys, steppedValueAt, SLIDER_IGNORES_ADD,
    SLIDER_RGBA2_SETUP, SLIDER_RGBA2_TO, SLIDER_SUPPORTS_ADD, SLIDER_KIND_BONES, kindGridRows,
    kindShares, maxApart,
  }: ReturnType<typeof runTargets>,
  { RESIDUAL_BONES, VANE_PLACE, DRIVEN_RULE }: ReturnType<typeof runWorld>,
) {
  // =========================================================================
  // 6. every spelling of the vocabulary, posed (#652 item 4)
  // =========================================================================
  //
  // ⭐ #644 posed nine of the motion vocabulary's spellings under two sliders
  // and #652 asks for the other 21 "as a table rather than an estimate". A
  // table of what each timeline's `Timeline.additive` says would be a reading of
  // the runtime's source; this poses all thirty instead and reads the rule off
  // the skeleton, so the column beside the flag is a measurement and the two can
  // be compared.
  //
  // 🚨 They do not agree, and the disagreement is the finding. `A40` decided by
  // `Timeline.additive`, and a class whose `apply` passes `add` through while
  // that flag is false composes anyway — so the rig was refused with a sentence
  // about the runtime that the runtime does not do (repaired by #655, which
  // poses the `apply` instead; `PS145` holds that probe to this census's own
  // answers, and the verdict column below is what moved). ⭐ The first draft of this
  // comment named ONE such class; the run named two, which is the whole reason
  // the column is measured rather than transcribed. The count is PRINTED and
  // not gated, so a repaired `A40` cannot turn this control red; `PS140` holds
  // the arithmetic for one of them.
  //
  // 🔒 What IS gated, and is safe either way: every spelling whose timeline
  // declares itself additive poses as the sum, no observable spelling poses as
  // something that is neither closed form, the two keyed values differ on every
  // one of them so the two forms are distinguishable, and with the later slider
  // left at the format default every observable spelling collapses to that
  // slider alone.
  type VaneField = 'rotation' | 'x' | 'y' | 'scaleX' | 'scaleY' | 'shearX' | 'shearY';
  interface SpellingCase extends SharedTargetKind {
    /** The spelling as a motion spec writes it. */
    spelling: string;
    /** False when a slider-applied timeline leaves nothing a pose can read back. */
    observable: boolean;
    /** Animations beside the two the dials apply. */
    extra?: Record<string, unknown>;
    /** Every number this fixture writes into a key, where the ends of the ramp are not the values `alone` reports. */
    keyed?: number[];
  }
  /**
   * 🚨 The floor for a census row is NOT the float64 one, and the reason is
   * structural rather than about any one spelling: `Timeline.frames` is a
   * **Float32Array** (`Utils.newFloatArray`), so every number a motion spec
   * keys is stored at float32 precision and read back from there. `0.85` comes
   * back 2.4e-8 away from itself, which is six orders above float64 noise and
   * has nothing to do with the composition. `Math.fround` IS that rounding, so
   * the cost is derived from each fixture's own keyed values — two frames per
   * dial, each able to carry one rounding.
   */
  const keyedNumbers = (kind: SpellingCase): number[] => kind.keyed ?? [...kind.setup, ...kind.alone(0, 1), ...kind.alone(1, 1)];
  const spellingFloor = (kind: SpellingCase): number =>
    kindFloatFloor(kind) +
    2 * SLIDER_KIND_DIALS.length * Math.max(0, ...keyedNumbers(kind).map((one) => Math.abs(Math.fround(one) - one)));
  const vaneRead = (fields: VaneField[]) => (skeleton: Skeleton): number[] => {
    const pose = skeleton.bones.find((bone) => bone.data.name === 'vane')!.appliedPose;
    return fields.map((field) => pose[field]);
  };
  /**
   * One bone spelling.
   *
   * `identity` is the value a key states for "no change" — 0 for the relative
   * families and 1 for the scales — and it is what makes ONE `alone` cover both:
   * a bone timeline's keyed value is an offset from the setup either way, so the
   * closed form is `setup + share x (keyed - identity)` for all ten.
   */
  const boneCase = (spelling: string, property: string, identity: number[], setup: number[], to: number[][], fields: VaneField[]): SpellingCase => ({
    spelling,
    observable: true,
    kind: `bone "vane" ${property}`,
    rig: { bones: RESIDUAL_BONES },
    after: [],
    animation: (which) => ({
      duration: GRID_DURATION,
      loop: false,
      tracks: [{ bone: 'vane', property, keys: [{ t: 0, v: identity }, { t: GRID_DURATION, v: to[which] }] }],
    }),
    setup,
    alone: (which, share) => setup.map((base, i) => base + share * (to[which][i] - identity[i])),
    describe: (values) => `${property} [${values.map((one) => one.toFixed(6)).join(', ')}]`,
    read: vaneRead(fields),
    keyed: [...identity, ...to[0], ...to[1]],
  });
  /** One constraint spelling whose key states an absolute value: the closed form is `setup + share x (keyed - setup)`, and an ADDITIVE one needs a setup of 0 for the two readings to be the same arithmetic. */
  const constraintCase = (
    spelling: string,
    kindName: string,
    property: string,
    target: 'physics' | 'path' | 'slider',
    name: string,
    setup: number[],
    to: number[][],
    read: (skeleton: Skeleton) => number[],
    extra: Partial<SpellingCase> = {},
  ): SpellingCase => ({
    spelling,
    observable: true,
    kind: kindName,
    rig: { bones: RESIDUAL_BONES },
    after: [],
    animation: (which) => ({
      duration: GRID_DURATION,
      loop: false,
      tracks: [{ [target]: name, property, keys: [{ t: 0, v: setup }, { t: GRID_DURATION, v: to[which] }] }],
    }),
    setup,
    alone: (which, share) => setup.map((base, i) => base + share * (to[which][i] - base)),
    describe: (values) => `${property} [${values.map((one) => one.toFixed(6)).join(', ')}]`,
    read,
    keyed: [...setup, ...to[0], ...to[1]],
    ...extra,
  });
  const JIGGLE = { name: 'jiggle', type: 'physics', bone: 'tip', x: 1, y: 1, inertia: 0.5, strength: 100, damping: 0.85, mass: 1, wind: 0, gravity: 0, mix: 1 };
  const physicsCase = (spelling: string, property: string, setup: number[], to: number[][], read: (pose: PhysicsConstraintPose) => number[]): SpellingCase => ({
    ...constraintCase(spelling, `constraint "jiggle" physics ${property}`, property, 'physics', 'jiggle', setup, to, (skeleton) =>
      read(skeleton.findConstraint('jiggle', PhysicsConstraint)!.appliedPose),
    ),
    after: [JIGGLE],
  });
  const PATH_SPINE = { type: 'path', vertexCount: 9, vertices: [-30, 0, 0, 0, 30, 0, 60, 0, 90, 0, 120, 0, 150, 0, 180, 0, 210, 0] };
  const RIDE = {
    name: 'ride', type: 'path', bones: ['rider'], slot: 'track',
    positionMode: 'percent', spacingMode: 'percent', rotateMode: 'tangent',
    position: 0, spacing: 0, mixRotate: 0, mixX: 0, mixY: 0,
  };
  const pathPoseOf = (skeleton: Skeleton): PathConstraint['appliedPose'] => skeleton.findConstraint('ride', PathConstraint)!.appliedPose;
  const pathCase = (spelling: string, property: string, setup: number[], to: number[][], read: (pose: ReturnType<typeof pathPoseOf>) => number[]): SpellingCase => ({
    ...constraintCase(spelling, `constraint "ride" path ${property}`, property, 'path', 'ride', setup, to, (skeleton) => read(pathPoseOf(skeleton))),
    rig: {
      bones: RESIDUAL_BONES,
      slots: [
        { name: 'block', bone: 'block', attachment: 'block' },
        { name: 'marker', bone: 'block', attachment: 'marker' },
        { name: 'track', bone: 'root', attachment: 'track' },
      ],
      skins: { default: { ...PROBE_DEFAULT_SKIN, track: { track: PATH_SPINE } } },
    },
    after: [RIDE],
  });
  /** The third slider a driven-slider spelling writes into — and it sits AFTER the dials, which is the only order in which it reads what they wrote (`PS139`, `PS140`). */
  const carriedFor = (patch: Record<string, unknown>): Array<Record<string, unknown>> => [
    { name: 'carried', type: 'slider', animation: 'carried-pose', additive: true, time: 0, ...patch },
  ];
  const CARRIED_POSE = {
    duration: GRID_DURATION,
    loop: false,
    tracks: [{ bone: 'vane', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [12] }] }],
  };

  const SPELLING_CENSUS: SpellingCase[] = [
    boneCase('bone rotate', 'rotate', [0], [0], [[30], [75]], ['rotation']),
    boneCase('bone translate', 'translate', [0, 0], [VANE_PLACE.x, VANE_PLACE.y], [[12, 3], [-20, 5]], ['x', 'y']),
    boneCase('bone translatex', 'translatex', [0], [VANE_PLACE.x], [[12], [-20]], ['x']),
    boneCase('bone translatey', 'translatey', [0], [VANE_PLACE.y], [[7], [-3]], ['y']),
    boneCase('bone scale', 'scale', [1, 1], [1, 1], [[1.4, 0.8], [0.6, 1.5]], ['scaleX', 'scaleY']),
    boneCase('bone scalex', 'scalex', [1], [1], [[1.4], [0.6]], ['scaleX']),
    boneCase('bone scaley', 'scaley', [1], [1], [[0.8], [1.5]], ['scaleY']),
    boneCase('bone shear', 'shear', [0, 0], [0, 0], [[10, 6], [-4, 8]], ['shearX', 'shearY']),
    boneCase('bone shearx', 'shearx', [0], [0], [[10], [-4]], ['shearX']),
    boneCase('bone sheary', 'sheary', [0], [0], [[6], [9]], ['shearY']),
    {
      // The bone spelling whose key is a NAME rather than an offset (issue
      // #733), so it cannot be a `boneCase`: `InheritTimeline` sets the mode at
      // the key and holds it, which is the stepped rule the attachment row
      // below is written in — and the reading is the enum the pose holds.
      spelling: 'bone inherit',
      observable: true,
      kind: 'bone "vane" inherit',
      rig: { bones: RESIDUAL_BONES },
      after: [],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [
          {
            bone: 'vane',
            property: 'inherit',
            keys: steppedKeys(which).map(([t, moved]) => ({ t, v: moved === 1 ? 'noScale' : 'normal' })),
          },
        ],
      }),
      setup: [Inherit.Normal],
      alone: (which, share) => [steppedValueAt(steppedKeys(which), share * GRID_DURATION) === 1 ? Inherit.NoScale : Inherit.Normal],
      describe: (values) => `inherit ${Inherit[values[0]] ?? String(values[0])}`,
      read: (skeleton) => [skeleton.bones.find((bone) => bone.data.name === 'vane')!.appliedPose.inherit],
    },
    { spelling: 'slot rgba', observable: true, ...SLIDER_IGNORES_ADD[0] },
    // The two-colour tint (issue #690). It is a census row rather than a fourth
    // `SLIDER_IGNORES_ADD` entry because `A40`'s refusal names a target by its
    // first PROPERTY id, and `RGBA2Timeline` declares `rgb`, `alpha` AND `rgb2`
    // — so its refusal reads `slot "marker" rgb`, the same words the `rgba` row
    // above already claims. What this row is for is the question `PS144` asks:
    // every spelling the compiler admits is posed and its add behaviour
    // measured, and `SLOT_TRACKS` grew by one. It also brings `rgb2` inside the
    // census's own family set, which is the derivation `PS144` reads.
    {
      spelling: 'slot rgba2',
      observable: true,
      kind: 'slot "marker" rgb2',
      rig: {
        slots: [
          { name: 'block', bone: 'block', attachment: 'block' },
          // `333333` is 0.2 in each channel exactly — 51/255 — so the setup the
          // closed form starts from is a number the file can hold.
          { name: 'marker', bone: 'block', attachment: 'marker', dark: '333333' },
        ],
      },
      after: [],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [
          {
            slot: 'marker',
            property: 'rgba2',
            keys: [
              { t: 0, v: SLIDER_RGBA2_SETUP },
              { t: GRID_DURATION, v: SLIDER_RGBA2_TO[which] },
            ],
          },
        ],
      }),
      setup: SLIDER_RGBA2_SETUP,
      alone: (which, share) => SLIDER_RGBA2_SETUP.map((at, i) => at + (SLIDER_RGBA2_TO[which][i] - at) * share),
      describe: (values) => `light ${values.slice(0, 4).map((v) => v.toFixed(4)).join('/')} dark ${values.slice(4).map((v) => v.toFixed(4)).join('/')}`,
      read: (skeleton) => {
        const pose = skeleton.slots.find((slot) => slot.data.name === 'marker')!.appliedPose;
        const light = pose.color;
        const dark = pose.darkColor;
        return dark === null
          ? [light.r, light.g, light.b, light.a, Number.NaN, Number.NaN, Number.NaN]
          : [light.r, light.g, light.b, light.a, dark.r, dark.g, dark.b];
      },
    },
    // The three separable colour timelines (issue #730), for `PS144`'s reason:
    // `SLOT_TRACKS` grew by three, and every spelling the compiler admits is
    // posed here and its add behaviour measured. Each reads only the channels
    // its timeline writes, so a composition is judged on what the spelling
    // moves and not on a channel it leaves at setup. The colour values reuse the
    // `rgba2` row's own, cut to the channels each one keys; the alpha gets two
    // of its own, because that row keys the light alpha to 1 on both dials and
    // a spelling whose two animations agree cannot tell its two rules apart.
    ...(
      [
        ['rgb', [0, 1, 2], null, {}],
        ['alpha', [3], [[0.4], [0.8]], {}],
        ['rgb2', [0, 1, 2, 4, 5, 6], null, { dark: '333333' }],
      ] as const
    ).map(([property, channels, keyedTo, dark]): SpellingCase => {
      const setup = channels.map((c) => SLIDER_RGBA2_SETUP[c]);
      const to: number[][] = keyedTo === null ? [0, 1].map((which) => channels.map((c) => SLIDER_RGBA2_TO[which][c])) : keyedTo.map((row) => [...row]);
      return {
        spelling: `slot ${property}`,
        observable: true,
        kind: `slot "marker" ${property}`,
        rig: {
          slots: [
            { name: 'block', bone: 'block', attachment: 'block' },
            { name: 'marker', bone: 'block', attachment: 'marker', ...dark },
          ],
        },
        after: [],
        animation: (which) => ({
          duration: GRID_DURATION,
          loop: false,
          tracks: [{ slot: 'marker', property, keys: [{ t: 0, v: setup }, { t: GRID_DURATION, v: to[which] }] }],
        }),
        setup,
        alone: (which, share) => setup.map((at, i) => at + (to[which][i] - at) * share),
        describe: (values) => `${property} ${values.map((v) => v.toFixed(4)).join('/')}`,
        read: (skeleton) => {
          const pose = skeleton.slots.find((slot) => slot.data.name === 'marker')!.appliedPose;
          const all = [pose.color.r, pose.color.g, pose.color.b, pose.color.a, ...(pose.darkColor ? [pose.darkColor.r, pose.darkColor.g, pose.darkColor.b] : [Number.NaN, Number.NaN, Number.NaN])];
          return channels.map((c) => all[c]);
        },
      };
    }),
    { spelling: 'slot attachment', observable: true, ...SLIDER_IGNORES_ADD[1] },
    { spelling: 'drawOrder', observable: true, ...SLIDER_IGNORES_ADD[2] },
    { spelling: 'ik', observable: true, ...SLIDER_IGNORES_ADD[3] },
    { spelling: 'deform', observable: true, ...SLIDER_SUPPORTS_ADD[0] },
    { spelling: 'physics wind', observable: true, ...SLIDER_SUPPORTS_ADD[1] },
    { spelling: 'transform', observable: true, ...SLIDER_SUPPORTS_ADD[2] },
    {
      // 🚨 A slider applies its animation with `firedEvents` NULL, so an events
      // timeline a slider carries fires nothing at all — there is no value for a
      // pose to read and no composition for two sliders to have. A40 refuses the
      // pair anyway, which is a refusal over a property no pose can tell apart.
      spelling: 'events',
      observable: false,
      kind: "the skeleton's events",
      rig: { bones: RESIDUAL_BONES, events: { ping: {}, pong: {} } },
      after: [],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [],
        events: [{ t: 0, name: which === 0 ? 'ping' : 'pong' }, { t: GRID_DURATION, name: which === 0 ? 'ping' : 'pong' }],
      }),
      setup: [],
      alone: () => [],
      describe: () => 'nothing a pose can read',
      read: () => [],
    },
    physicsCase('physics inertia', 'inertia', [0.5], [[0.9], [0.2]], (pose) => [pose.inertia]),
    physicsCase('physics strength', 'strength', [100], [[140], [60]], (pose) => [pose.strength]),
    physicsCase('physics damping', 'damping', [0.85], [[0.4], [0.6]], (pose) => [pose.damping]),
    // ⚠️ `mass` is the one whose keyed value is not what the pose stores —
    // `PhysicsConstraintMassTimeline.set` writes `1 / value` — so the reading is
    // inverted back here rather than compared against a second table.
    physicsCase('physics mass', 'mass', [1], [[2], [4]], (pose) => [1 / pose.massInverse]),
    physicsCase('physics gravity', 'gravity', [0], [[-9], [4]], (pose) => [pose.gravity]),
    physicsCase('physics mix', 'mix', [1], [[0.5], [0.25]], (pose) => [pose.mix]),
    {
      // `reset` is an event with no value: its `apply` calls `constraint.reset`
      // and writes nothing a pose holds.
      spelling: 'physics reset',
      observable: false,
      kind: 'constraint "jiggle" physics reset',
      rig: { bones: RESIDUAL_BONES },
      after: [JIGGLE],
      animation: () => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [{ physics: 'jiggle', property: 'reset', keys: [{ t: 0, v: null }, { t: GRID_DURATION, v: null }] }],
      }),
      setup: [],
      alone: () => [],
      describe: () => 'nothing a pose can read',
      read: () => [],
    },
    pathCase('path position', 'position', [0], [[0.4], [0.25]], (pose) => [pose.position]),
    pathCase('path spacing', 'spacing', [0], [[0.4], [0.25]], (pose) => [pose.spacing]),
    pathCase('path mix', 'mix', [0, 0, 0], [[0.5, 0.25, 0.75], [0.2, 0.6, 0.3]], (pose) => [pose.mixRotate, pose.mixX, pose.mixY]),
    {
      ...constraintCase('slider time', 'constraint "carried" slider time', 'time', 'slider', 'carried', [0], [[0.4], [0.25]], (skeleton) => [
        skeleton.findConstraint('carried', Slider)!.appliedPose.time,
      ]),
      after: carriedFor({}),
      extra: { 'carried-pose': CARRIED_POSE },
    },
    {
      ...constraintCase('slider mix', 'constraint "carried" slider mix', 'mix', 'slider', 'carried', [0], [[0.6], [0.3]], (skeleton) => [
        skeleton.findConstraint('carried', Slider)!.appliedPose.mix,
      ]),
      after: carriedFor({ mix: 0 }),
      extra: { 'carried-pose': CARRIED_POSE },
    },
  ];

  /** `compileKindRig` with one more seat: constraints that have to sit after the dials. */
  const spellingRun = (
    kind: SpellingCase,
    patches: Array<Record<string, unknown>> = [],
  ): { data: SkeletonData; report: ReturnType<typeof validate> } => {
    const dirs = writeProbeRig({
      bones: SLIDER_KIND_BONES,
      ...kind.rig,
      constraints: [
        ...SLIDER_KIND_DIALS.map((dial, seat) => dialConstraint(dial, patches[seat] ?? {})),
        ...kind.after,
      ],
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          archetype: 'static_probe',
          cut: 'static_probe',
          easings: {},
          animations: {
            ...Object.fromEntries(SLIDER_KIND_DIALS.map((dial, which) => [`${dial.name}-pose`, kind.animation(which)])),
            ...(kind.extra ?? {}),
          },
        },
        null,
        2,
      )}\n`,
    );
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    return {
      data: posableFromText(built.skeletonText, built.atlasText, dirs.outDir).data,
      report: validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: dirs.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      }),
    };
  };
  /** Which of the two closed forms a fixture landed on, or neither. */
  const ruleOf = (kind: SpellingCase, data: SkeletonData): { rule: string; worst: number; apart: number } => {
    const floor = spellingFloor(kind);
    let sum = 0;
    let later = 0;
    let apart = 0;
    for (const at of kindGridRows) {
      const shares = kindShares(at);
      const got = kind.read(skeletonPosedAt(data, SLIDER_KIND_DIALS, at));
      const asSum = kind.setup.map((base, i) => base + (kind.alone(0, shares[0])[i] - base) + (kind.alone(1, shares[1])[i] - base));
      const asLater = kind.alone(1, shares[1]);
      sum = Math.max(sum, maxApart(got, asSum));
      later = Math.max(later, maxApart(got, asLater));
      apart = Math.max(apart, maxApart(asSum, asLater));
    }
    if (sum <= floor) return { rule: 'the sum', worst: sum, apart };
    if (later <= floor) return { rule: 'the later slider alone', worst: later, apart };
    return { rule: 'NEITHER closed form', worst: Math.min(sum, later), apart };
  };

  const censusRows: string[] = [];
  const censusTable: string[] = [];
  const censusFamilies = new Set<string>();
  let censusDisagree = 0;
  for (const kind of SPELLING_CENSUS) {
    const { data, report } = spellingRun(kind);
    const animation = data.animations.find((one) => one.name === `${SLIDER_KIND_DIALS[1].name}-pose`);
    const timelines = animation === undefined ? [] : animation.timelines;
    if (timelines.length !== 1) {
      censusRows.push(`${kind.spelling}: the second dial's animation carries ${timelines.length} timeline(s), so there is no one flag to read`);
      continue;
    }
    const timeline = timelines[0];
    const declares = timeline.additive;
    for (const id of timeline.propertyIds) censusFamilies.add(String(Property[Number(id.split('|')[0])] ?? id));
    if (!kind.observable) {
      censusTable.push(`${kind.spelling} (${timeline.constructor.name}, additive ${String(declares)}) — nothing a pose can read`);
      continue;
    }
    if (report.failures.some((one) => one.assertion === DRIVEN_RULE)) {
      censusRows.push(
        `${kind.spelling}: this fixture's own constraint is declared where the dials have already run, so what it measures is a ` +
          `write nothing reads — ${report.failures.find((one) => one.assertion === DRIVEN_RULE)!.detail}`,
      );
    }
    const measured = ruleOf(kind, data);
    if (measured.rule === 'NEITHER closed form') {
      censusRows.push(`${kind.spelling}: two additive sliders put it ${measured.worst.toExponential(3)} from the nearer of the two closed forms`);
    }
    if (measured.apart <= spellingFloor(kind)) {
      censusRows.push(`${kind.spelling}: the sum and the later slider alone are the same numbers on this fixture, so its rule cannot be read off a pose`);
    }
    if (declares && measured.rule !== 'the sum') {
      censusRows.push(`${kind.spelling}: \`${timeline.constructor.name}.additive\` is true and two additive sliders give ${measured.rule}`);
    }
    if (!declares && measured.rule === 'the sum') censusDisagree++;
    // The plant, data: the later slider at the format default. Every observable
    // spelling has to collapse to that slider's own closed form.
    const planted = ruleOf(kind, spellingRun(kind, [{}, { additive: false }]).data);
    if (planted.rule !== 'the later slider alone') {
      censusRows.push(`${kind.spelling}: with the later slider at the format default the target is ${planted.rule} rather than that slider alone`);
    }
    censusTable.push(
      `${kind.spelling} (${timeline.constructor.name}, additive ${String(declares)}) — ${measured.rule} to ${measured.worst.toExponential(3)}` +
        `${declares === (measured.rule === 'the sum') ? '' : ' ⚠️ CONTRADICTS the flag'}; A40 ${report.failures.some((one) => one.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET') ? 'refuses' : 'accepts'}`,
    );
  }
  const censusHeld = censusRows.length === 0;
  say(
    'PS143_EVERY_SPELLING_OF_THE_MOTION_VOCABULARY_POSED_UNDER_TWO_ADDITIVE_SLIDERS_LANDS_ON_ONE_OF_TWO_CLOSED_FORMS',
    censusHeld,
    probeDetail(
      censusHeld,
      censusRows,
      `${SPELLING_CENSUS.length} spellings, each compiled under two additive sliders keying it to two different values and read at ` +
        `${kindGridRows.length} cells of the two dials — and every constraint one of them declares is declared AFTER the dials, which ` +
        `is the only order in which that constraint READS what they wrote (#665: ` +
        `${SPELLING_CENSUS.filter((one) => one.after.length > 0).length} rows declare a constraint of their own, and the ` +
        `${SPELLING_CENSUS.filter((one) => one.after.some((entry) => String(entry.type) !== 'slider')).length} whose constraint is not ` +
        `the driven slider sat the other way round until then, measuring these same numbers over a value nothing read): ` +
        `${censusTable.join('; ')}. ⇒ every observable one is exactly the sum or exactly ` +
        `the later slider in the array, never something between; every spelling whose timeline declares itself additive is the sum; ` +
        `${censusDisagree} spelling(s) that declare themselves NON-additive are the sum anyway, which is what A40 cannot see; and with ` +
        'the later slider left at the format default every observable one collapses to that slider alone',
      (count) => `${count} spelling(s) of the vocabulary are not one of the two rules:`,
    ),
    'issue #652 item 4: the card asks for the 21 unposed spellings "as a table rather than an estimate", and a table of ' +
      '`Timeline.additive` would be a transcription of the runtime rather than a measurement of it. All thirty are posed ' +
      'here instead, so the flag and the behaviour sit in the same row and can disagree — which one pair does. The ' +
      'gated half is chosen to survive a repair: an additive timeline must add, no spelling may land between the two ' +
      'forms, and the plant has to collapse every one of them, while the count of flag-versus-behaviour disagreements ' +
      'is printed so that fixing A40 improves the output instead of reddening it',
  );

  // =========================================================================
  // 7. what a rig spec cannot reach at all (#652 item 4)
  // =========================================================================
  //
  // ⭐ `PS135` published `sequence` as a named absence because no rig spec
  // reaches one. That was one spelling, asserted. The population is derivable:
  // the runtime's own `Property` enum is every timeline family Spine 4.3 has,
  // the census above is every family a motion spec can key, and the difference
  // is the set a rig spec cannot reach — each of which is then offered to the
  // compiler on every target a track can name and has to be refused by all of
  // them.
  //
  // 🔸 **What this does NOT derive, named rather than implied.** The families
  // are derivable; not every SPELLING is, and the reason is in the refusals
  // themselves. A bone, slot, physics, path or slider track that names a
  // property the compiler does not know is refused with the list it does know —
  // so those twenty-five spellings can be read off the tool, and they are,
  // against the census both ways. ⭐ The bone family was the exception until
  // issue #656 and is the reason this comment used to stop at fifteen: it was
  // refused as *"bone X cannot take slot property Y"*, which named the wrong
  // family for a spelling that belongs to none and enumerated nothing, so its
  // ten had to be stated here with nothing to check them against. What is still
  // stated is the five animation-level families: they are in the unknown-key
  // message beside `duration`, `loop`, `note` and `tracks`, which no rule here
  // separates — a list of the keys an animation OBJECT may carry is not a list
  // of timeline families, and splitting it into two would put the timeline half
  // in a second table nothing dispatches on.
  const TRACK_TARGETS: Array<[string, Record<string, unknown>]> = [
    ['bone', { bone: 'vane' }],
    ['slot', { slot: 'marker' }],
    ['physics', { physics: 'jiggle' }],
    ['path', { path: 'ride' }],
    ['slider', { slider: 'carried' }],
  ];
  const unreachedDirs = writeProbeRig({
    bones: RESIDUAL_BONES,
    slots: [
      { name: 'block', bone: 'block', attachment: 'block' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
      { name: 'track', bone: 'root', attachment: 'track' },
    ],
    skins: { default: { ...PROBE_DEFAULT_SKIN, track: { track: PATH_SPINE } } },
    constraints: [RIDE, JIGGLE, ...carriedFor({})],
  });
  /** Offer one spelling on one target and hand back the refusal, or null when it compiled. */
  const offerSpelling = (target: Record<string, unknown>, property: string): string | null => {
    const motionPath = join(unreachedDirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          archetype: 'static_probe',
          cut: 'static_probe',
          easings: {},
          animations: {
            'carried-pose': CARRIED_POSE,
            probe: { duration: GRID_DURATION, loop: false, tracks: [{ ...target, property, keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [1] }] }] },
          },
        },
        null,
        2,
      )}\n`,
    );
    try {
      compile({ rigPath: unreachedDirs.rigPath, motionPath, outDir: unreachedDirs.outDir, imagesDir: unreachedDirs.dir });
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };
  /** The list a refusal prints of what it DOES know — the only place four of the five families state their own vocabulary. */
  const knownFrom = (refusal: string | null): string[] => {
    const match = refusal === null ? null : /\(it has: ([^)]+)\)/.exec(refusal);
    return match === null ? [] : match[1].split(', ');
  };
  const runtimeFamilies: string[] = [];
  for (let i = 0; ; i++) {
    const name = Property[i];
    if (typeof name !== 'string') break;
    runtimeFamilies.push(name);
  }
  const unreachedFamilies = runtimeFamilies.filter((name) => !censusFamilies.has(name));
  /** The spellings the census keys under one target family, read off the census rather than restated. */
  const censusSpellings = (family: string): string[] =>
    SPELLING_CENSUS.filter((one) => one.spelling.startsWith(`${family} `)).map((one) => one.spelling.slice(family.length + 1));
  // ⭐ `bone` joined this list in issue #656, and that is the whole of the
  // derivation the census gained: the ten bone spellings it poses are now read
  // back off the compiler's own refusal and compared against it both ways,
  // instead of being a list this file keeps privately. What it does NOT do is
  // BUILD the census from that list — the fixtures carry keyed values no
  // refusal can state, and a census generated from the compiler would agree
  // with the compiler whatever it said, which is the comparison below written
  // as a tautology.
  const ENUMERATING = ['bone', 'slot', 'physics', 'path', 'slider'];
  const unreachedRows: string[] = [];
  const unreachedSays: string[] = [];
  const quoted: string[] = [];
  for (const family of unreachedFamilies) {
    const accepted = TRACK_TARGETS.filter(([, target]) => offerSpelling(target, family) === null).map(([label]) => label);
    if (accepted.length > 0) {
      unreachedRows.push(`"${family}" is not in the census and yet compiles as a ${accepted.join(' / ')} track, so the census is missing a spelling rather than the format being out of reach`);
    }
    if (quoted.length === 0) {
      const refusal = offerSpelling(TRACK_TARGETS[1][1], family);
      if (refusal !== null) quoted.push(`${family} offered as a slot track: ${refusal.split(': ').slice(1).join(': ')}`);
    }
    unreachedSays.push(family);
  }
  if (unreachedFamilies.length === 0) {
    unreachedRows.push('the census reaches every family the runtime declares, so there is nothing here this control can measure and its plant would be about nothing');
  }
  // The four families whose own refusal states their vocabulary, both ways.
  for (const label of ENUMERATING) {
    const expected = censusSpellings(label);
    const target = TRACK_TARGETS.find(([name]) => name === label);
    const known = knownFrom(target === undefined ? null : offerSpelling(target[1], 'wobble'));
    const missing = expected.filter((one) => !known.includes(one));
    const extraSpellings = known.filter((one) => !expected.includes(one));
    if (known.length === 0) {
      unreachedRows.push(`a ${label} track spelled wrongly is no longer refused with the list of what this compiler knows, so the ${label} vocabulary is no longer readable off the tool`);
      continue;
    }
    if (missing.length > 0 || extraSpellings.length > 0) {
      unreachedRows.push(
        `the ${label} vocabulary the compiler prints is [${known.join(', ')}] and the census keys [${expected.join(', ')}]` +
          `${missing.length > 0 ? ` — ${missing.join(', ')} is not in the compiler's list` : ''}` +
          `${extraSpellings.length > 0 ? ` — ${extraSpellings.join(', ')} is in it and not in the census` : ''}`,
      );
    }
  }
  // The plant, in memory: a family dropped from the census has to appear here.
  const plantedFamilies = new Set(censusFamilies);
  const droppedFamily = [...censusFamilies].sort()[0];
  plantedFamilies.delete(droppedFamily);
  if (runtimeFamilies.filter((name) => !plantedFamilies.has(name)).length !== unreachedFamilies.length + 1) {
    unreachedRows.push('a family removed from the census does not come back as unreached, so this derivation cannot see one going missing');
  }
  const unreachedHeld = unreachedRows.length === 0;
  say(
    'PS144_THE_TIMELINE_FAMILIES_A_RIG_SPEC_CANNOT_REACH_ARE_A_DERIVED_POPULATION_AND_EVERY_ONE_IS_REFUSED_BY_NAME',
    unreachedHeld,
    probeDetail(
      unreachedHeld,
      unreachedRows,
      `the runtime declares ${runtimeFamilies.length} timeline families and the census above keys ${censusFamilies.size} of them, so ` +
        `${unreachedFamilies.length} are out of a rig spec's reach: ${unreachedSays.join(', ')}. Each was offered to the compiler on all ` +
        `${TRACK_TARGETS.length} targets a track can name and refused by every one — ${quoted[0] ?? 'no refusal was printed'}. ` +
        `And the vocabulary itself is read off the refusals where it can be: a wrongly spelled bone, slot, physics, path or ` +
        `slider track is refused with the list of timelines that target does have, which covers ` +
        `${ENUMERATING.reduce((count, family) => count + censusSpellings(family).length, 0)} of the ${SPELLING_CENSUS.length} spellings and is ` +
        `compared against the census both ways (${ENUMERATING.map((family) => `${family} ${censusSpellings(family).length}`).join(', ')}). ` +
        'The bone family is in that list since issue #656 and its ten used to be stated here, because the refusal it had named ' +
        'the SLOT family and enumerated nothing. What is still stated is the five animation-level families, which share one ' +
        'unknown-key message with `duration`, `loop`, `note` and `tracks` that no rule here separates',
      (count) => `${count} clause(s) of the reachability derivation did not hold:`,
    ),
    'issue #652 item 4 asks which spellings a rig spec cannot reach and for the output of one. `PS135` answered that for ' +
      '`sequence` by asserting it; this derives the whole set instead, from the runtime\'s own enum against what the ' +
      'census actually keyed, and then makes each member answer for itself on every target rather than trusting the ' +
      'subtraction. The clause that keeps the subtraction honest is the reverse one — a family that is missing from the ' +
      'census because nobody wrote its spelling would show up here as unreached AND compile, which is a different fault ' +
      'from a family the format has and rigc does not emit',
  );

  return { SPELLING_CENSUS, spellingRun, ruleOf, RIDE, PATH_SPINE, JIGGLE };
}
