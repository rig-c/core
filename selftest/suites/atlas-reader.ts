import { existsSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { runCorpus } from './atlas-reader/corpus.ts';
import { runCopyPages } from './atlas-reader/copy-pages.ts';
import { runPageGrid } from './atlas-reader/page-grid.ts';
import { runPng } from './atlas-reader/png.ts';
import { runScaledMesh } from './atlas-reader/scaled-mesh.ts';
import { runSeriesAndPacking } from './atlas-reader/series-and-packing.ts';

function runAtlasReaderSuite(): number | null {
  const dir = resolve(ROOT, 'examples');
  const atlases: string[] = [];
  if (existsSync(dir)) {
    for (const example of readdirSync(dir).sort()) {
      const exportDir = join(dir, example, 'export');
      if (!existsSync(exportDir)) continue;
      for (const file of readdirSync(exportDir).sort()) {
        if (file.endsWith('.atlas')) atlases.push(join(exportDir, file));
      }
    }
  }

  console.log('\n── the atlas reader against spine-core (issue #4) ──');
  if (atlases.length === 0) {
    console.log('  SKIP  the atlas reader self-checks did not run: no example corpus on disk.');
    console.log(`          expected at least one .atlas under ${dir}/<example>/export/`);
    console.log('          run `bun run fetch-examples` and re-run this suite.');
    console.log('          ⚠️ This is a HOLE in this run, not a pass — `src/atlas.ts` is a SECOND parser for the');
    console.log('          format and nothing in this run compared it against the runtime that owns it.');
    return null;
  }

  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  runCorpus(atlases, say);
  runCopyPages(atlases, say);
  runPageGrid(say);
  runPng(atlases, say);
  runScaledMesh(say);
  runSeriesAndPacking(atlases, say);

  return bad;
}

export { runAtlasReaderSuite };
