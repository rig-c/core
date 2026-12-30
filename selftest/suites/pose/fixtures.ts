import { Plate, readPlate } from '../../../tools/plate.ts';
import { type PosePlacement } from '../../../src/pose.ts';
import { type PosePlacementTruth, poseChecker, poseTruthOf } from '../../support/pose-fixture-helpers.ts';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { harnessTemp } from '../../support/harness-temp.ts';
import { compile } from '../../../src/compile.ts';
import {
  loadPosable,
  sampleSetupPose,
  unionBounds,
  viewportOfSize,
  renderFrame,
  BACKGROUND,
  projector,
  throughPoser,
  sampleAnimation,
} from '../../../src/render.ts';
import { INGEST_CORPUS_ROOT } from '../../support/corpus-root.ts';
import { runCli } from '../../support/run-cli.ts';
import { loadCandidate } from '../../../src/render_shared.ts';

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
export const POSE_TOLERANCE = { translate: 1, rotateDeg: 2, scaleRatio: 0.08 };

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
export function poseDelta(got: PosePlacement, want: PosePlacementTruth): { translate: number; rotateDeg: number; scaleRatio: number } {
  let turn = (((got.rotationDeg - want.rotationDeg) % 360) + 360) % 360;
  if (turn > 180) turn -= 360;
  return {
    translate: Math.hypot(got.x - want.x, got.y - want.y),
    rotateDeg: Math.abs(turn),
    scaleRatio: Math.abs(got.scale / want.scale - 1),
  };
}

export function poseWithin(d: { translate: number; rotateDeg: number; scaleRatio: number }): boolean {
  return (
    d.translate <= POSE_TOLERANCE.translate &&
    d.rotateDeg <= POSE_TOLERANCE.rotateDeg &&
    d.scaleRatio <= POSE_TOLERANCE.scaleRatio
  );
}

export function poseSay(d: { translate: number; rotateDeg: number; scaleRatio: number }): string {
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
export function buildPoseFixture(headScale?: number): {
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
export function buildTwinPoseFixture(o: { distanceSpans: number; apartDeg: number; secondScale?: number; halfTurn?: boolean }): {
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
export function poseNearestEach(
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
export function realRepeatedPoseFixtures(): { name: string; images: string; part: string; frame: string; truth: PosePlacementTruth }[] {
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
