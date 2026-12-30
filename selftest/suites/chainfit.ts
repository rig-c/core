import { harnessTemp } from '../support/harness-temp.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { type PosePlacementTruth, poseChecker, poseTruthOf } from '../support/pose-fixture-helpers.ts';
import { reportCase, probeDetail, firstFew } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import {
  ChainFitError,
  type ChainFitPlacement,
  type ChainFitReport,
  type ChainFitPart,
  estimateChainFit,
  DEFAULT_MIN_VISIBLE,
  CHAINFIT_SPEC,
  DEFAULT_MIN_LEVER_PX,
  chainFitLines,
  INWARD_MIN_DETERMINANTS,
  HINGE_STEP,
  hingeLadder,
  hingeLadderStep,
  searchHingeClause,
  DEFAULT_HINGE_MIN,
  DEFAULT_HINGE_MAX,
} from '../../src/chainfit.ts';
import { compile } from '../../src/compile.ts';
import { estimatePose } from '../../src/pose.ts';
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
} from '../../src/render.ts';
import type { SpineSkeletonJson, SpineRegionAttachment } from '../../src/types.ts';
import { Plate } from '../../tools/plate.ts';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * How close a recovered chain placement has to be to the truth.
 *
 * Tighter than `POSE_TOLERANCE` on purpose, and it can be: a chain fit is not
 * searching for the part, it is searching one angle about a pivot the rig already
 * fixes, so a correct hinge lands the whole placement rather than approximately
 * landing it. The hinge tolerance is stated separately because it is the quantity
 * an author keys.
 */
const CHAINFIT_TOLERANCE = { translate: 1.5, rotateDeg: 3, hingeDeg: 3 };

/** The chain-fit fixture: one rig at two setups, rendered into one viewport. */
interface ChainFitFixture {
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
function buildChainFitFixture(): ChainFitFixture {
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

/**
 * The relocation fixture: a rig that hides a part, and an unmasked look that
 * cannot improve on its own answer a second time (issue #361).
 */
interface ChainFitRelocationFixture {
  dir: string;
  parts: string;
  /** The candidate — `tuck` hanging straight down, which is not the pose. */
  candidate: string;
  /** The posed frame: `tuck` swung a quarter turn out, still mostly behind the slab. */
  posedPath: string;
  posedTruth: Map<string, PosePlacementTruth>;
  /** Truth hinge per bone, in Spine degrees: the posed rotation minus the candidate's. */
  truthHinge: Map<string, number>;
}

/**
 * A rig built for one branch: the relocation the fallback has to KEEP.
 *
 * ⭐ **Why this needs its own fixture, and why the one above cannot do it.**
 * `estimateChainFit` gives a bone whose frozen visible share is under the floor
 * one unmasked look, and keeps that relocation only if it left more of the part
 * scoreable. Both decisions are taken per pass, and the REJECTED side of the
 * second one is what [#287](https://github.com/rig-c/core/pull/287) repaired:
 * it used to reset the bone to hinge 0 rather than to the seed it started from,
 * which on pass 0 is the same thing and on every later pass throws away the
 * relocation the first pass found. Worse, it reset the BONE while restoring its
 * PARTS to the seed's placements, so a bone and its own parts disagreed about
 * where they were and everything below inherited the bone's version through
 * `placedBones`.
 *
 * Reaching that branch needs three things at once and the fixture above has none
 * of them together — `buried` sits so deep inside `trunk` that its visible share
 * is **0 at every hinge**, so its unmasked look can never improve on anything and
 * the relocation is never kept in the first place. #287's own note said as much:
 * none of the ten controls of the day reached the rejected branch after pass 0.
 *
 * The three conditions, and the geometry states each one:
 *
 *  1. **Under the floor at the rig's own prediction.** `tuck` hangs straight down
 *     from the middle of a 60x74 slab drawn in front of it, so at the candidate's
 *     setup its 12x34 plate is inside the slab's footprint but for the rows past
 *     its bottom edge. Measured by the control beside this one: **0.0 %**.
 *  2. **An unmasked look that IMPROVES on that.** In the frame `tuck` is swung a
 *     quarter turn out, where the slab's own width leaves about a fifth of the
 *     plate showing — measured **18.9 %**. So pass 0's relocation is kept and
 *     `tuck` ends pass 0 at a hinge no masked search was ever run for.
 *  3. **And cannot improve on it a second time, by construction rather than by
 *     luck.** `searchOver(bareTargets())` reads no mask and the same parent
 *     placement — `slab` is the anchor and nothing moves it — and its targets are
 *     sampled at the part's own scale, which cannot move because no bone here
 *     carries a `scale` timeline and `--stretch` is deliberately not given. So on
 *     pass 1 it returns the answer pass 0 already took, `after.visible >
 *     wasVisible` is false, and the fallback runs with a seed that is **not**
 *     hinge 0. That is the exact state the defect turned into a reset.
 *
 * 🎯 **The gap is the fixture's to choose**, which is the argument the ceiling
 * mutants in `fixtures/public.ts` make about their own numbers. 18.9 % sits under
 * `DEFAULT_MIN_VISIBLE` (0.25) with room to spare, so condition 3's re-entry is
 * not a coin toss on an antialiased edge — and the control needs no unusual flag
 * at all, which is what says this branch is reachable in ordinary use.
 *
 * `tip` is the descendant, and it is what the bone-versus-parts disagreement is
 * visible through. It hangs 34 units out along `tuck` and is drawn in front of
 * everything, so it is fitted normally — and a `tuck` at hinge 0 instead of a
 * quarter turn moves its pivot about 48 units before its own search begins. A
 * hinge cannot translate a pivot back.
 */
function buildChainFitRelocationFixture(): ChainFitRelocationFixture {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-chainfit-reloc-'));
  const parts = join(dir, 'parts');
  mkdirSync(parts, { recursive: true });

  // The occluder. Wide enough that a quarter-turned `tuck` still has most of
  // itself behind it, which is condition 2's other half.
  const slab = poseChecker(60, 74, [58, 66, 96, 255], [104, 118, 168, 255], 7);
  slab.rect(0, 0, 60, 5, [222, 64, 64, 255]);
  slab.rect(0, 69, 14, 5, [64, 222, 140, 255]);
  slab.writePng(join(parts, 'slab.png'));

  const tuck = poseChecker(12, 34, [206, 158, 54, 255], [148, 104, 26, 255], 5);
  tuck.rect(0, 0, 12, 4, [32, 32, 32, 255]);
  tuck.writePng(join(parts, 'tuck.png'));

  const tip = poseChecker(16, 16, [226, 108, 172, 255], [150, 44, 108, 255], 4);
  tip.rect(0, 0, 5, 5, [250, 244, 60, 255]);
  tip.rect(11, 11, 5, 5, [24, 24, 24, 255]);
  tip.writePng(join(parts, 'tip.png'));

  const rigText = (name: string, rot: Record<string, number>): string =>
    `${JSON.stringify(
      {
        spec: 'rigc-rig/1',
        name,
        skeleton: { width: 220, height: 220 },
        bones: [
          { name: 'root' },
          { name: 'slab', parent: 'root', x: 0, y: 0 },
          // The pivot is the slab's own centre, so the plate hanging off it at
          // rotation 0 is inside the slab and at a quarter turn is beside it.
          { name: 'tuck', parent: 'slab', x: 0, y: 0, rotation: rot.tuck },
          // 34 units out along `tuck`, which is the lever a wrong `tuck` swings.
          { name: 'tip', parent: 'tuck', x: 0, y: -34, rotation: rot.tip },
        ],
        // Back to front: `tuck` is behind the slab and `tip` is in front of it, so
        // the one part this fallback is about is the only occluded one.
        slots: [
          { name: 'tuck', bone: 'tuck', attachment: 'tuck' },
          { name: 'slab', bone: 'slab', attachment: 'slab' },
          { name: 'tip', bone: 'tip', attachment: 'tip' },
        ],
        skins: {
          default: {
            // Offset from the pivot, for the reason the fixture above states: art
            // centred on its own pivot turns in place, so a wrong hinge would cost
            // nothing and a search over one angle would move nothing.
            tuck: { tuck: { image: 'tuck.png', y: -20 } },
            slab: { slab: { image: 'slab.png' } },
            tip: { tip: { image: 'tip.png', y: -11 } },
          },
        },
      },
      null,
      2,
    )}\n`;

  const setupRot = { tuck: 0, tip: 0 };
  const posedRot = { tuck: -90, tip: 24 };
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

  // One viewport over the union of both setups, so the candidate's own prediction
  // lands on the canvas rather than off the edge of it.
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
  const plate = renderFrame(posedFrames[0], posed.posable.pages, viewport, BACKGROUND);
  const posedPath = join(dir, 'posed.png');
  plate.writePng(posedPath);
  const posedTruth = new Map<string, PosePlacementTruth>();
  for (const piece of posedFrames[0].pieces) {
    const page = posed.posable.pages.get(piece.page);
    if (piece.kind !== 'region' || !page) continue;
    posedTruth.set(piece.slot, poseTruthOf(piece, page, project));
  }

  const truthHinge = new Map<string, number>();
  for (const bone of Object.keys(posedRot)) {
    truthHinge.set(bone, posedRot[bone as keyof typeof posedRot] - setupRot[bone as keyof typeof setupRot]);
  }

  return { dir, parts, candidate: candidate.outDir, posedPath, posedTruth, truthHinge };
}

function chainFitDelta(
  got: ChainFitPlacement,
  want: PosePlacementTruth,
): { translate: number; rotateDeg: number } {
  let turn = (((got.rotationDeg - want.rotationDeg) % 360) + 360) % 360;
  if (turn > 180) turn -= 360;
  return { translate: Math.hypot(got.x - want.x, got.y - want.y), rotateDeg: Math.abs(turn) };
}

function chainFitSay(d: { translate: number; rotateDeg: number }): string {
  return `Δpos ${d.translate.toFixed(2)}px Δrot ${d.rotateDeg.toFixed(2)}°`;
}

function chainFitWithin(d: { translate: number; rotateDeg: number }): boolean {
  return d.translate <= CHAINFIT_TOLERANCE.translate && d.rotateDeg <= CHAINFIT_TOLERANCE.rotateDeg;
}

/**
 * The chain-fit suite, one control per behaviour the instrument claims.
 *
 * Where a control could pass for the wrong reason it carries its own deliberate
 * break beside it — the visibility floor is checked with the floor turned off, the
 * one-degree-of-freedom claim is checked by pinning the hinge window shut, and the
 * masking claim is checked against `pose` on the same frame, which is the same
 * objective with the occluders left in.
 */
function runChainFitSuite(): number {
  console.log('\n── reading a pose through the rig: chainfit (issue #284) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const fixture = buildChainFitFixture();
  // Use numeric tokens directly. JSON.stringify would turn either infinity into null.
  {
    const faults: string[] = [];
    const candidatePath = join(fixture.dir, 'overflow.json');
    const original = readFileSync(join(fixture.candidate, 'skeleton.json'), 'utf8');
    for (const [target, token, expected] of [
      ['bone', '1e999', 'bone "root".scaleX is Infinity; expected a finite number'],
      ['region', '-1e999', 'slot "wing_l" attachment "wing_l".x is -Infinity; expected a finite number'],
      ['region', 'null', 'slot "wing_l" attachment "wing_l".x is null; expected a finite number'],
    ] as const) {
      const skel = JSON.parse(original) as SpineSkeletonJson;
      if (target === 'bone') Object.assign(skel.bones[0], { scaleX: 'TOKEN' });
      else Object.assign(skel.skins[0].attachments.wing_l.wing_l, { x: 'TOKEN' });
      writeFileSync(candidatePath, JSON.stringify(skel).replace('"TOKEN"', token));
      try {
        estimateChainFit({ candidatePath, imagesDir: fixture.parts, framePath: fixture.setupPath });
        faults.push(`accepted ${target} ${token}`);
      } catch (err) {
        if (!(err instanceof ChainFitError) || err.message !== expected) faults.push(String(err));
      }
    }
    say(
      'CF22_INVALID_SETUP_FIELDS_CANNOT_TAKE_DEFAULTS',
      faults.length === 0,
      faults.length ? faults.join(', ') : 'bone scale overflow, region offset overflow to -Infinity and explicit null refused by field',
      'a supplied transform must be finite before a chain can use its setup pose',
    );
  }
  const partOf = (report: ChainFitReport, slot: string): ChainFitPart => {
    const hit = report.parts.find((p) => p.slot === slot);
    if (!hit) throw new Error(`internal: the chainfit report has no slot "${slot}"`);
    return hit;
  };
  const wantSetup = (slot: string): PosePlacementTruth => {
    const t = fixture.setupTruth.get(slot);
    if (!t) throw new Error(`internal: the fixture posed no slot "${slot}" at setup`);
    return t;
  };
  const wantPosed = (slot: string): PosePlacementTruth => {
    const t = fixture.posedTruth.get(slot);
    if (!t) throw new Error(`internal: the fixture posed no slot "${slot}"`);
    return t;
  };
  /**
   * The parts `pose` cannot answer on this frame, and therefore the ones the chain
   * has to buy: the arm straddles the trunk's edge, and the two wings are one
   * plate in two places, which `pose` is right to call ambiguous.
   */
  const BOUGHT = ['arm', 'wing_l', 'wing_r'];

  // --- the geometry, on its own ---------------------------------------------
  //
  // ⭐ The control the whole file rests on. One anchor is pinned to the trunk's
  // OWN truth and the hinge window is shut, so nothing is searched and nothing is
  // masked out of a search: what is left is the composition — bone offsets,
  // attachment offsets, the y flip and the units-per-pixel the anchor implies —
  // against the renderer's own posed quads. A sign error anywhere in it shows up
  // here as tens of pixels and nowhere else as anything at all.
  {
    const anchorPath = join(fixture.dir, 'anchor-setup.json');
    const base = estimatePose({
      imagesDir: fixture.parts,
      framePath: fixture.setupPath,
      parts: [join(fixture.parts, 'trunk.png')],
    });
    const truth = wantSetup('trunk');
    for (const part of base.parts) {
      if (part.part !== 'trunk.png' || part.placement === null) continue;
      part.placement = { ...part.placement, x: truth.x, y: truth.y, rotationDeg: truth.rotationDeg, scale: truth.scale, residual: 0, unexplained: 0 };
      part.refusal = null;
      part.ambiguous = false;
    }
    writeFileSync(anchorPath, `${JSON.stringify(base, null, 1)}\n`);

    const report = estimateChainFit({
      candidatePath: fixture.candidate,
      imagesDir: fixture.parts,
      framePath: fixture.setupPath,
      anchorPath,
      hinge: { minDeg: 0, maxDeg: 0 },
    });
    const rows = [...fixture.fileOfSlot.keys()].map((slot) => {
      const got = partOf(report, slot).placement;
      return { slot, delta: got === null ? null : chainFitDelta(got, wantSetup(slot)) };
    });
    const worst = rows.reduce((a, r) => Math.max(a, r.delta?.translate ?? Infinity), 0);
    const worstRot = rows.reduce((a, r) => Math.max(a, r.delta?.rotateDeg ?? Infinity), 0);
    say(
      'CF01_THE_CHAIN_COMPOSITION_REPRODUCES_THE_RENDERER',
      worst <= 0.02 && worstRot <= 0.02,
      `one anchor on trunk, hinge window shut: worst Δpos ${worst.toFixed(4)}px, worst Δrot ${worstRot.toFixed(4)}° over ` +
        `${rows.length} slots (${rows.map((r) => `${r.slot} ${r.delta ? chainFitSay(r.delta) : 'no placement'}`).join(' · ')})`,
      'every hinge below is measured through this composition, so a sign or a y-flip error here would be reported as a confident wrong pose everywhere else',
    );
  }

  // --- the instrument, on the posed frame -----------------------------------
  const posed = estimateChainFit({
    candidatePath: fixture.candidate,
    imagesDir: fixture.parts,
    framePath: fixture.posedPath,
  });
  const poseOnly = estimatePose({ imagesDir: fixture.parts, framePath: fixture.posedPath });

  {
    const readRow = (report: ChainFitReport, slot: string): {
      slot: string;
      role: string;
      depth: number;
      refusal: string | null;
      eligible: boolean | null;
      delta: { translate: number; rotateDeg: number } | null;
      hingeErr: number;
      visible: number;
      residual: number;
    } => {
      const part = partOf(report, slot);
      const hinge = part.placement?.hingeDeg ?? null;
      const truth = fixture.truthHinge.get(part.bone.name) ?? 0;
      return {
        slot,
        role: part.role,
        depth: part.bone.depth,
        refusal: part.refusal?.reason ?? null,
        eligible: part.anchorVerdict?.eligible ?? null,
        delta: part.placement === null ? null : chainFitDelta(part.placement, wantPosed(slot)),
        hingeErr: hinge === null ? Infinity : Math.abs(((hinge - truth + 540) % 360) - 180),
        visible: part.placement?.visibleShare ?? 0,
        residual: part.placement?.residual ?? 1,
      };
    };
    const good = (r: ReturnType<typeof readRow>): boolean =>
      r.role === 'chain' && r.refusal === null && r.delta !== null && chainFitWithin(r.delta) && r.hingeErr <= CHAINFIT_TOLERANCE.hingeDeg;
    const rows = BOUGHT.map((slot) => readRow(posed, slot));
    // Every one of these has to be a part the anchor pass declined, or the control
    // is measuring `pose` and reporting it as a chain fit.
    const declined = rows.every((r) => r.eligible === false);

    // ⭐ And one run anchored on the trunk ALONE, so nothing distal can anchor and
    // `hand` has to arrive two links out — the depth the walk exists for.
    const anchorPath = join(fixture.dir, 'anchor-posed.json');
    writeFileSync(
      anchorPath,
      `${JSON.stringify(
        estimatePose({ imagesDir: fixture.parts, framePath: fixture.posedPath, parts: [join(fixture.parts, 'trunk.png')] }),
        null,
        1,
      )}\n`,
    );
    const trunkOnly = estimateChainFit({
      candidatePath: fixture.candidate,
      imagesDir: fixture.parts,
      framePath: fixture.posedPath,
      anchorPath,
    });
    const deep = readRow(trunkOnly, 'hand');
    say(
      'CF02_A_PARTIALLY_OCCLUDED_CHILD_IS_RECOVERED_FROM_ITS_PARENT',
      rows.every(good) && declined && good(deep) && deep.depth === 2,
      rows
        .map(
          (r) =>
            `${r.slot} depth ${r.depth} ${r.delta ? chainFitSay(r.delta) : 'no placement'} Δhinge ` +
            `${r.hingeErr.toFixed(2)}° visible ${(r.visible * 100).toFixed(0)}% residual ${r.residual.toFixed(4)} ` +
            `(pose eligible=${String(r.eligible)})${r.refusal ? ` REFUSED ${r.refusal}` : ''}`,
        )
        .join('  ·  ') +
        `  ·  anchored on the trunk alone: hand depth ${deep.depth} ${deep.delta ? chainFitSay(deep.delta) : 'no placement'} ` +
        `Δhinge ${deep.hingeErr.toFixed(2)}° visible ${(deep.visible * 100).toFixed(0)}%`,
      'this is the whole claim — the parts pose refuses become readable by hanging them off a parent it does not refuse, however many links out they are',
    );
  }

  // --- the mask, measured against the instrument that does not have one ------
  //
  // 🚨 `pose` IS the negative control here, and a shipped one rather than a
  // switch added for the test: same objective, same frame, same art, occluders
  // left in the denominator. If masking bought nothing, the two would agree.
  {
    const rows = BOUGHT.map((slot) => {
      const mine = partOf(posed, slot).placement;
      const file = fixture.fileOfSlot.get(slot) ?? '';
      const theirs = poseOnly.parts.find((p) => p.part === file);
      return {
        slot,
        mine: mine?.residual ?? 1,
        visible: mine?.visibleShare ?? 0,
        theirs: theirs?.placement?.residual ?? 1,
        theirsUnexplained: theirs?.placement?.unexplained ?? 1,
        theirsRefused: theirs?.refusal !== null && theirs?.refusal !== undefined,
        theirsAmbiguous: theirs?.ambiguous ?? false,
      };
    });
    // The claim is directional and per part: with the occluder taken out of the
    // denominator every one of these reads better than it does with it left in.
    const better = rows.every((r) => r.mine < r.theirs);
    const partial = rows.every((r) => r.visible < 1);
    say(
      'CF03_THE_MASK_IS_LOAD_BEARING_AND_POSE_IS_THE_CONTROL',
      better && partial,
      rows
        .map(
          (r) =>
            `${r.slot} chainfit ${r.mine.toFixed(4)} on ${(r.visible * 100).toFixed(0)}% visible vs pose ` +
            `${r.theirs.toFixed(4)} (unexplained ${(r.theirsUnexplained * 100).toFixed(0)}%` +
            `${r.theirsRefused ? ', refused' : ''}${r.theirsAmbiguous ? ', ambiguous' : ''})`,
        )
        .join('  ·  '),
      'a residual that did not improve when the occluders left the denominator would mean the mask is not being applied',
    );
  }

  // --- the heavy-occlusion control ------------------------------------------
  //
  // ⚠️ Two outcomes are correct and the third is not. `buried` sits inside the
  // trunk's own footprint, so either the sliver that shows is enough to rank the
  // truth first, or it is not and the instrument says so by name and by number.
  // Reporting a confident wrong hinge is the failure this control exists for.
  {
    const part = partOf(posed, 'buried');
    const placement = part.placement;
    const delta = placement === null ? null : chainFitDelta(placement, wantPosed('buried'));
    const share = placement?.visibleShare ?? 0;
    const recovered = delta !== null && chainFitWithin(delta);
    const refusedByName =
      part.refusal?.reason === 'occluded' &&
      part.refusal.detail.includes(String(posed.search.minVisible)) &&
      part.refusal.detail.includes(`${(share * 100).toFixed(1)}%`) &&
      placement !== null;
    say(
      'CF04_A_HEAVY_OCCLUDER_RANKS_THE_TRUTH_FIRST_OR_REFUSES_BY_NAME',
      recovered || refusedByName,
      `buried is ${(share * 100).toFixed(1)}% visible (${placement?.scoredPixels ?? 0} px scored): ` +
        `${delta ? chainFitSay(delta) : 'no placement'}, refusal ${part.refusal?.reason ?? 'none'}; ` +
        `recovered=${recovered} refused-by-name=${refusedByName}. ${part.refusal?.detail ?? ''}`,
      'a sliver of a part is not a measurement of that part, and the one answer that must never come back is a confident wrong one',
    );
  }

  // --- one degree of freedom, proved by pinning it --------------------------
  //
  // 🚨 The deliberate break for the DOF claim. A four-degree-of-freedom search
  // cannot be pinned by one flag: if `--hinge 12,12` still moves a part's centre
  // or its scale, then something other than the hinge is being searched.
  {
    const pinned = estimateChainFit({
      candidatePath: fixture.candidate,
      imagesDir: fixture.parts,
      framePath: fixture.posedPath,
      hinge: { minDeg: 12, maxDeg: 12 },
    });
    const chain = pinned.parts.filter((p) => p.role === 'chain' && p.placement !== null);
    const allPinned = chain.every((p) => Math.abs((p.placement?.hingeDeg ?? 0) - 12) <= 1e-6 || p.placement?.hingeDeg === 0);
    const searched = chain.filter((p) => Math.abs((p.placement?.hingeDeg ?? 0) - 12) <= 1e-6);
    const anchorScale = partOf(pinned, 'trunk').placement?.scale ?? 0;
    const sameScale = chain.every((p) => Math.abs((p.placement?.scale ?? 0) / anchorScale - 1) <= 1e-6);
    const stated =
      pinned.search.hinge.minDeg === 12 &&
      pinned.search.hinge.maxDeg === 12 &&
      chain.every((p) => p.bone.window.hingeMinDeg === 12 && p.bone.window.hingeMaxDeg === 12);
    // ⚠️ The parenthetical this replaced said "(the rest were below the
    // visibility floor and kept the rig's own 0°)" unconditionally, and on the
    // green run there IS no rest: the line read "4 of 4 … (the rest were …)",
    // describing an empty set as though it were a population. Planted at
    // `--hinge 11,13` the same sentence read "0 of 4 … (the rest were below the
    // visibility floor …)" over four parts that all carried a placement and so
    // were above that floor by construction — false in both directions, on
    // green and on red (issue #519). The complement is a subtraction the case
    // already had, so it is stated rather than asserted.
    const unsearched = chain.filter((p) => !searched.includes(p));
    const cf05Probes = [
      ...(allPinned
        ? []
        : [
            `${unsearched.filter((p) => p.placement?.hingeDeg !== 0).length} chain part(s) report a hinge that is ` +
              `neither the pinned 12° nor the rig's own 0° — ${unsearched
                .filter((p) => p.placement?.hingeDeg !== 0)
                .map((p) => `${p.bone.name} ${(p.placement?.hingeDeg ?? 0).toFixed(4)}°`)
                .join(', ')} — so something other than the hinge was searched`,
          ]),
      ...(searched.length > 0 ? [] : ['not one chain part reported the pinned hinge, so the pin was never exercised']),
      ...(sameScale ? [] : [`a chain part's scale left the anchor's ${anchorScale.toFixed(5)}, which one degree of freedom cannot move`]),
      ...(stated ? [] : ['the window the search ran under is not the window the report restates per part']),
    ];
    const cf05Held = cf05Probes.length === 0;
    say(
      'CF05_ONLY_THE_HINGE_IS_SEARCHED_AND_THE_WINDOW_IS_A_PROMISE',
      cf05Held,
      probeDetail(
        cf05Held,
        cf05Probes,
        `--hinge 12,12: ${searched.length} of ${chain.length} chain part(s) report hinge 12° exactly and ` +
          `${unsearched.length} kept the rig's own 0°, every scale equal to the anchor's ${anchorScale.toFixed(5)} ` +
          `= ${sameScale}, window restated per part = ${stated}`,
      ),
      'the DOF reduction is the reason this instrument is affordable at all; a polish free to leave the window would report an answer nobody searched',
    );
  }

  // --- duplication, which the structure resolves ----------------------------
  {
    const wingFile = 'wing.png';
    const theirs = poseOnly.parts.find((p) => p.part === wingFile);
    const left = partOf(posed, 'wing_l');
    const right = partOf(posed, 'wing_r');
    const leftDelta = left.placement === null ? null : chainFitDelta(left.placement, wantPosed('wing_l'));
    const rightDelta = right.placement === null ? null : chainFitDelta(right.placement, wantPosed('wing_r'));
    const ok =
      (theirs?.ambiguous ?? false) &&
      !left.ambiguous &&
      !right.ambiguous &&
      leftDelta !== null &&
      rightDelta !== null &&
      chainFitWithin(leftDelta) &&
      chainFitWithin(rightDelta);
    say(
      'CF06_TWO_IDENTICAL_LIMBS_STOP_BEING_AMBIGUOUS_ONCE_THEY_HAVE_PIVOTS',
      ok,
      `pose on ${wingFile}: ambiguous=${theirs?.ambiguous ?? false} with ${theirs?.alternates.length ?? 0} alternate(s); ` +
        `chainfit wing_l ${leftDelta ? chainFitSay(leftDelta) : 'none'} ambiguous=${left.ambiguous}, ` +
        `wing_r ${rightDelta ? chainFitSay(rightDelta) : 'none'} ambiguous=${right.ambiguous}`,
      'one plate in two places is the ambiguity pose is right to report, and the thing a rig removes: two pivots, two arcs, one answer each',
    );
  }

  // --- the visibility floor, with the floor turned off ----------------------
  //
  // The break for CF04's refusal: with `--min-visible 0` the same sliver is
  // searched and answered, so the floor is what stops a number from being printed
  // rather than a coincidence of this fixture.
  {
    const open = estimateChainFit({
      candidatePath: fixture.candidate,
      imagesDir: fixture.parts,
      framePath: fixture.posedPath,
      minVisible: 0,
    });
    const closed = partOf(posed, 'buried');
    const opened = partOf(open, 'buried');
    const floorHeld = closed.refusal?.reason === 'occluded' || (closed.placement !== null && closed.placement.visibleShare >= posed.search.minVisible);
    const floorLifted = opened.refusal?.reason !== 'occluded';
    const stated = open.search.minVisible === 0 && posed.search.minVisible === DEFAULT_MIN_VISIBLE;
    say(
      'CF07_THE_VISIBILITY_FLOOR_IS_WHAT_REFUSES_AND_IT_IS_A_REPORTED_FIELD',
      floorHeld && floorLifted && stated,
      // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). Of the three
      // bound terms the sentence already carries the readings behind two, and
      // exactly one value went unread: `open.search.minVisible`, which reached
      // the line as the TYPED `0` of the flag that was asked for rather than
      // the floor the report says it searched at. Planted with `??` written as
      // `||` — the falsy-zero bug that swallows `--min-visible 0` — it printed
      // `--min-visible 0: refusal occluded` on a run that had searched at the
      // default. One missing value with correct siblings is a line, not a list.
      `default floor ${posed.search.minVisible} (shipped default ${DEFAULT_MIN_VISIBLE}): buried refusal ` +
        `${closed.refusal?.reason ?? 'none'} at ` +
        `${((closed.placement?.visibleShare ?? 0) * 100).toFixed(1)}% visible; asked for --min-visible 0 and the ` +
        `report states ${open.search.minVisible}: refusal ${opened.refusal?.reason ?? 'none'}`,
      'a floor nobody has seen lift is not a floor, and a caller who wants the sliver has to be able to ask for it',
    );
  }

  // --- no anchor, no answer -------------------------------------------------
  {
    const blank = estimateChainFit({
      candidatePath: fixture.candidate,
      imagesDir: fixture.parts,
      framePath: fixture.blankPath,
    });
    const every = blank.parts.every(
      (p) => p.refusal?.reason === 'no-anchor' && p.placement === null && p.role === 'unplaced' && p.refusal.detail.includes(p.bone.name),
    );
    const anchored = blank.anchor.anchored.length === 0;
    say(
      'CF08_WITH_NOTHING_TO_ANCHOR_ON_EVERY_PART_IS_REFUSED_BY_NAME',
      every && anchored,
      `a frame with nothing in it: ${blank.parts.length} part(s), all no-anchor = ${every}, anchors found ` +
        `${blank.anchor.anchored.length}; first detail ${JSON.stringify(blank.parts[0]?.refusal?.detail ?? '')}`,
      'a chain fit is only as good as its trunk, so "I had nothing to hang this on" has to be a named refusal and not a placement',
    );
  }

  // --- geometry this instrument does not model ------------------------------
  //
  // Forged rather than authored: rigc will not emit a sheared bone or a
  // non-uniform region, and those are exactly the shapes a foreign editor export
  // arrives with. Each has to be refused by name and by object.
  {
    const forgedDir = join(fixture.dir, 'forged');
    mkdirSync(forgedDir, { recursive: true });
    copyFileSync(join(fixture.candidate, 'skeleton.atlas'), join(forgedDir, 'skeleton.atlas'));
    const skel = JSON.parse(readFileSync(join(fixture.candidate, 'skeleton.json'), 'utf8')) as SpineSkeletonJson;
    for (const bone of skel.bones) if (bone.name === 'wing_r') bone.shearX = 12;
    const attachments = skel.skins[0].attachments;
    attachments.hand = { hand: { type: 'mesh', uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], vertices: [0, 0, 1, 0, 1, 1], hull: 3, width: 12, height: 12 } };
    const wingL = attachments.wing_l.wing_l as SpineRegionAttachment;
    wingL.path = 'not-a-file-in-the-parts-directory';
    writeFileSync(join(forgedDir, 'skeleton.json'), `${JSON.stringify(skel, null, 1)}\n`);

    const forged = estimateChainFit({
      candidatePath: forgedDir,
      imagesDir: fixture.parts,
      framePath: fixture.posedPath,
    });
    const sheared = forged.parts.find((p) => p.slot === 'wing_r');
    const missing = forged.parts.find((p) => p.slot === 'wing_l');
    const mesh = forged.caveats.some((c) => c.includes('"hand"') && c.includes('mesh'));
    const ok =
      sheared?.refusal?.reason === 'unsupported-geometry' &&
      sheared.refusal.detail.includes('shear') &&
      sheared.refusal.detail.includes('wing_r') &&
      sheared.placement === null &&
      missing?.refusal?.reason === 'no-part-image' &&
      missing.refusal.detail.includes('not-a-file-in-the-parts-directory') &&
      mesh;
    say(
      'CF09_GEOMETRY_THIS_CANNOT_COMPOSE_IS_REFUSED_BY_NAME_AND_BY_OBJECT',
      ok,
      `sheared bone: ${sheared?.refusal?.reason ?? 'none'} ${JSON.stringify(sheared?.refusal?.detail ?? '')}; ` +
        `missing image: ${missing?.refusal?.reason ?? 'none'}; mesh attachment named in caveats = ${mesh}`,
      'shear and a non-uniform scale are not similarities, so composing through them would put a plausible number on geometry this file does not model',
    );
  }

  // --- the command ----------------------------------------------------------
  {
    const out = join(fixture.dir, 'chainfit.json');
    const run = runCli([
      'chainfit',
      '--candidate',
      fixture.candidate,
      '--images',
      fixture.parts,
      '--frame',
      fixture.posedPath,
      '--out',
      out,
    ]);
    let written: { spec?: string; parts?: unknown[] } | null = null;
    if (existsSync(out)) written = JSON.parse(readFileSync(out, 'utf8')) as { spec?: string; parts?: unknown[] };
    const help = runCli(['chainfit', '--help']);
    const missing = runCli(['chainfit', '--candidate', join(fixture.dir, 'nope'), '--images', fixture.parts, '--frame', fixture.posedPath]);
    const clash = runCli([
      'chainfit',
      '--candidate',
      fixture.candidate,
      '--images',
      fixture.parts,
      '--frame',
      fixture.posedPath,
      '--anchor',
      join(fixture.dir, 'anchor-setup.json'),
      '--scale',
      '1,1',
    ]);
    const ok =
      run.status === 0 &&
      written?.spec === CHAINFIT_SPEC &&
      (written.parts?.length ?? 0) === 7 &&
      run.stdout.includes('ANCHOR') &&
      run.stdout.includes('CHAIN ') &&
      help.status === 0 &&
      help.stdout.includes('--hinge') &&
      help.stdout.includes('--min-visible') &&
      help.stdout.includes('--anchor') &&
      missing.status === 2 &&
      missing.stderr.includes('nothing at') &&
      clash.status === 2 &&
      clash.stderr.includes('--scale and --rotation size the internal anchor pass');
    say(
      'CF10_THE_COMMAND_WRITES_ITS_REPORT_AND_REFUSES_A_CONTRADICTION',
      ok,
      `chainfit exit=${String(run.status)} spec=${written?.spec ?? 'none'} parts=${written?.parts?.length ?? 0}; ` +
        `--help exit=${String(help.status)}; missing candidate exit=${String(missing.status)}; ` +
        `--anchor with --scale exit=${String(clash.status)} ${JSON.stringify(clash.stderr.split('\n')[0])}`,
      'the JSON is the whole product, and a flag pair that cannot both mean anything has to say so instead of quietly ignoring one of them',
    );
  }

  // =========================================================================
  // the inward step (issue #326) — two anchors bracket the bone between them
  // =========================================================================
  //
  // ⭐ The fixture needs nothing new, and that is the point: `trunk` hangs off
  // `root`, which carries no art and can therefore never anchor, so `trunk` is
  // unreachable to the outward walk exactly as `torso` is in the 2026-09-03
  // spineboy candidate. What changes per control is only WHICH slots the anchor
  // report trusts — and every trusted placement is the renderer's own truth, so
  // the bone the inward step has to determine has a known answer by construction
  // rather than a measured one.
  //
  // 🚨 `trunk` is also drawn AFTER the arm, the hand, the wings and `buried`, so
  // its own visible share is high and the determination can be checked against the
  // picture. That is not true of the corpus case it was built for — spineboy's
  // `neck` is behind everything — and the acceptance study says so rather than
  // hiding it here.

  /**
   * A `pose` report that trusts exactly the named slots, at exactly the renderer's
   * own truth for them, with an optional deliberate displacement per slot.
   *
   * Everything else in it is made ineligible rather than removed, so the run still
   * carries an `anchorVerdict` for those parts and the report is the same shape a
   * real `pose` pass produces.
   */
  const wantTilted = (slot: string): PosePlacementTruth => {
    const t = fixture.tiltedTruth.get(slot);
    if (!t) throw new Error(`internal: the fixture posed no slot "${slot}" tilted`);
    return t;
  };
  const forgeAnchor = (
    file: string,
    trust: Map<string, { dx: number; dy: number }>,
    over: string[],
  ): string => {
    const path = join(fixture.dir, file);
    const base = estimatePose({
      imagesDir: fixture.parts,
      framePath: fixture.tiltedPath,
      parts: over.map((slot) => join(fixture.parts, fixture.fileOfSlot.get(slot) ?? '')),
    });
    const byFile = new Map<string, { slot: string; shift: { dx: number; dy: number } }>();
    for (const [slot, shift] of trust) byFile.set(fixture.fileOfSlot.get(slot) ?? '', { slot, shift });
    for (const part of base.parts) {
      if (part.placement === null) continue;
      const hit = byFile.get(part.part);
      if (hit === undefined) {
        // Ineligible by both halves of the criterion, so no wording change in
        // `anchorEntries` can accidentally admit it.
        part.placement = { ...part.placement, residual: 0.9, unexplained: 0.9 };
        part.ambiguous = true;
        continue;
      }
      const truth = wantTilted(hit.slot);
      part.placement = {
        ...part.placement,
        x: truth.x + hit.shift.dx,
        y: truth.y + hit.shift.dy,
        rotationDeg: truth.rotationDeg,
        scale: truth.scale,
        residual: 0,
        unexplained: 0,
      };
      part.refusal = null;
      part.ambiguous = false;
    }
    writeFileSync(path, `${JSON.stringify(base, null, 1)}\n`);
    return path;
  };
  const NO_SHIFT = { dx: 0, dy: 0 };
  /** The four parts every forged report carries: the trunk plus its three usable children. */
  const BRACKET_SLOTS = ['trunk', 'head', 'arm', 'buried'];

  // --- the determination, against the renderer's own truth -------------------
  //
  // ⭐ The CF01 of this half. `head` and `arm` are pinned to the renderer's posed
  // quads and `trunk` is withheld, so nothing above `trunk` is placed and nothing
  // searches it: what is left is the determination — two anchored pivots, the
  // rig's own offsets, the y flip — against the renderer's own answer for a bone
  // it was never given. A sign error in the solve shows up here as tens of pixels
  // and nowhere else at all.
  //
  // And the second half of the claim: once the trunk exists, the OUTWARD walk
  // resumes from it, so the parts that were `no-anchor` a moment ago are fitted.
  {
    const two = estimateChainFit({
      candidatePath: fixture.candidate,
      imagesDir: fixture.parts,
      framePath: fixture.tiltedPath,
      anchorPath: forgeAnchor('anchor-bracket-2.json', new Map([['head', NO_SHIFT], ['arm', NO_SHIFT]]), BRACKET_SLOTS),
    });
    const trunk = partOf(two, 'trunk');
    const delta = trunk.placement === null ? null : chainFitDelta(trunk.placement, wantTilted('trunk'));
    const inward = trunk.bone.inward;
    // The parts that had no reachable trunk a moment ago. ⚠️ `hand` is in the list
    // and its trunk is NOT the determined bone: `arm` is anchored here, so `hand`
    // hangs off `arm` and its `anchoredToRole` is "anchor". Only the wings, which
    // are children of `trunk` itself, rest on the determination — and the field
    // has to say which is which or it is not worth having.
    const below = ['hand', 'wing_l', 'wing_r'].map((slot) => {
      const part = partOf(two, slot);
      const d = part.placement === null ? null : chainFitDelta(part.placement, wantTilted(slot));
      return {
        slot,
        role: part.role,
        refusal: part.refusal?.reason ?? null,
        delta: d,
        trunk: part.bone.anchoredTo,
        trunkRole: part.bone.anchoredToRole,
      };
    });
    const onDetermination = below.filter((b) => b.slot !== 'hand');
    const ok =
      trunk.role === 'inward' &&
      delta !== null &&
      delta.translate <= 0.05 &&
      delta.rotateDeg <= 0.05 &&
      inward !== null &&
      inward.form === 'descendants' &&
      inward.determinants.length === 2 &&
      inward.determinants.every((d) => d.carried.length === 0) &&
      inward.redundancy === 0 &&
      inward.disagreementPx === null &&
      inward.leverPx > DEFAULT_MIN_LEVER_PX &&
      two.inward.determined.includes('trunk') &&
      // the outward walk resumed: all three read
      below.every((b) => b.role === 'chain' && b.refusal === null && b.delta !== null && chainFitWithin(b.delta)) &&
      // and each says truthfully which trunk it rests on
      onDetermination.every((b) => b.trunk === 'trunk' && b.trunkRole === 'inward') &&
      below.every((b) => b.slot !== 'hand' || (b.trunk === 'arm' && b.trunkRole === 'anchor')) &&
      // and the console names it
      chainFitLines(two).some((l) => l.includes('INWARD') && l.includes('trunk'));
    say(
      'CF11_TWO_ANCHORED_CHILDREN_DETERMINE_THE_BONE_BETWEEN_THEM',
      ok,
      `trunk (no placed ancestor, withheld from the anchor pass) came back role=${trunk.role} ` +
        `${delta ? chainFitSay(delta) : 'no placement'} from ` +
        `${inward?.determinants.map((d) => `${d.bone}@${d.leverPx}px`).join(' + ') ?? 'nothing'}, lever ` +
        `${inward?.leverPx ?? 0} px, redundancy ${inward?.redundancy ?? -1}, disagreement ` +
        `${inward?.disagreementPx === null ? 'null (nothing left over)' : String(inward?.disagreementPx)}; the ` +
        `walk then resumed through it — ${below
          .map(
            (b) =>
              `${b.slot} ${b.role}${b.refusal ? `/${b.refusal}` : ''} ${b.delta ? chainFitSay(b.delta) : 'none'} ` +
              `on ${b.trunk ?? '?'} (${String(b.trunkRole)})`,
          )
          .join(' · ')}`,
      "a determination is arithmetic on the rig's own offsets, so it is either exact or it has a sign error — and everything the walk then reaches through that bone inherits whichever it is",
    );
  }

  // --- over-determination, with a known inconsistency ------------------------
  //
  // 🚨 Two-sided, and it has to be: `disagreementPx` on three honest determinants
  // is the number that says "the rig and the picture agree", and the same field on
  // three where one is 4 px out has to be the number that says they do not. A
  // field that reads zero either way is not a diagnostic, and a field that reads
  // large either way is noise.
  {
    const shift = { dx: 4, dy: 0 };
    const clean = estimateChainFit({
      candidatePath: fixture.candidate,
      imagesDir: fixture.parts,
      framePath: fixture.tiltedPath,
      anchorPath: forgeAnchor(
        'anchor-bracket-3.json',
        new Map([['head', NO_SHIFT], ['arm', NO_SHIFT], ['buried', NO_SHIFT]]),
        BRACKET_SLOTS,
      ),
    });
    const broken = estimateChainFit({
      candidatePath: fixture.candidate,
      imagesDir: fixture.parts,
      framePath: fixture.tiltedPath,
      anchorPath: forgeAnchor(
        'anchor-bracket-3-broken.json',
        new Map([['head', NO_SHIFT], ['arm', NO_SHIFT], ['buried', shift]]),
        BRACKET_SLOTS,
      ),
    });
    const cleanIn = partOf(clean, 'trunk').bone.inward;
    const brokeIn = partOf(broken, 'trunk').bone.inward;
    const worst = brokeIn === null ? null : brokeIn.determinants.reduce((a, d) => (d.offsetPx > a.offsetPx ? d : a));
    const moved = brokeIn?.determinants.find((d) => d.bone === 'buried');
    const cleanDelta = partOf(clean, 'trunk').placement === null
      ? null
      : chainFitDelta(partOf(clean, 'trunk').placement as ChainFitPlacement, wantTilted('trunk'));
    const brokeDelta = partOf(broken, 'trunk').placement === null
      ? null
      : chainFitDelta(partOf(broken, 'trunk').placement as ChainFitPlacement, wantTilted('trunk'));
    const ok =
      cleanIn !== null &&
      brokeIn !== null &&
      cleanIn.determinants.length === 3 &&
      brokeIn.determinants.length === 3 &&
      cleanIn.redundancy === 2 &&
      brokeIn.redundancy === 2 &&
      cleanIn.disagreementPx !== null &&
      brokeIn.disagreementPx !== null &&
      // three honest anchors agree with the rig to well under a pixel, and the
      // extra evidence does not spoil the answer either
      cleanIn.disagreementPx <= 0.05 &&
      cleanDelta !== null &&
      chainFitWithin(cleanDelta) &&
      // ⚠️ The claim that matters: a 4 px displacement on one determinant DOES
      // move the placement off the truth, and the diagnostic is not blind to it.
      // A silently-absorbed error with a clean-looking residual is the one
      // outcome this control exists to forbid.
      brokeDelta !== null &&
      brokeDelta.translate > 1 &&
      brokeIn.disagreementPx >= 1 &&
      (moved?.offsetPx ?? 0) >= 1;
    say(
      'CF12_AN_OVER_DETERMINED_BRACKET_REPORTS_ITS_OWN_DISAGREEMENT',
      ok,
      `three anchored children, redundancy ${cleanIn?.redundancy ?? -1}: honest ` +
        `disagreement ${cleanIn?.disagreementPx ?? 'null'} px ` +
        `(${cleanIn?.determinants.map((d) => `${d.bone} ${d.offsetPx}`).join(', ') ?? ''}) at ` +
        `${cleanDelta ? chainFitSay(cleanDelta) : 'none'} of truth · with buried displaced ${shift.dx} px: ` +
        `${brokeIn?.disagreementPx ?? 'null'} px ` +
        `(${brokeIn?.determinants.map((d) => `${d.bone} ${d.offsetPx}`).join(', ') ?? ''}) at ` +
        `${brokeDelta ? chainFitSay(brokeDelta) : 'none'} of truth. ⚠️ the worst offset is on ` +
        `"${worst?.bone ?? 'none'}" and NOT on the determinant that was moved: least squares cannot attribute ` +
        'between two determinants that sit close together (arm and buried are 5 bone units apart, head is 24 ' +
        'away), so this field says the determination disagrees and not which anchor is wrong',
      'over-determination is the only thing that can check a determination against itself, so an error big enough to move the answer has to show up in the residual instead of being absorbed by it',
    );
  }

  // --- one anchor below is not a bracket ------------------------------------
  //
  // The break for CF11's premise, and the place the two refusals stand side by
  // side in one report: `trunk` has something trusted below it and cannot use it
  // (`no-bracket`); `arm` and `buried` have nothing anywhere (`no-anchor`). The
  // distinction is what a caller acts on — one more anchor, or a different rig.
  {
    const one = estimateChainFit({
      candidatePath: fixture.candidate,
      imagesDir: fixture.parts,
      framePath: fixture.tiltedPath,
      anchorPath: forgeAnchor('anchor-bracket-1.json', new Map([['head', NO_SHIFT]]), BRACKET_SLOTS),
    });
    const trunk = partOf(one, 'trunk');
    const arm = partOf(one, 'arm');
    const ok =
      trunk.role === 'unplaced' &&
      trunk.placement === null &&
      trunk.refusal?.reason === 'no-bracket' &&
      trunk.refusal.detail.includes('trunk') &&
      trunk.refusal.detail.includes('"head"') &&
      trunk.refusal.detail.includes(String(INWARD_MIN_DETERMINANTS)) &&
      trunk.bone.inward === null &&
      // nothing trusted anywhere below the arm, which is a different sentence
      arm.role === 'unplaced' &&
      arm.refusal?.reason === 'no-anchor' &&
      one.inward.determined.length === 0;
    say(
      'CF13_ONE_ANCHOR_BELOW_A_BONE_IS_NOT_A_BRACKET',
      ok,
      `head alone trusted: trunk role=${trunk.role} refusal=${trunk.refusal?.reason ?? 'none'} ` +
        `${JSON.stringify(trunk.refusal?.detail ?? '')}; arm role=${arm.role} ` +
        `refusal=${arm.refusal?.reason ?? 'none'}; determined ${JSON.stringify(one.inward.determined)}`,
      'four numbers need four equations, so one anchored descendant has to refuse — and it has to refuse differently from a limb with nothing on it at all, because the repair is different',
    );
  }

  // --- a bone in the middle of the path, and what makes it uncrossable -------
  //
  // 🚨 Two-sided again. An art-less bone between the two is composable, and the
  // determination has to say it went through it (`carried`), because its setup
  // rotation was assumed. The same bone with its SCALE left free is not
  // composable — the distance across it is unknown — and then the determinant has
  // to be rejected by name rather than composed through at 1.0.
  //
  // Forged rather than authored: the `mid` bone carries no art and rigc has no
  // reason to emit one. Its offsets split `head`'s own (0, 36) into two halves, so
  // the composed geometry — and therefore the truth — is unchanged.
  {
    const midDir = join(fixture.dir, 'mid');
    mkdirSync(midDir, { recursive: true });
    copyFileSync(join(fixture.candidate, 'skeleton.atlas'), join(midDir, 'skeleton.atlas'));
    const skel = JSON.parse(readFileSync(join(fixture.candidate, 'skeleton.json'), 'utf8')) as SpineSkeletonJson;
    const trunkAt = skel.bones.findIndex((b) => b.name === 'trunk');
    skel.bones.splice(trunkAt + 1, 0, { name: 'mid', parent: 'trunk', x: 0, y: 18 });
    for (const bone of skel.bones) {
      if (bone.name !== 'head') continue;
      bone.parent = 'mid';
      bone.x = 0;
      bone.y = 18;
    }
    writeFileSync(join(midDir, 'skeleton.json'), `${JSON.stringify(skel, null, 1)}\n`);

    const anchorPath = forgeAnchor('anchor-mid.json', new Map([['head', NO_SHIFT], ['arm', NO_SHIFT]]), BRACKET_SLOTS);
    const rigid = estimateChainFit({
      candidatePath: midDir,
      imagesDir: fixture.parts,
      framePath: fixture.tiltedPath,
      anchorPath,
    });
    const stretched = estimateChainFit({
      candidatePath: midDir,
      imagesDir: fixture.parts,
      framePath: fixture.tiltedPath,
      anchorPath,
      stretch: 1.25,
    });
    const rigidTrunk = partOf(rigid, 'trunk');
    const rigidDelta = rigidTrunk.placement === null ? null : chainFitDelta(rigidTrunk.placement, wantTilted('trunk'));
    const throughMid = rigidTrunk.bone.inward?.determinants.find((d) => d.bone === 'head');
    const stretchedTrunk = partOf(stretched, 'trunk');
    const rejected = stretchedTrunk.refusal?.detail ?? '';
    const ok =
      rigidTrunk.role === 'inward' &&
      rigidDelta !== null &&
      rigidDelta.translate <= 0.05 &&
      rigidDelta.rotateDeg <= 0.05 &&
      throughMid?.carried.join(',') === 'mid' &&
      // and with the scale of that same bone left free, the determinant is gone
      stretchedTrunk.role === 'unplaced' &&
      stretchedTrunk.refusal?.reason === 'no-bracket' &&
      rejected.includes('"mid"') &&
      rejected.includes('scale free') &&
      stretched.inward.determined.length === 0;
    say(
      'CF14_AN_ARTLESS_BONE_IS_COMPOSED_THROUGH_AND_NAMED_BUT_A_FREE_SCALE_ON_IT_IS_NOT',
      ok,
      `mid inserted between trunk and head (offsets split 0,18 + 0,18 so the geometry is unchanged): rigid run ` +
        `trunk role=${rigidTrunk.role} ${rigidDelta ? chainFitSay(rigidDelta) : 'none'} with carried=` +
        `${JSON.stringify(throughMid?.carried ?? [])}; --stretch 1.25 run trunk role=${stretchedTrunk.role} ` +
        `refusal=${stretchedTrunk.refusal?.reason ?? 'none'} ${JSON.stringify(rejected)}`,
      'composing through a bone whose length the rig leaves free would put a confident number on a distance nobody knows, which is the same shape of wrongness as a search window that excludes the truth',
    );
  }

  // --- the lever floor is what admits the answer ----------------------------
  //
  // The break for CF11's other premise. An angle read between two nearly
  // coincident pivots is arbitrary, so the floor has to be what lets CF11 print
  // at all — and, unlike `occluded`, it prints NOTHING when it refuses, because a
  // rotation with no baseline is not a worse placement, it is not a placement.
  {
    const pinched = estimateChainFit({
      candidatePath: fixture.candidate,
      imagesDir: fixture.parts,
      framePath: fixture.tiltedPath,
      anchorPath: forgeAnchor('anchor-bracket-lever.json', new Map([['head', NO_SHIFT], ['arm', NO_SHIFT]]), BRACKET_SLOTS),
      minLeverPx: 1000,
    });
    const trunk = partOf(pinched, 'trunk');
    const ok =
      trunk.role === 'unplaced' &&
      trunk.placement === null &&
      trunk.refusal?.reason === 'no-bracket' &&
      trunk.refusal.detail.includes('1000') &&
      trunk.refusal.detail.includes('lever floor') &&
      pinched.inward.criterion.minLeverPx === 1000 &&
      pinched.inward.determined.length === 0;
    say(
      'CF15_THE_LEVER_FLOOR_IS_WHAT_ADMITS_A_DETERMINATION_AND_IT_IS_A_REPORTED_FIELD',
      ok,
      `the same two anchors with --inward-lever 1000: trunk role=${trunk.role} ` +
        `refusal=${trunk.refusal?.reason ?? 'none'}, criterion reported as ` +
        `${pinched.inward.criterion.minLeverPx} px (default ${DEFAULT_MIN_LEVER_PX}) ` +
        `${JSON.stringify(trunk.refusal?.detail ?? '')}`,
      'a floor nobody has seen refuse is not a floor, and the number an angle was read across is the whole conditioning of that angle',
    );
  }

  // --- inert where the outward walk already answers -------------------------
  //
  // ⚠️ The blast-radius control. The inward step is only allowed to reach bones
  // the outward walk left UNPLACED — it does not re-determine an anchor, it does
  // not replace a fitted hinge with a geometric one, and on a frame where the
  // trunk anchors normally it must do nothing at all. `posed` is the default run
  // from the top of this suite, so this is the same report every control above
  // read.
  {
    const roles = new Map<string, number>();
    for (const part of posed.parts) roles.set(part.role, (roles.get(part.role) ?? 0) + 1);
    const trunk = partOf(posed, 'trunk');
    const ok =
      posed.inward.determined.length === 0 &&
      posed.parts.every((p) => p.bone.inward === null) &&
      posed.parts.every((p) => p.role !== 'inward') &&
      posed.parts.every((p) => p.refusal?.reason !== 'no-bracket') &&
      posed.parts.every((p) => p.bone.anchoredToRole !== 'inward') &&
      trunk.role === 'anchor' &&
      trunk.bone.anchoredToRole === 'anchor' &&
      posed.inward.criterion.minDeterminants === INWARD_MIN_DETERMINANTS &&
      posed.inward.criterion.determinantsMustBeAnchored;
    say(
      'CF16_THE_INWARD_STEP_IS_INERT_WHERE_THE_OUTWARD_WALK_ALREADY_ANSWERS',
      ok,
      `the default posed run: determined ${JSON.stringify(posed.inward.determined)}, roles ` +
        `${JSON.stringify(Object.fromEntries(roles))}, trunk role=${trunk.role} ` +
        `anchoredToRole=${String(trunk.bone.anchoredToRole)}, criterion ` +
        `${posed.inward.criterion.minDeterminants} determinants which must be anchored = ` +
        `${posed.inward.criterion.determinantsMustBeAnchored}`,
      'a step that fired where it was not needed would change every placement the ten controls above measure, and it would be reported as a determination rather than as the fit it replaced',
    );
  }

  // --- the relocation fallback, on its own fixture (issue #361) --------------
  //
  // ⭐ **What is under test is an INVARIANCE, not a number.** A later pass may
  // move an answer — that is what passes are for — but it must never move it back
  // to the rig's own prediction, because the seed it starts from is the previous
  // pass's answer and not hinge 0. So the bar is that `--passes 1`, `2` and `3`
  // report the same placement for a bone whose relocation the second pass cannot
  // improve on, and that the placement they agree on is the truth's. Neither half
  // is sufficient: agreeing on a wrong answer would satisfy the first, and one
  // pass landing right would satisfy the second.
  //
  // 🚨 The premise is asserted rather than assumed, because a fixture that never
  // reached the branch would satisfy the invariance trivially — which is exactly
  // how ten controls sat green over this defect. The report itself says whether
  // the branch was entered: the relocation note appears only where an unmasked
  // look was taken and KEPT, and `visibleShareAtFit` under `DEFAULT_MIN_VISIBLE`
  // is what makes the next pass go back through it.
  {
    const reloc = buildChainFitRelocationFixture();
    const anchorPath = join(reloc.dir, 'anchor.json');
    writeFileSync(
      anchorPath,
      `${JSON.stringify(
        estimatePose({ imagesDir: reloc.parts, framePath: reloc.posedPath, parts: [join(reloc.parts, 'slab.png')] }),
        null,
        1,
      )}\n`,
    );
    const run = (passes: number, minVisible?: number): ChainFitReport =>
      estimateChainFit({
        candidatePath: reloc.candidate,
        imagesDir: reloc.parts,
        framePath: reloc.posedPath,
        anchorPath,
        passes,
        ...(minVisible === undefined ? {} : { minVisible }),
      });
    const relocRow = (
      report: ChainFitReport,
      slot: string,
    ): {
      slot: string;
      hinge: number | null;
      x: number | null;
      y: number | null;
      hingeErr: number;
      delta: { translate: number; rotateDeg: number } | null;
      share: number;
      refusal: string | null;
      relocated: boolean;
    } => {
      const part = partOf(report, slot);
      const hinge = part.placement?.hingeDeg ?? null;
      const truth = reloc.truthHinge.get(part.bone.name) ?? 0;
      const want = reloc.posedTruth.get(slot);
      return {
        slot,
        hinge,
        x: part.placement?.x ?? null,
        y: part.placement?.y ?? null,
        hingeErr: hinge === null ? Infinity : Math.abs(((hinge - truth + 540) % 360) - 180),
        delta: part.placement === null || want === undefined ? null : chainFitDelta(part.placement, want),
        share: part.placement?.visibleShareAtFit ?? 0,
        refusal: part.refusal?.reason ?? null,
        // The note is how the report says an unmasked look was taken and kept —
        // the internal flag is not a reported field, and reading it here would be
        // reading the implementation rather than the answer.
        relocated: part.notes.some((note) => note.includes('UNMASKED')),
      };
    };
    const relocSay = (r: ReturnType<typeof relocRow>): string =>
      `${r.slot} h=${r.hinge === null ? 'none' : r.hinge.toFixed(2)}° ` +
      `${r.delta ? chainFitSay(r.delta) : 'no placement'} Δhinge ${r.hingeErr.toFixed(2)}° ` +
      `share ${(r.share * 100).toFixed(1)}%${r.refusal ? ` REFUSED ${r.refusal}` : ''}` +
      `${r.relocated ? ' RELOCATED' : ''}`;

    const one = run(1);
    const two = run(2);
    const three = run(3);
    const rows = [one, two, three].map((report) => ['tuck', 'tip'].map((slot) => relocRow(report, slot)));
    const [first] = rows;
    /** The same placement, to the digits the report prints — a restored seed is the same object. */
    const same = (a: ReturnType<typeof relocRow>, b: ReturnType<typeof relocRow>): boolean =>
      a.hinge === b.hinge && a.x === b.x && a.y === b.y;
    const moved = rows
      .slice(1)
      .flatMap((later, i) =>
        later
          .filter((row, j) => !same(row, first[j]))
          .map((row) => `at --passes ${i + 2}, ${relocSay(row)} — one pass reported ${relocSay(first[first.findIndex((f) => f.slot === row.slot)])}`),
      );
    const tuckOne = first[0];
    const tipOne = first[1];
    const premise =
      tuckOne.relocated && tuckOne.refusal === 'occluded' && tuckOne.share < DEFAULT_MIN_VISIBLE && tuckOne.share > 0;
    const truthful =
      tuckOne.delta !== null &&
      chainFitWithin(tuckOne.delta) &&
      tuckOne.hingeErr <= CHAINFIT_TOLERANCE.hingeDeg &&
      tipOne.delta !== null &&
      chainFitWithin(tipOne.delta) &&
      tipOne.hingeErr <= CHAINFIT_TOLERANCE.hingeDeg;
    say(
      'CF17_A_RELOCATION_A_LATER_PASS_CANNOT_IMPROVE_ON_IS_KEPT_RATHER_THAN_RESET',
      premise && truthful && moved.length === 0,
      (!premise
        ? `the fixture did not reach the branch: ${relocSay(tuckOne)} — it has to be RELOCATED, refused ` +
          `\`occluded\`, and left a share strictly between 0 and the ${DEFAULT_MIN_VISIBLE} floor, or a later ` +
          'pass never goes back through the fallback at all'
        : moved.length > 0
          ? `a later pass discarded what the first one found:\n          ${moved.join('\n          ')}`
          : `\`tuck\` relocated to a hinge no masked search ran for and kept it across 3 pass counts: ` +
            `${first.map(relocSay).join('  ·  ')}`) +
        // ⚠️ Conditioned on `moved` rather than appended to every branch (issue
        // #638): the constant clause printed "agree to the digit" underneath the
        // rows saying which readings had moved, in one sentence.
        (moved.length === 0
          ? '  ·  --passes 1 / 2 / 3 agree to the digit on both parts'
          : `  ·  --passes 1 / 2 / 3 do NOT agree — ${moved.length} later reading(s) moved off the first pass's answer`),
      'the defect #287 repaired: the fallback reset the bone to hinge 0 instead of to the seed it started from, ' +
        'which on pass 0 is the same thing and on every later pass throws away the relocation pass 0 found — and ' +
        'it reset the bone while restoring its parts, so `tip` inherited a placement its own parent disagreed ' +
        'with. Found by reading the pull request back, and none of the sixteen controls above reaches this branch',
    );

    // The break beside it, and it is the same argument CF03 and CF07 make: with
    // the floor at 0 the unmasked look never happens, so the masked search runs
    // over a part with nothing scoreable and the answer is the rig's prediction.
    // If that were within tolerance too, CF17 would be measuring the composition
    // rather than the relocation.
    // The report is bound rather than re-run per slot, because the floor it
    // states is a reading the line below has to carry (issue #498).
    const floorOffReport = run(2, 0);
    const floorOff = ['tuck', 'tip'].map((slot) => relocRow(floorOffReport, slot));
    const inert =
      floorOff[0].refusal === 'no-match' &&
      floorOff[0].share === 0 &&
      !floorOff[0].relocated &&
      floorOff[0].delta !== null &&
      !chainFitWithin(floorOff[0].delta) &&
      floorOff[1].delta !== null &&
      !chainFitWithin(floorOff[1].delta);
    say(
      'CF18_THE_RELOCATION_IS_WHAT_BUYS_THAT_ANSWER_AND_THE_FLOOR_IS_WHAT_ASKS_FOR_IT',
      inert,
      // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). The verdict is
      // one bound boolean over six readings and the sentence already carried
      // five of them through `relocSay`; exactly one VALUE went unread — the
      // floor the report says it searched at — and it reached the line as the
      // TYPED `0` of the flag that was asked for. `CF07`'s defect at a second
      // site, found beside it in #633. Planted with `??` written as `||` in
      // `src/chainfit.ts`, the old line printed `share 18.9% REFUSED occluded`
      // and then asserted `entirely covered (share 0.0%)` two clauses later —
      // so the typed share goes too, and the tolerance readings with it.
      `asked for --min-visible 0 and the report states ${floorOffReport.search.minVisible} on the same frame: ` +
        `${floorOff.map(relocSay).join('  ·  ')} — the rig predicts \`tuck\` entirely covered, so with no floor ` +
        'to trip nothing is relocated, the masked search has nothing to score, and both parts land where the ' +
        `candidate's own setup put them: inside tolerance tuck=${String(floorOff[0].delta !== null && chainFitWithin(floorOff[0].delta))}, ` +
        `tip=${String(floorOff[1].delta !== null && chainFitWithin(floorOff[1].delta))} (both have to be false, or ` +
        'the relocation bought nothing)',
      'this is what makes CF17 a measurement of the fallback rather than of the chain composition: the relocation ' +
        'is worth 32 px on the occluded part and 55 px on its child, and the floor is the only thing that asks ' +
        'for it. It is also the fixture stating condition 1 — the share at the rig\'s own prediction — as a ' +
        'measurement rather than as a claim in a comment',
    );
  }


  // --- CF19: the hinge step printed is the hinge ladder walked (issue #738) --
  //
  // ⭐ `PO15`'s question asked of `chainfit`. `hingeLadder` used to march
  // `HINGE_STEP` off the floor and append the ceiling, so a window the constant
  // did not divide walked a short last gap under a line — and a note on every
  // chain part — stating the constant. The window below is derived from the
  // constant rather than typed, and chosen so no whole number of steps spans it.
  //
  // 🔑 "The ladder the run walked" is `hingeLadder` over the window the LINE
  // names: `estimateChainFit` walks exactly that and nothing else, and parsing
  // the window back off the printed line is what makes the line the thing read.
  const dividedHinge = { minDeg: (-HINGE_STEP * 20) / 3, maxDeg: (HINGE_STEP * 20) / 3 };
  const hingeGaps = (rungs: readonly number[]): number[] => rungs.slice(1).map((deg, i) => deg - rungs[i]);
  {
    const divided = estimateChainFit({
      candidatePath: fixture.candidate,
      imagesDir: fixture.parts,
      framePath: fixture.posedPath,
      hinge: dividedHinge,
    });
    /** Half the last digit the console rounds a step to, so a printed step is compared at the digits it has. */
    const PRINTED = 0.0005;
    const CLAUSE = /hinge (-?[\d.]+)°–(-?[\d.]+)° step (-?[\d.]+)° \((\d+) rungs\)/;
    const NOTE = /over (-?[\d.]+)°…(-?[\d.]+)° (?:in (-?[\d.]+)° steps|at its one rung) — not/;
    const hingeReading = (run: ChainFitReport): { faults: string[]; notes: number } => {
      const faults: string[] = [];
      const line = chainFitLines(run).find((row) => row.includes('search '));
      const clause = line === undefined ? null : CLAUSE.exec(line);
      if (line === undefined || clause === null) {
        return { faults: [`the report prints no hinge clause on a \`search\` line: ${JSON.stringify(line?.trim() ?? '')}`], notes: 0 };
      }
      const [minDeg, maxDeg, printedStep, printedRungs] = clause.slice(1).map(Number);
      const rungs = hingeLadder(minDeg, maxDeg);
      const gaps = hingeGaps(rungs);
      if (printedRungs !== rungs.length) faults.push(`the line counts ${printedRungs} rung(s) over a ladder of ${rungs.length}`);
      const uneven = gaps.findIndex((gap) => Math.abs(gap - printedStep) > PRINTED);
      if (uneven >= 0) {
        faults.push(
          `the line states one step of ${printedStep}° over a ladder that walks ${gaps[uneven]}° between rung ` +
            `${uneven + 1} and ${uneven + 2}`,
        );
      }
      const stated = run.search.hinge.stepDeg;
      if (stated !== hingeLadderStep(rungs)) {
        faults.push(`\`search.hinge.stepDeg\` is ${stated}° and the ladder's step is ${hingeLadderStep(rungs)}°`);
      }
      const windows = run.parts
        .filter((part) => part.bone.window.hingeStepDeg !== stated)
        .map((part) => `a part's \`window.hingeStepDeg\` is not the step \`search\` states (${stated}°): ${part.part} ${part.bone.window.hingeStepDeg}°`);
      faults.push(...firstFew(windows, 'part(s)'));
      let notes = 0;
      for (const part of run.parts) {
        for (const note of part.notes) {
          const said = NOTE.exec(note);
          if (said === null) continue;
          notes++;
          const noteStep = said[3] === undefined ? 0 : Number(said[3]);
          const off = gaps.findIndex((gap) => Math.abs(gap - noteStep) > PRINTED);
          if (off >= 0 || (gaps.length === 0) !== (said[3] === undefined)) {
            faults.push(
              `${part.part}'s note says ${JSON.stringify(said[0])} over a ladder that walks ` +
                `${gaps.length === 0 ? 'one rung' : `${gaps[Math.max(0, off)]}°`}`,
            );
          }
        }
      }
      if (notes === 0) faults.push('no chain part carries a note saying how its hinge was walked, so nothing here read one');
      return { faults, notes };
    };
    const probes: string[] = [];
    const standing = { full: hingeReading(posed), divided: hingeReading(divided) };
    probes.push(...standing.full.faults.map((fault) => `the default full turn: ${fault}`));
    probes.push(...standing.divided.faults.map((fault) => `a window the ceiling does not divide: ${fault}`));
    // Two plants, on the DATA the reading is taken from — the branch point's own
    // two fields: the constant stated as the step, and the constant in the notes.
    const planted = (edit: (run: ChainFitReport) => void, what: string): void => {
      const run = structuredClone(divided);
      edit(run);
      const raised = raisedBy(hingeReading(run).faults, { was: standing.divided.faults });
      if (raised.length === 0) probes.push(`${what} was not caught — read as agreeing with its own ladder`);
    };
    planted((run) => {
      run.search.hinge.stepDeg = HINGE_STEP;
      for (const part of run.parts) part.bone.window.hingeStepDeg = HINGE_STEP;
    }, `a report stating the ${HINGE_STEP}° constant as the step it walked`);
    planted((run) => {
      for (const part of run.parts) {
        part.notes = part.notes.map((note) => note.replace(/in [\d.]+° steps — not/, `in ${HINGE_STEP}° steps — not`));
      }
    }, `notes saying \`in ${HINGE_STEP}° steps\` over the divided ladder`);
    const held = probes.length === 0;
    say(
      'CF19_THE_HINGE_CLAUSE_PRINTED_IS_THE_LADDER_THE_RUN_WALKED',
      held,
      probeDetail(
        held,
        probes,
        `the full turn prints ${JSON.stringify(searchHingeClause(posed.search.hinge))} and --hinge ` +
          `${dividedHinge.minDeg},${dividedHinge.maxDeg} prints ${JSON.stringify(searchHingeClause(divided.search.hinge))}; ` +
          `each is the ladder over the window it names, rung for rung, and so are the ${standing.full.notes} and ` +
          `${standing.divided.notes} chain note(s) saying how the hinge was walked. The same reading faults the ` +
          `${HINGE_STEP}° constant stated as the step, and the notes carrying it`,
      ),
      '§12.3 calls `search` the windows that were applied, so the line is a promise; the ladder used to walk a ' +
        'short last gap under a line stating the constant, and told every chain part it was searched in steps of it',
    );
  }

  // --- CF20: a window the ceiling does not divide is walked evenly, no coarser -
  //
  // The invariant rather than one window's figure, walked as the pure function
  // it is over every whole-degree span a caller may name — and once through the
  // real command, because `--hinge` is parsed on the way in.
  {
    /** What is wrong with a ladder for a window: uneven, coarser than the ceiling, or not spanning it. */
    const ladderFaults = (rungs: readonly number[], minDeg: number, maxDeg: number): string[] => {
      const span = maxDeg - minDeg;
      const step = hingeLadderStep(rungs);
      const where = `a ${span}° window from ${minDeg}°`;
      if (rungs.length < 2) return [`${where} is walked at ${rungs.length} rung(s)`];
      const faults: string[] = [];
      if (step > HINGE_STEP + 1e-9) faults.push(`${where} is walked at ${step}°, above the ${HINGE_STEP}° ceiling`);
      const gaps = hingeGaps(rungs);
      const uneven = gaps.findIndex((gap) => Math.abs(gap - step) > 1e-9);
      if (uneven >= 0) faults.push(`${where} walks ${step}° and then ${gaps[uneven]}° between rung ${uneven + 1} and ${uneven + 2}`);
      if (rungs[0] !== minDeg) faults.push(`${where} opens at ${rungs[0]}°`);
      // A full turn drops its duplicate endpoint, so it closes one step past its last rung.
      const reach = span >= 360 - 1e-9 ? rungs[rungs.length - 1] + step : rungs[rungs.length - 1];
      if (Math.abs(reach - maxDeg) > 1e-9) faults.push(`${where} closes at ${reach}° rather than ${maxDeg}°`);
      return faults;
    };
    const probes: string[] = [];
    let walked = 0;
    const found: string[] = [];
    for (let span = 1; span <= 360; span++) {
      for (const minDeg of [DEFAULT_HINGE_MIN, -span / 2]) {
        walked++;
        found.push(...ladderFaults(hingeLadder(minDeg, minDeg + span), minDeg, minDeg + span));
      }
    }
    probes.push(...firstFew(found, 'window(s)'));
    // The plant: the march-and-append ladder this replaced, for the window the
    // command runs below, handed to the same reading as data.
    const marched: number[] = [];
    for (let deg = dividedHinge.minDeg; deg <= dividedHinge.maxDeg + 1e-9; deg += HINGE_STEP) marched.push(deg);
    if (marched[marched.length - 1] < dividedHinge.maxDeg - 1e-9) marched.push(dividedHinge.maxDeg);
    const plantRaised = raisedBy(ladderFaults(marched, dividedHinge.minDeg, dividedHinge.maxDeg), {
      was: ladderFaults(hingeLadder(dividedHinge.minDeg, dividedHinge.maxDeg), dividedHinge.minDeg, dividedHinge.maxDeg),
    });
    if (plantRaised.length === 0) probes.push('the march-and-append ladder was not caught — read as an even walk of its window');
    const out = join(fixture.dir, 'chainfit-divided.json');
    const run = runCli([
      'chainfit',
      '--candidate',
      fixture.candidate,
      '--images',
      fixture.parts,
      '--frame',
      fixture.posedPath,
      `--hinge=${dividedHinge.minDeg},${dividedHinge.maxDeg}`,
      '--out',
      out,
    ]);
    const written = existsSync(out) ? (JSON.parse(readFileSync(out, 'utf8')) as ChainFitReport) : null;
    if (run.status !== 0) {
      probes.push(
        `--hinge ${dividedHinge.minDeg},${dividedHinge.maxDeg} did not run: exit ${String(run.status)} ` +
          `${JSON.stringify(run.stderr.split('\n')[0])}`,
      );
    }
    const hinge = written?.search.hinge;
    const span = dividedHinge.maxDeg - dividedHinge.minDeg;
    if (hinge === undefined) probes.push(`no report was written to ${out}`);
    else {
      if (!(hinge.stepDeg < HINGE_STEP)) {
        probes.push(`the command reports a step of ${hinge.stepDeg}° over a window the ${HINGE_STEP}° ceiling does not divide`);
      }
      if (Math.abs(hinge.stepDeg * (hinge.steps - 1) - span) > 1e-9) {
        probes.push(`${hinge.steps} rung(s) at ${hinge.stepDeg}° do not span the ${span}° window`);
      }
    }
    const held = probes.length === 0;
    say(
      'CF20_A_HINGE_WINDOW_THE_CEILING_DOES_NOT_DIVIDE_IS_WALKED_EVENLY_AND_NO_COARSER',
      held,
      probeDetail(
        held,
        probes,
        `${walked} window(s) — every whole-degree span from 1° to 360°, from two floors — each walked at one even ` +
          `step no coarser than ${HINGE_STEP}° from its floor to its ceiling; through the command, --hinge ` +
          `${dividedHinge.minDeg},${dividedHinge.maxDeg} reports ${hinge?.steps ?? 0} rungs at ${hinge?.stepDeg ?? 0}°; and ` +
          `the march-and-append ladder for that window is faulted: "${plantRaised[0] ?? ''}"`,
      ),
      "the step is rigc's and the window is the caller's, so the step divides — a short last gap is a finer rung " +
        'nobody asked for, under a line that says it is not there',
    );
  }

  // --- CF21: the default window walks and reports what it always did --------
  //
  // 🔒 The repair moves where rungs sit in a window the constant does not
  // divide and nothing else, so a window it DOES divide — the default full turn
  // among them — must keep the exact rungs, bit for bit, that `floor + k·step`
  // gives it. Compared with `===` rather than a tolerance on purpose: a rung
  // off by float noise seeds a different search and moves placement digits.
  {
    const probes: string[] = [];
    const exact = (minDeg: number, count: number): number[] => Array.from({ length: count }, (_, k) => minDeg + k * HINGE_STEP);
    const drift = (rungs: readonly number[], want: readonly number[]): string | null => {
      if (rungs.length !== want.length) return `${rungs.length} rung(s) where ${want.length} were walked`;
      const at = rungs.findIndex((deg, i) => deg !== want[i]);
      return at < 0 ? null : `rung ${at + 1} is ${rungs[at]}° where ${want[at]}° was walked`;
    };
    const fullTurn = 360 / HINGE_STEP;
    const kept = hingeLadder(DEFAULT_HINGE_MIN, DEFAULT_HINGE_MAX);
    const standingDefault = drift(kept, exact(DEFAULT_HINGE_MIN, fullTurn));
    if (standingDefault !== null) probes.push(`the default window: ${standingDefault}`);
    const moved: string[] = [];
    let divisible = 0;
    for (let k = 1; k < fullTurn; k++) {
      for (const minDeg of [DEFAULT_HINGE_MIN, 0]) {
        divisible++;
        const d = drift(hingeLadder(minDeg, minDeg + k * HINGE_STEP), exact(minDeg, k + 1));
        if (d !== null) moved.push(`a window the ceiling divides moved: ${minDeg},${minDeg + k * HINGE_STEP}: ${d}`);
      }
    }
    probes.push(...firstFew(moved, 'window(s)'));
    const clause = `hinge ${DEFAULT_HINGE_MIN}°–${DEFAULT_HINGE_MAX}° step ${HINGE_STEP}° (${fullTurn} rungs)`;
    const line = chainFitLines(posed).find((row) => row.includes('search ')) ?? '';
    if (!line.includes(clause)) probes.push(`the default \`search\` line no longer carries ${JSON.stringify(clause)}: ${JSON.stringify(line.trim())}`);
    if (posed.search.hinge.stepDeg !== HINGE_STEP) probes.push(`the default \`search.hinge.stepDeg\` is ${posed.search.hinge.stepDeg}`);
    const noteWant = `in ${HINGE_STEP}° steps — not`;
    const offParts = posed.parts
      .filter(
        (part) =>
          part.bone.window.hingeStepDeg !== HINGE_STEP ||
          part.notes.some((note) => note.includes(' — not the four') && note.includes('searching ') && !note.includes(noteWant)),
      )
      .map((part) => `${part.part}'s window or note moved off the default ${HINGE_STEP}°`);
    probes.push(...firstFew(offParts, 'part(s)'));
    // Plants on the data: the full turn's duplicate endpoint kept, and one rung
    // nudged by less than the console prints.
    const standing = [...probes];
    const plantDrift = (rungs: number[], what: string): void => {
      const d = drift(rungs, exact(DEFAULT_HINGE_MIN, fullTurn));
      const raised = raisedBy(d === null ? [] : [d], { was: standing });
      if (raised.length === 0) probes.push(`${what} was not caught`);
    };
    plantDrift([...kept, DEFAULT_HINGE_MAX], 'a full turn keeping its duplicate endpoint');
    plantDrift(
      kept.map((deg, i) => (i === 1 ? deg + HINGE_STEP * 1e-12 : deg)),
      'a rung nudged below the printed digits',
    );
    const held = probes.length === 0;
    say(
      'CF21_THE_DEFAULT_HINGE_WINDOW_WALKS_AND_REPORTS_WHAT_IT_ALWAYS_DID',
      held,
      probeDetail(
        held,
        probes,
        `the default window walks ${fullTurn} rungs at floor + k·${HINGE_STEP}° exactly, and so do all ${divisible} ` +
          `windows the ceiling divides from two floors; the default line carries ${JSON.stringify(clause)}, and ` +
          `every part's window and note the ${HINGE_STEP}° step; a kept duplicate endpoint and a rung nudged by ` +
          `${HINGE_STEP * 1e-12}° are each faulted`,
      ),
      'dividing the window is a repair for spans the constant does not divide; the default report is read by ' +
        'every caller who names no window, and a repair that moved one digit of it would be a second change ' +
        'hiding inside the first',
    );
  }

  return bad;
}

export { runChainFitSuite };
