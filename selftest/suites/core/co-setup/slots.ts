import { FORGED_SPINE_SHA256 } from '../../../support/model-document-forgery.ts';
import { probeDetail } from '../../../support/report.ts';
import { runCli } from '../../../support/run-cli.ts';
import { coreRefusal } from '../../../support/model-probes.ts';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { UNSTATED_REFERENCE_SCALE } from '../../../../src/emit_spine.ts';
import { MODEL_DOCUMENT_FILE, type ModelSlot } from '../../../../src/model.ts';
import { Plate } from '../../../../tools/plate.ts';
import {
  compareDumps,
  coreDump,
  dumpSkeleton,
  loadOracleData,
  type OracleDocument,
  type OracleDump,
  type OracleOptions,
} from '../../../../tools/pose_oracle.ts';
import {
  readColour,
  readModel,
  type CompiledDocument,
  type CorePlant,
  type ShownResolution,
} from '../../../../src/core/index.ts';
import { gateBuild, gateBuilt, gateVerdict, slotCensusOf, slotReachLines, type BuiltRow } from '../../../../tools/core_gate.ts';
import { type CoreContext } from '../context.ts';

export const ONE: OracleOptions = { phase: 'grid', samples: 1, skin: 'all', physics: 'none', dt: null };

export const slotsAlone = (spine: OracleDump, core: OracleDocument): ReturnType<typeof compareDumps> => {
  const others = ['setup.bones', 'setup.attachments', 'setup.clips'];
  const absent: Array<[string, string]> = [...(core.absent ?? []).filter((x) => !others.includes(x[0])), ...others.map((b): [string, string] => [b, 'left out to judge the slots alone'])];
  return compareDumps(spine, { ...core, absent, setup: { ...core.setup, bones: null, attachments: null, clips: null } }, { xy: 0, m: 0 });
};

/** A `rigc-compiled/1` document from its bones, slots, skins, constraints and animations, every other section empty. */
export const modelOf = (parts: { bones: unknown[]; slots: unknown[]; skins: unknown[]; constraints?: unknown[]; animations?: unknown[] }): string =>
  JSON.stringify({
    spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE, bones: parts.bones, slots: parts.slots, skins: parts.skins, constraints: parts.constraints ?? [], events: [], animations: parts.animations ?? [],
    images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
  });

/** The rectangle `atlasOf` gives every region, as the model states it (issue #935). */
export const UNTRIMMED4 = { width: 4, height: 4, offsetX: 0, offsetY: 0, originalWidth: 4, originalHeight: 4 };

/** An atlas text of 4x4 regions of the given names on one page. */
export const atlasOf = (regions: readonly string[]): string => `page.png\n\tsize: 64, 64\n${regions.map((n) => `${n}\n\tbounds: 0, 0, 4, 4\n`).join('')}`;

export function runCoSetupSlots({ parent, rows, built, say, unit, buildProblems, free, NOTHING_HELD, work }: CoreContext): void {
  const slotCompared = rows.filter((r) => r.blocks !== null && r.blocks['setup.slots'].verdict !== 'SKIP');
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
}
