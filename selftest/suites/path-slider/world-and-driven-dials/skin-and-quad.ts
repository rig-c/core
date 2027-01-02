import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { compile } from '../../../../src/compile.ts';
import { posableFromText } from '../../../../src/render.ts';
import { writeProbeRig } from '../../../support/probe-rig.ts';
import { Skeleton, Physics, type SkeletonData } from '@esotericsoftware/spine-core';
import { probeDetail } from '../../../support/report.ts';
import { PROBE_BLOCK_ONLY_SKIN } from '../../../support/timeline-pose-probes.ts';
import { validate, threadedModel } from '../../../support/supplier-journal.ts';
import type { createContext } from '../context.ts';
import type { runGrid } from '../grid.ts';
import type { runDials, ComposedDial, ComposedCell } from '../dials.ts';
import type { ResidualReadersContext } from './readers.ts';

export function runSkinAndQuad(
  { say }: ReturnType<typeof createContext>,
  {
    GRID_YAW_ROTATE, GRID_YAW_X, GRID_PITCH_ROTATE, GRID_PITCH_X, GRID_YAW, GRID_PITCH,
    GRID_EASE, dialSamples,
  }: ReturnType<typeof runGrid>,
  {
    dialConstraint, dialMotion, dialFloatFloor, composedRows, composedSweep,
    composedError, worstComposedCell, composedSays, dialShare,
    poseDialProperty, SLIDER_ROLL_ROTATE, SLIDER_ROLL_X, dialEmitBound,
  }: ReturnType<typeof runDials>,
  { RESIDUAL_BONES, residualBuild, residualGate }: ResidualReadersContext,
): void {
  // =========================================================================
  // 4. `skinRequired` sliders under a skin switch — A40's second exclusion (#652 item 3)
  // =========================================================================
  //
  // 🚨 `A40` has three shapes it deliberately stays silent about, and one of
  // them is a pair of `skinRequired` sliders no skin activates together. That
  // silence was reasoned rather than posed: nothing here had ever switched a
  // skin and read the bone back. What the card asks is what the excluded case
  // actually DOES.
  //
  // ⭐ It does three different things, and the third is the one nobody names.
  // `Skeleton.updateCache` leaves a `skinRequired` constraint inactive unless
  // the current skin lists it, so under a skin that lists one, the pose is that
  // slider ALONE at its own closed form — however the other one is flagged —
  // and under a skin that lists NEITHER, every dial on the rig is dead and the
  // bone sits at its setup pose with both dials turned to their tops.
  //
  // 🔒 The plant is the exclusion itself: the same two sliders listed in ONE
  // skin overlap, and `A40` has to refuse them by name. Without that half this
  // would be a control over a rig where the flags happen not to matter.
  const SKIN_DIALS: ComposedDial[] = [
    { name: 'yaw', bone: 'yaw-dial', property: 'rotate', dial: GRID_YAW, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 8 },
    { name: 'pitch', bone: 'pitch-dial', property: 'rotate', dial: GRID_PITCH, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10 },
  ];
  /** The two named skins and what each one switches on — the whole of what this control varies. */
  const skinRun = (members: Record<string, string[]>): { data: SkeletonData; report: ReturnType<typeof validate> } => {
    const skins: Record<string, unknown> = { default: PROBE_BLOCK_ONLY_SKIN };
    for (const [name, sliders] of Object.entries(members)) {
      skins[name] = {
        attachments: { marker: { marker: { image: 'marker.png' } } },
        ...(sliders.length > 0 ? { slider: sliders } : {}),
      };
    }
    const dirs = writeProbeRig({
      bones: RESIDUAL_BONES,
      skins,
      // The later slider is left at the format default deliberately: if these two
      // ever met, A40 would have something to say, and it says nothing.
      constraints: [dialConstraint(SKIN_DIALS[0], { skin: true }), dialConstraint(SKIN_DIALS[1], { skin: true, additive: false })],
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(dialMotion(SKIN_DIALS), null, 2)}\n`);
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
  const skinRows = composedRows(SKIN_DIALS);
  const skinFloor = dialFloatFloor(SKIN_DIALS);
  /** The same sweep `composedSweep` takes, with a skin chosen first and one weight per dial. */
  const skinSweep = (data: SkeletonData, skin: string, weights: number[]): ComposedCell[] => {
    const setup = data.findBone('flag')!.setupPose;
    return skinRows.map((at) => {
      const skeleton = new Skeleton(data);
      skeleton.setSkin(skin);
      skeleton.setupPose();
      for (const [i, dial] of SKIN_DIALS.entries()) poseDialProperty(skeleton, dial.bone, dial.property, at[i]);
      skeleton.update(0);
      skeleton.updateWorldTransform(Physics.update);
      const flag = skeleton.bones.find((bone) => bone.data.name === 'flag')!.appliedPose;
      const share = SKIN_DIALS.map((dial, i) => weights[i] * dialShare(at[i], dial));
      return {
        at,
        rotate: flag.rotation,
        x: flag.x,
        wantRotate: setup.rotation + SKIN_DIALS.reduce((sum, dial, i) => sum + share[i] * dial.rotate, 0),
        wantX: setup.x + SKIN_DIALS.reduce((sum, dial, i) => sum + share[i] * dial.x, 0),
      };
    });
  };
  const apart = skinRun({ calm: ['yaw'], tense: ['pitch'] });
  const together = skinRun({ calm: ['yaw', 'pitch'], tense: [] });
  const SKIN_EXPECTED: Array<[string, number[]]> = [
    ['calm', [1, 0]],
    ['tense', [0, 1]],
    ['default', [0, 0]],
  ];
  const skinProbes: string[] = [
    ...(apart.report.failures.length === 0
      ? []
      : [`two sliders no skin activates together do not gate green: ${apart.report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
    ...(apart.report.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET')
      ? []
      : ['A40 did not RUN on the disjoint rig, so its silence there is an absence rather than a comparison']),
    ...SKIN_EXPECTED.flatMap(([skin, weights]) => {
      const cells = skinSweep(apart.data, skin, weights);
      const off = cells.filter((cell) => composedError(cell) > skinFloor);
      return off.length === 0 ? [] : [`skin "${skin}" — ${off.length} of ${cells.length} cells: ${composedSays(SKIN_DIALS, worstComposedCell(cells))}`];
    }),
    // The vacuity clause: two dials that posed the same would make every reading
    // above true whichever slider the skin switched on.
    ...(skinSweep(apart.data, 'calm', [0, 1]).filter((cell) => composedError(cell) > skinFloor).length > 0
      ? []
      : ['the two dials pose identically on this grid, so "the skin decides which one runs" is a sentence about nothing']),
    ...(together.report.failures.some((one) => one.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET')
      ? []
      : [
          'the same two sliders listed in ONE skin are not refused by A40, so the exclusion above is not what is keeping it quiet — it said ' +
            `[${together.report.failures.map((f) => f.assertion).join(', ') || 'nothing'}]`,
        ]),
    ...(skinSweep(together.data, 'calm', [0, 1]).filter((cell) => composedError(cell) > skinFloor).length === 0
      ? []
      : ['under the skin that lists both, the pose is not the later slider alone either, so the refusal and the pose disagree']),
  ];
  const skinHeld = skinProbes.length === 0;
  say(
    'PS141_TWO_SKIN_REQUIRED_SLIDERS_NO_SKIN_ACTIVATES_TOGETHER_POSE_ONE_DIAL_EACH_AND_NONE_AT_ALL_UNDER_A_THIRD_SKIN',
    skinHeld,
    probeDetail(
      skinHeld,
      skinProbes,
      `two \`skinRequired\` sliders, the later one at the format default, over ${skinRows.length} cells of both dials under ` +
        `each of ${SKIN_EXPECTED.length} skins: under "calm" the pose is the first dial's own closed form, under "tense" the second's, ` +
        'and under the default skin — which lists neither — both dials are dead and the bone holds its setup pose with ' +
        'both of them turned to the top of their ranges. A40 RAN on that rig and refused nothing, which is its second ' +
        'exclusion working; the same two sliders listed in ONE skin are refused by name, and there the pose is the ' +
        'later slider alone because that is what the format default does',
      (count) => `${count} reading(s) of a skin-switched pair are not the rule:`,
    ),
    'issue #652 item 3: A40 states three shapes it must stay silent about and this is the only one nothing had posed — ' +
      'the silence stood on reading `Skeleton.updateCache` rather than on a bone anybody read back. What a face author ' +
      'needs from it is not the silence but the third state: a skin that switches on NEITHER dial leaves the whole ' +
      'axis dead with a green gate over it, which looks exactly like a rig whose sliders do not work. The plant is the ' +
      'exclusion itself, so the control cannot pass on a validator that had simply stopped refusing anything',
  );

  // =========================================================================
  // 5. four dials (#652 item 3)
  // =========================================================================
  //
  // 📐 **The density, and why.** `PS134` argues three axes at 5 x 6 x 7; a
  // fourth axis keeps every one of that argument's three reasons and adds
  // nothing to them, so the only question is whether the sum survives one more
  // term. Each axis runs from the bottom of its own mapping to the top with its
  // two endpoints and three or more points strictly inside, the four lengths
  // are pairwise different over different spans so no cell's quadruple of times
  // repeats another's, and the total is larger than the cube's — a fourth dial
  // is not measured more thinly than the third was.
  //
  // ⭐ What four states and three cannot is the same middle plant one term
  // longer: a non-additive slider at index 1 erases the dial before it and is
  // then added to by BOTH dials after it, so the surviving arithmetic names
  // which dials are dead rather than merely differing from the sum.
  const QUAD_BREATH_ROTATE = 9;
  const QUAD_BREATH_X = -5;
  const QUAD_DIALS: ComposedDial[] = [
    { name: 'yaw', bone: 'yaw-dial', property: 'rotate', dial: GRID_YAW, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 4 },
    { name: 'pitch', bone: 'pitch-dial', property: 'rotate', dial: GRID_PITCH, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 5 },
    { name: 'roll', bone: 'roll-dial', property: 'rotate', dial: { from: 10, to: 0, scale: 0.005 }, rotate: SLIDER_ROLL_ROTATE, x: SLIDER_ROLL_X, steps: 6 },
    { name: 'breath', bone: 'breath-dial', property: 'rotate', dial: { from: -8, to: 0, scale: 0.04 }, rotate: QUAD_BREATH_ROTATE, x: QUAD_BREATH_X, steps: 7 },
  ];
  const quadFloor = dialFloatFloor(QUAD_DIALS);
  const quadRows = composedRows(QUAD_DIALS);
  const quadAxes = QUAD_DIALS.map((dial) => dialSamples(dial.dial, dial.steps));
  const quadCorner = (cell: ComposedCell): boolean =>
    cell.at.every((value, i) => value === quadAxes[i][0] || value === quadAxes[i][quadAxes[i].length - 1]);
  const quadGate = residualGate(QUAD_DIALS);
  const quadCells = composedSweep(residualBuild(QUAD_DIALS), QUAD_DIALS, quadRows);
  const quadOff = quadCells.filter((cell) => composedError(cell) > quadFloor);
  const quadMiddleData = residualBuild(QUAD_DIALS, [{}, { additive: false }, {}, {}]);
  const quadAsErasing = composedSweep(quadMiddleData, QUAD_DIALS, quadRows, [0, 1, 1, 1]);
  const quadAsSum = composedSweep(quadMiddleData, QUAD_DIALS, quadRows);
  const quadEased = composedSweep(residualBuild(QUAD_DIALS, [], 'roll'), QUAD_DIALS, quadRows);
  const quadEasedMoved = quadEased.filter((cell) => composedError(cell) > quadFloor);
  const quadCorners = quadRows.filter((at) => at.every((value, i) => value === quadAxes[i][0] || value === quadAxes[i][quadAxes[i].length - 1]));
  const quadProbes: string[] = [
    ...(quadGate.failures.length === 0 && quadGate.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET')
      ? []
      : [`the four-dial fixture does not gate green: ${quadGate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ') || 'A40 did not run on it'}`]),
    ...quadOff.slice(0, 3).map((cell) => composedSays(QUAD_DIALS, cell)),
    ...(quadAsErasing.filter((cell) => composedError(cell) > quadFloor).length === 0
      ? []
      : [
          `with the slider at index 1 at the format default the grid is not the erasing arithmetic either — ` +
            `${quadAsErasing.filter((cell) => composedError(cell) > quadFloor).length} of ${quadAsErasing.length} cells: ${composedSays(QUAD_DIALS, worstComposedCell(quadAsErasing))}`,
        ]),
    ...(quadAsSum.filter((cell) => composedError(cell) > quadFloor).length > 0
      ? []
      : ['the slider at index 1 left at the format default moved no cell, so this comparison is one that plant is blind to']),
    ...(quadEasedMoved.length > 0
      ? []
      : ['an easing on the third dial\'s own animation moved no cell, so the interior of this grid is measuring nothing a corner does not']),
    ...(quadEasedMoved.filter(quadCorner).length === 0
      ? []
      : [`the easing plant moved ${quadEasedMoved.filter(quadCorner).length} of the grid's ${quadCorners.length} corners, and the whole reason it is here is that a bezier meets its chord at both ends`]),
  ];
  const quadHeld = quadProbes.length === 0;
  say(
    'PS142_FOUR_ADDITIVE_SLIDERS_ARE_THE_SAME_SUM_AND_A_NON_ADDITIVE_ONE_AMONG_THEM_STILL_NAMES_WHICH_DIALS_ARE_DEAD',
    quadHeld,
    probeDetail(
      quadHeld,
      quadProbes,
      `${quadAxes.map((axis) => axis.length).join(' x ')} = ${quadCells.length} readings of four dials, each from the bottom of ` +
        `its own mapping to the top: flag rotate and flag x are the closed-form sum at every one of them, worst ` +
        `${composedError(worstComposedCell(quadCells)).toExponential(3)} against a float64 floor of ${quadFloor.toExponential(3)} and a ` +
        `float32 emit bound of ${dialEmitBound(QUAD_DIALS).toExponential(3)}. The two plants: the slider at index 1 at the format ` +
        `default moves ${quadAsSum.filter((cell) => composedError(cell) > quadFloor).length} of ${quadAsSum.length} cells away from the sum and lands on the ` +
        `erasing arithmetic — the first dial dead, the third and fourth still adding — to ` +
        `${composedError(worstComposedCell(quadAsErasing)).toExponential(3)}; an \`"ease": "${GRID_EASE}"\` on the third dial's animation moves ` +
        `${quadEasedMoved.length} of ${quadEased.length} cells and ${quadEasedMoved.filter(quadCorner).length} of the grid's ${quadCorners.length} corners`,
      (count) => `${count} reading(s) of the four-dial grid are not the arithmetic:`,
    ),
    'issue #652 item 3: #644 stopped at three and named "more than three dials" as untouched, which is a real gap only ' +
      'if a fourth term can behave differently from a third. It cannot, and saying so needs the measurement rather ' +
      'than the induction — a parameter face is where a consumer will actually put four, and the arithmetic that ' +
      'holds for three holding for four is the whole of what lets them. The erasing plant is what keeps this from ' +
      'being an assertion about a rig where every flag is already right',
  );
}
