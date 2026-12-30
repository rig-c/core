import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FrameSetDirError, frameSetDir, frameSetDirs } from '../../../src/render_shared.ts';
import { FRAMES_SIDECAR, type FramesSidecar, PROTOCOL_FPS } from '../../../src/render.ts';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { setLineFaults, frameSetSpelling, type Say } from './spelling.ts';

/**
 * The probe rig with one rotation per name in `names`, keyed as the names are given (issue #1744): a name a folder
 * cannot hold and a pair one case-insensitive filesystem would make one folder of are both legal animation names.
 */
function buildNamedProbe(names: readonly string[]): { outDir: string; work: string; built: string[] } {
  const dirs = writeProbeRig();
  const motionPath = join(dirs.dir, 'named.motion.json');
  const animations = Object.fromEntries(
    names.map((name, i) => [name, { duration: 0.5, loop: false, tracks: [{ bone: 'block', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [10 * (i + 1)] }] }] }]),
  );
  writeFileSync(motionPath, `${JSON.stringify({ ...STATIC_MOTION, animations }, null, 2)}\n`);
  const build = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir]);
  const built = build.status === 0 ? [] : [`the named probe [${names.map((n) => JSON.stringify(n)).join(', ')}] did not build (exit ${String(build.status)}): ${(build.stdout + build.stderr).trim().slice(-400)}`];
  return { outDir: dirs.outDir, work: dirs.dir, built };
}

/**
 * A render root against the directory each animation is expected under (issue #1744): the directories on disk are
 * exactly those, `frames.json`'s `sets[].dir` names each with its animation unmapped — or, for `--extremes-only`, no
 * `frames.json` and an `extremes.json` in each. Held to `expect`, so a naming function the disk is not is named.
 */
function namedSetFaults(label: string, root: string, animations: readonly string[], expect: (animation: string) => string, extremesOnly: boolean): string[] {
  const faults: string[] = [];
  if (!existsSync(root)) return [`${label}: wrote no ${root}`];
  const want = animations.map(expect);
  const dirs = readdirSync(root).filter((f) => statSync(join(root, f)).isDirectory()).sort();
  if (JSON.stringify(dirs) !== JSON.stringify([...want].sort())) faults.push(`${label}: the root holds directories [${dirs.join(', ')}], expected [${[...want].sort().join(', ')}]`);
  const sidecarPath = join(root, FRAMES_SIDECAR);
  if (extremesOnly) {
    if (existsSync(sidecarPath)) faults.push(`${label}: --extremes-only wrote ${FRAMES_SIDECAR}`);
    for (const dir of want) if (!existsSync(join(root, dir, 'extremes.json'))) faults.push(`${label}: no ${dir}/extremes.json`);
    return faults;
  }
  if (!existsSync(sidecarPath)) return [...faults, `${label}: wrote no ${FRAMES_SIDECAR}`];
  const sheet = JSON.parse(readFileSync(sidecarPath, 'utf8')) as FramesSidecar;
  animations.forEach((animation, i) => {
    const set = sheet.sets.find((s) => s.animation === animation);
    if (set === undefined) faults.push(`${label}: ${FRAMES_SIDECAR} has no set for animation ${JSON.stringify(animation)}`);
    else if (set.dir !== want[i]) faults.push(`${label}: ${FRAMES_SIDECAR} names animation ${JSON.stringify(animation)} under sets[].dir ${JSON.stringify(set.dir)}, expected ${JSON.stringify(want[i])}`);
  });
  return faults;
}

/** A render that must have been refused before writing (issue #1744): a nonzero exit, every word in `says` in its stderr, and no root on disk. */
function refusedRenderFaults(label: string, run: { status: number | null; stderr: string } | null, root: string, says: readonly string[]): string[] {
  if (run === null) return [`${label}: did not run`];
  const faults: string[] = [];
  if (run.status === 0) faults.push(`${label}: exited 0`);
  for (const word of says) if (!run.stderr.includes(word)) faults.push(`${label}: stderr does not say ${JSON.stringify(word)}: ${run.stderr.trim().slice(0, 300)}`);
  if (existsSync(root)) faults.push(`${label}: wrote ${root} although refused`);
  return faults;
}

export function checkAnimationNames(say: Say): void {
  // RN09 — issue #1744: an animation named with a ':' renders, at the default and at 24 fps and under --extremes-only,
  // into the mapped folder, and frames.json names it; a naming function that leaves the name raw is red.
  const named = ['a:turn', 'idle'];
  const namedProbe = buildNamedProbe(named);
  const namedRender = (out: string, extra: string[]): ReturnType<typeof runCli> | null =>
    namedProbe.built.length > 0 ? null : runCli(['render', '--candidate', namedProbe.outDir, '--max', '32', ...extra, '--out', join(namedProbe.work, out)]);
  {
    const probes = [...namedProbe.built];
    let rawSaid: string[] = [];
    if (probes.length === 0) {
      for (const [root, fps, extra] of [['n_default', PROTOCOL_FPS, []], ['n_24', 24, ['--fps', '24']], ['n_extremes', PROTOCOL_FPS, ['--extremes-only']]] as const) {
        const run = namedRender(root, [...extra]);
        if (run === null || run.status !== 0) {
          probes.push(`render ${extra.join(' ')} exited ${String(run?.status)}: ${(run?.stderr ?? '').trim().slice(0, 300)}`);
          continue;
        }
        const rootDir = join(namedProbe.work, root);
        const extremesOnly = root === 'n_extremes';
        probes.push(...namedSetFaults(`render --out ${root}`, rootDir, named, (a) => frameSetDir(a, fps), extremesOnly));
        if (!extremesOnly) probes.push(...setLineFaults(`render --out ${root}`, run.stdout, rootDir, JSON.parse(readFileSync(join(rootDir, FRAMES_SIDECAR), 'utf8')) as FramesSidecar));
        if (root === 'n_24') rawSaid = namedSetFaults(`render --out ${root} (raw-name plant)`, rootDir, named, (a) => frameSetSpelling(a, fps), false);
      }
      if (frameSetDir('a:turn', PROTOCOL_FPS) !== 'a~003aturn') probes.push(`frameSetDir("a:turn", ${PROTOCOL_FPS}) is ${JSON.stringify(frameSetDir('a:turn', PROTOCOL_FPS))}, the mapping says "a~003aturn"`);
      if (rawSaid.length === 0) probes.push('the 24-fps root read against the raw animation names read clean');
    }
    const ok = probes.length === 0;
    say(
      'RN09_A_NAME_A_FOLDER_CANNOT_HOLD_RENDERS_INTO_ITS_MAPPED_FOLDER',
      ok,
      probeDetail(
        ok,
        probes,
        `animations ${named.map((n) => JSON.stringify(n)).join(' and ')} render at ${PROTOCOL_FPS} and 24 fps into [${named.map((n) => frameSetDir(n, 24)).join(', ')}] at 24, which ${FRAMES_SIDECAR} names under sets[].dir and each set line ends in, ` +
          `and --extremes-only writes extremes.json into the same folders; read against the raw names the root is red: ${rawSaid[0] ?? ''}`,
      ),
      'issue #1744: `a:turn` was written as a folder `a:turn`, which Windows refuses — the name is mapped, never the render refused, and a reader follows sets[].dir',
    );
  }

  // RN10 — issue #1744: two animations whose names differ only in case are refused by name, with nothing written, for
  // frame sets and for --extremes-only alike; one of them alone renders. A refusal check that reads a written root clean is red.
  {
    const pair = ['Idle', 'idle'];
    const pairProbe = buildNamedProbe(pair);
    const probes = [...pairProbe.built];
    let plantSaid: string[] = [];
    if (probes.length === 0) {
      const says = ['"Idle"', '"idle"', 'case-insensitive'];
      for (const [root, extra] of [['c_default', []], ['c_24', ['--fps', '24']], ['c_extremes', ['--extremes-only']]] as const) {
        const rootDir = join(pairProbe.work, root);
        const run = runCli(['render', '--candidate', pairProbe.outDir, '--max', '32', ...extra, '--out', rootDir]);
        probes.push(...refusedRenderFaults(`render ${extra.join(' ') || '(default)'} of [Idle, idle]`, run, rootDir, root === 'c_24' ? [...says, '"idle@24fps"'] : says));
      }
      const oneRoot = join(pairProbe.work, 'c_one');
      const one = runCli(['render', '--candidate', pairProbe.outDir, '--max', '32', '--animation', 'Idle', '--out', oneRoot]);
      if (one.status !== 0) probes.push(`render --animation Idle exited ${String(one.status)}: ${one.stderr.trim().slice(0, 300)}`);
      else probes.push(...namedSetFaults('render --animation Idle', oneRoot, ['Idle'], (a) => frameSetDir(a, PROTOCOL_FPS), false));
      plantSaid = refusedRenderFaults('the plant: a root that rendered', one, oneRoot, says);
      if (plantSaid.length === 0) probes.push('a render that exited 0 and wrote its root read as refused');
      try {
        frameSetDirs(pair, PROTOCOL_FPS);
        probes.push('frameSetDirs(["Idle", "idle"]) returned rather than refusing');
      } catch (err) {
        if (!(err instanceof FrameSetDirError)) throw err;
      }
    }
    const ok = probes.length === 0;
    say(
      'RN10_A_CASE_ONLY_PAIR_IS_REFUSED_BY_NAME_BEFORE_ANYTHING_IS_WRITTEN',
      ok,
      probeDetail(ok, probes, `animations "Idle" and "idle" are refused at ${PROTOCOL_FPS} fps, at 24 and under --extremes-only, naming both and the folder they share, with no root written; --animation Idle alone renders into Idle/; a root that rendered is red against the refusal: ${plantSaid[0] ?? ''}`),
      'issue #1744: on a case-insensitive filesystem the two shared one folder and the second set cleared the first — the mapping does not case-fold, so the pair is refused rather than renamed apart, as parts refuses it',
    );
  }
}
