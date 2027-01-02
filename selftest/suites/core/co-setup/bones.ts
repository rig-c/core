import { FORGED_SPINE_SHA256 } from '../../../support/model-document-forgery.ts';
import { probeDetail } from '../../../support/report.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UNSTATED_REFERENCE_SCALE } from '../../../../src/emit_spine.ts';
import { MODEL_DOCUMENT_FILE } from '../../../../src/model.ts';
import {
  compareDumps,
  coreDump,
  dumpSkeleton,
  loadOracleData,
  type OracleOptions,
} from '../../../../tools/pose_oracle.ts';
import { readModel, type SetupEvaluator } from '../../../../src/core/index.ts';
import { gateBuilt, gateVerdict, reachLines, type BuiltRow } from '../../../../tools/core_gate.ts';
import { ADMITTED_CONSTRAINT_KINDS } from '../../../../src/core/constraints.ts';
import { type CoreInheritMode } from '../../../../src/core/world.ts';
import { type CoreContext } from '../context.ts';

export type CoSetupBonesExtras = {
  compared: CoreContext['rows'];
  usesMode: (row: BuiltRow, mode: CoreInheritMode) => boolean;
  planted: (mode: CoreInheritMode) => SetupEvaluator;
};

export function runCoSetupBones(
  { parent, rows, built, LATER_WORDS, say, examplesHole, unit }: CoreContext,
  { compared, usesMode, planted }: CoSetupBonesExtras,
): void {
  // --- CO06: every recipe without a constraint poses as spine-core does ------
  if (parent) {
    const probes: string[] = [];
    for (const r of rows) {
      const bones = r.blocks?.['setup.bones'];
      if (bones === undefined || bones.verdict === 'DIFF') probes.push(`${r.name}: setup.bones ${bones?.verdict ?? r.verdict} — ${bones?.why ?? r.why}`);
      if (bones?.verdict === 'IDENTICAL' && (r.worstXy !== 0 || r.worstM !== 0 || r.boneSamples === 0)) probes.push(`${r.name}: IDENTICAL within tolerance but not exact (Δxy ${r.worstXy}, Δabcd ${r.worstM}) or over no bone`);
    }
    for (const b of built) {
      const row = rows.find((r) => r.name === b.name);
      const path = join(b.out, MODEL_DOCUMENT_FILE);
      if (row === undefined || !existsSync(path)) continue;
      // Since issue #938 the core poses ik, transform, path, physics and slider constraints; a row is skipped exactly when it declares a later kind (LATER_KINDS — none is left since the path cut).
      const declares = readModel(readFileSync(path, 'utf8')).constraints.some((c) => !ADMITTED_CONSTRAINT_KINDS.includes(c.kind));
      if (declares !== (row.blocks?.['setup.bones'].verdict === 'SKIP')) probes.push(`${b.name}: ${declares ? `declares ${LATER_WORDS} and was not skipped` : 'declares none of those and was skipped'}`);
    }
    if (compared.length === 0) probes.push('no row was compared, so the gate held nothing');
    const verdict = gateVerdict(rows);
    const held = probes.length === 0;
    say(
      'CO06_EVERY_RECIPE_WITHOUT_A_CONSTRAINT_POSES_ITS_SETUP_BONES_AS_SPINE_CORE_DOES',
      held,
      probeDetail(held, probes, `${verdict.line}: ${compared.reduce((s, r) => s + r.boneSamples, 0)} bone-sample(s) over ${compared.length} row(s), every one exact (worst Δ 0), and the skipped rows exactly the ones declaring ${LATER_WORDS}, each naming its kinds`),
      'issue #925, the first construct of #380 §5 admitted: the core\'s own evaluator (`src/core/world.ts`), written from measurement, against spine-core\'s dump of the same build on every recipe the tree generates. The runtime poses a setup with its constraints applied: since issue #938 the ik, transform, path, physics and slider constraints are posed too (the CC, CP and CQ controls), and a rig declaring a kind left to a later cut — none is left — would not be judged here',
    );
    if (examplesHole !== null) console.log(`          ⚠️ ${examplesHole} — only the gallery rows ran`);
    for (const line of reachLines(rows)) if (line.startsWith('  HOLE')) console.log(`          ⚠️ HOLE:${line.slice('  HOLE'.length)}`);
  }

  // --- CO07: a hand-written probe poses all five modes and the skin rule as spine-core does --
  if (parent) {
    const probes: string[] = [];
    const MODES: readonly CoreInheritMode[] = ['normal', 'onlyTranslation', 'noRotationOrReflection', 'noScale', 'noScaleOrReflection'];
    // Four parents, each a different thing to inherit — a rotation with scale and shear, a reflection on x,
    // a reflection on y with shear, a quarter turn — and under each a child in every mode.
    const parents = [
      { name: 'turned', rotation: 30, scaleX: 1.5, scaleY: 0.75, shearX: 10, shearY: -5, x: 40, y: 12 },
      { name: 'mirrored', rotation: 20, scaleX: -1.25, x: -30, y: 8 },
      { name: 'flipped', rotation: -45, scaleY: -0.8, shearY: 25, x: 10, y: -20 },
      { name: 'quarter', rotation: 90, x: 0, y: 50 },
    ];
    const bones: Array<Record<string, unknown>> = [{ name: 'root', rotation: 10, x: 5, y: -3 }];
    for (const p of parents) {
      bones.push({ ...p, parent: 'root' });
      for (const mode of MODES) {
        bones.push({ name: `${p.name}.${mode}`, parent: p.name, x: 12.5, y: -7.25, rotation: 33, scaleX: 0.9, shearX: 7, ...(mode === 'normal' ? {} : { inherit: mode }) });
      }
    }
    // The skin rule: a skin-required bone a skin names, a skin-required parent of one, one no skin names, and a bone under that one.
    bones.push({ name: 'req.parent', parent: 'root', skin: true }, { name: 'req.leaf', parent: 'req.parent', skin: true }, { name: 'req.named', parent: 'root', skin: true });
    bones.push({ name: 'req.unnamed', parent: 'root', skin: true }, { name: 'free.under', parent: 'req.unnamed' });
    const skinBones = ['req.leaf', 'req.named'];
    const skeletonText = JSON.stringify({ skeleton: { spine: '4.3.13' }, bones, slots: [], skins: [{ name: 'default' }, { name: 'extra', bones: skinBones }], animations: {} });
    const modelText = JSON.stringify({
      spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE,
      bones: bones.map(({ inherit, skin, ...b }) => ({ ...b, ...(inherit === undefined ? {} : { inheritMode: inherit }), ...(skin === undefined ? {} : { skinRequired: skin }) })),
      slots: [],
      skins: [{ name: 'default', bones: [], constraints: {}, attachments: {} }, { name: 'extra', bones: skinBones, constraints: {}, attachments: {} }],
      constraints: [], events: [], animations: [], images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
    });
    const options: OracleOptions = { phase: 'grid', samples: 1, skin: 'all', physics: 'none', dt: null };
    const spine = dumpSkeleton(loadOracleData(skeletonText, '', 'the probe'), options);
    const probeModel = readModel(modelText, 'the probe');
    const c = compareDumps(spine, coreDump(probeModel, options), { xy: 0, m: 0 });
    // The inactive bone and the bone under it are all zeros in both dumps, so the ill-conditioned rule excludes
    // exactly those two from `compare`; their rows are held to each other directly instead.
    const coreRows = new Map((coreDump(probeModel, options).setup.bones ?? []).map((b) => [b[0], b]));
    if (!c.identical || c.boneSamples !== bones.length - 2 || c.excluded !== 2) probes.push(`the probe read ${c.identical ? 'IDENTICAL' : `DIFF (${c.first})`} over ${c.boneSamples} of ${bones.length} bone(s), ${c.excluded} excluded`);
    for (const name of ['req.unnamed', 'free.under']) {
      const theirs = spine.setup.bones.find((b) => b[0] === name);
      if (JSON.stringify(theirs) !== JSON.stringify(coreRows.get(name)) || theirs?.slice(1, 7).some((v) => v !== 0)) probes.push(`${name}: spine-core ${JSON.stringify(theirs)}, the core ${JSON.stringify(coreRows.get(name))}, not both all zeros`);
    }
    const activity = Object.fromEntries(spine.setup.bones.filter((b) => b[0].includes('.') && !MODES.some((m) => b[0].endsWith(`.${m}`))).map((b) => [b[0], b[7]]));
    const expected = { 'req.parent': 1, 'req.leaf': 1, 'req.named': 1, 'req.unnamed': 0, 'free.under': 1 };
    if (JSON.stringify(activity) !== JSON.stringify(expected)) probes.push(`spine-core's activity is ${JSON.stringify(activity)}, not the measured rule's ${JSON.stringify(expected)}`);
    // Each mode's plant turns the probe red at that mode's first bone.
    for (const mode of MODES) {
      const p = compareDumps(spine, coreDump(probeModel, options, { evaluate: planted(mode) }), { xy: 0, m: 0 });
      const named = /bone "([^"]+)"/.exec(p.first ?? '')?.[1];
      const namedMode = bones.find((b) => b.name === named)?.inherit ?? (named === undefined || named === 'root' ? undefined : 'normal');
      if (p.identical || namedMode !== mode) probes.push(`the ${mode} plant read ${p.identical ? 'IDENTICAL' : p.first}`);
    }
    const held = probes.length === 0;
    say(
      'CO07_A_HAND_WRITTEN_PROBE_POSES_ALL_FIVE_MODES_AND_THE_SKIN_RULE_AS_SPINE_CORE_DOES',
      held,
      probeDetail(held, probes, `${bones.length} bones — every mode under a scaled and sheared parent, a parent reflected on x, one reflected on y with shear, and a quarter turn — exact at tolerance 0 against spine-core under --skin all, the skin-required rule included (a bone a skin names and its skin-required parent active, one no skin names inactive and unposed — all zeros in both dumps — and a bone under that one active and posed from those zeros); each mode's plant named at its first bone`),
      'issue #925: the corpus reaches noScale only on a rig with constraints and noScaleOrReflection on none, and no recipe has a skin-required bone, so these are held on a skeleton written here and posed by the runtime. Under --skin all every skin is applied at once: a skin-required bone is active exactly when some skin names it or a bone below it',
    );
  }

  // --- CO08: one mode's sign flipped in a copy of the evaluator turns exactly the rows using it red --
  unit('CO08', () => {
    const probes: string[] = [];
    const reached: string[] = [];
    const MODES: readonly CoreInheritMode[] = ['normal', 'onlyTranslation', 'noRotationOrReflection', 'noScale', 'noScaleOrReflection'];
    const holes: string[] = [];
    for (const mode of MODES) {
      const using = built.filter((b) => compared.some((r) => r.name === b.name) && usesMode(b, mode)).map((b) => b.name);
      if (using.length === 0) {
        holes.push(mode);
        continue;
      }
      const red = gateBuilt(built.filter((b) => compared.some((r) => r.name === b.name)), { evaluate: planted(mode) });
      const turned = red.filter((r) => r.verdict === 'DIFF').map((r) => r.name);
      if (JSON.stringify(turned) !== JSON.stringify(using)) probes.push(`the ${mode} plant turned [${turned.join(', ')}] red; the rows using it are [${using.join(', ')}]`);
      reached.push(`${mode} ${turned.length}/${compared.length}`);
    }
    const held = probes.length === 0 && reached.length > 0;
    say(
      'CO08_ONE_MODES_SIGN_FLIPPED_IN_A_COPY_OF_THE_EVALUATOR_TURNS_EXACTLY_THE_ROWS_USING_IT_RED',
      held,
      probeDetail(held, reached.length === 0 ? [...probes, 'no mode is used by a compared row'] : probes, `the y axis turned over for one mode at a time, in a copy passed as the evaluator: rows red of those compared — ${reached.join(', ')} — exactly the rows with a bone in that mode, each named`),
      'issue #925\'s positive control: a gate nobody has seen fail is not a gate, and a plant that reddened every row would not show the gate reads the mode at all',
    );
    for (const mode of holes) console.log(`          ⚠️ HOLE: no compared recipe has a bone in ${mode}, so its plant has no corpus row to turn red — CO07's probe is the only reading of it`);
  });
}
