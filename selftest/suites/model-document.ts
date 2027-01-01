import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { probeDetail, reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { gateBase, runHashes, withoutAddedModelDocument } from '../support/emit-hash-helpers.ts';
import { RUN_STAMP_FILE } from '../../src/cli/run_stamp.ts';
import { compile } from '../../src/compile.ts';
import {
  MODEL_DOCUMENT_FILE,
  MODEL_DOCUMENT_SPEC,
  modelDocument,
  type CompiledModel,
  type ModelBone,
} from '../../src/model.ts';
import { EVERY_GLOBAL_PHYSICS } from '../../src/motion.ts';
import { type CompiledImage, type SpineSkeletonJson } from '../../src/types.ts';
import {
  BASE_COMMAND,
  BASE_FILE,
  compareHashes,
  comparisonLines,
  type HashesDocument,
  readHashes,
  recipesText,
} from '../../tools/emit_hashes.ts';
import { modelDocumentRefusal } from '../support/model-probes.ts';
import { ROOT } from '../support/root.ts';
import { checkCompilerBoundary } from './model-document/compiler-boundary.ts';
import { checkConstraintBoundaries } from './model-document/constraint-boundaries.ts';
import { modelDocumentProbe, checkCompilation } from './model-document/compilation.ts';
import { checkDocumentGrid, checkFloat32 } from './model-document/numbers.ts';
import { checkSpineBinding } from './model-document/spine-binding.ts';

// ---------------------------------------------------------------------------
// the model as a document (issue #922, step 1f of #380)
// ---------------------------------------------------------------------------

/** A value with every object's keys sorted, so two records compare by content and not by key order. */
function canonicalText(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v !== null && typeof v === 'object') return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, x]) => [k, sort(x)]));
    return v;
  };
  return JSON.stringify(sort(value));
}

/** Whether `keys` appear in `order`'s order (each one listed, none out of place). */
function keysInOrder(keys: readonly string[], order: readonly string[]): boolean {
  let at = -1;
  for (const key of keys) {
    const next = order.indexOf(key);
    if (next <= at) return false;
    at = next;
  }
  return true;
}

/**
 * The compiled model as a document (issue #922, step 1f of #380): its shape
 * and key order, what it refuses to write, `A18` over it, `build` writing it,
 * #379's invariant as a scan of `compile.ts` and of every Spine-type importer,
 * and — against the base hash document `gateBase` returns — every recipe
 * differing from that base by exactly the added file, or not at all when the
 * base already carries it.
 */
function runModelDocumentSuite(): { failures: number; gateHole: boolean } {
  console.log('\n── model-document: the compiled model written beside the Spine files as rigc-compiled/3 (issues #922, #1016, #1026) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const work = mkdtempSync(join(harnessTemp(), 'rigc-model-document-'));
  const probe = modelDocumentProbe();
  const model = probe.result?.model ?? null;

  // --- MD01: the document's shape, in its declared key order ---------------
  {
    const probes: string[] = [];
    // Hand-written, not imported: the writer's list and this one drifting apart is the failure.
    const TOP = ['spec', 'referenceScale', 'stage', 'bones', 'slots', 'skins', 'constraints', 'events', 'animations', 'editorOrder', 'images', 'pageGrids', 'droppedStates', 'absentParts', 'meshBones', 'meshes', 'physics', 'deformTransforms', 'trackDerivations', 'rig', 'pages', 'spine'];
    const BONE = ['name', 'parent', 'length', 'x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY', 'inheritMode', 'skinRequired', 'editor'];
    const SLOT = ['name', 'bone', 'setup', 'color', 'dark', 'blend'];
    let shape = '';
    if (model === null) probes.push(`the probe did not compile: ${probe.refusal}`);
    else {
      const text = modelDocument(model, probe.result?.skeletonText ?? '', probe.result?.atlasText ?? '');
      const doc = JSON.parse(text) as Record<string, unknown> & {
        spec: string;
        bones: Array<Record<string, unknown>>;
        slots: Array<Record<string, unknown>>;
        events: Array<{ name: string }>;
        animations: Array<{ name: string; constraints: { physics: Array<{ name: string }> } }>;
        images: Array<Record<string, unknown>>;
      };
      if (JSON.stringify(Object.keys(doc)) !== JSON.stringify(TOP)) probes.push(`the top-level keys are [${Object.keys(doc).join(', ')}]`);
      if (doc.spec !== MODEL_DOCUMENT_SPEC || MODEL_DOCUMENT_SPEC !== 'rigc-compiled/3') probes.push(`spec is ${JSON.stringify(doc.spec)}`);
      if (doc.referenceScale !== model.referenceScale) probes.push(`referenceScale is ${JSON.stringify(doc.referenceScale)}, the model's ${model.referenceScale}`);
      if (`${JSON.stringify(doc, null, 2)}\n` !== text) probes.push('the text is not what it parses to, spelled back — a value was written that JSON reads as another');
      if (text !== modelDocument(model, probe.result?.skeletonText ?? '', probe.result?.atlasText ?? '')) probes.push('two writes of one model differ');
      if (JSON.stringify(doc.bones.map((b) => b.name)) !== JSON.stringify(model.bones.map((b) => b.name))) probes.push(`bones are [${doc.bones.map((b) => b.name).join(', ')}], the model's [${model.bones.map((b) => b.name).join(', ')}]`);
      if (canonicalText(doc.bones) !== canonicalText(model.bones)) probes.push('the bones carry other values than the model\'s');
      for (const b of doc.bones) if (!keysInOrder(Object.keys(b), BONE)) probes.push(`bone "${String(b.name)}" writes [${Object.keys(b).join(', ')}], not ModelBone's order`);
      if (canonicalText(doc.slots) !== canonicalText(model.slots)) probes.push('the slots are not the model\'s, in its order');
      for (const s of doc.slots) if (!keysInOrder(Object.keys(s), SLOT)) probes.push(`slot "${String(s.name)}" writes [${Object.keys(s).join(', ')}]`);
      if (JSON.stringify(doc.events.map((e) => e.name)) !== JSON.stringify([...model.events.keys()])) probes.push(`events are [${doc.events.map((e) => e.name).join(', ')}]`);
      const held = doc.animations.map((a) => a.name);
      const fileOrder = probe.result === null ? [] : Object.keys((JSON.parse(probe.result.skeletonText) as SpineSkeletonJson).animations);
      if (JSON.stringify(held) !== JSON.stringify(['zeta', 'idle', 'Alpha', 'every'])) probes.push(`animations are [${held.join(', ')}], not the spec's order`);
      if (JSON.stringify(held) === JSON.stringify(fileOrder)) probes.push('the file keys the animations in the spec\'s order too, so this probe cannot tell the two orders apart');
      // Issue #1026: the file's order is stated beside the model's, not written into it.
      const stated = (doc as { editorOrder?: { animations?: unknown } }).editorOrder?.animations;
      if (JSON.stringify(stated) !== JSON.stringify(fileOrder)) probes.push(`editorOrder.animations is ${JSON.stringify(stated)}, not the file's [${fileOrder.join(', ')}]`);
      const physics = doc.animations.find((a) => a.name === 'every')?.constraints.physics.map((p) => p.name) ?? [];
      if (!physics.includes(EVERY_GLOBAL_PHYSICS) || physics.includes('')) probes.push(`"every"'s physics targets are [${physics.map((p) => JSON.stringify(p)).join(', ')}], not the model's '*'`);
      if ('setupWorld' in doc) probes.push('setupWorld is written');
      if (doc.images.length === 0 || doc.images.some((i) => 'absPath' in i)) probes.push(`the ${doc.images.length} image(s) carry absPath, or there are none to see it on`);
      shape = `${text.length}-byte document, ${doc.bones.length} bone(s), ${doc.slots.length} slot(s), ${doc.events.length} event(s), animations [${held.join(', ')}] where the file keys [${fileOrder.join(', ')}], which \`editorOrder\` states`;
    }
    const ok = probes.length === 0;
    say(
      'MD01_THE_DOCUMENT_IS_RIGC_COMPILED_3_IN_ITS_DECLARED_KEY_ORDER_AND_HOLDS_THE_MODELS_RECORDS',
      ok,
      probeDetail(ok, probes, `${shape}: keys \`spec\`, the nine model fields (\`referenceScale\` and \`stage\` first, \`editorOrder\` after \`animations\`), the ten carried, \`pages\` and \`spine\`; bones and slots equal the model's in order and in ModelBone's/ModelSlot's key order; the text is what it parses to; \`*\` kept for the unnamed physics target; no \`setupWorld\`, no \`absPath\``),
      'issue #922: the document is what the second dumper of the pose oracle reads (docs/SECOND_ORACLE.md §1, §4), so its order is the model\'s — the spec\'s for animations, which the file re-sorts — and its key order is declared rather than whatever construction left',
    );
  }
  checkCompilerBoundary(say);
  checkConstraintBoundaries(say, work);
  checkCompilation(say, probe, work);

  // --- MD05: build writes the document beside the pair, the same on two runs --
  {
    const probes: string[] = [];
    const galleryRoot = resolve(ROOT, 'gallery');
    const name = existsSync(galleryRoot) ? readdirSync(galleryRoot).sort().find((n) => existsSync(join(galleryRoot, n, 'rig.json')) && existsSync(join(galleryRoot, n, 'motion.json'))) : undefined;
    let detail = '';
    if (name === undefined) probes.push(`no gallery rig with a rig.json and motion.json under ${galleryRoot}`);
    else {
      const rigPath = join(galleryRoot, name, 'rig.json');
      const motionPath = join(galleryRoot, name, 'motion.json');
      const outs = ['a', 'b'].map((label) => join(work, 'cli', label));
      const runs = outs.map((out) => runCli(['build', '--rig', rigPath, '--motion', motionPath, '--out', out]));
      runs.forEach((run, i) => {
        if (run.status !== 0) probes.push(`build ${i + 1} exited ${run.status}: ${run.stderr.trim().split('\n').slice(-2).join(' | ')}`);
        const written = existsSync(outs[i]) ? readdirSync(outs[i]).sort() : [];
        if (JSON.stringify(written) !== JSON.stringify([RUN_STAMP_FILE, 'skeleton.atlas', 'skeleton.json', MODEL_DOCUMENT_FILE].sort())) probes.push(`build ${i + 1} wrote [${written.join(', ')}]`);
        if (!run.stdout.includes(`wrote ${join(outs[i], MODEL_DOCUMENT_FILE)}`)) probes.push(`build ${i + 1} did not say it wrote the document`);
      });
      const texts = outs.map((out) => (existsSync(join(out, MODEL_DOCUMENT_FILE)) ? readFileSync(join(out, MODEL_DOCUMENT_FILE), 'utf8') : ''));
      if (texts[0] === '' || texts[0] !== texts[1]) probes.push('the two builds\' documents differ, or none was written');
      else {
        const doc = JSON.parse(texts[0]) as { spec: string; bones: unknown[] };
        const compiled = compile({ rigPath, motionPath, outDir: outs[0] });
        if (doc.spec !== MODEL_DOCUMENT_SPEC) probes.push(`spec is ${JSON.stringify(doc.spec)}`);
        if (texts[0] !== modelDocument(compiled.model, compiled.skeletonText, compiled.atlasText)) probes.push('the written document is not modelDocument of an in-process compile of the same build');
        if (canonicalText(doc.bones) !== canonicalText(compiled.model.bones)) probes.push('the document\'s bones are not the model\'s, in order');
        detail = `gallery/${name}: ${texts[0].length} bytes, ${doc.bones.length} bone(s)`;
      }
    }
    const ok = probes.length === 0;
    say(
      'MD05_BUILD_WRITES_THE_DOCUMENT_BESIDE_THE_PAIR_BYTE_IDENTICAL_ACROSS_TWO_RUNS',
      ok,
      probeDetail(ok, probes, `${detail}; two \`rigc build\` runs into sibling --out directories each wrote exactly ${RUN_STAMP_FILE}, skeleton.atlas, skeleton.json and ${MODEL_DOCUMENT_FILE}, said so, and wrote byte-identical documents equal to modelDocument of an in-process compile, whose bones are the model's in order`),
      'issue #922: the document is an artifact like the pair — written by `build`, after the gate, and determinate through the CLI, not only inside one process',
    );
  }

  // --- MD06: a value JSON cannot carry, or a field it has no place for, is refused by its path --
  {
    const probes: string[] = [];
    const labels: string[] = [];
    if (model === null) probes.push(`the probe did not compile: ${probe.refusal}`);
    else {
      if (modelDocumentRefusal(model) !== '') probes.push(`the live model is refused: ${modelDocumentRefusal(model)}`);
      const bone0 = model.bones[0];
      const plants: Array<[string, CompiledModel, string]> = [
        ['a sparse report', { ...model, absentParts: Array(1) }, 'cannot carry undefined at absentParts[0]'],
        ['an infinite reference scale', { ...model, referenceScale: Infinity }, 'cannot carry Infinity at referenceScale'],
        ['a bone field the document does not list', { ...model, bones: [{ ...bone0, drawOrder: 1 } as ModelBone, ...model.bones.slice(1)] }, 'no place for field "drawOrder" of bones[0]'],
        ['a -0', { ...model, bones: [{ ...bone0, x: -0 }, ...model.bones.slice(1)] }, 'cannot carry -0 at bones[0].x'],
        ['a NaN in a constraint', { ...model, constraints: [{ ...model.constraints[0], mix: Number.NaN }, ...model.constraints.slice(1)] }, 'cannot carry NaN at constraints[0].mix'],
        ['a Set in a carried report', { ...model, images: [{ ...model.images[0], seen: new Set<string>() } as CompiledImage, ...model.images.slice(1)] }, 'cannot carry [object Set] at images[0].seen'],
        ['a model field the document has no place for', { ...model, poses: [] } as CompiledModel, 'no place for the model\'s field "poses"'],
      ];
      for (const [label, planted, expected] of plants) {
        labels.push(label);
        const refusal = modelDocumentRefusal(planted);
        if (!refusal.includes(expected)) probes.push(`${label}: ${refusal === '' ? 'written' : `refused as "${refusal}"`}, not naming "${expected}"`);
      }
    }
    const ok = probes.length === 0;
    say(
      'MD06_A_VALUE_JSON_CANNOT_CARRY_OR_A_FIELD_WITH_NO_PLACE_IS_REFUSED_BY_ITS_PATH',
      ok,
      probeDetail(ok, probes, `the probe's model is written; ${labels.length} plants — ${labels.join(', ')} — are each refused naming the path`),
      'issue #922: JSON writes -0 as 0, NaN as null and a Set as {}, and a field the writer does not list would vanish — each is the document stating a value the model does not hold, which is the silence this tool exists to name. Measured over the nineteen recipes: the one -0 the model holds is `setupWorld`\'s `b` (157 of 2,492 entries, 18 of 19 rigs), which is why that derived field is left out rather than rounded',
    );
  }

  // --- MD07: every recipe of the base differs by exactly the added document --
  let gateHole = false;
  {
    const gate = gateBase();
    if (gate === null) {
      gateHole = true;
      console.log(`  SKIP  MD07 did not run: RIGC_EMIT_HASHES_BASE names no base hash document and there is no ${BASE_FILE} (write it with \`${BASE_COMMAND}\`).`);
      console.log('          ⚠️ This is a HOLE in this run, not a pass — that the model document is the only difference from a base commit was not measured here.');
    } else {
      const basePath = gate.shown;
      const probes: string[] = [];
      let base: HashesDocument | null = null;
      try {
        base = readHashes(gate.path);
      } catch (err) {
        probes.push(`the base document ${basePath} could not be read: ${(err as Error).message}`);
      }
      const present = (from: string): boolean => existsSync(isAbsolute(from) ? from : resolve(ROOT, from));
      const rows = (base?.recipes ?? []).filter((r) => r.stage.every((s) => present(s.from)));
      const absent = (base?.recipes ?? []).length - rows.length;
      if (base !== null && rows.length === 0) probes.push('no row of the base document has its inputs in this tree');
      let verdict = '';
      if (base !== null && rows.length > 0) {
        const recipesPath = join(work, 'gate-recipes.json');
        writeFileSync(recipesPath, recipesText(rows.map((r) => ({ name: r.name, stage: r.stage, commands: r.commands }))));
        const out = join(work, 'gate.json');
        const run = runHashes(['run', '--recipes', recipesPath, '--out', out, '--work', join(work, 'gate')]);
        if (run.status !== 0) probes.push(`the run exited ${run.status}: ${run.stderr.trim().slice(0, 200)}`);
        let after: HashesDocument | null = null;
        try {
          after = readHashes(out);
        } catch (err) {
          probes.push(`the run wrote no readable document: ${(err as Error).message}`);
        }
        if (after !== null) {
          const baseRows: HashesDocument = { ...base, recipes: rows };
          const carried = rows.filter((r) => r.files.some((f) => f.path === MODEL_DOCUMENT_FILE)).map((r) => r.name);
          const c = compareHashes(baseRows, after);
          let added = 0;
          for (const r of rows) {
            if (carried.includes(r.name)) continue;
            const findings = c.differ.find((d) => d.name === r.name)?.findings ?? [];
            if (findings.length === 1 && findings[0].startsWith(`${MODEL_DOCUMENT_FILE} only in B (`)) added += 1;
            else probes.push(`${r.name}: ${findings.length === 0 ? 'no difference — the document was not written' : findings.join('; ')}`);
          }
          // A base that carries the document is compared in full, the document included — through the one
          // projection that excuses the rectangles issue #935 added to it.
          const projected = compareHashes(baseRows, withoutAddedModelDocument(baseRows, after, join(work, 'gate')));
          for (const d of projected.differ) if (carried.includes(d.name)) probes.push(`${d.name}, whose base carries the document: ${d.findings.join('; ')}`);
          if (c.onlyA.length + c.onlyB.length > 0) probes.push(`recipes on one side only: ${[...c.onlyA, ...c.onlyB].join(', ')}`);
          const spine = compareHashes(baseRows, withoutAddedModelDocument(baseRows, after, join(work, 'gate')));
          if (!spine.identical) probes.push(`without the added file: ${comparisonLines(spine).join(' | ')}`);
          verdict = `${added} of ${rows.length} recipe(s) differ by exactly ${MODEL_DOCUMENT_FILE} only in the after run, ${carried.length} carried it in the base and match in full, their documents read without #935's rectangles; the rest ${spine.identical ? `IDENTICAL over ${spine.files} file(s)` : 'DIFF'}`;
          // The plant: one Spine hash flipped in the base must be read as a difference the projection does not excuse.
          const flipped: HashesDocument = JSON.parse(JSON.stringify(baseRows)) as HashesDocument;
          const last = flipped.recipes[flipped.recipes.length - 1];
          const file = last.files.find((f) => f.path === 'skeleton.json');
          if (file === undefined) probes.push(`${last.name} has no skeleton.json in the base`);
          else {
            file.sha256 = `${file.sha256[0] === '0' ? '1' : '0'}${file.sha256.slice(1)}`;
            const p = compareHashes(flipped, withoutAddedModelDocument(flipped, after, join(work, 'gate')));
            if (p.identical || p.differ.length !== 1 || p.differ[0].name !== last.name || !p.differ[0].findings.every((f) => f.startsWith('skeleton.json differs:'))) {
              probes.push(`one flipped skeleton.json hash read ${p.identical ? 'IDENTICAL' : comparisonLines(p).join(' | ')}`);
            }
          }
        }
      }
      if (absent > 0) console.log(`          ⚠️ HOLE: ${absent} row(s) of the base document were not run, their inputs are not in this tree (run \`bun run fetch-examples\`).`);
      const ok = probes.length === 0;
      say(
        'MD07_EVERY_RECIPE_DIFFERS_FROM_THE_BASE_BY_EXACTLY_THE_ADDED_MODEL_DOCUMENT',
        ok,
        probeDetail(ok, probes, `${rows.length} row(s) of ${basePath} built through \`tools/emit_hashes.ts\` on this tree (${absent} without their inputs here): ${verdict}; the same rows with the last one's skeleton.json hash flipped read DIFF naming it alone`),
        'issue #922\'s gate: the Spine files\' bytes do not move on any recipe, and the one expected difference from a base taken before the cut is the added file — nothing else, on every row',
      );
    }
  }

  checkDocumentGrid(say, work, (notes) => {
    for (const line of notes) if (line.startsWith('HOLE')) console.log(`          ⚠️ ${line} — the documents read here are the gallery's alone.`);
  });
  checkSpineBinding(say, work);
  checkFloat32(say, work);

  probe.done();
  rmSync(work, { recursive: true, force: true });
  return { failures: bad, gateHole };
}

export { runModelDocumentSuite };
