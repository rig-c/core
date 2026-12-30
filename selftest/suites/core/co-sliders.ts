import { probeDetail } from '../../support/report.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from '../../../src/compile.ts';
import { modelDocument } from '../../../src/model.ts';
import { triangleAreas } from '../../../src/areaband.ts';
import { deformPosers } from '../../../src/deformmeasure.ts';
import { encodePng } from '../../../tools/plate.ts';
import { type CoreContext } from './context.ts';

export function sliderCombinationFixture(dir: string) {
  const parts = join(dir, 'parts');
  mkdirSync(parts, { recursive: true });
  const rgba = new Uint8Array(16 * 16 * 4).fill(255);
  rgba[3] = 0;
  writeFileSync(join(parts, 'panel.png'), encodePng(16, 16, rgba));

  const names = ['left', 'right'];
  const inputs = names.map((slider) => ({ slider, value: 1 }));
  const rig = {
    spec: 'rigc-rig/1', name: 'double_dial', images: 'parts',
    skeleton: { x: 0, y: 0, width: 32, height: 32 },
    bones: [{ name: 'root' }, ...names.map((name) => ({ name, parent: 'root' }))],
    slots: [{ name: 'panel', bone: 'root', attachment: 'panel' }],
    constraints: names.map((name) => ({
      name, type: 'slider', animation: name + '_pose', bone: name, property: 'x',
      from: 0, to: 0, scale: 1, local: true, additive: true, mix: 1,
    })),
    skins: { default: { panel: { panel: {
      type: 'mesh', image: 'panel.png', uvs: [0, 0, 1, 0, 0, 1],
      triangles: [0, 1, 2], vertices: [0, 0, 10, 0, 0, 10], hull: 3, width: 16, height: 16,
    } } } },
  };
  const motion = (disjoint: boolean) => ({
    spec: 'rigc-motion/1', archetype: rig.name, cut: rig.name, easings: {},
    animations: Object.fromEntries(names.map((name) => [name + '_pose', {
      duration: 1, loop: false, tracks: [],
      deform: [{ slot: 'panel', attachment: 'panel', keys: [
        { t: 0 }, disjoint && name === 'right' ? { t: 1, offset: 2, vertices: [2] } : { t: 1, offset: 5, vertices: [-6] },
      ] }],
    }])),
  });
  const declared = (tuple: readonly { slider: string; value: unknown }[]) => ({
    ...rig, invariants: { deformSliderCombinations: [{ inputs: tuple }] },
  });
  return { rig, inputs, declared, motion };
}

export function runCoSliders(
  { parent, work, say }: CoreContext,
): void {

  if (parent) {
    const dir = join(work, 'slider-combinations');
    const { rig, motion } = sliderCombinationFixture(dir);
    const rigPath = join(dir, 'rig.json');
    const motionPath = join(dir, 'motion.json');
    writeFileSync(motionPath, JSON.stringify(motion(false)));
    const probes: string[] = [];
    const read = (replace: boolean) => {
      const constraints = rig.constraints.map((slider) =>
        replace && slider.name === 'right' ? { ...slider, additive: false } : slider,
      );
      writeFileSync(rigPath, JSON.stringify({ ...rig, constraints }));
      const { skeletonText, atlasText, model } = compile({ rigPath, motionPath, outDir: join(dir, 'out') });
      const { structure, spine, core } = deformPosers({ skeletonText, atlasText, modelText: modelDocument(model, skeletonText, atlasText) });
      const target = structure.animations.find((a) => a.name === 'left_pose')?.deforms[0];
      if (target?.mesh == null || structure.sliders.map((slider) => slider.name).join() !== 'left,right') {
        throw new Error('combination probe lost its panel mesh or slider order');
      }
      const { mesh, slotIndex } = target;
      const skin = target.placement().holder;
      const inputs = structure.sliders.map((slider) => ({ slider, field: 'x' as const, value: 1 }));
      const sample = (poser: typeof spine, writes: typeof inputs) => {
        const { pose, applied } = poser.combination(skin, writes);
        const times = structure.sliders.map(({ name }) => applied.get(name));
        const alpha = pose.shownAt(slotIndex, mesh).alpha;
        const posed = pose.deformed(slotIndex, mesh);
        const cleared = pose.plain(slotIndex, mesh);
        return { times, alpha, posed: Array.from(posed), cleared: Array.from(cleared) };
      };
      return {
        spine: sample(spine, inputs), core: sample(core, inputs),
        reordered: sample(core, inputs.slice().reverse()), dropped: sample(core, inputs.slice(0, 1)),
      };
    };
    const additive = read(false);
    const replacement = read(true);
    const equal = (a: typeof additive.spine, b: typeof additive.spine): boolean =>
      a.alpha === b.alpha && a.times.every((time, i) => Object.is(time, b.times[i])) &&
      a.posed.length === b.posed.length && a.posed.every((value, i) => Object.is(value, b.posed[i])) &&
      a.cleared.length === b.cleared.length && a.cleared.every((value, i) => Object.is(value, b.cleared[i]));
    for (const [label, reading, expected] of [['additive', additive, -10], ['replacement', replacement, 20]] as const) {
      const { spine, core, reordered } = reading;
      if (!equal(spine, core) || !equal(spine, reordered)) probes.push(`${label}: ${JSON.stringify({ spine, core, reordered })}`);
      const triangle = [0, 1, 2];
      if (spine.alpha !== 1 || spine.times.some((time) => time !== 1) ||
          triangleAreas(spine.cleared, triangle)[0] !== 50 || triangleAreas(spine.posed, triangle)[0] !== expected) {
        probes.push(`${label}: expected times 1/1 and signed area 50 → ${expected}, got ${JSON.stringify(spine)}`);
      }
    }
    if (equal(additive.spine, additive.dropped) || additive.dropped.times[1] !== 0 ||
        triangleAreas(additive.dropped.posed, [0, 1, 2])[0] !== 20) {
      probes.push(`dropping the right input did not change its sample to 0 and signed area to 20: ${JSON.stringify(additive.dropped)}`);
    }
    if (equal(additive.spine, replacement.core)) probes.push('the false non-additive replacement matched the additive oracle');
    const ok = probes.length === 0;
    say(
      'CO65_COMBINED_SLIDER_POSES_MATCH_AT_TOLERANCE_ZERO',
      ok,
      probeDetail(ok, probes, 'both effective sample times and all posed and cleared vertices are identical across suppliers and input orders. Signed area is 50 → -10 with addition and 50 → 20 with replacement. Dropping the right input and planting replacement both differ from the additive oracle'),
      'issue #1786: the combined solve must preserve the runtime\'s constraint ordering, application times and actual deform composition',
    );
  }
}
