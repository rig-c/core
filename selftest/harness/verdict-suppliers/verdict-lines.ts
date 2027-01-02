import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail, type reportCase } from '../../support/report.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import {
  UNNAMED_CASE,
  SupplierCheck,
  FACT_FAULT,
  SUPPLIERS,
  threadedModel,
  validate,
  type TwinOutcome,
} from '../../support/supplier-journal.ts';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validate as validateOverSpine, VALIDATE_PROFILES } from '../../../src/validate.ts';
import {
  askedAnimations, documentedCoreRefusal, modelGivenOf, modelGivenOfBuild, verdictLines, verdictMain,
  verdictRow, type VerdictRow,
} from '../../../tools/verdict_gate.ts';
import { galleryRecipes, recipesText } from '../../../tools/emit_hashes.ts';
import type { SupplierFixture, IntegerNamedBuilds, LinkedMeshBuild } from './fixture-builds.ts';

export type Say = (...args: Parameters<typeof reportCase>) => void;

// VF02: population 2 — every call with its model's own pair, both sides compared
export function checkOwnBuildVerdicts(
  say: Say,
  fixtures: readonly SupplierFixture[],
  integerNamed: IntegerNamedBuilds,
  linked: LinkedMeshBuild,
  codes: readonly string[],
  only: ReadonlySet<string> | null,
): void {
  for (const { opts, result } of fixtures) {
    for (const profile of VALIDATE_PROFILES) {
      validate({ skeletonText: result.skeletonText, atlasText: result.atlasText, atlasDir: opts.outDir, declaredDurations: result.declaredDurations, rig: result.rig, modelText: threadedModel(result, result.atlasText), profile });
    }
  }
  for (const { outDir, result } of [...(integerNamed?.builds ?? []), linked]) {
    for (const profile of VALIDATE_PROFILES) {
      validate({ skeletonText: result.skeletonText, atlasText: result.atlasText, atlasDir: outDir, declaredDurations: result.declaredDurations, rig: result.rig, modelText: threadedModel(result, result.atlasText), profile });
    }
  }
  const c = SUPPLIERS;
  const probes = [
    ...c.faults.filter((f) => !f.fault.startsWith('the skins walk') && !f.fault.startsWith(`${FACT_FAULT} "`)).map((f) => `${f.case}: ${f.fault}`),
    ...c.unwritable.map((why) => `a compile whose model document the writer refused, so its call carried no model: ${why}`),
    ...floorProbes(
      [
        [c.compared, 1, `${c.compared} call(s) compared`],
        [c.lines, 1, `${c.lines} line(s) compared`],
      ],
      'and a check that compared nothing is no check',
    ),
    // Per moved assertion (cut 4c-1): an assertion whose lines were compared on no call is named, not folded into the total.
    ...codes.filter((code) => (c.linesByCode.get(code) ?? 0) === 0).map((code) => `${code}: compared on 0 calls`),
    // On the full run also measured: a moved assertion that printed PASS or FAIL on both sides on no call is held by nothing in
    // this population (cut 4c-2). A partial run is not a verdict and reaches only some, so there it is the figure alone.
    ...(only === null ? codes.filter((code) => (c.measuredByCode.get(code) ?? 0) === 0).map((code) => `${code}: measured (PASS or FAIL on both sides) on 0 calls`) : []),
  ];
  const perCode = codes.map((code) => `${code.slice(0, 3)} ${c.linesByCode.get(code) ?? 0}/${c.measuredByCode.get(code) ?? 0} measured`).join(', ');
  // The lines the core's refusal by name made differ (cut 4c-5a), grouped by the construct the sentence names.
  const routes = new Map<string, Set<string>>();
  for (const r of c.coreRefused) routes.set(r.route, (routes.get(r.route) ?? new Set<string>()).add(`${r.case} ${r.code.slice(0, 3)}`));
  const refusedText = [...routes].map(([route, where]) => `${where.size} case(s) [${[...where].join(', ')}]: ${route}`).join(' | ');
  const refusedCodes = [...new Set(c.coreRefused.map((r) => r.code))];
  // The rule's own plant: a refusal no class documents is not one VF02 may count apart.
  if (documentedCoreRefusal('a refusal no class documents') !== null) probes.push('a CoreInputError opening as no documented class was counted as a refusal by name');
  const held = probes.length === 0;
  say(
    'VF02_EVERY_CALL_ON_ITS_MODELS_OWN_BUILD_PRINTS_THE_SAME_LINES_ON_BOTH_SIDES',
    held,
    probeDetail(
      held,
      probes,
      `this run: ${c.calls} validate call(s), ${c.withModel} with a model in hand, ${c.own} of them on the model's own pair — ` +
        `${c.compared} compared over ${c.lines} line(s) of [${codes.join(', ')}] and the stats they set, every one identical — lines per assertion [${perCode}]; ` +
        `${c.bothRefused} refused by both parses alike, on ${c.beforeParse} of which the rules that run before the parse were compared over ${c.beforeParseLines} line(s); ` +
        `${c.afterEmit} after an edit (VF03's); ${c.withoutModel} with no model in hand; ` +
        `${c.withheld.length} own call(s) withheld from validate() a declaration every document states (issue #1054), each compared but for the rules read off the model side as reading it — ` +
        `[${c.withheld.map((w) => `${w.case === UNNAMED_CASE ? 'this case' : w.case}: ${w.withheld.join(', ')} → ${w.codes.map((code) => code.slice(0, 3)).join(' ')}`).join('; ')}]` +
        `${c.coreRefused.length > 0 ? `; ${c.coreRefused.length} line set(s) of [${refusedCodes.join(', ')}] the core refused by name on the model side, each in a class the core documents refusing (DOCUMENTED_CORE_REFUSALS in tools/verdict_gate.ts), which cannot be identical — ${refusedText}` : ''}`,
      (count) => `${count} difference(s) between the suppliers, by case:`,
    ),
    'the card\'s second population: each existing mutant and control that has a compile behind it is a test of both ' +
      'suppliers without being rewritten, and a moved assertion whose line differs is named on the case that made the call',
  );
}

// VF03: population 3 — every after-emit break of a moved assertion has its twin
export function checkAfterEmitTwins(say: Say, overlay: SupplierFixture, pageRenamed: string): void {
  validate(
    {
      skeletonText: overlay.result.skeletonText,
      atlasText: overlay.result.atlasText.replace(pageRenamed, '../vf_page_not_here.png'),
      atlasDir: overlay.opts.outDir,
      declaredDurations: overlay.result.declaredDurations,
      rig: overlay.result.rig,
      modelText: threadedModel(overlay.result, overlay.result.atlasText),
      profile: 'spine',
    },
    { forge: (doc) => void ((doc.pages as Array<{ name: string }>)[0].name = '../vf_page_not_here.png') },
  );
  const c = SUPPLIERS;
  const by = (o: TwinOutcome['outcome']): TwinOutcome[] => c.twinOutcomes.filter((t) => t.outcome === o);
  const ran = by('identical').length + by('refused by name').length;
  // The convention's own plant: a break of a moved assertion with nothing beside it, through a fresh check.
  const plant = new SupplierCheck();
  plant.observe(
    {
      skeletonText: overlay.result.skeletonText,
      atlasText: overlay.result.atlasText.replace(pageRenamed, '../vf_twinless.png'),
      atlasDir: overlay.opts.outDir,
      modelText: threadedModel(overlay.result, overlay.result.atlasText),
      profile: 'spine',
    },
    validateOverSpine({ skeletonText: overlay.result.skeletonText, atlasText: overlay.result.atlasText.replace(pageRenamed, '../vf_twinless.png'), atlasDir: overlay.opts.outDir, profile: 'spine' }),
    undefined,
  );
  plant.caseLine('VF03_PLANTED_BREAK');
  const planted = plant.twinOutcomes.find((t) => t.case === 'VF03_PLANTED_BREAK' && t.outcome === 'no twin' && t.code === 'A17_ATLAS_PAGE_FILES_EXIST');
  const probes = [
    ...[...by('no twin'), ...by('not reproduced')].map((t) => `${t.case} ${t.code}: ${t.outcome} — ${t.detail}`),
    ...c.unthreaded.map((u) => `${u.case}: [${u.codes.join(', ')}] fired on a file rigc wrote, and no model was threaded to the call`),
    ...c.faults.filter((f) => f.fault.startsWith('a twin was declared')).map((f) => `${f.case}: ${f.fault}`),
    ...(planted === undefined ? ['a break of A17 with no twin, through a fresh check, was not named "no twin"'] : []),
    ...floorProbes([[ran, 1, `${ran} twin(s) ran`]], 'and a convention nothing exercised is not a convention'),
  ];
  const table = c.twinOutcomes.map((t) => `${t.case === UNNAMED_CASE ? 'this case' : t.case} ${t.code.slice(0, 3)}: ${t.outcome}`).join('; ');
  const held = probes.length === 0;
  say(
    'VF03_EVERY_AFTER_EMIT_BREAK_OF_A_MOVED_ASSERTION_HAS_A_TWIN_THE_MODEL_SIDE_ANSWERS',
    held,
    probeDetail(
      held,
      probes,
      `${c.firing} after-emit break(s) fail a moved assertion, ${c.twinOutcomes.length} outcome(s): ${by('identical').length} identical line, ` +
        `${by('refused by name').length} refused by the reader naming the same object, ${by('encoding-only').length} encoding-only — [${table}]; ` +
        'a break with no twin, planted through a fresh check, is named',
      (count) => `${count} break(s) the model side cannot answer for:`,
    ),
    'the card\'s third population: a wrongness forged into the emitted text has no model unless one is forged beside it, ' +
      'and the forged model either prints the same line or is refused by the reader by the same name — recorded by the run, never typed',
  );
}

// VF07: the instrument, on the gallery's rows
export function checkVerdictInstrument(say: Say, root: string, codes: readonly string[]): void {
  const probes: string[] = [];
  const work = mkdtempSync(join(harnessTemp(), 'rigc-verdict-gate-'));
  const recipesFile = join(work, 'recipes.json');
  writeFileSync(recipesFile, recipesText(galleryRecipes(root, () => {})));
  const printed: string[] = [];
  const code = verdictMain(['--recipes', recipesFile, '--work', join(work, 'w')], (line) => printed.push(line), () => {});
  const last = printed[printed.length - 1] ?? '';
  const cells = printed.filter((l) => /^ {2}IDENTICAL {2}.+ A\d\d_/.test(l)).length;
  if (code !== 0 || !last.startsWith('IDENTICAL')) probes.push(`exit ${code}, last line ${JSON.stringify(last)}`);
  if (printed.some((l) => l.startsWith('  DIFFERING') || l.startsWith('  REFUSED'))) probes.push(printed.filter((l) => l.startsWith('  DIFFERING') || l.startsWith('  REFUSED')).join('; '));
  // Both other readings, off rows forged from a real one rather than a second run.
  const rows: VerdictRow[] = [{ name: 'vf07', refused: null, cells: [{ code: codes[0], profile: 'spine', spine: ['  PASS  x'], model: ['  PASS  x'], identical: true }], walk: { spine: '[]', model: '[]', identical: true } }];
  const differing = verdictLines([{ ...rows[0], cells: [{ ...rows[0].cells[0], model: ['  FAIL  x: y'], identical: false }] }]);
  if (differing.ok || differing.empty || !differing.lines.some((l) => l.startsWith('  DIFFERING') && l.includes(codes[0]))) probes.push(`a differing cell read ${JSON.stringify(differing.lines)}`);
  const nothing = verdictLines([{ name: 'vf07', refused: 'planted', cells: [], walk: null }]);
  if (!nothing.empty || nothing.ok) probes.push(`a run that compared nothing read ok=${nothing.ok}, empty=${nothing.empty}`);
  rmSync(work, { recursive: true, force: true });
  const held = probes.length === 0;
  say(
    'VF07_THE_INSTRUMENT_READS_EVERY_GALLERY_ROW_IDENTICAL_AND_NAMES_A_DIFFERENCE',
    held,
    probeDetail(held, probes, `\`tools/verdict_gate.ts\` over the gallery's recipes: ${cells} line set(s) identical — ${last}; a differing cell is DIFFERING and exit 1, a run that compared nothing exit 2`),
    'the card\'s first population is every corpus row, and the private rigs are run by naming their recipes; the gallery rows are the ones ' +
      'a fresh clone and CI can build, so they are the rows a control can hold',
  );

  // VF25: boundary hardening in verdict_gate (trailing slash, non-finite stage, bad JSON inputs)
  const bProbes: string[] = [];
  const trailingDir = join(harnessTemp(), 'rigc-vf25-missing-out/');
  const missingRow = verdictRow('vf25-trailing', trailingDir);
  if (missingRow.refused === null || !missingRow.refused.includes('skeleton.json, skeleton.atlas, skeleton.model.json')) {
    bProbes.push(`trailing slash missing refusal=${JSON.stringify(missingRow.refused)}`);
  }
  const infGiven = modelGivenOfBuild('{"skeleton":{"width":1e999,"height":10}}', '');
  if (infGiven.stage?.width !== undefined || infGiven.stage?.height !== 10) {
    bProbes.push(`non-finite stage width leaked: ${JSON.stringify(infGiven.stage)}`);
  }
  if (modelGivenOf('{"spec":"rigc-compiled/2"}', '{not json', '') !== undefined) {
    bProbes.push('malformed skeletonText threw or returned non-undefined from modelGivenOf');
  }
  const badAnims = askedAnimations('{not json');
  if (!badAnims.includes('idle')) bProbes.push(`askedAnimations malformed JSON returned ${JSON.stringify(badAnims)}`);
  const nullAnims = askedAnimations('{"animations":[null,{"name":"walk"}]}');
  if (!nullAnims.includes('walk') || !nullAnims.includes('idle')) {
    bProbes.push(`askedAnimations null entry returned ${JSON.stringify(nullAnims)}`);
  }
  const bHeld = bProbes.length === 0;
  say(
    'VF25_VERDICT_GATE_GUARDS_TRAILING_SLASHES_NONFINITE_STAGE_AND_MALFORMED_JSON',
    bHeld,
    probeDetail(bHeld, bProbes, 'trailing-slash missing names intact, non-finite stage omitted, malformed skeleton/animation JSON handled without throwing'),
    'path slicing and unguarded JSON reads corrupted refusal names or bypassed parse reporting',
  );
}
