import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { selftestPopulationFaults } from '../../../scripts/selftest_population.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { ROOT } from '../../support/root.ts';
import { checkSelftestStateSplit } from '../../support/state-split-evidence.ts';
import { probeDetail } from '../../support/report.ts';
import type { TallyReporter } from './gutter.ts';

export function checkSourcePopulation(runnerDir: string, say: TallyReporter): void {
  // --- TY50–TY51: the extracted selftest population's registration and checkout paths -------------------------
  const checkPopulation = (
    name: string,
    check: (write: (path: string, source: string) => void, expectFaults: (registered: readonly string[], expected: readonly string[]) => void) => void,
    detail: string,
    why: string,
  ): void => {
    const root = mkdtempSync(join(harnessTemp(), 'rigc-selftest-population-'));
    const probes: string[] = [];
    try {
      check((path, source) => {
        const target = join(root, path);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, source);
      }, (registered, expected) => {
        const actual = selftestPopulationFaults(root, registered);
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
          probes.push(`registrations ${JSON.stringify(registered)}: expected ${JSON.stringify(expected)}, read ${JSON.stringify(actual)}`);
        }
      });
    } catch (error) {
      probes.push(error instanceof Error ? error.message : String(error));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
    const held = probes.length === 0;
    say(name, held, probeDetail(held, probes, detail), why);
  };

  checkPopulation(
    'TY50_EXTRACTED_SUITES_REQUIRE_EXACTLY_ONE_REGISTRATION_BY_FILENAME',
    (write, expectFaults) => {
      write('selftest.ts', 'import "./selftest/suites/extracted.ts";');
      write('selftest/suites/extracted.ts', 'export function runExtracted() {}');
      expectFaults(['inline'], [
        'SELFTEST_SUITE_REGISTRATION: selftest/suites/extracted.ts requires exactly one --only extracted registration, found 0',
      ]);
      expectFaults(['inline', 'extracted'], []);
      expectFaults(['extracted', 'extracted'], [
        'SELFTEST_SUITE_REGISTRATION: selftest/suites/extracted.ts requires exactly one --only extracted registration, found 2',
      ]);
    },
    'the extracted suite faults at zero and two registrations and passes with one registration beside an inline suite',
    'an import brings the file into the source population, and the registration is what makes its cases run',
  );

  checkPopulation(
    'TY51_EXTRACTED_SELFTESTS_REFUSE_ALL_SEVEN_MODULE_RELATIVE_PATH_FORMS',
    (write, expectFaults) => {
      if (ROOT !== runnerDir) throw new Error(`ROOT resolves to ${ROOT}, expected ${runnerDir}`);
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
      expectFaults(['relocated'], []);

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
      expectFaults(['relocated'], [
        ...plants.map(([, spelling], i) => `SELFTEST_MODULE_PATH: ${suite}:${safeLines.length + i + 1} uses ${spelling}; ${useRoot}`),
        `SELFTEST_MODULE_PATH: ${otherRoot}:1 uses import.meta.dir; ${useRoot}`,
      ]);
    },
    'ROOT resolves to the checkout, the safe fixture passes, and seven suite plants and one nested support plant fault at their exact source lines',
    'extracted suites and support modules resolve checkout paths through the shared ROOT',
  );

  checkPopulation(
    'TY52_EXTRACTED_SELFTESTS_CANNOT_IMPORT_THE_RUNNER',
    (write, expectFaults) => {
      const suite = 'selftest/suites/runner-import.ts';
      const suiteNested = 'selftest/suites/nested';
      const support = 'selftest/support/nested';
      const suiteRunner = '../../selftest.ts';
      const nestedRunner = '../../../selftest.ts';
      const quotedRunner = JSON.stringify(nestedRunner);
      const suiteClean = [
        'import "../support/nested/typed.ts";',
        '// import "../../selftest.ts";',
        '/* export type * from "../../selftest.ts"; */',
        'void "require(\'../../selftest.ts\')";',
        'void \x60import("../../selftest.ts")\x60;',
        'void /import\\("\\.\\.\\/\\.\\.\\/selftest.ts"\\)/;',
      ].join('\n');
      const fixtures = [
        { path: suite, clean: suiteClean, plant: 'import { runner } from "../../selftest.ts";', specifier: suiteRunner },
        { path: suiteNested + '/dynamic.js', clean: 'export {};', plant: 'void import(' + quotedRunner + ');', specifier: nestedRunner },
        { path: suiteNested + '/reexport.mjs', clean: 'export {};', plant: 'export { runner } from ' + quotedRunner + ';', specifier: nestedRunner },
        { path: suiteNested + '/view.jsx', clean: 'void <p>import("../../../selftest.ts")</p>;', plant: 'void import(' + quotedRunner + ');', specifier: nestedRunner },
        { path: support + '/bridge.cjs', clean: 'void 0;', plant: 'require(' + quotedRunner + ');', specifier: nestedRunner },
        { path: support + '/equals.cts', clean: 'export {};', plant: 'import type R = require(' + quotedRunner + ');', specifier: nestedRunner },
        { path: support + '/reexport.mts', clean: 'export {};', plant: 'export type { T } from ' + quotedRunner + ';', specifier: nestedRunner },
        { path: support + '/typed.ts', clean: 'export {};', plant: 'import { type T } from "../../../selftest";', specifier: '../../../selftest' },
        { path: support + '/view.tsx', clean: 'const count: number = 1; void <p>{count}</p>;', plant: 'import type { T } from ' + quotedRunner + ';', specifier: nestedRunner },
      ];
      write('selftest.ts', 'import "./' + suite + '";\nexport const runner = 1;\nexport type T = number;');
      for (const fixture of fixtures) write(fixture.path, fixture.clean);
      expectFaults(['runner-import'], []);

      for (const fixture of fixtures) write(fixture.path, fixture.clean + '\n' + fixture.plant);
      expectFaults(['runner-import'], fixtures.map(({ path, clean, specifier }) =>
        'SELFTEST_RUNNER_IMPORT: ' + path + ':' + (clean.split('\n').length + 1) + ' imports ' + JSON.stringify(specifier),
      ).sort());
    },
    'ordinary imports and decoys are clean, and nine suite and support plants across eight extensions are named by file and line',
    'extracted modules may depend on support code without creating an import cycle through the runner',
  );

  {
    const probes: string[] = [];
    let detail = '';
    try {
      const result = checkSelftestStateSplit(harnessTemp());
      detail = 'one attributed supplier call, three draws in one record, and ' +
        result.builds + ' cached builds shared; a distinct writer path for each owner reports SELFTEST_STATE_SPLIT';
    } catch (error) {
      probes.push(error instanceof Error ? error.message : String(error));
    }
    const held = probes.length === 0;
    say(
      'TY53_EXTRACTED_SELFTEST_STATE_IS_SHARED_BY_PRODUCERS_AND_READERS',
      held,
      probeDetail(held, probes, detail),
      'the extracted owner APIs share state across import sites in one process',
    );
  }
}
