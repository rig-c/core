import { stretchSingularValues } from '../areaband.ts';
import { r6 } from '../mesh.ts';
import type { Carrier } from '../meshcarriers.ts';
import type {
  AttachmentRef, CandidateReport, EvidenceSection, MotionSchedule, OverBoundReport,
  OverBoundRow, ScheduleUsed, TriangleMaxima,
} from '../meshquality.ts';
import { foldingSlots, type Build } from './build.ts';
import type { ComparePlant, MotionComparisonInput } from './contract.ts';
import { nameOf } from './input.ts';
import { readFrames } from './readings.ts';
import { judged, motionRow, ROW_ORDER, sectionOf, unmeasured, type Built, type Reading, type RowPlan } from './rows.ts';
import { carriersOf, inClosedPolygon, sampleDomain, type Sample } from './samples.ts';
import { planSchedule, poseBuild, type Planned, type Posed, type Walk } from './walk.ts';

export type MotionRead = { section: EvidenceSection & { schedule: ScheduleUsed }; perFrame: NonNullable<CandidateReport['perFrame']>; overBound: OverBoundReport | null } | null;
export interface PreparedMotionData {
  frames: Planned[];
  walks: Walk[];
  folding: Set<string>;
  scheduleUsed: ScheduleUsed;
  samplesOf: Array<{ samples: Sample[]; art: number }>;
  refCarriers: Array<Array<Carrier | null>>;
  posedRef: Posed | { refused: string };
}

function clockOf(plant: ComparePlant | null): 'frame' | 'render' {
  return plant === 'frame-physics-clock' ? 'frame' : 'render';
}

/** Freeze one schedule, sample domain and reference pose for every candidate. */
export function prepareMotion(
  input: MotionComparisonInput, schedule: MotionSchedule, reference: Build,
  refs: readonly AttachmentRef[], order: readonly number[], plant: ComparePlant | null,
): PreparedMotionData {
  const { frames, walks, walkSteps } = planSchedule(schedule, reference.doc, reference.doc.constraints.filter((c) => c.kind === 'physics').length);
  const folding = foldingSlots(reference.raw, `reference "${reference.id}"`);
  const scheduleUsed: ScheduleUsed = {
    ...schedule,
    walked: frames.map((f) => f.ref),
    roles: (['baseline', 'selection', 'held-out'] as const).filter((r) => frames.some((f) => f.ref.role === r)),
    heldOutClaim: frames.some((f) => f.ref.role === 'held-out'),
    reset: 'physics reset at time 0',
    walks: walks.map((w, i) => ({ animation: w.animation, phase: w.phase, steps: walkSteps[i] })),
  };
  // The samples, per attachment: art pixel centres at the final threshold, then the reference hull's UVs (§3).
  const samplesOf = order.map((i) => sampleDomain(input.attachments[i], reference.meshes[i]));
  const refCarriers = carriersOf(reference, 'reference', refs, order, samplesOf, plant);
  const posedRef = poseBuild(reference.doc, order.map((i) => refs[i]), frames, walks, clockOf(plant));
  return { frames, walks, folding, scheduleUsed, samplesOf, refCarriers, posedRef };
}

export function measureMotion(
  input: MotionComparisonInput, data: PreparedMotionData, reference: Build, b: Build,
  refs: readonly AttachmentRef[], order: readonly number[], plant: ComparePlant | null,
): MotionRead {
  const { frames, walks, folding, scheduleUsed, samplesOf, refCarriers, posedRef } = data;
  const isReference = b === reference;
  const carriers = isReference ? refCarriers : carriersOf(b, 'candidate', refs, order, samplesOf, plant);
  const posed = isReference ? posedRef : poseBuild(b.doc, order.map((i) => refs[i]), frames, walks, clockOf(plant));
  const built: Built[] = [];
  const perFrame: NonNullable<CandidateReport['perFrame']> = [];
  // Issue #1315: kept for a candidate only, and only when asked — a call without the field does none of this.
  const ask = isReference ? undefined : input.overBound ?? undefined;
  const located: OverBoundReport | null = ask === undefined ? null : { selectionFrames: frames.filter((f) => f.ref.role === 'selection').length, rows: [], triangles: [] };
  order.forEach((i, k) => {
    const a = input.attachments[i];
    const ref = refs[i];
    const mesh = b.meshes[i];
    const plans = {
      local: { code: 'MQ_LOCAL_DEFORMATION', attachment: ref, region: null, unit: 'world', dir: 'max', bound: { op: '<=', value: input.bounds.maxLocalDeformation }, zeroIsIdeal: true } as RowPlan,
      stretch: { code: 'MQ_STRETCH', attachment: ref, region: null, unit: 'ratio', dir: 'max', bound: input.bounds.maxStretch === undefined ? null : { op: '<=', value: input.bounds.maxStretch }, zeroIsIdeal: false } as RowPlan,
      squash: { code: 'MQ_SQUASH', attachment: ref, region: null, unit: 'ratio', dir: 'min', bound: input.bounds.minStretch === undefined ? null : { op: '>=', value: input.bounds.minStretch }, zeroIsIdeal: false } as RowPlan,
      inversion: { code: 'MQ_INVERSION', attachment: ref, region: null, unit: 'count', dir: 'max', bound: folding.has(ref.slot) ? null : { op: '<=', value: 0 }, zeroIsIdeal: true } as RowPlan,
    };
    const regionPlans = a.regions.map((r): RowPlan => ({ ...plans.local, region: r.name }));
    const sampling = (region: string | null, count: number) => ({ domain: `art pixel centres at alpha >= ${a.finalThreshold} and the reference hull's UVs, on the region UV square${region === null ? '' : `, inside region "${region}"`}`, count });
    const { samples, art } = samplesOf[k];
    const inRegion = a.regions.map((r) => samples.map((s) => inClosedPolygon(s.px, r.polygon)));
    const artIn = (mask: readonly boolean[] | null): number => samples.reduce((n, s, j) => n + (s.pixel !== null && (mask === null || mask[j]) ? 1 : 0), 0);
    // P2: a build the core does not pose leaves every motion row not measurable, by its words — never approximated.
    if ('refused' in posed || 'refused' in posedRef) {
      const reason = 'refused' in posedRef ? `reference "${reference.id}": ${posedRef.refused}` : 'refused' in posed ? posed.refused : '';
      built.push(unmeasured(plans.local, reason, { art: { threshold: a.finalThreshold, connectivity: null, samples: art }, sampling: sampling(null, samples.length) }));
      for (const p of [plans.stretch, plans.squash, plans.inversion]) built.push(unmeasured(p, reason));
      regionPlans.forEach((p, r) => built.push(unmeasured(p, reason, { art: { threshold: a.finalThreshold, connectivity: null, samples: artIn(inRegion[r]) }, sampling: sampling(p.region, inRegion[r].filter(Boolean).length) })));
      return;
    }
    const candCarrier = carriers[k];
    const refCarrier = refCarriers[k];
    const {
      uncarried, notDrawn, local, localByRegion, stretch, squash, inversion, folds, setupWorld, degenerateAtSetup,
      nTri, sampleWorst, sampleFrame, triLocal, triHi, triLo, triStretchRead, triReversed, triInversionRead,
    } = readFrames({
      mesh, frames, attachmentIndex: k, posed, refPosed: posedRef, samples, candCarrier, refCarrier, inRegion,
      mayFold: folding.has(ref.slot), track: located !== null, plant,
    });
    // The declared setup map of the slot bone — correction 4's units, never a single ratio.
    const slotBone = b.doc.slots.find((s) => s.name === ref.slot)?.bone ?? '';
    const m2 = posed.setupBones.get(slotBone);
    const sv = m2 === undefined ? null : stretchSingularValues([0, 0, 1, 0, 0, 1], [0, 0, m2[0], m2[2], m2[1], m2[3]], [0, 1, 2], 0);
    const setupMap = m2 === undefined || sv === null ? undefined : { bone: slotBone, linear: m2.map(r6) as [number, number, number, number], singularScales: [r6(sv.max), r6(sv.min)] as [number, number] };
    const art_ = { threshold: a.finalThreshold, connectivity: null, samples: art };
    if (art < a.minArtSamples) {
      built.push(
        unmeasured(plans.local, `attachment ${nameOf(ref)} has ${art} art sample(s) at alpha >= ${a.finalThreshold}; required at least ${a.minArtSamples} (minArtSamples, P9) — the reference hull's UVs are samples and do not count towards it`, {
          art: art_,
          sampling: sampling(null, samples.length),
        }),
      );
    } else {
      const row = motionRow(plans.local, local, frames, scheduleUsed, notDrawn, { setupMap, uncarried });
      row.row.art = art_;
      row.row.sampling = sampling(null, samples.length);
      if (row.row.state === 'not-measurable' && notDrawn.length < frames.length) row.row.reason = `${nameOf(ref)}: no sample is carried by both the reference's and this build's UV triangles`;
      built.push(row);
    }
    regionPlans.forEach((p, r) => {
      const n = artIn(inRegion[r]);
      const regionArt = { threshold: a.finalThreshold, connectivity: null, samples: n };
      const floor = a.regions[r].minArtSamples;
      const samp = sampling(p.region, inRegion[r].filter(Boolean).length);
      if (n < floor) {
        built.push(unmeasured(p, `region "${p.region}" of ${nameOf(ref)} holds ${n} art sample(s) at alpha >= ${a.finalThreshold}; required at least ${floor} (its minArtSamples, P9) — hull samples do not count towards it`, { art: regionArt, sampling: samp }));
        return;
      }
      const row = motionRow(p, localByRegion[r], frames, scheduleUsed, notDrawn, { setupMap });
      row.row.art = regionArt;
      row.row.sampling = samp;
      built.push(row);
    });
    if (setupWorld === null) {
      // No setup shape to measure a map from: the slot shows something else, or nothing, at the setup pose.
      const why = `${nameOf(ref)}: the slot does not show the attachment at the setup pose, so no triangle has a setup shape to measure stretch or reversal from`;
      for (const p of [plans.stretch, plans.squash, plans.inversion]) built.push(unmeasured(p, why));
    } else {
      built.push(motionRow(plans.stretch, stretch, frames, scheduleUsed, notDrawn, { degenerateAtSetup }));
      built.push(motionRow(plans.squash, squash, frames, scheduleUsed, notDrawn, { degenerateAtSetup }));
      // A slot `deformMayFold` names: the row holds no bound (A39 exempts it), keeps its count rather than zeroing it, and lists every fold.
      built.push(motionRow(plans.inversion, inversion, frames, scheduleUsed, notDrawn, folding.has(ref.slot) ? { folds, degenerateAtSetup } : { degenerateAtSetup }));
    }
    if (located !== null && ask !== undefined) {
      // Issue #1315: the samples over the local-deformation bound, per measured row, and the per-triangle tables.
      const localBound = { op: '<=' as const, value: input.bounds.maxLocalDeformation };
      const listed = (region: string | null, inside: readonly boolean[] | null): OverBoundRow => {
        const over: Array<{ j: number; v: number }> = [];
        for (let j = 0; j < samples.length; j++) {
          if (sampleFrame[j] < 0 || (inside !== null && !inside[j])) continue;
          const v = r6(sampleWorst[j]);
          if (judged(v, localBound) === 'fail') over.push({ j, v });
        }
        if (plant !== 'over-bound-domain-order') over.sort((p, q) => q.v - p.v || p.j - q.j);
        const kept = over.slice(0, ask.maxSamples);
        return {
          code: 'MQ_LOCAL_DEFORMATION',
          attachment: ref,
          region,
          bound: localBound,
          total: plant === 'over-bound-total-is-listed' ? kept.length : over.length,
          samples: kept.map(({ j, v }) => {
            const s = samples[j];
            const c = plant === 'over-bound-reference-carrier' ? refCarrier[j]! : candCarrier[j]!;
            return {
              at: s.pixel !== null ? { pixel: s.pixel, uv: s.uv } : { vertex: s.vertex ?? -1, uv: s.uv },
              frame: frames[sampleFrame[j]].ref,
              value: v,
              triangle: c.triangle,
              corners: [c.corners[0], c.corners[1], c.corners[2]],
            };
          }),
        };
      };
      if (art >= a.minArtSamples) located.rows.push(listed(null, null));
      const measuredRegions = a.regions
        .map((r, ri) => ({ name: r.name, ri }))
        .filter(({ ri }) => artIn(inRegion[ri]) >= a.regions[ri].minArtSamples)
        .sort((p, q) => (p.name < q.name ? -1 : p.name > q.name ? 1 : 0));
      for (const { name, ri } of measuredRegions) located.rows.push(listed(name, inRegion[ri]));
      const table = (code: string, bound: { op: '<=' | '>='; value: number }, read: (t: number) => number | null): TriangleMaxima => {
        const values: Array<{ triangle: number; value: number }> = [];
        for (let t = 0; t < nTri; t++) {
          const raw = read(t);
          if (raw === null) continue;
          const value = r6(raw);
          if (ask.triangles === 'all' || judged(value, bound) === 'fail') values.push({ triangle: t, value });
        }
        values.sort((p, q) => (bound.op === '<=' ? q.value - p.value : p.value - q.value) || p.triangle - q.triangle);
        return { code, attachment: ref, bound, values };
      };
      // Codes in the rows' order (ROW_ORDER: codes as strings); a row with no declared bound has no table.
      if (setupWorld !== null && plans.inversion.bound !== null) located.triangles.push(table('MQ_INVERSION', plans.inversion.bound, (t) => (triInversionRead[t] === 1 ? triReversed[t] : null)));
      if (art >= a.minArtSamples) located.triangles.push(table('MQ_LOCAL_DEFORMATION', localBound, (t) => (triLocal[t] >= 0 ? triLocal[t] : null)));
      if (setupWorld !== null && plans.squash.bound !== null) located.triangles.push(table('MQ_SQUASH', plans.squash.bound, (t) => (triStretchRead[t] === 1 ? triLo[t] : null)));
      if (setupWorld !== null && plans.stretch.bound !== null) located.triangles.push(table('MQ_STRETCH', plans.stretch.bound, (t) => (triStretchRead[t] === 1 ? triHi[t] : null)));
    }
    // P7's opt-in table: each attachment-level row's value at every frame walked, null where none was taken.
    const label = (code: string): string => (order.length > 1 ? `${code}[${nameOf(ref)}]` : code);
    const table: Array<[string, Reading[]]> = [
      ['MQ_INVERSION', inversion],
      ['MQ_LOCAL_DEFORMATION', art < a.minArtSamples ? [] : local],
      ['MQ_SQUASH', squash],
      ['MQ_STRETCH', stretch],
    ];
    for (const [code, readings] of table) {
      const at = new Map(readings.map((r) => [r.frame, r.value]));
      frames.forEach((f, fi) => {
        const v = at.get(fi);
        perFrame.push({ code: label(code), frame: f.ref.id, value: v === undefined ? null : r6(v) });
      });
    }
  });
  // Rows by attachment in skeleton order (built so), then code, then region.
  const grouped: Built[] = [];
  for (let k = 0; k < order.length; k++) {
    const ref = refs[order[k]];
    grouped.push(...built.filter((x) => x.row.object.attachment === ref).sort((p, q) => ROW_ORDER(p.row, q.row)));
  }
  return { section: { ...sectionOf(grouped), schedule: scheduleUsed }, perFrame, overBound: located };
}
