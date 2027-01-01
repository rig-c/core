import type { MeshOutline } from '../mesh/outline.ts';
import { deformLoad } from '../meshallocation/amplitude.ts';
import { boundaryNecessityOnce } from '../meshallocation/boundary.ts';
import type { AllocationArt, AllocationPlant } from '../meshallocation/contract.ts';
import { measureContrast } from '../meshallocation/contrast.ts';
import { gradeMax, minAngleP10 } from '../meshallocation/metrics.ts';
import type { ArtRasters, StepRasters } from '../meshrasters.ts';
import { nameOf } from './attachment.ts';
import type { AllocationDetail, MeasureRow, MeshMeasureInput, WorstSample } from './contract.ts';
import { pointKey } from './outline.ts';
import { regionEdgeBound, regionRefusal } from './regions.ts';
import { NOTHING_WORSE, measuredRow, unmeasuredRow, type Built, type RowSpec } from './rows.ts';

/** What each allocation row is a reading of — `AllocationDetail.reading`, one fixed sentence per code. */
const ALLOCATION_READINGS: Record<string, string> = {
  MQ_GRADE:
    'the largest |h_u − h_v| / L over the edges, h a vertex\'s mean incident edge length: how abruptly the local size changes, whether or not the density is justified',
  MQ_MIN_ANGLE_P10: 'the tenth percentile, nearest rank, of the triangles\' smallest angles: sliver fans, where MQ_MIN_ANGLE reads the single worst triangle',
  MQ_ALLOCATION_CONTRAST:
    'Δ: the share of the dense vertices removable alone against the declared needs (silhouette, deformation under motionAmplitude, regions) minus that share among the rest; economy E is the share of all',
  MQ_DEFORM_LOAD:
    'the largest L · Δshare · θ / 4 over the edges, Δshare the share of weight that moves across the edge: a bound on the chord error of the mesh\'s own weight field under motionAmplitude, read to locate the edge; it is not predicted motion and no difference to any reference (docs/MESH_REDUCTION.md §8)',
  MQ_BOUNDARY_NECESSARY:
    'B*: the fewest vertices of the reference hull a closed outline can keep with every skipped run within maxBoundaryDeviation of its chord both ways and no art pixel centre cut off (overshoot is not tested); worst is the first hull vertex of this mesh not on that outline',
};

/**
 * The five allocation rows (issue #1280; docs/MESH_REDUCTION.md §8): each `undeclared` with its value and worst
 * sample, or `not-measurable` with the sentence naming what is missing — never required, so none can block a step,
 * refuse a source, or count towards acceptance. `MQ_BOUNDARY_NECESSARY` is read against the reference hull once per
 * art rasters object (`boundaryNecessityOnce`), so a reduction computes it once per call.
 */
export function allocationRows(input: MeshMeasureInput, outline: MeshOutline, rasters: ArtRasters, steps: StepRasters | null, plant: AllocationPlant | null): Built[] {
  const { attachment, source, targets, art } = input;
  const who = `attachment ${nameOf(attachment)}`;
  const points = source.points;
  const out: Built[] = [];
  const row = (code: string, _unit: MeasureRow['unit'], built: Built, detail: Omit<AllocationDetail, 'reading'> = {}): void => {
    built.row.allocation = { reading: ALLOCATION_READINGS[code], ...detail };
    if (plant === 'rows-required') built.required = true;
    out.push(built);
  };
  const spec = (code: string, unit: MeasureRow['unit']): RowSpec => ({ code, unit, region: null, attachment });
  const measured = (code: string, unit: MeasureRow['unit'], value: number, worst: WorstSample): Built => measuredRow(spec(code, unit), value, null, worst, false);
  const missing = (code: string, unit: MeasureRow['unit'], reason: string): Built => unmeasuredRow(spec(code, unit), 'not-measurable', reason, false);

  // Geometry alone.
  const grade = gradeMax(points, source.triangles, plant);
  row('MQ_GRADE', 'ratio', grade.measured ? measured('MQ_GRADE', 'ratio', grade.value.value, { at: { edge: grade.value.edge } }) : missing('MQ_GRADE', 'ratio', `${who}: ${grade.reason}`));
  const p10 = minAngleP10(points, source.triangles, plant);
  row(
    'MQ_MIN_ANGLE_P10',
    'degrees',
    p10.measured ? measured('MQ_MIN_ANGLE_P10', 'degrees', p10.value.value, { at: { triangle: p10.value.triangle } }) : missing('MQ_MIN_ANGLE_P10', 'degrees', `${who}: ${p10.reason}`),
  );

  // What the weight-aware and art-reading rows need.
  const amplitude = input.motionAmplitude;
  const amplitudeMissing =
    amplitude === undefined
      ? `${who}: motionAmplitude is not declared (the field is left out), so no motion amplitude sizes a deformation need; required { tracks, gradation } — no amplitude is assumed, and without one no reading of justification separates anything (§8)`
      : amplitude === null
        ? `${who}: motionAmplitude is declared absent (null), so no motion amplitude sizes a deformation need; required { tracks, gradation } for this row — no amplitude is assumed`
        : null;
  const unweighted = source.weights === null ? `${who}: source.weights is null — an unweighted mesh has no weight field for a motion to move` : null;
  const delta = targets.maxBoundaryDeviation;
  const noDelta = delta === null ? `${who}: targets.maxBoundaryDeviation is null, so no skip of the outline has a deviation to be held to` : null;
  const artCount = rasters.artCount();
  const fewArt =
    artCount < input.minArtSamples
      ? `${who} has ${artCount} art sample(s) at alpha >= ${art.threshold}; required at least ${input.minArtSamples} (minArtSamples, P9) — a row over fewer is not a measurement`
      : null;
  const allocationArt: AllocationArt = { mask: art.mask, bits: rasters.artBits(), scale: art.frame.pageScale };

  // MQ_DEFORM_LOAD.
  const loadWhy = amplitudeMissing ?? unweighted ?? (plant === 'load-needs-gradation' && (amplitude?.gradation === undefined || amplitude.gradation === null) ? `${who}: planted — the load refused for want of a gradation it does not read` : null);
  if (loadWhy !== null || amplitude === undefined || amplitude === null || source.weights === null) {
    row('MQ_DEFORM_LOAD', 'px', missing('MQ_DEFORM_LOAD', 'px', loadWhy ?? ''));
  } else {
    const load = deformLoad(points, source.triangles, source.weights, amplitude, plant);
    row(
      'MQ_DEFORM_LOAD',
      'px',
      load.measured
        ? measured('MQ_DEFORM_LOAD', 'px', load.value.value, load.value.edge === null ? NOTHING_WORSE : { at: { edge: load.value.edge } })
        : missing('MQ_DEFORM_LOAD', 'px', `${who}: ${load.reason}`),
    );
  }

  // MQ_ALLOCATION_CONTRAST.
  const planted = plant === 'contrast-without-amplitude' && (amplitude === undefined || amplitude === null) ? { tracks: [], gradation: 0 } : null;
  const declared = planted ?? amplitude;
  // Issue #1291: G is the author's; an amplitude without it measures the load and leaves Δ unread, naming the field.
  const declaredGradation = declared === undefined || declared === null ? undefined : declared.gradation;
  const gradation = plant === 'gradation-defaulted' && (declaredGradation === undefined || declaredGradation === null) ? 0.75 : declaredGradation;
  const gradationMissing =
    declared === undefined || declared === null || (gradation !== undefined && gradation !== null)
      ? null
      : gradation === undefined
        ? `${who}: motionAmplitude.gradation is not declared (the field is left out), so no rate says how fast a declared need relaxes away from its source; required G, px per px, 0 or more — none is assumed, because Δ moves with G and nothing a rig declares fixes it (docs/MESH_REDUCTION.md §8)`
        : `${who}: motionAmplitude.gradation is declared absent (null), so no rate says how fast a declared need relaxes away from its source; required G, px per px, 0 or more, for this row — none is assumed`;
  let regionWhy: string | null = null;
  for (const region of targets.regions) {
    const refusal = regionRefusal(region, art.frame.pageScale, who, steps);
    if (refusal !== null) {
      regionWhy = `${who}: region "${region.name}" is refused (${refusal.code}), so its density cannot be read as a declared need`;
      break;
    }
  }
  const contrastWhy = (planted === null ? amplitudeMissing : null) ?? gradationMissing ?? unweighted ?? noDelta ?? fewArt ?? regionWhy;
  if (contrastWhy !== null || declared === undefined || declared === null || gradation === undefined || gradation === null || source.weights === null || delta === null) {
    row('MQ_ALLOCATION_CONTRAST', 'fraction', missing('MQ_ALLOCATION_CONTRAST', 'fraction', contrastWhy ?? ''));
  } else {
    const ownHull = points.slice(0, outline.hull);
    const silhouette = boundaryNecessityOnce(rasters, ownHull, delta, allocationArt, null).path;
    const contrast = measureContrast(regionEdgeBound, points, source.triangles, outline.hull, source.weights, delta, allocationArt, targets.regions, declared, gradation, silhouette, plant);
    if (contrast.measured) {
      const c = contrast.value;
      row('MQ_ALLOCATION_CONTRAST', 'fraction', measured('MQ_ALLOCATION_CONTRAST', 'fraction', c.contrast, { at: { vertex: c.worstVertex } }), {
        contrast: { economy: c.economy, dense: c.dense, rest: c.rest },
      });
    } else {
      row('MQ_ALLOCATION_CONTRAST', 'fraction', missing('MQ_ALLOCATION_CONTRAST', 'fraction', `${who}: ${contrast.reason}`));
    }
  }

  // MQ_BOUNDARY_NECESSARY.
  const reference = input.referenceHull;
  const noReference = reference === null ? `${who}: no referenceHull was given, so there is no source hull to find the necessary outline of` : null;
  const necessaryWhy = noReference ?? noDelta ?? fewArt;
  if (necessaryWhy !== null || reference === null || delta === null) {
    row('MQ_BOUNDARY_NECESSARY', 'count', missing('MQ_BOUNDARY_NECESSARY', 'count', necessaryWhy ?? ''));
  } else {
    const found = boundaryNecessityOnce(rasters, reference, delta, allocationArt, plant);
    const kept = new Set(found.path.map((i) => pointKey(reference[i])));
    const beyond = outline.walk.find((v) => !kept.has(pointKey(points[v])));
    row('MQ_BOUNDARY_NECESSARY', 'count', measured('MQ_BOUNDARY_NECESSARY', 'count', found.count, beyond === undefined ? NOTHING_WORSE : { at: { vertex: beyond } }), {
      search: { shortcutsTested: found.tests, bound: found.bound },
    });
  }
  return out;
}
