import { type AllocateUnitSpec } from '../unit-probe.ts';
import { anchorRowOf, type AnchorRow, type AnchorUnitSpec } from '../../suites/packer.ts';
import { type MeshCompareUnitSpec } from '../../suites/mesh-compare.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { type CoreUnitInput, type CoreUnitName } from '../../support/core-unit.ts';
import { ROOT } from '../../support/root.ts';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inParallel } from '../parallel.ts';

/** The work a unit process can be handed (issues #1128, #1133): its kind and its input, both values. */
export type SelftestUnitSpec =
  | AnchorUnitSpec
  | AllocateUnitSpec
  | { kind: 'core'; input: CoreUnitInput }
  | { kind: 'core-worker'; dir: string; shared: CoreUnitInput; units: CoreUnitName[] }
  | MeshCompareUnitSpec;

/** A unit's work, run in whichever process holds it — the one function both paths call. */
export function selftestUnitWork(spec: AnchorUnitSpec): AnchorRow {
  if (spec.kind === 'anchor-row') return anchorRowOf(spec.set, spec.pageEdges);
  throw new Error(`selftest --unit: unknown unit kind ${JSON.stringify((spec as { kind?: unknown }).kind)}`);
}

/**
 * Run in-process JS units through `inParallel` (issue #1128): each spec is
 * written as JSON, a `bun selftest.ts --unit <spec> <out>` process runs
 * `selftestUnitWork` over it and writes its value as JSON, and the values come
 * back in the specs' order. `--jobs 1` runs every unit in this process instead
 * — the run as it was before the flag.
 *
 * ⚠️ A process rather than a `Worker`: a worker would load this file to reach
 * the runner's unit dispatch, and loading it runs `main`; a process is told by
 * `--unit` to run one unit instead. What crosses is JSON both ways, so the
 * input has to be values: no `-0`, `NaN` or `Infinity` (JSON spells them `0`,
 * `null`, `null`) — `PK105` holds a unit's answer equal to this process's on
 * the same rows, which is where such a value would show.
 */
export function inUnits(specs: readonly AnchorUnitSpec[], jobs: number): AnchorRow[] {
  if (jobs === 1) return specs.map((spec) => selftestUnitWork(spec));
  return unitValues(specs, jobs) as AnchorRow[];
}

/** What the suite line calls a `--unit` process when it is the heaviest (issue #1143): the work it was handed, never the spec file's temp path. */
function unitSpecLabel(spec: SelftestUnitSpec, k: number, of: number): string {
  if (spec.kind === 'anchor-row') return `anchor row ${spec.set.name}/${spec.pageEdges}`;
  if (spec.kind === 'core') return `core unit ${spec.input.unit}`;
  if (spec.kind === 'core-worker') return `core worker ${k + 1} of ${of}`;
  if (spec.kind === 'mesh-compare') return `mesh-compare unit ${spec.unit}`;
  return spec.label;
}

/**
 * The process half of `inUnits` (issues #1128, #1133): each spec run by a
 * `bun selftest.ts --unit` process through `inParallel`, up to `jobs` at once
 * — one after another at `jobs` 1 — and the values they wrote, in the specs'
 * order, as JSON read them.
 */
export function unitValues(specs: readonly SelftestUnitSpec[], jobs: number): unknown[] {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-selftest-unit-specs-'));
  try {
    const files = specs.map((spec, k) => {
      const input = join(dir, `unit-${k}.json`);
      writeFileSync(input, JSON.stringify(spec));
      return { input, output: join(dir, `unit-${k}.out.json`) };
    });
    const runs = inParallel(
      files.map((f, k) => ({ argv: [process.execPath, 'selftest.ts', '--unit', f.input, f.output], cwd: ROOT, label: unitSpecLabel(specs[k], k, specs.length) })),
      jobs,
    );
    return runs.map((run, k) => {
      if (run.status !== 0 || !existsSync(files[k].output)) {
        throw new Error(`selftest --unit: unit ${k} (${specs[k].kind}) exited ${String(run.status)} and wrote ${existsSync(files[k].output) ? 'its value' : 'nothing'}: ${run.stderr.trim().slice(0, 400)}`);
      }
      return JSON.parse(readFileSync(files[k].output, 'utf8')) as unknown;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Every leaf where `x` and `y` differ by `Object.is`, by path — PK105's
 * comparison, at module level so a batch can hold its input to the trip: a
 * value JSON flattens (`-0`, `NaN`, `±Infinity`, `undefined` in an array)
 * would reach the unit as another value and the unit would print a verdict
 * about another input.
 */
export function sameLeaves(x: unknown, y: unknown, at: string, out: string[] = []): string[] {
  if (typeof x === 'object' && x !== null && typeof y === 'object' && y !== null) {
    const keys = [...new Set([...Object.keys(x), ...Object.keys(y)])].sort();
    for (const key of keys) sameLeaves((x as Record<string, unknown>)[key], (y as Record<string, unknown>)[key], `${at}.${key}`, out);
  } else if (!Object.is(x, y)) {
    const spell = (v: unknown): string => (Object.is(v, -0) ? '-0' : String(v));
    out.push(`${at}: ${spell(x)} against ${spell(y)}`);
  }
  return out;
}
