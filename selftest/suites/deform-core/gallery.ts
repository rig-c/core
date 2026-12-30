import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import { compile } from '../../../src/compile.ts';
import { CoreInputError } from '../../../src/core/index.ts';
import { type DeformSurvey, surveyOfBuild, surveyDeformKeys, skeletonDataFromText } from '../../../src/deformmeasure.ts';
import { deformReportBlock } from '../../../src/deformreport.ts';
import { modelDocument, MODEL_DOCUMENT_SPEC } from '../../../src/model.ts';
import { type HookCensus, HOOKS, hookCensus, canonicalJson, deformBlockOf, type SurveyHashesDocument, SURVEY_HASHES_SPEC, compareSurveyHashes, surveyComparisonLines } from '../../../tools/survey_hashes.ts';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { type DmObj } from './fixtures.ts';
import { dmTotals, fmt } from './census.ts';

export function readGallery(galleryNames: string[], galleryRoot: string, work: string) {
  const gallery = galleryNames.flatMap((name) => {
    try {
      const result = compile({ rigPath: join(galleryRoot, name, 'rig.json'), motionPath: join(galleryRoot, name, 'motion.json'), outDir: join(work, name) });
      return [{ name: `gallery/${name}`, dir: name, result, texts: { skeletonText: result.skeletonText, atlasText: result.atlasText, modelText: modelDocument(result.model, result.skeletonText, result.atlasText) } }];
    } catch {
      return [];
    }
  });
  return gallery;
}

export function runGalleryControls(gallery: ReturnType<typeof readGallery>, galleryNames: string[], work: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // --- DM07: the survey through the model and through spine-core is one survey on every gallery row, and every hook is exact there --
  const surveys = new Map<string, { spine: DeformSurvey; model: DeformSurvey }>();
  {
    const probes: string[] = [];
    if (gallery.length !== galleryNames.length) probes.push(`${galleryNames.length - gallery.length} gallery rig(s) did not compile in this process`);
    let keys = 0;
    let carrying = 0;
    const censuses: HookCensus[] = [];
    for (const g of gallery) {
      const spine = surveyOfBuild(g.texts, new Set(), 'spine-core');
      const model = surveyOfBuild(g.texts, new Set(), 'model');
      surveys.set(g.name, { spine, model });
      if (spine.source.used !== 'spine-core' || model.source.used !== 'model' || model.source.why !== null) probes.push(`${g.name}: sources ${JSON.stringify(spine.source)} and ${JSON.stringify(model.source)}`);
      if (canonicalJson(spine) !== canonicalJson(model)) probes.push(`${g.name}: the two surveys differ (${canonicalJson(spine).length} and ${canonicalJson(model).length} characters)`);
      keys += model.keys.length;
      if (model.timelines > 0) carrying++;
      const census = hookCensus(g.texts);
      censuses.push(census);
      if (census.refused !== null) probes.push(`${g.name}: the core refused — ${census.refused}`);
    }
    const total = dmTotals(censuses);
    for (const h of HOOKS) if (total[h].exact !== total[h].calls) probes.push(`${h} ${fmt(total[h])} on the gallery — first ${total[h].first}`);
    if (carrying === 0) probes.push('no gallery row carries a deform timeline, so the survey read nothing');
    if (total['dial.read'].calls === 0) probes.push('no gallery row carries a slider, so the dial was not read on a built row');
    const held = probes.length === 0;
    say(
      'DM07_THE_SURVEY_THROUGH_THE_MODEL_AND_THROUGH_SPINE_CORE_IS_ONE_SURVEY_ON_EVERY_GALLERY_ROW_AND_EVERY_HOOK_IS_EXACT_THERE',
      held,
      probeDetail(held, probes, `${gallery.length} gallery rows compiled in this process, ${carrying} carrying a deform timeline (${keys} keys): the DeformSurvey's canonical JSON identical through the model document and through spine-core on every one, each naming its poser; every hook bit-exact — ${HOOKS.map((h) => `${h} ${fmt(total[h])}`).join(', ')}`),
      'issue #969\'s gate in-tree: `tools/survey_hashes.ts` holds the same identity over every corpus row across two commits, and the private corpus is the commander\'s',
    );
  }

  // --- DM08: explain's DEFORM block renders the same off either survey, and is what `rigc explain` prints --
  {
    const probes: string[] = [];
    let lines = 0;
    for (const g of gallery) {
      const s = surveys.get(g.name);
      if (s === undefined) continue;
      const exempt = new Set(g.result.rig.deformMayFold);
      const a = deformReportBlock(s.spine, g.result.deformTransforms, exempt);
      const b = deformReportBlock(s.model, g.result.deformTransforms, exempt);
      if (a.join('\n') !== b.join('\n')) probes.push(`${g.name}: the block differs off the two surveys`);
      lines += a.length;
    }
    // The product path: `rigc explain` on the row with sliders, whose survey took the model document.
    const look = gallery.find((g) => g.name === 'gallery/look') ?? gallery.find((g) => (surveys.get(g.name)?.model.keys.length ?? 0) > 0);
    let printed = 0;
    if (look === undefined) probes.push('no gallery row carries a deform key to print');
    else {
      const run = spawnSync(process.execPath, ['cli.ts', 'explain', '--rig', join('gallery', look.dir, 'rig.json'), '--motion', join('gallery', look.dir, 'motion.json'), '--out', join(work, 'explain-out')], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      const block = deformBlockOf(run.stdout);
      printed = block.length;
      const s = surveys.get(look.name);
      const expected = s === undefined ? [] : deformReportBlock(s.spine, look.result.deformTransforms, new Set(look.result.rig.deformMayFold)).slice(1);
      if (run.status !== 0) probes.push(`rigc explain ${look.name} exited ${run.status}: ${run.stderr.trim().slice(0, 200)}`);
      else if (block.join('\n') !== expected.join('\n')) probes.push(`rigc explain ${look.name} printed a ${block.length}-line block where the spine-core survey renders ${expected.length} lines`);
    }
    const held = probes.length === 0;
    say(
      'DM08_EXPLAINS_DEFORM_BLOCK_RENDERS_THE_SAME_OFF_EITHER_SURVEY_AND_IS_WHAT_RIGC_EXPLAIN_PRINTS',
      held,
      probeDetail(held, probes, `deformReportBlock off the spine-core and the model survey of ${gallery.length} gallery rows, ${lines} lines, identical; \`rigc explain\` on ${look?.name ?? 'no row'} (through the model document) printed its ${printed}-line block equal to the one the spine-core survey renders`),
      'issue #969: the DEFORM block moved out of cli.ts whole (src/deformreport.ts) so it can be rendered off a survey taken through either poser; `explain` now hands the survey the model document the build carries',
    );
  }

  // --- DM09: a plant in the model document goes red on exactly the rows that read it --
  {
    const probes: string[] = [];
    const planted = (text: string, edit: (doc: DmObj) => boolean): string | null => {
      const doc = JSON.parse(text) as DmObj;
      return edit(doc) ? JSON.stringify(doc) : null;
    };
    const plants: Array<[string, (doc: DmObj) => boolean]> = [
      ['every deform key\'s first number +0.5', (doc) => {
        let hit = false;
        for (const anim of doc.animations as Array<{ attachments: Array<{ slots: Array<{ attachments: Array<{ deform?: Array<{ vertices?: number[] }> }> }> }> }>) {
          for (const skin of anim.attachments) for (const slot of skin.slots) for (const att of slot.attachments) for (const key of att.deform ?? []) {
            if (key.vertices !== undefined && key.vertices.length > 0) {
              key.vertices[0] += 0.5;
              hit = true;
            }
          }
        }
        return hit;
      }],
      ['every slider\'s scale x1.01', (doc) => {
        let hit = false;
        for (const c of doc.constraints as DmObj[]) {
          if (c.kind !== 'slider' || typeof c.bone !== 'string') continue;
          c.scale = (typeof c.scale === 'number' ? c.scale : 1) * 1.01;
          hit = true;
        }
        return hit;
      }],
    ];
    const verdicts: string[] = [];
    for (const [label, edit] of plants) {
      const red: string[] = [];
      const reading: string[] = [];
      for (const g of gallery) {
        const s = surveys.get(g.name);
        if (s === undefined) continue;
        const text = planted(g.texts.modelText, edit);
        if (text === null) continue;
        // The rows that READ it: a deform key the survey poses, or a slider a deform key is posed through.
        const reads = label.startsWith('every deform') ? s.spine.keys.length > 0 : s.spine.keys.some((k) => k.reach.kind === 'slider');
        if (reads) reading.push(g.name);
        let survey: DeformSurvey;
        try {
          survey = surveyOfBuild({ ...g.texts, modelText: text }, new Set(), 'model');
        } catch (err) {
          probes.push(`${label}: ${g.name} refused — ${(err as Error).message.slice(0, 200)}`);
          continue;
        }
        if (canonicalJson(survey) !== canonicalJson(s.spine)) red.push(g.name);
      }
      if (reading.length === 0) probes.push(`${label}: no gallery row reads the plant`);
      if (red.join() !== reading.join()) probes.push(`${label}: red on [${red.join(', ')}], the rows reading it [${reading.join(', ')}]`);
      verdicts.push(`${label} red on ${red.length} row(s) [${red.join(', ')}]`);
    }
    const held = probes.length === 0;
    say(
      'DM09_A_PLANT_IN_THE_MODEL_DOCUMENT_GOES_RED_ON_EXACTLY_THE_GALLERY_ROWS_WHOSE_SURVEY_READS_IT',
      held,
      probeDetail(held, probes, `${verdicts.join('; ')} — each exactly the rows whose spine-core survey poses a deform key (or one through a slider), and no other`),
      'issue #969: the identity in DM07 is worth something only if the model document is what the core posed — a plant spine-core cannot see moves exactly the rows that read it',
    );
  }

  // --- DM10: the survey names its source, and refuses or falls back by name --
  {
    const probes: string[] = [];
    const g = gallery.find((x) => (surveys.get(x.name)?.model.keys.length ?? 0) > 0) ?? gallery[0];
    const noModel = { skeletonText: g.texts.skeletonText, atlasText: g.texts.atlasText, modelText: null };
    const auto = surveyOfBuild(noModel, new Set(), 'auto');
    if (auto.source.used !== 'spine-core' || !(auto.source.why ?? '').includes('carries no model document')) probes.push(`auto with no model document: ${JSON.stringify(auto.source)}`);
    let strict = '';
    try {
      surveyOfBuild(noModel, new Set(), 'model');
    } catch (err) {
      strict = err instanceof CoreInputError ? err.message : `not a CoreInputError: ${(err as Error).message}`;
    }
    if (!strict.includes('the input carries none')) probes.push(`model asked with no model document: ${JSON.stringify(strict)}`);
    // A model the core refuses: auto falls back naming it; model asked throws it.
    const broken = { ...g.texts, modelText: g.texts.modelText.replace(`"${MODEL_DOCUMENT_SPEC}"`, '"rigc-compiled/9"') };
    const fell = surveyOfBuild(broken, new Set(), 'auto');
    if (fell.source.used !== 'spine-core' || !(fell.source.why ?? '').includes('the core refused to pose the model document') || !(fell.source.why ?? '').includes('rigc-compiled/9')) probes.push(`auto over a refused model: ${JSON.stringify(fell.source)}`);
    if (canonicalJson(fell) !== canonicalJson(surveys.get(g.name)?.spine)) probes.push('the fallback survey is not the spine-core survey');
    let thrown = '';
    try {
      surveyOfBuild(broken, new Set(), 'model');
    } catch (err) {
      thrown = (err as Error).message;
    }
    if (!thrown.includes('rigc-compiled/9')) probes.push(`model asked over a refused model: ${JSON.stringify(thrown)}`);
    // validate's A39 call stays on spine-core's SkeletonData, and says so.
    const validated = surveyDeformKeys(skeletonDataFromText(g.texts.skeletonText, g.texts.atlasText));
    if (validated.source.used !== 'spine-core' || validated.source.why !== null) probes.push(`validate's call: ${JSON.stringify(validated.source)}`);
    // The instrument's canonical JSON leaves out the top-level source alone, and spells −0 and the non-finite apart.
    if (canonicalJson({ source: 1, a: { source: 2 } }) !== '{"a":{"source":2}}') probes.push(`canonicalJson of a nested source: ${canonicalJson({ source: 1, a: { source: 2 } })}`);
    if (canonicalJson([0, -0, Number.NaN, Infinity, null]) !== '[0,-0,"NaN","Infinity",null]') probes.push(`canonicalJson of −0 and the non-finite: ${canonicalJson([0, -0, Number.NaN, Infinity, null])}`);
    const held = probes.length === 0;
    say(
      'DM10_THE_SURVEY_NAMES_ITS_SOURCE_AND_FALLS_BACK_OR_REFUSES_BY_NAME',
      held,
      probeDetail(held, probes, `on ${g.name}: auto with no model document posed spine-core naming why; model asked with none refused; a model the core refuses (a wrong spec) fell back to spine-core naming the refusal, the same survey; model asked over it threw the refusal; validate's call names spine-core with no reason; the canonical JSON drops only the top-level source and spells −0 and the non-finite apart`),
      'issue #969: two sources behind one seam, and the survey\'s record says which it used — a survey that silently changed poser would make the two sources\' identity unreadable',
    );
  }

  // --- DM11: the instrument's document — compare names the switch as SOURCE and a planted row as DIFF --
  {
    const probes: string[] = [];
    const rowOf = (name: string, source: 'spine-core' | 'model', sha: string): SurveyHashesDocument['recipes'][number] => ({
      name, stage: [{ from: name, to: name }], commands: [['build', '--rig', `{{work}}/${name}/rig.json`, '--out', '{{out}}']], exits: [0], used: source, why: null,
      survey: { sha256: sha, keys: 1, spans: 0, timelines: 1 }, explainExit: 0, explain: { sha256: sha, lines: 1 }, a39: { sha256: sha, lines: 1 },
    });
    const surveyHash = (s: DeformSurvey): string => createHash('sha256').update(canonicalJson(s)).digest('hex');
    const docOf = (source: 'spine-core' | 'model', planted: string | null): SurveyHashesDocument => ({
      spec: SURVEY_HASHES_SPEC, source,
      recipes: gallery.map((g) => {
        const s = surveys.get(g.name);
        const sha = s === undefined ? '0'.repeat(64) : surveyHash(source === 'model' ? s.model : s.spine);
        return rowOf(g.name, source, g.name === planted ? 'f'.repeat(64) : sha);
      }),
    });
    const before = docOf('spine-core', null);
    const after = docOf('model', null);
    const switched = compareSurveyHashes(before, after);
    const lines = surveyComparisonLines(switched);
    if (!switched.identical || switched.sources.length !== gallery.length) probes.push(`the switch compared ${switched.identical ? 'IDENTICAL' : 'DIFF'} with ${switched.sources.length} SOURCE row(s) of ${gallery.length}`);
    if (!lines[lines.length - 1].startsWith('IDENTICAL')) probes.push(`the verdict line reads ${JSON.stringify(lines[lines.length - 1])}`);
    const target = gallery[gallery.length - 1].name;
    const plantedCompare = compareSurveyHashes(before, docOf('model', target));
    if (plantedCompare.identical || plantedCompare.differ.map((d) => d.name).join() !== target) probes.push(`a planted row compared as [${plantedCompare.differ.map((d) => d.name).join(', ')}], not ${target} alone`);
    const held = probes.length === 0;
    say(
      'DM11_SURVEY_HASHES_COMPARE_NAMES_THE_POSER_SWITCH_AS_SOURCE_AND_A_PLANTED_ROW_AS_ITS_ONE_DIFF',
      held,
      probeDetail(held, probes, `documents over ${gallery.length} gallery rows hashed off the spine-core and the model survey compare IDENTICAL with ${switched.sources.length} SOURCE line(s); one row's survey hash planted is the one DIFF (${target})`),
      'issue #969: the instrument is the gate — a switch of poser is named rather than read as a difference, and a difference is named by its row',
    );
  }
}
