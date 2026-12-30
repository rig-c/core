import { writeProbeRig } from '../../support/probe-rig.ts';
import { PATH_RIG, PATH_TRACK, pathMotion, PATH_RIDE_CONSTRAINT } from '../../support/rig-fixture-variants.ts';
import { Skeleton, PathAttachment, type SkeletonData } from '@esotericsoftware/spine-core';
import { poseAtSample, timelinePosable } from '../../support/timeline-pose-probes.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import { compile } from '../../../src/compile.ts';
import { join } from 'node:path';
import { firstFew, probeDetail } from '../../support/report.ts';
import { writeFileSync } from 'node:fs';
import { A39 } from '../../support/mesh-geometry-probes.ts';
import { gateTurn, buildTurnRig, turnRow } from '../../support/weighted-turn-probes.ts';
import { type Say, type foldControls } from './fold-controls.ts';

export function pathDeform(say: Say, foldCases: ReturnType<typeof foldControls>): void {
  const { FOLDED_TURN } = foldCases;

  // -- a deform key on a PATH attachment (issue #696) ------------------------
  //
  // ⭐ The other kind of vertex array, and it belongs in THIS suite because of
  // what it has none of: a path is knots and handles, there is no triangle in
  // it, and A39's whole subject is a winding. So the five cases below are the
  // two halves of that — what the run does to the curve, and what the
  // assertion is allowed to say about a target it cannot measure.
  //
  // The geometry is `PATH_RIG`'s own straight track, which `PS01`–`PS05`
  // already measure undeformed, so every figure here is a whole number: nine
  // control points at x = −30…210 on y = 0, two curves of 90, and a rider the
  // constraint puts at 25 % of the arc.
  const pathDirs = writeProbeRig(PATH_RIG);
  const pathPoints = PATH_TRACK.vertexCount;
  /** The `move` animation, carrying one deform timeline on the track. */
  const pathDeformMotion = (keys: Array<Record<string, unknown>>): Record<string, unknown> =>
    pathMotion({ duration: 1, loop: false, tracks: [], deform: [{ slot: 'track', attachment: 'track', keys }] });
  /** Every control point of a slot's path, in world, with the deform applied. */
  const pathWorld = (skeleton: Skeleton, slotName: string): Array<[number, number]> => {
    const slot = skeleton.slots.find((s) => s.data.name === slotName)!;
    const attachment = slot.appliedPose.attachment;
    if (!(attachment instanceof PathAttachment)) throw new Error(`slot "${slotName}" shows no path`);
    const world = new Array<number>(attachment.worldVerticesLength).fill(0);
    attachment.computeWorldVertices(skeleton, slot, 0, attachment.worldVerticesLength, world, 0, 2);
    const out: Array<[number, number]> = [];
    for (let i = 0; i < world.length; i += 2) out.push([world[i], world[i + 1]]);
    return out;
  };
  const riderAt = (data: SkeletonData, sample: number): [number, number] => {
    const pose = poseAtSample(data, 'move', 4, sample).bones.find((b) => b.data.name === 'rider')!.appliedPose;
    return [pose.worldX, pose.worldY];
  };
  // ⚠️ A tolerance and not equality, and the reason is in the numbers this
  // prints: the parser holds the deform array in a `Float32Array`, so a control
  // point that comes back as −30.000000928 is the format's storage and not a
  // wrong pair. 1e-3 is three orders above that noise and four below the 40 the
  // key moves.
  const PATH_NEAR = 1e-3;
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= PATH_NEAR;

  // --- the lift: every control point moved by the same pair -----------------
  //
  // A translation, because it is the one deformation whose answer needs no
  // arithmetic from this file: the curve is the setup curve moved by (0, 40), so
  // every control point and the rider on it move by exactly that and nothing
  // else can be mistaken for a pass.
  const PATH_LIFT = 40;
  const liftRun = Array.from({ length: pathPoints }, () => [0, PATH_LIFT]).flat();
  const liftMotion = pathDeformMotion([{ t: 0 }, { t: 1, vertices: liftRun }]);
  const liftGate = gateProbe(pathDirs, liftMotion, 'rig-play');
  const liftBuilt = compile({
    rigPath: pathDirs.rigPath,
    motionPath: join(pathDirs.dir, 'probe.motion.json'),
    outDir: pathDirs.outDir,
    imagesDir: pathDirs.dir,
  });
  const liftEmitted = (
    JSON.parse(liftBuilt.skeletonText) as {
      animations: Record<string, { attachments?: Record<string, Record<string, Record<string, { deform: Array<Record<string, unknown>> }>>> }>;
    }
  ).animations.move.attachments?.default?.track?.track?.deform;
  const liftRunEmitted = liftEmitted?.[1]?.vertices as number[] | undefined;
  const liftData = timelinePosable(pathDirs, liftMotion).data;
  const liftSetup = pathWorld(poseAtSample(liftData, 'move', 4, 0), 'track');
  const liftPosed = pathWorld(poseAtSample(liftData, 'move', 4, 4), 'track');
  const liftMoved = liftPosed.filter(([x, y], i) => near(y, liftSetup[i][1] + PATH_LIFT) && near(x, liftSetup[i][0]));
  const dw77Probes = [
    ...firstFew(
      liftGate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 200)}`),
      'gate failure(s)',
    ),
    ...(liftEmitted === undefined ? ['the emitted skeleton carries no `attachments.default.track.track.deform` at all'] : []),
    ...(liftEmitted?.length === 2 ? [] : [`the emitted timeline has ${String(liftEmitted?.length)} key(s) rather than 2`]),
    ...(liftRunEmitted?.length === pathPoints * 2
      ? []
      : [
          `the emitted run is ${String(liftRunEmitted?.length)} number(s) long and the path's ${pathPoints} ` +
            `control points make a ${pathPoints * 2}-long deform array`,
        ]),
    ...(liftSetup.every(([, y]) => near(y, 0)) ? [] : ['the setup frame is already off the axis the track was written on']),
    ...(liftMoved.length === pathPoints
      ? []
      : [
          `${liftMoved.length} of ${pathPoints} control point(s) landed at the setup point plus (0, ${PATH_LIFT}); ` +
            `the posed frame reads [${liftPosed.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(' ')}]`,
        ]),
  ];
  const dw77Held = dw77Probes.length === 0;
  say(
    'DW77_A_DEFORM_KEY_ON_A_PATH_EMITS_ITS_RUN_AND_POSES_THE_CONTROL_POINTS_WHERE_THE_KEY_SAYS',
    dw77Held,
    probeDetail(
      dw77Held,
      dw77Probes,
      `${liftGate.passed.length} assertion(s) green; the emitted timeline is ${JSON.stringify(liftEmitted)}, and ` +
        `posed through spine-core at the key's own time all ${pathPoints} control points sit at their setup x and ` +
        `y = ${PATH_LIFT} (${liftPosed.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(' ')})`,
    ),
    'a path attachment was the one type with a vertex array that rigc refused to key, on the reading that a ' +
      'deformed path invalidates the `lengths` it carries. The refusal is gone and this is what replaces it: the ' +
      'run reaches the file and the runtime puts the curve where the run says',
  );

  // --- the run that does not fit -------------------------------------------
  //
  // Both directions, because the interesting one is the direction that must NOT
  // be refused: a deform key is a sparse edit, so a run SHORTER than the array
  // is the idiom (the editor trims leading zeros off one, AUTHORING §4.11), and
  // only a run that ends past the end is the silent defect.
  const pathRefusal = (keys: Array<Record<string, unknown>>): string | null => {
    const motionPath = join(pathDirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(pathDeformMotion(keys), null, 2)}\n`);
    try {
      compile({ rigPath: pathDirs.rigPath, motionPath, outDir: pathDirs.outDir, imagesDir: pathDirs.dir });
      return null;
    } catch (err) {
      return (err as Error).message;
    }
  };
  const overrun = pathRefusal([{ t: 0 }, { t: 1, vertices: [...liftRun, 0, 0] }]);
  const sparse = pathRefusal([{ t: 0 }, { t: 1, fromVertex: 2, vertices: [0, PATH_LIFT, 0, PATH_LIFT] }]);
  const dw78Probes = [
    ...(overrun === null ? ['a run one pair longer than the deform array compiled'] : []),
    ...(overrun?.includes(`is ${liftRun.length + 2} long`) ?? false ? [] : ['the refusal does not say how long the run is']),
    ...(overrun?.includes(`deform array is ${pathPoints * 2} long (${pathPoints} vertices)`) ?? false
      ? []
      : [`the refusal does not name the array's ${pathPoints * 2} numbers and the path's ${pathPoints} control points`]),
    ...(sparse === null ? [] : [`a two-control-point run was refused as well: ${sparse}`]),
  ];
  const dw78Held = dw78Probes.length === 0;
  say(
    'DW78_A_RUN_PAST_THE_END_OF_A_PATHS_CONTROL_POINTS_IS_REFUSED_WITH_BOTH_COUNTS',
    dw78Held,
    probeDetail(
      dw78Held,
      dw78Probes,
      `a ${liftRun.length + 2}-long run into an array of ${pathPoints * 2}: ` +
        `${overrun?.split(': ').slice(1).join(': ')}; and a two-control-point run at \`fromVertex: 2\` compiles`,
    ),
    'the quiet one: `Utils.arrayCopy` into a `Float32Array` drops everything past the end without a word, so a ' +
      'path keyed as if it had more control points than it has deforms part of the curve correctly. The same bound ' +
      'a mesh has, stated in the units a path author counts in',
  );

  // --- what A39 may say about a target with no triangles --------------------
  const a39Skip = liftGate.skipped.find((s) => s.assertion === A39);
  const dw79Probes = [
    ...(liftGate.passed.includes(A39) ? [`${A39} PASSED on a target it cannot measure`] : []),
    ...(a39Skip === undefined ? [`${A39} neither passed nor skipped; it did not report at all`] : []),
    ...((a39Skip?.reason ?? '').includes('"track"') ? [] : ['the SKIP does not name the slot the timeline is on']),
    ...((a39Skip?.reason ?? '').includes('no triangles') ? [] : ['the SKIP does not say why there is nothing to measure']),
  ];
  const dw79Held = dw79Probes.length === 0;
  say(
    'DW79_A39_SKIPS_BY_NAME_ON_A_PATH_TARGET_BECAUSE_A_PATH_HAS_NO_WINDING',
    dw79Held,
    probeDetail(dw79Held, dw79Probes, `SKIP: ${a39Skip?.reason ?? '(nothing)'}`),
    'an assertion with nothing to measure reports SKIP and never a pass — and a path is the case that makes the ' +
      'rule visible, because it is a deform target that is keyed on purpose and still has no winding to keep',
  );

  // --- the positive control: the mesh beside it ----------------------------
  //
  // Both verdicts on one rig, because the risk is a silent one: the survey
  // passes over the path, and the thing that must not happen is the mesh being
  // passed over with it. A green run proves the timeline is tolerated; only the
  // FOLD proves the mesh is still being measured.
  const pathKeys = [{ t: 0 }, { t: 1, vertices: liftRun }];
  const mixedSafe = gateTurn(buildTurnRig(turnRow(12), { pathDeform: pathKeys }));
  const mixedFolded = gateTurn(buildTurnRig(turnRow(FOLDED_TURN), { pathDeform: pathKeys }));
  const mixedHits = mixedFolded.failures.filter((f) => f.assertion === A39);
  const mixedDetail = mixedHits[0]?.detail ?? '';
  const dw80Probes = [
    ...firstFew(
      mixedSafe.failures.map((f) => `inside the fold angle: ${f.assertion}: ${f.detail.slice(0, 160)}`),
      'failure(s) on the safe build',
    ),
    ...(mixedSafe.passed.includes(A39) ? [] : [`${A39} did not run on the safe build`]),
    ...(mixedHits.length === 1 ? [] : [`${A39} refused ${mixedHits.length} key(s) on the folded build rather than one`]),
    ...(/8 of 32 triangle\(s\) reverse winding/.test(mixedDetail)
      ? []
      : [`the folded build's message does not report 8 of 32 triangles reversing: ${mixedDetail || 'it said nothing'}`]),
    ...(/deform head\/head key 1/.test(mixedDetail) ? [] : ['the refusal does not name the MESH slot and key']),
  ];
  const dw80Held = dw80Probes.length === 0;
  say(
    'DW80_A_PATH_TIMELINE_BESIDE_A_MESH_ONE_COSTS_THE_MESH_NONE_OF_ITS_MEASUREMENT',
    dw80Held,
    probeDetail(
      dw80Held,
      dw80Probes,
      `one animation deforming both a 5x5 grid and a ${pathPoints}-point path: at 12° the build is green with ` +
        `${A39} PASSED, and at ${FOLDED_TURN}° the same pair is refused — ${mixedDetail.slice(0, 200)}`,
    ),
    'the survey drops a timeline whose attachment carries no triangles and goes on to the next one, so the way ' +
      'this could have gone wrong is not a wrong number but a mesh that stopped being looked at. No rig in this ' +
      'tree keyed both kinds until this one',
  );

  // --- the constraint that reads the curve ---------------------------------
  //
  // ⭐ And the `lengths` question, which is why the refusal this replaces stood
  // for as long as it did. `PathConstraint.computeWorldPositions` re-measures
  // the curve from the posed world vertices under `constantSpeed: true` — the
  // parser's default — and reads the attachment's own `lengths` under `false`.
  // A deform moves the vertices and cannot move `lengths`, which is a field of
  // the attachment and has nowhere per key to live, so the second spelling
  // traverses a curve it no longer has. That is the format's behaviour and
  // every runtime shares it; AUTHORING §4.11 states it rather than refusing it.
  const liftRider = { setup: riderAt(liftData, 0), posed: riderAt(liftData, 4) };
  // The stretch: the far half pushed out, which is the one edit that CHANGES the
  // arc length — a translation cannot tell the two traversals apart.
  const STRETCH = 90;
  const stretchFrom = 10;
  const stretchRun = Array.from({ length: (pathPoints * 2 - stretchFrom) / 2 }, () => [STRETCH, 0]).flat();
  const stretchKeys = [{ t: 0 }, { t: 1, offset: stretchFrom, vertices: stretchRun }];
  const stretchAt = (constantSpeed: boolean | undefined): [number, number] => {
    const dirs = writeProbeRig({
      ...PATH_RIG,
      skins: {
        ...PATH_RIG.skins,
        default: {
          attachments: {
            ...PATH_RIG.skins.default.attachments,
            track: { track: { ...PATH_TRACK, ...(constantSpeed === undefined ? {} : { constantSpeed }) } },
          },
        },
      },
    });
    return riderAt(timelinePosable(dirs, pathDeformMotion(stretchKeys)).data, 4);
  };
  const stretchDefault = stretchAt(undefined);
  const stretchStale = stretchAt(false);
  // Derived here, off the fixture's own geometry and nothing measured: the track
  // is straight and its knots are every third point, so its arc length is the
  // distance between the first knot and the last. The stretch moves the far knot
  // and both its handles out by `STRETCH` along the same line, which adds
  // exactly that much. The constraint's `position` is a percentage of whichever
  // total the traversal believes in.
  const knotX = (knot: number): number => PATH_TRACK.vertices[2 * (3 * knot + 1)];
  const setupLength = knotX(PATH_TRACK.vertexCount / 3 - 1) - knotX(0);
  const stretchedLength = setupLength + STRETCH;
  const onTheCurve = PATH_RIDE_CONSTRAINT.position * stretchedLength;
  const onTheSetupLengths = PATH_RIDE_CONSTRAINT.position * setupLength;
  const dw81Probes = [
    ...(near(liftRider.setup[0], onTheSetupLengths) && near(liftRider.setup[1], 0)
      ? []
      : [`undeformed, the rider is at (${liftRider.setup.map((n) => n.toFixed(4)).join(', ')}) and not at (${onTheSetupLengths}, 0)`]),
    ...(near(liftRider.posed[0], onTheSetupLengths) && near(liftRider.posed[1], PATH_LIFT)
      ? []
      : [
          `with every control point lifted by ${PATH_LIFT} the rider is at ` +
            `(${liftRider.posed.map((n) => n.toFixed(4)).join(', ')}) and not at (${onTheSetupLengths}, ${PATH_LIFT})`,
        ]),
    ...(near(stretchDefault[0], onTheCurve)
      ? []
      : [
          `with the far half pushed out to a ${stretchedLength}-long curve the rider is at x=` +
            `${stretchDefault[0].toFixed(4)}, and ${PATH_RIDE_CONSTRAINT.position} of that curve is ${onTheCurve}`,
        ]),
    ...(near(stretchStale[0], onTheSetupLengths)
      ? []
      : [
          `under \`constantSpeed: false\` the same stretch puts the rider at x=${stretchStale[0].toFixed(4)}, and ` +
            `${PATH_RIDE_CONSTRAINT.position} of the SETUP ${setupLength} the emitted \`lengths\` records is ` +
            `${onTheSetupLengths}`,
        ]),
  ];
  const dw81Held = dw81Probes.length === 0;
  say(
    'DW81_THE_CONSTRAINT_FOLLOWS_THE_DEFORMED_CURVE_AND_CONSTANT_SPEED_FALSE_READS_THE_SETUP_LENGTHS',
    dw81Held,
    probeDetail(
      dw81Held,
      dw81Probes,
      `lifted by ${PATH_LIFT}: the rider goes from (${liftRider.setup.map((n) => n.toFixed(3)).join(', ')}) to ` +
        `(${liftRider.posed.map((n) => n.toFixed(3)).join(', ')}), which is the deformed curve and not the setup one. ` +
        `Stretched to ${stretchedLength}: x=${stretchDefault[0].toFixed(3)} where the re-measuring traversal puts ` +
        `${PATH_RIDE_CONSTRAINT.position} of it, and x=${stretchStale[0].toFixed(3)} under \`constantSpeed: false\`, ` +
        `where ${PATH_RIDE_CONSTRAINT.position} of the setup ${setupLength} is`,
    ),
    'the refusal this replaces named the `lengths` array as its reason, so the reason is measured rather than ' +
      'taken on trust: the field is read by one spelling of one flag, it is the setup measurement in every export ' +
      'any tool writes because the format has nowhere else to put one, and the default traversal never reads it',
  );
}
