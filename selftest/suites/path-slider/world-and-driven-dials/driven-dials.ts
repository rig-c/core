import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { compile } from '../../../../src/compile.ts';
import { posableFromText } from '../../../../src/render.ts';
import { writeProbeRig } from '../../../support/probe-rig.ts';
import { Slider, type SkeletonData } from '@esotericsoftware/spine-core';
import { probeDetail } from '../../../support/report.ts';
import { validate, threadedModel } from '../../../support/supplier-journal.ts';
import type { createContext } from '../context.ts';
import type { runGrid } from '../grid.ts';
import type { runDials, ComposedDial } from '../dials.ts';
import type { ResidualReadersContext } from './readers.ts';

export function runDrivenDials(
  { say }: ReturnType<typeof createContext>,
  {
    GRID_DURATION, GRID_YAW_ROTATE, GRID_YAW_X, GRID_PITCH_ROTATE, GRID_PITCH_X,
    GRID_YAW, GRID_PITCH, GRID_FLOAT_OPS,
  }: ReturnType<typeof runGrid>,
  {
    dialConstraint, dialFloatFloor, composedRows, skeletonPosedAt, dialShare,
  }: ReturnType<typeof runDials>,
  { RESIDUAL_BONES }: ResidualReadersContext,
) {
  // =========================================================================
  // 2. a dial that moves another dial's authority (#652 item 2)
  // =========================================================================
  //
  // 🚨 A slider's own `mix` is a timeline, and `SliderMixTimeline.additive` is
  // TRUE — so one slider's animation can key another slider's authority, and
  // nothing in this tree had ever posed it. What it decides is whether
  // authority itself composes, which is a sentence `docs/FACE.md` §8 was not
  // allowed to write until there was a measurement under it.
  //
  // ⭐ It composes, and it composes as a PRODUCT rather than a sum — the driven
  // dial's whole contribution is scaled by the driving dial's reading:
  //
  //     posed = setup + share_driver x amp_driver              the driver's own ramp
  //                   + share_driver x share_driven x amp_driven
  //
  // ⚠️ And it only composes DOWNWARD through the `constraints` array. A slider
  // reads its own `appliedPose.mix` when its turn comes, and the array is the
  // update order, so a dial that keys the mix of a slider EARLIER than itself
  // writes a value that slider has already stopped reading: the pose is reset
  // from the constraint's own pose on the next frame and the second axis is
  // dead at every cell, with a green gate over it. That is the same rule
  // `PS135` measured for a target that ignores `add`, arrived at for a
  // completely different reason — there it is who writes last, here it is who
  // READS last.
  //
  // 🔒 A40 does not compare such a pair at all: a slider whose `mix` is keyed
  // leaves its `authoritative` set by construction. The verdict is printed
  // rather than asserted, because a version of A40 that did reach this case
  // would be an improvement and a clause requiring today's SKIP would go red on
  // it.
  const AUTHORITY_TOP = 1;
  /** `gridRamp` with extra tracks on the same animation — the driver keys the flag AND the other slider's mix. */
  const rampCarrying = (rotate: number, x: number, extra: Array<Record<string, unknown>>): Record<string, unknown> => ({
    duration: GRID_DURATION,
    loop: false,
    tracks: [
      { bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [rotate] }] },
      { bone: 'flag', property: 'translate', keys: [{ t: 0, v: [0, 0] }, { t: GRID_DURATION, v: [x, 0] }] },
      ...extra,
    ],
  });
  const AUTHORITY_DRIVER: ComposedDial = {
    name: 'yaw', bone: 'yaw-dial', property: 'rotate', dial: GRID_YAW, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 8,
  };
  const AUTHORITY_DRIVEN: ComposedDial = {
    name: 'pitch', bone: 'pitch-dial', property: 'rotate', dial: GRID_PITCH, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10,
  };
  const authorityMotion = (): Record<string, unknown> => ({
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {
      [`${AUTHORITY_DRIVER.name}-pose`]: rampCarrying(AUTHORITY_DRIVER.rotate, AUTHORITY_DRIVER.x, [
        { slider: AUTHORITY_DRIVEN.name, property: 'mix', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [AUTHORITY_TOP] }] },
      ]),
      [`${AUTHORITY_DRIVEN.name}-pose`]: rampCarrying(AUTHORITY_DRIVEN.rotate, AUTHORITY_DRIVEN.x, []),
    },
  });
  /** The pair in one array order, with whatever the case patches over the driven slider. */
  const authorityRun = (
    order: ComposedDial[],
    drivenPatch: Record<string, unknown>,
  ): { data: SkeletonData; report: ReturnType<typeof validate> } => {
    const dirs = writeProbeRig({
      bones: RESIDUAL_BONES,
      constraints: order.map((dial) => dialConstraint(dial, dial === AUTHORITY_DRIVEN ? drivenPatch : {})),
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(authorityMotion(), null, 2)}\n`);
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
  const AUTHORITY_DIALS = [AUTHORITY_DRIVER, AUTHORITY_DRIVEN];
  const authorityRows = composedRows(AUTHORITY_DIALS);
  const authorityFloor = dialFloatFloor(AUTHORITY_DIALS);
  /**
   * The closed form, with one weight per dial: the driver at 1, the driven at
   * whatever authority it was handed. A plant states its own weights and the
   * comparison is then the arithmetic rather than "something moved".
   */
  const authorityCells = (
    data: SkeletonData,
    drivenWeight: (at: number[]) => number,
  ): Array<{ at: number[]; rotate: number; x: number; wantRotate: number; wantX: number; mix: number }> => {
    const setup = data.findBone('flag')!.setupPose;
    return authorityRows.map((at) => {
      const skeleton = skeletonPosedAt(data, AUTHORITY_DIALS, at);
      const flag = skeleton.bones.find((bone) => bone.data.name === 'flag')!.appliedPose;
      const driver = dialShare(at[0], AUTHORITY_DRIVER);
      const driven = dialShare(at[1], AUTHORITY_DRIVEN) * drivenWeight(at);
      return {
        at,
        rotate: flag.rotation,
        x: flag.x,
        wantRotate: setup.rotation + driver * AUTHORITY_DRIVER.rotate + driven * AUTHORITY_DRIVEN.rotate,
        wantX: setup.x + driver * AUTHORITY_DRIVER.x + driven * AUTHORITY_DRIVEN.x,
        mix: skeleton.findConstraint(AUTHORITY_DRIVEN.name, Slider)!.appliedPose.mix,
      };
    });
  };
  const authorityOff = (
    cells: ReturnType<typeof authorityCells>,
  ): Array<{ at: number[]; rotate: number; x: number; wantRotate: number; wantX: number; mix: number }> =>
    cells.filter((cell) => Math.max(Math.abs(cell.rotate - cell.wantRotate), Math.abs(cell.x - cell.wantX)) > authorityFloor);
  const authoritySays = (cell: ReturnType<typeof authorityCells>[number]): string =>
    `${AUTHORITY_DIALS.map((dial, i) => `${dial.name} ${cell.at[i].toFixed(3)}°`).join(' x ')}: flag rotate posed ` +
    `${cell.rotate.toFixed(6)}° and the arithmetic requires ${cell.wantRotate.toFixed(6)}°; flag x posed ` +
    `${cell.x.toFixed(6)} and requires ${cell.wantX.toFixed(6)} (driven mix ${cell.mix.toFixed(6)})`;

  const declared = authorityRun([AUTHORITY_DRIVER, AUTHORITY_DRIVEN], { mix: 0 });
  const authorityDeclared = authorityCells(declared.data, (at) => dialShare(at[0], AUTHORITY_DRIVER));
  // The array order swapped: the driven slider reads its mix BEFORE the driver
  // writes it, so its own closed form is the driver's contribution alone.
  const swapped = authorityRun([AUTHORITY_DRIVEN, AUTHORITY_DRIVER], { mix: 0 });
  const authoritySwapped = authorityCells(swapped.data, () => 0);
  // The plant, data: the driven slider's own `mix` left at the format default.
  // Its authority is then `1 + share_driver`, which is not the product.
  const authorityPlant = authorityRun([AUTHORITY_DRIVER, AUTHORITY_DRIVEN], {});
  const authorityPlanted = authorityCells(authorityPlant.data, (at) => 1 + dialShare(at[0], AUTHORITY_DRIVER));
  const authorityAsPlain = authorityCells(declared.data, () => 1);
  const authorityMixOff = authorityDeclared.filter(
    (cell) => Math.abs(cell.mix - dialShare(cell.at[0], AUTHORITY_DRIVER) * AUTHORITY_TOP) > authorityFloor,
  );
  const authorityProbes: string[] = [
    ...(declared.report.failures.length === 0
      ? []
      : [`the fixture does not gate green: ${declared.report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
    ...authorityOff(authorityDeclared).slice(0, 3).map(authoritySays),
    ...(authorityMixOff.length === 0
      ? []
      : [`${authorityMixOff.length} of ${authorityDeclared.length} cells put the driven slider's own \`mix\` somewhere other than the driving dial's reading`]),
    ...(authorityOff(authorityAsPlain).length > 0
      ? []
      : ['the product and the plain sum agree on every cell of this grid, so nothing here distinguishes composed authority from two ordinary dials']),
    ...(authorityOff(authoritySwapped).length === 0
      ? []
      : [`with the array order swapped the grid is not the driver alone either — ${authoritySays(authorityOff(authoritySwapped)[0])}`]),
    ...(authorityOff(authorityPlanted).length === 0
      ? []
      : [`with the driven slider's \`mix\` left at the format default the grid is not \`1 + share\` authority either — ${authoritySays(authorityOff(authorityPlanted)[0])}`]),
    ...(authorityOff(authorityCells(authorityPlant.data, (at) => dialShare(at[0], AUTHORITY_DRIVER))).length > 0
      ? []
      : ['the format default on the driven slider moved no cell, so this comparison is one that plant is blind to']),
  ];
  const authorityHeld = authorityProbes.length === 0;
  const authoritySkip = declared.report.skipped.find((one) => one.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET');
  say(
    'PS139_A_SLIDER_THAT_KEYS_ANOTHER_SLIDERS_MIX_MULTIPLIES_IT_AND_ONLY_DOWNWARD_THROUGH_THE_CONSTRAINTS_ARRAY',
    authorityHeld,
    probeDetail(
      authorityHeld,
      authorityProbes,
      `${authorityDeclared.length} cells of two dials where the first keys the second's own \`mix\` from 0 to ` +
        `${AUTHORITY_TOP}: the pose is \`setup + share_driver x amp_driver + share_driver x share_driven x amp_driven\` at ` +
        `every one of them, worst ${Math.max(...authorityDeclared.map((cell) => Math.max(Math.abs(cell.rotate - cell.wantRotate), Math.abs(cell.x - cell.wantX)))).toExponential(3)} ` +
        `against a float64 floor of ${authorityFloor.toExponential(3)}, and the driven slider's own \`mix\` reads back as the ` +
        `driving dial's own reading at every cell. Two dials with no such key would be the plain sum, which differs on ` +
        `${authorityOff(authorityAsPlain).length} of ${authorityAsPlain.length} cells. ⚠️ With the \`constraints\` array order SWAPPED the ` +
        `driven dial is dead — the pose is the driver's contribution alone at every cell — and with the driven slider's ` +
        `\`mix\` left at the format default its authority is \`1 + share\` instead of \`share\`. A40 ${authoritySkip ? `SKIPS this rig: ${authoritySkip.reason}` : 'did not skip this rig'}`,
      (count) => `${count} reading(s) of composed authority are not the arithmetic:`,
    ),
    'issue #652 item 2: the card asks whether authority itself composes, and says nothing in FACE §8 may claim it does ' +
      'until this is posed. It does, as a product — which is a different shape from every other composition in this ' +
      'file, where two dials ADD. The order clause is the one a face author cannot guess: a dial that moves the ' +
      'authority of a slider earlier in the array writes a number that slider has already read past, so the second ' +
      'axis is silently dead. Nothing gates that, because a slider whose `mix` is keyed leaves A40\'s population by ' +
      'construction — which is measured here as the SKIP it prints rather than asserted, so a stronger A40 would not ' +
      'turn this control red',
  );

  // =========================================================================
  // 3. the time-driven slider (#652 item 3), and the spelling that refutes A40's message
  // =========================================================================
  //
  // 🚨 `slider.<name>.time` is the OTHER shape of the constraint — no bone, and
  // the time is the slider's own pose value. Two things about it were
  // unmeasured and one of them contradicts a sentence this repository ships.
  //
  // ⭐ **`SliderTimeline.additive` is false and its `apply` honours `add`
  // anyway.** Most non-additive timelines either hardcode `false` in the call
  // (`PathConstraintSpacingTimeline`), zero `add` first
  // (`PhysicsConstraintTimeline`) or never read it at all
  // (`IkConstraintTimeline`, `RGBATimeline`); this one passes the argument
  // straight through to `getAbsoluteValue`. So two additive sliders keying one
  // slider's `time` SUM — measured below — while `A40` read
  // `Timeline.additive`, refused the rig, and said in so many words that
  // `"additive": true` *would NOT compose these*. The refusal was a false
  // positive and the sentence was false; issue #655 replaced the flag with a
  // posed probe, and the verdict this control PRINTS is what changed with it.
  // ⚠️ **It is not the only one, and this comment claimed it was until the
  // census measured otherwise.** `PathConstraintMixTimeline` honours `add` the
  // same way (`PS143`), so the count belongs to a run rather than to a sentence
  // here — which is why the figure below is the census's and this paragraph
  // states no number.
  // ⚠️ The refusal is REPORTED here and not asserted: a repaired A40 must not
  // turn this control red. What is asserted is the arithmetic.
  //
  // ⭐ And the bone-less branch takes neither of `Slider.update`'s two time
  // repairs: `Math.max(0, time)` and the loop wrap are both inside
  // `if (bone !== null)`. A driven time below zero is therefore applied as
  // itself, where `Animation.apply` leaves the pose untouched — which is NOT
  // the same as frame 0 whenever the animation's first key differs from the
  // setup pose, and that is the second fixture.
  const TIME_DRIVEN_TO = [0.4, 0.25];
  const TIME_DRIVEN_ROTATE = 60;
  const TIME_DRIVEN_X = -16;
  const TIME_DRIVEN_DIALS: ComposedDial[] = [
    { name: 'yaw', bone: 'yaw-dial', property: 'rotate', dial: GRID_YAW, rotate: 0, x: 0, steps: 8 },
    { name: 'pitch', bone: 'pitch-dial', property: 'rotate', dial: GRID_PITCH, rotate: 0, x: 0, steps: 10 },
  ];
  /** The carried slider: bone-less, so its time is a pose value and nothing else. */
  const carriedSlider = { name: 'carried', type: 'slider', animation: 'carried-pose', additive: true, time: 0 };
  const timeDrivenRun = (
    place: 'after' | 'before',
    to: number[],
    first: number,
  ): { data: SkeletonData; report: ReturnType<typeof validate> } => {
    const sliders = TIME_DRIVEN_DIALS.map((dial) => dialConstraint(dial));
    const constraints = place === 'after' ? [...sliders, carriedSlider] : [carriedSlider, ...sliders];
    const dirs = writeProbeRig({ bones: RESIDUAL_BONES, constraints });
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
            ...Object.fromEntries(
              TIME_DRIVEN_DIALS.map((dial, i) => [
                `${dial.name}-pose`,
                {
                  duration: GRID_DURATION,
                  loop: false,
                  tracks: [{ slider: 'carried', property: 'time', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [to[i]] }] }],
                },
              ]),
            ),
            'carried-pose': {
              duration: GRID_DURATION,
              loop: false,
              tracks: [
                { bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [first] }, { t: GRID_DURATION, v: [TIME_DRIVEN_ROTATE] }] },
                { bone: 'flag', property: 'translate', keys: [{ t: 0, v: [0, 0] }, { t: GRID_DURATION, v: [TIME_DRIVEN_X, 0] }] },
              ],
            },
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
  const timeDrivenRows = composedRows(TIME_DRIVEN_DIALS);
  /**
   * 🚨 The float64 floor is not the floor here, and the reason is one the rest
   * of this file has never had to name: `Timeline.frames` is a **Float32Array**
   * (`Utils.newFloatArray`), so a driven time a motion spec states at six
   * decimals is read back at float32 precision. `Math.fround` is exactly that
   * rounding, so the cost is derived from the fixture's own keyed values rather
   * than measured — and the ramp then multiplies it by its own rate.
   */
  const timeDrivenFloor = (to: number[], first: number): number =>
    (Math.abs(TIME_DRIVEN_ROTATE) + Math.abs(TIME_DRIVEN_X)) * Number.EPSILON * GRID_FLOAT_OPS +
    (to.reduce((sum, one) => sum + Math.abs(Math.fround(one) - one), 0) *
      Math.max(Math.abs(TIME_DRIVEN_ROTATE - first), Math.abs(TIME_DRIVEN_X))) /
      GRID_DURATION;
  /** What the carried animation puts on the flag at a driven time — the format's own 2-key ramp, held past its end and absent before its start. */
  const carriedPose = (time: number, first: number): { rotate: number; x: number } | null => {
    if (time < 0) return null;
    const t = Math.min(1, time / GRID_DURATION);
    return { rotate: first + (TIME_DRIVEN_ROTATE - first) * t, x: TIME_DRIVEN_X * t };
  };
  const timeDrivenSweep = (
    data: SkeletonData,
    weights: number[],
    to: number[],
    first: number,
  ): Array<{ at: number[]; time: number; rotate: number; x: number; wantRotate: number; wantX: number }> => {
    const setup = data.findBone('flag')!.setupPose;
    return timeDrivenRows.map((at) => {
      const skeleton = skeletonPosedAt(data, TIME_DRIVEN_DIALS, at);
      const flag = skeleton.bones.find((bone) => bone.data.name === 'flag')!.appliedPose;
      const time = TIME_DRIVEN_DIALS.reduce((sum, dial, i) => sum + weights[i] * dialShare(at[i], dial) * to[i], 0);
      const applied = carriedPose(time, first);
      return {
        at,
        time: skeleton.findConstraint('carried', Slider)!.appliedPose.time,
        rotate: flag.rotation,
        x: flag.x,
        wantRotate: setup.rotation + (applied === null ? 0 : applied.rotate),
        wantX: setup.x + (applied === null ? 0 : applied.x),
      };
    });
  };
  const timeDrivenOff = (cells: ReturnType<typeof timeDrivenSweep>, floor: number): ReturnType<typeof timeDrivenSweep> =>
    cells.filter((cell) => Math.max(Math.abs(cell.rotate - cell.wantRotate), Math.abs(cell.x - cell.wantX)) > floor);
  const timeDrivenSays = (cell: ReturnType<typeof timeDrivenSweep>[number]): string =>
    `${TIME_DRIVEN_DIALS.map((dial, i) => `${dial.name} ${cell.at[i].toFixed(3)}°`).join(' x ')}: the carried slider holds time ` +
    `${cell.time.toFixed(6)}, flag rotate posed ${cell.rotate.toFixed(6)}° and the arithmetic requires ` +
    `${cell.wantRotate.toFixed(6)}°; flag x posed ${cell.x.toFixed(6)} and requires ${cell.wantX.toFixed(6)}`;

  const SUM_FLOOR = timeDrivenFloor(TIME_DRIVEN_TO, 0);
  const timeAfter = timeDrivenRun('after', TIME_DRIVEN_TO, 0);
  const timeAsSum = timeDrivenSweep(timeAfter.data, [1, 1], TIME_DRIVEN_TO, 0);
  const timeAsLater = timeDrivenSweep(timeAfter.data, [0, 1], TIME_DRIVEN_TO, 0);
  const timeBefore = timeDrivenRun('before', TIME_DRIVEN_TO, 0);
  const timeAsDead = timeDrivenSweep(timeBefore.data, [0, 0], TIME_DRIVEN_TO, 0);
  const timeDrivenPlant = timeDrivenRun('after', [TIME_DRIVEN_TO[1], TIME_DRIVEN_TO[1]], 0);
  // The unclamped branch: a driven time that goes negative, over an animation
  // whose FIRST key is not the setup pose, so "held at frame 0" and "not applied
  // at all" are two different numbers rather than one.
  const UNCLAMPED_FIRST = 10;
  const UNCLAMPED_TO = [-0.5, 1.5];
  const unclamped = timeDrivenRun('after', UNCLAMPED_TO, UNCLAMPED_FIRST);
  const unclampedCells = timeDrivenSweep(unclamped.data, [1, 1], UNCLAMPED_TO, UNCLAMPED_FIRST);
  const unclampedNegative = unclampedCells.filter((cell) => cell.time < 0);
  const unclampedFloor = timeDrivenFloor(UNCLAMPED_TO, UNCLAMPED_FIRST);
  const unclampedAsClamped = unclampedCells.map((cell) => {
    const held = carriedPose(Math.max(0, cell.time), UNCLAMPED_FIRST)!;
    return Math.abs(cell.rotate - (unclamped.data.findBone('flag')!.setupPose.rotation + held.rotate));
  });
  const timeDrivenProbes: string[] = [
    ...timeDrivenOff(timeAsSum, SUM_FLOOR).slice(0, 3).map(timeDrivenSays),
    ...(timeDrivenOff(timeAsLater, SUM_FLOOR).length > 0
      ? []
      : ['"the later slider alone" and the sum agree on every cell of this grid, so the measurement refutes nothing']),
    ...(timeDrivenOff(timeAsDead, SUM_FLOOR).length === 0
      ? []
      : [`with the carried slider FIRST in the array the grid is not the setup pose either — ${timeDrivenSays(timeDrivenOff(timeAsDead, SUM_FLOOR)[0])}`]),
    ...(timeDrivenSweep(timeBefore.data, [1, 1], TIME_DRIVEN_TO, 0).filter(
      (cell) => Math.max(Math.abs(cell.rotate - cell.wantRotate), Math.abs(cell.x - cell.wantX)) > SUM_FLOOR,
    ).length > 0
      ? []
      : ['the array order moved no cell, so the order clause is about nothing']),
    ...(timeDrivenOff(timeDrivenSweep(timeDrivenPlant.data, [1, 1], TIME_DRIVEN_TO, 0), SUM_FLOOR).length > 0
      ? []
      : ['the two driven times made equal moved no cell, so this comparison cannot see which slider wrote what']),
    ...(unclampedNegative.length > 0
      ? []
      : ['no cell of the unclamped fixture drives the carried time below zero, so the clause about that branch is about no cell']),
    ...timeDrivenOff(unclampedCells, unclampedFloor).slice(0, 2).map(timeDrivenSays),
    ...(Math.max(...unclampedAsClamped) > unclampedFloor
      ? []
      : ['a carried time clamped at zero would pose the same as one that is not, so this fixture cannot see the missing clamp']),
  ];
  const timeDrivenHeld = timeDrivenProbes.length === 0;
  const timeDrivenRefusal = timeAfter.report.failures.find((one) => one.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET');
  say(
    'PS140_A_BONE_LESS_SLIDERS_TIME_IS_THE_SUM_OF_EVERY_DIAL_KEYING_IT_AND_TAKES_NEITHER_OF_THE_BONE_BRANCHS_REPAIRS',
    timeDrivenHeld,
    probeDetail(
      timeDrivenHeld,
      timeDrivenProbes,
      `${timeAsSum.length} cells of two additive dials whose animations both key one bone-less slider's \`time\`: the ` +
        `carried time is the SUM of what each dial reaches (${TIME_DRIVEN_TO.map((one) => one.toFixed(2)).join(' and ')}) and the flag is that ` +
        `animation posed at it, worst ${Math.max(...timeAsSum.map((cell) => Math.max(Math.abs(cell.rotate - cell.wantRotate), Math.abs(cell.x - cell.wantX)))).toExponential(3)} ` +
        `against a float32-frame floor of ${SUM_FLOOR.toExponential(3)}. "The later slider alone" — which is what A40 ` +
        `predicts — differs on ${timeDrivenOff(timeAsLater, SUM_FLOOR).length} of ${timeAsLater.length} cells. ⚠️ A40 ` +
        `${
          timeDrivenRefusal
            ? 'REFUSES this rig anyway, reading `Timeline.additive`, which is false for `SliderTimeline` although its `apply` passes `add` through to `getAbsoluteValue`'
            : 'ACCEPTS this rig, having posed what the `apply` does with `add` instead of reading `Timeline.additive`, which is false for `SliderTimeline` although its `apply` passes the argument through to `getAbsoluteValue`'
        } — reported and not gated, so a ` +
        `repair cannot turn this red. With the carried slider FIRST in the array every cell is the setup pose while its ` +
        `stored time still shows the sum. ⭐ ${unclampedNegative.length} cell(s) of a second fixture drive the time BELOW zero, where ` +
        `the bone-less branch has no \`Math.max(0, time)\`: the animation is not applied at all, which is ` +
        `${Math.max(...unclampedAsClamped).toExponential(3)} away from the frame a clamp would hold`,
      (count) => `${count} reading(s) of a driven slider time are not the arithmetic:`,
    ),
    'issue #652 item 3: the bone-less slider is a branch of the format no card had posed, and it turned out to carry ' +
      'one of the two measured contradictions in this card. The guide\'s closed list of what supports additive ' +
      'application, and A40\'s message about it, both came from `Timeline.additive`; `SliderTimeline` is one of the ' +
      'classes where that flag and the `apply` disagree (`PS143` counts them), so a correct rig was refused with a ' +
      'sentence about the runtime that the runtime does not do — until #655 replaced the flag with a pose (`PS145`). ' +
      'The verdict above is printed rather than asserted, which is what let that repair land without touching this ' +
      'control. The clause that matters for an author is the other one: on this branch there is no clamp and no wrap, ' +
      'so a driven time below zero leaves the pose exactly as it found it',
  );

  return {
    authorityCells, authorityDeclared, authoritySwapped, AUTHORITY_DIALS,
    timeAsDead, swapped, AUTHORITY_DRIVER, AUTHORITY_DRIVEN, declared,
    authorityFloor, timeBefore, timeAfter, authorityRows, rampCarrying,
    AUTHORITY_TOP, carriedSlider, TIME_DRIVEN_ROTATE, TIME_DRIVEN_TO,
  };
}

export type DrivenDialsContext = ReturnType<typeof runDrivenDials>;
