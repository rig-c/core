import { TRANSPARENT_BACKGROUND } from '../../../src/render_shared.ts';
import { type Frame, renderFrame, viewportOfSize, type Piece } from '../../../src/render.ts';
import { sheetPackFaults, buildSheetSet, reconstructSheetFrame, trimTransparentFrame } from '../../../src/sheet.ts';
import { Plate } from '../../../tools/plate.ts';
import { clonePlate } from './pack.ts';
import { ORIGIN } from './fixture.ts';

export function checkAlpha(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // --- SH12: empty transparent frame 1x1 sentinel ---------------------------
  {
    const blankPlate = new Plate(64, 48);
    const trimmed = trimTransparentFrame(blankPlate);
    const emptyFrame: Frame = { index: 0, time: 0, pieces: [] };
    const pack = buildSheetSet({
      rigName: 'empty_probe',
      setName: 'idle',
      animation: 'idle',
      fps: 12,
      maxSide: 64,
      viewport: viewportOfSize(-10, -10, 20, 20, 2, 64, 48),
      frames: [emptyFrame],
      atlasPages: new Map(),
      format: 'json-hash',
      pageEdges: 'pot',
    });
    const mf = pack.manifest.frames[0];
    const entry = pack.pages[0].json.frames[mf.key];
    const rec = reconstructSheetFrame(pack.pages[0].plate, entry);
    let nonZero = 0;
    for (let i = 0; i < rec.data.length; i++) if (rec.data[i] !== 0) nonZero++;
    const ok =
      trimmed.empty &&
      trimmed.trimmed &&
      mf.empty &&
      entry.trimmed &&
      mf.frame.w === 1 &&
      mf.frame.h === 1 &&
      mf.spriteSourceSize.x === 0 &&
      mf.spriteSourceSize.y === 0 &&
      mf.spriteSourceSize.w === 1 &&
      mf.spriteSourceSize.h === 1 &&
      mf.sourceSize.w === 64 &&
      mf.sourceSize.h === 48 &&
      nonZero === 0;
    say(
      'SH12_EMPTY_TRANSPARENT_FRAME_EMITS_1X1_SENTINEL_AND_RECONSTRUCTS_ALL_ZERO_CANVAS',
      ok,
      `all-zero 64x48 frame trims to 1x1 transparent sentinel (empty=${String(mf.empty)}, trimmed=${String(entry.trimmed)}, spriteSourceSize=${JSON.stringify(mf.spriteSourceSize)}, sourceSize=${JSON.stringify(mf.sourceSize)}) and reconstructs 64x48 with ${nonZero} non-zero byte(s)`,
      ORIGIN,
    );
  }

  // --- SH13: minimal non-zero alpha === 1 feather pixel preserved -----------
  {
    const src = new Plate(16, 16);
    // Feather pixel at (3, 4) with alpha === 1, opaque pixel at (5, 5) with alpha === 255
    const featherIdx = (4 * 16 + 3) * 4;
    src.data[featherIdx] = 120;
    src.data[featherIdx + 1] = 180;
    src.data[featherIdx + 2] = 240;
    src.data[featherIdx + 3] = 1;
    const coreIdx = (5 * 16 + 5) * 4;
    src.data[coreIdx] = 200;
    src.data[coreIdx + 1] = 100;
    src.data[coreIdx + 2] = 50;
    src.data[coreIdx + 3] = 255;

    const t = trimTransparentFrame(src);
    const entry = {
      frame: { x: 2, y: 2, w: t.width, h: t.height },
      rotated: false as const,
      trimmed: t.trimmed,
      spriteSourceSize: { x: t.trimX, y: t.trimY, w: t.width, h: t.height },
      sourceSize: { w: src.width, h: src.height },
      anchor: { x: 0.5, y: 0.5 },
    };
    const pagePlate = new Plate(16, 16);
    for (let y = 0; y < t.height; y++) {
      for (let x = 0; x < t.width; x++) {
        const si = (y * t.width + x) * 4;
        const di = ((y + 2) * 16 + (x + 2)) * 4;
        pagePlate.data[di] = t.plate.data[si];
        pagePlate.data[di + 1] = t.plate.data[si + 1];
        pagePlate.data[di + 2] = t.plate.data[si + 2];
        pagePlate.data[di + 3] = t.plate.data[si + 3];
      }
    }
    const rec = reconstructSheetFrame(pagePlate, entry);
    let diff = 0;
    for (let i = 0; i < src.data.length; i++) if (rec.data[i] !== src.data[i]) diff++;
    // Planted alpha >= 2 threshold would clip (3, 4) and start at (5, 5)
    const clippedEntry = {
      ...entry,
      frame: { x: 4, y: 3, w: 1, h: 1 },
      spriteSourceSize: { x: 5, y: 5, w: 1, h: 1 },
    };
    const clippedRec = reconstructSheetFrame(pagePlate, clippedEntry);
    let clippedDiff = 0;
    for (let i = 0; i < src.data.length; i++) if (clippedRec.data[i] !== src.data[i]) clippedDiff++;
    const ok = t.trimX === 3 && t.trimY === 4 && t.width === 3 && t.height === 2 && diff === 0 && clippedDiff > 0;
    say(
      'SH13_ALPHA_1_FEATHER_PIXEL_IS_PRESERVED_BY_ALPHA_GT_0_TRIM_RULE',
      ok,
      `alpha===1 feather pixel at (3,4) kept inside spriteSourceSize ${JSON.stringify(entry.spriteSourceSize)} (${diff} byte diff on reconstruction); clipping alpha<2 loses ${clippedDiff} byte(s) at (3,4)`,
      ORIGIN,
    );
  }

  // --- SH14: straight-alpha semitransparent RGB through renderFrame ---------
  {
    const semiPage = new Plate(4, 4);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        semiPage.set(x, y, [200, 100, 50, 128]);
      }
    }
    const semiPages = new Map<string, Plate>([['semi.png', semiPage]]);
    const semiPiece: Piece = {
      kind: 'region',
      slot: 'glow',
      page: 'semi.png',
      world: [12, 4, 4, 4, 4, 12, 12, 12],
      uvs: [1, 1, 0, 1, 0, 0, 1, 0],
      tint: [1, 1, 1, 1],
    };
    const semiFrame: Frame = { index: 0, time: 0, pieces: [semiPiece] };
    const semiViewport = viewportOfSize(0, 0, 16, 16, 1, 16, 16);
    const rendered = renderFrame(semiFrame, semiPages, semiViewport, TRANSPARENT_BACKGROUND);
    const samplePx = rendered.get(8, 8);
    const preservedInRender =
      samplePx[0] === 200 && samplePx[1] === 100 && samplePx[2] === 50 && samplePx[3] === 128;

    const semiPack = buildSheetSet({
      rigName: 'semi_probe',
      setName: 'idle',
      animation: 'idle',
      fps: 12,
      maxSide: 16,
      viewport: semiViewport,
      frames: [semiFrame],
      atlasPages: semiPages,
      format: 'json-hash',
      pageEdges: 'pot',
    });
    const cleanFaults = sheetPackFaults(semiPack.pages, semiPack.manifest, [rendered]);

    // Plant a premultiplying blend (multiplying RGB by sa = 128/255 without dividing by oa) on the sheet page
    const pmaPagePlate = clonePlate(semiPack.pages[0].plate);
    for (let i = 0; i < pmaPagePlate.data.length; i += 4) {
      const a = pmaPagePlate.data[i + 3];
      if (a > 0 && a < 255) {
        pmaPagePlate.data[i] = Math.round((pmaPagePlate.data[i] * a) / 255);
        pmaPagePlate.data[i + 1] = Math.round((pmaPagePlate.data[i + 1] * a) / 255);
        pmaPagePlate.data[i + 2] = Math.round((pmaPagePlate.data[i + 2] * a) / 255);
      }
    }
    const pmaFaults = sheetPackFaults(
      [{ ...semiPack.pages[0], plate: pmaPagePlate }],
      semiPack.manifest,
      [rendered],
    );
    const pmaCaught = pmaFaults.filter((f) => f.includes('reconstruction mismatch'));
    const ok = preservedInRender && cleanFaults.length === 0 && pmaCaught.length > 0;
    say(
      'SH14_STRAIGHT_ALPHA_SEMITRANSPARENT_RGB_IS_PRESERVED_THROUGH_RENDER_FRAME_AND_PREMULTIPLIED_BLEND_GOES_RED',
      ok,
      `renderFrame over TRANSPARENT_BACKGROUND preserves straight-alpha [${samplePx.join(',')}] through buildSheetSet (0 faults); planted premultiplying blend [100,50,25,128] caught: ${pmaCaught[0] ?? 'none'}`,
      ORIGIN,
    );
  }
}
