import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import { writeStubEditor } from '../../support/stub-editor.ts';
import { SHEET_MANIFEST_FILE, type SheetManifest } from '../../../src/sheet.ts';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ORIGIN, type SheetFixture } from './fixture.ts';

export function checkReaders(say: (name: string, ok: boolean, detail: string, why: string) => void, fixture: SheetFixture): void {
  const { work, potRenderDir } = fixture;

  // --- SH22–SH25: tools/sheet_readers.ts refusal controls (Bar 3) -----------
  const stretchSetDir = join(potRenderDir, 'bounce');
  const runSheetReaders = (args: string[]): { status: number | null; stdout: string; stderr: string } => {
    const result = spawnSync(process.execPath, ['tools/sheet_readers.ts', ...args], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  };

  // --- SH22: missing browser executable refused by the path it looked at ----
  {
    const probes: string[] = [];
    const missingBrowser = join(work, 'nowhere', 'chrome');
    const res = runSheetReaders(['--sheet', stretchSetDir, '--browser', missingBrowser]);
    if (res.status !== 1) {
      probes.push(`expected exit 1 on missing browser, got ${String(res.status)}`);
    }
    if (!res.stderr.includes(`Playwright Chromium browser not found at ${missingBrowser}`)) {
      probes.push(`stderr=${JSON.stringify(res.stderr.trim())} did not name missing browser path ${missingBrowser}`);
    }
    if (res.stdout.trim() !== '') {
      probes.push(`expected empty stdout on missing browser refusal, got ${JSON.stringify(res.stdout.trim())}`);
    }
    const ok = probes.length === 0;
    say(
      'SH22_SHEET_READERS_REFUSES_MISSING_BROWSER_BY_THE_PATH_IT_LOOKED_AT',
      ok,
      probeDetail(
        ok,
        probes,
        `exit=${String(res.status)} stderr=${JSON.stringify(res.stderr.trim().split('\n')[0] ?? '')}`,
      ),
      ORIGIN,
    );
  }

  // --- SH23: unpinned or mismatched phaser / pixi.js versions refused -------
  {
    const probes: string[] = [];
    const stubBrowser = join(work, 'sh23-stub-browser');
    const stubRan = join(work, 'sh23-ran');
    writeStubEditor(stubBrowser, stubRan, ['Google Chrome for Testing 151.0.7922.34']);

    const writeFakePkgRoot = (
      label: string,
      opts: {
        deps?: unknown;
        devDeps: Record<string, string>;
        lockText: string;
        pixiInstalledVersion?: string;
        phaserInstalledVersion?: string;
      },
    ): string => {
      const dir = join(work, `pkg-${label}`);
      mkdirSync(join(dir, 'node_modules', 'pixi.js', 'dist'), { recursive: true });
      mkdirSync(join(dir, 'node_modules', 'phaser', 'dist'), { recursive: true });
      writeFileSync(
        join(dir, 'package.json'),
        `${JSON.stringify({ name: 'probe', dependencies: opts.deps, devDependencies: opts.devDeps }, null, 2)}\n`,
      );
      writeFileSync(join(dir, 'bun.lock'), opts.lockText);
      writeFileSync(
        join(dir, 'node_modules', 'pixi.js', 'package.json'),
        `${JSON.stringify({ name: 'pixi.js', version: opts.pixiInstalledVersion ?? '8.22.0' })}\n`,
      );
      writeFileSync(
        join(dir, 'node_modules', 'phaser', 'package.json'),
        `${JSON.stringify({ name: 'phaser', version: opts.phaserInstalledVersion ?? '3.90.0' })}\n`,
      );
      writeFileSync(join(dir, 'node_modules', 'pixi.js', 'dist', 'pixi.min.js'), '// stub\n');
      writeFileSync(join(dir, 'node_modules', 'phaser', 'dist', 'phaser.js'), '// stub\n');
      return dir;
    };

    const lockWithPhaser = (spec: string, resolved: string): string => `{
      "workspaces": { "": { "devDependencies": { "pixi.js": "8.22.0", "phaser": "${spec}", }, }, },
      "packages": { "pixi.js": ["pixi.js@8.22.0", "", {}], "phaser": ["phaser@${resolved}", "", {}], },
    }\n`;
    const validLock = lockWithPhaser('3.90.0', '3.90.0');
    const cases: Array<{ label: string; rootDir: string; expectedSubstring: string }> = [
      {
        label: 'caret-range-pixi',
        rootDir: writeFakePkgRoot('caret-pixi', {
          devDeps: { 'pixi.js': '^8.22.0', phaser: '3.90.0' },
          lockText: validLock,
        }),
        expectedSubstring: 'devDependencies["pixi.js"] is "^8.22.0", required exact pin "8.22.0"',
      },
      {
        label: 'wrong-phaser-pin',
        rootDir: writeFakePkgRoot('wrong-phaser', {
          devDeps: { 'pixi.js': '8.22.0', phaser: '3.89.0' },
          lockText: validLock,
        }),
        expectedSubstring: 'devDependencies["phaser"] is "3.89.0", required exact pin "3.90.0"',
      },
      {
        label: 'runtime-dependencies-leak',
        rootDir: writeFakePkgRoot('runtime-leak', {
          deps: { 'pixi.js': '8.22.0' },
          devDeps: { 'pixi.js': '8.22.0', phaser: '3.90.0' },
          lockText: validLock,
        }),
        expectedSubstring: 'lists "pixi.js" under dependencies',
      },
      {
        label: 'lockfile-drift',
        rootDir: writeFakePkgRoot('lock-drift', {
          devDeps: { 'pixi.js': '8.22.0', phaser: '3.90.0' },
          lockText: lockWithPhaser('3.90.0', '3.89.0'),
        }),
        expectedSubstring: 'resolves "phaser" to "3.89.0", required "3.90.0"',
      },
      {
        label: 'installed-node-modules-drift',
        rootDir: writeFakePkgRoot('nm-drift', {
          devDeps: { 'pixi.js': '8.22.0', phaser: '3.90.0' },
          lockText: validLock,
          pixiInstalledVersion: '8.21.0',
        }),
        expectedSubstring: 'has version "8.21.0", required exact pin "8.22.0"',
      },
      {
        label: 'lock-spec-in-comment',
        rootDir: writeFakePkgRoot('lock-spec-in-comment', {
          devDeps: { 'pixi.js': '8.22.0', phaser: '3.90.0' },
          lockText: '// "phaser": "3.90.0"\n' + lockWithPhaser('3.89.0', '3.90.0'),
        }),
        expectedSubstring: 'records "phaser" spec as "3.89.0", required exact pin "3.90.0"',
      },
      {
        label: 'lock-resolution-in-comment',
        rootDir: writeFakePkgRoot('lock-resolution-in-comment', {
          devDeps: { 'pixi.js': '8.22.0', phaser: '3.90.0' },
          lockText: '/* "phaser@3.90.0" */\n' + lockWithPhaser('3.90.0', '3.89.0'),
        }),
        expectedSubstring: 'resolves "phaser" to "3.89.0", required "3.90.0"',
      },
      {
        label: 'lock-duplicate-pin',
        rootDir: writeFakePkgRoot('lock-duplicate-pin', {
          devDeps: { 'pixi.js': '8.22.0', phaser: '3.90.0' },
          lockText: validLock.replace('"phaser": "3.90.0"', '"phaser": "3.90.0", "ph\\u0061ser": "3.90.0"'),
        }),
        expectedSubstring: 'has duplicate key "phaser" on line',
      },
      {
        label: 'malformed-dependencies',
        rootDir: writeFakePkgRoot('malformed-dependencies', {
          deps: 42,
          devDeps: { 'pixi.js': '8.22.0', phaser: '3.90.0' },
          lockText: validLock,
        }),
        expectedSubstring: 'dependencies is 42, required a dependency table',
      },
    ];

    for (const c of cases) {
      const res = runSheetReaders(['--sheet', stretchSetDir, '--browser', stubBrowser, '--package-root', c.rootDir]);
      if (res.status !== 1) {
        probes.push(`${c.label}: expected exit 1, got ${String(res.status)}`);
      }
      if (!res.stderr.includes(c.expectedSubstring)) {
        probes.push(`${c.label}: stderr=${JSON.stringify(res.stderr.trim())} missing ${JSON.stringify(c.expectedSubstring)}`);
      }
      if (existsSync(stubRan)) {
        probes.push(`${c.label}: browser stub was started before package pin refusal`);
      }
    }

    const ok = probes.length === 0;
    say(
      'SH23_SHEET_READERS_REFUSES_UNPINNED_OR_MISMATCHED_PHASER_AND_PIXI_VERSIONS_BY_NAME_BEFORE_THE_BROWSER',
      ok,
      probeDetail(
        ok,
        probes,
        `${cases.length}/${cases.length} unpinned/mismatched package states refused by name (exit 1, stub browser never started: ${cases.map((c) => c.label).join(', ')})`,
      ),
      ORIGIN,
    );
  }

  // --- SH24: bad flags (exit 2) and missing/empty --sheet dir (exit 1) ------
  {
    const probes: string[] = [];
    const stubBrowser = join(work, 'sh24-stub-browser');
    const stubRan = join(work, 'sh24-ran');
    writeStubEditor(stubBrowser, stubRan, ['Google Chrome for Testing 151.0.7922.34']);

    const emptyDir = join(work, 'sh24-empty');
    mkdirSync(emptyDir, { recursive: true });
    const missingSheetDir = join(work, 'sh24-missing');

    const usageCases: Array<{ label: string; args: string[]; wantExit: number; wantSub: string }> = [
      {
        label: 'missing-sheet-flag',
        args: ['--browser', stubBrowser],
        wantExit: 2,
        wantSub: 'missing required --sheet <dir>',
      },
      {
        label: 'unknown-flag',
        args: ['--sheet', stretchSetDir, '--bogus', '1', '--browser', stubBrowser],
        wantExit: 2,
        wantSub: 'unknown flag "--bogus"',
      },
      {
        label: 'non-positive-timeout',
        args: ['--sheet', stretchSetDir, '--timeout', '0', '--browser', stubBrowser],
        wantExit: 2,
        wantSub: '--timeout must be a positive finite number',
      },
      {
        label: 'overflowing-timeout',
        args: ['--sheet', stretchSetDir, '--timeout', '2147483.648', '--browser', stubBrowser],
        wantExit: 2,
        wantSub: '--timeout exceeds the maximum of 2147483.647 seconds',
      },
      {
        label: 'missing-sheet-dir',
        args: ['--sheet', missingSheetDir, '--browser', stubBrowser],
        wantExit: 1,
        wantSub: `--sheet directory not found at ${missingSheetDir}`,
      },
      {
        label: 'dir-without-manifest-or-frames-json',
        args: ['--sheet', emptyDir, '--browser', stubBrowser],
        wantExit: 1,
        wantSub: `neither ${SHEET_MANIFEST_FILE} nor frames.json found in ${emptyDir}`,
      },
    ];

    for (const c of usageCases) {
      const res = runSheetReaders(c.args);
      if (res.status !== c.wantExit) {
        probes.push(`${c.label}: expected exit ${c.wantExit}, got ${String(res.status)}`);
      }
      if (!res.stderr.includes(c.wantSub)) {
        probes.push(`${c.label}: stderr=${JSON.stringify(res.stderr.trim())} missing ${JSON.stringify(c.wantSub)}`);
      }
      if (existsSync(stubRan)) {
        probes.push(`${c.label}: browser stub was started before flag/manifest refusal`);
      }
    }

    const ok = probes.length === 0;
    say(
      'SH24_SHEET_READERS_REFUSES_BAD_FLAGS_WITH_EXIT_2_AND_MISSING_SHEET_MANIFEST_WITH_EXIT_1_BEFORE_THE_BROWSER',
      ok,
      probeDetail(
        ok,
        probes,
        `${usageCases.length}/${usageCases.length} bad-flag / missing-manifest inputs refused before browser launch (${usageCases.map((c) => `${c.label}: exit ${c.wantExit}`).join(', ')})`,
      ),
      ORIGIN,
    );
  }

  // --- SH25: positive control — valid sheet & pins reach the browser --------
  {
    const probes: string[] = [];
    const stubBrowser = join(work, 'sh25-stub-browser');
    const stubRan = join(work, 'sh25-ran');
    writeStubEditor(stubBrowser, stubRan, ['stub-chromium: simulated launch refusal'], ['exit 1']);

    const res = runSheetReaders(['--sheet', stretchSetDir, '--browser', stubBrowser]);
    if (!existsSync(stubRan)) {
      probes.push('valid sheet and pinned packages did not reach the browser executable');
    }
    if (res.status !== 1) {
      probes.push(`expected exit 1 from failing stub browser --version, got ${String(res.status)}`);
    }
    if (!res.stderr.includes('stub-chromium: simulated launch refusal')) {
      probes.push(`stderr=${JSON.stringify(res.stderr.trim())} did not quote failing stub browser output`);
    }

    const ok = probes.length === 0;
    say(
      'SH25_VALID_SHEET_AND_PINNED_READERS_PASS_HOST_GATES_AND_QUOTE_FAILING_BROWSER_PROBE',
      ok,
      probeDetail(
        ok,
        probes,
        `stub browser started=${existsSync(stubRan)}, exit=${String(res.status)}, stderr=${JSON.stringify(res.stderr.trim().split('\n')[0] ?? '')}`,
      ),
      ORIGIN,
    );
  }

  const sidecarRoot = join(work, 'sheet-reader-inputs');
  const copiedSet = join(sidecarRoot, 'bounce');
  const manifestPath = join(copiedSet, SHEET_MANIFEST_FILE);
  const manifestText = readFileSync(join(stretchSetDir, SHEET_MANIFEST_FILE), 'utf8');
  const manifest = JSON.parse(manifestText) as SheetManifest;
  mkdirSync(copiedSet, { recursive: true });
  writeFileSync(manifestPath, manifestText);
  for (const { image, table } of manifest.pages) {
    copyFileSync(join(stretchSetDir, image), join(copiedSet, image));
    copyFileSync(join(stretchSetDir, table), join(copiedSet, table));
  }
  const missingBrowser = join(sidecarRoot, 'missing-chromium');
  const checkRefusals = (
    id: string, sheetDir: string,
    cases: readonly { label: string; plant: () => void; expected: string }[],
  ): void => {
    const probes: string[] = [];
    for (const { label, plant, expected } of cases) {
      plant();
      const res = runSheetReaders(['--sheet', sheetDir, '--browser', missingBrowser]);
      if (res.status !== 1 || res.stdout !== '' || !res.stderr.startsWith('sheet_readers error: ') ||
          !res.stderr.includes(expected)) {
        probes.push(`${label}: expected exit 1 and ${JSON.stringify(expected)}, got exit ${res.status}, stdout=${JSON.stringify(res.stdout)} stderr=${JSON.stringify(res.stderr)}`);
      }
    }
    const ok = probes.length === 0;
    say(id, ok, probeDetail(ok, probes, `${cases.length}/${cases.length} host cases named the expected refusal`), ORIGIN);
  };

  // The valid first set must not hide a broken or repeated second set.
  const sidecarPath = join(sidecarRoot, 'frames.json');
  const declaredSheet = { manifest: SHEET_MANIFEST_FILE };
  const writeSets = (sets: Array<{ dir?: string; animation?: string; sheet?: typeof declaredSheet }>): void => {
    writeFileSync(sidecarPath, JSON.stringify({ sets }));
  };
  checkRefusals('SH35_SHEET_READERS_CHECK_EACH_DECLARED_ROOT_SET_ONCE', sidecarRoot, [
    {
      label: 'missing-declared-manifest',
      plant: () => writeSets([{ dir: 'bounce', sheet: declaredSheet }, { dir: 'lost', sheet: declaredSheet }]),
      expected: `${sidecarPath} sets[1] declares a sheet but its manifest is missing at ${join(sidecarRoot, 'lost', SHEET_MANIFEST_FILE)}`,
    },
    {
      label: 'duplicate-directory',
      plant: () => writeSets([{ dir: 'bounce', sheet: declaredSheet }, { dir: './bounce', sheet: declaredSheet }]),
      expected: `${sidecarPath} sets[1] references duplicate sheet directory ${copiedSet} (also listed by sets[0])`,
    },
    {
      label: 'legacy-set-and-undeclared-nonsheet',
      plant: () => writeSets([{ animation: 'bounce' }, { dir: 'not-a-sheet' }]),
      expected: `Playwright Chromium browser not found at ${missingBrowser}`,
    },
  ]);

  const first = manifest.frames[0];
  const page = manifest.pages[first.page];
  const tablePath = join(copiedSet, page.table);
  const tableText = readFileSync(tablePath, 'utf8');
  const table = JSON.parse(tableText) as Record<string, unknown>;
  const writeInputs = (nextManifest = manifestText, nextTable = tableText): void => {
    writeFileSync(manifestPath, nextManifest);
    writeFileSync(tablePath, nextTable);
  };
  const writeFirstKey = (key: string): void => {
    writeInputs(JSON.stringify({
      ...manifest, frames: [{ ...first, key }, ...manifest.frames.slice(1)],
    }));
  };
  checkRefusals('SH36_SHEET_READERS_NAME_MALFORMED_OR_SHADOWED_HOST_RECORDS', copiedSet, [
    {
      label: 'inherited-constructor',
      plant: () => writeFirstKey('constructor'),
      expected: `${manifestPath} frame "constructor" is missing from ${page.table}`,
    },
    {
      label: 'inherited-proto',
      plant: () => writeFirstKey('__proto__'),
      expected: `${manifestPath} frame "__proto__" is missing from ${page.table}`,
    },
    {
      label: 'coerced-namespace',
      plant: () => writeInputs(JSON.stringify({ ...manifest, namespace: [manifest.namespace] })),
      expected: `${manifestPath} namespace is ${JSON.stringify([manifest.namespace])}, required a nonempty string`,
    },
    {
      label: 'missing-frames-table',
      plant: () => writeInputs(manifestText, JSON.stringify({ ...table, frames: undefined })),
      expected: `${tablePath} frames is undefined, required a frame key table`,
    },
    {
      label: 'null-page-descriptor',
      plant: () => writeInputs(manifestText, 'null'),
      expected: `${tablePath} contains null, required a JSON object`,
    },
    {
      label: 'duplicate-escaped-frame',
      plant: () => {
        const key = JSON.stringify(first.key);
        const escaped = key.replace('/', '\\u002f');
        const serialized = JSON.stringify(table);
        writeInputs(manifestText, serialized.replace(`${key}:`, `${key}:null,${escaped}:`));
      },
      expected: `${tablePath} has duplicate key ${JSON.stringify(first.key)} on line`,
    },
    {
      label: 'manifest-canvas-differs-from-frame',
      plant: () => writeInputs(JSON.stringify({
        ...manifest, sourceSize: { ...manifest.sourceSize, w: manifest.sourceSize.w + 1 },
      })),
      expected: `${tablePath} frame ${JSON.stringify(first.key)} sourceSize is ${first.sourceSize.w}x${first.sourceSize.h}, required ${manifest.sourceSize.w + 1}x${manifest.sourceSize.h} from ${manifestPath}`,
    },
    {
      label: 'nonfinite-manifest-canvas',
      plant: () => {
        const planted = JSON.stringify({ ...manifest, sourceSize: { w: 'overflow', h: manifest.sourceSize.h } });
        writeInputs(planted.replace('"overflow"', '1e309'));
      },
      expected: `${manifestPath} sourceSize is Infinityx${manifest.sourceSize.h}, required positive integer dimensions`,
    },
  ]);
}
