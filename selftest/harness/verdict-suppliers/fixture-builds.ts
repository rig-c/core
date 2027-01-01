import { threeTipsRig, threeTipsMotion } from '../../support/rig-fixture-variants.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { OVERLAY, ARTICULATED, CONTAINED, optsForFixture } from '../../support/legacy-fixtures.ts';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from '../../../src/compile.ts';
import type { integerNamedBuilds } from '../../support/integer-name-probes.ts';

/**
 * Cut 4c-5's two builds (issue #1025): `gallery/look` — two sliders at full
 * authority keying one property, the later one's timeline posed by A40 — and
 * three physics constraints, two declaring `strengthGlobal`, under a
 * `strength` timeline naming none, whose reach A34 asks (`threeTipsRig`).
 */
export function cut4c5Builds(root: string): Array<{ label: string; result: ReturnType<typeof compile>; outDir: string }> {
  const look = join(root, 'gallery', 'look');
  const lookOut = mkdtempSync(join(harnessTemp(), 'rigc-vf14-look-'));
  const lookResult = compile({ rigPath: join(look, 'rig.json'), motionPath: join(look, 'motion.json'), outDir: lookOut, imagesDir: join(look, 'parts') });
  const tips = writeProbeRig(threeTipsRig(['jiggle', 'jiggle_b']));
  const tipsMotion = join(tips.dir, 'probe.motion.json');
  writeFileSync(tipsMotion, `${JSON.stringify(threeTipsMotion('*'), null, 2)}\n`);
  const tipsResult = compile({ rigPath: tips.rigPath, motionPath: tipsMotion, outDir: tips.outDir, imagesDir: tips.dir });
  return [
    { label: 'gallery/look', result: lookResult, outDir: lookOut },
    { label: 'the three-tips probe under a strength timeline naming no constraint', result: tipsResult, outDir: tips.outDir },
  ];
}

/** A weighted mesh and a linked mesh drawing it, in the default skin (issue #1054): the suite's one build whose links family holds a value. */
export function linkedMeshBuild(): { outDir: string; result: ReturnType<typeof compile> } {
  const corner = (x: number, y: number): Array<{ bone: string; x: number; y: number; weight: number }> => [{ bone: 'block', x, y, weight: 1 }];
  const dirs = writeProbeRig({
    skins: {
      default: {
        block: { block: { type: 'mesh', image: 'block.png', uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 0, 2, 3], weights: [corner(-6, 4), corner(6, 4), corner(6, -4), corner(-6, -4)], hull: 4 } },
        marker: { marker: { type: 'linkedmesh', image: 'marker.png', source: 'block', slot: 'block' } },
      },
    },
  });
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
  return { outDir: dirs.outDir, result: compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir }) };
}

export function compileSupplierFixtures() {
  return [OVERLAY, ARTICULATED, CONTAINED].map((fixture) => {
    const opts = optsForFixture(fixture);
    return { fixture, opts, result: compile(opts) };
  });
}

export type SupplierFixture = ReturnType<typeof compileSupplierFixtures>[number];
export type IntegerNamedBuilds = ReturnType<typeof integerNamedBuilds>;
export type Cut4c5Builds = ReturnType<typeof cut4c5Builds>;
export type LinkedMeshBuild = ReturnType<typeof linkedMeshBuild>;
