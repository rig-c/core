import { Skeleton } from '@esotericsoftware/spine-core';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { runOracle } from '../../support/run-oracle.ts';
import { type OracleDump, loadOracleData, compareDumps, dumpSkeleton, dumpText } from '../../../tools/pose_oracle.ts';
import type { Say } from './dumps.ts';

export function checkBlend(say: Say, work: string, tol: { xy: number; m: number }): void {
  // --- POR10: the slot row's blend mode, read off a hand-written skeleton stating every mode, and the spec's number --
  {
    const probes: string[] = [];
    let detail = '';
    // Per slot: the blend the Spine file states (undefined: none) and the mode the header says the runtime reads.
    const stated: Array<[string, string | undefined, string | null]> = [
      ['unstated', undefined, 'Normal'],
      ['normal', 'normal', 'Normal'],
      ['additive', 'additive', 'Additive'],
      ['multiply', 'multiply', 'Multiply'],
      ['screen', 'screen', 'Screen'],
      ['upperFirst', 'Additive', 'Additive'],
      ['upperAll', 'ADDITIVE', null],
    ];
    const skeletonText = JSON.stringify({
      skeleton: { spine: '4.3.13' }, bones: [{ name: 'root' }],
      slots: stated.map(([name, blend]) => ({ name, bone: 'root', attachment: 'r', ...(blend === undefined ? {} : { blend }) })),
      skins: [{ name: 'default', attachments: Object.fromEntries(stated.map(([name]) => [name, { r: { width: 4, height: 4 } }])) }],
      // An animation keying every slot's colour: the mode is the slot's data, and no sample moves it.
      animations: { tint: { slots: Object.fromEntries(stated.map(([name]) => [name, { rgba: [{ time: 0, color: 'ff000080' }, { time: 1, color: '00ff00ff' }] }])) } },
    });
    const atlasText = 'page.png\n\tsize: 64, 64\nr\n\tbounds: 0, 0, 4, 4\n';
    try {
      const data = loadOracleData(skeletonText, atlasText, 'the blend probe');
      const dump = dumpSkeleton(data, { phase: 'grid', samples: 3, skin: 'all', physics: 'none', dt: null });
      const poses = [dump.setup, ...dump.animations.flatMap((a) => a.samples)];
      for (const pose of poses) {
        for (const [name, , mode] of stated) {
          const row = pose.slots.find((x) => x[0] === name);
          if (row === undefined || row.length !== 9 || row[8] !== mode) probes.push(`slot "${name}" reads ${JSON.stringify(row?.[8])} in a ${row?.length ?? 0}-cell row, not ${JSON.stringify(mode)} in 9`);
        }
      }
      // The header's field list, held: the pose carries no mode, the slot's data does.
      const skeleton = new Skeleton(data);
      skeleton.setupPose();
      const poseFields = Object.keys(skeleton.slots[0].appliedPose).sort();
      const POSE_FIELDS = ['attachment', 'color', 'darkColor', 'deform', 'sequenceIndex'];
      if (JSON.stringify(poseFields) !== JSON.stringify(POSE_FIELDS)) probes.push(`a slot's pose carries [${poseFields.join(', ')}], not the header's [${POSE_FIELDS.join(', ')}] — a field the row may have to carry`);
      if (!('blendMode' in data.slots[0])) probes.push('the slot data carries no blendMode, where the dumper reads it');
      // A plant in one sample's blend is the one difference named.
      const copy = JSON.parse(JSON.stringify(dump)) as OracleDump;
      const target = copy.animations[0].samples[1].slots.find((x) => x[0] === 'additive');
      if (target === undefined) probes.push('no additive row to plant into');
      else {
        target[8] = 'Screen';
        const c = compareDumps(dump, copy, tol);
        const all = [...c.document, ...c.rows.flatMap((r) => r.findings)];
        if (all.length !== 1 || !all[0].includes('slot "additive" blend "Additive" vs "Screen"')) probes.push(`the planted blend read ${c.identical ? 'IDENTICAL' : `${all.length} difference(s): ${all.slice(0, 2).join(' | ')}`}`);
      }
      // The spec's number: a document one step older is refused by name, not compared on the cells it has.
      const current = join(work, 'blend-2.json');
      const older = join(work, 'blend-1.json');
      writeFileSync(current, dumpText(dump));
      writeFileSync(older, dumpText({ ...dump, spec: 'pose-oracle/2' }));
      const refused = runOracle(['compare', older, current]);
      if (refused.status !== 2 || !refused.stderr.includes('spec is "pose-oracle/2", not "pose-oracle/4"')) probes.push(`a pose-oracle/2 document: exit ${refused.status}, stderr ${JSON.stringify(refused.stderr.trim().slice(0, 160))}`);
      detail = `${stated.length} slots stating none, the four modes, one with its first letter upper-cased and one all upper-case read [${stated.map((x) => String(x[2])).join(', ')}] in the setup row and in each of ${poses.length - 1} samples of an animation keying their colour; the pose's fields [${poseFields.join(', ')}] carry no mode; a blend planted in one sample is the one difference named; a document one spec older exits 2 by name`;
    } catch (err) {
      probes.push(`the blend probe did not load or pose: ${(err as Error).message}`);
    }
    const held = probes.length === 0;
    say(
      'POR10_THE_SLOT_ROW_CARRIES_THE_BLEND_MODE_THE_RUNTIME_READS_AND_THE_SPEC_NUMBER_MOVED_WITH_IT',
      held,
      probeDetail(held, probes, detail),
      'issue #933: the row carried the attachment, the colours and the path and no blend mode, so 36 corpus slots stating one were never judged. The mode is the slot\'s data, read off `SlotData.blendMode`; the pose\'s own field list is held here so a runtime that poses a new slot field turns this red. compare reads a row by position, so a new cell moves the spec to /2 and a /1 reader refuses it rather than read IDENTICAL over the cell it cannot see',
    );
  }
}
