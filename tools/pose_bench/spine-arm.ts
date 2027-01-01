import {
  AnimationState,
  AnimationStateData,
  AtlasAttachmentLoader,
  ClippingAttachment,
  MeshAttachment,
  Physics,
  RegionAttachment,
  Skeleton,
  SkeletonClipping,
  SkeletonJson,
  TextureAtlas,
} from '@esotericsoftware/spine-core';
import type { SpineStage } from './stages.ts';

// ---------------------------------------------------------------------------
// Reference arm: `@esotericsoftware/spine-core` 4.3.13
// ---------------------------------------------------------------------------

interface SpineInstance {
  skeleton: Skeleton;
  state: AnimationState;
  clipper: SkeletonClipping;
  scratch: Float32Array;
}

const QUAD_TRIANGLES = [0, 1, 2, 2, 3, 0];
const QUAD_UVS = new Float32Array([0, 1, 0, 0, 1, 0, 1, 1]);

export function createSpineInstances(spineJsonText: string, atlasText: string, count: number, animation = 'walk'): SpineInstance[] {
  const atlas = new TextureAtlas(atlasText);
  const loader = new AtlasAttachmentLoader(atlas);
  const reader = new SkeletonJson(loader);
  const data = reader.readSkeletonData(JSON.parse(spineJsonText));
  const defaultSkin = data.findSkin('default');
  const instances: SpineInstance[] = [];
  for (let i = 0; i < count; i++) {
    const skeleton = new Skeleton(data);
    if (defaultSkin !== null) skeleton.setSkin(defaultSkin);
    skeleton.setupPose();
    const stateData = new AnimationStateData(data);
    const state = new AnimationState(stateData);
    state.setAnimation(0, animation, true);
    const offset = (i * 0.07) % 1.0;
    state.update(offset);
    state.apply(skeleton);
    skeleton.update(offset);
    skeleton.updateWorldTransform(Physics.update);
    instances.push({
      skeleton,
      state,
      clipper: new SkeletonClipping(),
      scratch: new Float32Array(2048),
    });
  }
  return instances;
}

export function stepSpineArm(
  instances: readonly SpineInstance[],
  dt: number,
  outUs: Record<SpineStage, number>,
  subSteps = 1,
): number {
  let timelineNs = 0;
  let worldNs = 0;
  let geometryNs = 0;
  let vertexSink = 0;
  for (let rep = 0; rep < subSteps; rep++) {
    for (let i = 0; i < instances.length; i++) {
      const inst = instances[i];
      const { skeleton, state, clipper } = inst;
      let scratch = inst.scratch;

      const t0 = Bun.nanoseconds();
      state.update(dt);
      state.apply(skeleton);
      const t1 = Bun.nanoseconds();
      timelineNs += t1 - t0;

      skeleton.update(dt);
      skeleton.updateWorldTransform(Physics.update);
      const t2 = Bun.nanoseconds();
      worldNs += t2 - t1;

      const drawOrder = skeleton.drawOrder.appliedPose;
      for (let s = 0, n = drawOrder.length; s < n; s++) {
        const slot = drawOrder[s];
        if (!slot.bone.active) {
          clipper.clipEnd(slot);
          continue;
        }
        const att = slot.appliedPose.attachment;
        if (att instanceof RegionAttachment) {
          att.computeWorldVertices(slot, att.getOffsets(slot.appliedPose), scratch, 0, 2);
          if (clipper.isClipping()) {
            clipper.clipTrianglesUnpacked(scratch, 0, QUAD_TRIANGLES, 6, QUAD_UVS, 2);
            vertexSink += clipper.clippedVerticesTyped.length;
          } else {
            vertexSink += scratch[0];
          }
        } else if (att instanceof MeshAttachment) {
          const len = att.worldVerticesLength;
          if (scratch.length < len) {
            scratch = new Float32Array(len);
            inst.scratch = scratch;
          }
          att.computeWorldVertices(skeleton, slot, 0, len, scratch, 0, 2);
          if (clipper.isClipping()) {
            clipper.clipTrianglesUnpacked(scratch, 0, att.triangles, att.triangles.length, att.regionUVs, 2);
            vertexSink += clipper.clippedVerticesTyped.length;
          } else {
            vertexSink += scratch[0];
          }
        } else if (att instanceof ClippingAttachment) {
          clipper.clipEnd(slot);
          clipper.clipStart(skeleton, slot, att);
          continue;
        }
        clipper.clipEnd(slot);
      }
      clipper.clipEnd();
      const t3 = Bun.nanoseconds();
      geometryNs += t3 - t2;
    }
  }
  const scale = 1000 * subSteps;
  outUs.timeline = timelineNs / scale;
  outUs.world = worldNs / scale;
  outUs.geometry = geometryNs / scale;
  return vertexSink;
}
