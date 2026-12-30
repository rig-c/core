import { type MqPt, mqMask } from '../../support/mesh-quality-probes.ts';
import { probeDetail } from '../../support/report.ts';
import {
  type MeasureRow, type ReducedMesh, type RefinementRegion, type Termination, type ArtFitBounds,
  measureMeshQuality, type MeshReductionInput, reduceMesh, earClip, writeMeshQualityReport,
  type RemappedDeformKey,
} from '../../../src/mesh.ts';
import { mqMesh, mqInput, mqRows, mqRow, mqSay, mqEdgePairs, mqOverBound, mqInRegionOrBand, mqSayEnd } from './geometry.ts';
import type { qualityFixtures } from './fixtures.ts';

export function runReduction(fixtures: ReturnType<typeof qualityFixtures>): void {
  const {
    rectMask, frame, say, inward, strict, W, H, X0, Y0, dir, inRect, X1, Y1, C, mqReduceInput, lattice,
    regionTargets, dense, wave, nearRegion, mqReduce, everySource, weighted, noProtection,
  } = fixtures;

  // ---------------------------------------------------------------------------
  // stage B2: reduceMesh — reduction and refinement, two operations composed
  // ---------------------------------------------------------------------------

  // --- MQ46: reduction alone (no region): fewer vertices, every bound held; a bound that blocks every step is named --
  {
    const probes: string[] = [];
    const run = mqReduce('reduction alone, the lattice', mqReduceInput(lattice));
    const { mesh, report } = run;
    const t = report.termination;
    const cand = report.candidates[0];
    if (mesh === null) probes.push(`no mesh: ${mqSayEnd(t)}`);
    else {
      if (mesh.points.length >= lattice.points.length) probes.push(`${lattice.points.length} vertices in, ${mesh.points.length} out`);
      if (cand?.accepted !== true || cand.geometry?.verdict !== 'pass') probes.push(`verdict ${cand?.geometry?.verdict}, accepted ${cand?.accepted}: ${mqRows(report).filter((r) => r.state === 'fail').map(mqSay).join(', ')}`);
      if (cand?.changes?.insertedVertices !== 0 || cand.changes.removedVertices !== lattice.points.length - mesh.points.length) probes.push(`changes ${JSON.stringify(cand?.changes)}`);
      if (t?.reason !== 'no-further-valid-reduction') probes.push(`termination ${mqSayEnd(t)}`);
      // Survivors keep position and UV bit for bit (P19), read through the index map the result states.
      mesh.indexMap.forEach((r, s) => {
        if (r === null) return;
        if (mesh.points[r][0] !== lattice.points[s][0] || mesh.points[r][1] !== lattice.points[s][1] || mesh.uvs[2 * r] !== lattice.uvs[2 * s] || mesh.uvs[2 * r + 1] !== lattice.uvs[2 * s + 1]) probes.push(`source vertex ${s} moved or changed UV as result vertex ${r}`);
      });
      // The result measured again by the B1 operation on its own, against the same art and the source hull.
      const again = measureMeshQuality(mqInput(rectMask, frame, mesh, { artFit: strict, maxBoundaryDeviation: 0, regions: [] }, { referenceHull: lattice.points.slice(0, lattice.hull) }));
      if (again.candidates[0]?.accepted !== true) probes.push(`measured again on its own, the result is not accepted: ${mqRows(again).filter((r) => r.state === 'fail').map(mqSay).join(', ')}`);
      if (writeMeshQualityReport(report).toLowerCase().includes('minimal')) probes.push('the report says "minimal"');
    }
    // The plant: an octagon, every vertex on the hull and none collinear, with the boundary held at 0 — every removal moves the hull.
    const cut = 6;
    const octagon: MqPt[] = [[X0 + cut, Y0], [X1 - cut, Y0], [X1, Y0 + cut], [X1, Y1 - cut], [X1 - cut, Y1], [X0 + cut, Y1], [X0, Y1 - cut], [X0, Y0 + cut]];
    const octMesh = mqMesh(octagon, earClip(octagon), octagon.length, H, W);
    const loose: ArtFitBounds = { minCoverage: 0, maxOvershoot: W, maxUndercut: W };
    const blocked = mqReduce('reduction alone, every step blocked', mqReduceInput(octMesh, { sourceBounds: loose, targets: { artFit: loose, maxBoundaryDeviation: 0, regions: [] } }));
    const bt = blocked.report.termination;
    if (bt?.reason !== 'no-further-valid-reduction' || !bt.blockingConstraint.startsWith('MQ_BOUNDARY_DEVIATION:') || bt.candidatesTried !== octagon.length) probes.push(`the octagon: ${mqSayEnd(bt)}, not blocked by MQ_BOUNDARY_DEVIATION after ${octagon.length} candidates`);
    else if (blocked.mesh === null || blocked.mesh.points.length !== octagon.length || blocked.report.candidates[0]?.accepted !== true) probes.push(`the octagon came back with ${blocked.mesh?.points.length} vertices, accepted ${blocked.report.candidates[0]?.accepted}`);
    const held = probes.length === 0;
    say(
      'MQ46_CONTROL_REDUCTION_ALONE_REMOVES_VERTICES_HOLDING_EVERY_BOUND_AND_A_BOUND_THAT_BLOCKS_EVERY_STEP_IS_NAMED',
      held,
      probeDetail(
        held,
        probes,
        `no region: the ${lattice.points.length}-vertex lattice reduced to ${mesh?.points.length} (${mesh?.hull} on the hull) at coverage 1, overshoot 0, undercut 0 and boundary deviation 0, accepted, survivors unmoved, re-measured on their own and accepted; ` +
          `${mqSayEnd(t)}; the octagon with its boundary held at 0: ${mqSayEnd(bt)}; cost ${run.tried} candidate(s) in ${run.ms.toFixed(1)} ms and ${blocked.tried} in ${blocked.ms.toFixed(1)} ms`,
      ),
      'rig-parts#126 (6042150608): the reduction is one of two composed operations and has to pass with the other idle — a step is taken only when every declared bound holds after it, and a stop says which bound stopped it, never that the result is minimal',
    );
  }

  // --- MQ47: refinement alone (every source vertex protected): inserted only in the region and its band, L(R) holds; a bound under one texel is refused --
  {
    const probes: string[] = [];
    const before = measureMeshQuality(mqInput(rectMask, frame, lattice, { artFit: strict, maxBoundaryDeviation: null, regions: [dense] }));
    if (mqRow(before, 'MQ_MAX_EDGE', 'dense')?.state !== 'fail') probes.push(`the source already meets the region: ${mqSay(mqRow(before, 'MQ_MAX_EDGE', 'dense'))}`);
    if (mqRow(before, 'MQ_COVERAGE')?.state !== 'pass') probes.push(`the source does not meet its art bounds: ${mqSay(mqRow(before, 'MQ_COVERAGE'))}`);
    const run = mqReduce('refinement alone, the dense region', mqReduceInput(lattice, { ...regionTargets(dense), protect: everySource(lattice) }));
    const { mesh, report } = run;
    const t = report.termination;
    const outside: string[] = [];
    let over: string[] = [];
    if (mesh === null) probes.push(`no mesh: ${mqSayEnd(t)}`);
    else {
      const cand = report.candidates[0];
      if (mesh.inserted.length === 0 || cand?.changes?.insertedVertices !== mesh.inserted.length || cand.changes.removedVertices !== 0) probes.push(`inserted ${mesh.inserted.length}, changes ${JSON.stringify(cand?.changes)}`);
      if (mesh.indexMap.some((r) => r === null)) probes.push('a protected source vertex was removed');
      for (const r of mesh.inserted) if (!mqInRegionOrBand(mesh.points[r], dense)) outside.push(`${r} at (${mesh.points[r].join(', ')})`);
      if (outside.length > 0) probes.push(`inserted outside the region and its band: ${outside.join(', ')}`);
      over = mqOverBound(mesh, dense);
      if (over.length > 0) probes.push(`L(R) read by the test: ${over.join(', ')}`);
      if (mqRow(report, 'MQ_MAX_EDGE', 'dense')?.state !== 'pass' || cand?.accepted !== true) probes.push(`${mqSay(mqRow(report, 'MQ_MAX_EDGE', 'dense'))}, accepted ${cand?.accepted}`);
      if (t?.reason !== 'no-further-valid-reduction' || !t.blockingConstraint.startsWith('protect:')) probes.push(`termination ${mqSayEnd(t)}, not the reduction finding every source vertex protected`);
      // Inserted vertices last, ascending by (y, x) — the canonical order of §1, read off the points.
      const tail = mesh.inserted.filter((r) => r >= mesh.hull);
      for (let i = 1; i < tail.length; i++) {
        const [p, q] = [mesh.points[tail[i - 1]], mesh.points[tail[i]]];
        if (tail[i] !== tail[i - 1] + 1 || p[1] > q[1] || (p[1] === q[1] && p[0] >= q[0])) probes.push(`inserted interior vertices ${tail[i - 1]} and ${tail[i]} are not consecutive and ascending by (y, x)`);
      }
    }
    // The plant: the same region with a bound under one texel.
    const below = mqReduce('refinement alone, a bound under one texel', mqReduceInput(lattice, { ...regionTargets({ ...dense, maxEdgeLength: 1 / frame.pageScale / 2 }), protect: everySource(lattice) }));
    const pt = below.report.termination;
    if (pt?.reason !== 'invalid-input' || pt.code !== 'REGION_BOUND_BELOW_GRID' || below.mesh !== null) probes.push(`a bound of half a texel: ${mqSayEnd(pt)}, mesh ${below.mesh === null ? 'null' : 'returned'}`);
    const held = probes.length === 0;
    say(
      'MQ47_CONTROL_REFINEMENT_ALONE_INSERTS_ONLY_INSIDE_THE_REGION_AND_ITS_BAND_UNTIL_L_OF_R_HOLDS_AND_A_BOUND_UNDER_ONE_TEXEL_IS_REFUSED',
      held,
      probeDetail(
        held,
        probes,
        `every source vertex protected: the lattice ${mqSay(mqRow(before, 'MQ_MAX_EDGE', 'dense'))} before; ${mesh?.inserted.length} vertices inserted, every one inside the region or its ${dense.transition} px band by the test's own distance, ` +
          `${mqSay(mqRow(report, 'MQ_MAX_EDGE', 'dense'))} and ${mqSay(mqRow(report, 'MQ_TRANSITION', 'dense'))} after, no edge over by the test's own reading, accepted; ${mqSayEnd(t)}; ` +
          `half a texel: ${pt?.reason} ${pt && 'code' in pt ? pt.code : ''}; cost ${run.tried} candidate(s) in ${run.ms.toFixed(1)} ms`,
      ),
      'rig-parts#126 (6042150608): refinement is the other composed operation and has to pass with the reduction idle — P16\'s checkable form, every inserted vertex inside the region or its band, and §5\'s L(R) on the emitted edges, measured whole',
    );
  }

  // --- MQ14: a localised region refines inside and inserts no vertex outside its region and band --
  {
    const probes: string[] = [];
    const narrow: RefinementRegion = { ...dense, transition: 6, grade: 2 };
    const readings: string[] = [];
    for (const region of [dense, narrow]) {
      const { mesh, report } = mqReduce(`composed, band ${region.transition}`, mqReduceInput(lattice, regionTargets(region)));
      if (mesh === null) {
        probes.push(`band ${region.transition}: no mesh: ${mqSayEnd(report.termination)}`);
        continue;
      }
      const outside = mesh.inserted.filter((r) => !mqInRegionOrBand(mesh.points[r], region));
      if (mesh.inserted.length === 0) probes.push(`band ${region.transition}: nothing inserted`);
      if (outside.length > 0) probes.push(`band ${region.transition}: inserted outside the region and its band: ${outside.map((r) => `(${mesh.points[r].join(', ')})`).join(', ')}`);
      const over = mqOverBound(mesh, region);
      if (over.length > 0 || report.candidates[0]?.accepted !== true) probes.push(`band ${region.transition}: accepted ${report.candidates[0]?.accepted}, over ${over.join(', ')}`);
      readings.push(`band ${region.transition}, grade ${region.grade}: ${mesh.inserted.length} inserted, ${report.candidates[0]?.changes?.removedVertices} source vertices removed after, all inside`);
    }
    const held = probes.length === 0;
    say(
      'MQ14_A_LOCALISED_REGION_REFINES_INSIDE_AND_INSERTS_NO_VERTEX_OUTSIDE_ITS_REGION_AND_BAND',
      held,
      probeDetail(held, probes, `${readings.join('; ')} — the reduction ran after the refinement and kept L(R) on every step`),
      'P16: outside every region and band there is no density constraint, so wholesale refinement of unrelated areas is not allowed — the checkable form is that every inserted vertex lies inside the union of the closed regions and their bands',
    );
  }

  // --- MQ32: a coarse source that meets its art bounds but not the region density is refined, not refused --
  {
    const probes: string[] = [];
    const coarse = mqReduce('a coarse source and a region', mqReduceInput(lattice, regionTargets(dense)));
    const ct = coarse.report.termination;
    if (ct?.reason === 'invalid-input' || coarse.mesh === null || coarse.mesh.inserted.length === 0 || coarse.report.candidates[0]?.accepted !== true) probes.push(`the coarse lattice: ${mqSayEnd(ct)}, ${coarse.mesh?.inserted.length} inserted, accepted ${coarse.report.candidates[0]?.accepted}`);
    if (coarse.report.sourceCounts?.interiorVertices !== lattice.points.length - lattice.hull) probes.push(`sourceCounts ${JSON.stringify(coarse.report.sourceCounts)}`);
    // The plant: a source that fails its own art bounds is refused by name; the same source held to looser
    // source bounds is admitted, and its stricter targets stop the reduction rather than refuse it.
    const failing = mqReduce('a source under its art bounds', mqReduceInput(inward));
    const ft = failing.report.termination;
    if (ft?.reason !== 'invalid-input' || ft.code !== 'REDUCE_SOURCE_FAILS_ITS_ART_BOUNDS' || failing.mesh !== null) probes.push(`a source under its bounds: ${mqSayEnd(ft)}`);
    const admitted = mqReduce('the same source under looser source bounds', mqReduceInput(inward, { sourceBounds: { minCoverage: 0, maxOvershoot: W, maxUndercut: W } }));
    const at = admitted.report.termination;
    if (at?.reason !== 'no-further-valid-reduction' || !at.blockingConstraint.startsWith('MQ_COVERAGE:') || admitted.report.candidates[0]?.accepted !== false) probes.push(`targets stricter than the source bounds: ${mqSayEnd(at)}, accepted ${admitted.report.candidates[0]?.accepted}`);
    const held = probes.length === 0;
    say(
      'MQ32_CONTROL_A_COARSE_SOURCE_THAT_MEETS_ITS_ART_BOUNDS_BUT_NOT_THE_REGION_DENSITY_IS_REFINED_NOT_REFUSED',
      held,
      probeDetail(
        held,
        probes,
        `the coarse lattice: ${coarse.mesh?.inserted.length} inserted, ${mqSay(mqRow(coarse.report, 'MQ_MAX_EDGE', 'dense'))}, accepted; a source under its own bounds: ${ft && 'code' in ft ? ft.code : ''}; ` +
          `the same source under looser bounds is admitted and its targets stop it: ${mqSayEnd(at)}`,
      ),
      'correction 3: REDUCE_SOURCE_FAILS_ITS_ART_BOUNDS fires on sourceBounds only — a region density or a target the source does not meet is what the result is driven towards, never an admission condition',
    );
  }

  // --- MQ33: a budget that expires before any candidate meets the targets returns no mesh, no geometry, not accepted --
  {
    const probes: string[] = [];
    const short = mqReduce('a budget of one step and a region', mqReduceInput(lattice, { ...regionTargets(dense), budget: { maxCandidates: 1 } }));
    const t = short.report.termination;
    const cand = short.report.candidates[0];
    if (t?.reason !== 'budget-exhausted' || t.result !== 'none-met-the-targets' || t.budget !== 1 || t.candidatesTried !== 1) probes.push(`termination ${mqSayEnd(t)}`);
    if (short.mesh !== null || cand?.geometry !== null || cand.counts !== null || cand.accepted !== false || cand.changes !== undefined) probes.push(`mesh ${short.mesh === null ? 'null' : 'returned'}, geometry ${cand?.geometry === null ? 'null' : 'present'}, counts ${JSON.stringify(cand?.counts)}, accepted ${cand?.accepted}`);
    if (short.report.sourceCounts === null) probes.push('sourceCounts is null, though the source was read');
    if (!writeMeshQualityReport(short.report).includes('"geometry": null')) probes.push('the document does not write geometry as null');
    const held = probes.length === 0;
    say(
      'MQ33_A_BUDGET_THAT_EXPIRES_BEFORE_ANY_CANDIDATE_MEETS_THE_TARGETS_RETURNS_NO_MESH_NO_GEOMETRY_AND_NOT_ACCEPTED',
      held,
      probeDetail(held, probes, `one step for a region that needs ${(mqReduce('the same region with room', mqReduceInput(lattice, { ...regionTargets(dense), protect: everySource(lattice) })).mesh?.inserted.length ?? '?')}: ${mqSayEnd(t)}; no mesh, geometry and counts null, not accepted; sourceCounts kept`),
      'correction 3 and P6: a budget that ends before the targets are met has no candidate to offer, and a report that offered the half-refined mesh would be accepting what was never measured to pass',
    );
  }

  // --- MQ24: each termination reason is reached by one input --
  {
    const probes: string[] = [];
    const cases: Array<[string, MeshReductionInput, (t: Termination | null) => boolean]> = [
      ['no-further-valid-reduction', mqReduceInput(lattice), (t) => t?.reason === 'no-further-valid-reduction'],
      ['budget-exhausted, best-meeting-every-bound', mqReduceInput(lattice, { budget: { maxCandidates: 3 } }), (t) => t?.reason === 'budget-exhausted' && t.result === 'best-meeting-every-bound' && t.candidatesTried === 3],
      ['budget-exhausted, none-met-the-targets', mqReduceInput(lattice, { ...regionTargets(dense), budget: { maxCandidates: 0 } }), (t) => t?.reason === 'budget-exhausted' && t.result === 'none-met-the-targets' && t.candidatesTried === 0],
      ['invalid-input', mqReduceInput(inward), (t) => t?.reason === 'invalid-input'],
      ['unsupported-topology', mqReduceInput({ ...lattice, hull: lattice.hull - 1 }), (t) => t?.reason === 'unsupported-topology'],
    ];
    const readings: string[] = [];
    for (const [label, input, want] of cases) {
      const out = mqReduce(label, input);
      const r = out.report;
      if (!want(r.termination)) probes.push(`${label}: ${mqSayEnd(r.termination)}`);
      if (r.operation !== 'reduce' || r.candidates.length !== 1 || r.candidates[0].id !== 'result' || r.poser !== null || r.motionRequired !== false) probes.push(`${label}: operation ${r.operation}, ${r.candidates.length} candidate(s) id ${r.candidates[0]?.id}`);
      const text = writeMeshQualityReport(r);
      if ((text.match(/"reason": "(no-further-valid-reduction|budget-exhausted|invalid-input|unsupported-topology)"/g) ?? []).length !== 1) probes.push(`${label}: the document does not carry exactly one termination`);
      if (text.toLowerCase().includes('minimal')) probes.push(`${label}: the report says "minimal"`);
      const best = r.termination?.reason === 'budget-exhausted' && r.termination.result === 'best-meeting-every-bound';
      if (best && (out.mesh === null || r.candidates[0].accepted !== true)) probes.push(`${label}: the best result was not returned accepted`);
      readings.push(`${label} (${out.tried ?? '—'} tried, ${out.ms.toFixed(1)} ms)`);
    }
    const held = probes.length === 0;
    say(
      'MQ24_EACH_TERMINATION_REASON_IS_REACHED_BY_ONE_INPUT',
      held,
      probeDetail(held, probes, `${readings.join('; ')} — each report one candidate "result" and exactly one termination, none says minimal`),
      '*Termination reasons*: every reduce report carries exactly one, so a reader can tell a local stop from a spent budget from a refusal without reading the rows',
    );
  }

  // --- MQ17: a removal remaps a vertices run, a reorder remaps too, and an insertion under one is refused by name --
  {
    const probes: string[] = [];
    // The run covers the first five hull vertices: two corners that survive (the second reordered to index 1) and three collinear ones that go.
    const COVERED = 5;
    const values = Array.from({ length: 2 * COVERED }, (_, i) => i + 1);
    const { mesh, report } = mqReduce('a keyed lattice', mqReduceInput(lattice, { deform: [wave(0, values)], linkedMeshes: [{ skin: null, slot: 'probe-slot', attachment: 'probe-linked' }] }));
    let remapped: RemappedDeformKey | undefined;
    if (mesh === null) probes.push(`no mesh: ${mqSayEnd(report.termination)}`);
    else {
      remapped = mesh.deform.remapped[0];
      const want = new Map<number, number>();
      const dropped: number[] = [];
      for (let s = 0; s < COVERED; s++) {
        const r = mesh.indexMap[s];
        if (r === null) dropped.push(s);
        else for (const c of [0, 1]) want.set(2 * r + c, values[2 * s + c]);
      }
      const moved = [...Array(COVERED).keys()].filter((s) => mesh.indexMap[s] !== null && mesh.indexMap[s] !== s);
      if (remapped === undefined || mesh.deform.remapped.length !== 1) probes.push(`remapped ${JSON.stringify(mesh.deform.remapped)}`);
      else {
        for (const [at, v] of want) if (remapped.vertices[at - remapped.offset] !== v) probes.push(`result entry ${at} reads ${remapped.vertices[at - remapped.offset]}, the source's ${v}`);
        remapped.vertices.forEach((v, j) => {
          if (!want.has(remapped!.offset + j) && v !== 0) probes.push(`result entry ${remapped!.offset + j} reads ${v} and no surviving keyed vertex is there`);
        });
        if (JSON.stringify(remapped.droppedVertices) !== JSON.stringify(dropped)) probes.push(`dropped ${JSON.stringify(remapped.droppedVertices)}, removed ${JSON.stringify(dropped)}`);
        if (dropped.length === 0 || moved.length === 0) probes.push(`the run lost ${dropped.length} vertex(es) and ${moved.length} survivor(s) moved index, so the remap was not exercised both ways`);
      }
      const changes = report.candidates[0]?.changes;
      if (mesh.deform.reevaluated.length !== 1 || mesh.deform.reevaluated[0].key !== 2 || changes?.deformReevaluated.length !== 1) probes.push(`the transform key: ${JSON.stringify(mesh.deform.reevaluated)}`);
      if (JSON.stringify(changes?.deformRemapped[0]?.droppedVertices) !== JSON.stringify(dropped)) probes.push(`the report's dropped vertices ${JSON.stringify(changes?.deformRemapped)}`);
      if (mesh.linkedMeshes.length !== 1 || changes?.linkedMeshes.length !== 1) probes.push(`linked meshes ${JSON.stringify(mesh.linkedMeshes)}`);
    }
    // Refused by name: an insertion under the run, a weighted keyed vertex whose influence order changes, and a linked mesh's own keys.
    const refusals: Array<[string, MeshReductionInput, string]> = [
      ['an insertion beside a keyed vertex', mqReduceInput(lattice, { ...regionTargets(dense), deform: [wave(2 * nearRegion, [1, 2])] }), `keys source vertex ${nearRegion}`],
      [
        'a weighted keyed vertex listed weakest first',
        mqReduceInput(
          weighted(lattice, (_, i) => (i === 0 ? [{ bone: 'b', weight: 0.25 }, { bone: 'a', weight: 0.75 }] : [{ bone: 'a', weight: 1 }])),
          { influences: { maxInfluences: 2, minWeight: 0 }, boneOrder: ['a', 'b'], deform: [wave(0, [1, 2, 3, 4])] },
        ),
        'weighted [b,a], which the result binds [a,b]',
      ],
      [
        "a linked mesh's own keys",
        mqReduceInput(lattice, { linkedMeshes: [{ skin: null, slot: 'probe-slot', attachment: 'probe-linked' }], deform: [{ ...wave(0, [1, 2]), attachment: { skin: null, slot: 'probe-slot', attachment: 'probe-linked' } }] }),
        'is keyed on a linked mesh',
      ],
    ];
    const refused: string[] = [];
    for (const [label, input, found] of refusals) {
      const out = reduceMesh(input);
      const t = out.report.termination;
      if (t?.reason !== 'unsupported-topology' || t.code !== 'REDUCE_DEFORM_INDEXED' || !t.detail.includes('animation "probe-wave"') || !t.detail.includes('slot "probe-slot"') || !t.detail.includes('key 1') || !t.detail.includes(found) || out.mesh !== null) {
        probes.push(`${label}: ${mqSayEnd(t)}`);
      } else refused.push(label);
    }
    const held = probes.length === 0;
    say(
      'MQ17_A_REMOVAL_REMAPS_A_VERTICES_RUN_A_REORDER_ONLY_CHANGE_REMAPS_TOO_AND_AN_INSERTION_UNDER_ONE_IS_REFUSED_BY_NAME',
      held,
      probeDetail(
        held,
        probes,
        `a run over source vertices 0..${COVERED - 1}: remapped to offset ${remapped?.offset}, ${remapped?.vertices.length} number(s), the removed ${JSON.stringify(remapped?.droppedVertices)} dropped and reported, a surviving vertex that only moved index carried with it, the transform key listed as re-evaluated and the linked mesh listed; ` +
          `refused as REDUCE_DEFORM_INDEXED naming animation, slot, attachment and key: ${refused.join('; ')}`,
      ),
      'P18: a reduction never keeps an old index after a topology change — the canonical order reorders even on removal — and what cannot be carried honestly is refused by name rather than carried wrong',
    );
  }

  // --- MQ18: a weight-jump edge survives vertex removal and retriangulation --
  {
    const probes: string[] = [];
    const JUMP = 1;
    const split = weighted(lattice, ([x]) => (x <= C[0] - (X1 - X0) / 4 ? [{ bone: 'a', weight: 1 }] : [{ bone: 'b', weight: 1 }]));
    const l1 = (p: Array<{ bone: string; weight: number }>, q: Array<{ bone: string; weight: number }>): number => {
      let sum = 0;
      for (const bone of ['a', 'b']) sum += Math.abs((p.find((e) => e.bone === bone)?.weight ?? 0) - (q.find((e) => e.bone === bone)?.weight ?? 0));
      return sum;
    };
    const sourceEdges = new Set<string>();
    for (let i = 0; i < split.triangles.length; i += 3) for (let k = 0; k < 3; k++) {
      const [a, b] = [split.triangles[i + k], split.triangles[i + ((k + 1) % 3)]];
      sourceEdges.add(a < b ? `${a},${b}` : `${b},${a}`);
    }
    const jumps = [...sourceEdges].map((e) => e.split(',').map(Number) as [number, number]).filter(([a, b]) => l1(split.weights![a], split.weights![b]) > JUMP);
    /** Condition (a) and (b) read by the test off a result: protected source edges lost, and new edges over the jump. */
    const violations = (mesh: ReducedMesh): string[] => {
      const out: string[] = [];
      const back = new Map<number, number>();
      mesh.indexMap.forEach((r, s) => r !== null && back.set(r, s));
      const edges = new Set(mqEdgePairs(mesh).map(([a, b]) => (a < b ? `${a},${b}` : `${b},${a}`)));
      for (const [a, b] of jumps) {
        const [ra, rb] = [mesh.indexMap[a], mesh.indexMap[b]];
        if (ra === null || rb === null || !edges.has(ra < rb ? `${ra},${rb}` : `${rb},${ra}`)) out.push(`(a) source edge ${a}–${b} lost`);
      }
      for (const [ra, rb] of mqEdgePairs(mesh)) {
        const [a, b] = [back.get(ra), back.get(rb)];
        const isSource = a !== undefined && b !== undefined && sourceEdges.has(a < b ? `${a},${b}` : `${b},${a}`);
        if (!isSource && l1(mesh.weights![ra], mesh.weights![rb]) > JUMP) out.push(`(b) new edge ${ra}–${rb} jumps ${l1(mesh.weights![ra], mesh.weights![rb])}`);
      }
      return out;
    };
    const base = { influences: { maxInfluences: 2, minWeight: 0 }, boneOrder: ['a', 'b'] };
    const guarded = mqReduce('a weight seam, protected', mqReduceInput(split, { ...base, protect: { ...noProtection, weightJump: JUMP } }));
    const open = mqReduce('a weight seam, unprotected', mqReduceInput(split, base));
    if (jumps.length === 0) probes.push('the fixture has no edge over the jump, so nothing is protected');
    if (guarded.mesh === null || open.mesh === null) probes.push(`no mesh: ${mqSayEnd(guarded.report.termination)} / ${mqSayEnd(open.report.termination)}`);
    else {
      const kept = violations(guarded.mesh);
      if (kept.length > 0) probes.push(`weightJump ${JUMP}: ${kept.join(', ')}`);
      if (guarded.report.candidates[0]?.changes?.removedVertices === 0) probes.push('the protected run removed nothing, so retriangulation never ran beside the seam');
      const lost = violations(open.mesh);
      if (lost.length === 0) probes.push('with weightJump null the reduction kept the seam anyway, so the protection above is untested');
    }
    const held = probes.length === 0;
    say(
      'MQ18_A_WEIGHT_JUMP_EDGE_SURVIVES_VERTEX_REMOVAL_AND_RETRIANGULATION',
      held,
      probeDetail(
        held,
        probes,
        `${jumps.length} source edge(s) over a jump of ${JUMP}: with weightJump ${JUMP}, ${guarded.report.candidates[0]?.changes?.removedVertices} vertices removed and every one of them still an edge, no new edge over the jump; ` +
          `with weightJump null the same reduction breaks ${open.mesh === null ? '?' : violations(open.mesh).length} of the conditions — ${guarded.tried} and ${open.tried} candidate(s), ${guarded.ms.toFixed(1)} and ${open.ms.toFixed(1)} ms`,
      ),
      'correction 3: a Spine mesh has one UV per vertex, so the discontinuity that can exist is in weights; (a) every protected source edge stays an edge and (b) no new edge joins vertex weights further apart than weightJump',
    );
  }

  // --- MQ40: a candidate that passes at threshold nine and fails at one is not accepted --
  {
    const probes: string[] = [];
    const RING = 2;
    const FAINT = 5;
    const soft = mqMask(dir, 'soft-edge', W, H, (x, y) => (inRect(x, y) ? 1 : x >= X0 - RING && x < X1 + RING && y >= Y0 - RING && y < Y1 + RING ? FAINT / 255 : 0));
    const faint = soft.alpha.find((a) => a > 0 && a < 255) ?? 0;
    if (!(faint >= 1 && faint < 9)) probes.push(`the faint ring reads alpha ${faint} on disk, not one in 1..8`);
    const nine = mqReduce('at threshold nine', { ...mqReduceInput(lattice), art: { mask: soft, threshold: 9, frame } });
    const cand = nine.report.candidates[0];
    const rasterRows = mqRows(nine.report).filter((r) => r.art !== undefined);
    if (nine.mesh === null || cand?.accepted !== true) probes.push(`at 9: ${mqSayEnd(nine.report.termination)}, accepted ${cand?.accepted}`);
    if (rasterRows.length === 0 || rasterRows.some((r) => r.art?.threshold !== 9) || nine.report.effective.attachments[0]?.finalThreshold !== 9) probes.push(`at 9 the rows are keyed ${JSON.stringify(rasterRows.map((r) => r.art?.threshold))}, finalThreshold ${nine.report.effective.attachments[0]?.finalThreshold}`);
    let atOne: MeasureRow | undefined;
    if (nine.mesh !== null) {
      const one = measureMeshQuality({ ...mqInput(soft, frame, nine.mesh, { artFit: strict, maxBoundaryDeviation: null, regions: [] }), art: { mask: soft, threshold: 1, frame } });
      atOne = mqRow(one, 'MQ_COVERAGE');
      if (one.candidates[0]?.accepted !== false || atOne?.state !== 'fail') probes.push(`the result measured at 1: ${mqSay(atOne)}, accepted ${one.candidates[0]?.accepted}`);
    }
    const refusedAtOne = mqReduce('the same at threshold one', { ...mqReduceInput(lattice), art: { mask: soft, threshold: 1, frame } });
    const rt = refusedAtOne.report.termination;
    if (rt?.reason !== 'invalid-input' || rt.code !== 'REDUCE_SOURCE_FAILS_ITS_ART_BOUNDS') probes.push(`the source at 1: ${mqSayEnd(rt)}`);
    const held = probes.length === 0;
    say(
      'MQ40_A_CANDIDATE_THAT_PASSES_AT_THRESHOLD_NINE_AND_FAILS_AT_ONE_IS_NOT_ACCEPTED',
      held,
      probeDetail(held, probes, `a ${RING} px ring at alpha ${faint}: the reduction at 9 accepted with every raster row keyed 9 and finalThreshold 9; the same result at 1: ${mqSay(atOne)}, not accepted; the source asked at 1: ${rt && 'code' in rt ? rt.code : ''}`),
      'P4: evidence is never exchanged between thresholds — a pass at >= 9 is not a pass at >= 1, so the report keys every raster row by the threshold it was taken at and claims nothing at another',
    );
  }
}
