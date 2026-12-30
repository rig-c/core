import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { validate } from '../../support/supplier-journal.ts';
import { buildRootIn } from '../../support/omission-builds.ts';
import { MODEL_DOCUMENT_FILE, modelDocument, pagesOfAtlas } from '../../../src/model.ts';
import { readModel, type CompiledDocument } from '../../../src/core/index.ts';
import { firstPageDifference } from '../../../src/render_core.ts';
import { ROOT } from '../../support/root.ts';
import { buildRectProbe, type AtlasContext } from './probe.ts';

export function checkPages({ probe, work, greenOf, say }: AtlasContext) {
  // What MG09's builds wrote, per route, for MG12 to hold the stated fields of (issue #1026).
  const statedRoutes: Array<{ label: string; doc: CompiledDocument; skeletonText: string; atlasText: string }> = [];

  // --- MG09: the pages section is the written atlas on every route `build` writes one by (issue #1016) --
  {
    const probes: string[] = [];
    let detail = '';
    const galleryRoot = resolve(ROOT, 'gallery');
    const name = existsSync(galleryRoot) ? readdirSync(galleryRoot).sort().find((n) => existsSync(join(galleryRoot, n, 'rig.json')) && existsSync(join(galleryRoot, n, 'motion.json'))) : undefined;
    if (name === undefined) probes.push(`no gallery rig with a rig.json and motion.json under ${galleryRoot}`);
    else {
      const gallery = ['--rig', join(galleryRoot, name, 'rig.json'), '--motion', join(galleryRoot, name, 'motion.json')];
      const packIn = ['--rig', probe.dirs.rigPath, '--motion', probe.motionPath, '--images', probe.dirs.dir, '--atlas-in', probe.trimmed, '--profile', 'spine'];
      const routes: Array<[string, string[], number]> = [
        [`gallery/${name} loose`, gallery, 1],
        [`gallery/${name} --copy-images`, [...gallery, '--copy-images'], 1],
        [`gallery/${name} --pack`, [...gallery, '--pack'], 2],
        [`gallery/${name} --pack --page-edges free`, [...gallery, '--pack', '--page-edges', 'free'], 2],
        ['the trimmed probe --atlas-in', packIn, 1],
        ['the trimmed probe --atlas-in --copy-images', [...packIn, '--copy-images'], 1],
      ];
      const lines: string[] = [];
      let named = '';
      let regions = 0;
      routes.forEach(([label, args, gates], i) => {
        // The probe's routes build inside the probe's own directory (issue #1127); the gallery's art is the checkout's.
        const out = join(args.includes(probe.trimmed) ? buildRootIn(probe.dirs.dir, 'rigc-routes-') : join(work, 'routes'), String(i));
        const run = runCli(['build', ...args, '--out', out]);
        if (run.status !== 0) {
          probes.push(`${label}: build exited ${run.status}: ${run.stderr.trim().split('\n').slice(-2).join(' | ')}`);
          return;
        }
        const a18 = (run.stdout.match(/^ {2}PASS {2}A18_DETERMINISTIC_EMIT$/gm) ?? []).length;
        if (a18 !== gates) probes.push(`${label}: A18 passed ${a18} time(s), not once per gate (${gates})`);
        const doc = readModel(readFileSync(join(out, MODEL_DOCUMENT_FILE), 'utf8'));
        const written = pagesOfAtlas(readFileSync(join(out, 'skeleton.atlas'), 'utf8'));
        statedRoutes.push({ label, doc, skeletonText: readFileSync(join(out, 'skeleton.json'), 'utf8'), atlasText: readFileSync(join(out, 'skeleton.atlas'), 'utf8') });
        if (doc.pages === null) {
          probes.push(`${label}: the document carries no pages`);
          return;
        }
        const differs = firstPageDifference(doc.pages, written);
        if (differs !== null) probes.push(`${label}: the document's pages are not the written atlas's — ${differs}`);
        // Every page the document names is a file, resolved from --out as the core's caller loads it.
        for (const page of doc.pages) if (!existsSync(join(out, page.name))) probes.push(`${label}: page "${page.name}" resolves to no file from ${out}`);
        regions += doc.pages.reduce((n, page) => n + page.regions.length, 0);
        const turned = doc.pages.flatMap((page) => page.regions).filter((r) => r.degrees !== 0).length;
        lines.push(`${label}: ${doc.pages.length} page(s) [${doc.pages.slice(0, 2).map((page) => `${page.name} ${page.width}x${page.height}`).join(', ')}${doc.pages.length > 2 ? ', …' : ''}]${turned > 0 ? `, ${turned} turned` : ''}, A18 x${a18}`);
        // The plant: one region's x moved in the written document is named against the written atlas.
        if (i === 2) {
          const moved = JSON.parse(JSON.stringify(doc.pages)) as typeof doc.pages;
          moved[0].regions[0].x += 1;
          named = firstPageDifference(moved, written) ?? '';
          if (!named.includes(`region ${JSON.stringify(moved[0].regions[0].name)}: x is ${moved[0].regions[0].x} in the document and ${moved[0].regions[0].x - 1} in the atlas`)) probes.push(`${label}: one x moved by 1 read ${JSON.stringify(named)}`);
        }
      });
      detail = `${routes.length} builds through the CLI, ${regions} region(s) in all, each document's pages equal to pagesOfAtlas of the skeleton.atlas written beside it — ${lines.join('; ')}; one x moved by 1 in the packed document is named: "${named}"`;
    }
    const ok = probes.length === 0;
    say(
      'MG09_THE_PAGES_SECTION_IS_THE_WRITTEN_ATLAS_ON_EVERY_ROUTE_AND_A_MOVED_X_IS_NAMED',
      ok,
      probeDetail(ok, probes, detail),
      'issue #1016: #939 left the page, x, y and rotate out of the model because --pack moves them after compile and --copy-images renames every page — so the section is spelled from the atlas build writes, and this holds it to that file on every route that writes one, the two packed gates included',
    );
  }

  // --- MG10: A18 compares the pages section --
  {
    const probes: string[] = [];
    let detail = '';
    const first = buildRectProbe(probe, join(probe.dirs.dir, 'a18-first'), probe.trimmed);
    const second = buildRectProbe(probe, join(probe.dirs.dir, 'a18-second'), probe.trimmed);
    if (greenOf('first', first, probes) && greenOf('second', second, probes)) {
      const a = first.built;
      const b = second.built;
      const a18 = 'A18_DETERMINISTIC_EMIT';
      const gate = (modelText: string) =>
        validate({ skeletonText: a.skeletonText, atlasText: a.atlasText, atlasDir: join(probe.dirs.dir, 'a18-first'), declaredDurations: a.declaredDurations, rig: a.rig, profile: 'spine', modelText: modelDocument(a.model, a.skeletonText, a.atlasText), reEmit: { skeletonText: b.skeletonText, atlasText: b.atlasText, modelText } });
      const clean = gate(modelDocument(b.model, b.skeletonText, b.atlasText));
      if (!clean.passed.includes(a18) || clean.failures.length > 0) probes.push(`two compiles of the trimmed probe are not green: ${clean.failures.map((f) => `${f.assertion}: ${f.detail}`).join(' | ')}`);
      const from = '\tbounds: 46, 0, 12, 12\n';
      if (!b.atlasText.includes(from)) probes.push(`the probe's atlas no longer states "${from.trim()}", so the plant cannot be applied`);
      const planted = gate(modelDocument(b.model, b.skeletonText, b.atlasText.replace(from, '\tbounds: 47, 0, 12, 12\n')));
      const said = planted.failures.filter((f) => f.assertion === a18).map((f) => f.detail);
      if (said.length !== 1 || !said[0].includes(MODEL_DOCUMENT_FILE)) probes.push(`a second document spelled from an atlas with one x moved read ${JSON.stringify(said)}`);
      if (planted.failures.some((f) => f.assertion !== a18)) probes.push(`the plant failed other assertions too: ${planted.failures.filter((f) => f.assertion !== a18).map((f) => f.assertion).join(', ')}`);
      detail = `two compiles of the trimmed probe through --atlas-in pass A18 with their pages compared; the second document spelled from the same atlas with one region's x moved by 1 — the skeleton and atlas texts compared unchanged — fails A18 alone: "${said[0] ?? ''}"`;
    }
    const ok = probes.length === 0;
    say(
      'MG10_A18_COMPARES_THE_PAGES_SECTION_AND_ONE_MOVED_X_TURNS_IT_RED',
      ok,
      probeDetail(ok, probes, detail),
      'issue #1016: the pages section is spelled from an atlas text the build hands the document, which is a second input to the spelling — A18 compares the second compile\'s document spelled from the second compile\'s atlas (from a second, independent pack under --pack), so the new input is covered by the comparison and not assumed deterministic',
    );
  }
  return statedRoutes;
}
