import type { ProbeDirs } from './probe-refusal.ts';
import { compile } from '../../src/compile.ts';
import { type Posable, posableFromText } from '../../src/render.ts';
import { type SkeletonData, Skeleton, AnimationState, AnimationStateData, Physics } from '@esotericsoftware/spine-core';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A rig with the three things the families need: an IK chain with a target, a
 * transform constraint whose mixes are all off at setup, an UNWEIGHTED mesh and
 * a WEIGHTED one whose third vertex deliberately carries two bones.
 *
 * The two meshes are the point of the deform half. A deform array is one `x, y`
 * pair per vertex on the first and one pair per bone INFLUENCE on the second, so
 * a suite with only one of them would prove the emitter right about half the
 * meshes in the world and say nothing about the other half.
 */
const TIMELINE_RIG = {
  bones: [
    { name: 'root' },
    { name: 'thigh', parent: 'root', x: 0, y: 0, length: 20 },
    { name: 'shin', parent: 'thigh', x: 20, y: 0, length: 20 },
    { name: 'foot-target', parent: 'root', x: 30, y: -10 },
    { name: 'aim', parent: 'root', x: 0, y: 30, rotation: 40 },
  ],
  slots: [
    // `flat` hangs off the ROOT on purpose: T04 measures a world vertex, and a
    // slot on a constrained bone would move for two reasons at once — the IK
    // swinging the chain and the deform — which is a measurement of neither.
    { name: 'flat', bone: 'root', attachment: 'flat' },
    { name: 'bound', bone: 'thigh', attachment: 'bound' },
  ],
  skins: {
    default: {
      flat: {
        flat: {
          type: 'mesh',
          image: 'block.png',
          path: 'block',
          uvs: [0, 0, 1, 0, 1, 1, 0, 1],
          triangles: [0, 1, 2, 0, 2, 3],
          // Unweighted: one x, y per uv pair, so `vertices.length === uvs.length`
          // and the deform array is 8 long — one pair per vertex.
          vertices: [0, 0, 12, 0, 12, 8, 0, 8],
          hull: 4,
          width: 12,
          height: 8,
        },
      },
      bound: {
        bound: {
          type: 'mesh',
          image: 'marker.png',
          path: 'marker',
          uvs: [0, 0, 1, 0, 1, 1, 0, 1],
          triangles: [0, 1, 2, 0, 2, 3],
          // Weighted, bound by name. Vertex 2 carries two bones on purpose: it is
          // the vertex `fromVertex` must refuse, and the reason the deform array
          // is 10 long (5 influences) rather than 8.
          weights: [
            [{ bone: 'thigh', x: 0, y: 0, weight: 1 }],
            [{ bone: 'thigh', x: 6, y: 0, weight: 1 }],
            [
              { bone: 'thigh', x: 6, y: 6, weight: 0.5 },
              { bone: 'shin', x: -14, y: 6, weight: 0.5 },
            ],
            [{ bone: 'thigh', x: 0, y: 6, weight: 1 }],
          ],
          hull: 4,
          width: 6,
          height: 6,
        },
      },
    },
  },
  constraints: [
    // Both start muted, so "the animation turned it on" is a measurable event
    // rather than a value that was already there — which is exactly the idiom
    // issue #88 found in spineboy's aim rig.
    { name: 'leg-ik', type: 'ik', bones: ['thigh', 'shin'], target: 'foot-target', mix: 0 },
    {
      name: 'aim-shin',
      type: 'transform',
      bones: ['shin'],
      source: 'aim',
      properties: { rotate: { to: { rotate: {} } } },
      mixRotate: 0,
    },
  ],
};

/** Compile the timeline probe and load the result through spine-core. */
function timelinePosable(dirs: ProbeDirs, motion: Record<string, unknown>): Posable {
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
  const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
  return posableFromText(built.skeletonText, built.atlasText, dirs.outDir);
}

/**
 * Pose the skeleton at one time the way `sampleAnimation` does — by accumulating
 * `1/fps`, not by seeking.
 *
 * ⚠️ Seeking (`state.update(t)` once) and accumulating do not land on the same
 * number, and the difference is the whole subject of AUTHORING §10.3: a player
 * reaches sample *i* by adding `1/fps` *i* times, which for many *i* lands a few
 * ULPs BELOW `i/fps`. A stepped key written at exactly that time is then never
 * seen. So the sampler here has to accumulate or it would test a thing no runtime
 * does.
 */
function poseAtSample(data: SkeletonData, animation: string, fps: number, sample: number): Skeleton {
  const skeleton = new Skeleton(data);
  const state = new AnimationState(new AnimationStateData(data));
  state.setAnimation(0, animation, false);
  skeleton.setupPose();
  state.apply(skeleton);
  skeleton.update(0);
  skeleton.updateWorldTransform(Physics.reset);
  const step = 1 / fps;
  for (let i = 0; i < sample; i++) {
    state.update(step);
    state.apply(skeleton);
    skeleton.update(step);
    skeleton.updateWorldTransform(Physics.update);
  }
  return skeleton;
}

/** The `deform` key array of one slot in an emitted animation, for a mutant to edit. */
function deformKeysOf(animation: Record<string, unknown>, slot: string): Array<Record<string, unknown>> {
  const attachments = animation.attachments as Record<string, Record<string, Record<string, Record<string, unknown>>>>;
  return attachments.default[slot][slot].deform as Array<Record<string, unknown>>;
}

/**
 * The same default skin with slot `marker` left EMPTY, for every control whose
 * named skins fill that slot.
 *
 * 🚨 Issue #567: a placeholder the default skin and a named skin both fill is
 * refused, because two editor round trips showed the editor holds no such shape.
 * So a control about per-skin art puts the shared entry in a NAMED skin (`base`)
 * or leaves it out — which is what the refusal's own remedy tells an author to
 * do, and a fixture that could not follow its own message would be a poor one.
 */
const PROBE_BLOCK_ONLY_SKIN = { block: { block: { image: 'block.png' } } };

export { PROBE_BLOCK_ONLY_SKIN, TIMELINE_RIG, deformKeysOf, poseAtSample, timelinePosable };
