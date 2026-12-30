import { type ProbeDirs, refusal } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { PATH_LENGTH_OPEN_VERTICES, PATH_RIG, pathMotion, PATH_MOVE, PATH_RIDE_CONSTRAINT } from '../../support/rig-fixture-variants.ts';
import { join } from 'node:path';
import { compile, editorNamesInOrder } from '../../../src/compile.ts';
import { PathAttachment, Skeleton, Physics, PathConstraint } from '@esotericsoftware/spine-core';
import { probeDetail } from '../../support/report.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import { runtimeCurveLengths, pathChainOf } from '../../support/path-curve-probes.ts';
import { skeletonDataFromText } from '../../../src/deformmeasure.ts';
import { PATH_LENGTH_CLOSED_VERTICES, readPathLengths, pathFloat } from './path-geometry.ts';
import type { createContext } from './context.ts';
import type { runBasics } from './path-and-refusals.ts';
import type { runNames, NamedBuild } from './attachment-names.ts';

export function runLengths(
  { say }: ReturnType<typeof createContext>,
  { pathAttachment }: ReturnType<typeof runBasics>,
  { emittedEntries, namedBuild, buildRows }: ReturnType<typeof runNames>,
): void {
  // --- PS185–PS190: a stated `lengths` is carried; an omitted one is measured on the runtime's geometry (#804) ---
  //
  // 🚨 **Measured on the branch point, through spine-core 4.3.13.** A path's
  // `lengths` was always re-measured and an authored one refused, and the
  // re-measure was wrong in two ways the unweighted fixtures above cannot see:
  // it blended weighted vertices through setup matrices that ignored bone scale,
  // shear and `inherit` — 0.752× `PathConstraint.curves` on the 50/50 probe
  // below — and it wrote `vertexCount / 3 - 1` entries on an open path where the
  // parser allocates, and the editor writes, `vertexCount / 3`. A third reading
  // is not a defect rigc can repair without posing, and `PS190` states it: the
  // runtime measures the pose its update order hands the path constraint, so a
  // constraint ordered before it moves the number, and rigc measures the
  // unconstrained setup pose.
  //
  // 🌱 Red-first on the branch point by DATA — the stated array was refused
  // (`PS185`, `PS188`, `PS189`), the weighted probe measured 0.752× (`PS186`),
  // and the open path carried one entry short of the parser (`PS187`).
  /** Two influences per vertex, 50/50: one plain bone, and one of a scaled, sheared bone or its `noRotationOrReflection` child. */
  const LENGTHS_BONES = [
    { name: 'root' },
    { name: 'near', parent: 'root', x: 30, y: -20, rotation: 15 },
    { name: 'far', parent: 'root', x: -40, y: 60, rotation: 40, scaleX: 2, scaleY: 1.5, shearX: 10 },
    { name: 'tip', parent: 'far', x: 20, y: 10, rotation: -25, scaleY: 0.5, inherit: 'noRotationOrReflection' },
    { name: 'rider', parent: 'root', length: 20 },
  ];
  /** The weighted probe path over `LENGTHS_BONES`, on the two shapes `PS67`/`PS68` already use. */
  const weightedTrack = (closed: boolean, extra: Record<string, unknown> = {}): Record<string, unknown> => {
    const flat = closed ? PATH_LENGTH_CLOSED_VERTICES : PATH_LENGTH_OPEN_VERTICES;
    return {
      type: 'path',
      ...(closed ? { closed: true } : {}),
      vertexCount: flat.length / 2,
      weights: Array.from({ length: flat.length / 2 }, (_, i) => [
        { bone: 'near', x: flat[2 * i] * 0.5, y: flat[2 * i + 1] * 0.5, weight: 0.5 },
        { bone: i % 2 === 0 ? 'far' : 'tip', x: flat[2 * i] * 0.25 + 10, y: flat[2 * i + 1] * 0.25 - 5, weight: 0.5 },
      ]),
      ...extra,
    };
  };
  const lengthsRig = (
    track: Record<string, unknown>,
    bones: Array<Record<string, unknown>> = LENGTHS_BONES,
    slotBone = 'root',
    constraints: Array<Record<string, unknown>> = [PATH_RIDE_CONSTRAINT],
  ): ProbeDirs =>
    writeProbeRig({
      bones,
      slots: [{ name: 'track', bone: slotBone, attachment: 'track' }],
      skins: { default: { track: { track } } },
      constraints,
    });
  /** What the file states for the one path, off the emitted text. */
  const emittedLengths = (build: NamedBuild): number[] | null => {
    const entry = emittedEntries(build.skeletonText).get('default/track/track');
    return Array.isArray(entry?.lengths) ? (entry.lengths as number[]) : null;
  };
  interface LengthsOracle {
    /** `PathConstraint.curves` off the posed build, `constantSpeed` forced on. */
    curves: number[];
    /** The same forward difference over the CLOSED chain of the posed world vertices — the editor's `vertexCount / 3` entries. */
    wrap: number[];
    /** `PathAttachment.lengths` as the parser loaded it. */
    loaded: number[];
  }
  /** Pose a build and read the path's measurement off the runtime — optionally with every constraint but `ride` removed first. */
  const lengthsOracle = (build: NamedBuild, onlyRide: boolean): LengthsOracle | string => {
    if (build.refused !== null) return `refused: ${build.refused}`;
    const data = skeletonDataFromText(build.skeletonText, build.atlasText);
    if (onlyRide) data.constraints = data.constraints.filter((c) => c.name === 'ride');
    let loaded: number[] = [];
    for (const skin of data.skins) {
      for (const entry of skin.getAttachments()) {
        if (!(entry.attachment instanceof PathAttachment)) continue;
        loaded = Array.from(entry.attachment.lengths);
        entry.attachment.constantSpeed = true;
      }
    }
    const posed = new Skeleton(data);
    posed.setupPose();
    posed.update(0);
    posed.updateWorldTransform(Physics.reset);
    const ride = posed.findConstraint('ride', PathConstraint);
    if (!ride) return 'the build carries no constraint "ride"';
    const path = ride.slot.appliedPose.attachment as PathAttachment;
    const world = new Array<number>(path.worldVerticesLength).fill(0);
    path.computeWorldVertices(posed, ride.slot, 0, path.worldVerticesLength, world, 0, 2);
    return { curves: Array.from(ride.curves), wrap: runtimeCurveLengths(pathChainOf(world, true)), loaded };
  };
  const LENGTHS_TOLERANCE = 1e-4;

  // -- PS185: a stated array is emitted as stated ----------------------------
  // Numbers a float32 holds exactly, and none the geometry measures, so the
  // only way to emit them is to carry them.
  const STATED_LENGTHS = [100.5, 250.25, 400.125, 612.0625];
  const statedBuild = namedBuild(lengthsRig(weightedTrack(false, { lengths: STATED_LENGTHS })));
  const statedTwice = namedBuild(lengthsRig(weightedTrack(false, { lengths: STATED_LENGTHS })));
  const unstatedBuild = namedBuild(lengthsRig(weightedTrack(false)));
  const statedOracle = lengthsOracle(statedBuild, false);
  const statedEmitted = emittedLengths(statedBuild);
  const unstatedEmitted = emittedLengths(unstatedBuild);
  const statedProbes = [
    ...buildRows(statedBuild, 'the stated weighted path'),
    ...(JSON.stringify(statedEmitted) === JSON.stringify(STATED_LENGTHS)
      ? []
      : [`the spec states lengths ${JSON.stringify(STATED_LENGTHS)} and the file carries ${JSON.stringify(statedEmitted)}`]),
    ...(statedBuild.skeletonText === statedTwice.skeletonText ? [] : ['two compiles of the same stated spec emit different files']),
    ...(typeof statedOracle === 'string'
      ? [`the runtime did not load it: ${statedOracle}`]
      : JSON.stringify(statedOracle.loaded) === JSON.stringify(STATED_LENGTHS)
        ? []
        : [`the parser loads lengths ${JSON.stringify(statedOracle.loaded)}, not the stated ${JSON.stringify(STATED_LENGTHS)}`]),
    ...(unstatedEmitted !== null && unstatedEmitted.every((n, i) => n !== STATED_LENGTHS[i])
      ? []
      : [`the same path with no lengths stated emits ${JSON.stringify(unstatedEmitted)}, which shares an entry with the stated array — the fixture cannot tell a carry from a measurement`]),
  ];
  const statedHeld = statedProbes.length === 0;
  say(
    'PS185_A_STATED_LENGTHS_IS_EMITTED_AS_STATED_AND_LOADED_AS_STATED_ON_A_WEIGHTED_OPEN_PATH',
    statedHeld,
    probeDetail(
      statedHeld,
      statedProbes,
      `a weighted open path stating lengths ${JSON.stringify(STATED_LENGTHS)} builds green, the file carries exactly ` +
        'that array twice over, and the parser loads it — where the same path stating none measures ' +
        `${JSON.stringify(unstatedEmitted)}`,
      (count) => `${count} thing(s) the stated array did not survive:`,
    ),
    'the file is the record of what was measured, and an export\'s `lengths` is the editor\'s measurement of a pose ' +
      'rigc cannot reproduce without posing (`PS190`). Re-deriving it moved the bones a `constantSpeed: false` path ' +
      'drives on both production rigs #804 was filed on; carrying it moved none',
  );

  // -- PS186: an omitted array on a weighted path is the runtime's own -------
  const weightedProbes: string[] = [];
  const weightedSaid: string[] = [];
  for (const closed of [false, true]) {
    const what = closed ? 'closed' : 'open';
    const build = closed ? namedBuild(lengthsRig(weightedTrack(true))) : unstatedBuild;
    const emitted = emittedLengths(build);
    const oracle = lengthsOracle(build, false);
    weightedProbes.push(...buildRows(build, `the ${what} weighted path`));
    if (typeof oracle === 'string' || emitted === null) {
      weightedProbes.push(`the ${what} weighted path: ${typeof oracle === 'string' ? oracle : 'no lengths emitted'}`);
      continue;
    }
    const entries = (closed ? PATH_LENGTH_CLOSED_VERTICES : PATH_LENGTH_OPEN_VERTICES).length / 6;
    if (emitted.length !== entries) weightedProbes.push(`the ${what} weighted path emits ${emitted.length} entry(ies) where the parser sizes ${entries}`);
    for (let i = 0; i < Math.min(emitted.length, oracle.wrap.length); i++) {
      const want = i < oracle.curves.length ? oracle.curves[i] : oracle.wrap[i];
      if (Math.abs(emitted[i] - want) > LENGTHS_TOLERANCE) {
        weightedProbes.push(
          `the ${what} weighted path's lengths[${i}] is ${emitted[i]} where ${i < oracle.curves.length ? 'PathConstraint.curves' : 'the closed chain over the posed world vertices'} ` +
            `measures ${want.toFixed(6)} — ${(emitted[i] / want).toFixed(4)}×`,
        );
      }
    }
    weightedSaid.push(`${what}: [${emitted.join(', ')}] against the runtime's [${oracle.wrap.map((n) => n.toFixed(4)).join(', ')}]`);
  }
  // The fixture has to be one the old matrices got wrong, or it proves nothing.
  const departsFromPlain = LENGTHS_BONES.filter(
    (b) => ('scaleX' in b && b.scaleX !== 1) || ('shearX' in b && b.shearX !== 0) || ('inherit' in b && b.inherit !== 'normal'),
  ).map((b) => b.name);
  if (departsFromPlain.length === 0) weightedProbes.push('no weight bone carries a scale, a shear or an inherit mode, so the fixture cannot see the defect');
  const weightedHeld = weightedProbes.length === 0;
  say(
    'PS186_AN_OMITTED_LENGTHS_ON_A_WEIGHTED_PATH_IS_THE_RUNTIMES_OWN_CURVES_THROUGH_SCALED_AND_INHERITING_BONES',
    weightedHeld,
    probeDetail(
      weightedHeld,
      weightedProbes,
      `every entry within ${LENGTHS_TOLERANCE} of PathConstraint.curves off the posed build (and the open path's last, ` +
        `of the closed chain over the same posed vertices), through [${departsFromPlain.join(', ')}] — ${weightedSaid.join('; ')}`,
      (count) => `${count} entr(ies) measured on a geometry the runtime does not build:`,
    ),
    '`PS67`/`PS68` extended to weights. The unweighted fixtures hang their path off the root, so the compiler\'s ' +
      'matrices never enter them; here every vertex is blended through a bone whose scale, shear or inheritance the ' +
      'setup transforms ignored until #804, which is how a production rig\'s weighted path came out 2.35× the runtime',
  );

  // -- PS187: `vertexCount / 3` entries on both shapes -----------------------
  const countProbes: string[] = [];
  const countSaid: string[] = [];
  for (const closed of [false, true]) {
    const what = closed ? 'closed path' : 'open path';
    const read = readPathLengths(closed);
    // `PathConstraint.computeWorldPositions:203-206`: the highest index the
    // constraint reads is `verticesLength / 6 - (closed ? 1 : 2)`, and one entry
    // short of it divides a traversal by a length the parser filled with 0.
    const highestRead = read.worldVerticesLength / 6 - (closed ? 1 : 2);
    const allocated = read.vertexCount / 3;
    if (read.emitted.length !== allocated) {
      countProbes.push(`${what}: rigc emitted ${read.emitted.length} entry(ies) where the parser allocates vertexCount / 3 = ${allocated}`);
    }
    if (read.emitted.length < highestRead + 1) {
      countProbes.push(`${what}: rigc emitted ${read.emitted.length} entry(ies) and PathConstraint reads lengths[${highestRead}]`);
    }
    const wrap = runtimeCurveLengths(pathChainOf(read.vertices, true));
    const last = read.emitted.length - 1;
    if (!closed && pathFloat(read.emitted[last]) !== pathFloat(wrap[wrap.length - 1])) {
      countProbes.push(
        `${what}: the trailing entry is ${read.emitted[last]} where the closed chain's cumulative is ` +
          `${wrap[wrap.length - 1]} (float ${pathFloat(wrap[wrap.length - 1])}) — the editor's own last entry`,
      );
    }
    countSaid.push(`${what}: ${read.emitted.length} = vertexCount / 3, reads up to lengths[${highestRead}]`);
  }
  const countHeld = countProbes.length === 0;
  say(
    'PS187_A_PATHS_LENGTHS_HAS_VERTEXCOUNT_OVER_3_ENTRIES_OPEN_OR_CLOSED_AND_THE_OPEN_TAIL_IS_THE_WRAP_AROUND_CURVE',
    countHeld,
    probeDetail(countHeld, countProbes, `${countSaid.join('; ')}; the open path's last entry is the closed chain's cumulative`),
    'the parser sizes the array `vertexCount / 3` on both shapes and the editor fills it, computing the wrap-around ' +
      'curve even for an open path (`gallery/ride` exported `2136.228` there). rigc wrote one entry fewer on an open ' +
      'path until #804 — read by nothing, and still not the file the editor writes. ⚠️ The clause that matters goes ' +
      'the other way: one entry short of what the constraint reads, and the traversal divides by the 0 the parser ' +
      'filled in',
  );

  // -- PS188: a stated array of the wrong count ------------------------------
  const countMotion = pathMotion(PATH_MOVE);
  const shortStated = refusal(pathAttachment({ lengths: [90, 180] }), countMotion);
  const longStated = refusal(pathAttachment({ lengths: [90, 180, 360, 400] }), countMotion);
  const rightStated = refusal(pathAttachment({ lengths: [90, 180, 360] }), countMotion);
  const wrongCountProbes = [
    ...(shortStated !== null && shortStated.includes('"lengths" has 2 entry(ies) where the parser sizes 3') && shortStated.includes('"track"')
      ? []
      : [`two entries on a nine-vertex open path: ${shortStated ?? 'the compile went through'}`]),
    ...(longStated !== null && longStated.includes('"lengths" has 4 entry(ies) where the parser sizes 3')
      ? []
      : [`four entries on a nine-vertex open path: ${longStated ?? 'the compile went through'}`]),
    ...(rightStated === null ? [] : [`three entries on a nine-vertex open path were refused: ${rightStated}`]),
  ];
  const wrongCountHeld = wrongCountProbes.length === 0;
  say(
    'PS188_A_STATED_LENGTHS_OF_THE_WRONG_COUNT_IS_REFUSED_WITH_BOTH_COUNTS',
    wrongCountHeld,
    probeDetail(wrongCountHeld, wrongCountProbes, `short: ${shortStated}; long: ${longStated}; three entries build`),
    'the parser copies whatever the file gives into an array it sized itself, so a short one leaves zeros the ' +
      'constraint reads as a curve\'s end and a long one grows the array past the geometry — both in silence. ' +
      'Trimming or padding would be a value the spec did not state, so the refusal names both counts',
  );

  // -- PS189: an entry that is not a finite cumulative length ----------------
  const decreasing = refusal(pathAttachment({ lengths: [90, 45, 360] }), countMotion);
  const negative = refusal(pathAttachment({ lengths: [-1, 180, 360] }), countMotion);
  const spelt = refusal(pathAttachment({ lengths: [90, '180', 360] }), countMotion);
  const entryProbes = [
    ...(decreasing !== null && decreasing.includes('"lengths"[1] is 45, below the 90 before it') ? [] : [`[90, 45, 360]: ${decreasing ?? 'the compile went through'}`]),
    ...(negative !== null && negative.includes('"lengths"[0] is -1, below 0') ? [] : [`[-1, 180, 360]: ${negative ?? 'the compile went through'}`]),
    // Since issue #890 the type walk names the spelt entry, before the path reader reads it.
    ...(spelt !== null && spelt.includes('lengths[1] is a string "180"; a number is required') ? [] : [`[90, "180", 360]: ${spelt ?? 'the compile went through'}`]),
  ];
  const entryHeld = entryProbes.length === 0;
  say(
    'PS189_A_STATED_LENGTHS_ENTRY_BELOW_ITS_PREDECESSOR_OR_NOT_A_FINITE_NUMBER_IS_REFUSED_BY_INDEX',
    entryHeld,
    probeDetail(entryHeld, entryProbes, `${decreasing}; ${negative}; ${spelt}`),
    'the array is cumulative, so an entry below the one before it is not a length on any pose, and a string the ' +
      'parser multiplies by the scale is NaN. Equal neighbours are left to `A33`, which refuses a zero-length curve ' +
      'where the runtime reads it',
  );

  // -- PS190: what rigc does NOT measure — the constrained pose --------------
  const constrainedBones = [
    { name: 'root' },
    { name: 'carrier', parent: 'root' },
    { name: 'target', parent: 'root', x: 10, rotation: 30, scaleX: 1.5, scaleY: 0.5 },
    { name: 'rider', parent: 'root', length: 20 },
  ];
  const follow = {
    name: 'follow',
    type: 'transform',
    bones: ['carrier'],
    source: 'target',
    properties: { rotate: { to: { rotate: {} } }, x: { to: { x: {} } }, scaleX: { to: { scaleX: {} } } },
  };
  const constrainedBuild = namedBuild(
    lengthsRig({ type: 'path', vertexCount: 12, vertices: PATH_LENGTH_OPEN_VERTICES }, constrainedBones, 'carrier', [follow, PATH_RIDE_CONSTRAINT]),
  );
  const constrainedEmitted = emittedLengths(constrainedBuild);
  const asPosed = lengthsOracle(constrainedBuild, false);
  const unconstrained = lengthsOracle(constrainedBuild, true);
  const constrainedProbes = [
    ...buildRows(constrainedBuild, 'the constrained path'),
    ...(typeof asPosed === 'string' ? [`posed: ${asPosed}`] : []),
    ...(typeof unconstrained === 'string' ? [`unconstrained: ${unconstrained}`] : []),
  ];
  if (typeof asPosed !== 'string' && typeof unconstrained !== 'string' && constrainedEmitted !== null) {
    unconstrained.curves.forEach((want, i) => {
      if (Math.abs(constrainedEmitted[i] - want) > LENGTHS_TOLERANCE) {
        constrainedProbes.push(`lengths[${i}] is ${constrainedEmitted[i]} and the unconstrained setup pose measures ${want.toFixed(6)}`);
      }
    });
    const moved = asPosed.curves.some((n, i) => Math.abs(n - unconstrained.curves[i]) > 1);
    if (!moved) constrainedProbes.push('the transform constraint does not move the measured curves, so the fixture cannot tell the two poses apart');
  }
  const constrainedHeld = constrainedProbes.length === 0;
  say(
    'PS190_AN_OMITTED_LENGTHS_UNDER_A_CONSTRAINT_IS_THE_UNCONSTRAINED_SETUP_FIGURE_NOT_THE_POSE_THE_RUNTIME_MEASURES',
    constrainedHeld,
    probeDetail(
      constrainedHeld,
      constrainedProbes,
      `the path's slot bone under a transform constraint ordered before the path constraint: rigc emits ` +
        `${JSON.stringify(constrainedEmitted)}, the unconstrained setup pose measures ` +
        `[${typeof unconstrained === 'string' ? unconstrained : unconstrained.curves.map((n) => n.toFixed(4)).join(', ')}] and ` +
        `the runtime, constraints applied, [${typeof asPosed === 'string' ? asPosed : asPosed.curves.map((n) => n.toFixed(4)).join(', ')}]`,
      (count) => `${count} thing(s) the stated limit did not match:`,
    ),
    'a limit stated as a control, so the prose that states it cannot drift from it. The runtime measures the pose ' +
      'its update order gives the path constraint, and the editor writes that number; reproducing it is solving ' +
      'every constraint type in order, which is posing, and `src/compile.ts` does not link the runtime. So an ' +
      'omitted `lengths` is the unconstrained figure, and a stated one is how the constrained one is carried. The ' +
      'day this goes red the limit has moved, and the guide\'s paragraph with it',
  );

  // -- PS191–PS192: a slider an editor import would repoint (issue #1040) ----
  // Measured on Spine 4.3.26 (AUTHORING R10's dated record): the editor re-sorts the `animations` object into its
  // comparator's order and keeps a slider's animation by index, and the file lists every array-index name first.
  // So `5, -a` (the file) comes back `-a, 5`, and a slider on "5" comes back on "-a". The pair below is that case and
  // the one beside it the rule must NOT refuse: an array-index name in the list whose slider's animation keeps its index.
  const dialPose = (pathMotion(PATH_MOVE).animations as Record<string, unknown>)['dial-pose'];
  const withAnimations = (animations: Record<string, unknown>): Record<string, unknown> => ({ ...pathMotion(PATH_MOVE), animations });
  const onFive = refusal(
    writeProbeRig({
      ...PATH_RIG,
      constraints: [PATH_RIG.constraints[0], { ...PATH_RIG.constraints[1], animation: '5' }, PATH_RIG.constraints[2]],
    }),
    withAnimations({ '5': dialPose, '-a': PATH_MOVE }),
  );
  say(
    'PS191_A_SLIDER_WHOSE_ANIMATION_AN_EDITOR_IMPORT_WOULD_MOVE_INDEX_IS_REFUSED_NAMING_THE_ANIMATION_IT_WOULD_BECOME',
    onFive !== null &&
      onFive.includes('rig constraint "dial"') &&
      onFive.includes('applies animation "5"') &&
      onFive.includes('index 0 of its animations') &&
      onFive.includes('sorts to index 1') &&
      onFive.includes('repoints this slider to "-a"'),
    onFive === null ? 'the compile went through' : `refused with: ${onFive}`,
    'the file keys `5, -a` and the editor writes `-a, 5` back holding the slider at index 0, so the export applies ' +
      'another animation in a file that parses and gates green — the silence #535 found, reached by a name the object ' +
      'lists first',
  );

  const keptDirs = writeProbeRig(PATH_RIG);
  const keptMotion = withAnimations({ 'dial-pose': dialPose, '5': PATH_MOVE, '-a': PATH_MOVE });
  const keptProbes: string[] = [];
  let keptKeys: string[] = [];
  try {
    const keptGate = gateProbe(keptDirs, keptMotion);
    for (const f of keptGate.failures) keptProbes.push(`${f.assertion}: ${f.detail}`);
    const keptText = compile({ rigPath: keptDirs.rigPath, motionPath: join(keptDirs.dir, 'probe.motion.json'), outDir: keptDirs.outDir, imagesDir: keptDirs.dir }).skeletonText;
    const kept = JSON.parse(keptText) as { animations: Record<string, unknown>; constraints?: Array<{ name: string; animation?: string }> };
    keptKeys = Object.keys(kept.animations);
    const sorted = editorNamesInOrder(keptKeys, 'animations');
    if (keptKeys.indexOf('dial-pose') !== sorted.indexOf('dial-pose')) keptProbes.push(`"dial-pose" stands at ${keptKeys.indexOf('dial-pose')} in the file and ${sorted.indexOf('dial-pose')} in the editor's order`);
    if (keptKeys.join(',') === sorted.join(',')) keptProbes.push(`the file's order ${keptKeys.join(', ')} is the editor's, so the case carries no array-index name out of place`);
    const dial = (kept.constraints ?? []).find((c) => c.name === 'dial');
    if (dial?.animation !== 'dial-pose') keptProbes.push(`the slider "dial" is emitted naming ${JSON.stringify(dial?.animation)}`);
  } catch (err) {
    keptProbes.push(`refused: ${(err as Error).message.slice(0, 300)}`);
  }
  say(
    'PS192_AN_ARRAY_INDEX_ANIMATION_NAME_THAT_MOVES_NO_SLIDER_BUILDS_GREEN',
    keptProbes.length === 0,
    probeDetail(
      keptProbes.length === 0,
      keptProbes,
      `animations keyed ${keptKeys.join(', ')}, the editor's order ${keptKeys.length ? editorNamesInOrder(keptKeys, 'animations').join(', ') : '(none)'}; ` +
        'the slider "dial" applies "dial-pose", at index 2 in both, and the gate is green',
      (count) => `${count} thing(s) the case did not hold:`,
    ),
    'the refusal is the measured mechanism, not "any integer-like name": a name the object lists first moves only the ' +
      'animations it overtakes, and a slider on none of those comes back intact',
  );
}
