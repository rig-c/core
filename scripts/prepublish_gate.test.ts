import { test, expect } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const releaseEnvironment: NodeJS.ProcessEnv = {
  GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'sample/core', GITHUB_EVENT_NAME: 'push',
  GITHUB_WORKFLOW_REF: 'sample/core/.github/workflows/release.yml@refs/heads/main',
};

test('release evidence unset, empty or absent executes each original command once', async () => {
  const { runPrepublish } = await import('./prepublish_gate.ts');
  const root = mkdtempSync(join(tmpdir(), 'prepublish-fallback-'));
  try {
    for (const tally of [undefined, '', join(root, 'absent.json')]) {
      const commands: string[] = [];
      const code = await runPrepublish(root, { ...releaseEnvironment, RIGC_PREPUBLISH_TALLY: tally }, {
        run: (_root, script) => { commands.push(script); return 0; },
      });
      expect({ code, commands }).toEqual({ code: 0, commands: ['typecheck', 'lint', 'selftest'] });
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('release fallback preserves the first failure and blocks subsequent publication', async () => {
  const { runPrepublish } = await import('./prepublish_gate.ts');
  for (const failing of ['typecheck', 'lint', 'selftest']) {
    const commands: string[] = [];
    let folderEntered = false;
    const code = await runPrepublish('.', releaseEnvironment, {
      run: (_root, script) => { commands.push(script); return script === failing ? 19 : 0; },
    });
    if (code === 0) folderEntered = true;
    expect(code).toBe(19);
    expect(folderEntered).toBe(false);
    expect(commands).toEqual(['typecheck', 'lint', 'selftest'].slice(0, ['typecheck', 'lint', 'selftest'].indexOf(failing) + 1));
  }
});

test('ordinary local entry retains its original typecheck, lint and unset-tally selftest order', async () => {
  const { runPrepublish } = await import('./prepublish_gate.ts');
  const commands: string[] = [];
  expect(await runPrepublish('.', {}, { run: (_root, script) => { commands.push(script); return 0; } })).toBe(0);
  expect(commands).toEqual(['typecheck', 'lint', 'selftest']);
});

function withPopulation(check: (root: string, write: (path: string, source: string) => void) => void): void {
  const root = mkdtempSync(join(tmpdir(), 'selftest-population-'));
  try {
    check(root, (path, source) => {
      const target = join(root, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, source);
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('selftest population and prepublish digest run without loading TypeScript', () => {
  withPopulation((root, write) => {
    write('selftest.ts', 'export {};');
    write('selftest/suites/extracted.ts', 'export {};');
    // A cached package must not mask a runtime dependency in the no-install CI job.
    const result = spawnSync(process.execPath, ['--no-install', '-e', `
      import { selftestSourcePaths } from './selftest_population.ts';
      import { selftestSourceDigest } from './prepublish_gate.ts';
      const root = process.argv[1];
      console.log(JSON.stringify({ paths: selftestSourcePaths(root), digest: selftestSourceDigest(root) }));
    `, '--', root], { cwd: import.meta.dir, encoding: 'utf8' });
    expect(result.error ?? result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      paths: ['selftest.ts', 'selftest/suites/extracted.ts'],
      digest: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
  });
});

test('selftest harness temp requires configuration before allocation', () => {
  withPopulation((root) => {
    copyFileSync(join(import.meta.dir, '../selftest/support/harness-temp.ts'), join(root, 'harness-temp.ts'));
    const result = spawnSync(process.execPath, ['--no-install', '-e', `
      import assert from 'node:assert/strict';
      import { readdirSync, statSync } from 'node:fs';
      import { dirname } from 'node:path';
      import { configureHarnessTemp, harnessTemp } from './harness-temp.ts';

      assert.throws(harnessTemp, {
        name: 'Error',
        message: 'SELFTEST_TEMP_UNCONFIGURED: call configureHarnessTemp() before harnessTemp()',
      });
      assert.deepEqual(readdirSync('.'), ['harness-temp.ts']);

      const parent = process.cwd();
      configureHarnessTemp(false, parent);
      const dir = harnessTemp();
      assert.equal(dirname(dir), parent);
      assert.ok(statSync(dir).isDirectory());
      assert.equal(harnessTemp(), dir);
    `], { cwd: root, encoding: 'utf8' });
    expect(result.error ?? result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(readdirSync(root)).toEqual(['harness-temp.ts']);
  });
});

test('selftest discovery sorts all three patterns and the digest binds nested paths and bytes', async () => {
  const { selftestSourcePaths } = await import('./selftest_population.ts');
  const { selftestSourceDigest } = await import('./prepublish_gate.ts');
  withPopulation((root, write) => {
    write('selftest_z.ts', 'export {};');
    write('selftest.ts', 'export {};');
    write('selftest/deep/z.ts', 'export const value = 1;');
    write('selftest/deep/a.ts', 'export {};');
    write('other/selftest_omitted.ts', 'export {};');
    write('selftest/deep/notes.md', 'ignored');
    expect(selftestSourcePaths(root)).toEqual([
      'selftest.ts', 'selftest/deep/a.ts', 'selftest/deep/z.ts', 'selftest_z.ts',
    ]);
    const before = selftestSourceDigest(root);
    write('selftest/deep/notes.md', 'still ignored');
    expect(selftestSourceDigest(root)).toBe(before);
    write('selftest/deep/z.ts', 'export const value = 2;');
    const edited = selftestSourceDigest(root);
    expect(edited).not.toBe(before);
    rmSync(join(root, 'selftest/deep/z.ts'));
    write('selftest/deep/renamed.ts', 'export const value = 2;');
    expect(selftestSourceDigest(root)).not.toBe(edited);
  });
});

test('population rejects a file outside the static closure and follows transitive re-exports', async () => {
  const { selftestPopulationFaults } = await import('./selftest_population.ts');
  withPopulation((root, write) => {
    write('selftest.ts', '#!/usr/bin/env bun\nimport "./bridge.ts";\nimport "./selftest_legacy.ts";');
    write('bridge.ts', 'export * from "./selftest/helpers/transitive.ts";');
    write('selftest/helpers/transitive.ts', 'export const first = 1;');
    write('selftest_legacy.ts', 'export {};');
    expect(selftestPopulationFaults(root, [])).toEqual([]);
    write('selftest/helpers/orphan.ts', 'export const second = 2;');
    write('selftest/helpers/transitive.ts', 'export const first = 1;\nvoid import("./orphan.ts");');
    expect(selftestPopulationFaults(root, [])).toEqual([
      'SELFTEST_IMPORT_CLOSURE: selftest/helpers/orphan.ts is unreachable from selftest.ts by local static imports or re-exports',
    ]);
    write('selftest/helpers/transitive.ts', 'export const first = 1;\nexport * from "./orphan.ts";');
    expect(selftestPopulationFaults(root, [])).toEqual([]);
  });
});

test('a missing or malformed harness cannot supply a digest or validate a tally', async () => {
  const { MERGED_TALLY_SPEC, selftestSourceDigest, tallyDecision } = await import('./prepublish_gate.ts');
  withPopulation((root, write) => {
    expect(() => selftestSourceDigest(root)).toThrow('selftest.ts');
    write('selftest.ts', 'export {};');
    write('selftest', 'a file where the population directory should be');
    const sourceFault = 'SELFTEST_POPULATION_READ: selftest/ must be a directory';
    expect(() => selftestSourceDigest(root)).toThrow(sourceFault);
    const head = 'a'.repeat(40);
    const decision = tallyDecision({ spec: MERGED_TALLY_SPEC, commit: head, source: '' }, 'tally.json', {
      head, dirty: [], source: '', sourceFault,
    });
    expect(decision.accepted).toBe(false);
    if (!decision.accepted) {
      expect(decision.reasons).toContain(`TALLY_SOURCE: this tree's selftest source digest could not be read (${sourceFault})`);
    }
  });
});
