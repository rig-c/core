import { srcPopulation } from '../../support/core-source-scan.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The two entries and every module under `src/`, plus the two `tools/` modules `src/` imports — read off the disk, so a file not yet committed is read. */
export function entryPopulation(root: string): Map<string, string> {
  const out = srcPopulation(root);
  for (const f of ['cli.ts', 'cli_core.ts', 'tools/plate.ts', 'tools/font5x7.ts']) if (existsSync(join(root, f))) out.set(f, readFileSync(join(root, f), 'utf8'));
  return out;
}
