import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { withoutStated } from '../../support/emit-hash-helpers.ts';
import { MOVED_CODES, linesOfCode, declarationReaders, threadedModel } from '../../support/supplier-journal.ts';
import { validate as validateOverSpine } from '../../../src/validate.ts';
import { MOVED_ASSERTIONS, validateModel, type ModelReport } from '../../../src/assertions/model/index.ts';
import { A00_MODEL_READ, A00_MODEL_REGIONS_ON_PAGES } from '../../../src/assertions/model/parse.ts';
import { modelGivenOf } from '../../../tools/verdict_gate.ts';
import { declaredBesideRefusal } from '../../../src/assertions/model/declared.ts';
import type { Say } from './verdict-lines.ts';
import type { SupplierFixture } from './fixture-builds.ts';

// VF06: the model side's parse — the reader's refusal and the region rule
export function checkModelParse(say: Say, overlay: SupplierFixture, codes: readonly string[]): void {
  const probes: string[] = [];
  const modelText = threadedModel(overlay.result, overlay.result.atlasText) ?? '';
  const base = JSON.parse(modelText) as Record<string, unknown>;
  type DocSkin = { name: string; attachments: Record<string, Record<string, Record<string, unknown>>> };
  const firstRegion = (doc: Record<string, unknown>): { record: Record<string, unknown>; placeholder: string } => {
    for (const skin of doc.skins as DocSkin[]) {
      for (const table of Object.values(skin.attachments)) {
        for (const [placeholder, record] of Object.entries(table)) if (record.kind === 'region' && record.atlas !== undefined) return { record, placeholder };
      }
    }
    throw new Error('the overlay probe holds no region record with an atlas rectangle');
  };
  const run = (edit: (doc: Record<string, unknown>) => void): ModelReport => {
    const doc = JSON.parse(modelText) as Record<string, unknown>;
    edit(doc);
    const text = `${JSON.stringify(doc, null, 2)}\n`;
    return validateModel({ modelText: text, atlasDir: overlay.opts.outDir, profile: 'rig-play', given: modelGivenOf(text, overlay.result.skeletonText, overlay.result.atlasText) });
  };
  const { placeholder } = firstRegion(base);
  const clean = validateModel({ modelText, atlasDir: overlay.opts.outDir, profile: 'rig-play', given: modelGivenOf(modelText, overlay.result.skeletonText, overlay.result.atlasText) });
  if (!clean.passed.includes(A00_MODEL_READ) || !clean.passed.includes(A00_MODEL_REGIONS_ON_PAGES)) probes.push(`the probe's own document did not pass both rules: [${clean.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`);
  const unreadable = run((doc) => void delete firstRegion(doc).record.width);
  const readFail = unreadable.failures.find((f) => f.assertion === A00_MODEL_READ);
  if (readFail === undefined || !readFail.detail.includes(`"${placeholder}"`) || !readFail.detail.includes('width is absent')) probes.push(`a region with no width: ${readFail?.detail ?? 'the reader read it'}`);
  const skippedForNoDoc = codes.filter((code) => !unreadable.skipped.some((s) => s.assertion === code));
  if (skippedForNoDoc.length > 0) probes.push(`with the document refused, [${skippedForNoDoc.join(', ')}] did not skip`);
  const missing = run((doc) => void (firstRegion(doc).record.path = 'vf_no_such_region'));
  const missingFail = missing.failures.find((f) => f.assertion === A00_MODEL_REGIONS_ON_PAGES);
  if (missingFail === undefined || !missingFail.detail.includes('"vf_no_such_region"') || !missingFail.detail.includes(`placeholder "${placeholder}"`)) probes.push(`a path naming no region: ${missingFail?.detail ?? 'the region rule passed it'}`);
  const nulled = run((doc) => void (firstRegion(doc).record.atlas = null));
  const nullFail = nulled.failures.find((f) => f.assertion === A00_MODEL_REGIONS_ON_PAGES);
  if (nullFail === undefined || !nullFail.detail.includes('atlas is null')) probes.push(`a region record whose atlas is null: ${nullFail?.detail ?? 'the region rule passed it'}`);
  const pageless = run((doc) => {
    doc.spec = 'rigc-compiled/1';
    delete doc.pages;
    // Issue #1026: a /1 document has no stage or editor order either.
    delete doc.stage;
    delete doc.editorOrder;
  });
  if (!pageless.failures.some((f) => f.assertion === A00_MODEL_REGIONS_ON_PAGES && f.detail.includes('states no pages'))) probes.push('a rigc-compiled/1 document, which states no pages, was not refused by the region rule');
  // Issue #1054: a page holding no region — which the atlas text cannot state (A07) and which nothing on the model side named — is the reader's to refuse, by the page's name.
  const emptyPage = run((doc) => void (doc.pages as Array<Record<string, unknown>>).push({ ...(doc.pages as Array<Record<string, unknown>>)[0], name: 'vf_empty_page.png', regions: [] }));
  const emptyFail = emptyPage.failures.find((f) => f.assertion === A00_MODEL_READ);
  if (emptyFail === undefined || !emptyFail.detail.includes('"vf_empty_page.png": regions is an empty list')) probes.push(`a page holding no region: ${emptyFail?.detail.slice(0, 200) ?? 'the reader read it'}`);
  const beforeTheParse = MOVED_ASSERTIONS.filter((m) => m.beforeTheParse === true).map((m) => m.code);
  const notSkipped = codes.filter((code) => !beforeTheParse.includes(code) && !missing.skipped.some((s) => s.assertion === code));
  if (notSkipped.length > 0) probes.push(`with the region rule refusing, [${notSkipped.join(', ')}] did not skip`);
  // A rule that runs before the parse (A08, cut 4c-1) runs behind the reader alone, and names the very miss the region rule refuses.
  const a08Named = missing.failures.find((f) => f.assertion === 'A08_REGION_NAMES_MATCH_ATTACHMENTS' && f.detail.includes('"vf_no_such_region"'));
  if (beforeTheParse.length === 0 || a08Named === undefined) probes.push(`with the region rule refusing, A08 did not run and name "vf_no_such_region": [${missing.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 120)}`).join('; ')}]`);
  const skippedBeforeParse = beforeTheParse.filter((code) => !unreadable.skipped.some((s) => s.assertion === code));
  if (skippedBeforeParse.length > 0) probes.push(`with the reader refusing, [${skippedBeforeParse.join(', ')}] — which run behind the reader — did not skip`);
  const held = probes.length === 0;
  say(
    'VF06_THE_MODEL_SIDES_PARSE_IS_THE_READER_AND_THE_REGION_RULE_EACH_NAMED',
    held,
    probeDetail(
      held,
      probes,
      `the overlay probe's document passes both; with a region's width deleted ${A00_MODEL_READ} reads "${readFail?.detail.slice(0, 120)}…"; ` +
        `${A00_MODEL_REGIONS_ON_PAGES} names a path to no region ("${missingFail?.detail.slice(0, 120)}"), a null atlas rectangle and a document with no pages; a page holding no region is ${A00_MODEL_READ}'s ("${emptyFail?.detail.slice(emptyFail.detail.indexOf('pages['), emptyFail.detail.indexOf('pages[') + 90) ?? ''}…"); ` +
        `every moved assertion skips behind either refusal but [${MOVED_ASSERTIONS.filter((m) => m.beforeTheParse === true).map((m) => m.code).join(', ')}], which run before the parse as on the runtime's side: behind the reader alone, naming the miss the region rule refuses`,
    ),
    'the census: 14 of the 23 cases that fail A00 are documents the reader accepts and spine-core refuses at load. The region rule is ' +
      'what makes the model side refuse them where the parse does, rather than when the core poses',
  );
}

// VF15: the rig info and the declared durations are the document's — one source on every spec (issue #1054)
export function checkModelDeclarations(say: Say, fixtures: readonly SupplierFixture[]): void {
  const probes: string[] = [];
  const articulated = fixtures[1];
  const { skeletonText, atlasText } = articulated.result;
  const dir = articulated.opts.outDir;
  const text = threadedModel(articulated.result, atlasText) ?? '';
  const inputOf = (modelText: string): Parameters<typeof validateModel>[0] => ({ modelText, atlasDir: dir, profile: 'rig-play', given: modelGivenOf(modelText, skeletonText, atlasText) });
  const edited = (edit: (doc: Record<string, unknown>) => void, from = text): string => {
    const doc = JSON.parse(from) as Record<string, unknown>;
    edit(doc);
    return `${JSON.stringify(doc, null, 2)}\n`;
  };
  const base = inputOf(text);
  const clean = validateModel(base);
  // Nothing given: the model side prints what validate() prints handed the build's own declarations.
  const spine = validateOverSpine({ skeletonText, atlasText, atlasDir: dir, profile: 'rig-play', rig: articulated.result.rig, declaredDurations: articulated.result.declaredDurations });
  const unequal = MOVED_CODES.filter((code) => linesOfCode(spine, code).join('\n') !== linesOfCode(clean, code).join('\n'));
  if (unequal.length > 0) probes.push(`the articulated probe's document, nothing given, prints otherwise than validate() handed the build's declarations on [${unequal.join(', ')}]`);
  // Who reads each declaration, read off the run (a sentinel plant), never listed.
  const rigReaders = declarationReaders(base, 'rig');
  const durationReaders = declarationReaders(base, 'declaredDurations');
  if (!durationReaders.includes('A09_ANIMATION_DURATION_MATCHES_SPEC')) probes.push(`A09 was not read off the run as reading the declared durations: [${durationReaders.join(', ')}]`);
  probes.push(...floorProbes([[rigReaders.length, 1, `${rigReaders.length} rule(s) read off the run as reading the rig info`]], 'and a source nobody reads is not shown to be the one'));
  // Given beside the document: each rule that reads it refuses by name, and no other line moves.
  const beside: string[] = [];
  for (const [what, readers, extra] of [
    ['rig', rigReaders, { rig: articulated.result.rig }],
    ['declaredDurations', durationReaders, { declaredDurations: articulated.result.declaredDurations }],
  ] as const) {
    const report = validateModel({ ...base, ...extra });
    const sentence = declaredBesideRefusal(JSON.parse(text).spec as string, what);
    const unrefused = readers.filter((code) => !linesOfCode(report, code).some((line) => line.startsWith(`  FAIL  ${code}: threw: ${sentence}`)));
    const moved = MOVED_CODES.filter((code) => !readers.includes(code) && linesOfCode(report, code).join('\n') !== linesOfCode(clean, code).join('\n'));
    if (unrefused.length > 0) probes.push(`${what} given beside the document: [${unrefused.join(', ')}] did not refuse it by name`);
    if (moved.length > 0) probes.push(`${what} given beside the document moved [${moved.join(', ')}], which do not read it`);
    beside.push(`${what} → ${readers.length} refusal(s)`);
  }
  // The document is the source: an edit of its own declaration moves the lines of the rules that read it, with nothing given.
  // The edit renames the forbidden parentage's bone rather than the archetype: since issue #1196 retired A41 no rule
  // prints the archetype on this probe's report, so a renamed archetype moved nothing for a reason that is not the
  // document's. A25 names the bone it was handed, so the rename has to surface in its line or the document is not the source.
  const renamed = validateModel(inputOf(edited((doc) => void ((doc.rig as { detached: string[][] }).detached[0][0] = 'vf15_renamed'))));
  const namedReaders = rigReaders.filter((code) => linesOfCode(renamed, code).some((line) => line.includes('"vf15_renamed"')));
  if (namedReaders.length === 0) probes.push('the document\'s rig section with its detached bone renamed moved no line of a rule that reads it');
  const longer = validateModel(inputOf(edited((doc) => void ((doc.animations as Array<{ duration: number }>)[0].duration += 1))));
  const a09 = linesOfCode(longer, 'A09_ANIMATION_DURATION_MATCHES_SPEC');
  if (!a09.some((line) => line.startsWith('  FAIL'))) probes.push(`the document's first animation declared a second longer, nothing given, read A09 as ${JSON.stringify(a09)}`);
  // Every spec states both: the same document at /2 reads them as at /3, and at /1 the rules that run behind the reader alone do.
  const v2 = withoutStated(text);
  const v1 = edited((doc) => {
    doc.spec = 'rigc-compiled/1';
    delete doc.pages;
    delete doc.stage;
    delete doc.editorOrder;
  });
  const specs: string[] = [];
  if (v2 === null) probes.push('the probe\'s document could not be taken back to /2');
  else {
    const read2 = validateModel(inputOf(v2));
    const differ = [...rigReaders, ...durationReaders].filter((code) => linesOfCode(read2, code).join('\n') !== linesOfCode(clean, code).join('\n'));
    if (differ.length > 0) probes.push(`at /2 the rules that read the declarations print otherwise than at /3: [${differ.join(', ')}]`);
    else specs.push(`/2: ${rigReaders.length + durationReaders.length} line set(s) as at /3`);
  }
  const read1 = validateModel(inputOf(v1));
  const early = rigReaders.filter((code) => MOVED_ASSERTIONS.some((m) => m.code === code && m.beforeTheParse === true));
  const differ1 = early.filter((code) => linesOfCode(read1, code).join('\n') !== linesOfCode(clean, code).join('\n'));
  if (early.length === 0 || differ1.length > 0) probes.push(`at /1 the rules that read the rig info behind the reader alone [${early.join(', ')}] print otherwise than at /3: [${differ1.join(', ')}]`);
  else specs.push(`/1: the ${early.length} reader(s) that run behind the reader alone as at /3`);
  // A rig section that does not read is the parse's refusal, by its path.
  const malformed: Array<[string, (rig: Record<string, unknown>) => void, string]> = [
    ['a field missing', (rig) => void delete rig.archetype, 'rig.archetype is absent'],
    ['a field the writer does not write', (rig) => void (rig.vf15 = true), 'rig.vf15 is not a field'],
    ['a mesh kind no generator has', (rig) => void (rig.meshKinds = { vf15: 'cube' }), 'rig.meshKinds.vf15 is "cube"'],
    ['a budget that is not a number', (rig) => void (rig.meshSlotBudget = '3'), 'rig.meshSlotBudget is "3"'],
  ];
  const refusals: string[] = [];
  for (const [label, edit, expected] of malformed) {
    const report = validateModel(inputOf(edited((doc) => edit(doc.rig as Record<string, unknown>))));
    const fail = report.failures.find((f) => f.assertion === A00_MODEL_READ);
    if (fail === undefined || !fail.detail.includes(expected)) probes.push(`${label}: ${A00_MODEL_READ} read ${JSON.stringify(fail?.detail.slice(0, 200) ?? 'nothing')}, not "${expected}"`);
    else refusals.push(`${label} → "${expected}"`);
  }
  const held = probes.length === 0;
  say(
    'VF15_THE_RIG_INFO_AND_THE_DECLARED_DURATIONS_ARE_THE_DOCUMENTS_AND_A_SECOND_SOURCE_BESIDE_IT_IS_REFUSED',
    held,
    probeDetail(
      held,
      probes,
      `the articulated probe's document, nothing given, prints what validate() prints handed the build's declarations on all ${MOVED_CODES.length} moved rule(s); ` +
        `read off the run, ${rigReaders.length} rule(s) read the rig info [${rigReaders.map((code) => code.slice(0, 3)).join(' ')}] and ${durationReaders.length} the durations [${durationReaders.map((code) => code.slice(0, 3)).join(' ')}]; ` +
        `given beside it: ${beside.join(', ')}, no other line moved; the section renamed moves ${namedReaders.length} reader's line(s), a duration a second longer fails A09; ${specs.join('; ')}; ` +
        `a section that does not read is ${A00_MODEL_READ}'s by its path: ${refusals.join('; ')}`,
    ),
    'issue #1054: the census measured the model side taking its declarations from the caller — without them A09 skipped on 38 of 38 cells, ten rules read their bare-directory SKIP and A20 failed 7 cells the round trip passes, judging authored meshes as generated rings. Every document states both, so the document is the one source and a value given beside it is refused, as #1026 made the stage and pma',
  );
}
