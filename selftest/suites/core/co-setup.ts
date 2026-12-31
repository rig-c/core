import { FORGED_SPINE_SHA256 } from '../../support/model-document-forgery.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { srcPopulation } from '../../support/core-source-scan.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { runCli } from '../../support/run-cli.ts';
import { coreRefusal } from '../../support/model-probes.ts';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { UNSTATED_REFERENCE_SCALE } from '../../../src/emit_spine.ts';
import { MODEL_DOCUMENT_FILE, type ModelSlot } from '../../../src/model.ts';
import { Plate } from '../../../tools/plate.ts';
import {
  compareDumps,
  dumpSkeleton,
  loadOracleData,
  type OracleDump,
  type OracleOptions,
  coreDump,
  type OracleDocument,
} from '../../../tools/pose_oracle.ts';
import {
  NOT_ADMITTED,
  poseSetup,
  readColour,
  readModel,
  shownAttachment,
  type CompiledDocument,
  type SetupEvaluator,
  type CorePlant,
  type ShownResolution,
} from '../../../src/core/index.ts';
import {
  compiledDeformedWorldVertices,
  compiledWeightedOf,
  compiledWorldVertices,
  compileWeightedVertices,
  deformedWorldVertices,
  EXACT_COORDS,
  regionCorners,
  worldVertices,
  type CompiledWeightedVertices,
  type VertexPoser,
  type WeightedVertices as CoreWeightedVertices,
} from '../../../src/core/vertices.ts';
import {
  attachmentReachLines,
  gateBuild,
  gateBuilt,
  gateVerdict,
  reachLines,
  slotCensusOf,
  slotReachLines,
  type BuiltRow,
} from '../../../tools/core_gate.ts';
import { type CoreInheritMode, type CoreWorld } from '../../../src/core/world.ts';
import { ADMITTED_CONSTRAINT_KINDS } from '../../../src/core/constraints.ts';
import { rowFormingCalls } from './co-read.ts';
import { type CoreContext } from './context.ts';

export function runCoSetup(
  { parent, rows, built, LATER_WORDS, say, examplesHole, unit, buildProblems, free, NOTHING_HELD, work, root, BONE_POSER_MODULE, WALK_MODULES }: CoreContext,
  { compared, usesMode, planted }: {
    compared: CoreContext['rows'];
    usesMode: (row: BuiltRow, mode: CoreInheritMode) => boolean;
    planted: (mode: CoreInheritMode) => SetupEvaluator;
  },
) {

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

  // --- CO09: readModel reads the slot records and refuses each plant by name --
  if (parent) {
    const probes: string[] = [...buildProblems];
    let count = 0;
    if (free !== null) {
      type Doc = Record<string, unknown> & {
        slots: Array<Record<string, unknown>>;
        skins: Array<{ attachments: Record<string, Record<string, Record<string, unknown>>> }>;
        animations: Array<{ slots: Array<{ name: string }> }>;
        constraints: Array<Record<string, unknown>>;
      };
      const plant = (edit: (doc: Doc) => void): string => {
        const copy = JSON.parse(free.text) as Doc;
        edit(copy);
        return JSON.stringify(copy);
      };
      const firstTable = (d: Doc): Record<string, Record<string, unknown>> => Object.values(d.skins[0].attachments)[0];
      const plants: Array<[string, string, string[]]> = [
        ['a colour with a leading #', plant((d) => (d.slots[0].color = '#ff0000ff')), ['color is "#ff0000ff", not six or eight hex digits']],
        ['a dark colour that is not hex', plant((d) => (d.slots[0].dark = 'zz0000')), ['dark is "zz0000", not six or eight hex digits']],
        ['a colour of seven digits', plant((d) => (d.slots[0].color = 'ff80004')), ['color is "ff80004"']],
        ['a skin table naming no slot', plant((d) => (d.skins[0].attachments.nowhere = {})), ['attachments["nowhere"]: "nowhere" is not a slot of this document']],
        ['a record of no kind', plant((d) => (Object.values(firstTable(d))[0].kind = 'sprite')), ['kind is "sprite", none of']],
        ['a field the record\'s kind does not write', plant((d) => {
          const record = Object.values(firstTable(d))[0];
          record.drawOrder = 1;
        }), ['field "drawOrder" is not one this reader knows']],
        ['a record name that is not a string', plant((d) => (Object.values(firstTable(d))[0].name = 7)), ['name is 7, not a non-empty string']],
        ['an animation keying no slot', plant((d) => d.animations[0].slots.push({ name: 'nowhere' })), ['"nowhere" is not a slot of this document']],
        ['a slider applying no animation', plant((d) => d.constraints.push({ kind: 'slider', name: 'planted', declaredIn: 'rig', animation: 'none' })), ['a slider\'s animation is "none", not an animation of this document']],
      ];
      for (const [label, text, expected] of plants) {
        count++;
        const refusal = coreRefusal(text);
        if (!expected.every((e) => refusal.includes(e))) probes.push(`${label}: ${refusal === '' ? 'read' : `refused as "${refusal}"`}, not naming ${expected.map((e) => JSON.stringify(e)).join(' and ')}`);
      }
      const spellings = coreRefusal(plant((d) => {
        d.slots[0].color = 'FF8000';
        d.slots[0].dark = '10203040';
      }));
      if (spellings !== '') probes.push(`six upper-case digits of colour and eight of dark colour, both measured spellings, were refused: ${spellings}`);
      if (free.model.skins.every((s) => Object.keys(s.attachments).length === 0)) probes.push(`${free.name}'s skins were read with no attachment table`);
    }
    const ok = probes.length === 0;
    say(
      'CO09_READ_MODEL_READS_THE_SLOT_RECORDS_AND_REFUSES_EACH_PLANT_BY_NAME',
      ok,
      probeDetail(ok, probes, `${free?.name}'s document read with its skins' attachment tables; ${count} plants — a colour with a #, a dark colour not hex, seven digits, a table naming no slot, a record of no kind, a field its kind does not write, a record name that is not a string, an animation keying no slot, a slider applying no animation — each refused naming its path; six upper-case digits of colour and eight of dark colour read${NOTHING_HELD}`),
      'issue #928: the slots read colours, skins\' tables and which slots a slider\'s animation keys, so the reader holds those records to what the writer writes; a colour spelled any other way than six or eight hex digits is refused, because the runtime was measured to read such a spelling as something that is not a colour',
    );
  }

  // Slot rows judged alone at tolerance 0: the spine-core dump against the core's with the bones, attachments and clips left out.
  const slotsAlone = (spine: OracleDump, core: OracleDocument): ReturnType<typeof compareDumps> => {
    const others = ['setup.bones', 'setup.attachments', 'setup.clips'];
    const absent: Array<[string, string]> = [...(core.absent ?? []).filter((x) => !others.includes(x[0])), ...others.map((b): [string, string] => [b, 'left out to judge the slots alone'])];
    return compareDumps(spine, { ...core, absent, setup: { ...core.setup, bones: null, attachments: null, clips: null } }, { xy: 0, m: 0 });
  };
  const ONE: OracleOptions = { phase: 'grid', samples: 1, skin: 'all', physics: 'none', dt: null };
  const slotCompared = rows.filter((r) => r.blocks !== null && r.blocks['setup.slots'].verdict !== 'SKIP');

  // --- CO10: every recipe poses its setup slots as spine-core does, the constrained ones included --
  if (parent) {
    const probes: string[] = [];
    let exact = 0;
    let constrained = 0;
    for (const r of rows) {
      const v = r.blocks?.['setup.slots'];
      if (v === undefined || v.verdict === 'DIFF') probes.push(`${r.name}: setup.slots ${v?.verdict ?? r.verdict} — ${v?.why ?? r.why}`);
    }
    for (const b of built) {
      const row = rows.find((r) => r.name === b.name);
      const path = join(b.out, MODEL_DOCUMENT_FILE);
      if (row === undefined || row.blocks === null || !existsSync(path)) continue;
      const text = readFileSync(path, 'utf8');
      const census = slotCensusOf(text);
      // Since issue #938 a slider keying a slot is posed; its slots are left out only where the bones its time is read from are.
      const byConstruct = (census.sliderKeysSlot > 0 && row.blocks['setup.bones'].verdict === 'SKIP') || census.conflicting > 0;
      const skipped = row.blocks['setup.slots'].verdict === 'SKIP';
      if (byConstruct !== skipped) probes.push(`${b.name}: ${byConstruct ? 'skins disagree over a placeholder, or a slider keys a slot on a row whose bones are skipped, and the slots were not skipped' : 'the slots were skipped with neither skins disagreeing nor a slider keying a slot on a row whose bones are skipped'} (${row.blocks['setup.slots'].why})`);
      if (skipped) continue;
      const model = readModel(text, path);
      if (row.slotRows !== model.slots.length) probes.push(`${b.name}: ${row.slotRows} slot row(s) compared of ${model.slots.length}`);
      if (model.constraints.length > 0) constrained++;
      // The gate reads at the default tolerance; the slots are held here at 0 as well.
      const spine = dumpSkeleton(loadOracleData(readFileSync(join(b.out, 'skeleton.json'), 'utf8'), readFileSync(join(b.out, 'skeleton.atlas'), 'utf8'), b.out), ONE);
      const c = slotsAlone(spine, coreDump(model, ONE));
      if (c.identical) exact++;
      else probes.push(`${b.name}: setup.slots at tolerance 0 — ${c.first}`);
    }
    if (slotCompared.length === 0) probes.push('no row\'s setup.slots was compared, so the gate held nothing');
    if (constrained === 0) probes.push('no row declaring a constraint had its slots compared, so the claim that ik, transform, path and physics leave the slots alone held nothing');
    const held = probes.length === 0;
    say(
      'CO10_EVERY_RECIPE_POSES_ITS_SETUP_SLOTS_AS_SPINE_CORE_DOES_THE_CONSTRAINED_ONES_INCLUDED',
      held,
      probeDetail(held, probes, `${gateVerdict(rows).line}: ${slotCompared.reduce((s, r) => s + r.slotRows, 0)} slot row(s) over ${slotCompared.length} recipe(s), exact at tolerance 0 on ${exact}, ${constrained} of them declaring a constraint; the skipped rows exactly the ones where skins disagree or a slider keys a slot on a row whose bones are skipped, each naming it`),
      'issue #928, the second construct of #380 §5 admitted: every slot\'s attachment, colour, dark colour and region path at the setup pose under --skin all, against spine-core\'s dump of the same build. An ik, transform, path or physics constraint moves bones and not slots, so a constrained recipe is judged here; a slider applies an animation, and since issue #938 the core applies it to the slots too (CO13, CQ05)',
    );
    for (const line of slotReachLines(rows)) if (line.startsWith('  HOLE')) console.log(`          ⚠️ HOLE:${line.slice('  HOLE'.length)}`);
  }

  /** A `rigc-compiled/1` document from its bones, slots, skins, constraints and animations, every other section empty. */
  const modelOf = (parts: { bones: unknown[]; slots: unknown[]; skins: unknown[]; constraints?: unknown[]; animations?: unknown[] }): string =>
    JSON.stringify({
      spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE, bones: parts.bones, slots: parts.slots, skins: parts.skins, constraints: parts.constraints ?? [], events: [], animations: parts.animations ?? [],
      images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
    });
  /** The rectangle `atlasOf` gives every region, as the model states it (issue #935). */
  const UNTRIMMED4 = { width: 4, height: 4, offsetX: 0, offsetY: 0, originalWidth: 4, originalHeight: 4 };
  /** An atlas text of 4x4 regions of the given names on one page. */
  const atlasOf = (regions: readonly string[]): string => `page.png\n\tsize: 64, 64\n${regions.map((n) => `${n}\n\tbounds: 0, 0, 4, 4\n`).join('')}`;
  /** The core's slot resolution, planted: the placeholder looked up in the model's FIRST skin alone. */
  const firstSkinOnly = (doc: CompiledDocument, slot: ModelSlot): ShownResolution => {
    const skin = doc.skins[0];
    const record = slot.setup === null || skin === undefined ? undefined : skin.attachments[slot.name]?.[slot.setup];
    return record === undefined ? null : { skin: skin.name, placeholder: slot.setup as string, record };
  };
  /** The planted rule the file-order measurement rejects: the LAST skin in the MODEL's order that fills the placeholder, no agreement check. */
  const lastInModelOrder = (doc: CompiledDocument, slot: ModelSlot): ShownResolution => {
    if (slot.setup === null) return null;
    const filling = doc.skins.filter((k) => k.attachments[slot.name]?.[slot.setup as string] !== undefined);
    const skin = filling[filling.length - 1];
    return skin === undefined ? null : { skin: skin.name, placeholder: slot.setup, record: skin.attachments[slot.name][slot.setup] };
  };
  /** The core's colour reading, planted: the red channel over 256 rather than 255. */
  const redOver256 = (hex: string): [number, number, number, number] => {
    const [, g, b, a] = readColour(hex);
    return [Number.parseInt(hex.slice(0, 2), 16) / 256, g, b, a];
  };
  const hex2 = (v: number): string => (v % 256).toString(16).padStart(2, '0');

  // --- CO11: a hand-written probe poses the skin rule, the colours and the paths as spine-core does --
  if (parent) {
    const probes: string[] = [];
    // One table, written once as the Spine file and once as the model: per slot its bone, setup placeholder,
    // colours, and per skin the record filling it (Spine keys; the model's are derived below).
    type Rec = { kind: 'region' | 'mesh' | 'linkedmesh' | 'boundingbox' | 'clipping' | 'path'; name?: string; path?: string; color?: string; sequence?: { count: number; start: number } };
    type Row = { slot: string; bone?: string; setup: string | null; color?: string; dark?: string; fill: Record<string, Record<string, Rec>> };
    const table: Row[] = [
      { slot: 'nullSetup', setup: null, fill: { default: { r: { kind: 'region' } } } },
      { slot: 'defaultOnly', setup: 'r', fill: { default: { r: { kind: 'region' } } } },
      { slot: 'namedOnly', setup: 'p', fill: { s1: { p: { kind: 'region', name: 'r' } } } },
      { slot: 'agreeing', setup: 'p', fill: { s1: { p: { kind: 'region', name: 'r' } }, s2: { p: { kind: 'region', name: 'r' } } } },
      { slot: 'unfilled', setup: 'nothing', fill: { default: { r: { kind: 'region' } } } },
      { slot: 'pathed', setup: 'p', fill: { default: { p: { kind: 'region', path: 'other' } } } },
      { slot: 'named', setup: 'p', fill: { default: { p: { kind: 'region', name: 'n' } } } },
      { slot: 'meshPathed', setup: 'm', fill: { default: { m: { kind: 'mesh', path: 'mp' } } } },
      { slot: 'linked', setup: 'l', fill: { default: { l: { kind: 'linkedmesh', path: 'lm' } } } },
      { slot: 'linkedNamed', setup: 'l', fill: { default: { l: { kind: 'linkedmesh', name: 'named' } } } },
      { slot: 'box', setup: 'b', fill: { default: { b: { kind: 'boundingbox' } } } },
      { slot: 'clip', setup: 'c', fill: { default: { c: { kind: 'clipping' } } } },
      { slot: 'pathAttachment', setup: 'k', fill: { default: { k: { kind: 'path' } } } },
      { slot: 'sequenced', setup: 'q', fill: { default: { q: { kind: 'region', path: 'seq', sequence: { count: 2, start: 1 } } } } },
      { slot: 'tintedRecord', setup: 'r', fill: { default: { r: { kind: 'region', color: '00000080' } } } },
      { slot: 'onInactiveBone', bone: 'req', setup: 'r', fill: { default: { r: { kind: 'region' } } } },
      { slot: 'upperCase', setup: 'r', color: 'FF8000C0', fill: { default: { r: { kind: 'region' } } } },
      { slot: 'sixDigits', setup: 'r', color: 'ff8000', fill: { default: { r: { kind: 'region' } } } },
      { slot: 'darkEight', setup: 'r', dark: '10203040', fill: { default: { r: { kind: 'region' } } } },
      { slot: 'darkSix', setup: 'r', color: '80808080', dark: '102030', fill: { default: { r: { kind: 'region' } } } },
    ];
    // Every byte value in every channel: slot i states light bytes 4i..4i+3 and dark bytes 3i..3i+2.
    for (let i = 0; i < 86; i++) table.push({ slot: `sweep${i}`, setup: null, color: [0, 1, 2, 3].map((k) => hex2(4 * i + k)).join(''), dark: [0, 1, 2].map((k) => hex2(3 * i + k)).join(''), fill: {} });
    const SKINS = ['default', 's1', 's2'];
    const meshKeys = { uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], hull: 3, width: 4, height: 4 };
    const spineRecord = (rec: Rec): Record<string, unknown> => {
      const base = { ...(rec.name === undefined ? {} : { name: rec.name }), ...(rec.path === undefined ? {} : { path: rec.path }), ...(rec.color === undefined ? {} : { color: rec.color }) };
      switch (rec.kind) {
        case 'region':
          return { ...base, width: 4, height: 4, ...(rec.sequence === undefined ? {} : { sequence: rec.sequence }) };
        case 'mesh':
          return { ...base, type: 'mesh', vertices: [0, 0, 4, 0, 4, 4], ...meshKeys };
        case 'linkedmesh':
          return { ...base, type: 'linkedmesh', source: 'm', slot: 'meshPathed', width: 4, height: 4 };
        case 'boundingbox':
        case 'clipping':
          return { ...base, type: rec.kind, vertexCount: 3, vertices: [0, 0, 1, 0, 1, 1] };
        case 'path':
          // Nine points, three lengths: since issue #938's second cut the core reads a path's vertices and `lengths` for the constraint walking it, and refuses a count the writer would not write.
          return { ...base, type: 'path', vertexCount: 9, vertices: [0, 0, 1, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7], lengths: [1, 2, 3] };
      }
    };
    const modelRecord = (rec: Rec): Record<string, unknown> => {
      const named = { kind: rec.kind, ...(rec.name === undefined ? {} : { name: rec.name }) };
      const pathed = { ...named, ...(rec.path === undefined ? {} : { path: rec.path }) };
      switch (rec.kind) {
        case 'region':
          // Every region the atlas below holds is 4x4 and untrimmed; the model states that rectangle (issue #935), a sequence one per frame.
          return { ...pathed, width: 4, height: 4, ...(rec.color === undefined ? {} : { color: rec.color }), ...(rec.sequence === undefined ? { atlas: UNTRIMMED4 } : { sequence: { ...rec.sequence, atlas: Array.from({ length: rec.sequence.count }, () => UNTRIMMED4) } }) };
        case 'mesh':
          return { ...pathed, uvs: meshKeys.uvs, triangles: meshKeys.triangles, vertices: { weighted: false, xy: [0, 0, 4, 0, 4, 4] }, hull: 3, edges: [], width: 4, height: 4 };
        case 'linkedmesh':
          return { ...pathed, source: 'm', skin: 'default', slot: 'meshPathed', timelines: true, width: 4, height: 4 };
        case 'boundingbox':
        case 'clipping':
          return { ...named, vertexCount: 3, vertices: { weighted: false, xy: [0, 0, 1, 0, 1, 1] } };
        case 'path':
          return { ...named, vertexCount: 9, vertices: { weighted: false, xy: [0, 0, 1, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7] }, lengths: [1, 2, 3] };
      }
    };
    const skinTables = (make: (rec: Rec) => Record<string, unknown>): Array<[string, Record<string, Record<string, Record<string, unknown>>>]> =>
      SKINS.map((skin) => [skin, Object.fromEntries(table.filter((t) => t.fill[skin] !== undefined).map((t) => [t.slot, Object.fromEntries(Object.entries(t.fill[skin]).map(([ph, rec]) => [ph, make(rec)]))]))]);
    const bones = [{ name: 'root' }, { name: 'req', parent: 'root' }];
    const skeletonText = JSON.stringify({
      skeleton: { spine: '4.3.13' },
      bones: [bones[0], { ...bones[1], skin: true }],
      slots: table.map((t) => ({ name: t.slot, bone: t.bone ?? 'root', ...(t.setup === null ? {} : { attachment: t.setup }), ...(t.color === undefined ? {} : { color: t.color }), ...(t.dark === undefined ? {} : { dark: t.dark }) })),
      skins: skinTables(spineRecord).map(([name, attachments]) => ({ name, attachments })),
      animations: {},
    });
    const modelText = modelOf({
      bones: [bones[0], { ...bones[1], skinRequired: true }],
      slots: table.map((t) => ({ name: t.slot, bone: t.bone ?? 'root', setup: t.setup, ...(t.color === undefined ? {} : { color: t.color }), ...(t.dark === undefined ? {} : { dark: t.dark }) })),
      skins: skinTables(modelRecord).map(([name, attachments]) => ({ name, bones: [], constraints: {}, attachments })),
    });
    const atlas = atlasOf(['r', 'n', 'other', 'mp', 'lm', 'named', 'seq1', 'seq2']);
    let detail = '';
    try {
      const spine = dumpSkeleton(loadOracleData(skeletonText, atlas, 'the slot probe'), ONE);
      const model = readModel(modelText, 'the slot probe');
      const core = coreDump(model, ONE);
      const c = compareDumps(spine, core, { xy: 0, m: 0 });
      if (!c.identical || c.skipped.includes('setup.slots')) probes.push(`the probe read ${c.identical ? 'IDENTICAL' : `DIFF (${c.first})`}`);
      // The rows the header states, read off spine-core's own dump — the measurement, held.
      const want: Record<string, [string | null, string | null]> = {
        nullSetup: [null, null], defaultOnly: ['r', 'r'], namedOnly: ['r', 'r'], agreeing: ['r', 'r'], unfilled: [null, null], pathed: ['p', 'other'], named: ['n', 'n'],
        meshPathed: ['m', 'mp'], linked: ['l', 'lm'], linkedNamed: ['named', 'named'], box: ['b', null], clip: ['c', null], pathAttachment: ['k', null], sequenced: ['q', 'seq'],
        tintedRecord: ['r', 'r'], onInactiveBone: ['r', 'r'],
      };
      for (const [slot, [shown, path]] of Object.entries(want)) {
        const row = spine.setup.slots.find((s) => s[0] === slot);
        if (row === undefined || row[1] !== shown || row[7] !== path) probes.push(`spine-core shows ${JSON.stringify(row?.[1])} path ${JSON.stringify(row?.[7])} on "${slot}", not the header's ${JSON.stringify(shown)} path ${JSON.stringify(path)}`);
      }
      const tinted = spine.setup.slots.find((s) => s[0] === 'tintedRecord');
      if (JSON.stringify(tinted?.slice(2, 7)) !== JSON.stringify([1, 1, 1, 1, null])) probes.push(`the record's own tint entered the slot's row: ${JSON.stringify(tinted)}`);
      const six = spine.setup.slots.find((s) => s[0] === 'sixDigits');
      if (six?.[5] !== 1) probes.push(`six digits of colour read alpha ${JSON.stringify(six?.[5])}, not 1`);
      // Each plant turns the probe red at the slot it reaches first.
      const plants: Array<[string, CorePlant, string]> = [
        ['the placeholder resolved in the first skin alone', { shown: firstSkinOnly }, 'slot "namedOnly" shows "r" vs null'],
        ['the red channel over 256', { colour: redOver256 }, 'slot "upperCase" colour Δ'],
      ];
      for (const [label, plant, expected] of plants) {
        const p = compareDumps(spine, coreDump(model, ONE, plant), { xy: 0, m: 0 });
        if (p.identical || !(p.first ?? '').includes(expected)) probes.push(`${label}: ${p.identical ? 'IDENTICAL' : p.first}, not naming ${JSON.stringify(expected)}`);
      }
      detail = `${table.length} slots — a null setup, a placeholder the default skin fills, one a named skin alone fills, one two skins fill alike, one no skin fills, a region's path and a region's name apart from its placeholder, a mesh's and a linked mesh's path, a linked mesh's name, a box, a clip and a path shown with no region, a sequence's path, a record's own tint, a slot on an inactive bone, colours in upper case and six digits, dark colours in six and eight, and 86 slots sweeping every byte in every channel — exact at tolerance 0 against spine-core, ${spine.setup.slots.length} slot row(s) and every row the header states read off the runtime's own dump; the first-skin plant named at "namedOnly", the channel plant at "upperCase"`;
    } catch (err) {
      probes.push(`the probe did not load or pose: ${(err as Error).message}`);
    }
    const held = probes.length === 0;
    say(
      'CO11_A_HAND_WRITTEN_PROBE_POSES_THE_SKIN_RULE_COLOURS_AND_PATHS_AS_SPINE_CORE_DOES',
      held,
      probeDetail(held, probes, detail),
      'issue #928: the corpus carries one skin per recipe, no dark colour, no name or path apart from its placeholder, and shows no linked mesh, box or clip at setup, so each rule the core poses by is held on a skeleton written here, both as the Spine file and as the model, and posed by the runtime',
    );
  }

  // --- CO12: several skins on one placeholder are the file's order, and a disagreement is left out by name --
  if (parent) {
    const probes: string[] = [];
    let detail = '';
    // The measurement itself: three skins filling one placeholder with three names, in three file orders.
    const orders = [['default', 's1', 's2'], ['s2', 's1', 'default'], ['s1', 'default', 's2']];
    const shownUnder = orders.map((order) => {
      const skeleton = JSON.stringify({
        skeleton: { spine: '4.3.13' }, bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', attachment: 'p' }],
        skins: order.map((name) => ({ name, attachments: { s: { p: { name: `${name}-name`, width: 4, height: 4 } } } })), animations: {},
      });
      return dumpSkeleton(loadOracleData(skeleton, atlasOf(['default-name', 's1-name', 's2-name']), 'the order probe'), ONE).setup.slots[0][1];
    });
    const lastListed = orders.map((o) => `${o[o.length - 1]}-name`);
    if (JSON.stringify(shownUnder) !== JSON.stringify(lastListed)) probes.push(`three skins in three file orders showed [${shownUnder.join(', ')}], not the last listed [${lastListed.join(', ')}]`);
    // Through the tree: skins zulu and alpha filling one placeholder, built, so the file's order is the emitter's.
    const dir = join(work, 'skin-order');
    mkdirSync(join(dir, 'export'), { recursive: true });
    writeFileSync(join(dir, 'export', 'p.atlas'), `p.png\n\tsize: 16, 16\n\tfilter: Linear, Linear\n${['a', 'b', 'c'].map((n, i) => `${n}\n\tbounds: ${i * 4}, 0, 4, 4\n`).join('')}`);
    new Plate(16, 16).writePng(join(dir, 'export', 'p.png'));
    const reg = (name: string): Record<string, unknown> => ({ name, width: 4, height: 4 });
    writeFileSync(join(dir, 'export', 'p.json'), JSON.stringify({
      skeleton: { spine: '4.3.13', x: -8, y: -8, width: 16, height: 16 }, bones: [{ name: 'root' }],
      slots: [{ name: 's', bone: 'root', attachment: 'p' }, { name: 't', bone: 'root', attachment: 'q' }],
      skins: [{ name: 'default', attachments: { t: { q: reg('a') } } }, { name: 'zulu', attachments: { s: { p: reg('b') } } }, { name: 'alpha', attachments: { s: { p: reg('c') } } }],
      animations: { idle: {} },
    }));
    const ingest = runCli(['ingest', join(dir, 'export', 'p.json'), '--art', 'none', '--out', join(dir, 'specs')]);
    const build = ingest.status === 0 ? runCli(['build', '--rig', join(dir, 'specs', 'rig.json'), '--motion', join(dir, 'specs', 'motion.json'), '--atlas-in', join(dir, 'export', 'p.atlas'), '--out', join(dir, 'out')]) : ingest;
    if (build.status !== 0) probes.push(`the three-skin probe did not build: exit ${build.status}, ${build.stderr.trim().slice(-300)}`);
    else {
      const out = join(dir, 'out');
      const skeletonText = readFileSync(join(out, 'skeleton.json'), 'utf8');
      const model = readModel(readFileSync(join(out, MODEL_DOCUMENT_FILE), 'utf8'), 'the three-skin build');
      const fileOrder = (JSON.parse(skeletonText) as { skins: Array<{ name: string }> }).skins.map((s) => s.name);
      const modelOrder = model.skins.map((s) => s.name);
      if (JSON.stringify(fileOrder) === JSON.stringify(modelOrder)) probes.push(`the file and the model list the skins alike [${fileOrder.join(', ')}], so the build shows nothing about whose order wins`);
      const spine = dumpSkeleton(loadOracleData(skeletonText, readFileSync(join(out, 'skeleton.atlas'), 'utf8'), out), ONE);
      const shown = spine.setup.slots.find((s) => s[0] === 's')?.[1];
      if (shown !== 'b') probes.push(`spine-core shows ${JSON.stringify(shown)} on slot "s", not zulu's "b" (last in the file's order)`);
      const core = coreDump(model, ONE);
      const why = core.absent?.find((x) => x[0] === 'setup.slots')?.[1] ?? '';
      if (core.setup.slots !== null || !['slot "s" placeholder "p"', '"zulu"', '"alpha"', 'Spine file\'s skin order'].every((w) => why.includes(w))) probes.push(`the core ${core.setup.slots === null ? 'left the slots out' : 'posed the slots'} naming ${JSON.stringify(why)}`);
      const planted = compareDumps(spine, coreDump(model, ONE, { shown: lastInModelOrder }), { xy: 0, m: 0 });
      if (planted.identical || !(planted.first ?? '').includes('slot "s" shows "b" vs "c"')) probes.push(`last-in-the-model's-order, planted, read ${planted.identical ? 'IDENTICAL' : planted.first}`);
      // Since issue #932 the gate also runs each skin, and the slots the merged view leaves out are judged there (CN04).
      const gate = gateBuild('the three-skin build', out);
      if (gate.blocks?.['setup.slots'].verdict !== 'IDENTICAL' || !(gate.blocks['setup.slots'].why ?? '').includes('the merged view leaves it out — slot "s" placeholder "p"') || gate.blocks['setup.bones'].verdict !== 'IDENTICAL') probes.push(`the gate read the build ${JSON.stringify(gate.blocks)}`);
      detail = `three skins on one placeholder in three file orders showed the last listed each time [${shownUnder.join(', ')}]; built with skins ${modelOrder.join(', ')}, the file lists ${fileOrder.join(', ')} and spine-core shows zulu's "b"; the core's merged dump leaves setup.slots out naming the slot, the placeholder and both skins, the gate judges the slots per skin (IDENTICAL, saying the merged view left them out) and the bones IDENTICAL, and last-in-the-model's-order, planted, is named at "s" showing "c"`;
    }
    const held = probes.length === 0;
    say(
      'CO12_SEVERAL_SKINS_ON_ONE_PLACEHOLDER_ARE_THE_FILES_ORDER_AND_A_DISAGREEMENT_IS_LEFT_OUT_BY_NAME',
      held,
      probeDetail(held, probes, detail),
      'issue #928: under --skin all the last skin in the Spine file wins a placeholder, and the file\'s skin order is the emitter\'s (default first, the rest in the editor\'s order) — a spelling the model rightly does not hold. So the core poses a placeholder several skins fill only where they agree, and otherwise leaves the block out by name rather than guess an order',
    );
  }

  // --- CO13: a slider keying a slot poses it at setup as the core does, and without bones its slots are left out by name --
  if (parent) {
    const probes: string[] = [];
    const sliderSkeleton = (slider: boolean): string => JSON.stringify({
      skeleton: { spine: '4.3.13' }, bones: [{ name: 'root' }, { name: 'dial', parent: 'root', rotation: 10 }],
      slots: [{ name: 's', bone: 'root', attachment: 'r' }],
      skins: [{ name: 'default', attachments: { s: { r: { width: 4, height: 4 }, q: { width: 4, height: 4 } } } }],
      animations: { a: { slots: { s: { rgba: [{ time: 0, color: 'ff000080' }], attachment: [{ time: 0, name: 'q' }] } } } },
      ...(slider ? { constraints: [{ name: 'sl', type: 'slider', animation: 'a', bone: 'dial', property: 'rotate', from: 0, scale: 0.01 }] } : {}),
    });
    const atlas = atlasOf(['r', 'q']);
    const [without, withSlider] = [false, true].map((s) => dumpSkeleton(loadOracleData(sliderSkeleton(s), atlas, 'the slider probe'), ONE).setup.slots[0]);
    if (JSON.stringify(without) !== JSON.stringify(['s', 'r', 1, 1, 1, 1, null, 'r', 'Normal']) || JSON.stringify(withSlider) !== JSON.stringify(['s', 'q', 1, 0, 0, 0.501961, null, 'q', 'Normal'])) probes.push(`spine-core's setup row is ${JSON.stringify(without)} without the slider and ${JSON.stringify(withSlider)} with it, not the header's measurement`);
    const records = { r: { kind: 'region', width: 4, height: 4, atlas: UNTRIMMED4 }, q: { kind: 'region', width: 4, height: 4, atlas: UNTRIMMED4 } };
    const keys = [{ name: 's', timelines: [{ name: 'rgba', keys: [{ time: 0, color: 'ff000080' }] }, { name: 'attachment', keys: [{ time: 0, name: 'q' }] }] }];
    const keyed = (slots: unknown[], unposedBones = false): string => modelOf({
      bones: [{ name: 'root' }, { name: 'dial', parent: 'root', rotation: 10 }, { name: 't', parent: 'root', x: 5 }],
      slots: [{ name: 's', bone: 'root', setup: 'r' }],
      skins: [{ name: 'default', bones: [], constraints: {}, attachments: { s: records } }],
      constraints: [
        { kind: 'slider', name: 'sl', declaredIn: 'rig', animation: 'a', bone: 'dial', property: 'rotate', from: 0, scale: 0.01 },
        // A second slider keying an ik timeline: a construct this cut leaves out, so the bones are absent (CQ08).
        ...(unposedBones ? [{ kind: 'slider', name: 'sl2', declaredIn: 'rig', animation: 'b', time: 0 }, { kind: 'ik', name: 'k', declaredIn: 'rig', bones: ['dial'], target: 't' }] : []),
      ],
      animations: [
        { name: 'a', duration: 0, bones: [], slots, constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, attachments: [], drawOrder: [], events: [] },
        ...(unposedBones ? [{ name: 'b', duration: 0, bones: [], slots: [], constraints: { ik: [{ name: 'k', keys: [{ time: 0, mix: 0.5 }] }], transform: [], path: [], physics: [], slider: [] }, attachments: [], drawOrder: [], events: [] }] : []),
      ],
    });
    const core = coreDump(readModel(keyed(keys)), ONE);
    if (JSON.stringify(core.setup.slots?.[0]) !== JSON.stringify(withSlider)) probes.push(`a slider keying a slot: the core posed ${JSON.stringify(core.setup.slots?.[0] ?? null)} (${JSON.stringify(core.absent?.find((x) => x[0] === 'setup.slots'))}), spine-core ${JSON.stringify(withSlider)}`);
    // Without bones the slider's time cannot be read, and the slots are left out by name.
    const unposed = coreDump(readModel(keyed(keys, true)), ONE);
    const why = unposed.absent?.find((x) => x[0] === 'setup.slots')?.[1] ?? '';
    if (unposed.setup.bones !== null) probes.push('the rig meant to leave its bones out posed them');
    if (unposed.setup.slots !== null || !why.includes('slider "sl" applies animation "a", which keys slot(s) "s"')) probes.push(`a slider keying a slot on a rig whose bones are absent: the core ${unposed.setup.slots === null ? 'left the slots out' : 'posed the slots'} naming ${JSON.stringify(why)}`);
    const held = probes.length === 0;
    say(
      'CO13_A_SLIDER_KEYING_A_SLOT_POSES_IT_AT_SETUP_AS_SPINE_CORE_DOES_AND_WITHOUT_BONES_ITS_SLOTS_ARE_LEFT_OUT_BY_NAME',
      held,
      probeDetail(held, probes, `a slider whose animation keys a slot's rgba and attachment turned spine-core's setup row from ${JSON.stringify(without)} to ${JSON.stringify(withSlider)}, and the core poses ${JSON.stringify(core.setup.slots?.[0] ?? null)}; on a rig whose bones the core does not pose, the slots are left out naming the slider, its animation and the slot`),
      'issue #928 found a slider poses slots and left them out until constraints were admitted; issue #938 admits the slider (CQ05 holds its blend), so the slots are posed — and they are still left out where the bones a slider reads its time from are absent',
    );
  }

  // --- CO14: a channel misread and a wrong skin, each in a copy of the core, turn exactly the rows using them red --
  unit('CO14', () => {
    const probes: string[] = [];
    const judged = built.filter((b) => slotCompared.some((r) => r.name === b.name));
    const statesRed = (b: BuiltRow): boolean => readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8')).slots.some((s) => s.color !== undefined && s.color.slice(0, 2) !== '00');
    const nonFirstSkin = (b: BuiltRow): boolean => {
      const doc = readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8'));
      return doc.slots.some((s) => s.setup !== null && doc.skins.slice(1).some((k) => k.attachments[s.name]?.[s.setup as string] !== undefined));
    };
    const reached: string[] = [];
    const holes: string[] = [];
    const plants: Array<[string, CorePlant, (b: BuiltRow) => boolean]> = [
      ['the red channel over 256', { colour: redOver256 }, statesRed],
      ['the placeholder resolved in the first skin alone', { shown: firstSkinOnly }, nonFirstSkin],
    ];
    for (const [label, plant, uses] of plants) {
      const using = judged.filter(uses).map((b) => b.name);
      const red = gateBuilt(judged, plant);
      const turned = red.filter((r) => r.blocks?.['setup.slots'].verdict === 'DIFF').map((r) => r.name);
      const bonesMoved = red.filter((r) => r.blocks?.['setup.bones'].verdict === 'DIFF').map((r) => r.name);
      if (JSON.stringify(turned) !== JSON.stringify(using)) probes.push(`${label} turned [${turned.join(', ')}] red on setup.slots; the rows using it are [${using.join(', ')}]`);
      if (bonesMoved.length > 0) probes.push(`${label} turned setup.bones red on [${bonesMoved.join(', ')}]`);
      if (using.length === 0) holes.push(label);
      reached.push(`${label} ${turned.length}/${judged.length}`);
    }
    const held = probes.length === 0 && judged.length > 0;
    say(
      'CO14_A_CHANNEL_MISREAD_AND_A_WRONG_SKIN_IN_A_COPY_OF_THE_CORE_TURN_EXACTLY_THE_ROWS_USING_THEM_RED',
      held,
      probeDetail(held, judged.length === 0 ? [...probes, 'no row\'s slots were compared'] : probes, `each plant passed as a copy, never in src/: rows red on setup.slots of those compared — ${reached.join(', ')} — exactly the rows stating a colour with a red channel, and the rows with a placeholder a skin after the first fills; setup.bones untouched on every row`),
      'issue #928\'s positive control: a gate nobody has seen fail is not a gate, and a plant that reddened every row would not show the gate reads the channel or the skin at all',
    );
    for (const label of holes) console.log(`          ⚠️ HOLE: no compared recipe has a row the plant "${label}" reaches, so it has no corpus row to turn red — CO11's probe is the only reading of it`);
  });

  // The attachments' world vertices (issue #931). One hand-written skeleton, written once as the Spine file and
  // once as the model, holds every case the corpus does not reach — read by CO15, posed by CO17.
  /** Five decimals that are not float32 values — the spelling that tells a double reading from a float32 one. */
  const probeBones = [
    { name: 'root', x: 3.5, y: -2.25, rotation: 7 },
    { name: 'turned', parent: 'root', x: 12.3, y: 4.1, rotation: 30, scaleX: 1.5, scaleY: 0.75, shearX: 10, shearY: -5 },
    { name: 'mirrored', parent: 'turned', x: -8.2, y: 6.6, rotation: 20, scaleX: -1.25 },
    { name: 'flipped', parent: 'root', x: 10, y: -20, rotation: -45, scaleY: -0.8, shearY: 25 },
    { name: 'plain', parent: 'root', x: -30, y: 11 },
  ];
  /** Trimmed rectangles: the region's own, and a three-frame sequence whose frames differ in their trims. */
  const trimmedRect = { width: 30, height: 14, offsetX: 5, offsetY: 3, originalWidth: 44, originalHeight: 26 };
  const mirrorRect = { width: 9, height: 20, offsetX: 1, offsetY: 7, originalWidth: 12, originalHeight: 30 };
  const frames = [
    { width: 30, height: 20, offsetX: 0, offsetY: 0, originalWidth: 30, originalHeight: 20 },
    { width: 10, height: 8, offsetX: 5, offsetY: 3, originalWidth: 30, originalHeight: 20 },
    { width: 22, height: 12, offsetX: 1, offsetY: 7, originalWidth: 30, originalHeight: 20 },
  ];
  const rectLine = (name: string, r: typeof trimmedRect, rotate = 0): string =>
    `${name}\n\tbounds: 0, 0, ${r.width}, ${r.height}\n\toffsets: ${r.offsetX}, ${r.offsetY}, ${r.originalWidth}, ${r.originalHeight}\n${rotate === 0 ? '' : `\trotate: ${rotate}\n`}`;
  // The page is scaled and the trimmed region turned on it: neither enters the corners (the header of src/core/vertices.ts).
  const probeAtlas = `page.png\n\tsize: 512, 512\n\tscale: 0.5\n${rectLine('trimmed', trimmedRect, 90)}${rectLine('mirror', mirrorRect)}${frames.map((f, i) => rectLine(`seq${i + 1}`, f)).join('')}m\n\tbounds: 0, 0, 10, 10\n`;
  const weighted = [
    [{ bone: 'turned', x: 310.12345, y: -203.33337, weight: 0.33333 }, { bone: 'mirrored', x: -404.44441, y: 177.77771, weight: 0.33333 }, { bone: 'flipped', x: 272.71828, y: 314.14159, weight: 0.33334 }],
    [{ bone: 'mirrored', x: 141.41421, y: -173.20508, weight: 0.6 }, { bone: 'flipped', x: -606.06061, y: 230.10301, weight: 0.4 }],
    [{ bone: 'turned', x: 257.72157, y: 980.66501, weight: 1 }],
  ];
  const spineWeighted = weighted.flatMap((v) => [v.length, ...v.flatMap((b) => [probeBones.findIndex((x) => x.name === b.bone), b.x, b.y, b.weight])]);
  const localXy = [100.1, 200.2, 430.00001, 0.00003, 412.12345, 470.70007];
  const meshKeysOf = (n: number): { uvs: number[]; triangles: number[]; hull: number; width: number; height: number } => ({ uvs: new Array<number>(2 * n).fill(0.5), triangles: [0, 1, 2], hull: n, width: 10, height: 10 });
  /** Per slot: its bone, its placeholder, the Spine record and the model record; `skin` when not the default. */
  const probeSlots: Array<{ slot: string; bone: string; spine: Record<string, unknown>; model: Record<string, unknown>; skin?: string }> = [
    { slot: 'weighted', bone: 'plain', spine: { type: 'mesh', path: 'm', vertices: spineWeighted, ...meshKeysOf(3) }, model: { kind: 'mesh', path: 'm', ...meshKeysOf(3), vertices: { weighted: true, bindings: weighted }, edges: [] } },
    { slot: 'unweighted', bone: 'flipped', spine: { type: 'mesh', path: 'm', vertices: localXy, ...meshKeysOf(3) }, model: { kind: 'mesh', path: 'm', ...meshKeysOf(3), vertices: { weighted: false, xy: localXy }, edges: [] } },
    { slot: 'trimmed', bone: 'turned', spine: { path: 'trimmed', x: 3.33333, y: -1.11111, rotation: 17.77777, scaleX: 1.30001, scaleY: 0.70003, width: 88.12345, height: 52.54321 }, model: { kind: 'region', path: 'trimmed', x: 3.33333, y: -1.11111, rotation: 17.77777, scaleX: 1.30001, scaleY: 0.70003, width: 88.12345, height: 52.54321, atlas: trimmedRect } },
    { slot: 'mirror', bone: 'mirrored', spine: { path: 'mirror', scaleX: -1.5, rotation: -33, width: 24, height: 60 }, model: { kind: 'region', path: 'mirror', scaleX: -1.5, rotation: -33, width: 24, height: 60, atlas: mirrorRect } },
    { slot: 'sequenced', bone: 'flipped', spine: { path: 'seq', x: 3, width: 60, height: 40, sequence: { count: 3, start: 1, setup: 2 } }, model: { kind: 'region', path: 'seq', x: 3, width: 60, height: 40, sequence: { count: 3, start: 1, setup: 2, atlas: frames } } },
    { slot: 'linked', bone: 'mirrored', skin: 'other', spine: { type: 'linkedmesh', path: 'm', source: 'a', slot: 'weighted', width: 10, height: 10 }, model: { kind: 'linkedmesh', path: 'm', source: 'a', skin: 'default', slot: 'weighted', timelines: true, width: 10, height: 10 } },
    { slot: 'clipEnds', bone: 'turned', spine: { type: 'clipping', end: 'unweighted', vertexCount: 3, vertices: [101.1, 0.00003, 333.33331, 101.3, 0, 222.22227] }, model: { kind: 'clipping', end: 'unweighted', vertexCount: 3, vertices: { weighted: false, xy: [101.1, 0.00003, 333.33331, 101.3, 0, 222.22227] } } },
    { slot: 'clipWeighted', bone: 'plain', spine: { type: 'clipping', vertexCount: 3, vertices: spineWeighted }, model: { kind: 'clipping', vertexCount: 3, vertices: { weighted: true, bindings: weighted } } },
    { slot: 'box', bone: 'turned', spine: { type: 'boundingbox', vertexCount: 3, vertices: [0, 0, 1, 0, 1, 1] }, model: { kind: 'boundingbox', vertexCount: 3, vertices: { weighted: false, xy: [0, 0, 1, 0, 1, 1] } } },
  ];
  const probeTables = (side: 'spine' | 'model', skin: string): Record<string, Record<string, Record<string, unknown>>> =>
    Object.fromEntries(probeSlots.filter((p) => (p.skin ?? 'default') === skin).map((p) => [p.slot, { a: p[side] }]));
  const probeSkeleton = JSON.stringify({
    skeleton: { spine: '4.3.13' }, bones: probeBones, slots: probeSlots.map((p) => ({ name: p.slot, bone: p.bone, attachment: 'a' })),
    skins: ['default', 'other'].map((name) => ({ name, attachments: probeTables('spine', name) })), animations: {},
  });
  const probeModelText = modelOf({
    bones: probeBones, slots: probeSlots.map((p) => ({ name: p.slot, bone: p.bone, setup: 'a' })),
    skins: ['default', 'other'].map((name) => ({ name, bones: [], constraints: {}, attachments: probeTables('model', name) })),
  });
  /** The probe's model with one record replaced — a plant for CO15 and CO17. */
  const probeWith = (slot: string, edit: (record: Record<string, unknown>) => void): string => {
    const doc = JSON.parse(probeModelText) as { skins: Array<{ attachments: Record<string, Record<string, Record<string, unknown>>> }> };
    for (const skin of doc.skins) if (skin.attachments[slot] !== undefined) edit(skin.attachments[slot].a);
    return JSON.stringify(doc);
  };
  /** The core's vertex reading, planted: the stored numbers read as the doubles the text spells — the reading the float32 measurement rejects. */
  const asDoubles: VertexPoser = (v, bone, world) => {
    const out: number[] = [];
    if (!v.weighted) {
      for (let i = 0; i + 1 < v.xy.length; i += 2) out.push(v.xy[i] * bone.a + v.xy[i + 1] * bone.b + bone.worldX, v.xy[i] * bone.c + v.xy[i + 1] * bone.d + bone.worldY);
      return out;
    }
    for (const influences of v.bindings) {
      let wx = 0;
      let wy = 0;
      for (const b of influences) {
        const t = world.get(b.bone) ?? bone;
        wx += (b.x * t.a + b.y * t.b + t.worldX) * b.weight;
        wy += (b.x * t.c + b.y * t.d + t.worldY) * b.weight;
      }
      out.push(wx, wy);
    }
    return out;
  };
  /** The core's vertex reading, planted: every weighted vertex's first binding's weight scaled by 1.25. */
  const scaledWeight: VertexPoser = (vertices, bone, world) =>
    worldVertices(vertices.weighted ? { weighted: true, bindings: vertices.bindings.map((v) => v.map((b, j) => (j === 0 ? { ...b, weight: b.weight * 1.25 } : b))) } : vertices, bone, world);
  /** The core's region corners, planted: the four corners rotated one place (upper-left first). */
  const rotatedCorners: CorePlant['region'] = (region, bone) => {
    const c = regionCorners(region, bone);
    return [...c.slice(2), ...c.slice(0, 2)];
  };

  // --- CO15: readModel reads each record's geometry and refuses each plant by name --
  if (parent) {
    const probes: string[] = [];
    const read = coreRefusal(probeModelText);
    if (read !== '') probes.push(`the probe's model was refused: ${read}`);
    const at = (slot: string, skin = 'default'): string => `skins[${skin === 'default' ? 0 : 1}] "${skin}".attachments["${slot}"]["a"]`;
    const plants: Array<[string, string, string]> = [
      ['a binding naming no bone', probeWith('weighted', (r) => ((r.vertices as { bindings: Array<Array<Record<string, unknown>>> }).bindings[1][0].bone = 'nowhere')), `${at('weighted')}.vertices.bindings[1][0]: bone "nowhere" is not a bone of this document`],
      ['a weight spelled as a string', probeWith('weighted', (r) => ((r.vertices as { bindings: Array<Array<Record<string, unknown>>> }).bindings[0][2].weight = '0.3')), `${at('weighted')}.vertices.bindings[0][2]: weight is "0.3", not a finite number`],
      ['a finite weight that overflows float32', probeWith('weighted', (r) => ((r.vertices as CoreWeightedVertices).bindings[0][2].weight = 1e39)), `${at('weighted')}.vertices.bindings[0][2]: weight 1e+39 rounds to Infinity, expected a finite float32 weight`],
      ['a finite bind coordinate that overflows float32', probeWith('weighted', (r) => ((r.vertices as CoreWeightedVertices).bindings[1][0].y = -1e39)), `${at('weighted')}.vertices.bindings[1][0]: y -1e+39 rounds to -Infinity, expected a finite float32 coordinate`],
      ['a vertex with no binding', probeWith('weighted', (r) => ((r.vertices as { bindings: unknown[][] }).bindings[2] = [])), `${at('weighted')}.vertices.bindings[2] is not a non-empty list of bindings`],
      ['an odd run of coordinates', probeWith('unweighted', (r) => ((r.vertices as { xy: number[] }).xy = [0, 1, 2])), `${at('unweighted')}.vertices.xy is not an even-length list of finite numbers`],
      ['a finite unweighted coordinate that overflows float32', probeWith('unweighted', (r) => ((r.vertices as { xy: number[] }).xy[1] = 1e39)), `${at('unweighted')}.vertices.xy[1]: 1e+39 rounds to Infinity, expected a finite float32 coordinate`],
      ['a region carrying neither a rectangle nor a sequence', probeWith('trimmed', (r) => delete r.atlas), `${at('trimmed')}: the region carries neither an atlas rectangle nor a sequence`],
      ['a region carrying both', probeWith('sequenced', (r) => (r.atlas = trimmedRect)), `${at('sequenced')}: the region carries both an atlas rectangle and a sequence`],
      ['a sequence one rectangle short', probeWith('sequenced', (r) => (r.sequence as { atlas: unknown[] }).atlas.pop()), `${at('sequenced')}.sequence: atlas is not a list of 3 rectangle(s), one per frame`],
      ['a setup frame past the last', probeWith('sequenced', (r) => ((r.sequence as Record<string, unknown>).setup = 3)), `${at('sequenced')}.sequence: setup is 3, not a frame of the 3`],
      ['a frame rectangle missing a field', probeWith('sequenced', (r) => delete (r.sequence as { atlas: Array<Record<string, unknown>> }).atlas[1].offsetX), `${at('sequenced')}.sequence.atlas[1]: offsetX is absent, not a finite number`],
      ['a linked mesh whose source is not in its slot', probeWith('linked', (r) => (r.source = 'b')), `${at('linked', 'other')}: the linked mesh's source "b" is not in skin "default" slot "weighted"`],
      ['a linked mesh whose source is a region', probeWith('linked', (r) => (r.slot = 'mirror')), `${at('linked', 'other')}: the linked mesh's source "a" in skin "default" slot "mirror" is a region, not a mesh`],
      ['a linked mesh naming no skin', probeWith('linked', (r) => (r.skin = 'nowhere')), `the linked mesh's skin "nowhere" is not a skin of this document`],
      ['a clip ending at no slot', probeWith('clipEnds', (r) => (r.end = 'nowhere')), `${at('clipEnds')}: end is "nowhere", not a slot of this document`],
    ];
    for (const [label, text, expected] of plants) {
      const refusal = coreRefusal(text);
      if (!refusal.includes(expected)) probes.push(`${label}: ${refusal === '' ? 'read' : `refused as "${refusal}"`}, not naming "${expected}"`);
    }
    // The runtime and core each own their pose refusal. The document must reach both.
    for (const [slot, field] of [['trimmed', 'originalWidth'], ['sequenced', 'originalHeight']] as const) {
      const doc = readModel(probeWith(slot, (r) => {
        const seq = r.sequence as { atlas: Array<typeof trimmedRect>; setup: number } | undefined;
        const rect = seq === undefined ? r.atlas as typeof trimmedRect : seq.atlas[seq.setup];
        rect[field] = 0;
      }));
      let refusal = '';
      try {
        poseSetup(doc);
      } catch (err) {
        refusal = err instanceof Error ? err.message : String(err);
      }
      if (!refusal.includes(`slot "${slot}" region "a": atlas.${field} is 0, expected a nonzero source dimension`)) {
        probes.push(`${slot}: ${refusal || 'posed with a zero divisor'}`);
      }
    }
    const nulled = coreRefusal(probeWith('trimmed', (r) => (r.atlas = null)));
    if (nulled !== '') probes.push(`a region whose rectangle is null — the model's statement that the build had none (MG06) — was refused: ${nulled}`);
    const ok = probes.length === 0;
    say(
      'CO15_READ_MODEL_READS_EACH_RECORDS_GEOMETRY_AND_REFUSES_EACH_PLANT_BY_NAME',
      ok,
      probeDetail(ok, probes, `the probe's model read, ${probeSlots.length} slots of every kind; ${plants.length} plants — ${plants.map(([label]) => label).join('; ')} — each refused naming its path; two zero divisors refused when posed; a null rectangle read`),
      'issue #931: the vertices read every number of a record\'s geometry, so the reader holds each one to what the writer writes (`attachmentOf` in src/model.ts refuses a region carrying neither or both) and resolves every name — a binding\'s bone, a linked mesh\'s source, a clip\'s end — refusing a miss by name rather than posing around it',
    );
  }

  const attachmentsCompared = rows.filter((r) => r.blocks !== null && r.blocks['setup.attachments'].verdict !== 'SKIP');

  // --- CO16: every recipe without a constraint poses its setup attachments as spine-core does --
  if (parent) {
    const probes: string[] = [];
    let vertices = 0;
    let rowsHeld = 0;
    const offHierarchy: string[] = [];
    for (const r of rows) {
      for (const block of ['setup.attachments', 'setup.clips'] as const) {
        const v = r.blocks?.[block];
        if (v === undefined || v.verdict === 'DIFF') probes.push(`${r.name}: ${block} ${v?.verdict ?? r.verdict} — ${v?.why ?? r.why}`);
      }
    }
    for (const b of built) {
      const row = rows.find((r) => r.name === b.name);
      const path = join(b.out, MODEL_DOCUMENT_FILE);
      if (row === undefined || row.blocks === null || !existsSync(path)) continue;
      const model = readModel(readFileSync(path, 'utf8'), path);
      const spine = dumpSkeleton(loadOracleData(readFileSync(join(b.out, 'skeleton.json'), 'utf8'), readFileSync(join(b.out, 'skeleton.atlas'), 'utf8'), b.out), ONE);
      const skipped = row.blocks['setup.attachments'].verdict === 'SKIP';
      const upstream = row.blocks['setup.bones'].verdict === 'SKIP' || row.blocks['setup.slots'].verdict === 'SKIP';
      // A slider's deform at setup was its own reason from issue #938 until issue #955 posed it (CQ08, CD05, CD06): the block is skipped exactly where bones or slots are.
      if (skipped !== upstream) probes.push(`${b.name}: setup.attachments ${row.blocks['setup.attachments'].verdict} while bones ${row.blocks['setup.bones'].verdict} and slots ${row.blocks['setup.slots'].verdict}`);
      if (skipped) {
        // By construct: posed off the hierarchy alone — the constraints dropped from a copy — the vertices move.
        const loose = poseSetup({ ...model, constraints: [] }).setup;
        const absent: Array<[string, string]> = [...NOT_ADMITTED.map(([k, w]): [string, string] => [k, w]), ['setup.bones', 'left out'], ['setup.slots', 'left out'], ['setup.drawOrder', 'left out'], ['setup.clips', 'left out'], ['setup.clipped', 'left out'], ['setup.uvs', 'left out']];
        // The animations are left out too (issue #936's blocks): this judges the setup attachments alone.
        const c = compareDumps(spine, { ...coreDump(model, ONE), absent, setup: { bones: null, slots: null, drawOrder: null, attachments: loose.attachments, clips: null, clipped: null, uvs: null }, animations: null }, { xy: 0, m: 0 });
        if (c.identical) probes.push(`${b.name}: posed off its hierarchy alone its attachments read IDENTICAL, so skipping it holds back nothing`);
        else offHierarchy.push(`${b.name.replace(/^examples\/[^/]+\//, '')} ${c.worstVertex.toFixed(6)}`);
        continue;
      }
      const core = coreDump(model, ONE);
      const order = JSON.stringify((core.setup.attachments ?? []).map((x) => x[0])) === JSON.stringify(spine.setup.attachments.map((x) => x[0]));
      if (!order) probes.push(`${b.name}: the core's attachment rows are not in spine-core's draw order`);
      const alone = compareDumps(spine, { ...core, absent: [...(core.absent ?? []), ['setup.bones', 'left out'], ['setup.slots', 'left out']], setup: { ...core.setup, bones: null, slots: null }, animations: null }, { xy: 0, m: 0 });
      if (!alone.identical) probes.push(`${b.name}: attachments and clips at tolerance 0 — ${alone.first}`);
      else rowsHeld++;
      vertices += alone.rows[0]?.vertices ?? 0;
    }
    if (attachmentsCompared.length === 0) probes.push('no row\'s setup.attachments was compared, so the gate held nothing');
    const held = probes.length === 0;
    say(
      'CO16_EVERY_RECIPE_WITHOUT_A_CONSTRAINT_POSES_ITS_SETUP_ATTACHMENTS_AS_SPINE_CORE_DOES',
      held,
      probeDetail(held, probes, `${gateVerdict(rows).line}: ${vertices} vertices over ${rowsHeld} recipe(s) exact at tolerance 0, in spine-core's draw order; the skipped rows exactly the ones whose bones or slots the core leaves out, and each of them posed off its hierarchy alone moves its vertices (worst Δ: ${offHierarchy.join(', ')}), so the skip holds back a real difference`),
      'issue #931, the third construct of #380 §5 admitted: every region\'s corners from its record and its carried trim, every mesh\'s vertices from its bindings by name through `Math.fround`, against spine-core\'s dump of the same build. A rig with a constraint is not judged: its vertices move with its bones, and those are the constraints\' admission',
    );
    for (const line of attachmentReachLines(rows)) if (line.startsWith('  HOLE')) console.log(`          ⚠️ HOLE:${line.slice('  HOLE'.length)}`);
  }

  // --- CO17: a hand-written probe poses every attachment case the corpus does not reach as spine-core does --
  if (parent) {
    const probes: string[] = [];
    let detail = '';
    try {
      const spine = dumpSkeleton(loadOracleData(probeSkeleton, probeAtlas, 'the attachment probe'), ONE);
      const model = readModel(probeModelText, 'the attachment probe');
      const core = coreDump(model, ONE);
      const c = compareDumps(spine, core, { xy: 0, m: 0 });
      if (!c.identical || c.skipped.some((x) => x.startsWith('setup.bones') || x.startsWith('setup.slots') || x.startsWith('setup.attachments') || x.startsWith('setup.clips'))) probes.push(`the probe read ${c.identical ? 'IDENTICAL' : `DIFF (${c.first})`}, skipping [${c.skipped.map((x) => x.slice(0, x.indexOf(':'))).join(', ')}]`);
      const drawn = (core.setup.attachments ?? []).map((x) => `${x[0]}:${x[2]}`);
      const wantDrawn = ['weighted:mesh', 'unweighted:mesh', 'trimmed:region', 'mirror:region', 'sequenced:region', 'linked:mesh'];
      if (JSON.stringify(drawn) !== JSON.stringify(wantDrawn) || JSON.stringify(spine.setup.attachments.map((x) => `${x[0]}:${x[2]}`)) !== JSON.stringify(wantDrawn)) probes.push(`the attachment rows are [${drawn.join(', ')}] in the core and [${spine.setup.attachments.map((x) => `${x[0]}:${x[2]}`).join(', ')}] in spine-core, not [${wantDrawn.join(', ')}] — a bounding box has no row in either`);
      const clips = spine.setup.clips.map((x) => `${x[0]}>${x[2]}`);
      if (JSON.stringify(clips) !== JSON.stringify(['clipEnds>unweighted', 'clipWeighted>null'])) probes.push(`spine-core's clips are [${clips.join(', ')}]`);
      // The measurements the rules stand on, each turned into a reading of the runtime's own dump.
      const seqAt = (setup: number): number[] => dumpSkeleton(loadOracleData(probeSkeleton.replace('"setup":2', `"setup":${setup}`), probeAtlas, 'the sequence probe'), ONE).setup.attachments.find((x) => x[0] === 'sequenced')?.[3] as number[];
      const distinct = new Set([0, 1, 2].map((i) => JSON.stringify(seqAt(i)))).size;
      if (distinct !== 3) probes.push(`the three setup frames drew ${distinct} distinct corner sets, so the probe does not tell the frame`);
      const readings: Array<[string, CorePlant | string, string[]]> = [
        ['the vertices read as doubles', { vertices: asDoubles }, ['attachment "weighted/a"', 'attachment "unweighted/a"', 'attachment "linked/a"', 'clip "clipEnds/a"', 'clip "clipWeighted/a"']],
        ['the trim ignored', probeWith('trimmed', (r) => (r.atlas = { ...trimmedRect, offsetX: 0, offsetY: 0, originalWidth: trimmedRect.width, originalHeight: trimmedRect.height })), ['attachment "trimmed/a"']],
        ['the sequence\'s first frame drawn', probeWith('sequenced', (r) => ((r.sequence as Record<string, unknown>).setup = 0)), ['attachment "sequenced/a"']],
        ['a binding\'s weight scaled', { vertices: scaledWeight }, ['attachment "weighted/a"', 'attachment "linked/a"', 'clip "clipWeighted/a"']],
        ['the corners rotated one place', { region: rotatedCorners }, ['attachment "trimmed/a"', 'attachment "mirror/a"', 'attachment "sequenced/a"']],
      ];
      for (const [label, plant, expected] of readings) {
        const other = typeof plant === 'string' ? coreDump(readModel(plant), ONE) : coreDump(model, ONE, plant);
        // Every slot the wrong reading reaches is named, and no other.
        const p = compareDumps(spine, other, { xy: 0, m: 0 });
        const named = [...new Set(p.rows.flatMap((r) => r.findings).map((f) => /(?:attachment|clip) "[^"]+"/.exec(f)?.[0] ?? f))].sort();
        if (JSON.stringify(named) !== JSON.stringify([...expected].sort())) probes.push(`${label}: named [${named.join(', ')}], not [${expected.join(', ')}]`);
      }
      // A null rectangle: the block is left out naming the slot, and the clips are still posed.
      const nulled = coreDump(readModel(probeWith('mirror', (r) => (r.atlas = null))), ONE);
      const why = nulled.absent?.find((x) => x[0] === 'setup.attachments')?.[1] ?? '';
      if (nulled.setup.attachments !== null || !why.includes('slot "mirror" shows region "a"') || !why.includes('atlas: null') || nulled.setup.clips === null) probes.push(`a null rectangle: attachments ${nulled.setup.attachments === null ? 'left out' : 'posed'} naming ${JSON.stringify(why)}, clips ${nulled.setup.clips === null ? 'left out' : 'posed'}`);
      detail = `${probeBones.length} bones rotated, scaled, sheared and reflecting, and ${probeSlots.length} slots — a mesh weighted over three of them, an unweighted mesh, a region trimmed and turned on a scaled page, a region trimmed under a negative scale on a reflected bone, a three-frame sequence drawing frame 2, a linked mesh in another skin sourced from another slot, a clip ending at a slot and a weighted one ending nowhere, a bounding box with no row — every coordinate spelled with non-float32 decimals, exact at tolerance 0 against spine-core: ${c.rows[0]?.vertices ?? 0} vertices; each of ${readings.length} wrong readings named at its slot — the vertices as doubles, the trim ignored, the first frame, a weight scaled, the corners rotated; a null rectangle leaves the block out naming "mirror" and the clips posed`;
    } catch (err) {
      probes.push(`the probe did not load or pose: ${(err as Error).message}`);
    }
    const held = probes.length === 0;
    say(
      'CO17_A_HAND_WRITTEN_PROBE_POSES_EVERY_ATTACHMENT_CASE_THE_CORPUS_DOES_NOT_REACH_AS_SPINE_CORE_DOES',
      held,
      probeDetail(held, probes, detail),
      'issue #931: the corpus reaches weighted meshes on one compared row and meshes bound to several bones, a reflecting or shearing binding, a trim, a sequence, a linked mesh and a clip on none, so each rule is held on a skeleton written here, both as the Spine file and as the model, and posed by the runtime — with the reading each measurement rejected shown to go red',
    );
  }

  // --- CO61: compiled weighted-vertex bone indices pose bit for bit as per-influence name lookups, two vertex objects never share a table, and a wrong-index plant is red (issue #1580) --
  if (parent) {
    const probes: string[] = [];
    /** The per-influence `world.get(binding.bone)` reading before issue #1580, for `worldVertices`. */
    const uncompiledWorld: VertexPoser = (vertices, bone, world, coords = Math.fround) => {
      const out: number[] = [];
      if (!vertices.weighted) {
        for (let i = 0; i + 1 < vertices.xy.length; i += 2) {
          const x = coords(vertices.xy[i]);
          const y = coords(vertices.xy[i + 1]);
          out.push(x * bone.a + y * bone.b + bone.worldX, x * bone.c + y * bone.d + bone.worldY);
        }
        return out;
      }
      for (const influences of vertices.bindings) {
        let wx = 0;
        let wy = 0;
        for (const binding of influences) {
          const t = world.get(binding.bone);
          if (t === undefined) throw new Error(`a binding names bone "${binding.bone}", which has no world transform (readModel refuses it first)`);
          const x = coords(binding.x);
          const y = coords(binding.y);
          const weight = Math.fround(binding.weight);
          wx += (x * t.a + y * t.b + t.worldX) * weight;
          wy += (x * t.c + y * t.d + t.worldY) * weight;
        }
        out.push(wx, wy);
      }
      return out;
    };
    /** The per-influence `world.get(binding.bone)` reading before issue #1580, for `deformedWorldVertices`. */
    const uncompiledDeformed = (vertices: CoreWeightedVertices, deform: readonly number[], _bone: CoreWorld, world: ReadonlyMap<string, CoreWorld>): number[] => {
      const out: number[] = [];
      let k = 0;
      for (const influences of vertices.bindings) {
        let wx = 0;
        let wy = 0;
        for (const binding of influences) {
          const t = world.get(binding.bone);
          if (t === undefined) throw new Error(`a binding names bone "${binding.bone}", which has no world transform (readModel refuses it first)`);
          const x = Math.fround(binding.x) + deform[k];
          const y = Math.fround(binding.y) + deform[k + 1];
          k += 2;
          const weight = Math.fround(binding.weight);
          wx += (x * t.a + y * t.b + t.worldX) * weight;
          wy += (x * t.c + y * t.d + t.worldY) * weight;
        }
        out.push(wx, wy);
      }
      return out;
    };
    /** The wrong-index plant: each influence's compiled bone index rotated one place when the geometry binds two or more bones. */
    const shiftBoneIndex = (i: number, n: number): number => (n > 1 ? (i + 1) % n : i);
    const wrongBoneIndex: VertexPoser = (vertices, bone, world, coords) =>
      vertices.weighted ? compiledWorldVertices(compileWeightedVertices(vertices, shiftBoneIndex), world, coords) : worldVertices(vertices, bone, world, coords);

    const sameCoords = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
    const throwMessage = (fn: () => unknown): string => {
      try {
        fn();
        return '';
      } catch (err) {
        return (err as Error).message;
      }
    };

    const subjects: Array<{ name: string; text: string; doc: CompiledDocument }> = [
      { name: 'the attachment probe', text: probeModelText, doc: readModel(probeModelText, 'the attachment probe') },
      ...built
        .filter((b) => b.exits.every((e) => e === 0) && existsSync(join(b.out, MODEL_DOCUMENT_FILE)))
        .map((b) => {
          const text = readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8');
          return { name: b.name, text, doc: readModel(text, b.name) };
        }),
    ];

    const distinctVertices: CoreWeightedVertices[] = [];
    const seenTables = new Set<CompiledWeightedVertices>();
    const seenBonesArrays = new Set<readonly string[]>();
    const seenBindingsArrays = new Set<ReadonlyArray<readonly unknown[]>>();
    let totalGeometries = 0;
    let multiBoneGeometries = 0;
    let singleBoneGeometries = 0;
    let totalInfluences = 0;
    let uniqueBoneLookups = 0;
    let coordinatesHeld = 0;
    let missingErrorsHeld = 0;
    let multiBonePlantRed = 0;
    let multiBoneDeformedPlantRed = 0;
    let singleBonePlantGreen = 0;

    for (const s of subjects) {
      const posed = poseSetup(s.doc);
      const world = posed.world;
      if (world === null) continue;
      const defaultBone = world.values().next().value;
      if (defaultBone === undefined) continue;
      const reread = readModel(s.text, `${s.name} reread`);
      for (const [skinIdx, skin] of s.doc.skins.entries()) {
        const rereadSkin = reread.skins[skinIdx];
        for (const [slotName, table] of Object.entries(skin.attachments)) {
          for (const [attName, entry] of Object.entries(table)) {
            const g = entry.geometry;
            if (g === undefined || g.kind === 'region' || g.kind === 'linkedmesh' || !g.vertices.weighted) continue;
            const v = g.vertices;
            const at = `${s.name} skin "${skin.name}" slot "${slotName}" "${attName}"`;
            totalGeometries++;
            distinctVertices.push(v);

            // Cache identity on the same object, and strict isolation across distinct vertex objects (reread document + cloned bindings).
            const compiled = compiledWeightedOf(v);
            if (compiledWeightedOf(v) !== compiled) probes.push(`${at}: compiledWeightedOf did not return the cached table on a second call`);
            if (seenTables.has(compiled) || seenBonesArrays.has(compiled.bones) || seenBindingsArrays.has(compiled.bindings)) {
              probes.push(`${at}: shares its CompiledWeightedVertices table or inner arrays with another vertex object`);
            }
            seenTables.add(compiled);
            seenBonesArrays.add(compiled.bones);
            seenBindingsArrays.add(compiled.bindings);

            const rereadG = rereadSkin?.attachments[slotName]?.[attName]?.geometry;
            if (rereadG !== undefined && rereadG.kind !== 'region' && rereadG.kind !== 'linkedmesh' && rereadG.vertices.weighted) {
              const rereadV = rereadG.vertices;
              distinctVertices.push(rereadV);
              const rereadCompiled = compiledWeightedOf(rereadV);
              if (rereadV === v || rereadCompiled === compiled || rereadCompiled.bones === compiled.bones || rereadCompiled.bindings === compiled.bindings) {
                probes.push(`${at}: a second readModel shared the vertex object or its compiled table`);
              }
              seenTables.add(rereadCompiled);
              seenBonesArrays.add(rereadCompiled.bones);
              seenBindingsArrays.add(rereadCompiled.bindings);
            }

            const clonedV: CoreWeightedVertices = { weighted: true, bindings: v.bindings.map((inf) => inf.map((b) => ({ ...b }))) };
            distinctVertices.push(clonedV);
            const clonedCompiled = compiledWeightedOf(clonedV);
            if (clonedCompiled === compiled || clonedCompiled.bones === compiled.bones || clonedCompiled.bindings === compiled.bindings) {
              probes.push(`${at}: a cloned WeightedVertices object shared the compiled table`);
            }
            if (JSON.stringify(clonedCompiled) !== JSON.stringify(compiled)) {
              probes.push(`${at}: a cloned WeightedVertices object compiled to different indices or values`);
            }
            seenTables.add(clonedCompiled);
            seenBonesArrays.add(clonedCompiled.bones);
            seenBindingsArrays.add(clonedCompiled.bindings);

            // First-occurrence bone order and lookup count reduction.
            const wantBones: string[] = [];
            let geomInfluences = 0;
            for (const inf of v.bindings) {
              for (const b of inf) {
                geomInfluences++;
                if (!wantBones.includes(b.bone)) wantBones.push(b.bone);
              }
            }
            totalInfluences += geomInfluences;
            uniqueBoneLookups += compiled.bones.length;
            if (JSON.stringify(compiled.bones) !== JSON.stringify(wantBones)) {
              probes.push(`${at}: compiled.bones is ${JSON.stringify(compiled.bones)}, not first-occurrence ${JSON.stringify(wantBones)}`);
            }

            // Object.is (0 ULP) equality for worldVertices (Math.fround and EXACT_COORDS) and deformedWorldVertices.
            const gotFround = worldVertices(v, defaultBone, world);
            const wantFround = uncompiledWorld(v, defaultBone, world);
            const gotExact = worldVertices(v, defaultBone, world, EXACT_COORDS);
            const wantExact = uncompiledWorld(v, defaultBone, world, EXACT_COORDS);
            const deform = Array.from({ length: 2 * geomInfluences }, (_x, i) => Math.fround((i % 7) * 0.375 - 1.125));
            const gotDeformed = deformedWorldVertices(v, deform, defaultBone, world);
            const wantDeformed = uncompiledDeformed(v, deform, defaultBone, world);
            if (!sameCoords(gotFround, wantFround)) probes.push(`${at}: worldVertices (Math.fround) differs from per-influence lookup`);
            if (!sameCoords(gotExact, wantExact)) probes.push(`${at}: worldVertices (EXACT_COORDS) differs from per-influence lookup`);
            if (!sameCoords(gotDeformed, wantDeformed)) probes.push(`${at}: deformedWorldVertices differs from per-influence lookup`);
            coordinatesHeld += gotFround.length + gotExact.length + gotDeformed.length;

            // Missing-bone refusal order: dropping each unique bone in turn (including the last-occurring bone) throws the exact same error.
            for (const missingBone of [wantBones[0], wantBones[wantBones.length - 1]]) {
              const reduced = new Map(world);
              reduced.delete(missingBone);
              const gotErr = throwMessage(() => worldVertices(v, defaultBone, reduced));
              const wantErr = throwMessage(() => uncompiledWorld(v, defaultBone, reduced));
              const gotDefErr = throwMessage(() => deformedWorldVertices(v, deform, defaultBone, reduced));
              const wantDefErr = throwMessage(() => uncompiledDeformed(v, deform, defaultBone, reduced));
              if (gotErr === '' || gotErr !== wantErr || gotDefErr !== wantDefErr) {
                probes.push(`${at} missing "${missingBone}": threw ${JSON.stringify(gotErr)} / ${JSON.stringify(gotDefErr)}, want ${JSON.stringify(wantErr)}`);
              } else {
                missingErrorsHeld += 2;
              }
            }

            // Wrong-index plant on this geometry: red when >= 2 bound bones have distinct world matrices, green when 1 bone.
            const plantedWorld = wrongBoneIndex(v, defaultBone, world);
            const plantedDeformed = compiledDeformedWorldVertices(compileWeightedVertices(v, shiftBoneIndex), deform, world);
            if (wantBones.length === 1) {
              singleBoneGeometries++;
              if (sameCoords(plantedWorld, gotFround) && sameCoords(plantedDeformed, gotDeformed)) singleBonePlantGreen++;
              else probes.push(`${at}: 1-bone weighted geometry moved under the wrong-index plant`);
            } else {
              multiBoneGeometries++;
              const matricesDiffer = wantBones.some((b, i) => {
                const t1 = world.get(b);
                const t2 = world.get(wantBones[(i + 1) % wantBones.length]);
                return t1 !== undefined && t2 !== undefined && JSON.stringify(t1) !== JSON.stringify(t2);
              });
              if (matricesDiffer) {
                if (!sameCoords(plantedWorld, gotFround)) multiBonePlantRed++;
                else probes.push(`${at}: multi-bone weighted geometry stayed green under wrongBoneIndex`);
                if (!sameCoords(plantedDeformed, gotDeformed)) multiBoneDeformedPlantRed++;
                else probes.push(`${at}: multi-bone deformed weighted geometry stayed green under wrongBoneIndex`);
              }
            }
          }
        }
      }
    }

    // Planted shared-table cache (keyed by JSON text rather than vertex object identity): caught sharing tables across distinct vertex objects.
    const sharedByText = new Map<string, CompiledWeightedVertices>();
    const plantedSharedLookup = (v: CoreWeightedVertices): CompiledWeightedVertices => {
      const key = JSON.stringify(v);
      const kept = sharedByText.get(key) ?? compileWeightedVertices(v);
      sharedByText.set(key, kept);
      return kept;
    };
    const plantedTables = new Set(distinctVertices.map(plantedSharedLookup));
    const sharedCollisionCount = distinctVertices.length - plantedTables.size;
    if (sharedCollisionCount === 0) probes.push('a planted cache keyed by JSON text did not share a table across two distinct vertex objects');

    // Wrong-index plant on CO17's hand-written probe and on gateBuilt across all compared recipes.
    const probeSpine = dumpSkeleton(loadOracleData(probeSkeleton, probeAtlas, 'the attachment probe'), ONE);
    const probePlanted = compareDumps(probeSpine, coreDump(readModel(probeModelText), ONE, { vertices: wrongBoneIndex }), { xy: 0, m: 0 });
    const probeNamed = [...new Set(probePlanted.rows.flatMap((r) => r.findings).map((f) => /(?:attachment|clip) "[^"]+"/.exec(f)?.[0] ?? f))].sort();
    const probeWant = ['attachment "linked/a"', 'attachment "weighted/a"', 'clip "clipWeighted/a"'];
    if (JSON.stringify(probeNamed) !== JSON.stringify(probeWant)) {
      probes.push(`wrongBoneIndex on the attachment probe named [${probeNamed.join(', ')}], not [${probeWant.join(', ')}]`);
    }

    const judged = built.filter((b) => attachmentsCompared.some((r) => r.name === b.name));
    const showsMultiBoneWeighted = (b: BuiltRow): boolean => {
      const doc = readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8'));
      const source = (skin: string, slot: string, name: string): CoreWeightedVertices | undefined => {
        const g = doc.skins.find((k) => k.name === skin)?.attachments[slot]?.[name]?.geometry;
        return g?.kind === 'mesh' && g.vertices.weighted ? g.vertices : undefined;
      };
      return doc.slots.some((slot) => {
        const s = shownAttachment(doc, slot);
        const g = s === null || 'conflict' in s ? undefined : s.record.geometry;
        const v = g?.kind === 'mesh' && g.vertices.weighted ? g.vertices : g?.kind === 'linkedmesh' ? source(g.skin, g.slot, g.source) : undefined;
        return v !== undefined && compiledWeightedOf(v).bones.length > 1;
      });
    };
    const gateRed = gateBuilt(judged, { vertices: wrongBoneIndex });
    const turned = gateRed.filter((r) => r.blocks?.['setup.attachments'].verdict === 'DIFF').map((r) => r.name);
    const expectedTurned = judged.filter(showsMultiBoneWeighted).map((b) => b.name);
    const otherBlocksRed = gateRed.filter((r) => r.blocks?.['setup.bones'].verdict === 'DIFF' || r.blocks?.['setup.slots'].verdict === 'DIFF').map((r) => r.name);
    if (JSON.stringify(turned) !== JSON.stringify(expectedTurned)) {
      probes.push(`wrongBoneIndex turned [${turned.join(', ')}] red on setup.attachments; multi-bone weighted rows are [${expectedTurned.join(', ')}]`);
    }
    if (otherBlocksRed.length > 0) probes.push(`wrongBoneIndex turned bones or slots red on [${otherBlocksRed.join(', ')}]`);

    probes.push(
      ...floorProbes(
        [
          [totalGeometries, 1, `${totalGeometries} weighted geometry(ies)`],
          [multiBoneGeometries, 1, `${multiBoneGeometries} multi-bone weighted geometry(ies)`],
          [coordinatesHeld, 1, `${coordinatesHeld} coordinate(s) held at 0 ULP`],
          [multiBonePlantRed, 1, `${multiBonePlantRed} multi-bone geometry(ies) red under wrongBoneIndex`],
          [multiBoneDeformedPlantRed, 1, `${multiBoneDeformedPlantRed} deformed multi-bone geometry(ies) red under wrongBoneIndex`],
          [sharedCollisionCount, 1, `${sharedCollisionCount} collision(s) caught on a shared-table plant`],
        ],
        'so compiled weighted-vertex bone indices were not held',
      ),
    );
    const ok = probes.length === 0;
    say(
      'CO61_COMPILED_WEIGHTED_VERTEX_BONE_INDICES_POSE_BIT_FOR_BIT_AS_NAME_LOOKUPS_ISOLATE_EACH_VERTEX_OBJECT_AND_TURN_MULTI_BONE_ROWS_RED_ON_A_WRONG_INDEX',
      ok,
      probeDetail(
        ok,
        probes,
        `${totalGeometries} weighted geometry(ies) (${multiBoneGeometries} multi-bone, ${singleBoneGeometries} single-bone; ${uniqueBoneLookups} unique bone lookup(s) per pose where per-influence lookup did ${totalInfluences}): ${coordinatesHeld} posed coordinate(s) across worldVertices (Math.fround and EXACT_COORDS) and deformedWorldVertices equal by Object.is to per-influence name lookup, ${missingErrorsHeld} missing-bone throws identical; ${distinctVertices.length} distinct WeightedVertices object(s) mapped to ${seenTables.size} distinct compiled table(s) (0 shared; a text-keyed cache plant collided on ${sharedCollisionCount}); wrongBoneIndex named [${probeNamed.join(', ')}] on the probe, turned ${multiBonePlantRed}/${multiBoneGeometries} multi-bone geometry(ies) (${multiBoneDeformedPlantRed} deformed) and ${turned.length}/${judged.length} compared recipe(s) [${turned.join(', ')}] red while leaving ${singleBonePlantGreen}/${singleBoneGeometries} single-bone geometry(ies) and every unweighted row green`,
      ),
      'issue #1580: compiling weighted-vertex bone names to indices into a per-call bone array removes the per-influence map lookup while keeping the first-occurrence bone check, the influence summation order and every posed float bit-for-bit identical, with one compiled table per vertex object',
    );
  }

  // --- CO62: no walk forms the oracle's bone rows — the live track's step and the live tracks' poses the world alone --
  //
  // A walk's pose carries the bones' readings (`rawBones`), never the oracle's rows, and the rows' rounding refuses nothing, so a
  // walk that forms them forms them for nothing: the live track's step did, every pose (`RAW_SHAPE`'s `rows`), and so did the live
  // tracks' (`steppedLocalsWorld`'s `rows`). The world is posed by the same calls either way, which CO46 and CO51 hold to the batch
  // walks and spine-core. Read off the tree: `rowFormingCalls` names every call that forms the rows outside the sample's body. Planted,
  // each read red at its own site: the live track's step back on `posedBoneWorld`, and the live tracks' entry rounding the rows again —
  // the two readings before this control. The sites where the rows are the reason stay counted, so the reader is seen to find them.
  if (parent) {
    const probes: string[] = [];
    const population = srcPopulation(root);
    const live = rowFormingCalls(population);
    const formedList = (sites: readonly string[]): string => sites.map((site) => site.replace(/:\d+:/, ':')).sort().join('; ');
    const formed = formedList(live.formed);
    const reversed = rowFormingCalls(new Map([...population].reverse()));
    if (formedList(reversed.formed) !== formed) probes.push('the informational row-forming sites changed order when the source population was reversed');
    probes.push(...live.faults.map((f) => `forms the rows in a walk: ${f}`));
    const swap = (file: string, from: string, to: string): Map<string, string> | null => {
      const text = population.get(file) ?? '';
      if (text.split(from).length !== 2) return null;
      return new Map(population).set(file, text.replace(from, to));
    };
    const plants: Array<[string, string, Map<string, string> | null]> = [
      [
        'the live tracks forming rows in their implementation',
        'src/core/tracks/live.ts:',
        swap('src/core/tracks/live.ts', '=> steppedLocalsWorld(doc,', '=> posedBoneWorld(doc,'),
      ],
      [
        'the live track\'s step on the row-forming variant',
        'src/core/raw/walk.ts:',
        swap('src/core/raw/walk.ts', 'world: (sliders) => posedBoneWorldAlone(doc, anim.timelines, t, raw, anim.constraints, sliders, { ctx, before, adjustment }),', 'world: (sliders) => posedBoneWorld(doc, anim.timelines, t, raw, anim.constraints, sliders, { ctx, before, adjustment }).world,'),
      ],
      [
        'the live tracks\' entry rounding the rows it does not hand out',
        'src/core/animation/world.ts:',
        swap('src/core/animation/world.ts', '  return steppedLocals(doc, bones, plant, () => constraintRecords(doc), [], 0, sliders, step).world;', '  const posed = steppedLocals(doc, bones, plant, () => constraintRecords(doc), [], 0, sliders, step);\n  stepRows(posed);\n  return posed.world;'),
      ],
    ];
    const read: string[] = [];
    for (const [label, at, planted] of plants) {
      if (planted === null) {
        probes.push(`the plant "${label}" found no site to write: the text it rewrites is not in the tree once, so the plant must follow the tree`);
        continue;
      }
      const raised = raisedBy(rowFormingCalls(planted).faults, { was: live.faults, at });
      if (raised.length === 0) probes.push(`the plant "${label}" was not caught`);
      else read.push(`${label}: ${raised[0]}`);
    }
    const sampled = live.formed.filter((f) => f.startsWith('src/core/animation/world.ts:') && f.endsWith('posedBoneWorld calls stepRows')).length;
    probes.push(...floorProbes([[sampled, 1, `${sampled} site(s) where the sample's body rounds the rows`], [live.entries.length, 1, `${live.entries.length} function(s) of ${BONE_POSER_MODULE} a walk calls`], [read.length, plants.length, `${read.length} of ${plants.length} plant(s) read red`]], 'so the reader was not seen to find a row it must find'));
    const ok = probes.length === 0;
    say(
      'CO62_NO_WALK_FORMS_THE_ORACLES_BONE_ROWS_AND_THE_LIVE_STEP_BACK_ON_THE_ROW_FORMING_VARIANT_IS_READ_RED',
      ok,
      probeDetail(ok, probes, `${[...population.keys()].filter((p) => p.startsWith('src/core/')).length} module(s) under src/core/ read: no call forms the rows in [${[...WALK_MODULES, 'src/core/tracks/**', 'src/core/raw/**'].join(', ')}], nor in any function of ${BONE_POSER_MODULE} reached from the ${live.entries.length} they call [${live.entries.join(', ')}]; the rows are formed at ${live.formed.length} site(s) where they are the reason [${formed}]; planted, each read red at its own site — ${read.join('; ')}`),
      'the live step formed the oracle\'s bone rows on every pose and discarded them; no walk pose carries a row and their rounding refuses nothing, so a walk poses the world alone, and only a reading of the tree can show a row formed for nothing, because it moves no number',
    );
  }

  // --- CO18: a scaled weight and rotated corners, each in a copy of the core, turn exactly the rows using them red --
  unit('CO18', () => {
    const probes: string[] = [];
    const judged = built.filter((b) => attachmentsCompared.some((r) => r.name === b.name));
    const shows = (b: BuiltRow, test: (kind: string, weightedMesh: boolean) => boolean): boolean => {
      const doc = readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8'));
      return doc.slots.some((slot) => {
        const s = shownAttachment(doc, slot);
        const g = s === null || 'conflict' in s ? undefined : s.record.geometry;
        return g !== undefined && test(g.kind, g.kind === 'mesh' && g.vertices.weighted);
      });
    };
    const reached: string[] = [];
    const holes: string[] = [];
    const plants: Array<[string, CorePlant, (b: BuiltRow) => boolean]> = [
      ['a binding\'s weight scaled', { vertices: scaledWeight }, (b) => shows(b, (_k, w) => w)],
      ['the corners rotated one place', { region: rotatedCorners }, (b) => shows(b, (k) => k === 'region')],
    ];
    for (const [label, plant, uses] of plants) {
      const using = judged.filter(uses).map((b) => b.name);
      const red = gateBuilt(judged, plant);
      const turned = red.filter((r) => r.blocks?.['setup.attachments'].verdict === 'DIFF').map((r) => r.name);
      const others = red.filter((r) => r.blocks?.['setup.bones'].verdict === 'DIFF' || r.blocks?.['setup.slots'].verdict === 'DIFF' || r.blocks?.['setup.clips'].verdict === 'DIFF').map((r) => r.name);
      if (JSON.stringify(turned) !== JSON.stringify(using)) probes.push(`${label} turned [${turned.join(', ')}] red on setup.attachments; the rows using it are [${using.join(', ')}]`);
      if (others.length > 0) probes.push(`${label} turned another block red on [${others.join(', ')}]`);
      if (using.length === 0) holes.push(label);
      reached.push(`${label} ${turned.length}/${judged.length}`);
    }
    const held = probes.length === 0 && judged.length > 0;
    say(
      'CO18_A_SCALED_WEIGHT_AND_ROTATED_CORNERS_IN_A_COPY_OF_THE_CORE_TURN_EXACTLY_THE_ROWS_USING_THEM_RED',
      held,
      probeDetail(held, judged.length === 0 ? [...probes, 'no row\'s attachments were compared'] : probes, `each plant passed as a copy, never in src/: rows red on setup.attachments of those compared — ${reached.join(', ')} — exactly the rows showing a weighted mesh, and the rows showing a region; setup.bones, setup.slots and setup.clips untouched on every row`),
      'issue #931\'s positive control: a gate nobody has seen fail is not a gate, and a plant that reddened every row would not show the gate reads the weights or the corner order at all',
    );
    for (const label of holes) console.log(`          ⚠️ HOLE: no compared recipe has a row the plant "${label}" reaches, so it has no corpus row to turn red — CO17's probe is the only reading of it`);
  });

  return { UNTRIMMED4, atlasOf, modelOf, probeSkeleton, probeAtlas, ONE, probeModelText };
}
