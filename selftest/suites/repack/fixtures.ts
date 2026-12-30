import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, copyFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../support/root.ts';
import { runCli } from '../../support/run-cli.ts';
import { tempCensus, tempGrowth } from '../../support/temp-observation.ts';
import { parseAtlasText, extractRegion } from '../../../src/atlas.ts';
import { Plate, readPlate } from '../../../tools/plate.ts';

/** One `rigc repack` (or any `bun <argv>`) in a child of its own, with a private `TMPDIR` under `parent`, as a caller runs it: both streams, and what it left in `tmpdir()`. */
export function repackRun(parent: string, label: string, argv: readonly string[]): { status: number | null; stdout: string; stderr: string; left: string[]; made: string | null } {
  const tmp = join(parent, `tmp-${label}`);
  mkdirSync(tmp, { recursive: true });
  const before = tempCensus(tmp);
  const result = spawnSync(process.execPath, [...argv], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, TMPDIR: tmp } });
  const made = /^rigc repack: work directory (.+)$/m.exec(result.stderr)?.[1] ?? null;
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, left: tempGrowth(before, tempCensus(tmp)), made };
}

/** A build's three kinds of file a consumer keeps — `skeleton.json`, `skeleton.atlas` and the pages — copied without its model document. */
export function bareBuildCopy(from: string, to: string): string {
  mkdirSync(to, { recursive: true });
  const atlas = readFileSync(join(from, 'skeleton.atlas'), 'utf8');
  for (const name of ['skeleton.json', 'skeleton.atlas', ...parseAtlasText(atlas).pages.map((p) => p.name)]) copyFileSync(join(from, name), join(to, name));
  return to;
}

/** How many gate reports a run printed with nothing failed, against how many it printed. */
export function gateReports(stdout: string): { green: number; all: number } {
  const all = [...stdout.matchAll(/assertions: \d+ measured \((\d+) passed, (\d+) failed\)/g)];
  return { green: all.filter((m) => m[2] === '0').length, all: all.length };
}

/**
 * The input atlas of `from` re-laid as a foreign packer lays one: every region
 * trimmed of its transparent border (`offsets:`) and turned a quarter
 * (`rotate: 90`) on one page — what `extractRegion` reads back, written by its
 * inverse at 90 — beside a copy of the skeleton. The shapes the corpus has and
 * rigc's own packer never writes, on a rig whose skeleton rigc wrote. With
 * `trim` false every region keeps its whole drawing and is only turned.
 */
export function relaidTurnedTrimmed(from: string, to: string, trim = true): { turned: number; trimmed: number } {
  mkdirSync(to, { recursive: true });
  const parsed = parseAtlasText(readFileSync(join(from, 'skeleton.atlas'), 'utf8'));
  const parts: Array<{ name: string; plate: Plate; x0: number; y0: number; w: number; h: number }> = [];
  for (const page of parsed.pages) {
    const plate = readPlate(join(from, page.name));
    for (const region of page.regions) {
      const part = extractRegion(plate, region);
      let x0 = part.width;
      let y0 = part.height;
      let x1 = -1;
      let y1 = -1;
      for (let y = 0; y < part.height; y++) {
        for (let x = 0; x < part.width; x++) {
          if (part.data[(y * part.width + x) * 4 + 3] === 0) continue;
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
        }
      }
      if (!trim || x1 < 0) [x0, y0, x1, y1] = [0, 0, part.width - 1, part.height - 1];
      parts.push({ name: region.name.trim(), plate: part, x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    }
  }
  const gap = 2;
  const width = parts.reduce((sum, p) => sum + p.h + gap, gap);
  const height = Math.max(...parts.map((p) => p.w)) + 2 * gap;
  const page = new Plate(width, height);
  const lines = ['relaid.png', `size: ${width}, ${height}`, 'filter: Linear, Linear', 'pma: false'];
  let at = gap;
  let trimmed = 0;
  for (const p of parts) {
    // Kept pixel (x, y) of the drawing's trimmed rectangle sits at (X + y, Y + w - 1 - x) on a page turned 90.
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) page.set(at + y, gap + p.w - 1 - x, p.plate.get(p.x0 + x, p.y0 + y));
    if (p.w !== p.plate.width || p.h !== p.plate.height) trimmed++;
    lines.push(p.name, `bounds: ${at}, ${gap}, ${p.w}, ${p.h}`, `offsets: ${p.x0}, ${p.plate.height - p.y0 - p.h}, ${p.plate.width}, ${p.plate.height}`, 'rotate: 90');
    at += p.h + gap;
  }
  page.writePng(join(to, 'relaid.png'));
  writeFileSync(join(to, 'skeleton.atlas'), `${lines.join('\n')}\n`);
  copyFileSync(join(from, 'skeleton.json'), join(to, 'skeleton.json'));
  return { turned: parts.length, trimmed };
}

/** The `-e` program the plants run: `rigc repack` through the second entry's own dispatch, with a hook between the lift and the build. */
export function repackPlantProgram(hook: string): string {
  return (
    "import { runCli } from './src/cli/shared.ts';" +
    "import { CORE_COMMAND_RUNS, CORE_ENTRY_RUNS, MODEL_AND_TEXT_GATE } from './src/cli/core_commands.ts';" +
    "import { cmdRepack } from './src/cli/repack.ts';" +
    "import { readdirSync, readFileSync, writeFileSync } from 'node:fs';" +
    "import { join } from 'node:path';" +
    "import { PNG_SIGNATURE, pngChunk, readPlate } from './tools/plate.ts';" +
    `const hook = ${hook};` +
    "runCli({ checkout: 'cli_core.ts', linksRuntime: false, runs: { ...CORE_COMMAND_RUNS, ...CORE_ENTRY_RUNS, repack: (a) => cmdRepack(a, MODEL_AND_TEXT_GATE, (dir) => hook(dir, readdirSync(dir).sort()[0])) } }, process.argv.slice(2));"
  );
}

export function repackContext(work: string, say: (name: string, ok: boolean, detail: string, why: string) => void) {
  const runs: Array<{ label: string; left: string[] }> = [];
  const repack = (label: string, argv: readonly string[]): ReturnType<typeof repackRun> => {
    const run = repackRun(work, label, argv);
    runs.push({ label, left: run.left });
    return run;
  };
  const build = (rig: string, out: string): ReturnType<typeof runCli> =>
    runCli(['build', '--rig', join('gallery', rig, 'rig.json'), '--motion', join('gallery', rig, 'motion.json'), '--out', out, '--pack']);

  // The inputs: two gallery rigs built `--pack` under the defaults, as a consumer's build directory holds them.
  const nodIn = join(work, 'nod-in');
  const flexIn = join(work, 'flex-in');
  return { work, say, runs, repack, build, nodIn, flexIn };
}

export type RepackContext = ReturnType<typeof repackContext>;
