import { TextureAtlas, MeshAttachment } from '@esotericsoftware/spine-core';
import {
  existsSync,
  readdirSync,
  readFileSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  statSync,
  copyFileSync,
  rmSync,
} from 'node:fs';
import { resolve, join, basename, dirname, relative } from 'node:path';
import {
  runtimePageRect,
  packFixture,
  atlasOnItsFilesOwnGrid,
  ATLAS_EDIT_TWIN,
  packWithFirstPageReplaced,
  minimalWebp,
  SERIES_PACK_SIZES,
  writeSeriesPack,
} from '../support/atlas-fixture-probes.ts';
import { CONTOUR_MARGIN, CONTOUR_TOLERANCE } from '../support/contour-probes.ts';
import { floorProbes } from '../support/floor-probes.ts';
import { halvedMeshPacks, compileHalvedMesh, tracedRigWith } from '../support/halved-mesh-probes.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { OVERLAY, optsForFixture } from '../support/legacy-fixtures.ts';
import { gateTextsOf } from '../support/model-probes.ts';
import { buildRootIn } from '../support/omission-builds.ts';
import { packageVersion } from '../support/package-version.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { reportCase, probeDetail, firstFew } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { runCli } from '../support/run-cli.ts';
import { writeSeriesProbe, buildSeriesProbe, seriesFrame } from '../support/series-probe.ts';
import { type ModelTwin, validate, threadedModel } from '../support/supplier-journal.ts';
import {
  parseAtlasText,
  extractRegion,
  rewritePageNames,
  pageFootprint,
  type ParsedAtlas,
  DEFAULT_PADDING,
  canonicalAtlasShape,
  packAtlas,
} from '../../src/atlas.ts';
import { CompileError } from '../../src/errors.ts';
import { compile, buildAtlasText } from '../../src/compile.ts';
import { copyAtlasPages } from '../../src/emit.ts';
import { ingest } from '../../src/ingest.ts';
import { modelDocument } from '../../src/model.ts';
import { readPngInfo } from '../../src/png.ts';
import { atlasScales } from '../../src/render.ts';
import type { CompiledImage, CompileResult } from '../../src/types.ts';
import type { ValidateProfile } from '../../src/validate.ts';
import { Plate, readPlate, PNG_SIGNATURE } from '../../tools/plate.ts';

function runAtlasReaderSuite(): number | null {
  const dir = resolve(ROOT, 'examples');
  const atlases: string[] = [];
  if (existsSync(dir)) {
    for (const example of readdirSync(dir).sort()) {
      const exportDir = join(dir, example, 'export');
      if (!existsSync(exportDir)) continue;
      for (const file of readdirSync(exportDir).sort()) {
        if (file.endsWith('.atlas')) atlases.push(join(exportDir, file));
      }
    }
  }

  console.log('\n── the atlas reader against spine-core (issue #4) ──');
  if (atlases.length === 0) {
    console.log('  SKIP  the atlas reader self-checks did not run: no example corpus on disk.');
    console.log(`          expected at least one .atlas under ${dir}/<example>/export/`);
    console.log('          run `bun run fetch-examples` and re-run this suite.');
    console.log('          ⚠️ This is a HOLE in this run, not a pass — `src/atlas.ts` is a SECOND parser for the');
    console.log('          format and nothing in this run compared it against the runtime that owns it.');
    return null;
  }

  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const mismatches: string[] = [];
  let regionCount = 0;
  let rotated = 0;
  for (const path of atlases) {
    const text = readFileSync(path, 'utf8');
    const mine = parseAtlasText(text);
    const theirs = new TextureAtlas(text);
    if (mine.pages.length !== theirs.pages.length) {
      mismatches.push(`${basename(path)}: ${mine.pages.length} pages vs ${theirs.pages.length}`);
      continue;
    }
    for (let i = 0; i < mine.pages.length; i++) {
      const a = mine.pages[i];
      const b = theirs.pages[i];
      if (a.name !== b.name || a.width !== b.width || a.height !== b.height || a.pma !== b.pma) {
        mismatches.push(`${basename(path)} page ${i}: ${a.name}/${a.width}x${a.height}/${a.pma} vs ${b.name}/${b.width}x${b.height}/${b.pma}`);
      }
    }
    if (mine.regions.length !== theirs.regions.length) {
      mismatches.push(`${basename(path)}: ${mine.regions.length} regions vs ${theirs.regions.length}`);
      continue;
    }
    for (let i = 0; i < mine.regions.length; i++) {
      const a = mine.regions[i];
      const b = theirs.regions[i];
      regionCount++;
      if (a.degrees !== 0) rotated++;
      const fields: Array<[string, number | string, number | string]> = [
        ['name', a.name, b.name],
        ['x', a.x, b.x],
        ['y', a.y, b.y],
        ['width', a.width, b.width],
        ['height', a.height, b.height],
        ['offsetX', a.offsetX, b.offsetX],
        ['offsetY', a.offsetY, b.offsetY],
        ['originalWidth', a.originalWidth, b.originalWidth],
        ['originalHeight', a.originalHeight, b.originalHeight],
        ['degrees', a.degrees, b.degrees],
        ['index', a.index, b.index],
      ];
      for (const [field, ours, runtime] of fields) {
        if (ours !== runtime) mismatches.push(`${basename(path)} ${a.name.trim()}.${field}: ${ours} vs ${runtime}`);
      }
    }
  }
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). `mismatches` IS
  // the list whose emptiness is the verdict, which is the shape the helper was
  // lifted for — and the sentence over it asserted the comparison it had just
  // lost. Planted with the reader reading `index` one off, it printed `10 atlas
  // file(s), 132 region(s) (3 rotated), every field compared against the
  // runtime's own parse` under the FAIL raised by ten fields that disagreed.
  // The rows also come INSIDE the case line: the `console.log` that used to
  // carry them printed outside `reportCase`, so the one line a reader is
  // promised carried the claim and not the evidence.
  const readerHeld = mismatches.length === 0;
  say(
    'PKR01_THE_READER_AGREES_WITH_SPINE_CORE_ON_EVERY_CORPUS_ATLAS',
    readerHeld,
    probeDetail(
      readerHeld,
      firstFew(mismatches, 'field(s) the two parses read differently'),
      `${atlases.length} atlas file(s), ${regionCount} region(s) (${rotated} rotated), every field compared against ` +
        "the runtime's own parse",
      (count) => `${count} field(s) read differently by rigc's parser and spine-core's:`,
    ),
    'the importer reads geometry off a file and hands it to the compiler; if this reader and the runtime that will ' +
      'load the result disagree by one field, rigc measures one atlas and the player draws another',
  );

  // A rotated region used to be the one shape `extractRegion` refused to read,
  // and this control used to assert the refusal (issue #570). What replaces it
  // is the measurement the refusal was standing in for, on the only rotated
  // packs here nobody in this repository wrote: for every region of every corpus
  // atlas, the plate the reader lifts has to hold, at every pixel, the texel
  // `MeshAttachment.computeUVs` says the runtime will sample for it.
  //
  // ⭐ The oracle is the runtime rather than arithmetic written here, which is
  // what makes this a check and not two copies of one opinion — and it is the
  // same routine `substituteTexture` in `src/render.ts` already goes through, so
  // the reader and the renderer cannot come to disagree about a foreign pack.
  //
  // ⚠️ The second leg is the one that keeps it honest. A lift that IGNORES the
  // `rotate:` line — the alternative to refusing, and the reader somebody would
  // write by leaving the turn out — must DISAGREE on every rotated region.
  // Without it, a corpus whose rotated drawings happened to be their own
  // rotation would report a green agreement no wrong reader could fail.
  const liftAudit = (() => {
    const wrong: string[] = [];
    const blind: string[] = [];
    const turned: string[] = [];
    let compared = 0;
    let texels = 0;
    for (const path of atlases) {
      const text = readFileSync(path, 'utf8');
      const mine = parseAtlasText(text);
      const theirs = new TextureAtlas(text);
      if (mine.regions.length !== theirs.regions.length) continue;
      // 🧮 Each page decoded once per atlas and dropped with it (issue #1121):
      // decoding the whole page again for every region on it was this suite's
      // +450 MB peak, one 2048² page at a time faster than the collector ran.
      const decoded = new Map<string, Plate>();
      for (let i = 0; i < mine.regions.length; i++) {
        const region = mine.regions[i];
        const runtime = theirs.regions[i];
        const pagePath = join(dirname(path), runtime.page.name);
        if (!existsSync(pagePath)) continue;
        const page = decoded.get(pagePath) ?? readPlate(pagePath);
        decoded.set(pagePath, page);
        let lifted: Plate;
        let unturned: Plate;
        try {
          lifted = extractRegion(page, region);
          // The same region read as though its `rotate:` line were not there.
          unturned = extractRegion(page, { ...region, degrees: 0 });
        } catch (err) {
          // A refusal is a failure of this control and not a crash — see PK29.
          wrong.push(`${basename(path)} "${region.name.trim()}" was not lifted at all — ${(err as Error).message}`);
          continue;
        }
        compared++;
        if (region.degrees !== 0) turned.push(`${basename(path)}/${region.name.trim()}@${region.degrees}`);
        const top = region.originalHeight - region.offsetY - region.height;
        const uvIn: number[] = [];
        for (let y = top; y < top + region.height; y++) {
          for (let x = region.offsetX; x < region.offsetX + region.width; x++) {
            uvIn.push((x + 0.5) / region.originalWidth, (y + 0.5) / region.originalHeight);
          }
        }
        // The drawing pixel of sample `k`, in the order the loop above wrote them.
        const wantAt = (k: number): [number, number] => [region.offsetX + (k % region.width), top + Math.floor(k / region.width)];
        const uvOut = new Array<number>(uvIn.length).fill(0);
        MeshAttachment.computeUVs(runtime, uvIn, uvOut);
        let blindHere = 0;
        for (let k = 0; k < uvIn.length / 2; k++) {
          const want = wantAt(k);
          const px = Math.floor(uvOut[2 * k] * runtime.page.width);
          const py = Math.floor(uvOut[2 * k + 1] * runtime.page.height);
          const runtimeTexel = page.get(px, py).join();
          texels++;
          if (runtimeTexel !== lifted.get(want[0], want[1]).join() && wrong.length < 5) {
            wrong.push(
              `${basename(path)} "${region.name.trim()}" (rotate: ${region.degrees}) at ${want[0]},${want[1]}: ` +
                `the lift says [${lifted.get(want[0], want[1])}] and the runtime samples page ${px},${py} = [${page.get(px, py)}]`,
            );
          }
          if (runtimeTexel !== unturned.get(want[0], want[1]).join()) blindHere++;
        }
        if (region.degrees !== 0 && blindHere === 0) {
          blind.push(
            `${basename(path)} "${region.name.trim()}" (rotate: ${region.degrees}) lifts identically with the turn ` +
              'ignored, so this region cannot tell the two readers apart',
          );
        }
      }
    }
    return { wrong, blind, turned, compared, texels };
  })();
  const liftCorpusProbes = [
    ...firstFew(liftAudit.wrong, 'texel(s)'),
    ...firstFew(liftAudit.blind, 'region(s)'),
    ...floorProbes(
      [
        [liftAudit.compared, 1, `${liftAudit.compared} corpus region(s) were lifted and compared`],
        [liftAudit.turned.length, 1, `${liftAudit.turned.length} of them are packed rotated`],
      ],
      'a corpus with no rotated region proves nothing about reading one',
    ),
  ];
  const liftCorpusHeld = liftCorpusProbes.length === 0;
  say(
    'PKR02_A_ROTATED_REGION_IS_LIFTED_BY_THE_RUNTIMES_OWN_MAPPING',
    liftCorpusHeld,
    probeDetail(
      liftCorpusHeld,
      liftCorpusProbes,
      `${liftAudit.compared} region(s) over ${liftAudit.texels} texel(s), every one the texel ` +
        `MeshAttachment.computeUVs samples for it; ${liftAudit.turned.length} are turned ` +
        `(${liftAudit.turned.join(', ')}) and every one of those lifts differently when the turn is ignored`,
    ),
    'the reader and the runtime have to agree about a pack neither of them wrote, and the corpus is the only ' +
      'collection here that qualifies. Byte agreement with `MeshAttachment.computeUVs` is the whole claim — the ' +
      'refusal this control used to assert was an argument about the runtime standing where a measurement of it ' +
      'belonged',
  );

  // `rewritePageNames` is the importer's whole emitter, so what it does NOT
  // touch is the load-bearing half. The corpus's `scale:` lines are the
  // expensive example: a re-serialiser that dropped them would stop `atlasScales`
  // reporting that a pack is coarser than its drawings (issue #171).
  const scaled = atlases.find((p) => readFileSync(p, 'utf8').includes('scale:'));
  const scaleKept = ((): {
    onlyNameLines: boolean;
    changed: string;
    nameLines: string;
    scales: string;
    wanted: string;
  } | null => {
    if (scaled === undefined) return null;
    const text = readFileSync(scaled, 'utf8');
    const parsed = parseAtlasText(text);
    const rewritten = rewritePageNames(parsed, (name) => `moved/${name}`);
    const before = text.split(/\r\n|\r|\n/);
    const after = rewritten.split('\n');
    const changed = before.map((line, i) => (line === after[i] ? null : i)).filter((i): i is number => i !== null);
    const nameLines = parsed.pages.map((p) => p.nameLine).sort((a, b) => a - b);
    return {
      onlyNameLines: changed.join(',') === nameLines.join(','),
      // the two sides of that comparison, kept so the probe below can name what
      // moved instead of asserting that nothing did
      changed: changed.join(','),
      nameLines: nameLines.join(','),
      scales: atlasScales(rewritten).join(','),
      wanted: atlasScales(text).join(','),
    };
  })();
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). Three separate
  // things fail here — which lines moved, what `scale:` reads back, and whether
  // it reads back at all — so a line carrying all three values would hand a
  // reader three pairs of figures to compare by eye, and the sentence claiming
  // "only the page-name line(s) changed" would still be standing next to them.
  // It WAS standing next to them: a `filter:` line rewritten alongside the page
  // name printed `1-weight-and-mass.atlas: only the page-name line(s) changed,
  // scale 0.5 still read back` under a FAIL, which is this assertion's own
  // title handed back as the evidence for it.
  const scaleProbes: string[] =
    scaleKept === null
      ? ['no corpus atlas carries a `scale:` line, so the emitter was never run over one']
      : [
          ...(scaleKept.onlyNameLines
            ? []
            : [`line(s) [${scaleKept.changed}] changed, where the page-name line(s) are [${scaleKept.nameLines}]`]),
          ...(scaleKept.scales === scaleKept.wanted
            ? []
            : [
                `\`scale:\` reads back as [${scaleKept.scales}] off the rewritten atlas, where the file it was ` +
                  `rewritten from states [${scaleKept.wanted}]`,
              ]),
          ...(scaleKept.scales !== '' ? [] : ['no `scale:` value reads back off the rewritten atlas at all']),
        ];
  const scaleHeld = scaleProbes.length === 0;
  say(
    'PKR03_REWRITING_PAGE_NAMES_TOUCHES_ONLY_THE_NAME_LINES',
    scaleHeld,
    probeDetail(
      scaleHeld,
      scaleProbes,
      scaled === undefined || scaleKept === null
        ? 'no corpus atlas carries a `scale:` line'
        : `${basename(scaled)}: only the page-name line(s) changed, scale ${scaleKept.scales} still read back`,
    ),
    '`--atlas-in` emits the imported atlas by rewriting its page paths, and a field this compiler has no reader ' +
      'for must survive the trip — dropping one would change the meaning of a file rigc was asked to pass through',
  );

  // The two readers of `scale:` have to agree, because they now do different jobs
  // with the same line: `atlasScales` reports it in the MAE, and `AtlasPage.scale`
  // is DIVIDED BY to derive an attachment's size (#267). A page parser that missed
  // an indented line, or read `0.5` off `scale: 0.05`, would halve geometry as
  // silently as the bug it replaced — and the corpus is the only collection of
  // editor-written `scale:` lines here.
  const scaleReaders: string[] = [];
  for (const path of atlases) {
    const text = readFileSync(path, 'utf8');
    const fromPages = parseAtlasText(text)
      .pages.map((p) => p.scale)
      .filter((s) => s !== 1);
    const fromText = atlasScales(text).filter((s) => s !== 1);
    if (fromPages.join(',') !== fromText.join(',')) {
      scaleReaders.push(`${basename(path)}: pages [${fromPages.join(',')}] vs text [${fromText.join(',')}]`);
    }
  }
  const declaredScales = atlases.flatMap((p) => atlasScales(readFileSync(p, 'utf8')).filter((s) => s !== 1));
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498), and the reason is
  // that the list already existed — one statement further down. The verdict is
  // one list's emptiness and the disagreements were printed by a `console.log`
  // AFTER the case line, capped at five, outside the detail the FAIL prints.
  // Planted with `parseAtlasText` reading a page scale 1% off the line it came
  // from, the old detail printed `9 declared scale(s) across 10 atlas file(s):
  // 0.4, 0.5` — true, and silent about the ten readers that disagreed. Folding
  // the stray print into the detail is what `PKR03` two cases up already does.
  const scaleReadersHeld = scaleReaders.length === 0;
  say(
    'PKR04_THE_PAGE_PARSER_AND_ATLASSCALES_READ_THE_SAME_SCALE_LINES',
    scaleReadersHeld && declaredScales.length > 0,
    probeDetail(
      scaleReadersHeld,
      scaleReaders,
      `${declaredScales.length} declared scale(s) across ${atlases.length} atlas file(s): ` +
        `${[...new Set(declaredScales)].sort((a, b) => a - b).join(', ')}`,
      (count) => `${count} atlas file(s) whose two readers disagree:`,
    ),
    'one line, two consumers, and the importer DIVIDES by it — the reader that feeds a size must not differ from ' +
      'the reader that reports one',
  );

  // ⭐ The measurement the fix for #267 actually stands on: for every corpus
  // region that has its loose drawing beside it, does the descaled region size
  // land on the drawing's own size?
  //
  // ⚠️ Not "exactly", and the bound is the point. The packer wrote
  // `round(drawing x scale)`, so a 373-texel region at `scale: 0.5` is consistent
  // with a 745- and a 746-pixel drawing and the pack does not say which:
  // `originalWidth / scale` is the midpoint of that interval and can be off by
  // `0.5 / scale` source pixels. What must never come back is the factor of
  // `1/scale` — the whole of the bug — so the tolerance is the quantisation and
  // nothing more, and the worst residual is printed rather than merely bounded.
  const recovery: string[] = [];
  let recovered = 0;
  let worstResidual = 0;
  let scaledRegions = 0;
  for (const path of atlases) {
    const imagesDir = join(dirname(dirname(path)), 'images');
    if (!existsSync(imagesDir)) continue;
    for (const page of parseAtlasText(readFileSync(path, 'utf8')).pages) {
      for (const region of page.regions) {
        const png = join(imagesDir, `${region.name.trim()}.png`);
        if (!existsSync(png)) continue;
        const drawing = readPngInfo(png);
        if (page.scale !== 1) scaledRegions++;
        const tolerance = 0.5 / page.scale;
        const dw = Math.abs(region.originalWidth / page.scale - drawing.width);
        const dh = Math.abs(region.originalHeight / page.scale - drawing.height);
        worstResidual = Math.max(worstResidual, dw, dh);
        if (dw <= tolerance && dh <= tolerance) recovered++;
        else {
          recovery.push(
            `${basename(path)} ${region.name.trim()}: ${region.originalWidth}x${region.originalHeight} at scale ` +
              `${page.scale} -> ${region.originalWidth / page.scale}x${region.originalHeight / page.scale}, drawing ` +
              `is ${drawing.width}x${drawing.height}`,
          );
        }
      }
    }
  }
  // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498), and this site is
  // the one that sharpened the rule. Its printing branch DOES carry the term's
  // value — `worst residual ${worstResidual} px` is the reading `recovery` is
  // built from — so the discriminator sorts it as a trace, and a plant proved
  // the reader can see what fell. What the plant ALSO showed is that the clause
  // beside that value was a constant asserting the verdict: on a run whose
  // worst residual was 16.6 px it still read `every one inside the pack's own
  // rounding`. A value on the line and a false clause next to it is a lesser
  // defect than a silence, and it takes a different repair — condition the
  // clause on the value already printed rather than add a value.
  say(
    'PKR05_DESCALING_A_REGION_RECOVERS_THE_DRAWINGS_OWN_SIZE',
    recovery.length === 0 && scaledRegions > 0,
    `${recovered} region(s) checked against the loose drawing beside them, ${scaledRegions} of them on a scaled ` +
      `page; worst residual ${worstResidual} px, ` +
      (recovery.length === 0
        ? "every one inside the pack's own rounding (0.5/scale)"
        : `and ${recovery.length} of them OUTSIDE the pack's own rounding (0.5/scale)`),
    'issue #267: `--atlas-in` took the texel count as the world size, so importing any of the nine corpus atlases ' +
      'that declare a `scale:` halved every attachment — green, and with nothing in the report saying so',
  );
  if (recovery.length > 0) console.log(`          ${recovery.slice(0, 5).join('; ')}`);

  // PKR39: the rectangle a region occupies on its page, against the runtime that
  // will sample it (issue #579).
  //
  // Four readers derived this rectangle inline and two of them had it wrong at
  // 270. They call one function now — so a control comparing the four with each
  // other would be four copies of one opinion agreeing, which is this file's
  // oldest failure shape. The oracle is therefore outside rigc
  // (`runtimePageRect`): `MeshAttachment.computeUVs` maps the drawing's own
  // coordinates onto the page, so the page texels it hands back for the region's
  // kept rectangle span exactly `x .. x + footprint.width` by
  // `y .. y + footprint.height`.
  //
  // 🚨 **And the corpus cannot gate the case this card was filed about.** It
  // carries three turned regions; the two that are non-square are both at 90, and
  // the only one at 270 is square — so `u2`/`v2`, the numbers the false comment
  // reasoned from, agree with the footprint on all 132 and a reader transposing
  // at 90 only would be green here. That is derived below rather than asserted,
  // and it is why the discriminating controls are `PK56`/`PK57` over a synthetic
  // pack. A control is worth having anyway: this population is foreign art, and
  // it does discriminate the transposition at 90.
  const footAudit = (() => {
    const wrong: string[] = [];
    const turned: string[] = [];
    let compared = 0;
    let discriminating = 0;
    let blind270 = 0;
    for (const path of atlases) {
      const text = readFileSync(path, 'utf8');
      const mine = parseAtlasText(text);
      const theirs = new TextureAtlas(text);
      if (mine.regions.length !== theirs.regions.length) continue;
      for (let i = 0; i < mine.regions.length; i++) {
        const region = mine.regions[i];
        const runtime = theirs.regions[i];
        compared++;
        const foot = pageFootprint(region);
        const where = `${basename(path)}/${region.name.trim()}@${region.degrees}`;
        const quarter = region.degrees === 90 || region.degrees === 270;
        if (region.degrees !== 0) turned.push(where);
        if (quarter && region.width !== region.height) discriminating++;
        if (region.degrees === 270 && region.width === region.height) blind270++;
        const at = runtimePageRect(runtime);
        if (
          (at.x !== region.x || at.y !== region.y || at.width !== foot.width || at.height !== foot.height) &&
          wrong.length < 5
        ) {
          wrong.push(
            `${where}: the runtime samples ${at.x},${at.y} ${at.width}x${at.height} of the page, and the footprint ` +
              `says ${region.x},${region.y} ${foot.width}x${foot.height}`,
          );
        }
      }
    }
    return { wrong, turned, compared, discriminating, blind270 };
  })();
  const footCorpusProbes = [
    ...firstFew(footAudit.wrong, 'region(s)'),
    ...floorProbes(
      [
        [footAudit.compared, 1, `${footAudit.compared} corpus region(s) were measured against the runtime`],
        [footAudit.discriminating, 1, `${footAudit.discriminating} of them are a quarter turn of a non-square drawing`],
      ],
      'a corpus with no turned non-square region proves nothing about the transpose',
    ),
  ];
  const footCorpusHeld = footCorpusProbes.length === 0;
  say(
    'PKR39_THE_PAGE_FOOTPRINT_IS_THE_EXTENT_THE_RUNTIME_SAMPLES_ON_EVERY_CORPUS_REGION',
    footCorpusHeld,
    probeDetail(
      footCorpusHeld,
      footCorpusProbes,
      `${footAudit.compared} region(s) over ${atlases.length} foreign atlas(es), each occupying exactly the page ` +
        `rectangle MeshAttachment.computeUVs samples for it; ${footAudit.turned.length} are turned ` +
        `(${footAudit.turned.join(', ')}) and ${footAudit.discriminating} of those are a quarter turn of a ` +
        `non-square drawing. ⚠️ ${footAudit.blind270} region(s) packed at 270 are square, so this corpus is BLIND ` +
        'to the 270 half of the rule — PK56 and PK57 carry it on a synthetic pack',
    ),
    'the four readers of this rectangle are one function now, so any control comparing them with each other would ' +
      'agree by construction. The oracle has to be the routine that decides where the texels are, and the corpus ' +
      'is the only foreign art here. The blindness figure is printed rather than left implicit because the card ' +
      'this closes cited this very population as the proof of the mapping, and on the 270 case it is not one',
  );

  // PKR40–PKR44: the atlas a `--copy-images` build WRITES, against the one it
  // gated (issue #693).
  //
  // 🚨 `--copy-images` rewrote the atlas after the gate had read it, and it
  // rewrote it from the image list rather than from the atlas — a list that says
  // one page per part, which is a true statement about the default emit and
  // about nothing else. Under `--atlas-in` the emitted atlas is the imported
  // pack, so the rebuild wrote a file the pack never contained while the console
  // printed PASS on all four atlas assertions: zero bytes for a rig that
  // declares no `image` (which is what `ingest --art none` writes, the documented
  // route for rebuilding an export), and one fabricated page per part for a rig
  // that does. `validate` on the directory answered `A00_ROUNDTRIP_PARSE` and one
  // `A08` per attachment.
  //
  // ⭐ The oracle is therefore not a shape these cases assert — it is `validate`
  // run on the written directory with no flags, which is the same question a
  // consumer asks of a build it was handed. A control that re-derived the
  // expected atlas here would be the emitter agreeing with itself, which is how
  // the defect stayed green for the run that produced it.
  const copyPack = (() => {
    for (const path of atlases) {
      const exportDir = dirname(path);
      const here = readdirSync(exportDir).sort();
      // §0.2's own rule: which pack is "the one beside it" is resolved rather
      // than guessed, so an export directory holding two atlases is passed over.
      if (here.filter((f) => f.endsWith('.atlas')).length !== 1) continue;
      const skeleton = here.find((f) => f.endsWith('.json'));
      if (skeleton === undefined) continue;
      return { atlasPath: path, skeletonPath: join(exportDir, skeleton) };
    }
    return null;
  })();
  if (copyPack === null) {
    console.log(
      '  SKIP  the --copy-images cases (PKR40, PKR41, PKR42, PKR43) did not run: no export directory holds exactly ' +
        'one atlas beside a skeleton, so there is no pack a rebuild could be resolved against.',
    );
  } else {
    /** The verdict words one assertion printed in a run, as a run can print several. */
    const verdictOf = (text: string, code: string): string => {
      const seen = new Set<string>();
      for (const line of text.split('\n')) {
        const parsed = /^ {2}(PASS|FAIL|SKIP) {2}([A-Z0-9_]+)/.exec(line);
        if (parsed !== null && parsed[2] === code) seen.add(parsed[1]);
      }
      return seen.size === 0 ? 'absent' : [...seen].sort().join('+');
    };
    const atlasAssertions = [
      'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
      'A07_ATLAS_TEXT_SHAPE',
      'A08_REGION_NAMES_MATCH_ATTACHMENTS',
      'A17_ATLAS_PAGE_FILES_EXIST',
    ];
    const atlasVerdicts = (text: string): string =>
      atlasAssertions.map((code) => `${code.slice(0, 3)}=${verdictOf(text, code)}`).join(' ');
    const faultsOf = (text: string): string[] =>
      text
        .split('\n')
        .filter((line) => line.startsWith('  FAIL  '))
        .map((line) => line.slice('  FAIL  '.length).trim());

    const copyRoot = mkdtempSync(join(harnessTemp(), 'rigc-copy-in-'));
    const specDir = join(copyRoot, 'spec');
    mkdirSync(specDir, { recursive: true });
    const sourceAtlas = readFileSync(copyPack.atlasPath, 'utf8');
    const rebuilt = ingest(JSON.parse(readFileSync(copyPack.skeletonPath, 'utf8')), {
      name: basename(copyPack.skeletonPath, '.json'),
      art: 'none',
      source: basename(copyPack.skeletonPath),
      version: packageVersion(),
    });
    writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(rebuilt.rig, null, 2)}\n`);
    writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(rebuilt.motion, null, 2)}\n`);
    const buildInto = (out: string, atlasIn: string): { status: number | null; stdout: string; stderr: string } =>
      runCli([
        'build',
        '--rig',
        join(specDir, 'rig.json'),
        '--motion',
        join(specDir, 'motion.json'),
        '--atlas-in',
        atlasIn,
        '--out',
        out,
        '--copy-images',
      ]);

    const copiedOut = join(copyRoot, 'copied');
    const copiedBuild = buildInto(copiedOut, copyPack.atlasPath);
    const copiedValidate = runCli(['validate', copiedOut]);
    const writtenPath = join(copiedOut, 'skeleton.atlas');
    const writtenBytes = existsSync(writtenPath) ? statSync(writtenPath).size : null;
    const written = writtenBytes === null ? null : parseAtlasText(readFileSync(writtenPath, 'utf8'));

    const agreementProbes = [
      ...(copiedBuild.status === 0
        ? []
        : [`the build itself refused (exit ${String(copiedBuild.status)}): ${copiedBuild.stderr.trim().split('\n').pop() ?? ''}`]),
      ...(copiedValidate.status === 0
        ? []
        : [
            `validate ${basename(copiedOut)} exits ${String(copiedValidate.status)} on a directory the build wrote ` +
              `green: ${faultsOf(copiedValidate.stdout)[0] ?? '(no FAIL line)'}`,
          ]),
      ...(atlasVerdicts(copiedBuild.stdout) === atlasVerdicts(copiedValidate.stdout)
        ? []
        : [
            `the build printed ${atlasVerdicts(copiedBuild.stdout)} and validate printed ` +
              `${atlasVerdicts(copiedValidate.stdout)} on what it wrote`,
          ]),
      ...(writtenBytes !== null && writtenBytes > 0
        ? []
        : [`the written skeleton.atlas is ${writtenBytes === null ? 'not there at all' : `${writtenBytes} bytes`}`]),
    ];
    const agreementHeld = agreementProbes.length === 0;
    say(
      'PKR40_A_COPY_IMAGES_BUILD_WRITES_A_DIRECTORY_VALIDATE_READS_AS_THE_BUILD_DID',
      agreementHeld,
      probeDetail(
        agreementHeld,
        agreementProbes,
        `${basename(dirname(dirname(copyPack.atlasPath)))} rebuilt through --atlas-in --copy-images: the build and ` +
          `validate <out> with no flags both exit 0 and both print ${atlasVerdicts(copiedBuild.stdout)} over ` +
          `${String(writtenBytes)} bytes of atlas`,
      ),
      'a build directory is a thing `validate` reads as it is, and the console saying PASS over a file nobody could ' +
        'read is the one report this tool exists to make impossible. The verdicts are compared rather than asserted ' +
        'because the defect was an agreement failure, not a wrong value: both halves were individually plausible',
    );

    const writtenPages = written === null ? [] : written.pages;
    const strayPaths = writtenPages.filter((page) => page.name.includes('/') || page.name.includes('\\'));
    const notLanded = writtenPages.filter((page) => {
      const abs = join(copiedOut, page.name);
      return !existsSync(abs) || statSync(abs).size === 0;
    });
    const containedProbes = [
      ...firstFew(
        strayPaths.map((page) => `the written atlas still names a path rather than a basename: ${JSON.stringify(page.name)}`),
        'page(s)',
      ),
      ...firstFew(
        notLanded.map((page) => `${JSON.stringify(page.name)} is not a non-empty file in the output directory`),
        'page(s)',
      ),
      ...floorProbes(
        [[writtenPages.length, 1, `the written atlas names ${writtenPages.length} page(s)`]],
        'a directory whose atlas names no page at all is not self-contained, it is empty',
      ),
    ];
    const containedHeld = containedProbes.length === 0;
    say(
      'PKR41_THE_PAGES_A_PACK_NAMES_ARE_COPIED_BESIDE_THE_SKELETON',
      containedHeld,
      probeDetail(
        containedHeld,
        containedProbes,
        `${writtenPages.length} page(s) — ${writtenPages.map((page) => page.name).join(', ')} — stat-ed non-empty in ` +
          'the output directory, each named by its basename alone',
      ),
      'the flag is for zipping or committing --out on its own, and a pack page sits outside it exactly as a loose ' +
        'part does. Copying what the IMAGE list named copied nothing at all here, because a rebuild through a pack ' +
        'resolves no loose art',
    );

    const namesIn = (parsed: ParsedAtlas): string[] => parsed.regions.map((region) => region.name.trim()).sort();
    const sourceParsed = parseAtlasText(sourceAtlas);
    const keptRegions = written !== null && namesIn(written).join('\n') === namesIn(sourceParsed).join('\n');
    const keptPages = written !== null && written.pages.length === sourceParsed.pages.length;
    const missing = written === null ? namesIn(sourceParsed) : namesIn(sourceParsed).filter((name) => !namesIn(written).includes(name));
    const survivalProbes = [
      ...(keptPages
        ? []
        : [`the pack has ${sourceParsed.pages.length} page(s) and the written atlas has ${writtenPages.length}`]),
      ...(keptRegions ? [] : firstFew(missing.map((name) => `region ${JSON.stringify(name)} is not in the written atlas`), 'region(s)')),
    ];
    const survivalHeld = survivalProbes.length === 0;
    say(
      'PKR42_THE_COPY_KEEPS_EVERY_REGION_BLOCK_THE_PACK_DECLARED',
      survivalHeld,
      probeDetail(
        survivalHeld,
        survivalProbes,
        `${namesIn(sourceParsed).length} region(s) over ${sourceParsed.pages.length} page(s) in ` +
          `${basename(copyPack.atlasPath)}, the same multiset in the file the build wrote`,
      ),
      'the page names are paths and move; everything else in a pack is the pack, and a copy that re-serialised it ' +
        'would drop what this compiler has no reader for. A region block is what `A08` joins an attachment onto, ' +
        'which is what the 17 failures on the written directory were',
    );

    // The plant: one page says it is a pixel wider than the PNG under it. A
    // whole-pixel edit is the smallest that crosses the line, and the honest
    // twin below is what makes the red this one's rather than the run's.
    const plantDir = join(copyRoot, 'pack');
    mkdirSync(plantDir, { recursive: true });
    const flattened = rewritePageNames(sourceParsed, (name) => basename(name));
    for (const page of sourceParsed.pages) {
      copyFileSync(resolve(dirname(copyPack.atlasPath), page.name), join(plantDir, basename(page.name)));
    }
    const honestPath = join(plantDir, 'honest.atlas');
    writeFileSync(honestPath, flattened);
    const lying = (() => {
      const parsed = parseAtlasText(flattened);
      const lines = flattened.split('\n');
      const page = parsed.pages[0];
      for (let i = page.nameLine + 1; i < lines.length; i++) {
        if (/^\s*size:/.test(lines[i])) {
          const indent = lines[i].slice(0, lines[i].length - lines[i].trimStart().length);
          lines[i] = `${indent}size: ${page.width + 1}, ${page.height}`;
          return { text: lines.join('\n'), said: `${page.width + 1}x${page.height}`, real: `${page.width}x${page.height}` };
        }
      }
      return null;
    })();
    const honestBuild = buildInto(join(copyRoot, 'honest'), honestPath);
    const lyingPath = join(plantDir, 'lying.atlas');
    if (lying !== null) writeFileSync(lyingPath, lying.text);
    const lyingOut = join(copyRoot, 'refused');
    const lyingBuild = lying === null ? null : buildInto(lyingOut, lyingPath);
    const raised = lyingBuild === null ? [] : raisedBy(faultsOf(lyingBuild.stdout), { was: faultsOf(honestBuild.stdout) });
    const namedTheSize = raised.filter((fault) => fault.startsWith('A06_ATLAS_PAGE_SIZE_MATCHES_PNG'));
    const plantProbes = [
      ...(lying === null ? ['the pack carries no `size:` line to plant a lie in, so nothing was measured here'] : []),
      ...(honestBuild.status === 0
        ? []
        : [`the same pack WITHOUT the lie was refused (exit ${String(honestBuild.status)}), so a red below is the run's, not the plant's`]),
      ...(lyingBuild !== null && lyingBuild.status !== 0
        ? []
        : [`the build accepted a pack whose page declares ${lying?.said ?? '?'} over a ${lying?.real ?? '?'} PNG`]),
      ...(namedTheSize.length > 0 ? [] : [`the refusal named [${raised.join('; ')}] rather than A06_ATLAS_PAGE_SIZE_MATCHES_PNG`]),
      ...(existsSync(join(lyingOut, 'skeleton.atlas'))
        ? [`${join(lyingOut, 'skeleton.atlas')} was written anyway, which is emit-before-green`]
        : []),
    ];
    const plantHeld = plantProbes.length === 0;
    say(
      'PKR43_A_PACK_WHOSE_PAGE_SIZE_LIES_IS_REFUSED_BEFORE_ANYTHING_IS_WRITTEN',
      plantHeld,
      probeDetail(
        plantHeld,
        plantProbes,
        `the same pack builds green as written and is refused when its page says ${lying?.said ?? '?'} over the ` +
          `${lying?.real ?? '?'} PNG beside it: ${namedTheSize.length} A06 failure(s) raised, exit ` +
          `${String(lyingBuild?.status)}, and no skeleton.atlas under --out`,
      ),
      'what the gate reads has to be the file the write lands on. The pair is the control: the honest half says the ' +
        'red belongs to the plant, and the written directory being absent is `emit only after green` measured rather ' +
        'than restated',
    );
  }

  // The positive control for the route that did NOT change: on the default emit
  // the page list and the image list are the same list, so reading the copy out
  // of the atlas has to reproduce, byte for byte, what rebuilding it from the
  // images produced. That expectation is spelled out below rather than recorded,
  // which is why it still means something after the old function is gone.
  const looseCopyDir = join(OVERLAY.dir, 'spine_copy_pages');
  const looseCompiled = compile({ ...optsForFixture(OVERLAY), outDir: looseCopyDir });
  const looseCopied = copyAtlasPages(looseCompiled.atlasText, looseCopyDir);
  const looseBasenames = looseCompiled.images.map((img) => basename(img.page));
  const fromTheImageList = buildAtlasText(looseCompiled.images.map((img) => ({ ...img, page: basename(img.page) })));
  const looseProbes = [
    ...floorProbes(
      [[looseCompiled.images.length, 2, `${looseCompiled.images.length} page(s) in the default build`]],
      'one page cannot tell an atlas-driven copy from an image-driven one',
    ),
    ...(new Set(looseBasenames).size === looseBasenames.length
      ? []
      : [`two pages of this fixture share a basename (${looseBasenames.join(', ')}), so the comparison below is against the collision rule rather than against the old text`]),
    ...(looseCopied.atlasText === fromTheImageList
      ? []
      : [`the copied atlas differs from the text the image list would have produced: ${JSON.stringify(looseCopied.atlasText.slice(0, 120))} vs ${JSON.stringify(fromTheImageList.slice(0, 120))}`]),
  ];
  const looseHeld = looseProbes.length === 0;
  say(
    'PKR44_THE_DEFAULT_ROUTES_COPY_IS_THE_TEXT_THE_IMAGE_LIST_PRODUCED',
    looseHeld,
    probeDetail(
      looseHeld,
      looseProbes,
      `${looseCompiled.images.length} one-part page(s) copied as ${looseBasenames.join(', ')}; the text is identical ` +
        'to the one-page-per-part rebuild, so no build without --atlas-in emits a byte it did not emit before',
    ),
    'issue #693 changed what `--copy-images` reads. The route it was written for has to come out unmoved, and the ' +
      'only honest way to say that after the old emitter is gone is to derive its text here and compare',
  );

  // PKR45–PKR48: a page whose image is not the size its atlas declares for it
  // (issue #715).
  //
  // The subject is BUILT here out of the public fixture's own parts, packed onto
  // a shared page and then written again at half resolution. It is not found:
  // every page of the example corpus matches its `size:` line, so the corpus is
  // this change's negative control and cannot be its subject. Both page edges
  // come out of `packAtlas` as powers of two, so halving them is exact and the
  // factor is the file's own rather than a number written down here.
  const halved = (() => {
    const packed = packFixture(OVERLAY, DEFAULT_PADDING);
    const pages = parseAtlasText(packed.atlasText).pages;
    if (pages.length === 0 || pages.some((page) => page.width % 2 !== 0 || page.height % 2 !== 0)) return null;
    // A temp directory of its own rather than a child of the pack's, because
    // several suites walk `packed_p2` for the pages it holds and a subdirectory
    // in there is a file that appeared in somebody else's subject.
    const dir = mkdtempSync(join(harnessTemp(), 'rigc-page-grid-'));
    for (const name of packed.pages) {
      const full = readPlate(join(packed.dir, name));
      const half = new Plate(full.width / 2, full.height / 2);
      for (let y = 0; y < half.height; y++) {
        for (let x = 0; x < half.width; x++) half.set(x, y, full.get(x * 2, y * 2));
      }
      half.writePng(join(dir, name));
    }
    const ratio = 0.5;
    const honestText = atlasOnItsFilesOwnGrid(packed.atlasText, ratio);
    writeFileSync(join(dir, 'honest.atlas'), honestText);
    // `twin` (issue #1025, cut 4c-1): the pack's atlas, as the document's pages spell it, beside a call that breaks a moved assertion.
    const gate = (atlasText: string, atlasDir: string, profile: ValidateProfile, twin?: ModelTwin): ReturnType<typeof validate> =>
      validate({
        skeletonText: packed.result.skeletonText,
        atlasText,
        atlasDir,
        declaredDurations: packed.result.declaredDurations,
        modelText: threadedModel(packed.result, packed.result.atlasText),
        rig: packed.result.rig,
        profile,
      }, twin);
    return { packed, pages, dir, ratio, honestText, gate };
  })();
  if (halved === null) {
    console.log(
      '  SKIP  the page-grid cases (PKR45, PKR46, PKR47, PKR48) did not run: the packer put this fixture on a ' +
        'page with an odd edge, so there is no exact half-resolution copy of it to measure.',
    );
  } else {
    const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
    const A19 = 'A19_OVERLAY_PNGS_HAVE_ALPHA';
    /** Which of the four lists an assertion came back in — a probe that says so states it. */
    const rowOf = (report: ReturnType<typeof validate>, name: string): string[] => {
      const where: string[] = [];
      if (report.passed.includes(name)) where.push('PASS');
      if (report.failures.some((f) => f.assertion === name)) where.push('FAIL');
      if (report.skipped.some((s) => s.assertion === name)) where.push('SKIP');
      if (report.profileSkipped.some((p) => p.assertion === name)) where.push('PROF');
      return where;
    };

    // PKR45 — the card's own question, asked of the routine that answers it.
    const mappingProbes: string[] = [];
    let uvs = 0;
    for (const region of new TextureAtlas(halved.packed.atlasText).regions) {
      uvs++;
      const want = [
        ['u', region.u, region.x / region.page.width],
        ['v', region.v, region.y / region.page.height],
        ['u2', region.u2, (region.x + (region.degrees === 90 ? region.height : region.width)) / region.page.width],
        ['v2', region.v2, (region.y + (region.degrees === 90 ? region.width : region.height)) / region.page.height],
      ] as const;
      for (const [field, got, fromTheDeclaredSize] of want) {
        if (got === fromTheDeclaredSize) continue;
        mappingProbes.push(
          `region ${JSON.stringify(region.name.trim())}.${field} is ${got} and the declared size gives ` +
            `${fromTheDeclaredSize}`,
        );
      }
    }
    const declaredSizes = halved.pages.map((page) => `${page.width}x${page.height}`).join(', ');
    for (const page of new TextureAtlas(halved.packed.atlasText).pages) {
      const stated = halved.pages.find((p) => p.name === page.name);
      if (stated === undefined || (page.width === stated.width && page.height === stated.height)) continue;
      mappingProbes.push(`page ${JSON.stringify(page.name)} loaded as ${page.width}x${page.height} and the text says ${stated.width}x${stated.height}`);
    }
    const mappingHeld = mappingProbes.length === 0;
    say(
      'PKR45_EVERY_REGIONS_UVS_ARE_ITS_RECTANGLE_OVER_THE_DECLARED_SIZE_AND_NOTHING_IN_THE_MAPPING_OPENS_THE_FILE',
      mappingHeld,
      probeDetail(
        mappingHeld,
        mappingProbes,
        `${uvs} region(s) over ${halved.pages.length} page(s) declared ${declaredSizes}: every u/v/u2/v2 is the ` +
          "region's own rectangle divided by the `size:` line, and the page loads at the size the text states",
      ),
      "the card behind #715 turns on this and nothing else: if the runtime read the texture's own size anywhere in " +
        'the region mapping, a page whose PNG is a rescale would draw wrong and `A06` would be plain validity. It ' +
        'does not — so what a wrong page grid breaks is texel READERS, which is a different argument and the one ' +
        'the refusal now makes. Derived from the loaded regions rather than quoted from the runtime source, so a ' +
        'runtime that started reading the file would be caught here',
    );

    // PKR46 — the refusal, and whether the repair it prints actually works.
    const coarse = halved.gate(halved.packed.atlasText, halved.dir, 'spine', ATLAS_EDIT_TWIN);
    const coarseSaid = coarse.failures.find((f) => f.assertion === A06)?.detail ?? null;
    const honest = halved.gate(halved.honestText, halved.dir, 'spine');
    const honestPack = join(halved.dir, 'honest.atlas');
    const rebuilt = (() => {
      try {
        return compile({ ...optsForFixture(OVERLAY), outDir: join(halved.dir, 'rebuilt'), atlasInPath: honestPack });
      } catch (err) {
        return err instanceof Error ? err.message : String(err);
      }
    })();
    const sizesOf = (images: readonly CompiledImage[]): string =>
      images
        .map((img) => `${img.region} ${img.width}x${img.height}`)
        .sort()
        .join('; ');
    const repairProbes = [
      ...(coarseSaid === null ? [`A06 was ${rowOf(coarse, A06).join(', ') || 'in no list'} on the half-resolution pages`] : []),
      ...(coarseSaid !== null && coarseSaid.includes(`${halved.ratio.toFixed(4)} of the declared width`) ? [] : ['the refusal does not name the ratio it measured']),
      ...(typeof rebuilt === 'string'
        ? [`the header the refusal prints does not build: ${rebuilt}`]
        : [
            ...(honest.failures.filter((f) => f.assertion === A06).length === 0
              ? []
              : [`the re-declared pack is still refused: ${honest.failures.find((f) => f.assertion === A06)?.detail ?? ''}`]),
            ...(sizesOf(rebuilt.images) === sizesOf(halved.packed.result.images)
              ? []
              : [
                  `the parts changed size through the repair: ${sizesOf(rebuilt.images)} against ` +
                    `${sizesOf(halved.packed.result.images)}`,
                ]),
          ]),
    ];
    const repairHeld = repairProbes.length === 0;
    say(
      'PKR46_THE_HALF_RESOLUTION_PACK_IS_REFUSED_AND_THE_HEADER_THE_REFUSAL_PRINTS_BUILDS_THE_SAME_PARTS',
      repairHeld,
      probeDetail(
        repairHeld,
        repairProbes,
        `the same pages under an atlas that lies about their size are refused at ${halved.ratio.toFixed(4)}, and ` +
          `under the \`size:\`/\`scale:\` pair the message names they gate green and rebuild ` +
          `${typeof rebuilt === 'string' ? 0 : rebuilt.images.length} part(s) at the sizes they already had`,
      ),
      'the validator\'s messages are the UI, so the strongest thing a control can do with one is carry out its ' +
        'instruction and see whether it lands. This is also what makes the clause a rule rather than a taste: it ' +
        'refuses a file whose own format can state the same art truthfully, and the refusal hands over the text ' +
        'that does',
    );

    // PKR47 — the instrument the card named, on the page it cannot locate.
    const coarsePolicy = halved.gate(halved.packed.atlasText, halved.dir, 'rig-play', ATLAS_EDIT_TWIN);
    const declaredPolicy = halved.gate(halved.packed.atlasText, halved.packed.dir, 'rig-play');
    const alphaSaid = coarsePolicy.failures.filter((f) => f.assertion === A19).map((f) => f.detail);
    const declaredAlpha = declaredPolicy.failures.filter((f) => f.assertion === A19).map((f) => f.detail);
    // 🔑 Keyed on the GRID sentence and not on "is not measured", and the
    // difference is the whole case. #705's clause says the same three words
    // about a rectangle with no texel on the page, and a rescaled pack produces
    // those in quantity all by itself — measured: with the guard removed this
    // ran GREEN on a reader that had located nothing, because the regions it
    // could still open found a gutter texel and printed no verdict at all.
    const gridSaid = (detail: string): boolean => detail.includes('opens the page at the coordinates the atlas states');
    const alphaProbes = [
      ...firstFew(
        alphaSaid.filter((detail) => !gridSaid(detail)).map((detail) => `an A19 row on a page nothing located that is not the page-grid sentence: ${detail.slice(0, 120)}`),
        'A19 row(s)',
      ),
      ...(alphaSaid.some((detail) => gridSaid(detail) && detail.includes(A06))
        ? []
        : ['no A19 row on the half-resolution pages names the page grid and points at the rule that owns it']),
      ...(declaredAlpha.every((detail) => !gridSaid(detail))
        ? []
        : ['the DECLARED-size pages produced a page-grid non-measurement too, so the red above is not the half-resolution pages\'']),
      ...floorProbes(
        [[alphaSaid.filter(gridSaid).length, 2, `${alphaSaid.length} A19 row(s) came back`]],
        'one region saying so could be a rectangle that happens to miss the page entirely, which is #705\'s clause ' +
          'and would make this case pass over the one it is for',
      ),
    ];
    const alphaHeld = alphaProbes.length === 0;
    say(
      'PKR47_THE_ALPHA_SCAN_ON_A_PAGE_IT_CANNOT_LOCATE_IS_A_NAMED_NON_MEASUREMENT_RATHER_THAN_A_VERDICT',
      alphaHeld,
      probeDetail(
        alphaHeld,
        alphaProbes,
        `${alphaSaid.length} A19 row(s) on the half-resolution pages, every one of them the page-grid non-measurement naming ` +
          `${A06}; the same rule on the same atlas beside the declared-size pages printed ${declaredAlpha.length} ` +
          'row(s) and not one of them was that sentence',
      ),
      "#705's clause covers a rectangle with NO texel on the page and does not cover this: a rescaled page leaves " +
        'most rectangles partly on it, at coordinates that address a different part of the picture, so the scan ' +
        'came back with a confident verdict about texels nobody had located. Two-sided, because a guard that ' +
        'answered "not measured" everywhere would pass the first half of this on its own',
    );

    // PKR48 — the positive control, and the one this change most risks failing.
    const declaredSpine = halved.gate(halved.packed.atlasText, halved.packed.dir, 'spine');
    const honestPolicy = halved.gate(halved.honestText, halved.dir, 'rig-play');
    const ratioWords = ['of the declared width', 'of the declared height', 'is not measured'];
    const untouchedProbes = [
      ...[
        ['the declared-size pack', declaredSpine],
        ['the declared-size pack under the renderer profile', declaredPolicy],
        ['the re-declared half-resolution pack', honest],
        ['the re-declared half-resolution pack under the renderer profile', honestPolicy],
      ].flatMap(([label, report]) => {
        const said = (report as ReturnType<typeof validate>).failures;
        const caught = said.filter((f) => ratioWords.some((word) => f.detail.includes(word)));
        return [
          ...((report as ReturnType<typeof validate>).passed.includes(A06) ? [] : [`${String(label)}: A06 is ${rowOf(report as ReturnType<typeof validate>, A06).join(', ') || 'in no list'}`]),
          ...firstFew(caught.map((f) => `${String(label)}: ${f.assertion} says ${f.detail.slice(0, 120)}`), 'row(s)'),
        ];
      }),
    ];
    const untouchedHeld = untouchedProbes.length === 0;
    say(
      'PKR48_A_PACK_WHOSE_PAGES_ARE_THE_SIZE_THEY_SAY_IS_UNTOUCHED_BY_ANY_OF_THIS',
      untouchedHeld,
      probeDetail(
        untouchedHeld,
        untouchedProbes,
        'both well-formed packs — the declared-size one and the half-resolution one re-declared on its own grid — ' +
          'pass A06 under both profiles, and no assertion in any of the four reports prints a ratio or a ' +
          'non-measurement',
      ),
      'a clause that refuses a lying page is only worth having if it leaves a truthful one alone, and the two ' +
        'packs here are the same art: one at full resolution and one at half, each declaring what it has. The ' +
        'corpus says the same thing at a larger scale — every page of it matches its `size:` line, which is why ' +
        'none of these cases could be built from it',
    );
  }

  // PKR49–PKR54: a page whose bytes are not a PNG (issue #732).
  //
  // The subjects are FORGED rather than found, for PKR45's reason: every page
  // of the example corpus is a PNG, so the corpus is this change's negative
  // control (PKR54) and cannot be its subject. Each forgery replaces the bytes
  // of the shared pack's first page and nothing else — same name, same `size:`
  // line, same regions — so whatever the gate says differently is about what
  // the file IS. Two of the forgeries are signatures only (a WebP container, a
  // JPEG start-of-image); the truncations are cuts of the real page, placed by
  // the file's own structure rather than at a byte count typed here.
  {
    const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
    const A19 = 'A19_OVERLAY_PNGS_HAVE_ALPHA';
    const honestPack = packWithFirstPageReplaced((png) => png);
    const webpPack = packWithFirstPageReplaced((_png, page) => minimalWebp(page.width, page.height));
    const jpegPack = packWithFirstPageReplaced(() => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...Buffer.from('JFIF'), 0x00]));
    // Inside the IHDR chunk: past its eight-byte header, short of its body.
    const inHeaderPack = packWithFirstPageReplaced((png) => png.subarray(0, PNG_SIGNATURE.length + 8 + 4));
    // Halfway through the file, which on any page this packer writes is past
    // the IHDR and inside the pixel data — the cut the old length floor passed.
    const halfwayPack = packWithFirstPageReplaced((png) => png.subarray(0, Math.floor(png.length / 2)));
    const gateOf = (pack: ReturnType<typeof packWithFirstPageReplaced>, profile: ValidateProfile): ReturnType<typeof validate> =>
      validate({
        skeletonText: pack.result.skeletonText,
        atlasText: pack.atlasText,
        atlasDir: pack.dir,
        declaredDurations: pack.result.declaredDurations,
        modelText: threadedModel(pack.result, pack.atlasText),
        rig: pack.result.rig,
        profile,
      });
    const detailsOf = (report: ReturnType<typeof validate>, code: string): string[] =>
      report.failures.filter((f) => f.assertion === code).map((f) => f.detail);
    const honestSpine = gateOf(honestPack, 'spine');
    const honestHtml = gateOf(honestPack, 'rig-play');
    const declared = `declares ${webpPack.page.width}x${webpPack.page.height}`;

    // PKR49 — the card's own case, at the gate.
    const webpSaid = detailsOf(gateOf(webpPack, 'spine'), A06);
    const webpProbes = [
      ...(honestSpine.passed.includes(A06) ? [] : ['the same pack with its real page is not green at A06, so a red below is not the forgery\'s']),
      ...(webpSaid.length === 1 ? [] : [`A06 raised ${webpSaid.length} failure(s) on the WebP page, where one page is one failure`]),
      ...webpSaid.flatMap((detail) => [
        ...(detail.startsWith('threw:') ? [`A06 still reports the reader's throw: ${detail.slice(0, 160)}`] : []),
        ...(detail.includes('is a WebP image') ? [] : [`the detail does not name the format it found: ${detail.slice(0, 160)}`]),
        ...(detail.includes(webpPack.pagePath) ? [] : ['the detail does not carry the page\'s path']),
        ...(detail.includes(declared) ? [] : [`the detail does not state the size the atlas declares (${declared})`]),
        ...(detail.includes('rigc reads PNG') ? [] : ['the detail does not say what rigc reads']),
      ]),
    ];
    const webpHeld = webpProbes.length === 0;
    say(
      'PKR49_A_WEBP_PAGE_BEHIND_A_PNG_NAME_IS_REFUSED_AT_A06_BY_ITS_FORMAT_AND_PATH',
      webpHeld,
      probeDetail(
        webpHeld,
        webpProbes,
        `one A06 failure on the forged page, naming it a WebP image at its own path, the ${webpPack.page.width}x` +
          `${webpPack.page.height} the atlas declares, and that rigc reads PNG; the real page beside it passes`,
      ),
      'the production pack behind #732 printed `threw: not a PNG (bad signature)` — the verdict right and the ' +
        'sentence a stack message, sending the author after corruption in a well-formed image of another format',
    );

    // PKR50 — up front, where `build --atlas-in` opens the pack.
    // Inside the pack's own directory (issue #1127): the build re-anchors the pack's page names to its output directory.
    const pressRoot = buildRootIn(honestPack.dir, 'rigc-page-bytes-build-');
    const pressWith = (pack: ReturnType<typeof packWithFirstPageReplaced>, out: string): { status: number | null; stdout: string; stderr: string } =>
      runCli(['build', '--rig', OVERLAY.rigPath, '--motion', OVERLAY.motionPath, '--manifest', OVERLAY.manifestPath, '--atlas-in', pack.atlasPath, '--out', out]);
    const honestOut = join(pressRoot, 'honest');
    const webpOut = join(pressRoot, 'webp');
    const honestBuild = pressWith(honestPack, honestOut);
    const webpBuild = pressWith(webpPack, webpOut);
    const stackLines = webpBuild.stderr.split('\n').filter((line) => /^\s+at /.test(line));
    const upFrontProbes = [
      ...(honestBuild.status === 0 ? [] : [`the pack with its real page did not build (exit ${String(honestBuild.status)})`]),
      ...(webpBuild.status === 1 ? [] : [`the WebP pack's build exited ${String(webpBuild.status)}, where a compile refusal is 1`]),
      ...(webpBuild.stderr.includes(`rigc compile error: --atlas-in ${webpPack.atlasPath}`) ? [] : ['the refusal is not the compile error that names the pack']),
      ...(webpBuild.stderr.includes('is a WebP image') && webpBuild.stderr.includes(webpPack.pagePath) ? [] : ['the refusal does not name the page\'s path and its format']),
      ...firstFew(stackLines.map((line) => `a stack frame reached the author: ${line.trim()}`), 'frame(s)'),
      ...(webpBuild.stdout.includes('validate (spine-core') ? ['the build reached the gate before saying so, which is not up front'] : []),
      ...(existsSync(webpOut) ? [`${webpOut} exists after the refusal, which is emit-before-green`] : []),
    ];
    const upFrontHeld = upFrontProbes.length === 0;
    say(
      'PKR50_BUILD_ATLAS_IN_NAMES_A_PAGE_THAT_IS_NOT_A_PNG_WHERE_IT_OPENS_THE_PACK',
      upFrontHeld,
      probeDetail(
        upFrontHeld,
        upFrontProbes,
        'the pack with its real page builds green; with the WebP page it is refused by a compile error naming the ' +
          `pack, the page's path and its format, exit ${String(webpBuild.status)}, with no stack frame, before the ` +
          'gate runs, and nothing under --out',
      ),
      'the author must not wait for the gate: every page the pack names reaches it (the emitted atlas is the pack\'s ' +
        'own text), so the pack is where the page can be named first — and on the branch point this run was a raw ' +
        'stack trace out of the header reader, a line of source code above the message',
    );

    // PKR51 — a second foreign signature, so the naming is not one special case.
    const jpegSaid = detailsOf(gateOf(jpegPack, 'spine'), A06);
    const jpegProbes = [
      ...(jpegSaid.length === 1 ? [] : [`A06 raised ${jpegSaid.length} failure(s) on the JPEG page`]),
      ...jpegSaid.flatMap((detail) => [
        ...(detail.includes('is a JPEG image') ? [] : [`the detail does not name JPEG: ${detail.slice(0, 160)}`]),
        ...(detail.includes('FF D8 FF') ? [] : ['the detail does not print the bytes it found']),
        ...(detail.includes(jpegPack.pagePath) ? [] : ['the detail does not carry the page\'s path']),
      ]),
    ];
    const jpegHeld = jpegProbes.length === 0;
    say(
      'PKR51_A_JPEG_SIGNATURE_IS_NAMED_AS_JPEG_WITH_THE_BYTES_IT_FOUND',
      jpegHeld,
      probeDetail(jpegHeld, jpegProbes, 'one A06 failure naming the page a JPEG image at its own path, its first bytes printed in hex'),
      'a reader that recognised WebP alone would be the card\'s one production case, special-cased; a second ' +
        'signature is what shows the sentence comes from the table and not from the example',
    );

    // PKR52 — a truncated PNG is still called what it is, wherever it was cut.
    const truncations: Array<[string, ReturnType<typeof packWithFirstPageReplaced>]> = [
      ['cut inside its IHDR chunk', inHeaderPack],
      ['cut halfway through the file', halfwayPack],
    ];
    const truncationProbes = truncations.flatMap(([label, pack]) => {
      const said = detailsOf(gateOf(pack, 'spine'), A06);
      let plateSaid = '';
      try {
        readPlate(pack.pagePath);
        plateSaid = 'decoded';
      } catch (err) {
        plateSaid = (err as Error).message;
      }
      return [
        ...(said.length === 1 ? [] : [`${label}: A06 raised ${said.length} failure(s), where the page is one`]),
        ...said.flatMap((detail) => (detail.includes('is a truncated PNG') && detail.includes(pack.pagePath) ? [] : [`${label}: A06 says ${detail.slice(0, 160)}`])),
        ...(plateSaid.includes('is a truncated PNG') ? [] : [`${label}: the pixel reader says ${plateSaid.slice(0, 160)}`]),
      ];
    });
    const truncationHeld = truncationProbes.length === 0;
    say(
      'PKR52_A_TRUNCATED_PNG_IS_CALLED_TRUNCATED_BY_THE_GATE_AND_THE_PIXEL_READER_WHEREVER_IT_WAS_CUT',
      truncationHeld,
      probeDetail(
        truncationHeld,
        truncationProbes,
        `${truncations.length} cuts of the real page — ${truncations.map(([label]) => label).join(', ')} — each one A06 ` +
          'failure and one pixel-reader refusal, all saying truncated and naming the path',
      ),
      'the header reader\'s old floor (26 bytes, "too short") never said truncated, and a cut past the IHDR passed it: ' +
        'on the branch point the halfway cut was A06 PASS and a default build wrote a skeleton whose page no reader ' +
        'could decode. Two cuts, because a floor and a walk disagree only on the second',
    );

    // PKR53 — one reader: every reader of the page states the same sentence.
    const sentence = (() => {
      try {
        readPlate(webpPack.pagePath);
        return null;
      } catch (err) {
        return (err as Error).message;
      }
    })();
    const compileSaid = (() => {
      try {
        compile({ ...optsForFixture(OVERLAY), outDir: join(pressRoot, 'library'), atlasInPath: webpPack.atlasPath });
        return 'compiled';
      } catch (err) {
        return (err as Error).message;
      }
    })();
    // Since issue #1064 A19 names the page by SKIPping, pointing at A06, rather
    // than by a second FAIL (#732's `not measured … belongs to A06`): one
    // unreadable file is one red line, A06's. What this case holds of A19 is
    // that it still says it did not read the page, and points at the rule
    // that names it — and that no failure line of A19 is about it at all.
    const webpHtml = gateOf(webpPack, 'rig-play');
    const alphaSaid = detailsOf(webpHtml, A19);
    const alphaSkip = webpHtml.skipped.find((s) => s.assertion === A19)?.reason ?? '';
    // The every-page form names no page (#1055's, which leaves the file-by-file naming to the owner).
    const namesThePage = alphaSkip.includes(`"${webpPack.page.name}"`) || alphaSkip.startsWith("no part's alpha was read");
    const oneReaderProbes = [
      ...(sentence === null ? ['the pixel reader decoded a WebP page'] : []),
      ...(sentence !== null && sentence.includes('is a WebP image') ? [] : [`the pixel reader says ${String(sentence).slice(0, 160)}`]),
      ...(sentence !== null && webpSaid.every((detail) => detail.endsWith(sentence)) ? [] : ['A06\'s detail does not end with the pixel reader\'s sentence']),
      ...(sentence !== null && compileSaid.includes(sentence) ? [] : [`the compiler says ${compileSaid.slice(0, 160)}`]),
      ...firstFew(alphaSaid.map((detail) => `A19 raised a failure on a page A06 already names: ${detail.slice(0, 160)}`), 'failure(s)'),
      ...(alphaSkip.includes(A06) && alphaSkip.includes('be read as PNG') && namesThePage
        ? []
        : [`A19 does not SKIP naming the page and pointing at A06: ${JSON.stringify(alphaSkip.slice(0, 200))}`]),
    ];
    const oneReaderHeld = oneReaderProbes.length === 0;
    say(
      'PKR53_EVERY_READER_OF_THE_PAGE_STATES_THE_ONE_READERS_SENTENCE_AND_A19_POINTS_AT_A06',
      oneReaderHeld,
      probeDetail(
        oneReaderHeld,
        oneReaderProbes,
        'the pixel reader, A06 and the compiler all state one sentence about the WebP page, and A19 under the ' +
          `renderer profile raises no failure about it and SKIPs pointing at A06: ${alphaSkip}`,
      ),
      'three readers used to say three things about one file — `not a PNG (bad signature)`, `unexpected end of ' +
        'file` and a stack trace — and none of them what it was. One derivation, the way `pageFootprint` is one, is ' +
        'what stops the next reader from growing a fourth',
    );

    // PKR54 — the positive control: every real page is left exactly alone.
    const corpusPages = [
      ...new Set(atlases.flatMap((path) => parseAtlasText(readFileSync(path, 'utf8')).pages.map((page) => resolve(dirname(path), page.name)))),
    ];
    const corpusRefused = corpusPages.flatMap((path) => {
      try {
        readPngInfo(path);
        return [];
      } catch (err) {
        return [(err as Error).message.slice(0, 160)];
      }
    });
    const newWords = ['cannot be read as PNG', 'is a truncated PNG', 'not a PNG'];
    const positiveProbes = [
      ...floorProbes([[corpusPages.length, 1, `${corpusPages.length} corpus page(s) found`]], 'a positive control over no page measures nothing'),
      ...firstFew(corpusRefused.map((said) => `a corpus page is refused: ${said}`), 'page(s)'),
      ...[
        ['the real pack', honestSpine],
        ['the real pack under the renderer profile', honestHtml],
      ].flatMap(([label, report]) => {
        const r = report as ReturnType<typeof validate>;
        return [
          ...(r.passed.includes(A06) ? [] : [`${String(label)}: A06 is not a PASS`]),
          ...firstFew(
            r.failures.filter((f) => newWords.some((word) => f.detail.includes(word))).map((f) => `${String(label)}: ${f.assertion} says ${f.detail.slice(0, 120)}`),
            'row(s)',
          ),
        ];
      }),
      ...(honestHtml.passed.includes(A19) ? [] : ['the real pack under the renderer profile: A19 is not a PASS']),
    ];
    const positiveHeld = positiveProbes.length === 0;
    say(
      'PKR54_EVERY_CORPUS_PAGE_READS_AS_PNG_AND_THE_REAL_PACK_PASSES_A06_AND_A19_UNTOUCHED',
      positiveHeld,
      probeDetail(
        positiveHeld,
        positiveProbes,
        `${corpusPages.length} page(s) named by the corpus atlases read as PNG through the one reader, and the pack the ` +
          'forgeries were made from passes A06 under both profiles and A19 under the renderer\'s, with no row in ' +
          'either report saying a page is not a PNG',
      ),
      'a refusal of a foreign file is worth having only if it leaves every real one alone; the corpus pages are ' +
        'editor exports this tree did not write, which is what makes them the negative control rather than the ' +
        'fixture that agreed with the reader it was made for',
    );
    for (const pack of [honestPack, webpPack, jpegPack, inHeaderPack, halfwayPack]) rmSync(pack.dir, { recursive: true, force: true });
    rmSync(pressRoot, { recursive: true, force: true });
  }

  // PKR55–PKR56: the region lift on a page that is not its declared size, at
  // the compiler (issue #750).
  //
  // `A06` judges the page (PKR45–PKR48). These are the readers under it that
  // take texels off the lift: a contour, whose outline IS those texels and so
  // cannot be withheld, and `build`'s `MESH` line, which prints a fit before
  // the gate runs.
  {
    const packs = halvedMeshPacks();
    if (typeof packs === 'string') {
      console.log(`  SKIP  the region-lift page-grid cases (PKR55, PKR56) did not run: ${packs}.`);
    } else {
      const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
      const compiled = (rig: string, atlasIn: string): CompileResult | string => {
        try {
          return compile({ rigPath: rig, motionPath: packs.motionPath, outDir: join(packs.dir, 'lift'), imagesDir: packs.parts, atlasInPath: atlasIn });
        } catch (err) {
          return err instanceof Error ? err.message : String(err);
        }
      };
      // `A06`'s own sentence for the half-resolution page, from the gate rather than from a copy of it.
      const full = compiled(packs.rigs.all, packs.declared);
      const gateSaid =
        typeof full === 'string'
          ? null
          : (validate({
              skeletonText: full.skeletonText,
              atlasText: readFileSync(packs.half, 'utf8'),
              atlasDir: dirname(packs.half),
              declaredDurations: full.declaredDurations,
              modelText: threadedModel(full, full.atlasText),
              rig: full.rig,
              profile: 'spine',
            }, ATLAS_EDIT_TWIN).failures.find((f) => f.assertion === A06)?.detail ?? null);

      // PKR55 — the contour is refused, with the gate's sentence, and the repair builds it.
      const traced = compiled(packs.rigs.traced, packs.half);
      // The repair is held on the spec a `scale: 0.5` page's texels can trace: since issue #779 the suite's
      // own spec is applied there in the drawing's pixels, which is under one texel, and CT12 and PKR60 hold
      // what that page does with it.
      const repaired = compiled(packs.rigs.coarseTraced, packs.honest);
      const liftProbes = [
        ...(typeof full === 'string' ? [`the declared-size pack does not compile: ${full}`] : []),
        ...(gateSaid === null ? [`${A06} raised no failure on the half-resolution page, so there is no sentence to compare`] : []),
        ...(typeof traced === 'string'
          ? [
              ...(traced.includes('a "contour" generator traces the part\'s own alpha, and "blob.png" is lifted off a packed page')
                ? []
                : [`the refusal is not the page-grid one: ${traced.slice(0, 160)}`]),
              ...(gateSaid !== null && traced.endsWith(gateSaid) ? [] : [`the refusal does not end with ${A06}'s sentence for the page`]),
            ]
          : ['a contour was traced off the half-resolution page and compiled']),
        ...(typeof repaired === 'string'
          ? [`the \`scale:\` restatement does not compile the same contour: ${repaired.slice(0, 160)}`]
          : repaired.meshes.some((m) => m.kind === 'contour')
            ? []
            : ['the `scale:` restatement compiled no contour mesh']),
      ];
      const liftHeld = liftProbes.length === 0;
      say(
        'PKR55_A_CONTOUR_ON_A_PAGE_THAT_IS_NOT_ITS_DECLARED_SIZE_IS_REFUSED_WITH_A06S_SENTENCE_AND_ITS_REPAIR_BUILDS',
        liftHeld,
        probeDetail(
          liftHeld,
          liftProbes,
          `the contour is refused as a compile error naming the part and ending with the ${String(gateSaid?.length ?? 0)}-` +
            `character sentence ${A06} prints for the page, and the same file under the \`scale:\` header that ` +
            'sentence names compiles it',
        ),
        'on the branch point the lift came back with no pixel above alpha 0 and the build said "there is no ' +
          'silhouette to trace" — a true sentence about the wrong texels, pointing at the art. A contour is its ' +
          'outline, so it cannot be withheld the way a fit is; and on `build` this refusal arrives before the gate ' +
          'would have said the same thing, which is why it carries the gate\'s sentence whole rather than a summary',
      );

      // PKR56 — `build` withholds the fit on its MESH line, says nothing of its own about the page, and A06 still refuses.
      const out = join(packs.dir, 'build');
      const built = runCli([
        'build', '--rig', packs.rigs.measured, '--motion', packs.motionPath, '--images', packs.parts,
        '--atlas-in', packs.half, '--out', out,
      ]);
      const meshLine = built.stdout.split('\n').find((line) => /^  MESH  fan +authored /.test(line)) ?? '';
      const buildProbes = [
        ...(built.status === 1 ? [] : [`build exited ${String(built.status)} on the half-resolution pack`]),
        // The page's NAME differs between the two by design — the gate reads the atlas this build emits, whose
        // pages are re-anchored relative to --out — so what is compared is everything the clause says after it.
        ...(built.stdout.split('\n').some((line) => line.startsWith(`  FAIL  ${A06}: page "`) && line.includes(packs.said[0].slice(packs.said[0].indexOf(' declares '))))
          ? []
          : [`${A06} does not refuse the page by the sizes and ratios the MESH line withholds by`]),
        ...(meshLine.includes(`fit not measured: ${packs.said[0]}`) && !meshLine.includes('covers ')
          ? []
          : [`the MESH line does not withhold the fit: ${JSON.stringify(meshLine.slice(0, 160))}`]),
        ...firstFew(
          built.stdout
            .split('\n')
            .filter((line) => line.includes("taken off this page's texels is withheld"))
            .map((line) => `build printed a page line of its own beside A06's: ${line.trim().slice(0, 120)}`),
          'line(s)',
        ),
        ...(existsSync(join(out, 'skeleton.json')) ? [`${join(out, 'skeleton.json')} was written`] : []),
      ];
      const buildHeld = buildProbes.length === 0;
      say(
        'PKR56_BUILD_WITHHOLDS_THE_FIT_ON_ITS_MESH_LINE_AND_LEAVES_THE_PAGE_TO_A06',
        buildHeld,
        probeDetail(
          buildHeld,
          buildProbes,
          `build exits ${String(built.status)}, ${A06} refuses the page, the MESH line withholds the fit by the same ` +
            'clause, no second statement of the page is printed, and nothing is written',
        ),
        '`build` prints its MESH lines before the gate, so the fit taken off the wrong texels reached the console ' +
          'there too, above the refusal that explained it. One statement of the page is the gate\'s; the MESH line ' +
          'only says which figure that statement costs',
      );
    }
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }

  // --- PKR57–PKR59: a sheet made at the art's size, on a `scale:` page (#762) ---
  //
  // A depth sheet or a soft mask is read "in the part's own pixel grid", and on
  // a page that declares a `scale:` that grid was the page's texels — so the
  // sheet made beside the art, at the size the loose `image` is, was refused
  // on the very restatement `A06` prints, and a texel-sized one was accepted.
  // The part's grid is now the drawing's on every route: the sheet is compared
  // to `CompiledImage.width/height` and read at each vertex's texel position
  // over the stated scale. Every size below is read off a file or the atlas.
  {
    const packs = halvedMeshPacks();
    if (typeof packs === 'string') {
      console.log(`  SKIP  the sheet-grid cases (PKR57, PKR58, PKR59) did not run: ${packs}.`);
    } else {
      const compileOn = (rig: string, atlasIn: string): CompileResult | string => {
        try {
          return compile({ rigPath: rig, motionPath: packs.motionPath, outDir: join(packs.dir, 'sheet'), imagesDir: packs.parts, atlasInPath: atlasIn });
        } catch (err) {
          return err instanceof Error ? err.message : String(err);
        }
      };
      const pages = [
        ['the declared-size page', packs.declared],
        [`\`scale: ${packs.ratio}\``, packs.honest],
        [`\`scale: ${1 / packs.ratio}\``, packs.twice],
      ] as const;
      const latticeOf = (result: CompileResult | string): CompileResult['meshes'][number] | string =>
        typeof result === 'string' ? result : (result.meshes.find((m) => m.slot === 'lattice') ?? 'no lattice mesh was compiled');

      // PKR57 — the depth sheet at the art's size is read on every page, and reads the same surface.
      const depthOf = (mesh: CompileResult['meshes'][number] | string): string =>
        typeof mesh === 'string'
          ? `REFUSED: ${mesh.slice(0, 200)}`
          : mesh.depth === undefined
            ? 'no depth block'
            : JSON.stringify({ digest: mesh.depth.digest, range: mesh.depth.range, ceiling: mesh.depth.ceiling });
      const depths = pages.map(([label, atlas]) => [label, depthOf(latticeOf(compileOn(packs.rigs.measured, atlas)))] as const);
      const depthProbes = [
        ...depths.filter(([, read]) => read.startsWith('REFUSED') || read === 'no depth block').map(([label, read]) => `${label}: ${read}`),
        ...depths
          .slice(1)
          .filter(([, read]) => read !== depths[0][1])
          .map(([label, read]) => `${label} reads the sheet as ${read.slice(0, 240)} where the declared-size page reads ${depths[0][1].slice(0, 240)}`),
      ];
      const depthHeld = depthProbes.length === 0;
      say(
        'PKR57_A_DEPTH_SHEET_AT_THE_ARTS_SIZE_READS_THE_SAME_SURFACE_ON_A_SCALE_PAGE',
        depthHeld,
        probeDetail(
          depthHeld,
          depthProbes,
          `the grid's depth block — digest, sampled range and turn ceiling — is ${depths[0][1].slice(0, 160)}… on all ` +
            `${depths.length} pages, the sheet made at the art's size`,
        ),
        'one rig spec resolves against loose parts and a pack of the same parts with no edit, and a sheet is part ' +
          'of the spec. The lattice sits at the same fractions of the window on every page, so read at the drawing\'s ' +
          'position it samples the same pixels of the sheet — which is what makes the whole block comparable, and ' +
          'what a sheet read at the texel position (the left half of it on `scale: 0.5`) fails',
      );

      // PKR58 — a sheet at the page's texel size is refused on that page, by the ratio and every size in play.
      const declaredImage = (() => {
        const result = compileOn(packs.rigs.measured, packs.declared);
        return typeof result === 'string' ? null : (result.images.find((img) => img.region === 'lattice') ?? null);
      })();
      const texelRegion = parseAtlasText(readFileSync(packs.honest, 'utf8')).regions.find((r) => r.name === 'lattice') ?? null;
      const texelSheet = readPngInfo(join(packs.parts, 'lattice_texels.png'));
      const texelRefusal = compileOn(packs.rigs.texelSheet, packs.honest);
      const sheetProbes =
        declaredImage === null || texelRegion === null
          ? ['the lattice was not found on the declared-size page or in the `scale:` atlas']
          : (() => {
              const drawing = `${declaredImage.width}x${declaredImage.height}`;
              const texels = `${texelRegion.originalWidth}x${texelRegion.originalHeight}`;
              const wants = [
                `the depth map "lattice_texels.png" is ${texelSheet.width}x${texelSheet.height} and the part is a ${drawing} drawing`,
                `${texels} texels on a page that declares scale: ${packs.ratio}`,
                `a texel ${1 / packs.ratio}px of the drawing`,
                `so the sheet is ${drawing}, the size of the loose art`,
              ];
              return typeof texelRefusal !== 'string'
                ? [`a ${texelSheet.width}x${texelSheet.height} sheet was accepted for a ${drawing} drawing on the \`scale: ${packs.ratio}\` page`]
                : wants.filter((want) => !texelRefusal.includes(want)).map((want) => `the refusal does not say ${JSON.stringify(want)}: ${texelRefusal.slice(0, 260)}`);
            })();
      const sheetHeld = sheetProbes.length === 0;
      say(
        'PKR58_A_SHEET_AT_THE_PAGES_TEXEL_SIZE_IS_REFUSED_NAMING_THE_SCALE_AND_THE_DRAWING_IT_WOULD_FIT',
        sheetHeld,
        probeDetail(
          sheetHeld,
          sheetProbes,
          `refused: ${typeof texelRefusal === 'string' ? texelRefusal.slice(texelRefusal.indexOf('the depth map')) : ''}`,
        ),
        'a sheet the size of the page\'s texels matches only the one pack it was cut from, and was the only size the ' +
          '`scale:` page accepted — so an author who resampled to satisfy the old refusal got a spec that the loose ' +
          'parts then refuse. The message names the ratio and all three sizes, because the texel count is in the ' +
          'atlas and the drawing\'s is in neither file',
      );

      // PKR59 — the soft mask is the same reader, and carries the same vertices on every page.
      const softOf = (mesh: CompileResult['meshes'][number] | string): string =>
        typeof mesh === 'string'
          ? `REFUSED: ${mesh.slice(0, 200)}`
          : mesh.soft === undefined
            ? 'no soft block'
            : `${mesh.soft.digest} ${mesh.soft.carried} carried / ${mesh.soft.ramped} in the falloff`;
      const softs = pages.map(([label, atlas]) => [label, softOf(latticeOf(compileOn(packs.rigs.softened, atlas)))] as const);
      const softProbes = [
        ...softs.filter(([, read]) => read.startsWith('REFUSED') || read === 'no soft block').map(([label, read]) => `${label}: ${read}`),
        ...softs
          .slice(1)
          .filter(([, read]) => read !== softs[0][1])
          .map(([label, read]) => `${label} reads the mask as ${read} where the declared-size page reads ${softs[0][1]}`),
        ...(softs[0][1].includes(' 0 carried / 0 ') ? ['the mask carries nothing on the declared-size page, so the comparison is between two empty readings'] : []),
      ];
      const softHeld = softProbes.length === 0;
      say(
        'PKR59_A_SOFT_MASK_AT_THE_ARTS_SIZE_CARRIES_THE_SAME_VERTICES_ON_A_SCALE_PAGE',
        softHeld,
        probeDetail(softHeld, softProbes, `the mask reads ${softs[0][1]} on all ${softs.length} pages`),
        'the soft mask and the depth sheet share one reader and one size rule, so a repair made to one and not the ' +
          'other would leave the same spec half-resolving — and a mask read at the texel position carries the wrong ' +
          'vertices with every gate green',
      );
    }
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }

  // --- PKR60–PKR61: a contour's distances and budget on a `scale:` page (#779) ---
  //
  // CT11–CT13 hold the trace. These hold what the page says when the trace is
  // refused, and which outline `maxVertices` is judged on: the refusal states
  // the spec's figure in the drawing's pixels with the texels it was applied as
  // and the scale that converted it, and a budget the declared page's outline
  // fits exactly is the budget a finer page's outline fits too.
  {
    const packs = halvedMeshPacks();
    if (typeof packs === 'string') {
      console.log(`  SKIP  the contour-budget cases (PKR60, PKR61) did not run: ${packs}.`);
    } else {
      const traceOf = (result: CompileResult | string): string =>
        typeof result === 'string' ? `REFUSED: ${result.slice(0, 240)}` : `${String(result.meshes[0]?.vertices)} vertices`;
      const declared = compileHalvedMesh(packs, packs.rigs.traced, packs.parts, packs.declared);
      const count = typeof declared === 'string' ? null : (declared.meshes[0]?.vertices ?? null);
      const fineScale = 1 / packs.ratio;
      const clause = (value: number, scale: number): string =>
        `(the drawing's pixels — applied as ${value * scale} texel(s) of this page, whose scale: ${scale} makes a texel ` +
        `${(1 / scale).toFixed(2)}px of the drawing)`;
      const exact = count === null ? null : tracedRigWith(packs, 'exact-budget.rig.json', { maxVertices: count });
      const short = count === null ? null : tracedRigWith(packs, 'short-budget.rig.json', { maxVertices: count - 1 });

      // PKR60 — the two refusals on the two `scale:` pages, in the drawing's pixels and naming the scale.
      const crossed = compileHalvedMesh(packs, packs.rigs.traced, packs.parts, packs.honest);
      const tooMany = short === null ? 'no count to tighten' : compileHalvedMesh(packs, short, packs.parts, packs.twice);
      const wantCrossed = `after a margin of ${CONTOUR_MARGIN}px ${clause(CONTOUR_MARGIN, packs.ratio)} was pushed out of a silhouette`;
      const wantMany =
        `the silhouette simplified to ${String(count)} vertices at tolerance ${CONTOUR_TOLERANCE} ` +
        `${clause(CONTOUR_TOLERANCE, fineScale)}, past the ${String((count ?? 0) - 1)} this mesh allows`;
      const sayProbes = [
        ...(count === null ? [`the declared-size page does not build the contour: ${traceOf(declared)}`] : []),
        ...(typeof crossed === 'string' && crossed.includes(wantCrossed)
          ? []
          : [`the \`scale: ${packs.ratio}\` page does not refuse the spec by the margin it states: ${JSON.stringify(traceOf(crossed))}`]),
        ...(typeof tooMany === 'string' && tooMany.includes(wantMany)
          ? []
          : [`the \`scale: ${fineScale}\` page does not refuse the tight budget by the tolerance it states: ${JSON.stringify(traceOf(tooMany))}`]),
      ];
      const sayHeld = sayProbes.length === 0;
      say(
        'PKR60_A_CONTOURS_REFUSAL_ON_A_SCALE_PAGE_STATES_ITS_DISTANCE_IN_THE_DRAWINGS_PIXELS_AND_THE_TEXELS_IT_WAS_APPLIED_AS',
        sayHeld,
        probeDetail(
          sayHeld,
          sayProbes,
          `\`scale: ${packs.ratio}\` refuses the spec "… ` +
            `${typeof crossed === 'string' ? (/edge \d+ meets edge \d+/.exec(crossed)?.[0] ?? '?') : '?'} ${wantCrossed} …"; ` +
            `\`scale: ${fineScale}\` refuses a budget of ` +
            `${String((count ?? 0) - 1)} with "${wantMany}"`,
        ),
        'the figure in a contour refusal is the spec\'s own, which is the drawing\'s pixels; on a page whose texel is ' +
          'another size, the number the trace actually ran at is the one an author needs beside it to see why a ' +
          'spec the loose parts accept is refused here',
      );

      // PKR61 — maxVertices is judged on the outline the spec asks for, on the declared page and the finer one.
      const budgets = [
        ['the declared-size page', packs.declared],
        [`\`scale: ${fineScale}\``, packs.twice],
      ] as const;
      const budgetProbes = [
        ...(count === null ? [`the declared-size page does not build the contour: ${traceOf(declared)}`] : []),
        ...budgets.flatMap(([label, atlas]) => {
          const fits = exact === null ? 'no count' : compileHalvedMesh(packs, exact, packs.parts, atlas);
          const over = short === null ? 'no count' : compileHalvedMesh(packs, short, packs.parts, atlas);
          return [
            ...(typeof fits !== 'string' && fits.meshes[0]?.vertices === count
              ? []
              : [`${label} with maxVertices ${String(count)}: ${traceOf(fits)}`]),
            ...(typeof over === 'string' && over.includes(`simplified to ${String(count)} vertices`) && over.includes(`past the ${String((count ?? 0) - 1)} `)
              ? []
              : [`${label} with maxVertices ${String((count ?? 0) - 1)}: ${traceOf(over)}`]),
          ];
        }),
      ];
      const budgetHeld = budgetProbes.length === 0;
      say(
        'PKR61_MAXVERTICES_IS_JUDGED_ON_THE_OUTLINE_THE_SPEC_ASKS_FOR_ON_EVERY_PAGE',
        budgetHeld,
        probeDetail(
          budgetHeld,
          budgetProbes,
          `a budget of ${String(count)} builds ${String(count)} vertices on both pages and a budget of ` +
            `${String((count ?? 0) - 1)} is refused at ${String(count)} on both`,
        ),
        'a budget is the author\'s statement about the outline they asked for; judged on the one a finer page ' +
          'happened to trace, the same spec over the same drawing was refused on a `scale: 2` restatement for 66 ' +
          'vertices the declared page never needed',
      );
    }
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }

  // --- PKR62: every frame of a series keeps its own `offsets` (issue #795) ---
  //
  // RF80 holds that a stated size is the attachment's one size; this holds the
  // other side of the same build — that the reader did not make the frames
  // agree to get there. Each region is trimmed, so bounds and original size
  // differ and the figure read has to be the one `offsets` states.
  {
    const trim = 2;
    const sizes = SERIES_PACK_SIZES;
    const probe = writeSeriesProbe({ sequence: { count: sizes.length, start: 1, digits: 4 }, width: sizes[0], height: sizes[0] }, null, sizes.length);
    const result = buildSeriesProbe(probe, writeSeriesPack(probe.dirs.dir, sizes, trim));
    const frameProbes = [
      ...(result.message === null ? [] : [`refused: ${result.message}`]),
      ...(result.built === null
        ? []
        : sizes.flatMap((size, i) => {
            const img = result.built?.images.find((image) => image.region === seriesFrame(i));
            const read = img === undefined ? 'absent' : `${img.width}x${img.height}, bounds ${String(img.atlas?.width)}, offset ${String(img.atlas?.offsetX)}`;
            return img !== undefined && img.width === size && img.height === size && img.atlas?.originalWidth === size &&
              img.atlas.width === size - 2 * trim && img.atlas.offsetX === trim
              ? []
              : [`frame ${i} (${seriesFrame(i)}) reads ${read}; the pack states ${size}x${size} trimmed ${trim} from every edge`];
          })),
    ];
    say(
      'PKR62_EVERY_FRAME_OF_A_PACKED_SERIES_KEEPS_ITS_OWN_ORIGINAL_SIZE',
      frameProbes.length === 0,
      probeDetail(
        frameProbes.length === 0,
        frameProbes,
        `${sizes.length} trimmed frames read as ${sizes.map((size) => `${size}x${size}`).join(', ')} from their offsets, under one ` +
          `stated ${sizes[0]}x${sizes[0]} attachment`,
      ),
      'the frames of one series are free to differ, and a reader or compiler that coerced them to the attachment\'s ' +
        'size would draw each at a scale the pack does not state — the build going green is only half the claim',
    );
  }

  // --- PKR63–PKR65: `--atlas-in` re-emits a pack in rigc's blank-line shape (issue #803) ---
  //
  // A 3.8-era packer opens every atlas with a blank line. The runtime reads any
  // run of blank lines before the first page as nothing, so such a pack loads —
  // and `--atlas-in` re-emitted the blank, which `A07` then refused as
  // `line 1: consecutive blank lines` on the text rigc itself was about to write.
  // The pack here is the overlay fixture's own, prefixed with the blank lines
  // and written BESIDE the untouched copy, so both builds resolve the same pages
  // from the same directory and whatever differs between their emissions is the
  // prefix's doing. The runtime's reading of the two texts is compared first:
  // were it to differ, normalising would be changing a file's meaning.
  {
    const pack = packWithFirstPageReplaced((png) => png);
    const outDir = join(pack.dir, 'reemitted');
    const importFrom = (atlasPath: string): CompileResult =>
      compile({ ...optsForFixture(OVERLAY), outDir, atlasInPath: atlasPath });
    const runtimeReading = (text: string): string => {
      const atlas = new TextureAtlas(text);
      return JSON.stringify([
        atlas.pages.map((page) => [page.name, page.width, page.height, page.pma]),
        atlas.regions.map((r) => [r.page.name, r.name, r.x, r.y, r.width, r.height, r.offsetX, r.offsetY, r.originalWidth, r.originalHeight, r.degrees, r.index]),
      ]);
    };
    const plain = importFrom(pack.atlasPath);
    const leadingCases: Array<[string, number]> = [
      ['PKR63_A_PACK_THAT_BEGINS_WITH_A_BLANK_LINE_BUILDS_UNDER_ATLAS_IN_AND_ITS_EMISSION_BEGINS_WITH_THE_PAGE', 1],
      ['PKR64_A_PACK_THAT_BEGINS_WITH_TWO_BLANK_LINES_BUILDS_THE_SAME', 2],
    ];
    for (const [code, blanks] of leadingCases) {
      const prefixed = `${'\n'.repeat(blanks)}${pack.atlasText}`;
      const prefixedPath = join(pack.dir, `leading_${blanks}.atlas`);
      writeFileSync(prefixedPath, prefixed);
      const probes: string[] = [];
      if (runtimeReading(prefixed) !== runtimeReading(pack.atlasText)) {
        probes.push(`spine-core reads the pack with ${blanks} leading blank line(s) differently from the pack without, so the blank is content here`);
      }
      let built: CompileResult | null = null;
      try {
        built = importFrom(prefixedPath);
      } catch (err) {
        probes.push(`the compile refused it: ${(err as Error).message.split('\n')[0]}`);
      }
      if (built !== null) {
        const gate = validate({
          skeletonText: built.skeletonText,
          atlasText: built.atlasText,
          atlasDir: outDir,
          declaredDurations: built.declaredDurations,
          rig: built.rig,
          modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
          reEmit: gateTextsOf(importFrom(prefixedPath)),
          profile: 'spine',
        });
        probes.push(...gate.failures.map((f) => `the gate refused the emission: ${f.assertion}: ${f.detail}`));
        const firstLine = built.atlasText.split('\n')[0];
        const firstPage = parseAtlasText(built.atlasText).pages[0]?.name;
        if (firstPage === undefined || firstLine !== firstPage) {
          probes.push(`the emitted atlas begins with ${JSON.stringify(built.atlasText.slice(0, 24))}, where its first page is ${JSON.stringify(firstPage)}`);
        }
        if (built.atlasText !== plain.atlasText) {
          probes.push('the emitted atlas differs from the one the same pack without the blank line(s) emits');
        }
      }
      const held = probes.length === 0;
      say(
        code,
        held,
        probeDetail(
          held,
          probes,
          `${blanks} leading blank line(s): spine-core reads the same pages and regions with and without them, the build ` +
            `is green, and the emission begins ${JSON.stringify(built?.atlasText.split('\n')[0] ?? '')} — byte for byte ` +
            'the emission of the same pack without them',
        ),
        'the blank lines are the packer\'s, not the pack\'s: the runtime reads a run of them before the first page as ' +
          'nothing, and rigc re-emitting them only to refuse its own emission at A07 made a pack every 4.x runtime loads ' +
          'unbuildable (the 3.8-era production pack behind #803)',
      );
    }

    // PKR65 — the positive control: on a pack already in the shape, nothing moves.
    const shapeProbes: string[] = [];
    const canonical: string[] = [];
    for (const [label, text] of [...atlases.map((path) => [basename(path), readFileSync(path, 'utf8')] as const), ['the overlay pack', pack.atlasText] as const]) {
      const reanchored = rewritePageNames(parseAtlasText(text), (name) => `moved/${name}`);
      if (canonicalAtlasShape(reanchored) === reanchored) canonical.push(label);
      else shapeProbes.push(`${label}: the normalised re-emission differs from the page-name rewrite it was made from`);
    }
    // The other half of the shape: a run of blank lines between two page blocks
    // is one blank to the runtime, and comes back as the one blank rigc writes.
    // Read on the overlay fixture's default atlas, which has a page per part.
    const perPart = compile(optsForFixture(OVERLAY)).atlasText;
    const runBetween = perPart.replace('\n\n', '\n\n\n');
    if (runBetween === perPart) shapeProbes.push('the per-part atlas has one page block, so no run between two could be placed');
    else if (runtimeReading(runBetween) !== runtimeReading(perPart)) shapeProbes.push('spine-core reads a doubled blank between two page blocks differently from one');
    else if (canonicalAtlasShape(runBetween) !== perPart) shapeProbes.push('a doubled blank between two page blocks is not re-emitted as the one blank rigc writes');
    const plainPasses = plain.atlasText === rewritePageNames(parseAtlasText(pack.atlasText), (name) => relative(outDir, resolve(pack.dir, name)).split('\\').join('/'));
    if (!plainPasses) shapeProbes.push('the overlay pack built under --atlas-in emits something other than its page-name rewrite');
    shapeProbes.push(...floorProbes([[atlases.length, 1, `${atlases.length} corpus atlas file(s)`]], 'a positive control over no editor export shows nothing'));
    const shapeHeld = shapeProbes.length === 0;
    say(
      'PKR65_A_PACK_ALREADY_IN_THE_SHAPE_IS_RE_EMITTED_BYTE_FOR_BYTE',
      shapeHeld,
      probeDetail(
        shapeHeld,
        shapeProbes,
        `${canonical.length} atlas text(s) — ${atlases.length} editor export(s) and the overlay pack — re-emitted byte for ` +
          'byte as the page-name rewrite alone, the overlay pack\'s --atlas-in build emits exactly that rewrite, and a ' +
          'doubled blank between two of the per-part atlas\'s page blocks — the same to spine-core — comes back as one',
      ),
      'the normalisation is licensed only by moving nothing but blank lines: on every export the editor wrote, and on ' +
        'rigc\'s own pack, the emission has to be the one it was before #803',
    );
    rmSync(pack.dir, { recursive: true, force: true });
  }

  // #1901: the padding makes even a negative width fit a positive cell.
  {
    const image = { region: 'probe', absPath: 'probe.png', width: 1, height: 1, plate: new Plate(1, 1) };
    const refuses = (act: () => void, code: string, detail: string): boolean => {
      try {
        act();
        return false;
      } catch (error) {
        return error instanceof CompileError && error.code === code && error.message.includes('region "probe"') && error.message.includes(detail);
      }
    };
    const missed: string[] = [];
    for (const edge of ['width', 'height'] as const) {
      for (const value of [0, -1, 0.5, NaN, Infinity]) {
        const input = { ...image, [edge]: value };
        const size = `${input.width}x${input.height}`;
        if (!refuses(() => packAtlas([input]), 'CE_ATLAS_REGION_DIMENSIONS', size)) missed.push(size);
      }
    }
    say('PKR66_PACKING_CHECKS_EACH_IMAGE_EDGE_BEFORE_PADDING', missed.length === 0,
      `sizes without a named dimension refusal: ${missed.join(', ') || 'none'}`,
      'a gutter can make an invalid drawing fit the page');
    const other = { ...image, plate: new Plate(1, 1) };
    other.plate.data.fill(255);
    const distinct = packAtlas([image, { ...other, region: 'other' }]);
    const regions = parseAtlasText(distinct.atlasText).regions;
    const pixels = regions.map((r) => extractRegion(distinct.pages[0].plate, r).data[0]);
    const duplicate = refuses(() => packAtlas([image, other]), 'CE_ATLAS_REGION_DUPLICATE', 'unique name');
    say('PKR67_PACKING_REQUIRES_ONE_SOURCE_PER_REGION', duplicate && pixels.join() === '255,0',
      `duplicate refused: ${duplicate}, distinct sources in name order: ${pixels.join()}`,
      'a last-write-wins lookup paints both placements from one source');
    const malformed = parseAtlasText('page.png\nsize: 1,1\nprobe\nbounds: bad,0,1,1').regions[0];
    const rejected = refuses(() => extractRegion(other.plate, malformed), 'CE_ATLAS_REGION_GEOMETRY', 'x=NaN');
    say('PKR68_EXTRACTION_REFUSES_A_NONNUMERIC_REGION_COORDINATE', Number.isNaN(malformed.x) && rejected,
      `parsed x=${malformed.x}, extraction refused: ${rejected}`,
      'the runtime reader preserves NaN but sampling it would silently supply transparent pixels');
  }

  return bad;
}

export { runAtlasReaderSuite };
