import { ROOT } from './root.ts';
import { mkdirSync, cpSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

/**
 * What a checkout runs, copied to `root` beside an `node_modules` that holds
 * nothing — the state the package is in when spine-core is not installed, made
 * on a copy and never by writing into a real `node_modules`. The empty
 * directory is what keeps Bun from installing on demand; resolution climbs no
 * further than a directory holding none. `plant` adds one line to the top of
 * one copied file.
 */
function absentTree(root: string, plant?: { file: string; line: string }): string {
  mkdirSync(join(root, 'tools'), { recursive: true });
  mkdirSync(join(root, 'node_modules'), { recursive: true });
  cpSync(join(ROOT, 'src'), join(root, 'src'), { recursive: true });
  for (const f of ['cli.ts', 'cli_core.ts', 'package.json', join('tools', 'plate.ts'), join('tools', 'font5x7.ts')]) cpSync(join(ROOT, f), join(root, f));
  if (plant !== undefined) writeFileSync(join(root, plant.file), `${plant.line}${readFileSync(join(root, plant.file), 'utf8')}`);
  return root;
}

/** `bun <root>/<entry> <args>` run from `cwd`. */
function runEntryIn(root: string, entry: string, args: string[], cwd: string): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [join(root, entry), ...args], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

export { absentTree, runEntryIn };
