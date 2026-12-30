import { runCli } from '../../support/run-cli.ts';
import { TRANSPARENT_BACKGROUND } from '../../../src/render_shared.ts';
import { sampleAnimation, PROTOCOL_FPS, framingViewport, renderFrame } from '../../../src/render.ts';
import { type SheetPackedPage, type SheetManifest, type SheetJsonHashDocument } from '../../../src/sheet.ts';
import { join } from 'node:path';
import { loadBuildCandidate, clonePlate, loadPackFromDisk } from './pack.ts';

export const ORIGIN =
  'issue #1560: a consumer without a skeletal runtime needs a deterministic sprite sheet and shared JSON Hash descriptor whose trimmed frames and world-origin anchor reconstruct the untrimmed render byte for byte';

export function buildSheetFixture(work: string, stretchOut: string) {
  const potRenderDir = join(work, 'render-pot');
  const freeRenderDir = join(work, 'render-free');
  const plainRenderDir = join(work, 'render-plain');
  const potAgainDir = join(work, 'render-pot-again');
  const potSpineDir = join(work, 'render-pot-spine');

  const potRun = runCli(['render', '--candidate', stretchOut, '--sheet', '--out', potRenderDir]);
  const freeRun = runCli(['render', '--candidate', stretchOut, '--sheet', '--page-edges', 'free', '--out', freeRenderDir]);
  const plainRun = runCli(['render', '--candidate', stretchOut, '--out', plainRenderDir]);
  const potAgainRun = runCli(['render', '--candidate', stretchOut, '--sheet', '--out', potAgainDir]);
  const potSpineRun = runCli(['render', '--candidate', stretchOut, '--sheet', '--poser', 'spine', '--out', potSpineDir]);

  const { posable: stretchPosable, poser: stretchPoser } = loadBuildCandidate(stretchOut);
  const stretchFrames = sampleAnimation(stretchPoser, 'bounce', PROTOCOL_FPS);
  const stretchViewport = framingViewport(stretchPoser, 256)!;
  const stretchUntrimmed = stretchFrames.map((f) => renderFrame(f, stretchPosable.pages, stretchViewport, TRANSPARENT_BACKGROUND));

  return {
    work,
    stretchOut,
    potRenderDir,
    freeRenderDir,
    plainRenderDir,
    potAgainDir,
    potSpineDir,
    potRun,
    freeRun,
    plainRun,
    potAgainRun,
    potSpineRun,
    stretchPosable,
    stretchFrames,
    stretchViewport,
    stretchUntrimmed,
  };
}

export type SheetFixture = ReturnType<typeof buildSheetFixture>;

export function readPackFixture(potRenderDir: string) {
  const basePack = loadPackFromDisk(join(potRenderDir, 'bounce'));
  const clonePack = (): { pages: SheetPackedPage[]; manifest: SheetManifest } => ({
    pages: basePack.pages.map((p) => ({
      ...p,
      plate: clonePlate(p.plate),
      json: JSON.parse(p.jsonText) as SheetJsonHashDocument,
    })),
    manifest: JSON.parse(JSON.stringify(basePack.manifest)) as SheetManifest,
  });
  return { basePack, clonePack };
}

export type PackFixture = ReturnType<typeof readPackFixture>;
