import { harnessTemp } from '../../support/harness-temp.ts';
import { type PosePlacementTruth, poseChecker, poseTruthOf } from '../../support/pose-fixture-helpers.ts';
import { compile } from '../../../src/compile.ts';
import {
  type Posable,
  loadPosable,
  sampleSetupPose,
  unionBounds,
  viewportOfSize,
  projector,
  type Frame,
  renderFrame,
  BACKGROUND,
  fill,
} from '../../../src/render.ts';
import { Plate } from '../../../tools/plate.ts';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The chain-fit fixture: one rig at two setups, rendered into one viewport. */
export interface ChainFitFixture {
  dir: string;
  parts: string;
  /** The candidate — the neutral setup, which is NOT the pose in the frame. */
  candidate: string;
  /** A frame of the candidate's own setup pose, for the geometry control. */
  setupPath: string;
  setupTruth: Map<string, PosePlacementTruth>;
  /** A frame of the POSED rig — the picture a chain fit is asked to read. */
  posedPath: string;
  posedTruth: Map<string, PosePlacementTruth>;
  /**
   * The posed rig with the whole figure TURNED on `trunk`, in its own viewport.
   *
   * ⭐ The frame the inward step is measured on. `trunk` is the one bone in this
   * rig that branches, so it is the one an inward determination can reach — and
   * at world rotation 0 it cannot tell a correct rotation from a sign-flipped one.
   */
  tiltedPath: string;
  tiltedTruth: Map<string, PosePlacementTruth>;
  /** A frame with nothing in it at all. */
  blankPath: string;
  /** Truth hinge per bone, in Spine degrees: the posed rotation minus the candidate's. */
  truthHinge: Map<string, number>;
  /** Slot -> the part PNG file name chainfit will report it under. */
  fileOfSlot: Map<string, string>;
}

/**
 * Two rigs over one set of plates: a candidate at a neutral setup, and the same
 * skeleton with its limb rotations moved — which is the picture.
 *
 * ⭐ Why two rigs rather than one rig and an animation. The situation this
 * instrument is for is exactly "the candidate's setup is not the pose in the
 * frame", so the fixture states that directly: every hinge the fit has to find is
 * the difference between two numbers in two spec files, which makes the known
 * answer a subtraction rather than a sampled timeline.
 *
 * The draw order is the load-bearing part. `trunk` is drawn AFTER the arm, the
 * hand, the wings and `buried`, so a 24x48 plate sits in front of all of them and
 * the parts behind it are occluded by construction rather than by luck — and
 * `buried` sits almost entirely inside its footprint, which is the heavy-occlusion
 * control. The two wings carry the SAME plate at mirrored angles: that is the
 * duplication `pose` has to report as ambiguous and a chain fit does not, because
 * the two hang off two different pivots.
 */
export function buildChainFitFixture(): ChainFitFixture {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-chainfit-'));
  const parts = join(dir, 'parts');
  mkdirSync(parts, { recursive: true });

  const trunk = poseChecker(24, 48, [60, 90, 160, 255], [110, 140, 200, 255], 6);
  trunk.rect(0, 0, 24, 4, [220, 60, 60, 255]);
  trunk.writePng(join(parts, 'trunk.png'));

  const arm = poseChecker(10, 26, [200, 160, 60, 255], [150, 110, 30, 255], 5);
  arm.rect(0, 0, 10, 3, [40, 40, 40, 255]);
  arm.writePng(join(parts, 'arm.png'));

  const hand = poseChecker(12, 12, [230, 120, 90, 255], [180, 70, 50, 255], 4);
  hand.rect(0, 0, 4, 4, [20, 20, 20, 255]);
  hand.writePng(join(parts, 'hand.png'));

  const wing = poseChecker(10, 22, [90, 190, 120, 255], [40, 130, 70, 255], 5);
  wing.rect(0, 0, 10, 3, [250, 250, 60, 255]);
  wing.writePng(join(parts, 'wing.png'));

  const buried = poseChecker(14, 18, [200, 60, 200, 255], [120, 20, 120, 255], 4);
  buried.rect(0, 0, 14, 3, [255, 240, 40, 255]);
  buried.writePng(join(parts, 'buried.png'));

  const head = poseChecker(22, 22, [230, 200, 170, 255], [200, 160, 130, 255], 11);
  head.rect(2, 4, 5, 4, [30, 30, 30, 255]);
  head.rect(15, 4, 5, 4, [30, 30, 30, 255]);
  head.writePng(join(parts, 'head.png'));

  /** The rig, at whatever limb rotations it is asked for. */
  const rigText = (name: string, rot: Record<string, number>): string =>
    `${JSON.stringify(
      {
        spec: 'rigc-rig/1',
        name,
        skeleton: { width: 240, height: 240 },
        bones: [
          { name: 'root' },
          // ⚠️ `rot.trunk` is undefined for the two rigs above, and `JSON.stringify`
          // drops an undefined value — so those two rig files are byte-identical to
          // what they were before the TILTED build below existed. The tilted build is
          // the only one that sets it, and it sets it because a bone at world
          // rotation zero cannot see a rotation-sign error in anything that places
          // it (measured: negating `q` in the inward solve moved nothing at all).
          { name: 'trunk', parent: 'root', x: 0, y: 0, rotation: rot.trunk },
          { name: 'head', parent: 'trunk', x: 0, y: 36 },
          // The arm's pivot sits at the trunk's own right edge and its plate is
          // 30 long, so the posed angle straddles that edge: roughly two thirds
          // of it shows and the trunk, drawn after it, holds the rest.
          { name: 'arm', parent: 'trunk', x: 9, y: 14, rotation: rot.arm },
          { name: 'hand', parent: 'arm', x: 0, y: -30, rotation: rot.hand },
          // Inside the trunk's own plate, so the trunk covers all but a sliver —
          // and it is given a real hinge to find, so a skipped search does NOT
          // land on the truth by accident. The measured share is in the report.
          { name: 'buried', parent: 'trunk', x: 6, y: 10, rotation: rot.buried },
          { name: 'wing_l', parent: 'trunk', x: -10, y: 20, rotation: rot.wing_l },
          { name: 'wing_r', parent: 'trunk', x: 10, y: 20, rotation: rot.wing_r },
        ],
        // Draw order, back to front. Everything the trunk hides comes first.
        slots: [
          { name: 'buried', bone: 'buried', attachment: 'buried' },
          { name: 'hand', bone: 'hand', attachment: 'hand' },
          { name: 'arm', bone: 'arm', attachment: 'arm' },
          { name: 'wing_l', bone: 'wing_l', attachment: 'wing_l' },
          { name: 'wing_r', bone: 'wing_r', attachment: 'wing_r' },
          { name: 'trunk', bone: 'trunk', attachment: 'trunk' },
          { name: 'head', bone: 'head', attachment: 'head' },
        ],
        skins: {
          default: {
            // ⚠️ Every limb attachment is OFFSET from its bone, and that is what
            // makes the hinge visible: art centred on its own pivot turns in
            // place, so a search over one angle would move nothing and a wrong
            // hinge would cost nothing either.
            buried: { buried: { image: 'buried.png', y: -4 } },
            hand: { hand: { image: 'hand.png', y: -6 } },
            arm: { arm: { image: 'arm.png', y: -15 } },
            wing_l: { wing_l: { image: 'wing.png', y: -13 } },
            wing_r: { wing_r: { image: 'wing.png', y: -13 } },
            trunk: { trunk: { image: 'trunk.png' } },
            head: { head: { image: 'head.png', y: 8 } },
          },
        },
      },
      null,
      2,
    )}\n`;

  // ⚠️ The candidate's setup is NOT the pose, and the two differ by a lot on
  // purpose: a fit that ignored the picture and reported the rig would pass a
  // fixture whose two setups were close. Every hinge below is a subtraction.
  const setupRot = { arm: 70, hand: -40, buried: 0, wing_l: -60, wing_r: 60 };
  const posedRot = { arm: 20, hand: 30, buried: 35, wing_l: -28, wing_r: 28 };
  const build = (name: string, rot: Record<string, number>): { outDir: string; posable: Posable } => {
    const rigPath = join(dir, `${name}.rig.json`);
    writeFileSync(rigPath, rigText(name, rot));
    const motionPath = join(dir, `${name}.motion.json`);
    writeFileSync(
      motionPath,
      `${JSON.stringify({ spec: 'rigc-motion/1', archetype: name, cut: name, easings: {}, animations: {} }, null, 2)}\n`,
    );
    const outDir = join(dir, name);
    const built = compile({ rigPath, motionPath, outDir, imagesDir: parts });
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'skeleton.json'), built.skeletonText);
    writeFileSync(join(outDir, 'skeleton.atlas'), built.atlasText);
    return { outDir, posable: loadPosable(join(outDir, 'skeleton.json'), join(outDir, 'skeleton.atlas'), outDir) };
  };
  const candidate = build('candidate', setupRot);
  const posed = build('posed', posedRot);

  // One viewport for both frames, fitted to the union of the two so neither is
  // clipped — a placement that fell off the canvas would be measuring the framing.
  const setupFrames = sampleSetupPose(candidate.posable.data);
  const posedFrames = sampleSetupPose(posed.posable.data);
  const bounds = unionBounds([setupFrames, posedFrames]);
  const scale = 1.15;
  const pad = 14;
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
  const project = projector(viewport);

  const render = (frames: Frame[], posable: Posable, file: string): { path: string; truth: Map<string, PosePlacementTruth> } => {
    const plate = renderFrame(frames[0], posable.pages, viewport, BACKGROUND);
    const path = join(dir, file);
    plate.writePng(path);
    const truth = new Map<string, PosePlacementTruth>();
    for (const piece of frames[0].pieces) {
      const page = posable.pages.get(piece.page);
      if (piece.kind !== 'region' || !page) continue;
      truth.set(piece.slot, poseTruthOf(piece, page, project));
    }
    return { path, truth };
  };
  const setup = render(setupFrames, candidate.posable, 'setup.png');
  const posedFrame = render(posedFrames, posed.posable, 'posed.png');

  // ⭐ A THIRD frame, for the inward step: the posed rig with the whole figure
  // turned on `trunk`. The bone the inward step has to determine is `trunk` — the
  // only one in this rig that branches — and at world rotation 0 a determination
  // that got its rotation's SIGN wrong lands on the truth anyway. Measured: with
  // `q` negated in the solve, the determination of an unturned trunk moved 0.00 px.
  // Turning it is what makes the control able to fail.
  //
  // 🚨 In its OWN viewport, deliberately. Adding it to the union above would move
  // every pixel of `setup.png` and `posed.png` and re-baseline all ten controls
  // that read them, which is a cost the inward step has no business imposing. The
  // figure is rotated rigidly, so every occlusion relationship the controls above
  // depend on is preserved inside this frame too.
  const tilted = build('tilted', { ...posedRot, trunk: 25 });
  const tiltedFrames = sampleSetupPose(tilted.posable.data);
  const tiltedBounds = unionBounds([tiltedFrames]);
  const tiltedW = tiltedBounds.maxX - tiltedBounds.minX + pad * 2;
  const tiltedH = tiltedBounds.maxY - tiltedBounds.minY + pad * 2;
  const tiltedViewport = viewportOfSize(
    tiltedBounds.minX - pad,
    tiltedBounds.minY - pad,
    tiltedW,
    tiltedH,
    scale,
    Math.round(tiltedW * scale),
    Math.round(tiltedH * scale),
  );
  const tiltedProject = projector(tiltedViewport);
  const tiltedPlate = renderFrame(tiltedFrames[0], tilted.posable.pages, tiltedViewport, BACKGROUND);
  const tiltedPath = join(dir, 'tilted.png');
  tiltedPlate.writePng(tiltedPath);
  const tiltedTruth = new Map<string, PosePlacementTruth>();
  for (const piece of tiltedFrames[0].pieces) {
    const page = tilted.posable.pages.get(piece.page);
    if (piece.kind !== 'region' || !page) continue;
    tiltedTruth.set(piece.slot, poseTruthOf(piece, page, tiltedProject));
  }

  const blank = new Plate(viewport.width, viewport.height);
  fill(blank, BACKGROUND);
  const blankPath = join(dir, 'blank.png');
  blank.writePng(blankPath);

  const truthHinge = new Map<string, number>();
  for (const bone of Object.keys(posedRot)) {
    truthHinge.set(bone, posedRot[bone as keyof typeof posedRot] - setupRot[bone as keyof typeof setupRot]);
  }
  truthHinge.set('head', 0);

  return {
    dir,
    parts,
    candidate: candidate.outDir,
    setupPath: setup.path,
    setupTruth: setup.truth,
    posedPath: posedFrame.path,
    posedTruth: posedFrame.truth,
    tiltedPath,
    tiltedTruth,
    blankPath,
    truthHinge,
    fileOfSlot: new Map([
      ['buried', 'buried.png'],
      ['hand', 'hand.png'],
      ['arm', 'arm.png'],
      ['wing_l', 'wing.png'],
      ['wing_r', 'wing.png'],
      ['trunk', 'trunk.png'],
      ['head', 'head.png'],
    ]),
  };
}
