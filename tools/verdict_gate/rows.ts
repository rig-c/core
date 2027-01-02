import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { MOVED_ASSERTIONS, validateModel, type ModelValidateInput } from '../../src/assertions/model/index.ts';
import { A00_MODEL_READ, A00_MODEL_REGIONS_ON_PAGES } from '../../src/assertions/model/parse.ts';
import { modelSkinEntries } from '../../src/assertions/model/skin_entries.ts';
import { readModel } from '../../src/core/index.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import { runtimeFacts, validate } from '../../src/validate.ts';
import { spelledDir } from '../../src/written_path.ts';
import type { BuiltRow } from '../core_gate.ts';
import { documentDurations, documentRig, modelGivenOf } from './inputs.ts';
import { coreRefusalOf, indexReportLines } from './refusals.ts';
import { walkSpelling } from './spellings.ts';
import { VERDICT_PROFILES, type VerdictCell, type VerdictRow } from './types.ts';
import { walkedFacts } from './walk.ts';

/** One built output directory, gated both ways. */
export function verdictRow(name: string, outDir: string): VerdictRow {
  const names = ['skeleton.json', 'skeleton.atlas', MODEL_DOCUMENT_FILE];
  const files = names.map((f) => join(outDir, f));
  const missing = files.filter((f) => !existsSync(f) || !statSync(f).isFile());
  if (missing.length > 0) {
    return { name, refused: `the build wrote no ${missing.map((f) => basename(f)).join(', ')}`, cells: [], walk: null };
  }
  const [skeletonText, atlasText, modelText] = files.map((f) => readFileSync(f, 'utf8'));
  const atlasDir = spelledDir(outDir);
  const cells: VerdictCell[] = [];
  const rig = documentRig(modelText);
  const declaredDurations = documentDurations(modelText);
  const inputs = { ...(rig === undefined ? {} : { rig }), ...(declaredDurations === undefined ? {} : { declaredDurations }) };
  for (const profile of VERDICT_PROFILES) {
    const spine = validate({ skeletonText, atlasText, atlasDir, profile, modelText, ...inputs });
    const modelInput: ModelValidateInput = { modelText, atlasDir, profile, given: modelGivenOf(modelText, skeletonText, atlasText) };
    const model = validateModel(modelInput);
    const spineParse = spine.failures.find((f) => f.assertion === 'A00_ROUNDTRIP_PARSE');
    const modelParse = model.failures.find((f) => f.assertion === A00_MODEL_READ || f.assertion === A00_MODEL_REGIONS_ON_PAGES);
    if (spineParse !== undefined && modelParse !== undefined) {
      const reason = `both parses refused it — spine-core: ${spineParse.detail}; model: ${modelParse.assertion}: ${modelParse.detail}`;
      // Preserve an earlier profile's one-sided parse disagreement instead of dropping it.
      if (cells.length === 0) return { name, refused: reason, cells: [], walk: null };
      cells.push({
        code: 'the parse',
        profile,
        spine: [`  FAIL  A00_ROUNDTRIP_PARSE: ${spineParse.detail}`],
        model: [`  FAIL  ${modelParse.assertion}: ${modelParse.detail}`],
        identical: false,
      });
      continue;
    }
    if (spineParse !== undefined || modelParse !== undefined) {
      const spineSaid = spineParse === undefined ? ['(read)'] : [`  FAIL  A00_ROUNDTRIP_PARSE: ${spineParse.detail}`];
      const modelSaid = modelParse === undefined ? ['(read)'] : [`  FAIL  ${modelParse.assertion}: ${modelParse.detail}`];
      cells.push({ code: 'the parse', profile, spine: spineSaid, model: modelSaid, identical: false });
      continue;
    }
    const spineByCode = indexReportLines(spine);
    const modelByCode = indexReportLines(model);
    for (const { code } of MOVED_ASSERTIONS) {
      const a = spineByCode.get(code) ?? [];
      const b = modelByCode.get(code) ?? [];
      const identical = a.join('\n') === b.join('\n');
      const refused = identical ? null : coreRefusalOf(code, b, modelText, modelInput);
      cells.push({ code, profile, spine: a, model: b, identical, ...(refused === null ? {} : { refused }) });
    }
  }
  if (cells.some((c) => c.code === 'the parse')) return { name, refused: null, cells, walk: null };
  const runtime = runtimeFacts(skeletonText, atlasText);
  if (runtime === null) throw new Error(`internal: ${name}: spine-core refused a pair the gate's own round trip loaded`);
  const spineWalk = walkSpelling(runtime.skinEntries);
  const modelWalk = walkSpelling(modelSkinEntries({ doc: readModel(modelText), json: JSON.parse(modelText) as Record<string, unknown> }));
  return {
    name,
    refused: null,
    cells,
    walk: { spine: spineWalk, model: modelWalk, identical: spineWalk === modelWalk },
    ...walkedFacts(skeletonText, atlasText, modelText, rig, declaredDurations),
  };
}

/** Built rows gated, in name order; a row whose chain exited non-zero is refused by that. */
export function verdictRows(built: readonly BuiltRow[]): VerdictRow[] {
  return built.map((r) =>
    r.exits.some((e) => e !== 0)
      ? { name: r.name, refused: `the build chain exited ${JSON.stringify(r.exits)}`, cells: [], walk: null }
      : verdictRow(r.name, r.out),
  );
}
