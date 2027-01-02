import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { compileModel, CompileError, f32 } from '../../../src/compile.ts';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import { ordered, plain } from '../../../src/model/values.ts';
import { type Recipe, treeRecipes, runRecipe } from '../../../tools/emit_hashes.ts';
import { f32 as entryF32 } from '../../../src/core/entry.ts';
import { ROOT } from '../../support/root.ts';
import type { Say } from './compilation.ts';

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

export function checkDocumentGrid(say: Say, work: string, reportCorpusHoles: (notes: string[]) => void): void {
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
    reportCorpusHoles(notes);
    const ok = probes.length === 0;
    say(
      'MX01_EVERY_NUMBER_THE_MODEL_DOCUMENT_SPELLS_IS_ON_THE_F32_OR_THE_R6_GRID',
      ok,
      probeDetail(ok, probes, `${docs.length} document(s) built through \`tools/emit_hashes.ts\`'s recipes (${gallery} gallery, ${docs.length - gallery} fetched export(s)), ${numbers.length} number(s): ${onF32} on the f32 grid, ${onR6} on the r6 grid, 0 on neither — \`Math.fround(x) === x\` in place of \`f32(x) === x\` would have refused ${froundRefuses} of them; plants: ${plantsRead.join('; ')}`),
      'issue #942: the document is read by a second implementation on another machine, and a number on neither grid is a full double whose last digits are the platform\'s libm — the Linux runner and macOS spelled gallery/look\'s pitch ceiling one ulp apart. On a grid a one-ulp difference moves a byte only at a rounding boundary',
    );
  }
}

export function checkFloat32(say: Say, work: string): void {
  // MD12: compare the public spelling with the compiler helper, the compiled
  // bone coordinates and literal expectations. The spec parser refuses overflow.
  {
    const max = 2 ** 128 - 2 ** 104;
    const overflowTie = 2 ** 128 - 2 ** 103;
    const rows: ReadonlyArray<readonly [string, number, number]> = [
      ['decimal tie, positive', 1897.40625, 1897.4062],
      ['decimal tie, negative', -1.62890625, -1.6289062],
      ['decimal tie, round up to even', 1897.46875, 1897.4688],
      ['twelve decimal places', 1.2345678e-5, 1.2345678e-5],
      ['thirteen decimal places', 1.1111111e-6, 1.1111111e-6],
      ['asymmetric interval', 2 ** -96, 1.2621775e-29],
      ['last consecutive integer', 2 ** 24, 2 ** 24],
      ['integer with a shorter decimal', 33554448, 33554450],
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
  {
    const faults: string[] = [];
    const parsedProto = JSON.parse('{"__proto__":{"polluted":true},"a":1}') as Record<string, unknown>;
    const plainOut = plain(parsedProto, 'proto') as Record<string, unknown>;
    if (!Object.hasOwn(plainOut, '__proto__') || Object.getPrototypeOf(plainOut) !== Object.prototype || 'polluted' in plainOut) {
      faults.push(`plain() lost own __proto__ or mutated prototype: ${JSON.stringify(plainOut)}`);
    }
    const inherited = Object.create({ marker: 42 }) as Record<string, unknown>;
    const orderedOut = ordered(inherited, ['marker'], 'inherited');
    if (Object.hasOwn(orderedOut, 'marker')) {
      faults.push(`ordered() copied inherited field: ${JSON.stringify(orderedOut)}`);
    }
    const ok = faults.length === 0;
    say(
      'MD16_MODEL_VALUES_PRESERVE_OWN_PROTO_AND_IGNORE_INHERITED_KEYS',
      ok,
      probeDetail(ok, faults, 'plain() keeps own __proto__ without mutating prototype; ordered() ignores inherited properties'),
      'plain object assignment to __proto__ corrupts the output prototype and drops the data key',
    );
  }
}
