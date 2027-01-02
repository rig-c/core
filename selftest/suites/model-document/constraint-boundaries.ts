import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile, CompileError } from '../../../src/compile.ts';
import { constraintBuilders, type ConstraintContext } from '../../../src/compile/constraints.ts';
import { boneIndexOf, emitAnimation, emitAnimations, emitAttachment, emitConstraint } from '../../../src/emit_spine.ts';
import { inEditorKeyOrder } from '../../../src/keyorder.ts';
import { modelDocument, type ModelConstraint, type SkinTable } from '../../../src/model.ts';
import { EVERY_GLOBAL_PHYSICS } from '../../../src/motion.ts';
import { probeDetail } from '../../support/report.ts';
import type { Say } from './compilation.ts';

export function checkConstraintBoundaries(say: Say, work: string): void {
  const rigPath = join(work, 'dial.rig.json');
  const motionPath = join(work, 'dial.motion.json');
  const names = ['__proto__', 'constructor'];
  const box = { type: 'boundingbox', vertexCount: 3, vertices: [0, 0, 4, 0, 0, 4] };
  const pose = { duration: 1, loop: false, tracks: [{ bone: 'root', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [20] }] }] };
  writeFileSync(motionPath, JSON.stringify({ spec: 'rigc-motion/1', archetype: 'dial', cut: 'dial', setup: {}, easings: {}, animations: { pose } }));
  const build = (scale: number) => {
    writeFileSync(rigPath, JSON.stringify({
      spec: 'rigc-rig/1', name: 'dial', skeleton: { width: 64, height: 64 }, bones: [{ name: 'root' }],
      slots: names.map((name) => ({ name, bone: 'root', attachment: name })),
      skins: { default: Object.fromEntries(names.map((name) => [name, { [name]: box }])) },
      events: Object.fromEntries(names.map((name, i) => [name, { int: i + 1 }])),
      constraints: [{ type: 'slider', name: 'dial', bone: 'root', property: 'x', animation: 'pose', scale }],
    }));
    return compile({ rigPath, motionPath, outDir: work });
  };

  const faults: string[] = [];
  const control = build(1e-45);
  const file = JSON.parse(control.skeletonText) as typeof control.skeleton;
  const document = JSON.parse(modelDocument(control.model, control.skeletonText, control.atlasText)) as { skins: { attachments: SkinTable }[] };
  if (control.skeletonText !== build(1e-45).skeletonText) faults.push('two compiles emitted different bytes');
  if (file.constraints?.[0].scale !== 1e-45) faults.push('a nonzero subnormal scale was lost');
  for (const [i, name] of names.entries()) {
    if (file.events?.[name]?.int !== i + 1) faults.push(`event "${name}" lost its int`);
    for (const table of [control.model.skins[0].attachments, document.skins[0].attachments, file.skins[0].attachments]) {
      if (!Object.hasOwn(table, name) || !Object.hasOwn(table[name], name)) faults.push(`lost slot or placeholder "${name}"`);
    }
  }
  const key = { mix: 0.125, time: 1, ['__proto__']: { marker: true } };
  inEditorKeyOrder({ animations: { pose: { ik: { handle: [key] } } } });
  if (Object.keys(key).join() !== 'time,mix,__proto__' || Object.getPrototypeOf(key) !== Object.prototype) {
    faults.push('reordering an ik key lost its own field or changed its prototype');
  }
  say('MD13_EMIT_PRESERVES_OWN_EVENT_SLOT_AND_PLACEHOLDER_NAMES', faults.length === 0,
    probeDetail(faults.length === 0, faults, 'both prototype names survived the model and two byte-identical emissions, including a nonzero subnormal scale'),
    'an assignment to __proto__ can change the table prototype while leaving JSON with no entry');

  const problems: string[] = [];
  const expect = (run: () => unknown, code: string, detail: string): void => {
    try {
      run();
      problems.push(`accepted input requiring ${code}`);
    } catch (err) {
      if (!(err instanceof CompileError) || err.code !== code || !err.message.includes(detail)) problems.push(String(err));
    }
  };
  for (const scale of [0, 1e-50, -1e-50]) {
    expect(() => build(scale), 'CE_COMPILE_SLIDER_SCALE_ZERO', 'scale is 0');
  }
  const ctx: ConstraintContext = {
    boneNames: new Set(['root']), slotNames: new Set(), pathSlots: new Map(), animationNames: new Set(['pose']),
    animationDurations: new Map([['pose', 1]]), sliderAnimationTheEditorRepoints: () => null,
  };
  const where = 'rig constraint "dial"';
  expect(() => constraintBuilders({ type: 'transform', name: 'dial', bones: Array(1), source: 'root' }, ctx, where).transform(),
    'CE_COMPILE_CONSTRAINT_BONE_UNKNOWN', 'bones[0] names undefined');
  expect(() => constraintBuilders({ type: 'physics', name: 'dial', bone: 'root', gravity: 1e39 }, ctx, where).physics(undefined),
    'CE_KEYS_NUMBER_FLOAT32_FINITE', 'gravity is 1e+39');
  const animation = control.model.animations.get('pose')!;
  for (const offsets of [Array(1), [Object.create({ slot: names[0], offset: 1 })], [{ slot: names[0], offset: 0.5 }], [{ slot: names[0], offset: Infinity }]]) {
    expect(() => emitAnimation({ ...animation, drawOrder: [{ time: 0, offsets }] }, new Map([[names[0], 0]])),
      'CE_EMIT_INTERNAL_DRAW_ORDER_SHAPE', 'offsets that are not slot/offset moves');
  }
  say('MD14_CONSTRAINT_AND_DRAW_ORDER_FIELDS_SURVIVE_THE_FILE_REPRESENTATION', problems.length === 0,
    probeDetail(problems.length === 0, problems, 'zero and rounded-zero scales, a missing bone, overflow and malformed moves refused by name'),
    'a hole in an array becomes null and a scale rounded to zero can never drive its slider');

  const emitFaults: string[] = [];
  const expectEmit = (run: () => unknown, code: string, detail: string): void => {
    try {
      run();
      emitFaults.push(`accepted input requiring ${code}`);
    } catch (err) {
      if (!(err instanceof CompileError) || err.code !== code || !err.message.includes(detail)) emitFaults.push(String(err));
    }
  };
  for (const kind of ['__proto__', 'constructor', 'bogus']) {
    expectEmit(
      () => emitConstraint({ kind, name: 'bad' } as unknown as ModelConstraint),
      'CE_EMIT_INTERNAL_CONSTRAINT_FIELDS',
      `unknown kind "${kind}"`,
    );
  }
  const physicsKeys = new Map([['mix', [{ time: 0, value: 0.5 }]]]);
  expectEmit(
    () => emitAnimation(
      {
        ...animation,
        constraints: {
          ...animation.constraints,
          physics: new Map([[EVERY_GLOBAL_PHYSICS, physicsKeys], ['', physicsKeys]]),
        },
      },
      new Map(),
    ),
    'CE_EMIT_INTERNAL_TARGET_COLLISION',
    'physics timeline',
  );
  expectEmit(
    () => emitAnimations(new Map([['pose', animation]]), [], () => ['pose', 'pose']),
    'CE_EMIT_INTERNAL_ANIMATION_DUPLICATE',
    'more than once',
  );
  expectEmit(
    () => boneIndexOf([{ name: 'root' }, { name: 'root' }]),
    'CE_EMIT_INTERNAL_WEIGHT_BONE_DUPLICATE',
    'bones[0] and bones[1]',
  );
  expectEmit(
    () => emitAttachment({ kind: 'bogus' } as unknown as SkinTable[string][string], 'slot0', () => 0),
    'CE_EMIT_INTERNAL_ATTACHMENT_KIND',
    'unknown attachment kind "bogus"',
  );
  say(
    'MD15_EMITTER_GUARDS_PROTOTYPE_KINDS_COLLISIONS_AND_DUPLICATES',
    emitFaults.length === 0,
    probeDetail(emitFaults.length === 0, emitFaults, 'prototype/unknown constraint kinds, physics wildcard collision, duplicate order/bone names, and unknown attachment kinds refused by CompileError'),
    'unchecked emitter lookups turned internal faults into raw TypeError or silent overwrites',
  );
}
