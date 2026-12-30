import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { probeDetail, reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { withoutAtlasRects, withoutPages } from '../support/emit-hash-helpers.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import { ROOT } from '../support/root.ts';
import { pageTrimLeaves, ATLAS_RECT_KEYS, rectOfRecord, leafDifferences, documentRegions } from './model-atlas/rectangles.ts';
import { atlasContext } from './model-atlas/probe.ts';
import { checkTrim } from './model-atlas/trim.ts';
import { checkSources } from './model-atlas/sources.ts';
import { checkPages } from './model-atlas/pages.ts';
import { checkStated } from './model-atlas/stated.ts';
import { checkReader } from './model-atlas/reader.ts';

/**
 * Every region record and sequence frame of the compiled model carries the
 * rectangle it draws through (issue #935): the two-atlas build pair, each
 * route's source (loose, `--atlas-in`, `--pack`, none), the base gate, and the
 * core's reader.
 */
function runModelAtlasSuite(): number {
  console.log('\n── model-atlas: every region record and sequence frame carries its atlas rectangle (issue #935), and the document where each region sits on its page (issue #1016) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const work = mkdtempSync(join(harnessTemp(), 'rigc-model-atlas-'));
  const context = atlasContext(work, say);
  checkTrim(context);

  // --- MG02: the STOP report's own pair, on the example it was measured on --
  {
    const exportDir = resolve(ROOT, 'examples', '3-timing-and-spacing', 'export');
    const atlasName = '3-timing-and-spacing.atlas';
    if (!existsSync(join(exportDir, atlasName))) {
      console.log(`  SKIP  MG02 did not run: ${exportDir} is absent (run \`bun run fetch-examples\`).`);
      console.log('          ⚠️ This is a HOLE in this run, not a pass — the example pair of issue #931 was not rebuilt here.');
    } else {
      const probes: string[] = [];
      let detail = '';
      const stage = join(work, 'pair');
      cpSync(exportDir, join(stage, 'export'), { recursive: true, dereference: true });
      const original = readFileSync(join(stage, 'export', atlasName), 'utf8');
      const from = '\tbounds: 377, 28, 80, 80\n';
      if (!original.includes(`square\n${from}`)) probes.push(`${atlasName} no longer states square's bounds as "${from.trim()}", so the pair cannot be planted`);
      else {
        writeFileSync(join(stage, 'export', 'trimmed.atlas'), original.replace(`square\n${from}`, 'square\n\tbounds: 377, 28, 70, 70\n\toffsets: 4, 6, 80, 80\n'));
        const ingest = runCli(['ingest', join(stage, 'export', '3-timing-and-spacing-ess.json'), '--art', 'none', '--out', join(stage, 'specs')]);
        if (ingest.status !== 0) probes.push(`ingest exited ${ingest.status}: ${ingest.stderr.trim().slice(0, 200)}`);
        const outs = [atlasName, 'trimmed.atlas'].map((atlas, i) => {
          const out = join(stage, `out${i}`);
          const run = runCli(['build', '--rig', join(stage, 'specs', 'rig.json'), '--motion', join(stage, 'specs', 'motion.json'), '--atlas-in', join(stage, 'export', atlas), '--out', out]);
          if (run.status !== 0) probes.push(`build against ${atlas} exited ${run.status}: ${run.stderr.trim().split('\n').slice(-2).join(' | ')}`);
          return out;
        });
        const read = (out: string, file: string): string => (existsSync(join(out, file)) ? readFileSync(join(out, file), 'utf8') : '');
        if (probes.length === 0) {
          // Since issue #907 the header carries the setup-pose bounding box, and a trim moves a region's corners — so the two skeletons
          // differ in the header's box and nowhere else, and the documents in `spine.sha256` besides the trim.
          const unboxed = (text: string): string => { const j = JSON.parse(text) as { skeleton: Record<string, unknown> }; for (const k of ['x', 'y', 'width', 'height']) delete j.skeleton[k]; return JSON.stringify(j); };
          if (read(outs[0], 'skeleton.json') === '' || unboxed(read(outs[0], 'skeleton.json')) !== unboxed(read(outs[1], 'skeleton.json'))) probes.push('skeleton.json differs between the two packs outside the header\'s box, or was not written');
          const docs = outs.map((out) => read(out, MODEL_DOCUMENT_FILE));
          const differ = leafDifferences(JSON.parse(docs[0]) as unknown, JSON.parse(docs[1]) as unknown);
          const square = documentRegions(JSON.parse(docs[1]) as unknown).filter((r) => r.region === 'square');
          if (square.length !== 1) probes.push(`${square.length} region record(s) resolve through "square", not one`);
          const stem = square.length === 1 ? `.skins[0].attachments.${square[0].at.split('/')[1]}.${square[0].at.split('/')[2]}.atlas.` : '(none)';
          const pageLeaves = pageTrimLeaves(JSON.parse(docs[1]) as unknown, 'square');
          const boxMoved = read(outs[0], 'skeleton.json') !== read(outs[1], 'skeleton.json');
          const expected = [...['width', 'height', 'offsetX', 'offsetY'].map((k) => `${stem}${k}`), ...pageLeaves, ...(boxMoved ? ['.spine.sha256'] : [])];
          if (pageLeaves.length !== 4 || JSON.stringify(differ) !== JSON.stringify(expected)) probes.push(`the documents differ at [${differ.join(', ')}], not exactly [${expected.join(', ')}]`);
          if (square.length === 1 && rectOfRecord(square[0].record.atlas) !== JSON.stringify([70, 70, 4, 6, 80, 80])) probes.push(`the trimmed build's square reads ${rectOfRecord(square[0].record.atlas)}`);
          const unsigned = (text: string): string => { const j = JSON.parse(text) as Record<string, unknown>; j.spine = { sha256: "" }; return `${JSON.stringify(j, null, 2)}\n`; };
          const strip = (text: string): string | null => { const unpaged = withoutPages(unsigned(text)); return unpaged === null ? null : withoutAtlasRects(unpaged); };
          if (strip(docs[0]) === null || strip(docs[0]) !== strip(docs[1])) probes.push('with the rectangles, the pages and the skeleton digest removed the two documents still differ');
          const before = documentRegions(JSON.parse(docs[0]) as unknown).find((r) => r.region === 'square');
          detail = `examples/3-timing-and-spacing ingested and built against its own pack and against the pack with square's bounds 80x80 turned into 70x70 + offsets 4, 6, 80, 80: skeleton.json identical outside the header's box (${boxMoved ? 'which the trim moved' : 'which the trim did not move'}), the documents differ at exactly ${differ.length} leaves — ${square[0]?.at ?? '?'}'s atlas ${rectOfRecord(before?.record.atlas)} against ${rectOfRecord(square[0]?.record.atlas)} (${ATLAS_RECT_KEYS.join(', ')}), and the same four numbers of square's region in \`pages\``;
        }
      }
      const ok = probes.length === 0;
      say(
        'MG02_THE_EXAMPLE_PAIR_ISSUE_931_MEASURED_NOW_WRITES_TWO_DOCUMENTS_DIFFERING_IN_SQUARES_RECTANGLE',
        ok,
        probeDetail(ok, probes, detail),
        'issue #931\'s decisive measurement, through the tree: the same example built against two packs differing in `square`\'s trim wrote byte-identical documents while spine-core moved the region\'s corners by 11.925 world units; the model now states the trim the pose reads',
      );
    }
  }

  checkSources(context);
  const statedRoutes = checkPages(context);
  checkStated(context, statedRoutes);
  checkReader(context);

  rmSync(context.probe.dirs.dir, { recursive: true, force: true });
  rmSync(work, { recursive: true, force: true });
  return bad;
}

export { runModelAtlasSuite };
