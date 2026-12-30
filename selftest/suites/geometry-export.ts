import { Plate } from '../../tools/plate.ts';
import { floorProbes } from '../support/floor-probes.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { buildRootIn } from '../support/omission-builds.ts';
import type { ProbeDirs } from '../support/probe-refusal.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import {
  buildTurnRig,
  TURN_R,
  TURN_ORDER,
  TURN_COLUMNS,
  TURN_ROWS,
  columnRatios,
  turnShifts,
  turnColumn,
} from '../support/weighted-turn-probes.ts';
import { isRenderRunRecord } from '../../src/cli/run_stamp.ts';
import { skeletonDataFromText, surveyDeformKeys, stretchSingularValues } from '../../src/deformmeasure.ts';
import { readPngHeader } from '../../src/png.ts';
import {
  type GeometryFile,
  type GeometryBone,
  type Viewport,
  framingViewport,
  sampleAnimation,
  geometryText,
  geometryFileOf,
  PROTOCOL_FPS,
  type AttachmentPose,
  loadPosable,
  GEOMETRY_FILE,
  FRAMES_SIDECAR,
  type FramesSidecar,
  GEOMETRY_SPEC,
  GEOMETRY_COORDINATES,
  viewportFor,
  GeometryError,
  FRAMING_FPS,
  candidatePosers,
  skinRosterOf,
  UnframeablePoseError,
  unionBounds,
  PAD,
} from '../../src/render.ts';
import { type SkeletonData, MathUtils } from '@esotericsoftware/spine-core';
import {
  writeFileSync,
  rmSync,
  existsSync,
  readdirSync,
  statSync,
  readFileSync,
  mkdirSync,
  mkdtempSync,
} from 'node:fs';
import { join, basename, dirname } from 'node:path';

/**
 * The per-triangle stretch a geometry file was designed for, computed off the
 * parsed file alone: for every mesh in `rest`, each triangle's largest
 * `posed edge / rest edge` over the frames that show it, and the worst one.
 *
 * ⭐ Written here the way a consumer that does not link spine-core would write it
 * — from `docs/AUTHORING.md` §8.5, reading nothing but the file — because that
 * is the claim `render --geometry` makes: the file is enough.
 */
function geometryStretch(file: GeometryFile): {
  ratio: number;
  slot: string;
  attachment: string;
  triangle: number;
  ids: number[];
  frame: number;
  triangles: number;
} {
  let worst = { ratio: -Infinity, slot: '', attachment: '', triangle: -1, ids: [] as number[], frame: -1, triangles: 0 };
  let triangles = 0;
  for (const rest of file.rest) {
    if (rest.kind !== 'mesh') continue;
    triangles += rest.triangles.length / 3;
    for (const frame of file.frames) {
      const posed = frame.attachments.find((a) => a.slot === rest.slot && a.attachment === rest.attachment);
      if (posed === undefined) continue;
      for (let t = 0; t * 3 < rest.triangles.length; t++) {
        const ids = rest.triangles.slice(t * 3, t * 3 + 3);
        let ratio = 0;
        for (const [i, j] of [[0, 1], [1, 2], [2, 0]] as const) {
          const length = (v: number[]): number =>
            Math.hypot(v[ids[j] * 2] - v[ids[i] * 2], v[ids[j] * 2 + 1] - v[ids[i] * 2 + 1]);
          const before = length(rest.vertices);
          if (before > 0) ratio = Math.max(ratio, length(posed.vertices) / before);
        }
        if (ratio > worst.ratio) worst = { ...worst, ratio, slot: rest.slot, attachment: rest.attachment, triangle: t, ids, frame: frame.index };
      }
    }
  }
  return { ...worst, triangles };
}

/** `vertices` carried into `bone`'s own frame: `[a b; c d]⁻¹ · (p − (worldX, worldY))` per vertex. */
function intoBoneFrame(bone: GeometryBone, vertices: number[]): number[] {
  const det = bone.a * bone.d - bone.b * bone.c;
  const out: number[] = [];
  for (let i = 0; i + 1 < vertices.length; i += 2) {
    const dx = vertices[i] - bone.worldX;
    const dy = vertices[i + 1] - bone.worldY;
    out.push((bone.d * dx - bone.b * dy) / det, (-bone.c * dx + bone.a * dy) / det);
  }
  return out;
}

/** The largest coordinate difference between two equal-length arrays, or Infinity when their lengths differ. */
function worstDifference(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) return Infinity;
  let worst = 0;
  for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
  return worst;
}

/** The largest magnitude in an array — what a float32 rounding bound is scaled by. */
function largestMagnitude(values: ArrayLike<number>): number {
  let most = 0;
  for (let i = 0; i < values.length; i++) most = Math.max(most, Math.abs(values[i]));
  return most;
}

/** A skeleton's geometry file for one animation, exactly as `render --geometry` would print it, read back. */
function geometryOf(data: SkeletonData, animation: string, fps: number, fixed?: Viewport): GeometryFile {
  const viewport = fixed ?? framingViewport(data, 256);
  if (viewport === null) throw new Error('the probe posed nothing to frame');
  const frames = sampleAnimation(data, animation, fps, { bones: true, geometry: true });
  return JSON.parse(geometryText(geometryFileOf(data, animation, fps, frames, viewport, undefined))) as GeometryFile;
}

function runGeometryExportSuite(): number {
  console.log('\n── render --geometry: every frame\'s skinned vertices and bone world transforms (issue #864) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const fps = PROTOCOL_FPS;

  // The deform probe: one authored 5x5 grid on a still bone, one yaw key at a
  // time on the frame grid, and the same grid under a run that deforms nothing.
  const KEY_TIME = 0.5;
  const YAW = 12;
  const turn = buildTurnRig([], { time: KEY_TIME, transform: { kind: 'yaw', radius: TURN_R, degrees: YAW } });
  const turnData = skeletonDataFromText(turn.result.skeletonText, turn.result.atlasText);
  const turnFile = geometryOf(turnData, 'turn', fps);
  const keyFrame = turnFile.frames.find((frame) => Math.abs(frame.time - KEY_TIME) < 1e-12);
  const headAt = (entries: AttachmentPose[] | undefined): AttachmentPose | undefined =>
    entries?.find((a) => a.slot === 'head' && a.attachment === 'head');
  const restHead = turnFile.rest.find((r) => r.slot === 'head' && r.attachment === 'head');

  // GY01 — at the key's own time, the export's vertices are the ones the deform survey posed.
  {
    const surveyed = surveyDeformKeys(turnData).keys.find(
      (k) => k.animation === 'turn' && k.slot === 'head' && Math.abs(k.time - KEY_TIME) < 1e-6 && k.moved > 0,
    );
    const posed = headAt(keyFrame?.attachments);
    const probes: string[] = [];
    let displacement = NaN;
    let vertex = -1;
    let stretch = NaN;
    let tolerance = NaN;
    if (keyFrame === undefined) probes.push(`no frame of the ${fps} fps export sits at the key's time ${KEY_TIME}s`);
    if (surveyed === undefined) probes.push(`surveyDeformKeys reported no moving key on head at ${KEY_TIME}s`);
    if (posed === undefined || restHead === undefined) probes.push('the export carries no head/head entry at the key frame or in rest');
    if (keyFrame !== undefined && worstDifference(
      keyFrame.bones.flatMap((b) => [b.a, b.b, b.c, b.d, b.worldX, b.worldY]),
      turnFile.setup.bones.flatMap((b) => [b.a, b.b, b.c, b.d, b.worldX, b.worldY]),
    ) !== 0) {
      probes.push('the bones moved between setup and the key frame, so frame minus rest is not the deform the survey measures');
    }
    if (surveyed !== undefined && posed !== undefined && restHead !== undefined) {
      // The survey poses into Float32Array; the export keeps the runtime's
      // doubles. Each side of a difference is then off by at most half a float32
      // ulp of the largest coordinate, so two of them bound the gap.
      tolerance = 2 * largestMagnitude(posed.vertices) * 2 ** -24;
      for (let v = 0; v * 2 < posed.vertices.length; v++) {
        const d = Math.hypot(posed.vertices[v * 2] - restHead.vertices[v * 2], posed.vertices[v * 2 + 1] - restHead.vertices[v * 2 + 1]);
        if (d > (Number.isNaN(displacement) ? -1 : displacement)) {
          displacement = d;
          vertex = v;
        }
      }
      if (!(Math.abs(displacement - surveyed.maxDisplacement) <= tolerance)) {
        probes.push(`the export's largest displacement is ${displacement} and the survey's ${surveyed.maxDisplacement} (tolerance ${tolerance.toExponential(2)})`);
      }
      // The yaw moves every vertex of one column alike, so the largest
      // displacement is a tie across rows and each side breaks it at whichever
      // vertex its own rounding puts first. What must agree is that the
      // survey's vertex is one of the export's largest.
      const at = surveyed.maxDisplacementVertex;
      const theirs = Math.hypot(posed.vertices[at * 2] - restHead.vertices[at * 2], posed.vertices[at * 2 + 1] - restHead.vertices[at * 2 + 1]);
      if (!(Math.abs(theirs - displacement) <= tolerance)) {
        probes.push(`the survey's most-displaced vertex ${at} moves ${theirs} in the export, not the export's largest ${displacement} (vertex ${vertex})`);
      }
      const extreme = surveyed.stretchMax;
      const sigma = extreme === null ? null : stretchSingularValues(restHead.vertices, posed.vertices, restHead.triangles, extreme.triangle);
      stretch = sigma?.max ?? NaN;
      // The same float32 half-ulps, over the shortest rest edge a singular value divides by.
      const shortest = Math.min(...[...Array(restHead.triangles.length / 3).keys()].flatMap((t) =>
        [[0, 1], [1, 2], [2, 0]].map(([i, j]) => Math.hypot(
          restHead.vertices[restHead.triangles[t * 3 + j] * 2] - restHead.vertices[restHead.triangles[t * 3 + i] * 2],
          restHead.vertices[restHead.triangles[t * 3 + j] * 2 + 1] - restHead.vertices[restHead.triangles[t * 3 + i] * 2 + 1],
        ))));
      const stretchTolerance = (4 * tolerance) / shortest;
      if (extreme === null || !(Math.abs(stretch - extreme.value) <= stretchTolerance)) {
        probes.push(`σ₁ of triangle ${extreme?.triangle ?? '?'} from the export is ${stretch} and the survey's ${extreme?.value ?? 'none'} (tolerance ${stretchTolerance.toExponential(2)})`);
      }
    }
    const held = probes.length === 0;
    say(
      'GY01_AT_A_DEFORM_KEYS_OWN_TIME_THE_EXPORT_HOLDS_THE_VERTICES_THE_DEFORM_SURVEY_POSED',
      held,
      probeDetail(
        held,
        probes,
        `frame ${keyFrame?.index ?? '?'} (t=${keyFrame?.time ?? '?'}s) of the ${fps} fps export against the survey's key ` +
          `at ${KEY_TIME}s: largest displacement ${displacement} at vertex ${vertex} (survey ${surveyed?.maxDisplacement} at ` +
          `${surveyed?.maxDisplacementVertex}, one of the same column's tie), σ₁ ${stretch} (survey ${surveyed?.stretchMax?.value}); tolerance ` +
          `${tolerance.toExponential(2)} = two float32 half-ulps of the largest coordinate, since the survey poses into Float32Array`,
      ),
      'issue #864: the export is posed by the renderer\'s stepping and the survey by a fresh state at the key\'s time — ' +
        'two recipes, so agreement on the frame both claim is what makes either a measurement of the same pose',
    );
  }

  // GY02 — the setup entry is the rest geometry, and every bone composes its parent's world with its own setup local.
  const SETUP_DEGREES = 30;
  const SPIN_DEGREES = 90;
  const spin = ((): { data: SkeletonData; dir: string; build: ReturnType<typeof runCli> } => {
    const dirs = writeProbeRig({
      bones: [
        { name: 'root' },
        { name: 'block', parent: 'root', x: 7, y: -3, rotation: SETUP_DEGREES, scaleX: 1.5, scaleY: 0.8, length: 12 },
      ],
    });
    const motionPath = join(dirs.dir, 'spin.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify({
        spec: 'rigc-motion/1',
        archetype: 'static_probe',
        cut: 'static_probe',
        easings: {},
        animations: {
          spin: { duration: 1, loop: false, tracks: [{ bone: 'block', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [SPIN_DEGREES] }] }] },
        },
      }, null, 2)}\n`,
    );
    const build = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir]);
    const posable = build.status === 0 ? loadPosable(join(dirs.outDir, 'skeleton.json'), join(dirs.outDir, 'skeleton.atlas'), dirs.outDir) : null;
    return { data: posable?.data ?? turnData, dir: dirs.dir, build };
  })();
  {
    const probes: string[] = [];
    if (spin.build.status !== 0) probes.push(`the spin probe did not build (exit ${String(spin.build.status)}): ${spin.build.stderr.trim().slice(0, 200)}`);
    const spinFile = geometryOf(spin.data, spin.build.status === 0 ? 'spin' : 'turn', fps);
    let composed = 0;
    let worstCompose = 0;
    for (const file of [turnFile, spinFile]) {
      for (const shown of file.setup.attachments) {
        const rest = file.rest.find((r) => r.slot === shown.slot && r.attachment === shown.attachment);
        if (rest === undefined || worstDifference(rest.vertices, shown.vertices) !== 0) {
          probes.push(`${file.animation}: setup's ${shown.slot}/${shown.attachment} is ${rest === undefined ? 'missing from rest' : 'not bit-identical to its rest entry'}`);
        }
      }
      const data = file === turnFile ? turnData : spin.data;
      for (const declared of file.bones) {
        const world = file.setup.bones.find((b) => b.name === declared.name);
        const bone = data.findBone(declared.name)?.setupPose ?? null;
        if (world === undefined || bone === null) {
          probes.push(`${file.animation}: bone ${declared.name} has no setup entry`);
          continue;
        }
        // An `inherit: normal` bone's local matrix, written out from its setup
        // fields rather than read off its world. Through the runtime's own
        // `cosDeg`/`sinDeg`: its degree-to-radian factor is built on
        // `MathUtils.PI = 3.1415927`, so `cos 90°` is -2.3e-8 there and not 0,
        // and a control on `Math.PI` would measure that constant, not the
        // composition.
        const la = MathUtils.cosDeg(bone.rotation + bone.shearX) * bone.scaleX;
        const lb = MathUtils.cosDeg(bone.rotation + 90 + bone.shearY) * bone.scaleY;
        const lc = MathUtils.sinDeg(bone.rotation + bone.shearX) * bone.scaleX;
        const ld = MathUtils.sinDeg(bone.rotation + 90 + bone.shearY) * bone.scaleY;
        const parent = declared.parent === null ? null : file.setup.bones.find((b) => b.name === declared.parent);
        const p = parent ?? { a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 };
        const expected = [
          p.a * la + p.b * lc, p.a * lb + p.b * ld, p.c * la + p.d * lc, p.c * lb + p.d * ld,
          p.a * bone.x + p.b * bone.y + p.worldX, p.c * bone.x + p.d * bone.y + p.worldY,
        ];
        const gap = worstDifference(expected, [world.a, world.b, world.c, world.d, world.worldX, world.worldY]);
        composed++;
        worstCompose = Math.max(worstCompose, gap);
        if (!(gap <= 1e-9)) probes.push(`${file.animation}: bone ${declared.name}'s world is ${gap.toExponential(2)} from its parent's world times its setup local`);
      }
    }
    // The turn grid's rest, against the rig spec's own vertices carried by the
    // head bone's setup world transform — an unweighted mesh's vertices are in
    // its slot bone's space. Beside it, how far that is from the naive
    // "spec plus (400, 400)", which is the runtime's cos 90° again.
    const headSetup = turnFile.setup.bones.find((b) => b.name === 'head');
    const specLocal = TURN_ORDER.flatMap((id) => [TURN_COLUMNS[id % TURN_COLUMNS.length], TURN_ROWS[Math.floor(id / TURN_COLUMNS.length)]]);
    const specRest = headSetup === undefined ? [] : specLocal.flatMap((value, i) => i % 2 === 1 ? [] : [
      headSetup.a * value + headSetup.b * specLocal[i + 1] + headSetup.worldX,
      headSetup.c * value + headSetup.d * specLocal[i + 1] + headSetup.worldY,
    ]);
    const specGap = restHead === undefined ? Infinity : worstDifference(restHead.vertices, specRest);
    const naiveGap = restHead === undefined ? Infinity : worstDifference(restHead.vertices, specLocal.map((value) => value + 400));
    if (!(specGap <= 1e-9)) probes.push(`the turn grid's rest vertices are ${specGap} from the rig spec's vertices under the head bone's setup world transform`);
    // An attachment the setup pose does not show still gets a rest entry: the
    // head slot swaps to a region a quarter of the way in and back.
    const swapped = buildTurnRig([], {
      deformKeys: [{ t: 0 }, { t: 1 }],
      swapTo: 'away',
      tracks: [{ slot: 'head', property: 'attachment', keys: [{ t: 0, v: 'head' }, { t: 0.25, v: 'away' }, { t: 0.75, v: 'head' }] }],
    });
    const swapFile = geometryOf(skeletonDataFromText(swapped.result.skeletonText, swapped.result.atlasText), 'turn', fps);
    const awayRest = swapFile.rest.find((r) => r.slot === 'head' && r.attachment === 'away');
    const awayFrames = swapFile.frames.flatMap((f) => f.attachments.filter((a) => a.slot === 'head' && a.attachment === 'away'));
    if (swapFile.setup.attachments.some((a) => a.attachment === 'away')) probes.push('the swap probe shows "away" at setup, so its rest entry proves nothing');
    if (awayRest === undefined || awayRest.kind !== 'region' || awayFrames.length === 0) {
      probes.push(`the swap probe's rest ${awayRest === undefined ? 'has no' : `has a ${awayRest.kind}`} "away" entry over ${awayFrames.length} frame(s) that show it`);
    } else if (awayFrames.some((a) => worstDifference(a.vertices, awayRest.vertices) !== 0)) {
      probes.push('"away" sits on a still bone and is rigid, yet a frame\'s corners are not its rest corners bit for bit');
    }
    rmSync(swapped.dir, { recursive: true, force: true });
    const blockSetup = spinFile.setup.bones.find((b) => b.name === 'block');
    // 1e-6°: the runtime's π is 3.1415927, 1.5e-8 relative off, which is 4.4e-7° at 30°.
    if (blockSetup === undefined || Math.abs(Math.atan2(blockSetup.c, blockSetup.a) / (Math.PI / 180) - SETUP_DEGREES) > 1e-6) {
      probes.push('the spin probe\'s block bone does not sit at its 30° setup rotation, so the composition was checked on a trivial matrix');
    }
    const held = probes.length === 0;
    say(
      'GY02_THE_SETUP_ENTRY_IS_THE_REST_GEOMETRY_AND_EVERY_BONE_COMPOSES_ITS_PARENTS_WORLD_WITH_ITS_LOCAL',
      held,
      probeDetail(
        held,
        probes,
        `every attachment the setup pose shows is bit-identical to its rest entry on both probes, and a region the setup ` +
          `pose does not show has one too, equal to the ${awayFrames.length} frame(s) that swap to it; the turn grid's rest is ` +
          `the rig spec's ${TURN_ORDER.length} vertices under the head bone's world transform to ${specGap.toExponential(2)} ` +
          `(and ${naiveGap.toExponential(2)} from the spec plus (400, 400), since the runtime's cos 90° is ` +
          `${MathUtils.cosDeg(90).toExponential(2)}); ${composed} bone(s) — one at ${SETUP_DEGREES}°, x1.5/x0.8, offset (7, -3) — ` +
          `compose parent·local to ${worstCompose.toExponential(2)} (tolerance 1e-9)`,
      ),
      'a stretch ratio divides by the rest edge and a bone frame inverts the world matrix, so a rest that is not the ' +
        'setup pose or a world transform that is not the parent\'s times the local would make both formulas measure a pose nobody authored',
    );

    // GY03 — a region on a rotating bone is exactly still in that bone's frame.
    const stillProbes: string[] = [];
    let residual = 0;
    let travelled = 0;
    let turned = 0;
    const markerRest = spinFile.rest.find((r) => r.slot === 'marker');
    const boneOf = spinFile.slots.find((s) => s.name === 'marker')?.bone;
    const reference = boneOf === undefined || markerRest === undefined
      ? null
      : intoBoneFrame(spinFile.setup.bones.find((b) => b.name === boneOf) ?? spinFile.setup.bones[0], markerRest.vertices);
    for (const frame of spinFile.frames) {
      const bone = frame.bones.find((b) => b.name === boneOf);
      const marker = frame.attachments.find((a) => a.slot === 'marker');
      if (bone === undefined || marker === undefined || reference === null || markerRest === undefined) continue;
      residual = Math.max(residual, worstDifference(intoBoneFrame(bone, marker.vertices), reference));
      travelled = Math.max(travelled, worstDifference(marker.vertices, markerRest.vertices));
      turned = Math.max(turned, Math.abs(Math.atan2(bone.c, bone.a) - Math.atan2(spinFile.setup.bones.find((b) => b.name === boneOf)?.c ?? 0, spinFile.setup.bones.find((b) => b.name === boneOf)?.a ?? 1)) / (Math.PI / 180));
    }
    const STILL = 1e-9;
    if (reference === null) stillProbes.push('the spin export carries no marker region, or no slot table entry naming its bone');
    if (boneOf !== 'block') stillProbes.push(`the slot table hangs marker from ${String(boneOf)} rather than the rig spec's "block"`);
    if (!(residual <= STILL)) stillProbes.push(`marker's corners move ${residual.toExponential(2)} in block's own frame across the spin (tolerance ${STILL})`);
    stillProbes.push(...floorProbes(
      [[travelled, 1, `marker's corners travel ${travelled} world units across the spin`], [turned, SPIN_DEGREES - 1e-6, `block turns ${turned}° across the spin, keyed to ${SPIN_DEGREES}°`]],
      'so being still in the bone frame would be true of a region that never moved',
    ));
    const stillHeld = stillProbes.length === 0;
    say(
      'GY03_A_REGION_ON_A_ROTATING_BONE_IS_STILL_IN_THAT_BONES_OWN_FRAME',
      stillHeld,
      probeDetail(
        stillHeld,
        stillProbes,
        `block turns ${turned.toFixed(3)}° over ${spinFile.frames.length} frames and marker's corners travel ` +
          `${travelled.toFixed(3)} world units; carried by the inverse of block's world transform they move ` +
          `${residual.toExponential(2)} (tolerance ${STILL}, far above double rounding and far below a pixel)`,
      ),
      'issue #864 (b): a face read in the head\'s frame is the second judgement the export exists for, and it is the ' +
        'inverse of a world transform applied to a region\'s corners — which has to hold exactly where nothing but the bone moved',
    );
  }

  // GY04 — two exports are byte-identical, and --geometry changes no other file.
  {
    const work = buildRootIn(turn.dir, 'rigc-geometry-');
    const candidate = join(work, 'turn');
    const built = runCli(['build', '--rig', turn.opts.rigPath, '--motion', turn.opts.motionPath, '--images', turn.opts.imagesDir ?? turn.dir, '--out', candidate]);
    const renderInto = (name: string, extra: string[]): ReturnType<typeof runCli> =>
      runCli(['render', '--candidate', candidate, ...extra, '--out', join(work, name)]);
    const first = renderInto('first', ['--geometry']);
    const second = renderInto('second', ['--geometry']);
    const plain = renderInto('plain', []);
    const filesOf = (name: string): string[] =>
      existsSync(join(work, name))
        ? readdirSync(join(work, name), { recursive: true }).map(String).filter((f) => statSync(join(work, name, f)).isFile() && !isRenderRunRecord(f)).sort()
        : [];
    const probes: string[] = [];
    for (const [label, run] of [['build', built], ['first', first], ['second', second], ['plain', plain]] as const) {
      if (run.status !== 0) probes.push(`${label} exited ${String(run.status)}: ${(run.stderr || run.stdout).trim().slice(0, 200)}`);
    }
    const geometryFiles = filesOf('first').filter((f) => basename(f) === GEOMETRY_FILE);
    const differing = filesOf('first').filter((f) => !existsSync(join(work, 'second', f)) || !readFileSync(join(work, 'first', f)).equals(readFileSync(join(work, 'second', f))));
    if (differing.length > 0) probes.push(`two --geometry runs differ in ${differing.join(', ')}`);
    const others = filesOf('first').filter((f) => basename(f) !== GEOMETRY_FILE);
    const moved = others.filter((f) => !existsSync(join(work, 'plain', f)) || !readFileSync(join(work, 'first', f)).equals(readFileSync(join(work, 'plain', f))));
    if (moved.length > 0) probes.push(`--geometry changed ${moved.join(', ')} against a plain render`);
    if (filesOf('plain').length !== others.length) probes.push(`a plain render wrote ${filesOf('plain').length} file(s) and a --geometry render ${others.length} beside its geometry`);
    const written = geometryFiles.length === 0 ? null : (JSON.parse(readFileSync(join(work, 'first', geometryFiles[0]), 'utf8')) as GeometryFile);
    const sidecar = existsSync(join(work, 'first', FRAMES_SIDECAR))
      ? (JSON.parse(readFileSync(join(work, 'first', FRAMES_SIDECAR), 'utf8')) as FramesSidecar)
      : null;
    if (written === null || sidecar === null) probes.push(`the --geometry run wrote ${geometryFiles.length} ${GEOMETRY_FILE} and ${sidecar === null ? 'no' : 'a'} ${FRAMES_SIDECAR}`);
    else {
      if (JSON.stringify(written.viewport) !== JSON.stringify(sidecar.viewport)) probes.push(`${GEOMETRY_FILE}'s viewport ${JSON.stringify(written.viewport)} is not ${FRAMES_SIDECAR}'s ${JSON.stringify(sidecar.viewport)}`);
      const pngs = filesOf('first').filter((f) => dirname(f) === dirname(geometryFiles[0]) && /^f\d{4}\.png$/.test(basename(f))).length;
      if (written.frames.length !== pngs) probes.push(`${GEOMETRY_FILE} carries ${written.frames.length} frame(s) beside ${pngs} PNG(s)`);
      if (written.spec !== GEOMETRY_SPEC || written.coordinates !== GEOMETRY_COORDINATES) probes.push(`the header says spec ${written.spec}, coordinates ${written.coordinates}`);
      if (JSON.stringify(written) !== JSON.stringify(turnFile)) probes.push(`the CLI's ${GEOMETRY_FILE} is not the library's geometryFileOf for the same skeleton`);
    }
    const held = probes.length === 0;
    say(
      'GY04_TWO_GEOMETRY_EXPORTS_ARE_BYTE_IDENTICAL_AND_CHANGE_NO_OTHER_FILE',
      held,
      probeDetail(
        held,
        probes,
        `two \`render --geometry\` runs agree byte for byte over ${filesOf('first').length} file(s); the ${others.length} ` +
          `beside ${GEOMETRY_FILE} are the plain render's bytes; its viewport is ${FRAMES_SIDECAR}'s and it carries one ` +
          `frame per PNG (${written?.frames.length ?? 0})`,
      ),
      'A18\'s contract, extended to the export: a consumer diffs two geometry files to find what moved, and a file ' +
        'that differed run to run would report motion that is not there — while a flag that nudged the pictures would change the frames it describes',
    );

    // GY05 — an unknown animation is refused by name on the export path too.
    const unknown = renderInto('unknown', ['--geometry', '--animation', 'no-such-take']);
    const unknownHeld =
      unknown.status === 2 &&
      unknown.stderr.includes('no animation "no-such-take" in this skeleton; it has [turn]') &&
      filesOf('unknown').length === 0;
    say(
      'GY05_AN_UNKNOWN_ANIMATION_IS_REFUSED_BY_NAME_ON_THE_GEOMETRY_PATH_AND_NOTHING_IS_WRITTEN',
      unknownHeld,
      `exit ${String(unknown.status)}, ${filesOf('unknown').length} file(s) written: ${JSON.stringify(unknown.stderr.split('\n')[0])}`,
      'the export is the same command as the pictures, so it must fail the same way — a geometry file for an animation ' +
        'nobody asked for is a set of numbers about the wrong take',
    );

    // GY06 — a slot subset and the export are refused together.
    const subsetProbes: string[] = [];
    for (const [flag, value] of [['--slot', 'head'], ['--hide', 'head']] as const) {
      const run = renderInto(`subset${flag}`, ['--geometry', flag, value]);
      if (run.status !== 2 || !run.stderr.includes(`--geometry takes no ${flag}`) || filesOf(`subset${flag}`).length > 0) {
        subsetProbes.push(`--geometry ${flag} ${value} exited ${String(run.status)} writing ${filesOf(`subset${flag}`).length} file(s): ${JSON.stringify(run.stderr.split('\n')[0])}`);
      }
    }
    const subsetAlone = renderInto('subset-alone', ['--slot', 'head']);
    if (subsetAlone.status !== 0) subsetProbes.push(`--slot head without --geometry exited ${String(subsetAlone.status)}, so the refusal is not the pairing's`);
    const subsetHeld = subsetProbes.length === 0;
    say(
      'GY06_GEOMETRY_WITH_A_SLOT_SUBSET_IS_REFUSED_BY_NAME_AND_WRITES_NOTHING',
      subsetHeld,
      probeDetail(
        subsetHeld,
        subsetProbes,
        '--geometry with --slot and with --hide each exit 2 naming the pair and write nothing; --slot head alone renders',
      ),
      'the geometry is the whole pose whatever a picture leaves out, so beside a subset\'s frames it would describe ' +
        'slots those frames do not draw — refused rather than written, since the whole-rig run writes the same file',
    );
    rmSync(work, { recursive: true, force: true });
  }

  // GY07 — the stretch formula, off the file alone: the closed form on the yawed grid, exactly 1 where nothing deforms.
  {
    const ratios = columnRatios(turnShifts(YAW));
    const expected = Math.max(1, ...ratios);
    const widest = ratios.indexOf(Math.max(...ratios));
    const measured = geometryStretch(turnFile);
    const flat = buildTurnRig([], { deformKeys: [{ t: 0 }, { t: 1 }] });
    const flatFile = geometryOf(skeletonDataFromText(flat.result.skeletonText, flat.result.atlasText), 'turn', fps);
    const still = geometryStretch(flatFile);
    const columns = measured.ids.map((v) => turnColumn(v));
    const probes: string[] = [];
    if (!(Math.abs(measured.ratio - expected) < 1e-5)) probes.push(`the worst ratio is ${measured.ratio} where the closed form gives ${expected}`);
    if (!(expected > 1)) probes.push(`the closed form's widest column pair scales by ${expected}, so a stretch of 1 would pass`);
    if (Math.min(...columns) !== widest || Math.max(...columns) !== widest + 1) {
      probes.push(`the worst triangle ${measured.triangle} [${measured.ids.join(', ')}] spans columns ${columns.join(', ')}, not the widened pair ${widest}–${widest + 1}`);
    }
    if (measured.frame !== keyFrame?.index) probes.push(`the worst frame is ${measured.frame}, not the key's frame ${keyFrame?.index ?? '?'}`);
    if (still.ratio !== 1) probes.push(`an animation that deforms nothing reads ${still.ratio} rather than exactly 1`);
    if (measured.triangles === 0 || still.triangles === 0) probes.push(`the rest tables carry ${measured.triangles} and ${still.triangles} mesh triangle(s)`);
    rmSync(flat.dir, { recursive: true, force: true });
    const held = probes.length === 0;
    say(
      'GY07_THE_STRETCH_FORMULA_OFF_THE_FILE_READS_THE_CLOSED_FORM_AND_EXACTLY_ONE_WHERE_NOTHING_DEFORMS',
      held,
      probeDetail(
        held,
        probes,
        `a ${YAW}° yaw widens column pair ${widest}–${widest + 1} by x${expected.toFixed(6)}; the file alone names ` +
          `${measured.slot}/${measured.attachment} triangle ${measured.triangle} [${measured.ids.join(', ')}] at frame ` +
          `${measured.frame}, ratio x${measured.ratio.toFixed(6)} (tolerance 1e-5, the float32 offsets); the same grid ` +
          `under keys that deform nothing reads x${still.ratio} over ${still.triangles} triangle(s)`,
      ),
      'rig-parts #31 reads texture stretch off this file and nothing else, so the formula AUTHORING §8 states has to ' +
        'find the triangle a closed form predicts and say exactly 1 where the pose never moved a vertex',
    );
  }

  // GY08 — a number the file cannot hold is refused by name, before anything is written.
  {
    const planted = turn.result.skeletonText.replace(/"x":\s*400/, '"x": 1e309');
    const probes: string[] = [];
    if (planted === turn.result.skeletonText) probes.push('the plant found no `"x": 400` to replace, so nothing was broken');
    let refused = '';
    try {
      // A box of its own: framing an infinite pose refuses it itself (issue
      // #873, GY09), and the refusal under test is the export's, not the framing's.
      geometryOf(skeletonDataFromText(planted, turn.result.atlasText), 'turn', fps, viewportFor(0, 0, 1, 1, 256));
    } catch (err) {
      refused = err instanceof GeometryError ? err.message : `not a GeometryError: ${(err as Error).message}`;
    }
    if (!/slot "head" attachment "head" vertex \d+ has x Infinity/.test(refused) && !/bone "head" has worldX Infinity/.test(refused)) {
      probes.push(`the planted infinity was answered ${JSON.stringify(refused || 'with a file')}`);
    }
    const held = probes.length === 0;
    say(
      'GY08_A_POSE_THAT_IS_NOT_FINITE_IS_REFUSED_BY_NAME_RATHER_THAN_WRITTEN_AS_NULL',
      held,
      probeDetail(held, probes, `a head bone at x=1e309 is refused: ${JSON.stringify(refused)}; the unplanted skeleton exports (GY01, GY07)`),
      'JSON.stringify writes NaN and Infinity as null, and a consumer reading null as a coordinate measures a hole ' +
        'as geometry — the silence this repository converts into a named failure',
    );
  }

  // --- GY09–GY13: a pose that is not finite, through the CLI (issue #873) ---
  // Before #873 `framingViewport` answered `null` for an overflow as it does for
  // a skeleton that draws nothing, so `render` printed "posed no drawable
  // attachment" over an attachment that was there, and GY08's sentence was
  // reachable only through the library. One bone overflowing beside finite ones
  // reached neither: its box was finite on one side and `render` wrote a
  // NaN-by-NaN frame set with exit 0. Each plant below is the emitted file with
  // one number edited, the way GY08 plants it — the rig spec route is not used,
  // because a motion key of 1e309 is refused by the compiler by name.
  {
    const work = buildRootIn(turn.dir, 'rigc-nonfinite-');
    const candidate = join(work, 'turn');
    const built = runCli(['build', '--rig', turn.opts.rigPath, '--motion', turn.opts.motionPath, '--images', turn.opts.imagesDir ?? turn.dir, '--out', candidate]);
    const skeletonPath = join(candidate, 'skeleton.json');
    const emitted = built.status === 0 && existsSync(skeletonPath) ? readFileSync(skeletonPath, 'utf8') : '';
    // A string no emitted file carries, swapped for a literal JSON reads as Infinity.
    const OVERFLOW = '__rigc_overflow__';
    type Emitted = {
      bones: Array<Record<string, unknown>>;
      slots: Array<Record<string, unknown>>;
      skins: Array<{ name: string; attachments: Record<string, unknown> }>;
      animations: Record<string, { bones?: Record<string, Record<string, unknown>> }>;
    };
    const plant = (name: string, edit: (skeleton: Emitted) => void): string => {
      const dir = join(work, name);
      mkdirSync(dir, { recursive: true });
      for (const file of existsSync(candidate) ? readdirSync(candidate) : []) {
        if (file !== 'skeleton.json') writeFileSync(join(dir, file), readFileSync(join(candidate, file)));
      }
      const skeleton = JSON.parse(emitted) as Emitted;
      edit(skeleton);
      writeFileSync(join(dir, 'skeleton.json'), JSON.stringify(skeleton, null, 2).replaceAll(`"${OVERFLOW}"`, '1e309'));
      return dir;
    };
    const boneNamed = (skeleton: Emitted, name: string): Record<string, unknown> => {
      const bone = skeleton.bones.find((b) => b.name === name);
      if (bone === undefined) throw new Error(`the turn probe emits no bone "${name}"`);
      return bone;
    };
    const setupPlant = plant('setup', (sk) => {
      boneNamed(sk, 'head').x = OVERFLOW;
    });
    // A second bone carrying a copy of the head mesh, at +1e309, beside the finite head.
    const strayPlant = plant('stray', (sk) => {
      sk.bones.push({ name: 'stray', parent: 'root', x: OVERFLOW, y: 0 });
      sk.slots.push({ name: 'stray', bone: 'stray', attachment: 'head' });
      const skin = sk.skins.find((k) => k.name === 'default');
      if (skin !== undefined) skin.attachments.stray = skin.attachments.head;
    });
    // A rotate key that overflows half a framing step after the deform key, with
    // every frame before it finite. Off the grid on purpose: the sampler reaches
    // a frame by adding its step, and 30 steps of 1/60 land a hair under 0.5 —
    // measured, a key AT 0.5 was first non-finite at frame 31, not 30.
    const KEY_AT = KEY_TIME + 1 / (2 * FRAMING_FPS);
    const keyPlant = plant('key', (sk) => {
      const bones = (sk.animations.turn.bones ??= {});
      bones.head = { ...(bones.head ?? {}), rotate: [{ time: KEY_AT, value: OVERFLOW }] };
    });
    const emptyPlant = plant('empty', (sk) => {
      for (const slot of sk.slots) delete slot.attachment;
    });
    const refusalOf = (run: ReturnType<typeof runCli>): string =>
      run.stderr.split('\n').find((line) => line.startsWith('rigc render: '))?.slice('rigc render: '.length) ?? '';
    const filesUnder = (dir: string): string[] =>
      existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).filter((f) => statSync(join(dir, f)).isFile() && !isRenderRunRecord(f)).sort() : [];
    const renderOf = (dir: string, out: string, extra: string[] = []): ReturnType<typeof runCli> =>
      runCli(['render', '--candidate', dir, ...extra, '--out', join(work, out)]);
    // The library's own sentence for the same file, at the framing's rate and on a box of its own.
    const exportSays = (dir: string, fpsFor: number): string => {
      try {
        const data = skeletonDataFromText(readFileSync(join(dir, 'skeleton.json'), 'utf8'), readFileSync(join(dir, 'skeleton.atlas'), 'utf8'));
        geometryOf(data, 'turn', fpsFor, viewportFor(0, 0, 1, 1, 256));
        return '';
      } catch (err) {
        return err instanceof GeometryError ? err.message : `not a GeometryError: ${(err as Error).message}`;
      }
    };
    const buildProbe = built.status === 0 && emitted !== '' ? [] : [`the turn probe did not build: exit ${String(built.status)}`];

    // GY09 — the whole rig at 1e309: refused by the bone and its value, nothing written.
    {
      const run = renderOf(setupPlant, 'out-setup');
      const said = refusalOf(run);
      const probes = [...buildProbe];
      if (run.status !== 1) probes.push(`render exited ${String(run.status)}, not 1 (the exit a GeometryError takes)`);
      if (!said.includes('bone "head" has worldX Infinity')) probes.push(`render said ${JSON.stringify(said || run.stderr.trim().slice(0, 200))}`);
      if (run.stderr.includes('posed no drawable attachment')) probes.push('render still said "posed no drawable attachment" over an attachment that is there');
      const written = filesUnder(join(work, 'out-setup'));
      if (written.length > 0) probes.push(`render wrote ${written.length} file(s): ${written.slice(0, 3).join(', ')}`);
      const held = probes.length === 0;
      say(
        'RF89_A_RIG_POSED_TO_INFINITY_IS_REFUSED_BY_THE_BONE_AND_ITS_VALUE_NOT_AS_NOTHING_TO_DRAW',
        held,
        probeDetail(held, probes, `head bone at x=1e309: exit ${String(run.status)}, ${JSON.stringify(said)}; nothing written`),
        'issue #873: the framing answered null for an overflow as for an empty skeleton, so render sent an agent ' +
          'looking for a missing attachment when the attachment was there and posed to a number no box can hold',
      );
    }

    // GY10 — one bone at 1e309 beside a finite one: refused, where it once wrote NaN-sized frames with exit 0.
    {
      const run = renderOf(strayPlant, 'out-stray');
      const said = refusalOf(run);
      const probes = [...buildProbe];
      if (run.status !== 1) probes.push(`render exited ${String(run.status)}, not 1`);
      if (!said.includes('bone "stray" has worldX Infinity')) probes.push(`render said ${JSON.stringify(said || run.stderr.trim().slice(0, 200))}`);
      if (run.stdout.includes('NaN')) probes.push(`render printed NaN on stdout: ${JSON.stringify(run.stdout.split('\n').find((l) => l.includes('NaN')))}`);
      const written = filesUnder(join(work, 'out-stray'));
      if (written.length > 0) probes.push(`render wrote ${written.length} file(s), frames and contact sheet among them: ${written.slice(0, 3).join(', ')}`);
      const held = probes.length === 0;
      say(
        'RF90_ONE_BONE_AT_INFINITY_BESIDE_FINITE_ONES_IS_REFUSED_RATHER_THAN_FRAMED_AT_NAN_BY_NAN',
        held,
        probeDetail(held, probes, `a stray bone at x=1e309 carrying a copy of the head mesh: exit ${String(run.status)}, ${JSON.stringify(said)}; nothing written`),
        'issue #873, measured before the change: the union box was finite on its minimum and Infinity on its ' +
          'maximum, which the null test did not read, and render wrote 13 frames and a contact sheet at NaNxNaN px with exit 0',
      );
    }

    // GY11 — the positive control: a skeleton that draws nothing keeps its own sentence and exit.
    {
      const run = renderOf(emptyPlant, 'out-empty');
      const probes = [...buildProbe];
      if (run.status !== 2) probes.push(`render exited ${String(run.status)}, not 2 (the UsageError exit)`);
      if (!run.stderr.includes('posed no drawable attachment in any animation or in its setup pose')) {
        probes.push(`render said ${JSON.stringify(run.stderr.trim().split('\n').slice(0, 3).join(' | '))}`);
      }
      if (refusalOf(run) !== '') probes.push(`an empty skeleton was refused as an overflow: ${JSON.stringify(refusalOf(run))}`);
      const held = probes.length === 0;
      say(
        'RF91_A_SKELETON_THAT_DRAWS_NOTHING_STILL_SAYS_POSED_NO_DRAWABLE_ATTACHMENT',
        held,
        probeDetail(held, probes, `every slot's setup attachment removed: exit ${String(run.status)}, "posed no drawable attachment"`),
        'issue #873: the empty case is the one the sentence is true of, and tools/editor_roundtrip.ts reads it — with ' +
          'exit 2 — as the SKIP for a rig with no picture, so it must not move while the overflow leaves it',
      );
    }

    // GY12 — check, with the planted file as its candidate, names the same fault.
    {
      const frames = join(work, 'frames');
      const reference = runCli(['render', '--candidate', candidate, '--out', frames]);
      const runs = [
        ['setup', setupPlant, 'bone "head" has worldX Infinity'],
        ['stray', strayPlant, 'bone "stray" has worldX Infinity'],
        ['key', keyPlant, 'bone "head" has a NaN'],
      ] as const;
      const probes = [...buildProbe];
      if (reference.status !== 0) probes.push(`the reference render exited ${String(reference.status)}`);
      const seen: string[] = [];
      for (const [label, dir, fault] of runs) {
        const run = runCli(['check', '--candidate', dir, '--frames', frames]);
        const line = run.stderr.split('\n').find((l) => l.startsWith('rigc check error: ')) ?? '';
        const lead = 'rigc check error: the candidate is posed to a number that is not finite, so no frame of it can be compared: ';
        const sentence = line.startsWith(lead) ? line.slice(lead.length) : '';
        seen.push(`${label}: exit ${String(run.status)} ${JSON.stringify(sentence)}`);
        if (run.status !== 1) probes.push(`${label}: check exited ${String(run.status)}, not 1`);
        if (!sentence.includes(fault)) probes.push(`${label}: check said ${JSON.stringify(line || run.stdout.trim().slice(0, 200))}`);
        // The same derivation at check's own rate: the frames' fps, not the framing's.
        const exported = exportSays(dir, PROTOCOL_FPS);
        if (sentence !== exported) probes.push(`${label}: check's sentence ${JSON.stringify(sentence)} is not the export's at ${PROTOCOL_FPS} fps ${JSON.stringify(exported)}`);
      }
      const held = probes.length === 0;
      say(
        'RF92_CHECK_REFUSES_A_CANDIDATE_POSED_TO_INFINITY_IN_THE_EXPORTS_OWN_SENTENCE',
        held,
        probeDetail(held, probes, seen.join('; ')),
        'issue #873, measured before the change on a planted candidate: an overflowing root read "posed no drawable ' +
          'attachment", and an overflowing leaf or a rotation at 1e309 exited 0 with the part missing from every frame',
      );
    }

    // GY13 — one sentence: render, render --geometry and the library export agree to the byte, twice.
    {
      const probes = [...buildProbe];
      const seen: string[] = [];
      for (const [label, dir] of [['setup', setupPlant], ['stray', strayPlant], ['key', keyPlant]] as const) {
        const plain = refusalOf(renderOf(dir, `rf93-${label}-plain`));
        const again = refusalOf(renderOf(dir, `rf93-${label}-again`));
        const geometry = refusalOf(renderOf(dir, `rf93-${label}-geometry`, ['--geometry']));
        const exported = exportSays(dir, FRAMING_FPS);
        seen.push(`${label}: ${JSON.stringify(plain)}`);
        if (plain === '') probes.push(`${label}: render refused nothing`);
        if (plain !== again) probes.push(`${label}: two runs said ${JSON.stringify(plain)} and ${JSON.stringify(again)}`);
        if (plain !== geometry) probes.push(`${label}: render said ${JSON.stringify(plain)} and render --geometry ${JSON.stringify(geometry)}`);
        if (plain !== exported) probes.push(`${label}: render said ${JSON.stringify(plain)} and the export at ${FRAMING_FPS} fps ${JSON.stringify(exported)}`);
      }
      // The key plant must be found at its own key, not at frame 0: the frames before it are finite.
      const keyed = refusalOf(renderOf(keyPlant, 'rf93-key-where'));
      const firstBad = Math.ceil(KEY_AT * FRAMING_FPS);
      const at = `animation "turn" frame ${firstBad} at ${FRAMING_FPS} fps (t=${(firstBad / FRAMING_FPS).toFixed(4)}s)`;
      if (!keyed.startsWith(`${at}: `)) probes.push(`the key plant was placed at ${JSON.stringify(keyed.split(':')[0])}, not ${JSON.stringify(at)}`);
      const held = probes.length === 0;
      say(
        'RF93_RENDER_RENDER_GEOMETRY_AND_THE_EXPORT_REFUSE_ONE_OVERFLOW_IN_ONE_SENTENCE_EVERY_RUN',
        held,
        probeDetail(held, probes, seen.join('; ')),
        'issue #873: the sentence has one derivation (`nonFiniteSentence`), and holding the three callers equal on ' +
          'three plants — a setup bone, a leaf beside finite bones, a key — is what stops a second one from forking off',
      );
    }
    rmSync(work, { recursive: true, force: true });
  }

  // --- GY14–GY19: a pose whose every drawn vertex sits at one point (issue #997) ---
  // Measured on main before the change, through both posers: a rig whose one
  // drawn slot hangs from a `skin: true` bone that only a non-default skin names,
  // rendered with no --skin, drew that slot through the zero matrix — all eight
  // corner numbers 0 — so the framing box was the one point (0, 0), finite, and
  // not null. `maxSide / 0` gave a scale of Infinity, `0 · Infinity` a width of
  // NaN, and render printed "NaNxNaNpx", wrote 0x0 PNGs and a frames.json
  // viewport of width 0 and scale null, and exited 0. A static rig whose one bone
  // is scaled to 0 reached the same file by the other road: every vertex at the
  // bone's origin. The rigs are built through the rig spec, so both posers run.
  {
    const work = mkdtempSync(join(harnessTemp(), 'rigc-unframeable-'));
    const oneSlot = [{ name: 'block', bone: 'block', attachment: 'block' }];
    const defaultSkin = { block: { block: { image: 'block.png' } } };
    const unposedRig = writeProbeRig({
      bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12, skin: true }],
      slots: oneSlot,
      skins: { default: defaultSkin, extra: { bones: ['block'], attachments: {} } },
    });
    // The same picture with the bone posed under every skin — check's reference frames.
    const posedRig = writeProbeRig({
      bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }],
      slots: oneSlot,
      skins: { default: defaultSkin },
    });
    const collapsedRig = writeProbeRig({
      bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 10, y: 5, length: 12, scaleX: 0, scaleY: 0 }],
      slots: oneSlot,
      skins: { default: defaultSkin },
    });
    const slide = {
      slide: { duration: 1, loop: false, tracks: [{ bone: 'root', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 1, v: [40] }] }] },
    };
    const buildOf = (dirs: ProbeDirs, animations: Record<string, unknown>): string[] => {
      const motionPath = join(dirs.dir, 'probe.motion.json');
      writeFileSync(
        motionPath,
        `${JSON.stringify({ spec: 'rigc-motion/1', archetype: 'static_probe', cut: 'static_probe', easings: {}, animations }, null, 2)}\n`,
      );
      const built = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir]);
      return built.status === 0 ? [] : [`${basename(dirs.dir)} did not build: exit ${String(built.status)} ${built.stderr.trim().split('\n').pop() ?? ''}`];
    };
    const buildProbe = [...buildOf(unposedRig, slide), ...buildOf(posedRig, slide), ...buildOf(collapsedRig, {})];
    const filesUnder = (dir: string): string[] =>
      existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).filter((f) => statSync(join(dir, f)).isFile() && !isRenderRunRecord(f)).sort() : [];
    const refusalOf = (run: ReturnType<typeof runCli>, command: string): string =>
      run.stderr.split('\n').find((line) => line.startsWith(`rigc ${command}: `))?.slice(`rigc ${command}: `.length) ?? '';
    const renderOf = (dir: string, out: string, extra: string[] = []): ReturnType<typeof runCli> =>
      runCli(['render', '--candidate', dir, ...extra, '--out', join(work, out)]);
    // The library's own refusal: `framingViewport` over the Spine data, or over the core poser with the data beside it.
    const libraryOf = (dir: string, through: 'data' | 'core' | 'core without the rig'): string => {
      try {
        const posable = loadPosable(join(dir, 'skeleton.json'), join(dir, 'skeleton.atlas'), dir);
        if (through === 'data') {
          framingViewport(posable.data, 256);
        } else {
          const choice = candidatePosers(posable.data, join(dir, 'skeleton.json'), join(dir, 'skeleton.atlas'), 'core');
          if (choice.core === null) return `no core poser: ${choice.why}`;
          framingViewport(choice.core, 256, undefined, through === 'core' ? skinRosterOf(posable.data) : undefined);
        }
        return '';
      } catch (err) {
        if (!(err instanceof GeometryError)) return `not a GeometryError: ${(err as Error).message}`;
        return err instanceof UnframeablePoseError ? err.message : `a GeometryError but not an UnframeablePoseError: ${err.message}`;
      }
    };
    const NAMED = 'slot "block" on bone "block", which skin "extra" poses';

    // GY14 — the probe through render, both posers: refused by the slot, its bone and the skin that poses it; nothing written.
    {
      const probes = [...buildProbe];
      const seen: string[] = [];
      for (const [label, extra] of [['core', []], ['spine', ['--poser', 'spine']]] as const) {
        const out = `gy14-${label}`;
        const run = renderOf(unposedRig.outDir, out, [...extra]);
        const said = refusalOf(run, 'render');
        seen.push(`${label}: exit ${String(run.status)}`);
        if (run.status !== 2) probes.push(`${label}: render exited ${String(run.status)}, not 2`);
        if (!said.startsWith('under no skin, ') || !said.includes(NAMED)) {
          probes.push(`${label}: render said ${JSON.stringify(said || run.stderr.trim().slice(0, 200))}`);
        }
        if (run.stderr.includes('posed no drawable attachment')) probes.push(`${label}: render said "posed no drawable attachment" over a slot that drew`);
        if (run.stdout.includes('NaN')) probes.push(`${label}: render printed NaN: ${JSON.stringify(run.stdout.split('\n').find((l) => l.includes('NaN')))}`);
        const written = filesUnder(join(work, out));
        if (written.length > 0) probes.push(`${label}: render wrote ${written.length} file(s): ${written.slice(0, 3).join(', ')}`);
      }
      const held = probes.length === 0;
      say(
        'RF133_A_POSE_WHOSE_EVERY_DRAWN_BONE_IS_UNPOSED_IS_REFUSED_BY_SLOT_BONE_AND_SKIN_AND_WRITES_NOTHING',
        held,
        probeDetail(held, probes, `${seen.join(', ')}; "${NAMED}"; nothing written`),
        'issue #997: the framing box over a slot drawn through the zero matrix was the one point (0, 0), and render ' +
          'wrote 0x0 frames with exit 0 on both posers — a wrong file on disk, and a console line nobody reads saying NaNxNaNpx',
      );
    }

    // GY15 — one sentence: render twice, both posers, render --geometry, check and the library agree to the byte.
    {
      const probes = [...buildProbe];
      const reference = join(work, 'gy15-reference');
      const referenced = runCli(['render', '--candidate', posedRig.outDir, '--out', reference]);
      if (referenced.status !== 0) probes.push(`the reference render exited ${String(referenced.status)}`);
      const plain = refusalOf(renderOf(unposedRig.outDir, 'gy15-plain'), 'render');
      const checked = runCli(['check', '--candidate', unposedRig.outDir, '--frames', reference]);
      const said: Array<[string, string]> = [
        ['a second render', refusalOf(renderOf(unposedRig.outDir, 'gy15-again'), 'render')],
        ['render --poser spine', refusalOf(renderOf(unposedRig.outDir, 'gy15-spine', ['--poser', 'spine']), 'render')],
        ['render --geometry', refusalOf(renderOf(unposedRig.outDir, 'gy15-geometry', ['--geometry']), 'render')],
        ['check', refusalOf(checked, 'check')],
        ['framingViewport over the data', libraryOf(unposedRig.outDir, 'data')],
        ['framingViewport over the core poser', libraryOf(unposedRig.outDir, 'core')],
      ];
      if (plain === '') probes.push('render refused nothing');
      if (checked.status !== 2) probes.push(`check exited ${String(checked.status)}, not 2`);
      for (const [label, sentence] of said) {
        if (sentence !== plain) probes.push(`${label} said ${JSON.stringify(sentence)}, render ${JSON.stringify(plain)}`);
      }
      for (const out of ['gy15-plain', 'gy15-again', 'gy15-spine', 'gy15-geometry']) {
        const written = filesUnder(join(work, out));
        if (written.length > 0) probes.push(`${out} holds ${written.length} file(s)`);
      }
      const held = probes.length === 0;
      say(
        'RF134_RENDER_BOTH_POSERS_GEOMETRY_CHECK_AND_THE_LIBRARY_REFUSE_AN_UNPOSED_POSE_IN_ONE_SENTENCE',
        held,
        probeDetail(held, probes, `${said.length + 1} callers, one sentence: ${JSON.stringify(plain)}`),
        'issue #997: the sentence has one derivation (`unframeableSentence`), and holding every caller equal to it is ' +
          'what stops a second from forking off — as #873 held the non-finite one',
      );
    }

    // GY16 — check names the skin rather than measuring an empty picture.
    {
      const probes = [...buildProbe];
      const reference = join(work, 'gy16-reference');
      const referenced = runCli(['render', '--candidate', posedRig.outDir, '--out', reference]);
      if (referenced.status !== 0) probes.push(`the reference render exited ${String(referenced.status)}`);
      const run = runCli(['check', '--candidate', unposedRig.outDir, '--frames', reference]);
      const said = refusalOf(run, 'check');
      if (run.status !== 2) probes.push(`check exited ${String(run.status)}, not 2`);
      if (!said.includes(NAMED)) probes.push(`check said ${JSON.stringify(said || run.stderr.trim().slice(0, 200))}`);
      if (run.stderr.includes('drew no pixel')) probes.push('check still said "drew no pixel", which is true and silent on the skin');
      const held = probes.length === 0;
      say(
        'RF135_CHECK_REFUSES_A_CANDIDATE_WHOSE_EVERY_DRAWN_BONE_IS_UNPOSED_BY_THE_SKIN_THAT_POSES_IT',
        held,
        probeDetail(held, probes, `check against the posed rig's frames: exit ${String(run.status)}, names "${NAMED}"`),
        'issue #997, measured before the change: check read "the candidate drew no pixel in any frame that was ' +
          'compared", exit 1 — true, and the reason, a skin the run did not pose, went unsaid',
      );
    }

    // GY17 — the plant: the framing as it was before #997 writes a frame with no size, and the probe reads it.
    {
      const probes = [...buildProbe];
      let detail = '';
      try {
        const posable = loadPosable(join(unposedRig.outDir, 'skeleton.json'), join(unposedRig.outDir, 'skeleton.atlas'), unposedRig.outDir);
        // A copy of the pre-#997 tail of `framingViewport`: the union box, padded, scaled — no question asked of its extent.
        const sets = posable.data.animations.map((a) => sampleAnimation(posable.data, a.name, FRAMING_FPS, { unclipped: true }));
        const box = unionBounds(sets);
        const pad = Math.max(box.maxX - box.minX, box.maxY - box.minY) * PAD;
        // Reproduce the pre-#997 arithmetic here. Both viewportFor and
        // renderFrame now refuse this input before a PNG can be written.
        const w = box.maxX + pad - (box.minX - pad);
        const h = box.maxY + pad - (box.minY - pad);
        const scale = 256 / Math.max(w, h);
        const old = { scale, width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
        const planted = join(work, 'gy17-planted.png');
        new Plate(old.width, old.height).writePng(planted);
        const header = readPngHeader(planted);
        const size = header.info === null ? `unreadable: ${header.problem}` : `${header.info.width}x${header.info.height}`;
        // The probe every control above leans on: a frame has a size of at least one pixel each way.
        const hasSize = header.info !== null && header.info.width >= 1 && header.info.height >= 1;
        if (hasSize) probes.push(`the planted framing wrote a ${size} frame, so the size probe cannot tell it from a good one`);
        const refused = libraryOf(unposedRig.outDir, 'data');
        if (refused === '') probes.push('the framing as it stands framed the probe rather than refusing it');
        detail = `the old framing: scale ${String(old.scale)}, ${String(old.width)}x${String(old.height)} px, a ${size} PNG read red; the framing now refuses it`;
      } catch (err) {
        probes.push(`the plant did not run: ${(err as Error).message}`);
      }
      const held = probes.length === 0;
      say(
        'RF136_THE_PRE_997_FRAMING_PLANTED_BACK_WRITES_A_FRAME_WITH_NO_SIZE_AND_THE_SIZE_PROBE_READS_IT',
        held,
        probeDetail(held, probes, detail),
        'issue #997: a gate nobody has seen fail is not a gate — the plant is the framing with the refusal taken ' +
          'out, and the probe that reads frame sizes has to see its 0x0 file as the fault',
      );
    }

    // GY18 — the positive control: the same rig under the skin that poses the bone renders frames of a real size.
    {
      const probes = [...buildProbe];
      const out = join(work, 'gy18-extra');
      const run = renderOf(unposedRig.outDir, 'gy18-extra', ['--skin', 'extra']);
      if (run.status !== 0) probes.push(`render --skin extra exited ${String(run.status)}: ${run.stderr.trim().slice(0, 200)}`);
      const sidecarPath = join(out, FRAMES_SIDECAR);
      const sidecar = existsSync(sidecarPath) ? (JSON.parse(readFileSync(sidecarPath, 'utf8')) as FramesSidecar) : null;
      if (sidecar === null) probes.push(`no ${FRAMES_SIDECAR} was written`);
      const wide = sidecar?.viewport.pixelWidth ?? 0;
      const high = sidecar?.viewport.pixelHeight ?? 0;
      if (!(Number.isInteger(wide) && Number.isInteger(high) && wide >= 1 && high >= 1)) probes.push(`${FRAMES_SIDECAR} says ${String(wide)}x${String(high)} px`);
      const pngs = filesUnder(out).filter((f) => /f\d{4}\.png$/.test(f));
      if (pngs.length === 0) probes.push('no frame was written');
      for (const png of pngs) {
        const header = readPngHeader(join(out, png));
        if (header.info === null || header.info.width !== wide || header.info.height !== high) {
          probes.push(`${png} is ${header.info === null ? header.problem : `${header.info.width}x${header.info.height}`}, the sidecar ${wide}x${high}`);
          break;
        }
      }
      const held = probes.length === 0;
      say(
        'RF137_THE_SAME_RIG_UNDER_THE_SKIN_THAT_POSES_ITS_BONE_RENDERS_FRAMES_OF_A_REAL_SIZE',
        held,
        probeDetail(held, probes, `--skin extra: exit 0, ${pngs.length} frame(s) of ${wide}x${high} px, the size ${FRAMES_SIDECAR} records`),
        'issue #997: the refusal is about the skin posed, not the rig — the skin the sentence names is the one that draws it',
      );
    }

    // GY19 — the other road to one point: a bone scaled to 0 is refused in the second sentence, not the first.
    {
      const probes = [...buildProbe];
      const seen: string[] = [];
      const POINT = 'every drawn vertex sits at the one point';
      for (const [label, extra] of [['core', []], ['spine', ['--poser', 'spine']]] as const) {
        const out = `gy19-${label}`;
        const run = renderOf(collapsedRig.outDir, out, [...extra]);
        const said = refusalOf(run, 'render');
        seen.push(`${label}: exit ${String(run.status)}`);
        if (run.status !== 2) probes.push(`${label}: render exited ${String(run.status)}, not 2`);
        if (!said.includes(POINT) || !said.includes('slot "block" on bone "block"') || said.includes('unposed')) {
          probes.push(`${label}: render said ${JSON.stringify(said || run.stderr.trim().slice(0, 200))}`);
        }
        const written = filesUnder(join(work, out));
        if (written.length > 0) probes.push(`${label}: render wrote ${written.length} file(s)`);
      }
      // Without the Spine data a poser cannot say a bone is unposed, and says the point instead.
      const bare = libraryOf(unposedRig.outDir, 'core without the rig');
      if (!bare.startsWith(`under no skin, ${POINT} (0, 0)`)) probes.push(`the core poser without the rig said ${JSON.stringify(bare)}`);
      const held = probes.length === 0;
      say(
        'RF138_A_POSE_COLLAPSED_TO_ONE_POINT_BY_ITS_BONES_IS_REFUSED_BY_THE_POINT_NOT_BY_A_SKIN',
        held,
        probeDetail(held, probes, `${seen.join(', ')}: "${POINT}", nothing written; a bare core poser says the point too`),
        'issue #997, measured before the change: a static rig whose one bone has scale 0 wrote a 0x0 frame with exit 0 ' +
          'as well — the two sentences are what tells a reader to change a skin from what tells them to change a bone',
      );
    }

    // --- GY20–GY22: the framing box is over the slots that pose (issue #1000) ---
    // Measured on main before the change, through both posers: a rig with one
    // posed slot `live` at (30, 20) and one drawn slot `block` on a `skin: true`
    // bone no posed skin activates framed at 256x94 — the unposed slot's eight
    // zeros sat in the union box and pulled it to the origin, where nothing is
    // drawn — and the same rig without `block` at 256x55. A slot below an
    // active bone, on a child the skin leaves unposed, did the same.
    const liveBone = { name: 'live', parent: 'root', x: 30, y: 20, length: 12 };
    const liveSlot = { name: 'live', bone: 'live', attachment: 'live' };
    const liveArt = { live: { image: 'block.png' } };
    // The posed slot alone: the box every rig below must frame to.
    const liveRig = writeProbeRig({
      bones: [{ name: 'root' }, liveBone],
      slots: [liveSlot],
      skins: { default: { live: liveArt } },
    });
    const mixedRig = writeProbeRig({
      bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12, skin: true }, liveBone],
      slots: [...oneSlot, liveSlot],
      skins: { default: { ...defaultSkin, live: liveArt }, extra: { bones: ['block'], attachments: {} } },
    });
    // Unposed BELOW a posed chain: `arm` is active, its child `hand` is skin-required and unnamed, and the slot
    // hangs from `finger`, a bone with no skin flag of its own that is unposed only because its parent is.
    const belowRig = writeProbeRig({
      bones: [
        { name: 'root' },
        { name: 'arm', parent: 'root', x: -20, y: -10, length: 12 },
        { name: 'hand', parent: 'arm', x: 5, y: 0, length: 12, skin: true },
        { name: 'finger', parent: 'hand', x: 3, y: 0, length: 6 },
        liveBone,
      ],
      slots: [{ name: 'finger', bone: 'finger', attachment: 'block' }, liveSlot],
      skins: { default: { finger: { block: { image: 'block.png' } }, live: liveArt }, extra: { bones: ['hand'], attachments: {} } },
    });
    const framingProbe = [...buildOf(liveRig, slide), ...buildOf(mixedRig, slide), ...buildOf(belowRig, slide)];
    const viewportOf = (out: string): string => {
      const path = join(work, out, FRAMES_SIDECAR);
      return existsSync(path) ? JSON.stringify((JSON.parse(readFileSync(path, 'utf8')) as FramesSidecar).viewport) : 'none';
    };
    const sizeOf = (viewport: string): string => {
      if (viewport === 'none') return 'none';
      const v = JSON.parse(viewport) as FramesSidecar['viewport'];
      return `${v.pixelWidth}x${v.pixelHeight}`;
    };
    // Every frame PNG under `a` byte-equal to the same path under `b` — the poser's name in frames.json aside.
    const framesDiffer = (a: string, b: string): string[] => {
      const pngs = filesUnder(join(work, a)).filter((f) => f.endsWith('.png'));
      const other = filesUnder(join(work, b)).filter((f) => f.endsWith('.png'));
      if (pngs.length === 0) return [`${a} holds no PNG`];
      if (pngs.join('|') !== other.join('|')) return [`${a} holds ${pngs.length} PNG(s), ${b} ${other.length}`];
      return pngs.filter((f) => !readFileSync(join(work, a, f)).equals(readFileSync(join(work, b, f)))).map((f) => `${a}/${f} differs from ${b}'s`);
    };
    const libraryBox = (dir: string, through: 'data' | 'core'): string => {
      try {
        const posable = loadPosable(join(dir, 'skeleton.json'), join(dir, 'skeleton.atlas'), dir);
        if (through === 'data') return JSON.stringify(framingViewport(posable.data, 256));
        const choice = candidatePosers(posable.data, join(dir, 'skeleton.json'), join(dir, 'skeleton.atlas'), 'core');
        if (choice.core === null) return `no core poser: ${choice.why}`;
        return JSON.stringify(framingViewport(choice.core, 256, undefined, skinRosterOf(posable.data)));
      } catch (err) {
        return `threw: ${(err as Error).message}`;
      }
    };
    const liveRun = renderOf(liveRig.outDir, 'gy20-live');
    if (liveRun.status !== 0) framingProbe.push(`the posed slot alone: render exited ${String(liveRun.status)}`);
    const liveBox = viewportOf('gy20-live');
    const liveLibrary = libraryBox(liveRig.outDir, 'data');

    // GY20/GY21 — a drawn slot on an unposed bone beside a posed one, and one below a posed chain: framed to the posed slot alone.
    for (const [code, rig, label, why] of [
      [
        'RF139_A_DRAWN_SLOT_ON_A_BONE_THE_SKIN_LEAVES_UNPOSED_IS_NOT_IN_THE_FRAMING_BOX_THROUGH_EITHER_POSER',
        mixedRig,
        'gy20',
        'issue #1000, measured before the change: the unposed slot drew no pixel, yet its eight zeros sat in the union box — ' +
          '256x94 frames through both posers where the posed slot alone gives 256x55, every frame of the shot framed to the origin',
      ],
      [
        'RF140_A_DRAWN_SLOT_BELOW_AN_ACTIVE_BONE_ON_A_CHILD_THE_SKIN_LEAVES_UNPOSED_IS_NOT_IN_THE_FRAMING_BOX_EITHER',
        belowRig,
        'gy21',
        'issue #1000: "unposed" is the bone and every ancestor (`unposedBones`), so a slot on a plain bone below a ' +
          'skin-required one is off the box as well — the half the runtime\'s own `active` flag does not say',
      ],
    ] as const) {
      const probes = [...framingProbe];
      for (const [poser, extra] of [['core', []], ['spine', ['--poser', 'spine']]] as const) {
        const run = renderOf(rig.outDir, `${label}-${poser}`, [...extra]);
        if (run.status !== 0) probes.push(`${poser}: render exited ${String(run.status)}: ${run.stderr.trim().slice(0, 200)}`);
        const box = viewportOf(`${label}-${poser}`);
        if (box !== liveBox) probes.push(`${poser}: framed to ${sizeOf(box)} ${box}, the posed slot alone to ${sizeOf(liveBox)} ${liveBox}`);
      }
      // Both posers draw the same bytes, and the unposed slot adds no pixel to the posed slot's frames.
      probes.push(...framesDiffer(`${label}-core`, `${label}-spine`), ...framesDiffer(`${label}-core`, 'gy20-live'));
      for (const through of ['data', 'core'] as const) {
        const box = libraryBox(rig.outDir, through);
        if (box !== liveLibrary) probes.push(`framingViewport over the ${through} said ${box}, over the posed slot alone ${liveLibrary}`);
      }
      // The same rig under the skin that poses the bone counts the slot again: the box follows the skin, not the name.
      const posedUnder = renderOf(rig.outDir, `${label}-extra`, ['--skin', 'extra']);
      if (posedUnder.status !== 0) probes.push(`--skin extra: render exited ${String(posedUnder.status)}`);
      else if (viewportOf(`${label}-extra`) === liveBox) probes.push('--skin extra framed to the posed slot alone, though it poses the other slot too');
      const held = probes.length === 0;
      say(
        code,
        held,
        probeDetail(
          held,
          probes,
          `both posers framed to ${sizeOf(liveBox)}, the posed slot's own box, frames byte-identical to it; ` +
            `--skin extra, which poses the slot, frames to ${sizeOf(viewportOf(`${label}-extra`))}`,
        ),
        why,
      );
    }

    // GY22 — the plant: the box counted over every drawn slot again, as before #1000, reads the origin-pulled frame.
    {
      const probes = [...framingProbe];
      let detail = '';
      try {
        const posable = loadPosable(join(mixedRig.outDir, 'skeleton.json'), join(mixedRig.outDir, 'skeleton.atlas'), mixedRig.outDir);
        // A copy of the pre-#1000 box: every drawn piece, the unposed slot's included.
        const sets = posable.data.animations.map((a) => sampleAnimation(posable.data, a.name, FRAMING_FPS, { unclipped: true }));
        const box = unionBounds(sets);
        const pad = Math.max(box.maxX - box.minX, box.maxY - box.minY) * PAD;
        const old = viewportFor(box.minX - pad, box.minY - pad, box.maxX + pad, box.maxY + pad, 256);
        const now = framingViewport(posable.data, 256);
        const alone = JSON.parse(liveLibrary) as ReturnType<typeof framingViewport>;
        const oldSize = `${old.width}x${old.height}`;
        const aloneSize = alone === null ? 'none' : `${alone.width}x${alone.height}`;
        if (JSON.stringify(old) === liveLibrary) probes.push('the planted box is the posed slot\'s own, so the controls above cannot tell the two apart');
        if (!(box.minX <= 0 && box.minY <= 0)) probes.push(`the planted box does not reach the origin: (${box.minX}, ${box.minY})`);
        if (JSON.stringify(now) !== liveLibrary) probes.push(`the framing as it stands said ${JSON.stringify(now)}, not the posed slot's ${liveLibrary}`);
        detail = `the old box reaches (${box.minX}, ${box.minY}) and frames ${oldSize}; the posed slot alone and the framing now ${aloneSize}`;
      } catch (err) {
        probes.push(`the plant did not run: ${(err as Error).message}`);
      }
      const held = probes.length === 0;
      say(
        'RF141_THE_PRE_1000_BOX_OVER_EVERY_DRAWN_SLOT_PLANTED_BACK_IS_PULLED_TO_THE_ORIGIN_AND_READ',
        held,
        probeDetail(held, probes, detail),
        'issue #1000: a gate nobody has seen fail is not a gate — the plant is the box with the unposed slot counted ' +
          'again, and it has to differ from the box the controls above hold',
      );
    }
    rmSync(work, { recursive: true, force: true });
    for (const dirs of [unposedRig, posedRig, collapsedRig, liveRig, mixedRig, belowRig]) rmSync(dirs.dir, { recursive: true, force: true });
  }

  rmSync(turn.dir, { recursive: true, force: true });
  rmSync(spin.dir, { recursive: true, force: true });
  return bad;
}

export { runGeometryExportSuite };
