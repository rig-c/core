import {
  type SkeletonData,
  IkConstraintData,
  TransformConstraintData,
  PathConstraintData,
  SliderData,
} from '@esotericsoftware/spine-core';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeBoneRotation } from '../../support/bone-rotation.ts';
import { probeDetail } from '../../support/report.ts';
import { runOracle } from '../../support/run-oracle.ts';
import {
  type OracleDump,
  loadOracleData,
  compareDumps,
  ORACLE_GRID,
  type OracleSample,
} from '../../../tools/pose_oracle.ts';
import { type Dumps, type Say } from './dumps.ts';

/**
 * The bone a planted setup rotation should be named by: the last bone in
 * skeleton order that no other bone reads — it has no child, and no constraint
 * takes it as its target, source, slot bone or slider bone. A physics
 * constraint's own bone qualifies, since under `Physics.none` the constraint
 * does nothing. Chosen off the skeleton rather than by name, so the plant does
 * not know which rig it is in.
 */
function unreadBone(data: SkeletonData): string | null {
  const read = new Set<string>();
  for (const bone of data.bones) if (bone.parent) read.add(bone.parent.name);
  for (const c of data.constraints) {
    if (c instanceof IkConstraintData) read.add(c.target.name);
    else if (c instanceof TransformConstraintData) read.add(c.source.name);
    else if (c instanceof PathConstraintData) read.add(c.slot.boneData.name);
    else if (c instanceof SliderData && c.bone !== null) read.add(c.bone.name);
  }
  const candidates = data.bones.filter((b) => b.parent !== null && !read.has(b.name));
  return candidates.length === 0 ? null : candidates[candidates.length - 1].name;
}

export function checkDifferences(say: Say, dumps: Dumps, tol: { xy: number; m: number }): void {
  const { work, buildDir, buildOk, dumpAt, readDump, noneA, none } = dumps;
  // --- POR03: one bone's setup rotation moved 1°, named by bone, animation and sample --
  {
    const probes: string[] = [];
    const skeletonText = buildOk ? readFileSync(join(buildDir, 'skeleton.json'), 'utf8') : '';
    const atlasText = buildOk ? readFileSync(join(buildDir, 'skeleton.atlas'), 'utf8') : '';
    const data = buildOk ? loadOracleData(skeletonText, atlasText, 'the probe build') : null;
    const bone = data === null ? null : unreadBone(data);
    let run: ReturnType<typeof runOracle> | null = null;
    let named = 0;
    let rows = 0;
    if (data !== null && bone === null) probes.push('the probe has no bone that no other bone or constraint reads');
    if (data !== null && bone !== null) {
      const raw = JSON.parse(skeletonText) as { bones: Array<{ name: string; rotation?: number }> };
      const was = raw.bones.find((b) => b.name === bone)?.rotation ?? 0;
      const mutantDir = join(work, 'mutant');
      mkdirSync(mutantDir, { recursive: true });
      writeFileSync(join(mutantDir, 'skeleton.json'), writeBoneRotation(skeletonText, bone, was + 1));
      writeFileSync(join(mutantDir, 'skeleton.atlas'), atlasText);
      const mutantPath = join(work, 'mutant.json');
      const dumped = dumpAt(mutantDir, mutantPath);
      if (dumped.status !== 0) probes.push(`the mutant did not dump: ${dumped.stderr.slice(0, 200)}`);
      run = runOracle(['compare', noneA, mutantPath]);
      if (run.status !== 1) probes.push(`compare exited ${run.status} on the mutant, not 1`);
      if (!run.stdout.includes(`DIFF — first difference: the setup pose: bone "${bone}"`)) {
        probes.push(`the verdict line does not name bone "${bone}" at the setup pose: ${JSON.stringify(run.stdout.trim().split('\n').pop())}`);
      }
      const mutant = readDump(mutantPath);
      if (none !== null && mutant !== null) {
        const c = compareDumps(none, mutant, tol);
        for (const row of c.rows) {
          rows++;
          const sample = row.name === '(setup)' ? 'the setup pose' : `animation "${row.name}" t=${none.animations.find((a) => a.name === row.name)?.samples[0]?.t}`;
          const first = row.findings[0] ?? '';
          if (first.startsWith(`${sample}: bone "${bone}"`)) named++;
          else probes.push(`${row.name}: the first difference is ${JSON.stringify(first.slice(0, 160))}, not bone "${bone}" at ${sample}`);
          if (!run.stdout.includes(row.name === '(setup)' ? '(setup)' : JSON.stringify(row.name))) probes.push(`the printed report has no row for ${row.name}`);
        }
      }
    }
    const held = probes.length === 0 && rows > 0;
    say(
      'POR03_A_SETUP_ROTATION_MOVED_ONE_DEGREE_IS_NAMED_BY_BONE_ANIMATION_AND_SAMPLE',
      held,
      probeDetail(
        held,
        probes,
        `bone "${bone}" — the last bone no other bone or constraint reads — turned 1° in a copy of the build: compare ` +
          `exits 1, and the first difference in each of the ${rows} row(s) (the setup pose and every animation) is that ` +
          `bone at that row's first sample (${named}/${rows})`,
      ),
      'the brief\'s row (b): the smallest plant a rig spec could plausibly carry by mistake, and the three names an ' +
        'agent needs to act on it. The bone is the last one nothing else reads, so being FIRST in every row is a claim ' +
        'the comparator has to earn — any bone ahead of it in skeleton order that moved would be a comparator that ' +
        'reports noise',
    );
  }

  // --- POR04: a planted difference in each field the dump added is named, alone --
  {
    const probes: string[] = [];
    const planted: string[] = [];
    const nudge = 2 / ORACLE_GRID;
    const plant = (label: string, edit: (d: OracleDump) => string | null, expect: string): void => {
      if (none === null) return;
      const copy = JSON.parse(JSON.stringify(none)) as OracleDump;
      const miss = edit(copy);
      if (miss !== null) {
        probes.push(`${label}: ${miss}`);
        return;
      }
      const c = compareDumps(none, copy, tol);
      const all = [...c.document, ...c.rows.flatMap((r) => r.findings)];
      if (c.identical) probes.push(`${label}: compare read IDENTICAL over the plant`);
      else if (all.length !== 1) probes.push(`${label}: ${all.length} differences named, not the one planted: ${all.slice(0, 3).join(' | ')}`);
      else if (!all[0].includes(expect)) probes.push(`${label}: named ${JSON.stringify(all[0].slice(0, 160))}, which does not say ${JSON.stringify(expect)}`);
      else planted.push(label);
    };
    const firstSample = (d: OracleDump, has: (s: OracleSample) => boolean): OracleSample | null =>
      d.animations.flatMap((a) => a.samples).find(has) ?? null;
    plant('a mesh vertex moved 2e-6', (d) => {
      const s = firstSample(d, (x) => x.attachments.some((a) => a[2] === 'mesh'));
      const row = s?.attachments.find((a) => a[2] === 'mesh');
      if (!row || row[3][0] === null) return 'no mesh row to plant into';
      row[3][0] = (row[3][0] as number) + nudge;
      return null;
    }, 'vertex 0 moved 0.000002');
    plant('two draw-order entries swapped', (d) => {
      const s = firstSample(d, (x) => x.drawOrder.length >= 2);
      if (!s) return 'no draw order of two slots';
      [s.drawOrder[0], s.drawOrder[1]] = [s.drawOrder[1], s.drawOrder[0]];
      return null;
    }, 'draw order differs from position 0');
    plant('a fired event renamed', (d) => {
      const s = firstSample(d, (x) => x.events.length > 0);
      if (!s) return 'no sample fires an event';
      s.events[0][0] = `${s.events[0][0]}_renamed`;
      return null;
    }, 'events fired');
    plant('a clip polygon vertex moved 2e-6', (d) => {
      const s = firstSample(d, (x) => x.clips.length > 0);
      if (!s || s.clips[0][3][0] === null) return 'no clip to plant into';
      s.clips[0][3][0] = (s.clips[0][3][0] as number) + nudge;
      return null;
    }, 'vertex 0 moved 0.000002');
    plant('a clip end slot changed', (d) => {
      const s = firstSample(d, (x) => x.clips.length > 0);
      if (!s) return 'no clip to plant into';
      s.clips[0][2] = `${s.clips[0][2]}_elsewhere`;
      return null;
    }, 'end slot');
    plant('a dark colour moved 2e-6', (d) => {
      const s = firstSample(d, (x) => x.slots.some((slot) => slot[6] !== null && slot[6][0] !== null && (slot[6][0] as number) < 1));
      const slot = s?.slots.find((x) => x[6] !== null && x[6][0] !== null && (x[6][0] as number) < 1);
      if (!slot || slot[6] === null) return 'no dark colour below 1 to plant into';
      slot[6][0] = (slot[6][0] as number) + nudge;
      return null;
    }, 'dark colour');
    const held = probes.length === 0 && planted.length > 0;
    say(
      'POR04_A_PLANT_IN_EACH_FIELD_THE_DUMP_ADDED_IS_NAMED_AND_NOTHING_ELSE_IS',
      held,
      probeDetail(
        held,
        probes,
        `${planted.length} plants, each at two steps of the grid, each the ONE difference compare names: ${planted.join('; ')}`,
      ),
      'the dump grew five kinds of number the prototype never compared — world vertices, draw order, events, clip ' +
        'polygons and their end slots, dark colours — and a field nobody has seen go red is not compared, it is ' +
        'carried. "Alone" is the half that keeps a plant from passing by making everything noisy',
    );
  }
}
