import { test, expect } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ROOT } from '../selftest/support/root.ts';
import { MERGED_TALLY_SPEC, runPrepublish, selftestSourceDigest, tallyDecision } from './prepublish_gate.ts';
import { selftestPopulationFaults, selftestSourcePaths } from './selftest_population.ts';

const releaseEnvironment: NodeJS.ProcessEnv = {
  GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'sample/core', GITHUB_EVENT_NAME: 'push',
  GITHUB_WORKFLOW_REF: 'sample/core/.github/workflows/release.yml@refs/heads/main',
};

test('release evidence unset, empty or absent executes each original command once', async () => {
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

test('selftest discovery sorts all three patterns and the digest binds nested paths and bytes', () => {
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

test('population rejects a file outside the static closure and follows transitive re-exports', () => {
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

test('population rejects an imported suite missing its actual registration name', () => {
  withPopulation((root, write) => {
    write('selftest.ts', 'import "./selftest/suites/extracted.ts";');
    write('selftest/suites/extracted.ts', 'export function runExtracted() {}');
    expect(selftestPopulationFaults(root, ['inline'])).toEqual([
      'SELFTEST_SUITE_REGISTRATION: selftest/suites/extracted.ts requires exactly one --only extracted registration, found 0',
    ]);
    expect(selftestPopulationFaults(root, ['inline', 'extracted'])).toEqual([]);
    expect(selftestPopulationFaults(root, ['extracted', 'extracted'])).toEqual([
      'SELFTEST_SUITE_REGISTRATION: selftest/suites/extracted.ts requires exactly one --only extracted registration, found 2',
    ]);
  });
});

test('population rejects all seven module-relative path forms in extracted selftests', () => {
  expect(ROOT).toBe(dirname(import.meta.dir));
  withPopulation((root, write) => {
    const suite = 'selftest/suites/relocated.ts';
    const otherRoot = 'selftest/support/nested/root.ts';
    const safeLines = [
      '// import.meta.dir import.meta.dirname import.meta.path import.meta.url import.meta.filename __dirname __filename',
      'void "import.meta.dir import.meta.dirname import.meta.path import.meta.url import.meta.filename __dirname __filename";',
      '/* import.meta.dir import.meta.dirname import.meta.path import.meta.url import.meta.filename __dirname __filename */',
      'void `import.meta.dir import.meta.dirname import.meta.path import.meta.url import.meta.filename __dirname __filename`;',
      'void import.meta.main;',
      'void { __dirname: true }.__dirname;',
    ];
    write('selftest.ts', [
      `import "./${suite}";`,
      `import "./${otherRoot}";`,
      'import "./selftest/helpers/allowed.ts";',
      'import "./selftest_legacy.ts";',
      'export { ROOT } from "./selftest/support/root.ts";',
      'void import.meta.dir;',
    ].join('\n'));
    write('selftest_legacy.ts', 'void import.meta.dir;');
    write('selftest/helpers/allowed.ts', 'void import.meta.dir;');
    write('selftest/support/root.ts', 'export const ROOT = import.meta.dir;');
    write(otherRoot, 'export {};');
    write(suite, safeLines.join('\n'));
    expect(selftestPopulationFaults(root, ['relocated'])).toEqual([]);

    const plants = [
      ['void import /* trivia */ . meta . dir;', 'import.meta.dir'],
      ['void (import.meta).dirname;', 'import.meta.dirname'],
      ['void import.meta.path;', 'import.meta.path'],
      ['void import.meta.url;', 'import.meta.url'],
      ['void import.meta.filename;', 'import.meta.filename'],
      ['void { __dirname };', '__dirname'],
      ['void `path: ${__filename}`;', '__filename'],
    ];
    write(otherRoot, 'void import.meta.dir;');
    write(suite, [...safeLines, ...plants.map(([source]) => source)].join('\n'));
    const useRoot = 'use ROOT from selftest/support/root.ts';
    expect(selftestPopulationFaults(root, ['relocated'])).toEqual([
      ...plants.map(([, spelling], i) => `SELFTEST_MODULE_PATH: ${suite}:${safeLines.length + i + 1} uses ${spelling}; ${useRoot}`),
      `SELFTEST_MODULE_PATH: ${otherRoot}:1 uses import.meta.dir; ${useRoot}`,
    ]);
  });
});

test('a missing or malformed harness cannot supply a digest or validate a tally', () => {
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
