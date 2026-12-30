import { refusal, type ProbeDirs } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { validate, type ModelTwin, linesOfCode } from '../../support/supplier-journal.ts';
import { SKIP_NO_STAGE_BOX } from '../../../src/assertions/facts/stage_box.ts';
import { type ModelReport, validateModel } from '../../../src/assertions/model/index.ts';
import { compile } from '../../../src/compile.ts';
import { modelDocument } from '../../../src/model.ts';
import { posableFromText } from '../../../src/render.ts';
import type { CompileResult } from '../../../src/types.ts';
import type { ValidateReport } from '../../../src/validate.ts';
import { BoundingBoxAttachment } from '@esotericsoftware/spine-core';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The stage box probe: the static probe's rig with a `stage` slot on the root, asking for the box there — or, with `ask` false, the same slot empty. */
function writeStageBoxProbe(ask: boolean, edit: (rig: { skeleton: Record<string, unknown>; bones: Array<Record<string, unknown>>; slots: Array<Record<string, unknown>> }) => void = () => {}): ProbeDirs {
  const rig = {
    skeleton: { width: 64, height: 48, ...(ask ? { stageBox: { slot: 'stage', attachment: 'stage' } } : {}) } as Record<string, unknown>,
    bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }] as Array<Record<string, unknown>>,
    slots: [
      { name: 'block', bone: 'block', attachment: 'block' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
      { name: 'stage', bone: 'root', ...(ask ? { attachment: 'stage' } : {}) },
    ] as Array<Record<string, unknown>>,
  };
  edit(rig);
  return writeProbeRig(rig);
}

/** PG06..PG09 (issue #1168), reported through the polygon suite's own `say`, which counts them. */
export function runStageBoxCases(motion: Record<string, unknown>, sayHere: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const CODE = 'A50_STAGE_BOX_IS_THE_STAGE';
  const build = (dirs: ProbeDirs): CompileResult => {
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
    return compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
  };
  const runtimeGate = (built: CompileResult, skeletonText: string, modelText: string | undefined, outDir: string, twin?: ModelTwin): ValidateReport =>
    validate({ skeletonText, atlasText: built.atlasText, atlasDir: outDir, declaredDurations: built.declaredDurations, ...(modelText === undefined ? {} : { modelText }), rig: built.rig, profile: 'spine' }, twin);
  const modelGate = (modelText: string, outDir: string): ModelReport => validateModel({ modelText, atlasDir: outDir, profile: 'spine' });

  const askDirs = writeStageBoxProbe(true);
  const plainDirs = writeStageBoxProbe(false);
  const asked = build(askDirs);
  const plain = build(plainDirs);
  const askedDoc = modelDocument(asked.model, asked.skeletonText, asked.atlasText);
  const plainDoc = modelDocument(plain.model, plain.skeletonText, plain.atlasText);
  const stage = asked.model.stage;
  const corners = stage === null ? [] : [stage.x, stage.y, stage.x + stage.width, stage.y, stage.x + stage.width, stage.y + stage.height, stage.x, stage.y + stage.height];

  // PG06 — the box is emitted from the stage, spine-core returns it by slot and name, A50 passes on both suppliers, and the header box does not move.
  {
    const probes: string[] = [];
    const json = JSON.parse(asked.skeletonText) as { skeleton: Record<string, unknown>; skins: Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }> };
    const emitted = json.skins.find((k) => k.name === 'default')?.attachments.stage?.stage;
    if (emitted?.type !== 'boundingbox' || JSON.stringify(emitted.vertices) !== JSON.stringify(corners)) probes.push(`the emitted box is ${JSON.stringify(emitted)}, not a boundingbox over the stage's corners ${JSON.stringify(corners)}`);
    const posable = posableFromText(asked.skeletonText, asked.atlasText, askDirs.outDir);
    const slot = posable.data.findSlot('stage');
    const loaded = slot === null ? null : posable.data.defaultSkin?.getAttachment(slot.index, 'stage');
    if (!(loaded instanceof BoundingBoxAttachment) || [...loaded.vertices].join(',') !== corners.join(',')) {
      probes.push(`spine-core returned ${loaded === null || loaded === undefined ? 'nothing' : loaded.constructor.name} for slot "stage" attachment "stage"${loaded instanceof BoundingBoxAttachment ? ` holding [${[...loaded.vertices].join(', ')}]` : ''}`);
    }
    const spineLines = linesOfCode(runtimeGate(asked, asked.skeletonText, askedDoc, askDirs.outDir), CODE);
    const modelLines = linesOfCode(modelGate(askedDoc, askDirs.outDir), CODE);
    if (JSON.stringify(spineLines) !== JSON.stringify([`  PASS  ${CODE}`]) || JSON.stringify(modelLines) !== JSON.stringify(spineLines)) probes.push(`A50 printed ${JSON.stringify(spineLines)} through spine-core and ${JSON.stringify(modelLines)} on the model side`);
    const head = (text: string): string => JSON.stringify((JSON.parse(text) as { skeleton: unknown }).skeleton);
    if (head(asked.skeletonText) !== head(plain.skeletonText)) probes.push(`the header with the box is ${head(asked.skeletonText)} and without it ${head(plain.skeletonText)}`);
    const held = probes.length === 0;
    sayHere(
      'PG06_A_STAGE_BOX_IS_WRITTEN_FROM_THE_STAGE_RETURNED_BY_NAME_AND_PASSES_A50_ON_BOTH_SUPPLIERS',
      held,
      probeDetail(held, probes, `a ${stage?.width}x${stage?.height} stage: the box [${corners.join(', ')}] emitted and loaded back by slot and name, A50 PASS on both suppliers, the header ${head(asked.skeletonText)} identical with and without it`),
      'issue #1168: a consumer that ships the Spine files alone reads the stage there; a box nobody reads back, or one that moves the header the format defines, is not that',
    );
  }

  // PG07 — the mutant: the box moved, on each supplier's own source, fires A50 by name; the bone moved at setup fires the pose clause.
  {
    const probes: string[] = [];
    const said: string[] = [];
    const moveVertex = (json: { skins: Array<{ name: string; attachments: Record<string, Record<string, { vertices: number[] }>> }> }): void => {
      const box = json.skins.find((k) => k.name === 'default')?.attachments.stage?.stage;
      if (box !== undefined) box.vertices[2] += 1;
    };
    const skeletonMoved = JSON.parse(asked.skeletonText) as Parameters<typeof moveVertex>[0];
    moveVertex(skeletonMoved);
    // The twin: the same vertex moved in the document's own record, which the model side reads in place of the Spine text.
    const moveRecord = (doc: Record<string, unknown>): void => {
      const record = (doc as { skins: Array<{ name: string; attachments: Record<string, Record<string, { vertices: { xy: number[] } }>> }> }).skins.find((k) => k.name === 'default')?.attachments.stage?.stage;
      if (record !== undefined) record.vertices.xy[2] += 1;
    };
    const docMoved = JSON.parse(askedDoc) as Record<string, unknown>;
    moveRecord(docMoved);
    const spineMoved = linesOfCode(runtimeGate(asked, JSON.stringify(skeletonMoved), askedDoc, askDirs.outDir, { forge: moveRecord }), CODE);
    const modelMoved = linesOfCode(modelGate(`${JSON.stringify(docMoved, null, 2)}\n`, askDirs.outDir), CODE);
    if (!spineMoved.some((l) => l.startsWith(`  FAIL  ${CODE}`) && l.includes('vertex 1 is stored as'))) probes.push(`the box's second vertex one unit right came back ${JSON.stringify(spineMoved)} through spine-core`);
    if (JSON.stringify(modelMoved) !== JSON.stringify(spineMoved)) probes.push(`the same plant on the model's own document printed ${JSON.stringify(modelMoved)}`);
    said.push(spineMoved[0] ?? '(no line)');
    // The bone moved at setup: the stored corners still the stage, the posed box not.
    const skeletonShifted = JSON.parse(asked.skeletonText) as { bones: Array<Record<string, unknown>> };
    skeletonShifted.bones[0].x = 1;
    const shiftRoot = (doc: Record<string, unknown>): void => void ((doc as { bones: Array<Record<string, unknown>> }).bones[0].x = 1);
    const docShifted = JSON.parse(askedDoc) as Record<string, unknown>;
    shiftRoot(docShifted);
    const spineShifted = linesOfCode(runtimeGate(asked, JSON.stringify(skeletonShifted), askedDoc, askDirs.outDir, { forge: shiftRoot }), CODE);
    const modelShifted = linesOfCode(modelGate(`${JSON.stringify(docShifted, null, 2)}\n`, askDirs.outDir), CODE);
    if (!spineShifted.some((l) => l.startsWith(`  FAIL  ${CODE}`) && l.includes('at the setup pose'))) probes.push(`the root moved one unit at setup came back ${JSON.stringify(spineShifted)} through spine-core`);
    if (JSON.stringify(modelShifted) !== JSON.stringify(spineShifted)) probes.push(`the same plant on the model's own document printed ${JSON.stringify(modelShifted)}`);
    said.push(spineShifted[0] ?? '(no line)');
    const held = probes.length === 0;
    sayHere(
      'PG07_A_STAGE_BOX_MOVED_OR_POSED_ELSEWHERE_FAILS_A50_BY_NAME_ON_BOTH_SUPPLIERS',
      held,
      probeDetail(held, probes, said.map((l) => l.trim().slice(0, 220)).join(' | ')),
      'a gate nobody has seen fail is not a gate: the box is held to the stage on the data a consumer reads and on the pose it reads at setup, and both suppliers name the same vertex',
    );
  }

  // PG08 — a rig that does not ask: SKIP, never a pass, on both suppliers and with no document at all.
  {
    const lines = [
      linesOfCode(runtimeGate(plain, plain.skeletonText, plainDoc, plainDirs.outDir), CODE),
      linesOfCode(modelGate(plainDoc, plainDirs.outDir), CODE),
      linesOfCode(runtimeGate(asked, asked.skeletonText, undefined, askDirs.outDir), CODE),
    ];
    const want = `  SKIP  ${CODE}: ${SKIP_NO_STAGE_BOX}`;
    const off = lines.filter((l) => JSON.stringify(l) !== JSON.stringify([want]));
    sayHere(
      'PG08_A_RIG_THAT_ASKS_FOR_NO_STAGE_BOX_SKIPS_A50_NEVER_PASSES',
      off.length === 0,
      off.length === 0 ? `the rig without the field, on both suppliers, and the box's own skeleton with no document: ${want.trim().slice(0, 120)}…` : `printed ${JSON.stringify(lines)}`,
      'an assertion with nothing to measure reports SKIP: a rig that does not ask is unmeasured, not certified',
    );
  }

  // PG09 — every refusal names the field, before any slot is built.
  {
    const cases: Array<[string, ProbeDirs, string]> = [
      ['a slot the rig does not declare', writeStageBoxProbe(true, (rig) => void (rig.skeleton.stageBox = { slot: 'nowhere', attachment: 'stage' })), 'slot "nowhere" is not one the rig declares'],
      ['a slot on a bone below the root', writeStageBoxProbe(true, (rig) => void (rig.slots[2].bone = 'block')), 'which is not the root'],
      ['a root that states a setup transform', writeStageBoxProbe(true, (rig) => void (rig.bones[0].rotation = 90)), 'states a setup transform (rotation 90)'],
      ['a slot something else fills', writeStageBoxProbe(true, (rig) => void (rig.skeleton.stageBox = { slot: 'marker', attachment: 'stage' })), 'is also filled by'],
      ['no attachment name', writeStageBoxProbe(true, (rig) => void (rig.skeleton.stageBox = { slot: 'stage' })), 'states no "attachment"'],
      ['a stage declared absent', writeStageBoxProbe(true, (rig) => void Object.assign(rig.skeleton, { width: null, height: null })), 'declares no stage (width: null, height: null) — a box around nothing'],
    ];
    const missed: string[] = [];
    const named: string[] = [];
    for (const [label, dirs, expected] of cases) {
      const message = refusal(dirs, motion);
      if (message === null || !message.includes(expected) || !message.includes('stageBox')) missed.push(`${label}: ${message === null ? 'the compile went through' : `refused with: ${message.slice(0, 200)}`}`);
      else named.push(label);
    }
    sayHere(
      'PG09_A_STAGE_BOX_BUILD_COULD_NOT_HOLD_IS_REFUSED_NAMING_THE_FIELD',
      missed.length === 0,
      probeDetail(missed.length === 0, missed, `${named.length} refusal(s), each naming skeleton.stageBox: ${named.join('; ')}`),
      'the compiler never invents a value: a box on a moving bone, in a shared slot or around no stage would be a number nobody can reason about',
    );
  }
}
