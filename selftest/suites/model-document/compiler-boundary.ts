import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { codeOnly } from '../../support/code-only.ts';
import { trackedFiles } from '../../support/tracked-paths.ts';
import { ROOT } from '../../support/root.ts';
import type { Say } from './compilation.ts';

/** The Spine type names `src/types/spine.ts` exports — every `export interface` or `export type` spelled `Spine` + a capital. */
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

export function checkCompilerBoundary(say: Say): void {
  // --- MD02: the compiler names no Spine shape and makes one emitter call (#379) --
  {
    const probes: string[] = [];
    const root = ROOT;
    const typesText = readFileSync(join(root, 'src', 'types', 'spine.ts'), 'utf8');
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
    // Compiler modules carry the word in coordinate helpers, so a bare-prefix scan would be red.
    const bare = [...sources.values()].reduce((total, text) => total + (codeOnly(text).match(/Spine[A-Z]\w*/g) ?? []).length, 0);
    if (bare === 0) probes.push('the compiler carries no `Spine[A-Z]` run at all, so the whole-identifier half of this scan is untested');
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
      probeDetail(ok, probes, `\`src/compile.ts\` and its ${sources.size - 1} tracked submodule(s), comments aside, name none of the ${names.length} \`Spine*\` types \`src/types/spine.ts\` exports (the allowed set is empty — the entry it imports, \`emitSkeleton\`, is not one of them) and only the entry calls \`emitSkeleton\`, once; its ${bare} bare \`Spine[A-Z]\` run(s) are coordinate helpers, not types; \`emitSkeleton\` calls ${EMIT_SKELETON_CALLS.join(', ')} once each; each of ${plants.length + modulePlants.length} plants raises exactly its own problem`),
      'issue #379, made a control by #922: CLAUDE.md requires `compile.ts` to stay independent of the runtime so the compiler and the gate do not check each other\'s assumptions, and step 1 of #380 makes the stronger half checkable — the compiler builds the model and names no Spine shape; one call hands it to the emitter',
    );
  }

  // --- MD03: the modules that name a Spine type, measured and held ---------
  {
    const probes: string[] = [];
    const root = ROOT;
    const names = spineTypeNames(readFileSync(join(root, 'src', 'types', 'spine.ts'), 'utf8'));
    // Measured on the tree #922 landed on, and held: the emitter writes Spine data, and chainfit reads a
    // skeleton file as Spine data. `src/types.ts` and `src/types/spine.ts` declare/re-export them and are not importers.
    const EXPECTED = ['src/chainfit.ts', 'src/emit_spine.ts'];
    // A facade must not hide a shape import. Scan every tracked implementation
    // and plant once in each directory, even when the directory is new.
    const modules = trackedFiles(root).filter((rel) => rel.startsWith('src/') && rel.endsWith('.ts') && rel !== 'src/types.ts' && rel !== 'src/types/spine.ts');
    const texts = new Map(modules.map((rel) => [rel, readFileSync(join(root, rel), 'utf8')] as const));
    const importers = (population: ReadonlyMap<string, string>): string[] => [...population].filter(([, text]) => spineNamesIn(text, names).length > 0).map(([rel]) => rel).sort();
    const found = importers(texts);
    if (JSON.stringify(found) !== JSON.stringify(EXPECTED)) probes.push(`the modules naming a Spine type are [${found.join(', ')}], not [${EXPECTED.join(', ')}]`);
    for (const rel of ['src/model.ts', 'src/compile.ts']) if (!texts.has(rel)) probes.push(`${rel} is not in the tracked population this reads`);
    const planted = new Map(texts);
    planted.set('src/model.ts', `${texts.get('src/model.ts') ?? ''}\nexport type Back = SpineSequence;\n`);
    if (JSON.stringify(importers(planted)) === JSON.stringify(found)) probes.push('a model.ts naming SpineSequence did not join the set');
    const representatives = new Map(modules.map((rel) => [rel.slice(0, rel.lastIndexOf('/')), rel]));
    for (const dir of ['model', 'core/animation', 'core/raw', 'types', 'render', 'core/index', 'emit_spine', 'core/clipping', 'core/constraints_slider', 'repack', 'cli/repack', 'cli/shared/commands', 'passthrough', 'whirl', 'cli/build_command', 'overlaps', 'stop', 'pose/placement', 'compile/texture-attachments']) {
      if (!representatives.has(`src/${dir}`)) probes.push(`no tracked implementation under src/${dir}/`);
    }
    for (const member of representatives.values()) {
      const changed = new Map([[member, `${texts.get(member)}\nexport type Back = SpineSequence;\n`]]);
      if (!importers(changed).includes(member)) probes.push(`a SpineSequence in ${member} was missed`);
    }
    const commented = new Map(texts);
    commented.set('src/model.ts', `${texts.get('src/model.ts') ?? ''}\n// SpineSequence, in a comment\n`);
    if (JSON.stringify(importers(commented)) !== JSON.stringify(found)) probes.push('a comment naming SpineSequence joined the set');
    const ok = probes.length === 0;
    say(
      'MD03_THE_MODULES_NAMING_A_SPINE_TYPE_ARE_THE_EMITTER_AND_THE_ONE_READER_MEASURED',
      ok,
      probeDetail(ok, probes, `${modules.length} tracked top-level and extracted module(s) besides types.ts and types/spine.ts; the ones naming any of ${names.length} Spine types are [${found.join(', ')}] — emit_spine.ts writes Spine data, chainfit.ts reads a skeleton file as it; model.ts and a member of each extracted directory naming one join the set, a comment naming one does not`),
      'issue #922\'s second half: the model is to be read by a core that is not Spine\'s, so which modules speak Spine is a set to hold rather than a sentence — measured, it is not the six the brief listed; validate, render, deformmeasure, ingest and diff read Spine data through spine-core or as plain JSON and name none of these types',
    );
  }
}
