import { r6 } from '../mesh/geometry.ts';
import { meshEdges, type MeshOutline } from '../mesh/outline.ts';
import { findSelfIntersection } from '../mesh/polygon.ts';
import type { ArtRasters, StepRasters } from '../meshrasters.ts';
import type { RegionEdgeReading } from '../meshrasters/readings.ts';
import { isFiniteNumber } from '../meshskinning/declaration.ts';
import { hypot2 } from '../numeric.ts';
import { nameOf } from './attachment.ts';
import type { MeasureRow, MeshMeasureInput, RefinementRegion } from './contract.ts';
import { closedPolygonCentres, heldDistance, inClosedPolygon, segmentMeetsPolygon, type Pt } from './polygon.ts';
import { measuredRow, unmeasuredRow, type Built, type RowSpec } from './rows.ts';

function boundAt(region: RefinementRegion, distance: number): number {
  if (distance === 0) return region.maxEdgeLength;
  const bound = region.maxEdgeLength + region.grade * distance;
  const rounded = r6(bound);
  // At magnitudes where rounding itself overflows, a finite bound's spacing
  // already exceeds the r6 grid. Preserve the finite value.
  return Number.isFinite(rounded) ? rounded : bound;
}

/**
 * The density bound the regions hold the segment `a`–`b` to, as `regionRows` reads it for a mesh edge — the
 * smallest over every region that holds it (`edgeIsHeldByRegion`): `L0` where it meets the closed polygon, else
 * `L0 + grade·d` on the `r6` grid — or null when no region holds it. Read by `MQ_ALLOCATION_CONTRAST` (issue #1280)
 * for the edges a collapse would create. The regions are taken as given: the caller has refused any that
 * `regionRefusal` refuses. Internal, as `measureMeshQualityWith` is: on `rig-c/mesh` only through `export *`.
 */
export function regionEdgeBound(a: readonly [number, number], b: readonly [number, number], regions: readonly RefinementRegion[]): number | null {
  let bound: number | null = null;
  for (const region of regions) {
    const d = heldDistance(a, b, region);
    if (d === null) continue;
    const here = boundAt(region, d);
    if (bound === null || here < bound) bound = here;
  }
  return bound;
}

/** A region's own refusal (§2's `refused`: this measurement's input is invalid), or null when it is measurable. */
export function regionRefusal(region: RefinementRegion, pageScale: number, who: string, steps: StepRasters | null): { code: string; message: string } | null {
  const notFinite = (field: string, value: unknown) => ({ code: 'REGION_NOT_FINITE', message: `${who}, region "${region.name}": ${field} is ${String(value)}; required a finite number` });
  for (const field of ['maxEdgeLength', 'transition', 'grade'] as const) {
    if (!isFiniteNumber(region[field])) return notFinite(field, region[field]);
  }
  for (let i = 0; i < region.polygon.length; i++) {
    const point = region.polygon[i];
    if (!Array.isArray(point)) return notFinite(`polygon[${i}]`, point);
    for (const axis of [0, 1] as const) {
      if (!isFiniteNumber(point[axis])) return notFinite(`polygon[${i}][${axis}]`, point[axis]);
    }
  }
  if (region.transition < 0) return { code: 'REGION_TRANSITION_NEGATIVE', message: `${who}, region "${region.name}": transition is ${region.transition} px; required 0 or more (0 is a hard edge)` };
  if (region.grade < 0) return { code: 'REGION_GRADE_NEGATIVE', message: `${who}, region "${region.name}": grade is ${region.grade} px per px; required 0 or more` };
  if (region.maxEdgeLength < 1 / pageScale) {
    return {
      code: 'REGION_BOUND_BELOW_GRID',
      message: `${who}, region "${region.name}": maxEdgeLength is ${region.maxEdgeLength} px; required at least one texel, ${r6(1 / pageScale)} px at pageScale ${pageScale}`,
    };
  }
  // A function of the polygon alone: a reduction step has it handed back by its `StepRasters` (issue #1253).
  const crossing = steps === null ? findSelfIntersection(region.polygon) : steps.polygonCrossing(region.polygon, () => findSelfIntersection(region.polygon));
  if (crossing !== null) {
    return {
      code: 'REGION_SELF_INTERSECTS',
      message: `${who}, region "${region.name}": polygon edges ${crossing[0]} and ${crossing[1]} meet; required a strictly simple polygon (findSelfIntersection)`,
    };
  }
  return null;
}

interface Edge {
  a: number;
  b: number;
  length: number;
}

/**
 * The rows of every region: `MQ_MAX_EDGE` (§5's `L(R)`), `MQ_TRANSITION` (its
 * graded band, only where the band has width) and `MQ_FILL_DISTANCE` (`h(R)`,
 * sampled, informational).
 *
 * Which edges a region holds is `edgeIsHeldByRegion`'s answer and nothing
 * else's: an edge that only touches the band's outer boundary at one point,
 * from outside, is not held (rig-parts#126). One bound per edge, the smallest
 * applicable anywhere on it (P16): `L0` of every region whose closed polygon it
 * meets, and `L0 + grade·d` of every other region that holds it, `d` its
 * distance from that region. A row's value is the edge whose
 * length most exceeds its own bound — so the row fails exactly when some edge
 * it covers is over — and the row names that edge and that bound.
 *
 * `MQ_FILL_DISTANCE` reads the art pixels whose centre lies in the region's
 * closed polygon, a function of the art and the polygon alone: a reduction
 * step has it handed back by its `StepRasters` (`regionPixels`, issue #1253)
 * rather than testing every art pixel against the polygon again.
 */
export function regionRows(input: MeshMeasureInput, outline: MeshOutline, hullPolygon: readonly Pt[], rasters: ArtRasters, steps: StepRasters | null): Built[] {
  const { attachment, source, art } = input;
  const who = `attachment ${nameOf(attachment)}`;
  const scale = art.frame.pageScale;
  const points: Pt[] = source.points;
  const out: Built[] = [];
  const spec = (code: string, unit: MeasureRow['unit'], region: string): RowSpec => ({ code, unit, region, attachment });
  const encoded = meshEdges(points.length, source.triangles, outline.hull);
  const edges: Edge[] = [];
  for (let i = 0; i < encoded.length; i += 2) {
    const a = encoded[i] / 2;
    const b = encoded[i + 1] / 2;
    edges.push({ a: Math.min(a, b), b: Math.max(a, b), length: hypot2(points[b][0] - points[a][0], points[b][1] - points[a][1]) });
  }
  edges.sort((p, q) => p.a - q.a || p.b - q.b);

  // Each edge's answers for a region: computed here, or — on a reduction step — carried by its `StepRasters` from
  // the last reading of the region for an edge with the same two ends (`regionEdges`, issue #1253).
  const readings = new Map<RefinementRegion, RegionEdgeReading | null>();
  const readingOf = (region: RefinementRegion): RegionEdgeReading | null => {
    if (!readings.has(region)) readings.set(region, steps === null ? null : steps.regionEdges(region.polygon, region.transition));
    return readings.get(region)!;
  };
  const meetsOf = (region: RefinementRegion, e: Edge): boolean => {
    const record = readingOf(region)?.entry(points[e.a], points[e.b]);
    if (record === undefined) return segmentMeetsPolygon(points[e.a], points[e.b], region.polygon);
    if (record.meets === undefined) record.meets = segmentMeetsPolygon(points[e.a], points[e.b], region.polygon);
    return record.meets;
  };
  const heldOf = (region: RefinementRegion, e: Edge): number | null => {
    const held = (): number | null => heldDistance(points[e.a], points[e.b], region);
    const record = readingOf(region)?.entry(points[e.a], points[e.b]);
    if (record === undefined) return held();
    if (record.held === undefined) record.held = held();
    return record.held;
  };

  // Which regions are measurable, and the one refusal of each that is not.
  const live: RefinementRegion[] = [];
  const refusals = new Map<string, string>();
  for (const region of input.targets.regions) {
    let refusal = regionRefusal(region, scale, who, steps);
    if (refusal === null) {
      const poly: Pt[] = region.polygon;
      const meets = edges.some((e) => meetsOf(region, e)) || poly.some((p) => inClosedPolygon(p, hullPolygon));
      if (!meets) {
        refusal = {
          code: 'REGION_OUTSIDE_ART',
          message: `${who}, region "${region.name}": the polygon does not meet the mesh's hull anywhere, so clipped to it the region is empty; required a region that meets the hull`,
        };
      }
    }
    if (refusal === null) live.push(region);
    else refusals.set(region.name, `${refusal.code}: ${refusal.message}`);
  }

  // Distances of the held edges, in edge order. A refused region contributes
  // no bound to an overlapping one.
  const holds = new Map<RefinementRegion, Array<number | null>>();
  for (const region of live) {
    const distances = edges.map((e) => heldOf(region, e));
    const bad = distances.findIndex((d) => d !== null && !Number.isFinite(boundAt(region, d)));
    if (bad !== -1) {
      const { a, b } = edges[bad];
      const distance = distances[bad]!;
      refusals.set(region.name, `REGION_NOT_FINITE: ${who}, region "${region.name}": graded bound for edge ${a}–${b} is ${boundAt(region, distance)} (maxEdgeLength ${region.maxEdgeLength}, grade ${region.grade}, distance ${distance}); required a finite number`);
      continue;
    }
    holds.set(region, distances);
  }
  const edgeIndex = new Map(edges.map((e, i) => [e, i]));

  /** Every bound that applies to an edge, from every measurable region that holds it, and the smallest. */
  const boundOf = (e: Edge): number | null => {
    let bound: number | null = null;
    const i = edgeIndex.get(e)!;
    for (const [region, distances] of holds) {
      const d = distances[i];
      if (d === null) continue;
      const here = boundAt(region, d);
      if (bound === null || here < bound) bound = here;
    }
    return bound;
  };

  /** The worst edge of a set: the largest length over its own bound, ties to the smaller (a, b). */
  const worstOf = (set: readonly Edge[]): { edge: Edge; bound: number } | null => {
    let best: { edge: Edge; bound: number; excess: number } | null = null;
    for (const e of set) {
      const bound = boundOf(e);
      if (bound === null) continue;
      const excess = r6(e.length) - bound;
      if (best === null || excess > best.excess) best = { edge: e, bound, excess };
    }
    return best === null ? null : { edge: best.edge, bound: best.bound };
  };

  const floorOf = (name: string): number => input.regionArtSamples.find((f) => f.region === name)!.minArtSamples;
  const { mask, threshold } = art;
  const artBits = rasters.artBits();

  for (const region of input.targets.regions) {
    const refused = refusals.get(region.name);
    if (refused !== undefined) {
      out.push(unmeasuredRow(spec('MQ_MAX_EDGE', 'px', region.name), 'refused', refused, true));
      out.push(unmeasuredRow(spec('MQ_TRANSITION', 'px', region.name), 'refused', refused, true));
      out.push(unmeasuredRow(spec('MQ_FILL_DISTANCE', 'px', region.name), 'refused', refused, false));
      continue;
    }
    const poly: Pt[] = region.polygon;
    const held = holds.get(region)!;
    const inside = edges.filter((_, i) => held[i] === 0);
    const maxSpec = spec('MQ_MAX_EDGE', 'px', region.name);
    const inWorst = worstOf(inside);
    if (inWorst === null) {
      out.push(unmeasuredRow(maxSpec, 'not-measurable', `${who}, region "${region.name}": no triangle edge meets the closed polygon — it lies inside one triangle — so L(R) is a maximum over no edge`, true));
    } else {
      out.push(measuredRow(maxSpec, r6(inWorst.edge.length), { op: '<=', value: inWorst.bound }, { at: { edge: [inWorst.edge.a, inWorst.edge.b] } }, true));
    }
    if (region.transition > 0) {
      const banded = edges.filter((_, i) => held[i] !== null && held[i]! > 0);
      const bandWorst = worstOf(banded);
      const transitionSpec = spec('MQ_TRANSITION', 'px', region.name);
      if (bandWorst === null) {
        out.push(unmeasuredRow(transitionSpec, 'not-measurable', `${who}, region "${region.name}": no triangle edge lies in the ${region.transition} px band outside the polygon`, true));
      } else {
        out.push(measuredRow(transitionSpec, r6(bandWorst.edge.length), { op: '<=', value: bandWorst.bound }, { at: { edge: [bandWorst.edge.a, bandWorst.edge.b] } }, true));
      }
    }

    // h(R): art pixel centres inside the region clipped to the hull, each to its nearest mesh vertex. The art
    // pixels inside the region come in ascending order, so the scan below visits what a scan of every art pixel
    // would keep, in the same order.
    const centreOf = (i: number): Pt => [((i % mask.width) + 0.5) / scale, (Math.floor(i / mask.width) + 0.5) / scale];
    const inRegion = (): Int32Array => {
      // `inClosedPolygon` of every art pixel centre, by scanline (`closedPolygonCentres`, issue #1263).
      const inside = closedPolygonCentres(poly, mask.width, mask.height, scale);
      const kept: number[] = [];
      for (let i = 0; i < artBits.length; i++) if (artBits[i] && inside[i]) kept.push(i);
      return Int32Array.from(kept);
    };
    const regionPixels = steps === null ? inRegion() : steps.regionPixels(poly, inRegion);
    let count = 0;
    let worst = -1;
    let worstAt = -1;
    const visit = (i: number, nearest: number): void => {
      count++;
      if (nearest > worst) {
        worst = nearest;
        worstAt = i;
      }
    };
    const distance = (i: number, p: Pt): number => {
      const centre = centreOf(i);
      return hypot2(p[0] - centre[0], p[1] - centre[1]);
    };
    if (steps === null) {
      for (const i of regionPixels) {
        const centre = centreOf(i);
        if (!inClosedPolygon(centre, hullPolygon)) continue;
        let nearest = Infinity;
        for (const p of points) nearest = Math.min(nearest, hypot2(p[0] - centre[0], p[1] - centre[1]));
        visit(i, nearest);
      }
    } else {
      // A reduction step: the pixels in the hull and their nearest distances carried from the last reading (issue #1253).
      const carried = steps.regionFill(poly, { pixels: regionPixels, centre: centreOf, hull: hullPolygon, points, inHull: (i) => inClosedPolygon(centreOf(i), hullPolygon), distance });
      for (let j = 0; j < carried.inside.length; j++) visit(carried.inside[j], carried.nearest[j]);
    }
    const fillSpec = spec('MQ_FILL_DISTANCE', 'px', region.name);
    const floor = floorOf(region.name);
    const sampled = { threshold, connectivity: null, samples: count };
    const sampling = { domain: 'art pixel centres inside the region and the hull', count };
    let fill: Built;
    if (count < floor) {
      fill = unmeasuredRow(fillSpec, 'not-measurable', `${who}, region "${region.name}" holds ${count} art sample(s) inside the hull at alpha >= ${threshold}; required at least ${floor} (P9)`, false);
    } else {
      fill = measuredRow(fillSpec, r6(worst), null, { at: { pixel: [worstAt % mask.width, Math.floor(worstAt / mask.width)] } }, false);
    }
    fill.row.art = sampled;
    fill.row.sampling = sampling;
    out.push(fill);
  }
  return out;
}
