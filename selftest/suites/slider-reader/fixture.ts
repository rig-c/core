import { writeProbeRig } from '../../support/probe-rig.ts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Physics, Skeleton, type SkeletonData, SliderData } from '@esotericsoftware/spine-core';
import { compile } from '../../../src/compile.ts';
import { skeletonDataFromText } from '../../../src/deformmeasure.ts';

export type Say = (name: string, ok: boolean, detail: string, why: string) => void;

/**
 * The six property names the rig spec offers, in `RIG_FROM_PROPERTIES` order.
 */
export function readerProperties(): string[] {
  return ['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearY'];
}

/** The bone fields a reader probe writes. */
export interface ReaderFields {
  rotation?: number;
  x?: number;
  y?: number;
  scaleX?: number;
  scaleY?: number;
  shearX?: number;
  shearY?: number;
}

/** The rig the suite measures through: twelve sliders on one bone. */
function readerFixtureRig(pinned: boolean): Record<string, unknown> {
  const constraints: Array<Record<string, unknown>> = [];
  if (pinned) {
    constraints.push({
      name: 'pin',
      type: 'transform',
      bones: ['src'],
      source: 'driver',
      properties: {
        rotate: { to: { rotate: {} } },
        scaleX: { to: { scaleX: {} } },
        scaleY: { to: { scaleY: {} } },
        shearY: { to: { shearY: {} } },
      },
      mixRotate: 1,
      mixScaleX: 1,
      mixScaleY: 1,
      mixShearY: 1,
    });
  }
  for (const property of readerProperties()) {
    for (const local of [false, true]) {
      constraints.push({
        name: `${property}-${local ? 'local' : 'world'}`,
        type: 'slider',
        animation: 'wave',
        bone: 'src',
        property,
        from: 0,
        to: 0,
        // ⚠️ Not decorative. A smaller `scale` puts the `rotate` world dial's own
        // range past 360°, which `src/compile.ts` refuses by name — the fixture
        // would not build at all. That refusal firing on this file's first draft
        // is the shortest available proof that the guard is live.
        scale: 0.005,
        local,
      });
    }
  }
  return {
    bones: [
      { name: 'root' },
      { name: 'gp', parent: 'root', x: 0, y: 0 },
      { name: 'parent', parent: 'gp', x: 0, y: 0 },
      { name: 'src', parent: 'parent', x: 0, y: 0, length: 10 },
      { name: 'driver', parent: 'root', x: 0, y: 0, length: 10 },
      { name: 'flag', parent: 'root', x: 20, y: 0, length: 10 },
      { name: 'block', parent: 'root', x: 0, y: 0, length: 12 },
    ],
    constraints,
  };
}

/** The motion spec the reader fixture's sliders apply. */
export function readerFixtureMotion(): Record<string, unknown> {
  return {
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {
      wave: {
        duration: 1,
        loop: false,
        tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [30] }] }],
      },
    },
  };
}

/** Compile the reader fixture and parse it back through spine-core. */
export function readerFixture(pinned: boolean): { data: SkeletonData; sliders: Map<string, SliderData> } {
  const dirs = writeProbeRig(readerFixtureRig(pinned));
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(readerFixtureMotion(), null, 2)}\n`);
  const result = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
  const data = skeletonDataFromText(result.skeletonText, result.atlasText);
  const sliders = new Map<string, SliderData>();
  for (const constraint of data.constraints) {
    if (constraint instanceof SliderData) sliders.set(constraint.name, constraint);
  }
  return { data, sliders };
}

/**
 * One reading, taken the way `Slider.update` takes it: set up, write the local
 * pose, run the world transform, and — only under `local` —
 * `validateLocalTransform`, which is the call that decides whether the local
 * branch reads the number the author wrote or a decomposition of what the
 * constraints left behind (RD10).
 */
export function readerValue(data: SkeletonData, slider: SliderData, src: ReaderFields, driver: ReaderFields = {}): number {
  const skeleton = new Skeleton(data);
  skeleton.setupPose();
  skeleton.update(0);
  const put = (name: string, fields: ReaderFields): void => {
    const bone = skeleton.findBone(name);
    if (bone === null) throw new Error(`reader suite: the fixture has no bone "${name}"`);
    const pose = bone.pose;
    if (fields.rotation !== undefined) pose.rotation = fields.rotation;
    if (fields.x !== undefined) pose.x = fields.x;
    if (fields.y !== undefined) pose.y = fields.y;
    if (fields.scaleX !== undefined) pose.scaleX = fields.scaleX;
    if (fields.scaleY !== undefined) pose.scaleY = fields.scaleY;
    if (fields.shearX !== undefined) pose.shearX = fields.shearX;
    if (fields.shearY !== undefined) pose.shearY = fields.shearY;
  };
  put('src', src);
  put('driver', driver);
  skeleton.updateWorldTransform(Physics.reset);
  const bone = skeleton.findBone('src');
  if (bone === null) throw new Error('reader suite: the fixture has no bone "src"');
  if (slider.local) bone.appliedPose.validateLocalTransform(skeleton);
  return slider.property.value(skeleton, bone.appliedPose, slider.local, [0, 0, 0, 0, 0, 0]);
}

/**
 * A slider by name, or a throw. There are exactly twelve and they are named by
 * construction, so a miss is a broken fixture rather than a case to fall back
 * from — and a fallback here would be the "default that measures the wrong
 * thing" this repository names in its own doctrine.
 */
export function readerSlider(sliders: Map<string, SliderData>, name: string): SliderData {
  const found = sliders.get(name);
  if (found === undefined) throw new Error(`reader suite: the fixture has no slider "${name}"`);
  return found;
}
