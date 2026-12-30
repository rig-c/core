import { r6 } from '../mesh.ts';
import type { AttachmentRef, EvidenceSection, FrameRef, MeasureRow, MotionReading, MotionRowDetail, MotionSchedule, WorstSample } from '../meshquality.ts';
import { nameOf } from './input.ts';
import type { Planned } from './walk.ts';

export interface Built {
  row: MeasureRow;
  required: boolean;
}

/** One frame's reading of one row: the frame (by plan index), its value and where it was taken. */
export interface Reading {
  frame: number;
  value: number;
  at: WorstSample['at'];
}

export function judged(value: number, bound: { op: '<=' | '>='; value: number }): 'pass' | 'fail' {
  return (bound.op === '<=' ? value <= bound.value : value >= bound.value) ? 'pass' : 'fail';
}

function extreme(readings: readonly Reading[], dir: 'max' | 'min'): Reading | null {
  let best: Reading | null = null;
  for (const r of readings) if (best === null || (dir === 'max' ? r.value > best.value : r.value < best.value)) best = r;
  return best;
}

export interface RowPlan {
  code: string;
  attachment: AttachmentRef;
  region: string | null;
  unit: MeasureRow['unit'];
  dir: 'max' | 'min';
  bound: MeasureRow['bound'];
  /** Whether a value of 0 (max rows) has nothing worse to point at — distance and count rows. */
  zeroIsIdeal: boolean;
}

/**
 * A motion row from its per-frame readings: the worst over every frame (§4,
 * *Transition in time*: the worst over the phases), then the same taken per
 * phase and per role, each against the row's bound.
 */
export function motionRow(plan: RowPlan, readings: readonly Reading[], frames: readonly Planned[], schedule: MotionSchedule, notDrawn: readonly string[], extra: Partial<MotionRowDetail>): Built {
  const object = { attachment: plan.attachment, region: plan.region };
  const reading = (group: readonly Reading[]): MotionReading => {
    const w = extreme(group, plan.dir);
    if (w === null) return { value: null, state: 'not-measurable', frame: null };
    const value = r6(w.value);
    return { value, state: plan.bound === null ? 'undeclared' : judged(value, plan.bound), frame: frames[w.frame].ref.id };
  };
  const phases: Array<'grid' | 'irr' | null> = [...schedule.phases];
  if (frames.some((f) => f.ref.phase === null)) phases.push(null);
  const byPhase = phases.map((phase) => ({ phase, ...reading(readings.filter((r) => frames[r.frame].ref.phase === phase)) }));
  const real = byPhase.filter((p) => p.phase !== null && p.value !== null);
  const passing = real.find((p) => p.state === 'pass');
  const failing = real.find((p) => p.state === 'fail');
  const phasesDisagree =
    passing !== undefined && failing !== undefined && passing.frame !== null && failing.frame !== null
      ? {
          pass: passing.frame,
          fail: failing.frame,
          sentence: `${plan.code} passes under phase ${passing.phase} (worst at ${passing.frame}) and fails under phase ${failing.phase} (worst at ${failing.frame}); the row is the worst over both`,
        }
      : null;
  const byRoleOf = (role: FrameRef['role']): MotionReading | null => {
    const group = readings.filter((r) => frames[r.frame].ref.role === role);
    return frames.some((f) => f.ref.role === role) ? reading(group) : null;
  };
  const detail: MotionRowDetail = {
    frames: { measured: readings.length, notDrawn: [...notDrawn] },
    byPhase,
    phasesDisagree,
    byRole: { baseline: byRoleOf('baseline'), selection: byRoleOf('selection'), heldOut: byRoleOf('held-out') },
    ...extra,
  };
  const w = extreme(readings, plan.dir);
  if (w === null) {
    const reason = extra.degenerateAtSetup !== undefined && notDrawn.length < frames.length
      ? `${nameOf(plan.attachment)}: no setup triangle has area outside the A39 band at a drawn frame; required a setup sign to measure ${plan.code}`
      : `${nameOf(plan.attachment)}: no scheduled frame draws the attachment, so there is nothing to measure`;
    return {
      row: { code: plan.code, object, state: 'not-measurable', value: null, bound: null, unit: plan.unit, worst: null, reason, motion: detail },
      required: plan.bound !== null,
    };
  }
  const value = r6(w.value);
  const worst: WorstSample = plan.zeroIsIdeal && value === 0 ? { at: {} } : { at: w.at, frame: frames[w.frame].ref };
  return {
    row: { code: plan.code, object, state: plan.bound === null ? 'undeclared' : judged(value, plan.bound), value, bound: plan.bound, unit: plan.unit, worst, reason: null, motion: detail },
    required: plan.bound !== null,
  };
}

export function unmeasured(plan: RowPlan, reason: string, extra: Partial<MeasureRow> = {}): Built {
  return {
    row: { code: plan.code, object: { attachment: plan.attachment, region: plan.region }, state: 'not-measurable', value: null, bound: null, unit: plan.unit, worst: null, reason, ...extra },
    required: plan.bound !== null,
  };
}

/** §2's section rule: `measured` is pass + fail; `fail` when a required row failed, `pass` only when every required row passed and one row did. */
export function sectionOf(built: readonly Built[]): EvidenceSection {
  const summary = { pass: 0, fail: 0, undeclared: 0, refused: 0, notMeasurable: 0, measured: 0 };
  for (const { row } of built) {
    if (row.state === 'pass') summary.pass++;
    else if (row.state === 'fail') summary.fail++;
    else if (row.state === 'undeclared') summary.undeclared++;
    else if (row.state === 'refused') summary.refused++;
    else summary.notMeasurable++;
  }
  summary.measured = summary.pass + summary.fail;
  const required = built.filter((b) => b.required);
  let verdict: EvidenceSection['verdict'];
  if (required.some((b) => b.row.state === 'fail')) verdict = 'fail';
  else if (required.every((b) => b.row.state === 'pass') && summary.pass > 0) verdict = 'pass';
  else verdict = 'not-measured';
  return { rows: built.map((b) => b.row), summary, verdict };
}

/** Two sections joined — one per attachment, in skeleton order — under §2's section rule over their verdicts. */
export function joinSections(sections: readonly EvidenceSection[]): EvidenceSection {
  const summary = { pass: 0, fail: 0, undeclared: 0, refused: 0, notMeasurable: 0, measured: 0 };
  for (const s of sections) for (const k of Object.keys(summary) as Array<keyof typeof summary>) summary[k] += s.summary[k];
  const verdict: EvidenceSection['verdict'] = sections.some((s) => s.verdict === 'fail') ? 'fail' : sections.every((s) => s.verdict === 'pass') ? 'pass' : 'not-measured';
  return { rows: sections.flatMap((s) => s.rows), summary, verdict };
}

export const ROW_ORDER = (a: MeasureRow, b: MeasureRow): number => {
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  const ra = a.object.region;
  const rb = b.object.region;
  if (ra === rb) return 0;
  if (ra === null) return -1;
  if (rb === null) return 1;
  return ra < rb ? -1 : 1;
};
