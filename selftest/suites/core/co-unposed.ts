import { probeDetail } from '../../support/report.ts';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import {
  type BoneRow,
  compareDumps,
  ORACLE_DEFAULT_SAMPLES,
  coreDump,
  type OracleDocument,
  ORACLE_RAW_SPEC,
  compareUnposed,
  oracleMain,
  unposedOf,
} from '../../../tools/pose_oracle.ts';
import { readModel, underSkin } from '../../../src/core/index.ts';
import { historyTaint } from '../../../src/core/constraints.ts';
import { type runCcUnposed } from './cc-unposed.ts';
import { type runCd } from './cd.ts';
import { type CoreContext } from './context.ts';

export function runCoUnposed(
  { parent, work, say }: CoreContext,
  { signedOf, unposedPair }: ReturnType<typeof runCcUnposed>,
  { remainderSpine }: ReturnType<typeof runCd>,
): void {

  // --- CO20: pose_oracle unposed compares the bones compare leaves out, to the bit and the sign of zero (issue #979) --
  if (parent) {
    const probes: string[] = [];
    const row = (name: string, v: number[], active: 0 | 1, parent: string | null): BoneRow => [name, v[0], v[1], v[2], v[3], v[4], v[5], active, parent];
    const docOf = (bones: BoneRow[]): OracleDocument => ({ spec: ORACLE_RAW_SPEC, dumper: 'hand', source: { spine: null, hash: null }, options: signedOf('default'), bones: bones.map((b) => b[0]), slots: [], skins: ['default'], constraints: [], physics: [], paths: [], pathAttachments: [], setup: { bones, slots: [], drawOrder: [], attachments: [], clips: [], clipped: [], uvs: [] }, animations: [] });
    const posed = row('root', [0, 0, 1, 0, 0, 1], 1, null);
    const a = docOf([posed, row('arm', [0, 0, 0, 0, 0, 0], 0, 'root'), row('hand', [0, 0, 0, -0, 0, -0], 1, 'arm')]);
    const b = docOf([posed, row('arm', [0, 0, 0, 0, 0, 0], 0, 'root'), row('hand', [0, 0, 0, 0, 0, 0], 1, 'arm')]);
    // What `compare` reads of the pair: nothing — both unposed bones are ill-conditioned — and the documents' JSON spells -0 as 0.
    if (!compareDumps(a, b, { xy: 0, m: 0 }).identical) probes.push('compare found the planted -0, so the instrument would not be needed');
    if (JSON.stringify(a) !== JSON.stringify(b)) probes.push('the two documents\' JSON differ, so a written document would carry the sign');
    const u = compareUnposed(a, b);
    if (u.findings.length !== 1 || !u.findings[0].includes('bone "hand"') || !u.findings[0].includes('-0')) probes.push(`the unposed reading of a -0 against a 0 found ${JSON.stringify(u.findings)}`);
    if (compareUnposed(a, a).findings.length !== 0) probes.push('the unposed reading of a document against itself found a difference');
    // A fresh reading disagreeing with the sequential one on `hand`: HISTORY, compared with nothing — neither IDENTICAL-by-agreement nor DIFF.
    const h = compareUnposed(a, b, b);
    if (h.history !== 1 || h.findings.length !== 0 || h.boneSamples !== 1) probes.push(`a -0 the runtime's fresh reading does not share read ${h.history} HISTORY, ${h.findings.length} DIFF over ${h.boneSamples} compared, not 1, 0 and 1`);
    const unposedNames = [...unposedOf(a.setup.bones ?? [])].join(',');
    if (unposedNames !== 'arm,hand') probes.push(`the unposed bones read [${unposedNames}], not the inactive "arm" and "hand" below it (flagged active)`);
    // The command on a build: IDENTICAL where the core reproduces spine-core, a refusal (exit 2) where no bone is unposed.
    const lines: string[] = [];
    const run = (args: string[]): number => oracleMain(args, (l) => lines.push(l), (l) => lines.push(l));
    const pair = unposedPair([{ type: 'ik', name: 'k', bones: ['hand'], target: 't' }]);
    const dir = join(work, 'co20');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'skeleton.json'), pair.spine);
    writeFileSync(join(dir, 'skeleton.atlas'), pair.atlas);
    writeFileSync(join(dir, MODEL_DOCUMENT_FILE), pair.model);
    const same = run(['unposed', dir, '--skin', 'default']);
    if (same !== 0 || !lines.some((l) => l.startsWith('IDENTICAL — ') && l.includes('signed zeros included'))) probes.push(`unposed --skin default exited ${same}: ${lines.slice(-1)[0]}`);
    lines.length = 0;
    const none = run(['unposed', dir, '--skin', 'extra']);
    if (none !== 2 || !lines.some((l) => l.includes('nothing to compare, which is not a pass'))) probes.push(`unposed --skin extra, which poses every bone, exited ${none}: ${lines.slice(-1)[0]}`);
    lines.length = 0;
    rmSync(join(dir, MODEL_DOCUMENT_FILE));
    const bare = run(['unposed', dir, '--skin', 'default']);
    if (bare !== 2 || !lines.some((l) => l.includes('has no skeleton.model.json'))) probes.push(`unposed on a build with no model document exited ${bare}: ${lines.slice(-1)[0]}`);
    // A two-bone ik naming the inactive "arm": the runtime's two readings disagree on "hand" and "tip" at some samples — HISTORY by name, exit 0 — and agree at the rest, where the core is held.
    lines.length = 0;
    const histPair = unposedPair([{ type: 'ik', name: 'k', bones: ['arm', 'hand'], target: 't' }]);
    const histDir = join(work, 'co20-history');
    mkdirSync(histDir, { recursive: true });
    writeFileSync(join(histDir, 'skeleton.json'), histPair.spine);
    writeFileSync(join(histDir, 'skeleton.atlas'), histPair.atlas);
    writeFileSync(join(histDir, MODEL_DOCUMENT_FILE), histPair.model);
    const hist = run(['unposed', histDir, '--skin', 'default']);
    const histLine = lines.find((l) => l.includes('HISTORY ik/k on inactive arm: the runtime\'s value depends on the previous pass — sequential vs fresh differ at ')) ?? '';
    const verdict = lines.find((l) => l.startsWith('IDENTICAL — ')) ?? '';
    const counted = /; (\d+) HISTORY bone-sample\(s\)/.exec(verdict);
    if (hist !== 0 || histLine === '' || counted === null || Number(counted[1]) === 0) probes.push(`unposed on a two-bone ik naming the inactive arm exited ${hist}, HISTORY line ${JSON.stringify(histLine)}, verdict ${JSON.stringify(verdict)}`);
    // Planted: the ik left unapplied, so the core writes another value where the runtime's two readings agree — DIFF, not folded into HISTORY.
    const histOptions = signedOf('default', 'none', ORACLE_DEFAULT_SAMPLES);
    const planted = compareUnposed(remainderSpine(histPair, histOptions), coreDump(readModel(histPair.model, 'the co20 probe'), histOptions, { solver: { ikOverInactiveFresh: false } }), remainderSpine(histPair, { ...histOptions, fresh: true }));
    if (planted.findings.length === 0) probes.push('the ik left unapplied, planted, read no DIFF where the runtime\'s two readings agree');
    // Under the step no fresh reading is taken: the same probe's differing bone-samples are HISTORY by the writer's taint, exit 0.
    lines.length = 0;
    const stepped = run(['unposed', histDir, '--skin', 'default', '--physics', 'step', '--dt', '1/60']);
    const taintLine = lines.find((l) => l.includes('HISTORY (by the writer\'s taint; no fresh reading under the step) ik/k on inactive arm: ')) ?? '';
    const steppedVerdict = lines.find((l) => l.startsWith('IDENTICAL — ')) ?? '';
    const byTaint = /and (\d+) by a writer's taint \(the step\)/.exec(steppedVerdict);
    if (stepped !== 0 || taintLine === '' || byTaint === null || Number(byTaint[1]) === 0) probes.push(`unposed --physics step on the two-bone ik naming the inactive arm exited ${stepped}, by-taint line ${JSON.stringify(taintLine)}, verdict ${JSON.stringify(steppedVerdict)}`);
    // Planted under the step: a bone no writer into an inactive bone reaches ("side", under a one-bone ik of its own) posed wrong — DIFF, not HISTORY.
    const untainted = unposedPair([{ type: 'ik', name: 'k', bones: ['arm', 'hand'], target: 't' }, { type: 'ik', name: 's', bones: ['side'], target: 't' }]);
    const stepOptions = signedOf('default', 'step', ORACLE_DEFAULT_SAMPLES);
    const untaintedModel = readModel(untainted.model, 'the co20 probe');
    const taintOf = new Map([...historyTaint(underSkin(untaintedModel, 'default')).tainted].map(([bone, w]) => [bone, `${w.kind}/${w.name} on inactive ${w.inactive}`]));
    const stepPlant = compareUnposed(remainderSpine(untainted, stepOptions), coreDump(untaintedModel, stepOptions, { solver: { ikCollapsedDet: -1 } }), null, taintOf);
    if (taintOf.has('side') || !stepPlant.findings.some((f) => f.includes('bone "side"'))) probes.push(`a stepped wrong value on the untainted "side", planted, read ${stepPlant.findings.length} DIFF (${stepPlant.findings.slice(0, 1).join('')}) with "side" ${taintOf.has('side') ? 'in' : 'outside'} the taint`);
    const ok = probes.length === 0;
    say(
      'CO20_POSE_ORACLE_UNPOSED_COMPARES_THE_BONES_COMPARE_LEAVES_OUT_TO_THE_BIT_AND_THE_SIGN_OF_ZERO',
      ok,
      probeDetail(ok, probes, 'two hand-made documents differing only by a -0 in an unposed bone\'s matrix: compare IDENTICAL on them and their JSON byte-equal, the unposed reading naming the bone and the -0; the unposed bones read as the inactive bone and the active one below it; a fresh reading disagreeing on that bone makes it HISTORY, compared with nothing; on a build, the command IDENTICAL under a skin leaving a bone unposed, and refused by name (exit 2) under one posing every bone and on a build with no model document; a two-bone ik naming the inactive bone exit 0 with its HISTORY line and count, and the same ik left unapplied in the core, planted, DIFF where the runtime\'s two readings agree; under --physics step, where no fresh reading is taken, the same probe exit 0 with its by-taint HISTORY line and count, and a wrong value planted on a bone outside the taint still DIFF'),
      'issue #979: compare excludes every unposed bone by the ill-conditioned rule and a document spells -0 as 0, so the gate that holds the core to spine-core on those bones had to be built before the rule could be measured',
    );
  }
}
