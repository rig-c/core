import { existsSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  SHEET_MANIFEST_FILE,
  reconstructSheetFrame,
  sheetPackFaults,
  type SheetJsonHashDocument,
  type SheetManifest,
} from '../../src/sheet.ts';
import { readPlate, type Plate } from '../plate.ts';
import { failRefusal, isRecord, own, readObject } from './input.ts';

const LIGHT_BG: readonly [number, number, number, number] = [232, 232, 232, 255];
const DARK_BG: readonly [number, number, number, number] = [28, 28, 32, 255];

export interface LoadedSetPack {
  setDir: string;
  lightRef: Uint8Array;
  darkRef: Uint8Array;
  diagnosticLightMaxDelta: number | null;
}

function compositeStraightAlphaOver(
  src: Uint8Array,
  bg: readonly [number, number, number, number],
): Uint8Array {
  const out = new Uint8Array(src.length);
  const bgR = bg[0];
  const bgG = bg[1];
  const bgB = bg[2];
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3]!;
    if (a === 0) {
      out[i] = bgR;
      out[i + 1] = bgG;
      out[i + 2] = bgB;
      out[i + 3] = 255;
    } else if (a === 255) {
      out[i] = src[i]!;
      out[i + 1] = src[i + 1]!;
      out[i + 2] = src[i + 2]!;
      out[i + 3] = 255;
    } else {
      out[i] = Math.round((src[i]! * a + bgR * (255 - a)) / 255);
      out[i + 1] = Math.round((src[i + 1]! * a + bgG * (255 - a)) / 255);
      out[i + 2] = Math.round((src[i + 2]! * a + bgB * (255 - a)) / 255);
      out[i + 3] = 255;
    }
  }
  return out;
}

export function resolveSheetSetDirs(sheetDir: string): string[] {
  if (!existsSync(sheetDir)) {
    failRefusal(`--sheet directory not found at ${sheetDir}`);
  }
  let st;
  try {
    st = statSync(sheetDir);
  } catch (err) {
    failRefusal(`cannot stat --sheet path ${sheetDir}: ${(err as Error).message}`);
  }
  if (!st.isDirectory()) {
    failRefusal(`--sheet path ${sheetDir} is not a directory`);
  }

  const directManifest = join(sheetDir, SHEET_MANIFEST_FILE);
  if (existsSync(directManifest)) {
    return [sheetDir];
  }

  const framesJsonPath = join(sheetDir, 'frames.json');
  if (existsSync(framesJsonPath)) {
    const records = own(readObject(framesJsonPath), 'sets');
    const sets = Array.isArray(records) ? records : [];
    const dirs: string[] = [];
    const seen = new Map<string, number>();
    for (const [index, set] of sets.entries()) {
      const field = `${framesJsonPath} sets[${index}]`;
      if (!isRecord(set)) {
        failRefusal(`${field} is ${JSON.stringify(set)}, required a set record`);
      }
      const dir = own(set, 'dir');
      const sub = typeof dir === 'string' && dir.length > 0 ? dir : own(set, 'animation');
      const declaredSheet = Object.hasOwn(set, 'sheet');
      if (typeof sub !== 'string' || sub.length === 0) {
        if (declaredSheet) failRefusal(`${field} declares a sheet without a directory or animation name`);
        continue;
      }
      const candidate = join(sheetDir, sub);
      const manifestPath = join(candidate, SHEET_MANIFEST_FILE);
      if (!existsSync(manifestPath)) {
        if (declaredSheet) failRefusal(`${field} declares a sheet but its manifest is missing at ${manifestPath}`);
        continue;
      }
      let realDir: string;
      try {
        realDir = realpathSync(candidate);
      } catch (err) {
        failRefusal(`${field} cannot resolve sheet directory ${candidate}: ${(err as Error).message}`);
      }
      const prior = seen.get(realDir);
      if (prior !== undefined) {
        failRefusal(`${field} references duplicate sheet directory ${candidate} (also listed by sets[${prior}])`);
      }
      seen.set(realDir, index);
      dirs.push(candidate);
    }
    if (dirs.length === 0) {
      failRefusal(
        `${framesJsonPath} contains no animation set with ${SHEET_MANIFEST_FILE} (re-run "rigc render --sheet" first)`,
      );
    }
    return dirs;
  }

  failRefusal(
    `neither ${SHEET_MANIFEST_FILE} nor frames.json found in ${sheetDir} (pass a "rigc render --sheet" output directory or set directory)`,
  );
}

export function loadAndVerifySetOnHost(setDir: string): LoadedSetPack {
  const manifestPath = join(setDir, SHEET_MANIFEST_FILE);
  const manifest = readObject(manifestPath) as unknown as SheetManifest;

  if (!Array.isArray(manifest.pages) || manifest.pages.length === 0) {
    failRefusal(`${manifestPath} has no pages[] entries`);
  }
  if (!Array.isArray(manifest.frames) || manifest.frames.length === 0) {
    failRefusal(`${manifestPath} has no frames[] entries`);
  }
  if (typeof manifest.namespace !== 'string' || manifest.namespace.length === 0) {
    failRefusal(`${manifestPath} namespace is ${JSON.stringify(manifest.namespace)}, required a nonempty string`);
  }
  const w = manifest.sourceSize?.w;
  const h = manifest.sourceSize?.h;
  if (!Number.isSafeInteger(w) || w <= 0 || !Number.isSafeInteger(h) || h <= 0 || !Number.isSafeInteger(w * h * 4)) {
    failRefusal(`${manifestPath} sourceSize is ${w}x${h}, required positive integer dimensions with a safe RGBA byte count`);
  }

  const pages: Array<{ image: string; table: string; plate: Plate; json: SheetJsonHashDocument }> = [];
  for (const [index, p] of manifest.pages.entries()) {
    for (const field of ['image', 'table'] as const) {
      const name = own(p, field);
      if (typeof name !== 'string' || name.length === 0) {
        failRefusal(`${manifestPath} pages[${index}].${field} is ${JSON.stringify(name)}, required a filename`);
      }
    }
    const imgPath = join(setDir, p.image);
    const tblPath = join(setDir, p.table);
    if (!existsSync(imgPath)) {
      failRefusal(`${manifestPath} references missing page image ${imgPath}`);
    }
    if (!existsSync(tblPath)) {
      failRefusal(`${manifestPath} references missing page descriptor ${tblPath}`);
    }
    const plate = readHostPlate(imgPath);
    const json = readObject(tblPath) as unknown as SheetJsonHashDocument;
    pages.push({ image: p.image, table: p.table, plate, json });
  }

  const untrimmed: Plate[] = [];
  for (const [index, mf] of manifest.frames.entries()) {
    const key = own(mf, 'key');
    if (typeof key !== 'string') {
      failRefusal(`${manifestPath} frames[${index}].key is ${JSON.stringify(key)}, required a frame key`);
    }
    const page = Number.isSafeInteger(mf.page) ? pages[mf.page] : undefined;
    if (page === undefined) {
      failRefusal(`${manifestPath} frame ${JSON.stringify(mf.key)} references missing page index ${mf.page}`);
    }
    const tablePath = join(setDir, page.table);
    const frames = page.json.frames;
    if (!isRecord(frames)) {
      failRefusal(`${tablePath} frames is ${JSON.stringify(frames)}, required a frame key table`);
    }
    if (!Object.hasOwn(frames, key)) {
      failRefusal(`${manifestPath} frame ${JSON.stringify(key)} is missing from ${page.table}`);
    }
    const entry = frames[key];
    if (!isRecord(entry)) {
      failRefusal(`${tablePath} frame ${JSON.stringify(key)} is ${JSON.stringify(entry)}, required a frame record`);
    }
    // The browser sizes both reference slices from the manifest's shared canvas.
    if (entry.sourceSize?.w !== w || entry.sourceSize?.h !== h) {
      failRefusal(`${tablePath} frame ${JSON.stringify(key)} sourceSize is ${entry.sourceSize?.w}x${entry.sourceSize?.h}, required ${w}x${h} from ${manifestPath}`);
    }
    try {
      untrimmed.push(reconstructSheetFrame(page.plate, entry));
    } catch (err) {
      failRefusal(`${tablePath} frame ${JSON.stringify(key)}: ${(err as Error).message}`);
    }
  }

  const hostFaults = sheetPackFaults(pages, manifest, untrimmed);
  if (hostFaults.length > 0) {
    failRefusal(`host pre-check failed on ${setDir}: ${hostFaults[0]}`);
  }

  const frameBytes = w * h * 4;
  const lightRef = new Uint8Array(frameBytes * untrimmed.length);
  const darkRef = new Uint8Array(frameBytes * untrimmed.length);
  let diagnosticLightMaxDelta: number | null = null;

  for (let i = 0; i < untrimmed.length; i++) {
    const u = untrimmed[i]!;
    const lComp = compositeStraightAlphaOver(u.data, LIGHT_BG);
    const dComp = compositeStraightAlphaOver(u.data, DARK_BG);
    lightRef.set(lComp, i * frameBytes);
    darkRef.set(dComp, i * frameBytes);

    // If diagnostic f####.png exists on disk, measure max channel delta against lightRef.
    const diagName = `f${String(i).padStart(4, '0')}.png`;
    const diagPath = join(setDir, diagName);
    if (existsSync(diagPath)) {
      const diagPlate = readHostPlate(diagPath);
      if (diagPlate.width === w && diagPlate.height === h) {
        let maxD: number = diagnosticLightMaxDelta ?? 0;
        for (let b = 0; b < frameBytes; b++) {
          const d = Math.abs(diagPlate.data[b]! - lComp[b]!);
          if (d > maxD) maxD = d;
        }
        diagnosticLightMaxDelta = maxD;
      }
    }
  }

  return {
    setDir,
    lightRef,
    darkRef,
    diagnosticLightMaxDelta,
  };
}

function readHostPlate(path: string): Plate {
  try {
    return readPlate(path);
  } catch (err) {
    failRefusal(`failed to read ${path}: ${(err as Error).message}`);
  }
}
