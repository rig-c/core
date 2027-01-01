import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TextureAtlas } from '@esotericsoftware/spine-core';
import { parseAtlasText } from '../../../src/atlas.ts';
import { compile, CompileError } from '../../../src/compile.ts';
import { writeProbePng } from '../../support/probe-rig.ts';
import type { AtlasContext } from './probe.ts';

export function checkInventoryBoundaries(work: string, say: AtlasContext['say']): void {
  const rigPath = join(work, 'inventory.rig.json');
  const motionPath = join(work, 'inventory.motion.json');
  const manifestPath = join(work, 'inventory.manifest.json');
  writeProbePng(join(work, 'second.png'), 4, 4, [200, 200, 200, 255]);
  writeFileSync(rigPath, JSON.stringify({
    spec: 'rigc-rig/1', name: 'inventory_probe', skeleton: { width: 8, height: 8 },
    bones: [{ name: 'root' }], slots: [{ name: 'target', bone: 'root', attachment: 'second' }],
  }));
  writeFileSync(motionPath, JSON.stringify({
    spec: 'rigc-motion/1', archetype: 'inventory_probe', cut: 'probe', easings: {},
    animations: { idle: { duration: 1, tracks: [{ bone: 'root', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [0] }] }] } },
  }));
  const second = { slot: 'second', rig_slot: 'target', image: 'second.png', offset: [1, 1], size: [4, 4] };
  function run(parts: unknown[]) {
    writeFileSync(manifestPath, JSON.stringify({
      schema: 'probe', crop: { x: 0, y: 0, w: 8, h: 8, resample: 'none' }, base: 'second.png', parts,
    }));
    return compile({ rigPath, motionPath, manifestPath, outDir: work });
  }
  function refusal(parts: unknown[]): string {
    try {
      run(parts);
      return 'compiled';
    } catch (error) {
      return error instanceof CompileError ? `${error.code}: ${error.message}` : String(error);
    }
  }

  // An explicit absence can still name a slot filled by an active part.
  const absent = { slot: 'first', rig_slot: 'target', image: null };
  const control = run([absent, { ...second, draw_order: -0.5 }]);
  const controlOk = control.absentParts[0]?.slot === 'target' && control.images.map((image) => image.region).join() === 'second';
  const missing = refusal([second]);
  say(
    'MG16_ACTIVE_MANIFEST_PART_REQUIRES_A_NUMBER_TO_SORT_BY',
    controlOk && missing === 'CE_COMPILE_MANIFEST_DRAW_ORDER_INVALID: the manifest part "second" has draw_order undefined; state a finite number to order it against the rig\'s slots array',
    `fractional negative order compiles: ${controlOk}; missing order: ${missing}`,
    'a missing sort key used declaration order by accident and never checked the order the manifest was required to give',
  );

  const text = 'pack.png\nsize: 0x4,4\npart\nbounds: 0x1,0,2,2\n';
  const parsed = parseAtlasText(text);
  const native = new TextureAtlas(text);
  const actual = [parsed.pages[0].width, parsed.regions[0].x];
  const expected = [native.pages[0].width, native.regions[0].x];
  say(
    'MG17_ATLAS_INTEGER_FIELDS_READ_HEXADECIMAL_LIKE_THE_RUNTIME',
    expected.join() === '4,1' && actual.join() === expected.join(),
    `page width and region x are ${actual.join(', ')}; the runtime reads ${expected.join(', ')}`,
    'forcing decimal reads the leading zero in 0x-prefixed coordinates and silently moves the model rectangle away from the runtime rectangle',
  );
}
