import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import { corePoser } from '../../../src/render_core.ts';
import { loadCandidate } from '../../../src/render_shared.ts';
import { type Poser, type Frame, type Viewport, unionBounds, viewportFor } from '../../../src/render.ts';
import { type SheetPackedPage, type SheetManifest, SHEET_MANIFEST_FILE, type SheetJsonHashDocument } from '../../../src/sheet.ts';
import { Plate, decodePng } from '../../../tools/plate.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const loadBuildCandidate = (dir: string): { posable: ReturnType<typeof loadCandidate>; poser: Poser } => {
  const modelPath = join(dir, MODEL_DOCUMENT_FILE);
  const modelText = readFileSync(modelPath, 'utf8');
  const atlasPath = join(dir, 'skeleton.atlas');
  const atlasText = readFileSync(atlasPath, 'utf8');
  const skeletonPath = join(dir, 'skeleton.json');
  const skeletonBytes = readFileSync(skeletonPath);
  const skeletonText = skeletonBytes.toString('utf8');
  const posable = loadCandidate(
    { skeletonText, atlasText, atlasDir: dir, label: skeletonPath },
    { skeleton: skeletonPath, atlas: atlasPath },
    undefined,
  );
  const poser = corePoser(
    modelText,
    atlasText,
    modelPath,
    { path: skeletonPath, bytes: skeletonBytes },
    undefined,
  );
  return { posable, poser };
};

export const fitFramesViewport = (frames: readonly Frame[], maxSide: number): Viewport => {
  const b = unionBounds([[...frames]])!;
  return viewportFor(b.minX, b.minY, b.maxX, b.maxY, maxSide);
};

export const clonePlate = (src: Plate): Plate => {
  const dst = new Plate(src.width, src.height);
  dst.data.set(src.data);
  return dst;
};

export const loadPackFromDisk = (setDir: string): { pages: SheetPackedPage[]; manifest: SheetManifest } => {
  const manifestText = readFileSync(join(setDir, SHEET_MANIFEST_FILE), 'utf8');
  const manifest = JSON.parse(manifestText) as SheetManifest;
  const pages: SheetPackedPage[] = manifest.pages.map((p) => {
    const pngBytes = readFileSync(join(setDir, p.image));
    const plate = decodePng(pngBytes);
    const jsonText = readFileSync(join(setDir, p.table), 'utf8');
    const json = JSON.parse(jsonText) as SheetJsonHashDocument;
    return {
      index: p.index,
      image: p.image,
      table: p.table,
      plate,
      json,
      jsonText,
      occupancy: p.occupancy,
    };
  });
  return { pages, manifest };
};
