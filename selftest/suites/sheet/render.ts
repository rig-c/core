import { probeDetail } from '../../support/report.ts';
import { PROTOCOL_FPS, FRAMES_SIDECAR, type FramesSidecar } from '../../../src/render.ts';
import {
  type SheetPackedPage,
  SHEET_MANIFEST_FILE,
  sheetPackFaults,
  SHEET_MANIFEST_SPEC,
  buildSheetSet,
  sheetFrameKey,
  sheetPivotOf,
  reconstructSheetFrame,
  SHEET_PADDING,
} from '../../../src/sheet.ts';
import { encodePng } from '../../../tools/plate.ts';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { clonePlate, loadPackFromDisk } from './pack.ts';
import { ORIGIN, type SheetFixture } from './fixture.ts';

export function checkSheetRender(say: (name: string, ok: boolean, detail: string, why: string) => void, fixture: SheetFixture): void {
  const { work, potRenderDir, freeRenderDir, plainRenderDir, potAgainDir, potSpineDir, potRun, freeRun, plainRun, potAgainRun, potSpineRun, stretchPosable, stretchFrames, stretchViewport, stretchUntrimmed } = fixture;

  // --- SH01: positive control under pot and free ----------------------------
  {
    const probes: string[] = [];
    let potArea = 0;
    let freeArea = 0;
    if (potRun.status !== 0) probes.push(`render --sheet (pot) exited ${String(potRun.status)}: ${potRun.stderr.trim()}`);
    if (freeRun.status !== 0) probes.push(`render --sheet --page-edges free exited ${String(freeRun.status)}: ${freeRun.stderr.trim()}`);
    if (probes.length === 0) {
      const potPack = loadPackFromDisk(join(potRenderDir, 'bounce'));
      const freePack = loadPackFromDisk(join(freeRenderDir, 'bounce'));
      probes.push(...sheetPackFaults(potPack.pages, potPack.manifest, stretchUntrimmed));
      probes.push(...sheetPackFaults(freePack.pages, freePack.manifest, stretchUntrimmed));
      for (const p of potPack.pages) {
        const pw = p.plate.width;
        const ph = p.plate.height;
        potArea += pw * ph;
        if ((pw & (pw - 1)) !== 0 || (ph & (ph - 1)) !== 0) {
          probes.push(`pot page ${p.image} is ${pw}x${ph}, not power-of-two`);
        }
      }
      for (const p of freePack.pages) {
        freeArea += p.plate.width * p.plate.height;
      }
      if (freeArea > potArea) {
        probes.push(`free area ${freeArea} exceeds pot area ${potArea}`);
      }
      const potSidecar = JSON.parse(readFileSync(join(potRenderDir, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
      if (potSidecar.sets[0]?.sheet?.manifest !== SHEET_MANIFEST_FILE || potSidecar.sets[0]?.sheet?.pageEdges !== 'pot') {
        probes.push(`frames.json under pot carries unexpected sheet summary: ${JSON.stringify(potSidecar.sets[0]?.sheet ?? null)}`);
      }
      const freeSidecar = JSON.parse(readFileSync(join(freeRenderDir, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
      if (freeSidecar.sets[0]?.sheet?.pageEdges !== 'free') {
        probes.push(`frames.json under free carries unexpected pageEdges: ${JSON.stringify(freeSidecar.sets[0]?.sheet?.pageEdges ?? null)}`);
      }
    }
    const ok = probes.length === 0;
    say(
      'SH01_RENDER_SHEET_EMITS_JSON_HASH_AND_MANIFEST_UNDER_POT_AND_FREE',
      ok,
      probeDetail(
        ok,
        probes,
        `gallery/squash rendered with --sheet under pot (${potArea} px²) and free (${freeArea} px², ${(100 * (1 - freeArea / Math.max(1, potArea))).toFixed(1)}% smaller): sheet.png, sheet.json, ${SHEET_MANIFEST_FILE} (${SHEET_MANIFEST_SPEC}) and ${FRAMES_SIDECAR} sets[].sheet all pass verifySheetPack`,
      ),
      ORIGIN,
    );
  }

  // --- SH02: diagnostic files byte-identical to plain render ----------------
  {
    const probes: string[] = [];
    let comparedFiles = 0;
    let unstrippedDiffers = false;
    if (plainRun.status !== 0) probes.push(`plain render exited ${String(plainRun.status)}`);
    if (potRun.status !== 0) probes.push(`sheet render exited ${String(potRun.status)}`);
    if (probes.length === 0) {
      const plainSet = join(plainRenderDir, 'bounce');
      const sheetSet = join(potRenderDir, 'bounce');
      for (const f of readdirSync(plainSet).sort()) {
        const a = readFileSync(join(plainSet, f));
        const b = readFileSync(join(sheetSet, f));
        comparedFiles++;
        if (!a.equals(b)) probes.push(`bounce/${f} differs between plain render and render --sheet`);
      }
      const plainSidecarRaw = readFileSync(join(plainRenderDir, FRAMES_SIDECAR), 'utf8');
      const sheetSidecarRaw = readFileSync(join(potRenderDir, FRAMES_SIDECAR), 'utf8');
      unstrippedDiffers = plainSidecarRaw !== sheetSidecarRaw;
      if (!unstrippedDiffers) probes.push(`${FRAMES_SIDECAR} did not gain sets[].sheet under --sheet`);
      const strippedObj = JSON.parse(sheetSidecarRaw) as { sets: Array<Record<string, unknown>> };
      for (const s of strippedObj.sets) delete s.sheet;
      const strippedRaw = `${JSON.stringify(strippedObj, null, 2)}\n`;
      if (strippedRaw !== plainSidecarRaw) {
        probes.push(`${FRAMES_SIDECAR} with sets[].sheet removed still differs from plain render's ${FRAMES_SIDECAR}`);
      }
    }
    const ok = probes.length === 0 && comparedFiles > 0 && unstrippedDiffers;
    say(
      'SH02_PLAIN_RENDER_DIAGNOSTIC_FILES_ARE_BYTE_IDENTICAL_WITH_AND_WITHOUT_SHEET',
      ok,
      probeDetail(
        ok,
        probes,
        `${comparedFiles} diagnostic file(s) (every f####.png and contact.png) and ${FRAMES_SIDECAR} (less sets[].sheet) are byte-identical between plain render and render --sheet; unstripped ${FRAMES_SIDECAR} differs by sets[].sheet alone`,
      ),
      ORIGIN,
    );
  }

  // --- SH03: byte determinism across runs and posers ------------------------
  {
    const probes: string[] = [];
    const files = ['sheet.png', 'sheet.json', SHEET_MANIFEST_FILE];
    if (potRun.status !== 0 || potAgainRun.status !== 0 || potSpineRun.status !== 0) {
      probes.push(`one of the three renders failed (${String(potRun.status)}, ${String(potAgainRun.status)}, ${String(potSpineRun.status)})`);
    } else {
      for (const f of files) {
        const b1 = readFileSync(join(potRenderDir, 'bounce', f));
        const b2 = readFileSync(join(potAgainDir, 'bounce', f));
        const b3 = readFileSync(join(potSpineDir, 'bounce', f));
        if (!b1.equals(b2)) probes.push(`${f} differs between two independent core runs`);
        if (!b1.equals(b3)) probes.push(`${f} differs between --poser core and --poser spine`);
        if (f.endsWith('.json')) {
          const text = b1.toString('utf8');
          if (/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) probes.push(`${f} contains an ISO timestamp`);
          if (text.includes(work)) probes.push(`${f} contains the absolute work directory path`);
        }
      }
    }
    const ok = probes.length === 0;
    say(
      'SH03_SHEET_EMIT_IS_BYTE_DETERMINISTIC_ACROSS_RUNS_AND_POSERS_AND_CONTAINS_NO_CLOCK_OR_PATH',
      ok,
      probeDetail(
        ok,
        probes,
        `sheet.png, sheet.json and ${SHEET_MANIFEST_FILE} are byte-for-byte identical across two core runs and --poser spine, with no timestamp or absolute path`,
      ),
      ORIGIN,
    );
  }

  // --- SH04: pack-input order invariance ------------------------------------
  {
    const probes: string[] = [];
    const baseOpts = {
      rigName: 'squash',
      setName: 'bounce',
      animation: 'bounce',
      fps: PROTOCOL_FPS,
      maxSide: 256,
      viewport: stretchViewport,
      frames: stretchFrames,
      atlasPages: stretchPosable.pages,
      format: 'json-hash' as const,
      pageEdges: 'pot' as const,
    };
    const forward = buildSheetSet(baseOpts);
    const reversed = buildSheetSet({ ...baseOpts, reversePackInputs: true });
    const forwardPng = Buffer.from(encodePng(forward.pages[0].plate.width, forward.pages[0].plate.height, forward.pages[0].plate.data));
    const reversedPng = Buffer.from(encodePng(reversed.pages[0].plate.width, reversed.pages[0].plate.height, reversed.pages[0].plate.data));
    if (!forwardPng.equals(reversedPng)) {
      probes.push('sheet.png bytes changed when pack inputs were reversed');
    }
    if (forward.pages[0].jsonText !== reversed.pages[0].jsonText) {
      probes.push('sheet.json text changed when pack inputs were reversed');
    }
    if (forward.manifestText !== reversed.manifestText) {
      probes.push(`${SHEET_MANIFEST_FILE} text changed when pack inputs were reversed`);
    }
    const keys = Object.keys(reversed.pages[0].json.frames);
    const wantKeys = stretchFrames.map((_, i) => sheetFrameKey('squash/bounce', i));
    if (keys.join(',') !== wantKeys.join(',')) {
      probes.push(`reversed pack inputs emitted frame keys out of chronological order: ${keys.slice(0, 4).join(', ')}`);
    }
    const ok = probes.length === 0;
    say(
      'SH04_PACK_INPUT_ORDER_INVARIANCE_KEEPS_SHEET_BYTES_AND_CHRONOLOGICAL_FRAME_KEYS',
      ok,
      probeDetail(
        ok,
        probes,
        `buildSheetSet with reversePackInputs: true produces byte-identical sheet.png (${forwardPng.length} B), sheet.json and ${SHEET_MANIFEST_FILE}, with all ${keys.length} frame keys in chronological order (${keys[0]} .. ${keys[keys.length - 1]})`,
      ),
      ORIGIN,
    );
  }

  // --- SH05: full-canvas RGBA reconstruction & pivot alignment --------------
  {
    const probes: string[] = [];
    const pack = loadPackFromDisk(join(potRenderDir, 'bounce'));
    let totalBytesChecked = 0;
    let diffBytes = 0;
    let maxPivotDrift = 0;
    const wantPivot = sheetPivotOf(stretchViewport);
    for (const mf of pack.manifest.frames) {
      const page = pack.pages.find((p) => p.image === mf.image);
      const entry = page?.json.frames[mf.key];
      const expected = stretchUntrimmed[mf.index];
      if (page === undefined || entry === undefined || expected === undefined) {
        probes.push(`missing page or entry for ${mf.key}`);
        continue;
      }
      const reconstructed = reconstructSheetFrame(page.plate, entry);
      totalBytesChecked += expected.data.length;
      for (let i = 0; i < expected.data.length; i++) {
        if (reconstructed.data[i] !== expected.data[i]) diffBytes++;
      }
      const driftX = Math.abs(entry.anchor.x * entry.sourceSize.w - wantPivot.canvasPx.x);
      const driftY = Math.abs(entry.anchor.y * entry.sourceSize.h - wantPivot.canvasPx.y);
      maxPivotDrift = Math.max(maxPivotDrift, driftX, driftY);
    }
    if (diffBytes > 0) probes.push(`${diffBytes} differing RGBA byte(s) across reconstructed frames`);
    if (maxPivotDrift > 0) probes.push(`max world (0,0) pivot drift ${maxPivotDrift} px`);
    const ok = probes.length === 0 && totalBytesChecked > 0;
    say(
      'SH05_EVERY_FRAME_RECONSTRUCTS_FULL_CANVAS_RGBA_AT_ZERO_DIFFERING_BYTES_AND_ZERO_PIVOT_DRIFT',
      ok,
      probeDetail(
        ok,
        probes,
        `${pack.manifest.frames.length} frame(s), ${totalBytesChecked} RGBA byte(s) compared against untrimmed transparent renders: 0 differing bytes, world (0,0) anchor (${wantPivot.anchor.x.toFixed(6)}, ${wantPivot.anchor.y.toFixed(6)}) -> canvas (${wantPivot.canvasPx.x.toFixed(2)}, ${wantPivot.canvasPx.y.toFixed(2)}) px at 0 px drift`,
      ),
      ORIGIN,
    );
  }

  // --- SH06: 2-px clamped edge extrusion around every cell ------------------
  {
    const pack = loadPackFromDisk(join(potRenderDir, 'bounce'));
    const cleanFaults = sheetPackFaults(pack.pages, pack.manifest, stretchUntrimmed);
    // Plant a corrupted extrusion pixel 1 px above frame 0's top edge
    const mutatedPlate = clonePlate(pack.pages[0].plate);
    const f0 = pack.manifest.frames[0].frame;
    const borderIdx = ((f0.y - 1) * mutatedPlate.width + f0.x) * 4;
    mutatedPlate.data[borderIdx] = (mutatedPlate.data[borderIdx] + 128) & 0xff;
    const mutatedPages: SheetPackedPage[] = [{ ...pack.pages[0], plate: mutatedPlate }];
    const plantedFaults = sheetPackFaults(mutatedPages, pack.manifest, stretchUntrimmed);
    const extrusionFaults = plantedFaults.filter((f) => f.includes('extruded gutter pixel'));
    const ok = cleanFaults.length === 0 && extrusionFaults.length > 0;
    say(
      'SH06_CLAMPED_2PX_EDGE_EXTRUSION_SURROUNDS_EVERY_TRIMMED_CELL',
      ok,
      cleanFaults.length > 0
        ? `unplanted pack failed: ${cleanFaults[0]}`
        : extrusionFaults.length === 0
          ? 'corrupting a 2-px border pixel was not caught by sheetPackFaults'
          : `every ${SHEET_PADDING}-px border pixel around all ${pack.manifest.frames.length} cell(s) matches its clamped cell edge; a corrupted border pixel is caught: ${extrusionFaults[0]}`,
      ORIGIN,
    );
  }
}
