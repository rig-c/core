/**
 * Measure a `rigc render --sheet` pack through the real `pixi.js@8.22.0`
 * (`PIXI.Assets.load` / `PIXI.Spritesheet`) and `phaser@3.90.0`
 * (`Phaser.Textures.Parsers.JSONHash` / `addAtlasJSONHash`) loaders inside
 * headless Playwright Chromium (issue #1560, Bar 3).
 *
 * `src/sheet.ts` proves the internal contract (`verifySheetPack`, `SH01`–`SH21`):
 * trimming, 2-px clamped edge extrusion, non-overlapping padded cells, deterministic
 * emission, and 0-byte reconstruction onto an untrimmed canvas. That still leaves
 * the consumer side of the claim: whether PixiJS and Phaser 3 agree on what our
 * `sheet*.json` (`json-hash`) means when their own parsers and renderers read it.
 *
 * This tool runs outside `bun run selftest` for the same reason
 * `tools/editor_roundtrip.ts` does: it launches an external headless browser.
 * Its refusals (missing browser executable, unpinned or mismatched `phaser` /
 * `pixi.js` versions, bad flags, missing `sheet-manifest.json`) run before any
 * browser is spawned and are held by selftest controls (`SH22`–`SH25`, `SH35`–`SH36`).
 *
 * Usage:
 *   bun tools/sheet_readers.ts --sheet <dir> [--browser <path>] [--package-root <dir>] [--timeout <s>]
 */

import { resolve } from 'node:path';
import { runBrowserHarness, verifyBrowserExecutable } from './sheet_readers/browser.ts';
import { loadAndVerifySetOnHost, resolveSheetSetDirs } from './sheet_readers/host-sheet.ts';
import { failRefusal } from './sheet_readers/input.ts';
import { parseCliArgs } from './sheet_readers/options.ts';
import { REQUIRED_READER_PINS, verifyPinnedReaderPackages } from './sheet_readers/pins.ts';

export { defaultPlaywrightBrowserPath } from './sheet_readers/options.ts';
export { REQUIRED_READER_PINS, verifyPinnedReaderPackages };

async function main(): Promise<void> {
  const opts = parseCliArgs(process.argv.slice(2), resolve(import.meta.dir, '..'));

  // Step 0a: Verify pinned devDependencies, bun.lock, and node_modules before touching the browser.
  const bundles = verifyPinnedReaderPackages(opts.packageRoot);

  // Step 0b: Verify --sheet directory and reconstruct reference frames on the host.
  const setDirs = resolveSheetSetDirs(opts.sheetDir);
  const loadedSets = setDirs.map((dir) => loadAndVerifySetOnHost(dir));

  // Step 0c: Verify the Playwright Chromium executable exists and reports its version.
  const browserVersion = verifyBrowserExecutable(opts.browserPath);

  const payload = await runBrowserHarness(opts.browserPath, opts.timeoutSec, loadedSets, bundles);

  if (payload.error !== undefined) {
    failRefusal(`browser harness threw: ${payload.error}`);
  }
  const reports = payload.sets ?? [];
  if (reports.length !== loadedSets.length) {
    failRefusal(`browser harness reported ${reports.length} set(s), expected ${loadedSets.length}`);
  }

  console.log(`browser: ${browserVersion} (${opts.browserPath})`);
  console.log(
    `readers: pixi.js@${payload.pixiVersion ?? 'unknown'} (pinned ${REQUIRED_READER_PINS['pixi.js']}), ` +
      `phaser@${payload.phaserVersion ?? 'unknown'} (pinned ${REQUIRED_READER_PINS.phaser})`,
  );

  const allFaults: string[] = [];
  for (let i = 0; i < reports.length; i++) {
    const rep = reports[i]!;
    const hostPack = loadedSets[i]!;
    const diagNote =
      hostPack.diagnosticLightMaxDelta !== null
        ? `, host diagnostic f####.png vs lightRef maxDelta=${hostPack.diagnosticLightMaxDelta}`
        : '';
    console.log(
      `\nset ${rep.namespace} (${rep.pagesCount} page(s), ${rep.framesCount} frame(s)${diagNote}):`,
    );
    console.log(
      `  pixi.js@${rep.pixi.version}: textures=${rep.pixi.totalTexturesLoaded}/${rep.framesCount}, ` +
        `linkedSheets=${rep.pixi.linkedSheetsCount}, related_multi_packs=${JSON.stringify(rep.pixi.relatedMultiPacks)}, ` +
        `trimmed=${rep.pixi.trimmedFramesCount}, empty=${rep.pixi.emptyFramesCount}, ` +
        `maxPivotDriftPx=${rep.pixi.maxPivotDriftPx}, chrono=${rep.pixi.chronologicalOrderHeld}, ` +
        `multipage=${rep.pixi.multipageMembershipHeld}, alphaMode=${rep.pixi.alphaMode}, ` +
        `lightBg(maxDelta=${rep.pixi.lightBgMaxChannelDelta}, diffPx=${rep.pixi.lightBgDiffPixels}), ` +
        `darkBg(maxDelta=${rep.pixi.darkBgMaxChannelDelta}, diffPx=${rep.pixi.darkBgDiffPixels}) — ` +
        `${rep.pixi.faults.length === 0 ? 'PASS' : `FAIL (${rep.pixi.faults.length})`}`,
    );
    for (const f of rep.pixi.faults) {
      console.error(`    pixi fault: ${f}`);
      allFaults.push(`${rep.namespace} [pixi.js]: ${f}`);
    }

    console.log(
      `  phaser@${rep.phaser.version}: frames=${rep.phaser.totalFramesLoaded}/${rep.framesCount}, ` +
        `sources=${rep.phaser.textureSourcesCount}/${rep.pagesCount}, ` +
        `trimmed=${rep.phaser.trimmedFramesCount}, empty=${rep.phaser.emptyFramesCount}, ` +
        `maxPivotDriftPx=${rep.phaser.maxPivotDriftPx}, chrono=${rep.phaser.chronologicalOrderHeld}, ` +
        `multipage=${rep.phaser.multipageMembershipHeld}, ` +
        `lightBg(maxDelta=${rep.phaser.lightBgMaxChannelDelta}, diffPx=${rep.phaser.lightBgDiffPixels}), ` +
        `darkBg(maxDelta=${rep.phaser.darkBgMaxChannelDelta}, diffPx=${rep.phaser.darkBgDiffPixels}) — ` +
        `${rep.phaser.faults.length === 0 ? 'PASS' : `FAIL (${rep.phaser.faults.length})`}`,
    );
    for (const f of rep.phaser.faults) {
      console.error(`    phaser fault: ${f}`);
      allFaults.push(`${rep.namespace} [phaser]: ${f}`);
    }
  }

  if (allFaults.length > 0) {
    failRefusal(`${allFaults.length} reader check(s) failed; first: ${allFaults[0]}`);
  }
  console.log(`\nPASS: ${reports.length} set(s) verified in pixi.js@${REQUIRED_READER_PINS['pixi.js']} and phaser@${REQUIRED_READER_PINS.phaser}`);
}

if (import.meta.main) {
  await main();
}
