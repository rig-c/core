/**
 * CLI entrypoint and recipe batch runner for `tools/pack_anchor.ts`.
 */
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { POLYPACK_GAIN_SEED, POLYPACK_SEED, polypackShapes, writePolypackInputs } from '../../fixtures/polypack_shapes.ts';
import { DEFAULT_PAGE_SIZE, DEFAULT_PADDING } from '../../src/atlas.ts';
import { CompileError } from '../../src/errors.ts';
import { buildRecipes } from '../core_gate.ts';
import { HashesInputError, readRecipes, treeRecipes, TREE_ROOT, type Recipe } from '../emit_hashes.ts';
import { readKeepWork, WorkDirectory } from '../work_dir.ts';
import { inputsOfBuild, readRegionSet } from './inputs.ts';
import { measuredRow, refusedRow, tracedRow } from './measure.ts';
import { anchorTable, anchorText } from './report.ts';
import { AnchorInputError, type AnchorRow } from './types.ts';

function parseFlags(args: readonly string[], known: readonly string[], repeatable: readonly string[]): Map<string, string[]> {
  const flags = new Map<string, string[]>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!known.includes(arg)) throw new AnchorInputError(`unknown argument ${arg}; this command takes ${known.join(', ')}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) throw new AnchorInputError(`${arg} needs a value`);
    if (flags.has(arg) && !repeatable.includes(arg)) throw new AnchorInputError(`${arg} given twice`);
    flags.set(arg, [...(flags.get(arg) ?? []), value]);
    i++;
  }
  return flags;
}

function positiveInt(flag: string, value: string | undefined, fallback: number, min: number): number {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) {
    throw new AnchorInputError(`${flag} must be an integer of at least ${min}, got ${JSON.stringify(value)}`);
  }
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min) {
    throw new AnchorInputError(`${flag} must be an integer of at least ${min}, got ${JSON.stringify(value)}`);
  }
  return n;
}

/** Every recipe built into `work` and measured, in name order. */
export function recipeRows(
  recipes: readonly Recipe[],
  work: string,
  root: string,
  padding: number,
  pageSize: number,
  progress: (line: string) => void = () => {},
  refusals: 'row' | 'throw' = 'row',
  traceTolerance: number | null = null,
): AnchorRow[] {
  const built = buildRecipes(recipes, join(work, 'build'), root, progress);
  return built.map((b, i) => {
    if (b.exits.some((e) => e !== 0)) return refusedRow(b.name, `the build chain exited ${JSON.stringify(b.exits)}`);
    let lifted: ReturnType<typeof inputsOfBuild>;
    try {
      lifted = inputsOfBuild(b.out, join(work, 'lift', String(i).padStart(3, '0')));
    } catch (err) {
      if (
        err instanceof AnchorInputError ||
        err instanceof CompileError ||
        err instanceof SyntaxError ||
        (err instanceof Error && err.name === 'NotAPngError')
      ) {
        return refusedRow(b.name, err.message);
      }
      throw err;
    }
    const row = measuredRow(b.name, () => lifted.inputs, padding, pageSize, lifted.duplicates, refusals);
    if (traceTolerance === null || row.refused !== null) return row;
    return { ...row, traced: tracedRow(b.name, lifted.inputs, lifted.skeletonText, lifted.scales, traceTolerance, padding, pageSize, progress) };
  });
}

/** The command; returns the exit code. */
export function anchorMain(argv: readonly string[], print: (line: string) => void = console.log, warn: (line: string) => void = console.error, refusals: 'row' | 'throw' = 'row'): number {
  const scope = new WorkDirectory('pack_anchor');
  try {
    const { argv: args, keep } = readKeepWork(argv, [], (m) => new AnchorInputError(m));
    const flags = parseFlags(args, ['--recipes', '--root', '--regions', '--seeds', '--padding', '--page-size', '--work', '--json', '--trace-regions'], ['--regions']);
    const one = (flag: string): string | undefined => flags.get(flag)?.[0];
    const root = resolve(one('--root') ?? TREE_ROOT);
    if (!existsSync(root) || !statSync(root).isDirectory()) throw new AnchorInputError(`--root ${root} is not a directory`);
    const padding = positiveInt('--padding', one('--padding'), DEFAULT_PADDING, 0);
    const pageSize = positiveInt('--page-size', one('--page-size'), DEFAULT_PAGE_SIZE, 1);
    const traceText = one('--trace-regions');
    const traceTolerance = traceText === undefined ? null : Number(traceText);
    if (traceTolerance !== null && !(Number.isFinite(traceTolerance) && traceTolerance > 0)) {
      throw new AnchorInputError(
        `--trace-regions takes the contour mesher's simplification tolerance in pixels, a positive number, got ${JSON.stringify(traceText)} — ` +
          'the contour generator has no default tolerance (its "tolerance" is required) and the mesher refuses 0; tolerance 0 is the traced:0 column, which every run prints',
      );
    }
    const named = one('--recipes');
    const regionSets = flags.get('--regions') ?? [];
    const seedText = one('--seeds');
    const seeds =
      seedText === undefined
        ? named === undefined && regionSets.length === 0
          ? [POLYPACK_SEED, POLYPACK_GAIN_SEED]
          : []
        : seedText.split(',').map((t) => {
            const trimmed = t.trim();
            if (!/^-?\d+$/.test(trimmed)) throw new AnchorInputError(`--seeds takes whole numbers separated by commas, got ${JSON.stringify(t)}`);
            const n = Number(trimmed);
            if (!Number.isSafeInteger(n)) throw new AnchorInputError(`--seeds takes whole numbers separated by commas, got ${JSON.stringify(t)}`);
            return n;
          });
    const recipes: Recipe[] = named !== undefined ? readRecipes(named) : regionSets.length === 0 && seedText === undefined ? treeRecipes(root, warn) : [];
    const sets = regionSets.map((path) => ({ path, shapes: readRegionSet(path) }));
    const workFlag = one('--work');
    const work = scope.open(workFlag, keep, 'rigc-pack-anchor-', (m) => new AnchorInputError(m), 'set');
    warn(`pack_anchor: ${seeds.length} seed(s), ${sets.length} region set(s), ${recipes.length} recipe(s), padding ${padding}, page size ${pageSize}, work directory ${work}`);
    const started = performance.now();
    const rows: AnchorRow[] = [];
    for (const seed of seeds) rows.push(measuredRow(`seed ${seed}`, () => writePolypackInputs(join(work, 'seeds', String(seed)), polypackShapes(seed)), padding, pageSize, 0, refusals));
    sets.forEach(({ shapes }, i) => rows.push(measuredRow(`regions ${i + 1} (${shapes.length} regions)`, () => writePolypackInputs(join(work, 'regions', String(i)), shapes), padding, pageSize, 0, refusals)));
    if (recipes.length > 0) rows.push(...recipeRows(recipes, work, root, padding, pageSize, warn, refusals, traceTolerance));
    for (const line of anchorTable(rows)) print(line);
    const json = one('--json');
    if (json !== undefined) writeFileSync(json, anchorText(rows));
    const refused = rows.filter((r) => r.refused !== null);
    for (const r of refused) warn(`pack_anchor: ${r.name} REFUSED — ${r.refused}`);
    warn(`pack_anchor: wall time ${((performance.now() - started) / 1000).toFixed(1)} s`);
    if (refused.length === rows.length) {
      warn(`pack_anchor: no set measured — ${rows.length} refused`);
      return 2;
    }
    return 0;
  } catch (err) {
    if (err instanceof AnchorInputError || err instanceof HashesInputError) {
      warn(`pack_anchor: ${err.message}`);
      return 2;
    }
    throw err;
  } finally {
    scope.close(warn);
  }
}
