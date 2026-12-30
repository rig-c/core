import { readFileSync, mkdirSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { join, basename } from 'node:path';
import { corpusExports } from '../support/corpus-exports.ts';
import { INGEST_CORPUS_ROOT } from '../support/corpus-root.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { packageVersion } from '../support/package-version.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { validate, threadedModel } from '../support/supplier-journal.ts';
import { compile } from '../../src/compile.ts';
import { ingest } from '../../src/ingest.ts';
import type { CompileResult } from '../../src/types.ts';
import {
  ORACLE_DEFAULT_TOL,
  type OracleDump,
  loadOracleData,
  compareDumps,
  type OracleSample,
  type OraclePhase,
  type OracleOptions,
  ORACLE_DEFAULT_SAMPLES,
  parseDt,
  ORACLE_DEFAULT_DT,
  dumpSkeleton,
} from '../../tools/pose_oracle.ts';
import { buildDumps, checkDumps } from './pose-oracle/dumps.ts';
import { checkDifferences } from './pose-oracle/differences.ts';
import { checkSubtrees } from './pose-oracle/subtrees.ts';
import { checkBlend } from './pose-oracle/blend.ts';

function runPoseOracleSuite(): number {
  console.log('\n── pose-oracle: the exam\'s pose oracle in the tree, dumped, compared and graded (issue #909) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const tol = { xy: ORACLE_DEFAULT_TOL, m: ORACLE_DEFAULT_TOL };
  const dumps = buildDumps();
  const { work } = dumps;
  checkDumps(say, dumps);
  checkDifferences(say, dumps, tol);
  checkSubtrees(say, dumps, tol);

  // --- POR08/POR09: the public examples' rebuilds against their exports --
  //
  // ⚠️ Fetched art, so an absent `examples/` is a HOLE here and never a pass.
  // The reading held is the one measured when this landed: IDENTICAL on every
  // export, in three phases and stepped. A rigc change that moves it is the
  // gate issue #380 is built on turning red, which is the point.
  const corpus = corpusExports();
  if (corpus.length === 0) {
    console.log(`  SKIP  POR08–POR09 did not run: no editor export under ${INGEST_CORPUS_ROOT}.`);
    console.log('          run `bun run fetch-examples` and re-run this suite.');
    console.log(
      '          ⚠️ This is a HOLE in this run, not a pass — no rigc rebuild was posed against the export it was read ' +
        'from, so the reproduction the oracle was promoted for did not happen here.',
    );
  } else {
    const PHASES: OraclePhase[] = ['grid', 'off', 'irr'];
    const reach = { events: 0, clips: 0, meshes: 0, stepped: 0, skins: 0, exports: 0 };
    // A rebuild's atlas names each page by its path from the build directory (`rewritePageNames` in src/atlas.ts) — where the file sits, not
    // which drawing it is — so the page UVs' page cell (issue #967) is compared by its file name here; every UV still at the tolerance below.
    const pageFile = (rows: OracleSample['uvs']): OracleSample['uvs'] => rows.map((x) => [x[0], x[1], basename(x[2]), x[3]]);
    const pagesByFile = (d: OracleDump): OracleDump => ({ ...d, setup: { ...d.setup, uvs: pageFile(d.setup.uvs) }, animations: d.animations.map((a) => ({ ...a, samples: a.samples.map((x) => ({ ...x, uvs: pageFile(x.uvs) })) })) });
    for (const entry of corpus) {
      const sourceText = readFileSync(entry.path, 'utf8');
      const decompiled = ingest(JSON.parse(sourceText) as Record<string, unknown>, {
        name: entry.name,
        art: 'none',
        source: basename(entry.path),
        version: packageVersion(),
      });
      const root = mkdtempSync(join(harnessTemp(), `rigc-oracle-${entry.name}-`));
      writeFileSync(join(root, 'rig.json'), `${JSON.stringify(decompiled.rig, null, 2)}\n`);
      writeFileSync(join(root, 'motion.json'), `${JSON.stringify(decompiled.motion, null, 2)}\n`);
      // The pack is found by resolving, as IG16 finds it: the first one the
      // rebuild compiles and gates green against.
      let rebuilt: CompileResult | null = null;
      let pack = '';
      for (const [index, candidate] of entry.packs.entries()) {
        const outDir = join(root, `B${index}`);
        mkdirSync(outDir, { recursive: true });
        try {
          const b = compile({ rigPath: join(root, 'rig.json'), motionPath: join(root, 'motion.json'), outDir, atlasInPath: candidate });
          const verdict = validate({
            skeletonText: b.skeletonText,
            atlasText: b.atlasText,
            atlasDir: outDir,
            declaredDurations: b.declaredDurations,
            modelText: threadedModel(b, b.atlasText),
            rig: b.rig,
            profile: 'spine',
          });
          if (verdict.failures.length > 0) continue;
          rebuilt = b;
          pack = candidate;
          break;
        } catch {
          // Another pack may cover it; the case line names the none that did.
        }
      }
      rmSync(root, { recursive: true, force: true });
      const readings: string[] = [];
      let held = rebuilt !== null;
      let boneSamples = 0;
      let vertices = 0;
      if (rebuilt !== null) {
        const ours = loadOracleData(rebuilt.skeletonText, rebuilt.atlasText, `the rebuild of ${entry.label}`);
        const theirs = loadOracleData(sourceText, readFileSync(pack, 'utf8'), entry.label);
        const graded: Array<[string, OracleOptions]> = [
          ...PHASES.map((phase): [string, OracleOptions] => [phase, { phase, samples: ORACLE_DEFAULT_SAMPLES, skin: 'all', physics: 'none', dt: null }]),
          ['grid stepped', { phase: 'grid', samples: ORACLE_DEFAULT_SAMPLES, skin: 'all', physics: 'step', dt: parseDt(ORACLE_DEFAULT_DT) }],
        ];
        for (const [label, options] of graded) {
          const a = dumpSkeleton(ours, options);
          const b = dumpSkeleton(theirs, options);
          const c = compareDumps(pagesByFile(a), pagesByFile(b), tol);
          boneSamples += c.boneSamples;
          vertices += c.rows.reduce((s, r) => s + r.vertices, 0);
          if (!c.identical || c.boneSamples === 0) held = false;
          readings.push(`${label} ${c.identical ? 'IDENTICAL' : `DIFF (${c.first})`}`);
          if (label === 'grid') {
            const samples = b.animations.flatMap((x) => x.samples);
            reach.events += samples.reduce((s, x) => s + x.events.length, 0);
            reach.clips += samples.reduce((s, x) => s + x.clips.length, 0);
            reach.meshes += samples.reduce((s, x) => s + x.attachments.filter((x2) => x2[2] === 'mesh').length, 0);
            reach.skins = Math.max(reach.skins, b.skins.length);
          }
          if (options.physics === 'step' && b.physics.length > 0) {
            const unstepped = dumpSkeleton(theirs, { ...options, physics: 'none', dt: null });
            if (!compareDumps({ ...unstepped, options: b.options }, b, tol).identical) reach.stepped++;
          }
        }
        reach.exports++;
      }
      say(
        `POR08_A_PUBLIC_EXAMPLES_RIGC_REBUILD_POSES_AS_ITS_EXPORT_AT_THE_READING_MEASURED[${entry.label}]`,
        held,
        rebuilt === null
          ? `NO REBUILD — none of the ${entry.packs.length} pack(s) beside the export compiled and gated green`
          : `ingest → build through ${basename(pack)}, posed beside the export: ${readings.join(', ')}; ` +
              `${boneSamples} bone-sample(s) and ${vertices} vertex-sample(s) compared`,
        'the brief\'s row (c) and §6 step 0b\'s gate: the exam read IDENTICAL on its production rigs, and this is the ' +
          'same instrument on the public ones. The reading is held as measured — IDENTICAL on every export, in the ' +
          'grid, off and irr phases and stepped — rather than assumed, so a rigc change that moves one names the ' +
          'export, the phase and the first difference',
      );
    }
    const probes: string[] = [];
    if (reach.exports !== corpus.length) probes.push(`${corpus.length - reach.exports} export(s) were not rebuilt, so their fields went ungraded`);
    for (const [field, n] of [['fired event', reach.events], ['clip polygon', reach.clips], ['mesh vertex row', reach.meshes], ['stepped physics export', reach.stepped]] as const) {
      if (n === 0) probes.push(`no export compared a ${field}`);
    }
    const held = probes.length === 0;
    say(
      'POR09_THE_CORPUS_GRADES_EVERY_FIELD_THE_DUMP_ADDED_OR_NAMES_THE_HOLE',
      held,
      probeDetail(
        held,
        probes,
        `over ${reach.exports} export(s): ${reach.events} fired event(s), ${reach.clips} clip polygon(s), ` +
          `${reach.meshes} mesh vertex row(s) compared at grid, and ${reach.stepped} export(s) whose stepped pose ` +
          'differs from its unstepped one — stepping was graded where it does something',
      ),
      '§4\'s rule for a population: a construct no row uses is a HOLE, not a pass. What the exports cannot grade — ' +
        'posing under one of several skins, when none of them declares a second — is printed below this line ' +
        'rather than folded into the green',
    );
    if (reach.skins < 2) {
      console.log(
        `          ⚠️ HOLE: no export under ${INGEST_CORPUS_ROOT} declares more than ${reach.skins} skin, so posing ` +
          'under one skin (--skin <name>) is graded by no public row — only the probe above carries two.',
      );
    }
  }

  checkBlend(say, work, tol);
  rmSync(work, { recursive: true, force: true });
  return bad;
}

export { runPoseOracleSuite };
