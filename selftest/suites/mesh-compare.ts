import { probeDetail, reportCase } from '../support/report.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { stripFixtures, compareContext } from './mesh-compare/strip.ts';
import { runMotion } from './mesh-compare/motion.ts';
import { runRamp } from './mesh-compare/ramp.ts';
import { runBoundary } from './mesh-compare/boundary.ts';
import { runTriangulation } from './mesh-compare/triangulation.ts';
import { runAmplitude } from './mesh-compare/amplitude.ts';
import { runFloor } from './mesh-compare/floor.ts';
import { runSkinning } from './mesh-compare/skinning.ts';
import { runVeto } from './mesh-compare/veto.ts';
import { runEdgeSets } from './mesh-compare/edge-sets.ts';
import { runPhysics } from './mesh-compare/physics.ts';

// ---------------------------------------------------------------------------
// mesh compare — the motion section of mesh-quality-report/1 (issue #1230)
// ---------------------------------------------------------------------------
//
// Stage C1 of #1221: `compareMeshesInMotion` held to §3 of docs/MESH_REDUCTION.md
// — the comparison on the region UV square through rigc's core poser, the
// equality of every non-mesh input, the schedule and its roles, and the
// report's states. Every rig is compiled here by the tree's own compiler from a
// generated PLACEHOLDER plate (the `fixtures/public.ts` convention), in a temp
// directory of this run; every expected figure is derived from what the fixture
// planted — a vertex moved k px, a bone scaled by two declared factors, a bend
// that grows with time — never typed in.
//
// The authorisation (rig-parts#126, comment 6045645512) asks C1 to carry its
// own executable controls for UV carrier mapping, schedule identity and
// held-out separation, and report states; those are MQ35–MQ37, MQ22 and MQ42,
// and MQ10 and MQ15. Stage C2 adds the rest of the contract's motion controls —
// its MQ11–MQ13, MQ31 and MQ38 and the motion halves of its MQ19, MQ21 and MQ28 —
// printed as MQ56–MQ63, because those numbers are mesh-quality's or printed here
// already and a code names one control (TY17); docs/MESH_REDUCTION.md's control
// list maps each. MQ45 is not here: it is the install smoke's
// (`SMOKE_MESHCOMPARE_COMPARES_FROM_AN_INSTALL_WITH_NO_SPINE_CORE`), because only
// an install without spine-core can show the entry needs none.

// ---------------------------------------------------------------------------
// mesh-compare's units and replay order (issue #1300)
// ---------------------------------------------------------------------------

/**
 * The `mesh-compare` controls as units (issue #1300): each name is a
 * contiguous run of controls in the order the suite prints them, and above
 * `--jobs 1` each runs in a `--unit` process of its own, up to `--jobs` at
 * once, started at the top of the suite — every unit builds the fixtures it
 * reads in its own work directory and reads nothing another unit writes, which
 * is the condition `inParallel` cannot check and this list states.
 *
 * ⚡ Cut by measurement, not by family. On main at 43545f9 the suite was one
 * process of 120–186 s and the run's critical path: ten controls held 145 s of
 * it, and no repeated input explains that — instrumenting every reduction and
 * comparison the suite made found 411 calls, of which the unplanted, unobserved
 * calls repeating an earlier input came to about 6.5 s. What the ten share is a
 * fixture, not a run: each varies the policy, an opt-in, a plant or an
 * observer. So the cut is the units, and a control that reads a run another
 * unit also makes (MQ88's bisection, read again by MQ98 and MQ103) makes it
 * again in its own process.
 *
 * 📏 Measured after the cut, each pair on one machine, `--only mesh-compare
 * --jobs 4`: on Nova's WSL (linux, load under 2), two before/after pairs read
 * 94.8 and 75.7 s against 26.1 and 27.3 s, the process tree's peak 1.85 and
 * 1.10 GB against 0.74 and 1.00 GB (the largest unit, MQ99–MQ102, 0.72–0.98
 * GB) — for about a third more CPU, the setup the units each make again. On a
 * shared M4 (4 performance and 6 efficiency cores, load 5–15) three pairs read
 * a median of 132.1 s against 90.3 s: four lanes there are not four fast cores,
 * and the units' CPU came to 2.3 times the one process's.
 *
 * 🔒 Whatever `--jobs`, the suite prints the same text: a unit prints nothing
 * to this process, and the parent prints each unit's lines, adds its FAIL
 * count and applies its shares of the run state at that unit's own position,
 * in the sequential order (`unit` in `runMeshCompareSuite`). At `--jobs 1`
 * every unit runs in this process, in that order, as the suite did before.
 */
const MESH_COMPARE_UNITS = [
  'MQ55-MQ74',
  'MQ79-MQ80',
  'MQ85-MQ90',
  'MQ91-MQ95',
  'MQ96',
  'MQ97-MQ98',
  'MQ99-MQ102',
  'MQ103',
  'MQ104-MQ105',
  'MQ106-MQ108',
  'MQ109-MQ110',
  'MQ111-MQ115',
  'MQ144-MQ147',
  'MQ152',
  'MQ153',
  'MQ154',
  'MQ155',
  'MQ116-MQ133',
  'MQ134-MQ135',
  'MQ136-MQ137',
  'MQ138-MQ142',
  'MQ150',
  'MQ151',
  'MQ159-MQ161',
  'MQ178-MQ179',
] as const;
type MeshCompareUnitName = (typeof MESH_COMPARE_UNITS)[number];
export type MeshCompareUnitSpec = { kind: 'mesh-compare'; unit: MeshCompareUnitName };

interface MeshCompareDependencies {
  JOBS: number;
  unitValues: (specs: readonly MeshCompareUnitSpec[], jobs: number) => unknown[];
  runStates: () => Array<{ mark(): unknown; since(mark: unknown): unknown; apply(share: unknown): void }>;
}

/**
 * The order a batch starts the units in (issue #1300): heaviest first, by each
 * unit's seconds in a `--unit` process at `--jobs 4`, measured 2026-10-10 on
 * one machine (`RIGC_UNIT_PEAKS`). Scheduling
 * only — a stale order moves when a unit finishes and never what the suite
 * prints — and `meshCompareUnitBatch` refuses it unless it is
 * `MESH_COMPARE_UNITS` exactly, each once.
 */
const MESH_COMPARE_UNITS_HEAVIEST_FIRST: MeshCompareUnitName[] = [
  'MQ103',
  'MQ97-MQ98',
  'MQ134-MQ135',
  'MQ109-MQ110',
  'MQ85-MQ90',
  'MQ96',
  'MQ136-MQ137',
  'MQ99-MQ102',
  'MQ91-MQ95',
  'MQ138-MQ142',
  'MQ150',
  'MQ151',
  'MQ116-MQ133',
  'MQ106-MQ108',
  'MQ79-MQ80',
  'MQ104-MQ105',
  'MQ111-MQ115',
  'MQ144-MQ147',
  'MQ152',
  'MQ153',
  'MQ154',
  'MQ155',
  'MQ159-MQ161',
  'MQ55-MQ74',
  'MQ178-MQ179',
];

/** What a mesh-compare unit hands back: the lines its controls printed, exactly as they would have printed them, its FAIL count, and its shares of the run state (`runStates()`, in that order). */
interface MeshCompareUnitResult {
  unit: MeshCompareUnitName;
  lines: string[];
  bad: number;
  states: unknown[];
}

/** The suite run inside a unit's process: the unit it was handed, and where it leaves its result. */
interface MeshCompareChild {
  unit: MeshCompareUnitName;
  result: MeshCompareUnitResult | null;
}

/** One mesh-compare unit's work, in whichever process holds it: the suite run for that unit alone. */
export function meshCompareUnitWork(unit: MeshCompareUnitName, dependencies: MeshCompareDependencies): MeshCompareUnitResult {
  const child: MeshCompareChild = { unit, result: null };
  runMeshCompareSuite(dependencies, child);
  if (child.result === null) throw new Error(`selftest --unit: the mesh-compare suite reached no unit named ${JSON.stringify(unit)}`);
  return child.result;
}

/** Every unit run in `--unit` processes, up to `jobs` at once, heaviest first; their results by name. Refuses a start order that is not the unit list. */
function meshCompareUnitBatch(jobs: number, unitValues: MeshCompareDependencies['unitValues']): Map<MeshCompareUnitName, MeshCompareUnitResult> {
  const order = MESH_COMPARE_UNITS_HEAVIEST_FIRST;
  if (order.length !== MESH_COMPARE_UNITS.length || MESH_COMPARE_UNITS.some((u) => order.filter((o) => o === u).length !== 1)) {
    throw new Error(`MESH_COMPARE_UNITS_HEAVIEST_FIRST is not MESH_COMPARE_UNITS each once: [${order.join(', ')}] against [${MESH_COMPARE_UNITS.join(', ')}]`);
  }
  const values = unitValues(order.map((unit): MeshCompareUnitSpec => ({ kind: 'mesh-compare', unit })), jobs) as MeshCompareUnitResult[];
  const out = new Map<MeshCompareUnitName, MeshCompareUnitResult>();
  order.forEach((unit, k) => {
    if (values[k]?.unit !== unit) throw new Error(`selftest --unit: mesh-compare unit ${unit} handed back ${JSON.stringify(values[k]?.unit)}`);
    out.set(unit, values[k]);
  });
  return out;
}

export function runMeshCompareSuite({ JOBS, unitValues, runStates }: MeshCompareDependencies, child: MeshCompareChild | null = null): number {
  console.log('\n── mesh compare: the motion section of mesh-quality-report/1 — compareMeshesInMotion through the core poser (issue #1230) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-mesh-compare-'));
  const strip = stripFixtures(dir, say);
  const { mcGuard } = strip;

  // ⚡ Issue #1300: the units. Above `--jobs 1` every unit `MESH_COMPARE_UNITS` names runs in a `--unit` process, all
  // started here — no unit reads anything the suite builds above it, each builds its own fixtures in its own work
  // directory — in one batch the suite waits on. Each unit's lines and shares are then printed and applied at its own
  // position below (`unit`), so the log and the run state are what `--jobs 1` leaves. In a unit's own process (`child`)
  // this suite runs that unit alone: every other unit is skipped, and the unit's lines are taken, not printed. The
  // setup a unit reads is made on first read (`lazily`), so a process makes only what its unit reads.
  const batch = child === null && JOBS > 1 ? meshCompareUnitBatch(JOBS, unitValues) : null;
  /** The units this process printed from the batch, in the order it printed them. */
  const replayed: MeshCompareUnitName[] = [];
  /** Every unit this process reached, in the order it reached them, whatever it then did with each. */
  const reached: MeshCompareUnitName[] = [];
  /** Each unit's controls as this process was handed them, run or not — `MQ143` runs one again here. */
  const bodies = new Map<MeshCompareUnitName, () => void>();
  /** One unit's controls run here, under one guard named for the unit: a throw outside every control's own guard is that unit's failure, by name, at any `--jobs`. */
  const guardedUnit = (name: MeshCompareUnitName, body: () => void): void => mcGuard(name.replace('-', '_TO_'), body);
  /** Run one unit's controls in this process and take what they printed and left (a unit's own process). */
  const taken = (name: MeshCompareUnitName, body: () => void): MeshCompareUnitResult => {
    const print = console.log;
    const states = runStates();
    const marks = states.map((s) => s.mark());
    const badBefore = bad;
    const lines: string[] = [];
    console.log = (...args: unknown[]): void => {
      lines.push(args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' '));
    };
    try {
      guardedUnit(name, body);
    } finally {
      console.log = print;
    }
    return { unit: name, lines, bad: bad - badBefore, states: states.map((s, k) => s.since(marks[k])) };
  };
  /** Run one unit's controls, or print and apply what its process handed back, at their own position. */
  const unit = (name: MeshCompareUnitName, body: () => void): void => {
    reached.push(name);
    bodies.set(name, body);
    if (child !== null) {
      if (child.unit === name) child.result = taken(name, body);
      return;
    }
    if (batch === null) {
      guardedUnit(name, body);
      return;
    }
    const result = batch.get(name);
    if (result === undefined) throw new Error(`mesh-compare: no unit process handed back ${name}`);
    // The order one process makes them in: the shares, then the lines that report on them.
    runStates().forEach((s, k) => s.apply(result.states[k]));
    for (const line of result.lines) console.log(line);
    bad += result.bad;
    replayed.push(name);
  };
  const context = compareContext(strip, unit);
  runMotion(context);
  const ramp = runRamp(context);

  // --- MQ85–MQ90 (#1271): a traced boundary the reduction keeps beside an interior it empties ---------------------
  // The fixture is `abSource` / `abBuild` in `bean.ts`; docs/MESH_REDUCTION.md §8 carries what was measured on it. One fact
  // per code, every one read off runs made here: the strict reduction (MQ85–MQ87), the replay parts runs — a bisection
  // over `stopAfterAccepted` choosing on the `grid` frames, `irr` held out (MQ88) — a hand-built mesh over the same
  // boundary with fewer vertices than that replay (MQ89), and the deviation bound moved off the source's own sampling
  // tolerance (MQ90). Each predicate is also read on a run or a plant that must make it fire, named in its line: the
  // strict run's own counts against MQ90's, the art row that stops a run with the deviation bound out of reach, the
  // step after the bisection's, the source as a mesh with "fewer" vertices, a hull vertex pushed past the bound.
  mcGuard('MQ85 / MQ90', () => {
    const boundary = runBoundary(context, ramp);
    const policy = runTriangulation(context, ramp, boundary);
    runAmplitude(context, ramp, boundary, policy);
    runFloor(context, ramp, boundary, policy);
  });

  const skinning = runSkinning(context, ramp);
  runVeto(context, ramp, skinning);
  runEdgeSets(context, ramp);
  runPhysics(context);

  // --- MQ143 (#1300): a unit run in its own process hands back what it prints in this one -----------------------------
  // The units' claim is that `--jobs` decides where a unit runs and never what the suite prints. Held on one unit whose
  // lines carry no clock and whose controls leave no share of the run state (MQ104–MQ105): its controls run again here,
  // their lines taken rather than printed and their FAIL count taken back out, against what a `--unit` process ran for
  // it — the batch's at `--jobs` above 1, one more process at `--jobs 1`. Each plant is a process's result as a fault
  // in the hand-back would leave it: a line lost, the lines out of order, one FAIL more than it printed.
  if (child === null) {
    mcGuard('MQ143', () => {
      const name: MeshCompareUnitName = 'MQ104-MQ105';
      const probes: string[] = [];
      const body = bodies.get(name);
      if (body === undefined) throw new Error(`the suite never reached unit ${name}`);
      const viaProcess = batch?.get(name) ?? (unitValues([{ kind: 'mesh-compare', unit: name }], 1)[0] as MeshCompareUnitResult);
      const here = taken(name, body);
      bad -= here.bad;
      const sameAs = (r: MeshCompareUnitResult): string | null => {
        if (JSON.stringify(r.lines) !== JSON.stringify(here.lines)) return `${r.lines.length} line(s) against the ${here.lines.length} it prints here${r.lines.length === here.lines.length ? ', in another order or spelling' : ''}`;
        if (r.bad !== here.bad) return `${r.bad} FAIL(s) against the ${here.bad} it prints here`;
        if (JSON.stringify(r.states) !== JSON.stringify(here.states)) return 'shares of the run state it does not leave here';
        return null;
      };
      const own = sameAs(viaProcess);
      if (own !== null) probes.push(`the ${batch === null ? '--unit process' : 'batch'} handed back ${own}`);
      const nothing = runStates().map((st) => st.since(st.mark()));
      if (JSON.stringify(here.states) !== JSON.stringify(nothing)) probes.push(`running ${name} again here left shares of the run state, so this control would have added them twice`);
      const cases = here.lines.filter((l) => /^ {2}(PASS|FAIL) /.test(l)).length;
      if (cases === 0) probes.push(`${name} printed no case line here, so there is nothing to compare`);
      const plants: Array<[string, MeshCompareUnitResult]> = [
        ['a line lost', { ...viaProcess, lines: viaProcess.lines.slice(0, -1) }],
        ['the lines out of order', { ...viaProcess, lines: [...viaProcess.lines.slice(1), viaProcess.lines[0]] }],
        ['one FAIL more', { ...viaProcess, bad: viaProcess.bad + 1 }],
      ];
      const caught = plants.map(([label, r]): string => `${label} — ${sameAs(r) ?? 'not caught'}`);
      for (const [label, r] of plants) if (sameAs(r) === null) probes.push(`the plant — ${label} — reads as what the unit prints here`);
      const held = probes.length === 0;
      say(
        'MQ143_CONTROL_A_UNIT_RUN_IN_ITS_OWN_PROCESS_HANDS_BACK_THE_LINES_FAIL_COUNT_AND_SHARES_IT_PRINTS_IN_THIS_ONE',
        held,
        probeDetail(held, probes, `unit ${name}: ${here.lines.length} line(s), ${cases} case(s), ${here.bad} FAIL(s) and no share of the run state, the same from a --unit process as run here; plants: ${caught.join('; ')}`),
        'issue #1300: the units are only a cost change if where a unit ran decides nothing the suite prints, so one unit is run both ways on every run and the hand-back is held to it, line for line',
      );
    });
    // Every unit was reached in the order `MESH_COMPARE_UNITS` lists, and each batch result printed once.
    if (JSON.stringify(reached) !== JSON.stringify(MESH_COMPARE_UNITS)) throw new Error(`mesh-compare: the suite reached its units as [${reached.join(', ')}]; MESH_COMPARE_UNITS lists [${MESH_COMPARE_UNITS.join(', ')}]`);
    if (batch !== null && replayed.length !== MESH_COMPARE_UNITS.length) throw new Error(`mesh-compare: ${replayed.length} of ${MESH_COMPARE_UNITS.length} unit results were printed`);
  }
  rmSync(dir, { recursive: true, force: true });
  return bad;
}
