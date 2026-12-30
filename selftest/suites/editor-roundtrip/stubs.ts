import { spawnSync } from 'node:child_process';
import { ROOT } from '../../support/root.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Run `bun tools/editor_roundtrip.ts <args>` as a real subprocess, from the repository root. */
export function runRoundtrip(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ['tools/editor_roundtrip.ts', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/**
 * The lines one `## …` step of the report printed, its heading excluded.
 *
 * Read off the report by SECTION rather than by searching the whole of stdout,
 * because "the words reached the report" and "they were attached to the step
 * that went wrong" are two claims and only the second one is worth anything: the
 * `--version` banner is already echoed at the top of every run, so a check that
 * merely found a string somewhere would pass on a tool that printed nothing new
 * at all.
 */
export function reportBlock(stdout: string, heading: string): string[] {
  const lines = stdout.split('\n');
  const from = lines.findIndex((l) => l.startsWith(heading));
  if (from < 0) return [];
  const block: string[] = [];
  for (let i = from + 1; i < lines.length && !lines[i].startsWith('## '); i++) block.push(lines[i]);
  return block;
}

/**
 * The lines the tool quoted from a CHILD — the editor in steps 1-2, `rigc
 * render` and `rigc check` in step 5 (issue #621) — under the step heading they
 * were printed beneath.
 */
export function quotedChildOutput(stdout: string, heading: string): string[] {
  return reportBlock(stdout, heading)
    .filter((l) => l.startsWith('    | '))
    .map((l) => l.slice(6));
}

/** An XML `Info.plist` declaring one `CFBundleName`, the way a real .app carries it. */
export function writeBundlePlist(bundleDir: string, name: string): void {
  mkdirSync(join(bundleDir, 'Contents'), { recursive: true });
  writeFileSync(
    join(bundleDir, 'Contents', 'Info.plist'),
    '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0">\n<dict>\n' +
      `\t<key>CFBundleName</key>\n\t<string>${name}</string>\n</dict>\n</plist>\n`,
  );
}
