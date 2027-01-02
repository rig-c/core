import { basename, resolve } from 'node:path';
import type { Plate } from '../../tools/plate.ts';
import { AMBIGUITY_ABSOLUTE, AMBIGUITY_RELATIVE, type Level, type PoseBackground } from '../pose.ts';
import type { Anchors } from './anchors.ts';
import { reportCaveats } from './caveats.ts';
import { AMBIGUITY_HINGE_DEG, CHAINFIT_SPEC, type ChainFitOptions, type ChainFitReport } from './contract.ts';
import { finishPart } from './finish.ts';
import { requireFinitePlacement } from './finite.ts';
import type { Rig } from './geometry.ts';
import type { Walk } from './inward.ts';
import type { PartState } from './parts.ts';
import { hingeWalkPhrase, STRETCH_STEPS } from './search.ts';
import { INWARD_MIN_DETERMINANTS } from './similarity.ts';
import { OCCLUDER_ALPHA } from './visibility.ts';

export interface ChainFitReportInputs {
  skeletonPath: string;
  skinNames: string[];
  boneCount: number;
  slotCount: number;
  drawOrder: string[];
  undrawn: string[];
  blockedSlots: { slot: string; why: string }[];
  hasDrawOrder: boolean;
  constraints: { name: string; type: string }[];
  imagesDir: string;
  framePath: string;
  frame: Plate;
  background: PoseBackground;
  options: ChainFitOptions;
  rig: Rig;
  states: PartState[];
  anchors: Anchors;
  walk: Walk;
  shareAtFit: Map<string, number>;
  level: Level;
  material: Plate;
  hinge: { minDeg: number; maxDeg: number; stepDeg: number; steps: number };
  stretchRatio: number;
  stretchEverywhere: boolean;
  minVisible: number;
  maxResidual: number;
  passes: number;
  minLeverPx: number;
  criterion: { maxResidual: number; maxUnexplained: number };
}

/** Assemble the public report and verify every emitted placement is finite. */
export function assembleChainFitReport(input: ChainFitReportInputs): ChainFitReport {
  const {
    skeletonPath, skinNames, boneCount, slotCount, drawOrder, undrawn, blockedSlots,
    hasDrawOrder, constraints, imagesDir, framePath, frame, background, options,
    rig, states, anchors, walk, shareAtFit, level, material, hinge,
    stretchRatio, stretchEverywhere, minVisible, maxResidual, passes, minLeverPx, criterion,
  } = input;

  const determined = rig.boneOrder.filter((name) => walk.inwardBones.has(name));
  const report: ChainFitReport = {
    spec: CHAINFIT_SPEC,
    space:
      'frame pixels, y down, origin top-left. (x, y) is where the part image\'s own centre lands; rotationDeg is ' +
      'screen degrees, positive clockwise; scale is frame pixels per part pixel. Reconstruct a part pixel p as ' +
      'centre + scale * R(rotationDeg) * (p - (width/2, height/2)) — the same contract a rigc-pose report ' +
      'carries. hingeDeg and localRotationDeg are SPINE degrees (CCW, y up) instead, because they are timeline ' +
      'values: what a rotate key would carry. src/transform.ts converts between the two (screenToSpineDegrees, ' +
      'cropToSpineY).',
    candidate: {
      skeleton: skeletonPath,
      skins: skinNames,
      bones: boneCount,
      slots: slotCount,
      drawn: drawOrder.length,
      drawOrder,
    },
    images: imagesDir,
    frame: { path: framePath, width: frame.width, height: frame.height, background },
    anchor: {
      source: anchors.anchorSource,
      path: options.anchorPath === undefined ? null : resolve(options.anchorPath),
      criterion: { ...criterion, requireUnambiguous: true },
      anchored: [...anchors.anchorForBone.values()].map((a) => basename(a.state.path)).sort(),
    },
    inward: {
      determined,
      criterion: {
        minDeterminants: INWARD_MIN_DETERMINANTS,
        minLeverPx,
        determinantsMustBeAnchored: true,
      },
    },
    search: {
      hinge,
      stretch: {
        ratio: stretchRatio,
        steps: STRETCH_STEPS,
        freeFrom: stretchEverywhere
          ? 'every bone, because --stretch was named'
          : "the candidate's own bone `scale` timelines",
      },
      minVisible,
      maxResidual,
      ambiguity: { absolute: AMBIGUITY_ABSOLUTE, relative: AMBIGUITY_RELATIVE, hingeDeg: AMBIGUITY_HINGE_DEG },
      passes,
      occluderAlpha: OCCLUDER_ALPHA,
    },
    caveats: reportCaveats({
      undrawn, blockedSlots, states, determined,
      hasDrawOrder,
      constraints,
    }),
    parts: [],
  };

  const ctx = {
    ...rig, ...walk, ...anchors, shareAtFit, level, material,
    hinge: report.search.hinge, walkPhrase: hingeWalkPhrase(hinge.stepDeg),
    stretchRatio, minVisible, maxResidual,
  };
  for (const state of states) {
    const part = finishPart(state, ctx);
    const where = `slot "${part.slot}"`;
    if (part.placement !== null) requireFinitePlacement(`${where} placement`, part.placement);
    for (const [i, alternate] of part.alternates.entries()) {
      requireFinitePlacement(`${where} alternates[${i}]`, alternate);
    }
    report.parts.push(part);
  }
  return report;
}
