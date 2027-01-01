import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spelledInput } from '../../../src/cli/run_stamp.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import { staticMotionIn } from '../../support/static-motion.ts';

function build(entry: 'cli.ts' | 'cli_core.ts', args: string[]) {
  return spawnSync(process.execPath, [entry, 'build', ...args], { cwd: ROOT, encoding: 'utf8' });
}

function explicit(rigPath: string, motionPath: string, outDir: string): string[] {
  return ['--rig', rigPath, '--motion', motionPath, '--out', outDir];
}

function reportContainment(say: CaseReport): void {
  const { dir, rigPath, outDir } = writeProbeRig();
  const args = explicit(rigPath, staticMotionIn(dir), outDir);
  mkdirSync(join(outDir, '..cache'), { recursive: true });
  const alias = join(dir, 'linked-out');
  symlinkSync(outDir, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const probes: string[] = [];
  for (const report of [join(outDir, '..report.json'), join(alias, '..cache', 'report.json')]) {
    writeFileSync(report, 'keep this report\n');
    const run = build('cli_core.ts', [...args, '--report', report]);
    if (run.status !== 2 || !run.stderr.includes(`--report ${report} is inside --out`) ||
        existsSync(join(outDir, 'skeleton.json')) || !existsSync(report) || readFileSync(report, 'utf8') !== 'keep this report\n') {
      probes.push(`${report}: exit ${run.status}, ${run.stderr.split('\n')[0]}`);
    }
  }
  const sibling = join(dir, '..report.json');
  const accepted = build('cli.ts', [...args, '--report', sibling]);
  if (accepted.status !== 0 || !existsSync(sibling)) probes.push(`sibling report: exit ${accepted.status}, ${accepted.stderr.split('\n')[0]}`);
  say('BR10_DOT_DOT_PREFIX_IN_A_CHILD_NAME_DOES_NOT_LEAVE_OUT', probes.length === 0,
    probeDetail(probes.length === 0, probes, 'two report paths inside --out refused intact, including through a linked directory, and a sibling ..report.json written'),
    'only a complete parent path segment leaves --out');
}

function reportInputs(say: CaseReport): void {
  const { dir, rigPath, outDir } = writeProbeRig();
  const motionPath = staticMotionIn(dir);
  const manifestPath = join(dir, 'manifest.json');
  const cutsPath = join(dir, 'cuts.json');
  const atlasPath = join(dir, 'input.atlas');
  writeFileSync(manifestPath, '{}');
  writeFileSync(atlasPath, '');
  writeFileSync(cutsPath, JSON.stringify({ probe: { rig: rigPath, motion: motionPath, out: outDir, manifest: manifestPath } }));
  const args = explicit(rigPath, motionPath, outDir);
  const cut = ['--cut', 'probe', '--cuts', cutsPath];
  const cases = [
    { entry: 'cli.ts', args, path: rigPath, role: 'rig' },
    { entry: 'cli_core.ts', args, path: motionPath, role: 'motion' },
    { entry: 'cli.ts', args: cut, path: manifestPath, role: 'manifest' },
    { entry: 'cli_core.ts', args: cut, path: cutsPath, role: 'cuts' },
    { entry: 'cli.ts', args: [...args, '--atlas-in', atlasPath], path: atlasPath, role: 'atlas-in' },
  ] as const;
  const probes: string[] = [];
  for (const input of cases) {
    const before = readFileSync(input.path);
    const run = build(input.entry, [...input.args, '--report', input.path]);
    const refusal = `rigc: --report ${input.path} would replace the ${input.role} input ${spelledInput(input.path, 'file')}. Name a separate report file`;
    if (run.status !== 2 || run.stderr.split('\n')[0] !== refusal || run.stdout !== '' || existsSync(outDir) ||
        !existsSync(input.path) || !before.equals(readFileSync(input.path))) {
      probes.push(`${input.role}: exit ${run.status}, ${run.stderr.split('\n')[0]}`);
      // Recover the fixture so a failure here cannot prevent the remaining cases.
      writeFileSync(input.path, before);
    }
  }
  if (process.platform !== 'win32') {
    const alias = join(dir, 'rig-alias.json');
    const original = readFileSync(rigPath);
    symlinkSync(rigPath, alias, 'file');
    const aliased = build('cli_core.ts', [...explicit(alias, motionPath, outDir), '--report', rigPath]);
    if (aliased.status !== 2 || !aliased.stderr.includes('would replace the rig input') ||
        !existsSync(rigPath) || !original.equals(readFileSync(rigPath)) || existsSync(outDir)) {
      probes.push(`recipe symlink: exit ${aliased.status}, ${aliased.stderr.split('\n')[0]}`);
      writeFileSync(rigPath, original);
    }
    const safe = build('cli_core.ts', [...args, '--report', alias]);
    if (safe.status !== 0 || !existsSync(alias) || !readFileSync(alias, 'utf8').includes('"build-report/1"') ||
        !original.equals(readFileSync(rigPath))) {
      probes.push(`separate report symlink: exit ${safe.status}, ${safe.stderr.split('\n')[0]}`);
    }
  }
  say('BR11_A_REPORT_CANNOT_REPLACE_A_BUILD_RECIPE_INPUT', probes.length === 0,
    probeDetail(probes.length === 0, probes, 'both entries refused all five recipe roles before replacing any input or writing --out; file symlinks exercised on POSIX'),
    'stale-report cleanup must preserve the resolved inputs, including paths supplied by a cut table');
}

function copiedPageNames(say: CaseReport): void {
  const { dir, rigPath } = writeProbeRig();
  const motionPath = staticMotionIn(dir);
  const atlasPath = join(dir, 'input.atlas');
  const blockPath = join(dir, 'block.png');
  const original = readFileSync(blockPath);
  const probes: string[] = [];
  for (const [index, page, reserved] of [
    [0, 'skeleton.json', 'skeleton.json'],
    [1, 'SKELETON.ATLAS', 'skeleton.atlas'],
    [2, 'skeleton.model.json', 'skeleton.model.json'],
    [3, 'run.json', 'run.json'],
    [4, 'run.json.tmp', 'run.json.tmp'],
    [5, 'other.png', null],
  ] as const) {
    const input = join(dir, `input-${index}`, page);
    const outDir = join(dir, `out-${index}`);
    mkdirSync(dirname(input));
    copyFileSync(blockPath, input);
    writeFileSync(atlasPath,
      `input-${index}/${page}\nsize: 12, 8\nfilter: Linear, Linear\nrepeat: none\nblock\nbounds: 0, 0, 12, 8\n\n` +
      'marker.png\nsize: 6, 6\nfilter: Linear, Linear\nrepeat: none\nmarker\nbounds: 0, 0, 6, 6\n');
    const run = build(index % 2 === 0 ? 'cli_core.ts' : 'cli.ts', [...explicit(rigPath, motionPath, outDir), '--atlas-in', atlasPath, '--copy-images']);
    const copied = join(outDir, page);
    const ok = reserved === null
      ? run.status === 0 && existsSync(copied) && original.equals(readFileSync(copied))
      : run.status === 2 && !existsSync(outDir) &&
        run.stderr.split('\n')[0].startsWith('rigc: --copy-images would copy atlas page ') &&
        run.stderr.split('\n')[0].endsWith(` as "${page}", which collides with build output "${reserved}". Rename the page or omit --copy-images`);
    if (!ok || !original.equals(readFileSync(input))) probes.push(`${page}: exit ${run.status}, ${run.stderr.split('\n')[0]}`);
  }
  say('CLI133_COPY_IMAGES_REFUSES_PAGE_NAMES_RESERVED_FOR_BUILD_OUTPUTS', probes.length === 0,
    probeDetail(probes.length === 0, probes, 'five output-name collisions refused before copying, and an ordinary page copied byte-for-byte'),
    'a copied page must survive the skeleton, atlas, model and build receipt writes that follow it');
}

type CaseReport = (name: string, ok: boolean, detail: string, why: string) => void;

export function buildOutputBoundaryControls(say: CaseReport): void {
  reportContainment(say);
  reportInputs(say);
  copiedPageNames(say);
}
