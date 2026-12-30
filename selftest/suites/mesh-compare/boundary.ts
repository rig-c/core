import { type MqPt, mqMask, mqFrame } from '../../support/mesh-quality-probes.ts';
import { probeDetail } from '../../support/report.ts';
import {
  measureMeshQuality, MeshReductionError, r6, reduceMesh, reduceMeshWith, writeMeshQualityReport,
  type MeasureRow, type MeshQualityReport, type MeshReductionInput, type ReductionPlant,
  type AttemptObserver, type AttemptRecord, type AcceptedOperation, type SourceMesh,
} from '../../../src/mesh.ts';
import { join } from 'node:path';
import { artRastersOf, stepRastersOf } from '../../../src/meshrasters.ts';
import { compareMeshesInMotion } from '../../../src/meshcompare.ts';
import { AB_W, AB_H, AB_BEND, abInside, abMeshOver, abSource, abBuild, type AbRun } from './bean.ts';
import { lazily, meshCompareMemoKey, reductionBytes } from './memo.ts';
import type { compareContext } from './strip.ts';
import type { runRamp } from './ramp.ts';

export function runBoundary(context: ReturnType<typeof compareContext>, ramp: ReturnType<typeof runRamp>) {
  const { mcGuard, dir, say, unit, memo, memoReduceMesh } = context;
  const { mvReduceInput, mvStrict, mvSaid, mvSrc } = ramp;

  const abPlates = join(dir, 'plates');
  const abMask = mqMask(abPlates, 'bean', AB_W, AB_H, (x, y) => (abInside(x + 0.5, y + 0.5) ? 1 : 0));
  const abFrame = mqFrame(AB_W, AB_H);
  const ab = abSource(abMask);
  const abAttachment = { skin: null, slot: 'bean', attachment: 'bean' };
  const abArt = { mask: abMask, threshold: 1, frame: abFrame };
  const abInput = (over: Partial<MeshReductionInput> = {}): MeshReductionInput => ({ ...mvReduceInput(ab.mesh, over), attachment: abAttachment, art: abArt, boneOrder: ['root', 'a', 'b', 'c'] });
  const abMeasure = (id: string, mesh: SourceMesh): MeshQualityReport =>
    measureMeshQuality({
      id,
      attachment: abAttachment,
      art: abArt,
      source: mesh,
      targets: { artFit: mvStrict, maxBoundaryDeviation: 1, regions: [] },
      referenceHull: ab.boundary,
      minArtSamples: 1,
      regionArtSamples: [],
      protect: null,
      influences: { maxInfluences: 4, minWeight: 0 },
      boneOrder: ['root', 'a', 'b', 'c'],
      preset: null,
    });
  const reference = abBuild(dir, 'ab-source', ab.mesh);
  const abCompare = (candidates: Array<{ id: string; model: string }>, selection: string[]): MeshQualityReport =>
    compareMeshesInMotion({
      reference: { id: 'source', model: reference },
      candidates,
      attachments: [{ attachment: abAttachment, art: abArt, finalThreshold: 1, minArtSamples: 1, regions: [] }],
      referenceArtFit: mvStrict,
      candidateArtFit: mvStrict,
      schedule: { frames: ['setup', { animation: 'bend_b', fps: 12 }, { animation: 'bend_c', fps: 12 }], phases: ['grid', 'irr'], physics: { mode: 'none' }, selection },
      bounds: { maxLocalDeformation: 1 },
      motionRequired: true,
      perFrame: false,
    });
  const row = (report: MeshQualityReport, code: string): MeasureRow | undefined => report.candidates[0]?.motion?.rows.find((r) => r.code === code && r.object.region === null);
  /** Source boundary / interior vertices a reduction removed, by its own indexMap. */
  const removed = (mesh: ReturnType<typeof reduceMesh>['mesh']): { boundary: number; interior: number } => ({
    boundary: mesh === null ? -1 : mesh.indexMap.slice(0, ab.mesh.hull).filter((to) => to === null).length,
    interior: mesh === null ? -1 : mesh.indexMap.slice(ab.mesh.hull).filter((to) => to === null).length,
  });
  const counts = (m: SourceMesh | null): string => (m === null ? 'no mesh' : `${m.hull}/${m.points.length - m.hull} (${m.points.length})`);
  const sourceHull = ab.mesh.hull;
  const sourceInterior = ab.mesh.points.length - ab.mesh.hull;
  // The boundary half's claim: every interior vertex gone, at most a tenth of the boundary.
  const keepsTheBoundary = (r: { boundary: number; interior: number }): boolean => r.interior === sourceInterior && r.boundary >= 0 && r.boundary * 10 <= sourceHull;
  const stopsOnDeviation = (t: ReturnType<typeof reduceMesh>['report']['termination']): boolean => t?.reason === 'no-further-valid-reduction' && t.blockingConstraint.startsWith('MQ_BOUNDARY_DEVIATION:');

  // ⚡ Issue #1300: the runs this section's units share are made on first read (`lazily`) — in the process whose unit
  // reads them, and once in it — and a reduction of the traced fixture goes through the suite's memo (`abReduceMesh`).
  const abReduceMesh = (over: Partial<MeshReductionInput> = {}): ReturnType<typeof reduceMesh> => {
    const input = abInput(over);
    return memo.run(meshCompareMemoKey('reduceMesh', input), reductionBytes, () => reduceMesh(input));
  };
  // The strict run, the policy of §8: coverage 1, overshoot <= 3, undercut 0, boundary deviation <= 1, influences {4, 0}.
  const abStrict = lazily(() => {
    const strict = abReduceMesh();
    return { strict, strictRemoved: removed(strict.mesh), strictTerm: strict.report.termination, steps: strict.report.candidates[0].changes?.acceptedAt.length ?? 0 };
  });
  // The strict result in motion, every frame held out; its walk also yields the grid frame ids the bisection chooses on.
  const abStrictMotion = lazily(() => {
    const { strict } = abStrict();
    const strictReport = strict.mesh === null ? null : abCompare([{ id: 'strict', model: abBuild(dir, 'ab-strict', strict.mesh) }], []);
    return {
      strictReport,
      strictLocal: strictReport === null ? undefined : row(strictReport, 'MQ_LOCAL_DEFORMATION'),
      strictInversion: strictReport === null ? undefined : row(strictReport, 'MQ_INVERSION'),
      grid: (strictReport?.candidates[0].motion?.schedule.walked ?? []).filter((f) => f.phase === 'grid').map((f) => f.id),
    };
  });
  const motionFails = (r: MeshQualityReport | null): boolean => r !== null && r.candidates[0].geometry?.verdict === 'pass' && !r.candidates[0].accepted && row(r, 'MQ_LOCAL_DEFORMATION')?.state === 'fail';
  // parts's replay: bisection over the accepted steps, lo = 0 (the source) and hi = the full run, choosing on grid frames.
  type AbReduced = ReturnType<typeof reduceMesh>['mesh'];
  const selectionPasses = (r: MeshQualityReport): boolean => {
    const local = row(r, 'MQ_LOCAL_DEFORMATION')?.motion?.byRole.selection ?? null;
    const inversion = row(r, 'MQ_INVERSION')?.motion?.byRole.selection ?? null;
    return r.candidates[0].geometry?.verdict === 'pass' && local !== null && local.state === 'pass' && (inversion === null || inversion.value === 0);
  };
  const abBisected = lazily(() => {
    const { strict, steps } = abStrict();
    const { strictLocal, grid } = abStrictMotion();
    const tried = new Map<number, { mesh: AbReduced; report: MeshQualityReport | null; pass: boolean }>();
    let lo = 0;
    let hi = steps;
    while (grid.length > 0 && hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      const replay = abReduceMesh({ stopAfterAccepted: mid });
      const report = replay.mesh === null ? null : abCompare([{ id: `k${mid}`, model: abBuild(dir, `ab-k${mid}`, replay.mesh) }], grid);
      const pass = report !== null && selectionPasses(report);
      tried.set(mid, { mesh: replay.mesh, report, pass });
      if (pass) lo = mid;
      else hi = mid;
    }
    const chosen = tried.get(lo);
    const next: { mesh: AbReduced; report: MeshQualityReport | null; pass: boolean } | undefined = hi === steps ? { mesh: strict.mesh, report: null, pass: false } : tried.get(hi);
    const chosenLocal = chosen?.report ? row(chosen.report, 'MQ_LOCAL_DEFORMATION') : undefined;
    const nextLocal = next?.report ? row(next.report, 'MQ_LOCAL_DEFORMATION') : strictLocal;
    return { tried, lo, hi, chosen, next, chosenLocal, nextLocal, replayVertices: chosen?.mesh?.points.length ?? 0 };
  });

  unit('MQ85-MQ90', () => {
    const { strict, strictRemoved, strictTerm, steps } = abStrict();
    // The deviation bound at twice the source's tolerance, and out of reach (the frame's width) — every art bound kept.
    const loose = abReduceMesh({ targets: { artFit: mvStrict, maxBoundaryDeviation: 2, regions: [] } });
    const looseRemoved = removed(loose.mesh);
    const free = abReduceMesh({ targets: { artFit: mvStrict, maxBoundaryDeviation: AB_W, regions: [] } });
    const freeTerm = free.report.termination;

    {
      const probes: string[] = [];
      if (!keepsTheBoundary(strictRemoved)) probes.push(`the strict reduction removed ${strictRemoved.boundary} of ${sourceHull} boundary and ${strictRemoved.interior} of ${sourceInterior} interior vertices; required every interior vertex and at most a tenth of the boundary`);
      if (keepsTheBoundary(looseRemoved)) probes.push(`the plant — deviation bound 2 — removed ${looseRemoved.boundary} of ${sourceHull} boundary vertices and still reads as keeping the boundary, so the predicate cannot fire`);
      const held = probes.length === 0;
      say(
        'MQ85_THE_STRICT_REDUCTION_OF_A_TRACED_BOUNDARY_REMOVES_EVERY_INTERIOR_VERTEX_AND_AT_MOST_A_TENTH_OF_THE_BOUNDARY',
        held,
        probeDetail(held, probes, `source ${counts(ab.mesh)} (boundary by buildContourMesh at tolerance 1, margin 1); strict: ${counts(strict.mesh)}, removed ${strictRemoved.boundary} boundary / ${strictRemoved.interior} interior; the plant (deviation bound 2) removed ${looseRemoved.boundary} boundary, which the same predicate refuses`),
        'issue #1271: the consumer saw a dense boundary kept beside an emptied interior; this is the public fixture where the static reduction does exactly that',
      );
    }
    {
      const probes: string[] = [];
      if (!stopsOnDeviation(strictTerm)) probes.push(`the strict reduction ended ${JSON.stringify(strictTerm)}; required no-further-valid-reduction naming MQ_BOUNDARY_DEVIATION`);
      if (stopsOnDeviation(freeTerm)) probes.push(`the plant — deviation bound ${AB_W}, out of reach — still stops on ${JSON.stringify(freeTerm)}, so the predicate cannot fire`);
      const held = probes.length === 0;
      say(
        'MQ86_THE_STRICT_REDUCTION_OF_A_TRACED_BOUNDARY_STOPS_ON_MQ_BOUNDARY_DEVIATION',
        held,
        probeDetail(held, probes, `strict: ${strictTerm !== null && 'blockingConstraint' in strictTerm ? strictTerm.blockingConstraint : JSON.stringify(strictTerm)}; with the deviation bound at ${AB_W} the run keeps ${counts(free.mesh)} and stops on ${freeTerm !== null && 'blockingConstraint' in freeTerm ? freeTerm.blockingConstraint : JSON.stringify(freeTerm)}`),
        'issue #1271 asks what prevents boundary removal; on a traced outline simplified at 1 px the 1 px deviation bound, measured against that same outline, is the row that stops the run',
      );
    }

    const { strictReport, strictLocal, strictInversion } = abStrictMotion();
    {
      const probes: string[] = [];
      if (strict.mesh === null || !strict.report.candidates[0].accepted) probes.push(`the strict reduction: mesh ${strict.mesh === null ? 'none' : 'returned'}, accepted ${strict.report.candidates[0].accepted}; required every static bound held`);
      if (!motionFails(strictReport)) probes.push(`the strict result in motion: setup ${strictReport?.candidates[0].geometry?.verdict}, ${mvSaid(strictLocal)}, accepted ${strictReport?.candidates[0].accepted}; required the setup fit passing and MQ_LOCAL_DEFORMATION failing`);
      const held = probes.length === 0;
      say(
        'MQ87_THE_STRICT_REDUCTION_OF_A_TRACED_BOUNDARY_HOLDS_EVERY_STATIC_BOUND_AND_FAILS_MOTION',
        held,
        probeDetail(held, probes, `strict ${counts(strict.mesh)}: static accepted; motion ${mvSaid(strictLocal)}, MQ_INVERSION ${strictInversion?.value} — refused; ${AB_BEND}° bend of each of two joints, 12 fps grid + irr, bound 1, every frame held out (MQ88 and MQ89 read the passing side of the same predicate)`),
        'issue #1271 keeps the final motion comparison as the acceptance: the fixture is only a reproducer if its fully reduced mesh is refused there',
      );
    }

    const { grid } = abStrictMotion();
    const { tried, lo, hi, chosen, next, chosenLocal, nextLocal, replayVertices } = abBisected();
    {
      const probes: string[] = [];
      if (grid.length === 0) probes.push('the strict comparison walked no grid frame, so there is nothing to choose on');
      if (chosen === undefined || chosen.report === null || lo === 0) probes.push(`the bisection chose step ${lo} of ${steps}; required a reduced step whose replay was compared`);
      else {
        const heldOut = chosenLocal?.motion?.byRole.heldOut ?? null;
        if (!chosen.pass || !chosen.report.candidates[0].accepted || heldOut === null || heldOut.state !== 'pass' || chosen.report.candidates[0].motion?.schedule.heldOutClaim !== true) {
          probes.push(`step ${lo}: selection ${chosen.pass ? 'pass' : 'fail'}, held out ${JSON.stringify(heldOut)}, accepted ${chosen.report.candidates[0].accepted}, heldOutClaim ${chosen.report.candidates[0].motion?.schedule.heldOutClaim}; required a pass on grid, on the held-out irr frames and over all`);
        }
      }
      if (next === undefined || next.pass) probes.push(`the step after the chosen one (${hi}) ${next === undefined ? 'was never compared' : 'passes'}; required it to fail, or the bisection did not find an edge`);
      const held = probes.length === 0;
      say(
        'MQ88_A_REPLAY_BISECTED_ON_GRID_FRAMES_PASSES_ON_ITS_HELD_OUT_IRR_FRAMES_AND_THE_NEXT_STEP_FAILS',
        held,
        probeDetail(held, probes, `${tried.size} replays over ${steps} accepted steps chose ${lo}: ${counts(chosen?.mesh ?? null)}, removed ${removed(chosen?.mesh ?? null).boundary} boundary; grid ${chosenLocal?.motion?.byRole.selection?.value}, held-out irr ${chosenLocal?.motion?.byRole.heldOut?.value}; step ${hi}: ${nextLocal?.motion?.byRole.selection?.value ?? nextLocal?.value} — fails`),
        'issue #1271 starts from the replay parts runs after #1266: it recovers a motion-valid mesh, and that mesh still carries the strict run\'s boundary beside a partly emptied interior',
      );
    }

    // A hand-built control over the SAME boundary: the source's own outline and every other grid column and row, Delaunay.
    const even = ab.interior.map((_, k) => k).filter((k) => ab.cell[k][0] % 2 === 0 && ab.cell[k][1] % 2 === 0);
    const weighOf = (keep: number[]) => (i: number): Array<{ bone: string; weight: number }> => ab.mesh.weights![i < sourceHull ? i : sourceHull + keep[i - sourceHull]];
    const control = abMeshOver(ab.boundary, even.map((k) => ab.interior[k]), weighOf(even));
    const controlStatic = abMeasure('even', control);
    const controlMotion = abCompare([{ id: 'even', model: abBuild(dir, 'ab-even', control) }], []);
    const controlLocal = row(controlMotion, 'MQ_LOCAL_DEFORMATION');
    const fewer = (m: SourceMesh): boolean => replayVertices > 0 && m.points.length < replayVertices;
    // Plant 1: the control with its interior restored — the source — is not fewer. Plant 2: the hull vertex furthest
    // along x pushed out by the bound plus one pixel fails the deviation row, by name.
    let far = 0;
    for (let i = 1; i < sourceHull; i++) if (ab.boundary[i][0] > ab.boundary[far][0]) far = i;
    const push = 1 + 1;
    const pushedPoints = control.points.map(([x, y], i): MqPt => (i === far ? [r6(x + push), y] : [x, y]));
    const pushed: SourceMesh = { ...control, points: pushedPoints, uvs: pushedPoints.flatMap(([x, y]) => [r6(x / AB_W), r6(y / AB_H)]) };
    const pushedRows = abMeasure('pushed', pushed).candidates[0].geometry?.rows ?? [];
    const pushedDeviation = pushedRows.find((r) => r.code === 'MQ_BOUNDARY_DEVIATION');
    {
      const probes: string[] = [];
      if (!fewer(control)) probes.push(`the control keeps ${control.points.length} vertices against the replay's ${replayVertices}; required fewer`);
      if (fewer(ab.mesh)) probes.push(`the plant — the control with its interior restored, ${ab.mesh.points.length} vertices — reads as fewer than the replay's ${replayVertices}`);
      if (controlStatic.candidates[0].geometry?.verdict !== 'pass' || !controlStatic.candidates[0].accepted) probes.push(`the control's static rows: ${controlStatic.candidates[0].geometry?.verdict}, failing ${(controlStatic.candidates[0].geometry?.rows ?? []).filter((r) => r.state === 'fail').map((r) => `${r.code} ${r.value}`).join(', ')}; required every row passing`);
      if (pushedDeviation?.state !== 'fail') probes.push(`the plant — hull vertex ${far} pushed ${push} px out — reads MQ_BOUNDARY_DEVIATION ${pushedDeviation?.value} ${pushedDeviation?.state}; required a fail`);
      if (controlLocal?.state !== 'pass' || !controlMotion.candidates[0].accepted || (row(controlMotion, 'MQ_INVERSION')?.value ?? 1) !== 0) probes.push(`the control in motion: ${mvSaid(controlLocal)}, MQ_INVERSION ${row(controlMotion, 'MQ_INVERSION')?.value}, accepted ${controlMotion.candidates[0].accepted}; required within 1 with no inversion`);
      if (!motionFails(strictReport)) probes.push('the same motion predicate does not refuse the strict result (MQ87), so a pass here proves nothing');
      const held = probes.length === 0;
      say(
        'MQ89_A_HAND_BUILT_MESH_OVER_THE_SAME_BOUNDARY_WITH_FEWER_VERTICES_THAN_THE_REPLAY_PASSES_EVERY_STATIC_ROW_AND_MOTION',
        held,
        probeDetail(held, probes, `the source's outline + every other grid column and row: ${counts(control)} against the replay's ${replayVertices}, static ${controlStatic.candidates[0].geometry?.verdict}, motion ${mvSaid(controlLocal)}, every frame held out; plants: the source (${ab.mesh.points.length}) is not fewer, hull vertex ${far} pushed ${push} px reads MQ_BOUNDARY_DEVIATION ${pushedDeviation?.value} — fail`),
        'issue #1271 asks for a feasible better control under the SAME silhouette and motion limits; this one keeps the source\'s boundary untouched, so what it saves over the replay is interior allocation alone',
      );
    }
    {
      const probes: string[] = [];
      const artRows = (loose.report.candidates[0].geometry?.rows ?? []).filter((r) => ['MQ_COVERAGE', 'MQ_OVERSHOOT', 'MQ_UNDERCUT'].includes(r.code) && r.object.region === null);
      if (loose.mesh === null || !loose.report.candidates[0].accepted || artRows.length === 0 || artRows.some((r) => r.state !== 'pass')) probes.push(`deviation bound 2: mesh ${loose.mesh === null ? 'none' : 'returned'}, accepted ${loose.report.candidates[0].accepted}, art rows ${artRows.map((r) => `${r.code} ${r.value} ${r.state}`).join(', ') || 'none'}; required accepted with every art row passing`);
      if (!(looseRemoved.boundary * 10 > sourceHull)) probes.push(`deviation bound 2 removed ${looseRemoved.boundary} of ${sourceHull} boundary vertices; required more than a tenth`);
      if (strictRemoved.boundary * 10 > sourceHull) probes.push(`the plant — the strict run, bound 1 — removed ${strictRemoved.boundary} of ${sourceHull}, which the same predicate reads as reducing the boundary`);
      const held = probes.length === 0;
      say(
        'MQ90_WITH_THE_DEVIATION_BOUND_AT_TWICE_THE_SOURCE_TOLERANCE_THE_BOUNDARY_REDUCES_AND_EVERY_ART_ROW_STILL_PASSES',
        held,
        probeDetail(held, probes, `deviation bound 2, coverage 1, overshoot <= 3, undercut 0 unchanged: ${counts(loose.mesh)}, removed ${looseRemoved.boundary} of ${sourceHull} boundary, ${artRows.map((r) => `${r.code} ${r.value}`).join(', ')}; at bound 1 (the plant): removed ${strictRemoved.boundary}`),
        'issue #1271 asks what actually prevents boundary removal: holding every art bound and moving only the deviation bound off the tolerance the outline was simplified at releases the boundary, so the two equal tolerances are the mechanism, not the art',
      );
    }
  });
  // --- MQ91–MQ96 (#1279): boundary runs taken as steps, and `acceptedAt` one entry per accepted operation ---------
  // Stage B of #1271 on the same fixture and policy, opted in with `boundaryRuns: { maxVertices: 8 }` (the run
  // length §8's bounded alternatives measured). Each claim is read off runs made here, and each predicate is also read
  // on a plant that must make it fire: a run recorded per vertex (the shape before #1279), a run taken without its
  // rows, runs tried by a call that did not opt in, and the deviation floor read half a pixel short of the bound.
  const abRasters = artRastersOf(abArt);
  const abRuns = { maxVertices: 8 };
  const abFresh = (over: Partial<MeshReductionInput> = {}, plant: ReductionPlant | null = null, observe: AttemptObserver | null = null): AbRun =>
    reduceMeshWith(abInput(over), abRasters, stepRastersOf(abRasters), plant, observe);
  const abReduce = (over: Partial<MeshReductionInput> = {}, plant: ReductionPlant | null = null, observe: AttemptObserver | null = null): AbRun =>
    plant === null && observe === null ? memo.run(meshCompareMemoKey('reduceMeshWith', abInput(over)), reductionBytes, () => abFresh(over)) : abFresh(over, plant, observe);
  const opsOf = (r: AbRun): AcceptedOperation[] => r.report.candidates[0]?.changes?.acceptedAt ?? [];
  const bytesOf = (r: AbRun): string => writeMeshQualityReport(r.report) + JSON.stringify(r.mesh);
  /** What is wrong with a result's acceptedAt against its own mesh; empty when every entry fits its kind and the entries account for every vertex removed. */
  const shapeFaults = (r: AbRun): string[] => {
    const out: string[] = [];
    const ops = opsOf(r);
    const k = r.report.candidates[0]?.changes;
    if (k === undefined || r.mesh === null) return [`no mesh (${JSON.stringify(r.report.termination)})`];
    ops.forEach((a, i) => {
      if (Object.keys(a).join(',') !== 'step,kind,count,sourceVertices') out.push(`acceptedAt[${i}] has keys ${Object.keys(a).join(',')}`);
      if (!Number.isInteger(a.step) || a.step < 1 || (i > 0 && a.step <= ops[i - 1].step)) out.push(`acceptedAt[${i}].step is ${a.step} after ${ops[i - 1]?.step}; required whole, 1-based, strictly ascending`);
      const fits = a.kind === 'insertion' ? a.count === 1 && a.sourceVertices.length === 0 : a.count === a.sourceVertices.length && (a.kind === 'removal' ? a.count === 1 : a.kind === 'boundary-run' && a.count >= 2 && a.sourceVertices.every((v) => v < sourceHull));
      if (!fits) out.push(`acceptedAt[${i}] ${JSON.stringify(a)}: its count and vertices do not fit its kind`);
    });
    const listed = ops.flatMap((a) => a.sourceVertices).sort((p, q) => p - q);
    const gone = r.mesh.indexMap.flatMap((to, v) => (to === null ? [v] : []));
    if (JSON.stringify(listed) !== JSON.stringify(gone)) out.push(`the entries name ${listed.length} removed source vertices against indexMap's ${gone.length}`);
    const sum = ops.reduce((s, a) => s + a.count, 0);
    if (sum !== k.removedVertices + k.insertedVertices) out.push(`the counts sum to ${sum}; removed ${k.removedVertices} + inserted ${k.insertedVertices}`);
    return out;
  };
  const abRunsOf = lazily(() => {
    const runs = abReduce({ boundaryRuns: abRuns });
    const runOps = opsOf(runs);
    const firstRun = runOps.findIndex((a) => a.kind === 'boundary-run');
    const runTerm = runs.report.termination;
    // The replay sample, derived from the run: the first and last operations, the middle one, and the first boundary
    // run with the operation either side of it — where an off-by-one between operations and vertices would show.
    const runSample = [...new Set([1, firstRun, firstRun + 1, firstRun + 2, Math.ceil(runOps.length / 2), runOps.length])].filter((k) => k >= 1 && k <= runOps.length).sort((a, b) => a - b);
    return {
      runs,
      runOps,
      runSteps: runOps.filter((a) => a.kind === 'boundary-run'),
      firstRun,
      runTerm,
      runTried: runTerm !== null && 'candidatesTried' in runTerm ? runTerm.candidatesTried : -1,
      runSample,
    };
  });
  const abRunDump = lazily(() => {
    const { runOps, runSample } = abRunsOf();
    return new Map(runSample.map((k) => [k, abReduce({ boundaryRuns: abRuns, budget: { maxCandidates: runOps[k - 1].step } }).mesh]));
  });
  /** Replay each sampled k, planted or not, and name the first operation whose mesh, termination or list is not the unplanted run's. */
  const replayFaults = (plant: ReductionPlant | null): string[] => {
    const { runOps, runSample } = abRunsOf();
    const runDump = abRunDump();
    for (const k of runSample) {
      const r = abReduce({ boundaryRuns: abRuns, stopAfterAccepted: k }, plant);
      const t = r.report.termination;
      const dumped = runDump.get(k) ?? null;
      const at = `operation ${k} (${runOps[k - 1].kind}, attempt ${runOps[k - 1].step})`;
      if (dumped === null || JSON.stringify(r.mesh) !== JSON.stringify(dumped)) return [`${at}: the replayed mesh is not the budget cut's — ${r.mesh?.points.length ?? 'no'} vertices against ${dumped?.points.length ?? 'no'}`];
      if (t?.reason !== 'replayed-to-accepted-step' || t.acceptedSteps !== k || t.candidatesTried !== runOps[k - 1].step) return [`${at}: termination ${JSON.stringify(t)}`];
      if (JSON.stringify(opsOf(r)) !== JSON.stringify(runOps.slice(0, k))) return [`${at}: acceptedAt ${JSON.stringify(opsOf(r).slice(-2))}… is not the full run's first ${k}`];
    }
    return [];
  };
  unit('MQ91-MQ95', () => {
    mcGuard('MQ91', () => {
      const { firstRun, runOps, runSample, runSteps, runTried, runs } = abRunsOf();
      const probes: string[] = [...shapeFaults(runs)];
      if (runSteps.length === 0) probes.push('the run took no boundary run, so the new entry was never written');
      if (!(runTried >= runOps[runOps.length - 1]?.step)) probes.push(`the last operation is at attempt ${runOps[runOps.length - 1]?.step}, past the run's ${runTried} candidates`);
      probes.push(...replayFaults(null));
      const split = replayFaults('run-split-per-vertex');
      if (split.length === 0) probes.push('the plant — each run recorded as one removal per vertex, the shape before #1279 — replayed identically at every sampled operation');
      const held = probes.length === 0;
      say(
        'MQ91_CONTROL_ACCEPTED_AT_IS_ONE_ENTRY_PER_ACCEPTED_OPERATION_AND_STOP_AFTER_ACCEPTED_REPLAYS_TO_IT_ACROSS_A_BOUNDARY_RUN',
        held,
        probeDetail(
          held,
          probes,
          `boundaryRuns { maxVertices ${abRuns.maxVertices} }: ${runOps.length} operations in ${runTried} candidates — ${runSteps.length} boundary runs removing ${runSteps.reduce((s, a) => s + a.count, 0)} vertices (first at operation ${firstRun + 1}, attempt ${runOps[firstRun]?.step}: ${JSON.stringify(runOps[firstRun]?.sourceVertices)}); every entry { step, kind, count, sourceVertices } fits its kind and the entries name exactly indexMap's removed vertices; stopAfterAccepted k returned the budget cut's mesh at acceptedAt[k - 1].step, its termination and the run's first k entries at k = ${runSample.join(', ')}; the plant (a run recorded per vertex) parts: ${split[0]}`,
        ),
        'issue #1279 (rig-parts#126, §8 Q10): a boundary run removes several vertices in one accepted step, so the list parts bisects and the replay it stands on count operations — held against a budget cut the new field did not produce, across the run itself',
      );
    });
    mcGuard('MQ92', () => {
      const { runs } = abRunsOf();
      const { strict } = abStrict();
      const probes: string[] = [];
      /** The claim: a result that keeps fewer boundary vertices than the singles-only run, through a boundary run, with every static row held. */
      const reachesPastSingles = (r: AbRun): string | null => {
        const rows = r.report.candidates[0]?.geometry?.rows ?? [];
        const failing = rows.filter((x) => x.state === 'fail').map((x) => `${x.code} ${x.value}`);
        if (r.mesh === null || strict.mesh === null) return 'no mesh';
        if (!opsOf(r).some((a) => a.kind === 'boundary-run')) return 'no boundary run was taken';
        if (!(r.mesh.hull < strict.mesh.hull)) return `it keeps ${r.mesh.hull} boundary vertices against the singles-only run's ${strict.mesh.hull}`;
        if (!r.report.candidates[0].accepted || r.report.candidates[0].geometry?.verdict !== 'pass') return `accepted ${r.report.candidates[0].accepted}, failing ${failing.join(', ') || 'none'}`;
        return null;
      };
      const said = reachesPastSingles(runs);
      if (said !== null) probes.push(`boundary runs: ${said}`);
      if (reachesPastSingles(strict) === null) probes.push('the plant — the singles-only run itself — reads as reaching past it');
      const skipped = abReduce({ boundaryRuns: abRuns }, 'run-skips-rows');
      const skippedSaid = reachesPastSingles(skipped);
      if (skippedSaid === null) probes.push(`the plant — runs taken without their rows — reads as holding every static row (${counts(skipped.mesh)})`);
      const deviation = runs.report.candidates[0]?.geometry?.rows.find((x) => x.code === 'MQ_BOUNDARY_DEVIATION');
      const held = probes.length === 0;
      say(
        'MQ92_ON_THE_TRACED_BOUNDARY_A_BOUNDARY_RUN_TAKES_THE_RESULT_PAST_WHAT_SINGLE_REMOVALS_REACH_WITH_EVERY_STATIC_ROW_HELD',
        held,
        probeDetail(
          held,
          probes,
          `source ${counts(ab.mesh)}; singles only: ${counts(strict.mesh)}; boundary runs: ${counts(runs.mesh)}, accepted, MQ_BOUNDARY_DEVIATION ${deviation?.value} against <= 1, every art bound as declared; plants: the singles-only run (${counts(strict.mesh)}) and runs taken without their rows (${counts(skipped.mesh)}: ${skippedSaid}) are each refused by the same predicate`,
        ),
        'issue #1271 / #1279: on an outline simplified at the deviation bound every single removal is refused, and one chord over a run of vertices is the move that is not (§8, option (iv)) — under every bound as declared',
      );
    });
    mcGuard('MQ93', () => {
      const { strict } = abStrict();
      const probes: string[] = [...shapeFaults(strict)];
      const strictOps = opsOf(strict);
      const k = strict.report.candidates[0]?.changes;
      /** The shape a call without the field writes: every entry one vertex, no run, no echo. */
      const optOutFaults = (r: AbRun): string[] => {
        const out: string[] = [];
        const ops = opsOf(r);
        const c = r.report.candidates[0]?.changes;
        const text = writeMeshQualityReport(r.report);
        if (ops.some((a) => a.kind === 'boundary-run' || a.count !== 1)) out.push(`an entry ${JSON.stringify(ops.find((a) => a.kind === 'boundary-run' || a.count !== 1))} removes more than one vertex`);
        if (c === undefined || ops.length !== c.removedVertices + c.insertedVertices) out.push(`acceptedAt has ${ops.length} entries; removed ${c?.removedVertices} + inserted ${c?.insertedVertices}`);
        if (text.includes('boundaryRuns') || text.includes('boundary-run')) out.push('the report writes boundaryRuns or a boundary-run entry');
        return out;
      };
      probes.push(...optOutFaults(strict));
      const keys = Object.keys(JSON.parse(writeMeshQualityReport(strict.report)).candidates[0]?.changes ?? {}).join(',');
      if (keys !== 'removedVertices,insertedVertices,sharesDroppedOnGrid,sharesPruned,deformRemapped,deformReevaluated,linkedMeshes,acceptedAt') probes.push(`changes keys ${keys}`);
      const planted = optOutFaults(abReduce({}, 'runs-without-opt-in'));
      if (planted.length === 0) probes.push('the plant — boundary runs tried by a call that did not opt in — writes the opt-out shape');
      const held = probes.length === 0;
      say(
        'MQ93_A_CALL_WITHOUT_BOUNDARY_RUNS_TRIES_NONE_AND_WRITES_ONE_SINGLE_VERTEX_ENTRY_PER_STEP',
        held,
        probeDetail(
          held,
          probes,
          `without the field: ${strictOps.length} entries = removed ${k?.removedVertices} + inserted ${k?.insertedVertices}, each { step, kind: ${[...new Set(strictOps.map((a) => a.kind))].join(' | ')}, count 1, sourceVertices [v] }, no boundaryRuns echo, changes keys as before; the plant (runs without the opt-in): ${planted[0]}`,
        ),
        "issue #1279: a call that does not opt in is the call it was before the field, acceptedAt's new shape aside — byte for byte, which the tree has no older copy to compare against here, so the bytes were measured out of suite on the recorded inputs (docs/MESH_REDUCTION.md §8) and this holds the shape that comparison projected",
      );
    });
    mcGuard('MQ94', () => {
      const { runs } = abRunsOf();
      const probes: string[] = [];
      // Every refused run is counted; the first few are named by a full measurement, which is what the floor skips.
      const named: Array<{ attempt: AttemptRecord; said: string }> = [];
      let refusedRuns = 0;
      let flooredRuns = 0;
      const observed = abReduce({ boundaryRuns: abRuns }, null, (a) => {
        if (a.kind !== 'boundary-run' || a.refusedBy === null) return;
        refusedRuns++;
        if (a.decidedByFloor) flooredRuns++;
        if (named.length < 8) named.push({ attempt: a, said: a.refusedBy() });
      });
      const refused = named.filter((n) => n.said.startsWith('MQ_BOUNDARY_DEVIATION:'));
      if (refused.length === 0) probes.push(`none of the first ${named.length} refused boundary runs names MQ_BOUNDARY_DEVIATION (${named.map((n) => n.said.slice(0, 40)).join('; ')}), so the refusal was never exercised`);
      if (bytesOf(observed) !== bytesOf(runs)) probes.push('observing the attempts changed the result');
      /** The claim: the result of a run with boundary runs holds the deviation bound as declared. */
      const deviationOf = (r: AbRun): MeasureRow | undefined => r.report.candidates[0]?.geometry?.rows.find((x) => x.code === 'MQ_BOUNDARY_DEVIATION');
      const ownRow = deviationOf(runs);
      if (ownRow?.state !== 'pass') probes.push(`the result reads MQ_BOUNDARY_DEVIATION ${ownRow?.value} ${ownRow?.state}`);
      const skippedRow = deviationOf(abReduce({ boundaryRuns: abRuns }, 'run-skips-rows'));
      if (skippedRow?.state !== 'fail') probes.push(`the plant — runs taken without their rows — reads MQ_BOUNDARY_DEVIATION ${skippedRow?.value} ${skippedRow?.state}; required a fail`);
      const held = probes.length === 0;
      say(
        'MQ94_A_BOUNDARY_RUN_THAT_WOULD_BREACH_THE_DEVIATION_BOUND_IS_REFUSED_NAMING_THE_ROW',
        held,
        probeDetail(
          held,
          probes,
          `${refusedRuns} boundary runs refused (${flooredRuns} by the deviation floor); of the first ${named.length}, measured in full, ${refused.length} name the row, e.g. attempt ${refused[0]?.attempt.step} over ${JSON.stringify(refused[0]?.attempt.sourceVertices)}: ${refused[0]?.said}; the result reads MQ_BOUNDARY_DEVIATION ${ownRow?.value} — pass; the plant (runs taken without their rows) reads ${skippedRow?.value} — fail`,
        ),
        'issue #1279: a run is held to every declared row exactly as a single removal is — a chord too far from the source hull is refused, by name, and never loosens the bound to fit',
      );
    });
    mcGuard('MQ95', () => {
      const probes: string[] = [];
      const seen: string[] = [];
      const refusalOf = (input: MeshReductionInput): string | null => {
        try {
          reduceMesh(input);
          return null;
        } catch (err) {
          if (err instanceof MeshReductionError) return `${err.code} ${err.message}`;
          return `(not a MeshReductionError) ${(err as Error).message}`;
        }
      };
      const cheap = (runsField: unknown): MeshReductionInput => ({ ...mvReduceInput(mvSrc, { budget: { maxCandidates: 0 } }), boundaryRuns: runsField as MeshReductionInput['boundaryRuns'] });
      const wrongs: Array<[string, unknown]> = [
        ['null', null],
        ['8', 8],
        ['"8"', '8'],
        ['[]', []],
        ['{}', {}],
        ['{ maxVertices: 1 }', { maxVertices: 1 }],
        ['{ maxVertices: 2.5 }', { maxVertices: 2.5 }],
        ['{ maxVertices: null }', { maxVertices: null }],
        ['{ maxVertices: NaN }', { maxVertices: Number.NaN }],
        ['{ maxVertices: "8" }', { maxVertices: '8' }],
      ];
      for (const [label, wrong] of wrongs) {
        const said = refusalOf(cheap(wrong));
        if (said === null || !said.startsWith('REDUCE_INPUT_MISSING') || !said.includes('boundaryRuns is')) probes.push(`boundaryRuns ${label}: ${said ?? 'accepted'}`);
        else seen.push(label);
      }
      for (const right of [undefined, { maxVertices: 2 }]) {
        const said = refusalOf(cheap(right));
        if (said !== null) probes.push(`boundaryRuns ${JSON.stringify(right)} was refused: ${said}`);
      }
      const held = probes.length === 0;
      say(
        'MQ95_A_BOUNDARY_RUNS_THAT_IS_NOT_A_MAX_VERTICES_OF_2_OR_MORE_IS_REFUSED_NAMING_THE_FIELD',
        held,
        probeDetail(held, probes, `${seen.join(', ')} refused REDUCE_INPUT_MISSING naming boundaryRuns; the field left out and { maxVertices: 2 } admitted`),
        'issue #1279: the longest run is the caller\'s and has no default — a run of one is a single removal, and null, a fraction or a string names no length',
      );
    });
  });
  unit('MQ96', () => {
    mcGuard('MQ96', () => {
      const { runTried, runs } = abRunsOf();
      const { strict } = abStrict();
      const probes: string[] = [];
      let floored = 0;
      const subjects: Array<[string, () => AbRun, (p: ReductionPlant) => AbRun]> = [
        ['the traced boundary, singles only', () => strict, (p) => abReduce({}, p)],
        ['the traced boundary, boundary runs', () => runs, (p) => abReduce({ boundaryRuns: abRuns }, p)],
        [
          "MQ79's ramp, singles only",
          () => memoReduceMesh(mvReduceInput(mvSrc)),
          (p) => {
            const r = artRastersOf(mvReduceInput(mvSrc).art);
            return reduceMeshWith(mvReduceInput(mvSrc), r, stepRastersOf(r), p);
          },
        ],
      ];
      const caught: string[] = [];
      for (const [label, ownRun, planted] of subjects) {
        const own = bytesOf(ownRun());
        if (own !== bytesOf(planted('measure-every-candidate'))) probes.push(`${label}: the run with the floor differs from the one that measures every candidate`);
        try {
          const loose = bytesOf(planted('floor-half-a-pixel-short'));
          caught.push(`${label}: ${loose === own ? 'the same bytes' : 'bytes differ'}`);
        } catch (err) {
          caught.push(`${label}: threw — ${(err as Error).message.slice(0, 80)}`);
        }
      }
      // The plant moves only steps whose floor lies within half a pixel under the bound, which a subject need not have
      // (the ramp's hull vertices sit within 0.08 px of their chords), so it has to fire on one subject, not on each.
      if (caught.every((c) => c.endsWith('the same bytes'))) probes.push(`the plant — the floor half a pixel short of the bound — wrote the same bytes on every subject (${caught.join('; ')})`);
      abReduce({ boundaryRuns: abRuns }, null, (a) => {
        if (a.decidedByFloor) floored++;
      });
      if (floored === 0) probes.push('the floor decided no attempt, so the identity compared nothing it changed');
      const held = probes.length === 0;
      say(
        'MQ96_CONTROL_THE_DEVIATION_FLOOR_REFUSES_WITHOUT_MEASURING_AND_CHANGES_NO_BYTE_OF_ANY_RESULT',
        held,
        probeDetail(held, probes, `${subjects.length} runs byte-identical with the floor and with every candidate measured; on the traced boundary with runs the floor decided ${runTried > 0 ? `${floored} of ${runTried}` : floored} attempts; the plant (the floor half a pixel short): ${caught.join('; ')}`),
        'issue #1279: most boundary attempts on a traced outline cannot pass the deviation row, and a lower bound on that row decides them without the measurement — a cost change only if no result reads differently',
      );
    });
  });

  return {
    opsOf, abStrictMotion, abReduce, abCompare, selectionPasses, abBisected, abStrict, row, counts,
    abRunsOf, abRuns, bytesOf, abMeasure, ab, sourceInterior, abMask, reference, abAttachment, abArt,
  };
}
