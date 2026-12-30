import { ROOT } from '../../support/root.ts';
import { mkdtempSync, existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync, symlinkSync, realpathSync } from 'node:fs';
import { join, isAbsolute, relative, sep } from 'node:path';
import { harnessTemp } from '../../support/harness-temp.ts';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { RUN_STAMP_FILE } from '../../../src/cli/run_stamp.ts';
import { absentTree, runEntryIn } from '../../support/entry-probes.ts';

/** Producer stamps are measured through both real executable entries. */
function runStampControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const work = mkdtempSync(join(harnessTemp(), 'rigc-run-stamp-'));
  const fixture = join(work, 'fixture');
  cpSync(join(ROOT, 'gallery', 'nod'), fixture, { recursive: true });
  const rig = join(fixture, 'rig.json');
  const motion = join(fixture, 'motion.json');
  const digest = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex');
  interface Stamp {
    spec: string; package: { name: string; version: string }; command: string;
    started_at: string; finished_at: string;
    inputs: Array<{ role: string; path: string; sha256: string }>;
    outputs: Array<{ path: string; sha256: string }>;
  }
  const version = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;
  // The wall-clock controls below run with SOURCE_DATE_EPOCH unset whatever the harness inherited (issue #1725).
  const unsetEnv: Record<string, string | undefined> = { ...process.env };
  delete unsetEnv.SOURCE_DATE_EPOCH;
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    for (const mode of ['plain', 'copy', 'pack', 'cut']) {
      const out = join(fixture, `${entry}-${mode}`);
      mkdirSync(out);
      writeFileSync(join(out, 'stray.txt'), 'not a stage output');
      const cuts = join(fixture, 'cuts.json');
      writeFileSync(cuts, JSON.stringify({ probe: { rig: 'rig.json', motion: 'motion.json', out: `${entry}-${mode}` } }));
      const args = mode === 'cut' ? ['--cut', 'probe', '--cuts', cuts] : ['--rig', rig, '--motion', motion, '--out', out];
      if (mode === 'copy') args.push('--copy-images');
      if (mode === 'pack') args.push('--pack');
      const run = (): ReturnType<typeof spawnSync> => spawnSync(process.execPath, [entry, 'build', ...args], { cwd: ROOT, encoding: 'utf8', env: unsetEnv });
      const first = run();
      const stampPath = join(out, RUN_STAMP_FILE);
      const read = (): Stamp | null => existsSync(stampPath) ? JSON.parse(readFileSync(stampPath, 'utf8')) as Stamp : null;
      const audit = (stamp: Stamp | null, status: number | null): string[] => {
        if (status !== 0) return stamp === null ? [] : ['stamp on refusal'];
        if (stamp === null) return ['stamp missing on green'];
        const faults: string[] = [];
        if (stamp.spec !== 'rigc-run/1' || stamp.package.name !== '@rig-c/core' || stamp.package.version !== version || stamp.command !== 'build') faults.push('identity');
        if (Object.keys(stamp).join(',') !== 'spec,package,command,started_at,finished_at,inputs,outputs') faults.push('key order');
        if (!/^\d{4}-.*Z$/.test(stamp.started_at) || !/^\d{4}-.*Z$/.test(stamp.finished_at) || stamp.finished_at < stamp.started_at) faults.push('time');
        const roles = mode === 'cut' ? 'rig,motion,cuts' : 'rig,motion';
        if (stamp.inputs.map((row) => row.role).join(',') !== roles) faults.push('input roles');
        for (const row of [...stamp.inputs, ...stamp.outputs]) {
          if (isAbsolute(row.path) || row.path.includes('\\') || digest(join(out, row.path)) !== row.sha256) faults.push('path/hash');
        }
        const files = readdirSync(out).filter((file) => file !== RUN_STAMP_FILE && file !== 'stray.txt').sort();
        if (JSON.stringify(stamp.outputs.map((row) => row.path)) !== JSON.stringify(files)) faults.push('output inventory');
        return faults;
      };
      const original = read();
      const faults = audit(original, first.status);
      say('RS01_BOTH_ENTRIES_WRITE_THE_RETURNED_OUTPUTS_AND_INPUTS', faults.length === 0 && first.status === 0,
        `${entry} ${mode}: exit=${String(first.status)}, ${original?.outputs.length ?? 0} outputs, faults=${faults.join(',')}`, 'a successful producer names its inputs and actual output bytes');
      if (original === null) continue;
      const wrongVersion = structuredClone(original); wrongVersion.package.version += '-plant';
      const wrongHash = structuredClone(original); wrongHash.outputs[0].sha256 = '0'.repeat(64);
      say('RS02_THE_STAMP_READER_REJECTS_PLANTED_FAILURES',
        audit(null, 0).includes('stamp missing on green') && audit(original, 1).includes('stamp on refusal') && audit(wrongVersion, 0).includes('identity') && audit(wrongHash, 0).includes('path/hash'),
        `${entry} ${mode}: missing, refused, version and hash plants`, 'a reader must be observed refusing every claimed failure');
      const usage = spawnSync(process.execPath, [entry, 'build', ...args.filter((arg) => arg !== '--pack'), '--page-size', 'bad', '--pack'], { cwd: ROOT, encoding: 'utf8', env: unsetEnv });
      say('RS07_USAGE_ERRORS_PRESERVE_THE_EARLIER_STAMP', usage.status === 2 && readFileSync(stampPath, 'utf8') === JSON.stringify(original, null, 2) + '\n',
        `${entry} ${mode}: exit=${String(usage.status)}`, 'usage errors must stop before touching the output directory');
      const previousMotion = readFileSync(motion, 'utf8');
      writeFileSync(motion, previousMotion + '\n');
      const second = run();
      const changed = read();
      say('RS03_MOTION_CHANGES_ARE_BOUND_AND_OTHER_OUTPUT_BYTES_STAY_IDENTICAL',
        second.status === 0 && audit(changed, second.status).length === 0 && changed?.inputs.find((row) => row.role === 'motion')?.sha256 !== original.inputs.find((row) => row.role === 'motion')?.sha256 && JSON.stringify(changed?.outputs) === JSON.stringify(original.outputs),
        `${entry} ${mode}: exit=${String(second.status)}, motion whitespace changed, output hashes compared`, 'a changed input replaces the earlier receipt while deterministic artifacts remain equal');
      writeFileSync(motion, '{');
      const refused = run();
      say('RS04_REFUSAL_REMOVES_AN_EARLIER_STAMP', refused.status !== 0 && !existsSync(stampPath),
        `${entry} ${mode}: exit=${String(refused.status)}, stamp exists=${existsSync(stampPath)}`, 'a reused output directory must not retain an earlier success receipt');
      writeFileSync(motion, previousMotion);
    }
  }
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    const out = join(fixture, `${entry}-report`);
    const report = join(fixture, `${entry}.report.json`);
    const built = spawnSync(process.execPath, [entry, 'build', '--rig', rig, '--motion', motion, '--out', out, '--report', report], { cwd: ROOT, encoding: 'utf8' });
    const stampPath = join(out, RUN_STAMP_FILE);
    const outputs = existsSync(stampPath)
      ? (JSON.parse(readFileSync(stampPath, 'utf8')) as Stamp).outputs : [];
    const reportPath = relative(out, report).split(sep).join('/');
    const row = outputs.find((output) => output.path === reportPath);
    const matched = existsSync(report) && row?.sha256 === digest(report);
    say('RS08_THE_REQUESTED_REPORT_IS_IN_THE_OUTPUT_INVENTORY', built.status === 0 && matched,
      `${entry}: exit=${String(built.status)}, report path=${reportPath}, disk hash matched=${matched}`,
      'the receipt must bind the optional file this same build wrote outside its output directory');
    if (matched) {
      writeFileSync(report, 'planted report difference');
      say('RS09_A_CHANGED_REPORT_NO_LONGER_MATCHES_THE_STAMP', row?.sha256 !== digest(report),
        `${entry}: altered report bytes differ from the recorded hash`, 'the report row must measure the bytes on disk');
    }
  }

  // SOURCE_DATE_EPOCH (issue #1725): set, both times are that instant on both entries; unset, the wall clock as before; anything else refused by name.
  {
    const epochBuild = (entry: string, out: string, epoch: string | undefined): { status: number | null; stderr: string; text: string | null } => {
      const env = { ...unsetEnv };
      if (epoch !== undefined) env.SOURCE_DATE_EPOCH = epoch;
      const r = spawnSync(process.execPath, [entry, 'build', '--rig', rig, '--motion', motion, '--out', out], { cwd: ROOT, encoding: 'utf8', env });
      const stampPath = join(out, RUN_STAMP_FILE);
      return { status: r.status, stderr: r.stderr, text: existsSync(stampPath) ? readFileSync(stampPath, 'utf8') : null };
    };
    const FIXED = '1762560000';
    const FIXED_ISO = '2025-11-08T00:00:00.000Z';
    const timesOf = (text: string | null): string => {
      if (text === null) return '(no stamp)';
      const stamp = JSON.parse(text) as Stamp;
      return `${stamp.started_at}/${stamp.finished_at}`;
    };
    const timeless = (text: string | null): string | null => text === null ? null
      : text.replace(/"started_at": "[^"]*"/, '"started_at": "T"').replace(/"finished_at": "[^"]*"/, '"finished_at": "T"');
    const fixedTexts: Array<string | null> = [];
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const a = epochBuild(entry, join(fixture, `${entry}-epoch-a`), FIXED);
      const b = epochBuild(entry, join(fixture, `${entry}-epoch-b`), FIXED);
      fixedTexts.push(a.text, b.text);
      const pinned = timesOf(a.text) === `${FIXED_ISO}/${FIXED_ISO}`;
      const planted = a.text === null ? null : a.text.replace(FIXED_ISO, '2025-11-08T00:00:00.001Z');
      const plantSeen = planted !== null && planted !== b.text;
      say('RS11_SOURCE_DATE_EPOCH_FIXES_BOTH_TIMES_BYTE_FOR_BYTE',
        a.status === 0 && b.status === 0 && a.text !== null && a.text === b.text && pinned && plantSeen,
        `${entry}: SOURCE_DATE_EPOCH=${FIXED}, exits ${String(a.status)}/${String(b.status)}, times ${timesOf(a.text)} and ${timesOf(b.text)}, stamps byte-identical=${a.text !== null && a.text === b.text}, a planted 1 ms difference read as different=${plantSeen}`,
        'a caller binding every output byte by hash can reproduce the stamp only when both times come from the instant it named');
    }
    say('RS11_SOURCE_DATE_EPOCH_FIXES_BOTH_TIMES_BYTE_FOR_BYTE',
      fixedTexts.length === 4 && fixedTexts.every((text) => text !== null && text === fixedTexts[0]),
      `both entries: ${fixedTexts.filter((text) => text !== null && text === fixedTexts[0]).length} of ${fixedTexts.length} fixed stamps byte-identical across cli.ts and cli_core.ts`,
      'the two entries write one stamp for one recipe at one instant');
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const before = new Date().toISOString();
      const unset = epochBuild(entry, join(fixture, `${entry}-epoch-unset`), undefined);
      const after = new Date().toISOString();
      const [started, finished] = timesOf(unset.text).split('/');
      const wall = unset.text !== null && before <= started && started <= finished && finished <= after;
      const shaped = unset.text !== null && timeless(unset.text) === timeless(fixedTexts[0]);
      say('RS12_UNSET_SOURCE_DATE_EPOCH_STAMPS_THE_WALL_CLOCK_IN_THE_SAME_SHAPE',
        unset.status === 0 && wall && shaped,
        `${entry}: unset, exit=${String(unset.status)}, times ${timesOf(unset.text)} within the harness's ${before}..${after}=${wall}, every other byte equal to the fixed stamp's=${shaped}`,
        'opting out of the fixed clock leaves the stamp as it was before the variable existed, its two times read off the wall clock');
    }
    for (const [epoch, iso] of [['0', '1970-01-01T00:00:00.000Z'], ['253402300799', '9999-12-31T23:59:59.000Z']]) {
      for (const entry of ['cli.ts', 'cli_core.ts']) {
        const edge = epochBuild(entry, join(fixture, `${entry}-epoch-${epoch}`), epoch);
        say('RS13_THE_ENDS_OF_THE_SOURCE_DATE_EPOCH_RANGE_ARE_ACCEPTED',
          edge.status === 0 && timesOf(edge.text) === `${iso}/${iso}`,
          `${entry}: SOURCE_DATE_EPOCH=${epoch}, exit=${String(edge.status)}, times ${timesOf(edge.text)}`,
          'the positive control beside RS14: the first and the last second the stamp\'s four-digit ISO form can hold are stamped, not refused');
      }
    }
    for (const epoch of ['', '-1', '1.5', 'abc', ' 1', '1e3', '0x10', '01', '00', '253402300800', '99999999999999999999']) {
      for (const entry of ['cli.ts', 'cli_core.ts']) {
        const out = join(fixture, `${entry}-epoch-bad`);
        rmSync(out, { recursive: true, force: true });
        const bad = epochBuild(entry, out, epoch);
        const named = bad.stderr.includes('CE_RUN_STAMP_EPOCH') && bad.stderr.includes(`SOURCE_DATE_EPOCH is ${JSON.stringify(epoch)}`) && bad.stderr.includes('from 0 to 253402300799, written in decimal digits only with no leading zero');
        const untouched = !existsSync(out);
        say('RS14_A_MALFORMED_SOURCE_DATE_EPOCH_IS_REFUSED_BY_NAME_BEFORE_ANY_OUTPUT',
          bad.status === 1 && named && untouched,
          `${entry}: SOURCE_DATE_EPOCH=${JSON.stringify(epoch)}, exit=${String(bad.status)}, names the variable, value and requirement=${named}, output directory absent=${untouched}`,
          'a typo must not quietly bring back the wall clock the caller asked to remove, and a refused value writes nothing at all');
      }
    }
    const kept = join(fixture, 'cli_core.ts-epoch-a');
    const earlier = existsSync(join(kept, RUN_STAMP_FILE)) ? readFileSync(join(kept, RUN_STAMP_FILE), 'utf8') : null;
    const refusedOver = epochBuild('cli_core.ts', kept, 'abc');
    say('RS14_A_MALFORMED_SOURCE_DATE_EPOCH_IS_REFUSED_BY_NAME_BEFORE_ANY_OUTPUT',
      earlier !== null && refusedOver.status === 1 && refusedOver.text === earlier,
      `cli_core.ts over an earlier build: exit=${String(refusedOver.status)}, earlier stamp kept byte for byte=${earlier !== null && refusedOver.text === earlier}`,
      'like a usage error, the refusal stops before the earlier stamp is removed, so the directory still describes the build that wrote it');
    // A run killed between the stamp's write and its rename leaves `run.json.tmp` (issue #1772): the next build removes it.
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const out = join(fixture, `${entry}-leftover-temp`);
      mkdirSync(out);
      writeFileSync(join(out, `${RUN_STAMP_FILE}.tmp`), 'left by a killed run');
      const leftover = epochBuild(entry, out, FIXED);
      const sound = leftover.text !== null && timesOf(leftover.text) === `${FIXED_ISO}/${FIXED_ISO}`;
      say('RS15_A_LEFTOVER_TEMPORARY_STAMP_DOES_NOT_FAIL_THE_BUILD', leftover.status === 0 && sound && !existsSync(join(out, `${RUN_STAMP_FILE}.tmp`)),
        `${entry}: exit=${String(leftover.status)}, stamp written=${sound}, temporary left=${existsSync(join(out, `${RUN_STAMP_FILE}.tmp`))}`,
        'the stamp is written after every output, so a leftover of an earlier killed run must not fail a finished build over its receipt');
    }
  }

  // Plant only in an isolated source copy, then exercise the normal CLI entry points.
  const volumeTree = absentTree(join(work, 'volume-tree'));
  rmSync(join(volumeTree, 'node_modules'), { recursive: true });
  symlinkSync(join(ROOT, 'node_modules'), join(volumeTree, 'node_modules'), 'dir');
  const modulePath = join(volumeTree, 'src', 'cli', 'run_stamp.ts');
  const source = readFileSync(modulePath, 'utf8');
  const relativeLine = '  const path = relative(resolve(out), resolve(file));';
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    for (const target of ['rig', 'report']) {
      const out = join(fixture, `${entry}-${target}-volume`);
      const report = join(fixture, `${entry}-${target}-volume.report.json`);
      writeFileSync(report, 'earlier report');
      // `build` hands its inputs on through their links (issue #1773), so the plant names the rig by its real path.
      const file = target === 'rig' ? realpathSync(rig) : report;
      const planted = `  const path = file === ${JSON.stringify(file)} ? resolve('planted-other-volume') : relative(resolve(out), resolve(file));`;
      const applied = source.split(relativeLine).length === 2;
      writeFileSync(modulePath, source.replace(relativeLine, planted));
      const refused = runEntryIn(volumeTree, entry, ['build', '--rig', rig, '--motion', motion, '--out', out, '--report', report], ROOT);
      const untouched = !existsSync(out) && readFileSync(report, 'utf8') === 'earlier report';
      say('RS10_AN_ABSOLUTE_RELATIVE_PATH_REFUSES_BEFORE_OUTPUT_IO', applied && refused.status === 1 && refused.stderr.includes('CE_RUN_STAMP_PATH_VOLUME') && untouched,
        `${entry} ${target}: exit=${String(refused.status)}, output absent and earlier report preserved=${untouched}`,
        'a simulated other-volume relative result must be refused on every OS before the first output write or removal');
    }
  }

  // A minimal copy of the receipt module gives metadata plants their own package.
  const root = join(work, 'package');
  mkdirSync(join(root, 'src', 'cli'), { recursive: true });
  for (const file of ['src/cli/run_stamp.ts', 'src/errors.ts', 'src/package_meta.ts', 'src/written_path.ts']) cpSync(join(ROOT, file), join(root, file));
  for (const metadata of [{ name: '@rig-c/core' }, { name: '', version }, { name: '@rig-c/core', version: '' }]) {
    writeFileSync(join(root, 'package.json'), JSON.stringify(metadata));
    const planted = spawnSync(process.execPath, ['-e', "import {runStampPackage} from './src/cli/run_stamp.ts'; runStampPackage();"], { cwd: root, encoding: 'utf8' });
    say('RS05_INVALID_PACKAGE_METADATA_IS_REFUSED', planted.status !== 0 && planted.stderr.includes('RUN_STAMP_PACKAGE'),
      `metadata=${JSON.stringify(metadata)}, exit=${String(planted.status)}`, 'missing or empty metadata cannot identify a producer');
  }
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: '@rig-c/core', version }));
  writeFileSync(join(root, 'motion.json'), '{}');
  const changedInput = spawnSync(process.execPath, ['-e', `
    import {readRunInputs, writeRunStamp, runStampPackage} from './src/cli/run_stamp.ts';
    import {writeFileSync} from 'node:fs';
    const inputs = readRunInputs([{role: 'motion', path: 'motion.json'}]);
    writeFileSync('motion.json', '{}\\n');
    writeRunStamp('.', inputs, [], runStampPackage(), '2026-01-01T00:00:00.000Z', () => '2026-01-01T00:00:01.000Z');
  `], { cwd: root, encoding: 'utf8' });
  say('RS06_AN_INPUT_CHANGED_DURING_BUILD_REFUSES_PUBLICATION', changedInput.status !== 0 && changedInput.stderr.includes('RUN_STAMP_INPUT_CHANGED') && !existsSync(join(root, RUN_STAMP_FILE)),
    `exit=${String(changedInput.status)}, stamp exists=${existsSync(join(root, RUN_STAMP_FILE))}`, 'the receipt cannot bind a recipe changed while the stage ran');
  rmSync(work, { recursive: true, force: true });
}

export { runStampControls };
