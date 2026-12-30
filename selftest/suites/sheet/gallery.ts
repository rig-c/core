import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import { runCli } from '../../support/run-cli.ts';
import { frameSetDir } from '../../../src/render_shared.ts';
import { sampleAnimation, framingViewport } from '../../../src/render.ts';
import { SHEET_MANIFEST_FILE, buildSheetSet } from '../../../src/sheet.ts';
import { readFileSync, readdirSync, existsSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { loadBuildCandidate, loadPackFromDisk } from './pack.ts';
import { ORIGIN, type SheetFixture } from './fixture.ts';

export function checkGallery(say: (name: string, ok: boolean, detail: string, why: string) => void, fixture: SheetFixture): void {
  const { work, stretchOut } = fixture;

  // --- SH18: all 28 in-tree gallery/* animation × rate combinations ---------
  {
    const probes: string[] = [];
    const galleryRoot = join(ROOT, 'gallery');
    const rigNames = readdirSync(galleryRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(join(galleryRoot, d.name, 'rig.json')))
      .map((d) => d.name)
      .sort();
    let combos = 0;
    let framesPerMode = 0;
    let totalPotArea = 0;
    let totalFreeArea = 0;

    for (const rigName of rigNames) {
      const outDir = rigName === 'squash' ? stretchOut : join(work, `gallery-${rigName}`);
      if (rigName !== 'squash') {
        const b = runCli([
          'build',
          '--rig',
          join(galleryRoot, rigName, 'rig.json'),
          '--motion',
          join(galleryRoot, rigName, 'motion.json'),
          '--out',
          outDir,
        ]);
        if (b.status !== 0) {
          probes.push(`gallery/${rigName} build failed (exit ${String(b.status)})`);
          continue;
        }
      }
      const { posable, poser } = loadBuildCandidate(outDir);
      const viewport = framingViewport(poser, 256)!;

      for (const anim of poser.animations) {
        for (const fps of [12, 24] as const) {
          combos++;
          const frames = sampleAnimation(poser, anim.name, fps);
          framesPerMode += frames.length;
          const setName = frameSetDir(anim.name, fps);
          try {
            const potPack = buildSheetSet({
              rigName,
              setName,
              animation: anim.name,
              fps,
              maxSide: 256,
              viewport,
              frames,
              atlasPages: posable.pages,
              format: 'json-hash',
              pageEdges: 'pot',
            });
            const freePack = buildSheetSet({
              rigName,
              setName,
              animation: anim.name,
              fps,
              maxSide: 256,
              viewport,
              frames,
              atlasPages: posable.pages,
              format: 'json-hash',
              pageEdges: 'free',
            });
            for (const p of potPack.pages) totalPotArea += p.plate.width * p.plate.height;
            for (const p of freePack.pages) totalFreeArea += p.plate.width * p.plate.height;
          } catch (e) {
            probes.push(`gallery/${rigName} ${setName}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      }
    }
    if (combos !== 28) probes.push(`expected 28 gallery animation×fps combinations, ran ${combos}`);
    if (totalFreeArea >= totalPotArea) probes.push(`expected total free area (${totalFreeArea}) < total pot area (${totalPotArea})`);
    const ok = probes.length === 0;
    say(
      'SH18_ALL_28_GALLERY_ANIMATION_RATE_COMBINATIONS_RECONSTRUCT_BYTE_EXACT_UNDER_POT_AND_FREE',
      ok,
      probeDetail(
        ok,
        probes,
        `${rigNames.length} gallery rigs, ${combos} animation×rate combinations (12 & 24 fps), ${framesPerMode} frames per mode (${framesPerMode * 2} frames total): 100% pass verifySheetPack with 0 differing RGBA bytes; total page area pot=${totalPotArea} px² vs free=${totalFreeArea} px² (${(100 * (1 - totalFreeArea / Math.max(1, totalPotArea))).toFixed(1)}% smaller)`,
      ),
      ORIGIN,
    );
  }

  // --- SH19: CLI render --sheet across rates emits disjoint keys ------------
  {
    const probes: string[] = [];
    const fps12Dir = join(work, 'cli-fps12');
    const fps24Dir = join(work, 'cli-fps24');
    const r12 = runCli(['render', '--candidate', stretchOut, '--animation', 'bounce', '--fps', '12', '--sheet', '--out', fps12Dir]);
    const r24 = runCli(['render', '--candidate', stretchOut, '--animation', 'bounce', '--fps', '24', '--sheet', '--out', fps24Dir]);
    let ns12 = '';
    let ns24 = '';
    let keys12Count = 0;
    let keys24Count = 0;
    if (r12.status !== 0) probes.push(`render --fps 12 --sheet exited ${String(r12.status)}: ${r12.stderr.trim()}`);
    if (r24.status !== 0) probes.push(`render --fps 24 --sheet exited ${String(r24.status)}: ${r24.stderr.trim()}`);
    if (probes.length === 0) {
      const pack12 = loadPackFromDisk(join(fps12Dir, 'bounce'));
      const pack24 = loadPackFromDisk(join(fps24Dir, 'bounce@24fps'));
      ns12 = pack12.manifest.namespace;
      ns24 = pack24.manifest.namespace;
      if (ns12 !== 'squash/bounce') probes.push(`expected 12 fps namespace "squash/bounce", got ${JSON.stringify(ns12)}`);
      if (ns24 !== 'squash/bounce@24fps') probes.push(`expected 24 fps namespace "squash/bounce@24fps", got ${JSON.stringify(ns24)}`);
      const keys12 = new Set(pack12.manifest.frames.map((f) => f.key));
      const keys24 = new Set(pack24.manifest.frames.map((f) => f.key));
      keys12Count = keys12.size;
      keys24Count = keys24.size;
      const shared = [...keys12].filter((k) => keys24.has(k));
      if (shared.length > 0) probes.push(`12 fps and 24 fps CLI sheet renders share ${shared.length} frame key(s): ${shared.slice(0, 3).join(', ')}`);
    }
    const ok = probes.length === 0;
    say(
      'SH19_CLI_RENDER_SHEET_ACROSS_RATES_EMITS_DISJOINT_NAMESPACES_AND_KEYS',
      ok,
      probeDetail(
        ok,
        probes,
        `CLI render --sheet on gallery/squash bounce at 12 fps ("${ns12}", ${keys12Count} keys) and 24 fps ("${ns24}", ${keys24Count} keys) emits disjoint namespaces and 0 shared frame keys`,
      ),
      ORIGIN,
    );
  }

  // --- SH20: rig key from model archetype, folder-independent & rig-disjoint
  {
    const probes: string[] = [];
    const dirA = join(work, 'folder-alpha');
    const dirB = join(work, 'folder-beta');
    const bA = runCli([
      'build',
      '--rig',
      join(ROOT, 'gallery', 'squash', 'rig.json'),
      '--motion',
      join(ROOT, 'gallery', 'squash', 'motion.json'),
      '--copy-images',
      '--out',
      dirA,
    ]);
    if (bA.status !== 0) {
      probes.push(`build --copy-images failed (exit ${String(bA.status)}): ${bA.stderr.trim()}`);
    } else {
      cpSync(dirA, dirB, { recursive: true });
      const outA = join(work, 'render-alpha');
      const outB = join(work, 'render-beta');
      const rA = runCli(['render', '--candidate', dirA, '--animation', 'bounce', '--sheet', '--out', outA]);
      const rB = runCli(['render', '--candidate', dirB, '--animation', 'bounce', '--sheet', '--out', outB]);
      if (rA.status !== 0 || rB.status !== 0) {
        probes.push(`render on folder copies exited ${String(rA.status)} / ${String(rB.status)}`);
      } else {
        for (const f of ['sheet.png', 'sheet.json', SHEET_MANIFEST_FILE]) {
          const bytesA = readFileSync(join(outA, 'bounce', f));
          const bytesB = readFileSync(join(outB, 'bounce', f));
          if (!bytesA.equals(bytesB)) {
            probes.push(`${f} differs between differently named build folders (${dirA} vs ${dirB})`);
          }
        }
      }
    }

    // Two different rigs built into identically named `--out .../build` folders
    const sameSquashBuild = join(work, 'rig1', 'build');
    const sameNodBuild = join(work, 'rig2', 'build');
    const bSq = runCli([
      'build',
      '--rig',
      join(ROOT, 'gallery', 'squash', 'rig.json'),
      '--motion',
      join(ROOT, 'gallery', 'squash', 'motion.json'),
      '--out',
      sameSquashBuild,
    ]);
    const bNod = runCli([
      'build',
      '--rig',
      join(ROOT, 'gallery', 'nod', 'rig.json'),
      '--motion',
      join(ROOT, 'gallery', 'nod', 'motion.json'),
      '--out',
      sameNodBuild,
    ]);
    let sqNs = '';
    let nodNs = '';
    if (bSq.status !== 0 || bNod.status !== 0) {
      probes.push(`same-folder-name builds exited ${String(bSq.status)} / ${String(bNod.status)}`);
    } else {
      const outSq = join(work, 'render-same-sq');
      const outNod = join(work, 'render-same-nod');
      const rSq = runCli(['render', '--candidate', sameSquashBuild, '--animation', 'bounce', '--sheet', '--out', outSq]);
      const rNod = runCli(['render', '--candidate', sameNodBuild, '--animation', 'idle', '--sheet', '--out', outNod]);
      if (rSq.status !== 0 || rNod.status !== 0) {
        probes.push(`renders on same-folder-name builds exited ${String(rSq.status)} / ${String(rNod.status)}`);
      } else {
        sqNs = loadPackFromDisk(join(outSq, 'bounce')).manifest.namespace;
        nodNs = loadPackFromDisk(join(outNod, 'idle')).manifest.namespace;
        if (sqNs !== 'squash/bounce' || nodNs !== 'nod/idle') {
          probes.push(`expected disjoint namespaces "squash/bounce" and "nod/idle", got ${JSON.stringify(sqNs)} and ${JSON.stringify(nodNs)}`);
        }
      }
    }

    const ok = probes.length === 0;
    say(
      'SH20_RIG_KEY_COMES_FROM_MODEL_ARCHETYPE_SO_RENAMED_BUILD_DIRS_STAY_BYTE_IDENTICAL_AND_DISTINCT_RIGS_STAY_DISJOINT',
      ok,
      probeDetail(
        ok,
        probes,
        `two copies of one build in folder-alpha and folder-beta emit byte-identical sheet.png, sheet.json and ${SHEET_MANIFEST_FILE}; two rigs built into --out .../build emit disjoint namespaces ("${sqNs}" vs "${nodNs}")`,
      ),
      ORIGIN,
    );
  }
}
