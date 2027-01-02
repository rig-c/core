import { UNIT_PEAKS_TAKEN, type RunState } from './run-tally.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { SUPPLIERS, type SupplierMark, type SupplierDelta } from '../support/supplier-journal.ts';
import { SEEDED_DRAWS } from '../support/seeded-draws.ts';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runCoreSuite } from '../suites/core.ts';
import { coreUnitLists, coreUnitNames, type CoreUnitChild, type CoreUnitInput, type CoreUnitName, type CoreUnitResult } from '../support/core-unit.ts';
import { PROCESS_RESOURCE_USAGE, maxRssScale } from './parallel.ts';
import { CORE_CORPUS_CASES } from './core-units/corpus-helpers.ts';
import { sameLeaves, unitValues, type SelftestUnitSpec } from './core-units/unit-runner.ts';

export {
  ADDITIVE_SEED_ATLAS,
  BONE_POSER_MODULE,
  CORE_CORPUS_CASES,
  LATER_KINDS,
  LATER_WORDS,
  NOSKIN_SEED_ATLAS,
  ROW_FORMING,
  TRANSCRIPTION_CLAIMS,
  WALK_MODULES,
  coreCorpusReading,
  coreSuiteSourcePlant,
  corpusCaseVerdict,
  corpusControlOrder,
  corpusHoleLines,
  findTallySuiteFunction,
} from './core-units/corpus-helpers.ts';
export { inUnits, sameLeaves, selftestUnitWork, unitValues, type SelftestUnitSpec } from './core-units/unit-runner.ts';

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
