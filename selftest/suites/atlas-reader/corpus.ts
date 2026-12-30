import { TextureAtlas, MeshAttachment } from '@esotericsoftware/spine-core';
import { existsSync, readFileSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { runtimePageRect } from '../../support/atlas-fixture-probes.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail, firstFew } from '../../support/report.ts';
import { parseAtlasText, extractRegion, rewritePageNames, pageFootprint } from '../../../src/atlas.ts';
import { readPngInfo } from '../../../src/png.ts';
import { atlasScales } from '../../../src/render.ts';
import { Plate, readPlate } from '../../../tools/plate.ts';

export function runCorpus(atlases: string[], say: (name: string, ok: boolean, detail: string, why: string) => void): void {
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
}
