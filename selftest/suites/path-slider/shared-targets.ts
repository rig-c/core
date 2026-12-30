import { writeProbeRig } from '../../support/probe-rig.ts';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { compile } from '../../../src/compile.ts';
import { posableFromText } from '../../../src/render.ts';
import { Skeleton, IkConstraint, type SkeletonData, PhysicsConstraint, TransformConstraint } from '@esotericsoftware/spine-core';
import { probeDetail } from '../../support/report.ts';
import { validate, threadedModel } from '../../support/supplier-journal.ts';
import type { createContext } from './context.ts';
import type { runGrid } from './grid.ts';
import type { runDials, ComposedDial } from './dials.ts';

/** One shared target a slider's animation can key, and the closed form of ONE slider on it. */
export interface SharedTargetKind {
  /** What this target is, in the words `A40`'s own message uses. */
  kind: string;
  /** Extra rig blocks — slots, skins — merged over the probe rig. */
  rig: Record<string, unknown>;
  /**
   * The constraints a kind's animations key, which sit AFTER the dials.
   *
   * 🔒 That is the only order in which the constraint READS what the dials
   * wrote: the `constraints` array is the update order, so a constraint
   * declared before them updates with the pose it had and the composed value
   * is a write nothing reads (`A42`, issue #665). These fixtures sat that way
   * until then and measured the same numbers — the composition is in the
   * apply, and a pose holds it either way — so what moved is that the value
   * they read is now also the value the constraint runs on.
   */
  after: Array<Record<string, unknown>>;
  /** The animation slider `which` applies. */
  animation: (which: number) => Record<string, unknown>;
  /** The target's setup value, read off the rig spec and never off a pose. */
  setup: number[];
  /** What slider `which` ALONE puts there when its dial has reached `share` of its animation. */
  alone: (which: number, share: number) => number[];
  /** The value in words, for the sentence a FAIL prints. */
  describe: (values: number[]) => string;
  /** What the target holds after a pose. */
  read: (skeleton: Skeleton) => number[];
}

export function runTargets(
  { say }: ReturnType<typeof createContext>,
  {
    GRID_DURATION, GRID_YAW, GRID_PITCH, GRID_FLOAT_OPS, dialSamples, GRID_YAW_ROTATE, GRID_YAW_X,
    GRID_PITCH_ROTATE, GRID_PITCH_X, dialTop,
  }: ReturnType<typeof runGrid>,
  {
    SLIDER_BONES, dialConstraint, composedRows, dialShare, skeletonPosedAt, dialFloatFloor, gateDials,
    buildDialRig, composedSweep, composedError, mappedDialTime, composedSays, worstComposedCell,
  }: ReturnType<typeof runDials>,
) {
  // =========================================================================
  // 4. shared targets that are not a bone transform (#644 item 4)
  // =========================================================================
  //
  // 🚨 `A40`'s second clause says a slot colour, an attachment swap, a draw
  // order or a sequence IGNORES `add` — so `"additive": true` does not compose
  // them — and the rest of the timelines a slider can key were never posed under
  // two dials at all. The two controls below are the two halves of that, and
  // they differ in what can be claimed:
  //
  //  * where the timeline ignores the flag there is no arithmetic to hold it to,
  //    so the RULE is measured instead: the later slider in the `constraints`
  //    array puts its own animation there and the earlier one changes nothing —
  //    at every cell, both flags set to `true`. ⭐ The rejected readings are
  //    driven rather than argued: the same two sliders with the ARRAY ORDER
  //    swapped answer the other way, which refutes "the first wins", "the
  //    animation named first in the file wins" and "the flags decide it" in one
  //    measurement;
  //  * where it supports the flag the closed form is the same sum `PS128`
  //    states, over the kind's own setup value.
  //
  // ⚠️ **`sequence` is a named absence and not a measurement.** No rig spec
  // compiles to a sequence timeline — rigc's motion vocabulary has no such
  // track — so two sliders cannot share one today, and the clause below says so
  // by compiling the nearest spelling and reporting what the gate does with it.
  const SLIDER_KIND_BONES = [
    ...SLIDER_BONES,
    { name: 'thigh', parent: 'root', x: 0, y: 0, length: 20 },
    { name: 'shin', parent: 'thigh', x: 20, y: 0, length: 20 },
    { name: 'foot-target', parent: 'root', x: 30, y: -10 },
    { name: 'aim', parent: 'root', x: 0, y: 30, rotation: 40 },
    { name: 'tip', parent: 'block', x: 12, y: 0 },
  ];
  /** The mesh the deform kind keys, and the setup geometry its closed form is written against. */
  const SLIDER_MESH_VERTICES = [0, 0, 12, 0, 12, 8, 0, 8];
  const SLIDER_MESH = {
    type: 'mesh',
    image: 'block.png',
    path: 'block',
    uvs: [0, 0, 1, 0, 1, 1, 0, 1],
    triangles: [0, 1, 2, 0, 2, 3],
    vertices: SLIDER_MESH_VERTICES,
    hull: 4,
    width: 12,
    height: 8,
  };
  const SLIDER_RGBA_TO: number[][] = [
    [1, 0, 0, 1],
    [0, 0, 1, 1],
  ];
  const SLIDER_RGBA_SETUP = [1, 1, 1, 1];
  /**
   * The two-colour tint's seven channels — light r g b a, then dark r g b — for
   * the census row below (issue #690). Every value is a whole byte at 1/255, and
   * both dark and light move between the two animations, so a composition that
   * carried one half and dropped the other is visible.
   */
  const SLIDER_RGBA2_SETUP = [1, 1, 1, 1, 0.2, 0.2, 0.2];
  const SLIDER_RGBA2_TO: number[][] = [
    [1, 0, 0, 1, 1, 0.4, 0],
    [0, 0, 1, 1, 0, 0.4, 1],
  ];
  const SLIDER_SWAP_AT = 0.5;
  const SLIDER_IK_TO = [1, 0.25];
  const SLIDER_WIND_TO = [24, -9];
  const SLIDER_TRANSFORM_TO = [0.5, 0.25];
  const SLIDER_DEFORM_TO: number[][] = [
    [3, 0],
    [0, 6],
  ];
  /** The one vertex the deform keys, and where its pair sits in the attachment's own array. */
  const SLIDER_DEFORM_VERTEX = 1;
  /**
   * The keys a stepped kind is written with, and the ONE table its closed form
   * reads: `[time, state]`, where the state is 1 for the attachment shown / the
   * slot moved and 0 for the other. The third key repeats the second because a
   * motion spec's declared duration has to equal its last key time.
   */
  const steppedKeys = (which: number): Array<[number, number]> =>
    which === 0
      ? [[0, 1], [SLIDER_SWAP_AT, 0], [GRID_DURATION, 0]]
      : [[0, 0], [SLIDER_SWAP_AT, 1], [GRID_DURATION, 1]];
  /** A stepped timeline's value at a time: the last key at or before it. That is the FORMAT's rule for attachment and draw-order timelines, not a reading of one. */
  const steppedValueAt = (keys: Array<[number, number]>, time: number): number => {
    let held = keys[0][1];
    for (const [at, value] of keys) if (time >= at) held = value;
    return held;
  };
  const SLIDER_IGNORES_ADD: SharedTargetKind[] = [
    {
      kind: 'slot "marker" rgb',
      rig: {},
      after: [],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [{ slot: 'marker', property: 'rgba', keys: [{ t: 0, v: SLIDER_RGBA_SETUP }, { t: GRID_DURATION, v: SLIDER_RGBA_TO[which] }] }],
      }),
      setup: SLIDER_RGBA_SETUP,
      alone: (which, share) => SLIDER_RGBA_SETUP.map((at, i) => at + (SLIDER_RGBA_TO[which][i] - at) * share),
      describe: (values) => `rgba ${values.map((v) => v.toFixed(4)).join('/')}`,
      read: (skeleton) => {
        const colour = skeleton.slots.find((slot) => slot.data.name === 'marker')!.appliedPose.color;
        return [colour.r, colour.g, colour.b, colour.a];
      },
    },
    {
      kind: 'slot "marker" attachment',
      rig: {},
      after: [],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [
          {
            slot: 'marker',
            property: 'attachment',
            keys: steppedKeys(which).map(([t, shown]) => ({ t, v: shown === 1 ? 'marker' : null })),
          },
        ],
      }),
      setup: [1],
      alone: (which, share) => [steppedValueAt(steppedKeys(which), share * GRID_DURATION)],
      describe: (values) => `attachment ${values[0] === 1 ? '"marker"' : 'none'}`,
      read: (skeleton) => [skeleton.slots.find((slot) => slot.data.name === 'marker')!.appliedPose.attachment === null ? 0 : 1],
    },
    {
      kind: "the skeleton's drawOrder",
      rig: {},
      after: [],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [],
        // A key with no `offsets` restores the setup order, which is the
        // parser's own encoding — so `0` below is the setup and `1` is `block`
        // one place later, and the closed form reads the same two numbers.
        drawOrder: steppedKeys(which === 0 ? 1 : 0).map(([t, moved]) => ({ t, ...(moved === 1 ? { offsets: [{ slot: 'block', offset: 1 }] } : {}) })),
      }),
      setup: [0],
      alone: (which, share) => [steppedValueAt(steppedKeys(which === 0 ? 1 : 0), share * GRID_DURATION)],
      describe: (values) => `slot "block" drawn at index ${values[0]}`,
      read: (skeleton) => [skeleton.drawOrder.appliedPose.findIndex((slot) => slot.data.name === 'block')],
    },
    {
      kind: 'constraint "leg-ik" ikConstraint',
      rig: {},
      after: [{ name: 'leg-ik', type: 'ik', bones: ['thigh', 'shin'], target: 'foot-target', mix: 0 }],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [],
        ik: [{ constraint: 'leg-ik', keys: [{ t: 0, mix: 0 }, { t: GRID_DURATION, mix: SLIDER_IK_TO[which] }] }],
      }),
      setup: [0],
      alone: (which, share) => [SLIDER_IK_TO[which] * share],
      describe: (values) => `ik mix ${values[0].toFixed(6)}`,
      read: (skeleton) => [skeleton.findConstraint('leg-ik', IkConstraint)!.appliedPose.mix],
    },
  ];
  const SLIDER_SUPPORTS_ADD: SharedTargetKind[] = [
    {
      kind: 'slot "flat" deform of "flat"',
      rig: {
        slots: [
          { name: 'block', bone: 'block', attachment: 'block' },
          { name: 'flat', bone: 'root', attachment: 'flat' },
        ],
        skins: { default: { block: { block: { image: 'block.png' } }, flat: { flat: SLIDER_MESH } } },
      },
      after: [],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [],
        deform: [
          {
            slot: 'flat',
            attachment: 'flat',
            keys: [
              { t: 0, fromVertex: SLIDER_DEFORM_VERTEX, vertices: [0, 0] },
              { t: GRID_DURATION, fromVertex: SLIDER_DEFORM_VERTEX, vertices: SLIDER_DEFORM_TO[which] },
            ],
          },
        ],
      }),
      setup: SLIDER_MESH_VERTICES,
      alone: (which, share) =>
        SLIDER_MESH_VERTICES.map((at, i) =>
          i === SLIDER_DEFORM_VERTEX * 2 || i === SLIDER_DEFORM_VERTEX * 2 + 1
            ? at + SLIDER_DEFORM_TO[which][i - SLIDER_DEFORM_VERTEX * 2] * share
            : at,
        ),
      describe: (values) => `deform [${values.map((v) => v.toFixed(3)).join(', ')}]`,
      read: (skeleton) => Array.from(skeleton.slots.find((slot) => slot.data.name === 'flat')!.appliedPose.deform),
    },
    {
      kind: 'constraint "jiggle" physicsWind',
      rig: {},
      after: [
        { name: 'jiggle', type: 'physics', bone: 'tip', x: 1, y: 1, inertia: 0.5, strength: 100, damping: 0.85, mass: 1, wind: 0, gravity: 0, mix: 1 },
      ],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [{ physics: 'jiggle', property: 'wind', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [SLIDER_WIND_TO[which]] }] }],
      }),
      setup: [0],
      alone: (which, share) => [SLIDER_WIND_TO[which] * share],
      describe: (values) => `wind ${values[0].toFixed(6)}`,
      read: (skeleton) => [skeleton.findConstraint('jiggle', PhysicsConstraint)!.appliedPose.wind],
    },
    {
      kind: 'constraint "aim-shin" transformConstraintRotate',
      rig: {},
      after: [
        { name: 'aim-shin', type: 'transform', bones: ['shin'], source: 'aim', properties: { rotate: { to: { rotate: {} } } }, mixRotate: 0 },
      ],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [],
        transform: [{ constraint: 'aim-shin', keys: [{ t: 0, mixRotate: 0 }, { t: GRID_DURATION, mixRotate: SLIDER_TRANSFORM_TO[which] }] }],
      }),
      setup: [0],
      alone: (which, share) => [SLIDER_TRANSFORM_TO[which] * share],
      describe: (values) => `mixRotate ${values[0].toFixed(9)}`,
      read: (skeleton) => [skeleton.findConstraint('aim-shin', TransformConstraint)!.appliedPose.mixRotate],
    },
  ];
  /** The two dials every kind is read at: three readings each, from the bottom of the mapping to the top. */
  const SLIDER_KIND_DIALS: ComposedDial[] = [
    { name: 'yaw', bone: 'yaw-dial', property: 'rotate', dial: GRID_YAW, rotate: 0, x: 0, steps: 2 },
    { name: 'pitch', bone: 'pitch-dial', property: 'rotate', dial: GRID_PITCH, rotate: 0, x: 0, steps: 2 },
  ];
  /** Compile one kind's rig once, and hand back both the gate's report and a posable skeleton. */
  const compileKindRig = (
    kind: SharedTargetKind,
    order: number[],
    patches: Array<Record<string, unknown>> = [],
  ): { data: SkeletonData; report: ReturnType<typeof validate> } => {
    const dirs = writeProbeRig({
      bones: SLIDER_KIND_BONES,
      ...kind.rig,
      constraints: [
        ...order.map((which, seat) => dialConstraint(SLIDER_KIND_DIALS[which], patches[seat] ?? {})),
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
          animations: Object.fromEntries(order.map((which) => [`${SLIDER_KIND_DIALS[which].name}-pose`, kind.animation(which)])),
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
  /** The largest magnitude a kind's own values carry, which is what its float64 floor is off. */
  const kindFloatFloor = (kind: SharedTargetKind): number =>
    Math.max(...[...kind.setup, ...kind.alone(0, 1), ...kind.alone(1, 1)].map((value) => Math.abs(value)), 1) *
    Number.EPSILON *
    GRID_FLOAT_OPS;
  const kindGridRows = composedRows(SLIDER_KIND_DIALS);
  /** The share each dial of a row has reached — the same map and ramp every control here uses. */
  const kindShares = (at: number[]): number[] => SLIDER_KIND_DIALS.map((dial, i) => dialShare(at[i], dial));
  const maxApart = (a: number[], b: number[]): number =>
    Math.max(...a.map((value, i) => Math.abs(value - (b[i] ?? Number.NaN))));

  const ignoreRows: string[] = [];
  const ignoreSays: string[] = [];
  for (const kind of SLIDER_IGNORES_ADD) {
    const floor = kindFloatFloor(kind);
    // 🔒 The clause that keeps "the later one alone" from being unfalsifiable:
    // two animations that put the SAME value there would satisfy it whichever
    // slider won, so the fixture has to make them differ somewhere on the grid.
    const apart = Math.max(
      ...kindGridRows.flatMap((at) => kindShares(at).map((share) => maxApart(kind.alone(0, share), kind.alone(1, share)))),
    );
    if (apart <= floor) {
      ignoreRows.push(
        `${kind.kind}: the two animations put the same value there at every cell of the grid, so "the later slider alone" and ` +
          '"the earlier slider alone" are the same sentence and this kind distinguishes nothing',
      );
    }
    const orders: Array<[string, number[]]> = [
      ['as declared', [0, 1]],
      ['with the array order swapped', [1, 0]],
    ];
    const seen: string[] = [];
    for (const [label, order] of orders) {
      const { data, report } = compileKindRig(kind, order);
      const later = order[order.length - 1];
      let worst = 0;
      let worstSaid = '';
      for (const at of kindGridRows) {
        const shares = kindShares(at);
        const got = kind.read(skeletonPosedAt(data, SLIDER_KIND_DIALS, at));
        const want = kind.alone(later, shares[later]);
        const apart = maxApart(got, want);
        if (apart > worst) {
          worst = apart;
          worstSaid =
            `${SLIDER_KIND_DIALS.map((dial, i) => `${dial.name} ${at[i].toFixed(3)}°`).join(' x ')}: ${kind.kind} holds ` +
            `${kind.describe(got)} and slider "${SLIDER_KIND_DIALS[later].name}" alone requires ${kind.describe(want)}`;
        }
      }
      if (worst > floor) {
        ignoreRows.push(`${kind.kind} ${label} — ${worstSaid} (off by ${worst.toExponential(3)}, floor ${floor.toExponential(3)})`);
      }
      // The strict half of "the earlier one contributes nothing": with the later
      // dial held, every reading of the earlier one has to give the same value.
      let spread = 0;
      for (const held of dialSamples(SLIDER_KIND_DIALS[later].dial, SLIDER_KIND_DIALS[later].steps)) {
        const values = dialSamples(SLIDER_KIND_DIALS[1 - later].dial, SLIDER_KIND_DIALS[1 - later].steps).map((moving) => {
          const at = later === 0 ? [held, moving] : [moving, held];
          return kind.read(skeletonPosedAt(data, SLIDER_KIND_DIALS, at));
        });
        for (const value of values) spread = Math.max(spread, maxApart(value, values[0]));
      }
      if (spread > floor) {
        ignoreRows.push(
          `${kind.kind} ${label}: the EARLIER dial moves it by as much as ${spread.toExponential(3)}, so "the later one alone" is not what this target holds`,
        );
      }
      const named = report.failures.filter((failure) => failure.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET' && failure.detail.includes(kind.kind));
      if (named.length === 0) {
        ignoreRows.push(
          `${kind.kind} ${label}: A40 did not refuse this rig by that name, and the rule measured here is the one it exists to refuse — it said [${report.failures.map((f) => f.assertion).join(', ') || 'nothing'}]`,
        );
      }
      seen.push(`${label}: ${kind.describe(kind.alone(later, 1))} at the top of "${SLIDER_KIND_DIALS[later].name}"`);
    }
    ignoreSays.push(`${kind.kind} — ${seen.join('; ')}`);
  }
  // The absence, stated by compiling the nearest spelling a rig spec has.
  let sequenceSaid = 'compiled a sequence timeline';
  {
    const dirs = writeProbeRig({
      bones: SLIDER_KIND_BONES,
      constraints: [dialConstraint(SLIDER_KIND_DIALS[0])],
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
            'yaw-pose': {
              duration: GRID_DURATION,
              loop: false,
              tracks: [{ slot: 'marker', property: 'sequence', keys: [{ t: 0, v: [0, 0, 0, 0] }, { t: GRID_DURATION, v: [1, 0, 0, 0] }] }],
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    try {
      const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
      const report = validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: dirs.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      });
      sequenceSaid =
        report.failures.length === 0
          ? 'compiled and gated green, so a sequence timeline IS reachable and this absence is no longer one'
          : `compiled an rgba-shaped timeline under that name and the gate refused it: ${report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`;
    } catch (error) {
      sequenceSaid = `refused at compile: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  if (sequenceSaid.includes('gated green')) {
    ignoreRows.push(`the sequence absence: a slot track spelled \`sequence\` ${sequenceSaid}`);
  }
  const ignoreHeld = ignoreRows.length === 0;
  say(
    'PS135_A_SHARED_TARGET_THAT_IGNORES_ADD_IS_WHAT_THE_LAST_SLIDER_IN_THE_ARRAY_PUTS_THERE_AND_THE_FLAGS_DO_NOT_MOVE_IT',
    ignoreHeld,
    probeDetail(
      ignoreHeld,
      ignoreRows,
      `${SLIDER_IGNORES_ADD.length} kinds of shared target that ignore \`add\`, each under two sliders BOTH declaring ` +
        `\`"additive": true\`, read at ${kindGridRows.length} cells of the two dials and then again with the ` +
        `\`constraints\` array order swapped: ${ignoreSays.join('; ')}. At every cell the target is what the LAST slider ` +
        'in the array puts there, the earlier dial moves it by nothing at all, and the winner follows the array rather ' +
        'than the flags or the animation names. A40 refuses every one of them by name. ⭐ The ik constraint among them is ' +
        'declared AFTER both dials since #665, so the mix they fight over is the mix that constraint updates on rather ' +
        `than a write nothing reads — the readings are unchanged either way. ⚠️ NAMED ABSENCE — \`sequence\`: ` +
        `no rig spec reaches a sequence timeline, and the nearest spelling ${sequenceSaid}`,
      (count) => `${count} reading(s) of a shared non-bone target are not the rule:`,
    ),
    'issue #644 item 4: `A40` enumerates four timelines that ignore the flag and the tree posed none of them — the ' +
      'refusal stood on the runtime\'s `Timeline.additive` rather than on a pose anybody took. What a face author ' +
      'needs is not that it is refused but WHAT happens, because the answer decides which dial to key the property ' +
      'from: the last one in the array wins the whole property, so a second dial on a slot colour silently owns it. ' +
      'The swapped order is the control that makes that a measurement rather than a reading of the source — "the ' +
      'first wins" and "the animation named first wins" both predict the same answer twice, and this gets two',
  );

  const addRows: string[] = [];
  const addSays: string[] = [];
  for (const kind of SLIDER_SUPPORTS_ADD) {
    const floor = kindFloatFloor(kind);
    const { data, report } = compileKindRig(kind, [0, 1]);
    let worst = 0;
    let worstSaid = '';
    for (const at of kindGridRows) {
      const shares = kindShares(at);
      const got = kind.read(skeletonPosedAt(data, SLIDER_KIND_DIALS, at));
      const want = kind.setup.map((base, i) => base + (kind.alone(0, shares[0])[i] - base) + (kind.alone(1, shares[1])[i] - base));
      const apart = maxApart(got, want);
      if (apart > worst) {
        worst = apart;
        worstSaid =
          `${SLIDER_KIND_DIALS.map((dial, i) => `${dial.name} ${at[i].toFixed(3)}°`).join(' x ')}: ${kind.kind} holds ` +
          `${kind.describe(got)} and the sum requires ${kind.describe(want)}`;
      }
    }
    if (worst > floor) addRows.push(`${kind.kind} — ${worstSaid} (off by ${worst.toExponential(3)}, floor ${floor.toExponential(3)})`);
    if (report.failures.length > 0) {
      addRows.push(`${kind.kind}: two additive sliders on it do not gate green — ${report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`);
    }
    // The plant, on the same fixture: the later slider at the format default.
    // Its own closed form is the later slider alone, and it has to differ from
    // the sum somewhere or this kind distinguishes nothing.
    const plant = compileKindRig(kind, [0, 1], [{}, { additive: false }]);
    let plantWorst = 0;
    let plantApart = 0;
    for (const at of kindGridRows) {
      const shares = kindShares(at);
      const got = kind.read(skeletonPosedAt(plant.data, SLIDER_KIND_DIALS, at));
      const alone = kind.alone(1, shares[1]);
      const sum = kind.setup.map((base, i) => kind.alone(0, shares[0])[i] + kind.alone(1, shares[1])[i] - base);
      plantWorst = Math.max(plantWorst, maxApart(got, alone));
      plantApart = Math.max(plantApart, maxApart(alone, sum));
    }
    if (plantWorst > floor) {
      addRows.push(`${kind.kind}: with the later slider at the format default the target is not that slider alone either — off by ${plantWorst.toExponential(3)}`);
    }
    if (plantApart <= floor) {
      addRows.push(`${kind.kind}: "the later slider alone" and "the sum" are the same numbers on this fixture, so the plant distinguishes nothing`);
    }
    addSays.push(
      `${kind.kind} worst ${worst.toExponential(3)} (floor ${floor.toExponential(3)}), and at the format default it collapses to the later slider alone, ` +
        `which is ${plantApart.toExponential(3)} away from the sum`,
    );
  }
  const addHeld = addRows.length === 0;
  say(
    'PS136_A_SHARED_TARGET_THAT_SUPPORTS_ADD_IS_THE_SAME_CLOSED_FORM_SUM_OVER_ITS_OWN_SETUP_VALUE',
    addHeld,
    probeDetail(
      addHeld,
      addRows,
      `${SLIDER_SUPPORTS_ADD.length} kinds of shared target that support \`add\` — a mesh deform, a physics wind and a ` +
        `transform constraint's rotate mix — under two additive sliders at ${kindGridRows.length} cells each: ` +
        `${addSays.join('; ')}. Every one of them gates green, which is the other half of A40's own claim — and since #665 that ` +
        'includes A42: the physics and transform constraints are declared AFTER the two dials, so the value the pair composes ' +
        'is the value the constraint runs on. The arithmetic is the same in the order these fixtures used to sit in, which is ' +
        'exactly why nothing caught it',
      (count) => `${count} reading(s) of a shared additive target are not the sum:`,
    ),
    'the same card item, from the side where an arithmetic exists. `A40` names four kinds it refuses and passes ' +
      'everything else, and "everything else" had been posed nowhere: a deform, a constraint mix and a physics value ' +
      'under two dials are the three the card names. They are the same sum as a bone transform, over each target\'s ' +
      'own setup value — which is what makes a breath dial and a yaw dial able to share a mesh. The plant is the ' +
      'flag, and it is required to land on the OTHER closed form rather than merely to move',
  );

  // =========================================================================
  // 5. `loop: true` (#644 item 5)
  // =========================================================================
  //
  // 🚨 `Slider.update` has two branches and `PS128`'s grid is on one of them.
  // `loop: false` is `Math.max(0, time)` — a floor, and the last frame is held
  // above the duration. `loop: true` is `duration + (time % duration)`, which
  // `Animation.apply` then takes `% duration` of, so the pair is a POSITIVE
  // MODULO: nothing is ever held, a negative time wraps up rather than clamping
  // to zero, and ⭐ the frame at `duration` is unreachable — a dial at the top
  // of its own range shows the animation's FIRST frame, not its last.
  const SLIDER_LOOP: ComposedDial[] = [
    { name: 'yaw', bone: 'yaw-dial', property: 'rotate', dial: GRID_YAW, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 24, loop: true },
    { name: 'pitch', bone: 'pitch-dial', property: 'rotate', dial: GRID_PITCH, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10 },
  ];
  /**
   * The looping axis, derived from the dial's own mapping: one duration below
   * the bottom of the range to two above the top, so the sweep crosses the wrap
   * three times and lands on it exactly four.
   */
  const loopSpan = dialTop(SLIDER_LOOP[0].dial) - SLIDER_LOOP[0].dial.from;
  const loopAxis = Array.from(
    { length: SLIDER_LOOP[0].steps + 1 },
    (_, i) => SLIDER_LOOP[0].dial.from - loopSpan + (4 * loopSpan * i) / SLIDER_LOOP[0].steps,
  );
  const loopRows = composedRows(SLIDER_LOOP, [loopAxis, dialSamples(SLIDER_LOOP[1].dial, SLIDER_LOOP[1].steps)]);
  const loopFloor = dialFloatFloor(SLIDER_LOOP);
  const loopGate = gateDials(SLIDER_LOOP);
  const loopData = buildDialRig(SLIDER_LOOP);
  const loopCells = composedSweep(loopData, SLIDER_LOOP, loopRows);
  const loopOff = loopCells.filter((cell) => composedError(cell) > loopFloor);
  // The other branch, as a model and as a rig: `loop: false` on the same
  // mapping is `Math.max(0, time)` and a held last frame.
  const heldDials = SLIDER_LOOP.map((dial) => ({ ...dial, loop: false }));
  const asHeld = composedSweep(loopData, heldDials, loopRows);
  const heldApart = asHeld.filter((cell) => composedError(cell) > loopFloor);
  const plantCells = composedSweep(buildDialRig(heldDials), heldDials, loopRows);
  const plantOff = plantCells.filter((cell) => composedError(cell) > loopFloor);
  // The wrap itself: the readings whose time is a whole number of durations.
  const onTheWrap = loopRows.filter((at) => Number.isInteger(mappedDialTime(at[0], SLIDER_LOOP[0].dial)));
  const wrapWrong = onTheWrap.filter((at) => dialShare(at[0], SLIDER_LOOP[0]) !== 0);
  const loopSaid: string[] = [
    ...(loopGate.failures.length === 0 && loopGate.passed.includes('A37_SLIDER_CONSTRAINT_EFFECTIVE')
      ? []
      : [`the looping fixture does not gate green: ${loopGate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ') || 'A37 did not run on it'}`]),
    ...loopOff.slice(0, 3).map((cell) => composedSays(SLIDER_LOOP, cell)),
    ...(heldApart.length > 0
      ? []
      : ['the held model and the wrapping model agree on every cell of this sweep, so nothing here is on the `loop` branch at all']),
    ...(plantOff.length === 0
      ? []
      : [`with \`"loop": true\` removed from the rig spec the same sweep is not the held arithmetic either — ${plantOff.length} of ${plantCells.length} cells: ${composedSays(heldDials, worstComposedCell(plantCells))}`]),
    ...(onTheWrap.length > 0
      ? []
      : ['no reading of this sweep lands exactly on a whole duration, so the clause below about the unreachable last frame is about no cell']),
    ...(wrapWrong.length === 0
      ? []
      : [`${wrapWrong.length} reading(s) whose time is a whole number of durations do not wrap to the animation's first frame`]),
  ];
  const loopHeld = loopSaid.length === 0;
  say(
    'PS137_A_LOOPING_SLIDER_IS_A_POSITIVE_MODULO_OF_ITS_OWN_TIME_AND_NEVER_REACHES_ITS_LAST_FRAME',
    loopHeld,
    probeDetail(
      loopHeld,
      loopSaid,
      `${loopAxis.length} x ${dialSamples(SLIDER_LOOP[1].dial, SLIDER_LOOP[1].steps).length} = ${loopCells.length} readings, the looping dial ` +
        `swept from ${loopAxis[0].toFixed(3)}° to ${loopAxis[loopAxis.length - 1].toFixed(3)}° — one duration below its own range and two ` +
        `above it — against \`((time % duration) + duration) % duration\`: worst ${composedError(worstComposedCell(loopCells)).toExponential(3)} ` +
        `against a float64 floor of ${loopFloor.toExponential(3)}. The branch is load-bearing on ${heldApart.length} of ` +
        `${loopCells.length} cells, where \`Math.max(0, time)\` and a held last frame would give something else (worst ` +
        `${composedError(worstComposedCell(asHeld)).toExponential(3)}), and removing \`"loop": true\` from the rig spec lands the same sweep ` +
        `on that held arithmetic exactly. ⭐ ${onTheWrap.length} reading(s) put the time on a whole number of durations — the top of ` +
        "the dial among them — and every one of them poses the animation's FIRST frame",
      (count) => `${count} reading(s) of the looping sweep are not the wrap:`,
    ),
    'issue #644 item 5: `Slider.update`\'s `duration + (time % duration)` is on no cell of `PS128`\'s grid, and it is ' +
      'not a corner case — it is the branch a face axis takes if anybody writes `"loop": true`, and what it does to ' +
      'the TOP of the dial is the opposite of what the other branch does. The held model is measured beside it rather ' +
      'than described, so the control cannot pass on a sweep that never leaves the duration, and the plant is the ' +
      'flag itself: with it removed the same readings land on the held arithmetic, which is the other half of the ' +
      'refusal `PS42` already states for the circle',
  );

  return {
    SLIDER_KIND_BONES, kindFloatFloor, SLIDER_KIND_DIALS, steppedKeys, steppedValueAt,
    SLIDER_IGNORES_ADD, SLIDER_RGBA2_SETUP, SLIDER_RGBA2_TO, SLIDER_SUPPORTS_ADD, kindGridRows,
    kindShares, maxApart,
  };
}
