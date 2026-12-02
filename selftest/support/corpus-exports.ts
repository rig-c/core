import { existsSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { INGEST_CORPUS_ROOT } from './corpus-root.ts';

/** One editor export in that corpus: what to call it, where it is, and the packs beside it. */
interface CorpusExport {
  /** `spineboy/spineboy-pro.json` — what the case line is keyed on. */
  label: string;
  /** The rig spec's `name`: the export's own basename, as `ingest` defaults it. */
  name: string;
  path: string;
  /** Every `.atlas` in the same directory, sorted. Which one is right is resolved, not guessed. */
  packs: string[];
}

/**
 * Every JSON skeleton in an `export` directory under `examples`, in a stable
 * order — or nothing at all.
 *
 * ⚠️ Empty is the ordinary outcome, not a fault: `examples/` is fetched by
 * `bun run fetch-examples` and git-ignored, so a fresh clone and CI both run
 * this file without it. The caller reports a HOLE; nothing here throws.
 */
function corpusExports(): CorpusExport[] {
  if (!existsSync(INGEST_CORPUS_ROOT)) return [];
  const out: CorpusExport[] = [];
  for (const example of readdirSync(INGEST_CORPUS_ROOT).sort()) {
    const dir = join(INGEST_CORPUS_ROOT, example, 'export');
    if (!existsSync(dir)) continue;
    const files = readdirSync(dir).sort();
    const packs = files.filter((f) => f.endsWith('.atlas')).map((f) => join(dir, f));
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      out.push({ label: `${example}/${file}`, name: basename(file, '.json'), path: join(dir, file), packs });
    }
  }
  return out;
}

export { corpusExports };
