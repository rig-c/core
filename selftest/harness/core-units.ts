import { UNIT_PEAKS_TAKEN, type RunState } from './run-tally.ts';
import { type AllocateUnitSpec } from './unit-probe.ts';
import { anchorRowOf, type AnchorRow, type AnchorUnitSpec } from '../suites/packer.ts';
import { type MeshCompareUnitSpec } from '../suites/mesh-compare.ts';
import { type TallyHarnessSources } from '../support/harness-sources.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { SUPPLIERS, type SupplierMark, type SupplierDelta } from '../support/supplier-journal.ts';
import { SEEDED_DRAWS } from '../support/seeded-draws.ts';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript-api';
import { CORE_CONSTRAINT_KINDS } from '../../src/core/index.ts';
import { ADMITTED_CONSTRAINT_KINDS } from '../../src/core/constraints.ts';
import { runCoreSuite, type CorpusCaseVerdict } from '../suites/core.ts';
import { coreUnitLists, coreUnitNames, type CoreUnitChild, type CoreUnitInput, type CoreUnitName, type CoreUnitResult } from '../support/core-unit.ts';
import { ROOT } from '../support/root.ts';
import { inParallel, PROCESS_RESOURCE_USAGE, maxRssScale } from './parallel.ts';

/** Find the unique declaration and its source, including a suite moved out of the runner. */
export function findTallySuiteFunction(sources: TallyHarnessSources, name: string): ts.FunctionDeclaration | undefined {
  let found: ts.FunctionDeclaration | undefined;
  for (const [path, text] of sources) {
    if (!text.includes(name)) continue;
    const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    for (const statement of tree.statements) {
      if (!ts.isFunctionDeclaration(statement) || statement.name?.text !== name || statement.body === undefined) continue;
      if (found !== undefined) return undefined;
      found = statement;
    }
  }
  return found;
}

/** The work a unit process can be handed (issues #1128, #1133): its kind and its input, both values. */
export type SelftestUnitSpec =
  | AnchorUnitSpec
  | AllocateUnitSpec
  | { kind: 'core'; input: CoreUnitInput }
  | { kind: 'core-worker'; dir: string; shared: CoreUnitInput; units: CoreUnitName[] }
  | MeshCompareUnitSpec;

/** A unit's work, run in whichever process holds it — the one function both paths call. */
export function selftestUnitWork(spec: AnchorUnitSpec): AnchorRow {
  if (spec.kind === 'anchor-row') return anchorRowOf(spec.set, spec.pageEdges);
  throw new Error(`selftest --unit: unknown unit kind ${JSON.stringify((spec as { kind?: unknown }).kind)}`);
}

/**
 * Run in-process JS units through `inParallel` (issue #1128): each spec is
 * written as JSON, a `bun selftest.ts --unit <spec> <out>` process runs
 * `selftestUnitWork` over it and writes its value as JSON, and the values come
 * back in the specs' order. `--jobs 1` runs every unit in this process instead
 * — the run as it was before the flag.
 *
 * ⚠️ A process rather than a `Worker`: a worker would load this file to reach
 * the runner's unit dispatch, and loading it runs `main`; a process is told by
 * `--unit` to run one unit instead. What crosses is JSON both ways, so the
 * input has to be values: no `-0`, `NaN` or `Infinity` (JSON spells them `0`,
 * `null`, `null`) — `PK105` holds a unit's answer equal to this process's on
 * the same rows, which is where such a value would show.
 */
export function inUnits(specs: readonly AnchorUnitSpec[], jobs: number): AnchorRow[] {
  if (jobs === 1) return specs.map((spec) => selftestUnitWork(spec));
  return unitValues(specs, jobs) as AnchorRow[];
}

/** What the suite line calls a `--unit` process when it is the heaviest (issue #1143): the work it was handed, never the spec file's temp path. */
function unitSpecLabel(spec: SelftestUnitSpec, k: number, of: number): string {
  if (spec.kind === 'anchor-row') return `anchor row ${spec.set.name}/${spec.pageEdges}`;
  if (spec.kind === 'core') return `core unit ${spec.input.unit}`;
  if (spec.kind === 'core-worker') return `core worker ${k + 1} of ${of}`;
  if (spec.kind === 'mesh-compare') return `mesh-compare unit ${spec.unit}`;
  return spec.label;
}

/**
 * The process half of `inUnits` (issues #1128, #1133): each spec run by a
 * `bun selftest.ts --unit` process through `inParallel`, up to `jobs` at once
 * — one after another at `jobs` 1 — and the values they wrote, in the specs'
 * order, as JSON read them.
 */
export function unitValues(specs: readonly SelftestUnitSpec[], jobs: number): unknown[] {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-selftest-unit-specs-'));
  try {
    const files = specs.map((spec, k) => {
      const input = join(dir, `unit-${k}.json`);
      writeFileSync(input, JSON.stringify(spec));
      return { input, output: join(dir, `unit-${k}.out.json`) };
    });
    const runs = inParallel(
      files.map((f, k) => ({ argv: [process.execPath, 'selftest.ts', '--unit', f.input, f.output], cwd: ROOT, label: unitSpecLabel(specs[k], k, specs.length) })),
      jobs,
    );
    return runs.map((run, k) => {
      if (run.status !== 0 || !existsSync(files[k].output)) {
        throw new Error(`selftest --unit: unit ${k} (${specs[k].kind}) exited ${String(run.status)} and wrote ${existsSync(files[k].output) ? 'its value' : 'nothing'}: ${run.stderr.trim().slice(0, 400)}`);
      }
      return JSON.parse(readFileSync(files[k].output, 'utf8')) as unknown;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The constraint kinds no cut of construct 5 poses yet — what a skipped row names. */
export const LATER_KINDS: readonly string[] = CORE_CONSTRAINT_KINDS.filter((k) => !ADMITTED_CONSTRAINT_KINDS.includes(k));
/** How a detail names what a skipped row declares: the later kinds, or that none is left (since issue #938's path cut, every kind is posed). */
export const LATER_WORDS = LATER_KINDS.length === 0 ? 'a constraint of a later kind (none is left)' : `a ${LATER_KINDS.join(', ')} constraint`;

/**
 * What a core-suite control holding a corpus floor prints (issue #1004).
 *
 * Two states used to print the same FAIL: a corpus that is on the machine and
 * reaches nothing — a fault of the tree, since a construct no row uses is never
 * a pass — and a corpus that is not on the machine at all, which is the run's
 * state and which every other corpus suite reports as a HOLE by name. So the
 * verdict reads WHO is absent: a HOLE only when the corpus is (`hole` is the
 * note `treeRecipes` wrote) and every unmet probe is a floor only a corpus row
 * can clear. A floor unmet with the corpus present is a FAIL, and so is any
 * other probe whatever the corpus — a gallery row that reads DIFF is a fault on
 * every machine.
 */
export function corpusCaseVerdict(probes: readonly string[], floors: ReadonlySet<string>, hole: string | null): CorpusCaseVerdict {
  if (probes.length === 0) return 'PASS';
  return hole !== null && probes.every((probe) => floors.has(probe)) ? 'HOLE' : 'FAIL';
}

/** The lines a core control prints for a HOLE: a `SKIP` gutter, never PASS or FAIL, then each floor and the sentence every corpus suite prints. */
export function corpusHoleLines(name: string, probes: readonly string[]): string[] {
  return [
    `  SKIP  ${name}: not measured — every probe it left unmet needs a corpus row, and the example corpus is not on this machine`,
    ...probes.map((probe) => `          ${probe}`),
    '          run `bun run fetch-examples` and re-run this suite.',
    '          ⚠️ This is a HOLE in this run, not a pass — the gallery rows alone cannot reach what this control holds a corpus row to.',
  ];
}

/**
 * Every core control that went through `sayCorpus` in this run, with its verdict and whether the core suite found
 * the corpus absent — what `TY22` reads of the run it is part of. Recorded rather than re-read off the disk, so
 * `TY22` builds no path under `examples/` and does not enrol its own suite as a corpus reader in `TY20`.
 */
export const CORE_CORPUS_CASES: Array<{ name: string; verdict: CorpusCaseVerdict; absent: boolean }> = [];

/** The functions that form the oracle's bone rows (`CO62`): `stepRows` rounds them, the two exports hand them out. */
export const ROW_FORMING = new Set(['stepRows', 'posedBoneWorld', 'posedBoneRows']);
/** The modules a walk — batch, scan or live — steps through past its timelines (`CO62`). */
export const WALK_MODULES = new Set(['src/core/raw.ts', 'src/core/track.ts', 'src/core/tracks.ts']);
/** The module the walk's bone poser lives in, and the sample's (`CO62`). */
export const BONE_POSER_MODULE = 'src/core/animation.ts';

/**
 * The phrasings issue #1015's sixteen used to say a routine here copies a
 * runtime routine. A participle after an article ("a transcribed name") is an
 * adjective on a noun, not a claim about code, and is left out.
 */
export const TRANSCRIPTION_CLAIMS: ReadonlyArray<RegExp> = [
  /(?<!\b(?:[Aa]n?|[Tt]he) )\b(?:[Tt]ranscrib(?:e|es|ed|ing)|TRANSCRIB(?:E|ES|ED|ING))\b/,
  /\b[Aa] transcription of\b/,
  /\bwritten (?:straight )?off\b/i,
  /\bline for line\b/i,
  /\bterm for term\b/i,
  /\bmirrors\b[^.]*\bexactly\b/i,
  /\bthe runtime's own predicate\b/i,
];

/** The seeded skeleton's one atlas page: a region per attachment, a frame per step of the series. */
export const ADDITIVE_SEED_ATLAS = ['seed.png', 'size: 256, 256', 'filter: Linear, Linear', ...['ra', 'rb', 'mm', 'mw', 'rn', 'rc', 'sq_0', 'sq_1', 'sq_2', 'mm2', 'mk'].flatMap((name, i) => [name, `bounds: ${20 * i}, 0, 20, 20`]), ''].join('\n');

// ---------------------------------------------------------------------------
// no skin set (issue #1051) — CO29, CO30
// ---------------------------------------------------------------------------

// Its own statements, so the section lands as one hunk.

/** The seeded no-skin skeletons' one atlas page: ten 20-pixel regions. */
export const NOSKIN_SEED_ATLAS = ['noskin.png', 'size: 200, 20', 'filter: Linear, Linear', ...Array.from({ length: 10 }, (_v, i) => [`r${i}`, `bounds: ${20 * i}, 0, 20, 20`]).flat(), ''].join('\n');

// ---------------------------------------------------------------------------
// core's units (issue #1133) — the posing-heavy controls run up to --jobs at once
// ---------------------------------------------------------------------------

/**
 * The `core` controls that run as units at `--jobs` above 1 (issue #1133), in
 * the order the suite prints them. A name joined by `+` is a group: controls
 * that read the same suite-level objects — a population built once above the
 * first, its clean walks, its spine-core dumps — so they run in one process,
 * the objects built there and nowhere else.
 *
 * ⚡ Chosen by measurement, not by family: each holds at least half a second
 * of the suite on its own (or as its group) and reads nothing a control kept
 * in the parent writes. Kept in the parent, and why:
 * - every control that READS one of `CORE_UNIT_LISTS` (CC11, CQ11, CK11, CP11,
 *   CD12, CR10, CR11, CR13, CR14, CR15, CR16) — the list at its position is
 *   what every control above it pushed, which no unit can know when the batch
 *   starts;
 * - every control above the corpus build (CO01–CO05, CO21–CO24): the batch
 *   starts once the build its units read exists;
 * - the rest, which are cheaper than a unit process's own load.
 *
 * 🔒 Whatever `--jobs`, the suite prints the same text and leaves the same run
 * state: a unit prints nothing to this process, and the parent prints each
 * unit's lines and applies its shares at that control's own position, in the
 * sequential order (`unit` in `runCoreSuite`). `CO41` holds the lines, `CO42`
 * the corpus cases' order.
 */
export const CORE_UNITS = coreUnitNames();
/**
 * The order a batch's workers claim units in (`coreUnitBatch`): heaviest first,
 * by each unit's seconds in the suite's own process, measured 2026-10-04 on
 * one machine. Scheduling only — a stale order moves when a unit finishes and
 * never what the suite prints (`CO41`) — and `CO41` holds it to be `CORE_UNITS`
 * exactly, each once.
 */
export const CORE_UNITS_HEAVIEST_FIRST: CoreUnitName[] = [
  'CO31+CO32', 'CO25+CO26', 'CO27', 'CD11', 'CO08', 'CO29+CO30', 'CA08', 'CU04', 'CR06', 'CD06', 'CK09', 'CO14',
  'CO18', 'CL04', 'CA06', 'CP10', 'CY01', 'CC10', 'CK15', 'CO19', 'CC13', 'CR12', 'CC09', 'CK07', 'CQ10', 'CO53+CO54+CO55', 'CO56+CO57', 'CO64',
];

/**
 * The suite-local lists of probe documents controls push onto and later
 * controls read (`drewTheSame`, the HOLE coverage). A unit's pushes are one of
 * its shares: handed back as strings and appended at its position.
 */
export const CORE_UNIT_LISTS = coreUnitLists();
/** One core unit's work, in whichever process holds it: the suite run for that unit alone. */
export function coreUnitWork(input: CoreUnitInput): CoreUnitResult {
  const child: CoreUnitChild = { input, result: null };
  runCoreSuite(child);
  if (child.result === null) throw new Error(`selftest --unit: the core suite reached no unit named ${JSON.stringify(input.unit)}`);
  return child.result;
}

/**
 * Every leaf where `x` and `y` differ by `Object.is`, by path — PK105's
 * comparison, at module level so a batch can hold its input to the trip: a
 * value JSON flattens (`-0`, `NaN`, `±Infinity`, `undefined` in an array)
 * would reach the unit as another value and the unit would print a verdict
 * about another input.
 */
export function sameLeaves(x: unknown, y: unknown, at: string, out: string[] = []): string[] {
  if (typeof x === 'object' && x !== null && typeof y === 'object' && y !== null) {
    const keys = [...new Set([...Object.keys(x), ...Object.keys(y)])].sort();
    for (const key of keys) sameLeaves((x as Record<string, unknown>)[key], (y as Record<string, unknown>)[key], `${at}.${key}`, out);
  } else if (!Object.is(x, y)) {
    const spell = (v: unknown): string => (Object.is(v, -0) ? '-0' : String(v));
    out.push(`${at}: ${spell(x)} against ${spell(y)}`);
  }
  return out;
}

/**
 * The core units `inputs` names, run in `--unit` processes, and their results
 * in the inputs' order (issue #1133). Refuses by name an input JSON would not
 * carry back as itself.
 *
 * `jobs` 1 is one process per unit, one after another — what `CO41` holds a
 * unit's lines against. Above it, `min(jobs, units)` workers run at once
 * through `inParallel`, each claiming the next unclaimed unit, heaviest first
 * (`CORE_UNITS_HEAVIEST_FIRST`), until none is left — so a lane is busy until
 * the batch is done, whichever units are heavy on the machine that runs it.
 *
 * ⚡ Why a worker takes several units rather than a process per unit, measured
 * on one shared machine: a unit is slower out of the suite's process than in
 * it — CO08 alone in a fresh process took 6.4–6.9 s, the same control in place
 * 4.1 s — so a process per unit pays that on every unit, and a worker pays it
 * on fewer. Even in a worker a unit ran 1.3–2.4 times its seconds in place
 * (116 s of units against 70 s, the same 25 units, adjacent runs).
 *
 * 🔒 Which worker ran a unit decides nothing it hands back: each unit is the
 * suite run anew for that unit alone (`coreUnitWork`), its shares taken as the
 * difference across it, so a unit sharing a process with another reads what
 * it reads alone — `CO41` compares a unit run alone to the batch's, to every
 * leaf. With `RIGC_UNIT_PEAKS` each unit's seconds and its worker's peak RSS
 * after it are appended to that file, beside the workers' own lines.
 *
 * 🧹 Nor its memory (issue #1394): a worker collects its heap after every
 * unit (`coreUnitWorker`), so the garbage one unit leaves is reused by the
 * next rather than stacked under it. Without that a worker's peak — the figure
 * `TY40` holds — was the sum of whatever its claims happened to leave
 * uncollected, and the claims follow the clock: on one linux machine at
 * `--jobs 4`, the same tree read 705–981 MB over five runs with nothing else
 * on it and 765–877 over five run five at once, the top set each time by
 * whichever worker drew `CD06` beside a run of lighter units (the reading
 * after `CC09` alone moved +10 MB in one run and +126 in another). Collected,
 * the same ten read 674–797 and 688–732: the figure is the heaviest unit's
 * own (`CO25+CO26`, a worker to itself, or `CD06`). What a unit RETAINS is not
 * garbage and still stacks — that is the growth the ceiling is for: 250 MiB
 * held past `CD06`, planted by hand, read 1,111 MB alone and 1,096 and 1,228
 * beside four other runs, red each time against the same bound.
 */
export function coreUnitBatch(inputs: readonly CoreUnitInput[], jobs: number): CoreUnitResult[] {
  for (const input of inputs.slice(0, 1)) {
    const faults = sameLeaves(input, JSON.parse(JSON.stringify(input)) as unknown, 'input');
    if (faults.length > 0) throw new Error(`a core unit's input does not survive JSON, so a unit would read another value: ${faults.slice(0, 5).join('; ')}`);
  }
  if (jobs === 1 || inputs.length <= 1) return unitValues(inputs.map((input): SelftestUnitSpec => ({ kind: 'core', input })), 1) as CoreUnitResult[];
  const names = inputs.map((input) => input.unit);
  const claimOrder = CORE_UNITS_HEAVIEST_FIRST.filter((name) => names.includes(name));
  for (const name of names) if (!claimOrder.includes(name)) claimOrder.push(name);
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-selftest-core-units-'));
  try {
    const worker: SelftestUnitSpec = { kind: 'core-worker', dir, shared: inputs[0], units: claimOrder };
    const taken = UNIT_PEAKS_TAKEN.length;
    const workers = unitValues(Array.from({ length: Math.min(jobs, inputs.length) }, () => worker), jobs) as CoreWorkerRun[][];
    // Issue #1143: a worker is the child the driver measured, and what the
    // suite line should name is the core unit, so each worker's peak is
    // renamed for the unit it was running when its own peak was first reached
    // — the reading after which it never rose again. That names where the
    // mark was SET; the units before it contributed what the worker kept.
    workers.forEach((runs, w) => {
      const label = `core worker ${w + 1} of ${workers.length}`;
      const peak = UNIT_PEAKS_TAKEN.slice(taken).find((p) => p.label === label);
      const read = runs.filter((run): run is CoreWorkerRun & { maxRss: number } => run.maxRss !== null);
      const top = Math.max(0, ...read.map((run) => run.maxRss));
      const setter = read.find((run) => run.maxRss === top);
      if (peak !== undefined && setter !== undefined) peak.label = `${setter.unit} in ${label}`;
    });
    const peaks = process.env.RIGC_UNIT_PEAKS;
    if (peaks !== undefined && peaks !== '') {
      workers.forEach((runs, w) => {
        for (const run of runs) appendFileSync(peaks, `${JSON.stringify({ jobs, worker: w, of: workers.length, unit: run.unit, maxRss: run.maxRss, seconds: run.seconds })}\n`);
      });
    }
    return names.map((name) => {
      const path = join(dir, `result-${name}.json`);
      if (!existsSync(path)) throw new Error(`selftest --unit: no core worker handed back unit ${name}`);
      return JSON.parse(readFileSync(path, 'utf8')) as CoreUnitResult;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** What a core worker ran: each unit it claimed, its seconds, and the worker's peak RSS after it, in bytes (`null` where `maxRssScale` could not read the unit). */
interface CoreWorkerRun {
  unit: CoreUnitName;
  seconds: number;
  maxRss: number | null;
}

/** One worker of a core batch (issue #1133): it claims units in `units`' order until none is left, and writes each one's result beside the claims. */
export function coreUnitWorker(spec: { dir: string; shared: CoreUnitInput; units: CoreUnitName[] }): CoreWorkerRun[] {
  const ran: CoreWorkerRun[] = [];
  for (const name of spec.units) {
    try {
      // The claim: created only if absent, so exactly one worker runs each unit.
      writeFileSync(join(spec.dir, `claim-${name}`), '', { flag: 'wx' });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw err;
    }
    const began = performance.now();
    const result = coreUnitWork({ ...spec.shared, unit: name });
    writeFileSync(join(spec.dir, `result-${name}.json`), JSON.stringify(result));
    // Issue #1394: the next unit starts on a collected heap, so this worker's peak is a unit's and not its claims' (see `coreUnitBatch`).
    Bun.gc(true);
    const raw = PROCESS_RESOURCE_USAGE === null ? null : PROCESS_RESOURCE_USAGE().maxRSS;
    const scale = raw === null ? null : maxRssScale(raw, process.memoryUsage().rss);
    ran.push({ unit: name, seconds: (performance.now() - began) / 1000, maxRss: raw === null || scale === null ? null : raw * scale });
  }
  return ran;
}

/** The order the corpus controls print in, read off `runCoreSuite`'s `sayCorpus` calls in source order (`CO42`). */
export function corpusControlOrder(sources: TallyHarnessSources): string[] {
  const fn = findTallySuiteFunction(sources, 'runCoreSuite');
  const names: string[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'sayCorpus' && n.arguments.length > 0 && ts.isStringLiteral(n.arguments[0])) names.push(n.arguments[0].text);
    ts.forEachChild(n, visit);
  };
  if (fn?.body !== undefined) visit(fn.body);
  return names;
}

/** Keep the runner fixed and vary only the module that owns the core suite. */
export function coreSuiteSourcePlant(body: string): TallyHarnessSources {
  return new Map([
    ['selftest.ts', "import { runCoreSuite } from './selftest/suites/core.ts';\nfunction main() { tally.of('core', runCoreSuite); }\n"],
    ['selftest/suites/core.ts', `export function runCoreSuite() {\n  {\n${body}\n  }\n}\n`],
  ]);
}

/** What `TY22`'s live half reads of the core's corpus cases: how many, and each verdict's count with the HOLEs named. */
export function coreCorpusReading(cases: ReadonlyArray<{ name: string; verdict: CorpusCaseVerdict }>): string {
  const holes = cases.filter((c) => c.verdict === 'HOLE').map((c) => c.name.split('_')[0]);
  return (
    `${cases.length} core control(s) hold a corpus floor, ` +
    `${cases.filter((c) => c.verdict === 'PASS').length} PASS, ${cases.filter((c) => c.verdict === 'FAIL').length} FAIL, ` +
    `${holes.length} HOLE${holes.length > 0 ? ` [${holes.join(', ')}]` : ''}`
  );
}

/**
 * The run states, each with the suite that reads it — read off the module's
 * own state rather than listed by suite, because the writers are every
 * population that draws, every core corpus control and every `validate` call.
 */
export function runStates(): RunState[] {
  const listShare = <T>(name: string, list: T[]): RunState => ({
    name,
    mark: () => list.length,
    since: (mark) => list.slice(mark as number),
    apply: (share) => {
      if (!Array.isArray(share)) throw new Error(`a shard record carries no "${name}" share`);
      list.push(...(share as T[]));
    },
  });
  return [
    // RG01 (`seeded-random`) reads every generator the run made and the draws it took.
    listShare('seeded-draws', SEEDED_DRAWS),
    // TY22's live half (`run-tally`) reads every core control's corpus verdict.
    listShare('core-corpus-cases', CORE_CORPUS_CASES),
    // `verdict-suppliers` reads what every `validate` call before it compared.
    {
      name: 'suppliers',
      mark: () => SUPPLIERS.journalMark(),
      since: (mark) => SUPPLIERS.journalSince(mark as SupplierMark),
      apply: (share) => {
        if (share === null || typeof share !== 'object') throw new Error('a shard record carries no "suppliers" share');
        SUPPLIERS.journalApply(share as SupplierDelta);
      },
    },
  ];
}
