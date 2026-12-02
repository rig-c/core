import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { firstFew, probeDetail, reportCase } from '../support/report.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { runCli } from '../support/run-cli.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { poseChecker, type PosePlacementTruth, poseTruthOf } from '../support/pose-fixture-helpers.ts';
import { INGEST_CORPUS_ROOT } from '../support/corpus-root.ts';
import * as poseSearch from '../../src/pose.ts';
import {
  AMBIGUITY_ABSOLUTE,
  COARSE_GRID,
  COARSE_ROTATION_STEP,
  DEFAULT_MAX_RESIDUAL,
  DEFAULT_SCALE_MAX,
  DEFAULT_SCALE_MIN,
  estimatePose,
  legibilityReading,
  normaliseDegrees,
  POSE_SPEC,
  poseLines,
  ROTATION_FREE_TOLERANCE,
  rotationLadder,
  SCALE_STEPS_PER_OCTAVE,
  searchRotationClause,
  POSE_FLOOR,
  repeatedPlaces,
  REPEAT_DISTANCE_SPANS,
  REPEAT_SCALE_RATIO,
  windowEdgeNote,
  type PoseCoarseGrid,
  type PosePlacement,
  type PoseTrace,
  type PoseWall,
  type PoseReport,
} from '../../src/pose.ts';
import { compile } from '../../src/compile.ts';
import {
  BACKGROUND,
  loadPosable,
  projector,
  renderFrame,
  sampleAnimation,
  sampleSetupPose,
  throughPoser,
  unionBounds,
  viewportOfSize,
} from '../../src/render.ts';
import { Plate, readPlate, type RGBA } from '../../tools/plate.ts';
import {
  FLOOR_EXAMPLE,
  FLOOR_FAIL_RATE,
  FLOOR_WITHIN_PX,
  floorCell,
  floorCorpusPresent,
  floorSlots,
  floorTrial,
  loadFloorScenes,
  searchLine,
  type FloorCell,
  type FloorTexture,
} from '../../tools/pose_floor.ts';
import { loadCandidate } from '../../src/render_shared.ts';
import { ROOT } from '../support/root.ts';

// ---------------------------------------------------------------------------
// reading a pose frame — pose (issue #241)
// ---------------------------------------------------------------------------
//
// ⭐ Why this suite can exist at all, and what shape that gives it. Every number
// `rigc pose` prints is an estimate of something nobody wrote down: it is handed
// a picture and loose parts and it has to work out where each part sits. So the
// only honest way to check it is to build the picture from placements we DO know
// — a rig with chosen bone angles, rendered by `src/render.ts` — and then ask the
// estimator, which never sees the rig, whether it can read them back.
//
// 🔒 The ground truth is derived from the posed quads and the viewport, not from
// the numbers in the rig spec: three corners of a region and its own UVs give the
// affine map from part pixels to frame pixels, and the placement is that map's
// centre, rotation and scale. That keeps the yardstick on the side of the drawing
// rather than the side of the arithmetic — a compiler bug that moved the art would
// move the truth with it, and the estimator would still have to agree.
//
// ⚠️ The tolerances are the METHOD FLOOR of a raster compare, and they are stated
// here with what was measured rather than left as round numbers. The frame is a
// bilinear resampling of the part with its edge pixels dropped below half
// coverage, so the pixels the estimator matches are not the part's pixels; and the
// objective charges for every part pixel that lands off the figure while charging
// nothing for figure left uncovered, which puts the optimum a fraction inside the
// true silhouette. Measured on this fixture, re-baselined 2026-09-03 under the
// premultiplied objective (issue #306): translation within 0.16 px, rotation
// within 0.27°, scale 0.8–3.1% LOW on every one of five parts — a consistent
// sign, which is what a systematic half-pixel of silhouette looks like over a
// part 30 px across. The bars below sit a few times clear of each. ⚠️ The scale
// band was 2–4% and the translation 0.12 px when first stated; two of the three
// intervening moves are not #306's — this fixture's arm plate grew from 10x26 to
// 10x30 with `chainfit`, and the frame it is read out of is rendered by
// `bilinear`, which #301 moved. #306's own contribution is the narrowing: the two
// arms come in 2.8% and 3.1% low where they were 3.4% and 3.6%.
const POSE_TOLERANCE = { translate: 1, rotateDeg: 2, scaleRatio: 0.08 };

/**
 * A smoothly shaded ball of concentric rings.
 *
 * Rotation-symmetric on purpose — that is the degree of freedom `pose` has to
 * report as free — while the ring spacing still pins its SCALE, so the control is
 * about rotation alone and not about a uniform disc nothing can size.
 */
function poseBall(size: number): Plate {
  const p = new Plate(size, size);
  const r = size / 2 - 1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2);
      if (d > r + 0.5) continue;
      const wave = (Math.cos((d / r) * Math.PI * 3) + 1) / 2;
      p.set(x, y, [
        Math.round(60 + wave * 150),
        Math.round(160 + wave * 60),
        Math.round(90 + wave * 40),
        Math.round(255 * Math.max(0, Math.min(1, r + 0.5 - d))),
      ]);
    }
  }
  return p;
}

/** How far one estimate is from one truth, in the three units the tolerances are stated in. */
function poseDelta(got: PosePlacement, want: PosePlacementTruth): { translate: number; rotateDeg: number; scaleRatio: number } {
  let turn = (((got.rotationDeg - want.rotationDeg) % 360) + 360) % 360;
  if (turn > 180) turn -= 360;
  return {
    translate: Math.hypot(got.x - want.x, got.y - want.y),
    rotateDeg: Math.abs(turn),
    scaleRatio: Math.abs(got.scale / want.scale - 1),
  };
}

function poseWithin(d: { translate: number; rotateDeg: number; scaleRatio: number }): boolean {
  return (
    d.translate <= POSE_TOLERANCE.translate &&
    d.rotateDeg <= POSE_TOLERANCE.rotateDeg &&
    d.scaleRatio <= POSE_TOLERANCE.scaleRatio
  );
}

function poseSay(d: { translate: number; rotateDeg: number; scaleRatio: number }): string {
  return `Δpos ${d.translate.toFixed(2)}px Δrot ${d.rotateDeg.toFixed(2)}° Δscale ${(d.scaleRatio * 100).toFixed(1)}%`;
}

/**
 * The fixture: five plates, a rig that poses them at chosen angles, and one
 * rendered frame with the placements it implies.
 *
 * ⚠️ The viewport is built by hand rather than by `framingViewport`, and the scale
 * 1.15 is the reason. A fitted viewport lands wherever the figure's bounds put it,
 * which for this rig is a scale outside `pose`'s own default window — the control
 * would then be measuring the window rather than the estimator. 1.15 also sits
 * deliberately BETWEEN two rungs of the coarse scale ladder (1.0 and 1.26), so a
 * pass means the refinement actually moved rather than landing on a rung.
 *
 * The two arms carry the SAME plate at mirrored angles. That is the ambiguity
 * control: one PNG, two places in the picture that explain it equally well, and
 * the instrument must report both rather than pick.
 *
 * `headScale`, when given, draws the head's attachment at that `scaleX`/`scaleY`
 * — the frame #719's landing measured and #737 is about: one picture at 1.15
 * frame pixels per unit whose parts do NOT all share that scale, so one part's
 * truth can sit outside a window that holds the rest. Absent, the rig spec is
 * the one this fixture has always written, byte for byte.
 */
function buildPoseFixture(headScale?: number): {
  dir: string;
  parts: string;
  framePath: string;
  clearPath: string;
  truth: Map<string, PosePlacementTruth>;
} {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-pose-'));
  const parts = join(dir, 'parts');
  mkdirSync(parts, { recursive: true });

  const torso = poseChecker(24, 36, [60, 90, 160, 255], [110, 140, 200, 255], 6);
  torso.rect(0, 0, 24, 4, [220, 60, 60, 255]);
  torso.writePng(join(parts, 'torso.png'));

  const arm = poseChecker(10, 30, [200, 160, 60, 255], [150, 110, 30, 255], 5);
  arm.rect(0, 0, 10, 3, [40, 40, 40, 255]);
  arm.writePng(join(parts, 'arm.png'));

  const head = poseChecker(22, 22, [230, 200, 170, 255], [200, 160, 130, 255], 11);
  head.rect(2, 4, 5, 4, [30, 30, 30, 255]);
  head.rect(15, 4, 5, 4, [30, 30, 30, 255]);
  head.writePng(join(parts, 'head.png'));

  poseBall(32).writePng(join(parts, 'ball.png'));

  // The three decoys. None of them is in the rig, so none of them is in the
  // picture, and each has to come back refused for its own reason.
  poseChecker(20, 20, [255, 0, 255, 255], [0, 255, 255, 255], 4).writePng(join(parts, 'foreign.png'));
  poseChecker(700, 700, [10, 10, 10, 255], [250, 250, 250, 255], 40).writePng(join(parts, 'toobig.png'));
  new Plate(16, 16).writePng(join(parts, 'blank.png'));

  const rigPath = join(dir, 'pose.rig.json');
  writeFileSync(
    rigPath,
    `${JSON.stringify(
      {
        spec: 'rigc-rig/1',
        name: 'pose_probe',
        skeleton: { width: 200, height: 200 },
        bones: [
          { name: 'root' },
          { name: 'torso', parent: 'root', x: 0, y: 0 },
          { name: 'head', parent: 'torso', x: 0, y: 34 },
          // Inboard enough that each arm covers part of the torso: the torso is
          // then the occlusion control, measured rather than asserted.
          { name: 'arm_l', parent: 'torso', x: -15, y: 8, rotation: 35 },
          { name: 'arm_r', parent: 'torso', x: 15, y: 8, rotation: -35 },
          { name: 'ball', parent: 'torso', x: 0, y: -34 },
        ],
        slots: [
          { name: 'torso', bone: 'torso', attachment: 'torso' },
          { name: 'head', bone: 'head', attachment: 'head' },
          { name: 'arm_l', bone: 'arm_l', attachment: 'arm_l' },
          { name: 'arm_r', bone: 'arm_r', attachment: 'arm_r' },
          { name: 'ball', bone: 'ball', attachment: 'ball' },
        ],
        skins: {
          default: {
            torso: { torso: { image: 'torso.png' } },
            head: {
              head:
                headScale === undefined
                  ? { image: 'head.png' }
                  : { image: 'head.png', scaleX: headScale, scaleY: headScale },
            },
            arm_l: { arm_l: { image: 'arm.png' } },
            arm_r: { arm_r: { image: 'arm.png' } },
            ball: { ball: { image: 'ball.png' } },
          },
        },
      },
      null,
      2,
    )}\n`,
  );
  const motionPath = join(dir, 'pose.motion.json');
  writeFileSync(
    motionPath,
    `${JSON.stringify({ spec: 'rigc-motion/1', archetype: 'pose_probe', cut: 'pose_probe', easings: {}, animations: {} }, null, 2)}\n`,
  );
  const outDir = join(dir, 'spine');
  const built = compile({ rigPath, motionPath, outDir, imagesDir: parts });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'skeleton.json'), built.skeletonText);
  writeFileSync(join(outDir, 'skeleton.atlas'), built.atlasText);

  const posable = loadPosable(join(outDir, 'skeleton.json'), join(outDir, 'skeleton.atlas'), outDir);
  const frames = sampleSetupPose(posable.data);
  const bounds = unionBounds([frames]);
  const scale = 1.15;
  const pad = 12;
  const worldW = bounds.maxX - bounds.minX + pad * 2;
  const worldH = bounds.maxY - bounds.minY + pad * 2;
  const viewport = viewportOfSize(
    bounds.minX - pad,
    bounds.minY - pad,
    worldW,
    worldH,
    scale,
    Math.round(worldW * scale),
    Math.round(worldH * scale),
  );
  const plate = renderFrame(frames[0], posable.pages, viewport, BACKGROUND);
  const framePath = join(dir, 'poseA.png');
  plate.writePng(framePath);

  // The same picture with the flat ground knocked out to transparency, so the
  // other branch of background detection has something real to read.
  const clear = new Plate(plate.width, plate.height);
  for (let y = 0; y < plate.height; y++) {
    for (let x = 0; x < plate.width; x++) {
      const c = plate.get(x, y);
      clear.set(x, y, c[0] === BACKGROUND[0] && c[1] === BACKGROUND[1] && c[2] === BACKGROUND[2] ? [0, 0, 0, 0] : c);
    }
  }
  const clearPath = join(dir, 'poseA_clear.png');
  clear.writePng(clearPath);

  const project = projector(viewport);
  const truth = new Map<string, PosePlacementTruth>();
  for (const piece of frames[0].pieces) {
    const page = posable.pages.get(piece.page);
    if (piece.kind !== 'region' || !page) continue;
    truth.set(piece.slot, poseTruthOf(piece, page, project));
  }
  return { dir, parts, framePath, clearPath, truth };
}

/**
 * Two copies of one plate side by side — the shape PO02's fixture does not have
 * (issue #1519).
 *
 * ⭐ PO02's arms are one span apart and 70° apart in rotation, and that shape was
 * caught by the coarse grid releases before 1.4.0 used: a quarter-span stride
 * with two cells of suppression. This one is a pair of legs: centres
 * `distanceSpans` of the plate's span apart, `apartDeg` apart in rotation, and
 * the same scale — which that grid collapsed onto ONE placement, printed
 * `PLACE` with no alternate and the other leg tens of pixels off its truth,
 * because the second basin fell between two anchors and the suppression radius
 * swallowed it. So PO02 passed on those releases while a picture of this shape
 * was being read wrong, and only a fixture of this shape can hold the grid.
 *
 * The geometry is the selftest's own, not a copy of the picture it was found
 * on: an 18x34 plate at 1.1 frame px per unit, 0.6 span and 6° apart. It was
 * picked because its NEIGHBOURS behave the same — at 1.1, every distance from
 * 0.55 to 0.65 span and every angle from 3° to 8° gave both legs on the current
 * grid and one on the planted one — so a later change to the search moves this
 * control only by moving the shape's whole neighbourhood.
 *
 * `secondScale`, when given, draws the second copy at that scale: two far
 * places at DIFFERENT sizes, the other reading of an ambiguity (PO35).
 *
 * `halfTurn` draws a plate that a half-turn maps onto itself, pixel for pixel —
 * 18x30 in 6 px checks, three by five cells, so the turn moves every cell by an
 * even count and keeps its colour, with the dark band at BOTH ends — so the
 * search's own quarter- and half-turn polish finds a second fit at a copy's
 * own centre (issue #1526). Not round, so `rotationFree` does not take it.
 */
function buildTwinPoseFixture(o: { distanceSpans: number; apartDeg: number; secondScale?: number; halfTurn?: boolean }): {
  dir: string;
  parts: string;
  framePath: string;
  truth: [PosePlacementTruth, PosePlacementTruth];
} {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-pose-twins-'));
  const parts = join(dir, 'parts');
  mkdirSync(parts, { recursive: true });
  const leg = poseChecker(18, o.halfTurn === true ? 30 : 34, [70, 120, 60, 255], [120, 170, 90, 255], 6);
  if (o.halfTurn === true) leg.rect(0, 0, leg.width, 5, [60, 40, 30, 255]);
  leg.rect(0, leg.height - 5, leg.width, 5, [60, 40, 30, 255]);
  leg.writePng(join(parts, 'leg.png'));
  const apart = o.distanceSpans * Math.max(leg.width, leg.height);
  const second = o.secondScale === undefined ? { image: 'leg.png' } : { image: 'leg.png', scaleX: o.secondScale, scaleY: o.secondScale };
  const rigPath = join(dir, 'twins.rig.json');
  writeFileSync(
    rigPath,
    `${JSON.stringify(
      {
        spec: 'rigc-rig/1',
        name: 'twin_probe',
        skeleton: { width: 200, height: 200 },
        bones: [
          { name: 'root' },
          { name: 'leg_a', parent: 'root', x: -apart / 2, y: 0, rotation: o.apartDeg / 2 },
          { name: 'leg_b', parent: 'root', x: apart / 2, y: 0, rotation: -o.apartDeg / 2 },
        ],
        slots: [
          { name: 'leg_a', bone: 'leg_a', attachment: 'leg' },
          { name: 'leg_b', bone: 'leg_b', attachment: 'leg' },
        ],
        skins: { default: { leg_a: { leg: { image: 'leg.png' } }, leg_b: { leg: second } } },
      },
      null,
      2,
    )}\n`,
  );
  const motionPath = join(dir, 'twins.motion.json');
  writeFileSync(
    motionPath,
    `${JSON.stringify({ spec: 'rigc-motion/1', archetype: 'twin_probe', cut: 'twin_probe', easings: {}, animations: {} }, null, 2)}\n`,
  );
  const outDir = join(dir, 'spine');
  const built = compile({ rigPath, motionPath, outDir, imagesDir: parts });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'skeleton.json'), built.skeletonText);
  writeFileSync(join(outDir, 'skeleton.atlas'), built.atlasText);
  const posable = loadPosable(join(outDir, 'skeleton.json'), join(outDir, 'skeleton.atlas'), outDir);
  const frames = sampleSetupPose(posable.data);
  const bounds = unionBounds([frames]);
  // Off the coarse ladder's rungs for the reason `buildPoseFixture` gives.
  const scale = 1.1;
  const pad = 12;
  const worldW = bounds.maxX - bounds.minX + pad * 2;
  const worldH = bounds.maxY - bounds.minY + pad * 2;
  const viewport = viewportOfSize(bounds.minX - pad, bounds.minY - pad, worldW, worldH, scale, Math.round(worldW * scale), Math.round(worldH * scale));
  const framePath = join(dir, 'twins.png');
  renderFrame(frames[0], posable.pages, viewport, BACKGROUND).writePng(framePath);
  const project = projector(viewport);
  const truthOf = (slot: string): PosePlacementTruth => {
    const piece = frames[0].pieces.find((p) => p.slot === slot);
    const page = piece === undefined ? undefined : posable.pages.get(piece.page);
    if (piece === undefined || page === undefined || piece.kind !== 'region') throw new Error(`internal: the twin fixture posed no region "${slot}"`);
    return poseTruthOf(piece, page, project);
  };
  return { dir, parts, framePath, truth: [truthOf('leg_a'), truthOf('leg_b')] };
}

/** Each truth's nearest reported placement, by centre, as the three tolerances measure it. */
function poseNearestEach(
  found: readonly PosePlacement[],
  truths: readonly PosePlacementTruth[],
): ({ translate: number; rotateDeg: number; scaleRatio: number } | null)[] {
  return truths.map((t) => {
    let best: { translate: number; rotateDeg: number; scaleRatio: number } | null = null;
    for (const p of found) {
      const d = poseDelta(p, t);
      if (best === null || d.translate < best.translate) best = d;
    }
    return best;
  });
}

/** Public repeated-part controls, with truth composed from authored attachment/bone transforms. */
function realRepeatedPoseFixtures(): { name: string; images: string; part: string; frame: string; truth: PosePlacementTruth }[] {
  const root = mkdtempSync(join(harnessTemp(), 'rigc-pose-repeats-'));
  const official = (example: string, file: string) => ({
    name: example, skeleton: join(INGEST_CORPUS_ROOT, example, 'export', file),
    atlas: join(INGEST_CORPUS_ROOT, example, 'export', `${example}.atlas`),
    images: join(INGEST_CORPUS_ROOT, example, 'images'), gallery: false,
  });
  const rideOut = join(root, 'ride', 'build');
  const build = runCli(['build', '--rig', 'gallery/ride/rig.json', '--motion', 'gallery/ride/motion.json', '--images', 'gallery/ride/parts', '--out', rideOut]);
  if (build.status !== 0) throw new Error(`repeat control build refused: ${build.stderr}\n${build.stdout}`);
  const sources = [
    official('4-wave-principle', '4-wave-principle-ess.json'),
    official('8-follow-through', '8-follow-through-pro-pendulum.json'),
    { name: 'ride', skeleton: join(rideOut, 'skeleton.json'), atlas: join(rideOut, 'skeleton.atlas'), images: resolve('gallery/ride/parts'), gallery: true },
  ];
  const out: ReturnType<typeof realRepeatedPoseFixtures> = [];
  interface Entry { x?: number; y?: number; rotation?: number; width: number; height: number; scaleX?: number; scaleY?: number }
  interface Source { slots: { name: string; bone: string }[]; skins: { name: string; attachments: Record<string, Record<string, Entry>> }[] }
  for (const source of sources) {
    if (!existsSync(source.skeleton) || !existsSync(source.atlas) || !existsSync(source.images)) {
      console.log(`  SKIP  repeated-part control ${source.name}: run \`bun run fetch-examples\`; this is a HOLE, not a pass.`);
      continue;
    }
    const text = readFileSync(source.skeleton, 'utf8');
    const doc = JSON.parse(text) as Source;
    const candidate = loadCandidate({ skeletonText: text, atlasText: readFileSync(source.atlas, 'utf8'), atlasDir: dirname(source.atlas), label: source.name }, { skeleton: source.skeleton, atlas: source.atlas }, undefined);
    const frames = throughPoser(candidate.choice, (poser) => {
      const result = [{ name: 'setup', frame: sampleSetupPose(poser, { texture: true, bones: true })[0] }];
      const animations = source.gallery ? poser.animations : [poser.animations.find((a) => a.name === 'walk') ?? poser.animations[0]].filter((a) => a !== undefined);
      for (const animation of animations) {
        const all = sampleAnimation(poser, animation.name, 20, { texture: true, bones: true });
        result.push({ name: `${animation.name}-mid`, frame: all[Math.floor((all.length - 1) / 2)] });
      }
      return result;
    }).value;
    const bounds = unionBounds(frames.map((f) => [f.frame]));
    const minX = Math.floor(bounds.minX) - 16, minY = Math.floor(bounds.minY) - 16;
    const width = Math.ceil(bounds.maxX) + 16 - minX, height = Math.ceil(bounds.maxY) + 16 - minY;
    const viewport = viewportOfSize(minX, minY, width, height, 1, width, height);
    const project = projector(viewport);
    const requested = source.name === '4-wave-principle' ? [['setup', 'chain-4'], ['ball-catch-mid', 'chain-4']] : source.name === 'ride' ? [['ride-mid', 'leg_l']] : [['setup', 'chain-2']];
    for (const [frameName, slotName] of requested) {
      const f = frames.find((f) => f.name === frameName)?.frame;
      const slot = doc.slots.find((s) => s.name === slotName);
      const bone = f?.bones?.find((b) => b.name === slot?.bone);
      const entry = doc.skins.find((s) => s.name === 'default')?.attachments[slotName]?.[slotName];
      if (!f || !slot || !bone || !entry) throw new Error(`repeat control cannot resolve ${source.name}/${frameName}/${slotName}`);
      const part = join(source.images, `${slotName}.png`), plate = readPlate(part);
      const radians = (entry.rotation ?? 0) * Math.PI / 180, c = Math.cos(radians), s = Math.sin(radians);
      const sx = entry.width / plate.width * (entry.scaleX ?? 1), sy = entry.height / plate.height * (entry.scaleY ?? 1);
      const ax = (bone.a * c + bone.b * s) * sx, ay = (bone.c * c + bone.d * s) * sx;
      const bx = (bone.a * -s + bone.b * c) * -sy, by = (bone.c * -s + bone.d * c) * -sy;
      if (Math.abs(Math.hypot(ax, ay) - Math.hypot(bx, by)) > 1e-6 || Math.abs(ax * bx + ay * by) > 1e-6) throw new Error('repeat control is not a rigid similarity');
      const [x, y] = project(bone.worldX + bone.a * (entry.x ?? 0) + bone.b * (entry.y ?? 0), bone.worldY + bone.c * (entry.x ?? 0) + bone.d * (entry.y ?? 0));
      const truth = { x, y, rotationDeg: Math.atan2(-ay, ax) * 180 / Math.PI, scale: Math.hypot(ax, ay) * viewport.scale };
      const dir = join(root, source.name); mkdirSync(dir, { recursive: true });
      const frame = join(dir, `${frameName}.png`); renderFrame(f, candidate.pages, viewport, BACKGROUND).writePng(frame);
      out.push({ name: `${source.name}/${frameName}/${slotName}`, images: source.images, part, frame, truth });
    }
  }
  return out;
}

function runPoseSuite(): number {
  console.log('\n── reading a pose frame: pose (issue #241) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const fixture = buildPoseFixture();
  const report = estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath });
  const byName = new Map(report.parts.map((p) => [p.part, p]));
  const want = (slot: string): PosePlacementTruth => {
    const t = fixture.truth.get(slot);
    if (!t) throw new Error(`internal: the fixture posed no slot "${slot}"`);
    return t;
  };

  // --- the placements themselves -------------------------------------------
  {
    const singles: [string, string][] = [
      ['torso.png', 'torso'],
      ['head.png', 'head'],
      ['ball.png', 'ball'],
    ];
    const rows = singles.map(([file, slot]) => {
      const got = byName.get(file)?.placement;
      return { file, ok: got !== undefined && got !== null, delta: got ? poseDelta(got, want(slot)) : null };
    });
    const ok = rows.every((r) => r.ok && r.delta !== null && poseWithin(r.delta));
    say(
      'PO01_KNOWN_PLACEMENTS_ARE_READ_BACK_OUT_OF_THE_PICTURE',
      ok,
      rows.map((r) => `${r.file}: ${r.delta ? poseSay(r.delta) : 'no placement'}`).join('  ·  '),
      'the whole command is this claim; a `pose` that cannot recover a placement it was shown is a plausible-number generator',
    );
  }

  // --- two identical limbs --------------------------------------------------
  {
    const arm = byName.get('arm.png');
    const found = arm?.placement ? [arm.placement, ...arm.alternates] : [];
    const nearest = (slot: string): { translate: number; rotateDeg: number; scaleRatio: number } | null => {
      const t = want(slot);
      let best: { translate: number; rotateDeg: number; scaleRatio: number } | null = null;
      for (const p of found) {
        const d = poseDelta(p, t);
        if (best === null || d.translate < best.translate) best = d;
      }
      return best;
    };
    const left = nearest('arm_l');
    const right = nearest('arm_r');
    const ok =
      arm !== undefined &&
      arm.ambiguous &&
      arm.alternates.length >= 1 &&
      left !== null &&
      right !== null &&
      poseWithin(left) &&
      poseWithin(right);
    say(
      'PO02_TWO_IDENTICAL_LIMBS_COME_BACK_AS_TWO_PLACEMENTS',
      ok,
      arm === undefined
        ? 'arm.png is not in the report'
        : `ambiguous=${arm.ambiguous}, ${1 + arm.alternates.length} placement(s); ` +
          `arm_l ${left ? poseSay(left) : 'unmatched'}; arm_r ${right ? poseSay(right) : 'unmatched'}`,
      'picking one of two equally good optima silently is the failure this instrument was specified to refuse',
    );
  }

  // --- PO34–PO35: twins a fraction of a span apart (issue #1519) -------------
  {
    const twins = buildTwinPoseFixture({ distanceSpans: 0.6, apartDeg: 6 });
    // 🌱 The plant is the grid releases before 1.4.0 searched on — a quarter-span
    // stride and two cells of suppression, the pair of numbers that, put back
    // alone, made a pair of legs come back as one placement (issue #1517).
    const planted: PoseCoarseGrid = { strideFraction: 0.25, suppressionCells: 2, minimaPerScale: 5 };
    const read = (grid: PoseCoarseGrid) => {
      const part = estimatePose({ imagesDir: twins.parts, framePath: twins.framePath, coarseGrid: grid, coarsePolicy: grid === planted ? 'legacy-only' : 'short-support' }).parts[0];
      const found = part?.placement ? [part.placement, ...part.alternates] : [];
      const [a, b] = poseNearestEach(found, twins.truth);
      const held = part !== undefined && part.ambiguous && a !== null && b !== null && poseWithin(a) && poseWithin(b);
      const says =
        part === undefined
          ? 'leg.png is not in the report'
          : `ambiguous=${part.ambiguous}, ${found.length} placement(s); leg_a ${a ? poseSay(a) : 'unmatched'}; ` +
            `leg_b ${b ? poseSay(b) : 'unmatched'}`;
      return { part, held, says };
    };
    const tree = read(COARSE_GRID);
    const plant = read(planted);
    say(
      'PO34_TWINS_SIX_TENTHS_OF_A_SPAN_APART_COME_BACK_AS_TWO_PLACEMENTS',
      tree.held && !plant.held,
      `two copies of leg.png 0.6 span and 6° apart at one scale: ${tree.says}. With the coarse grid planted at ` +
        `stride ${planted.strideFraction} of the span and suppression ${planted.suppressionCells} cell(s) — the grid ` +
        `releases before 1.4.0 searched on: ${plant.says}${plant.held ? ' — the plant did NOT fire' : ''}`,
      'PO02\'s twins are a span and 70° apart, a shape the old grid already caught, so it passed while a pair of ' +
        'legs 0.6 span apart was printed as one confident placement with the other leg tens of pixels off (issue #1519)',
    );

    // ⭐ The reading has two branches for an ambiguity above the floor, and each
    // is held on a picture of its own shape AND on a forged alternate that must
    // move it to the other one — so neither branch passes by never being taken.
    const eyes = buildTwinPoseFixture({ distanceSpans: 1.6, apartDeg: 6, secondScale: 0.92 });
    const eyesPart = estimatePose({ imagesDir: eyes.parts, framePath: eyes.framePath }).parts[0];
    const ROUTE = 'MOTION.md §2.2 🔀';
    const WINDOW = 'tells the two apart';
    const branch = (reading: string): 'route' | 'window' | 'neither' =>
      reading.includes(ROUTE) && !reading.includes(WINDOW) ? 'route' : reading.includes(WINDOW) && !reading.includes(ROUTE) ? 'window' : 'neither';
    // 📍 Twins whose plate a half-turn maps onto itself (issue #1526): the
    // search's own turn polish keeps a second fit at a copy's own centre, which
    // put the nearest alternate 0 spans from the best and sent this shape to the
    // window sentence until the margin was grouped into places. One span apart,
    // between neighbours at 0.6 and 1.6 that read the same way.
    const turned = buildTwinPoseFixture({ distanceSpans: 1, apartDeg: 6, halfTurn: true });
    const turnedPart = estimatePose({ imagesDir: turned.parts, framePath: turned.framePath }).parts[0];
    const replant = (
      part: typeof eyesPart | undefined,
      forge: (best: PosePlacement, alt: PosePlacement) => PosePlacement,
      samePlaceSpans?: number,
    ): string => {
      if (part?.placement == null || part.legibility === null) return '';
      const best = part.placement;
      const span = Math.max(part.legibility.width, part.legibility.height) * best.scale;
      const forged = part.alternates.map((alt) => forge(best, alt));
      return legibilityReading(part.legibility, 'ambiguous', repeatedPlaces(best, forged, span, samePlaceSpans));
    };
    // 🔒 The one judge every shape and every plant goes through: a reading that
    // is not the branch its shape has is a fault named by what was read.
    type Branch = 'route' | 'window';
    const misread = (what: string, reading: string, want: Branch): string[] =>
      branch(reading) === want ? [] : [`${what}: read ${branch(reading)}, wanted ${want}`];
    const other = (b: Branch): Branch => (b === 'route' ? 'window' : 'route');
    const twinPart = tree.part;
    const twinReading = twinPart?.legibility?.reading ?? '';
    const eyesReading = eyesPart?.legibility?.reading ?? '';
    const turnedReading = turnedPart?.legibility?.reading ?? '';
    const cli = runCli(['pose', '--images', twins.parts, '--frame', twins.framePath, '--out', join(twins.dir, 'pose.json')]);
    const guide = readFileSync(resolve(ROOT, 'docs/AUTHORING.md'), 'utf8');
    // Each plant names the shape it forges and that shape's own branch; it is
    // caught when the judge, asked for that branch, names the OTHER one.
    const plants: [string, string, Branch][] = [
      [
        `the twins' alternate moved off the best's scale by twice the ${REPEAT_SCALE_RATIO} bar`,
        replant(twinPart, (best, alt) => ({ ...alt, scale: best.scale * (1 + 2 * REPEAT_SCALE_RATIO) })),
        'route',
      ],
      ["the twins' alternate moved onto the best's centre", replant(twinPart, (best, alt) => ({ ...alt, x: best.x, y: best.y })), 'route'],
      ["the far pair's alternate put at the best's scale", replant(eyesPart, (best, alt) => ({ ...alt, scale: best.scale })), 'window'],
      [
        'the turned twins with the grouping into places planted out (radius 0, the minimum over every alternate)',
        replant(turnedPart, (_best, alt) => alt, 0),
        'route',
      ],
    ];
    const probes: string[] = [];
    if (!(twinPart?.ambiguous ?? false) || twinPart?.legibility?.floor !== 'above') probes.push('the twins are not an ambiguity above the floor');
    probes.push(...misread('the twins', twinReading, 'route').map((f) => `${f}: ${JSON.stringify(twinReading)}`));
    if (!(cli.stdout.includes(twinReading) && twinReading !== '')) probes.push("the twins' reading is not on the console");
    if (!(guide.includes(twinReading) && twinReading !== '')) probes.push(`the twins' reading is not quoted in AUTHORING §11.5: ${JSON.stringify(twinReading)}`);
    if (!(eyesPart?.ambiguous ?? false) || eyesPart?.legibility?.floor !== 'above') probes.push('the far pair at two scales is not an ambiguity above the floor');
    probes.push(...misread('the far pair', eyesReading, 'window').map((f) => `${f}: ${JSON.stringify(eyesReading)}`));
    // The turned case is only this case if the margin really holds a turned fit
    // at a copy's own centre — read off what the search reported.
    const turnedFound = turnedPart?.placement ? [turnedPart.placement, ...turnedPart.alternates] : [];
    const turnedSpan = turnedPart?.legibility == null || turnedPart.placement === null ? 0 : turnedPart.legibility.span;
    const turnedPairs = turnedFound.flatMap((p, i) =>
      turnedFound
        .slice(i + 1)
        .filter((q) => Math.hypot(p.x - q.x, p.y - q.y) < REPEAT_DISTANCE_SPANS * turnedSpan && Math.abs(normaliseDegrees(p.rotationDeg - q.rotationDeg)) >= 45)
        .map((q) => `${p.rotationDeg.toFixed(1)}°/${q.rotationDeg.toFixed(1)}°`),
    );
    if (!(turnedPart?.ambiguous ?? false) || turnedPart?.legibility?.floor !== 'above') probes.push('the turned twins are not an ambiguity above the floor');
    if (turnedPairs.length === 0) probes.push(`the turned twins' margin holds no turned fit at one centre: ${turnedFound.length} placement(s)`);
    probes.push(...misread('the turned twins', turnedReading, 'route').map((f) => `${f}: ${JSON.stringify(turnedReading)}`));
    for (const [what, reading, shape] of plants) {
      if (raisedBy(misread(what, reading, shape), { at: `${what}: read ${other(shape)},` }).length === 0) {
        probes.push(`${what}: not caught — read ${branch(reading)} where the shape reads ${shape}`);
      }
    }
    const eyesFound = eyesPart?.placement ? [eyesPart.placement, ...eyesPart.alternates] : [];
    const eyesScales = eyesFound.map((p) => p.scale.toFixed(3)).join(' and ');
    const held = probes.length === 0;
    say(
      'PO35_AN_AMBIGUITY_OF_ONE_SIZE_IN_TWO_PLACES_NAMES_THE_UNORDERED_SET_AND_NOT_A_WINDOW',
      held,
      probeDetail(
        held,
        probes,
        `the twins read the 🔀 route, on the console and quoted in §11.5; the far pair at scales ${eyesScales} reads ` +
          `the window; the turned twins, ${turnedFound.length} placements with ${turnedPairs.length} turned pair(s) at ` +
          `one centre (${turnedPairs.join(', ')}), read the 🔀 route; planted — ` +
          `${plants.map(([what, reading]) => `${what}: ${branch(reading)}`).join('; ')}`,
      ),
      'a left/right pair cut from one drawing sits at one scale, so no --scale window separates it, and a --rotation ' +
        'window that "resolves" it does so by excluding one place — the sentence offering a window there sends the ' +
        'reader to the one remedy that picks the answer instead of reading it (issue #1519); and a turned fit the ' +
        'search keeps at a copy\'s own centre is not another place, or that remedy comes back for every part a ' +
        'half-turn maps onto itself (issue #1526)',
    );
    rmSync(twins.dir, { recursive: true, force: true });
    rmSync(eyes.dir, { recursive: true, force: true });
    rmSync(turned.dir, { recursive: true, force: true });
  }

  // --- rotation as a degree of freedom -------------------------------------
  {
    const ball = byName.get('ball.png');
    const others = report.parts.filter((p) => p.part !== 'ball.png' && p.part !== 'blank.png');
    const ok =
      ball !== undefined &&
      ball.rotationFree &&
      ball.rotationSelfSimilarity <= ROTATION_FREE_TOLERANCE &&
      others.every((p) => !p.rotationFree);
    say(
      'PO03_A_ROUND_PART_REPORTS_ROTATION_AS_FREE_AND_NOTHING_ELSE_DOES',
      ok,
      `ball self-residual ${ball?.rotationSelfSimilarity ?? 'n/a'} (tolerance ${ROTATION_FREE_TOLERANCE}); ` +
        `others: ${others.map((p) => `${p.part} ${p.rotationSelfSimilarity}`).join(', ')}`,
      'a ball has no rotation to get right; reporting one is a made-up number and refusing the part is worse',
    );
  }

  // --- the three refusals ---------------------------------------------------
  {
    const foreign = byName.get('foreign.png');
    const ok =
      foreign !== undefined &&
      foreign.refusal?.reason === 'no-match' &&
      foreign.refusal.detail.includes('foreign.png') &&
      // Still reported: a refusal here names why not to trust a number, it does
      // not hide it, and an agent that disagrees has to be able to read past it.
      foreign.placement !== null &&
      foreign.placement.residual > DEFAULT_MAX_RESIDUAL;
    say(
      'PO04_A_PART_THAT_IS_IN_NO_PICTURE_IS_REFUSED_BY_NAME',
      ok,
      foreign === undefined
        ? 'foreign.png is not in the report'
        : `${foreign.refusal?.reason ?? 'accepted'}: best residual ${foreign.placement?.residual ?? 'n/a'} against ${DEFAULT_MAX_RESIDUAL}`,
      'the alternative is a confident placement for a part that is not there, which is the one output an agent cannot detect',
    );
  }

  {
    const big = byName.get('toobig.png');
    const ok =
      big !== undefined &&
      big.refusal?.reason === 'larger-than-canvas' &&
      big.placement === null &&
      big.refusal.detail.includes('700x700');
    say(
      'PO05_A_PART_THE_CANVAS_CANNOT_HOLD_IS_REFUSED_BY_NAME',
      ok,
      big === undefined ? 'toobig.png is not in the report' : `${big.refusal?.reason ?? 'accepted'}: ${big.refusal?.detail ?? ''}`,
      'nothing was searched, so a placement here would be arithmetic about a case that does not exist',
    );
  }

  {
    const blank = byName.get('blank.png');
    const ok = blank !== undefined && blank.refusal?.reason === 'empty-part' && blank.placement === null;
    say(
      'PO06_A_PART_WITH_NO_MATERIAL_IS_REFUSED_BY_NAME',
      ok,
      blank === undefined ? 'blank.png is not in the report' : `${blank.refusal?.reason ?? 'accepted'}: ${blank.refusal?.detail ?? ''}`,
      'an all-transparent PNG divides by a zero footprint; the honest answer names the file',
    );
  }

  // --- occlusion ------------------------------------------------------------
  {
    const torso = byName.get('torso.png');
    const arm = byName.get('arm.png');
    const ok =
      torso?.placement != null &&
      arm?.placement != null &&
      poseWithin(poseDelta(torso.placement, want('torso'))) &&
      // The arms cover part of it, so its residual and its unexplained share are
      // both well above an unoccluded part's while the PLACEMENT is unmoved.
      torso.placement.unexplained > arm.placement.unexplained * 3 &&
      torso.placement.residual > arm.placement.residual * 2;
    say(
      'PO07_OCCLUSION_RAISES_THE_RESIDUAL_WITHOUT_MOVING_THE_PLACEMENT',
      ok,
      torso?.placement == null || arm?.placement == null
        ? 'torso.png or arm.png has no placement'
        : `torso residual ${torso.placement.residual} unexplained ${torso.placement.unexplained} at ` +
          `${poseSay(poseDelta(torso.placement, want('torso')))}; unoccluded arm ${arm.placement.residual}/${arm.placement.unexplained}`,
      'the documented caveat is exactly this pair of facts; if the residual did not move, the caveat is fiction, and if the placement did, the number is not a trust signal',
    );
  }

  // --- background detection -------------------------------------------------
  {
    const clear = estimatePose({ imagesDir: fixture.parts, framePath: fixture.clearPath });
    const clearByName = new Map(clear.parts.map((p) => [p.part, p]));
    const same = (['torso.png', 'head.png', 'ball.png'] as const).every((file) => {
      const a = byName.get(file)?.placement;
      const b = clearByName.get(file)?.placement;
      return a != null && b != null && Math.hypot(a.x - b.x, a.y - b.y) <= 0.5 && Math.abs(a.scale / b.scale - 1) <= 0.02;
    });
    const ok = clear.frame.background.kind === 'transparent' && report.frame.background.kind === 'colour' && same;
    say(
      'PO08_A_TRANSPARENT_GROUND_AND_A_FLAT_ONE_READ_THE_SAME',
      ok,
      `flat ground: ${report.frame.background.kind} ${JSON.stringify(report.frame.background.colour)}; ` +
        `knocked out: ${clear.frame.background.kind}; placements agree: ${same}`,
      'the objective needs to know where the picture has nothing in it; a ground it misreads turns the silhouette signal off silently',
    );
  }

  // --- the window the report says it searched -------------------------------
  //
  // ⚠️ Two halves, and the first one is deliberately NOT "a wrong window is
  // refused". It is not: a checkerboard shrunk to a third of its size still sits
  // inside the blob it came from and explains those pixels well enough to clear
  // the refusal threshold. That is the honest limit of a footprint-only objective
  // and the reason the window is a reported field rather than an implementation
  // detail — an agent that narrowed it wrongly can see that it did.
  {
    const wrong = estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath, scale: { min: 0.2, max: 0.4 } });
    const inside = wrong.parts.every(
      (p) => p.placement === null || (p.placement.scale >= 0.2 - 1e-9 && p.placement.scale <= 0.4 + 1e-9),
    );
    const stated = wrong.search.scale.min === 0.2 && wrong.search.scale.max === 0.4;
    const right = estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath, scale: { min: 1.1, max: 1.25 } });
    const rows = (['torso.png', 'head.png', 'ball.png'] as const).map((file) => {
      const got = right.parts.find((p) => p.part === file)?.placement ?? null;
      const slot = file.replace('.png', '');
      return { file, delta: got ? poseDelta(got, want(slot)) : null };
    });
    const recovered = rows.every((r) => r.delta !== null && poseWithin(r.delta));
    say(
      'PO09_THE_SEARCH_WINDOW_IS_A_PROMISE_THE_REPORT_KEEPS',
      inside && stated && recovered,
      `--scale 0.2,0.4: every reported scale inside it = ${inside}, report states it = ${stated}; ` +
        `--scale 1.1,1.25: ${rows.map((r) => `${r.file} ${r.delta ? poseSay(r.delta) : 'no placement'}`).join('  ·  ')}`,
      'a polish free to walk outside the ladder would report a scale nobody searched, and a narrowed window that stopped working would make the flag useless',
    );
  }

  // --- the command ----------------------------------------------------------
  {
    const out = join(fixture.dir, 'pose.json');
    const run = runCli(['pose', '--images', fixture.parts, '--frame', fixture.framePath, '--out', out]);
    let written: { spec?: string; parts?: unknown[] } | null = null;
    if (existsSync(out)) written = JSON.parse(readFileSync(out, 'utf8')) as { spec?: string; parts?: unknown[] };
    const help = runCli(['pose', '--help']);
    const missing = runCli(['pose', '--images', join(fixture.dir, 'nope'), '--frame', fixture.framePath]);
    const ok =
      run.status === 0 &&
      written?.spec === POSE_SPEC &&
      (written.parts?.length ?? 0) === 7 &&
      run.stdout.includes('AMBIG') &&
      run.stdout.includes('REFUSE') &&
      help.status === 0 &&
      help.stdout.includes('--frame') &&
      help.stdout.includes('--max-residual') &&
      missing.status === 2 &&
      missing.stderr.includes('no parts directory at');
    say(
      'PO10_THE_COMMAND_WRITES_ITS_REPORT_AND_REFUSES_A_BAD_PATH',
      ok,
      `pose exit=${String(run.status)} spec=${written?.spec ?? 'none'} parts=${written?.parts?.length ?? 0}; ` +
        `--help exit=${String(help.status)}; missing dir exit=${String(missing.status)} ` +
        `${JSON.stringify(missing.stderr.split('\n')[0])}`,
      'the JSON is the whole product — an agent reads it and never sees the table — and a mistyped directory must not read as an empty pose',
    );
  }

  // --- the same picture, read twice -----------------------------------------
  // The objective divides now (issue #306: the tap is premultiplied, so each
  // colour is weighted by its own material and the sum divided back out), and a
  // division is where a search picks up an order-of-summation dependence. The
  // report is what an agent writes a rig from, so "the same picture twice" has to
  // mean the same numbers and not the same numbers to a tolerance.
  {
    const twice = estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath });
    const first = JSON.stringify(report.parts);
    const second = JSON.stringify(twice.parts);
    say(
      'PO11_THE_SAME_PICTURE_READ_TWICE_REPORTS_THE_SAME_NUMBERS',
      first === second,
      `${report.parts.length} part(s) re-read from the same frame: ` +
        `${first === second ? 'byte-identical' : `DIFFERENT (${first.length} vs ${second.length} chars)`}`,
      'a placement an agent cannot reproduce is not a measurement, and `src/` is specified to hold no clock and ' +
        'no randomness — this is the assertion that says the arithmetic obeys that too',
    );
  }

  // --- PO12–PO16: the window as a promise the whole report keeps (#719) ------
  //
  // ⭐ The sitting that found this ran `pose` on eleven parts against a frame
  // rendered at 0.311 frame pixels per part pixel, with the default window whose
  // floor is 0.5. All eleven were refused, all eleven at `scale=0.500`, and the
  // message named the residual and the threshold and not the wall — so the one
  // remedy that could work was the one thing the refusal did not mention. The
  // same sitting then narrowed `--rotation` to `-5,5` and read placements back
  // at 91.2°, −86.2° and 90.3° under a line that said `rotation -5°–5°`.
  //
  // 🔑 Both are one defect wearing two faces: a window that is REPORTED without
  // being APPLIED, and a window that is APPLIED without being REPORTED at the
  // one moment it decided the answer.
  //
  // The windows below are placed against the fixture's own truth rather than at
  // numbers typed here — "a fifth above the true scale", "twenty degrees past
  // the true turn" — so the cases move with the fixture instead of pinning it.
  const truthScale = want('torso').scale;
  const truthTurn = Math.abs(want('arm_l').rotationDeg);
  const to3 = (n: number): number => Math.round(n * 1000) / 1000;
  const partPath = (file: string): string => join(fixture.parts, file);

  /**
   * The wall sentences that are TRUE of one reported placement.
   *
   * ⚠️ Derived from the reported numbers and the caller's own window, never from
   * the module's idea of what counts as "at the wall": the clamp writes the bound
   * itself, so equality is the whole test and an epsilon here would be this file
   * agreeing with the code about the one thing it is checking. A rotation window
   * is compared plainly because every window below sits inside (−180, 180], which
   * is the range a reported angle is normalised into.
   */
  const wallsOf = (
    p: PosePlacement,
    scale: { min: number; max: number },
    rotation: { minDeg: number; maxDeg: number },
  ): string[] => {
    const out: string[] = [];
    const scaleWindow = `${scale.min},${scale.max}`;
    if (scale.max > scale.min) {
      if (p.scale === scale.min) out.push(windowEdgeNote('scale', 'floor', p.scale.toFixed(3), scaleWindow));
      else if (p.scale === scale.max) out.push(windowEdgeNote('scale', 'ceiling', p.scale.toFixed(3), scaleWindow));
    }
    const turnWindow = `${rotation.minDeg},${rotation.maxDeg}`;
    const said = `${p.rotationDeg.toFixed(1)}°`;
    if (rotation.maxDeg > rotation.minDeg && rotation.maxDeg - rotation.minDeg < 360) {
      if (p.rotationDeg === rotation.minDeg) out.push(windowEdgeNote('rotation', 'floor', said, turnWindow));
      else if (p.rotationDeg === rotation.maxDeg) out.push(windowEdgeNote('rotation', 'ceiling', said, turnWindow));
    }
    return out;
  };

  /** How many wall sentences a refusal detail carries, by the clause every one of them ends on. */
  const wallClauses = (detail: string): number => detail.split('— the truth may lie ').length - 1;

  const FULL_TURN = { minDeg: -180, maxDeg: 180 };

  /**
   * Every refusal in one run, against the walls its own placement stands on.
   *
   * Two-sided by construction: a detail missing a wall it is on and a detail
   * naming a wall it is not on are both reported, and the second is the reason
   * the count of clauses is compared rather than their presence.
   */
  const wallFaults = (
    what: string,
    run: PoseReport,
    scale: { min: number; max: number },
    rotation: { minDeg: number; maxDeg: number },
  ): { faults: string[]; named: string[] } => {
    const faults: string[] = [];
    const named: string[] = [];
    for (const part of run.parts) {
      if (part.refusal?.reason !== 'no-match' || part.placement === null) continue;
      const want = wallsOf(part.placement, scale, rotation);
      const detail = part.refusal.detail;
      for (const sentence of want) {
        if (detail.includes(sentence)) named.push(`${part.part} ${JSON.stringify(sentence)}`);
        else faults.push(`${what}: ${part.part} stopped on a wall and its refusal does not say so — ${JSON.stringify(detail)}`);
      }
      const carried = wallClauses(detail);
      if (carried !== want.length) {
        faults.push(
          `${what}: ${part.part} stands on ${want.length} wall(s) of this window and its refusal names ` +
            `${carried} — ${JSON.stringify(detail)}`,
        );
      }
    }
    return { faults, named };
  };

  // --- PO12: a refusal that stopped on a wall names the wall ----------------
  {
    const lowFloor = { min: to3(truthScale * 1.2), max: to3(truthScale * 1.75) };
    const highCeiling = { min: to3(truthScale * 0.78), max: to3(truthScale * 0.87) };
    const pastTurn = { minDeg: to3(truthTurn + 20), maxDeg: to3(truthTurn + 60) };
    const beforeTurn = { minDeg: to3(-(truthTurn + 60)), maxDeg: to3(-(truthTurn + 20)) };
    // A bar tight enough that a part held away from its own answer is refused
    // rather than reported flat, stated as a fraction of the shipped one so the
    // two move together.
    const tight = DEFAULT_MAX_RESIDUAL / 5;
    const solid = [partPath('torso.png'), partPath('ball.png')];
    const absent = [partPath('foreign.png')];
    const runs: {
      what: string;
      run: PoseReport;
      scale: { min: number; max: number };
      rotation: { minDeg: number; maxDeg: number };
      wall: string;
    }[] = [
      {
        what: `--scale ${lowFloor.min},${lowFloor.max}, whose floor is above the true ${to3(truthScale)}`,
        run: estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath, parts: solid, scale: lowFloor }),
        scale: lowFloor,
        rotation: FULL_TURN,
        wall: `the floor of --scale ${lowFloor.min},${lowFloor.max}`,
      },
      {
        what: `--scale ${highCeiling.min},${highCeiling.max}, whose ceiling is below the true ${to3(truthScale)}`,
        run: estimatePose({
          imagesDir: fixture.parts,
          framePath: fixture.framePath,
          parts: solid,
          scale: highCeiling,
          maxResidual: tight,
        }),
        scale: highCeiling,
        rotation: FULL_TURN,
        wall: `the ceiling of --scale ${highCeiling.min},${highCeiling.max}`,
      },
      {
        what: `--rotation ${pastTurn.minDeg},${pastTurn.maxDeg}, a window past the true ${to3(truthTurn)}°`,
        run: estimatePose({
          imagesDir: fixture.parts,
          framePath: fixture.framePath,
          parts: absent,
          rotation: pastTurn,
          maxResidual: tight,
        }),
        scale: { min: 0.5, max: 2 },
        rotation: pastTurn,
        wall: `the floor of --rotation ${pastTurn.minDeg},${pastTurn.maxDeg}`,
      },
      {
        what: `--rotation ${beforeTurn.minDeg},${beforeTurn.maxDeg}, a window short of the true −${to3(truthTurn)}°`,
        run: estimatePose({
          imagesDir: fixture.parts,
          framePath: fixture.framePath,
          parts: absent,
          rotation: beforeTurn,
          maxResidual: tight,
        }),
        scale: { min: 0.5, max: 2 },
        rotation: beforeTurn,
        wall: `the ceiling of --rotation ${beforeTurn.minDeg},${beforeTurn.maxDeg}`,
      },
    ];
    const probes: string[] = [];
    const notes: string[] = [];
    for (const one of runs) {
      const { faults, named } = wallFaults(one.what, one.run, one.scale, one.rotation);
      probes.push(...faults);
      const onThisWall = named.filter((row) => row.includes(one.wall));
      if (onThisWall.length === 0) {
        probes.push(
          `${one.what} was chosen to drive a refusal onto ${one.wall} and drove none — ` +
            `${one.run.parts.map((p) => `${p.part} ${p.refusal?.reason ?? 'placed'} at scale ${p.placement?.scale ?? 'n/a'} rotation ${p.placement?.rotationDeg ?? 'n/a'}`).join(', ')}`,
        );
        continue;
      }
      notes.push(`${one.wall}: ${onThisWall[0]}`);
    }
    const held = probes.length === 0;
    say(
      'PO12_A_REFUSAL_WHOSE_BEST_PLACEMENT_STOPPED_ON_A_WALL_OF_THE_WINDOW_NAMES_THE_WALL',
      held,
      probeDetail(held, probes, `four windows placed against the fixture's own truth — ${notes.join(' · ')}`),
      'eleven parts of one frame came back refused at the floor of a window that could not reach the art, and the ' +
        'message named the residual and the threshold. An author reading it has every reason to change the frame ' +
        'or the threshold and none to change the one thing that was wrong, because the report never said the ' +
        'answer had stopped against a wall rather than settled',
    );
  }

  // --- PO13: and a placement inside the window is left alone ----------------
  //
  // 🔒 The other half, and the half that decides whether the sentence above is
  // worth reading. A wall named on every refusal is a wall named on none: the
  // parts of a correct run sit at whatever scale explains them, and a window an
  // author chose to bracket the answer puts placements near its edges on
  // purpose. The plant is the same frame and the same part under a window whose
  // floor is moved onto the answer it already found — nothing about the picture
  // changes, only whether the answer is against a wall.
  {
    const refused = report.parts.filter((p) => p.refusal?.reason === 'no-match' && p.placement !== null);
    const interior = refused.filter(
      (p) => wallsOf(p.placement as PosePlacement, { min: 0.5, max: 2 }, FULL_TURN).length === 0,
    );
    const probes: string[] = [];
    if (interior.length === 0) {
      probes.push(
        'the default window refused nothing away from its own walls, so this run cannot say whether the sentence ' +
          'is conditional at all',
      );
    }
    for (const part of interior) {
      const detail = part.refusal?.detail ?? '';
      if (wallClauses(detail) !== 0) {
        probes.push(`${part.part} was refused inside the window and its detail names a wall anyway — ${JSON.stringify(detail)}`);
      }
      if (!detail.includes('--max-residual')) {
        probes.push(`${part.part}'s refusal stopped naming the threshold it was refused against — ${JSON.stringify(detail)}`);
      }
    }
    for (const part of report.parts) {
      if (part.refusal !== null) continue;
      const said = [part.refusal ?? '', ...part.notes].join(' ');
      if (wallClauses(said) !== 0) probes.push(`${part.part} was placed, not refused, and a wall is named over it — ${JSON.stringify(said)}`);
    }
    // The plant: the same part, the same frame, a floor moved onto the answer.
    let plantNote = '';
    const victim = interior[0];
    if (victim !== undefined && victim.placement !== null) {
      const onTheWall = { min: victim.placement.scale, max: to3(victim.placement.scale * 2) };
      const moved = estimatePose({
        imagesDir: fixture.parts,
        framePath: fixture.framePath,
        parts: [victim.path],
        scale: onTheWall,
      });
      const after = moved.parts[0]?.refusal?.detail ?? '';
      const wanted = windowEdgeNote('scale', 'floor', onTheWall.min.toFixed(3), `${onTheWall.min},${onTheWall.max}`);
      if (!after.includes(wanted)) {
        probes.push(
          `${victim.part} under --scale ${onTheWall.min},${onTheWall.max}, whose floor is the answer it already ` +
            `found, is refused without naming the wall — ${JSON.stringify(after)}`,
        );
      } else {
        plantNote =
          `and the same part under --scale ${onTheWall.min},${onTheWall.max} — its own answer made the floor — ` +
          `is refused with ${JSON.stringify(wanted)}`;
      }
    }
    const held = probes.length === 0;
    say(
      'PO13_A_REFUSAL_THAT_SETTLED_INSIDE_THE_WINDOW_NAMES_NO_WALL',
      held,
      probeDetail(
        held,
        probes,
        `${interior.length} of ${refused.length} refusal(s) under the default window settled away from both walls ` +
          `and none of them names one, no placed part carries the sentence anywhere, ${plantNote}`,
      ),
      'a warning printed on every refusal is a warning nobody reads, and this one would be easy to write that ' +
        'way — the two flags have four walls between them and a refused part is usually near one. The claim is ' +
        'conditional or it is noise',
    );
  }

  // --- PO14: a window narrower than the coarse step is divided, not swallowed -
  //
  // ⭐ The measurement the card asked for first, and it refutes the reading the
  // card put first. `--rotation -5,5` does NOT collapse to one angle under a 15°
  // step: the old ladder marched from the floor and then appended the ceiling, so
  // it searched exactly two angles ten degrees apart — and printed `step 15°`,
  // a resolution no run of it ever had. The ladder now divides the window, so the
  // number printed is the number walked.
  //
  // 🔑 Through the real command, because `--rotation` is parsed on the way in:
  // "a legal window still runs" is a fact about the flag, not about the module.
  {
    const narrow = { minDeg: -COARSE_ROTATION_STEP / 3, maxDeg: COARSE_ROTATION_STEP / 3 };
    const out = join(fixture.dir, 'pose-narrow.json');
    const run = runCli([
      'pose',
      '--images',
      fixture.parts,
      '--frame',
      fixture.framePath,
      '--rotation',
      `${narrow.minDeg},${narrow.maxDeg}`,
      '--out',
      out,
    ]);
    const written = existsSync(out) ? (JSON.parse(readFileSync(out, 'utf8')) as PoseReport) : null;
    const probes: string[] = [];
    if (run.status !== 0) probes.push(`a window narrower than the coarse step was not run: exit ${String(run.status)} ${JSON.stringify(run.stderr.split('\n')[0])}`);
    if (written === null) probes.push(`no report was written to ${out}`);
    let note = '';
    if (written !== null) {
      const ladder = written.search.rotation;
      const span = narrow.maxDeg - narrow.minDeg;
      if (ladder.degrees.length < 2) {
        probes.push(`the window was searched at ${ladder.degrees.length} angle(s): ${ladder.degrees.join(', ')}`);
      }
      if (ladder.degrees.some((deg) => deg < narrow.minDeg - 1e-9 || deg > narrow.maxDeg + 1e-9)) {
        probes.push(`the ladder leaves its own window: ${ladder.degrees.join(', ')}`);
      }
      if (Math.abs(ladder.stepDeg * (ladder.degrees.length - 1) - span) > 1e-9) {
        probes.push(`${ladder.degrees.length} angle(s) at ${ladder.stepDeg}° do not span the ${span}° window`);
      }
      if (!(ladder.stepDeg < COARSE_ROTATION_STEP)) {
        probes.push(`the applied step ${ladder.stepDeg}° is not below the ${COARSE_ROTATION_STEP}° ceiling the window is narrower than`);
      }
      const escaped = written.parts.flatMap((part) =>
        (part.placement === null ? [] : [part.placement, ...part.alternates])
          .filter((p) => p.rotationDeg < narrow.minDeg - 1e-6 || p.rotationDeg > narrow.maxDeg + 1e-6)
          .map((p) => `${part.part} at ${p.rotationDeg}°`),
      );
      probes.push(...firstFew(escaped.map((row) => `a placement outside the searched window was reported: ${row}`), 'placement(s)'));
      note =
        `${ladder.degrees.length} angle(s) — ${ladder.degrees.join('°, ')}° — at a step of ${ladder.stepDeg}°, under ` +
        `the ${COARSE_ROTATION_STEP}° ceiling the window is narrower than, and not one of the ` +
        `${written.parts.reduce((n, part) => n + (part.placement === null ? 0 : 1 + part.alternates.length), 0)} ` +
        'placement(s) reported leaves it';
    }
    // ⭐ And the ceiling as an INVARIANT rather than as one window's figure.
    // Dividing a window into a ROUNDED number of steps passes everything above —
    // a window narrower than the constant still divides into one step — while
    // giving a 20° window a 20° step, which is the constant bounding nothing.
    // Every window a caller may name, walked as the pure function it is.
    const coarser: string[] = [];
    for (let span = 1; span <= 360; span++) {
      const rungs = rotationLadder(-span / 2, span / 2);
      const step = rungs.length > 1 ? rungs[1] - rungs[0] : 0;
      if (step > COARSE_ROTATION_STEP + 1e-9) coarser.push(`a ${span}° window is walked at ${step}°`);
    }
    probes.push(...firstFew(coarser, 'window(s)'));
    if (note !== '') note = `${note}; and no window from 1° to 360° is walked at a step above ${COARSE_ROTATION_STEP}°`;
    const held = probes.length === 0;
    say(
      'PO14_A_ROTATION_WINDOW_NARROWER_THAN_THE_COARSE_STEP_IS_DIVIDED_AND_NOTHING_REPORTED_LEAVES_IT',
      held,
      probeDetail(held, probes, note),
      'the constant was documented as the step and used as one, which left two ways for the reported step to be a ' +
        'different number from the walked one; and the polish clamped its scale to the window while leaving the ' +
        'rotation free to walk out of it, so a ten-degree window came back with 28.1° in it',
    );
  }

  // --- PO15: the line printed is the ladder walked --------------------------
  //
  // 🌱 The plant is the branch point's own field: `stepDeg` set to the constant
  // while the ladder beside it is untouched. That is not an invented defect, it
  // is what this file measured before the repair — and a reading that passes it
  // is a reading that would have passed the report the exam candidate read.
  {
    const reading = (run: PoseReport): string[] => {
      const faults: string[] = [];
      const line = poseLines(run).find((row) => row.includes('search '));
      if (line === undefined) return ['the report prints no `search` line at all'];
      const clause = searchRotationClause(run.search.rotation);
      if (!line.includes(clause)) faults.push(`the printed line does not carry ${JSON.stringify(clause)} — ${JSON.stringify(line.trim())}`);
      const ladder = run.search.rotation;
      if (ladder.degrees.length !== ladder.steps) faults.push(`the line counts ${ladder.steps} step(s) over a ladder of ${ladder.degrees.length}`);
      for (let i = 1; i < ladder.degrees.length; i++) {
        const gap = ladder.degrees[i] - ladder.degrees[i - 1];
        if (Math.abs(gap - ladder.stepDeg) > 1e-9) {
          faults.push(`the line states one step of ${ladder.stepDeg}° over a ladder that walks ${gap}° between angle ${i} and ${i + 1}`);
          break;
        }
      }
      if (ladder.degrees.length > 0 && ladder.degrees[0] !== ladder.minDeg) {
        faults.push(`the line opens the window at ${ladder.minDeg}° and the ladder opens at ${ladder.degrees[0]}°`);
      }
      const last = ladder.degrees[ladder.degrees.length - 1];
      const wraps = ladder.maxDeg - ladder.minDeg >= 360 - 1e-9;
      // A full turn's ladder drops the duplicate endpoint, so the angle that
      // closes the window is one step past the last one it holds.
      const reach = wraps ? last + ladder.stepDeg : last;
      if (ladder.degrees.length > 0 && Math.abs(reach - ladder.maxDeg) > 1e-9) {
        faults.push(`the line closes the window at ${ladder.maxDeg}° and the ladder reaches ${reach}°`);
      }
      return faults;
    };
    const narrow = estimatePose({
      imagesDir: fixture.parts,
      framePath: fixture.framePath,
      parts: [partPath('ball.png')],
      rotation: { minDeg: -COARSE_ROTATION_STEP / 3, maxDeg: COARSE_ROTATION_STEP / 3 },
    });
    const probes: string[] = [];
    for (const [what, run] of [
      ['the default full turn', report],
      ['a window narrower than the coarse step', narrow],
    ] as const) {
      probes.push(...reading(run).map((fault) => `${what}: ${fault}`));
    }
    // Two plants, on the DATA the reading is taken from. The first is the field
    // this repair replaced; the second moves one rung out of the window.
    const planted = (edit: (run: PoseReport) => PoseReport, what: string): void => {
      const before = reading(narrow);
      const raised = raisedBy(reading(edit(structuredClone(narrow))), { was: before });
      if (raised.length === 0) probes.push(`${what} was read as agreeing with its own line`);
    };
    planted((run) => {
      run.search.rotation.stepDeg = COARSE_ROTATION_STEP;
      return run;
    }, `a report stating the ${COARSE_ROTATION_STEP}° constant as the step it walked`);
    planted((run) => {
      run.search.rotation.degrees[run.search.rotation.degrees.length - 1] += COARSE_ROTATION_STEP;
      return run;
    }, 'a ladder whose last angle sits outside the window the line names');
    const held = probes.length === 0;
    say(
      'PO15_THE_SEARCH_LINE_PRINTED_IS_THE_LADDER_THE_RUN_WALKED',
      held,
      probeDetail(
        held,
        probes,
        `the full turn prints ${JSON.stringify(searchRotationClause(report.search.rotation))} and the narrow ` +
          `window ${JSON.stringify(searchRotationClause(narrow.search.rotation))}; each is the ladder beside it, ` +
          `angle for angle. The same reading faults a report carrying the ${COARSE_ROTATION_STEP}° constant as its ` +
          'step, and one whose last angle was pushed out of the window',
      ),
      '§11.3 calls `search` every window and threshold that was applied, which makes the line a promise rather ' +
        'than a courtesy. A caller who reads `rotation -5°–5° step 15°` and then reads `rot=91.2°` has been told ' +
        'two things that cannot both be true and has no way to find out which',
    );
  }

  // --- PO16: where the quarter turns came from ------------------------------
  //
  // ⭐ The card offered two readings of the 91° placements — a step that
  // swallowed the window, or a symmetric part matched a quarter turn off — and
  // the measurement says the second, with the polish as its carrier. The ladder
  // searched its two endpoints honestly; what left the window was the explicit
  // `[90, 180, 270]` seed pass, which is not a ladder rung at all, and a polish
  // that clamped its scale to the window and let its rotation walk.
  //
  // This is that pair as a fact rather than a story: the family is still probed
  // where the window contains it, and is not where the window does not.
  {
    const probes: string[] = [];
    const quarterTurnsOf = (run: PoseReport): string[] =>
      run.parts.flatMap((part) =>
        part.placement === null
          ? []
          : part.alternates
              .filter((alt) =>
                [90, 180, 270].some(
                  (turn) =>
                    Math.abs(
                      normaliseDegrees(alt.rotationDeg - ((part.placement as PosePlacement).rotationDeg + turn)),
                    ) <= 5,
                ),
              )
              .map((alt) => `${part.part} ${(part.placement as PosePlacement).rotationDeg}° and ${alt.rotationDeg}°`),
      );
    const wide = quarterTurnsOf(report);
    if (wide.length === 0) {
      probes.push(
        'a window spanning the whole turn reported no pair of optima a quarter or a half turn apart, so this run ' +
          'cannot say the family is probed at all',
      );
    }
    const narrow = estimatePose({
      imagesDir: fixture.parts,
      framePath: fixture.framePath,
      parts: [partPath('foreign.png'), partPath('arm.png')],
      rotation: { minDeg: -COARSE_ROTATION_STEP / 3, maxDeg: COARSE_ROTATION_STEP / 3 },
    });
    probes.push(
      ...quarterTurnsOf(narrow).map(
        (row) => `a window ten degrees wide reported two optima a quarter turn apart: ${row}`,
      ),
    );
    const held = probes.length === 0;
    say(
      'PO16_THE_QUARTER_TURN_FAMILY_IS_PROBED_WHERE_THE_WINDOW_HOLDS_IT_AND_NOT_WHERE_IT_DOES_NOT',
      held,
      probeDetail(
        held,
        probes,
        `over the whole turn ${wide.length} pair(s) of optima sit a quarter or a half turn apart — ${wide[0] ?? 'none'} — ` +
          'and inside a window ten degrees wide not one does',
      ),
      'a part that is its own mirror after a quarter turn has to be reported at both angles, and the translation ' +
        'scan cannot see the second — so the seeds are added by hand, outside the ladder. That is exactly why they ' +
        'reached a report whose window excluded them, and why taking them out of a narrowed window is a different ' +
        'change from clamping the polish',
    );
  }

  // --- PO17–PO19: an ACCEPTED placement on a wall says so (#737) ------------
  //
  // ⭐ #719 put the wall on a refusal and kept it off an accepted placement, on
  // the argument that a window chosen to bracket the answer puts correct
  // placements NEAR its edges. Near is not on, and that is measured rather than
  // argued: the refinement is clamped, so a value the window held IS the bound,
  // while a correct placement that settled inside stops short of it. These three
  // hold the mark to exactly the placements that stand on a wall — the card's
  // own frame, where the truth is past the ceiling; the closely bracketed ones,
  // which must stay unmarked; and a window with no interior, which has no wall.

  /**
   * The walls one reported placement stands on, derived here from the reported
   * numbers and the caller's own window — never from `placementWalls`, which is
   * the thing being checked. Equality is the whole test for the reason `wallsOf`
   * gives, and a `rotationFree` part's `0°` is a placeholder no window held.
   */
  const marksOf = (
    part: PoseReport['parts'][number],
    scale: { min: number; max: number },
    rotation: { minDeg: number; maxDeg: number },
  ): PoseWall[] => {
    const p = part.placement;
    if (p === null) return [];
    const out: PoseWall[] = [];
    if (scale.max > scale.min) {
      if (p.scale === scale.min) out.push({ axis: 'scale', edge: 'floor', window: `${scale.min},${scale.max}` });
      else if (p.scale === scale.max) out.push({ axis: 'scale', edge: 'ceiling', window: `${scale.min},${scale.max}` });
    }
    if (!part.rotationFree && rotation.maxDeg > rotation.minDeg && rotation.maxDeg - rotation.minDeg < 360) {
      const window = `${rotation.minDeg},${rotation.maxDeg}`;
      if (p.rotationDeg === rotation.minDeg) out.push({ axis: 'rotation', edge: 'floor', window });
      else if (p.rotationDeg === rotation.maxDeg) out.push({ axis: 'rotation', edge: 'ceiling', window });
    }
    return out;
  };
  const sayWall = (w: PoseWall): string => `the ${w.edge} of --${w.axis} ${w.window}`;
  /** The console line a part's own placement is printed on. */
  const placedLine = (lines: readonly string[], file: string): string =>
    lines.find((row) => /^ {2}(PLACE|AMBIG|REFUSE)/.test(row) && row.slice(9).startsWith(`${file} `)) ?? '';

  /**
   * Every part of one run against the walls its own placement stands on, in the
   * field, beside the value on the console line, and in the notes — two-sided,
   * so a mark missing from a wall and a mark on a placement that settled inside
   * are both faults.
   */
  const markFaults = (
    what: string,
    run: PoseReport,
    lines: readonly string[],
    scale: { min: number; max: number },
    rotation: { minDeg: number; maxDeg: number },
  ): string[] => {
    const faults: string[] = [];
    for (const part of run.parts) {
      const want = marksOf(part, scale, rotation);
      const got = part.walls ?? [];
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        faults.push(`${what}: ${part.part} stands on ${want.length} wall(s) and its \`walls\` is ${JSON.stringify(got)}`);
      }
      if (part.placement === null || part.refusal !== null) continue;
      const line = placedLine(lines, part.part);
      const beside = (line.match(/ \(the (floor|ceiling) of --/g) ?? []).length;
      if (beside !== want.length) {
        faults.push(`${what}: ${part.part} stands on ${want.length} wall(s) and its console line names ${beside} — ${JSON.stringify(line.trim())}`);
      }
      for (const wall of want) {
        const value = wall.axis === 'scale' ? `scale=${part.placement.scale.toFixed(3)}` : `°`;
        if (!line.includes(`${value} (${sayWall(wall)})`)) {
          faults.push(`${what}: ${part.part}'s console line does not carry "(${sayWall(wall)})" beside its ${wall.axis} — ${JSON.stringify(line.trim())}`);
        }
      }
      const noted = part.notes.filter((n) => n.includes('stopped ON a wall')).length;
      if (noted !== (want.length > 0 ? 1 : 0)) {
        faults.push(`${what}: ${part.part} stands on ${want.length} wall(s) and ${noted} note(s) say it stopped on one`);
      }
    }
    return faults;
  };

  const doubledHead = 2;
  const doubled = buildPoseFixture(doubledHead);
  const doubledOut = join(doubled.dir, 'pose-doubled.json');
  const doubledRun = runCli(['pose', '--images', doubled.parts, '--frame', doubled.framePath, '--out', doubledOut]);
  const doubledReport = existsSync(doubledOut) ? (JSON.parse(readFileSync(doubledOut, 'utf8')) as PoseReport) : null;
  const doubledLines = doubledRun.stdout.split('\n');
  const defaultWindow = { min: DEFAULT_SCALE_MIN, max: DEFAULT_SCALE_MAX };

  // --- PO17: the card's frame marks the part the ceiling held ---------------
  {
    const probes: string[] = [];
    const truthHead = doubled.truth.get('head')?.scale ?? NaN;
    const reading = (run: PoseReport | null, lines: readonly string[]): string[] => {
      const faults: string[] = [];
      if (run === null) return [`no report was written to ${doubledOut}`];
      const head = run.parts.find((p) => p.part === 'head.png');
      if (head === undefined || head.placement === null) return ['head.png has no placement in the doubled frame'];
      if (head.refusal !== null) {
        faults.push(`head.png was refused rather than accepted, which is #719's case and not this one — ${head.refusal.detail}`);
      }
      const want = { axis: 'scale', edge: 'ceiling', window: `${DEFAULT_SCALE_MIN},${DEFAULT_SCALE_MAX}` };
      if (JSON.stringify(head.walls ?? []) !== JSON.stringify([want])) {
        faults.push(`head.png at scale ${head.placement.scale} carries walls ${JSON.stringify(head.walls ?? null)}`);
      }
      const line = placedLine(lines, 'head.png');
      const clause = `scale=${DEFAULT_SCALE_MAX.toFixed(3)} (the ceiling of --scale ${DEFAULT_SCALE_MIN},${DEFAULT_SCALE_MAX})`;
      if (!line.includes(clause)) faults.push(`the console line does not carry ${JSON.stringify(clause)} — ${JSON.stringify(line.trim())}`);
      if (!head.notes.some((n) => n.includes('stopped ON a wall') && n.includes(`the ceiling of --scale ${DEFAULT_SCALE_MIN},${DEFAULT_SCALE_MAX}`))) {
        faults.push(`no note on head.png says its placement stopped on the ceiling — ${JSON.stringify(head.notes)}`);
      }
      return faults;
    };
    if (doubledRun.status !== 0) probes.push(`pose on the doubled frame exited ${String(doubledRun.status)}`);
    if (!(truthHead > DEFAULT_SCALE_MAX)) {
      probes.push(`the doubled head's truth ${truthHead} is not above the default ceiling ${DEFAULT_SCALE_MAX}, so this frame no longer poses the case`);
    }
    const standing = reading(doubledReport, doubledLines);
    probes.push(...standing);
    // Two plants on the DATA the reading is taken from: the field emptied, and
    // the console line printed as the branch point printed it.
    if (doubledReport !== null) {
      const unmarked = structuredClone(doubledReport);
      for (const part of unmarked.parts) part.walls = [];
      if (raisedBy(reading(unmarked, doubledLines), { was: standing }).length === 0) {
        probes.push('a report whose head.png carries no `walls` was not caught');
      }
      const bare = doubledLines.map((row) => row.replace(/ \(the (floor|ceiling) of --\w+ [^)]*\)/g, ''));
      if (raisedBy(reading(doubledReport, bare), { was: standing }).length === 0) {
        probes.push('a console line with the wall clause stripped was not caught');
      }
    }
    const head = doubledReport?.parts.find((p) => p.part === 'head.png');
    const held = probes.length === 0;
    say(
      'PO17_AN_ACCEPTED_PLACEMENT_THE_WINDOW_HELD_ON_ITS_CEILING_SAYS_SO',
      held,
      probeDetail(
        held,
        probes,
        `one frame at 1.15 px/unit with the head drawn at scaleX/scaleY ${doubledHead}: truth ${to3(truthHead)}, ` +
          `accepted at residual ${head?.placement?.residual ?? 'n/a'} and printed ${JSON.stringify(placedLine(doubledLines, 'head.png').trim())}; ` +
          'the same report with `walls` emptied, and the same line with its clause stripped, are each faulted',
      ),
      'the report had the fact in hand and printed `PLACE head.png scale=2.000` over a part whose truth was 2.30 — ' +
        'an author reading it had no reason to suspect the number was the window\'s rather than the picture\'s',
    );
  }

  // --- PO18: the mark is on the wall and not near it -------------------------
  //
  // 🔒 The half that decides whether the mark is worth reading. A window whose
  // CEILING is each part's own truth brackets the answer as closely as a window
  // can, and the estimator settles a fraction inside it (its scale bias is low):
  // those are the legitimate near-edge placements #719 feared marking, and they
  // must carry nothing. Every part of every run is held two-sided — a missing
  // mark and a mark on a placement that settled inside are both faults.
  {
    const probes: string[] = [];
    const runs: { what: string; run: PoseReport; lines: string[]; scale: { min: number; max: number }; rotation: { minDeg: number; maxDeg: number } }[] = [
      { what: 'the fixture under the default window', run: report, lines: poseLines(report), scale: defaultWindow, rotation: FULL_TURN },
    ];
    if (doubledReport !== null) {
      runs.push({ what: 'the doubled frame under the default window', run: doubledReport, lines: doubledLines, scale: defaultWindow, rotation: FULL_TURN });
    }
    const near: string[] = [];
    for (const [file, slot] of [
      ['torso.png', 'torso'],
      ['head.png', 'head'],
      ['ball.png', 'ball'],
    ] as const) {
      const truth = want(slot).scale;
      const capped = { min: to3(truth / 1.5), max: to3(truth) };
      const run = estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath, parts: [partPath(file)], scale: capped });
      runs.push({ what: `${file} under --scale ${capped.min},${capped.max}, whose ceiling is its truth`, run, lines: poseLines(run), scale: capped, rotation: FULL_TURN });
      const p = run.parts[0]?.placement;
      if (run.parts[0]?.refusal === null && p != null && poseWithin(poseDelta(p, want(slot))) && p.scale < capped.max) {
        near.push(`${file} ${p.scale} (${((1 - p.scale / capped.max) * 100).toFixed(2)}% short of ${capped.max})`);
      }
    }
    if (near.length === 0) {
      probes.push('no correct placement settled close under a ceiling at its own truth, so this run cannot say "near" is left alone');
    }
    const standing = runs.flatMap((r) => markFaults(r.what, r.run, r.lines, r.scale, r.rotation));
    probes.push(...standing);
    // The two mutants the card names, planted on the reports rather than on the
    // reading: a module that marks every placement, and one that marks none.
    if (doubledReport !== null) {
      const everyone = structuredClone(doubledReport);
      for (const part of everyone.parts) {
        if (part.placement !== null) part.walls = [{ axis: 'scale', edge: 'ceiling', window: `${DEFAULT_SCALE_MIN},${DEFAULT_SCALE_MAX}` }];
      }
      const loud = markFaults('every placement marked', everyone, poseLines(everyone), defaultWindow, FULL_TURN);
      if (raisedBy(loud, { at: 'every placement marked' }).length === 0) probes.push('a report marking every placement was not caught');
      const none = structuredClone(doubledReport);
      for (const part of none.parts) part.walls = [];
      const quiet = markFaults('no placement marked', none, poseLines(none), defaultWindow, FULL_TURN);
      if (raisedBy(quiet, { at: 'no placement marked' }).length === 0) probes.push('a report marking no placement was not caught');
    }
    const marked = runs.reduce((n, r) => n + r.run.parts.filter((p) => (p.walls ?? []).length > 0).length, 0);
    const placed = runs.reduce((n, r) => n + r.run.parts.filter((p) => p.placement !== null).length, 0);
    const held = probes.length === 0;
    say(
      'PO18_A_PLACEMENT_THAT_SETTLED_INSIDE_THE_WINDOW_CARRIES_NO_MARK_HOWEVER_CLOSE_TO_A_WALL',
      held,
      probeDetail(
        held,
        probes,
        `${marked} of ${placed} placement(s) over ${runs.length} run(s) carry a wall, each the one its numbers stand on; ` +
          `under a ceiling at the part's own truth ${near.join(', ')} — correct, close, and unmarked; a report marking ` +
          'every placement and one marking none are each faulted',
      ),
      'a mark on every placement near an edge is a mark nobody reads, and a window chosen to bracket the answer puts ' +
        'correct placements there on purpose. The mark is worth reading only if it is on the wall and nowhere else',
    );
  }

  // --- PO19: a window with no interior has no wall to be at ------------------
  //
  // #719's rule, now held for an accepted placement too: being at the only value
  // a window has says nothing about where the answer is. The plant is the same
  // part at the same value as the FLOOR of a window that has an interior —
  // which the estimator's low scale bias holds there, and which is marked.
  {
    const probes: string[] = [];
    const truth = to3(want('head').scale);
    const pinned = { min: truth, max: truth };
    const upright = { minDeg: 0, maxDeg: 0 };
    const single = estimatePose({
      imagesDir: fixture.parts,
      framePath: fixture.framePath,
      parts: [partPath('head.png'), partPath('torso.png')],
      scale: pinned,
      rotation: upright,
    });
    probes.push(...markFaults(`--scale ${truth},${truth} --rotation 0,0`, single, poseLines(single), pinned, upright));
    const onBoth = single.parts.filter((p) => p.placement?.scale === truth && p.placement.rotationDeg === 0).length;
    if (onBoth !== single.parts.length) {
      probes.push(`only ${onBoth} of ${single.parts.length} part(s) sit at the window's one value, so the case is not the one named`);
    }
    const floored = { min: truth, max: to3(truth * 1.5) };
    const opened = estimatePose({
      imagesDir: fixture.parts,
      framePath: fixture.framePath,
      parts: [partPath('head.png')],
      scale: floored,
    });
    const openedWalls = opened.parts[0]?.walls ?? [];
    if (!openedWalls.some((w) => w.axis === 'scale' && w.edge === 'floor')) {
      probes.push(
        `head.png at the same value as the floor of --scale ${floored.min},${floored.max} was not marked on the floor ` +
          `(scale ${opened.parts[0]?.placement?.scale ?? 'n/a'}, walls ${JSON.stringify(openedWalls)}), so the plant was not caught`,
      );
    }
    const held = probes.length === 0;
    say(
      'PO19_A_WINDOW_WITH_NO_INTERIOR_MARKS_NOTHING',
      held,
      probeDetail(
        held,
        probes,
        `under --scale ${truth},${truth} --rotation 0,0 ${onBoth} part(s) sit at the window's only value and none is ` +
          `marked; the head at the same value as the floor of --scale ${floored.min},${floored.max} is marked ` +
          `${JSON.stringify(openedWalls.map((w) => sayWall(w)))}`,
      ),
      'a window that is one value is a caller fixing that value, not a search that ran into a bound — marking it ' +
        'would print a warning over the one placement the caller asked for exactly',
    );
  }

  // --- which of the two readings a refusal is (issue #857) -----------------
  //
  // ⭐ One synthetic frame, two parts, one sentence each. A plain block of one
  // colour is laid on the ground, and the two parts are the two ends of the
  // question the issue asked: a PLAIN part cut from inside that block — it fits
  // anywhere in it, so the search cannot tell its placements apart, and at
  // 40 px it is over the floor's span, so it is its plainness being read — and a
  // loud, large checker the frame does not hold at all. The first must be read
  // as "too small or too plain", the second as "the cut is the suspect", and
  // each sentence must carry the figures it was chosen by. `--scale 1,1` holds
  // the span at the part's own size, so which side of the floor each lands on
  // is a fact about the part rather than about a scale the search wandered to.
  {
    const dir = mkdtempSync(join(harnessTemp(), 'rigc-pose-legible-'));
    const plainColour: RGBA = [70, 120, 180, 255];
    const frame = new Plate(320, 240);
    for (let y = 0; y < frame.height; y++) for (let x = 0; x < frame.width; x++) frame.set(x, y, BACKGROUND);
    for (let y = 40; y < 200; y++) for (let x = 40; x < 280; x++) frame.set(x, y, plainColour);
    const framePath = join(dir, 'frame.png');
    frame.writePng(framePath);
    const plain = new Plate(40, 28);
    for (let y = 0; y < plain.height; y++) for (let x = 0; x < plain.width; x++) plain.set(x, y, plainColour);
    const plainPath = join(dir, 'plain.png');
    plain.writePng(plainPath);
    const loud = poseChecker(200, 150, [0, 0, 0, 255], [255, 255, 255, 255], 4);
    const loudPath = join(dir, 'loud.png');
    loud.writePng(loudPath);
    const read = estimatePose({ imagesDir: dir, framePath, parts: [plainPath, loudPath], scale: { min: 1, max: 1 } });
    const plainPart = read.parts.find((p) => p.part === 'plain.png');
    const loudPart = read.parts.find((p) => p.part === 'loud.png');
    const cli = runCli(['pose', '--images', dir, '--frame', framePath, '--scale', '1,1', '--out', join(dir, 'pose.json')]);
    // The guide teaches these two sentences by quoting them, so each control
    // also asks the page for its sentence verbatim: a reworded message goes red
    // here until §11.5 is reworded with it.
    const guide = readFileSync(resolve(ROOT, 'docs/AUTHORING.md'), 'utf8');

    {
      const l = plainPart?.legibility ?? null;
      const reading = l?.reading ?? '';
      const figures = l === null ? [] : [`${l.width}x${l.height} px`, `texture ${l.texture}`, `${l.candidates} candidate(s)`];
      const ok =
        plainPart !== undefined &&
        (plainPart.ambiguous || plainPart.refusal !== null) &&
        l !== null &&
        l.texture === 0 &&
        l.floor === 'below' &&
        reading.includes('below the measured floor') &&
        reading.includes('too plain for pose') &&
        Math.max(l.width, l.height) >= POSE_FLOOR.span &&
        figures.every((f) => reading.includes(f)) &&
        cli.stdout.includes(reading) &&
        guide.includes(reading);
      say(
        'PO20_A_PLAIN_PART_THE_SEARCH_CANNOT_PIN_IS_READ_AS_BELOW_THE_FLOOR_WITH_ITS_FIGURES',
        ok,
        plainPart === undefined
          ? 'plain.png is not in the report'
          : `ambiguous=${plainPart.ambiguous} refused=${plainPart.refusal !== null} floor=${l?.floor ?? 'n/a'}; ` +
              `on the console: ${cli.stdout.includes(reading) && reading !== ''}, quoted in §11.5: ` +
              `${guide.includes(reading) && reading !== ''}; ${JSON.stringify(reading)}`,
        'a correct cut of a plain sleeve and a wrong part end in the same verdict; without the part\'s own size and ' +
          'texture beside the floor, the user cannot tell which one they are holding (issue #857)',
      );
    }
    {
      const l = loudPart?.legibility ?? null;
      const reading = l?.reading ?? '';
      const detail = loudPart?.refusal?.detail ?? '';
      const ok =
        loudPart !== undefined &&
        loudPart.refusal?.reason === 'no-match' &&
        l !== null &&
        l.floor === 'above' &&
        l.span === 200 &&
        reading.includes('above the measured floor') &&
        reading.includes('the cut (or the search window) is the suspect') &&
        reading.includes(`texture ${l.texture}`) &&
        detail.endsWith(reading) &&
        cli.stdout.includes(reading) &&
        guide.includes(reading);
      say(
        'PO21_A_LEGIBLE_PART_THAT_IS_REFUSED_NAMES_THE_CUT_AS_THE_SUSPECT',
        ok,
        loudPart === undefined
          ? 'loud.png is not in the report'
          : `${loudPart.refusal?.reason ?? 'accepted'} floor=${l?.floor ?? 'n/a'} span=${l?.span ?? 'n/a'}; ` +
              `in the detail: ${detail.endsWith(reading) && reading !== ''}, quoted in §11.5: ` +
              `${guide.includes(reading) && reading !== ''}; ${JSON.stringify(reading)}`,
        'the other half of the same sentence: a part with size and texture to spare that still matched nowhere is ' +
          'evidence about the cut, and calling it "too plain" would send the user to the wrong remedy',
      );
    }
    rmSync(dir, { recursive: true, force: true });
  }

  // --- PO22: three cells of the measured floor, re-measured -----------------
  //
  // 🔒 `POSE_FLOOR` is a number read off `tools/pose_floor.ts`'s grid, and a
  // number read off a run is a number that stops being true silently the day
  // the search changes. The full grid is hundreds of `pose` runs and is not a
  // control; these are three of its cells — one scene, one size, the plainest,
  // a blurred and the native texture — and they hold the two claims §11.5 makes:
  // the flat cell is below the floor, part for part, and places at most the
  // floor's own failure share; the native cell is above it for most of its
  // parts and places more than the floor's under-share. ⚠️ Fetched art, so an
  // absent `examples/` is a HOLE here and never a pass.
  if (!floorCorpusPresent(INGEST_CORPUS_ROOT)) {
    console.log(`  SKIP  PO22 did not run: no ${FLOOR_EXAMPLE} export under ${INGEST_CORPUS_ROOT}.`);
    console.log('          run `bun run fetch-examples` and re-run this suite.');
    console.log('          ⚠️ This is a HOLE in this run, not a pass — the floor §11.5 states was not re-measured at all.');
    console.log(`  SKIP  PO23–PO25 did not run: no ${FLOOR_EXAMPLE} export under ${INGEST_CORPUS_ROOT}.`);
    console.log('          ⚠️ A HOLE as well — the coarse pass (issue #865) was not measured on the art it was fixed on.');
    console.log(`  SKIP  PO28–PO30 did not run: no ${FLOOR_EXAMPLE} export under ${INGEST_CORPUS_ROOT}.`);
    console.log('          ⚠️ A HOLE as well — the refinement (issue #877) was not measured on the trials it was fixed on.');
  } else {
    const { posable, scenes } = loadFloorScenes(INGEST_CORPUS_ROOT);
    const scene = scenes.slice(0, 1);
    const slots = new Map(scene.map((sc) => [sc.name, floorSlots(posable, sc)]));
    const work = mkdtempSync(join(harnessTemp(), 'rigc-pose-floor-'));
    const cell = (texture: FloorTexture): FloorCell => floorCell(posable, scene, slots, 32, texture, work);
    const [flat, blurred, native] = [cell('flat'), cell('blur2'), cell('native')];
    rmSync(work, { recursive: true, force: true });
    const share = (c: FloorCell): number => c.found / Math.max(1, c.trials.length);
    const below = (c: FloorCell): number => c.trials.filter((t) => t.legibility?.floor === 'below').length;
    const probes: string[] = [];
    if (flat.trials.length === 0) probes.push('the flat cell took no trials');
    if (below(flat) !== flat.trials.length) probes.push(`${flat.trials.length - below(flat)} flat part(s) read as above the floor`);
    if (share(flat) > FLOOR_FAIL_RATE) probes.push(`the flat cell placed ${flat.found}/${flat.trials.length}, over the floor's ${FLOOR_FAIL_RATE}`);
    if (below(native) * 2 > native.trials.length) probes.push(`${below(native)}/${native.trials.length} native part(s) read as below the floor`);
    if (share(native) <= POSE_FLOOR.rateBelow) {
      probes.push(`the native cell placed ${native.found}/${native.trials.length}, no better than the floor's under-share ${POSE_FLOOR.rateBelow}`);
    }
    if (share(blurred) < share(flat)) probes.push(`the blurred cell placed fewer than the flat one`);
    const held = probes.length === 0;
    say(
      'PO22_THREE_CELLS_OF_THE_MEASURED_FLOOR_STILL_SAY_WHAT_THE_FLOOR_SAYS',
      held,
      probeDetail(
        held,
        probes,
        `${FLOOR_EXAMPLE} ${scene[0].name} at 32 px: flat ${flat.found}/${flat.trials.length} found, ${below(flat)} below the ` +
          `floor; blur2 ${blurred.found}/${blurred.trials.length}; native ${native.found}/${native.trials.length}, ` +
          `${native.trials.length - below(native)} above — against detail ${POSE_FLOOR.detail}, under-share ${POSE_FLOOR.rateBelow}`,
      ),
      'a floor is a measurement, and a measurement nobody repeats is a number that goes on being printed after the ' +
        'search it measured has changed underneath it',
    );

    // --- PO23–PO25: the coarse pass sends the true basin down (issue #865) --
    //
    // ⭐ The trial the card was opened on: the setup pose's front fist at 48 px,
    // native texture. On the quarter-span grid the truth scored 0.035 and the
    // search came back ambiguous between two placements 173 px off at 0.148 —
    // the basin fell between two anchor cells and, on its own rung, ranked
    // fifth. It must now be FOUND, which is neither ambiguous nor wrong.
    const fistDir = mkdtempSync(join(harnessTemp(), 'rigc-pose-fist-'));
    const fist = floorTrial(posable, scene[0], 'front-fist', 48, 'native', join(fistDir, 'a'));
    const fistAgain = floorTrial(posable, scene[0], 'front-fist', 48, 'native', join(fistDir, 'b'));
    rmSync(fistDir, { recursive: true, force: true });
    say(
      'PO23_THE_FIST_THE_COARSE_PASS_USED_TO_STEP_OVER_PLACES_AT_ITS_TRUTH',
      fist.outcome === 'found' && fist.error !== null && fist.error <= FLOOR_WITHIN_PX,
      `${FLOOR_EXAMPLE} ${scene[0].name} front-fist at 48 px, native: ${fist.outcome}, ` +
        `${fist.error === null ? 'nothing placed' : `${fist.error.toFixed(2)} px from the truth`} (bar ${FLOOR_WITHIN_PX} px); ` +
        `residual at the truth ${fist.truthResidual.toFixed(4)}, best reported ${fist.legibility?.best ?? 'n/a'}`,
      'a truth that scores four times better than the answer reported is the search failing, not the part — and the ' +
        'grid it was measured on is the only place that failure could be seen (issue #865)',
    );

    // ⭐ What the lever promises, stated on cells this suite already measured:
    // a failure that remains is not the SEARCH's. A trial is `missed` when the
    // truth scores better than everything reported and nothing reported is on
    // it; on the quarter grid the native gun in this very cell was one.
    const cells = [flat, blurred, native];
    const missed = cells.flatMap((c) => c.trials.filter((t) => t.missed).map((t) => `${c.texture} ${t.slot}`));
    const failed = cells.reduce((n, c) => n + c.trials.length - c.found, 0);
    say(
      'PO24_NO_FAILURE_IN_THE_MEASURED_FLOOR_CELLS_IS_A_TRUTH_THE_SEARCH_MISSED',
      missed.length === 0 && failed > 0,
      probeDetail(
        missed.length === 0 && failed > 0,
        missed.map((m) => `${m} at 32 px: the truth scores better than every placement reported and none is on it`),
        `${failed} failed trial(s) over the flat, blur2 and native cells at 32 px, none of them a search miss — each ` +
          'is the objective preferring another placement, or the truth reported and tied',
      ),
      'a failure the search could fix and a failure it cannot read the same in a table of found counts; only the ' +
        'residual at the truth tells them apart, and the floor is only a floor of plainness if the misses are gone',
    );

    const same = JSON.stringify(fist) === JSON.stringify(fistAgain);
    say(
      'PO25_THE_FINER_COARSE_GRID_READS_THE_SAME_TRIAL_TWICE_THE_SAME',
      same,
      `front-fist at 48 px run twice through the whole trial: ${same ? 'byte-identical' : 'DIFFERENT'} ` +
        `(${fist.outcome}, ${fist.error?.toFixed(3) ?? 'n/a'} px)`,
      'PO11 reads the fixture twice on the grid it happens to use; this reads twice a part whose answer depends on ' +
        'the finer grid and the wider minima list, so an order dependence in either would show here first',
    );

    // --- PO28–PO30: the refinement keeps the basin it reached (issue #877) --
    //
    // ⭐ The four trials #865's finer grid placed and then lost to the
    // refinement. Three reached full resolution with the truth's candidate
    // ranked first or second and stopped 1.6–3.8 px off it at a shrunk scale,
    // on a point every single-axis probe scores worse and a joint move scores
    // better; the fourth, the 24 px shin, had its truth's candidate ranked 15th
    // at the 2x level and cut. Each must now be FOUND — placed within the bar
    // and not ambiguous — rather than merely within 2 px of an answer.
    const walk = scenes.find((sc) => sc.name.startsWith('walk'));
    const lostDir = mkdtempSync(join(harnessTemp(), 'rigc-pose-877-'));
    const four: [string, string, number][] = [
      [scene[0].name, 'front-shin', 24],
      [walk?.name ?? '', 'front-upper-arm', 48],
      [walk?.name ?? '', 'goggles', 48],
      [scene[0].name, 'goggles', 96],
    ];
    const shinTrace: PoseTrace = { levels: [], measured: [] };
    const againTrace: PoseTrace = { levels: [], measured: [] };
    const placed = four.map(([frame, slot, size], i) => {
      const sc = scenes.find((x) => x.name === frame);
      if (sc === undefined) throw new Error(`internal: the floor corpus has no scene "${frame}"`);
      return { frame, slot, size, trial: floorTrial(posable, sc, slot, size, 'native', join(lostDir, String(i)), i === 0 ? shinTrace : undefined) };
    });
    const goggles = scenes.find((x) => x.name === four[3][0]);
    const gogglesAgain =
      goggles === undefined ? null : floorTrial(posable, goggles, 'goggles', 96, 'native', join(lostDir, 'again'), againTrace);
    rmSync(lostDir, { recursive: true, force: true });
    const fourOk = placed.every((p) => p.trial.outcome === 'found' && p.trial.error !== null && p.trial.error <= FLOOR_WITHIN_PX);
    say(
      'PO28_THE_FOUR_TRIALS_THE_REFINEMENT_LOST_AFTER_865_PLACE_AT_THEIR_TRUTH',
      fourOk,
      probeDetail(
        fourOk,
        placed
          .filter((p) => !(p.trial.outcome === 'found' && p.trial.error !== null && p.trial.error <= FLOOR_WITHIN_PX))
          .map(
            (p) =>
              `${p.frame} ${p.slot} at ${p.size} px, native: ${p.trial.outcome}, ` +
              `${p.trial.error === null ? 'nothing placed' : `${p.trial.error.toFixed(2)} px`} (bar ${FLOOR_WITHIN_PX} px), ` +
              `truth ${p.trial.truthResidual.toFixed(4)} against best ${p.trial.legibility?.best ?? 'n/a'}`,
          ),
        placed.map((p) => `${p.frame} ${p.slot} ${p.size} px: ${p.trial.error?.toFixed(2) ?? 'n/a'} px`).join('; ') +
          ` — every one found, within ${FLOOR_WITHIN_PX} px and not ambiguous`,
      ),
      'a basin the search reached and then walked out of is the search failing on the last step it takes, and these ' +
        'four are where #865 measured it doing so',
    );

    // The shin was the one lost to the cutoff rather than to a polish, so this
    // reads WHERE it survived: its truth's candidate ranks past twelve at some
    // level — the count this was before #877 — and the next level still takes it.
    const OLD_REFINE_CANDIDATES = 12;
    const shin = placed[0].trial;
    const past = shin.search.findIndex((l) => l.rank >= OLD_REFINE_CANDIDATES && l.carried && l.distance <= FLOOR_WITHIN_PX);
    const carriedOk = past >= 0 && shin.outcome === 'found';
    say(
      'PO29_A_CANDIDATE_RANKED_PAST_THE_OLD_TWELVE_IS_CARRIED_TO_THE_ANSWER',
      carriedOk,
      carriedOk
        ? `${placed[0].frame} front-shin at 24 px: the truth's candidate ranks #${shin.search[past].rank} at the ` +
            `${shin.search[past].reduction}x level, ${shin.search[past].distance.toFixed(2)} px off, is carried, and the trial ` +
            `is found ${shin.error?.toFixed(2)} px from the truth`
        : `${placed[0].frame} front-shin at 24 px: ${shin.outcome}; per level ${searchLine(shin)}`,
      'a cutoff by rank is a guess about which candidates can still win, and on this trial the one it cut was the ' +
        'truth — the rank is read off the trace, so the survival is measured rather than inferred from the answer',
    );

    const traceSame = gogglesAgain !== null && JSON.stringify(placed[3].trial) === JSON.stringify(gogglesAgain);
    say(
      'PO30_THE_ESCAPING_POLISH_READS_THE_SAME_TRIAL_TWICE_THE_SAME',
      traceSame && againTrace.levels.length > 0,
      `${four[3][0]} goggles at 96 px, native, run twice through the whole trial (the second with a trace kept): ` +
        `${traceSame ? 'byte-identical' : 'DIFFERENT'} (${placed[3].trial.outcome}, ${placed[3].trial.error?.toFixed(3) ?? 'n/a'} px, ` +
        `${againTrace.levels.length} level(s) traced)`,
      'the escape restarts a polish from a point chosen by comparing residuals, which is exactly where an order ' +
        'dependence would enter; this trial takes that path, so it would show here first',
    );
  }

  // --- PO31–PO32: the stationary post MOTION.md §6 reads (issue #886) ------
  //
  // ⭐ Natural art rather than a grid trial, and self-contained: the page's own
  // `bun -e` fences carry the three plates and the two pictures as base64, so
  // this reads them out of `docs/MOTION.md` and writes them where §6 does. On
  // pose A under `--scale 0.85,1.2` the page recorded the post at (79.9, 148.6),
  // -0.1°, scale 0.975, residual 0.0589 — the answer of the search before
  // issue #876, measured with the objective this one uses. After #876 and #877
  // the search settled at scale 0.917, 2.25 px off, at 0.0649, while the old
  // placement still scores 0.0589: a miss by the objective's own measure. The
  // half-rung escape stepped from 0.917 to 1.029, past the basin and onto the
  // cliff a part that fills its image has above its truth; the quarter lands in
  // it. The bar is the grid's own `FLOOR_WITHIN_PX` from the old placement and a
  // residual within a tenth of `AMBIGUITY_ABSOLUTE` of what the old placement
  // scores — main's answer fails both (2.25 px, 0.0060 above), the lever passes
  // both (0.10 px, 0.0004). The old placement is scored through the trace's
  // probe at full resolution, whose sample set is every pixel of this part:
  // 14x96 is 1,344 pixels, under the 2,048 the polish level samples.
  {
    const page = readFileSync(resolve(ROOT, 'docs/MOTION.md'), 'utf8');
    const fence = (name: string): Buffer | null => {
      const m = page.match(new RegExp(`"${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}": "([A-Za-z0-9+/=]+)"`));
      return m === null ? null : Buffer.from(m[1], 'base64');
    };
    const files = ['parts/post.png', 'parts/arm.png', 'parts/flag.png', 'poseA.png'];
    const missing = files.filter((f) => fence(f) === null);
    const dir = mkdtempSync(join(harnessTemp(), 'rigc-pose-886-'));
    mkdirSync(join(dir, 'parts'));
    for (const f of files) {
      const bytes = fence(f);
      if (bytes !== null) writeFileSync(join(dir, f), bytes);
    }
    const old = { x: 79.9, y: 148.6, rotationDeg: -0.1, scale: 0.975 };
    const read = (trace?: PoseTrace): PoseReport | null =>
      missing.length > 0
        ? null
        : estimatePose({ imagesDir: join(dir, 'parts'), framePath: join(dir, 'poseA.png'), scale: { min: 0.85, max: 1.2 }, trace });
    const trace: PoseTrace = { probe: old, levels: [], measured: [] };
    const first = read(trace);
    const again = read();
    rmSync(dir, { recursive: true, force: true });
    const post = first?.parts.find((p) => p.part === 'post.png')?.placement ?? null;
    const levels = trace.levels.filter((l) => l.part === 'post.png');
    const full = levels.find((l) => l.level === 0) ?? null;
    const atOld = full?.probeResidual ?? null;
    const off = post === null ? null : Math.hypot(post.x - old.x, post.y - old.y);
    const gap = post === null || atOld === null ? null : post.residual - atOld;
    const bar = AMBIGUITY_ABSOLUTE / 10;
    const ok = post !== null && off !== null && gap !== null && off <= FLOOR_WITHIN_PX && gap <= bar;
    say(
      'PO31_THE_STATIONARY_POST_OF_MOTION_6_IS_PLACED_WHERE_THE_OLD_SEARCH_FOUND_IT',
      ok,
      missing.length > 0
        ? `docs/MOTION.md no longer carries ${missing.join(', ')} in a fence, so §6's inputs cannot be rebuilt`
        : post === null || off === null || gap === null
          ? `post.png: no placement, or no full-resolution probe in the trace (${levels.length} level(s) traced)`
          : `post.png on pose A, --scale 0.85,1.2: x ${post.x} y ${post.y} rot ${post.rotationDeg}° scale ${post.scale}, ` +
            `residual ${post.residual}; the old placement (${old.x}, ${old.y}, ${old.rotationDeg}°, ${old.scale}) scores ` +
            `${atOld?.toFixed(5)} — ${off.toFixed(2)} px from it (bar ${FLOOR_WITHIN_PX} px) and ${gap.toFixed(5)} above it ` +
            `(bar ${bar})`,
      'a placement the objective scores lower was inside the window the caller named, and the search settled beside it; ' +
        'a caller reading a stationary part twice then sees 0.917 and 0.995 and has no way to tell a miss from a moved part',
    );

    // The new path must be the one taken, or the pass above says nothing about
    // it: the winning full-resolution polish accepted an escape by the quarter
    // rung. And, as PO30 does for the half, the whole read twice is the same.
    const quarter = 2 ** (1 / (4 * SCALE_STEPS_PER_OCTAVE)) - 1;
    const winner = full === null || full.polished.length === 0 ? -1 : full.polished.reduce((bi, c, i, a) => (c.residual < a[bi].residual ? i : bi), 0);
    const escaped = full !== null && winner >= 0 && full.paths[winner].some((s) => s.escape && Math.abs(s.scale - quarter) < 1e-9);
    const same = first !== null && again !== null && JSON.stringify(first.parts) === JSON.stringify(again.parts);
    say(
      'PO32_THE_QUARTER_RUNG_ESCAPE_IS_TAKEN_AND_READS_THE_SAME_TWICE',
      escaped && same,
      `post.png's winning full-resolution polish ${escaped ? 'took' : 'did NOT take'} a scale escape of ${quarter.toFixed(4)}; ` +
        `the three parts read twice: ${same ? 'byte-identical' : 'DIFFERENT'}`,
      'the escape picks the better of two re-fits by comparing residuals, which is where an order dependence would enter, ' +
        'and a control that passes without the new path being taken holds nothing about it',
    );
  }

  // --- PO26–PO27: the refinement, read through its trace (issue #877) -----
  //
  // 🔍 The card said the polish "leaves a basin it is in and settles on a worse
  // residual", and named two cures: never accept a worse residual, or restart
  // from the best point seen. The trace answered it before either was built: a
  // polish accepts a probe only when it scores strictly lower on its own level's
  // objective, so a rise from one level to the next is a change of objective
  // (another sample set on another plate), never a step taken uphill. This holds
  // the invariant that made the card's first cure unnecessary — on the fixture,
  // no generated art needed — and holds the trace to not changing the answer.
  {
    const trace: PoseTrace = { levels: [], measured: [] };
    const traced = estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath, trace });
    const found = polishRegressions(trace);
    const polishes = trace.levels.reduce((n, l) => n + l.paths.length, 0);
    const steps = trace.levels.reduce((n, l) => n + l.paths.reduce((m, p) => m + p.length, 0), 0);
    // The same reader must name a polish forged to walk uphill, or its silence
    // above says nothing. The first polish that moved at all gets its first
    // step pushed above where it started.
    const forged: PoseTrace = JSON.parse(JSON.stringify(trace)) as PoseTrace;
    const moved = forged.levels.find((l) => l.paths.some((p) => p.length > 0));
    const seed = moved === undefined ? -1 : moved.paths.findIndex((p) => p.length > 0);
    if (moved !== undefined) moved.paths[seed][0].residual = moved.starts[seed] + 0.01;
    const caught = polishRegressions(forged);
    const held = found.length === 0 && steps > 0 && moved !== undefined && caught.length > 0;
    say(
      'PO26_NO_POLISH_ENDS_ON_A_WORSE_RESIDUAL_THAN_IT_STARTED_FROM',
      held,
      probeDetail(
        held,
        [
          ...found,
          ...(steps === 0 ? ['the trace recorded no accepted move at all, so there was nothing to hold'] : []),
          ...(moved !== undefined && caught.length === 0 ? ['a polish forged to walk uphill was not named'] : []),
        ],
        `${polishes} polish(es) over ${trace.levels.length} level(s) of ${traced.parts.length} part(s), ${steps} accepted ` +
          `move(s), every one strictly below the point before it; a forged uphill step is named: ${caught[0] ?? 'n/a'}`,
      ),
      'a search that could report a point worse than one it had already stood on is a search whose answer depends on ' +
        'where it happened to stop — and it is the premise issue #877 opened on, measured false before any cure was built',
    );

    const plain = JSON.stringify(report.parts);
    const same = JSON.stringify(traced.parts) === plain;
    const narrowed = estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath, trace: { levels: [], measured: [] }, rotation: { minDeg: -5, maxDeg: 5 } });
    const differs = JSON.stringify(narrowed.parts) !== plain;
    say(
      'PO27_A_TRACED_SEARCH_REPORTS_WHAT_AN_UNTRACED_ONE_DOES',
      same && differs,
      `${traced.parts.length} part(s) read with a trace and without: ${same ? 'byte-identical' : 'DIFFERENT'}; ` +
        `the same comparison on a run with the rotation window narrowed to -5,5: ${differs ? 'different, as it must be' : 'IDENTICAL — the comparison cannot fail'}`,
      'the trace is an instrument pointed at the search, and an instrument that moves what it measures reports a ' +
        'search nobody ran without it',
    );

    // --- PO33: the coarse row the trace keeps is the field's own (issue #892) --
    //
    // 🔍 The measurement #892 asked for — how often the seed nearest the truth
    // reaches refinement carrying a half-turn, and by how much the truth's
    // rotation lost its cell — is read off `coarseRotations`, which the trace
    // recomputes rather than copies out of the field. So the row is only
    // evidence if it IS the field: every coarse seed's carried rung must be the
    // least value of its row and equal the residual the seed carries, bit for
    // bit. A row forged to put another rung below the carried one must be named.
    {
      const rows = trace.levels.filter((l) => l.coarseRotations !== null);
      const seeds = rows.reduce((n, l) => n + l.seeds.length, 0);
      const found = coarseRowDisagreements(trace);
      const forged: PoseTrace = JSON.parse(JSON.stringify(trace)) as PoseTrace;
      const target = forged.levels.find((l) => l.coarseRotations !== null && l.coarseRotations.ladder.length > 1 && l.seeds.length > 0);
      if (target !== undefined && target.coarseRotations !== null) {
        const row = target.coarseRotations.residuals[0];
        const carried = target.coarseRotations.ladder.findIndex((r) => Math.abs(normaliseDegrees(r) - target.seeds[0].rotationDeg) < 1e-9);
        row[carried === 0 ? 1 : 0] = target.seeds[0].residual / 2;
      }
      const caught = coarseRowDisagreements(forged);
      const held = found.length === 0 && seeds > 0 && target !== undefined && caught.length > 0;
      say(
        'PO33_THE_TRACED_COARSE_ROW_IS_THE_FIELD_EACH_SEED_WAS_PICKED_FROM',
        held,
        probeDetail(
          held,
          [
            ...found,
            ...(seeds === 0 ? ['the trace recorded no coarse row at all, so there was nothing to hold'] : []),
            ...(target === undefined ? ['no coarse row had two rungs to forge'] : []),
            ...(target !== undefined && caught.length === 0 ? ['a row forged to put another rung below the carried one was not named'] : []),
          ],
          `${seeds} coarse seed(s) over ${rows.length} part(s): each carries the least rung of its traced row, at the residual ` +
            `it was handed down with; a forged row is named: ${caught[0] ?? 'n/a'}`,
        ),
        'a rotation table read off a row the search never used would measure an arithmetic nobody ran — and the ' +
          'table is what decided that the coarse field needs no second rotation (issue #892)',
      );
    }
  }

  // Same public inputs that exposed the defect. Truth uses authored geometry,
  // never an estimate or a locator-supplied seed. The old search is the plant.
  {
    const cases = realRepeatedPoseFixtures();
    for (let i = 0; i < cases.length; i++) {
      const fx = cases[i];
      const read = (legacy: boolean) => {
        const trace: PoseTrace = { levels: [], measured: [] };
        const p = estimatePose({ imagesDir: fx.images, parts: [fx.part], framePath: fx.frame, coarsePolicy: legacy ? 'legacy-only' : 'short-support', trace }).parts[0];
        const found = p.placement ? [p.placement, ...p.alternates] : [];
        const delta = poseNearestEach(found, [fx.truth])[0];
        return { held: p.refusal === null && delta !== null && poseWithin(delta), delta, p, trace };
      };
      const current = read(false), old = read(true);
      say(
        `PO${36 + i}_A_REPEATED_PUBLIC_PART_RETAINS_ITS_INTENDED_POSITION`,
        current.held && !old.held,
        `${fx.name}: current ${current.p.ambiguous ? 'AMBIG' : 'PLACE'} ${current.delta ? poseSay(current.delta) : 'absent'}; ` +
          `original search ${old.delta ? poseSay(old.delta) : 'absent'}; the ${POSE_TOLERANCE.translate}px/${POSE_TOLERANCE.rotateDeg}°/${POSE_TOLERANCE.scaleRatio * 100}% bar is unchanged`,
        'a lower residual on another repeated part must not hide the intended fit; a seed reaching a coarse level alone does not guarantee the final translation bar',
      );
    }
  }


  {
    const select = poseSearch.poseCoarseMinima;
    let equal = typeof select === 'function', bounded = false, coveredOnly = false;
    const rows: string[] = [];
    if (typeof select === 'function') {
      // Independent exhaustive oracle: choose minima, sort stably, run ALL NMS,
      // remove covered accepted points, then take the requested prefix.
      type Field = Parameters<typeof select>[0];
      const oracle = (f: Field, radius: number, keep: number, support: number, covered: ReturnType<typeof select>) => {
        const candidates: ReturnType<typeof select> = [];
        for (let y = 0; y < f.rows; y++) for (let x = 0; x < f.cols; x++) {
          const r = f.residual[y * f.cols + x];
          if (!Number.isFinite(r)) continue;
          let lower = false;
          for (let yy = 0; yy < f.rows; yy++) for (let xx = 0; xx < f.cols; xx++) {
            if (Math.max(Math.abs(x - xx), Math.abs(y - yy)) <= radius && Math.hypot((x - xx) * f.stride, (y - yy) * f.stride) <= support && f.residual[yy * f.cols + xx] < r) lower = true;
          }
          if (!lower) candidates.push({ cx: (x + .5) * f.stride, cy: (y + .5) * f.stride, rotDeg: f.rotDeg[y * f.cols + x], scale: f.scale, residual: r });
        }
        candidates.sort((a, b) => a.residual - b.residual);
        const accepted: ReturnType<typeof select> = [];
        let spacingChecks = 0;
        for (const c of candidates) if (!accepted.some((a) => { spacingChecks++; return Math.hypot(a.cx - c.cx, a.cy - c.cy) <= Math.min(radius * f.stride, support); })) accepted.push(c);
        return { prefix: accepted.filter((c) => !covered.some((a) => Math.hypot(a.cx - c.cx, a.cy - c.cy) <= support)).slice(0, keep), spacingChecks, accepted: accepted.length };
      };
      for (const [cols, size, support, flat] of [[12, 144, .25, true], [5, 15, 1, true], [5, 15, 1.5, false], [32, 1024, 1e6, true]] as const) {
        const field: Field = { cols, rows: size / cols, stride: 1, scale: 1, residual: new Float64Array(size).fill(0), rotDeg: new Float64Array(size) };
        if (!flat) for (let i = 0; i < size; i++) field.residual[i] = (i * 7 % 11) / 11;
        const covered = [{ cx: cols === 32 ? 16.5 : .5, cy: cols === 32 ? 16.5 : .5, rotDeg: 0, scale: 1, residual: 0 }];
        const observation = { accepted: 0, covered: 0, spacingChecks: 0 };
        const radius = cols === 32 ? 1 : 4;
        const got = select(field, radius, 5, support, covered, observation), expected = oracle(field, radius, 5, support, covered);
        equal &&= JSON.stringify(got) === JSON.stringify(expected.prefix);
        if (cols === 32) coveredOnly = got.length === 0 && observation.accepted === observation.covered && observation.accepted === expected.accepted && observation.spacingChecks <= size * 9 && expected.spacingChecks > size * 9;
        if (support < field.stride) bounded = got.length === 5 && observation.accepted === 5 + covered.length && observation.accepted < size;
        rows.push(`${cols}x${field.rows}/support${support}: ${got.length} novel from ${observation.accepted} accepted; spacing checks ${observation.spacingChecks}, exhaustive ${expected.spacingChecks}`);
      }
    }
    say('PO40_THIN_AND_TIED_FIELDS_KEEP_THE_EXACT_NOVEL_PREFIX_WITH_BOUNDED_ACCEPTANCE', equal && bounded && coveredOnly, rows.join('; '), 'legacy-covered accepted points still suppress their neighbors; taking five before coverage filtering starves the budget, while collecting the whole plateau is quadratic');
    let refused = false;
    try { estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath, coarsePolicy: 'typo' as never }); }
    catch (error) { refused = error instanceof poseSearch.PoseError && error.message.includes('coarsePolicy') && error.message.includes('typo') && error.message.includes('short-support') && error.message.includes('legacy-only'); }
    const explicit = estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath, coarsePolicy: 'short-support' });
    say('PO41_AN_UNKNOWN_RUNTIME_SEARCH_POLICY_IS_REFUSED_AND_OMITTING_IT_USES_THE_CURRENT_SEARCH', refused && JSON.stringify(explicit) === JSON.stringify(report), `unknown policy refused=${refused}; explicit current search matches default=${JSON.stringify(explicit) === JSON.stringify(report)}`, 'a misspelled JavaScript policy must not silently disable the repeated-part repair');
  }


  return bad;
}

/**
 * Every coarse seed whose traced row disagrees with the field it came from: the
 * rung it carries is not the least of its row, or its value there is not the
 * residual the seed was handed down with — by part and seed.
 */
function coarseRowDisagreements(trace: PoseTrace): string[] {
  const out: string[] = [];
  for (const level of trace.levels) {
    const rows = level.coarseRotations;
    if (rows === null) continue;
    level.seeds.forEach((seed, i) => {
      const row = rows.residuals[i];
      const at = rows.ladder.findIndex((r) => Math.abs(normaliseDegrees(r) - seed.rotationDeg) < 1e-9);
      const least = Math.min(...row);
      if (at < 0) out.push(`${level.part} coarse seed ${i}: carries ${seed.rotationDeg}°, which is not a rung of the ladder`);
      else if (row[at] !== seed.residual) out.push(`${level.part} coarse seed ${i}: its row reads ${row[at]} at ${seed.rotationDeg}°, the seed carries ${seed.residual}`);
      else if (row[at] !== least) {
        out.push(`${level.part} coarse seed ${i}: carries ${seed.rotationDeg}° at ${row[at].toFixed(5)}, but its row has ${least.toFixed(5)} at ${rows.ladder[row.indexOf(least)]}°`);
      }
    });
  }
  return out;
}

/**
 * Every polish in a trace that took a step no lower than the point before it,
 * or ended anywhere but on its last accepted point — by part, level and seed.
 */
function polishRegressions(trace: PoseTrace): string[] {
  const out: string[] = [];
  for (const level of trace.levels) {
    level.paths.forEach((path, seed) => {
      let before = level.starts[seed];
      path.forEach((step, k) => {
        if (!(step.residual < before)) {
          out.push(`${level.part} level ${level.level} seed ${seed} step ${k}: ${step.residual.toFixed(5)} after ${before.toFixed(5)}`);
        }
        before = step.residual;
      });
      if (level.polished[seed].residual !== before) {
        out.push(
          `${level.part} level ${level.level} seed ${seed}: ended at ${level.polished[seed].residual.toFixed(5)}, ` +
            `its last accepted point ${before.toFixed(5)}`,
        );
      }
    });
  }
  return out;
}

export { runPoseSuite };
