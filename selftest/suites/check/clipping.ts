import { type ClipProbe, writeClipProbe } from '../../support/clip-preview-probes.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail, reportCase } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

function runClippingControls(): number {
  let bad = 0;

  // --- C44-C45: a clipped candidate, through the CLI (issue #844) ----------
  //
  // `check` draws the candidate through the same `piecesOf` as `render`, so the
  // clip reaches its figures by construction — which is exactly what has to be
  // seen rather than assumed: an identity run that stays at zero with the clip
  // applied on both sides, and a candidate whose only difference from the frames
  // is the clip reading as different.
  {
    const say = (name: string, ok: boolean, detail: string, why: string): void => {
      bad += reportCase(name, ok, detail, why);
    };
    const clippedProbe = writeClipProbe('clipped');
    const bareProbe = writeClipProbe('bare');
    const clipRender = (probe: ClipProbe): { dir: string; status: number | null; stderr: string } => {
      const dir = join(probe.dir, 'frames');
      const run = runCli(['render', '--candidate', probe.outDir, '--out', dir]);
      return { dir, status: run.status, stderr: run.stderr };
    };
    type ClipCheckReport = { animations: Array<{ dir: string; compared: number; meanMae: number; worstMae: number }> };
    const clipCheck = (probe: ClipProbe, framesDir: string, name: string): { status: number | null; report: ClipCheckReport | null; stderr: string } => {
      const json = join(probe.dir, `${name}.json`);
      const run = runCli(['check', '--candidate', probe.outDir, '--frames', framesDir, '--json', json]);
      const report = existsSync(json) ? (JSON.parse(readFileSync(json, 'utf8')) as ClipCheckReport) : null;
      return { status: run.status, report, stderr: run.stderr };
    };
    const ownFramesOf = clipRender(clippedProbe);
    const bareFramesOf = clipRender(bareProbe);
    const setup = [
      ...[clippedProbe, bareProbe].flatMap((probe) =>
        probe.posable === null ? [`the "${probe.variant}" clip fixture did not build: ${probe.buildError}`] : [],
      ),
      ...[ownFramesOf, bareFramesOf].flatMap((r) =>
        r.status === 0 ? [] : [`render into ${r.dir} exited ${String(r.status)}: ${r.stderr.split('\n')[0]}`],
      ),
    ];

    // C44
    const identityRun = clipCheck(clippedProbe, ownFramesOf.dir, 'identity');
    const identitySets = identityRun.report?.animations ?? [];
    const identityProbes = [
      ...setup,
      ...(identityRun.status === 0 ? [] : [`check exited ${String(identityRun.status)}: ${identityRun.stderr.split('\n')[0]}`]),
      ...floorProbes(
        [[identitySets.reduce((n, a) => n + a.compared, 0), 1, `${identitySets.length} set(s) compared ${identitySets.reduce((n, a) => n + a.compared, 0)} frame(s)`]],
        'so an identity reading of zero would be a reading of nothing',
      ),
      ...identitySets.flatMap((a) =>
        a.meanMae === 0 && a.worstMae === 0
          ? []
          : [`set "${a.dir}": the clipped rig against its own render reads MAE mean ${a.meanMae} worst ${a.worstMae}`],
      ),
    ];
    const identityHeld = identityProbes.length === 0;
    say(
      'C44_A_CLIPPED_RIG_AGAINST_ITS_OWN_RENDER_READS_ZERO',
      identityHeld,
      probeDetail(
        identityHeld,
        identityProbes,
        `the clipped fixture against its own render: ${identitySets.map((a) => `${a.dir} ${a.compared} frame(s) MAE mean ${a.meanMae} worst ${a.worstMae}`).join('; ')}`,
        (count) => `${count} thing(s) the identity run did not read as zero:`,
      ),
      'the floor every clipped figure is read against: the clipper runs in both halves of the comparison, and a ' +
        'mask applied on one side of it and not the other would put the whole masked area into a figure about nothing',
    );

    // C45
    const crossRun = clipCheck(clippedProbe, bareFramesOf.dir, 'cross');
    const crossSets = crossRun.report?.animations ?? [];
    const crossProbes = [
      ...setup,
      ...(crossRun.status === 0 ? [] : [`check exited ${String(crossRun.status)}: ${crossRun.stderr.split('\n')[0]}`]),
      ...floorProbes(
        [[crossSets.reduce((n, a) => n + a.compared, 0), 1, `${crossSets.length} set(s) compared ${crossSets.reduce((n, a) => n + a.compared, 0)} frame(s)`]],
        'so a candidate read as different would be read from no frame at all',
      ),
      ...crossSets.flatMap((a) =>
        a.meanMae > 0
          ? []
          : [`set "${a.dir}": the clipped rig against the same rig's unclipped frames reads MAE mean ${a.meanMae} — the clip is invisible to check`],
      ),
    ];
    const crossHeld = crossProbes.length === 0;
    say(
      'C45_CHECK_TELLS_A_CLIPPED_RIG_FROM_THE_SAME_RIG_UNCLIPPED',
      crossHeld,
      probeDetail(
        crossHeld,
        crossProbes,
        `the clipped fixture against the unclipped one's frames: ${crossSets.map((a) => `${a.dir} ${a.compared} frame(s) MAE mean ${a.meanMae.toFixed(2)} worst ${a.worstMae.toFixed(2)}`).join('; ')}`,
        (count) => `${count} set(s) where the clip made no difference to check:`,
      ),
      'issue #844: the two differ by exactly the pixels a mask removes, and before the clip reached the rasteriser ' +
        '`check` read them as one rig — the MAE-zero verdict on a wrong mask, which is the silence this tool exists to name',
    );
    for (const probe of [clippedProbe, bareProbe]) rmSync(probe.dir, { recursive: true, force: true });
  }
  return bad;
}

export { runClippingControls };
