import type { Plate } from '../../tools/plate.ts';
import { MODEL_DOCUMENT_FILE } from '../model.ts';
import {
  SHEET_MANIFEST_SPEC, SHEET_PADDING, SHEET_PAGE_SIZE, SheetInvariantError,
  type SheetJsonHashDocument, type SheetManifest,
} from './contract.ts';
import { sheetFrameKey } from './identity.ts';
import { inspectPages } from './pages.ts';
import { reconstructSheetFrame, rgbaString } from './pixels.ts';

/**
 * Verify every structural, packing, extrusion, ordering, and pixel-reconstruction
 * invariant of a packed spritesheet set against the expected untrimmed transparent
 * frames. Returns a list of named faults (empty when green).
 */
export function sheetPackFaults(
  pages: ReadonlyArray<{ image: string; table: string; plate: Plate; json: SheetJsonHashDocument }>,
  manifest: SheetManifest,
  expectedUntrimmed: readonly Plate[],
): string[] {
  const faults: string[] = [];
  if (manifest.spec !== SHEET_MANIFEST_SPEC) {
    faults.push(`manifest.spec is ${JSON.stringify(manifest.spec)}, required ${JSON.stringify(SHEET_MANIFEST_SPEC)}`);
  }
  if (manifest.format !== 'json-hash') {
    faults.push(`manifest.format is ${JSON.stringify(manifest.format)}, required "json-hash"`);
  }
  if (manifest.alphaMode !== 'straight') {
    faults.push(`manifest.alphaMode is ${JSON.stringify(manifest.alphaMode)}, required "straight"`);
  }
  if (manifest.endpointPolicy !== 'inclusive-grid') {
    faults.push(`manifest.endpointPolicy is ${JSON.stringify(manifest.endpointPolicy)}, required "inclusive-grid"`);
  }
  const hex64 = /^[0-9a-f]{64}$/;
  const skelSrc = manifest.source?.skeleton;
  if (
    skelSrc == null ||
    typeof skelSrc.file !== 'string' ||
    skelSrc.file.length === 0 ||
    skelSrc.file.includes('/') ||
    skelSrc.file.includes('\\') ||
    typeof skelSrc.sha256 !== 'string' ||
    !hex64.test(skelSrc.sha256)
  ) {
    faults.push(
      `manifest.source.skeleton is ${JSON.stringify(skelSrc ?? null)}, required { file: <relative name>, sha256: <64-hex> }`,
    );
  }
  const modelSrc = manifest.source?.model;
  if (
    modelSrc !== null &&
    (modelSrc === undefined ||
      modelSrc.file !== MODEL_DOCUMENT_FILE ||
      modelSrc.file.includes('/') ||
      modelSrc.file.includes('\\') ||
      typeof modelSrc.sha256 !== 'string' ||
      !hex64.test(modelSrc.sha256))
  ) {
    faults.push(
      `manifest.source.model is ${JSON.stringify(modelSrc)}, required null or { file: ${JSON.stringify(MODEL_DOCUMENT_FILE)}, sha256: <64-hex> }`,
    );
  }
  if (pages.length === 0) {
    faults.push('sheet pack has 0 pages');
    return faults;
  }
  // The manifest cannot choose the limits used to verify its own gutters.
  if (manifest.padding !== SHEET_PADDING) {
    faults.push(`manifest.padding is ${manifest.padding}, required ${SHEET_PADDING} for ${SHEET_MANIFEST_SPEC}`);
  }
  if (manifest.pageSize !== SHEET_PAGE_SIZE) {
    faults.push(`manifest.pageSize is ${manifest.pageSize}, required ${SHEET_PAGE_SIZE} for ${SHEET_MANIFEST_SPEC}`);
  }
  for (const field of ['pages', 'frames'] as const) {
    if (!Array.isArray(manifest[field])) {
      faults.push(`manifest.${field} is ${JSON.stringify(manifest[field])}, required an array`);
      return faults;
    }
  }
  for (let p = 0; p < pages.length; p++) {
    if (!Object.hasOwn(pages, p) || pages[p] == null) {
      faults.push(`sheet pages[${p}] is missing or null, required a packed page`);
      return faults;
    }
  }
  if (manifest.pages.length !== pages.length) {
    faults.push(`manifest.pages has ${manifest.pages.length} page(s) where ${pages.length} page(s) were packed`);
  }
  if (manifest.frames.length !== expectedUntrimmed.length) {
    faults.push(`manifest.frames has ${manifest.frames.length} frame(s), required ${expectedUntrimmed.length}`);
  }
  if (manifest.sampled !== manifest.frames.length || manifest.frames.length === 0) {
    faults.push(`manifest.sampled is ${manifest.sampled} with ${manifest.frames.length} frame(s), required a matching positive count`);
  }

  const seenInTables = inspectPages(pages, manifest, faults);
  if (seenInTables.size !== manifest.frames.length) {
    faults.push(`sheet tables have ${seenInTables.size} distinct frame keys, required ${manifest.frames.length} from manifest.frames`);
  }

  // Check chronological manifest frames and full-canvas RGBA reconstruction.
  for (let i = 0; i < manifest.frames.length; i++) {
    const mf = manifest.frames[i];
    const wantKey = sheetFrameKey(manifest.namespace, i);
    if (!Object.hasOwn(manifest.frames, i) || mf == null) {
      faults.push(`manifest.frames[${i}] is missing or null, required frame ${JSON.stringify(wantKey)}`);
      continue;
    }
    if (!Number.isFinite(mf.time)) {
      faults.push(`manifest.frames[${i}].time is ${mf.time}, required finite seconds for ${JSON.stringify(wantKey)}`);
    }
    if (mf.index !== i || mf.key !== wantKey) {
      faults.push(
        `manifest.frames[${i}] has index ${mf.index} key ${JSON.stringify(mf.key)}, required index ${i} key ${JSON.stringify(wantKey)}`,
      );
    }
    const found = seenInTables.get(mf.key);
    if (found === undefined) {
      faults.push(`manifest frame ${JSON.stringify(mf.key)} is missing from all sheet*.json tables`);
      continue;
    }
    if (found.pageIndex !== mf.page) {
      faults.push(`manifest frame ${JSON.stringify(mf.key)} states page ${mf.page}, found on page ${found.pageIndex}`);
    }
    if (!found.canReconstruct) continue; // inspectPages already named the invalid cell.
    const entry = found.entry;
    if (
      JSON.stringify(entry.frame) !== JSON.stringify(mf.frame) ||
      JSON.stringify(entry.spriteSourceSize) !== JSON.stringify(mf.spriteSourceSize) ||
      JSON.stringify(entry.sourceSize) !== JSON.stringify(mf.sourceSize) ||
      JSON.stringify(entry.anchor) !== JSON.stringify(mf.anchor)
    ) {
      faults.push(`manifest frame ${JSON.stringify(mf.key)} disagrees with ${pages[found.pageIndex].table}`);
    }
    if (
      entry.spriteSourceSize.x < 0 ||
      entry.spriteSourceSize.y < 0 ||
      entry.spriteSourceSize.w !== entry.frame.w ||
      entry.spriteSourceSize.h !== entry.frame.h ||
      entry.spriteSourceSize.x + entry.spriteSourceSize.w > entry.sourceSize.w ||
      entry.spriteSourceSize.y + entry.spriteSourceSize.h > entry.sourceSize.h
    ) {
      faults.push(
        `frame ${JSON.stringify(mf.key)}: spriteSourceSize ${JSON.stringify(entry.spriteSourceSize)} is incompatible with frame ${JSON.stringify(entry.frame)} and sourceSize ${JSON.stringify(entry.sourceSize)}`,
      );
    }
    const canvas = manifest.pivot?.canvasPx;
    if (!Number.isFinite(entry.anchor?.x) || !Number.isFinite(entry.anchor?.y) ||
        !Number.isFinite(canvas?.x) || !Number.isFinite(canvas?.y)) {
      faults.push(
        `frame ${JSON.stringify(mf.key)}: anchor (${entry.anchor?.x}, ${entry.anchor?.y}) and pivot.canvasPx (${canvas?.x}, ${canvas?.y}), required finite coordinates`,
      );
      continue;
    }
    const pivotErrX = Math.abs(entry.anchor.x * entry.sourceSize.w - canvas.x);
    const pivotErrY = Math.abs(entry.anchor.y * entry.sourceSize.h - canvas.y);
    if (pivotErrX > 1e-6 || pivotErrY > 1e-6) {
      faults.push(
        `frame ${JSON.stringify(mf.key)}: anchor (${entry.anchor.x}, ${entry.anchor.y}) * sourceSize (${entry.sourceSize.w}x${entry.sourceSize.h}) drifts from world-(0,0) canvasPx (${manifest.pivot.canvasPx.x}, ${manifest.pivot.canvasPx.y}) by (${pivotErrX}, ${pivotErrY})`,
      );
    }

    const expected = expectedUntrimmed[i];
    if (!Object.hasOwn(expectedUntrimmed, i) || expected == null) {
      faults.push(`expectedUntrimmed[${i}] is missing or null, required a rendered canvas for frame ${JSON.stringify(mf.key)}`);
      continue;
    }
    if (entry.sourceSize.w !== expected.width || entry.sourceSize.h !== expected.height) {
      faults.push(
        `frame ${JSON.stringify(mf.key)}: sourceSize ${entry.sourceSize.w}x${entry.sourceSize.h} differs from rendered canvas ${expected.width}x${expected.height}`,
      );
      continue;
    }
    const reconstructed = reconstructSheetFrame(pages[found.pageIndex].plate, entry);
    for (let y = 0; y < expected.height; y++) {
      let pixelFault: string | null = null;
      for (let x = 0; x < expected.width; x++) {
        const idx = (y * expected.width + x) * 4;
        if (
          reconstructed.data[idx] !== expected.data[idx] ||
          reconstructed.data[idx + 1] !== expected.data[idx + 1] ||
          reconstructed.data[idx + 2] !== expected.data[idx + 2] ||
          reconstructed.data[idx + 3] !== expected.data[idx + 3]
        ) {
          pixelFault =
            `frame ${JSON.stringify(mf.key)} reconstruction mismatch at canvas pixel (${x}, ${y}): ` +
            `got ${rgbaString(reconstructed.data, idx)}, expected ${rgbaString(expected.data, idx)}`;
          break;
        }
      }
      if (pixelFault !== null) {
        faults.push(pixelFault);
        break;
      }
    }
  }

  return faults;
}

/** Throw `SheetInvariantError` if `sheetPackFaults` finds any fault. */
export function verifySheetPack(
  pages: ReadonlyArray<{ image: string; table: string; plate: Plate; json: SheetJsonHashDocument }>,
  manifest: SheetManifest,
  expectedUntrimmed: readonly Plate[],
  setName: string,
): void {
  const faults = sheetPackFaults(pages, manifest, expectedUntrimmed);
  if (faults.length > 0) {
    throw new SheetInvariantError(`sheet self-check failed on ${JSON.stringify(setName)}: ${faults[0]}`);
  }
}
