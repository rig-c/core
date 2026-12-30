import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { codeOnly } from '../../support/code-only.ts';
import { type MqPt, mqMask, mqFrame } from '../../support/mesh-quality-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import {
  type SourceMesh, type MeshMeasureInput, type MeshQualityReport, type MeasureRow, type ReducedMesh,
  type RefinementRegion, type Termination, r6, type ArtFitBounds, measureMeshQuality, MeshReductionError,
  type MeshReductionInput, reduceMesh, writeMeshQualityReport, edgeIsHeldByRegion, type ReductionPlant,
  type MeshReductionResult, reduceMeshWith, measureMeshQualityWith,
} from '../../../src/mesh.ts';
import { artRastersOf, stepRastersOf, type ArtRasters } from '../../../src/meshrasters.ts';
import {
  mqInput, mqRows, mqRow, mqSay, mqPointSegment, mqSegmentRect, mqSquare, mqGrid, mqSegmentMeetsRect,
  mqEdgePairs, MQ_CONTACT, mqHeldByRect, mqOverBound, mqInRegionOrBand, mqSayEnd,
} from './geometry.ts';
import type { qualityFixtures } from './fixtures.ts';
import type { runMeasurement } from './measurement.ts';

export function runRegions(fixtures: ReturnType<typeof qualityFixtures>, pinch: ReturnType<typeof runMeasurement>): void {
  const {
    exact, pushed, rectMask, frame, say, inward, strict, W, H, X0, Y0, dir, noTargets, X1, Y1, hull, C,
    artCount, mqReduceInput, lattice, regionTargets, dense, twoBone, weightedOver, tinyShare, mqReduce,
    everySource, TINY, cpu,
  } = fixtures;
  const { pinchMask, pinchFrame, hexMesh } = pinch;

  // --- rig-parts#126 (issue #1229): which edges a region holds — one predicate, read by both operations --
  // The exact fan's top edge [0, 1] runs along y = Y0; every region below sits under its middle, inside
  // triangle 0–1–centre and clear of the two spokes, so the top edge is the only edge any band can reach.
  const topA = hull[0];
  const topB = hull[1];
  const topLength = Math.hypot(topB[0] - topA[0], topB[1] - topA[1]);
  /** A diamond under the top edge's midpoint, its top vertex `gap` px below the edge, half-diagonal `half`, listed from its left vertex. */
  const diamond = (gap: number, half: number): MqPt[] => [
    [C[0] - half, Y0 + gap + half],
    [C[0], Y0 + gap],
    [C[0] + half, Y0 + gap + half],
    [C[0], Y0 + gap + 2 * half],
  ];
  /** A bar under the top edge's midpoint, its top side `gap` px below the edge, `halfWidth` either side, `height` tall. */
  const bar = (gap: number, halfWidth: number, height: number): MqPt[] => [
    [C[0] - halfWidth, Y0 + gap],
    [C[0] + halfWidth, Y0 + gap],
    [C[0] + halfWidth, Y0 + gap + height],
    [C[0] - halfWidth, Y0 + gap + height],
  ];
  /** Distance from a point to a polygon's boundary, the test's own. */
  const pointToPolygon = (p: MqPt, poly: readonly MqPt[]): number => Math.min(...poly.map((c, i) => mqPointSegment(p, c, poly[(i + 1) % poly.length])));
  const measureOver = (regions: RefinementRegion[]): MeshQualityReport => measureMeshQuality(mqInput(rectMask, frame, exact, { artFit: null, maxBoundaryDeviation: null, regions }));
  const topNamed = (row: MeasureRow | undefined): boolean => JSON.stringify(row?.worst?.at.edge) === JSON.stringify([0, 1]);
  /** Does a reduced mesh still carry the source edge s–t, unsplit? */
  const keepsEdge = (mesh: ReducedMesh, s: number, t: number): boolean => {
    const [p, q] = [mesh.indexMap[s], mesh.indexMap[t]];
    return p !== null && q !== null && mqEdgePairs(mesh).some(([a, b]) => (a === p && b === q) || (a === q && b === p));
  };
  const BAND = 2;
  // The coarse quad of the B2 record: one cell over the art, a region at its centre, L0 6 px, band 4 px, grade 0.5.
  const quad = mqGrid(X0, Y0, X1, Y1, 1, 1, W, H);
  const coarse: RefinementRegion = { name: 'coarse', polygon: mqSquare(C[0], C[1], 3), maxEdgeLength: 6, transition: 4, grade: 0.5, approximation: null };
  /** The 2.19.0 reading, by the test's own distance: every edge within the band held, no exemption — the edges it would call over. */
  const overWithoutExemption = (mesh: ReducedMesh, region: RefinementRegion): string[] =>
    mqEdgePairs(mesh).flatMap(([a, b]) => {
      const [p, q] = [mesh.points[a], mesh.points[b]];
      const d = mqSegmentMeetsRect(p, q, region.polygon) ? 0 : mqSegmentRect(p, q, region.polygon);
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d > region.transition) return [];
      return length > region.maxEdgeLength + region.grade * d + 1e-6 ? [`${a}–${b}`] : [];
    });

  // --- MQ48: the coarse quad that 2.19.0 stopped on converges and is accepted --
  let quadInserted = -1;
  {
    const probes: string[] = [];
    const run = mqReduce('the coarse quad, band 4', mqReduceInput(quad, regionTargets(coarse)));
    const alone = mqReduce('the coarse quad, refinement alone', mqReduceInput(quad, { ...regionTargets(coarse), protect: everySource(quad) }));
    const freed: string[] = [];
    for (const [label, out] of [['composed', run], ['refinement alone', alone]] as const) {
      const { mesh, report } = out;
      const t = report.termination;
      if (mesh === null || report.candidates[0]?.accepted !== true) {
        probes.push(`${label}: ${mqSayEnd(t)}, accepted ${report.candidates[0]?.accepted}`);
        continue;
      }
      if (t?.reason !== 'no-further-valid-reduction' || t.blockingConstraint.includes('beyond region')) probes.push(`${label}: ${mqSayEnd(t)}`);
      const outside = mesh.inserted.filter((r) => !mqInRegionOrBand(mesh.points[r], coarse));
      if (outside.length > 0) probes.push(`${label}: inserted outside the region and its band: ${outside.map((r) => `(${mesh.points[r].join(', ')})`).join(', ')}`);
      const over = mqOverBound(mesh, coarse);
      if (over.length > 0) probes.push(`${label}: L(R) read by the test: ${over.join(', ')}`);
      for (const code of ['MQ_MAX_EDGE', 'MQ_TRANSITION']) if (mqRow(report, code, 'coarse')?.state !== 'pass') probes.push(`${label}: ${mqSay(mqRow(report, code, 'coarse'))}`);
      if (label === 'refinement alone') {
        quadInserted = mesh.inserted.length;
        freed.push(...overWithoutExemption(mesh, coarse));
      }
    }
    // What made it converge: edges the result keeps that only touch the band from outside, which 2.19.0 held.
    if (freed.length === 0) probes.push('no edge of the refined quad is over a bound the 2.19.0 reading would hold it to, so the exemption did not decide this fixture');
    const held = probes.length === 0;
    say(
      'MQ48_THE_COARSE_QUAD_THAT_2_19_0_STOPPED_ON_CONVERGES_AND_IS_ACCEPTED',
      held,
      probeDetail(
        held,
        probes,
        `one quad cell, region L0 ${coarse.maxEdgeLength} px, band ${coarse.transition} px, grade ${coarse.grade}: refinement alone ${alone.mesh?.inserted.length} inserted in ${alone.tried} candidate(s), ${alone.ms.toFixed(1)} ms, accepted; ` +
          `composed ${run.mesh?.inserted.length} inserted, ${run.tried} candidate(s), ${run.ms.toFixed(1)} ms, accepted (${mqSayEnd(run.report.termination)}); every insertion inside the region or its band and no edge over by the test's own reading; ` +
          `${freed.length} kept edge(s) touch the band only from outside and are over the bound the 2.19.0 reading held them to (${freed.join(', ')})`,
      ),
      'rig-parts#126 (6045645512, option 1): an edge whose intersection with a region\'s domain is one point on the band\'s outer boundary is exempt, so splitting where an edge leaves the band frees the piece beyond — the B2 record\'s stop on this quad came from holding that piece',
    );
  }

  // --- MQ49: an edge touching the band's outer boundary at one point from outside is exempt in the measurement and left alone by the refinement --
  {
    const probes: string[] = [];
    // A diamond over the spoke from corner 0 to the centre, its top vertex BAND px under the top edge: the
    // spoke meets it, the top edge touches its band at one point, and the left hull edge lies inside the band
    // (so the region's transition row has an edge to measure). L0 is the left edge's length, so every edge
    // the region holds is within its bound and the region asks the refinement for nothing.
    const spoke = exact.points.length - 1;
    const along = 1 / 4;
    const at: MqPt = [hull[0][0] + (C[0] - hull[0][0]) * along, hull[0][1] + (C[1] - hull[0][1]) * along];
    const HALF = BAND * 1.25;
    const poly: MqPt[] = [
      [at[0] - HALF, Y0 + BAND + HALF],
      [at[0], Y0 + BAND],
      [at[0] + HALF, Y0 + BAND + HALF],
      [at[0], Y0 + BAND + 2 * HALF],
    ];
    const leftLength = Y1 - Y0;
    const touch: RefinementRegion = { name: 'touch', polygon: poly, maxEdgeLength: leftLength, transition: BAND, grade: 1, approximation: null };
    const dLeft = mqSegmentRect(hull[0], hull[3], poly);
    if (!(dLeft > 0 && dLeft < BAND)) probes.push(`the fixture: the left hull edge is ${dLeft} px from the diamond, not inside its ${BAND} px band`);
    const graded = r6(touch.maxEdgeLength + touch.grade * BAND);
    const d = mqSegmentRect(topA, topB, poly);
    if (d !== BAND || mqSegmentMeetsRect(topA, topB, poly)) probes.push(`the fixture's top edge is ${d} px from the diamond, not ${BAND} at its top vertex`);
    if (!mqSegmentMeetsRect(hull[0], C, poly)) probes.push('the fixture: the spoke from corner 0 does not meet the diamond');
    if (!(topLength > graded)) probes.push(`the fixture: the top edge (${topLength} px) is not over the ${graded} px bound holding it would set, so its exemption would not show`);
    if (edgeIsHeldByRegion(topA, topB, touch)) probes.push('edgeIsHeldByRegion holds the top edge');
    if (mqHeldByRect(topA, topB, touch)) probes.push('the test\'s own reading holds the top edge');
    const rep = measureOver([touch]);
    const row = mqRow(rep, 'MQ_TRANSITION', 'touch');
    const maxRow = mqRow(rep, 'MQ_MAX_EDGE', 'touch');
    const leftIndex = 3;
    if (row?.state !== 'pass' || JSON.stringify(row.worst?.at.edge) !== JSON.stringify([0, leftIndex]) || row.bound?.value !== r6(touch.maxEdgeLength + touch.grade * dLeft)) probes.push(`the band: ${mqSay(row)}, not the left edge [0, ${leftIndex}] within L0 + grade × ${dLeft}`);
    if (maxRow?.state !== 'pass' || JSON.stringify(maxRow.worst?.at.edge) !== JSON.stringify([0, spoke])) probes.push(`the spoke: ${mqSay(maxRow)}, not edge [0, ${spoke}] within ${touch.maxEdgeLength}`);
    // The positive half: widen the band and the same edge is in it, held to L0 + grade·d at its nearest point.
    const wider = { ...touch, transition: BAND * 1.5 };
    const widerRow = mqRow(measureOver([wider]), 'MQ_TRANSITION', 'touch');
    if (widerRow?.state !== 'fail' || !topNamed(widerRow) || widerRow.bound?.value !== graded) probes.push(`a band of ${wider.transition}: ${mqSay(widerRow)}, not edge [0, 1] held to ${graded}`);
    // The refinement reads the same predicate: with a second region driving insertions elsewhere, the
    // touching region asks for nothing and the top edge — over the bound 2.19.0 held it to — stays whole.
    const push: RefinementRegion = { name: 'push', polygon: mqSquare(C[0], Y1 - 4, 1), maxEdgeLength: 4, transition: BAND, grade: 1, approximation: null };
    const both = [touch, push];
    const refined = mqReduce('a band touching the top edge', mqReduceInput(exact, { targets: { artFit: strict, maxBoundaryDeviation: 0, regions: both }, regionArtSamples: both.map((r) => ({ region: r.name, minArtSamples: 1 })), protect: everySource(exact) }));
    const m = refined.mesh;
    let oldOver: string[] = [];
    if (m === null || refined.report.candidates[0]?.accepted !== true) probes.push(`refined: ${mqSayEnd(refined.report.termination)}, accepted ${refined.report.candidates[0]?.accepted}`);
    else {
      if (m.inserted.length === 0) probes.push('refined: nothing inserted, so the refinement did not run');
      if (!keepsEdge(m, 0, 1)) probes.push('refined: the top edge was split');
      const onTop = m.inserted.filter((r) => mqPointSegment(m.points[r], topA, topB) <= MQ_CONTACT);
      if (onTop.length > 0) probes.push(`refined: inserted on the top edge: ${onTop.join(', ')}`);
      for (const region of both) {
        const over = mqOverBound(m, region);
        if (over.length > 0) probes.push(`refined: L(R) of "${region.name}" read by the test: ${over.join(', ')}`);
      }
      oldOver = overWithoutExemption(m, touch);
      const [p0, p1] = [m.indexMap[0]!, m.indexMap[1]!];
      if (!oldOver.includes(`${Math.min(p0, p1)}–${Math.max(p0, p1)}`)) probes.push(`refined: the 2.19.0 reading does not hold the top edge over its bound (${oldOver.join(', ')}), so the control does not tell the two apart`);
    }
    const held = probes.length === 0;
    say(
      'MQ49_AN_EDGE_TOUCHING_THE_BAND_OUTER_BOUNDARY_AT_ONE_POINT_FROM_OUTSIDE_IS_EXEMPT_IN_THE_MEASUREMENT_AND_LEFT_ALONE_BY_THE_REFINEMENT',
      held,
      probeDetail(
        held,
        probes,
        `a diamond over the spoke, its ${BAND} px band touching the top edge at one point and holding the left edge: edgeIsHeldByRegion false on the top edge, ${mqSay(row)}, ${mqSay(maxRow)}; a band of ${wider.transition}: ${mqSay(widerRow)}; ` +
          `refined beside a second region, every source vertex protected: ${m?.inserted.length} inserted in ${refined.tried} candidate(s), the top edge kept whole though the 2.19.0 reading holds it over ${graded}, accepted`,
      ),
      'rig-parts#126 (6045645512): exempt only when the intersection with the region\'s domain is a single point on the band\'s outer boundary and the rest of the edge is outside — and measurement and reduction use the same boundary semantics',
    );
  }

  // --- MQ50: an edge lying along the band's outer boundary is held; widening the exemption to any boundary contact is caught --
  {
    const probes: string[] = [];
    const HALF_WIDTH = 4;
    const along: RefinementRegion = { name: 'along', polygon: bar(BAND, HALF_WIDTH, BAND), maxEdgeLength: 1, transition: BAND, grade: 1, approximation: null };
    const run = Math.min(topB[0], C[0] + HALF_WIDTH) - Math.max(topA[0], C[0] - HALF_WIDTH);
    /** The control's own check, applied to whichever predicate it is handed. */
    const alignedProbes = (held: (a: MqPt, b: MqPt, region: RefinementRegion) => boolean): string[] =>
      held(topA, topB, along) ? [] : [`edge [0, 1] runs ${run} px along region "along"'s ${BAND} px band's outer boundary and is not held`];
    probes.push(...alignedProbes(edgeIsHeldByRegion));
    if (!mqHeldByRect(topA, topB, along)) probes.push('the test\'s own reading does not hold the top edge');
    const row = mqRow(measureOver([along]), 'MQ_TRANSITION', 'along');
    const graded = r6(along.maxEdgeLength + along.grade * BAND);
    if (row?.state !== 'fail' || !topNamed(row) || row.bound?.value !== graded || row.value !== r6(topLength)) probes.push(`${mqSay(row)}, not edge [0, 1] at ${topLength} against ${graded}`);
    // The plant: the exemption widened to any contact with the outer boundary, by a forged predicate.
    const widened = (a: MqPt, b: MqPt, region: RefinementRegion): boolean => {
      if (mqSegmentMeetsRect(a, b, region.polygon)) return true;
      if (region.transition > 0 && Math.abs(mqSegmentRect(a, b, region.polygon) - region.transition) <= MQ_CONTACT) return false;
      return edgeIsHeldByRegion(a, b, region);
    };
    const planted = alignedProbes(widened);
    if (planted.length === 0 || !planted[0].includes('edge [0, 1]')) probes.push('the exemption widened to any boundary contact still holds the top edge, so this control cannot see the widening');
    const held = probes.length === 0;
    say(
      'MQ50_AN_EDGE_ALONG_THE_BAND_OUTER_BOUNDARY_IS_HELD_AND_AN_EXEMPTION_WIDENED_TO_ANY_BOUNDARY_CONTACT_IS_CAUGHT',
      held,
      probeDetail(
        held,
        probes,
        `the top edge runs ${run} px along the outer boundary of a bar's ${BAND} px band: edgeIsHeldByRegion true, ${mqSay(row)}; ` +
          `planted, the exemption widened to any contact with the outer boundary: ${planted.join('; ')}`,
      ),
      'rig-parts#126 (6045645512): positive-length intersections, including boundary-aligned segments, remain constrained — a contact is exempt only when it is one point',
    );
  }

  // --- MQ51: an edge crossing a band or a region with both endpoints outside is held, and an endpoint on the outer boundary does not exempt a crossing --
  {
    const probes: string[] = [];
    const HALF_WIDTH = 4;
    const through: RefinementRegion = { name: 'through', polygon: bar(BAND / 2, HALF_WIDTH, BAND), maxEdgeLength: 1, transition: BAND, grade: 1, approximation: null };
    const astride: RefinementRegion = { name: 'astride', polygon: bar(-BAND / 2, HALF_WIDTH, BAND), maxEdgeLength: 1, transition: BAND, grade: 1, approximation: null };
    for (const region of [through, astride]) {
      if (mqInRegionOrBand(topA, region) || mqInRegionOrBand(topB, region)) probes.push(`region "${region.name}": an end of the top edge is inside the region or its band`);
      if (!edgeIsHeldByRegion(topA, topB, region)) probes.push(`region "${region.name}": edgeIsHeldByRegion does not hold the top edge`);
    }
    const dThrough = mqSegmentRect(topA, topB, through.polygon);
    const throughRow = mqRow(measureOver([through]), 'MQ_TRANSITION', 'through');
    const graded = r6(through.maxEdgeLength + through.grade * dThrough);
    if (throughRow?.state !== 'fail' || !topNamed(throughRow) || throughRow.bound?.value !== graded) probes.push(`through the band: ${mqSay(throughRow)}, not edge [0, 1] against ${graded}`);
    const astrideRow = mqRow(measureOver([astride]), 'MQ_MAX_EDGE', 'astride');
    if (astrideRow?.state !== 'fail' || !topNamed(astrideRow) || astrideRow.bound?.value !== astride.maxEdgeLength) probes.push(`through the polygon: ${mqSay(astrideRow)}, not edge [0, 1] against ${astride.maxEdgeLength}`);
    // One end on the band's outer boundary, level with the bar's top-left corner, the other beyond it on the right: the edge passes over the bar inside the band.
    const [left, top] = through.polygon[0];
    const right = through.polygon[1][0];
    const onBoundary: MqPt = [left - BAND, top];
    const beyond: MqPt = [right + 2 * BAND, top - BAND / 2];
    const dEnd = pointToPolygon(onBoundary, through.polygon);
    if (dEnd !== BAND || mqInRegionOrBand(beyond, through)) probes.push(`the fixture: one end ${dEnd} px from the bar, the other ${mqInRegionOrBand(beyond, through) ? 'inside' : 'outside'} the band`);
    if (!edgeIsHeldByRegion(onBoundary, beyond, through)) probes.push('an edge from a point on the outer boundary across the band is exempt');
    if (!mqHeldByRect(onBoundary, beyond, through)) probes.push('the test\'s own reading does not hold the edge from the outer boundary across the band');
    const held = probes.length === 0;
    say(
      'MQ51_AN_EDGE_CROSSING_A_BAND_OR_A_REGION_WITH_BOTH_ENDPOINTS_OUTSIDE_IS_HELD_AND_AN_END_ON_THE_OUTER_BOUNDARY_EXEMPTS_NO_CROSSING',
      held,
      probeDetail(
        held,
        probes,
        `the top edge through a ${BAND} px band, ${dThrough} px from the bar: ${mqSay(throughRow)}; through the polygon: ${mqSay(astrideRow)}; ` +
          `an edge from (${onBoundary.join(', ')}) on the outer boundary to (${beyond.join(', ')}) over the bar: held`,
      ),
      'rig-parts#126 (6045645512) and P15: a crossing is a positive-length intersection, measured whole, and a shared endpoint does not make a crossing edge exempt',
    );
  }

  // --- MQ52: overlapping bands are read independently — exempt from one region, the edge is still held by the other --
  {
    const probes: string[] = [];
    const touch: RefinementRegion = { name: 'a-touch', polygon: diamond(BAND, 1), maxEdgeLength: 1, transition: BAND, grade: 1, approximation: null };
    const GAP = BAND / 2;
    const near: RefinementRegion = { name: 'b-near', polygon: bar(GAP, BAND, BAND), maxEdgeLength: 4, transition: BAND, grade: 1, approximation: null };
    const touchBound = r6(touch.maxEdgeLength + touch.grade * BAND);
    const nearBound = r6(near.maxEdgeLength + near.grade * mqSegmentRect(topA, topB, near.polygon));
    if (!(touchBound < nearBound)) probes.push(`the fixture: the exempt region's bound ${touchBound} is not the smaller, so taking it would not show`);
    if (edgeIsHeldByRegion(topA, topB, touch) || !edgeIsHeldByRegion(topA, topB, near)) probes.push(`edgeIsHeldByRegion: "a-touch" ${edgeIsHeldByRegion(topA, topB, touch)}, "b-near" ${edgeIsHeldByRegion(topA, topB, near)}`);
    const rep = measureOver([touch, near]);
    const nearRow = mqRow(rep, 'MQ_TRANSITION', 'b-near');
    const touchRow = mqRow(rep, 'MQ_TRANSITION', 'a-touch');
    if (nearRow?.state !== 'fail' || !topNamed(nearRow) || nearRow.bound?.value !== nearBound) probes.push(`"b-near": ${mqSay(nearRow)}, not edge [0, 1] against ${nearBound}`);
    if (topNamed(touchRow) || touchRow?.state === 'fail') probes.push(`"a-touch": ${mqSay(touchRow)}, holding the edge it is exempt from`);
    const held = probes.length === 0;
    say(
      'MQ52_OVERLAPPING_BANDS_ARE_READ_INDEPENDENTLY_AN_EDGE_EXEMPT_FROM_ONE_REGION_IS_STILL_HELD_BY_THE_OTHER',
      held,
      probeDetail(
        held,
        probes,
        `the top edge touches "a-touch"'s band at one point and lies ${mqSegmentRect(topA, topB, near.polygon)} px inside "b-near"'s: ${mqSay(nearRow)} — "b-near"'s bound, not "a-touch"'s ${touchBound}; ${mqSay(touchRow)}`,
      ),
      'rig-parts#126 (6045645512): overlapping regions are evaluated independently — an exemption for one region cannot erase another region\'s constraint, and the minimum applies only over the regions that hold the edge',
    );
  }

  // --- MQ53: with transition 0 a boundary contact is held, and a refinement it makes infeasible is named, not looped --
  {
    const probes: string[] = [];
    const point: RefinementRegion = { name: 'zero', polygon: diamond(0, 1), maxEdgeLength: 1, transition: 0, grade: 1, approximation: null };
    if (!edgeIsHeldByRegion(topA, topB, point)) probes.push('a diamond whose top vertex is on the top edge, transition 0: edgeIsHeldByRegion does not hold the edge');
    const pointRow = mqRow(measureOver([point]), 'MQ_MAX_EDGE', 'zero');
    if (pointRow?.state !== 'fail' || !topNamed(pointRow) || pointRow.bound?.value !== point.maxEdgeLength) probes.push(`${mqSay(pointRow)}, not edge [0, 1] against ${point.maxEdgeLength}`);
    if (mqRow(measureOver([point]), 'MQ_TRANSITION', 'zero') !== undefined) probes.push('a region with transition 0 has a transition row');
    // The coarse quad with no band: a piece from the region's boundary to a far corner stays held.
    const hard = { ...coarse, name: 'hard', transition: 0 };
    const budget = 1000;
    const out = mqReduce('the coarse quad, transition 0', mqReduceInput(quad, { ...regionTargets(hard), budget: { maxCandidates: budget } }));
    const t = out.report.termination;
    const farthest = Math.max(...quad.points.map((p) => pointToPolygon(p, hard.polygon)));
    if (t?.reason !== 'no-further-valid-reduction' || !t.blockingConstraint.includes(`region "hard"'s 0 px band`) || !(t.candidatesTried < budget)) probes.push(`no band: ${mqSayEnd(t)}`);
    if (out.report.candidates[0]?.accepted !== false) probes.push(`no band: accepted ${out.report.candidates[0]?.accepted}`);
    if (!(farthest > hard.maxEdgeLength)) probes.push(`the fixture: no corner lies further than ${hard.maxEdgeLength} px from the region, so nothing is infeasible`);
    const held = probes.length === 0;
    say(
      'MQ53_WITH_TRANSITION_ZERO_A_BOUNDARY_CONTACT_IS_HELD_AND_AN_INFEASIBLE_REFINEMENT_IS_NAMED_NOT_LOOPED',
      held,
      probeDetail(
        held,
        probes,
        `a diamond touching the top edge at one point, transition 0: ${mqSay(pointRow)}; the coarse quad with transition 0 (corners up to ${farthest.toFixed(3)} px from the region): ${mqSayEnd(t)}, accepted false`,
      ),
      'rig-parts#126 (6045645512): with transition 0 the authored boundary stays constrained under the closed-region rule, and a case that leaves infeasible reports the named limitation',
    );
  }

  // --- MQ54: a refinement limited by its budget or by a minimum angle is not accepted, and says which --
  {
    const probes: string[] = [];
    const budget = quadInserted - 1;
    const short = mqReduce('the coarse quad, one step short', mqReduceInput(quad, { ...regionTargets(coarse), protect: everySource(quad), budget: { maxCandidates: budget } }));
    const st = short.report.termination;
    if (!(quadInserted > 1)) probes.push(`MQ48 measured ${quadInserted} insertion(s), so there is no budget one short of it`);
    if (st?.reason !== 'budget-exhausted' || st.result !== 'none-met-the-targets' || st.budget !== budget || short.mesh !== null || short.report.candidates[0]?.accepted !== false) probes.push(`a budget of ${budget}: ${mqSayEnd(st)}, mesh ${short.mesh === null ? 'null' : 'returned'}, accepted ${short.report.candidates[0]?.accepted}`);
    // An equilateral triangle's smallest angle is the largest any triangle's can be, so a bound above it is unmeetable.
    const sharp = mqReduce('the coarse quad, an unmeetable minimum angle', mqReduceInput(quad, { ...regionTargets(coarse), targets: { artFit: strict, maxBoundaryDeviation: 0, minAngle: 61, regions: [coarse] } }));
    const at = sharp.report.termination;
    if (at?.reason !== 'no-further-valid-reduction' || !at.blockingConstraint.startsWith('MQ_MIN_ANGLE:') || sharp.report.candidates[0]?.accepted !== false) probes.push(`a minimum angle of 61°: ${mqSayEnd(at)}, accepted ${sharp.report.candidates[0]?.accepted}`);
    const held = probes.length === 0;
    say(
      'MQ54_A_REFINEMENT_LIMITED_BY_ITS_BUDGET_OR_A_MINIMUM_ANGLE_IS_NOT_ACCEPTED_AND_NAMES_WHICH',
      held,
      probeDetail(held, probes, `the coarse quad with a budget one under the ${quadInserted} insertions it needs: ${mqSayEnd(st)}, no mesh; with a 61° minimum angle: ${mqSayEnd(at)}, not accepted`),
      'rig-parts#126 (6045645512): no convergence is promised under arbitrary protection, minimum-angle or art bounds, coordinate precision or budget — a target left unmet is accepted false with a concrete blocking constraint or a budget termination',
    );
  }

  // --- MQ156–MQ158 (#1311): the refinement writes no triangle MQ_DEGENERATE refuses ---------------------------------
  //
  // The class, built small: an 8 × 8 lattice of 8 px cells, and a square region whose band's outer boundary passes a
  // fraction of a pixel beyond a lattice row. Each of that row's vertices is then just inside the band with two edges
  // leaving it, and the split where each edge leaves the band lands that fraction from the vertex — two such splits and
  // the vertex make a triangle of half its square, under the area band the row reads. The second fixture is the coarse
  // 12 px lattice under a 4 px square (rig-parts's synthetic "tiny region, coarse source", rebuilt here), where the
  // point of an edge nearest its midpoint inside the region lands on the line of an existing edge.
  {
    const L8W = 72;
    const L8 = mqGrid(4, 4, 68, 68, 8, 8, L8W, L8W);
    const l8Mask = mqMask(dir, 'lattice8', L8W, L8W, (x, y) => (x >= 4 && x < 68 && y >= 4 && y < 68 ? 1 : 0));
    const l8Frame = mqFrame(L8W, L8W);
    const l8Input = (region: RefinementRegion): MeshReductionInput =>
      mqReduceInput(L8, { art: { mask: l8Mask, threshold: 1, frame: l8Frame }, ...regionTargets(region), budget: { maxCandidates: 4000 } });
    /** The square of half side 8 whose top side lies 6 − `inside` px below the lattice row y = 20, turned `deg`° about its centre: that row lies `inside` px within its 6 px band. */
    const nearRow = (name: string, inside: number, deg: number): RefinementRegion => {
      const [cx, cy, a] = [36, 20 + 6 - inside + 8, (deg * Math.PI) / 180];
      const polygon = ([[-8, -8], [8, -8], [8, 8], [-8, 8]] as MqPt[]).map(([x, y]): [number, number] => [r6(cx + x * Math.cos(a) - y * Math.sin(a)), r6(cy + x * Math.sin(a) + y * Math.cos(a))]);
      return { name, polygon, maxEdgeLength: 2, transition: 6, grade: 0.5, approximation: null };
    };
    /** A regular 16-gon about the same centre, circumscribed about radius 8 — a circle as a consumer hands one (P17). */
    const sixteen: RefinementRegion = {
      name: 'circle',
      polygon: [...Array(16).keys()].map((k): [number, number] => [r6(36 + (8 / Math.cos(Math.PI / 16)) * Math.cos((2 * Math.PI * k) / 16)), r6(42 + (8 / Math.cos(Math.PI / 16)) * Math.sin((2 * Math.PI * k) / 16))]),
      maxEdgeLength: 2,
      transition: 6,
      grade: 0.5,
      approximation: { from: 'circle (36, 42) r 8', policy: 'regular 16-gon circumscribed about radius r, first vertex at +x', maxError: r6(8 / Math.cos(Math.PI / 16) - 8) },
    };
    const tinyW = 64;
    const tinyH = 48;
    const tinyMask = mqMask(dir, 'tiny-coarse', tinyW, tinyH, (x, y) => (x >= 4 && x < 60 && y >= 4 && y < 44 ? 1 : 0));
    const tinyPoints: MqPt[] = [[4, 3], [60, 3], [60, 4], [61, 4], [61, 44], [60, 44], [60, 45], [4, 45], [4, 44], [3, 44], [3, 4], [4, 4]];
    for (const y of [12, 24, 36]) for (const x of [12, 24, 36, 48]) tinyPoints.push([x, y]);
    const tinySource: SourceMesh = {
      points: tinyPoints,
      uvs: tinyPoints.flatMap(([x, y]) => [x / tinyW, y / tinyH]),
      triangles: [0, 14, 1, 0, 11, 12, 0, 12, 13, 0, 13, 14, 1, 15, 2, 1, 14, 15, 2, 15, 3, 3, 19, 4, 3, 15, 19, 4, 23, 5, 4, 19, 23, 5, 23, 6, 6, 22, 7, 6, 23, 22, 7, 20, 8, 7, 21, 20, 7, 22, 21, 8, 20, 9, 9, 16, 10, 9, 20, 16, 10, 12, 11, 10, 16, 12, 12, 16, 13, 13, 17, 14, 13, 16, 17, 14, 18, 15, 14, 17, 18, 15, 18, 19, 16, 20, 17, 17, 21, 18, 17, 20, 21, 18, 22, 19, 18, 21, 22, 19, 22, 23],
      hull: 12,
      weights: null,
    };
    const tinyRegion: RefinementRegion = { name: 'soft', polygon: [[30, 22], [34, 22], [34, 26], [30, 26]], maxEdgeLength: 2, transition: 2, grade: 1, approximation: null };
    const tinyBounds: ArtFitBounds = { minCoverage: 1, maxOvershoot: 2, maxUndercut: 0 };
    const tinyInput: MeshReductionInput = mqReduceInput(tinySource, {
      art: { mask: tinyMask, threshold: 1, frame: mqFrame(tinyW, tinyH) },
      sourceBounds: tinyBounds,
      targets: { artFit: tinyBounds, maxBoundaryDeviation: 1, regions: [tinyRegion] },
      regionArtSamples: [{ region: 'soft', minArtSamples: 1 }],
      budget: { maxCandidates: 2000 },
    });
    const run1311 = (input: MeshReductionInput, plant: ReductionPlant | null): MeshReductionResult => {
      const rasters = artRastersOf(input.art);
      return reduceMeshWith(input, rasters, stepRastersOf(rasters), plant);
    };
    const bytes1311 = (out: MeshReductionResult): string => writeMeshQualityReport(out.report) + '\n' + JSON.stringify(out.mesh);
    /** Half the cross product of two corners about a third, drawing pixels — the test's own area, not the module's. */
    const ownArea = (a: MqPt, b: MqPt, c: MqPt): number => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    /** What a stop says, read back out of its own words: the insertion, the triangle's three corners, its area and the band. */
    const stopOf = (t: Termination | null): { at: MqPt; corners: MqPt[]; area: number; band: number; region: string } | null => {
      if (t === null || t.reason !== 'no-further-valid-reduction') return null;
      const m = /region "([^"]+)"[^(]* at \((-?[\d.]+), (-?[\d.]+)\) would write the triangle of (.+?) — area ([\d.e-]+) px², which MQ_DEGENERATE reads as degenerate: required an area above the row's band ([\d.e-]+) px²/.exec(t.blockingConstraint);
      if (m === null) return null;
      const corners = [...m[4].matchAll(/\((-?[\d.]+), (-?[\d.]+)\)/g)].map((c): MqPt => [Number(c[1]), Number(c[2])]);
      return { region: m[1], at: [Number(m[2]), Number(m[3])], corners, area: Number(m[5]), band: Number(m[6]) };
    };
    const classCases: Array<{ label: string; input: MeshReductionInput }> = [
      { label: 'the square, its band 1/64 px beyond the row', input: l8Input(nearRow('square', 1 / 64, 0)) },
      { label: 'the same square shifted 1/256 px', input: l8Input(nearRow('square', 1 / 64 + 1 / 256, 0)) },
      { label: 'the same square turned 2°', input: l8Input(nearRow('square', 1 / 64, 2)) },
      { label: 'the coarse 12 px lattice under a 4 px square', input: tinyInput },
    ];
    const planted = classCases.map((c) => ({ ...c, out: run1311(c.input, 'refinement-writes-degenerate') }));
    const fixed = classCases.map((c) => ({ ...c, out: run1311(c.input, null) }));

    // --- MQ156: the plant — the refinement as it was writes the degenerate triangles the row then refuses ---
    {
      const probes: string[] = [];
      const readings: string[] = [];
      for (const { label, out } of planted) {
        const row = mqRow(out.report, 'MQ_DEGENERATE');
        const t = out.report.termination;
        if (row?.state !== 'fail' || !(Number(row.value) > 0)) probes.push(`${label}: ${mqSay(row)} — the fixture does not reproduce the class`);
        if (out.report.candidates[0]?.accepted !== false) probes.push(`${label}: accepted ${out.report.candidates[0]?.accepted}`);
        if (t?.reason !== 'no-further-valid-reduction' || !t.blockingConstraint.includes('before any removal')) probes.push(`${label}: ${mqSayEnd(t)}`);
        readings.push(`${label}: ${row?.value} degenerate, ${t?.reason === 'no-further-valid-reduction' ? t.blockingConstraint.slice(0, t.blockingConstraint.indexOf(' — before') > 0 ? t.blockingConstraint.indexOf(' — before') : 40) : t?.reason}`);
      }
      const held = probes.length === 0;
      say(
        'MQ156_CONTROL_THE_REFINEMENT_AS_IT_WAS_WRITES_DEGENERATE_TRIANGLES_ON_A_SQUARE_WHOSE_BAND_PASSES_A_HAIR_BEYOND_A_LATTICE_ROW_SHIFTED_OR_TURNED',
        held,
        probeDetail(held, probes, `planted 'refinement-writes-degenerate' (the refinement before #1311): ${readings.join('; ')}`),
        'issue #1311: on the public demo/bottomwear an axis-aligned square region ended MQ_DEGENERATE 3 before any removal; the cause measured there is a source vertex 0.46 px inside the band\'s outer boundary with two edges leaving it, not the region\'s side on the lattice — so the fixture reproduces that, and its shifted and turned copies, rather than the instance',
      );
    }

    // --- MQ157: the fix — no degenerate triangle written, and the stop names the insertion, the triangle and the band ---
    {
      const probes: string[] = [];
      const readings: string[] = [];
      const check = (label: string, out: MeshReductionResult, plantedOut: MeshReductionResult): string[] => {
        const found: string[] = [];
        const row = mqRow(out.report, 'MQ_DEGENERATE');
        if (row?.state !== 'pass') found.push(`${label}: ${mqSay(row)}`);
        const stop = stopOf(out.report.termination);
        if (stop === null) {
          found.push(`${label}: the stop does not name an insertion refused for a degenerate triangle: ${mqSayEnd(out.report.termination)}`);
          return found;
        }
        if (stop.corners.length !== 3) found.push(`${label}: the stop names ${stop.corners.length} corner(s)`);
        else {
          const own = ownArea(stop.corners[0], stop.corners[1], stop.corners[2]);
          if (!(own <= stop.band) || Math.abs(own - stop.area) > 1e-6) found.push(`${label}: the named corners read ${own} px² by the test's own area against the named ${stop.area} and band ${stop.band}`);
          if (!stop.corners.some((c) => c[0] === stop.at[0] && c[1] === stop.at[1])) found.push(`${label}: the named triangle does not have the named insertion (${stop.at.join(', ')}) as a corner`);
        }
        // The insertion refused is one the plant made, into a triangle the test reads under the same band.
        const pm = plantedOut.mesh;
        const hit = pm === null ? -1 : pm.points.findIndex((p) => p[0] === stop.at[0] && p[1] === stop.at[1]);
        let thin = false;
        if (pm !== null && hit !== -1) {
          for (let t = 0; t < pm.triangles.length && !thin; t += 3) {
            const tri = [pm.triangles[t], pm.triangles[t + 1], pm.triangles[t + 2]];
            if (tri.includes(hit) && ownArea(pm.points[tri[0]], pm.points[tri[1]], pm.points[tri[2]]) <= stop.band) thin = true;
          }
        }
        if (!thin) found.push(`${label}: the plant's mesh has no triangle at the refused insertion (${stop.at.join(', ')}) within the band ${stop.band} px²`);
        if (out.report.candidates[0]?.accepted !== false) found.push(`${label}: accepted ${out.report.candidates[0]?.accepted}`);
        return found;
      };
      fixed.forEach(({ label, out }, k) => {
        probes.push(...check(label, out, planted[k].out));
        const stop = stopOf(out.report.termination);
        readings.push(`${label}: ${mqSay(mqRow(out.report, 'MQ_DEGENERATE'))}, stopped at (${stop?.at.join(', ')}) — area ${stop?.area} under band ${stop?.band}, region "${stop?.region}"`);
      });
      // The mutant: the same reading over the plant's result has to fail on every case.
      const missed = planted.filter(({ label, out }, k) => check(label, out, planted[k].out).length === 0).map((c) => c.label);
      if (missed.length > 0) probes.push(`the plant passes this control on: ${missed.join('; ')}`);
      const held = probes.length === 0;
      say(
        'MQ157_THE_REFINEMENT_WRITES_NO_TRIANGLE_MQ_DEGENERATE_REFUSES_AND_ITS_STOP_NAMES_THE_INSERTION_THE_TRIANGLE_AND_THE_BAND',
        held,
        probeDetail(held, probes, `${readings.join('; ')}; the plant fails this reading on all ${planted.length}`),
        'issue #1311, the consumer\'s ask: the refinement never writes a degenerate triangle, or the refusal names which triangle and why. Refused rather than placed elsewhere because on the measured instance there is nowhere else: the vertex lies 0.460932 px inside the band, every point of its two edges that P16 allows lies within that depth of it, so no choice of the two splits gives the triangle more than 0.5 × 0.460932² = 0.106 px² against a band of 0.1135 — the corners and their distances from the polygon say which vertex the region has to clear',
      );
    }

    // --- MQ158: where no insertion writes one, the call is the refinement as it was, byte for byte ---
    {
      const probes: string[] = [];
      const readings: string[] = [];
      const clear: Array<{ label: string; input: MeshReductionInput }> = [
        { label: 'the square, its band 1/16 px beyond the row', input: l8Input(nearRow('square', 1 / 16, 0)) },
        { label: 'the square turned 5°', input: l8Input(nearRow('square', 1 / 64, 5)) },
        { label: 'a regular 16-gon', input: l8Input(sixteen) },
      ];
      let widenedCaught = 0;
      for (const { label, input } of clear) {
        const out = run1311(input, null);
        const before = run1311(input, 'refinement-writes-degenerate');
        const cand = out.report.candidates[0];
        if (bytes1311(out) !== bytes1311(before)) probes.push(`${label}: the report or mesh differs from the refinement without the check`);
        if (cand?.accepted !== true || !(cand.changes !== undefined && cand.changes.insertedVertices > 0 && cand.changes.removedVertices > 0)) probes.push(`${label}: accepted ${cand?.accepted}, changes ${JSON.stringify(cand?.changes === undefined ? null : { inserted: cand.changes.insertedVertices, removed: cand.changes.removedVertices })}`);
        if (mqRow(out.report, 'MQ_DEGENERATE')?.state !== 'pass') probes.push(`${label}: ${mqSay(mqRow(out.report, 'MQ_DEGENERATE'))}`);
        // The mutant: the check reading the band a thousand times as wide refuses insertions the row passes.
        const widened = run1311(input, 'degenerate-band-widened');
        if (bytes1311(widened) !== bytes1311(out)) widenedCaught++;
        readings.push(`${label}: ${cand?.changes?.insertedVertices} inserted, ${cand?.changes?.removedVertices} removed, accepted, identical to the plant`);
      }
      if (widenedCaught !== clear.length) probes.push(`the band read a thousand times as wide changed ${widenedCaught} of ${clear.length} call(s), not all`);
      const held = probes.length === 0;
      say(
        'MQ158_WHERE_NO_INSERTION_WRITES_A_DEGENERATE_TRIANGLE_THE_REFINEMENT_IS_THE_ONE_BEFORE_THE_CHECK_BYTE_FOR_BYTE',
        held,
        probeDetail(held, probes, `${readings.join('; ')}; the band read a thousand times as wide changes ${widenedCaught} of ${clear.length}`),
        'issue #1311: the check refuses only what the row would refuse — a rule that fired on a correct insertion would move a region that refines and reduces today, which is what the circle on demo/bottomwear does (283 + 301, reduced)',
      );
    }
  }

  // --- MQ43: minWeight 0 keeps every positive share on the grid, and protected influences over the cap are refused --
  {
    const probes: string[] = [];
    const limits = { maxInfluences: 3, minWeight: 0 };
    const run = mqReduce('a share one grid step wide', mqReduceInput(tinyShare, weightedOver(tinyShare, limits, [])));
    const { mesh, report } = run;
    let clearZero = 0;
    let borderline = 0;
    if (mesh === null) probes.push(`no mesh: ${mqSayEnd(report.termination)}`);
    else {
      for (const r of mesh.inserted) {
        // The test's own interpolation: the first source triangle holding the vertex, barycentric.
        const p = mesh.points[r];
        let shares: Map<string, number> | null = null;
        for (let t = 0; t < tinyShare.triangles.length && shares === null; t += 3) {
          const [a, b, c] = [tinyShare.triangles[t], tinyShare.triangles[t + 1], tinyShare.triangles[t + 2]].map((i) => tinyShare.points[i]);
          const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
          const l0 = ((b[1] - c[1]) * (p[0] - c[0]) + (c[0] - b[0]) * (p[1] - c[1])) / det;
          const l1 = ((c[1] - a[1]) * (p[0] - c[0]) + (a[0] - c[0]) * (p[1] - c[1])) / det;
          const lam = [l0, l1, 1 - l0 - l1];
          if (Math.min(...lam) < -1e-6) continue;
          shares = new Map();
          [tinyShare.triangles[t], tinyShare.triangles[t + 1], tinyShare.triangles[t + 2]].forEach((v, k) => {
            for (const e of tinyShare.weights![v]) shares!.set(e.bone, (shares!.get(e.bone) ?? 0) + Math.max(0, lam[k]) * e.weight);
          });
        }
        if (shares === null) {
          probes.push(`inserted vertex ${r} lies in no source triangle`);
          continue;
        }
        const kept = new Map(mesh.weights![r].map((e) => [e.bone, e.weight]));
        for (const [bone, share] of shares) {
          if (share <= 0) continue;
          const steps = share / 1e-6;
          if (steps < 0.49) {
            clearZero++;
            if (kept.has(bone)) probes.push(`vertex ${r} keeps "${bone}" at ${kept.get(bone)} for a share of ${share}, which is 0 on the grid`);
          } else if (steps > 0.51) {
            if (!(kept.get(bone)! > 0)) probes.push(`vertex ${r} lost "${bone}", a positive share of ${share} on the grid`);
          } else borderline++;
        }
        if (mesh.weights![r].some((e) => !(e.weight > 0))) probes.push(`vertex ${r} carries a binding that is not positive: ${JSON.stringify(mesh.weights![r])}`);
        if (Math.abs(mesh.weights![r].reduce((s, e) => s + e.weight, 0) - 1) > 1e-9) probes.push(`vertex ${r}'s weights sum to ${mesh.weights![r].reduce((s, e) => s + e.weight, 0)}`);
      }
      const dropped = report.candidates[0]?.changes?.sharesDroppedOnGrid ?? -1;
      if (clearZero === 0) probes.push('no inserted vertex interpolated a share under the grid, so the drop was not exercised');
      if (dropped < clearZero || dropped > clearZero + borderline) probes.push(`the report counts ${dropped} share(s) dropped on the grid; the test reads ${clearZero} clearly under it and ${borderline} within a hair of half a step`);
      if (report.candidates[0]?.changes?.sharesPruned !== 0) probes.push(`${report.candidates[0]?.changes?.sharesPruned} share(s) pruned under minWeight 0 and a cap of ${limits.maxInfluences}`);
    }
    const overCap = reduceMesh(mqReduceInput(twoBone, weightedOver(twoBone, { maxInfluences: 1, minWeight: 0 }, ['a', 'b'])));
    const ot = overCap.report.termination;
    if (ot?.reason !== 'invalid-input' || ot.code !== 'REDUCE_PROTECTED_INFLUENCES_OVER_CAP' || !ot.detail.includes('(a, b)') || !ot.detail.includes('maxInfluences = 1') || overCap.mesh !== null) probes.push(`over the cap: ${mqSayEnd(ot)}`);
    const held = probes.length === 0;
    say(
      'MQ43_MIN_WEIGHT_ZERO_KEEPS_EVERY_POSITIVE_SHARE_ON_THE_GRID_AND_PROTECTED_INFLUENCES_OVER_THE_CAP_ARE_REFUSED',
      held,
      probeDetail(
        held,
        probes,
        `${mesh?.inserted.length} vertices inserted beside a ${TINY} share: ${clearZero} interpolated share(s) under half a grid step by the test's own interpolation and ${borderline} within a hair of it, ${report.candidates[0]?.changes?.sharesDroppedOnGrid} dropped and counted in the report, every share over half a step kept, none pruned; ` +
          `two protected influences under a cap of 1: ${ot && 'code' in ot ? ot.code : ''}. The boundary is the 6-decimal grid's — representation, not motion quality. ` +
          `reduceMesh's cost on this suite's public fixtures, wall time outside the report: ${cpu.join('; ')}`,
      ),
      'P19 and rig-parts#126 (6042150608) item 1: with minWeight 0 a positive share that the grid cannot hold is dropped and counted rather than written as 0, no other floor applies, and a protected influence that cannot be kept is a named refusal',
    );
  }

  // --- MQ65 (#1240): the cached and the uncached path agree on every row, and a reduction over the cache is reduceMesh's --
  // One rasters object per art, shared across every measurement of that art (the reduction's shape), against a fresh
  // measureMeshQuality per input. The fixtures between them read every art-only quantity: the rectangle (fills agree),
  // the pinch (fills differ, so the 4-connected distance is read, and the tracer refuses), a region (the art bits the
  // fill distance walks) and art under its sample floor (no silhouette read at all).
  {
    const probes: string[] = [];
    const rectRasters = artRastersOf({ mask: rectMask, threshold: 1, frame });
    const pinchRasters = artRastersOf({ mask: pinchMask, threshold: 1, frame: pinchFrame });
    const cases: Array<[string, MeshMeasureInput, ArtRasters]> = [
      ['exact against its own hull', mqInput(rectMask, frame, exact, { artFit: strict, maxBoundaryDeviation: 0, regions: [] }, { referenceHull: hull }), rectRasters],
      ['moved inward', mqInput(rectMask, frame, inward, { artFit: strict, maxBoundaryDeviation: null, regions: [] }), rectRasters],
      ['pushed out', mqInput(rectMask, frame, pushed, { artFit: strict, maxBoundaryDeviation: null, regions: [] }), rectRasters],
      ['the lattice with a region', mqInput(rectMask, frame, lattice, { artFit: strict, maxBoundaryDeviation: null, regions: [dense] }), rectRasters],
      ['under its sample floor', mqInput(rectMask, frame, exact, noTargets, { minArtSamples: artCount(rectMask, 1) + 1 }), rectRasters],
      ['the pinch, no targets', mqInput(pinchMask, pinchFrame, hexMesh, noTargets), pinchRasters],
      ['the pinch, strict', mqInput(pinchMask, pinchFrame, hexMesh, { artFit: strict, maxBoundaryDeviation: null, regions: [] }), pinchRasters],
    ];
    let rows = 0;
    for (const [label, input, rasters] of cases) {
      const freshReport = measureMeshQuality(input);
      const fresh = writeMeshQualityReport(freshReport);
      const cached = writeMeshQualityReport(measureMeshQualityWith(input, rasters));
      rows += mqRows(freshReport).length;
      if (cached !== fresh) {
        let at = 0;
        while (at < fresh.length && fresh[at] === cached[at]) at++;
        probes.push(`${label}: the cached report differs from the uncached one at byte ${at} (${JSON.stringify(fresh.slice(at, at + 40))} against ${JSON.stringify(cached.slice(at, at + 40))})`);
      }
    }
    const pinchRead = measureMeshQuality(cases[5][1]);
    if (mqRows(pinchRead).filter((r) => r.code === 'MQ_OVERSHOOT').length !== 2) probes.push('the pinch reads one overshoot row, so the 4-connected silhouette was not read and agreement on it compared nothing');
    if (mqRow(pinchRead, 'MQ_TRACE_DEVIATION')?.state !== 'not-measurable') probes.push("the pinch's trace row is measured, so the tracer's refusal was not carried through the cache");
    const tallies = [rectRasters.tally, pinchRasters.tally];
    for (const field of ['artBits', 'fills', 'toFilled8', 'toFilled4', 'islands', 'traced'] as const) {
      if (tallies.every((t) => t[field] === 0)) probes.push(`no fixture read ${field}, so its agreement is vacuous`);
      for (const t of tallies) if (t[field] > 1) probes.push(`${field} was computed ${t[field]} times on one rasters object`);
    }
    // The reduction: reduceMesh (rasters made inside) and reduceMeshWith over rasters made here, report and mesh bytes.
    const input = mqReduceInput(lattice, regionTargets(dense));
    const plain = reduceMesh(input);
    const over = reduceMeshWith(input, artRastersOf(input.art));
    const plainText = writeMeshQualityReport(plain.report) + JSON.stringify(plain.mesh);
    const overText = writeMeshQualityReport(over.report) + JSON.stringify(over.mesh);
    if (plainText !== overText) probes.push(`reduceMeshWith's report and mesh (${overText.length} bytes) are not reduceMesh's (${plainText.length})`);
    if (plain.mesh === null) probes.push(`the reduction returned no mesh (${mqSayEnd(plain.report.termination)}), so its bytes compared the empty case only`);
    const held = probes.length === 0;
    say(
      'MQ65_CONTROL_THE_CACHED_AND_UNCACHED_PATHS_AGREE_ON_EVERY_ROW_AND_A_REDUCTION_OVER_THE_CACHE_IS_REDUCE_MESH',
      held,
      probeDetail(
        held,
        probes,
        `${cases.length} measurements over two shared rasters objects, ${rows} rows, byte-identical to a fresh measureMeshQuality each (rectangle tally ${JSON.stringify(rectRasters.tally)}; pinch ${JSON.stringify(pinchRasters.tally)}); ` +
          `the lattice with a region reduced both ways: ${plainText.length} bytes of report and mesh, identical`,
      ),
      'issue #1240: the art-derived rasters are taken once per reduceMesh call and handed to every step; that is only a cost change if no row reads differently through them',
    );
  }

  // --- MQ66 (#1240): rasters taken at another threshold, mask size or mask are refused by name, never read --
  {
    const probes: string[] = [];
    const base = mqInput(rectMask, frame, exact, { artFit: strict, maxBoundaryDeviation: null, regions: [] });
    const refusedWith = (rasters: ArtRasters): { code: string; message: string } | null => {
      try {
        measureMeshQualityWith(base, rasters);
        return null;
      } catch (err) {
        if (err instanceof MeshReductionError) return { code: err.code, message: err.message };
        return { code: '(not a MeshReductionError)', message: (err as Error).message };
      }
    };
    const plants: Array<[string, ArtRasters, string[]]> = [
      ['another threshold', artRastersOf({ mask: rectMask, threshold: 2, frame }), ['art.threshold 2', 'required art.threshold 1']],
      ['another mask size', artRastersOf({ mask: pinchMask, threshold: 1, frame: pinchFrame }), [`art.mask size ${pinchMask.width}x${pinchMask.height}`, `required art.mask size ${W}x${H}`]],
      ['another mask of the same size', artRastersOf({ mask: { ...rectMask, alpha: rectMask.alpha.slice() }, threshold: 1, frame }), ['art.mask.alpha another array']],
    ];
    const said: string[] = [];
    for (const [label, rasters, needles] of plants) {
      const r = refusedWith(rasters);
      if (r === null) probes.push(`${label}: accepted`);
      else if (r.code !== 'REDUCE_ART_RASTERS_MISMATCH' || !r.message.includes('probe-slot/probe') || needles.some((n) => !r.message.includes(n))) probes.push(`${label}: ${r.code}: ${r.message}`);
      else said.push(`${label}: ${r.code}`);
      if (Object.values(rasters.tally).some((n) => n !== 0)) probes.push(`${label}: the refused rasters were read (${JSON.stringify(rasters.tally)})`);
    }
    // The reduction refuses the same plant at admission, before any step.
    const stale = artRastersOf({ mask: rectMask, threshold: 2, frame });
    let reduceSaid = '';
    try {
      reduceMeshWith(mqReduceInput(lattice), stale);
      probes.push('reduceMeshWith accepted rasters taken at threshold 2 for an input at 1');
    } catch (err) {
      reduceSaid = err instanceof MeshReductionError ? err.code : `(not a MeshReductionError) ${(err as Error).message}`;
      if (reduceSaid !== 'REDUCE_ART_RASTERS_MISMATCH') probes.push(`reduceMeshWith over stale rasters: ${reduceSaid}`);
    }
    // The unplanted control: rasters from an equal art object holding the same mask are accepted.
    const same = refusedWith(artRastersOf({ mask: rectMask, threshold: 1, frame: { ...frame } }));
    if (same !== null) probes.push(`rasters from an equal art over the same mask were refused: ${same.code}: ${same.message}`);
    const held = probes.length === 0;
    say(
      'MQ66_RASTERS_TAKEN_AT_ANOTHER_THRESHOLD_MASK_SIZE_OR_MASK_ARE_REFUSED_BY_NAME_AND_NEVER_READ',
      held,
      probeDetail(held, probes, `${said.join('; ')}; reduceMeshWith over the threshold plant: ${reduceSaid} at admission; rasters from an equal art over the same mask accepted`),
      'issue #1240: rasters handed across measurements are one stale read away from a wrong report, so they name the art they were taken at and a measurement of any other art refuses them — the field, the value found and the value required',
    );
  }

  // --- MQ67 (#1240): one reduceMesh call computes each art-only quantity once, however many steps it measures --
  {
    const probes: string[] = [];
    const input = mqReduceInput(lattice, regionTargets(dense));
    const rasters = artRastersOf(input.art);
    // Issue #1279: a removal the deviation floor refuses is decided without a measurement, so it is counted beside them.
    let floored = 0;
    const out = reduceMeshWith(input, rasters, stepRastersOf(rasters), null, (a) => {
      if (a.decidedByFloor) floored++;
    });
    const t = out.report.termination;
    const tried = t !== null && 'candidatesTried' in t ? t.candidatesTried : 0;
    const { uses, ...computed } = rasters.tally;
    if (!(tried >= 2)) probes.push(`the fixture tried ${tried} candidate(s), so "once across the steps" is not exercised`);
    if (!(uses + floored >= tried)) probes.push(`${uses} measurement(s) read the rasters and the deviation floor decided ${floored} over ${tried} candidate(s) tried — a step measured without them`);
    for (const [field, n] of Object.entries(computed)) if (n > 1) probes.push(`${field} was computed ${n} times in one call`);
    for (const field of ['artBits', 'fills', 'toFilled8', 'islands', 'traced'] as const) if (computed[field] !== 1) probes.push(`${field} was computed ${computed[field]} time(s); the rows read it, so once was required`);
    // The source half: the module never measures through the public, uncached measurement, and makes rasters in one place.
    const reduceCode = codeOnly(readFileSync(join(ROOT, 'src', 'meshreduce.ts'), 'utf8'));
    const publicCalls = (reduceCode.match(/\bmeasureMeshQuality\s*\(/g) ?? []).length;
    const made = (reduceCode.match(/\bartRastersOf\s*\(/g) ?? []).length;
    if (publicCalls !== 0) probes.push(`src/meshreduce.ts calls measureMeshQuality ${publicCalls} time(s), each of which takes the art's rasters afresh`);
    if (made !== 1) probes.push(`src/meshreduce.ts calls artRastersOf ${made} time(s); required once, in reduceMesh`);
    // The plant: the same number of measurements, each over fresh rasters — the per-step behaviour this replaced — reads as a fault.
    let perStep = 0;
    for (let i = 0; i < uses; i++) {
      const r = artRastersOf(input.art);
      measureMeshQualityWith(mqInput(rectMask, frame, lattice, { artFit: strict, maxBoundaryDeviation: null, regions: [dense] }), r);
      perStep += r.tally.artBits;
    }
    if (!(perStep > 1)) probes.push(`the per-step plant computed the art bits ${perStep} time(s) over ${uses} measurement(s), so the count cannot tell the two apart`);
    const held = probes.length === 0;
    say(
      'MQ67_ONE_REDUCE_MESH_CALL_COMPUTES_EACH_ART_ONLY_QUANTITY_ONCE_ACROSS_ITS_STEPS',
      held,
      probeDetail(
        held,
        probes,
        `the lattice with a region: ${tried} candidate(s) tried, ${uses} measurement(s) read one rasters object and the deviation floor decided ${floored} without one, computed ${JSON.stringify(computed)}; src/meshreduce.ts calls measureMeshQuality ${publicCalls} times and artRastersOf ${made}; the per-step plant computed the art bits ${perStep} times over ${uses} measurements`,
      ),
      'issue #1240: 98.98 % of a 1101-step reduction was the per-step measurement and at least 40 % of it functions of the art alone, recomputed every step; the count is what says they now are not',
    );
  }
}
