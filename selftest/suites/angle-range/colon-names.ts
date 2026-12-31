import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AngleRangeError, readBonePairs } from '../../../src/anglerange.ts';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { ANGLE_PROBE } from './probe.ts';
import { keyedAngleLine } from './readings.ts';

export function checkColonNames(say: (name: string, ok: boolean, detail: string, why: string) => void, fps: number, lines: (run: ReturnType<typeof runCli> | null) => string[]): void {
  // AR10, AR11 — issue #1802: bone names carrying ":" resolve when unique, refuse when ambiguous, and keep one-colon unknown messages unchanged.
  {
    const { base, link } = ANGLE_PROBE;
    const colonDirs = writeProbeRig({
      bones: [
        { name: 'root' },
        { name: 'a:base', parent: 'root', x: 0, y: 0, length: base.length },
        { name: 'a:link', parent: 'a:base', x: link.x, y: 0, length: link.length },
        { name: 'a:tail', parent: 'a:base', x: link.x, y: 0, length: link.length },
        { name: 'a', parent: 'root', x: -40, y: 0, length: 20 },
        { name: 'b:c', parent: 'root', x: -40, y: 10, length: 20 },
        { name: 'a:b', parent: 'root', x: -40, y: 20, length: 20 },
        { name: 'c', parent: 'root', x: -40, y: 30, length: 20 },
      ],
      slots: [
        { name: 'base', bone: 'a:base', attachment: 'block' },
        { name: 'link', bone: 'a:link', attachment: 'block' },
        { name: 'tail', bone: 'a:tail', attachment: 'marker' },
        { name: 's_a', bone: 'a', attachment: 'marker' },
        { name: 's_bc', bone: 'b:c', attachment: 'marker' },
        { name: 's_ab', bone: 'a:b', attachment: 'marker' },
        { name: 's_c', bone: 'c', attachment: 'marker' },
      ],
      skins: {
        default: {
          base: { block: { image: 'block.png' } },
          link: { block: { image: 'block.png' } },
          tail: { marker: { image: 'marker.png' } },
          s_a: { marker: { image: 'marker.png' } },
          s_bc: { marker: { image: 'marker.png' } },
          s_ab: { marker: { image: 'marker.png' } },
          s_c: { marker: { image: 'marker.png' } },
        },
      },
    });
    const keys = (ps: ReadonlyArray<readonly [number, number]>): Array<{ t: number; v: number[] }> => ps.map(([t, v]) => ({ t, v: [v] }));
    const colonMotionPath = join(colonDirs.dir, 'colon.motion.json');
    writeFileSync(
      colonMotionPath,
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          archetype: 'static_probe',
          cut: 'static_probe',
          easings: {},
          physics: {
            tail_swing: { bone: 'a:tail', rotate: 1, inertia: ANGLE_PROBE.inertia.low, strength: 60, damping: 0.85, mass: 1, mix: 1 },
          },
          animations: {
            turn: {
              duration: ANGLE_PROBE.turnDuration,
              loop: false,
              tracks: [
                { bone: 'a:base', property: 'rotate', keys: keys(base.turn) },
                { bone: 'a:link', property: 'rotate', keys: keys(link.turn) },
              ],
            },
            spin: { duration: ANGLE_PROBE.spinDuration, loop: false, tracks: [{ bone: 'a:link', property: 'rotate', keys: keys([[0, 0], [ANGLE_PROBE.spinDuration, link.spin]]) }] },
          },
        },
        null,
        2,
      )}\n`,
    );
    const colonBuild = runCli(['build', '--rig', colonDirs.rigPath, '--motion', colonMotionPath, '--images', colonDirs.dir, '--out', colonDirs.outDir]);

    const posProbes: string[] = [];
    const parsed = readBonePairs('a:link:a:base,a:tail:a:base', ['root', 'a:base', 'a:link', 'a:tail']);
    if (JSON.stringify(parsed) !== JSON.stringify([{ bone: 'a:link', relativeTo: 'a:base' }, { bone: 'a:tail', relativeTo: 'a:base' }])) {
      posProbes.push(`readBonePairs returned ${JSON.stringify(parsed)}`);
    }
    if (colonBuild.status !== 0) {
      posProbes.push(`colon angle probe did not build (exit ${String(colonBuild.status)}): ${(colonBuild.stdout + colonBuild.stderr).trim().slice(-300)}`);
    } else {
      const wantTurn = keyedAngleLine('turn', 'a:link', 'a:base', link.turn, ANGLE_PROBE.turnDuration, fps);
      const wantSpin = keyedAngleLine('spin', 'a:link', 'a:base', [[0, 0], [ANGLE_PROBE.spinDuration, link.spin]], ANGLE_PROBE.spinDuration, fps);
      for (const [label, extra] of [['core', []], ['spine', ['--poser', 'spine']]] as const) {
        const out = join(colonDirs.dir, `r_${label}`);
        const run = runCli(['render', '--candidate', colonDirs.outDir, '--angle-range', 'a:link:a:base,a:tail:a:base', ...extra, '--max', '64', '--out', out]);
        if (run.status !== 0) {
          posProbes.push(`render (${label}) exited ${String(run.status)}: ${run.stderr.trim().slice(0, 240)}`);
          continue;
        }
        const gotLines = lines(run);
        for (const want of [wantTurn, wantSpin]) {
          if (!gotLines.includes(want)) posProbes.push(`render (${label}) missing line ${JSON.stringify(want)} in ${JSON.stringify(gotLines)}`);
        }
      }
    }
    say(
      'AR10_COLON_CARRYING_BONE_NAMES_RESOLVE_ON_BOTH_POSERS',
      posProbes.length === 0,
      probeDetail(posProbes.length === 0, posProbes, '"a:link:a:base,a:tail:a:base" resolves by unique ":" split into known bones and prints the keyed ranges on both posers'),
      'issue #1802: composed builds prefix bone names with "<character>:", so counting colons blocked reading them',
    );

    const negProbes: string[] = [];
    const expectBoneErr = (raw: string, bones: readonly string[], exact: string): void => {
      try {
        readBonePairs(raw, bones);
        negProbes.push(`${JSON.stringify(raw)} resolved instead of throwing`);
      } catch (err) {
        const got = err instanceof AngleRangeError ? err.message : `non-AngleRangeError: ${(err as Error).message}`;
        if (got !== exact) negProbes.push(`${JSON.stringify(raw)} threw ${JSON.stringify(got)}, required ${JSON.stringify(exact)}`);
      }
    };
    expectBoneErr(
      'link:nope',
      ['root', 'base', 'link', 'tail', 'vane'],
      '--angle-range: entry 0 names relative-to bone "nope", which this skeleton does not have; its bones are [root, base, link, tail, vane]',
    );
    expectBoneErr(
      'nope:base',
      ['root', 'base', 'link', 'tail', 'vane'],
      '--angle-range: entry 0 names bone "nope", which this skeleton does not have; its bones are [root, base, link, tail, vane]',
    );
    expectBoneErr(
      'a:b:c',
      ['root', 'a', 'b:c', 'a:b', 'c'],
      '--angle-range: entry 0 "a:b:c" is ambiguous — it matches 2 pairs of existing bones ["a" : "b:c", "a:b" : "c"]; a pair entry must have a single ":" split into known bones',
    );
    expectBoneErr(
      'a:link:a:link',
      ['root', 'a:base', 'a:link'],
      '--angle-range: entry 0 reads bone "a:link" against itself, which is 0° on every frame — name a second bone',
    );
    expectBoneErr(
      'a:link:a:base,a:link:a:base',
      ['root', 'a:base', 'a:link'],
      '--angle-range: entry 1 names "a:link:a:base" again — entry 0 already reads it',
    );
    if (colonBuild.status === 0) {
      const ambOut = join(colonDirs.dir, 'ambiguous_out');
      const ambRun = runCli(['render', '--candidate', colonDirs.outDir, '--angle-range', 'a:b:c', '--max', '64', '--out', ambOut]);
      if (ambRun.status !== 2 || !ambRun.stderr.includes('["a" : "b:c", "a:b" : "c"]') || existsSync(ambOut)) {
        negProbes.push(`CLI ambiguous "a:b:c": exit ${String(ambRun.status)}, stderr ${JSON.stringify(ambRun.stderr.trim())}`);
      }
      const missOut = join(colonDirs.dir, 'miss_out');
      const missRun = runCli(['render', '--candidate', colonDirs.outDir, '--angle-range', 'a:link:a:nope', '--max', '64', '--out', missOut]);
      if (missRun.status !== 2 || !missRun.stderr.includes('entry 0 "a:link:a:nope" has no ":" where both sides are bones this skeleton has; its bones are [root, a:base, a:link, a:tail, a, b:c, a:b, c]') || existsSync(missOut)) {
        negProbes.push(`CLI unmatched "a:link:a:nope": exit ${String(missRun.status)}, stderr ${JSON.stringify(missRun.stderr.trim())}`);
      }
    }
    say(
      'AR11_AMBIGUOUS_AND_UNMATCHED_COLON_ENTRIES_ARE_REFUSED_BY_NAME',
      negProbes.length === 0,
      probeDetail(negProbes.length === 0, negProbes, 'ambiguous "a:b:c" exits 2 naming ["a" : "b:c", "a:b" : "c"] with nothing written; self-pair and duplicate hold on colon names; one-colon unknown refusal is unchanged'),
      'issue #1802: ambiguous ":" splits are refused naming each reading, and one-colon unknown diagnostics stay byte-identical',
    );
  }
}
