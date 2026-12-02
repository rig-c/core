import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RUN_STAMP_FILE } from '../../src/cli/run_stamp.ts';

/** Every deterministic build file, excluding only the clock receipt, by name and bytes. */
function buildBytes(dir: string): Map<string, Buffer> {
  return new Map(readdirSync(dir).filter((name) => name !== RUN_STAMP_FILE).sort().map((name) => [name, readFileSync(join(dir, name))] as const));
}

/** The names two `buildBytes` maps disagree on. */
function bytesApart(a: ReadonlyMap<string, Buffer>, b: ReadonlyMap<string, Buffer>): string[] {
  const names = [...new Set([...a.keys(), ...b.keys()])].sort();
  return names.filter((n) => !(a.get(n)?.equals(b.get(n) ?? Buffer.alloc(0)) ?? false));
}

export { buildBytes, bytesApart };
