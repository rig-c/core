/**
 * Running recipes, collecting render/extra outputs, and hashing files.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { isRenderRunRecord } from '../../src/cli/run_stamp.ts';
import {
  BACKGROUND,
  candidatePosers,
  loadPosable,
  PROTOCOL_FPS,
  renderFrame,
  sampleAll,
  sampleSetupPose,
  throughPoser,
  viewportOfSize,
  type FramesSidecar,
} from '../../src/render.ts';
import { runRecipe, TREE_ROOT, type Recipe } from '../emit_hashes.ts';
import { pixelHash } from './format.ts';
import {
  byCodeUnit,
  RENDER_COMMAND,
  RENDER_HASHES_SPEC,
  type Framing,
  type RenderFile,
  type RenderHashesDocument,
  type RenderRow,
} from './types.ts';

const CLI = join(TREE_ROOT, 'cli.ts');

/** Every regular file under `dir` but the render receipt at its root, relative, `/`-separated, in code-unit order. */
export function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  const walk = (at: string): void => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const full = join(at, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isSymbolicLink() || !entry.isFile()) continue;
      else if (!isRenderRunRecord(relative(dir, full).split(sep).join('/'))) out.push(relative(dir, full).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort(byCodeUnit);
}

function hashed(dir: string, prefix: string): RenderFile[] {
  return filesUnder(dir).map((path): RenderFile => {
    const bytes = readFileSync(join(dir, path));
    const file: RenderFile = { path: `${prefix}/${path}`, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
    return path.endsWith('.png') ? { ...file, pixels: pixelHash(bytes) } : file;
  });
}

/**
 * What the CLI does not write, posed in this process through `src/render.ts`
 * over the viewport the CLI framed.
 */
function writeExtras(out: string, framing: Framing, extra: string): string {
  const { data, pages } = loadPosable(join(out, 'skeleton.json'), join(out, 'skeleton.atlas'), out);
  const viewport = viewportOfSize(framing.x, framing.y, framing.width, framing.height, framing.scale, framing.pixelWidth, framing.pixelHeight);
  // The poser `rigc render` chose for the same input (issue #968), by the same
  // rule, so the extras measure what the CLI's frames were drawn through.
  const posed = throughPoser(candidatePosers(data, join(out, 'skeleton.json'), join(out, 'skeleton.atlas'), undefined), (poser) => {
    const setup = sampleSetupPose(poser, { bones: true });
    return { setup, all: sampleAll(poser, PROTOCOL_FPS, { bones: true }) };
  });
  const { setup, all } = posed.value;
  mkdirSync(join(extra, 'bones'), { recursive: true });
  renderFrame(setup[0], pages, viewport, BACKGROUND).writePng(join(extra, 'setup.png'));
  const sets = new Map<string, typeof setup>([['setup-pose', setup], ...all]);
  for (const [name, frames] of sets) {
    const lines = frames.map((f) => JSON.stringify({ index: f.index, time: f.time, bones: f.bones ?? null }));
    // A set name is an animation name, which may hold any character; the
    // file name is its UTF-8 bytes in hex, so no two names collide.
    const file = name === 'setup-pose' ? 'setup-pose' : `animation-${Buffer.from(name, 'utf8').toString('hex')}`;
    writeFileSync(join(extra, 'bones', `${file}.jsonl`), `${lines.join('\n')}\n`);
  }
  return posed.note;
}

function resolveArg(arg: string, work: string, out: string): string {
  return arg.replace(/\{\{(work|out)\}\}/g, (_match, key: string) => (key === 'work' ? work : out));
}

/** One recipe into `work`, which must not exist yet: build, render, extras, hash. */
export function renderRow(recipe: Recipe, work: string, root: string): RenderRow {
  const built = runRecipe(recipe, work, root);
  const row: RenderRow = { name: recipe.name, stage: recipe.stage, commands: recipe.commands, exits: built.exits, renderExit: null, framing: null, files: [] };
  if (built.exits.length !== recipe.commands.length || built.exits.some((e) => e !== 0)) return row;
  const out = join(work, 'out');
  const args = RENDER_COMMAND.map((arg) => resolveArg(arg, work, out));
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd: work, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const spawnErr = result.error !== undefined ? `\n--- spawn error ---\n${result.error.message}` : '';
  writeFileSync(join(work, 'log-render.txt'), `$ rigc ${args.join(' ')}\n${result.stdout ?? ''}\n--- stderr ---\n${result.stderr ?? ''}${spawnErr}`);
  row.renderExit = result.status;
  const renderDir = join(work, 'render');
  const sidecar = join(renderDir, 'frames.json');
  if (result.status === 0) {
    if (!existsSync(sidecar)) {
      throw new Error(`recipe ${JSON.stringify(recipe.name)}: \`rigc render\` exited 0 without writing frames.json`);
    }
    try {
      const parsed = JSON.parse(readFileSync(sidecar, 'utf8')) as Partial<FramesSidecar>;
      const viewport = parsed.viewport;
      if (viewport === undefined || typeof viewport !== 'object' || viewport === null) {
        throw new Error('frames.json has no viewport object');
      }
      row.framing = {
        x: viewport.x,
        y: viewport.y,
        width: viewport.width,
        height: viewport.height,
        scale: viewport.scale,
        pixelWidth: viewport.pixelWidth,
        pixelHeight: viewport.pixelHeight,
      };
      const note = writeExtras(out, row.framing, join(work, 'extra'));
      writeFileSync(join(work, 'log-extra.txt'), `poser ${note}\n`);
    } catch (err) {
      throw new Error(`recipe ${JSON.stringify(recipe.name)}: \`rigc render\` exited 0 and posing it again in this process threw — ${(err as Error).message}`);
    }
  }
  row.files = [...hashed(renderDir, 'render'), ...hashed(join(work, 'extra'), 'extra')];
  return row;
}

/** Every recipe, each in `<work>/<NNN>` (name order), into one document. */
export function renderRows(recipes: readonly Recipe[], work: string, root: string, progress: (line: string) => void): RenderHashesDocument {
  const width = String(recipes.length).length;
  const rows = [...recipes]
    .sort((a, b) => byCodeUnit(a.name, b.name))
    .map((recipe, i) => {
      const r = renderRow(recipe, join(work, String(i).padStart(width, '0')), root);
      const code = r.exits.find((e) => e !== 0);
      progress(`  build ${code === undefined ? 0 : code}  render ${r.renderExit === null ? '-' : r.renderExit}  ${String(r.files.length).padStart(4)} file(s)  ${r.name}`);
      return r;
    });
  return { spec: RENDER_HASHES_SPEC, render: [...RENDER_COMMAND], recipes: rows };
}
