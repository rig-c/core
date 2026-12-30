import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, basename } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { runOracle } from '../../support/run-oracle.ts';
import { type OracleDump, compareDumps, type BoneRow } from '../../../tools/pose_oracle.ts';
import { type Dumps, type Say } from './dumps.ts';

export function checkSubtrees(say: Say, dumps: Dumps, tol: { xy: number; m: number }): void {
  const { work, buildDir, noneA, stepA, none, step } = dumps;
  // --- POR05: an ill-conditioned bone is excluded with its descendants, counted, never compared --
  {
    const probes: string[] = [];
    let detail = '';
    if (none !== null) {
      const parentOf = new Map(none.setup.bones.map((b) => [b[0], b[8]]));
      const collapsed = none.setup.bones.find((b) => b[8] !== null && none.setup.bones.some((c) => c[8] === b[0]))?.[0] ?? null;
      if (collapsed === null) probes.push('the probe has no bone with both a parent and a child');
      else {
        const under = (name: string): boolean => {
          for (let at: string | null = name; at !== null; at = parentOf.get(at) ?? null) if (at === collapsed) return true;
          return false;
        };
        const subtree = none.setup.bones.filter((b) => under(b[0])).map((b) => b[0]);
        const child = subtree.find((n) => n !== collapsed) ?? null;
        const outside = none.setup.bones.find((b) => !under(b[0]))?.[0] ?? null;
        const copy = JSON.parse(JSON.stringify(none)) as OracleDump;
        const row = (name: string): BoneRow => copy.setup.bones.find((b) => b[0] === name) as BoneRow;
        const c0 = row(collapsed);
        [c0[3], c0[4], c0[5], c0[6]] = [0, 0, 0, 0];
        if (child !== null) row(child)[1] = (row(child)[1] as number) + 1;
        const quiet = compareDumps(none, copy, tol);
        const setupRow = quiet.rows[0];
        if (child === null) probes.push(`bone "${collapsed}" has no descendant to move`);
        if (!quiet.identical) probes.push(`a collapsed "${collapsed}" and its moved child read ${quiet.first}`);
        if (setupRow.excluded !== subtree.length) {
          probes.push(`the setup row excluded ${setupRow.excluded} bone(s); "${collapsed}" and its descendants are ${subtree.length}`);
        }
        if (outside === null) probes.push('no bone outside the collapsed subtree to move');
        else {
          row(outside)[1] = (row(outside)[1] as number) + 1;
          const loud = compareDumps(none, copy, tol);
          if (loud.identical || !(loud.first ?? '').includes(`bone "${outside}"`)) {
            probes.push(`bone "${outside}", outside the subtree, moved 1 and compare read ${loud.first ?? 'IDENTICAL'}`);
          }
        }
        detail =
          `bone "${collapsed}"'s matrix zeroed and its descendant "${child}" moved 1 in one document: IDENTICAL with ` +
          `${setupRow.excluded} bone(s) excluded at the setup pose (${subtree.join(', ')}); the same move on "${outside}", ` +
          'outside that subtree, is named';
      }
    } else probes.push('no dump to plant into');
    const held = probes.length === 0;
    say(
      'POR05_AN_ILL_CONDITIONED_BONE_IS_EXCLUDED_WITH_ITS_DESCENDANTS_AND_COUNTED',
      held,
      probeDetail(held, probes, detail),
      'the rule the exam\'s calibration derived, and the one clause of this comparator that makes a difference NOT ' +
        'count — so it is the clause that most needs a fence: it reaches exactly the collapsed bone and what hangs ' +
        'under it, and a move one bone outside it is still named',
    );
  }

  // --- POR06: a bad input exits 2, by name, and writes nothing --
  {
    const probes: string[] = [];
    const emptyDir = join(work, 'empty');
    mkdirSync(emptyDir, { recursive: true });
    const notOracle = join(work, 'not-oracle.json');
    writeFileSync(notOracle, '{"spec":"rigc-frames/1"}\n');
    const out = join(work, 'refused.json');
    const cases: Array<[string, string[], string]> = [
      ['a phase that does not exist', ['dump', buildDir, '--out', out, '--phase', 'sideways'], '--phase "sideways" is not one of grid, off, irr, dense'],
      ['--dt without stepping', ['dump', buildDir, '--out', out, '--dt', '1/60'], '--physics none steps nothing'],
      ['a skin the rig does not declare', ['dump', buildDir, '--out', out, '--skin', 'nosuch'], '--skin "nosuch": no such skin; this skeleton declares [default, alt]'],
      ['a directory rigc did not build', ['dump', emptyDir, '--out', out], 'has no skeleton.json and no skeleton.atlas'],
      ['a document that is not an oracle dump', ['compare', notOracle, noneA], 'spec is "rigc-frames/1", not "pose-oracle/4"'],
      ['two dumps posed under different options', ['compare', noneA, stepA], 'posed under different options'],
    ];
    for (const [label, args, expect] of cases) {
      const run = runOracle(args);
      if (run.status !== 2) probes.push(`${label}: exit ${run.status}, not 2`);
      if (!run.stderr.includes(expect)) probes.push(`${label}: stderr ${JSON.stringify(run.stderr.trim().slice(0, 200))} does not say ${JSON.stringify(expect)}`);
      if (existsSync(out)) {
        probes.push(`${label}: ${basename(out)} was written by a refused run`);
        rmSync(out);
      }
    }
    const held = probes.length === 0;
    say(
      'POR06_A_BAD_INPUT_EXITS_2_BY_NAME_AND_WRITES_NOTHING',
      held,
      probeDetail(held, probes, `${cases.length} refusals, each exit 2 with its sentence and no file written: ${cases.map(([l]) => l).join('; ')}`),
      'exit 2 is the third answer the brief asks for — not IDENTICAL, not DIFF, but "these two cannot be compared" — ' +
        'and a comparison across two sampling schedules would print a DIFF that is a fact about the flags',
    );
  }

  // --- POR07: stepping moves the physics bone's subtree and nothing else --
  {
    const probes: string[] = [];
    let moved: string[] = [];
    let worst = 0;
    if (none !== null && step !== null && none.physics.length > 0) {
      const physicsBones = new Set(none.physics.map((p) => p.bone));
      const parentOf = new Map(none.setup.bones.map((b) => [b[0], b[8]]));
      const underPhysics = (name: string): boolean => {
        for (let at: string | null = name; at !== null; at = parentOf.get(at) ?? null) if (physicsBones.has(at)) return true;
        return false;
      };
      const c = compareDumps({ ...none, options: step.options }, step, tol);
      worst = c.worstXy + c.worstM;
      const named = c.rows.flatMap((r) => r.findings).map((f) => /: bone "([^"]+)"/.exec(f)?.[1] ?? null);
      moved = [...new Set(named.filter((n): n is string => n !== null))].sort();
      if (c.identical) probes.push('the stepped dump is IDENTICAL to the unstepped one, so stepping stepped nothing');
      const stray = moved.filter((n) => !underPhysics(n));
      if (stray.length > 0) probes.push(`bones outside every physics constraint's subtree moved: ${stray.join(', ')}`);
      const other = c.rows.flatMap((r) => r.findings).filter((f) => !/: bone "/.test(f));
      if (other.length > 0) probes.push(`stepping changed something other than bones: ${other.slice(0, 3).join(' | ')}`);
    } else probes.push(none === null || step === null ? 'no dumps to compare' : 'the probe declares no physics constraint');
    const held = probes.length === 0;
    say(
      'POR07_STEPPED_PHYSICS_MOVES_THE_PHYSICS_BONES_AND_NOTHING_THEY_DO_NOT_CARRY',
      held,
      probeDetail(
        held,
        probes,
        `--physics step against --physics none on the probe: bones named ${moved.join(', ')} — each a physics ` +
          `constraint's bone or under one — worst Δxy+Δabcd ${worst.toFixed(6)}`,
      ),
      'the stepped phase is new, and a stepping loop that forgot `update(delta)` would dump byte-identically twice ' +
        'and match itself for ever; comparing it with the unstepped dump is what shows it simulates, and the ' +
        'subtree clause is what shows it simulates only what the constraints hold',
    );
  }
}
