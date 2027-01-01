import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writePlate } from '../../../fixtures/public.ts';
import { compile, CompileError, NotImplementedError } from '../../../src/compile.ts';
import { reportCase } from '../../support/report.ts';
import { staticMotionIn } from '../../support/static-motion.ts';

export function checkCompileBoundaries(work: string): number {
  const dir = join(work, 'compile-boundaries');
  mkdirSync(dir, { recursive: true });
  const rigPath = join(dir, 'rig.json');
  const manifestPath = join(dir, 'manifest.json');
  const opts = { rigPath, motionPath: staticMotionIn(dir), outDir: join(dir, 'out') };
  const rig = {
    spec: 'rigc-rig/1', name: 'static_probe', skeleton: { width: 16, height: 16 },
    bones: [{ name: 'root' }, { name: 'tip', parent: 'root' }],
    slots: [{ name: 'panel', bone: 'root', attachment: 'panel' }],
  };
  const writeRig = (att: object): void => {
    writeFileSync(rigPath, JSON.stringify({ ...rig, skins: { default: { panel: { panel: att } } } }));
  };
  const refuse = (hasManifest = false): unknown => {
    try {
      compile(hasManifest ? { ...opts, manifestPath } : opts);
    } catch (err) {
      return err;
    }
    return undefined;
  };
  const refused = (failure: unknown, code: string, detail: string): boolean =>
    failure instanceof CompileError && failure.code === code && failure.message.includes(detail);
  const show = (failure: unknown): string => failure instanceof CompileError ? `${failure.code}: ${failure.message}` : String(failure);
  let bad = 0;

  for (const [code, type] of [['RF158', '__proto__'], ['RF159', 'constructor']] as const) {
    writeRig({ type });
    const failure = refuse();
    bad += reportCase(
      `${code}_ATTACHMENT_TYPE_${type.toUpperCase()}_IS_UNKNOWN`,
      refused(failure, 'CE_COMPILE_ATTACHMENT_TYPE_UNKNOWN', `attachment type "${type}" is not one of the 7`) &&
        !(failure instanceof NotImplementedError),
      show(failure),
      'an inherited key cannot extend the attachment vocabulary',
    );
  }
  writeRig({ type: 'point' });
  const deferred = refuse();
  bad += reportCase('RF160_POINT_IS_STILL_DEFERRED',
    deferred instanceof NotImplementedError && refused(deferred, 'CE_COMPILE_ATTACHMENT_TYPE_DEFERRED', 'this attachment is a "point"'),
    show(deferred), 'a real deferred attachment keeps its refusal class and code');

  // Three weighted vertices on tip. Only the first vertex's index changes.
  const vertices = [1, 1, 0, 0, 1, 1, 1, 8, 0, 1, 1, 1, 0, 8, 1];
  const raw = { boneIndexing: 'raw', vertices };
  for (const [invalidCode, validCode, att] of [
    ['RF161', 'RF162', { ...raw, type: 'mesh', uvs: [0, 0, 1, 0, 0, 1], triangles: [0, 1, 2], hull: 3, width: 8, height: 8 }],
    ['RF163', 'RF164', { ...raw, type: 'boundingbox', vertexCount: 3 }],
  ] as const) {
    const type = att.type.toUpperCase();
    const failures = [1.00000001, -1e-46].map((index) => {
      writeRig({ ...att, vertices: [vertices[0], index, ...vertices.slice(2)] });
      return { index, failure: refuse() };
    });
    bad += reportCase(`${invalidCode}_RAW_${type}_INDEX_MUST_BE_INTEGER_BEFORE_FLOAT32`,
      failures.every(({ index, failure }) => refused(failure, 'CE_COMPILE_RAW_WEIGHT_BONE_INDEX_UNKNOWN', `vertex 0 binds bone index ${index}, which is not in the bone list`)),
      failures.map(({ failure }) => show(failure)).join('\n'),
      'the two indices would round to 1 and 0 respectively and silently bind a bone');

    try {
      writeRig(att);
      const entry = compile(opts).model.skins[0]?.attachments.panel?.panel;
      const bone = entry && 'vertices' in entry && entry.vertices.weighted ? entry.vertices.bindings[0]?.[0]?.bone : undefined;
      bad += reportCase(`${validCode}_RAW_${type}_INTEGER_INDEX_BINDS_TIP`, bone === 'tip', String(bone),
        'the legal index still resolves to the intended bone by name');
    } catch (err) {
      bad += reportCase(`${validCode}_RAW_${type}_INTEGER_INDEX_BINDS_TIP`, false, show(err), 'integer index 1 must bind tip');
    }
  }

  writeFileSync(rigPath, JSON.stringify({ ...rig, slots: [{ name: 'panel', bone: 'root' }] }));
  writeFileSync(manifestPath, 'null');
  const manifestNull = refuse(true);
  bad += reportCase('RF165_EXPLICIT_NULL_MANIFEST_IS_REFUSED',
    refused(manifestNull, 'CE_COMPILE_MANIFEST_OBJECT_REQUIRED', `${manifestPath}: the cut manifest is null; --manifest requires a JSON object`),
    show(manifestNull), 'a file containing JSON null cannot silently become a rig-only compile');

  for (const name of ['first', 'second']) writePlate(join(dir, `${name}.png`), 8, 8, name);
  const primary = { slot: 'panel', draw_order: 0, image: 'first.png', offset: [0, 0], size: [8, 8] };
  const alias = { ...primary, slot: 'mask', rig_slot: 'panel', draw_order: 1, image: 'second.png' };
  const writePartRig = (attachment: string): void => {
    writeFileSync(rigPath, JSON.stringify({ ...rig, slots: [{ ...rig.slots[0], attachment }] }));
  };
  const writeParts = (parts: object[]): void => {
    writeFileSync(manifestPath, JSON.stringify({ crop: { w: 16, h: 16 }, parts }));
  };
  writePartRig('second');
  writeParts([primary, alias]);
  const duplicate = refuse(true);
  bad += reportCase('RF166_PRESENT_MANIFEST_PARTS_CANNOT_SHARE_A_RIG_SLOT',
    refused(duplicate, 'CE_COMPILE_MANIFEST_SLOT_DUPLICATE', `${manifestPath}: parts at draw_order 0 and 1 both bind rig slot "panel"`),
    show(duplicate), 'an alias can otherwise overwrite the first part while both images survive in the atlas');
  writePartRig('first');
  writeParts([primary, { ...alias, image: null }]);
  try {
    const built = compile({ ...opts, manifestPath });
    bad += reportCase('RF167_EXPLICITLY_ABSENT_PART_DOES_NOT_CONTEST_ITS_SLOT',
      built.images.length === 1 && built.images[0].region === 'first' && built.absentParts.length === 1,
      `regions [${built.images.map((image) => image.region).join(', ')}], ${built.absentParts.length} absent part(s)`,
      'a documented absence owns no attachment and remains reported');
  } catch (err) {
    bad += reportCase('RF167_EXPLICITLY_ABSENT_PART_DOES_NOT_CONTEST_ITS_SLOT', false, show(err),
      'one present part and one documented absence must compile');
  }
  return bad;
}
