import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';

export const PAIR_AND_MODEL = ['skeleton.json', 'skeleton.atlas', MODEL_DOCUMENT_FILE] as const;

/** Keep missing filenames in request order even when the directory ends in a separator. */
export function missingBuildFiles(out: string, names: readonly string[]): string | null {
  const missing = names.filter((name) => !existsSync(join(out, name)));
  return missing.length ? `the build wrote no ${missing.join(', ')}` : null;
}

export function readBuildFiles(out: string, names: readonly string[]): { texts: string[] } | { why: string } {
  const why = missingBuildFiles(out, names);
  if (why !== null) return { why };
  const texts: string[] = [];
  for (const name of names) {
    const path = join(out, name);
    try {
      if (!statSync(path).isFile()) return { why: `${name} is not a file` };
      texts.push(readFileSync(path, 'utf8'));
    } catch (err) {
      if (!(err instanceof Error)) throw err;
      return { why: `${name}: ${err.message}` };
    }
  }
  return { texts };
}
