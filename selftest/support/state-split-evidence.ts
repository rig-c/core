import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { constants, copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Fixture } from '../../fixtures/public.ts';
import { compile } from '../../src/compile.ts';
import { modelDocument } from '../../src/model.ts';
import type { ValidateInput } from '../../src/validate.ts';
import { configureHarnessTemp } from './harness-temp.ts';
import { ARTICULATED, CONTAINED, initializeLegacyFixtures, optsForFixture, OVERLAY } from './legacy-fixtures.ts';
import { ROOT } from './root.ts';

type Supplier = typeof import('./supplier-journal.ts');
type Seeded = typeof import('./seeded-draws.ts');
type Omissions = typeof import('./omission-builds.ts');

interface OwnerPair<T> {
  reader: T;
  samePathWriter: T;
  splitWriter: T;
}

type LegacyFixtures = readonly [Fixture, Fixture, Fixture];

const SPLIT = {
  supplier: 'SELFTEST_STATE_SPLIT: supplier-journal reader missed the attributed validation',
  seeded: 'SELFTEST_STATE_SPLIT: seeded-draws reader missed the recorded generator',
  omissions: 'SELFTEST_STATE_SPLIT: omission-builds reader returned a different cache',
} as const;

interface StateSplitReceipt {
  spec: 'selftest-state-split/1';
  supplierCalls: number;
  seededDraws: number;
  builds: number;
  planted: string[];
}

async function loadOwnerPair<T>(support: string, name: string): Promise<OwnerPair<T>> {
  const canonical = join(support, name);
  const shadowName = 'state-split-shadow-' + name;
  const shadow = join(support, shadowName);
  copyFileSync(canonical, shadow, constants.COPYFILE_EXCL);
  assert.notEqual(realpathSync(canonical), realpathSync(shadow), name + ' shadow realpath');
  assert.ok(readFileSync(canonical).equals(readFileSync(shadow)), name + ' shadow bytes');

  async function load(role: string, target: string): Promise<T> {
    // Separate importing files exercise the loader's module identity on both edges.
    const file = join(support, 'state-split-' + role + '-' + name);
    writeFileSync(file, 'export * as owner from ' + JSON.stringify('./' + target) + ';\n', { flag: 'wx' });
    const wrapper: { owner: T } = await import(pathToFileURL(file).href);
    return wrapper.owner;
  }

  const reader = await load('reader', name);
  const samePathWriter = await load('writer', name);
  const splitWriter = await load('split-writer', shadowName);
  assert.strictEqual(reader, samePathWriter, name + ' positive module resolution');
  assert.notStrictEqual(reader, splitWriter, name + ' planted module resolution');
  return { reader, samePathWriter, splitWriter };
}

function supplierInput(fixture: Fixture): ValidateInput {
  const atlasDir = mkdtempSync(join(fixture.dir, 'rigc-state-split-pair-'));
  const built = compile({ ...optsForFixture(fixture), outDir: atlasDir });
  return {
    skeletonText: built.skeletonText,
    atlasText: built.atlasText,
    atlasDir,
    rig: built.rig,
    modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
    profile: 'rig-play',
    // Omit declaredDurations so the genuine comparison journals a case-attributed row.
  };
}

function proveSupplier(reader: Supplier, writer: Supplier, input: ValidateInput): number {
  const beforeRead = reader.SUPPLIERS.journalMark();
  const beforeWrite = writer.SUPPLIERS.journalMark();
  const report = writer.validate(input);
  assert.deepEqual(report.failures, [], 'supplier fixture validation');
  assert.ok(report.passed.length > 0, 'supplier fixture exercised no assertions');
  const pending = writer.SUPPLIERS.journalSince(beforeWrite);
  assert.equal(pending.withheld.length, 1, 'supplier producer journal row count');
  assert.equal(pending.withheld[0].case, writer.UNNAMED_CASE, 'supplier producer before caseLine');

  const marker = 'state split evidence supplier probe';
  writer.SUPPLIERS.caseLine(marker);
  const written = writer.SUPPLIERS.journalSince(beforeWrite);
  assert.equal(written.counts.calls, 1, 'supplier producer call count');
  assert.equal(written.counts.compared, 1, 'supplier producer comparison count');
  assert.ok(written.counts.lines > 0, 'supplier producer compared no lines');
  assert.deepEqual(written.faults, [], 'supplier producer journal faults');
  assert.equal(written.withheld[0].case, marker, 'supplier producer caseLine attribution');
  assert.deepEqual(written.withheld[0].withheld, ['declaredDurations']);

  const visible = reader.SUPPLIERS.journalSince(beforeRead);
  if (visible.counts.calls === 0 && visible.withheld.length === 0) throw new Error(SPLIT.supplier);
  assert.deepEqual(visible, written, 'supplier reader journal delta');
  return written.counts.calls;
}

function proveSeeded(reader: Seeded, writer: Seeded, reference?: readonly number[]): number[] {
  const beforeRead = reader.SEEDED_DRAWS.length;
  const beforeWrite = writer.SEEDED_DRAWS.length;
  const seed = 1;
  const draw = writer.seededRandom(seed);
  const values = [draw(), draw(), draw()];
  assert.ok(values.every(value => value > 0 && value < 1) && new Set(values).size === 3, 'seeded producer values');
  if (reference !== undefined) assert.deepEqual(values, reference, 'seeded plant changed values');

  const written = writer.SEEDED_DRAWS.slice(beforeWrite);
  assert.deepEqual(written, [{ seed, draws: 3 }], 'seeded producer ledger');
  const visible = reader.SEEDED_DRAWS.slice(beforeRead);
  if (visible.length === 0) throw new Error(SPLIT.seeded);
  assert.deepEqual(visible, written, 'seeded reader ledger');
  assert.strictEqual(visible[0], written[0], 'seeded reader record identity');
  return values;
}

function proveOmissions(reader: Omissions, writer: Omissions, fixtures: LegacyFixtures): number {
  const written = writer.omissionBuilds();
  assert.ok(written.length > fixtures.length, 'omission producer built no gallery');
  const labels = written.map(row => row.label);
  assert.deepEqual(labels.slice(0, fixtures.length), fixtures.map(fixture => basename(fixture.dir)));
  assert.ok(written.every(row => row.skeletonText.length > 0 && row.atlasText.length > 0), 'omission producer empty build');
  const repeat = writer.omissionBuilds();
  assert.strictEqual(repeat, written, 'omission producer own cache');
  assert.ok(repeat.every((row, index) => row === written[index]), 'omission producer record identities');

  const visible = reader.omissionBuilds();
  assert.deepEqual(visible.map(row => row.label), labels, 'omission reader roster');
  if (visible !== written) {
    assert.ok(visible.every((row, index) => row !== written[index]), 'omission plant partially shared the cache');
    throw new Error(SPLIT.omissions);
  }
  assert.ok(visible.every((row, index) => row === written[index]), 'omission reader record identities');
  return written.length;
}

function expectSplit(expected: string, probe: () => unknown): string {
  assert.throws(probe, { name: 'Error', message: expected });
  return expected;
}

async function stateSplitEvidenceChild(): Promise<void> {
  // The caller is the disposable child. Both paths below are in its private copy.
  const runtime = realpathSync(tmpdir());
  assert.equal(basename(ROOT), 'checkout');
  assert.ok(basename(dirname(ROOT)).startsWith('rigc-state-split-'), 'state split child requires a disposable checkout');
  assert.equal(runtime, join(dirname(realpathSync(ROOT)), 'runtime'));
  const support = join(ROOT, 'selftest', 'support');
  configureHarnessTemp(false, runtime);
  initializeLegacyFixtures();
  const fixtures = [OVERLAY, ARTICULATED, CONTAINED] as const;
  const supplier = await loadOwnerPair<Supplier>(support, 'supplier-journal.ts');
  const seeded = await loadOwnerPair<Seeded>(support, 'seeded-draws.ts');
  const omissions = await loadOwnerPair<Omissions>(support, 'omission-builds.ts');
  supplier.reader.initializeSupplierJournal();
  supplier.splitWriter.initializeSupplierJournal();
  seeded.reader.initializeSeededDraws();
  seeded.splitWriter.initializeSeededDraws();

  const bound = supplierInput(fixtures[0]);
  const supplierCalls = proveSupplier(supplier.reader, supplier.samePathWriter, bound);
  const values = proveSeeded(seeded.reader, seeded.samePathWriter);
  const builds = proveOmissions(omissions.reader, omissions.samePathWriter, fixtures);

  const report: StateSplitReceipt = {
    spec: 'selftest-state-split/1',
    supplierCalls,
    seededDraws: values.length,
    builds,
    planted: [
      expectSplit(SPLIT.supplier, () => proveSupplier(supplier.reader, supplier.splitWriter, bound)),
      expectSplit(SPLIT.seeded, () => proveSeeded(seeded.reader, seeded.splitWriter, values)),
      expectSplit(SPLIT.omissions, () => proveOmissions(omissions.reader, omissions.splitWriter, fixtures)),
    ],
  };
  console.log(JSON.stringify(report));
}

export function checkSelftestStateSplit(temp: string): StateSplitReceipt {
  const dir = mkdtempSync(join(temp, 'rigc-state-split-'));
  try {
    const checkout = join(dir, 'checkout');
    const runtime = join(dir, 'runtime');
    mkdirSync(checkout);
    mkdirSync(runtime);
    cpSync(join(ROOT, 'selftest'), join(checkout, 'selftest'), { recursive: true });
    for (const entry of ['fixtures', 'gallery', 'node_modules', 'src', 'tools']) {
      symlinkSync(join(ROOT, entry), join(checkout, entry), 'dir');
    }
    const child = join(checkout, 'selftest', 'support', 'state-split-evidence.ts');
    const run = spawnSync(process.execPath, ['--no-install', child], {
      cwd: checkout,
      env: { ...process.env, TMPDIR: realpathSync(runtime) },
      encoding: 'utf8',
      timeout: 120_000,
    });
    if (run.error || run.status !== 0 || run.stderr.trim() !== '') {
      throw new Error('state split evidence child failed: ' + (run.error?.message || run.stderr.trim() || String(run.status)));
    }
    const result = JSON.parse(run.stdout) as StateSplitReceipt;
    assert.equal(result.spec, 'selftest-state-split/1');
    assert.equal(result.supplierCalls, 1);
    assert.equal(result.seededDraws, 3);
    assert.ok(Number.isSafeInteger(result.builds) && result.builds > 3);
    assert.deepEqual(result.planted, Object.values(SPLIT));
    return result;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  void stateSplitEvidenceChild().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
