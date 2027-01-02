import { probeDetail } from '../../../support/report.ts';
import { coreRefusal } from '../../../support/model-probes.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODEL_DOCUMENT_FILE } from '../../../../src/model.ts';
import {
  compareDumps,
  coreDump,
  dumpSkeleton,
  loadOracleData,
} from '../../../../tools/pose_oracle.ts';
import { NOT_ADMITTED, poseSetup, readModel, type CorePlant } from '../../../../src/core/index.ts';
import { type WeightedVertices as CoreWeightedVertices } from '../../../../src/core/vertices.ts';
import { attachmentReachLines, gateVerdict } from '../../../../tools/core_gate.ts';
import { type CoreContext } from '../context.ts';
import { asDoubles, probeAtlas, probeBones, probeModelText, probeSkeleton, probeSlots, probeWith, rotatedCorners, scaledWeight, trimmedRect } from './attachment-fixtures.ts';
import { ONE } from './slots.ts';

export function runCoSetupAttachments({ parent, rows, built, say }: CoreContext): void {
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
}
