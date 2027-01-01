import { join } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { withoutPages, withoutStated } from '../../support/emit-hash-helpers.ts';
import { modelDocument } from '../../../src/model.ts';
import { validateModel, type ModelReport } from '../../../src/assertions/model/index.ts';
import { readModel } from '../../../src/core/index.ts';
import { coreRefusal } from '../../support/model-probes.ts';
import { type AtlasContext } from './probe.ts';
import { checkInventoryBoundaries } from './inventory.ts';

export function checkReader({ greenOf, trimmed, probe, say, work }: AtlasContext): void {
  checkInventoryBoundaries(work, say);
  // --- MG14: the model side reads pma and the stage off a /3 document, and refuses a caller's second source (issue #1026) --
  {
    const probes: string[] = [];
    const flagFaults: string[] = [];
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
      const expected = 'threw: the caller omitted pma[0] for page 0 of rigc-compiled/2; give one boolean per page';
      const sparse = new Array<boolean>(1);
      const inherited = new Array<boolean>(1);
      Object.setPrototypeOf(inherited, [false]);
      for (const pma of [sparse, inherited]) {
        const actual = lineOf(run(v2, { stage: null, pma }), a06);
        if (actual !== expected) flagFaults.push(`expected ${expected}, got ${actual}`);
      }
      // The packed probe has a rotated region. A06 must still report it,
      // just as it does for the flag stated in the /3 document.
      const dense = lineOf(run(v2, { stage: null, pma: [false] }), a06);
      if (dense !== lineOf(clean, a06) || !dense.includes('is rotated')) flagFaults.push(`explicit false read as ${dense}`);
      detail =
        `the trimmed probe's /3 document, nothing given: A06 ${lineOf(clean, a06).slice(0, 40)}; its first page stating pma: true, nothing given: "${lineOf(flipped, a06).slice(0, 90)}"; ` +
        `its stage taken away: A19 "${lineOf(stageless, a19).slice(0, 90)}"; given pma and the stage beside it: "${said.slice(0, 120)}"; the same document as /2, given pma: true: "${lineOf(v2Read, a06).slice(0, 60)}"`;
    } else flagFaults.push('trimmed pack unavailable');
    say(
      'MG18_LEGACY_PAGE_FLAGS_REQUIRE_OWN_BOOLEAN_VALUES',
      flagFaults.length === 0,
      probeDetail(flagFaults.length === 0, flagFaults, 'explicit false preserves the /3 rotation verdict and A06 names the missing index for sparse and inherited flags'),
      'a /2 document has no page flags of its own, so an omitted value cannot establish straight alpha',
    );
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
}
