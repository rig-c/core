import { tempCensus, tempGrowth } from '../support/temp-observation.ts';
import { probeDetail } from '../support/report.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { STALE_ROOT_AGE_HOURS, STALE_ROOT_NAME, sweepStaleRoots } from '../support/stale-roots.ts';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  lutimesSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../support/root.ts';
import { type AllocateUnitSpec } from './unit-probe.ts';

export function checkTallyTemp(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  parseKeepTemp: (argv: readonly string[], fromEnvironment: string | undefined) => boolean | string,
): void {
  // --- TY39: a run leaves tmpdir() as it found it; a process that leaks one directory is read (issue #1137) --
  // Each child below is a whole selftest process given a fresh, empty TMPDIR of
  // its own (inside this run's root), so what it leaves there is its alone and
  // no other process on the machine can add to the count. Read on the exit
  // paths a run has that a child can reach without editing a site: a name
  // `--only` does not register (exit 2 after every suite was skipped), a
  // partial run that ran real sites (exit 2), and a `--merge` the run refuses
  // (exit 2) — each after its fixtures exist, so after its root was made.
  // `--keep-temp` must leave exactly its root and name it; a refused spelling
  // must stop before a suite runs. The plant is a process that makes one
  // directory under `tmpdir()` and does not remove it, read by the same count.
  {
    const probes: string[] = [];
    const read: string[] = [];
    const NO_SUITE = 'ty39-no-such-suite';
    const childEnv = (temp: string, extra: Record<string, string> = {}): Record<string, string> => {
      const env: Record<string, string> = {};
      for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'RIGC_KEEP_TEMP') env[key] = value;
      return { ...env, TMPDIR: temp, RIGC_JOBS: '', ...extra };
    };
    const fresh = (): string => mkdtempSync(join(harnessTemp(), 'rigc-ty39-'));
    // The spellings, held without a process.
    for (const [argv, env] of [
      [['--keep-temp=1'], undefined],
      [['--keep-temps'], undefined],
      [['--keeptemp'], undefined],
      [['--keep-temp', '--keep-temp'], undefined],
      [[], 'yes'],
      [[], '0'],
      [[], 'true'],
    ] as const) {
      const said = parseKeepTemp(argv, env);
      if (typeof said !== 'string') probes.push(`${JSON.stringify(argv)} with RIGC_KEEP_TEMP=${JSON.stringify(env ?? null)} was read as ${JSON.stringify(said)}, not refused`);
    }
    for (const [argv, env, want] of [
      [[], undefined, false],
      [[], '', false],
      [['--keep-temp'], undefined, true],
      [[], '1', true],
    ] as const) {
      const said = parseKeepTemp(argv, env);
      if (said !== want) probes.push(`${JSON.stringify(argv)} with RIGC_KEEP_TEMP=${JSON.stringify(env ?? null)} was read as ${JSON.stringify(said)}, not ${String(want)}`);
    }
    // The runs: each must leave its TMPDIR empty.
    const merged = join(fresh(), 'forged-shard.json');
    writeFileSync(merged, '{}\n');
    for (const [how, args] of [
      [`--only ${NO_SUITE}`, ['--only', NO_SUITE]],
      ['--only draw-order --jobs 1', ['--only', 'draw-order', '--jobs', '1']],
      ['--merge <a forged document>', ['--merge', merged]],
    ] as const) {
      const temp = fresh();
      const run = spawnSync(process.execPath, ['selftest.ts', ...args], { cwd: ROOT, encoding: 'utf8', env: childEnv(temp), maxBuffer: 64 * 1024 * 1024 });
      const grew = tempGrowth(new Map(), tempCensus(temp));
      if (run.status !== 2) probes.push(`${how}: exit ${String(run.status)}, not the 2 this path ends with: ${JSON.stringify(run.stderr.trim().slice(0, 200))}`);
      if (grew.length > 0) probes.push(`${how} left ${grew.join(', ')} in its tmpdir()`);
      else read.push(`${how} (exit ${String(run.status)}) left 0`);
    }
    // --keep-temp: exactly the root, named on stderr.
    {
      const temp = fresh();
      const run = spawnSync(process.execPath, ['selftest.ts', '--only', NO_SUITE, '--keep-temp'], { cwd: ROOT, encoding: 'utf8', env: childEnv(temp) });
      const left = readdirSync(temp).filter((name) => name.startsWith('rigc-'));
      const named = run.stderr.split('\n').find((line) => line.startsWith("selftest: --keep-temp kept this process's temp root: ")) ?? null;
      if (left.length !== 1 || !/^rigc-selftest-[A-Za-z0-9]{6}$/.test(left[0]) || named === null || !named.endsWith(join(temp, left[0]))) {
        probes.push(`--keep-temp left [${left.join(', ')}] and said ${JSON.stringify(named)}, not exactly its rigc-selftest-XXXXXX root, named`);
      } else read.push('--keep-temp left its root alone and named it');
    }
    // The door: a refused spelling stops before any suite and makes nothing.
    {
      const temp = fresh();
      const run = spawnSync(process.execPath, ['selftest.ts', '--only', NO_SUITE], { cwd: ROOT, encoding: 'utf8', env: childEnv(temp, { RIGC_KEEP_TEMP: 'yes' }) });
      const said = run.stderr.trim().split('\n')[0] ?? '';
      const left = readdirSync(temp);
      if (run.status !== 2 || !said.startsWith('selftest: RIGC_KEEP_TEMP="yes" is not 1') || run.stdout.includes('──') || left.length > 0) {
        probes.push(`RIGC_KEEP_TEMP=yes: exit ${String(run.status)} saying ${JSON.stringify(said.slice(0, 160))}${run.stdout.includes('──') ? ', after walking the registry' : ''}, leaving [${left.join(', ')}]`);
      } else read.push(`RIGC_KEEP_TEMP=yes -> ${said}`);
    }
    // The plant: a process that leaks one directory under tmpdir(), read by the same count.
    {
      const temp = fresh();
      const before = tempCensus(temp);
      spawnSync(process.execPath, ['-e', "const { mkdtempSync } = require('node:fs'); const { join } = require('node:path'); const { tmpdir } = require('node:os'); mkdtempSync(join(tmpdir(), 'rigc-ty39-plant-'));"], { encoding: 'utf8', env: childEnv(temp) });
      const grew = tempGrowth(before, tempCensus(temp));
      if (grew.length !== 1 || grew[0] !== 'rigc-ty39-plant- +1') probes.push(`the plant that leaks one rigc-ty39-plant- directory was counted as [${grew.join(', ')}]`);
      else read.push(`the plant read as ${grew[0]}`);
    }
    const held = probes.length === 0;
    say(
      'TY39_A_RUN_LEAVES_TMPDIR_AS_IT_FOUND_IT_ON_EVERY_EXIT_PATH_AND_A_LEAKED_DIRECTORY_IS_NAMED_BY_PREFIX',
      held,
      probeDetail(held, probes, `each child in an empty tmpdir() of its own: ${read.join('; ')}; --keep-temp refuses every other spelling by name`),
      'issue #1137: every temp directory the harness made used to stay behind — 500,703 entries on one machine, and Bun pays ' +
        "for each at every start under that directory — so the run's directories now live in one root the exit removes, and " +
        'what a run leaves is counted rather than promised',
    );
  }

  // --- TY44: a run removes the stale roots killed runs left, and nothing else (issue #1156) --
  // Each reading plants the same five entries in a fresh directory of its own
  // (inside this run's root, so nothing else on the machine can be swept or
  // add one): a root untouched for longer than the age, a root touched just
  // inside it, a directory of another prefix as old as the stale root, a
  // symlink of a root's name as old, pointing at an old directory, and a file
  // of a root's name as old. The ages are forged with `utimesSync` /
  // `lutimesSync` rather than injected, so the control adds no input to the
  // product and reads the age the run itself uses. A sweep is right when the
  // stale root is the only entry gone. The real sweep is read through whole
  // child processes: a run (the parent of its own run, so it sweeps) and a
  // `--unit` child (a share of its parent's run, so it must not). The plants
  // are this file's own sweep called with the age ignored and with the name
  // widened to every `rigc-` entry, read by the same judge. `--keep-temp` is
  // read beside it: the run that keeps its root still sweeps, a later run
  // leaves the kept root while it is younger than the age, and removes it after.
  {
    const probes: string[] = [];
    const read: string[] = [];
    const ageMs = STALE_ROOT_AGE_HOURS * 3600 * 1000;
    const HOUR = 3600 * 1000;
    const childEnv = (temp: string): Record<string, string> => {
      const env: Record<string, string> = {};
      for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'RIGC_KEEP_TEMP') env[key] = value;
      return { ...env, TMPDIR: temp, RIGC_JOBS: '' };
    };
    const STALE = 'rigc-selftest-ty44st';
    const FRESH = 'rigc-selftest-ty44fr';
    const OTHER = 'rigc-ty44other-ty44ot';
    const LINK = 'rigc-selftest-ty44ln';
    const FILE = 'rigc-selftest-ty44fl';
    const TARGET = 'ty44-link-target';
    const plant = (): string => {
      const temp = mkdtempSync(join(harnessTemp(), 'rigc-ty44-'));
      const stamp = (path: string, ago: number): void => {
        const at = new Date(Date.now() - ago);
        utimesSync(path, at, at);
      };
      for (const dir of [STALE, FRESH, OTHER, TARGET]) {
        mkdirSync(join(temp, dir));
        writeFileSync(join(temp, dir, 'inside.txt'), 'planted by TY44\n');
      }
      writeFileSync(join(temp, FILE), 'planted by TY44\n');
      symlinkSync(join(temp, TARGET), join(temp, LINK));
      for (const old of [STALE, OTHER, TARGET, FILE]) stamp(join(temp, old), ageMs + HOUR);
      const linkAt = new Date(Date.now() - ageMs - HOUR);
      lutimesSync(join(temp, LINK), linkAt, linkAt);
      stamp(join(temp, FRESH), ageMs - HOUR);
      return temp;
    };
    // What is wrong with the directory after a sweep, as one phrase per fault; empty when only the stale root is gone.
    const judge = (temp: string, allowed: readonly string[] = []): string[] => {
      const faults: string[] = [];
      if (existsSync(join(temp, STALE))) faults.push(`the root untouched for ${STALE_ROOT_AGE_HOURS + 1} h is still there`);
      if (!existsSync(join(temp, FRESH, 'inside.txt'))) faults.push(`the root touched ${STALE_ROOT_AGE_HOURS - 1} h ago was removed`);
      if (!existsSync(join(temp, OTHER, 'inside.txt'))) faults.push(`${OTHER}, another prefix, was removed`);
      let link = false;
      try {
        link = lstatSync(join(temp, LINK)).isSymbolicLink();
      } catch {
        link = false;
      }
      if (!link) faults.push(`the symlink ${LINK} was removed`);
      if (!existsSync(join(temp, TARGET, 'inside.txt'))) faults.push(`the directory the symlink points at lost its file`);
      if (!existsSync(join(temp, FILE))) faults.push(`the file ${FILE} was removed`);
      // Only `rigc-` entries: Bun may keep a cache of its own in a TMPDIR it is given, which is not the run's.
      const unexpected = readdirSync(temp).filter((entry) => entry.startsWith('rigc-') && ![STALE, FRESH, OTHER, LINK, FILE, ...allowed].includes(entry));
      if (unexpected.length > 0) faults.push(`the run left [${unexpected.sort().join(', ')}]`);
      return faults;
    };
    // The run: a whole selftest process, the sweeper of its own run, in the planted tmpdir() — under
    // --keep-temp, which keeps its own root and does not stop the sweep (issue #1156, clause 2).
    const NO_SUITE = 'ty44-no-such-suite';
    const ROOT_SHAPE = /^rigc-selftest-[A-Za-z0-9]{6}$/;
    const planted = [STALE, FRESH, OTHER, LINK, FILE];
    {
      const temp = plant();
      const run = spawnSync(process.execPath, ['selftest.ts', '--only', NO_SUITE, '--keep-temp'], { cwd: ROOT, encoding: 'utf8', env: childEnv(temp), maxBuffer: 64 * 1024 * 1024 });
      const kept = readdirSync(temp).filter((entry) => ROOT_SHAPE.test(entry) && !planted.includes(entry));
      const faults = judge(temp, kept);
      const said = run.stderr.split('\n').find((line) => line.startsWith('selftest: removed ')) ?? null;
      // The planted root holds one file of 16 bytes, so its size reads 0.0 MB.
      const want = `selftest: removed 1 rigc-selftest- root(s) untouched for more than ${STALE_ROOT_AGE_HOURS} h from ${temp}, 0.0 MB of files, left by runs killed by a signal`;
      const named = run.stderr.split('\n').find((line) => line.startsWith("selftest: --keep-temp kept this process's temp root: ")) ?? null;
      if (run.status !== 2) probes.push(`the run exited ${String(run.status)}, not the 2 an unregistered --only ends with: ${JSON.stringify(run.stderr.trim().slice(0, 200))}`);
      if (faults.length > 0) probes.push(`after a run: ${faults.join('; ')}`);
      if (said !== want) probes.push(`the run said ${JSON.stringify(said)} on stderr, not ${JSON.stringify(want)}`);
      if (kept.length !== 1 || named === null || !named.endsWith(join(temp, kept[0]))) probes.push(`--keep-temp kept [${kept.join(', ')}] and said ${JSON.stringify(named)}, not its one root, named`);
      if (run.stdout.includes('rigc-selftest-ty44')) probes.push('the run named a swept root on stdout, which is the same text whatever tmpdir() holds');
      if (run.status === 2 && faults.length === 0 && said === want && kept.length === 1) {
        read.push(
          `a run under --keep-temp removed the stale root alone — the root touched ${STALE_ROOT_AGE_HOURS - 1} h ago, ${OTHER}, the symlink of a root's name, ` +
            `the directory it points at and the file of a root's name all stayed — kept its own and said so on stderr ("${said.replace(temp, '<tmpdir>')}")`,
        );
      }
      // A later run over the same directory: the kept root is younger than the age, nothing is stale, and it says nothing.
      const later = spawnSync(process.execPath, ['selftest.ts', '--only', NO_SUITE], { cwd: ROOT, encoding: 'utf8', env: childEnv(temp), maxBuffer: 64 * 1024 * 1024 });
      const spoke = later.stderr.split('\n').filter((line) => line.includes('rigc-selftest- root'));
      const after = judge(temp, kept).filter((fault) => !fault.startsWith('the root untouched'));
      const keptStays = kept.length === 1 && existsSync(join(temp, kept[0]));
      if (spoke.length > 0 || after.length > 0 || !keptStays) probes.push(`a later run with nothing stale said ${JSON.stringify(spoke)}, leaving [${after.join('; ')}]${keptStays ? '' : ' and the kept root gone'}`);
      else read.push('a later run left the kept root, younger than the age, and said nothing');
      // Once the kept root is older than the age, the sweep a later run calls removes it.
      if (kept.length === 1) {
        const at = new Date(Date.now() - ageMs - HOUR);
        utimesSync(join(temp, kept[0]), at, at);
        const swept = sweepStaleRoots(temp, Date.now(), ageMs);
        if (swept.removed.join(',') !== kept[0] || existsSync(join(temp, kept[0]))) probes.push(`the kept root, ${STALE_ROOT_AGE_HOURS + 1} h old, was not the one root the sweep removed: [${swept.removed.join(', ')}]`);
        else read.push(`then, ${STALE_ROOT_AGE_HOURS + 1} h old, it is removed`);
      }
    }
    // A `--unit` child given the same directory sweeps nothing.
    {
      const temp = plant();
      const io = mkdtempSync(join(harnessTemp(), 'rigc-ty44-unit-'));
      const spec: AllocateUnitSpec = { kind: 'ty40-allocate', megabytes: 0, label: 'ty44-unit' };
      writeFileSync(join(io, 'spec.json'), JSON.stringify(spec));
      const run = spawnSync(process.execPath, ['selftest.ts', '--unit', join(io, 'spec.json'), join(io, 'out.json')], { cwd: ROOT, encoding: 'utf8', env: childEnv(temp) });
      const faults = judge(temp).filter((fault) => !fault.startsWith('the root untouched'));
      const stale = existsSync(join(temp, STALE, 'inside.txt'));
      if (run.status !== 0 || !existsSync(join(io, 'out.json'))) probes.push(`the --unit child exited ${String(run.status)} without its value: ${JSON.stringify(run.stderr.trim().slice(0, 200))}`);
      if (!stale || faults.length > 0) probes.push(`a --unit child swept: ${[...(stale ? [] : ['the stale root was removed']), ...faults].join('; ')}`);
      else if (run.status === 0) read.push('a --unit child left the stale root where it was');
    }
    // The sweep itself, in this process: what it reports removing is the stale root alone and the bytes of its one file.
    {
      const temp = plant();
      const swept = sweepStaleRoots(temp, Date.now(), ageMs);
      const faults = judge(temp);
      const bytes = Buffer.byteLength('planted by TY44\n');
      if (swept.removed.join(',') !== STALE || swept.bytes !== bytes || swept.failed.length > 0 || faults.length > 0) {
        probes.push(`the sweep reported removing [${swept.removed.join(', ')}] holding ${swept.bytes} byte(s) with [${swept.failed.join('; ')}] failed, leaving [${faults.join('; ')}], not ${STALE} holding ${bytes}`);
      } else read.push(`the sweep reports ${STALE} removed holding ${swept.bytes} bytes`);
    }
    // The plants, read by the same judge.
    for (const [how, ignoredAge, name, want] of [
      ['a sweep that ignores the age', 0, STALE_ROOT_NAME, `the root touched ${STALE_ROOT_AGE_HOURS - 1} h ago was removed`],
      ['a sweep that widens the name to every rigc- entry', ageMs, /^rigc-/, `${OTHER}, another prefix, was removed`],
    ] as const) {
      const temp = plant();
      sweepStaleRoots(temp, Date.now(), ignoredAge, name);
      const faults = judge(temp);
      const hit = faults.find((fault) => fault === want) ?? null;
      if (hit === null) probes.push(`${how} was read as [${faults.join('; ') || 'nothing'}]`);
      else read.push(`${how} is read: ${hit}`);
    }
    const held = probes.length === 0;
    say(
      'TY44_A_RUN_REMOVES_THE_ROOTS_KILLED_RUNS_LEFT_AND_NOTHING_YOUNGER_OR_OF_ANOTHER_NAME_AND_A_UNIT_REMOVES_NONE',
      held,
      probeDetail(held, probes, `in a tmpdir() of planted entries, ${STALE_ROOT_AGE_HOURS} h the line: ${read.join('; ')}`),
      'issue #1156: a run killed by a signal leaves its root and nothing ran to remove it, so every run now removes the ' +
        'roots no run has touched for longer than any run lasts — and only those, since a younger one may be a run in progress',
    );
  }
}
