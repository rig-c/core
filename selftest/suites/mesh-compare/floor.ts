import { type MqPt } from '../../support/mesh-quality-probes.ts';
import { probeDetail } from '../../support/report.ts';
import {
  MeshReductionError, r6, writeMeshQualityReport, type MeshQualityReport, type MeshReductionInput,
  type SourceMesh,
} from '../../../src/mesh.ts';
import { compareMeshesInMotion, compareMeshesInMotionPlanted, type ComparePlant, type MotionComparisonInput } from '../../../src/meshcompare.ts';
import { mvBuild } from './rigs.ts';
import {
  AB_SCALE, AB_W, AB_H, AB_SPACING, AB_JOINT_B, AB_JOINT_C, abWeightAt, abMeshOver, abBuild,
  abRelocatedOutline, type AbRun,
} from './bean.ts';
import { lazily } from './memo.ts';
import type { compareContext } from './strip.ts';
import type { runRamp } from './ramp.ts';
import type { runBoundary } from './boundary.ts';
import type { runTriangulation } from './triangulation.ts';

export function runFloor(
  context: ReturnType<typeof compareContext>,
  ramp: ReturnType<typeof runRamp>,
  boundary: ReturnType<typeof runBoundary>,
  policy: ReturnType<typeof runTriangulation>,
): void {
  const { mcGuard, dir, say, unit, memoReduceMesh } = context;
  const { mvReduceInput, mvStrict, mvSaid, mvSrc, mvMask, mvFrame } = ramp;
  const {
    opsOf, abReduce, abCompare, abBisected, row, counts, abRuns, abMeasure, ab, sourceInterior, abMask,
    reference, abAttachment, abArt,
  } = boundary;
  const { bisect } = policy;

  // --- MQ144–MQ147 (#1302): the trial policy's kept vertices, decomposed, against the floor of the same bounds ------
  // docs/MESH_REDUCTION.md §9 on this fixture: under the consumer's policy (boundary runs of 8, the Delaunay post-pass,
  // the deformation-load order) parts's replay keeps a boundary at B* and an interior the motion cut leaves (MQ144); a
  // mesh built over an outline whose vertices may move outward, with the interior only at the joints, passes every
  // static row and motion with fewer vertices and bindings (MQ145); the source starts at several times that floor
  // (MQ146); and a declared influence limit bounds no kept vertex of a removal-only reduction (MQ147). Each predicate is
  // also read on a run or a plant that must make it fire, named in its line.
  const trialPolicy: Partial<MeshReductionInput> = { boundaryRuns: abRuns, retriangulate: 'delaunay', removalOrder: 'deformation-load' };
  const abTrial = lazily(() => {
    const full = abReduce(trialPolicy);
    const steps = opsOf(full).length;
    const cut = bisect(trialPolicy, steps, 't');
    const bstar = (full.report.candidates[0]?.geometry?.rows ?? []).find((r) => r.code === 'MQ_BOUNDARY_NECESSARY')?.value ?? null;
    return { full, steps, cut, bstar };
  });
  /** Every vertex a mesh keeps, in one bucket each: boundary at and above B*, interior the motion cut leaves, interior a static row keeps. */
  const bucketsOf = (kept: SourceMesh, full: SourceMesh, bstar: number, plant: 'motion-against-the-source' | null = null) => {
    const fullInterior = full.points.length - full.hull;
    const keptInterior = kept.points.length - kept.hull;
    return {
      atBstar: Math.min(kept.hull, bstar),
      aboveBstar: Math.max(0, kept.hull - bstar),
      motionCut: plant === 'motion-against-the-source' ? sourceInterior - fullInterior : keptInterior - fullInterior,
      staticRow: fullInterior,
    };
  };
  const bucketSum = (b: { atBstar: number; aboveBstar: number; motionCut: number; staticRow: number }): number => b.atBstar + b.aboveBstar + b.motionCut + b.staticRow;
  const bindingsOf = (m: SourceMesh): number => (m.weights ?? []).reduce((n, w) => n + w.length, 0);
  /** The floor: the relocated outline and one vertex on the centre line at each joint, its share there the fixture's own. */
  const abFloor = lazily(() => {
    const outline = abRelocatedOutline(ab.boundary, abMask, [0, 0.5, 0.9], 1);
    const centre = (x: number): MqPt => {
      const u = (x - AB_W / 2) / (148 * AB_SCALE);
      return [x, r6(AB_H / 2 - 10 * AB_SCALE + 12 * AB_SCALE * Math.min(1, u * u))];
    };
    const joints = [centre(AB_JOINT_B), centre(AB_JOINT_C)];
    const points = [...outline, ...joints];
    const mesh = abMeshOver(outline, joints, (i) => abWeightAt(points[i][0]));
    return { outline, joints, mesh };
  });

  unit('MQ144-MQ147', () => {
    mcGuard('MQ144', () => {
      const probes: string[] = [];
      const { full, steps, cut, bstar } = abTrial();
      const kept = cut.chosen?.mesh ?? null;
      const { chosen: strictChosen } = abBisected();
      if (full.mesh === null || kept === null || bstar === null || cut.report === null) probes.push(`the trial policy returned ${full.mesh === null ? 'no mesh' : 'a mesh'}, B* ${bstar}, a chosen replay ${kept === null ? 'none' : 'present'}`);
      else {
        const b = bucketsOf(kept, full.mesh, bstar);
        if (bucketSum(b) !== kept.points.length) probes.push(`the buckets ${JSON.stringify(b)} sum to ${bucketSum(b)} against the ${kept.points.length} vertices kept`);
        if (b.aboveBstar !== 0 || kept.hull !== full.mesh.hull) probes.push(`the replay keeps ${kept.hull} boundary vertices against B* ${bstar} and the full run's ${full.mesh.hull}; required the boundary at B*, every boundary operation inside the cut`);
        if (b.staticRow !== 0) probes.push(`the fully reduced result keeps ${b.staticRow} interior vertices; required none — no static row keeps an interior vertex on this fixture`);
        if (!(b.motionCut > 0)) probes.push(`the motion cut leaves ${b.motionCut} interior vertices; required some — the replay stops before the interior is emptied`);
        if (!cut.report.candidates[0].accepted) probes.push(`the chosen replay is not accepted over every frame (held out included)`);
        // The rewind loss — what the full run removed after the accepted step — is the whole of the replay's excess over the full run.
        const rewind = kept.points.length - full.mesh.points.length;
        if (rewind !== b.motionCut + (kept.hull - full.mesh.hull)) probes.push(`the rewind loss ${rewind} is not the motion-cut interior ${b.motionCut} plus the boundary removed after the step ${kept.hull - full.mesh.hull}`);
        const planted = bucketsOf(kept, full.mesh, bstar, 'motion-against-the-source');
        if (bucketSum(planted) === kept.points.length) probes.push('the plant — the motion bucket read against the source rather than the fully reduced result — still sums to the kept vertices');
        if (strictChosen?.mesh != null && strictChosen.mesh.hull - bstar === 0) probes.push(`the plant — MQ88's strict replay — keeps its boundary at B* too (${strictChosen.mesh.hull}), so the boundary predicate cannot fire`);
      }
      const held = probes.length === 0;
      const b = kept !== null && full.mesh !== null && bstar !== null ? bucketsOf(kept, full.mesh, bstar) : null;
      say(
        'MQ144_UNDER_THE_TRIAL_POLICY_THE_REPLAY_KEEPS_ITS_BOUNDARY_AT_B_STAR_AND_ONLY_INTERIOR_THE_MOTION_CUT_LEAVES_AND_THE_BUCKETS_SUM_TO_ITS_VERTICES',
        held,
        probeDetail(held, probes, `boundary runs 8 + Delaunay post-pass + deformation-load order, bisected on grid in ${cut.replays} replays over ${steps} operations: step ${cut.lo}, ${counts(kept)}; buckets — boundary at B* ${b?.atBstar}, above B* ${b?.aboveBstar}, interior the motion cut leaves ${b?.motionCut}, interior a static row keeps ${b?.staticRow} (fully reduced ${counts(full.mesh)}; rewind loss ${kept !== null && full.mesh !== null ? kept.points.length - full.mesh.points.length : '?'}); plants: the motion bucket read against the source sums to ${b === null || full.mesh === null || bstar === null || kept === null ? '?' : bucketSum(bucketsOf(kept, full.mesh, bstar, 'motion-against-the-source'))}, MQ88's strict replay keeps ${strictChosen?.mesh?.hull ?? '?'} boundary vertices against B* ${bstar}`),
        'issue #1302 asks where the kept vertices come from before any mechanism is proposed; on the public fixture every one is either the removal-only boundary floor or interior the replay cut before the reduction reached it',
      );
    });

    mcGuard('MQ145', () => {
      const probes: string[] = [];
      const { cut } = abTrial();
      const kept = cut.chosen?.mesh ?? null;
      const { outline, joints, mesh } = abFloor();
      const st = abMeasure('floor', mesh);
      const mo = abCompare([{ id: 'floor', model: abBuild(dir, 'ab-floor', mesh) }], []);
      const local = row(mo, 'MQ_LOCAL_DEFORMATION');
      if (kept === null) probes.push('the trial policy chose no replay to compare with');
      else {
        if (!(mesh.points.length < kept.points.length)) probes.push(`the floor keeps ${mesh.points.length} vertices against the trial replay's ${kept.points.length}; required fewer`);
        if (!(bindingsOf(mesh) < bindingsOf(kept))) probes.push(`the floor carries ${bindingsOf(mesh)} bindings against the trial replay's ${bindingsOf(kept)}; required fewer`);
      }
      if (st.candidates[0].geometry?.verdict !== 'pass' || !st.candidates[0].accepted) probes.push(`the floor's static rows: ${(st.candidates[0].geometry?.rows ?? []).filter((r) => r.state === 'fail').map((r) => `${r.code} ${r.value}`).join(', ')}; required every row passing`);
      if (local?.state !== 'pass' || !mo.candidates[0].accepted || (row(mo, 'MQ_INVERSION')?.value ?? 1) !== 0) probes.push(`the floor in motion: ${mvSaid(local)}, MQ_INVERSION ${row(mo, 'MQ_INVERSION')?.value}, accepted ${mo.candidates[0].accepted}; required within 1, no inversion, every frame held out`);
      // Plant 1: the same outline with no interior vertex — the joints are what the motion needs.
      const bare = abMeshOver(outline, [], (i) => abWeightAt(outline[i][0]));
      const bareMo = abCompare([{ id: 'bare', model: abBuild(dir, 'ab-floor-bare', bare) }], []);
      const bareLocal = row(bareMo, 'MQ_LOCAL_DEFORMATION');
      if (bareMo.candidates[0].accepted) probes.push(`the plant — the floor's outline with no interior — is accepted in motion (${mvSaid(bareLocal)}), so the motion predicate cannot fire`);
      // Plant 2: the outline vertex furthest along x pushed the bound plus a pixel out fails the deviation row, by name.
      let far = 0;
      for (let i = 1; i < mesh.hull; i++) if (mesh.points[i][0] > mesh.points[far][0]) far = i;
      const pushedPoints = mesh.points.map(([x, y], i): MqPt => (i === far ? [r6(x + 2), y] : [x, y]));
      const pushed: SourceMesh = { ...mesh, points: pushedPoints, uvs: pushedPoints.flatMap(([x, y]) => [r6(x / AB_W), r6(y / AB_H)]) };
      const pushedDev = (abMeasure('pushed', pushed).candidates[0].geometry?.rows ?? []).find((r) => r.code === 'MQ_BOUNDARY_DEVIATION');
      if (pushedDev?.state !== 'fail') probes.push(`the plant — floor vertex ${far} pushed 2 px out — reads MQ_BOUNDARY_DEVIATION ${pushedDev?.value} ${pushedDev?.state}; required a fail`);
      const held = probes.length === 0;
      say(
        'MQ145_A_MESH_OVER_A_RELOCATED_OUTLINE_WITH_THE_INTERIOR_ONLY_AT_THE_JOINTS_PASSES_EVERY_STATIC_ROW_AND_MOTION_WITH_FEWER_VERTICES_AND_BINDINGS_THAN_THE_TRIAL_REPLAY',
        held,
        probeDetail(held, probes, `outline over the source hull's vertices moved 0, 0.5 or 0.9 px out: ${outline.length}; + ${joints.length} on the centre line at the joints = ${counts(mesh)}, ${bindingsOf(mesh)} bindings, against the trial replay's ${counts(kept)}, ${kept === null ? '?' : bindingsOf(kept)}; static ${st.candidates[0].geometry?.verdict}, motion ${mvSaid(local)}, every frame held out; plants: no interior ${mvSaid(bareLocal)} — refused, vertex ${far} pushed 2 px reads MQ_BOUNDARY_DEVIATION ${pushedDev?.value} — fail`),
        'issue #1302 asks for the smallest mesh the trial\'s bounds admit, by any construction, as the floor the search is measured against; this one is built, not searched, and it needs positions the source does not have',
      );
    });

    mcGuard('MQ146', () => {
      const probes: string[] = [];
      const { mesh } = abFloor();
      const { cut } = abTrial();
      const src = ab.mesh;
      const many = (floor: SourceMesh): boolean => src.points.length > 3 * floor.points.length && sourceInterior > floor.points.length;
      if (!many(mesh)) probes.push(`the source holds ${counts(src)} against the floor's ${counts(mesh)}; required more than three times its vertices and more interior vertices than it holds in all`);
      if (cut.chosen?.mesh != null && many(cut.chosen.mesh)) probes.push(`the plant — the trial replay (${counts(cut.chosen.mesh)}) read as the floor — reads as a source three times over too, so the predicate cannot fire`);
      const held = probes.length === 0;
      say(
        'MQ146_THE_SOURCE_STARTS_AT_MORE_THAN_THREE_TIMES_THE_FLOOR_AND_ITS_INTERIOR_ALONE_EXCEEDS_IT',
        held,
        probeDetail(held, probes, `source ${counts(src)} (contour at tolerance 1, grid every ${AB_SPACING} px) against the floor's ${counts(mesh)}; the plant (the trial replay, ${counts(cut.chosen?.mesh ?? null)}) is not three times under the source`),
        'issue #1302 (d): how many vertices the source has before any reduction, against the floor the same bounds admit — the reduction only removes, so its start is the dependant\'s sampling',
      );
    });

    mcGuard('MQ147', () => {
      const probes: string[] = [];
      const { full } = abTrial();
      const limited = abReduce({ ...trialPolicy, influences: { maxInfluences: 1, minWeight: 0.5 } });
      const sameAsSource = (r: AbRun): string | null => {
        if (r.mesh === null) return 'no mesh';
        const m = r.mesh;
        for (let v = 0; v < m.indexMap.length; v++) {
          const to = m.indexMap[v];
          if (to === null) continue;
          // The reduction writes a vertex's bindings in its canonical order (share, then bone order), so compare them by bone.
          const byBone = (w: Array<{ bone: string; weight: number }> | undefined): string => JSON.stringify([...(w ?? [])].sort((p, q) => (p.bone < q.bone ? -1 : p.bone > q.bone ? 1 : 0)));
          if (byBone(m.weights?.[to]) !== byBone(ab.mesh.weights?.[v])) return `source vertex ${v} carries ${JSON.stringify(m.weights?.[to])} against the source's ${JSON.stringify(ab.mesh.weights?.[v])}`;
        }
        return null;
      };
      const widest = (m: SourceMesh | null): number => (m === null ? -1 : Math.max(...(m.weights ?? []).map((w) => w.length)));
      const own = sameAsSource(limited);
      if (own !== null) probes.push(`with influences { maxInfluences: 1, minWeight: 0.5 } declared: ${own}; required every kept vertex's bindings the source's`);
      if (limited.mesh === null || full.mesh === null || bindingsOf(limited.mesh) !== bindingsOf(full.mesh)) probes.push(`bindings ${limited.mesh === null ? '?' : bindingsOf(limited.mesh)} under the limit against ${full.mesh === null ? '?' : bindingsOf(full.mesh)} under { 4, 0 }; required the same`);
      if (!(widest(limited.mesh) > 1)) probes.push(`the widest kept vertex carries ${widest(limited.mesh)} influences; required more than the declared 1, or the fixture tests nothing`);
      // Plant: the same limit applied on the dependant's side, to the source before the call — the bindings the limit would buy.
      const pruned: SourceMesh = { ...ab.mesh, weights: (ab.mesh.weights ?? []).map((w) => [w.reduce((a, b) => (b.weight > a.weight ? b : a))].map((b) => ({ bone: b.bone, weight: 1 }))) };
      const prunedRun = abReduce({ ...trialPolicy, source: pruned });
      if (sameAsSource(prunedRun) === null) probes.push('the plant — the source pruned to one influence before the call — reads as carrying the source\'s bindings');
      const held = probes.length === 0;
      say(
        'MQ147_A_DECLARED_INFLUENCE_LIMIT_PRUNES_NO_KEPT_VERTEX_OF_A_REMOVAL_ONLY_REDUCTION_SO_THE_RESULTS_BINDINGS_ARE_THE_SOURCES',
        held,
        probeDetail(held, probes, `trial policy with influences { 1, 0.5 }: ${counts(limited.mesh)}, ${limited.mesh === null ? '?' : bindingsOf(limited.mesh)} bindings, widest kept vertex ${widest(limited.mesh)} influences, every kept vertex the source's; under { 4, 0 }: ${full.mesh === null ? '?' : bindingsOf(full.mesh)}; the plant (pruned before the call): ${counts(prunedRun.mesh)}, ${prunedRun.mesh === null ? '?' : bindingsOf(prunedRun.mesh)} bindings — ${sameAsSource(prunedRun)}`),
        'issue #1302 item 2 asks what a declared minWeight / maxInfluences does to bindings: §6 applies the limit to interpolated weights only, so on a reduction that inserts nothing it moves no binding — the influence count is the source\'s',
      );
    });
  });

  // --- MQ152–MQ155 (#1315): where a candidate's motion rows broke, opt-in on the comparison's report ----------------
  // docs/MESH_REDUCTION.md §10 *Failure localisation*: `overBound` lists the samples over the local-deformation bound
  // with the candidate triangle that carries each, and each triangle's worst value over the selection frames. The
  // subject is the trial policy's fully reduced result (MQ144's, refused in motion), posed against the source. The
  // card's control (a) — that the vertices the listed triangles span are a subset of the rewind's — is not here: the
  // listed triangles are the candidate's own, so they span only vertices the full run kept, which the rewind's kept
  // set excludes by its definition; measured, the intersection is empty (docs/MESH_REDUCTION.md §10).
  type ObRequest = MotionComparisonInput['overBound'];
  const obInput = (model: string, selection: string[], overBound: ObRequest | null | undefined): MotionComparisonInput => ({
    reference: { id: 'source', model: reference },
    candidates: [{ id: 'full', model }],
    attachments: [{ attachment: abAttachment, art: abArt, finalThreshold: 1, minArtSamples: 1, regions: [] }],
    referenceArtFit: mvStrict,
    candidateArtFit: mvStrict,
    schedule: { frames: ['setup', { animation: 'bend_b', fps: 12 }, { animation: 'bend_c', fps: 12 }], phases: ['grid', 'irr'], physics: { mode: 'none' }, selection },
    bounds: { maxLocalDeformation: 1 },
    motionRequired: true,
    perFrame: false,
    ...(overBound === undefined ? {} : { overBound: overBound as ObRequest }),
  });
  const obCompare = (model: string, selection: string[], overBound: ObRequest | null | undefined, plant: ComparePlant | null = null): MeshQualityReport =>
    plant === null ? compareMeshesInMotion(obInput(model, selection, overBound)) : compareMeshesInMotionPlanted(obInput(model, selection, overBound), plant);
  /** The trial policy's fully reduced result as a build, and the frame ids of each phase the strict walk named. */
  const obFull = lazily(() => {
    // The full run alone (MQ144's `abTrial().full`, through the memo) — not the bisection, which nothing here reads.
    const full = abReduce(trialPolicy);
    const model = full.mesh === null ? null : abBuild(dir, 'ab-trial-full-152', full.mesh);
    const walked = model === null ? [] : (obCompare(model, [], undefined).candidates[0].motion?.schedule.walked ?? []);
    return {
      mesh: full.mesh,
      model,
      grid: walked.filter((f) => f.phase === 'grid').map((f) => f.id),
      irr: walked.filter((f) => f.phase === 'irr').map((f) => f.id),
    };
  });
  /** Every sample the art and the source hull give — the most a row can list, so a cap at it lists them all. */
  const obEvery = abMask.width * abMask.height + ab.mesh.hull;
  /** §3's domain order of a listed sample: art pixels row by row, then hull vertices. */
  const domainKey = (at: { pixel?: [number, number]; vertex?: number }): number => (at.pixel !== undefined ? at.pixel[1] * abMask.width + at.pixel[0] : abMask.width * abMask.height + (at.vertex ?? 0));
  const obRow = (r: MeshQualityReport) => r.candidates[0]?.overBound?.rows.find((x) => x.code === 'MQ_LOCAL_DEFORMATION' && x.region === null);
  const obTable = (r: MeshQualityReport, code: string) => r.candidates[0]?.overBound?.triangles.find((x) => x.code === code);

  unit('MQ152', () => {
    mcGuard('MQ152', () => {
      const probes: string[] = [];
      const { mesh, model, irr } = obFull();
      // Selection = the irr frames (grid held out): the table reads only those, the listing reads every frame.
      const read = (plant: ComparePlant | null): string[] => {
        const out: string[] = [];
        if (mesh === null || model === null) return ['the trial policy returned no mesh'];
        const r = obCompare(model, irr, { maxSamples: obEvery, triangles: 'all' }, plant);
        const local = row(r, 'MQ_LOCAL_DEFORMATION');
        const listed = obRow(r);
        const table = obTable(r, 'MQ_LOCAL_DEFORMATION');
        const selection = local?.motion?.byRole.selection ?? null;
        if (local === undefined || listed === undefined || table === undefined || selection === null || selection.value === null) return [`row ${local?.state}, listing ${listed === undefined ? 'absent' : 'present'}, table ${table === undefined ? 'absent' : 'present'}, selection reading ${JSON.stringify(selection)}`];
        const byTriangle = new Map(table.values.map((v) => [v.triangle, v.value]));
        const most = Math.max(...table.values.map((v) => v.value));
        if (most !== selection.value) out.push(`the table's largest value is ${most} against the row's worst over the selection frames ${selection.value}`);
        const top = listed.samples[0];
        if (top === undefined || top.value !== local.value) out.push(`the first listed sample reads ${top?.value} against the row's worst ${local.value}`);
        // Every listed sample at a selection frame reads no more than its triangle's entry, and the triangle is the candidate's.
        for (const s of listed.samples) {
          const t = mesh.triangles.slice(s.triangle * 3, s.triangle * 3 + 3);
          if (JSON.stringify(t) !== JSON.stringify(s.corners)) {
            out.push(`sample ${JSON.stringify(s.at)} names triangle ${s.triangle} with corners ${s.corners.join(', ')}; the candidate's triangle ${s.triangle} is ${t.join(', ')}`);
            break;
          }
          const entry = byTriangle.get(s.triangle);
          if (s.frame.role === 'selection' && (entry === undefined || s.value > entry)) {
            out.push(`sample ${JSON.stringify(s.at)} reads ${s.value} at selection frame ${s.frame.id} in triangle ${s.triangle}, whose entry is ${entry}`);
            break;
          }
        }
        // The selection's worst sample: its triangle's entry is the selection's worst.
        const atWorst = listed.samples.filter((s) => s.frame.role === 'selection');
        if (atWorst.length > 0 && byTriangle.get(atWorst[0].triangle) !== atWorst[0].value) out.push(`the worst sample at a selection frame reads ${atWorst[0].value} in triangle ${atWorst[0].triangle}, whose entry is ${byTriangle.get(atWorst[0].triangle)}`);
        return out;
      };
      probes.push(...read(null));
      const plants: Array<[ComparePlant, number]> = (['over-bound-reference-carrier', 'over-bound-table-every-frame'] as ComparePlant[]).map((p) => [p, read(p).length]);
      for (const [p, n] of plants) if (n === 0) probes.push(`the plant ${p} reads as agreeing too, so the predicate cannot fire`);
      const r = mesh !== null && model !== null ? obCompare(model, irr, { maxSamples: 1, triangles: 'all' }) : null;
      const local = r === null ? undefined : row(r, 'MQ_LOCAL_DEFORMATION');
      const table = r === null ? undefined : obTable(r, 'MQ_LOCAL_DEFORMATION');
      const held = probes.length === 0;
      say(
        'MQ152_THE_PER_TRIANGLE_MAXIMUM_AGREES_WITH_THE_ROWS_WORST_OVER_THE_SELECTION_AND_WITH_THE_WORST_SAMPLES_CARRYING_TRIANGLE',
        held,
        probeDetail(
          held,
          probes,
          `the trial policy's full run, irr frames selected (${irr.length}), grid held out: MQ_LOCAL_DEFORMATION ${local?.value} over every frame, ${local?.motion?.byRole.selection?.value} over the selection; the table lists ${table?.values.length} triangles, largest ${table === undefined ? '?' : Math.max(...table.values.map((v) => v.value))}; plants — ${plants.map(([p, n]) => `${p}: ${n} disagreement(s)`).join(', ')}`,
        ),
        'issue #1315: the table is the cheaper companion of the listing, so it has to be the same carriers and the same distances — its maximum is the row\'s worst over the selection, and a listed sample\'s triangle is the candidate\'s own',
      );
    });
  });

  unit('MQ153', () => {
    mcGuard('MQ153', () => {
      const probes: string[] = [];
      const { model, grid } = obFull();
      const capOf = (total: number): number => Math.max(1, Math.floor(total / 4));
      let said = '';
      const read = (plant: ComparePlant | null): string[] => {
        if (model === null) return ['the trial policy returned no mesh'];
        const all = obRow(obCompare(model, grid, { maxSamples: obEvery, triangles: 'over-bound' }));
        if (all === undefined || all.total === 0 || all.samples.length !== all.total) return [`the uncapped listing: ${all === undefined ? 'absent' : `${all.samples.length} listed of ${all.total}`}; required every over-bound sample listed, and some`];
        const cap = capOf(all.total);
        const capped = obRow(obCompare(model, grid, { maxSamples: cap, triangles: 'over-bound' }, plant));
        if (capped === undefined) return ['the capped listing is absent'];
        const out: string[] = [];
        if (capped.samples.length !== cap) out.push(`${capped.samples.length} listed under a cap of ${cap}`);
        if (capped.total !== all.total) out.push(`the capped call states ${capped.total} over the bound against the uncapped ${all.total}`);
        if (JSON.stringify(capped.samples) !== JSON.stringify(all.samples.slice(0, cap))) out.push('the capped listing is not the first entries of the uncapped one');
        const order = all.samples.findIndex((s, i) => i > 0 && (s.value > all.samples[i - 1].value || (s.value === all.samples[i - 1].value && domainKey(s.at) <= domainKey(all.samples[i - 1].at))));
        if (order !== -1) out.push(`the uncapped listing breaks worst-first, then domain order, at entry ${order}`);
        const floor = capped.samples[capped.samples.length - 1]?.value ?? Infinity;
        const above = all.samples.slice(cap).filter((s) => s.value > floor).length;
        if (above > 0) out.push(`${above} unlisted samples read more than the last listed one (${floor})`);
        if (plant === null) said = `${all.total} samples over the bound; capped at ${cap}: ${capped.samples.length} listed, ${capped.total} stated, values ${capped.samples[0]?.value} down to ${floor}`;
        return out;
      };
      probes.push(...read(null));
      const plants: Array<[ComparePlant, number]> = (['over-bound-domain-order', 'over-bound-total-is-listed'] as ComparePlant[]).map((p) => [p, read(p).length]);
      for (const [p, n] of plants) if (n === 0) probes.push(`the plant ${p} holds the cap too, so the predicate cannot fire`);
      const held = probes.length === 0;
      say(
        'MQ153_A_CAP_BELOW_THE_OVER_BOUND_COUNT_LISTS_THE_WORST_SAMPLES_FIRST_AND_STATES_THE_COUNT_OF_ALL_OF_THEM',
        held,
        probeDetail(held, probes, `the trial policy's full run, grid selected: ${said}; plants — ${plants.map(([p, n]) => `${p}: ${n} fault(s)`).join(', ')}`),
        'issue #1315: a full listing is as large as the art, so the caller caps it — and a capped listing is only usable if it is the worst ones and says how many it left out',
      );
    });
  });

  unit('MQ154', () => {
    mcGuard('MQ154', () => {
      const probes: string[] = [];
      const { model, grid } = obFull();
      /** The parsed text with the two keys the field adds removed, written again — the bytes a call without it must write. */
      const without = (text: string): string => {
        const doc = JSON.parse(text) as { effective: Record<string, unknown>; reference: Record<string, unknown> | null; candidates: Array<Record<string, unknown>> };
        delete doc.effective.overBound;
        for (const c of doc.candidates) delete c.overBound;
        return `${JSON.stringify(doc, null, 2)}\n`;
      };
      const keys = (text: string): string[] => {
        const doc = JSON.parse(text) as { effective: Record<string, unknown>; reference: Record<string, unknown> | null; candidates: Array<Record<string, unknown>> };
        return [...('overBound' in doc.effective ? ['effective'] : []), ...(doc.reference !== null && 'overBound' in doc.reference ? ['reference'] : []), ...doc.candidates.flatMap((c, i) => ('overBound' in c ? [`candidates[${i}]`] : []))];
      };
      const subjects: Array<{ name: string; off: () => string; on: () => string; planted: () => string }> = [];
      if (model !== null) {
        subjects.push({
          name: "MQ85's trial full run, grid selected",
          off: () => writeMeshQualityReport(obCompare(model, grid, undefined)),
          on: () => writeMeshQualityReport(obCompare(model, grid, { maxSamples: 3, triangles: 'all' })),
          planted: () => writeMeshQualityReport(obCompare(model, grid, undefined, 'over-bound-echo-when-unset')),
        });
      }
      const strict = memoReduceMesh(mvReduceInput(mvSrc));
      if (strict.mesh !== null) {
        const source = mvBuild(dir, 'mv-source-154', mvSrc);
        const cand = mvBuild(dir, 'mv-strict-154', strict.mesh);
        const mv = (over: ObRequest | undefined, plant: ComparePlant | null = null): string => {
          const input: MotionComparisonInput = {
            reference: { id: 'source', model: source },
            candidates: [{ id: 'strict', model: cand }],
            attachments: [{ attachment: { skin: null, slot: 'ramp', attachment: 'ramp' }, art: { mask: mvMask, threshold: 1, frame: mvFrame }, finalThreshold: 1, minArtSamples: 1, regions: [] }],
            referenceArtFit: mvStrict,
            candidateArtFit: mvStrict,
            schedule: { frames: ['setup', { animation: 'idle', fps: 12 }], phases: ['grid', 'irr'], physics: { mode: 'none' }, selection: [] },
            bounds: { maxLocalDeformation: 1 },
            motionRequired: true,
            perFrame: true,
            ...(over === undefined ? {} : { overBound: over }),
          };
          return writeMeshQualityReport(plant === null ? compareMeshesInMotion(input) : compareMeshesInMotionPlanted(input, plant));
        };
        subjects.push({ name: "MQ79's strict reduction, every frame held out", off: () => mv(undefined), on: () => mv({ maxSamples: 3, triangles: 'over-bound' }), planted: () => mv(undefined, 'over-bound-echo-when-unset') });
      }
      if (subjects.length < 2) probes.push(`${subjects.length} of 2 subjects built`);
      const lines: string[] = [];
      let plantFired = 0;
      for (const s of subjects) {
        const off = s.off();
        const offAgain = s.off();
        const on = s.on();
        if (off !== offAgain) probes.push(`${s.name}: two calls without the field write different texts`);
        if (keys(off).length > 0) probes.push(`${s.name}: without the field the text carries overBound at ${keys(off).join(', ')}`);
        if (JSON.stringify(keys(on)) !== JSON.stringify(['effective', 'candidates[0]'])) probes.push(`${s.name}: with the field overBound sits at [${keys(on).join(', ')}]; required the echo and the candidate only`);
        if (without(off) !== off) probes.push(`${s.name}: the text without the field does not survive a parse and rewrite, so the comparison below reads nothing`);
        if (without(on) !== off) probes.push(`${s.name}: with the field, the text less its two keys differs from the text without it`);
        const planted = s.planted();
        if (keys(planted).length > 0) plantFired++;
        lines.push(`${s.name}: ${off.length} bytes without, ${on.length} with (the block ${on.length - off.length} more)`);
      }
      if (plantFired !== subjects.length) probes.push(`the plant (the field echoed when left out) shows on ${plantFired} of ${subjects.length} subjects, so the predicate cannot fire`);
      const held = probes.length === 0;
      say(
        'MQ154_WITHOUT_OVER_BOUND_A_POSED_COMPARISON_WRITES_THE_SAME_TEXT_AND_WITH_IT_ONLY_THE_BLOCK_AND_THE_ECHO_ARE_ADDED',
        held,
        probeDetail(held, probes, `${lines.join('; ')}; the plant (echoed when left out) shows on ${plantFired} of ${subjects.length}`),
        'issue #1315: the field changes nothing in acceptance, verdicts or any existing byte — the bytes against the tree before it are measured out of suite (docs/MESH_REDUCTION.md §10), and this holds the shape of that comparison',
      );
    });
  });

  unit('MQ155', () => {
    mcGuard('MQ155', () => {
      const probes: string[] = [];
      const refused = (overBound: unknown, plant: ComparePlant | null, models: 'unreadable' | 'readable'): { code: string; message: string } | null => {
        const m = models === 'unreadable' ? '{ not a model document' : reference;
        try {
          if (plant === null) compareMeshesInMotion(obInput(m, [], overBound as ObRequest));
          else compareMeshesInMotionPlanted(obInput(m, [], overBound as ObRequest), plant);
          return null;
        } catch (err) {
          if (err instanceof MeshReductionError) return { code: err.code, message: err.message };
          return { code: `(not a MeshReductionError: ${(err as Error).name})`, message: (err as Error).message };
        }
      };
      const cases: Array<[string, unknown, string]> = [
        ['null', null, 'overBound is null'],
        ['a number', 3, 'overBound is 3'],
        ['maxSamples 0', { maxSamples: 0, triangles: 'all' }, 'overBound.maxSamples is 0'],
        ['maxSamples 2.5', { maxSamples: 2.5, triangles: 'all' }, 'overBound.maxSamples is 2.5'],
        ['maxSamples left out', { triangles: 'all' }, 'overBound.maxSamples is undefined'],
        ["triangles 'some'", { maxSamples: 2, triangles: 'some' }, 'overBound.triangles is "some"'],
        ['triangles left out', { maxSamples: 2 }, 'overBound.triangles is undefined'],
      ];
      const lines: string[] = [];
      for (const [name, value, names] of cases) {
        // An unreadable model beside it: the field is refused before any build is read.
        const r = refused(value, null, 'unreadable');
        if (r?.code !== 'COMPARE_INPUT_MISSING' || !r.message.includes(names)) probes.push(`${name}: ${r?.code ?? 'compared'} — ${r?.message}; required COMPARE_INPUT_MISSING naming "${names}", before any build is read`);
        else lines.push(name);
      }
      const planted = refused(null, 'over-bound-unvalidated', 'readable');
      if (planted !== null) probes.push(`the plant (the field not validated): null is refused anyway — ${planted.code}`);
      const held = probes.length === 0;
      say(
        'MQ155_A_MALFORMED_OVER_BOUND_REQUEST_IS_REFUSED_NAMING_THE_FIELD_BEFORE_ANY_BUILD_IS_READ',
        held,
        probeDetail(held, probes, `refused naming the field: ${lines.join(', ')}; the plant (no validation) compares on null`),
        'issue #1315: no count is assumed and no table is chosen for the caller, and null is not a request — asking for nothing is leaving the field out',
      );
    });
  });
}
