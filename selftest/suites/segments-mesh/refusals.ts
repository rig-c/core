import { segmentsFixture, SEGMENTS_PLATE } from '../../../fixtures/public.ts';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Options } from '../../support/legacy-fixtures.ts';
import { compile, CompileError } from '../../../src/compile.ts';
import { Plate } from '../../../tools/plate.ts';

/** The segments probe's rig spec, parsed, for the cases that edit it. */
export type SegmentsRigSpec = {
  bones: Array<Record<string, unknown>>;
  skins: { default: { cloth: { cloth: Record<string, unknown> & { generator: Record<string, unknown> } } } };
};

export function checkRefusals(say: (name: string, ok: boolean, detail: string, why: string) => void, probe: ReturnType<typeof segmentsFixture>, optsOf: (rigPath: string, outName: string) => Options): void {
  // Every refusal, by name.
  const blank = new Plate(SEGMENTS_PLATE.width, SEGMENTS_PLATE.height);
  blank.maskAlpha(() => 0);
  blank.writePng(join(probe.imagesDir, 'blank.png'));
  let attempt = 0;
  const refusal = (edit: (rig: SegmentsRigSpec) => void): string | null => {
    const rig = JSON.parse(readFileSync(probe.rigPath, 'utf8')) as SegmentsRigSpec;
    edit(rig);
    const rigPath = join(probe.dir, `refusal_${attempt}.rig.json`);
    writeFileSync(rigPath, `${JSON.stringify(rig, null, 2)}\n`);
    try {
      compile(optsOf(rigPath, `refusal_${attempt++}`));
      return null;
    } catch (err) {
      return err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }
  };
  const gen = (rig: SegmentsRigSpec): Record<string, unknown> => rig.skins.default.cloth.cloth.generator;
  const fall = (rig: SegmentsRigSpec): Record<string, unknown> => gen(rig).falloff as Record<string, unknown>;
  const refusals: Array<[string, string | null, string]> = [
    ['a bone the rig does not declare', refusal((r) => (gen(r).bones = [['left_0', 'nobody']])), 'names mesh bone "nobody", which is not in the rig\'s bone list'],
    ['no bones at all', refusal((r) => (gen(r).bones = [])), 'names no bones'],
    ['a part whose alpha keeps no cell', refusal((r) => (r.skins.default.cloth.cloth.image = 'blank.png')), 'keeps no cell'],
    ['minWeight at 1', refusal((r) => (fall(r).minWeight = 1)), '"falloff.minWeight" is 1'],
    ['maxBones under 1', refusal((r) => (fall(r).maxBones = 0)), '"falloff.maxBones" is 0'],
    [
      'a vertex whose every share falls under minWeight',
      refusal((r) => {
        fall(r).radius = 100000;
        fall(r).maxBones = 4;
        fall(r).minWeight = 0.3;
      }),
      'keeps no bone',
    ],
    ['a lone bone with no length', refusal((r) => (gen(r).bones = ['body'])), 'which has no "length"'],
    ['a chain whose last link has no length', refusal((r) => (gen(r).bones = [['left_0']])), 'is the last link of its chain'],
    ['a chain whose next link is not under it', refusal((r) => (gen(r).bones = [['right_0', 'left_1']])), '"left_1" is not under "right_0"'],
    [
      'a chain link that shares its next link\'s origin',
      refusal((r) => {
        r.bones.push({ name: 'left_pin', parent: 'left_0', x: 0, y: 0, length: 4 });
        gen(r).bones = [['left_0', 'left_pin']];
      }),
      'share their setup origin',
    ],
    ['an empty chain', refusal((r) => (gen(r).bones = [[]])), 'is an empty chain'],
    ['a stated span with a malformed end', refusal((r) => (gen(r).bones = [{ bone: 'body', from: [0], to: [1, 2] }])), 'both ends are [x, y]'],
    ['an entry that is none of the three forms', refusal((r) => (gen(r).bones = [5])), 'an entry is a bone name'],
    ['no falloff block', refusal((r) => delete gen(r).falloff), 'states no "falloff" block'],
    ['a radius of 0', refusal((r) => (fall(r).radius = 0)), '"falloff.radius" is 0'],
    ['a power of 0', refusal((r) => (fall(r).power = 0)), '"falloff.power" is 0'],
    ['a malformed anchor', refusal((r) => (gen(r).anchor = [1])), '"anchor" is [1]'],
    ['a cell of 0', refusal((r) => (gen(r).cell = 0)), '"cell" is 0'],
    ['no image', refusal((r) => delete r.skins.default.cloth.cloth.image), 'needs an "image"'],
    ['a misspelt falloff key', refusal((r) => (fall(r).maxbones = 3)), '"maxbones"'],
  ];
  const missed = refusals.filter(([, got, want]) => got === null || !got.includes(want));
  say(
    'SG06_EVERY_WAY_TO_ASK_FOR_A_SEGMENTS_MESH_THAT_CANNOT_EXIST_IS_REFUSED_BY_NAME',
    missed.length === 0,
    missed.length === 0
      ? refusals.map(([label]) => label).join('; ')
      : missed.map(([label, got, want]) => `${label}: expected "${want}", got ${got === null ? 'a clean compile' : got}`).join(' | '),
    'the one the brief left open is the sixth: a vertex every share of which the falloff dropped is refused rather than handed the largest, because a bone the falloff did not keep is a weight nobody decided',
  );
}
