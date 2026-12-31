import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plate } from '../../../tools/plate.ts';
import { CoreInputError } from '../../core/index.ts';
import { parallaxPlate, sampleParallax } from '../../parallax_render.ts';
import type { Candidate } from '../../render_shared.ts';
import { RENDER_RUN_FILE } from '../run_stamp.ts';
import { UsageError } from '../shared.ts';

export function renderParallax({
  modelText, atlasText, readDial, selectedSkin, pages, maxSide, outRoot, stampRun,
}: {
  modelText: string;
  atlasText: string | null;
  readDial: () => string;
  selectedSkin: string | undefined;
  pages: Candidate['pages'];
  maxSide: number;
  outRoot: string;
  stampRun: (outputs: readonly string[]) => void;
}): void {
  let result: ReturnType<typeof sampleParallax>;
  try { result = sampleParallax(modelText, atlasText ?? '', readDial(), selectedSkin); }
  catch (error) {
    if (error instanceof CoreInputError) throw new UsageError(error.message);
    throw error;
  }
  let picture: Plate | null = null;
  try {
    picture = parallaxPlate(result, pages, maxSide);
    if (picture !== null) result.reading.picture = { status: 'READ', reason: 'setup, dial extremes, diff and affine residual heat maps', file: 'parallax.png' };
  } catch (error) { result.reading.picture.reason = `picture unavailable: ${error instanceof Error ? error.message : String(error)}`; }
  mkdirSync(outRoot, { recursive: true });
  rmSync(join(outRoot, RENDER_RUN_FILE), { force: true });
  writeFileSync(join(outRoot, 'parallax.json'), JSON.stringify(result.reading, null, 2) + '\n');
  if (picture !== null) picture.writePng(join(outRoot, 'parallax.png'));
  else rmSync(join(outRoot, 'parallax.png'), { force: true });
  stampRun([join(outRoot, 'parallax.json'), ...(picture === null ? [] : [join(outRoot, 'parallax.png')])]);
  console.log(`  ..    poser core — named dial ${JSON.stringify(readDial())}, independent reset poses`);
  console.log(`  ..    PARALLAX ${JSON.stringify(readDial())} ${result.reading.status}: ${result.reading.reason} -> ${outRoot}`);
  for (const sample of result.reading.samples) {
    for (const mesh of sample.meshes) console.log(`  ..    PARALLAX ${JSON.stringify(mesh.slot + '/' + mesh.attachment)} dial=${sample.value} affine=${mesh.affine.ratio ?? 'SKIP'} homography=${mesh.homography.ratio ?? 'SKIP'}`);
  }
}
