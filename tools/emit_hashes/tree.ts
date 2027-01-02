/**
 * Generating recipes from the checkout's `gallery/` and `examples/` trees.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WorkDirectory } from '../work_dir.ts';
import { runRecipe } from './run.ts';
import { byCodeUnit, HashesInputError, type Recipe } from './types.ts';

/** A README's shell lines with `\` continuations joined, fenced or not. */
function joinedLines(text: string): string[] {
  const out: string[] = [];
  let pending = '';
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (line.endsWith('\\')) {
      pending += `${line.slice(0, -1)} `;
      continue;
    }
    out.push(pending + line);
    pending = '';
  }
  if (pending !== '') out.push(pending);
  return out;
}

function tokens(line: string): string[] {
  const hash = line.search(/\s#\s/);
  return (hash < 0 ? line : line.slice(0, hash)).trim().split(/\s+/);
}

/**
 * The `build` a gallery example's README states, as a recipe; `finding` is
 * set when the README states none and the gallery index's form was used.
 */
export function galleryRecipe(root: string, name: string): { recipe: Recipe; finding: string | null } {
  const dir = `gallery/${name}`;
  const own = existsSync(join(root, dir, 'README.md')) ? readFileSync(join(root, dir, 'README.md'), 'utf8') : '';
  const isOwn = (t: string[]): boolean => {
    const rigAt = t.indexOf('--rig');
    return t[0] === 'bun' && t[1] === 'cli.ts' && t[2] === 'build' && rigAt >= 0 && t[rigAt + 1] === `${dir}/rig.json`;
  };
  let stated = joinedLines(own).map(tokens).find(isOwn);
  let finding: string | null = null;
  if (stated === undefined) {
    const indexPath = join(root, 'gallery/README.md');
    if (!existsSync(indexPath)) throw new HashesInputError(`neither ${dir}/README.md nor gallery/README.md exists under ${root}`);
    const index = readFileSync(indexPath, 'utf8');
    stated = joinedLines(index)
      .map((l) => tokens(l.split('<name>').join(name)))
      .find(isOwn);
    finding = `${dir}/README.md states no \`bun cli.ts build --rig ${dir}/rig.json\` line; the recipe takes gallery/README.md's form`;
    if (stated === undefined) throw new HashesInputError(`neither ${dir}/README.md nor gallery/README.md states a build for ${dir}`);
  }
  const args = stated.slice(2);
  const outAt = args.indexOf('--out');
  if (outAt < 0 || outAt + 1 >= args.length) throw new HashesInputError(`${dir}: the stated build has no --out value`);
  const command = args.map((arg, i) => (i === outAt + 1 ? '{{out}}' : arg.startsWith(`${dir}/`) ? `{{work}}/${arg}` : arg));
  return { recipe: { name: dir, stage: [{ from: dir, to: dir }], commands: [command] }, finding };
}

function exportRecipe(name: string, dir: string, file: string, pack: string): Recipe {
  return {
    name,
    stage: [{ from: dir, to: 'export' }],
    commands: [
      ['ingest', `{{work}}/export/${file}`, '--art', 'none', '--out', '{{work}}/specs'],
      ['build', '--rig', '{{work}}/specs/rig.json', '--motion', '{{work}}/specs/motion.json', '--atlas-in', `{{work}}/export/${pack}`, '--out', '{{out}}'],
    ],
  };
}

/** Every recipe this tree's corpora carry, and what stderr has to say about them. */
export function treeRecipes(root: string, note: (line: string) => void): Recipe[] {
  const recipes: Recipe[] = [];
  const examples = join(root, 'examples');
  // The trial builds' directory is this function's own and is removed however it ends (issue #1140).
  const trialScope = new WorkDirectory('emit_hashes');
  let trial: string | null = null;
  try {
    if (!existsSync(examples)) {
      note(`HOLE: no ${examples} — run \`bun run fetch-examples\`; the editor exports are not in these recipes`);
    } else {
      for (const ex of readdirSync(examples).sort(byCodeUnit)) {
        const dir = `examples/${ex}/export`;
        if (!existsSync(join(root, dir))) continue;
        const files = readdirSync(join(root, dir)).sort(byCodeUnit);
        const packs = files.filter((f) => f.endsWith('.atlas'));
        for (const file of files.filter((f) => f.endsWith('.json'))) {
          const name = `examples/${ex}/${file}`;
          if (packs.length === 0) {
            note(`FINDING: ${name} has no .atlas beside it; no recipe written`);
            continue;
          }
          if (packs.length === 1) {
            recipes.push(exportRecipe(name, dir, file, packs[0]));
            continue;
          }
          trial ??= trialScope.open(undefined, false, 'rigc-emit-hashes-trial-', (m) => new HashesInputError(m));
          const trialDir = trial;
          const green = packs.find((pack, i) => {
            const r = runRecipe(exportRecipe(name, dir, file, pack), join(trialDir, `${recipes.length}-${i}`), root);
            return r.exits.length === 2 && r.exits.every((e) => e === 0);
          });
          if (green !== undefined) {
            note(`  ${name}: ${packs.length} packs beside it; ${green} is the first whose chain exits 0`);
            recipes.push(exportRecipe(name, dir, file, green));
          } else {
            note(`FINDING: ${name}: none of ${packs.join(', ')} builds green; each is written as its own recipe`);
            for (const pack of packs) recipes.push(exportRecipe(`${name} [${pack}]`, dir, file, pack));
          }
        }
      }
    }
  } finally {
    trialScope.close(note);
  }
  recipes.push(...galleryRecipes(root, note));
  return recipes.sort((a, b) => byCodeUnit(a.name, b.name));
}

/** Every `gallery/<name>/` with a `rig.json`, as `galleryRecipe` states it — the tracked base's recipes. */
export function galleryRecipes(root: string, note: (line: string) => void): Recipe[] {
  const recipes: Recipe[] = [];
  const gallery = join(root, 'gallery');
  if (!existsSync(gallery)) throw new HashesInputError(`no gallery at ${gallery}`);
  for (const name of readdirSync(gallery).sort(byCodeUnit)) {
    if (!existsSync(join(gallery, name, 'rig.json'))) continue;
    const { recipe, finding } = galleryRecipe(root, name);
    if (finding !== null) note(`FINDING: ${finding}`);
    recipes.push(recipe);
  }
  if (recipes.length === 0) throw new HashesInputError(`no gallery/<name>/rig.json under ${root}`);
  return recipes.sort((a, b) => byCodeUnit(a.name, b.name));
}
