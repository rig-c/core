import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { readSeamPairs, SeamError } from '../../../src/seam.ts';
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { readSeamProbe } from './readings.ts';

export function runColonControls(reading: ReturnType<typeof readSeamProbe>, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const { probe, work, motionPath, fileOf, cli } = reading;
  // SE62, SE63 — issue #1802: slot names carrying ":" resolve when unique, refuse when ambiguous, and keep one-colon unknown messages unchanged.
  {
    const colonDir = join(work, 'colon_seam');
    mkdirSync(colonDir, { recursive: true });
    const colonRig = JSON.parse(readFileSync(probe.rigPath, 'utf8')) as {
      slots: Array<{ name: string; bone: string; attachment: string }>;
      skins: { default: Record<string, Record<string, unknown>> };
    };
    colonRig.slots = [
      ...colonRig.slots.map((s) => ({ ...s, name: `a:${s.name}` })),
      { name: 'a', bone: 'thigh', attachment: 'leg' },
      { name: 'b:c', bone: 'thigh', attachment: 'leg' },
      { name: 'a:b', bone: 'thigh', attachment: 'leg' },
      { name: 'c', bone: 'thigh', attachment: 'leg' },
    ];
    const oldSkin = colonRig.skins.default;
    colonRig.skins.default = {
      'a:leg': oldSkin.leg,
      'a:skirt': oldSkin.skirt,
      'a:leg_front': oldSkin.leg_front,
      a: oldSkin.leg,
      'b:c': oldSkin.leg,
      'a:b': oldSkin.leg,
      c: oldSkin.leg,
    };
    const colonMotion = JSON.parse(readFileSync(motionPath, 'utf8')) as {
      animations: { swing_behind: { drawOrder: Array<{ offsets?: Array<{ slot: string; offset: number }> }> } };
    };
    if (colonMotion.animations.swing_behind.drawOrder[0]?.offsets?.[0] !== undefined) {
      colonMotion.animations.swing_behind.drawOrder[0].offsets[0].slot = 'a:leg';
    }
    const colonRigPath = join(colonDir, 'colon.rig.json');
    const colonMotionPath = join(colonDir, 'colon.motion.json');
    const colonBuilt = join(colonDir, 'spine');
    writeFileSync(colonRigPath, `${JSON.stringify(colonRig, null, 2)}\n`);
    writeFileSync(colonMotionPath, `${JSON.stringify(colonMotion, null, 2)}\n`);
    const colonBuild = runCli(['build', '--rig', colonRigPath, '--motion', colonMotionPath, '--images', probe.imagesDir, '--out', colonBuilt]);

    const posProbes: string[] = [];
    const issueExample = readSeamPairs('a:x:a:y', ['a:x', 'a:y']);
    if (JSON.stringify(issueExample) !== JSON.stringify([{ a: 'a:x', b: 'a:y' }])) {
      posProbes.push(`readSeamPairs("a:x:a:y", ["a:x", "a:y"]) returned ${JSON.stringify(issueExample)}`);
    }
    if (colonBuild.status !== 0) {
      posProbes.push(`colon seam probe did not build (exit ${String(colonBuild.status)}): ${(colonBuild.stdout + colonBuild.stderr).trim().slice(-300)}`);
    } else {
      const baseTurn = cli.get('turn')?.find((p) => p.a === 'skirt' && p.b === 'leg');
      for (const [label, extra] of [['core', []], ['spine', ['--poser', 'spine']]] as const) {
        const out = join(colonDir, `render_${label}`);
        const run = runCli(['render', '--candidate', colonBuilt, '--animation', 'turn', '--seam', 'a:skirt:a:leg,a:leg_front:a:leg', ...extra, '--max', '64', '--out', out]);
        if (run.status !== 0) {
          posProbes.push(`render (${label}) exited ${String(run.status)}: ${run.stderr.trim().slice(0, 240)}`);
          continue;
        }
        const file = fileOf(out, 'turn');
        const got = file?.pairs.find((p) => p.a === 'a:skirt' && p.b === 'a:leg');
        if (got === undefined || baseTurn === undefined || JSON.stringify(got.gap) !== JSON.stringify(baseTurn.gap) || JSON.stringify(got.opens) !== JSON.stringify(baseTurn.opens)) {
          posProbes.push(`render (${label}) "a:skirt:a:leg" gap reading differs from unprefixed "skirt:leg"`);
        }
      }
    }
    say(
      'SE62_COLON_CARRYING_SLOT_NAMES_RESOLVE_ON_BOTH_POSERS',
      posProbes.length === 0,
      probeDetail(posProbes.length === 0, posProbes, '"a:x:a:y" over [a:x, a:y] resolves, and "a:skirt:a:leg,a:leg_front:a:leg" reads the same gap on "turn" on both posers'),
      'issue #1802: the observation opened on `a:x:a:y` over `<character>:<slot>` names',
    );

    const negProbes: string[] = [];
    const expectSeamErr = (raw: string, slots: readonly string[], exact: string): void => {
      try {
        readSeamPairs(raw, slots);
        negProbes.push(`${JSON.stringify(raw)} resolved instead of throwing`);
      } catch (err) {
        const got = err instanceof SeamError ? err.message : `non-SeamError: ${(err as Error).message}`;
        if (got !== exact) negProbes.push(`${JSON.stringify(raw)} threw ${JSON.stringify(got)}, required ${JSON.stringify(exact)}`);
      }
    };
    expectSeamErr(
      'skirt:nope',
      ['leg', 'skirt', 'leg_front'],
      '--seam: entry 0 names slot "nope", which this skeleton does not have; its slots are [leg, skirt, leg_front]',
    );
    expectSeamErr(
      'nope:leg',
      ['leg', 'skirt', 'leg_front'],
      '--seam: entry 0 names slot "nope", which this skeleton does not have; its slots are [leg, skirt, leg_front]',
    );
    expectSeamErr(
      'a:b:c',
      ['a', 'b:c', 'a:b', 'c'],
      '--seam: entry 0 "a:b:c" is ambiguous — it matches 2 pairs of existing slots ["a" : "b:c", "a:b" : "c"]; a pair entry must have a single ":" split into known slots',
    );
    expectSeamErr(
      'a:x:a:x',
      ['a:x', 'a:y'],
      '--seam: entry 0 pairs slot "a:x" with itself — a seam is between two slots\' drawings',
    );
    expectSeamErr(
      'a:x:a:y,a:y:a:x',
      ['a:x', 'a:y'],
      '--seam: entry 1 names "a:y:a:x" again — entry 0 already reads "a:x:a:y", and the reading is the same both ways',
    );
    if (colonBuild.status === 0) {
      const ambOut = join(colonDir, 'ambiguous_out');
      const ambRun = runCli(['render', '--candidate', colonBuilt, '--animation', 'turn', '--seam', 'a:b:c', '--max', '64', '--out', ambOut]);
      if (ambRun.status !== 2 || !ambRun.stderr.includes('["a" : "b:c", "a:b" : "c"]') || existsSync(ambOut)) {
        negProbes.push(`CLI ambiguous "a:b:c": exit ${String(ambRun.status)}, stderr ${JSON.stringify(ambRun.stderr.trim())}`);
      }
      const missOut = join(colonDir, 'miss_out');
      const missRun = runCli(['render', '--candidate', colonBuilt, '--animation', 'turn', '--seam', 'a:skirt:a:nope', '--max', '64', '--out', missOut]);
      if (missRun.status !== 2 || !missRun.stderr.includes('entry 0 "a:skirt:a:nope" has no ":" where both sides are slots this skeleton has; its slots are [a:leg, a:skirt, a:leg_front, a, b:c, a:b, c]') || existsSync(missOut)) {
        negProbes.push(`CLI unmatched "a:skirt:a:nope": exit ${String(missRun.status)}, stderr ${JSON.stringify(missRun.stderr.trim())}`);
      }
    }
    say(
      'SE63_AMBIGUOUS_AND_UNMATCHED_COLON_ENTRIES_ARE_REFUSED_BY_NAME',
      negProbes.length === 0,
      probeDetail(negProbes.length === 0, negProbes, 'ambiguous "a:b:c" exits 2 naming ["a" : "b:c", "a:b" : "c"] with nothing written; self-pair and symmetric duplicate hold on colon names; one-colon unknown refusal is unchanged'),
      'issue #1802: ambiguous ":" splits are refused naming each reading, and one-colon unknown diagnostics stay byte-identical',
    );
  }
}
