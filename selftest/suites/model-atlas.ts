import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { probeDetail, reportCase } from '../support/report.ts';
import { type ProbeDirs } from '../support/probe-refusal.ts';
import { runCli } from '../support/run-cli.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { withoutAtlasRects, withoutPages, withoutStated } from '../support/emit-hash-helpers.ts';
import { validate } from '../support/supplier-journal.ts';
import { buildRootIn } from '../support/omission-builds.ts';
import { TextureAtlas } from '@esotericsoftware/spine-core';
import { compile, editorNamesInOrder, type CompileOptions } from '../../src/compile.ts';
import {
  MODEL_DOCUMENT_FILE,
  modelDocument,
  type CompiledModel,
  type ModelRegionAttachment,
  type ModelPage,
  pagesOfAtlas,
} from '../../src/model.ts';
import { type CompileResult } from '../../src/types.ts';
import { parseAtlasText } from '../../src/atlas.ts';
import { atlasScales } from '../../src/render.ts';
import { type ValidateReport } from '../../src/validate.ts';
import { validateModel, type ModelReport } from '../../src/assertions/model/index.ts';
import { readModel, type CompiledDocument, type CoreStated } from '../../src/core/index.ts';
import { firstPageDifference } from '../../src/render_core.ts';
import { writeProbePng } from '../support/probe-rig.ts';
import { gateTextsOf, coreRefusal, modelDocumentRefusal } from '../support/model-probes.ts';
import { ROOT } from '../support/root.ts';

/**
 * Every way a `rigc-compiled/3` document's stated fields differ from the
 * Spine files written beside it (issue #1026), each starting with the field's
 * name: `stage` against whether the header carries a box at all — since issue
 * #907 the header's four are the setup-pose bounding box, not the stage, so
 * what the two still share is the absence: a stage stated `null` writes no box
 * and a stated stage over a drawn, posed rig writes one (`tools/core_gate.ts`'s
 * bounds rows hold the box's numbers) — `editorOrder.animations` against the keys of `animations` in the
 * file's order, `editorOrder.skins` against `skins[]` and each one's
 * `attachments` keys, `pages[i].pma` against spine-core's `TextureAtlas`, and
 * the pages' `scale` statements against `atlasScales` over the atlas text —
 * the readings `render` and `check` made off the files before the document
 * stated them.
 */
function statedDifferences(doc: CompiledDocument, skeletonText: string, atlasText: string): string[] {
  if (doc.stated === null) return [`stated: a ${doc.spec} document states no stage or editor order`];
  const out: string[] = [];
  const file = JSON.parse(skeletonText) as { skeleton?: Record<string, unknown>; skins?: Array<{ name: string; attachments?: Record<string, unknown> }>; animations?: Record<string, unknown> };
  const head = file.skeleton ?? {};
  const fileBox = ['x', 'y', 'width', 'height'].some((k) => k in head) ? { x: head.x, y: head.y, width: head.width, height: head.height } : null;
  if ((doc.stated.stage === null) !== (fileBox === null)) out.push(`stage is ${JSON.stringify(doc.stated.stage)} in the document and skeleton.json's header carries ${fileBox === null ? 'no box' : `the box ${JSON.stringify(fileBox)}`}`);
  const animations = Object.keys(file.animations ?? {});
  if (JSON.stringify(doc.stated.editorOrder.animations) !== JSON.stringify(animations)) out.push(`editorOrder.animations is [${doc.stated.editorOrder.animations.join(', ')}] and skeleton.json keys [${animations.join(', ')}]`);
  const skins = (file.skins ?? []).map((k) => ({ name: k.name, slots: Object.keys(k.attachments ?? {}) }));
  if (JSON.stringify(doc.stated.editorOrder.skins) !== JSON.stringify(skins)) out.push(`editorOrder.skins is ${JSON.stringify(doc.stated.editorOrder.skins).slice(0, 160)} and skeleton.json lists ${JSON.stringify(skins).slice(0, 160)}`);
  const pages = doc.pages ?? [];
  const atlasPages = new TextureAtlas(atlasText).pages;
  if (pages.length !== atlasPages.length) out.push(`pages: the document states ${pages.length} page(s), the atlas has ${atlasPages.length}`);
  pages.forEach((page, i) => {
    if (atlasPages[i] !== undefined && page.pma !== atlasPages[i].pma) out.push(`pages[${i}].pma is ${JSON.stringify(page.pma)} in the document and ${atlasPages[i].pma} in spine-core's reading of the atlas`);
  });
  const scales = pages.flatMap((page) => (typeof page.scale === 'number' ? [page.scale] : []));
  if (JSON.stringify(scales) !== JSON.stringify(atlasScales(atlasText))) out.push(`pages scale: the document states [${scales.join(', ')}] and the atlas's scale: lines read [${atlasScales(atlasText).join(', ')}]`);
  return out;
}

/** Each page-region leaf a trim moves, `.pages[p].regions[j].<key>`, for the first region of `name` in a written document's `pages` — the four numbers MG01 and MG02 expect to move with the record's rectangle (issue #1016). */
function pageTrimLeaves(doc: unknown, name: string): string[] {
  const pages = (doc as { pages?: Array<{ regions?: Array<{ name?: string }> }> }).pages ?? [];
  for (let p = 0; p < pages.length; p++) {
    const j = (pages[p].regions ?? []).findIndex((r) => r.name === name);
    if (j >= 0) return ['width', 'height', 'offsetX', 'offsetY'].map((k) => `.pages[${p}].regions[${j}].${k}`);
  }
  return [];
}

// ---------------------------------------------------------------------------
// the compiled model's atlas rectangles (issue #935, step 1g of #380)
// ---------------------------------------------------------------------------

/** The six fields of `ModelAtlasRect`, in its order — hand-written: the writer's list and this one drifting apart is the failure. */
const ATLAS_RECT_KEYS = ['width', 'height', 'offsetX', 'offsetY', 'originalWidth', 'originalHeight'] as const;

/** A region's six numbers, as the atlas states them, in `ModelAtlasRect`'s order. */
function rectOfRegion(region: { width: number; height: number; offsetX: number; offsetY: number; originalWidth: number; originalHeight: number }): string {
  return JSON.stringify(ATLAS_RECT_KEYS.map((k) => region[k]));
}

/** A document rectangle's six numbers in the same order, or `null` spelled out. */
function rectOfRecord(rect: unknown): string {
  if (rect === null || typeof rect !== 'object') return String(rect);
  const r = rect as Record<string, unknown>;
  return JSON.stringify(ATLAS_RECT_KEYS.map((k) => r[k]));
}

/** Every leaf path at which two parsed JSON values differ, in document order. */
function leafDifferences(a: unknown, b: unknown, at = ''): string[] {
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (Array.isArray(a) && Array.isArray(b)) {
    const out: string[] = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) out.push(...leafDifferences(a[i], b[i], `${at}[${i}]`));
    return out;
  }
  if (isObject(a) && isObject(b)) {
    const out: string[] = [];
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])]) out.push(...leafDifferences(a[key], b[key], `${at}.${key}`));
    return out;
  }
  return a === b ? [] : [at];
}

/** Every region record of a parsed document: `slot/placeholder`, the region name it resolves through, and the record. */
function documentRegions(doc: unknown): Array<{ at: string; region: string; record: Record<string, unknown> }> {
  const out: Array<{ at: string; region: string; record: Record<string, unknown> }> = [];
  const skins = (doc as { skins?: Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }> }).skins ?? [];
  for (const skin of skins) {
    for (const [slot, table] of Object.entries(skin.attachments)) {
      for (const [placeholder, record] of Object.entries(table)) {
        if (record.kind !== 'region') continue;
        const region = (record.path as string | undefined) ?? (record.name as string | undefined) ?? placeholder;
        out.push({ at: `${skin.name}/${slot}/${placeholder}`, region, record });
      }
    }
  }
  return out;
}

/** The frame count of the rectangle probe's series, and its region stem. */
const RECT_PROBE_FRAMES = 2;
const RECT_PROBE_STEM = 'glint_';

/**
 * The rectangle probe (issue #935): one root bone and three region slots —
 * `plate` names `plate.png`; `alias` names no image and resolves through
 * `path: "plate"`, the region an ingested rig's region is; `glint` is a
 * two-frame series `glint_0001`, `glint_0002`. `extra` slots are added with
 * their one attachment each. Loose PNGs beside the spec, and two hand-written
 * packs on one 64x32 page at `scale: 0.5`, both trimming `plate` (bounds 10x6,
 * offsets 1, 2 of a 12x8 drawing) and the second frame (bounds 14x12 at
 * `rotate: 90`, offsets 1, 3 of 16x16), and both carrying a fourth region,
 * `badge`, which no PNG and no `image` names — an ingested rig's region, whose
 * rectangle lives in the pack alone. `trimmed` trims it (bounds 12x12, offsets
 * 2, 1 of 16x16); `untrimmed` differs from `trimmed` in `badge`'s two lines alone.
 */
function writeRectProbe(extra: Record<string, Record<string, unknown>> = {}): { dirs: ProbeDirs; motionPath: string; trimmed: string; untrimmed: string } {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-atlas-rect-'));
  writeProbePng(join(dir, 'plate.png'), 12, 8, [40, 60, 90, 255]);
  for (let i = 0; i < RECT_PROBE_FRAMES; i++) writeProbePng(join(dir, `${RECT_PROBE_STEM}${String(1 + i).padStart(4, '0')}.png`), 16, 16, [60 * (i + 1), 60, 90, 255]);
  const rigPath = join(dir, 'probe.rig.json');
  const slots = [
    { name: 'plate', bone: 'root', attachment: 'plate' },
    { name: 'alias', bone: 'root', attachment: 'alias' },
    { name: 'glint', bone: 'root', attachment: 'glint' },
    ...Object.keys(extra).map((name) => ({ name, bone: 'root', attachment: name })),
  ];
  const skin: Record<string, Record<string, Record<string, unknown>>> = {
    plate: { plate: { image: 'plate.png' } },
    alias: { alias: { path: 'plate', width: 24, height: 16 } },
    glint: { glint: { path: RECT_PROBE_STEM, sequence: { count: RECT_PROBE_FRAMES, start: 1, digits: 4 } } },
  };
  for (const [name, attachment] of Object.entries(extra)) skin[name] = { [name]: attachment };
  writeFileSync(rigPath, `${JSON.stringify({ spec: 'rigc-rig/1', name: 'atlas_rect_probe', skeleton: { width: 64, height: 64 }, bones: [{ name: 'root' }], slots, skins: { default: skin } }, null, 2)}\n`);
  const motionPath = join(dir, 'probe.motion.json');
  writeFileSync(
    motionPath,
    `${JSON.stringify({ spec: 'rigc-motion/1', archetype: 'atlas_rect_probe', cut: 'atlas_rect_probe', easings: {}, animations: { idle: { duration: 1, tracks: [{ bone: 'root', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [0] }] }] } } }, null, 2)}\n`,
  );
  const packDir = join(dir, 'pack');
  mkdirSync(packDir);
  writeProbePng(join(packDir, 'pack.png'), 64, 32, [90, 90, 90, 255]);
  const pack = (badge: string): string =>
    ['pack.png', '\tsize: 64, 32', '\tfilter: Linear, Linear', '\tscale: 0.5', 'plate', '\tbounds: 0, 0, 10, 6', '\toffsets: 1, 2, 12, 8', `${RECT_PROBE_STEM}0001`, '\tbounds: 12, 0, 16, 16', `${RECT_PROBE_STEM}0002`, '\tbounds: 30, 0, 14, 12', '\toffsets: 1, 3, 16, 16', '\trotate: 90', 'badge', badge, ''].join('\n');
  const trimmed = join(packDir, 'trimmed.atlas');
  const untrimmed = join(packDir, 'untrimmed.atlas');
  writeFileSync(trimmed, pack('\tbounds: 46, 0, 12, 12\n\toffsets: 2, 1, 16, 16'));
  writeFileSync(untrimmed, pack('\tbounds: 46, 0, 16, 16'));
  return { dirs: { dir, rigPath, outDir: join(dir, 'spine') }, motionPath, trimmed, untrimmed };
}

/** The rectangle probe compiled (into `out`, through `atlasInPath` when given) and gated under `spine`, or the refusal. */
function buildRectProbe(probe: { dirs: ProbeDirs; motionPath: string }, out: string, atlasInPath?: string): { built: CompileResult | null; report: ValidateReport | null; refusal: string } {
  try {
    const built = compile({ rigPath: probe.dirs.rigPath, motionPath: probe.motionPath, outDir: out, imagesDir: probe.dirs.dir, ...(atlasInPath === undefined ? {} : { atlasInPath }) });
    const report = validate({ skeletonText: built.skeletonText, atlasText: built.atlasText, atlasDir: out, declaredDurations: built.declaredDurations, rig: built.rig, profile: 'spine', modelText: modelDocument(built.model, built.skeletonText, built.atlasText), reEmit: gateTextsOf(built) });
    return { built, report, refusal: '' };
  } catch (err) {
    return { built: null, report: null, refusal: (err as Error).message };
  }
}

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
  const probe = writeRectProbe();
  const loose = buildRectProbe(probe, join(probe.dirs.dir, 'loose'));
  const trimmed = buildRectProbe(probe, join(probe.dirs.dir, 'trimmed'), probe.trimmed);
  const greenOf = (label: string, b: ReturnType<typeof buildRectProbe>, probes: string[]): b is { built: CompileResult; report: ValidateReport; refusal: string } => {
    if (b.built === null || b.report === null) {
      probes.push(`the ${label} build did not compile: ${b.refusal}`);
      return false;
    }
    if (b.report.failures.length > 0) probes.push(`the ${label} build is not green: ${b.report.failures.map((f) => `${f.assertion}: ${f.detail}`).join(' | ').slice(0, 300)}`);
    return true;
  };

  // --- MG01: one rig, two packs differing in one trim: the Spine file identical, the documents differ by the rectangle --
  {
    const probes: string[] = [];
    let detail = '';
    const pairProbe = writeRectProbe({ badge: { path: 'badge', width: 32, height: 32 } });
    const pair = [pairProbe.trimmed, pairProbe.untrimmed].map((pack, i) => buildRectProbe(pairProbe, join(pairProbe.dirs.dir, `pack${i}`), pack));
    if (greenOf('trimmed-badge', pair[0], probes) && greenOf('untrimmed-badge', pair[1], probes)) {
      const a = pair[0].built;
      const b = pair[1].built;
      if (a.skeletonText !== b.skeletonText) probes.push('skeleton.json differs between the two packs — the pair measures nothing about the document');
      const docA = JSON.parse(modelDocument(a.model, a.skeletonText, a.atlasText)) as unknown;
      const docB = JSON.parse(modelDocument(b.model, b.skeletonText, b.atlasText)) as unknown;
      const differ = leafDifferences(docA, docB);
      // The trim lives in the pack, so since issue #1016 the page's own region moves with the record's rectangle.
      const pageLeaves = pageTrimLeaves(docA, 'badge');
      const expected = [...['width', 'height', 'offsetX', 'offsetY'].map((k) => `.skins[0].attachments.badge.badge.atlas.${k}`), ...pageLeaves];
      if (pageLeaves.length !== 4 || JSON.stringify(differ) !== JSON.stringify(expected)) probes.push(`the documents differ at [${differ.join(', ')}], not exactly [${expected.join(', ')}]`);
      const stripOf = (r: CompileResult): string | null => { const unpaged = withoutPages(modelDocument(r.model, r.skeletonText, r.atlasText)); return unpaged === null ? null : withoutAtlasRects(unpaged); };
      const stripA = stripOf(a);
      if (stripA === null || stripA !== stripOf(b)) probes.push('with the rectangles and the pages removed the two documents still differ');
      const badgeOf = (doc: unknown): string => rectOfRecord(documentRegions(doc).find((r) => r.region === 'badge')?.record.atlas);
      detail = `a region naming no image, resolved through "badge" of two packs that differ in its trim alone: skeleton.json byte-identical (${a.skeletonText.length} bytes); the documents differ at exactly ${differ.length} leaves, badge's atlas ${badgeOf(docA)} against ${badgeOf(docB)} (${ATLAS_RECT_KEYS.join(', ')}) and the same four numbers of its region in \`pages\` (${pageLeaves[0] ?? '?'}…); with the rectangles and the pages removed, byte-identical — which is what the two documents were before issue #935`;
    }
    rmSync(pairProbe.dirs.dir, { recursive: true, force: true });
    const ok = probes.length === 0;
    say(
      'MG01_TWO_PACKS_DIFFERING_IN_ONE_TRIM_WRITE_ONE_SKELETON_AND_TWO_DOCUMENTS_THAT_DIFFER_IN_THAT_TRIM_ALONE',
      ok,
      probeDetail(ok, probes, detail),
      'issue #935: before it, two packs differing only in a region\'s trim wrote byte-identical skeleton.json AND skeleton.model.json while spine-core posed the region\'s corners apart (issue #931\'s build pair: 11.925 world units), so no core reading the document could tell the two rigs apart',
    );
  }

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

  // --- MG03: the loose route: every rectangle is its PNG, as the emitted atlas states it --
  {
    const probes: string[] = [];
    let detail = '';
    if (greenOf('loose', loose, probes)) {
      const doc = JSON.parse(modelDocument(loose.built.model, loose.built.skeletonText, loose.built.atlasText)) as unknown;
      const emitted = new Map(parseAtlasText(loose.built.atlasText).pages.flatMap((p) => p.regions.map((r) => [r.name, r] as const)));
      const lines: string[] = [];
      for (const r of documentRegions(doc)) {
        const seq = r.record.sequence as { count: number; start?: number; digits?: number; atlas?: unknown[] } | undefined;
        const frames = seq === undefined ? [[r.region, r.record.atlas] as const] : (seq.atlas ?? []).map((rect, i) => [`${r.region}${String((seq.start ?? 1) + i).padStart(seq.digits ?? 0, '0')}`, rect] as const);
        if (seq !== undefined && frames.length !== seq.count) probes.push(`${r.at}: ${frames.length} frame rectangle(s) for a count of ${seq.count}`);
        if (seq !== undefined && 'atlas' in r.record) probes.push(`${r.at}: a sequence record carries a record-level atlas too`);
        for (const [name, rect] of frames) {
          const region = emitted.get(name);
          const png = loose.built.images.find((img) => img.region === name);
          if (region === undefined || png === undefined) {
            probes.push(`${r.at}: region "${name}" is not in the emitted atlas or the images`);
            continue;
          }
          const wanted = JSON.stringify([png.width, png.height, 0, 0, png.width, png.height]);
          if (rectOfRecord(rect) !== wanted || rectOfRegion(region) !== wanted) probes.push(`${r.at} "${name}": the document reads ${rectOfRecord(rect)}, the emitted atlas ${rectOfRegion(region)}, the PNG ${png.width}x${png.height}`);
          if (rect !== null && typeof rect === 'object' && JSON.stringify(Object.keys(rect)) !== JSON.stringify(ATLAS_RECT_KEYS)) probes.push(`${r.at} "${name}": the rectangle writes [${Object.keys(rect).join(', ')}], not ModelAtlasRect's order`);
          lines.push(`${name} ${rectOfRecord(rect)}`);
        }
        const keys = Object.keys(r.record);
        if (keys[keys.length - 1] !== (seq === undefined ? 'atlas' : 'sequence')) probes.push(`${r.at}: the record writes [${keys.join(', ')}] — the rectangle is not its last field`);
      }
      detail = `${lines.length} rectangle(s) — ${lines.join('; ')} — each the PNG's size with offsets 0, equal to the region the emitted atlas writes for it; \`alias\`, which names no image, reads plate.png's; each rectangle in ModelAtlasRect's order, last in its record (a sequence's last in the sequence)`;
    }
    const ok = probes.length === 0;
    say(
      'MG03_A_LOOSE_PARTS_RECTANGLE_IS_ITS_PNG_AS_THE_EMITTED_ATLAS_STATES_IT',
      ok,
      probeDetail(ok, probes, detail),
      'issue #935: on the loose route each part is its own page, so its rectangle is untrimmed by construction — and the document now says so rather than leaving the reader to assume it',
    );
  }

  // --- MG04: the --atlas-in route: every rectangle is the pack's, in texels --
  {
    const probes: string[] = [];
    let detail = '';
    if (greenOf('trimmed-pack', trimmed, probes)) {
      const doc = JSON.parse(modelDocument(trimmed.built.model, trimmed.built.skeletonText, trimmed.built.atlasText)) as unknown;
      const pack = new Map(parseAtlasText(readFileSync(probe.trimmed, 'utf8')).pages.flatMap((p) => p.regions.map((r) => [r.name.trim(), r] as const)));
      const lines: string[] = [];
      let turned = 0;
      let trims = 0;
      for (const r of documentRegions(doc)) {
        const seq = r.record.sequence as { start?: number; digits?: number; atlas?: unknown[] } | undefined;
        const frames = seq === undefined ? [[r.region, r.record.atlas] as const] : (seq.atlas ?? []).map((rect, i) => [`${r.region}${String((seq.start ?? 1) + i).padStart(seq.digits ?? 0, '0')}`, rect] as const);
        for (const [name, rect] of frames) {
          const region = pack.get(name);
          if (region === undefined) {
            probes.push(`${r.at}: the pack has no region "${name}"`);
            continue;
          }
          if (rectOfRecord(rect) !== rectOfRegion(region)) probes.push(`${r.at} "${name}": the document reads ${rectOfRecord(rect)}, the pack ${rectOfRegion(region)}`);
          if (region.degrees !== 0) turned += 1;
          if (region.offsetX !== 0 || region.offsetY !== 0 || region.width !== region.originalWidth || region.height !== region.originalHeight) trims += 1;
          lines.push(`${name} ${rectOfRecord(rect)}`);
        }
      }
      const plate = trimmed.built.model.skins[0]?.attachments.plate?.plate;
      if (plate?.kind !== 'region' || plate.width !== 24) probes.push(`plate's record width is ${plate?.kind === 'region' ? plate.width : '(no region)'}, not the drawing's 24 (12 texels at scale 0.5) — the probe does not separate the rectangle's texels from the record's size`);
      if (turned === 0 || trims < 2) probes.push(`the probe reaches ${turned} turned and ${trims} trimmed region(s); it needs a turned one and two trimmed`);
      detail = `${lines.length} rectangle(s) — ${lines.join('; ')} — each equal to the pack's region of that name, ${trims} of them trimmed and ${turned} at rotate: 90 (kept size in the drawing's orientation), in the page's texels while the record's size is the drawing's (plate: record 24x16, rectangle original 12x8 at scale: 0.5)`;
    }
    const ok = probes.length === 0;
    say(
      'MG04_AN_ATLAS_IN_REGIONS_RECTANGLE_IS_THE_PACKS_OWN_NUMBERS',
      ok,
      probeDetail(ok, probes, detail),
      'issue #935: under --atlas-in the rectangle is read from the pack, the same first-match lookup `resolveFromAtlas` and the runtime\'s `findRegion` make — for a region naming an image, one naming none, and each frame of a series',
    );
  }

  // --- MG05: --pack: every packed region is untrimmed and its size is the document's --
  {
    const probes: string[] = [];
    let detail = '';
    const galleryRoot = resolve(ROOT, 'gallery');
    const name = existsSync(galleryRoot) ? readdirSync(galleryRoot).sort().find((n) => existsSync(join(galleryRoot, n, 'rig.json')) && existsSync(join(galleryRoot, n, 'motion.json'))) : undefined;
    if (name === undefined) probes.push(`no gallery rig with a rig.json and motion.json under ${galleryRoot}`);
    else {
      const out = join(work, 'packed');
      const run = runCli(['build', '--rig', join(galleryRoot, name, 'rig.json'), '--motion', join(galleryRoot, name, 'motion.json'), '--pack', '--out', out]);
      if (run.status !== 0) probes.push(`build --pack exited ${run.status}: ${run.stderr.trim().split('\n').slice(-2).join(' | ')}`);
      else {
        const doc = JSON.parse(readFileSync(join(out, MODEL_DOCUMENT_FILE), 'utf8')) as { images: Array<{ region: string; page: string }> };
        const packed = parseAtlasText(readFileSync(join(out, 'skeleton.atlas'), 'utf8'));
        const byName = new Map(packed.pages.flatMap((p) => p.regions.map((r) => [r.name, { region: r, page: p.name }] as const)));
        let held = 0;
        let moved = 0;
        for (const r of documentRegions(doc)) {
          const found = byName.get(r.region);
          if (found === undefined) {
            probes.push(`${r.at}: the packed atlas has no region "${r.region}"`);
            continue;
          }
          const rect = rectOfRecord(r.record.atlas);
          const untrimmed = JSON.stringify([found.region.width, found.region.height, 0, 0, found.region.width, found.region.height]);
          if (rectOfRegion(found.region) !== untrimmed || found.region.degrees !== 0) probes.push(`${r.at}: the packed region "${r.region}" reads ${rectOfRegion(found.region)} at rotate ${found.region.degrees} — the packer trimmed or turned it`);
          else if (rect !== untrimmed) probes.push(`${r.at}: the document reads ${rect}, the packed region ${untrimmed}`);
          else held += 1;
          const loosePage = doc.images.find((img) => img.region === r.region)?.page;
          if (found.page !== loosePage || found.region.x !== 0 || found.region.y !== 0) moved += 1;
        }
        if (held === 0) probes.push('no region record was held against the packed atlas');
        detail = `gallery/${name} built with --pack onto ${packed.pages.length} page(s): ${held} region record(s), each packed untrimmed and unturned with the document's six numbers; ${moved} of them sit on another page or at another x/y than their loose page — the placement the document leaves out`;
      }
    }
    const ok = probes.length === 0;
    say(
      'MG05_PACK_KEEPS_EVERY_RECTANGLE_THE_DOCUMENT_STATES_TRIM_ZERO_ORIGINAL_EQUAL_TO_SIZE',
      ok,
      probeDetail(ok, probes, detail),
      'issue #935: `build --pack` repacks after the document is spelled, and the rectangle stays true only because rigc\'s packer never trims or rotates (src/atlas.ts) — an invariant stated in a comment until this control measured it on the document; the page and x/y do move, which is why the rectangle does not hold them',
    );
  }

  // --- MG06: a region with no source is null, and the build is red at A08 --
  {
    const probes: string[] = [];
    let detail = '';
    const ghostProbe = writeRectProbe({ ghost: { path: 'ghost', width: 4, height: 4 } });
    const ghost = buildRectProbe(ghostProbe, join(ghostProbe.dirs.dir, 'loose'));
    if (ghost.built === null || ghost.report === null) probes.push(`the ghost probe did not compile: ${ghost.refusal}`);
    else {
      const record = ghost.built.model.skins[0]?.attachments.ghost?.ghost;
      if (record?.kind !== 'region' || record.atlas !== null) probes.push(`the ghost record's atlas is ${record?.kind === 'region' ? JSON.stringify(record.atlas) : '(no region)'}, not null`);
      const text = modelDocument(ghost.built.model, ghost.built.skeletonText, ghost.built.atlasText);
      const written = documentRegions(JSON.parse(text) as unknown).find((r) => r.at === 'default/ghost/ghost');
      if (written === undefined || written.record.atlas !== null) probes.push(`the document writes ghost's atlas as ${JSON.stringify(written?.record.atlas)}`);
      const a08 = ghost.report.failures.filter((f) => f.assertion === 'A08_REGION_NAMES_MATCH_ATTACHMENTS');
      if (a08.length !== 1 || !a08[0].detail.includes('wants region "ghost"')) probes.push(`A08 read ${JSON.stringify(a08.map((f) => f.detail))}`);
      if (coreRefusal(text) !== '') probes.push(`readModel refused the null: ${coreRefusal(text)}`);
      const others = ghost.built.model.skins[0]?.attachments;
      const nonNull = ['plate', 'alias'].filter((s) => { const r = others?.[s]?.[s]; return r?.kind === 'region' && r.atlas !== null && r.atlas !== undefined; });
      if (nonNull.length !== 2) probes.push(`the probe's other regions read null too (${nonNull.length} of 2 carry a rectangle)`);
      // The writer's own guard: a region states a rectangle or a sequence, exactly one.
      const model = ghost.built.model;
      const withRecord = (entry: ModelRegionAttachment): CompiledModel => ({ ...model, skins: model.skins.map((s, i) => (i === 0 ? { ...s, attachments: { ...s.attachments, ghost: { ghost: entry } } } : s)) });
      const bare: ModelRegionAttachment = { kind: 'region', width: 4, height: 4 };
      const both: ModelRegionAttachment = { kind: 'region', width: 4, height: 4, atlas: null, sequence: { count: 1, atlas: [{ width: 4, height: 4, offsetX: 0, offsetY: 0, originalWidth: 4, originalHeight: 4 }] } };
      for (const [label, entry, expected] of [['neither', bare, 'carries neither an atlas rectangle nor a sequence'], ['both', both, 'carries both an atlas rectangle and a sequence']] as const) {
        const refusal = modelDocumentRefusal(withRecord(entry));
        if (!refusal.includes(expected) || !refusal.includes('skins[0].attachments["ghost"]["ghost"]')) probes.push(`a region carrying ${label}: ${refusal === '' ? 'written' : `refused as "${refusal}"`}`);
      }
      detail = `a region naming "ghost", which no PNG and no pack provides, compiles with \`"atlas": null\` in the model and the document while plate and alias carry theirs; the gate is red, A08 naming the region — "${a08[0]?.detail ?? ''}"; readModel accepts the null; a record carrying neither a rectangle nor a sequence, or both, is refused by its path`;
    }
    rmSync(ghostProbe.dirs.dir, { recursive: true, force: true });
    const ok = probes.length === 0;
    say(
      'MG06_A_REGION_WITH_NO_SOURCE_IS_NULL_NEVER_A_ZERO_TRIM_AND_THE_BUILD_IS_RED_AT_A08',
      ok,
      probeDetail(ok, probes, detail),
      'issue #935: never invent a value — a region the build has no rectangle for is stated as having none, and because the emitted atlas comes from the same source the gate already refuses that build by the region\'s name, so no green document carries a null',
    );
  }

  // --- MG08: the core reads the rectangle, and refuses a malformed one by its path --
  {
    const probes: string[] = [];
    let detail = '';
    if (greenOf('trimmed-pack', trimmed, probes)) {
      const text = modelDocument(trimmed.built.model, trimmed.built.skeletonText, trimmed.built.atlasText);
      let read: CompiledDocument | null = null;
      try {
        read = readModel(text);
      } catch (err) {
        probes.push(`readModel refused the built document: ${(err as Error).message}`);
      }
      const plate = read?.skins[0]?.attachments.plate?.plate;
      if (rectOfRecord(plate?.atlas) !== JSON.stringify([10, 6, 1, 2, 12, 8])) probes.push(`the core reads plate's rectangle as ${rectOfRecord(plate?.atlas)}`);
      const at = 'skins[0] "default".attachments["plate"]["plate"]';
      const edit = (change: (record: Record<string, unknown>) => void): string => {
        const doc = JSON.parse(text) as { skins: Array<{ attachments: Record<string, Record<string, Record<string, unknown>>> }> };
        change(doc.skins[0].attachments.plate.plate);
        return JSON.stringify(doc);
      };
      const plants: Array<[string, string, string]> = [
        ['an unknown field in the rectangle', edit((r) => { (r.atlas as Record<string, unknown>).page = 'p.png'; }), `${at}.atlas: field "page" is not one this reader knows`],
        ['a rectangle field spelled as a string', edit((r) => { (r.atlas as Record<string, unknown>).width = '10'; }), `${at}.atlas: width is "10", not a finite number`],
        ['a rectangle missing a field', edit((r) => { delete (r.atlas as Record<string, unknown>).offsetY; }), `${at}.atlas: offsetY is absent, not a finite number`],
        ['a rectangle that is a number', edit((r) => { r.atlas = 5; }), `${at}.atlas is 5, neither null nor an object`],
        ['an unknown field on the region record, still', edit((r) => { r.atlass = null; }), `${at}: field "atlass" is not one this reader knows`],
      ];
      for (const [label, planted, expected] of plants) {
        const refusal = coreRefusal(planted);
        if (!refusal.includes(expected)) probes.push(`${label}: ${refusal === '' ? 'read' : `refused as "${refusal}"`}, not naming "${expected}"`);
      }
      detail = `readModel reads the built document and plate's rectangle as ${rectOfRecord(plate?.atlas)}; ${plants.length} plants — an unknown rectangle field, a string, a missing field, a number in place of the rectangle, and an unknown record field — are each refused naming the path`;
    }
    const ok = probes.length === 0;
    say(
      'MG08_THE_CORE_READS_THE_RECTANGLE_AND_REFUSES_A_MALFORMED_ONE_BY_ITS_PATH',
      ok,
      probeDetail(ok, probes, detail),
      'issue #935: `readModel` refused every field it does not know, so the added field is read in the same change — checked field by field — rather than left for the region construct (issue #931) to discover as a refusal',
    );
  }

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

  // --- MG12: what only the Spine files held is stated, equal to them on every route (issue #1026) --
  {
    const probes: string[] = [];
    let detail = '';
    if (statedRoutes.length === 0) probes.push('MG09 wrote no build to read');
    const lines: string[] = [];
    for (const route of statedRoutes) {
      const differs = statedDifferences(route.doc, route.skeletonText, route.atlasText);
      if (differs.length > 0) probes.push(`${route.label}: ${differs.join('; ')}`);
      const st = route.doc.stated;
      const pages = route.doc.pages ?? [];
      if (st !== null) lines.push(`${route.label}: stage ${st.stage === null ? 'none' : `${st.stage.width}x${st.stage.height}`}, animations [${st.editorOrder.animations.join(', ')}], ${st.editorOrder.skins.length} skin(s), ${pages.length} page(s), pma true on ${pages.filter((p) => p.pma === true).length}, scale stated [${pages.flatMap((p) => (typeof p.scale === 'number' ? [p.scale] : [])).join(', ')}]`);
    }
    // A stage the rig declares none of, in process: stated `null`, and the header writes none of the four fields.
    const stageless = writeRectProbe();
    const rig = JSON.parse(readFileSync(stageless.dirs.rigPath, 'utf8')) as { skeleton: Record<string, unknown> };
    rig.skeleton = { width: null, height: null };
    writeFileSync(stageless.dirs.rigPath, `${JSON.stringify(rig, null, 2)}\n`);
    const none = buildRectProbe(stageless, join(stageless.dirs.dir, 'stageless'));
    let noneLine = '';
    if (greenOf('stageless', none, probes)) {
      const doc = readModel(modelDocument(none.built.model, none.built.skeletonText, none.built.atlasText));
      if (doc.stated === null || doc.stated.stage !== null) probes.push(`a rig declaring no stage was stated ${JSON.stringify(doc.stated?.stage)}`);
      const differs = statedDifferences(doc, none.built.skeletonText, none.built.atlasText);
      if (differs.length > 0) probes.push(`the stageless probe: ${differs.join('; ')}`);
      noneLine = `a rig declaring no stage: stated null, the header writes none of the four`;
    }
    // A pack whose page is premultiplied, in process through --atlas-in: no route above states `pma: true`, and the field is a reading of it.
    const premultiplied = join(stageless.dirs.dir, 'pack', 'premultiplied.atlas');
    const pmaPack = readFileSync(stageless.trimmed, 'utf8').replace('\tfilter: Linear, Linear\n', '\tfilter: Linear, Linear\n\tpma: true\n');
    writeFileSync(premultiplied, pmaPack);
    let pmaLine = '';
    if (pmaPack === readFileSync(stageless.trimmed, 'utf8')) probes.push('the premultiplied pack could not be written: the probe pack states no filter line');
    else {
      const pma = buildRectProbe(stageless, join(stageless.dirs.dir, 'premultiplied'), premultiplied);
      if (greenOf('premultiplied', pma, probes)) {
        const doc = readModel(modelDocument(pma.built.model, pma.built.skeletonText, pma.built.atlasText));
        if (doc.pages?.[0]?.pma !== true || doc.pages?.[0]?.scale !== 0.5) probes.push(`a pack stating pma: true and scale: 0.5 was stated pma ${doc.pages?.[0]?.pma}, scale ${doc.pages?.[0]?.scale}`);
        const differs = statedDifferences(doc, pma.built.skeletonText, pma.built.atlasText);
        if (differs.length > 0) probes.push(`the premultiplied pack: ${differs.join('; ')}`);
        pmaLine = 'a pack stating pma: true and scale: 0.5 through --atlas-in: stated pma true, scale 0.5';
      }
    }
    // Animation names a JSON object keys out of the editor's order (issue #1026): an integer-like name is listed first whatever order
    // the object was filled in, so "-a" and "5", which the editor's comparator puts in that order, are spelled "5", "-a" in the file.
    const motion = JSON.parse(readFileSync(stageless.motionPath, 'utf8')) as { animations: Record<string, unknown> };
    const idle = motion.animations.idle;
    motion.animations = { '-a': idle, '5': idle };
    writeFileSync(stageless.motionPath, `${JSON.stringify(motion, null, 2)}\n`);
    rig.skeleton = { width: 64, height: 64 };
    writeFileSync(stageless.dirs.rigPath, `${JSON.stringify(rig, null, 2)}\n`);
    const keyed = buildRectProbe(stageless, join(stageless.dirs.dir, 'keyed'));
    let keyedLine = '';
    if (greenOf('integer-keyed', keyed, probes)) {
      const doc = readModel(modelDocument(keyed.built.model, keyed.built.skeletonText, keyed.built.atlasText));
      const sorted = editorNamesInOrder(['-a', '5'], 'animations');
      const stated = doc.stated?.editorOrder.animations ?? [];
      const differs = statedDifferences(doc, keyed.built.skeletonText, keyed.built.atlasText);
      if (differs.length > 0) probes.push(`the integer-keyed probe: ${differs.join('; ')}`);
      if (JSON.stringify(sorted) === JSON.stringify(stated)) probes.push(`the editor's comparator put [${sorted.join(', ')}] in the file's order too, so this probe cannot tell the sort from the keys`);
      const asSorted = statedDifferences({ ...doc, stated: doc.stated === null ? null : { ...doc.stated, editorOrder: { ...doc.stated.editorOrder, animations: sorted } } }, keyed.built.skeletonText, keyed.built.atlasText);
      if (asSorted.length !== 1 || !asSorted[0].startsWith('editorOrder.animations')) probes.push(`the comparator's own order read ${JSON.stringify(asSorted)}, not a difference in editorOrder.animations`);
      keyedLine = `animations "-a" and "5": the comparator orders [${sorted.join(', ')}], the file keys and the document states [${stated.join(', ')}]`;
    }
    rmSync(stageless.dirs.dir, { recursive: true, force: true });
    // One plant per field, on the first route's document: each is named by the comparison, and by its field.
    const first = statedRoutes[0];
    const named: string[] = [];
    if (first !== undefined && first.doc.stated !== null && first.doc.pages !== null && first.doc.pages.length > 0) {
      const st = first.doc.stated;
      const planted = (label: string, field: string, stated: CoreStated, pages: ModelPage[]): void => {
        const said = statedDifferences({ ...first.doc, stated, pages }, first.skeletonText, first.atlasText);
        if (said.length !== 1 || !said[0].startsWith(field)) probes.push(`${label}: the comparison read ${JSON.stringify(said)}, not one difference in ${field}`);
        else named.push(`${label} → "${said[0].slice(0, 120)}"`);
      };
      const pages = first.doc.pages;
      const anims = st.editorOrder.animations;
      const slots0 = st.editorOrder.skins[0]?.slots ?? [];
      if (st.stage === null) probes.push(`${first.label} states no stage to move`);
      else planted('the stage stated absent', 'stage', { ...st, stage: null }, pages);
      if (anims.length < 2) probes.push(`${first.label} lists ${anims.length} animation(s), so their order cannot be planted`);
      else planted('two animations swapped', 'editorOrder.animations', { ...st, editorOrder: { ...st.editorOrder, animations: [anims[1], anims[0], ...anims.slice(2)] } }, pages);
      if (slots0.length < 2) probes.push(`${first.label} keys ${slots0.length} slot(s) in its first skin, so their order cannot be planted`);
      else planted('two slot keys swapped', 'editorOrder.skins', { ...st, editorOrder: { ...st.editorOrder, skins: [{ ...st.editorOrder.skins[0], slots: [slots0[1], slots0[0], ...slots0.slice(2)] }, ...st.editorOrder.skins.slice(1)] } }, pages);
      planted('a page\'s pma flipped', 'pages[0].pma', st, [{ ...pages[0], pma: !pages[0].pma }, ...pages.slice(1)]);
      planted('a page\'s scale stated', 'pages scale', st, [{ ...pages[0], scale: pages[0].scale === 0.25 ? 0.125 : 0.25 }, ...pages.slice(1)]);
    } else probes.push('MG09\'s first route wrote no /3 document with a page to plant on');
    detail = `${statedRoutes.length} build route(s) through the CLI, each document's stage, editor order and page pma/scale equal to the skeleton.json and skeleton.atlas written beside it — ${lines.join('; ')}; ${noneLine}; ${pmaLine}; ${keyedLine}; ${named.length} plants each named by its field — ${named.join('; ')}`;
    const ok = probes.length === 0;
    say(
      'MG12_THE_STAGE_THE_EDITOR_ORDER_AND_EACH_PAGES_PMA_AND_SCALE_ARE_THE_WRITTEN_FILES_ON_EVERY_ROUTE',
      ok,
      probeDetail(ok, probes, detail),
      'issue #1026: the document states what only the Spine files held, so a reader with the document alone reads what a reader of the files would — and on every route `build` writes by, because --pack and --copy-images rewrite the atlas after compile returns',
    );
  }

  // --- MG13: A18 compares what MG12 holds (issue #1026) --
  {
    const probes: string[] = [];
    let detail = '';
    const galleryRoot = resolve(ROOT, 'gallery');
    const name = existsSync(galleryRoot) ? readdirSync(galleryRoot).sort().find((n) => existsSync(join(galleryRoot, n, 'rig.json')) && existsSync(join(galleryRoot, n, 'motion.json'))) : undefined;
    if (name === undefined) probes.push(`no gallery rig with a rig.json and motion.json under ${galleryRoot}`);
    else {
      const out = join(work, 'mg13');
      const opts: CompileOptions = { rigPath: join(galleryRoot, name, 'rig.json'), motionPath: join(galleryRoot, name, 'motion.json'), outDir: out };
      const a = compile(opts);
      const b = compile(opts);
      const a18 = 'A18_DETERMINISTIC_EMIT';
      const gate = (modelText: string) =>
        validate({ skeletonText: a.skeletonText, atlasText: a.atlasText, atlasDir: out, declaredDurations: a.declaredDurations, rig: a.rig, profile: 'spine', modelText: modelDocument(a.model, a.skeletonText, a.atlasText), reEmit: { skeletonText: b.skeletonText, atlasText: b.atlasText, modelText } });
      const clean = gate(modelDocument(b.model, b.skeletonText, b.atlasText));
      if (!clean.passed.includes(a18) || clean.failures.length > 0) probes.push(`two compiles of gallery/${name} are not green: ${clean.failures.map((f) => `${f.assertion}: ${f.detail}`).join(' | ').slice(0, 300)}`);
      const stage = b.model.stage;
      const order = b.model.editorOrder;
      const pmaLine = 'pma: false\n';
      if (!b.atlasText.includes(pmaLine)) probes.push(`gallery/${name}'s atlas states no "${pmaLine.trim()}" line to plant on`);
      const plants: Array<[string, string]> = [
        ['the stage one wider', modelDocument({ ...b.model, stage: stage === null ? { x: 0, y: 0, width: 1, height: 1 } : { ...stage, width: stage.width + 1 } }, b.skeletonText, b.atlasText)],
        ['the animations listed in reverse', modelDocument({ ...b.model, editorOrder: { ...order, animations: [...order.animations].reverse() } }, b.skeletonText, b.atlasText)],
        ['a skin\'s slot keys in reverse', modelDocument({ ...b.model, editorOrder: { ...order, skins: order.skins.map((k, i) => (i === 0 ? { ...k, slots: [...k.slots].reverse() } : k)) } }, b.skeletonText, b.atlasText)],
        ['the first page premultiplied', modelDocument(b.model, b.skeletonText, b.atlasText.replace(pmaLine, 'pma: true\n'))],
        ['the first page declaring scale: 0.5', modelDocument(b.model, b.skeletonText, b.atlasText.replace(pmaLine, `${pmaLine}\tscale: 0.5\n`))],
      ];
      const said: string[] = [];
      for (const [label, text] of plants) {
        if (text === modelDocument(b.model, b.skeletonText, b.atlasText)) {
          probes.push(`${label}: the plant did not move the document`);
          continue;
        }
        const planted = gate(text);
        const fails = planted.failures.filter((f) => f.assertion === a18).map((f) => f.detail);
        if (fails.length !== 1 || !fails[0].includes(MODEL_DOCUMENT_FILE)) probes.push(`${label}: A18 read ${JSON.stringify(fails)}`);
        else said.push(`${label} → "${fails[0].slice(0, 110)}"`);
        if (planted.failures.some((f) => f.assertion !== a18)) probes.push(`${label}: the plant failed other assertions too: ${planted.failures.filter((f) => f.assertion !== a18).map((f) => f.assertion).join(', ')}`);
      }
      detail = `two compiles of gallery/${name} pass A18 with their documents compared; ${said.length} of ${plants.length} second documents planted — the skeleton and atlas texts compared unchanged — fail A18 alone: ${said.join('; ')}`;
    }
    const ok = probes.length === 0;
    say(
      'MG13_A18_COMPARES_THE_STAGE_THE_EDITOR_ORDER_AND_THE_PAGE_FLAGS_AND_A_PLANT_IN_EACH_TURNS_IT_RED',
      ok,
      probeDetail(ok, probes, detail),
      'issue #1026: the stage and the editor order are computed in the compile and the page flags spelled from the atlas it hands the document, so each is a value A18 must see move — the Spine text is compared unchanged, so the document is the only artifact where a plant can show',
    );
  }

  // --- MG14: the model side reads pma and the stage off a /3 document, and refuses a caller's second source (issue #1026) --
  {
    const probes: string[] = [];
    let detail = '';
    if (greenOf('trimmed-pack', trimmed, probes)) {
      const out = join(probe.dirs.dir, 'trimmed');
      const text = modelDocument(trimmed.built.model, trimmed.built.skeletonText, trimmed.built.atlasText);
      const a06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
      const a19 = 'A19_OVERLAY_PNGS_HAVE_ALPHA';
      const edited = (edit: (doc: Record<string, unknown> & { pages: Array<Record<string, unknown>> }) => void): string => {
        const doc = JSON.parse(text) as Record<string, unknown> & { pages: Array<Record<string, unknown>> };
        edit(doc);
        return `${JSON.stringify(doc, null, 2)}\n`;
      };
      const lineOf = (report: ModelReport, code: string): string =>
        report.failures.find((f) => f.assertion === code)?.detail ?? (report.passed.includes(code) ? 'PASS' : report.skipped.find((k) => k.assertion === code)?.reason ?? '(none)');
      // The rig info is the document's own (issue #1054), so the call hands none.
      const run = (modelText: string, given?: Parameters<typeof validateModel>[0]['given']) => validateModel({ modelText, atlasDir: out, profile: 'rig-play', given });
      // The document alone, no caller-given value: read.
      const clean = run(text);
      if (lineOf(clean, a06).includes('premultiplied') || lineOf(clean, a06).includes('threw')) probes.push(`the built /3 document, nothing given, read A06 as ${JSON.stringify(lineOf(clean, a06))}`);
      // The document's own pma flipped: A06 reads it there, with nothing given.
      const flipped = run(edited((d) => void (d.pages[0].pma = true)));
      if (!lineOf(flipped, a06).includes('claims premultiplied alpha')) probes.push(`the document's first page stating pma: true read A06 as ${JSON.stringify(lineOf(flipped, a06))}, not the premultiplied claim`);
      // The document's stage taken away: A19 reads the absence from the document, with nothing given.
      const stageless = run(edited((d) => void (d.stage = null)));
      if (lineOf(stageless, a19) === lineOf(clean, a19)) probes.push(`the document stating no stage read A19 as it does with one: ${JSON.stringify(lineOf(clean, a19)).slice(0, 160)}`);
      // A caller giving the two values beside a /3 document: refused by name, not silently one source or the other.
      const twice = run(text, { stage: { width: 64, height: 64 }, pma: [false] });
      const said = lineOf(twice, a06);
      if (!said.includes('a second source for one fact')) probes.push(`a /3 document given pma and the stage beside it read A06 as ${JSON.stringify(said.slice(0, 200))}, not refused by name`);
      // A /2 document is still read with them given.
      const v2 = withoutStated(text) ?? '';
      const v2Read = run(v2, { stage: { width: 64, height: 64 }, pma: [true] });
      if (!lineOf(v2Read, a06).includes('claims premultiplied alpha')) probes.push(`a /2 document given pma: true read A06 as ${JSON.stringify(lineOf(v2Read, a06))}`);
      detail =
        `the trimmed probe's /3 document, nothing given: A06 ${lineOf(clean, a06).slice(0, 40)}; its first page stating pma: true, nothing given: "${lineOf(flipped, a06).slice(0, 90)}"; ` +
        `its stage taken away: A19 "${lineOf(stageless, a19).slice(0, 90)}"; given pma and the stage beside it: "${said.slice(0, 120)}"; the same document as /2, given pma: true: "${lineOf(v2Read, a06).slice(0, 60)}"`;
    }
    const ok = probes.length === 0;
    say(
      'MG14_THE_MODEL_SIDE_READS_PMA_AND_THE_STAGE_OFF_A_V3_DOCUMENT_AND_REFUSES_THEM_GIVEN_BESIDE_IT',
      ok,
      probeDetail(ok, probes, detail),
      'issue #1026, merged over #1025\'s cut 4c-1: the caller gave the model side the stage and each page\'s pma while the document held neither; once it holds both, a value given beside it is a second source for one fact, and a twin could pass because the given value agreed while the document said otherwise',
    );
  }

  // --- MG11: readModel reads /3, /2 and /1, and refuses a malformed page, stage or editor order by its path --
  {
    const probes: string[] = [];
    let detail = '';
    if (greenOf('trimmed-pack', trimmed, probes)) {
      const text = modelDocument(trimmed.built.model, trimmed.built.skeletonText, trimmed.built.atlasText);
      const read = coreRefusal(text) === '' ? readModel(text) : null;
      if (read === null) probes.push(`readModel refused the built document: ${coreRefusal(text)}`);
      const pages = read?.pages ?? null;
      const regions = pages?.flatMap((page) => page.regions) ?? [];
      if (pages === null || pages.length === 0 || !regions.some((r) => r.degrees === 90) || !regions.some((r) => r.offsetX !== 0)) probes.push(`the core reads ${pages === null ? 'no pages' : `${pages.length} page(s), ${regions.length} region(s)`} — the probe's pack has a turned and a trimmed region`);
      const unpaged = withoutPages(text) ?? '';
      const v1 = coreRefusal(unpaged) === '' ? readModel(unpaged) : null;
      if (v1 === null || v1.pages !== null || v1.stated !== null || v1.spec !== 'rigc-compiled/1') probes.push(`a rigc-compiled/1 document read ${v1 === null ? `as refused: ${coreRefusal(unpaged)}` : `with pages ${JSON.stringify(v1.pages)}, spec ${v1.spec}`}`);
      // Issue #1026: the same document as rigc-compiled/2 — pages without their pma and scale, no stage or editor order — is read with `stated: null`.
      const unstated = withoutStated(text) ?? '';
      const v2 = coreRefusal(unstated) === '' ? readModel(unstated) : null;
      if (v2 === null || v2.stated !== null || v2.spec !== 'rigc-compiled/2' || v2.pages === null || v2.pages.some((page) => 'pma' in page || 'scale' in page)) probes.push(`a rigc-compiled/2 document read ${v2 === null ? `as refused: ${coreRefusal(unstated)}` : `with stated ${JSON.stringify(v2.stated)}, spec ${v2.spec}`}`);
      if (read !== null && (read.stated === null || read.pages === null || read.pages[0]?.scale !== 0.5 || read.pages[0]?.pma !== false)) probes.push(`the built rigc-compiled/3 document read with stated ${JSON.stringify(read.stated)} and its first page's pma ${read.pages?.[0]?.pma}, scale ${read.pages?.[0]?.scale} — the probe's pack states scale: 0.5 and no pma`);
      const page0 = (pages?.[0]?.name ?? '') as string;
      const edit = (change: (doc: Record<string, unknown> & { pages: Array<Record<string, unknown> & { regions: Array<Record<string, unknown>> }> }) => void): string => {
        const doc = JSON.parse(text) as Record<string, unknown> & { pages: Array<Record<string, unknown> & { regions: Array<Record<string, unknown>> }> };
        change(doc);
        return JSON.stringify(doc);
      };
      const region0 = JSON.stringify(regions[0]?.name ?? '');
      const plants: Array<[string, string, string]> = [
        ['a /1 document carrying pages', edit((d) => { d.spec = 'rigc-compiled/1'; }), 'section "pages" is not one a rigc-compiled/1 document has'],
        ['a /3 document without pages', edit((d) => { delete (d as Record<string, unknown>).pages; }), 'section "pages" is missing'],
        ['a spec of none of the three', edit((d) => { d.spec = 'rigc-compiled/9'; }), 'spec is "rigc-compiled/9", not "rigc-compiled/3" (or "rigc-compiled/2", read without its stage, editor order and page flags, or "rigc-compiled/1", read without its pages too)'],
        // Issue #1026: the sections and page fields /3 added, refused by path when absent, malformed, or on a /2.
        ['a /2 document carrying a stage', edit((d) => { d.spec = 'rigc-compiled/2'; }), 'section "stage" is not one a rigc-compiled/2 document has'],
        ['a /3 document without a stage', edit((d) => { delete (d as Record<string, unknown>).stage; }), 'section "stage" is missing'],
        ['a stage missing its height', edit((d) => { delete ((d as Record<string, unknown>).stage as Record<string, unknown>).height; }), 'stage: height is absent, not a finite number'],
        ['a stage that is a number', edit((d) => { (d as Record<string, unknown>).stage = 64; }), 'stage is 64, not null or { x, y, width, height }'],
        ['a /3 document without an editor order', edit((d) => { delete (d as Record<string, unknown>).editorOrder; }), 'section "editorOrder" is missing'],
        ['an editor order naming an animation the document does not hold', edit((d) => { ((d as Record<string, unknown>).editorOrder as { animations: string[] }).animations.push('ghost'); }), 'editorOrder.animations lists animation "ghost", which the document does not hold'],
        ['an editor order leaving a slot key out', edit((d) => { ((d as Record<string, unknown>).editorOrder as { skins: Array<{ slots: string[] }> }).skins[0].slots.pop(); }), 'editorOrder.skins[0].slots leaves out slot key'],
        ['an editor order listing a skin twice', edit((d) => { const o = (d as Record<string, unknown>).editorOrder as { skins: unknown[] }; o.skins.push(o.skins[0]); }), 'editorOrder.skins lists skin "default" twice'],
        ['a page without pma', edit((d) => { delete d.pages[0].pma; }), `pages[0] "${page0}": pma is absent, not true or false`],
        ['a page scale as a string', edit((d) => { d.pages[0].scale = '0.5'; }), `pages[0] "${page0}": scale is "0.5", not a finite number or null`],
        ['a /2 page carrying pma', edit((d) => { d.spec = 'rigc-compiled/2'; delete (d as Record<string, unknown>).stage; delete (d as Record<string, unknown>).editorOrder; }), `pages[0] "${page0}": field "pma" is not one this reader knows`],
        ['pages that are not a list', edit((d) => { (d as Record<string, unknown>).pages = {}; }), 'pages is {}, not a list of pages'],
        ['a page of width 0', edit((d) => { d.pages[0].width = 0; }), `pages[0] "${page0}": width is 0, not a positive finite number`],
        ['an unknown page field', edit((d) => { d.pages[0].filter = 'Linear'; }), `pages[0] "${page0}": field "filter" is not one this reader knows`],
        ['an unknown region field', edit((d) => { d.pages[0].regions[0].rotate = 90; }), `pages[0] "${page0}".regions[0] ${region0}: field "rotate" is not one this reader knows`],
        ['a region number as a string', edit((d) => { d.pages[0].regions[0].x = '46'; }), `pages[0] "${page0}".regions[0] ${region0}: x is "46", not a finite number`],
        ['a region missing its index', edit((d) => { delete d.pages[0].regions[0].index; }), `pages[0] "${page0}".regions[0] ${region0}: index is absent, not a finite number`],
        ['a region with no name', edit((d) => { d.pages[0].regions[0].name = ''; }), `pages[0] "${page0}".regions[0]: name is "", not a non-empty string`],
      ];
      for (const [label, planted, expected] of plants) {
        const refusal = coreRefusal(planted);
        if (!refusal.includes(expected)) probes.push(`${label}: ${refusal === '' ? 'read' : `refused as "${refusal}"`}, not naming "${expected}"`);
      }
      detail = `readModel reads the built rigc-compiled/3 document's ${pages?.length ?? 0} page(s) and ${regions.length} region(s), a turned and a trimmed one among them, its first page's scale: 0.5, its stage and editor order; the same document as rigc-compiled/2 with \`stated: null\` and pages without pma or scale, and as rigc-compiled/1 without its pages with \`pages: null\`; ${plants.length} plants — pages on a /1, none on a /3, a fourth spec, pages not a list, a zero width, an unknown page and region field, a string, a missing index, an empty name, and (issue #1026) a stage on a /2, none on a /3, a stage missing a field or not an object, no editor order, one naming an animation not held, leaving a slot key out or listing a skin twice, a page without pma, a scale as a string, and pma on a /2 page — are each refused naming the path`;
    }
    const ok = probes.length === 0;
    say(
      'MG11_READMODEL_READS_RIGC_COMPILED_3_2_AND_1_AND_REFUSES_A_MALFORMED_PAGE_STAGE_OR_EDITOR_ORDER_BY_ITS_PATH',
      ok,
      probeDetail(ok, probes, detail),
      'issue #1016: a 1.6 reader refuses a section it does not know, so the section is a new spec rather than a field a shipped reader would refuse under the old one; this reader takes both, and checks every page and region field by field, because a page UV divides by the page size and a placement read wrong is a wrong picture rather than a refusal',
    );
  }

  rmSync(probe.dirs.dir, { recursive: true, force: true });
  rmSync(work, { recursive: true, force: true });
  return bad;
}

export { runModelAtlasSuite };
