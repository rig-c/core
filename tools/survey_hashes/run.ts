/**
 * Running recipes and hashing deform surveys for `tools/survey_hashes.ts`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { surveyOfBuild } from '../../src/deformmeasure.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import { runRecipe, TREE_ROOT, type Recipe } from '../emit_hashes.ts';
import { byCodeUnit, canonicalJson, deformBlockOf, sha } from './format.ts';
import { SURVEY_HASHES_SPEC, type SurveyHashesDocument, type SurveyRow, type SurveySourceFlag } from './types.ts';

const CLI = join(TREE_ROOT, 'cli.ts');

function resolveArg(arg: string, work: string, out: string): string {
  return arg.split('{{work}}').join(work).split('{{out}}').join(out);
}

/** One recipe into `work`, which must not exist yet: build, survey, explain, hash. */
export function surveyRow(recipe: Recipe, work: string, root: string, source: SurveySourceFlag): SurveyRow {
  const built = runRecipe(recipe, work, root);
  const row: SurveyRow = { name: recipe.name, stage: recipe.stage, commands: recipe.commands, exits: built.exits, used: null, why: null, survey: null, explainExit: null, explain: null, a39: null };
  if (built.exits.length !== recipe.commands.length || built.exits.some((e) => e !== 0)) return row;
  const out = join(work, 'out');
  const modelPath = join(out, MODEL_DOCUMENT_FILE);
  const survey = surveyOfBuild(
    {
      skeletonText: readFileSync(join(out, 'skeleton.json'), 'utf8'),
      atlasText: readFileSync(join(out, 'skeleton.atlas'), 'utf8'),
      modelText: existsSync(modelPath) ? readFileSync(modelPath, 'utf8') : null,
    },
    new Set(),
    source,
  );
  row.used = survey.source.used;
  row.why = survey.source.why;
  const text = canonicalJson(survey);
  writeFileSync(join(work, 'survey.json'), `${text}\n`);
  row.survey = { sha256: sha(text), keys: survey.keys.length, spans: survey.spans.length, timelines: survey.timelines };
  // The build's own flags, re-run as `explain`.
  const last = recipe.commands[recipe.commands.length - 1];
  // ...with the reader asked for (issue #1019): `--poser core` reads and poses the survey off the model document, `--poser spine` off spine-core; `auto` passes neither.
  const poser = source === 'auto' ? [] : ['--poser', source === 'model' ? 'core' : 'spine'];
  const args = ['explain', ...last.slice(1), ...poser].map((arg) => resolveArg(arg, work, join(work, 'explain-out')));
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd: work, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  writeFileSync(join(work, 'log-explain.txt'), `$ rigc ${args.join(' ')}\n${result.stdout}\n--- stderr ---\n${result.stderr}`);
  row.explainExit = result.status;
  if (result.status === 0) {
    const block = deformBlockOf(result.stdout);
    writeFileSync(join(work, 'deform-block.txt'), block.map((l) => `${l}\n`).join(''));
    row.explain = { sha256: sha(block.join('\n')), lines: block.length };
  }
  const log = readFileSync(join(work, `log-${recipe.commands.length - 1}.txt`), 'utf8');
  const a39 = log.split('\n').filter((l) => l.includes('A39_DEFORM_KEEPS_TRIANGLE_WINDING'));
  row.a39 = { sha256: sha(a39.join('\n')), lines: a39.length };
  return row;
}

/** Every recipe, each in `<work>/<NNN>` (name order), into one document. */
export function surveyRows(recipes: readonly Recipe[], work: string, root: string, source: SurveySourceFlag, progress: (line: string) => void): SurveyHashesDocument {
  const width = String(recipes.length).length;
  const rows = [...recipes]
    .sort((a, b) => byCodeUnit(a.name, b.name))
    .map((recipe, i) => {
      const r = surveyRow(recipe, join(work, String(i).padStart(width, '0')), root, source);
      const code = r.exits.find((e) => e !== 0);
      progress(`  build ${code === undefined ? 0 : code}  ${r.used ?? '-'}  ${r.survey === null ? '-' : `${r.survey.keys} key(s) ${r.survey.spans} span(s)`}  explain ${r.explainExit ?? '-'}  ${r.name}`);
      return r;
    });
  return { spec: SURVEY_HASHES_SPEC, source, recipes: rows };
}
