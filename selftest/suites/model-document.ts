import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { probeDetail, reportCase } from '../support/report.ts';
import { codeOnly } from '../support/code-only.ts';
import { runCli } from '../support/run-cli.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { gateBase, runHashes, withoutAddedModelDocument } from '../support/emit-hash-helpers.ts';
import { ANIMATIONS_PROBE_IDLE, EVERY_GROUP_ANIMATION, writeModelRecordsProbe } from '../support/model-fixtures.ts';
import { validate } from '../support/supplier-journal.ts';
import { RUN_STAMP_FILE } from '../../src/cli/run_stamp.ts';
import { AtlasAttachmentLoader, SkeletonJson, TextureAtlas } from '@esotericsoftware/spine-core';
import { compile, compileModel, CompileError, f32, type CompileOptions } from '../../src/compile.ts';
import { UNSTATED_REFERENCE_SCALE } from '../../src/emit_spine.ts';
import {
  MODEL_DOCUMENT_FILE,
  MODEL_DOCUMENT_SPEC,
  modelDocument,
  type CompiledModel,
  type ModelBone,
} from '../../src/model.ts';
import { EVERY_GLOBAL_PHYSICS } from '../../src/motion.ts';
import { type CompiledImage, type CompileResult, type SpineSkeletonJson } from '../../src/types.ts';
import { type ValidateReport } from '../../src/validate.ts';
import {
  BASE_COMMAND,
  BASE_FILE,
  compareHashes,
  comparisonLines,
  type HashesDocument,
  type Recipe,
  readHashes,
  recipesText,
  treeRecipes,
  runRecipe,
} from '../../tools/emit_hashes.ts';
import { f32 as entryF32 } from '../../src/core/entry.ts';
import { CoreInputError, readModel } from '../../src/core/index.ts';
import { trackedFiles } from '../support/tracked-paths.ts';
import { coreRefusal, gateTextsOf, modelDocumentRefusal } from '../support/model-probes.ts';
import { ROOT } from '../support/root.ts';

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

/** The Spine type names `src/types.ts` exports — every `export interface` or `export type` spelled `Spine` + a capital. */
function spineTypeNames(typesText: string): string[] {
  return [...typesText.matchAll(/^export (?:interface|type) (Spine[A-Z]\w*)/gm)].map((m) => m[1]).sort();
}

/**
 * Which of `names` a module's code names, comments blanked the way `CUR18`
 * blanks them, each as a whole identifier — so `cropToSpineY` and
 * `screenToSpineDegrees`, coordinate helpers whose names carry the word, are
 * not Spine shapes and are not read as one.
 */
function spineNamesIn(text: string, names: readonly string[]): string[] {
  const code = codeOnly(text);
  return names.filter((name) => new RegExp(`\\b${name}\\b`).test(code));
}

/** How many times `code` (comments blanked) calls `fn`. */
function callsIn(text: string, fn: string): number {
  return (codeOnly(text).match(new RegExp(`\\b${fn}\\s*\\(`, 'g')) ?? []).length;
}

/** The body of `emitSkeleton` in `src/emit_spine.ts`, from its signature to the closing brace at column 0. */
function emitSkeletonBody(text: string): string {
  const at = text.indexOf('export function emitSkeleton(');
  if (at < 0) return '';
  const end = text.indexOf('\n}\n', at);
  return end < 0 ? '' : text.slice(at, end + 2);
}

/** The section emitters `emitSkeleton` calls, each exactly once, and the two passes it runs once. */
const EMIT_SKELETON_CALLS = ['emitBones', 'emitSlots', 'emitSkins', 'emitEvents', 'emitAnimations', 'emitConstraints', 'withoutParserDefaults', 'inEditorKeyOrder'] as const;

const COMPILE_ENTRY = 'src/compile.ts';

/** Only the entry assembles a skeleton. No compiler module may name its shapes. */
function compileSpineShapeProblems(sources: ReadonlyMap<string, string>, names: readonly string[]): string[] {
  const problems: string[] = [];
  if (!sources.has(COMPILE_ENTRY)) problems.push(`${COMPILE_ENTRY} is missing from the compiler`);
  for (const [path, text] of sources) {
    const named = spineNamesIn(text, names);
    if (named.length > 0) problems.push(`${path} names ${named.join(', ')}; the allowed set is empty`);
    const calls = callsIn(text, 'emitSkeleton');
    const expected = path === COMPILE_ENTRY ? 1 : 0;
    if (calls !== expected) problems.push(`${path} calls emitSkeleton ${calls} time(s); expected ${expected}`);
  }
  return problems;
}

/** `emitSkeleton`'s body problems: a section emitter or pass called other than once. */
function emitSkeletonBodyProblems(emitText: string): string[] {
  const body = emitSkeletonBody(emitText);
  if (body === '') return ['src/emit_spine.ts has no `export function emitSkeleton(` whose body this reader can find'];
  return EMIT_SKELETON_CALLS.flatMap((fn) => {
    const n = callsIn(body, fn);
    return n === 1 ? [] : [`emitSkeleton calls ${fn} ${n} time(s), not once`];
  });
}

/** The record probe with four animations — the spec's order `zeta, idle, Alpha, every`, not the editor's — kept on disk until `done`. */
function modelDocumentProbe(): { result: CompileResult | null; again: CompileResult | null; opts: CompileOptions | null; refusal: string; outDir: string; done: () => void } {
  const { dirs, motionPath } = writeModelRecordsProbe();
  const body = { duration: 1, tracks: [{ bone: 'a', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [5] }] }] };
  const done = (): void => rmSync(dirs.dir, { recursive: true, force: true });
  try {
    const motion = JSON.parse(readFileSync(motionPath, 'utf8')) as Record<string, unknown>;
    const animations = { zeta: body, idle: ANIMATIONS_PROBE_IDLE, Alpha: body, every: EVERY_GROUP_ANIMATION };
    writeFileSync(motionPath, `${JSON.stringify({ ...motion, easings: { glide: [0.42, 0, 0.58, 1] }, animations }, null, 2)}\n`);
    const opts: CompileOptions = { rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir };
    return { result: compile(opts), again: compile(opts), opts, refusal: '', outDir: dirs.outDir, done };
  } catch (err) {
    return { result: null, again: null, opts: null, refusal: (err as Error).message, outDir: dirs.outDir, done };
  }
}

/**
 * Whether the model document may spell `x` (issue #942): a fixed point of the
 * Spine file's float32 spelling (`f32` — the shortest decimal naming a float,
 * which is not the float's own double: `0.2` is on this grid and
 * 0.20000000298023224 is not written), or of the six-decimal grid the
 * generator's and the fold report's measured figures are on.
 */
function onDocumentGrid(x: number): boolean {
  return f32(x) === x || Math.round(x * 1e6) / 1e6 === x;
}

/** Every number in a parsed document on neither grid, by JSON-pointer path, in document order. */
function offDocumentGrid(value: unknown, at = ''): Array<{ path: string; value: number }> {
  if (typeof value === 'number') return onDocumentGrid(value) ? [] : [{ path: at, value }];
  if (Array.isArray(value)) return value.flatMap((v, i) => offDocumentGrid(v, `${at}/${i}`));
  if (value !== null && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => offDocumentGrid(v, `${at}/${k}`));
  return [];
}

/** Every number in a parsed document, in document order. */
function documentNumbers(value: unknown): number[] {
  if (typeof value === 'number') return [value];
  if (Array.isArray(value)) return value.flatMap(documentNumbers);
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(documentNumbers);
  return [];
}

/** The JSON-pointer path of the first number in `value` whose path matches `pattern`, or null. */
function firstNumberPath(value: unknown, pattern: RegExp, at = ''): string | null {
  if (typeof value === 'number') return pattern.test(at) ? at : null;
  const entries: Array<[string, unknown]> = Array.isArray(value) ? value.map((v, i) => [String(i), v]) : value !== null && typeof value === 'object' ? Object.entries(value) : [];
  for (const [k, v] of entries) {
    const found = firstNumberPath(v, pattern, `${at}/${k}`);
    if (found !== null) return found;
  }
  return null;
}

/** `doc` with the number at JSON-pointer `path` replaced by `x` (a deep copy; `doc` is not touched). */
function withNumberAt(doc: unknown, path: string, x: number): unknown {
  const copy = JSON.parse(JSON.stringify(doc)) as unknown;
  const keys = path.split('/').slice(1);
  let at = copy as Record<string, unknown>;
  for (const key of keys.slice(0, -1)) at = at[key] as Record<string, unknown>;
  at[keys[keys.length - 1]] = x;
  return copy;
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

  // --- MD02: the compiler names no Spine shape and makes one emitter call (#379) --
  {
    const probes: string[] = [];
    const root = ROOT;
    const typesText = readFileSync(join(root, 'src', 'types.ts'), 'utf8');
    const sources = new Map<string, string>();
    for (const path of trackedFiles(root)) {
      if (path === COMPILE_ENTRY || (path.startsWith('src/compile/') && path.endsWith('.ts'))) {
        sources.set(path, readFileSync(join(root, path), 'utf8'));
      }
    }
    const compileText = sources.get(COMPILE_ENTRY) ?? '';
    const emitText = readFileSync(join(root, 'src', 'emit_spine.ts'), 'utf8');
    const names = spineTypeNames(typesText);
    if (!names.includes('SpineBone') || !names.includes('SpineSkeletonJson')) probes.push(`the exported Spine names read are [${names.join(', ')}], without SpineBone or SpineSkeletonJson`);
    probes.push(...compileSpineShapeProblems(sources, names), ...emitSkeletonBodyProblems(emitText));
    // The live file does carry the word, in coordinate helpers: a scan by bare prefix would be red on it.
    const bare = (codeOnly(compileText).match(/Spine[A-Z]\w*/g) ?? []).length;
    if (bare === 0) probes.push('compile.ts carries no `Spine[A-Z]` run at all, so the whole-identifier half of this scan is untested');
    const plants: Array<[string, string, 'compile' | 'emit']> = [
      ['a Spine bone named in compile.ts', `${compileText}\ntype Back = SpineBone;\n`, 'compile'],
      ['the skeleton type named in compile.ts', `${compileText}\nconst s: SpineSkeletonJson | null = null;\n`, 'compile'],
      ['a second emitter call in compile.ts', `${compileText}\nconst again = emitSkeleton(model, header, order);\n`, 'compile'],
      ['a section emitted twice by emitSkeleton', emitText.replace('bones: emitBones(model.bones),', 'bones: emitBones(model.bones), extra: emitBones(model.bones),'), 'emit'],
    ];
    for (const [label, text, which] of plants) {
      const raised = which === 'compile' ? compileSpineShapeProblems(new Map(sources).set(COMPILE_ENTRY, text), names) : emitSkeletonBodyProblems(text);
      if (text === (which === 'compile' ? compileText : emitText)) probes.push(`the plant "${label}" did not apply`);
      else if (raised.length !== 1) probes.push(`the plant "${label}" raised ${raised.length} problem(s), not one`);
    }
    const submodule = [...sources.keys()].find((path) => path !== COMPILE_ENTRY);
    const modulePlants = [
      ['type Back = SpineBone;', 'names SpineBone'],
      ['emitSkeleton /* extra */ (model, header, order);', 'calls emitSkeleton 1 time(s)'],
    ] as const;
    if (submodule === undefined) probes.push('no tracked compiler submodule to plant in');
    else for (const [plant, expected] of modulePlants) {
      const planted = new Map(sources).set(submodule, `${sources.get(submodule)}\n${plant}\n`);
      const raised = compileSpineShapeProblems(planted, names);
      if (raised.length !== 1 || !raised[0].startsWith(`${submodule} ${expected}`)) {
        probes.push(`plant "${plant}" in ${submodule} raised [${raised.join('; ')}], expected ${expected}`);
      }
    }
    const ok = probes.length === 0;
    say(
      'MD02_COMPILE_NAMES_NO_SPINE_SHAPE_AND_ASSEMBLES_WITH_ONE_EMITTER_CALL',
      ok,
      probeDetail(ok, probes, `\`src/compile.ts\` and its ${sources.size - 1} tracked submodule(s), comments aside, name none of the ${names.length} \`Spine*\` types \`src/types.ts\` exports (the allowed set is empty — the entry it imports, \`emitSkeleton\`, is not one of them) and only the entry calls \`emitSkeleton\`, once; its ${bare} bare \`Spine[A-Z]\` run(s) are coordinate helpers, not types; \`emitSkeleton\` calls ${EMIT_SKELETON_CALLS.join(', ')} once each; each of ${plants.length + modulePlants.length} plants raises exactly its own problem`),
      'issue #379, made a control by #922: CLAUDE.md requires `compile.ts` to stay independent of the runtime so the compiler and the gate do not check each other\'s assumptions, and step 1 of #380 makes the stronger half checkable — the compiler builds the model and names no Spine shape; one call hands it to the emitter',
    );
  }

  // --- MD03: the modules that name a Spine type, measured and held ---------
  {
    const probes: string[] = [];
    const root = ROOT;
    const names = spineTypeNames(readFileSync(join(root, 'src', 'types.ts'), 'utf8'));
    // Measured on the tree #922 landed on, and held: the emitter writes Spine data, and chainfit reads a
    // skeleton file as Spine data. `src/types.ts` declares them and is not an importer.
    const EXPECTED = ['src/chainfit.ts', 'src/emit_spine.ts'];
    // Keep the original top-level population and follow the three facades into their implementations.
    const implementations = ['src/model/', 'src/core/animation/', 'src/core/raw/'];
    const modules = trackedFiles(root).filter((rel) => rel.endsWith('.ts') && rel !== 'src/types.ts' &&
      (/^src\/[^/]+$/.test(rel) || implementations.some((prefix) => rel.startsWith(prefix))));
    const texts = new Map(modules.map((rel) => [rel, readFileSync(join(root, rel), 'utf8')] as const));
    const importers = (population: ReadonlyMap<string, string>): string[] => [...population].filter(([, text]) => spineNamesIn(text, names).length > 0).map(([rel]) => rel).sort();
    const found = importers(texts);
    if (JSON.stringify(found) !== JSON.stringify(EXPECTED)) probes.push(`the modules naming a Spine type are [${found.join(', ')}], not [${EXPECTED.join(', ')}]`);
    for (const rel of ['src/model.ts', 'src/compile.ts']) if (!texts.has(rel)) probes.push(`${rel} is not in the tracked population this reads`);
    const planted = new Map(texts);
    planted.set('src/model.ts', `${texts.get('src/model.ts') ?? ''}\nexport type Back = SpineSequence;\n`);
    if (JSON.stringify(importers(planted)) === JSON.stringify(found)) probes.push('a model.ts naming SpineSequence did not join the set');
    for (const prefix of implementations) {
      const member = modules.find((rel) => rel.startsWith(prefix));
      if (member === undefined) probes.push(`no tracked implementation under ${prefix}`);
      else {
        const changed = new Map(texts).set(member, `${texts.get(member)}\nexport type Back = SpineSequence;\n`);
        if (!importers(changed).includes(member)) probes.push(`a SpineSequence in ${member} was missed`);
      }
    }
    const commented = new Map(texts);
    commented.set('src/model.ts', `${texts.get('src/model.ts') ?? ''}\n// SpineSequence, in a comment\n`);
    if (JSON.stringify(importers(commented)) !== JSON.stringify(found)) probes.push('a comment naming SpineSequence joined the set');
    const ok = probes.length === 0;
    say(
      'MD03_THE_MODULES_NAMING_A_SPINE_TYPE_ARE_THE_EMITTER_AND_THE_ONE_READER_MEASURED',
      ok,
      probeDetail(ok, probes, `${modules.length} tracked top-level and extracted module(s) besides types.ts; the ones naming any of ${names.length} Spine types are [${found.join(', ')}] — emit_spine.ts writes Spine data, chainfit.ts reads a skeleton file as it; model.ts and a member of each extracted directory naming one join the set, a comment naming one does not`),
      'issue #922\'s second half: the model is to be read by a core that is not Spine\'s, so which modules speak Spine is a set to hold rather than a sentence — measured, it is not the six the brief listed; validate, render, deformmeasure, ingest and diff read Spine data through spine-core or as plain JSON and name none of these types',
    );
  }

  // --- MD04: A18 compares the model document, and a map order the file cannot see turns it red --
  {
    const probes: string[] = [];
    const a18 = 'A18_DETERMINISTIC_EMIT';
    let detail = '';
    if (probe.result === null || probe.again === null) probes.push(`the probe did not compile: ${probe.refusal}`);
    else {
      const first = probe.result;
      const second = probe.again;
      const gate = (modelText: string | undefined, reEmit: { skeletonText: string; atlasText: string; modelText: string }) =>
        validate({ skeletonText: first.skeletonText, atlasText: first.atlasText, atlasDir: probe.outDir, declaredDurations: first.declaredDurations, rig: first.rig, profile: 'spine', modelText, reEmit });
      const a18Failures = (report: ValidateReport): string[] => report.failures.filter((f) => f.assertion === a18).map((f) => f.detail);
      const clean = gate(modelDocument(first.model, first.skeletonText, first.atlasText), gateTextsOf(second));
      if (!clean.passed.includes(a18)) probes.push(`two compiles of the probe do not pass A18: ${a18Failures(clean).join(' | ')}`);
      // The plant: the second compile's animations inserted in reverse. The Spine emitter keys them in the
      // editor's order, so skeleton.json cannot see it; the document writes the map in the map's order.
      const reordered: CompiledModel = { ...second.model, animations: new Map([...second.model.animations].reverse()) };
      const plantedText = modelDocument(reordered, second.skeletonText, second.atlasText);
      if (plantedText === modelDocument(second.model, second.skeletonText, second.atlasText)) probes.push('reversing the animations map did not move the document');
      const planted = gate(modelDocument(first.model, first.skeletonText, first.atlasText), { ...gateTextsOf(second), modelText: plantedText });
      const said = a18Failures(planted);
      if (said.length !== 1 || !said[0].includes(MODEL_DOCUMENT_FILE) || !said[0].includes('first differing line')) probes.push(`the reordered map read ${JSON.stringify(said)}`);
      const missing = a18Failures(gate(undefined, gateTextsOf(second)));
      if (missing.length !== 1 || !missing[0].includes('no first model document')) probes.push(`a gate handed no first document read ${JSON.stringify(missing)}`);
      detail = said[0] ?? '';
    }
    const ok = probes.length === 0;
    say(
      'MD04_A18_COMPARES_THE_MODEL_DOCUMENT_AND_A_MAP_ORDER_THE_FILE_CANNOT_SEE_TURNS_IT_RED',
      ok,
      probeDetail(ok, probes, `two compiles of the probe pass A18 with their documents compared; the second's animations map inserted in reverse — which skeleton.json, keyed in the editor's order, cannot show — fails A18 alone: "${detail}"; a second compile with no first document fails by name`),
      'issue #922: A18 compares a second independent compile byte for byte, and the document is the one artifact where a `Map` iterated in an order nothing fixed would show before the Spine file does',
    );
  }

  // --- MD11: compileModel yields the model without calling the Spine emitter, and compile is it followed by the emission (issue #1026) --
  {
    const probes: string[] = [];
    let detail = '';
    const opts = probe.result === null ? null : (JSON.parse(JSON.stringify(probe.opts)) as CompileOptions);
    if (probe.result === null || opts === null) probes.push(`the probe did not compile: ${probe.refusal}`);
    else {
      const result = probe.result;
      // compile()'s result is the shape it was: the keys in the order they always came, the emitted texts beside the model.
      const KEYS = ['skeleton', 'skeletonText', 'atlasText', 'declaredDurations', 'images', 'pageGrids', 'droppedStates', 'absentParts', 'meshBones', 'meshes', 'physics', 'deformTransforms', 'trackDerivations', 'rig', 'model'];
      if (JSON.stringify(Object.keys(result)) !== JSON.stringify(KEYS)) probes.push(`compile() returns [${Object.keys(result).join(', ')}], not [${KEYS.join(', ')}]`);
      const entry = compileModel(opts);
      const spelled = (model: CompiledModel, atlasText: string): string => modelDocument(model, result.skeletonText, atlasText);
      if (spelled(entry.model, entry.atlasText) !== spelled(result.model, result.atlasText)) probes.push('the document spelled from compileModel\'s model is not the one spelled from compile()\'s');
      if (entry.atlasText !== result.atlasText || JSON.stringify(entry.declaredDurations) !== JSON.stringify(result.declaredDurations)) probes.push('compileModel\'s atlas text or declared durations are not compile()\'s');
      if ('skeleton' in entry || 'skeletonText' in entry) probes.push(`compileModel returns [${Object.keys(entry).join(', ')}], which carries an emitted skeleton`);
      // A copy of the tree whose Spine emitter throws: compileModel returns the same model there, and compile() throws the emitter's
      // error. Planted, the copy's compileModel calling the emitter is seen: the entry then throws too.
      const run = (label: string, plant: [string, string] | null): { modelSha: string; entry: string; compiled: string } => {
        const root = join(work, `md11-${label}`);
        mkdirSync(join(root, 'tools'), { recursive: true });
        cpSync(join(ROOT, 'src'), join(root, 'src'), { recursive: true });
        for (const f of ['package.json', join('tools', 'plate.ts'), join('tools', 'font5x7.ts')]) cpSync(join(ROOT, f), join(root, f));
        symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
        const throwAt = 'export function emitSkeleton(model: SkeletonSource, header: SkeletonHeader, order: SkeletonOrder): SpineSkeletonJson {\n';
        const emitPath = join(root, 'src', 'emit_spine.ts');
        const emitText = readFileSync(emitPath, 'utf8');
        if (!emitText.includes(throwAt)) return { modelSha: '', entry: `the copy's emitSkeleton has no line "${throwAt.trim()}" to make throw`, compiled: '' };
        writeFileSync(emitPath, emitText.replace(throwAt, `${throwAt}  throw new Error('MD11_EMITTER_CALLED');\n`));
        if (plant !== null) {
          const compilePath = join(root, 'src', 'compile.ts');
          const compileText = readFileSync(compilePath, 'utf8');
          if (compileText.split(plant[0]).length !== 2) return { modelSha: '', entry: `the ${label} plant's line is not in the copy's compile.ts once`, compiled: '' };
          writeFileSync(compilePath, compileText.replace(plant[0], plant[1]));
        }
        const script = [
          `const { compile, compileModel } = await import(${JSON.stringify(join(root, 'src', 'compile.ts'))});`,
          `const { modelDocument } = await import(${JSON.stringify(join(root, 'src', 'model.ts'))});`,
          `const { createHash } = await import('node:crypto');`,
          'const opts = JSON.parse(process.env.MD11_OPTS);',
          'let modelSha = "", entry = "ok", compiled = "ok";',
          'try { const b = compileModel(opts); modelSha = createHash("sha256").update(modelDocument(b.model, "", b.atlasText)).digest("hex"); } catch (e) { entry = String(e.message); }',
          'try { compile(opts); } catch (e) { compiled = String(e.message); }',
          'console.log(JSON.stringify({ modelSha, entry, compiled }));',
        ].join('\n');
        const child = spawnSync(process.execPath, ['-e', script], { cwd: root, encoding: 'utf8', env: { ...process.env, MD11_OPTS: JSON.stringify(opts) } });
        try {
          return JSON.parse(child.stdout.trim().split('\n').pop() ?? '') as { modelSha: string; entry: string; compiled: string };
        } catch {
          return { modelSha: '', entry: `the child printed no result (exit ${child.status}): ${child.stderr.slice(0, 200)}`, compiled: '' };
        }
      };
      const own = createHash('sha256').update(modelDocument(entry.model, '', entry.atlasText)).digest('hex');
      const clean = run('throwing', null);
      if (clean.entry !== 'ok') probes.push(`with the emitter made to throw, compileModel threw: ${clean.entry}`);
      else if (clean.modelSha !== own) probes.push('with the emitter made to throw, compileModel\'s model spells another document than this tree\'s');
      if (!clean.compiled.includes('MD11_EMITTER_CALLED')) probes.push(`with the emitter made to throw, compile() read ${JSON.stringify(clean.compiled.slice(0, 160))}, not the emitter's error`);
      const planted = run('entry-emits', ['  return {\n    model: { referenceScale, stage,', '  emitSkeleton({ referenceScale, stage, bones, slots, skins, constraints, events, animations }, header, EDITOR_ORDERS);\n  return {\n    model: { referenceScale, stage,']);
      if (!planted.entry.includes('MD11_EMITTER_CALLED')) probes.push(`the copy whose compileModel calls the emitter read ${JSON.stringify(planted.entry.slice(0, 160))}, not the emitter's error`);
      detail = `compile() returns its ${KEYS.length} keys in the order they came; compileModel's model spells the document compile()'s does, with its atlas text and declared durations, and carries no skeleton; in a copy of the tree whose emitSkeleton throws, compileModel returns that model (the same document, sha256 ${own.slice(0, 12)}…) and compile() throws the emitter's error; the copy planted to call the emitter from compileModel throws it there too`;
    }
    const ok = probes.length === 0;
    say(
      'MD11_COMPILE_MODEL_YIELDS_THE_MODEL_WITH_THE_EMITTER_THROWING_AND_COMPILE_IS_IT_FOLLOWED_BY_THE_EMISSION',
      ok,
      probeDetail(ok, probes, detail),
      'issue #1026: a build with no Spine pair needs a compile that does not call the Spine emitter, and the two entries must not drift — compile() is the entry and the emission, so the model a caller gets either way is one model',
    );
  }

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

  // --- MX01: every number the document spells is on the f32 or the r6 grid (#942) --
  //
  // The one machine-dependent value the Linux artifact confirmed was a full
  // double: `gallery/look`'s `/meshes/0/depth/ceiling/pitch/negative/degrees`
  // and its `p1`, `26.935130523311` built on macOS against `26.935130523311003`
  // on the Linux runner, one `Math.atan` ulp apart. Run on the tree before the
  // fold report was put on the six-decimal grid, this read 28 numbers off both
  // grids over the 19 recipes, and all 28 were that document's ceiling figures
  // (`degrees`, `p1`, `depthStep`, `stepShare`); nothing else.
  //
  // ⚠️ "On the f32 grid" is `f32(x) === x`, a fixed point of the emitter's own
  // spelling, and not `Math.fround(x) === x`: the emitter writes a float's
  // shortest name (`0.2`), not its double, so that predicate would refuse the
  // Spine file's own numbers. The third plant is that case and must stay green.
  {
    const probes: string[] = [];
    const notes: string[] = [];
    let recipes: Recipe[] = [];
    try {
      recipes = treeRecipes(ROOT, (line) => notes.push(line));
    } catch (err) {
      probes.push(`the tree's recipes could not be listed: ${(err as Error).message}`);
    }
    const docs: Array<{ name: string; doc: unknown }> = [];
    recipes.forEach((recipe, i) => {
      const dir = join(work, 'grid', String(i));
      try {
        const r = runRecipe(recipe, dir, ROOT);
        const path = join(dir, 'out', MODEL_DOCUMENT_FILE);
        if (r.exits.some((e) => e !== 0)) probes.push(`${recipe.name} exited [${r.exits.join(', ')}]; see ${dir}`);
        else if (!existsSync(path)) probes.push(`${recipe.name} wrote no ${MODEL_DOCUMENT_FILE}`);
        else docs.push({ name: recipe.name, doc: JSON.parse(readFileSync(path, 'utf8')) as unknown });
      } catch (err) {
        probes.push(`${recipe.name} could not be run: ${(err as Error).message}`);
      }
    });
    const gallery = docs.filter((d) => d.name.startsWith('gallery/')).length;
    if (gallery === 0) probes.push('no gallery recipe built a document, so the tree was not read');
    const off = docs.flatMap((d) => offDocumentGrid(d.doc).map((o) => `${d.name} ${o.path} ${JSON.stringify(o.value)}`));
    if (off.length > 0) probes.push(`${off.length} number(s) off both grids: ${off.slice(0, 12).join('; ')}${off.length > 12 ? '; …' : ''}`);
    const numbers = docs.flatMap((d) => documentNumbers(d.doc));
    const onF32 = numbers.filter((x) => f32(x) === x).length;
    const onR6 = numbers.filter((x) => Math.round(x * 1e6) / 1e6 === x).length;
    const froundRefuses = numbers.filter((x) => Math.fround(x) !== x && Math.round(x * 1e6) / 1e6 !== x).length;

    // The plants: a full double where the card found one, a full double in a record the Spine file holds,
    // and two numbers each on exactly one grid, which must not be read as off it.
    const LINUX_CEILING = 26.935130523311003;
    const F32_NAME = f32(1 / 3);
    const R6_ONLY = 1234.567891;
    const plantsRead: string[] = [];
    // What a plant adds to a document's own reading — so a plant is read the same on a tree that is already red.
    const plantedOff = (doc: unknown, path: string, x: number): Array<{ path: string; value: number }> => {
      const before = offDocumentGrid(doc);
      return offDocumentGrid(withNumberAt(doc, path, x)).filter((o) => !before.some((b) => b.path === o.path && b.value === o.value));
    };
    const ceilingAt = docs.map((d) => ({ d, path: firstNumberPath(d.doc, /\/depth\/ceiling\/pitch\/negative\/degrees$/) })).find((c) => c.path !== null);
    const boneAt = docs.map((d) => ({ d, path: firstNumberPath(d.doc, /^\/bones\/\d+\/x$/) })).find((c) => c.path !== null);
    const first = boneAt?.d;
    const boneX = boneAt?.path ?? null;
    if (ceilingAt === undefined || ceilingAt.path === null) probes.push('no document carries a pitch-negative depth ceiling, so the case the card measured has no place to be planted');
    else {
      const read = plantedOff(ceilingAt.d.doc, ceilingAt.path, LINUX_CEILING);
      if (read.length !== 1 || read[0].path !== ceilingAt.path || read[0].value !== LINUX_CEILING) probes.push(`the Linux ceiling ${LINUX_CEILING} at ${ceilingAt.d.name} ${ceilingAt.path} read ${JSON.stringify(read)}`);
      else plantsRead.push(`${LINUX_CEILING} at ${ceilingAt.d.name} ${ceilingAt.path} red naming it`);
    }
    if (first === undefined || boneX === null) probes.push('no document has a bone x to plant on');
    else {
      const sum = 0.1 + 0.2;
      const read = plantedOff(first.doc, boneX, sum);
      if (read.length !== 1 || read[0].path !== boneX) probes.push(`${sum} at ${first.name} ${boneX} read ${JSON.stringify(read)}`);
      else plantsRead.push(`${sum} at ${first.name} ${boneX} red naming it`);
      if (Math.fround(F32_NAME) === F32_NAME || Math.round(F32_NAME * 1e6) / 1e6 === F32_NAME) probes.push(`${F32_NAME} is not a float's shortest name that differs from its double, so its plant proves nothing`);
      else if (plantedOff(first.doc, boneX, F32_NAME).length !== 0) probes.push(`${F32_NAME}, f32's spelling of 1/3, was read as off grid`);
      else plantsRead.push(`${F32_NAME} (f32's name for 1/3, whose float is ${Math.fround(F32_NAME)}) green`);
      if (f32(R6_ONLY) === R6_ONLY) probes.push(`${R6_ONLY} is on the f32 grid too, so its plant proves nothing`);
      else if (plantedOff(first.doc, boneX, R6_ONLY).length !== 0) probes.push(`${R6_ONLY}, a six-decimal number no float names, was read as off grid`);
      else plantsRead.push(`${R6_ONLY} (six decimals; f32 names it ${f32(R6_ONLY)}) green`);
    }
    for (const line of notes) if (line.startsWith('HOLE')) console.log(`          ⚠️ ${line} — the documents read here are the gallery's alone.`);
    const ok = probes.length === 0;
    say(
      'MX01_EVERY_NUMBER_THE_MODEL_DOCUMENT_SPELLS_IS_ON_THE_F32_OR_THE_R6_GRID',
      ok,
      probeDetail(ok, probes, `${docs.length} document(s) built through \`tools/emit_hashes.ts\`'s recipes (${gallery} gallery, ${docs.length - gallery} fetched export(s)), ${numbers.length} number(s): ${onF32} on the f32 grid, ${onR6} on the r6 grid, 0 on neither — \`Math.fround(x) === x\` in place of \`f32(x) === x\` would have refused ${froundRefuses} of them; plants: ${plantsRead.join('; ')}`),
      'issue #942: the document is read by a second implementation on another machine, and a number on neither grid is a full double whose last digits are the platform\'s libm — the Linux runner and macOS spelled gallery/look\'s pitch ceiling one ulp apart. On a grid a one-ulp difference moves a byte only at a rounding boundary',
    );
  }

  // --- MD10: the document carries referenceScale as the Spine file is read, and readModel refuses one without it (#958) --
  {
    const probes: string[] = [];
    const { dirs, motionPath } = writeModelRecordsProbe();
    const rig = JSON.parse(readFileSync(dirs.rigPath, 'utf8')) as { skeleton: Record<string, unknown> };
    // The rig stating none, the parser's own value, and another: the model holds what spine-core reads the written header as.
    const STATED: Array<number | undefined> = [undefined, UNSTATED_REFERENCE_SCALE, UNSTATED_REFERENCE_SCALE / 2];
    const lines: string[] = [];
    let text = '';
    STATED.forEach((stated, i) => {
      const rigPath = join(dirs.dir, `scale-${i}.rig.json`);
      writeFileSync(rigPath, `${JSON.stringify({ ...rig, skeleton: { ...rig.skeleton, ...(stated === undefined ? {} : { referenceScale: stated }) } }, null, 2)}\n`);
      const label = stated === undefined ? 'stating none' : `stating ${stated}`;
      try {
        const built = compile({ rigPath, motionPath, outDir: join(dirs.dir, `out-${i}`), imagesDir: dirs.dir });
        const header = (JSON.parse(built.skeletonText) as SpineSkeletonJson).skeleton as Record<string, unknown>;
        const read = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(built.atlasText))).readSkeletonData(built.skeletonText).referenceScale;
        const doc = modelDocument(built.model, built.skeletonText, built.atlasText);
        const core = readModel(doc).referenceScale;
        const want = stated ?? UNSTATED_REFERENCE_SCALE;
        if (built.model.referenceScale !== want) probes.push(`a rig ${label}: the model holds ${built.model.referenceScale}, not ${want}`);
        if (read !== built.model.referenceScale) probes.push(`a rig ${label}: spine-core reads the header as ${read}, the model holds ${built.model.referenceScale}`);
        if (core !== built.model.referenceScale) probes.push(`a rig ${label}: readModel reads ${core}, the model holds ${built.model.referenceScale}`);
        if (('referenceScale' in header) !== (want !== UNSTATED_REFERENCE_SCALE)) probes.push(`a rig ${label}: the header ${'referenceScale' in header ? 'states' : 'omits'} referenceScale — it is omitted exactly at the parser's ${UNSTATED_REFERENCE_SCALE}`);
        lines.push(`${label}: header ${'referenceScale' in header ? `states ${String(header.referenceScale)}` : 'omits it'}, spine-core reads ${read}, the document ${core}`);
        if (stated === undefined) text = doc;
      } catch (err) {
        probes.push(`a rig ${label} did not compile: ${(err as Error).message}`);
      }
    });
    const refusals: string[] = [];
    if (text !== '') {
      const base = JSON.parse(text) as Record<string, unknown>;
      const PLANTS: Array<[string, (d: Record<string, unknown>) => void, string]> = [
        ['referenceScale left out', (d) => delete d.referenceScale, 'section "referenceScale" is missing'],
        ['referenceScale spelled as a string', (d) => (d.referenceScale = String(UNSTATED_REFERENCE_SCALE)), `referenceScale is "${UNSTATED_REFERENCE_SCALE}", not a finite number`],
        ['referenceScale null', (d) => (d.referenceScale = null), 'referenceScale is null, not a finite number'],
      ];
      for (const [label, edit, expected] of PLANTS) {
        const copy = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
        edit(copy);
        const why = coreRefusal(JSON.stringify(copy));
        if (!why.includes(expected)) probes.push(`${label}: refused with ${JSON.stringify(why.slice(0, 200))}, not naming ${JSON.stringify(expected)}`);
        else refusals.push(label);
      }
    }
    rmSync(dirs.dir, { recursive: true, force: true });
    const ok = probes.length === 0;
    say(
      'MD10_THE_DOCUMENT_CARRIES_REFERENCE_SCALE_AS_SPINE_CORE_READS_THE_HEADER_AND_READ_MODEL_REFUSES_IT_MISSING',
      ok,
      probeDetail(ok, probes, `three rigs — ${lines.join('; ')}; plants refused by name: ${refusals.join(', ')}`),
      'issue #958: a physics constraint\'s wind and gravity act over the skeleton\'s referenceScale, so the model states the number the Spine file is read as — the stated one, or the parser\'s value where the header omits it — and a document without it would leave the core to guess',
    );
  }

  // --- MD08–MD09: the document records the skeleton.json written beside it (issue #968) --
  //
  // `rigc render` poses a build through rigc's core from this document, so the
  // document has to say which Spine file it was written with: `spine.sha256`.
  // MD08 holds `build` writing the digest of the exact bytes it writes, the same
  // on two builds; MD09 holds `readModel` refusing the section missing, not hex,
  // or carrying a field it does not read, each by its path.
  let spineBuild: { out: string; text: string } | null = null;
  {
    const probes: string[] = [];
    let detail = '';
    const galleryRoot = resolve(ROOT, 'gallery');
    const name = existsSync(galleryRoot) ? readdirSync(galleryRoot).sort().find((n) => existsSync(join(galleryRoot, n, 'rig.json')) && existsSync(join(galleryRoot, n, 'motion.json'))) : undefined;
    if (name === undefined) probes.push(`no gallery rig with a rig.json and motion.json under ${galleryRoot}`);
    else {
      const outs = ['s1', 's2'].map((label) => join(work, 'spine-digest', label));
      const runs = outs.map((out) => runCli(['build', '--rig', join(galleryRoot, name, 'rig.json'), '--motion', join(galleryRoot, name, 'motion.json'), '--out', out]));
      const digests = outs.map((out, i) => {
        if (runs[i].status !== 0 || !existsSync(join(out, MODEL_DOCUMENT_FILE))) {
          probes.push(`build ${i + 1} of gallery/${name} exited ${runs[i].status} or wrote no ${MODEL_DOCUMENT_FILE}`);
          return null;
        }
        const text = readFileSync(join(out, MODEL_DOCUMENT_FILE), 'utf8');
        const recorded = (JSON.parse(text) as { spine?: { sha256?: unknown } }).spine?.sha256;
        const actual = createHash('sha256').update(readFileSync(join(out, 'skeleton.json'))).digest('hex');
        if (recorded !== actual) probes.push(`build ${i + 1}: the document records ${JSON.stringify(recorded)} and skeleton.json beside it hashes to ${actual}`);
        if (Object.keys(JSON.parse(text) as object).at(-1) !== 'spine') probes.push(`build ${i + 1}: spine is not the document's last section`);
        if (i === 0) spineBuild = { out, text };
        return recorded;
      });
      if (digests[0] !== digests[1]) probes.push(`two builds recorded ${JSON.stringify(digests)}`);
      if (readModel(readFileSync(join(outs[0], MODEL_DOCUMENT_FILE), 'utf8')).spine.sha256 !== digests[0]) probes.push('readModel does not carry the recorded digest');
      detail = `gallery/${name}, built twice: both documents end in spine.sha256 ${String(digests[0]).slice(0, 12)}…, the SHA-256 of the skeleton.json each build wrote beside it, and readModel carries it`;
    }
    const ok = probes.length === 0;
    say(
      'MD08_THE_DOCUMENT_RECORDS_THE_SHA256_OF_THE_SKELETON_JSON_BUILD_WROTE_BESIDE_IT',
      ok,
      probeDetail(ok, probes, detail),
      'issue #968: the render poses a build from its document, and a skeleton.json edited after the build and left beside it was drawn from the document — the build\'s rig, not the file named. The digest is what lets the render tell',
    );
  }
  {
    const probes: string[] = [];
    const read: string[] = [];
    const built = spineBuild as { out: string; text: string } | null;
    if (built === null) probes.push('MD08 built no document to plant');
    else {
      const doc = JSON.parse(built.text) as Record<string, unknown>;
      const refusal = (label: string, edit: (d: Record<string, unknown>) => void, want: string): void => {
        const copy = JSON.parse(JSON.stringify(doc)) as Record<string, unknown>;
        edit(copy);
        try {
          readModel(JSON.stringify(copy));
          probes.push(`${label}: read without a refusal`);
        } catch (err) {
          const msg = (err as Error).message;
          if (!(err instanceof CoreInputError) || !msg.includes(want)) probes.push(`${label}: refused as ${JSON.stringify(msg.slice(0, 200))}, not naming ${JSON.stringify(want)}`);
          else read.push(label);
        }
      };
      refusal('the section removed', (d) => delete d.spine, 'section "spine" is missing');
      refusal('the digest in capitals', (d) => (d.spine = { sha256: (doc.spine as { sha256: string }).sha256.toUpperCase() }), 'spine.sha256 is');
      refusal('the digest one digit short', (d) => (d.spine = { sha256: (doc.spine as { sha256: string }).sha256.slice(1) }), 'not 64 lowercase hex digits');
      refusal('the digest absent', (d) => (d.spine = {}), 'spine.sha256 is absent');
      refusal('a second field', (d) => (d.spine = { ...(doc.spine as object), file: 'skeleton.json' }), 'spine: field "file" is not one this reader knows');
      refusal('a string for the section', (d) => (d.spine = 'x'), 'spine is "x"');
      try {
        readModel(built.text);
      } catch (err) {
        probes.push(`the unplanted document was refused: ${(err as Error).message.slice(0, 200)}`);
      }
    }
    const ok = probes.length === 0 && read.length === 6;
    say(
      'MD09_READMODEL_REFUSES_A_SPINE_DIGEST_MISSING_MALFORMED_OR_WITH_A_FIELD_IT_DOES_NOT_READ_BY_PATH',
      ok,
      probeDetail(ok, probes, `the unplanted document read; refused by path: ${read.join(', ')}`),
      'a digest the reader accepted in any spelling would be a binding the render could not trust, and a missing one would have to be read as "any file" — the silence the digest exists to remove',
    );
  }

  // MD12: compare the public spelling with the compiler helper, the compiled
  // bone coordinates and literal expectations. The spec parser refuses overflow.
  {
    const max = 2 ** 128 - 2 ** 104;
    const overflowTie = 2 ** 128 - 2 ** 103;
    const rows: ReadonlyArray<readonly [string, number, number]> = [
      ['decimal tie, positive', 1897.40625, 1897.4062],
      ['decimal tie, negative', -1.62890625, -1.6289062],
      ['binary tie, lower even', 1 + 2 ** -24, 1],
      ['binary tie, upper even', 1 + 3 * 2 ** -24, 1.0000002],
      ['positive zero', 0, 0],
      ['negative zero', -0, 0],
      ['negative underflow tie', -(2 ** -150), 0],
      ['smallest subnormal', 2 ** -149, 1e-45],
      ['negative subnormal', -(2 ** -149), -1e-45],
      ['largest subnormal', 2 ** -126 - 2 ** -149, 1.1754942e-38],
      ['smallest normal', 2 ** -126, 1.1754944e-38],
      ['maximum finite', max, 3.4028235e38],
      ['above maximum finite, rounds back', max + 2 ** 102, 3.4028235e38],
      ['overflow tie', overflowTie, Infinity],
      ['above overflow tie', overflowTie + 2 ** 102, Infinity],
      ['negative overflow tie', -overflowTie, -Infinity],
    ];
    const faults: string[] = [];
    const accepted = rows.filter(([, , expected]) => Number.isFinite(expected));
    let compiled = 0;
    let refused = 0;
    for (const [label, input, expected] of rows) {
      const actual = entryF32(input);
      if (!Object.is(actual, f32(input)) || !Object.is(actual, expected)) {
        faults.push(`${label}: public f32 returned ${String(actual)}, compiler f32 returned ${String(f32(input))}, expected ${String(expected)}`);
      }
    }
    const rigPath = join(work, 'float32.rig.json');
    const motionPath = join(work, 'float32.motion.json');
    const opts = { rigPath, motionPath, outDir: work };
    writeFileSync(motionPath, '{"spec":"rigc-motion/1","archetype":"float32","cut":"float32","easings":{},"animations":{}}');
    const compileValues = (inputs: readonly number[]): ReturnType<typeof compileModel> => {
      // Preserve the authored -0 through the JSON parser.
      const bones = inputs.map((value, i) => `{"name":"probe_${i}","parent":"root","x":${Object.is(value, -0) ? '-0' : value}}`);
      writeFileSync(rigPath, `{"spec":"rigc-rig/1","name":"float32","skeleton":{"width":64,"height":64},"bones":[{"name":"root"},${bones.join(',')}],"slots":[],"skins":{"default":{}}}`);
      return compileModel(opts);
    };
    try {
      const { model } = compileValues(accepted.map(([, input]) => input));
      for (const [i, [label, input]] of accepted.entries()) {
        const x = model.bones.find((bone) => bone.name === `probe_${i}`)?.x;
        if (Object.is(x, entryF32(input))) compiled++;
        else faults.push(`${label}: compiler emitted ${String(x)}, expected ${String(entryF32(input))}`);
      }
    } catch (error) {
      faults.push(`finite rig inputs were refused: ${String(error)}`);
    }
    for (const [label, input, expected] of rows) {
      if (Number.isFinite(expected)) continue;
      try {
        compileValues([input]);
        faults.push(`${label}: the compiler accepted overflow`);
      } catch (error) {
        if (error instanceof CompileError && error.code === 'CE_KEYS_NUMBER_FLOAT32_FINITE') refused++;
        else faults.push(`${label}: unexpected refusal ${String(error)}`);
      }
    }
    const ok = faults.length === 0;
    say('MD12_BROWSER_F32_MATCHES_COMPILER_AT_TIES_AND_FLOAT32_LIMITS', ok,
      probeDetail(ok, faults, `${rows.length} public/compiler f32 readings match literal expectations; ${compiled} compiled bone coordinates match; ${refused} overflowing rig inputs refused by name`),
      'issue #1795: a browser writer can share the compiler decimal rule, including exact ties, signed zero, subnormals, and the finite-to-infinite boundary');
  }

  probe.done();
  rmSync(work, { recursive: true, force: true });
  return { failures: bad, gateHole };
}

export { runModelDocumentSuite };
