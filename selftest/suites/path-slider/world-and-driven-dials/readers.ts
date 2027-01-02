import { writeProbeRig } from '../../../support/probe-rig.ts';
import { MathUtils, type SkeletonData } from '@esotericsoftware/spine-core';
import { probeDetail } from '../../../support/report.ts';
import { gateProbe } from '../../../support/gate-probe.ts';
import { timelinePosable } from '../../../support/timeline-pose-probes.ts';
import { type validate } from '../../../support/supplier-journal.ts';
import type { createContext } from '../context.ts';
import type { runGrid } from '../grid.ts';
import type { runDials, ComposedDial } from '../dials.ts';
import type { runTargets } from '../shared-targets.ts';

export function runResidualReaders(
  { say }: ReturnType<typeof createContext>,
  { dialTop, GRID_DURATION, GRID_YAW_ROTATE, GRID_YAW_X, GRID_PITCH_ROTATE, GRID_PITCH_X }: ReturnType<typeof runGrid>,
  {
    dialConstraint, dialMotion, SLIDER_ROOT_SHEAR, dialFloatFloor, SLIDER_WRAP_RESIDUE,
    composedRows, composedSweep, composedError, worstComposedCell, composedSays,
  }: ReturnType<typeof runDials>,
  { SLIDER_KIND_BONES }: ReturnType<typeof runTargets>,
) {
  /** Where the flag's sibling sits, stated ONCE so a bone kind's setup and the rig spec cannot disagree. */
  const VANE_PLACE = { x: 24, y: 0 };
  /**
   * The bones every control below shares.
   *
   * 🚨 `turn-a` and `turn-b` are TURNED, and that is the whole reason they
   * exist: a world `scaleX` reading is `sqrt(a² + c²)`, and on a bone at
   * rotation 0 that is `|scaleX|` EXACTLY — the root's own shear enters `a`
   * multiplied by the bone's own sine, which is zero there. A residue that is
   * not measurable on the fixture is a bound nobody can check.
   */
  const RESIDUAL_BONES = [
    ...SLIDER_KIND_BONES,
    { name: 'turn-a', parent: 'root', x: 10, y: 0, rotation: 40 },
    { name: 'turn-b', parent: 'root', x: 30, y: 0, rotation: 25 },
    { name: 'breath-dial', parent: 'root', x: -60, y: 0 },
    { name: 'vane', parent: 'root', x: VANE_PLACE.x, y: VANE_PLACE.y, length: 16 },
    { name: 'rider', parent: 'root', x: 0, y: 0, length: 20 },
  ];
  /** `buildDialRig` and `gateDials` one bone list over, for the controls that need a turned dial or a fourth one. */
  const residualBuild = (
    dials: ComposedDial[],
    patches: Array<Record<string, unknown>> = [],
    eased?: string,
  ): SkeletonData =>
    timelinePosable(
      writeProbeRig({ bones: RESIDUAL_BONES, constraints: dials.map((dial, i) => dialConstraint(dial, patches[i] ?? {})) }),
      dialMotion(dials, eased),
    ).data;
  const residualGate = (dials: ComposedDial[]): ReturnType<typeof validate> =>
    gateProbe(
      writeProbeRig({ bones: RESIDUAL_BONES, constraints: dials.map((dial) => dialConstraint(dial)) }),
      dialMotion(dials),
    );

  // =========================================================================
  // 1. the four `local: false` readers #644 did not reach (#652 item 1)
  // =========================================================================
  //
  // 🚨 `PS133` posed world `rotate` and world `x`. The other four are the ones
  // whose mapping the guide calls non-affine — `sqrt` for the two scales, a
  // difference of two `atan2` calls for `shearY` — and the question the card
  // asks is what that does to the BOUND.
  //
  // ⭐ Measured, it does nothing to the bound and everything to the DOMAIN. A
  // `sqrt` is not a curve in the reading: `sqrt(a² + c²)` with the driven field
  // in both terms is `|value|`, so the negative half of a world scale axis is
  // not a second half — it is the positive half again, which is the circle's own
  // shape one reader over. `shearY` folds the same way at 360°, at a seam that
  // moves with the bone's orientation. So each residue below is still ONE
  // float32-π term, derived from the runtime's published constants:
  //
  //   * `y` — `worldY = parent.c × X + parent.d × Y + parent.worldY`, and the
  //     root's `c` is `sinDeg(0)`, which is 0 exactly, while its `d` is
  //     `sinDeg(90)`, which is short of 1 by that constant's own residue;
  //   * `scaleX` / `scaleY` — the root's `b` enters through the bone's own sine
  //     and cosine, each at most 1, so one root-shear per unit of scale;
  //   * `shearY` — TWO `atan2` readings, each perturbed by at most the root's
  //     shear in radians, so two of that term in degrees.
  const WORLD_RESIDUE: Record<'y' | 'scaleX' | 'scaleY' | 'shearY', (span: number) => number> = {
    y: (span) => span * Math.abs(1 - MathUtils.sinDeg(90)),
    scaleX: (span) => span * SLIDER_ROOT_SHEAR,
    scaleY: (span) => span * SLIDER_ROOT_SHEAR,
    shearY: () => 2 * MathUtils.radDeg * SLIDER_ROOT_SHEAR,
  };
  type WorldResidualProperty = keyof typeof WORLD_RESIDUE;
  interface WorldResidualDial extends ComposedDial {
    property: WorldResidualProperty;
  }
  /** The largest magnitude this dial's own range asks the reader for — from the mapping, not from a sweep. */
  const readerSpan = (dial: ComposedDial): number => Math.max(Math.abs(dial.dial.from), Math.abs(dialTop(dial.dial)));
  /** The reading residue carried through each dial's mapping and ramp, per property, summed — `PS133`'s shape with this card's four readers in it. */
  const residualWorldBound = (dials: WorldResidualDial[]): number =>
    Math.max(
      ...(['rotate', 'x'] as const).map((field) =>
        dials.reduce(
          (sum, dial) =>
            sum + (WORLD_RESIDUE[dial.property](readerSpan(dial)) * Math.abs(dial.dial.scale) * Math.abs(dial[field])) / GRID_DURATION,
          0,
        ),
      ),
    ) + dialFloatFloor(dials);

  /**
   * One pair, the axis whose reader folds, and the axis that has to prove the
   * fold is the reader's.
   *
   * `move` is the displacement applied to one axis of the grid and `back` is
   * what the reader returns for the displaced value. Applied to the FOLDING
   * axis, the cells have to stay inside the bound; applied to the other axis of
   * the same pair, the same pair of functions has to be far outside it — without
   * that half, "it aliases" is a sentence about a rig where the dial does
   * nothing.
   */
  interface WorldFold {
    what: string;
    folds: number;
    control: number;
    move: (value: number) => number;
    back: (value: number) => number;
    /** True when the displaced reading crosses the reader's `atan2` branch, which costs ONE more float32-π term than an in-range cell does. */
    wraps: boolean;
  }
  /** The in-range bound plus that branch term, carried through the folding dial's own mapping — derived, not widened. */
  const residualFoldBound = (dials: WorldResidualDial[], fold: WorldFold): number =>
    residualWorldBound(dials) +
    (fold.wraps
      ? Math.max(
          ...(['rotate', 'x'] as const).map(
            (field) => (SLIDER_WRAP_RESIDUE * Math.abs(dials[fold.folds].dial.scale) * Math.abs(dials[fold.folds][field])) / GRID_DURATION,
          ),
        )
      : 0);
  const WORLD_RESIDUAL_PAIRS: Array<{ dials: [WorldResidualDial, WorldResidualDial]; fold: WorldFold }> = [
    {
      dials: [
        { name: 'yaw', bone: 'yaw-dial', property: 'y', dial: { from: 0, to: 0, scale: 0.02 }, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 8, local: false },
        { name: 'pitch', bone: 'turn-b', property: 'scaleX', dial: { from: 1, to: 0, scale: 0.5 }, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10, local: false },
      ],
      fold: {
        what: 'a world scale reading is `sqrt(a² + c²)`, so the dial negated reads its own magnitude',
        folds: 1,
        control: 0,
        move: (value) => -value,
        back: (value) => Math.abs(value),
        wraps: false,
      },
    },
    {
      dials: [
        { name: 'yaw', bone: 'turn-a', property: 'scaleY', dial: { from: 1, to: 0, scale: 0.25 }, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 8, local: false },
        { name: 'pitch', bone: 'turn-b', property: 'shearY', dial: { from: 0, to: 0, scale: 0.02 }, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10, local: false },
      ],
      fold: {
        what: 'a world `shearY` reading is a difference of two `atan2` calls, so a whole turn below the range reads as the range',
        folds: 1,
        control: 0,
        move: (value) => value - 360,
        back: (value) => value + 360,
        wraps: true,
      },
    },
  ];

  const residualReaderRows: string[] = [];
  const residualReaderSays: string[] = [];
  for (const { dials: pair, fold } of WORLD_RESIDUAL_PAIRS) {
    const dials: WorldResidualDial[] = [...pair];
    const rows = composedRows(dials);
    const floor = dialFloatFloor(dials);
    const bound = residualWorldBound(dials);
    const gate = residualGate(dials);
    const data = residualBuild(dials);
    const cells = composedSweep(data, dials, rows);
    const worst = composedError(worstComposedCell(cells));
    const label = `${pair[0].property} x ${pair[1].property}`;
    // The same two mappings and amplitudes read locally: the lower half of the bound.
    const twin = dials.map((dial) => ({ ...dial, local: true }));
    const twinWorst = composedError(worstComposedCell(composedSweep(residualBuild(twin), twin, rows)));
    // The fold, and the axis that has to refuse the same prediction.
    const displaced = (index: number): number[][] => rows.map((at) => at.map((value, i) => (i === index ? fold.move(value) : value)));
    const readBack = (index: number) => (at: number[]): number[] => at.map((value, i) => (i === index ? fold.back(value) : value));
    const foldedCells = composedSweep(data, dials, displaced(fold.folds), undefined, readBack(fold.folds));
    const controlCells = composedSweep(data, dials, displaced(fold.control), undefined, readBack(fold.control));
    const foldedWorst = composedError(worstComposedCell(foldedCells));
    const controlWorst = composedError(worstComposedCell(controlCells));
    // The plant, data: the later slider left at the format default, which has its
    // own closed form — the same sum with the first dial's weight set to 0.
    const plantData = residualBuild(dials, [{}, { additive: false }]);
    const plantAsErasing = composedSweep(plantData, dials, rows, [0, 1]);
    const plantAsSum = composedSweep(plantData, dials, rows);
    if (gate.failures.length > 0 || !gate.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET')) {
      residualReaderRows.push(
        `${label}: the fixture does not gate green, so every cell of it reads a rig the validator refuses: ` +
          `${gate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ') || 'A40 did not run on it'}`,
      );
    }
    for (const cell of cells.filter((one) => composedError(one) > bound).slice(0, 3)) {
      residualReaderRows.push(`${label} — ${composedSays(dials, cell)}, past the ${bound.toExponential(3)} the readers can account for`);
    }
    if (worst <= floor) {
      residualReaderRows.push(
        `${label}: the world readers cost this grid ${worst.toExponential(3)}, at or under the float64 floor of ` +
          `${floor.toExponential(3)} — the bound above is then satisfied by a fixture that never tests it`,
      );
    }
    if (twinWorst > floor) {
      residualReaderRows.push(
        `${label}: the same two mappings read \`local: true\` are off by ${twinWorst.toExponential(3)}, past the float64 floor ` +
          `of ${floor.toExponential(3)} — so the gap above is not the world reader's`,
      );
    }
    const folded = residualFoldBound(dials, fold);
    if (foldedWorst > folded) {
      residualReaderRows.push(
        `${label}: ${fold.what} — but predicted from what the reader returns the displaced cells are off by ` +
          `${foldedWorst.toExponential(3)}, past the ${folded.toExponential(3)} bound`,
      );
    }
    if (controlWorst <= folded) {
      residualReaderRows.push(
        `${label}: the SAME displacement on the \`${pair[fold.control].property}\` axis is off by only ` +
          `${controlWorst.toExponential(3)}, inside the bound — so this pair's fold is not a property of its reader and the clause above names nothing`,
      );
    }
    if (plantAsErasing.filter((cell) => composedError(cell) > bound).length > 0) {
      residualReaderRows.push(
        `${label}: with the later slider at the format default the grid is not the erasing arithmetic either — ` +
          `${composedSays(dials, worstComposedCell(plantAsErasing))}`,
      );
    }
    if (plantAsSum.filter((cell) => composedError(cell) > bound).length === 0) {
      residualReaderRows.push(`${label}: the later slider left at the format default moved no cell, so this comparison is one that plant is blind to`);
    }
    residualReaderSays.push(
      `${label} worst ${worst.toExponential(3)} over ${cells.length} cells against a derived reader bound of ${bound.toExponential(3)} ` +
        `(float64 floor ${floor.toExponential(3)}, the same two mappings read \`local: true\` ${twinWorst.toExponential(3)}); ` +
        `${displaced(fold.folds).length} displaced cell(s) of the \`${pair[fold.folds].property}\` axis read back at ` +
        `${foldedWorst.toExponential(3)} while the same displacement on \`${pair[fold.control].property}\` is ${controlWorst.toExponential(3)} away; ` +
        `the format default on the later slider moves ${plantAsSum.filter((cell) => composedError(cell) > bound).length} of ${plantAsSum.length} cells onto the erasing arithmetic`,
    );
  }
  const residualReadersHeld = residualReaderRows.length === 0;
  say(
    'PS138_THE_FOUR_WORLD_READERS_LEFT_COMPOSE_BY_THE_SAME_SUM_AND_THEIR_NON_AFFINE_HALF_IS_A_FOLD_RATHER_THAN_A_CURVE',
    residualReadersHeld,
    probeDetail(
      residualReadersHeld,
      residualReaderRows,
      `${WORLD_RESIDUAL_PAIRS.length} pairs of \`local: false\` dials — the four readers #644 did not reach, two per pair — ` +
        `each swept at ${composedRows([...WORLD_RESIDUAL_PAIRS[0].dials]).length} cells of its own two mappings: ${residualReaderSays.join('; ')}. ` +
        '⇒ the composition is the same closed-form sum, the residue is ONE float32-π term per reader derived from ' +
        '`sinDeg(90)` and `cosDeg(90)`, and what `sqrt` and the `atan2` window do is FOLD the axis rather than bend it — ' +
        'the displaced half is not unreachable, it poses as the half it aliases onto',
      (count) => `${count} clause(s) of the world-reading measurement did not hold:`,
    ),
    'issue #652 item 1: `PS133` posed two of the twelve `property` x `local` configurations under two dials and #644\'s ' +
      'own §10 named the four it left — the ones whose world mapping is not affine, which is the reason to expect ' +
      'something there. What was unmeasured is two things of opposite kind: whether the composition is still the sum ' +
      '(it is), and what the non-affinity costs. The second is the finding: it costs nothing in the bound and it ' +
      'takes away half the domain, so a squash axis authored through negative scale gets the mirror of the dial ' +
      'without a word from anything. Each pair carries its own negative control — the same displacement on the OTHER ' +
      'axis, which must not read back — because "it aliases" is unfalsifiable on a dial that moves nothing',
  );

  return { VANE_PLACE, RESIDUAL_BONES, residualBuild, residualGate };
}

export type ResidualReadersContext = ReturnType<typeof runResidualReaders>;
