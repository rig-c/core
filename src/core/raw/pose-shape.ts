import type { CompiledDocument, CoreSlotRow, CorePlant } from '../index.ts';
import type { CoreWorld } from '../world.ts';
import type { ShownGeometry } from '../vertices.ts';
import type { RawPose, ScanPose, RawEvent } from './types.ts';
import { type WalkMode, type ScanPlant, rawBones, rawDrawn, drawOrderOf, scanBones, scanDrawn } from './geometry.ts';

/** What one step of a walk posed, before a pose is assembled from it (`PoseShape`). */
interface WalkStep {
  trackTime: number;
  animationTime: number;
  world: Map<string, CoreWorld>;
  slots: CoreSlotRow[];
  drawOrder: string[];
  shown: ShownGeometry[];
  /** The events the step fired, computed when called — after the drawn rows, as the raw entry has always ordered its refusals. */
  events: () => RawEvent[];
}

/**
 * What a walk assembles each pose into (issue #1179, the second part): the raw
 * entry's whole pose (`RAW_SHAPE`), or the scan's (`SCAN_SHAPE`). The walk
 * (`walkEach`) is one body: every number a pose carries is computed there and
 * in the two assemblers below, by the same calls, whatever the shape. A shape
 * chooses only what is assembled from what was posed — the scan drops the
 * readings and copies nothing it reads is computed from — and keeps the
 * order of every call that can refuse.
 *
 * No shape forms the oracle's bone rows: no walk pose carries them, and the
 * rounding they are formed through refuses nothing, so every step poses the
 * world alone (`posedBoneWorldAlone`). The rows are the sample's
 * (`posedBoneRows`, `posedBoneWorld`), formed there as before. The core
 * suite's `CO62` reads the walk's modules for a call that forms them.
 */
export interface PoseShape<P> {
  /** The reset pose at the setup (`reset: 'setup'`). */
  setup: (doc: CompiledDocument, world: Map<string, CoreWorld>, slots: CoreSlotRow[], drawOrder: string[], shown: ShownGeometry[], plant: CorePlant, mode: WalkMode) => P;
  /** One step's pose. */
  step: (doc: CompiledDocument, posed: WalkStep, plant: CorePlant, mode: WalkMode) => P;
}

/** The raw entry's pose, assembled as it always was: at the reset the bones, then the drawn rows; at a step the drawn rows, the events, then the bones. */
export const RAW_SHAPE: PoseShape<RawPose> = {
  setup: (doc, world, slots, drawOrder, shown, plant, mode) => ({ trackTime: 0, animationTime: 0, bones: rawBones(doc, world), slots, drawOrder, ...rawDrawn(doc, shown, world, drawOrder, plant, mode), events: [], shown: drawOrderOf(shown, drawOrder) }),
  step: (doc, p, plant, mode) => {
    const drawn = rawDrawn(doc, p.shown, p.world, p.drawOrder, plant, mode);
    const stage = plant.stage;
    if (stage !== undefined) stage.begin('readout');
    const events = p.events();
    const pose: RawPose = { trackTime: p.trackTime, animationTime: p.animationTime, bones: rawBones(doc, p.world), slots: p.slots, drawOrder: p.drawOrder, ...drawn, events, shown: p.shown };
    if (stage !== undefined) stage.end('readout');
    return pose;
  },
};

/** The scan's pose (`ScanPose`), in the raw shape's order: the scan's walk is a looping one, which fires no event. */
export function scanShape(scanPlant: ScanPlant): PoseShape<ScanPose> {
  return {
    setup: (doc, world, slots, drawOrder, shown, plant, mode) => {
      const bones = scanBones(doc, world);
      return { animationTime: 0, bones, slots, drawn: scanDrawn(doc, shown, world, drawOrder, plant, mode, scanPlant) };
    },
    step: (doc, p, plant, mode) => {
      const drawn = scanDrawn(doc, p.shown, p.world, p.drawOrder, plant, mode, scanPlant);
      return { animationTime: p.animationTime, bones: scanBones(doc, p.world), slots: p.slots, drawn };
    },
  };
}
export const SCAN_SHAPE: PoseShape<ScanPose> = scanShape({});
