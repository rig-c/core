import { probeDetail } from '../../support/report.ts';
import { codeOnly } from '../../support/code-only.ts';
import { specifiersOf, srcPopulation } from '../../support/core-source-scan.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { modelInputOf, threadedModel } from '../../support/supplier-journal.ts';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { ASSERTION_NAMES, validate as validateOverSpine, VALIDATE_PROFILES, type ValidateInput } from '../../../src/validate.ts';
import { MOVED_ASSERTIONS, validateModel } from '../../../src/assertions/model/index.ts';
import { checkSource, validateSourceWithBodies, assertionsBehindTheRoundTrip, subjectQuantifiedAssertions } from '../../support/validator-source-probes.ts';
import type { Say } from './verdict-lines.ts';
import type { SupplierFixture } from './fixture-builds.ts';

/**
 * The tree rule for the model side: every file under `src/assertions/` — the
 * bodies, the fact interfaces, the harness and the model's suppliers — and
 * every module those reach by a value import, the two outside `src/` that
 * `src/` reaches included, names no spine-core module; a file under
 * `src/assertions/` does not name it even for a type, so no fact is typed by a
 * runtime class. Comments are not code (`codeOnly`). Returns the problems and
 * the modules reached outside the directory.
 */
function verdictSideProblems(population: ReadonlyMap<string, string>, root: string): { problems: string[]; reached: string[] } {
  const problems: string[] = [];
  const seeds = [...population.keys()].filter((p) => p.startsWith('src/assertions/')).sort();
  const seen = new Set<string>();
  const queue = [...seeds];
  while (queue.length > 0) {
    const rel = queue.shift() as string;
    if (seen.has(rel)) continue;
    seen.add(rel);
    // A module outside src/ that src/ reaches — `tools/plate.ts`, `tools/font5x7.ts` (CLAUDE.md) — is read off the disk and followed too.
    const text = population.get(rel) ?? (existsSync(join(root, rel)) ? readFileSync(join(root, rel), 'utf8') : undefined);
    if (text === undefined) {
      problems.push(`${rel} is reached from src/assertions/ and is not on the disk`);
      continue;
    }
    const inSide = rel.startsWith('src/assertions/');
    for (const { spec, typeOnly } of specifiersOf(codeOnly(text))) {
      if (/^@esotericsoftware\/spine-core(\/|$)/.test(spec) && (inSide || !typeOnly)) problems.push(`${rel} imports "${spec}"${inSide ? '' : ', and src/assertions/ reaches it'}`);
      if (!spec.startsWith('.') || typeOnly) continue;
      queue.push(join(dirname(rel), spec).split('\\').join('/'));
    }
  }
  if (seeds.length === 0) problems.push('no file under src/assertions/ was read, so the rule held nothing');
  return { problems, reached: [...seen].filter((p) => !p.startsWith('src/assertions/')).sort() };
}

/** The codes `validate()` checks, each where its first `check` call stands in the source — the order its report lists them in. */
function checkCallOrder(source: string): string[] {
  const order: string[] = [];
  for (const m of source.matchAll(/check\('(A\d\d_[A-Z0-9_]+)'/g)) if (!order.includes(m[1])) order.push(m[1]);
  return order;
}

/** The first row of `registry` that stands before a row `order` puts ahead of it, named; `null` when every row follows `order`. */
function rowOutOfOrder(registry: readonly string[], order: readonly string[]): string | null {
  for (let i = 1; i < registry.length; i++) {
    if (order.indexOf(registry[i]) < order.indexOf(registry[i - 1])) return `row ${i} ${registry[i]} stands after ${registry[i - 1]}, which validate() checks later`;
  }
  return null;
}

// VF01: the model side reaches nothing from spine-core
export function checkModelSideImports(say: Say, root: string): void {
  const population = srcPopulation(root);
  const live = verdictSideProblems(population, root);
  const probes = [...live.problems];
  const sideFiles = [...population.keys()].filter((p) => p.startsWith('src/assertions/'));
  const plants: Array<[string, string, string, boolean]> = [
    ['a body importing the module that owns the round trip', 'src/assertions/bodies/a03.ts', "\nimport { validate } from '../../validate.ts';\n", true],
    ['a fact interface typed by a runtime class', 'src/assertions/facts/skin_entries.ts', "\nimport type { RegionAttachment } from '@esotericsoftware/spine-core';\n", true],
    ['a supplier importing the runtime late', 'src/assertions/model/slot_colour.ts', "\nconst late = import('@esotericsoftware/spine-core');\n", true],
    ['a supplier reaching a module that links the runtime', 'src/assertions/model/atlas_pages.ts', "\nimport { renderBuild } from '../../render.ts';\n", true],
    ['the runtime named in a comment', 'src/assertions/harness.ts', "\n// not '@esotericsoftware/spine-core'\n", false],
  ];
  for (const [label, file, line, fires] of plants) {
    const planted = new Map(population);
    planted.set(file, `${population.get(file) ?? ''}${line}`);
    const raised = verdictSideProblems(planted, root).problems.length - live.problems.length;
    if (fires ? raised < 1 : raised !== 0) probes.push(`${label}: ${raised} problem(s) raised`);
  }
  const held = probes.length === 0;
  say(
    'VF01_THE_MOVED_BODIES_AND_THE_MODEL_SIDE_REACH_NOTHING_FROM_SPINE_CORE',
    held,
    probeDetail(
      held,
      probes,
      `${sideFiles.length} file(s) under src/assertions/, read off the disk, and the ${live.reached.length} module(s) they reach by value ` +
        `[${live.reached.join(', ')}]: no import of the runtime package, and none of them a module that links it; ${plants.length - 1} plants each raise a problem and the runtime named in a comment raises none`,
    ),
    'issue #1025: a body written once against facts is the same body on both sides only while the side that has no runtime ' +
      'can load it. CUR07 counts the files directly in src/ that link spine-core through git, so it sees neither this ' +
      'directory nor an uncommitted file, and CO04 follows the core only; this follows src/assertions/ off the disk',
  );
}

// VF08: the roster scans read the moved bodies where their checks call them
export function checkValidatorRoster(say: Say, root: string, codes: readonly string[]): void {
  const probes: string[] = [];
  const file = checkSource(root);
  const view = validateSourceWithBodies(root);
  const inView = subjectQuantifiedAssertions(view);
  const inFile = subjectQuantifiedAssertions(file);
  const behindView = assertionsBehindTheRoundTrip(view);
  const behindFile = assertionsBehindTheRoundTrip(file);
  const recovered = codes.filter((code) => (inView.includes(code) && !inFile.includes(code)) || (behindView.includes(code) && !behindFile.includes(code)));
  for (const code of ['A17_ATLAS_PAGE_FILES_EXIST', 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG', 'A19_OVERLAY_PNGS_HAVE_ALPHA']) {
    if (!behindView.includes(code)) probes.push(`${code}, whose body opens on \`if (!atlas)\`, is not behind the round trip in the view`);
  }
  for (const code of ['A03_REGION_WIDTH_HEIGHT_FINITE', 'A17_ATLAS_PAGE_FILES_EXIST', 'A45_SEPARABLE_COLOR_TIMELINES_OWN_THEIR_CHANNELS_AND_POSE_AS_WRITTEN', 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG', 'A08_REGION_NAMES_MATCH_ATTACHMENTS', 'A13_MESH_BUDGET', 'A22_MESH_UVS_IN_UNIT_RANGE', 'A38_SKIN_MEMBERS_ARE_SKIN_REQUIRED']) {
    if (!inView.includes(code)) probes.push(`${code} iterates over its subject and is not in the view's quantified roster`);
  }
  const plantRoot = mkdtempSync(join(harnessTemp(), 'rigc-vf08-'));
  mkdirSync(join(plantRoot, 'src', 'assertions', 'bodies'), { recursive: true });
  mkdirSync(join(plantRoot, 'src', 'validate', 'checks'), { recursive: true });
  writeFileSync(join(plantRoot, 'src', 'validate', 'checks.ts'), "import { runProbeChecks } from './checks/probe.ts';\n  runProbeChecks();\n");
  writeFileSync(join(plantRoot, 'src', 'validate', 'checks', 'probe.ts'), "  check('A03_REGION_WIDTH_HEIGHT_FINITE', () => vfNoSuchBody(verdicts, facts));\n");
  let refusal = '';
  try {
    validateSourceWithBodies(plantRoot);
  } catch (err) {
    refusal = (err as Error).message;
  }
  rmSync(plantRoot, { recursive: true, force: true });
  if (!refusal.includes('vfNoSuchBody')) probes.push(`a check delegating to a body no file exports read ${refusal === '' ? 'as a body with nothing in it' : JSON.stringify(refusal)}`);
  const held = probes.length === 0;
  say(
    'VF08_THE_ROSTER_SCANS_READ_EACH_MOVED_BODY_WHERE_ITS_CHECK_CALLS_IT',
    held,
    probeDetail(
      held,
      probes,
      `read off the check phases alone the scans lose [${recovered.join(', ')}]; with each body put back where its check calls it, ` +
        `${behindView.length} rule(s) sit behind the round trip and ${inView.length} quantify over a subject, as before the move; a check calling a body no file exports is refused by name`,
    ),
    'S09 and S48 derive their rosters from validate()\'s text, and a body that moved out of the file is still a body of validate(): read ' +
      'without the bodies, both printed different figures and S50 went red on the first cut',
  );
}

// VF16: the registry stands in validate()'s report order (issue #1054)
export function checkRegistryOrder(say: Say, root: string, fixtures: readonly SupplierFixture[]): void {
  const probes: string[] = [];
  const registry = MOVED_ASSERTIONS.map((m) => m.code);
  const reportOrder = checkCallOrder(checkSource(root));
  const absent = ASSERTION_NAMES.filter((code) => !reportOrder.includes(code));
  if (absent.length > 0) probes.push(`[${absent.join(', ')}] stand in the registry and in no check call of validate()`);
  const misplaced = rowOutOfOrder(registry, reportOrder);
  if (misplaced !== null) probes.push(misplaced);
  // What a report prints, on both sides: each bucket's moved codes in one order, on the fixtures' own calls under both profiles.
  let buckets = 0;
  for (const { opts, result } of fixtures) {
    const modelText = threadedModel(result, result.atlasText) ?? '';
    for (const profile of VALIDATE_PROFILES) {
      const input: ValidateInput = { skeletonText: result.skeletonText, atlasText: result.atlasText, atlasDir: opts.outDir, declaredDurations: result.declaredDurations, rig: result.rig, profile };
      const spineReport = validateOverSpine(input);
      const modelReport = validateModel(modelInputOf(input, modelText));
      const moved = (codes: readonly string[]): string => [...new Set(codes.filter((code) => registry.includes(code)))].join(' ');
      const pairs: Array<[string, readonly string[], readonly string[]]> = [
        ['PASS', spineReport.passed, modelReport.passed],
        ['SKIP', spineReport.skipped.map((k) => k.assertion), modelReport.skipped.map((k) => k.assertion)],
        ['PROF', spineReport.profileSkipped.map((k) => k.assertion), modelReport.profileSkipped.map((k) => k.assertion)],
        ['FAIL', spineReport.failures.map((f) => f.assertion), modelReport.failures.map((f) => f.assertion)],
      ];
      for (const [bucket, a, b] of pairs) {
        buckets++;
        if (moved(a) !== moved(b)) probes.push(`${opts.rigPath} [${profile}] ${bucket}: validate() prints [${moved(a)}], the model side [${moved(b)}]`);
      }
    }
  }
  // The plant: two neighbouring rows swapped is named by the row that moved.
  const swapped = [...registry];
  const at = Math.floor(swapped.length / 2);
  [swapped[at - 1], swapped[at]] = [swapped[at], swapped[at - 1]];
  const planted = rowOutOfOrder(swapped, reportOrder);
  if (planted === null || !planted.includes(swapped[at])) probes.push(`a registry with rows ${at - 1} and ${at} swapped read ${JSON.stringify(planted)}`);
  const held = probes.length === 0;
  say(
    'VF16_THE_MOVED_ASSERTIONS_STAND_IN_VALIDATES_REPORT_ORDER_AND_A_ROW_OUT_OF_IT_IS_NAMED',
    held,
    probeDetail(
      held,
      probes,
      `the ${registry.length} row(s) stand in the order validate()'s check calls stand in (${reportOrder.length} codes read off the check phases); ` +
        `on the fixtures' own calls under both profiles, ${buckets} report bucket(s) list the moved codes in one order on both sides; two neighbouring rows swapped are named: ${JSON.stringify(planted)}`,
    ),
    'issue #1054: the seven cuts of #1025 appended their rows in landing order, so a model-side report listed its lines in another order than the round trip\'s — invisible to a comparison per code, and the first thing a reader of the two reports side by side sees',
  );
}
