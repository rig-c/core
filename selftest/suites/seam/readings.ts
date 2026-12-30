import { PASS_PLATE, passThroughFixture } from '../../../fixtures/public.ts';
import { seamContactRenderControls } from '../../../fixtures/seam_contact_render.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { PROTOCOL_FPS, posableFromText, spinePoser, sampleAnimation } from '../../../src/render.ts';
import { type SeamPair, type SeamPairReading, type SeamPlant, seamsOf, type SeamFile, SEAM_FILE } from '../../../src/seam.ts';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { SEAM_PROBE_PAIRS, seamProbeRects, seamProbeShift, seamProbeMotion, seamProbeApartRig } from './probe.ts';

export function readSeamProbe(say: (name: string, ok: boolean, detail: string, why: string) => void) {
  const fps = PROTOCOL_FPS;
  const probe = passThroughFixture();
  const work = mkdtempSync(join(harnessTemp(), 'rigc-seam-'));
  for (const row of seamContactRenderControls(join(work, 'contact'))) say(row.name, row.faults.length === 0, probeDetail(row.faults.length === 0, row.faults, row.detail), 'issue #1659: independent rectangular oracle over actual gated builds and both render posers');
  const pre: string[] = [];
  const motionPath = join(work, 'seam_probe.motion.json');
  writeFileSync(motionPath, seamProbeMotion(readFileSync(probe.motionPath, 'utf8')));
  const apartRigPath = join(work, 'seam_apart.rig.json');
  writeFileSync(apartRigPath, seamProbeApartRig(readFileSync(probe.rigPath, 'utf8')));
  const built = join(work, 'spine');
  const apartBuilt = join(work, 'spine-apart');
  for (const [rig, out] of [[probe.rigPath, built], [apartRigPath, apartBuilt]] as const) {
    const run = runCli(['build', '--rig', rig, '--motion', motionPath, '--images', probe.imagesDir, '--out', out]);
    if (run.status !== 0) pre.push(`${rig} did not build (exit ${String(run.status)}): ${(run.stdout + run.stderr).trim().slice(-400)}`);
  }
  const dir = (name: string): string => join(work, name);
  const flag = SEAM_PROBE_PAIRS.map((p) => `${p.a}:${p.b}`).join(',');
  const render = (candidate: string, name: string, extra: string[]): ReturnType<typeof runCli> | null =>
    pre.length > 0 ? null : runCli(['render', '--candidate', candidate, '--max', '64', ...extra, '--out', dir(name)]);
  const seamed = render(built, 'seam', ['--seam', flag]);
  const again = render(built, 'again', ['--seam', flag]);
  const spine = render(built, 'spine-poser', ['--seam', flag, '--poser', 'spine']);
  const listed = render(built, 'listed', ['--seam', flag, '--seam-cells']);
  const listedAgain = render(built, 'listed-again', ['--seam', flag, '--seam-cells']);
  const plain = render(built, 'plain', []);
  const skipped = render(apartBuilt, 'skip', ['--seam', 'skirt:leg']);
  for (const [name, run] of [['--seam', seamed], ['--seam again', again], ['--seam --poser spine', spine], ['--seam-cells', listed], ['--seam-cells again', listedAgain], ['plain', plain], ['--seam, the leg beside the skirt', skipped]] as const) {
    if (run !== null && run.status !== 0) pre.push(`render ${name} exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
  }
  const sets = ['swing', 'swing_behind', 'rest', 'squash', 'turn', 'apart', 'shift', 'rigid'];
  const fileOf = (root: string, set: string): SeamFile | null => {
    const path = join(root, set, SEAM_FILE);
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as SeamFile) : null;
  };
  const cli = new Map<string, readonly SeamPairReading[]>();
  const cliSkip = new Map<string, readonly SeamPairReading[]>();
  if (pre.length === 0) {
    for (const set of sets) {
      const file = fileOf(dir('seam'), set);
      if (file === null) pre.push(`render --seam wrote no ${SEAM_FILE} for "${set}"`);
      else cli.set(set, file.pairs);
      const skip = fileOf(dir('skip'), set);
      if (skip === null) pre.push(`render --seam on the leg beside the skirt wrote no ${SEAM_FILE} for "${set}"`);
      else cliSkip.set(set, skip.pairs);
    }
  }
  // The design of the probe, checked before anything is read off it: the shift moves the band clear of the skirt and
  // no more than its own width, and the SKIP rig's leg is beside the skirt.
  {
    const { skirt, band } = seamProbeRects();
    if (!(band[0] + seamProbeShift() < skirt[0] && band[2] + seamProbeShift() > skirt[0] - (band[2] - band[0]))) pre.push('the shift does not carry the band past the skirt\'s side by less than its width');
    if (!(band[0] < band[2] && band[1] < band[3])) pre.push(`the probe's band ${JSON.stringify(band)} is empty — the leg does not hang inside the skirt`);
    // The SKIP rig's leg is drawn from its thigh less half its plate, inside its margin.
    const legLeft = PASS_PLATE.skirt.width / 2 + PASS_PLATE.leg.width / 2 - PASS_PLATE.leg.width / 2 + PASS_PLATE.margin;
    if (!(legLeft > skirt[2])) pre.push(`the SKIP rig's leg is drawn from x ${legLeft}, not beside the skirt's drawn right edge ${skirt[2]}`);
  }
  const lines = (seamed?.stdout ?? '').split('\n');

  // The library over spine-core's poses of the same builds: the reading recomputed, and the mutants planted, off the
  // pieces and the rest table a second poser hands it.
  const library = (candidate: string, pairs: readonly SeamPair[], plant: SeamPlant = {}): Map<string, readonly SeamPairReading[]> => {
    const out = new Map<string, readonly SeamPairReading[]>();
    if (pre.length > 0) return out;
    const posable = posableFromText(readFileSync(join(candidate, 'skeleton.json'), 'utf8'), readFileSync(join(candidate, 'skeleton.atlas'), 'utf8'), candidate);
    const poser = spinePoser(posable.data);
    for (const set of sets) {
      const frames = sampleAnimation(poser, set, fps, { geometry: true });
      const rest = poser.rest(undefined, frames.map((f) => f.attachments ?? []));
      const read = frames.map((f) => ({ index: f.index, time: f.time, pieces: f.pieces, attachments: f.attachments ?? [] }));
      out.set(set, seamsOf(pairs, rest, read, posable.pages, plant));
    }
    return out;
  };
  const clean = library(built, SEAM_PROBE_PAIRS);
  const cleanSkip = library(apartBuilt, [{ a: 'skirt', b: 'leg' }]);
  return { fps, work, pre, built, dir, skipped, sets, fileOf, cli, cliSkip, lines, clean, cleanSkip, seamed, again, spine, plain, apartBuilt, library, probe, motionPath };
}
