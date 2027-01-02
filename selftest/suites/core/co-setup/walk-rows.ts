import { floorProbes } from '../../../support/floor-probes.ts';
import { probeDetail } from '../../../support/report.ts';
import { srcPopulation } from '../../../support/core-source-scan.ts';
import { raisedBy } from '../../../support/plant-faults.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODEL_DOCUMENT_FILE } from '../../../../src/model.ts';
import { readModel, shownAttachment, type CorePlant } from '../../../../src/core/index.ts';
import { gateBuilt, type BuiltRow } from '../../../../tools/core_gate.ts';
import { rowFormingCalls } from '../co-read/row-forming.ts';
import { type CoreContext } from '../context.ts';
import { rotatedCorners, scaledWeight } from './attachment-fixtures.ts';

export function runCoSetupWalkRows({ parent, rows, built, say, unit, root, BONE_POSER_MODULE, WALK_MODULES }: CoreContext): void {
  const attachmentsCompared = rows.filter((r) => r.blocks !== null && r.blocks['setup.attachments'].verdict !== 'SKIP');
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
}
