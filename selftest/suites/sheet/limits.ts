import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { PROTOCOL_FPS } from '../../../src/render.ts';
import {
  type SheetManifest,
  type SheetJsonHashDocument,
  sheetPackFaults,
  buildSheetSet,
  reconstructSheetFrame,
  sheetNamespaceOf,
  SheetUsageError,
  SHEET_PAGE_SIZE,
} from '../../../src/sheet.ts';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fitFramesViewport, loadPackFromDisk } from './pack.ts';
import { ORIGIN, type SheetFixture } from './fixture.ts';

export function checkSheetLimits(say: (name: string, ok: boolean, detail: string, why: string) => void, fixture: SheetFixture): void {
  const { work, stretchOut, stretchPosable, stretchFrames } = fixture;

  // --- SH15: world (0,0) outside pinned viewport keeps unclamped anchor -----
  {
    const probes: string[] = [];
    const pinnedDir = join(work, 'render-pinned-outside');
    const pinnedRun = runCli([
      'render',
      '--candidate',
      stretchOut,
      '--sheet',
      '--viewport',
      '20,30,100,100',
      '--out',
      pinnedDir,
    ]);
    let anchorStr = '';
    if (pinnedRun.status !== 0) {
      probes.push(`render --sheet --viewport 20,30,100,100 exited ${String(pinnedRun.status)}: ${pinnedRun.stderr.trim()}`);
    } else {
      const pack = loadPackFromDisk(join(pinnedDir, 'bounce'));
      const { x: ax, y: ay } = pack.manifest.pivot.anchor;
      anchorStr = `(${ax.toFixed(4)}, ${ay.toFixed(4)})`;
      if (ax >= 0 || ay <= 1) {
        probes.push(`expected world (0,0) outside viewport 20,30,100,100 to produce ax < 0 and ay > 1, got ${anchorStr}`);
      }
      // Verify clamping anchor to [0, 1] in a frame entry is caught by sheetPackFaults
      const clampedPages = pack.pages.map((p) => {
        const j = JSON.parse(p.jsonText) as SheetJsonHashDocument;
        for (const k of Object.keys(j.frames)) {
          j.frames[k].anchor = { x: Math.max(0, Math.min(1, ax)), y: Math.max(0, Math.min(1, ay)) };
        }
        return { ...p, json: j };
      });
      const clampedManifest = JSON.parse(JSON.stringify(pack.manifest)) as SheetManifest;
      for (const mf of clampedManifest.frames) {
        mf.anchor = { x: Math.max(0, Math.min(1, ax)), y: Math.max(0, Math.min(1, ay)) };
      }
      const clampedFaults = sheetPackFaults(
        clampedPages,
        clampedManifest,
        pack.manifest.frames.map((mf) => {
          const p = pack.pages.find((pg) => pg.image === mf.image)!;
          return reconstructSheetFrame(p.plate, p.json.frames[mf.key]);
        }),
      );
      if (!clampedFaults.some((f) => f.includes('drifts from world-(0,0) canvasPx'))) {
        probes.push('clamping out-of-box anchor to [0, 1] was not caught by sheetPackFaults');
      }
    }
    const ok = probes.length === 0;
    say(
      'SH15_WORLD_ORIGIN_OUTSIDE_PINNED_VIEWPORT_KEEPS_UNCLAMPED_ANCHOR_AND_EXACT_ALIGNMENT',
      ok,
      probeDetail(
        ok,
        probes,
        `--viewport 20,30,100,100 places world (0,0) outside the box at unclamped anchor ${anchorStr}, and clamping it to [0,1] is caught by sheetPackFaults`,
      ),
      ORIGIN,
    );
  }

  // --- SH16: multi-page spill emits numbered pages & related_multi_packs ----
  {
    const probes: string[] = [];
    const bigViewport = fitFramesViewport(stretchFrames.slice(0, 6), 1800);
    const spillPack = buildSheetSet({
      rigName: 'squash',
      setName: 'bounce',
      animation: 'bounce',
      fps: PROTOCOL_FPS,
      maxSide: 1800,
      viewport: bigViewport,
      frames: stretchFrames.slice(0, 6),
      atlasPages: stretchPosable.pages,
      format: 'json-hash',
      pageEdges: 'pot',
    });
    if (spillPack.pages.length < 2) {
      probes.push(`expected multi-page spill at maxSide 1800, got ${spillPack.pages.length} page(s)`);
    } else {
      const expectedNames = spillPack.pages.map((_, i) => (i === 0 ? 'sheet.json' : `sheet${i + 1}.json`));
      for (const p of spillPack.pages) {
        const wantRelated = expectedNames.filter((n) => n !== p.table);
        const gotRelated = p.json.meta.related_multi_packs ?? [];
        if (gotRelated.join(',') !== wantRelated.join(',')) {
          probes.push(`${p.table} related_multi_packs is ${JSON.stringify(gotRelated)}, expected ${JSON.stringify(wantRelated)}`);
        }
        if (Array.isArray(p.json.meta.size)) {
          probes.push(`${p.table} meta.size is an array instead of a single { w, h } object`);
        }
      }
    }
    const ok = probes.length === 0;
    say(
      'SH16_MULTI_PAGE_SPILL_EMITS_NUMBERED_PAGES_AND_RELATED_MULTI_PACKS',
      ok,
      probeDetail(
        ok,
        probes,
        `multi-page spill wrote ${spillPack.pages.length} pages (${spillPack.pages.map((p) => `${p.image} ${p.plate.width}x${p.plate.height}`).join(', ')}) with single-object meta.size and reciprocal meta.related_multi_packs`,
      ),
      ORIGIN,
    );
  }

  // --- SH17: collision-free variant namespaces and CLI/size refusals --------
  {
    const probes: string[] = [];
    const namespaces = [
      sheetNamespaceOf({ rigName: 'hero', setName: 'idle' }),
      sheetNamespaceOf({ rigName: 'hero', setName: 'idle@24fps' }),
      sheetNamespaceOf({ rigName: 'hero', setName: 'idle', skin: 'armor' }),
      sheetNamespaceOf({ rigName: 'hero', setName: 'idle', subset: { mode: 'slots', names: ['cape', 'arm'] } }),
      sheetNamespaceOf({ rigName: 'hero', setName: 'idle', subset: { mode: 'hidden', names: ['cape'] } }),
      sheetNamespaceOf({ rigName: 'hero', setName: 'idle', environment: [{ t: 0, wind: [1, 0] }] }),
    ];
    if (new Set(namespaces).size !== namespaces.length) {
      probes.push(`namespace collision among variants: ${JSON.stringify(namespaces)}`);
    }

    const refusalCases: Array<{ label: string; args: string[]; match: string }> = [
      {
        label: 'unknown --sheet-format',
        args: ['render', '--candidate', stretchOut, '--sheet', '--sheet-format', 'xml', '--out', join(work, 'ref-fmt')],
        match: '--sheet-format "xml"',
      },
      {
        label: '--sheet-format without --sheet',
        args: ['render', '--candidate', stretchOut, '--sheet-format', 'json-hash', '--out', join(work, 'ref-nosheet-fmt')],
        match: '--sheet-format takes --sheet',
      },
      {
        label: '--page-edges on render without --sheet',
        args: ['render', '--candidate', stretchOut, '--page-edges', 'free', '--out', join(work, 'ref-nosheet-edges')],
        match: '--page-edges on render takes --sheet',
      },
      {
        label: 'unknown --page-edges on render --sheet',
        args: ['render', '--candidate', stretchOut, '--sheet', '--page-edges', 'round', '--out', join(work, 'ref-edges')],
        match: '--page-edges "round"',
      },
    ];
    for (const rc of refusalCases) {
      const outPath = rc.args[rc.args.length - 1];
      const r = runCli(rc.args);
      if (r.status !== 2) probes.push(`${rc.label}: exited ${String(r.status)}, expected 2`);
      if (!r.stderr.includes(rc.match)) probes.push(`${rc.label}: stderr ${JSON.stringify(r.stderr.trim())} did not include ${JSON.stringify(rc.match)}`);
      if (existsSync(outPath)) probes.push(`${rc.label}: created ${outPath} on refusal`);
    }

    // Oversized frame > 2048 - 2*2 = 2044 px trimmed edge refused by SheetUsageError
    let oversizedCaught = '';
    try {
      const hugeViewport = fitFramesViewport(stretchFrames.slice(0, 1), 3200);
      buildSheetSet({
        rigName: 'squash',
        setName: 'bounce',
        animation: 'bounce',
        fps: PROTOCOL_FPS,
        maxSide: 3200,
        viewport: hugeViewport,
        frames: stretchFrames.slice(0, 1),
        atlasPages: stretchPosable.pages,
        format: 'json-hash',
        pageEdges: 'pot',
      });
    } catch (e) {
      if (e instanceof SheetUsageError && e.message.includes(String(SHEET_PAGE_SIZE))) {
        oversizedCaught = e.message;
      } else {
        probes.push(`unexpected error on oversized frame: ${String(e)}`);
      }
    }
    if (oversizedCaught === '') probes.push('oversized frame exceeding 2048 page ceiling was not refused with SheetUsageError');

    const ok = probes.length === 0;
    say(
      'SH17_VARIANT_NAMESPACES_DO_NOT_COLLIDE_AND_INVALID_FLAGS_OR_OVERSIZED_FRAMES_ARE_REFUSED',
      ok,
      probeDetail(
        ok,
        probes,
        `${namespaces.length} variant namespaces distinct (${namespaces.join(', ')}); 4 CLI flag refusals exit 2 naming the flag with nothing written; oversized frame refused ("${oversizedCaught}")`,
      ),
      ORIGIN,
    );
  }
}
