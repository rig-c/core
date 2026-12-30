import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { MODEL_DOCUMENT_FILE, modelDocument, type CompiledModel, type ModelRegionAttachment } from '../../../src/model.ts';
import { parseAtlasText } from '../../../src/atlas.ts';
import { readModel, type CompiledDocument } from '../../../src/core/index.ts';
import { coreRefusal, modelDocumentRefusal } from '../../support/model-probes.ts';
import { ROOT } from '../../support/root.ts';
import { ATLAS_RECT_KEYS, rectOfRegion, rectOfRecord, documentRegions } from './rectangles.ts';
import { writeRectProbe, buildRectProbe, type AtlasContext } from './probe.ts';

export function checkSources({ greenOf, loose, trimmed, probe, work, say }: AtlasContext): void {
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
}
