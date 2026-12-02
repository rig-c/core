import { resolve } from 'node:path';
import { compile } from '../../src/compile.ts';
import { modelDocument } from '../../src/model.ts';
import type { Options } from '../support/legacy-fixtures.ts';
import { gateTextsOf } from '../support/model-probes.ts';
import { validate } from '../support/supplier-journal.ts';

/** Same shape `cli.ts` reads; declared here so this file never imports the CLI. */
interface CutEntry {
  rig: string;
  motion: string;
  out: string;
  manifest?: string;
  images?: string;
}
type CutTable = Record<string, CutEntry>;

function optsForCut(dir: string, entry: CutEntry): Options {
  const opts: Options = {
    rigPath: resolve(dir, entry.rig),
    motionPath: resolve(dir, entry.motion),
    outDir: resolve(dir, entry.out),
  };
  if (entry.manifest !== undefined) opts.manifestPath = resolve(dir, entry.manifest);
  if (entry.images !== undefined) opts.imagesDir = resolve(dir, entry.images);
  return opts;
}

function runCutsSuite(CUTS: { file: string; dir: string; table: CutTable } | null): { failures: number; cuts: number } {
  console.log('\n── extra suite: registered cuts ──');
  if (CUTS === null) {
    console.log('  INFO  no cuts file given, so the extra suite was skipped. The public suite above does not need one.');
    console.log('        Point a run at a project\'s registry with --cuts <cuts.json> (or RIGC_CUTS=<path>).');
    return { failures: 0, cuts: 0 };
  }
  const names = Object.keys(CUTS.table);
  if (names.length === 0) {
    console.log(`  FAIL  ${CUTS.file} registers no cuts at all`);
    return { failures: 1, cuts: 0 };
  }
  let bad = 0;
  console.log(`  from ${CUTS.file}`);
  for (const name of names) {
    const entry = CUTS.table[name];
    for (const key of ['rig', 'motion', 'out'] as const) {
      if (typeof entry?.[key] !== 'string') {
        bad++;
        console.log(`  FAIL  ${name}: the cuts table gives it no "${key}" path`);
      }
    }
    if (typeof entry?.rig !== 'string' || typeof entry?.motion !== 'string' || typeof entry?.out !== 'string') continue;
    const opts = optsForCut(CUTS.dir, entry);
    try {
      const result = compile(opts);
      const report = validate({
        skeletonText: result.skeletonText,
        atlasText: result.atlasText,
        atlasDir: opts.outDir,
        declaredDurations: result.declaredDurations,
        rig: result.rig,
        // Compiling twice is what makes A18 mean anything here: on real art the
        // determinism claim is worth more than on a fixture, because the manifest
        // carries floats nobody chose.
        modelText: modelDocument(result.model, result.skeletonText, result.atlasText),
        reEmit: gateTextsOf(compile(opts)),
        // `rig-play`, pinned: a registered cut is a rig this project ships, and
        // "can this project ship it" is the whole question the extra suite asks.
        // It is the reading this suite has always had, and it is now stated
        // rather than inherited (#221).
        profile: 'rig-play',
      });
      if (report.failures.length === 0) {
        const skips = report.skipped.length ? `, ${report.skipped.length} skipped` : '';
        console.log(`  PASS  CUT_IS_GREEN[${name}]  (${result.rig.archetype}: ${report.passed.length} assertions ran${skips})`);
      } else {
        bad++;
        console.log(`  FAIL  CUT_IS_GREEN[${name}]`);
        for (const f of report.failures) console.log(`          ${f.assertion}: ${f.detail}`);
      }
    } catch (err) {
      bad++;
      console.log(`  FAIL  CUT_IS_GREEN[${name}]: ${(err as Error).message}`);
    }
  }
  return { failures: bad, cuts: names.length };
}

export { runCutsSuite };
export type { CutTable };
