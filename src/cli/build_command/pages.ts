import { basename, join } from 'node:path';
import { UsageError } from '../args.ts';
import { packLine, packPageFigures } from '../build_pack.ts';
import { RUN_STAMP_FILE } from '../run_stamp.ts';
import { type PackResult, type PageEdges } from '../../atlas.ts';
import { copyAtlasPages, plannedPageCopies } from '../../emit.ts';
import { MODEL_DOCUMENT_FILE } from '../../model.ts';
import { type BuildReport } from './report.ts';

export const BUILD_ARTIFACT_FILES = ['skeleton.json', 'skeleton.atlas', MODEL_DOCUMENT_FILE] as const;

/** The copied pages must still be PNGs after the build and its receipt are written. */
export function plannedBuildAtlas(atlasText: string, outDir: string, stamp: boolean): string {
  const planned = plannedPageCopies(atlasText, outDir);
  const reserved = stamp ? [...BUILD_ARTIFACT_FILES, RUN_STAMP_FILE, `${RUN_STAMP_FILE}.tmp`] : BUILD_ARTIFACT_FILES;
  for (const page of planned.pages) {
    // The copied atlas can travel to a case-insensitive filesystem.
    const conflict = reserved.find((file) => file === page.to.toLowerCase());
    if (conflict !== undefined) {
      throw new UsageError(`--copy-images would copy atlas page ${JSON.stringify(page.from)} as ${JSON.stringify(page.to)}, which collides with build output ${JSON.stringify(conflict)}. Rename the page or omit --copy-images`);
    }
  }
  return planned.atlasText;
}

export function writeCopiedPages(atlasText: string, outDir: string, writtenAtlas: (text: string) => string): { atlasText: string; paths: string[] } {
  const copied = copyAtlasPages(atlasText, outDir);
  // The document's pages were spelled from the plan; the copy is held to it before anything of the pair is written.
  if (copied.atlasText !== writtenAtlas(atlasText)) {
    throw new Error(`internal: --copy-images wrote an atlas whose page names are not the ones ${MODEL_DOCUMENT_FILE} was spelled with — nothing of the pair was written`);
  }
  console.log(`  ..    copy-images: ${copied.pages.length} page(s) copied into ${outDir}`);
  for (const p of copied.pages) {
    const note = p.to === basename(p.from) ? '' : '  (renamed — basename collision)';
    console.log(`  ..      ${p.to.padEnd(24)} <- ${p.from}  (${p.regions} region(s))${note}`);
  }
  return { atlasText: copied.atlasText, paths: copied.pages.map((page) => join(outDir, page.to)) };
}

/** Write and report the packed pages before the packed gate reads them back. */
export function writePackedPages(packed: PackResult, outDir: string, pageEdges: PageEdges, record: BuildReport | null): string[] {
  const outputs: string[] = [];
  if (record !== null) record.pack = [];
  for (const page of packed.pages) {
    const path = join(outDir, page.name);
    page.plate.writePng(path);
    outputs.push(path);
    const figures = packPageFigures(page, packed.placements.filter((p) => packed.pages[p.page].name === page.name).length, packed.padding, pageEdges, packed.shape);
    record?.pack?.push(figures);
    console.log(packLine(figures));
  }
  for (const place of packed.placements) {
    console.log(
      `  ..      ${place.region.padEnd(24)} ${place.width}x${place.height} -> ` +
        `${packed.pages[place.page].name} @ ${place.x},${place.y}`,
    );
  }
  return outputs;
}
