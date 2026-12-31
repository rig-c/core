import type { Plate } from '../../tools/plate.ts';
import { DEFAULT_PAGE_EDGES, packAtlas, type PackInput } from '../atlas.ts';
import { spineFileSha256 } from '../model.ts';
import { renderFrame, sidecarViewport, TRANSPARENT_BACKGROUND, type FrameSet } from '../render_shared.ts';
import {
  DEFAULT_SHEET_FORMAT, SHEET_MANIFEST_FILE, SHEET_MANIFEST_SPEC, SHEET_PADDING, SHEET_PAGE_SIZE,
  SHEET_PAGE_STEM, SheetUsageError, type BuildSheetSetOptions, type SheetJsonFrameEntry,
  type SheetJsonHashDocument, type SheetManifest, type SheetManifestFrame, type SheetManifestPage,
  type SheetManifestSource, type SheetPackedPage, type SheetSetPack,
} from './contract.ts';
import { sheetFrameKey, sheetNamespaceOf } from './identity.ts';
import { cleanZero, sheetPivotOf, trimTransparentFrame, type TrimmedFrame } from './pixels.ts';
import { verifySheetPack } from './verify.ts';

/**
 * Render, trim, pack, format, and self-check one animation set's spritesheet
 * in memory before any file is written to disk.
 */
export function buildSheetSet(opts: BuildSheetSetOptions): SheetSetPack {
  const format = opts.format ?? DEFAULT_SHEET_FORMAT;
  const pageEdges = opts.pageEdges ?? DEFAULT_PAGE_EDGES;
  const source: SheetManifestSource = opts.source ?? {
    skeleton: { file: 'skeleton.json', sha256: spineFileSha256(opts.rigName) },
    model: null,
  };

  const namespace = sheetNamespaceOf({
    rigName: opts.rigName,
    setName: opts.setName,
    skin: opts.skin,
    subset: opts.subset,
    environment: opts.environment,
    preroll: opts.preroll,
    physicsMode: opts.physicsMode,
  });

  const padding = SHEET_PADDING;
  const maxEdge = SHEET_PAGE_SIZE;
  const sourceSize = { w: opts.viewport.width, h: opts.viewport.height };
  const pivot = sheetPivotOf(opts.viewport);

  const untrimmedPlates: Plate[] = [];
  const trimmedFrames: Array<{
    index: number;
    key: string;
    time: number;
    trimmed: TrimmedFrame;
  }> = [];

  for (let i = 0; i < opts.frames.length; i++) {
    const frame = opts.frames[i];
    const key = sheetFrameKey(namespace, i);
    const untrimmed = renderFrame(frame, opts.atlasPages, opts.viewport, TRANSPARENT_BACKGROUND);
    const trimmed = trimTransparentFrame(untrimmed);
    const cellW = trimmed.width + 2 * padding;
    const cellH = trimmed.height + 2 * padding;
    if (cellW > maxEdge || cellH > maxEdge) {
      throw new SheetUsageError(
        `--sheet, ${JSON.stringify(opts.setName)} frame ${JSON.stringify(key)} (f${String(i).padStart(4, '0')}, t=${frame.time.toFixed(4)}s) ` +
          `trims to ${trimmed.width}x${trimmed.height}px and with padding ${padding}px needs a ${cellW}x${cellH}px cell, ` +
          `which does not fit a ${maxEdge}x${maxEdge}px page. Lower --max (currently ${opts.maxSide}) or render a smaller --viewport`,
      );
    }
    untrimmedPlates.push(untrimmed);
    trimmedFrames.push({ index: i, key, time: cleanZero(frame.time), trimmed });
  }

  const packInputs: PackInput[] = trimmedFrames.map((item) => ({
    region: item.key,
    absPath: item.key,
    width: item.trimmed.width,
    height: item.trimmed.height,
    plate: item.trimmed.plate,
  }));
  if (opts.reversePackInputs === true) packInputs.reverse();

  const packed = packAtlas(packInputs, {
    pageSize: maxEdge,
    padding,
    pageStem: SHEET_PAGE_STEM,
    pageEdges,
    shape: 'rect',
  });

  const placementByKey = new Map(packed.placements.map((pl) => [pl.region, pl]));
  const pageTableNames = packed.pages.map((_, idx) => (idx === 0 ? `${SHEET_PAGE_STEM}.json` : `${SHEET_PAGE_STEM}${idx + 1}.json`));

  const pages: SheetPackedPage[] = [];
  const manifestPages: SheetManifestPage[] = [];

  for (let p = 0; p < packed.pages.length; p++) {
    const packedPage = packed.pages[p];
    const imageName = packedPage.name;
    const tableName = pageTableNames[p];
    // Collect frames on this page in strict chronological index order (`0 .. sampled - 1`).
    const onPageChronological = trimmedFrames.filter((item) => placementByKey.get(item.key)?.page === p);
    const framesObj: Record<string, SheetJsonFrameEntry> = {};
    const animList: string[] = [];
    for (const item of onPageChronological) {
      const place = placementByKey.get(item.key)!;
      framesObj[item.key] = {
        frame: { x: place.x, y: place.y, w: place.width, h: place.height },
        rotated: false,
        trimmed: item.trimmed.trimmed,
        spriteSourceSize: {
          x: item.trimmed.trimX,
          y: item.trimmed.trimY,
          w: item.trimmed.width,
          h: item.trimmed.height,
        },
        sourceSize: { w: sourceSize.w, h: sourceSize.h },
        anchor: { x: pivot.anchor.x, y: pivot.anchor.y },
      };
      animList.push(item.key);
    }
    const related = packed.pages.length > 1 ? pageTableNames.filter((_, idx) => idx !== p) : undefined;
    const json: SheetJsonHashDocument = {
      frames: framesObj,
      animations: { [namespace]: animList },
      meta: {
        app: 'rig-c',
        format: 'RGBA8888',
        image: imageName,
        size: { w: packedPage.width, h: packedPage.height },
        scale: '1',
        ...(related === undefined ? {} : { related_multi_packs: related }),
      },
    };
    const jsonText = `${JSON.stringify(json, null, 2)}\n`;
    const occupancy = cleanZero(Number(packedPage.occupancy.toFixed(6)));
    pages.push({
      index: p,
      image: imageName,
      table: tableName,
      plate: packedPage.plate,
      json,
      jsonText,
      occupancy,
    });
    manifestPages.push({
      index: p,
      image: imageName,
      table: tableName,
      width: packedPage.width,
      height: packedPage.height,
      occupancy,
      frames: animList,
    });
  }

  const manifestFrames: SheetManifestFrame[] = trimmedFrames.map((item) => {
    const place = placementByKey.get(item.key)!;
    const pageIdx = place.page;
    return {
      index: item.index,
      key: item.key,
      time: item.time,
      page: pageIdx,
      image: packed.pages[pageIdx].name,
      table: pageTableNames[pageIdx],
      empty: item.trimmed.empty,
      frame: { x: place.x, y: place.y, w: place.width, h: place.height },
      spriteSourceSize: {
        x: item.trimmed.trimX,
        y: item.trimmed.trimY,
        w: item.trimmed.width,
        h: item.trimmed.height,
      },
      sourceSize: { w: sourceSize.w, h: sourceSize.h },
      anchor: { x: pivot.anchor.x, y: pivot.anchor.y },
    };
  });

  const duration = opts.frames.length > 0 ? cleanZero(opts.frames[opts.frames.length - 1].time) : 0;
  const manifest: SheetManifest = {
    spec: SHEET_MANIFEST_SPEC,
    format,
    namespace,
    source,
    animation: opts.animation,
    ...(opts.skin === undefined ? {} : { skin: opts.skin }),
    ...(opts.subset === undefined
      ? {}
      : opts.subset.mode === 'slots'
        ? { slots: [...opts.subset.names] }
        : { hidden: [...opts.subset.names] }),
    ...(opts.environment === undefined ? {} : { environment: opts.environment }),
    ...(opts.preroll === undefined ? {} : { preroll: opts.preroll }),
    ...(opts.physicsMode === undefined ? {} : { physicsMode: opts.physicsMode }),
    ...(opts.pinned === undefined ? {} : { pinned: opts.pinned }),
    fps: opts.fps,
    duration,
    sampled: opts.frames.length,
    endpointPolicy: 'inclusive-grid',
    alphaMode: 'straight',
    filterPolicy: {
      recommended: 'linear',
      paddingPx: padding,
      extrusion: 'clamp-edge',
    },
    pageEdges,
    pageSize: maxEdge,
    padding,
    sourceSize,
    viewport: sidecarViewport(opts.viewport),
    pivot: {
      world: [0, 0],
      canvasPx: pivot.canvasPx,
      anchor: pivot.anchor,
    },
    pages: manifestPages,
    frames: manifestFrames,
  };

  verifySheetPack(pages, manifest, untrimmedPlates, opts.setName);

  return {
    setName: opts.setName,
    namespace,
    format,
    pageEdges,
    pages,
    manifest,
    manifestText: `${JSON.stringify(manifest, null, 2)}\n`,
    untrimmedPlates,
  };
}

/** `frames.json`'s per-set record of a spritesheet export (`FrameSet['sheet']`). */
export function sheetSidecarRecord(pack: SheetSetPack): NonNullable<FrameSet['sheet']> {
  return {
    manifest: SHEET_MANIFEST_FILE,
    format: pack.format,
    pageEdges: pack.pageEdges,
    pages: pack.pages.length,
    frames: pack.manifest.frames.length,
    emptyFrames: pack.manifest.frames.filter((f) => f.empty).length,
  };
}
