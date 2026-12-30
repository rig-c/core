import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SETUP_POSE_DIR, frameSetDir } from '../../../src/render_shared.ts';
import { FRAMES_SIDECAR, type FramesSidecar, PROTOCOL_FPS } from '../../../src/render.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { staticMotionIn } from '../../support/static-motion.ts';
import { setLineFaults, setupNamingFragments, type Say } from './spelling.ts';

/**
 * A render of a rig with no animation against what the `--out` row names
 * (issue #1524): the row says the setup-pose set's directory at this rate, the
 * root holds that directory and no other, and frames.json lists that one set
 * under `sets[].dir` with `animation: null`. Every fault starts with `label`.
 */
function setupSetFaults(label: string, row: string, root: string, fps: number): string[] {
  const faults: string[] = [];
  const want = frameSetDir(SETUP_POSE_DIR, fps);
  const fragment = fps === PROTOCOL_FPS ? setupNamingFragments(frameSetDir)[0] : setupNamingFragments(frameSetDir)[2];
  if (!row.replace(/\s+/g, ' ').includes(fragment)) faults.push(`${label}: the --out row does not name ${JSON.stringify(fragment)}, the directory a ${fps}-fps render of a rig with no animation writes`);
  const sidecarPath = join(root, FRAMES_SIDECAR);
  if (!existsSync(sidecarPath)) return [...faults, `${label}: wrote no ${FRAMES_SIDECAR}`];
  const sheet = JSON.parse(readFileSync(sidecarPath, 'utf8')) as FramesSidecar;
  const dirs = readdirSync(root).filter((f) => statSync(join(root, f)).isDirectory()).sort();
  if (JSON.stringify(dirs) !== JSON.stringify([want])) faults.push(`${label}: the root holds directories [${dirs.join(', ')}], the help names [${want}]`);
  const named = sheet.sets.map((set) => set.dir);
  if (JSON.stringify(named) !== JSON.stringify([want])) faults.push(`${label}: ${FRAMES_SIDECAR} sets[].dir is [${named.join(', ')}], the help names [${want}]`);
  for (const set of sheet.sets) if (set.animation !== null) faults.push(`${label}: ${FRAMES_SIDECAR} set "${set.dir}" records animation ${JSON.stringify(set.animation)}, the help names \`animation: null\``);
  return faults;
}

export function checkSets(
  say: Say,
  probe: { work: string },
  pre: string[],
  at24: ReturnType<typeof runCli> | null,
  atDefault: ReturnType<typeof runCli> | null,
  outRow: { row: string | null },
): void {
  // RN07 — issue #1505: the path each per-set line ends in is the directory on disk and frames.json's sets[].dir, at 24 fps and at the default.
  {
    const probes = [...pre];
    let plantedFaults: string[] = [];
    if (pre.length === 0) {
      for (const [root, run] of [['r_24', at24], ['r_default', atDefault]] as const) {
        const rootDir = join(probe.work, root);
        const sheet = JSON.parse(readFileSync(join(rootDir, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
        probes.push(...setLineFaults(`render --out ${root}`, run?.stdout ?? '', rootDir, sheet));
        if (root === 'r_24') plantedFaults = setLineFaults(`render --out ${root} (planted)`, (run?.stdout ?? '').split('@24fps').join(''), rootDir, sheet);
      }
      if (plantedFaults.length === 0) probes.push('the 24-fps render\'s stdout with "@24fps" cut from every line read clean');
    }
    const ok = probes.length === 0;
    say(
      'RN07_EACH_SET_LINE_ENDS_IN_THE_DIRECTORY_IT_WROTE',
      ok,
      probeDetail(ok, probes, `every per-set line of a render at 24 fps and at the default ends in a directory on disk that ${FRAMES_SIDECAR} names under sets[].dir, every set has its line, and the 24-fps lines with "@24fps" cut are red: ${plantedFaults[0] ?? ''}`),
      'issue #1505: an examinee kept reading `dance/` after `--fps 24` wrote `dance@24fps/`; the path a line prints is what a reader copies, so it is held to the disk and the sidecar',
    );
  }

  // RN08 — issue #1524: a rig with no animation, rendered at the default and at 24 fps, writes the one set the --out row names.
  {
    const probes = [...pre];
    const said: string[] = [];
    if (pre.length === 0) {
      const dirs = writeProbeRig();
      const build = runCli(['build', '--rig', dirs.rigPath, '--motion', staticMotionIn(dirs.dir), '--images', dirs.dir, '--out', dirs.outDir]);
      if (build.status !== 0) probes.push(`the static probe did not build (exit ${String(build.status)}): ${(build.stdout + build.stderr).trim().slice(-300)}`);
      else {
        const row = outRow.row ?? '';
        for (const [root, fps] of [['s_default', PROTOCOL_FPS], ['s_24', 24]] as const) {
          const rootDir = join(dirs.dir, root);
          const run = runCli(['render', '--candidate', dirs.outDir, '--max', '32', ...(fps === PROTOCOL_FPS ? [] : ['--fps', String(fps)]), '--out', rootDir]);
          if (run.status !== 0) {
            probes.push(`render of the static probe at ${fps} fps exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
            continue;
          }
          const label = `static probe at ${fps} fps`;
          probes.push(...setupSetFaults(label, row, rootDir, fps));
          if (fps !== PROTOCOL_FPS) {
            // The plant: the row's 24-fps setup directory spelled another way.
            const at = frameSetDir(SETUP_POSE_DIR, fps);
            const altered = row.split(at).join(`${SETUP_POSE_DIR}_${fps}fps`);
            const plantLabel = `${label} (planted)`;
            const raised = raisedBy(setupSetFaults(plantLabel, altered, rootDir, fps), { at: plantLabel, was: setupSetFaults(plantLabel, row, rootDir, fps) });
            if (altered === row) probes.push(`the --out row carries no ${JSON.stringify(at)} for the plant to alter`);
            else if (raised.length === 0) probes.push(`the --out row with ${JSON.stringify(at)} spelled \`${SETUP_POSE_DIR}_${fps}fps\` read clean`);
            else said.push(raised[0]);
          }
        }
      }
    }
    const ok = probes.length === 0;
    say(
      'RN08_A_RIG_WITH_NO_ANIMATION_WRITES_THE_SET_THE_OUT_ROW_NAMES',
      ok,
      probeDetail(ok, probes, `a rig with no animation rendered at the default and at 24 fps writes one directory each, ${frameSetDir(SETUP_POSE_DIR, PROTOCOL_FPS)}/ and ${frameSetDir(SETUP_POSE_DIR, 24)}/, which ${FRAMES_SIDECAR} lists alone under sets[].dir with animation null and the --out row names; the row with the 24-fps directory misspelled is named: ${said.join('; ')}`),
      'issue #1524: `sampleAll` writes one setup-pose set for a rig with no animation, and the --out row said only "each animation" — so the folder it wrote was one the help never named',
    );
  }
}
