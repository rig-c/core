import { writeProbeRig } from '../../support/probe-rig.ts';
import { Skeleton, Physics, type SkeletonData, MathUtils } from '@esotericsoftware/spine-core';
import { probeDetail } from '../../support/report.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import { timelinePosable } from '../../support/timeline-pose-probes.ts';
import { validate } from '../../support/supplier-journal.ts';
import { SLIDER_PAIR_BONES } from './slider-pair.ts';
import type { createContext } from './context.ts';
import type { runGrid, SliderDial } from './grid.ts';

type DialProperty = 'rotate' | 'x' | 'y' | 'scaleX' | 'scaleY' | 'shearY';
/** One dial of a grid: the constraint that reads it, and the animation's own two amplitudes. */
export interface ComposedDial {
  name: string;
  bone: string;
  property: DialProperty;
  dial: SliderDial;
  /** The `rotate` and `x` a key of this dial's animation states at its own t=1. */
  rotate: number;
  x: number;
  /** Sample count is `steps + 1`; the axes are deliberately different lengths. */
  steps: number;
  loop?: boolean;
  local?: boolean;
}

export interface ComposedCell {
  at: number[];
  rotate: number;
  x: number;
  wantRotate: number;
  wantX: number;
}

export function runDials(
  { say }: ReturnType<typeof createContext>,
  {
    GRID_EASE, gridRamp, GRID_DURATION, dialSamples, GRID_FLOAT_OPS, dialTop, halfFloatStep,
    GRID_YAW_ROTATE, GRID_YAW_X, GRID_PITCH_ROTATE, GRID_PITCH_X, GRID_YAW, GRID_PITCH,
  }: ReturnType<typeof runGrid>,
) {
  // --- the five branches of the format no cell of that grid enters (#644) ---
  //
  // ⭐ `PS128`–`PS131` above sweep ONE shape: two additive `local: true` sliders
  // reading `rotate`, non-looping, over bone timelines. That is the shape a face
  // is written in, and it is not the shape the FORMAT allows — five branches of
  // it are on no cell of that grid, and issue #644 is the list. Each control
  // below takes one of them, and every prediction is the same arithmetic
  // `PS128` states, read at whatever the branch changes:
  //
  //     time_i     = to_i + (reading_i - from_i) x scale_i          §3.5.2's map
  //     share_i    = min(1, max(0, time_i) / duration)              a LINEAR 2-key ramp
  //                = ((time_i % duration) + duration) % duration    when the slider LOOPS
  //     posed      = setup + SUM_i  share_i x amplitude_i           every slider additive
  //
  // 🔒 Nothing in it reads what the runtime produced: `reading_i` is the number
  // the dial bone is posed at, the mapping is the rig spec's own fields, the
  // amplitudes are the motion spec's own keys, and the setup is the emitted
  // skeleton's. The two ways to break that rule are both refused here — a
  // prediction taken by applying the same animation through spine-core, and a
  // tolerance wide enough to make one unnecessary.
  /** The third dial's bone. `tilt` is not reused: `sliderPairMotion` keys it, and a fixture that shares a bone with another suite's animation is one nobody can reason about. */
  const SLIDER_BONES = [...SLIDER_PAIR_BONES, { name: 'roll-dial', parent: 'root', x: -20, y: 0 }];
  /**
   * §3.5.2.1's map from a `property` to the pose field the reader returns — the
   * table this file is allowed to state, because it is the FORMAT's rule and not
   * a measurement. `rotate` is the one spelling that differs between the two.
   */
  const poseDialProperty = (skeleton: Skeleton, bone: string, property: DialProperty, value: number): void => {
    const pose = skeleton.bones.find((one) => one.data.name === bone)!.pose;
    switch (property) {
      case 'rotate': pose.rotation = value; break;
      case 'x': pose.x = value; break;
      case 'y': pose.y = value; break;
      case 'scaleX': pose.scaleX = value; break;
      case 'scaleY': pose.scaleY = value; break;
      case 'shearY': pose.shearY = value; break;
    }
  };
  /** One slider of the pair/trio, with whatever the case is about patched over it. */
  const dialConstraint = (dial: ComposedDial, patch: Record<string, unknown> = {}): Record<string, unknown> => ({
    name: dial.name,
    type: 'slider',
    animation: `${dial.name}-pose`,
    bone: dial.bone,
    property: dial.property,
    local: dial.local ?? true,
    additive: true,
    ...(dial.loop === true ? { loop: true } : {}),
    ...dial.dial,
    ...patch,
  });
  /** The motion spec a set of dials reads: one two-key ramp each, over a rotation AND a translation. */
  const dialMotion = (dials: ComposedDial[], eased?: string): Record<string, unknown> => ({
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: { [GRID_EASE]: [0.9, 0, 1, 0.35] },
    animations: Object.fromEntries(
      dials.map((dial) => [`${dial.name}-pose`, gridRamp(dial.rotate, dial.x, dial.name === eased ? GRID_EASE : undefined)]),
    ),
  });
  const buildDialRig = (dials: ComposedDial[], patches: Array<Record<string, unknown>> = [], eased?: string): SkeletonData =>
    timelinePosable(
      writeProbeRig({ bones: SLIDER_BONES, constraints: dials.map((dial, i) => dialConstraint(dial, patches[i] ?? {})) }),
      dialMotion(dials, eased),
    ).data;
  const gateDials = (dials: ComposedDial[]): ReturnType<typeof validate> =>
    gateProbe(
      writeProbeRig({ bones: SLIDER_BONES, constraints: dials.map((dial) => dialConstraint(dial)) }),
      dialMotion(dials),
    );

  /** `time = to + (reading - from) x scale`, before the runtime clamps or wraps it. */
  const mappedDialTime = (reading: number, dial: SliderDial): number => dial.to + (reading - dial.from) * dial.scale;
  /**
   * How much of a dial's animation has been reached at a reading — the ONE place
   * the two `Slider.update` branches differ.
   *
   * `loop: false` is `Math.max(0, time)` and then a 2-key ramp that holds its
   * last frame; `loop: true` is `duration + (time % duration)`, which is a
   * POSITIVE modulo once `Animation.apply`'s own `time %= duration` has run over
   * it, so nothing is ever held and the frame at `duration` is unreachable.
   */
  const dialShare = (reading: number, dial: ComposedDial): number => {
    const time = mappedDialTime(reading, dial.dial);
    if (dial.loop !== true) return Math.min(1, Math.max(0, time) / GRID_DURATION);
    return (((time % GRID_DURATION) + GRID_DURATION) % GRID_DURATION) / GRID_DURATION;
  };
  /** The cartesian product of every dial's own samples — the grid, from the mappings and nothing else. */
  const composedRows = (dials: ComposedDial[], axes?: number[][]): number[][] => {
    let rows: number[][] = [[]];
    for (const [i, dial] of dials.entries()) {
      const axis = axes?.[i] ?? dialSamples(dial.dial, dial.steps);
      rows = rows.flatMap((row) => axis.map((value) => [...row, value]));
    }
    return rows;
  };
  /**
   * Pose the dials at one row and read the shared bone back.
   *
   * By putting the driving bones at a reading and running the constraints, which
   * is what a consumer holding a value does — `PS128`'s own reason, and the only
   * way to reach a grid at all.
   */
  const skeletonPosedAt = (data: SkeletonData, dials: ComposedDial[], at: number[]): Skeleton => {
    const skeleton = new Skeleton(data);
    skeleton.setupPose();
    for (const [i, dial] of dials.entries()) poseDialProperty(skeleton, dial.bone, dial.property, at[i]);
    skeleton.update(0);
    skeleton.updateWorldTransform(Physics.update);
    return skeleton;
  };
  const flagPosedAt = (data: SkeletonData, dials: ComposedDial[], at: number[]): { rotate: number; x: number } => {
    const flag = skeletonPosedAt(data, dials, at).bones.find((bone) => bone.data.name === 'flag')!.appliedPose;
    return { rotate: flag.rotation, x: flag.x };
  };
  /**
   * The grid, with one weight per dial.
   *
   * ⭐ The weights are what let a PLANT state its own closed form rather than
   * only "something moved": a later slider left at the format default makes the
   * weights of every dial before it 0, and the control then requires the pose to
   * be THAT arithmetic at every cell.
   */
  const composedSweep = (
    data: SkeletonData,
    dials: ComposedDial[],
    rows: number[][],
    weights: number[] = dials.map(() => 1),
    readings?: (at: number[]) => number[],
  ): ComposedCell[] => {
    const setup = data.findBone('flag')!.setupPose;
    return rows.map((at) => {
      const posed = flagPosedAt(data, dials, at);
      const read = readings?.(at) ?? at;
      const share = dials.map((dial, i) => weights[i] * dialShare(read[i], dial));
      return {
        at,
        rotate: posed.rotate,
        x: posed.x,
        wantRotate: setup.rotation + dials.reduce((sum, dial, i) => sum + share[i] * dial.rotate, 0),
        wantX: setup.x + dials.reduce((sum, dial, i) => sum + share[i] * dial.x, 0),
      };
    });
  };
  const composedError = (cell: ComposedCell): number =>
    Math.max(Math.abs(cell.rotate - cell.wantRotate), Math.abs(cell.x - cell.wantX));
  const worstComposedCell = (cells: ComposedCell[]): ComposedCell =>
    cells.reduce((worst, cell) => (composedError(cell) > composedError(worst) ? cell : worst), cells[0]);
  /** The sentence a FAIL prints: the cell, the value found and the value required, per property. */
  const composedSays = (dials: ComposedDial[], cell: ComposedCell): string =>
    `${dials.map((dial, i) => `${dial.name} ${dial.property} ${cell.at[i].toFixed(3)}`).join(' x ')}: flag rotate posed ` +
    `${cell.rotate.toFixed(6)}° and the arithmetic requires ${cell.wantRotate.toFixed(6)}°; flag x posed ` +
    `${cell.x.toFixed(6)} and requires ${cell.wantX.toFixed(6)} (off by ${composedError(cell).toExponential(3)})`;
  /** Float64 noise over the chain: the largest magnitude it carries times `PS128`'s own op count. */
  const dialFloatFloor = (dials: ComposedDial[]): number =>
    dials.reduce((sum, dial) => sum + Math.abs(dial.rotate) + Math.abs(dial.x), 0) * Number.EPSILON * GRID_FLOAT_OPS;
  /** What the float32 emit can cost these dials, reported beside the cells and never used as a tolerance (`PS131` owns it). */
  const dialEmitBound = (dials: ComposedDial[]): number =>
    Math.max(
      ...(['rotate', 'x'] as const).map((field) =>
        dials.reduce(
          (sum, dial) =>
            sum + ((dialTop(dial.dial) - dial.dial.from) * halfFloatStep(dial.dial.scale) * Math.abs(dial[field])) / GRID_DURATION,
          0,
        ),
      ),
    );
  // =========================================================================
  // 1. five of the six `property` readings (#644 item 1)
  // =========================================================================
  const SLIDER_READER_PAIRS: Array<[ComposedDial, ComposedDial]> = [
    [
      { name: 'yaw', bone: 'yaw-dial', property: 'x', dial: { from: 0, to: 0, scale: 0.02 }, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 8 },
      { name: 'pitch', bone: 'pitch-dial', property: 'scaleX', dial: { from: 1, to: 0, scale: 0.5 }, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10 },
    ],
    [
      { name: 'yaw', bone: 'yaw-dial', property: 'y', dial: { from: 0, to: 0, scale: 0.01 }, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 8 },
      { name: 'pitch', bone: 'pitch-dial', property: 'scaleY', dial: { from: 1, to: 0, scale: 0.25 }, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10 },
    ],
    [
      { name: 'yaw', bone: 'yaw-dial', property: 'shearY', dial: { from: 0, to: 0, scale: 0.005 }, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 8 },
      { name: 'pitch', bone: 'pitch-dial', property: 'x', dial: { from: 0, to: 0, scale: 0.04 }, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10 },
    ],
  ];
  const readerRows: string[] = [];
  const readerSays: string[] = [];
  for (const pair of SLIDER_READER_PAIRS) {
    const dials = [...pair];
    const rows = composedRows(dials);
    const floor = dialFloatFloor(dials);
    const gate = gateDials(dials);
    const cells = composedSweep(buildDialRig(dials), dials, rows);
    const off = cells.filter((cell) => composedError(cell) > floor);
    const label = `${pair[0].property} x ${pair[1].property}`;
    if (gate.failures.length > 0) {
      readerRows.push(`${label}: the fixture does not gate green, so every cell of it is a reading of a rig the validator refuses: ${gate.failures.map((f) => f.assertion).join(', ')}`);
    }
    if (off.length > 0) readerRows.push(`${label} — ${off.length} of ${cells.length} cells: ${composedSays(dials, worstComposedCell(cells))}`);
    readerSays.push(`${label} worst ${composedError(worstComposedCell(cells)).toExponential(3)} over ${cells.length} cells (floor ${floor.toExponential(3)}, emit bound ${dialEmitBound(dials).toExponential(3)})`);
  }
  // The plants, both DATA: the later slider's own flag, and the pair of
  // `property` fields exchanged between the two dials — which leaves each
  // slider reading a field this sweep never moves, so what it reads is the
  // bone's setup value and its contribution is a constant.
  const readerPlants: Array<{ what: string; cells: ComposedCell[]; floor: number; dials: ComposedDial[] }> = [];
  {
    const dials = [...SLIDER_READER_PAIRS[0]];
    const rows = composedRows(dials);
    const floor = dialFloatFloor(dials);
    readerPlants.push({
      what: 'the later slider left at the format default (`"additive": false`)',
      cells: composedSweep(buildDialRig(dials, [{}, { additive: false }]), dials, rows),
      floor,
      dials,
    });
    const swapped: ComposedDial[] = [
      { ...dials[0], property: dials[1].property },
      { ...dials[1], property: dials[0].property },
    ];
    readerPlants.push({
      what: 'the two `property` fields exchanged between the dials, the rig otherwise identical',
      // Built from the swapped rig, swept at the ORIGINAL dials — so the poser
      // still moves `x` and `scaleX` and the sliders read the other one.
      cells: composedSweep(buildDialRig(swapped), dials, rows),
      floor,
      dials,
    });
  }
  for (const plant of readerPlants) {
    const moved = plant.cells.filter((cell) => composedError(cell) > plant.floor);
    if (moved.length === 0) {
      readerRows.push(`${plant.what}: every cell still read the arithmetic, so this plant is one the comparison above is blind to`);
      continue;
    }
    readerSays.push(`${plant.what} — ${moved.length} of ${plant.cells.length} cells leave the arithmetic, worst ${composedError(worstComposedCell(plant.cells)).toExponential(3)}`);
  }
  const readersHeld = readerRows.length === 0;
  say(
    'PS132_THE_OTHER_FIVE_PROPERTY_READINGS_COMPOSE_BY_THE_SAME_ARITHMETIC_AS_ROTATE',
    readersHeld,
    probeDetail(
      readersHeld,
      readerRows,
      `${SLIDER_READER_PAIRS.length} pairs of unlike readers, each swept at ${composedRows([...SLIDER_READER_PAIRS[0]]).length} cells of ` +
        `its own two mappings: ${readerSays.join('; ')}. ⇒ under \`local: true\` every one of the six readers is ` +
        '`source.<field> + offsets[...]` with `Slider.offsets` all zero, so the map from the property to the time stays ' +
        'affine and ONE arithmetic covers all six',
      (count) => `${count} reading(s) of the grid are not the arithmetic:`,
    ),
    'issue #644 item 1: `AUTHORING §3.5.2` lists six properties a dial can be read by and every slider in `PS128`\'s ' +
      'grid reads `rotate`. The readers themselves are gated by the slider-reader suite; their COMPOSITION was not, ' +
      'and a composition claim taken on one reader is a claim about that reader. The two plants are what keep this ' +
      'from being a rule about nothing: the first is the flag `A40` refuses, and the second exchanges the two ' +
      '`property` fields, which a control that ignored the reader entirely would pass',
  );

  // =========================================================================
  // 2. `local: false` — the world-reading form (#644 item 2)
  // =========================================================================
  //
  // 🚨 A world reader cannot return the number the dial was set to, and the two
  // reasons are both the reference runtime's float32 π (`MathUtils.PI` is
  // `3.1415927`, AUTHORING §3.5.2.1):
  //
  //  * the ROOT's own matrix is not the identity — its `b` is `cosDeg(90)`,
  //    which is 2.3e-8 rather than 0 — and every child's `a` inherits that
  //    times its own `sin`, so `atan2` reads an angle a little past the one the
  //    bone holds. `radDeg x |cosDeg(90)|` bounds it, at `sin² = 1`;
  //  * a reading that passes π lands on the far side of `atan2`'s branch and
  //    comes back through `+= 360`, where `radDeg x 2π` is not 360 —
  //    `360 x (1 - π / MathUtils.PI)` is exactly what is left over.
  //
  // ⭐ Both terms are CLOSED FORM off the runtime's own published constant, and
  // neither is a number anybody measured. What makes them a floor rather than a
  // free tolerance is the other half of this control: the same two mappings and
  // the same two amplitudes read `local: true` have to come in at or under the
  // float64 floor, and the world ones have to come in ABOVE it. A tolerance is
  // satisfied by a rig where the reader costs nothing; this one names the rig
  // where it costs nothing and requires it to be the local one.
  const SLIDER_WRAP_RESIDUE = 360 * (1 - Math.PI / MathUtils.PI);
  const SLIDER_ROOT_SHEAR = Math.abs(MathUtils.cosDeg(90));
  /** How far a world reading can sit from the number the bone was posed at, in the property's own unit. */
  const worldReadingError = (dial: ComposedDial, boneY: number): number =>
    dial.property === 'rotate' ? SLIDER_WRAP_RESIDUE + MathUtils.radDeg * SLIDER_ROOT_SHEAR : SLIDER_ROOT_SHEAR * Math.abs(boneY);
  /** That reading error carried through the mapping and the ramp, per property, and summed over the dials. */
  const worldReadingBound = (dials: ComposedDial[], bonesY: number[]): number =>
    Math.max(
      ...(['rotate', 'x'] as const).map((field) =>
        dials.reduce(
          (sum, dial, i) => sum + (worldReadingError(dial, bonesY[i]) * Math.abs(dial.dial.scale) * Math.abs(dial[field])) / GRID_DURATION,
          0,
        ),
      ),
    ) + dialFloatFloor(dials);
  /** `FromRotate.value`'s own range: `[0, 360)`, reached by a modulo and not by one subtraction (`PS44`). */
  const intoCircle = (value: number): number => ((value % 360) + 360) % 360;

  // The yaw dial's range is 40°..240°, inside the circle so the rig compiles at
  // all (`PS34`–`PS46` refuse both ends of it), and past 180° so the wrap term
  // above is on cells rather than only in the arithmetic. The second dial reads
  // a world `x` off a bone at y = 0, where the root's shear term is exactly
  // zero — so ONE of the two readers is exact and the other cannot be, which is
  // what the world form actually looks like.
  const SLIDER_WORLD: ComposedDial[] = [
    { name: 'yaw', bone: 'yaw-dial', property: 'rotate', dial: { from: 40, to: 0, scale: 0.005 }, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 8, local: false },
    { name: 'pitch', bone: 'roll-dial', property: 'x', dial: { from: 0, to: 0, scale: 0.02 }, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10, local: false },
  ];
  const SLIDER_WORLD_BONE_Y = SLIDER_WORLD.map((dial) => {
    const bone = SLIDER_BONES.find((one) => one.name === dial.bone);
    return bone === undefined || bone.y === undefined ? 0 : bone.y;
  });
  const worldFloor = dialFloatFloor(SLIDER_WORLD);
  const worldTolerance = worldReadingBound(SLIDER_WORLD, SLIDER_WORLD_BONE_Y);
  const worldGate = gateDials(SLIDER_WORLD);
  const worldData = buildDialRig(SLIDER_WORLD);
  const worldRows = composedRows(SLIDER_WORLD);
  const worldCells = composedSweep(worldData, SLIDER_WORLD, worldRows);
  const worldWorst = composedError(worstComposedCell(worldCells));
  // The same two mappings and amplitudes, read locally. Nothing else moves.
  const localTwin = SLIDER_WORLD.map((dial) => ({ ...dial, local: true }));
  const localCells = composedSweep(buildDialRig(localTwin), localTwin, worldRows);
  const localWorst = composedError(worstComposedCell(localCells));
  // The cells that cross the circle: every yaw sample one whole turn below it,
  // which is a bone position no reader can return. Derived from the sample and
  // the reader's own period, not written out.
  const aliasRows = worldRows.map((at) => [at[0] - 360, ...at.slice(1)]);
  const aliasAsRead = composedSweep(worldData, SLIDER_WORLD, aliasRows, undefined, (at) => [intoCircle(at[0]), ...at.slice(1)]);
  const aliasAsPosed = composedSweep(worldData, SLIDER_WORLD, aliasRows);
  const aliasReadWorst = composedError(worstComposedCell(aliasAsRead));
  const aliasPosedWorst = composedError(worstComposedCell(aliasAsPosed));
  const outside = aliasRows.filter((at) => at[0] < 0 || at[0] > 360).length;
  const worldPlantCells = composedSweep(buildDialRig(SLIDER_WORLD, [{}, { additive: false }]), SLIDER_WORLD, worldRows);
  const worldPlantMoved = worldPlantCells.filter((cell) => composedError(cell) > worldTolerance).length;
  const worldRowsSaid: string[] = [
    ...(worldGate.failures.length === 0 && worldGate.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET')
      ? []
      : [`the world fixture does not gate green, so every cell below reads a rig the validator refuses: ${worldGate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
    ...worldCells
      .filter((cell) => composedError(cell) > worldTolerance)
      .slice(0, 3)
      .map((cell) => composedSays(SLIDER_WORLD, cell)),
    ...(worldWorst > worldFloor
      ? []
      : [`the world readers cost this grid ${worldWorst.toExponential(3)}, at or under the float64 floor of ${worldFloor.toExponential(3)} — the bound above is then satisfied by a fixture that never tests it`]),
    ...(localWorst <= worldFloor
      ? []
      : [`the same two mappings read \`local: true\` are off by ${localWorst.toExponential(3)}, past the float64 floor of ${worldFloor.toExponential(3)} — so the gap above is not the world reader's`]),
    ...(aliasReadWorst <= worldTolerance
      ? []
      : [`predicted from the reading the circle returns, the ${outside} cell(s) outside it are off by ${aliasReadWorst.toExponential(3)}, past the ${worldTolerance.toExponential(3)} the reader can account for`]),
    ...(aliasPosedWorst > worldTolerance
      ? []
      : [`predicted from the number the bone was POSED at, the ${outside} cell(s) outside the circle are off by only ${aliasPosedWorst.toExponential(3)} — the absence names nothing, because both readings pose the same`]),
    ...(worldPlantMoved > 0
      ? []
      : ['the later slider left at the format default moved no cell of the world grid, so this comparison is one that plant is blind to']),
  ];
  const worldHeld = worldRowsSaid.length === 0;
  say(
    'PS133_TWO_WORLD_READING_SLIDERS_COMPOSE_AS_THE_LOCAL_ONES_DO_AND_A_CELL_OUTSIDE_THE_CIRCLE_IS_NAMED',
    worldHeld,
    probeDetail(
      worldHeld,
      worldRowsSaid,
      `${worldCells.length} cells of two \`local: false\` dials — a world \`rotate\` over ${SLIDER_WORLD[0].dial.from.toFixed(3)}°..` +
        `${dialTop(SLIDER_WORLD[0].dial).toFixed(3)}° (inside the circle, and past 180° where the wrap term lands) and a world ` +
        `\`x\` off a bone at y = ${SLIDER_WORLD_BONE_Y[1]} — are the same closed-form sum, worst ${worldWorst.toExponential(3)} ` +
        `against a derived reader bound of ${worldTolerance.toExponential(3)} (wrap ${SLIDER_WRAP_RESIDUE.toExponential(3)}°, root shear ` +
        `${(MathUtils.radDeg * SLIDER_ROOT_SHEAR).toExponential(3)}°) and ABOVE the ${worldFloor.toExponential(3)} float64 floor. ` +
        `The same two mappings read \`local: true\` are off by ${localWorst.toExponential(3)} — so the bound is the reader's and not slack. ` +
        `⚠️ NAMED ABSENCE — ${outside} further cell(s) put the yaw bone one whole turn below its own range, at ` +
        `${aliasRows[0][0].toFixed(3)}°..${aliasRows[aliasRows.length - 1][0].toFixed(3)}°, which \`FromRotate\` cannot return: each is read as ` +
        `its value mod 360 and poses as that cell instead, to ${aliasReadWorst.toExponential(3)}, while the reading the number ` +
        `asks for would be off by ${aliasPosedWorst.toExponential(3)}. The plant, on the same grid: the later slider at the ` +
        `format default moves ${worldPlantMoved} of ${worldPlantCells.length} cells`,
      (count) => `${count} clause(s) of the world-reading measurement did not hold:`,
    ),
    'issue #644 item 2: every slider in `PS128`\'s grid is `local: true`, and the world form is a different reader with ' +
      'a family of its own (`PS34`–`PS46`, the circle a `rotate` dial has to stay inside). Two things were unmeasured ' +
      'and they are opposite in kind: whether the COMPOSITION is still the sum (it is), and what the circle does to a ' +
      'grid whose cells leave it (they alias — the dial one turn away is not a second position, it is the same one). ' +
      'The alias is published as a named absence rather than skipped, because a cell a gate silently drops is a cell ' +
      'nobody knows was not measured',
  );

  // =========================================================================
  // 3. more than two dials (#644 item 3)
  // =========================================================================
  //
  // ⭐ **Why three is not two plus one.** A non-additive slider in the MIDDLE of
  // three is a state no two-dial rig has: it erases everything before it and is
  // then added to by everything after it, so the pose is neither the sum nor
  // the last dial alone. The cube measures that as its own closed form — the
  // same arithmetic with the weights of the erased dials set to 0 — rather than
  // as "something moved".
  //
  // 📐 **The density, and why.** 5 x 6 x 7 = 210 readings, each axis from the
  // bottom of its own mapping to the top: every axis carries its two endpoints
  // and three or more points strictly inside, the three lengths are pairwise
  // different over different spans so no cell's triple of times repeats
  // another's, and the total is larger than the 99 of the two-dial grid — the
  // third dial is not measured more thinly than the pair was.
  const SLIDER_ROLL_ROTATE = -18;
  const SLIDER_ROLL_X = 7;
  const SLIDER_TRIO: ComposedDial[] = [
    { name: 'yaw', bone: 'yaw-dial', property: 'rotate', dial: GRID_YAW, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 4 },
    { name: 'pitch', bone: 'pitch-dial', property: 'rotate', dial: GRID_PITCH, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 5 },
    { name: 'roll', bone: 'roll-dial', property: 'rotate', dial: { from: 10, to: 0, scale: 0.005 }, rotate: SLIDER_ROLL_ROTATE, x: SLIDER_ROLL_X, steps: 6 },
  ];
  const trioFloor = dialFloatFloor(SLIDER_TRIO);
  const trioRows = composedRows(SLIDER_TRIO);
  const trioAxes = SLIDER_TRIO.map((dial) => dialSamples(dial.dial, dial.steps));
  const trioCorner = (cell: ComposedCell): boolean =>
    cell.at.every((value, i) => value === trioAxes[i][0] || value === trioAxes[i][trioAxes[i].length - 1]);
  const trioGate = gateDials(SLIDER_TRIO);
  const trioCells = composedSweep(buildDialRig(SLIDER_TRIO), SLIDER_TRIO, trioRows);
  const trioOff = trioCells.filter((cell) => composedError(cell) > trioFloor);
  // Plant 1: the MIDDLE slider at the format default. Its own closed form is
  // the same sum with the weights of every dial before it set to 0.
  const middleData = buildDialRig(SLIDER_TRIO, [{}, { additive: false }, {}]);
  const middleAsErasing = composedSweep(middleData, SLIDER_TRIO, trioRows, [0, 1, 1]);
  const middleAsSum = composedSweep(middleData, SLIDER_TRIO, trioRows);
  const middleOff = middleAsErasing.filter((cell) => composedError(cell) > trioFloor);
  const middleMoved = middleAsSum.filter((cell) => composedError(cell) > trioFloor);
  // Plant 2: an easing on the middle animation, which every corner of the cube
  // reads as correct — `PS129`'s argument, one dimension up.
  const easedCells = composedSweep(buildDialRig(SLIDER_TRIO, [], 'pitch'), SLIDER_TRIO, trioRows);
  const easedMoved = easedCells.filter((cell) => composedError(cell) > trioFloor);
  const easedCorners = easedMoved.filter(trioCorner);
  const trioSaid: string[] = [
    ...(trioGate.failures.length === 0 && trioGate.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET')
      ? []
      : [`the three-dial fixture does not gate green: ${trioGate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
    ...trioOff.slice(0, 3).map((cell) => composedSays(SLIDER_TRIO, cell)),
    ...(middleOff.length === 0
      ? []
      : [`with the middle slider at the format default the cube is not the erasing arithmetic either — ${middleOff.length} of ${middleAsErasing.length} cells: ${composedSays(SLIDER_TRIO, worstComposedCell(middleAsErasing))}`]),
    ...(middleMoved.length > 0
      ? []
      : ['the middle slider left at the format default moved no cell of the cube, so this comparison is one that plant is blind to']),
    ...(easedMoved.length > 0
      ? []
      : ['an easing on the middle dial\'s own animation moved no cell of the cube, so the interior of a cube is measuring nothing a corner does not']),
    ...(easedCorners.length === 0
      ? []
      : [`the easing plant moved ${easedCorners.length} of the cube's corners, and the whole reason it is here is that a bezier meets its chord at both ends`]),
  ];
  const trioHeld = trioSaid.length === 0;
  say(
    'PS134_THREE_ADDITIVE_SLIDERS_ARE_THE_SAME_SUM_AND_A_NON_ADDITIVE_ONE_IN_THE_MIDDLE_IS_A_SHAPE_TWO_CANNOT_MAKE',
    trioHeld,
    probeDetail(
      trioHeld,
      trioSaid,
      `${trioAxes.map((axis) => axis.length).join(' x ')} = ${trioCells.length} readings of three dials, each from the bottom of ` +
        `its own mapping to the top: flag rotate and flag x are the closed-form sum at every one of them, worst ` +
        `${composedError(worstComposedCell(trioCells)).toExponential(3)} against a float64 floor of ${trioFloor.toExponential(3)} and a ` +
        `float32 emit bound of ${dialEmitBound(SLIDER_TRIO).toExponential(3)}. The two plants: the MIDDLE slider at the format ` +
        `default moves ${middleMoved.length} of ${middleAsSum.length} cells away from the sum and lands on the erasing ` +
        `arithmetic — the first dial dead, the third still adding — at every one of them to ` +
        `${composedError(worstComposedCell(middleAsErasing)).toExponential(3)}; an \`"ease": "${GRID_EASE}"\` on that same middle animation moves ` +
        `${easedMoved.length} of ${easedCells.length} cells and ${easedCorners.length} of the cube's ${trioRows.filter((at) => at.every((value, i) => value === trioAxes[i][0] || value === trioAxes[i][trioAxes[i].length - 1])).length} corners`,
      (count) => `${count} reading(s) of the cube are not the arithmetic:`,
    ),
    'issue #644 item 3: the sum over two says nothing about three until it is posed, and the card names the reason — a ' +
      'parameter face is `angle x angle x breath` rather than two axes. What three can state and two cannot is the ' +
      'middle plant: at the format default a middle slider is neither the sum nor the last dial alone, and the ' +
      'arithmetic it lands on names which dials are dead. That is measured as its own closed form rather than as a ' +
      'difference, so the control says what the rig DOES and not only that it changed',
  );

  return {
    SLIDER_BONES, dialConstraint, composedRows, dialShare, skeletonPosedAt, dialFloatFloor, gateDials,
    buildDialRig, composedSweep, composedError, mappedDialTime, composedSays, worstComposedCell,
    dialMotion, SLIDER_ROOT_SHEAR, SLIDER_WRAP_RESIDUE, poseDialProperty, SLIDER_ROLL_ROTATE,
    SLIDER_ROLL_X, dialEmitBound,
  };
}
