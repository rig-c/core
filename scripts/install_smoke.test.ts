import { test, expect } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { coreReportProblems } from './install_smoke/build-evidence.ts';
import { installProblem, type Ran, type RunCommand } from './install_smoke/child.ts';
import { boneRow, withinTolerance } from './install_smoke/probe-numbers.ts';
import { tarballFor } from './install_smoke/tarball.ts';

// The fake npm is the actual child of the smoke, so POSIX SIGKILL reaches
// spawnSync as a signal rather than an intermediate shell's exit code.
for (const { name, end, status, signal } of [
  { name: 'signal', end: 'kill -KILL $$', status: null, signal: 'SIGKILL' },
  { name: 'exit', end: 'exit 17', status: 17, signal: null },
]) {
  test.skipIf(process.platform === 'win32')(`smoke records a child ${name} with separate stream tails`, () => {
    const temp = mkdtempSync(join(tmpdir(), 'rigc-smoke-child-control-'));
    try {
      writeFileSync(join(temp, 'npm'), [
        '#!/bin/sh',
        'printf "stdout head %05000d stdout tail\\n" 0',
        'printf "stderr head %05000d stderr tail\\n" 0 >&2',
        end,
        '',
      ].join('\n'), { mode: 0o755 });
      const launch = spawnSync(process.execPath, [join(import.meta.dir, 'install_smoke.ts'), '--case', 'clean', '--keep'], {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${temp}${delimiter}${process.env.PATH ?? ''}`, TMPDIR: temp },
        timeout: 10_000,
      });
      expect(launch.error).toBeUndefined();
      expect(launch.status).toBe(1);
      expect(launch.stdout).toContain('FAIL  SMOKE_CASE[clean]');
      const fault = launch.stdout.split('\n').find((line) => line.includes('SMOKE_PACK_WROTE_A_TARBALL:'));
      expect(fault?.split(' left ')[0]).toContain(status === null ? 'was killed by SIGKILL' : 'exited 17');
      const prefix = '  SMOKE_CHILD[clean] ';
      const rows = launch.stdout.split('\n').filter((line) => line.startsWith(prefix));
      expect(rows).toHaveLength(1);
      const json = rows[0].slice(prefix.length);
      const child = JSON.parse(json);
      expect(child).toMatchObject({ command: 'npm', status, signal, error: null });
      expect(child.args[0]).toBe('pack');
      expect(child.stdoutTail).toMatch(/ stdout tail\n$/);
      expect(child.stderrTail).toMatch(/ stderr tail\n$/);
      expect(child.stdoutTail).toHaveLength(2_000);
      expect(child.stderrTail).toHaveLength(2_000);
      expect(child.stdoutTail).not.toMatch(/head|stderr/);
      expect(child.stderrTail).not.toMatch(/head|stdout/);
      const kept = /^ {10}kept: (.+)$/m.exec(launch.stdout)?.[1];
      expect(kept).toBeDefined();
      expect(readFileSync(join(kept!, 'child-failures.jsonl'), 'utf8')).toBe(`${json}\n`);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
}

test('smoke records an executable missing at spawn time', async () => {
  const { caseCommandRunner } = await import('./install_smoke.ts');
  const temp = mkdtempSync(join(tmpdir(), 'rigc-smoke-child-control-'));
  try {
    const rows: string[] = [];
    const run = caseCommandRunner((row) => rows.push(row));
    const missing = join(temp, 'missing-executable');
    run(missing, [], temp);
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0])).toMatchObject({
      command: missing,
      status: null,
      signal: null,
      error: { code: 'ENOENT', message: expect.any(String) },
      stdoutTail: '',
      stderrTail: '',
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test.skipIf(process.platform !== 'win32')('smoke records the Windows batch shim exit and preserves its arguments', async () => {
  const { caseCommandRunner } = await import('./install_smoke.ts');
  const temp = mkdtempSync(join(tmpdir(), 'rigc smoke child control '));
  try {
    const shim = join(temp, 'numeric exit.cmd');
    writeFileSync(shim, '@echo off\r\necho %~1\r\n>&2 echo shim stderr\r\nexit /b 17\r\n');
    const rows: string[] = [];
    const run = caseCommandRunner((row) => rows.push(row));
    expect(run(shim, ['quoted argument'], temp).status).toBe(17);
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0])).toMatchObject({
      command: shim,
      args: ['quoted argument'],
      status: 17,
      signal: null,
      error: null,
      stdoutTail: 'quoted argument\r\n',
      stderrTail: 'shim stderr\r\n',
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

function inScratch(body: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'rigc-smoke-control-'));
  try {
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the installed report needs one object with numeric counts for each printed gate', () => {
  inScratch((dir) => {
    const path = join(dir, 'report.json');
    const printed = '3 assertions: 2 measured (2 passed, 0 failed), 1 skipped';
    const summary = { assertions: 3, measured: 2, passed: 2, failed: 0, skipped: 1 };
    const report = { spec: 'build-report/1', command: 'build', supplier: 'model', gates: [{ summary }] };
    const read = (text: string, lines = printed): string[] => {
      writeFileSync(path, text);
      return coreReportProblems(path, lines);
    };
    const good = JSON.stringify(report);
    expect(coreReportProblems(path, printed)).toEqual(['no document was written']);
    expect(read(good)).toEqual([]);
    expect(read(good, '')).toHaveLength(1);
    expect(read(good, printed + '\n' + printed)).toHaveLength(1);
    expect(read(good, printed.replace('2 passed', '1 passed'))[0]).toContain('its line says');
    expect(read('{')[0]).toContain('does not parse');
    expect(read('null')).toEqual(['the document must be an object']);
    for (const gates of [null, {}, [null], [{}], [{ summary: [] }]]) {
      expect(read(JSON.stringify({ ...report, gates }))).toHaveLength(1);
    }
    // Raw text preserves -0 and overflow, both lost by a JSON.stringify round trip.
    for (const count of ['"0"', '[0]', 'null', '-0', '1e999', '0.5', '-1', '9007199254740992']) {
      expect(read(good.replace('"failed":0', '"failed":' + count))[0]).toContain('integer counts');
    }
  });
});

function child(stdout = '', stderr = '', status = 0): Ran {
  return { status, signal: null, stdout, stderr, out: stdout + stderr };
}

test('an installer has to succeed even if its files survived', () => {
  expect(installProblem(child(), true, 'manifest')).toBeNull();
  expect(installProblem(child(), false, 'manifest')).toBe('exited 0 and left no manifest');
  expect(installProblem(child('', '', 17), true, 'manifest')).toContain('exited 17');
  expect(installProblem({ ...child(), status: null, signal: 'SIGKILL' }, true, 'manifest')).toContain('SIGKILL');
  expect(installProblem({ ...child(), error: new Error('truncated') }, true, 'manifest')).not.toBeNull();
});

// Supply command results at the tar boundary. No network or real install is needed.
function packWithListings(work: string, first: Ran, second?: Ran) {
  const run: RunCommand = (cmd, args) => {
    if (cmd === 'npm' && args[0] === 'pack') {
      writeFileSync(join(args[3], 'smoke.tgz'), 'stub');
      return child();
    }
    if (cmd === 'tar' && args[0] === '-tzf') {
      return args[1] === join(work, 'pack', 'smoke.tgz') ? first : second!;
    }
    if (cmd === 'tar' && args[0] === '-xzf') {
      const pkg = join(args[3], 'package');
      mkdirSync(pkg);
      writeFileSync(join(pkg, 'package.json'), JSON.stringify({ files: ['tools/plate.ts'] }));
      return child();
    }
    throw new Error(`unexpected command ${cmd} ${args.join(' ')}`);
  };
  return tarballFor(work, { kind: 'tree' }, second === undefined ? 'none' : 'drop-plate', run);
}

const manifest = 'package/package.json\n';
const whole = child(manifest + 'package/tools/plate.ts\n', 'tar warning\n');

test('only a successful tar listing on stdout supplies the private path sweep', () => {
  inScratch((dir) => {
    const packed = packWithListings(dir, whole);
    expect(packed.faults).toEqual([]);
    expect(packed.paths).toEqual(['package.json', 'tools/plate.ts']);
  });
  for (const listed of [child(manifest, 'truncated', 17), child(), child('package/other\n', manifest)]) {
    inScratch((dir) => {
      const packed = packWithListings(dir, listed);
      expect(packed.tgz).toBe('');
      expect(packed.faults[0]).toContain('SMOKE_PACK_WROTE_A_TARBALL: tar -tzf');
    });
  }
});

test('a failed repack listing cannot prove that the plant removed files', () => {
  inScratch((dir) => {
    const packed = packWithListings(dir, whole, child(manifest));
    expect(packed.faults).toEqual([]);
    expect(packed.evidence).toBe('the plant took tools/plate.ts out of the pack');
  });
  inScratch((dir) => {
    const packed = packWithListings(dir, child(whole.stdout + 'package/other.ts\n'), whole);
    expect(packed.tgz).toBe('');
    expect(packed.faults[0]).toContain('did not remove tools/plate.ts');
  });
  inScratch((dir) => {
    const packed = packWithListings(dir, whole, child(manifest, 'truncated', 17));
    expect(packed.tgz).toBe('');
    expect(packed.evidence).toBe('');
    expect(packed.faults[0]).toMatch(/^SMOKE_PLANT_APPLIED: tar -tzf .* exited 17/);
  });
});

test('missing, blank and overflowing registry waits fail before looking up tools', () => {
  inScratch((dir) => {
    for (const values of [[], [' '], ['NaN'], ['1e308']]) {
      const launch = spawnSync(process.execPath, [join(import.meta.dir, 'install_smoke.ts'), '--source', 'registry', '--wait', ...values], {
        encoding: 'utf8',
        env: { ...process.env, PATH: dir },
        timeout: 5_000,
      });
      expect(launch.status).toBe(1);
      expect(launch.stdout).toContain('FAIL  SMOKE_WAIT_IS_MINUTES_ON_THE_REGISTRY_PATH');
      expect(launch.stdout).not.toContain('SMOKE_PREREQ_TOOLS_ON_PATH');
    }
  });
});

test.skipIf(process.platform === 'win32')('a directory with a tgz suffix is not a served registry artifact', () => {
  inScratch((dir) => {
    writeFileSync(join(dir, 'npm'), [
      '#!/bin/sh',
      'case "$1" in',
      '  view) echo "https://registry.invalid/test.tgz" ;;',
      '  pack) mkdir "$4/test.tgz" ;;',
      '  *) exit 17 ;;',
      'esac',
      '',
    ].join('\n'), { mode: 0o755 });
    const launch = spawnSync(process.execPath, [join(import.meta.dir, 'install_smoke.ts'), '--source', 'registry', '--wait', '0', '--case', 'clean'], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH ?? ''}`, TMPDIR: dir },
      timeout: 5_000,
    });
    expect(launch.status).toBe(3);
    expect(launch.stdout).toContain('test.tgz');
    expect(launch.stdout).toContain('not a regular file');
    expect(launch.stdout).toContain('confirmation NOT taken');
    expect(launch.stdout).not.toContain('SMOKE_CASE');
  });
});

test('installed probes hold the tolerance boundary and reject missing or nonfinite readings', () => {
  expect(withinTolerance(2.125, 2, 0.125)).toBe(true);
  expect(withinTolerance(1.875, 2, 0.125)).toBe(true);
  expect(withinTolerance(2.25, 2, 0.125)).toBe(false);
  for (const value of [undefined, null, '2', NaN, Infinity, -Infinity]) {
    expect(withinTolerance(value, 2, 1e-6)).toBe(false);
  }
});

test('the browser comparison preserves signed zero and refuses incomplete bone matrices', () => {
  const positive = boneRow('hand', [1, 0, 0, 1, 0, 0]);
  const negative = boneRow('hand', [1, 0, 0, 1, -0, 0]);
  expect(positive).toBe('["hand",1,0,0,1,0,0]');
  expect(negative).not.toBe(positive);
  expect(Object.is(JSON.parse(negative)[5], -0)).toBe(true);
  expect(() => boneRow('root', [1, 0, 0, 1])).toThrow('root');
  for (const value of [NaN, Infinity, -Infinity]) {
    expect(() => boneRow('root', [1, 0, 0, 1, value, 0])).toThrow('root');
  }
});
