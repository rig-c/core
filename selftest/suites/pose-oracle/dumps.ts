import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { buildRootFor } from '../../support/build-roots.ts';
import { writeIngestProbe } from '../../support/ingest-probe.ts';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { runOracle } from '../../support/run-oracle.ts';
import { type OracleDump, asOracleDump } from '../../../tools/pose_oracle.ts';

export type Say = (name: string, ok: boolean, detail: string, why: string) => void;

export function buildDumps() {
  // The build every generated row reads: the ingest coverage probe, through
  // `rigc build` itself, so the directory is the one the command writes. It
  // is the rig in this file that carries every field the dump added — a mesh
  // and a linked mesh, a clipping attachment, an event, a draw-order key, two
  // dark colours, a physics constraint and a second skin.
  const probe = writeIngestProbe();
  // Inside the probe's own directory (issue #1127), so the build's page names spell no temp directory.
  const work = buildRootFor(probe.home, 'rigc-pose-oracle-');
  const buildDir = join(work, 'build');
  const built = runCli(['build', '--rig', probe.rigPath, '--motion', probe.motionPath, '--out', buildDir, ...(probe.imagesDir === undefined ? [] : ['--images', probe.imagesDir])]);
  const buildOk = built.status === 0 && existsSync(join(buildDir, 'skeleton.json')) && existsSync(join(buildDir, 'skeleton.atlas'));
  const dumpAt = (dir: string, out: string, extra: string[] = []): ReturnType<typeof runOracle> => runOracle(['dump', dir, '--out', out, ...extra]);
  const readDump = (path: string): OracleDump | null => (existsSync(path) ? asOracleDump(JSON.parse(readFileSync(path, 'utf8')), path) : null);

  // --- POR01: two dumps of one build are byte-identical, and they carry every field --
  const noneA = join(work, 'none-a.json');
  const noneB = join(work, 'none-b.json');
  const stepA = join(work, 'step-a.json');
  const stepB = join(work, 'step-b.json');
  const runs = buildOk
    ? [dumpAt(buildDir, noneA), dumpAt(buildDir, noneB), dumpAt(buildDir, stepA, ['--physics', 'step']), dumpAt(buildDir, stepB, ['--physics', 'step'])]
    : [];
  const none = readDump(noneA);
  const step = readDump(stepA);
  return { work, buildDir, buildOk, built, dumpAt, readDump, noneA, noneB, stepA, stepB, runs, none, step };
}

export type Dumps = ReturnType<typeof buildDumps>;

export function checkDumps(say: Say, dumps: Dumps): void {
  const { buildOk, built, noneA, noneB, stepA, stepB, runs, none } = dumps;
  {
    const probes: string[] = [];
    if (!buildOk) probes.push(`rigc build of the probe did not write a build: exit ${built.status}, ${built.stderr.slice(0, 200)}`);
    runs.forEach((run, i) => {
      if (run.status !== 0) probes.push(`dump ${i + 1} exited ${run.status}: ${run.stderr.slice(0, 200)}`);
    });
    const same = (a: string, b: string): boolean => existsSync(a) && existsSync(b) && readFileSync(a).equals(readFileSync(b));
    if (buildOk && !same(noneA, noneB)) probes.push('two --physics none dumps of one build differ in their bytes');
    if (buildOk && !same(stepA, stepB)) probes.push('two --physics step dumps of one build differ in their bytes');
    const samples = none === null ? [] : [none.setup, ...none.animations.flatMap((a) => a.samples)];
    const count = {
      meshes: samples.reduce((s, x) => s + x.attachments.filter((a) => a[2] === 'mesh').length, 0),
      regions: samples.reduce((s, x) => s + x.attachments.filter((a) => a[2] === 'region').length, 0),
      clips: samples.reduce((s, x) => s + x.clips.length, 0),
      events: none === null ? 0 : none.animations.flatMap((a) => a.samples).reduce((s, x) => s + x.events.length, 0),
      darks: samples.reduce((s, x) => s + x.slots.filter((slot) => slot[6] !== null).length, 0),
      physics: none?.physics.length ?? 0,
      skins: none?.skins.length ?? 0,
    };
    for (const [field, n] of Object.entries(count)) {
      if (none !== null && n === 0) probes.push(`the dump carries no ${field}, so its byte identity says nothing about them`);
    }
    if (none !== null && count.skins < 2) probes.push(`the dump names ${count.skins} skin(s); the probe declares two`);
    const held = probes.length === 0;
    say(
      'POR01_TWO_DUMPS_OF_ONE_BUILD_ARE_BYTE_IDENTICAL_UNDER_BOTH_PHYSICS_MODES',
      held,
      probeDetail(
        held,
        probes,
        `the ingest coverage probe, built by \`rigc build\` and dumped four times: ${existsSync(noneA) ? statSync(noneA).size : 0} bytes under ` +
          `--physics none twice and ${existsSync(stepA) ? statSync(stepA).size : 0} under --physics step twice, each pair equal to the byte, over ` +
          `${none?.bones.length} bones, ${count.regions} region and ${count.meshes} mesh vertex rows, ${count.clips} clip ` +
          `polygon(s), ${count.events} fired event(s), ${count.darks} dark colour(s), ${count.physics} physics block(s) ` +
          `and ${count.skins} skins`,
      ),
      'the brief\'s row (a), and the contract a second dumper is held to: the document is only comparable byte for ' +
        'byte if the same input writes the same bytes, and a determinism claim over fields the dump did not carry would ' +
        'be a claim about nothing — so the fields are counted beside it',
    );
  }

  // --- POR02: a dump compared with itself reads IDENTICAL and exits 0 --
  {
    const probes: string[] = [];
    const cases = buildOk ? [noneA, stepA].map((p) => [p, runOracle(['compare', p, p === noneA ? noneB : stepB])] as const) : [];
    for (const [path, run] of cases) {
      const last = run.stdout.trim().split('\n').pop() ?? '';
      if (run.status !== 0) probes.push(`${basename(path)} against its twin exited ${run.status}: ${run.stderr.slice(0, 200)}`);
      if (!last.startsWith('IDENTICAL')) probes.push(`${basename(path)} against its twin ended ${JSON.stringify(last)}`);
    }
    if (!buildOk) probes.push('no build to dump');
    const held = probes.length === 0;
    say(
      'POR02_A_DUMP_COMPARED_WITH_ITS_TWIN_READS_IDENTICAL_AND_EXITS_0',
      held,
      probeDetail(
        held,
        probes,
        `both twins compared through the command: exit 0, ${cases.map(([, run]) => run.stdout.trim().split('\n').pop()).join(' / ')}`,
      ),
      'the positive control the mutants below stand beside: a comparator that never said IDENTICAL would name every ' +
        'plant and prove nothing about any of them',
    );
  }
}
