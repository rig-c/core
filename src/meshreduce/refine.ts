import { r6 } from '../mesh/geometry.ts';
import type { MeasureRow } from '../meshquality/contract/evidence.ts';
import type { RefinementRegion } from '../meshquality/contract/geometry.ts';
import { accept } from './accepted.ts';
import { canonicalise } from './canonical.ts';
import { deformName } from './deform.ts';
import { NEW_VERTEX, degenerateInsertion, degenerateSplit } from './degeneracy.ts';
import { measureAgainstTargets, type ReadQuality } from './measure.ts';
import { distanceToBoundary, inClosedPolygon, inRegionOrBand } from './polygon.ts';
import { followSkinning } from './skinning.ts';
import { outerSplit, splitPoint } from './split.ts';
import { Stop, type Canonical, type DegenerateWrite, type PhaseEnd, type Placement, type Pt, type Run } from './state.ts';
import { rowName } from './targets.ts';
import { barycentric, fanPieces, splitPieces } from './triangles.ts';
import { interpolate } from './weights.ts';

/** Add a vertex at `p` with what interpolation gives it, refusing it under a deform run (P18). */
function addVertex(run: Run, p: Pt): number {
  const got = interpolate(r6, p, run.input, run.boneRank, run.tally, run.who);
  const src = run.input.source;
  for (let k = 0; k < 3; k++) {
    const corner = src.triangles[got.sourceTriangle * 3 + k];
    const key = run.keyed.get(corner);
    if (key !== undefined) {
      throw new Stop(
        'unsupported-topology',
        'REDUCE_DEFORM_INDEXED',
        `${run.who}: ${deformName(key.animation, key.ref, key.key, key.time)} keys source vertex ${corner}, and the refinement would insert a vertex at (${p[0]}, ${p[1]}) in source triangle ${got.sourceTriangle} beside it, under the run; required no insertion under a vertices run — the inserted vertex has no offset in any key`,
      );
    }
  }
  const id = run.work.pos.length;
  run.work.pos.push(p);
  run.work.uv.push(got.uv);
  if (run.work.weights !== null) run.work.weights.push(got.weights!);
  run.work.alive.push(true);
  run.work.sourceTriangle.set(id, got.sourceTriangle);
  return id;
}

/** Split the edge between working ids a and b at `p`: each triangle on it becomes two, winding kept. */
function splitEdge(run: Run, a: number, b: number, p: Pt): void {
  const m = addVertex(run, p);
  const next: Array<[number, number, number]> = [];
  for (const tri of run.work.triangles) {
    const pieces = splitPieces(tri, a, b, m);
    if (pieces === null) next.push(tri);
    else next.push(...pieces);
  }
  run.work.triangles = next;
}

function placementOf(run: Run, p: Pt): Placement {
  const { work } = run;
  for (const tri of work.triangles) {
    const l = barycentric(p, work.pos[tri[0]], work.pos[tri[1]], work.pos[tri[2]]);
    if (l === null || Math.min(...l) < -1e-9) continue;
    const onEdge = l.findIndex((v) => Math.abs(v) <= 1e-9);
    if (onEdge !== -1) return { kind: 'edge', a: tri[(onEdge + 1) % 3], b: tri[(onEdge + 2) % 3] };
    return { kind: 'inside', tri };
  }
  return null;
}

/** Insert `p` where `placementOf` put it: on an edge, that edge is split; inside, the triangle becomes three. */
function insertPoint(run: Run, p: Pt, at: Exclude<Placement, null>): void {
  const { work } = run;
  if (at.kind === 'edge') {
    splitEdge(run, at.a, at.b, p);
    return;
  }
  const m = addVertex(run, p);
  work.triangles = work.triangles.flatMap((t): Array<[number, number, number]> => (t === at.tri ? fanPieces(at.tri, m) : [t]));
}

/**
 * Issue #1311: the refinement's stop when the insertion its rule chose would write a triangle `MQ_DEGENERATE` refuses —
 * by name: the target row, the region, the insertion, the triangle's corners with their distance from the region's
 * polygon, its area and the band required. The refinement writes no triangle the row refuses: a refined source that
 * failed that row could take no step at all, and the failure would name a triangle rather than the insertion that made
 * it.
 */
function degenerateStop(run: Run, canon: Canonical, target: MeasureRow, region: RefinementRegion, what: string, p: Pt, found: DegenerateWrite): PhaseEnd {
  const corner = (id: number): string => {
    const at = id === NEW_VERTEX ? p : run.work.pos[id];
    const name = id === NEW_VERTEX ? 'the inserted vertex' : `vertex ${canon.indexOf.get(id)!}`;
    const where = inClosedPolygon(at, region.polygon) ? 'in the polygon' : `${r6(distanceToBoundary(at, region.polygon))} px from the polygon`;
    return `${name} (${at[0]}, ${at[1]}), ${where}`;
  };
  return {
    kind: 'stuck',
    constraint:
      `${rowName(target)} (${what} at (${p[0]}, ${p[1]}) would write the triangle of ${found.corners.map(corner).join('; ')} — ` +
      `area ${r6(found.area)} px², which MQ_DEGENERATE reads as degenerate: required an area above the row's band ${r6(found.band)} px² ` +
      `(the larger of the float32 noise bound of the mesh's coordinates and 1e-6 of its largest triangle); ` +
      `region "${region.name}" has a ${region.transition} px band, and the refinement writes no triangle the row refuses)`,
  };
}

/**
 * Refine the working mesh until every region's `MQ_MAX_EDGE` and
 * `MQ_TRANSITION` that the refinement can act on passes. One insertion per
 * measurement: the first failing region row in report order has its worst edge
 * split. A band no edge lies in leaves `MQ_TRANSITION` not-measurable (B1's
 * definition) and is not something an insertion is aimed at. An insertion that
 * would write a triangle `MQ_DEGENERATE` refuses is not made: the refinement
 * stops there by name (issue #1311, `degenerateStop`).
 */
export function refineRegions(run: Run, read: ReadQuality): PhaseEnd {
  const regions = new Map(run.input.targets.regions.map((r) => [r.name, r]));
  if (regions.size === 0) return { kind: 'done' };
  for (;;) {
    const canon = canonicalise(run.work, run.sourceTurn, run.boneRank);
    const report = measureAgainstTargets(read, run, canon.mesh, 'refinement');
    const rows = report.candidates[0]?.geometry?.rows ?? [];
    const target = rows.find((r) => (r.code === 'MQ_MAX_EDGE' || r.code === 'MQ_TRANSITION') && r.state === 'fail') ?? rows.find((r) => r.code === 'MQ_MAX_EDGE' && r.state === 'not-measurable' && (r.reason ?? '').includes('no triangle edge meets'));
    if (target === undefined) return { kind: 'done' };
    if (run.steps >= run.input.budget.maxCandidates) return { kind: 'budget' };
    run.steps++;
    const region = regions.get(target.object.region!)!;
    if (target.state === 'not-measurable') {
      const p: Pt = [r6(region.polygon[0][0]), r6(region.polygon[0][1])];
      const at = placementOf(run, p);
      if (at === null) return { kind: 'stuck', constraint: `${rowName(target)} (the refinement found no triangle holding the region's first vertex)` };
      const found =
        run.plant === 'refinement-writes-degenerate'
          ? null
          : at.kind === 'edge'
            ? degenerateSplit(run, at.a, at.b, p)
            : degenerateInsertion(run, p, new Set([at.tri]), fanPieces(at.tri, NEW_VERTEX));
      if (found !== null) return degenerateStop(run, canon, target, region, `inserting region "${region.name}"'s first vertex`, p, found);
      insertPoint(run, p, at);
      followSkinning(run, 'insertion');
      if (accept(run, 'insertion', [])) return { kind: 'replayed' };
      continue;
    }
    const [ra, rb] = target.worst!.at.edge!;
    const a = canon.order[ra];
    const b = canon.order[rb];
    // An end outside the region and its band: split where the edge leaves the band, so the piece to that
    // end only touches the band's outer boundary and is exempt (rig-parts#126) — the same predicate the
    // measurement reads decides it, so the next measurement agrees.
    let exited = false;
    for (const [inner, outer] of [[b, a], [a, b]] as const) {
      if (inRegionOrBand(run.work.pos[outer], region)) continue;
      const q = outerSplit(r6, run.work.pos[inner], run.work.pos[outer], region);
      if (q === null) continue;
      const found = degenerateSplit(run, a, b, q);
      if (found !== null) return degenerateStop(run, canon, target, region, `splitting edge ${ra}–${rb} where it leaves region "${region.name}"'s band`, q, found);
      splitEdge(run, a, b, q);
      followSkinning(run, 'insertion');
      exited = true;
      break;
    }
    if (exited) {
      if (accept(run, 'insertion', [])) return { kind: 'replayed' };
      continue;
    }
    // An end outside the region and its band further beyond it than the edge's own bound, with no split on
    // the band's outer boundary that frees the piece to it — always so with transition 0, where a contact
    // with the authored boundary stays held: every split keeps a held edge from a vertex inside the region
    // and its band to that end, so no insertion P16 allows can meet it.
    for (const [end, id] of [[ra, a], [rb, b]] as const) {
      const at = run.work.pos[id];
      if (inRegionOrBand(at, region)) continue;
      const beyond = distanceToBoundary(at, region.polygon) - region.transition;
      if (beyond > target.bound!.value) {
        const why =
          region.transition > 0
            ? 'no point of the edge on the band\'s outer boundary leaves the piece to it exempt, so an edge from inside the region and its band to it stays over the bound'
            : 'with no band, an edge from the region to it touches the authored boundary and stays held (rig-parts#126), so it stays over the bound';
        return {
          kind: 'stuck',
          constraint: `${rowName(target)} (vertex ${end} of edge ${ra}–${rb} lies ${r6(beyond)} px beyond region "${region.name}"'s ${region.transition} px band, further than the edge's bound ${target.bound!.value}: ${why}, and the refinement inserts only inside them — P16)`,
        };
      }
    }
    const p = splitPoint(r6, run.work.pos[a], run.work.pos[b], region);
    if (p === null) return { kind: 'stuck', constraint: `${rowName(target)} (the refinement found no point of edge ${ra}–${rb} strictly between its ends inside region "${region.name}" or its band)` };
    const found = degenerateSplit(run, a, b, p);
    if (found !== null) return degenerateStop(run, canon, target, region, `splitting edge ${ra}–${rb} inside region "${region.name}" or its band`, p, found);
    splitEdge(run, a, b, p);
    followSkinning(run, 'insertion');
    if (accept(run, 'insertion', [])) return { kind: 'replayed' };
  }
}
