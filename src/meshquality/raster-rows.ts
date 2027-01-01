import { r6 } from '../mesh/geometry.ts';
import type { MeshOutline } from '../mesh/outline.ts';
import { distanceToSegment } from '../mesh/polygon.ts';
import type { ArtRasters, StepRasters } from '../meshrasters.ts';
import { nameOf } from './attachment.ts';
import type { MeasureRow, MeshMeasureInput, WorstSample } from './contract.ts';
import { coverageOf } from './coverage.ts';
import { hausdorff } from './hausdorff.ts';
import { hausdorffCarried } from './outline.ts';
import type { Pt } from './polygon.ts';
import { NOTHING_WORSE, measuredRow, unmeasuredRow, withRaster, type Built, type RowSpec } from './rows.ts';

export function rasterRows(input: MeshMeasureInput, rasters: ArtRasters, steps: StepRasters | null): Built[] {
  const { attachment, art, source, targets } = input;
  const { mask, threshold, frame } = art;
  const scale = frame.pageScale;
  const spec = (code: string, unit: MeasureRow['unit']): RowSpec => ({ code, unit, region: null, attachment });
  const rows: Built[] = [];
  const w = mask.width;
  const h = mask.height;
  const grid = { width: w, height: h, pageScale: scale };
  const artCount = rasters.artCount();
  const onGrid: Array<[number, number]> = source.points.map(([x, y]) => [x * scale, y * scale]);
  const fit = targets.artFit;
  const pxIncrement = 1 / scale;
  const rasterArt = (connectivity: 4 | 8 | null): NonNullable<MeasureRow['art']> => ({ threshold, connectivity, samples: artCount });
  const pixelOf = (i: number): [number, number] => [i % w, Math.floor(i / w)];
  if (artCount < input.minArtSamples) {
    const why = `attachment ${nameOf(attachment)} has ${artCount} art sample(s) at alpha >= ${threshold}; required at least ${input.minArtSamples} (minArtSamples, P9) — a row over fewer is not a measurement`;
    rows.push(withRaster(unmeasuredRow(spec('MQ_COVERAGE', 'fraction'), 'not-measurable', why, fit !== null), rasterArt(null), grid, artCount === 0 ? 1 : 1 / artCount));
    rows.push(withRaster(unmeasuredRow(spec('MQ_OVERSHOOT', 'px'), 'not-measurable', why, fit !== null && fit.maxOvershoot !== null), rasterArt(8), grid, pxIncrement));
    rows.push(withRaster(unmeasuredRow(spec('MQ_UNDERCUT', 'px'), 'not-measurable', why, fit !== null && fit.maxUndercut !== null), rasterArt(null), grid, pxIncrement));
    rows.push(withRaster(unmeasuredRow(spec('MQ_HOLES', 'count'), 'not-measurable', why, false), rasterArt(8), grid, 1));
    rows.push(withRaster(unmeasuredRow(spec('MQ_ISLANDS', 'count'), 'not-measurable', why, false), rasterArt(4), grid, 1));
  } else {
    // Coverage — `measureAuthoredMeshFit`'s, unchanged: art pixel centres a triangle covers. A reduction step
    // carries it from its last measurement (`StepRasters`), which reads the same values.
    const reading = steps === null ? coverageOf(onGrid, source.triangles, w, h, rasters) : steps.coverage(onGrid, source.triangles);
    const { coveredArt, anyCovered } = reading;
    // Undercut: the furthest uncovered art pixel from the covered set. Its pixel is coverage's worst too.
    const { at: undercutAt, sq: undercutSq } = reading.undercut;
    const missingWorst: WorstSample = undercutAt === -1 ? NOTHING_WORSE : { at: { pixel: pixelOf(undercutAt) } };
    rows.push(
      withRaster(
        measuredRow(spec('MQ_COVERAGE', 'fraction'), coveredArt / artCount, fit === null ? null : { op: '>=', value: fit.minCoverage }, missingWorst, true),
        rasterArt(null),
        grid,
        1 / artCount,
      ),
    );
    const undercutSpec = spec('MQ_UNDERCUT', 'px');
    rows.push(
      withRaster(
        !anyCovered
          ? unmeasuredRow(undercutSpec, 'not-measurable', `attachment ${nameOf(attachment)}: the triangles cover no pixel centre of the ${w}x${h} grid, so no art pixel has a distance to a covered one`, fit !== null && fit.maxUndercut !== null)
          : measuredRow(undercutSpec, r6(Math.sqrt(undercutSq) / scale), fit === null || fit.maxUndercut === null ? null : { op: '<=', value: fit.maxUndercut }, missingWorst, true),
        rasterArt(null),
        grid,
        pxIncrement,
      ),
    );

    // Overshoot and holes against the filled silhouette: 8-connected background over ALL art (P12) — and,
    // where the legacy 4-connected fill differs (a diagonal pinch), the labelled 4-connected reading beside it.
    const fillsDiffer = rasters.fills().differ;
    const silhouetteRows = (connectivity: 4 | 8, gated: boolean): void => {
      const { overAt, overSq, holes, holeAt } = reading.silhouette(connectivity);
      const bound = gated && fit !== null && fit.maxOvershoot !== null ? { op: '<=' as const, value: fit.maxOvershoot } : null;
      rows.push(
        withRaster(
          measuredRow(spec('MQ_OVERSHOOT', 'px'), r6(Math.sqrt(overSq) / scale), bound, overAt === -1 ? NOTHING_WORSE : { at: { pixel: pixelOf(overAt) } }, gated),
          rasterArt(connectivity),
          grid,
          pxIncrement,
        ),
      );
      rows.push(withRaster(measuredRow(spec('MQ_HOLES', 'count'), holes, null, holeAt === -1 ? NOTHING_WORSE : { at: { pixel: pixelOf(holeAt) } }, false), rasterArt(connectivity), grid, 1));
    };
    silhouetteRows(8, true);
    if (fillsDiffer) silhouetteRows(4, false);

    // Islands: the 4-connected art islands (the tracer's, `labelIslands`) the triangles cover a pixel of.
    const { label } = rasters.islands();
    const joinedAt = reading.islandsTouched >= 2 ? label.indexOf(reading.secondIsland) : -1;
    rows.push(
      withRaster(
        measuredRow(spec('MQ_ISLANDS', 'count'), reading.islandsTouched, null, joinedAt === -1 ? NOTHING_WORSE : { at: { pixel: pixelOf(joinedAt) } }, false),
        { threshold, connectivity: 4, samples: artCount },
        grid,
        1,
      ),
    );
  }
  return rows;
}

export function outlineRows(input: MeshMeasureInput, outline: MeshOutline, hullPolygon: readonly Pt[], rasters: ArtRasters, steps: StepRasters | null): Built[] {
  const { attachment, art: { threshold }, targets } = input;
  const spec = (code: string, unit: MeasureRow['unit']): RowSpec => ({ code, unit, region: null, attachment });
  const rows: Built[] = [];
  const boundarySpec = spec('MQ_BOUNDARY_DEVIATION', 'px');
  const edgeOfHull = (i: number): [number, number] => [outline.walk[i], outline.walk[(i + 1) % outline.walk.length]];
  if (input.referenceHull === null) {
    rows.push(unmeasuredRow(boundarySpec, 'not-measurable', `attachment ${nameOf(attachment)}: no referenceHull was given, so there is no polygon to measure the hull's deviation from`, targets.maxBoundaryDeviation !== null));
  } else {
    const reference = input.referenceHull;
    const hd = steps === null ? hausdorff(distanceToSegment, hullPolygon, reference) : steps.outline('reference', hullPolygon, reference, (memo) => hausdorffCarried(memo, hullPolygon, reference, steps));
    const bound = targets.maxBoundaryDeviation === null ? null : { op: '<=' as const, value: targets.maxBoundaryDeviation };
    rows.push(measuredRow(boundarySpec, r6(hd.d), bound, hd.d === 0 ? NOTHING_WORSE : { at: { edge: edgeOfHull(hd.candidateEdge) } }, true));
  }
  const traceSpec = spec('MQ_TRACE_DEVIATION', 'px');
  const traced = rasters.traced();
  if ('outline' in traced) {
    const tracedOutline = traced.outline;
    const hd = steps === null ? hausdorff(distanceToSegment, hullPolygon, tracedOutline) : steps.outline('traced', hullPolygon, tracedOutline, (memo) => hausdorffCarried(memo, hullPolygon, tracedOutline, steps));
    rows.push(measuredRow(traceSpec, r6(hd.d), null, hd.d === 0 ? NOTHING_WORSE : { at: { edge: edgeOfHull(hd.candidateEdge) } }, false));
  } else {
    rows.push(unmeasuredRow(traceSpec, 'not-measurable', `attachment ${nameOf(attachment)}: the tracer refused the art at alpha >= ${threshold}: ${traced.refused}`, false));
  }
  return rows;
}
