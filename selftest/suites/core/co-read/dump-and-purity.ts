import { FORGED_SPINE_SHA256 } from '../../../support/model-document-forgery.ts';
import { runOracle } from '../../../support/run-oracle.ts';
import { probeDetail } from '../../../support/report.ts';
import { coreTreeProblems, srcPopulation } from '../../../support/core-source-scan.ts';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { UNSTATED_REFERENCE_SCALE } from '../../../../src/emit_spine.ts';
import { MODEL_DOCUMENT_FILE } from '../../../../src/model.ts';
import {
  asOracleDump,
  compareDumps,
  dumpSkeleton,
  loadOracleData,
  ORACLE_DEFAULT_SAMPLES,
  ORACLE_DEFAULT_TOL,
  type OracleDump,
  asOracleDocument,
  blockOf,
  coreDump,
  ORACLE_BLOCKS,
  OracleInputError,
  type OracleDocument,
} from '../../../../tools/pose_oracle.ts';
import { activeBones, CORE_DUMPER, NOT_ADMITTED, readModel } from '../../../../src/core/index.ts';
import { censusOf, gateBuild } from '../../../../tools/core_gate.ts';
import { type GalleryContext } from '../context.ts';

export function runCoReadDumpAndPurity({ parent, buildProblems, free, say, NOTHING_HELD, work, held, root }: GalleryContext): void {
  // --- CO02: the core dump poses the setup bones and names every block it leaves out --
  if (parent) {
    const probes: string[] = [...buildProblems];
    let detail = '';
    if (free !== null) {
      const modelPath = join(free.out, MODEL_DOCUMENT_FILE);
      const outs = ['a', 'b'].map((x) => join(work, `core-${x}.json`));
      for (const out of outs) {
        // With the build's atlas (issue #967): the page UVs read the layout the model does not carry.
        const run = runOracle(['dump', '--core', modelPath, '--atlas', join(free.out, 'skeleton.atlas'), '--out', out]);
        if (run.status !== 0) probes.push(`dump --core exited ${run.status}: ${run.stderr.trim().slice(0, 200)}`);
      }
      const same = outs.every((o) => existsSync(o)) && readFileSync(outs[0]).equals(readFileSync(outs[1]));
      if (!same) probes.push('two core dumps of one document differ in their bytes, or one was not written');
      let doc: OracleDocument | null = null;
      try {
        doc = existsSync(outs[0]) ? asOracleDocument(JSON.parse(readFileSync(outs[0], 'utf8')), outs[0]) : null;
      } catch (err) {
        probes.push(`the core dump is not a readable document: ${(err as Error).message}`);
      }
      if (doc !== null) {
        if (doc.dumper !== CORE_DUMPER) probes.push(`dumper is ${JSON.stringify(doc.dumper)}`);
        const rows = doc.setup.bones ?? [];
        if (JSON.stringify(rows.map((r) => r[0])) !== JSON.stringify(free.model.bones.map((b) => b.name))) probes.push('setup.bones is not every bone in the document\'s order');
        if (JSON.stringify(rows.map((r) => r[8])) !== JSON.stringify(free.model.bones.map((b) => b.parent ?? null))) probes.push('a setup row\'s parent is not the document\'s');
        if (rows.some((r) => r[7] !== 1)) probes.push('a bone of a rig with no skin-required bone reads inactive');
        if (JSON.stringify((doc.setup.slots ?? []).map((r) => r[0])) !== JSON.stringify(free.model.slots.map((x) => x.name))) probes.push('setup.slots is not every slot in the document\'s order');
        const nulls = ORACLE_BLOCKS.filter((b) => blockOf(doc as OracleDocument, b) === null);
        const named = (doc.absent ?? []).map((x) => x[0]);
        if (JSON.stringify(nulls) !== JSON.stringify(NOT_ADMITTED.map((x) => x[0])) || JSON.stringify(named) !== JSON.stringify(nulls)) {
          probes.push(`absent blocks [${nulls.join(', ')}], named [${named.join(', ')}], not the ${NOT_ADMITTED.length} the core has not admitted`);
        }
        if (JSON.stringify(doc.bones) !== JSON.stringify(free.model.bones.map((b) => b.name)) || JSON.stringify(doc.slots) !== JSON.stringify(free.model.slots.map((s) => [s.name, s.bone]))) probes.push('the rosters are not the document\'s');
        detail = `${free.name}: ${statSync(outs[0]).size}-byte dump twice to the byte, ${rows.length} setup bone(s) and ${(doc.setup.slots ?? []).length} setup slot(s) in order, ${nulls.length} block(s) null and each named in \`absent\``;
      }
      let heldDetail = NOTHING_HELD;
      if (held !== null) {
        const constrained = coreDump(held.model, { phase: 'grid', samples: ORACLE_DEFAULT_SAMPLES, skin: 'all', physics: 'none', dt: null });
        const why = constrained.absent?.find((x) => x[0] === 'setup.bones')?.[1] ?? '';
        const kinds = [...new Set(held.model.constraints.map((c) => c.kind))];
        if (constrained.setup.bones !== null || !kinds.every((k) => why.includes(`${k} ×`))) probes.push(`${held.name} (${kinds.join(', ')}) was posed, or left out without naming its kinds: ${JSON.stringify(why)}`);
        heldDetail = `; ${held.name}'s bones left out naming ${kinds.join(', ')}`;
      }
      const refusals: Array<[string, string[], string]> = [
        // Since issue #932 the core poses one skin by name; a skin the model does not declare is refused as spine-core's dump refuses it.
        ['a skin the document does not declare', ['--skin', 'nosuch'], '--skin "nosuch": no such skin; this document declares ['],
        ['a second path', [free.out], 'takes the model document and no other path'],
        ['a missing document', [], 'no such file'],
      ];
      for (const [label, extra, expected] of refusals) {
        const out = join(work, `refused-${label.replace(/\W+/g, '-')}.json`);
        const run = runOracle(['dump', '--core', label === 'a missing document' ? join(work, 'none.json') : modelPath, '--out', out, ...extra]);
        if (run.status !== 2 || !run.stderr.includes(expected) || existsSync(out)) probes.push(`${label}: exit ${run.status}, ${existsSync(out) ? 'a file written' : 'nothing written'}, stderr ${JSON.stringify(run.stderr.trim().slice(0, 160))}`);
      }
      detail += `${heldDetail}; ${refusals.length} bad inputs exit 2 by name with nothing written`;
    }
    const ok = probes.length === 0;
    say(
      'CO02_THE_CORE_DUMP_POSES_THE_SETUP_BONES_AND_NAMES_EVERY_BLOCK_IT_LEAVES_OUT',
      ok,
      probeDetail(ok, probes, detail),
      'issue #925: the second dumper writes the oracle\'s document and says what it does not pose — a block the core has not admitted is `null` and named with its construct, never a value, and a rig whose setup the runtime poses with constraints applied has no setup bones from a core that has not admitted them',
    );
  }

  // --- CO03: compare SKIPs a block one side leaves out and refuses one neither carries --
  if (parent) {
    const probes: string[] = [];
    let detail = '';
    if (free !== null) {
      const spine = dumpSkeleton(loadOracleData(readFileSync(join(free.out, 'skeleton.json'), 'utf8'), readFileSync(join(free.out, 'skeleton.atlas'), 'utf8'), free.out), { phase: 'grid', samples: 2, skin: 'all', physics: 'none', dt: null });
      const tol = { xy: ORACLE_DEFAULT_TOL, m: ORACLE_DEFAULT_TOL };
      const partial = (from: OracleDump): OracleDocument => ({
        ...from,
        dumper: 'a partial twin',
        absent: [['setup.slots', 'planted'], ['animations', 'planted']],
        setup: { ...from.setup, slots: null },
        animations: null,
      });
      const twin = partial(spine);
      const c = compareDumps(spine, twin, tol);
      const skipped = c.skipped.map((s) => s.slice(0, s.indexOf(':')));
      if (!c.identical || JSON.stringify(skipped) !== JSON.stringify(['setup.slots', 'animations']) || !c.skipped.every((s) => s.includes('not produced by a partial twin — planted'))) probes.push(`a twin with two blocks left out read ${c.identical ? 'IDENTICAL' : `DIFF (${c.first})`}, skipping [${c.skipped.join(' | ')}]`);
      if (c.rows.length !== 1 || c.boneSamples !== spine.setup.bones.length) probes.push(`the skipped animations were counted: ${c.rows.length} row(s), ${c.boneSamples} bone-sample(s)`);
      // A difference inside a block the other side left out is not compared; one inside a carried block still is.
      const hidden = JSON.parse(JSON.stringify(spine)) as OracleDump;
      hidden.setup.slots.forEach((s) => (s[2] = 0.123));
      if (!compareDumps(hidden, twin, tol).identical) probes.push('a colour planted in setup.slots, which the twin leaves out, was compared');
      const moved = JSON.parse(JSON.stringify(twin)) as OracleDocument;
      const rows = moved.setup.bones ?? [];
      const target = rows[rows.length - 1];
      target[1] = (target[1] ?? 0) + 0.001;
      const m = compareDumps(spine, moved, tol);
      if (m.identical || !(m.first ?? '').includes(`bone "${target[0]}"`)) probes.push(`a bone moved 0.001 in a carried block read ${m.identical ? 'IDENTICAL' : m.first}`);
      let both = '';
      try {
        compareDumps(twin, twin, tol);
      } catch (err) {
        both = err instanceof OracleInputError ? err.message : `not an OracleInputError: ${(err as Error).message}`;
      }
      if (!both.includes('setup.slots is absent from both documents')) probes.push(`a block absent from both read ${both === '' ? 'a comparison' : JSON.stringify(both)}`);
      const readErr = (v: unknown): string => {
        try {
          asOracleDocument(v, 'plant');
          return '';
        } catch (err) {
          return (err as Error).message;
        }
      };
      if (!readErr({ ...twin, absent: [['animations', 'planted']] }).includes('setup.slots is null and the absent list does not say why')) probes.push('a null block the absent list does not name was read');
      if (!readErr({ ...twin, absent: [...(twin.absent ?? []), ['bones', 'planted']] }).includes('names bones, which is present')) probes.push('an absent list naming a present block was read');
      if (readErr(spine) !== '') probes.push(`a spine-core dump with no absent key was refused: ${readErr(spine)}`);
      let strict = '';
      try {
        asOracleDump(JSON.parse(JSON.stringify(twin)), 'plant');
      } catch (err) {
        strict = (err as Error).message;
      }
      if (!strict.includes('animations is not a list')) probes.push('asOracleDump, the full-document reader, took a document with a null block');
      // Through the command: exit 0 with the SKIP lines, and exit 2 on a block neither carries.
      const pa = join(work, 'spine.json');
      const pb = join(work, 'twin.json');
      writeFileSync(pa, `${JSON.stringify(spine)}\n`);
      writeFileSync(pb, `${JSON.stringify(twin)}\n`);
      const run = runOracle(['compare', pa, pb]);
      const lines = run.stdout.trim().split('\n');
      const last = lines[lines.length - 1] ?? '';
      if (run.status !== 0 || !lines.includes('  SKIP  setup.slots: not produced by a partial twin — planted') || !last.startsWith('IDENTICAL') || !last.includes('2 block(s) SKIPPED, not compared: setup.slots, animations')) probes.push(`compare exited ${run.status}, last line ${JSON.stringify(last)}`);
      const twice = runOracle(['compare', pb, pb]);
      if (twice.status !== 2 || !twice.stderr.includes('absent from both documents')) probes.push(`compare of the twin with itself exited ${twice.status}: ${JSON.stringify(twice.stderr.trim())}`);
      detail = `${free.name}'s spine-core dump against a twin leaving setup.slots and animations out: IDENTICAL over ${c.boneSamples} bone-sample(s) with both SKIPped by name and uncounted; a colour planted in the skipped block not compared, a bone moved 0.001 in the carried one named; a block neither carries refused, in-process and exit 2; a null block the absent list does not name, and a name that is not null, refused; \`compare\` prints \`${last}\``;
    } else probes.push(...buildProblems);
    const ok = probes.length === 0;
    say(
      'CO03_COMPARE_SKIPS_A_BLOCK_ONE_SIDE_LEAVES_OUT_AND_REFUSES_ONE_NEITHER_CARRIES',
      ok,
      probeDetail(ok, probes, detail),
      'issue #380 §4: a row is judged only on constructs admitted, and a construct one side does not produce prints SKIP by name and counts as not run — never a pass. Absent on both sides there is nothing to hold it to, which is an error and not a vacuous IDENTICAL',
    );
  }

  // --- CO04: the core imports nothing from spine-core and nothing impure --
  if (parent) {
    const probes: string[] = [];
    const population = srcPopulation(root);
    const live = coreTreeProblems(population);
    probes.push(...live);
    const coreFiles = [...population.keys()].filter((p) => p.startsWith('src/core/'));
    const base = population.get('src/core/index.ts') ?? '';
    const plants: Array<[string, string, boolean]> = [
      ['a value import of the runtime', `${base}\nimport { Skeleton } from '@esotericsoftware/spine-core';\n`, true],
      ['a type import of the runtime', `${base}\nimport type { Skeleton } from '@esotericsoftware/spine-core';\n`, true],
      ['a dynamic import of the runtime', `${base}\nconst late = import('@esotericsoftware/spine-core');\n`, true],
      ['a child process', `${base}\nimport { spawnSync } from 'node:child_process';\n`, true],
      ['a clock', `${base}\nconst at = Date.now();\n`, true],
      ['a module outside src/', `${base}\nimport { r } from '../../tools/pose_oracle.ts';\n`, true],
      ['the compiler\'s evaluator', `${base}\nimport { computeWorldTransforms } from '../transform.ts';\n`, true],
      ['a src module that links the runtime', `${base}\nimport { validate } from '../validate.ts';\n`, true],
      ['the runtime named in a comment', `${base}\n// not '@esotericsoftware/spine-core', and not Date.now()\n`, false],
    ];
    for (const [label, text, fires] of plants) {
      const planted = new Map(population);
      planted.set('src/core/index.ts', text);
      const raised = coreTreeProblems(planted).length - live.length;
      if (fires ? raised < 1 : raised !== 0) probes.push(`${label}: ${raised} problem(s) raised`);
    }
    const reached = [...population.keys()].filter((p) => !p.startsWith('src/core/') && coreTreeProblems(new Map([...population].filter(([k]) => k !== p))).some((x) => x.includes(`${p} is imported by the core`)));
    const ok = probes.length === 0;
    say(
      'CO04_THE_CORE_IMPORTS_NOTHING_FROM_SPINE_CORE_AND_NOTHING_IMPURE',
      ok,
      probeDetail(ok, probes, `${coreFiles.length} file(s) under src/core/, read off the disk, and the src/ module(s) they reach by value [${reached.join(', ')}]: no import of the runtime package as a value or a type, nor of src/transform.ts, no child process, network, file system or clock module, no clock, randomness or process call, nothing outside src/; ${plants.length - 1} plants each raise a problem and the runtime named in a comment raises none`),
      'issue #925 and the design\'s §3: the core is the second dumper only while it does not link the first, and `src/` is pure. CUR07 reads the files directly in src/ through git and so sees neither this directory nor an uncommitted file; this reads the directory off the disk, follows the core\'s value imports into src/, and holds the three link points CUR07 names apart from it',
    );
  }
}

export function runCoReadGateAndCensus({ parent, buildProblems, say, NOTHING_HELD, work, held }: GalleryContext): void {
  // --- CO05: the gate names a skipped or refused row, and the census counts by hand --
  if (parent) {
    const probes: string[] = [...buildProblems];
    if (held !== null) {
      const row = gateBuild(held.name, held.out);
      if (row.verdict !== 'SKIP' || !(row.why ?? '').includes('constraints are not admitted')) probes.push(`${held.name} read ${row.verdict}: ${row.why}`);
    }
    const empty = join(work, 'empty-out');
    mkdirSync(empty, { recursive: true });
    const refused = gateBuild('planted', empty);
    if (refused.verdict !== 'REFUSED' || !(refused.why ?? '').includes(MODEL_DOCUMENT_FILE)) probes.push(`a build with nothing in it read ${refused.verdict}: ${refused.why}`);
    // A hand-made document: five bones, one per stated mode but the fifth, each field once.
    const bones = [
      { name: 'root', scaleX: -1 },
      { name: 'a', parent: 'root', length: 3, rotation: 360, inheritMode: 'onlyTranslation' },
      { name: 'b', parent: 'a', shearX: 1, shearY: 2, inheritMode: 'NoScale' },
      { name: 'c', parent: 'b', scaleY: 2, skinRequired: true, inheritMode: 'noRotationOrReflection' },
      { name: 'd', parent: 'root', inheritMode: 'normal' },
    ];
    const text = JSON.stringify({ spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE, bones, slots: [], skins: [{ name: 'default', bones: ['c'], constraints: {}, attachments: {} }], constraints: [], events: [], animations: [], images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 } });
    const census = censusOf(text, new Set(['root']));
    const want = { bones: 5, modes: { normal: 2, onlyTranslation: 1, noRotationOrReflection: 1, noScale: 1, noScaleOrReflection: 0 }, fields: { length: 1, scaleX: 1, scaleY: 1, shearX: 1, shearY: 1, skinRequired: 1, negativeScale: 1, rotation360: 1, reflectingParent: 2 } };
    if (JSON.stringify(census) !== JSON.stringify(want)) probes.push(`the census of the hand-made document is ${JSON.stringify(census)}, not ${JSON.stringify(want)}`);
    const active = [...activeBones(readModel(text))].sort();
    if (JSON.stringify(active) !== JSON.stringify(['a', 'b', 'c', 'd', 'root'])) probes.push(`active bones are [${active.join(', ')}]`);
    const noSkin = [...activeBones(readModel(text.replace('"bones":["c"]', '"bones":[]')))].sort();
    if (noSkin.includes('c') || noSkin.length !== 4) probes.push(`with no skin naming it, the skin-required bone reads active: [${noSkin.join(', ')}]`);
    const ok = probes.length === 0;
    say(
      'CO05_THE_GATE_NAMES_A_SKIPPED_OR_REFUSED_ROW_AND_THE_CENSUS_COUNTS_BY_HAND',
      ok,
      probeDetail(ok, probes, `${held === null ? NOTHING_HELD.slice(2) || 'no rig held back' : `${held.name} gated SKIP with its construct named`}, an empty build REFUSED naming ${MODEL_DOCUMENT_FILE}; a five-bone document made by hand counted as computed by hand — two normal, one each of three stated modes, none of the fifth, every field once, two bones under a reflecting parent; its skin-required bone active when a skin names it and inactive when none does`),
      'issue #925\'s census is what the next construct\'s probes are aimed by, so its counts are held to a document whose answer is known, and the gate\'s two non-verdicts are held to name why',
    );
  }
}
