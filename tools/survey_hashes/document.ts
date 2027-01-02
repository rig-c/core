/**
 * Reading, serializing, and comparing `survey-hashes/1` documents.
 */
import { existsSync, readFileSync } from 'node:fs';
import { HashesInputError, readRecipes, recipesOfValue, type Recipe, type StageEntry } from '../emit_hashes.ts';
import { byCodeUnit } from './format.ts';
import {
  SOURCES,
  SURVEY_HASHES_SPEC,
  type HashedText,
  type SurveyComparison,
  type SurveyHash,
  type SurveyHashesDocument,
  type SurveyRow,
  type SurveySourceFlag,
} from './types.ts';

export function surveyHashesText(doc: SurveyHashesDocument): string {
  const ordered: SurveyHashesDocument = {
    spec: doc.spec,
    source: doc.source,
    recipes: doc.recipes.map((r) => ({
      name: r.name,
      stage: r.stage.map((s: StageEntry) => ({ from: s.from, to: s.to })),
      commands: r.commands,
      exits: r.exits,
      used: r.used,
      why: r.why,
      survey: r.survey === null ? null : { sha256: r.survey.sha256, keys: r.survey.keys, spans: r.survey.spans, timelines: r.survey.timelines },
      explainExit: r.explainExit,
      explain: r.explain === null ? null : { sha256: r.explain.sha256, lines: r.explain.lines },
      a39: r.a39 === null ? null : { sha256: r.a39.sha256, lines: r.a39.lines },
    })),
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

const isHash = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);

/** A `survey-hashes/1` document, every malformed field named in one refusal. */
export function readSurveyHashes(path: string): SurveyHashesDocument {
  if (!existsSync(path)) throw new HashesInputError(`no such file ${path}`);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new HashesInputError(`${path}: not JSON — ${(err as Error).message}`);
  }
  const record = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  if (record.spec !== SURVEY_HASHES_SPEC) throw new HashesInputError(`${path}: spec is ${JSON.stringify(record.spec ?? value)}, not ${JSON.stringify(SURVEY_HASHES_SPEC)}`);
  const problems: string[] = [];
  const source = SOURCES.find((s) => s === record.source);
  if (source === undefined) problems.push(`source is ${JSON.stringify(record.source)}, none of ${SOURCES.join(', ')}`);
  if (!Array.isArray(record.recipes)) problems.push('recipes is not an array');
  let recipes: Recipe[] = [];
  if (problems.length === 0) {
    try {
      recipes = recipesOfValue(record.recipes, path, true);
    } catch (err) {
      if (!(err instanceof HashesInputError)) throw err;
      problems.push(err.message);
    }
  }
  const text = (v: unknown, at: string): HashedText | null | undefined => {
    if (v === null) return null;
    const t = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
    if (!isHash(t.sha256) || !Number.isInteger(t.lines)) {
      problems.push(`${at} is not null or { sha256, lines }`);
      return undefined;
    }
    return { sha256: t.sha256, lines: t.lines as number };
  };
  const rows: SurveyRow[] = [];
  (Array.isArray(record.recipes) ? record.recipes : []).forEach((entry, i) => {
    const e = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>;
    const at = `recipes[${i}]`;
    const recipe = recipes.find((r) => r.name === e.name);
    const exitsOk = Array.isArray(e.exits) && e.exits.every((x) => x === null || Number.isInteger(x));
    if (!exitsOk) problems.push(`${at}.exits is not an array of integers or null`);
    const used = e.used === null ? null : (['spine-core', 'model'] as const).find((s) => s === e.used);
    if (used === undefined) problems.push(`${at}.used is ${JSON.stringify(e.used)}, not null, "spine-core" or "model"`);
    if (!(e.why === null || typeof e.why === 'string')) problems.push(`${at}.why is not null or a string`);
    let survey: SurveyHash | null | undefined = null;
    if (e.survey !== null) {
      const s = (typeof e.survey === 'object' && e.survey !== null ? e.survey : {}) as Record<string, unknown>;
      if (!isHash(s.sha256) || !Number.isInteger(s.keys) || !Number.isInteger(s.spans) || !Number.isInteger(s.timelines)) {
        problems.push(`${at}.survey is not null or { sha256, keys, spans, timelines }`);
        survey = undefined;
      } else survey = { sha256: s.sha256, keys: s.keys as number, spans: s.spans as number, timelines: s.timelines as number };
    }
    if (!(e.explainExit === null || Number.isInteger(e.explainExit))) problems.push(`${at}.explainExit is not an integer or null`);
    const explain = text(e.explain, `${at}.explain`);
    const a39 = text(e.a39, `${at}.a39`);
    if (recipe !== undefined && exitsOk && used !== undefined && survey !== undefined && explain !== undefined && a39 !== undefined) {
      rows.push({ ...recipe, exits: e.exits as Array<number | null>, used, why: (e.why as string | null) ?? null, survey, explainExit: (e.explainExit as number | null) ?? null, explain, a39 });
    }
  });
  if (problems.length > 0) throw new HashesInputError(`${path}: not a ${SURVEY_HASHES_SPEC} document — ${problems.join('; ')}`);
  return { spec: SURVEY_HASHES_SPEC, source: source as SurveySourceFlag, recipes: rows.sort((a, b) => byCodeUnit(a.name, b.name)) };
}

/** The recipes a `run` executes: a recipes file, an `emit-hashes/1` document, or a `survey-hashes/1` one. */
export function recipesFrom(path: string): Recipe[] {
  if (existsSync(path)) {
    let spec: unknown;
    try {
      spec = (JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>).spec;
    } catch {
      spec = undefined;
    }
    if (spec === SURVEY_HASHES_SPEC) return readSurveyHashes(path).recipes.map(({ name, stage, commands }) => ({ name, stage, commands }));
  }
  return readRecipes(path);
}

/** Two documents; throws HashesInputError when they cannot be compared. */
export function compareSurveyHashes(a: SurveyHashesDocument, b: SurveyHashesDocument): SurveyComparison {
  const inA = new Map(a.recipes.map((r) => [r.name, r]));
  const inB = new Map(b.recipes.map((r) => [r.name, r]));
  const mismatched = a.recipes.filter((ra) => {
    const rb = inB.get(ra.name);
    return rb !== undefined && JSON.stringify([ra.stage, ra.commands]) !== JSON.stringify([rb.stage, rb.commands]);
  });
  if (mismatched.length > 0) {
    throw new HashesInputError(`the two documents come from different recipe sets — ${mismatched.length} name(s) stand for different builds: ${mismatched.map((r) => JSON.stringify(r.name)).join(', ')}`);
  }
  const onlyA = a.recipes.filter((r) => !inB.has(r.name)).map((r) => r.name);
  const onlyB = b.recipes.filter((r) => !inA.has(r.name)).map((r) => r.name);
  const differ: SurveyComparison['differ'] = [];
  const sources: SurveyComparison['sources'] = [];
  for (const ra of a.recipes) {
    const rb = inB.get(ra.name);
    if (rb === undefined) continue;
    const findings: string[] = [];
    if (JSON.stringify(ra.exits) !== JSON.stringify(rb.exits)) findings.push(`build exit codes ${JSON.stringify(ra.exits)} in A, ${JSON.stringify(rb.exits)} in B`);
    const s = (x: SurveyHash | null): string => (x === null ? 'none' : `${x.sha256.slice(0, 12)} (${x.keys} key(s), ${x.spans} span(s), ${x.timelines} timeline(s))`);
    if (JSON.stringify(ra.survey) !== JSON.stringify(rb.survey)) findings.push(`survey ${s(ra.survey)} in A, ${s(rb.survey)} in B`);
    const t = (x: HashedText | null): string => (x === null ? 'none' : `${x.sha256.slice(0, 12)} (${x.lines} line(s))`);
    if (ra.explainExit !== rb.explainExit) findings.push(`explain exit ${String(ra.explainExit)} in A, ${String(rb.explainExit)} in B`);
    if (JSON.stringify(ra.explain) !== JSON.stringify(rb.explain)) findings.push(`explain's DEFORM block ${t(ra.explain)} in A, ${t(rb.explain)} in B`);
    if (JSON.stringify(ra.a39) !== JSON.stringify(rb.a39)) findings.push(`A39's lines ${t(ra.a39)} in A, ${t(rb.a39)} in B`);
    if (findings.length > 0) differ.push({ name: ra.name, findings });
    if (ra.used !== rb.used) sources.push({ name: ra.name, a: `${ra.used ?? 'none'}${ra.why === null ? '' : ` (${ra.why})`}`, b: `${rb.used ?? 'none'}${rb.why === null ? '' : ` (${rb.why})`}` });
  }
  return { identical: onlyA.length === 0 && onlyB.length === 0 && differ.length === 0, recipes: a.recipes.length - onlyA.length, onlyA, onlyB, differ, sources };
}

export function surveyComparisonLines(c: SurveyComparison): string[] {
  const lines: string[] = [];
  for (const d of c.differ) {
    lines.push(`  DIFF  ${d.name}`);
    for (const f of d.findings) lines.push(`          ${f}`);
  }
  for (const s of c.sources) lines.push(`  SOURCE  ${s.name}: ${s.a} in A, ${s.b} in B`);
  for (const name of c.onlyA) lines.push(`  ONLY-A  ${name}`);
  for (const name of c.onlyB) lines.push(`  ONLY-B  ${name}`);
  if (c.identical) {
    lines.push(`IDENTICAL — ${c.recipes} recipe(s): every exit code, survey, DEFORM block and A39 line equal${c.sources.length === 0 ? '' : `; ${c.sources.length} row(s) surveyed through a different poser on each side`}`);
  } else {
    const parts = [
      `${c.differ.length} of ${c.recipes} shared recipe(s) differ${c.differ.length > 0 ? ` (${c.differ.map((d) => d.name).join(', ')})` : ''}`,
      ...(c.onlyA.length > 0 ? [`${c.onlyA.length} only in A`] : []),
      ...(c.onlyB.length > 0 ? [`${c.onlyB.length} only in B`] : []),
    ];
    lines.push(`DIFF — ${parts.join('; ')}`);
  }
  return lines;
}
