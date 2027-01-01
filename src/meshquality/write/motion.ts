import type {
  FrameRef,
  MotionAmplitude,
  MotionReading,
  MotionRowDetail,
  MotionSchedule,
  OverBoundReport,
  ScheduleUsed,
} from '../contract.ts';
import { attachmentJson, pair, type Json } from './fields.ts';

export function scheduleJson(s: MotionSchedule | null): Json {
  if (s === null) return null;
  return {
    frames: s.frames.map((f): Json => (f === 'setup' ? 'setup' : 'times' in f ? { animation: f.animation, times: [...f.times] } : { animation: f.animation, fps: f.fps })),
    phases: [...s.phases],
    physics: s.physics.mode === 'none' ? { mode: 'none' } : { mode: 'step', dt: s.physics.dt, warmupSteps: s.physics.warmupSteps },
    selection: [...s.selection],
  };
}

export function frameRefJson(f: FrameRef): Json {
  return { id: f.id, animation: f.animation, phase: f.phase, time: f.time, index: f.index, role: f.role };
}

export function amplitudeJson(a: MotionAmplitude | null): Json {
  if (a === null) return null;
  return {
    tracks: a.tracks.map((t) => ({ track: t.track, pairs: t.pairs.map((p) => ({ bones: [p.bones[0], p.bones[1]], theta: p.theta })), epsilon: t.epsilon })),
    ...(a.gradation === undefined ? {} : { gradation: a.gradation }),
  };
}

export function overBoundJson(o: OverBoundReport | null): Json {
  if (o === null) return null;
  const boundJson = (b: { op: '<=' | '>='; value: number }): Json => ({ op: b.op, value: b.value });
  return {
    selectionFrames: o.selectionFrames,
    rows: o.rows.map((r) => ({
      code: r.code,
      attachment: attachmentJson(r.attachment),
      region: r.region,
      bound: boundJson(r.bound),
      total: r.total,
      samples: r.samples.map((x) => {
        const at: { [key: string]: Json } = {};
        if (x.at.pixel !== undefined) at.pixel = pair(x.at.pixel);
        if (x.at.vertex !== undefined) at.vertex = x.at.vertex;
        at.uv = pair(x.at.uv);
        return { at, frame: frameRefJson(x.frame), value: x.value, triangle: x.triangle, corners: [x.corners[0], x.corners[1], x.corners[2]] };
      }),
    })),
    triangles: o.triangles.map((t) => ({ code: t.code, attachment: attachmentJson(t.attachment), bound: boundJson(t.bound), values: t.values.map((v) => ({ triangle: v.triangle, value: v.value })) })),
  };
}

function readingJson(r: MotionReading | null): Json {
  return r === null ? null : { value: r.value, state: r.state, frame: r.frame };
}

export function motionDetailJson(m: MotionRowDetail): Json {
  const out: { [key: string]: Json } = {
    frames: { measured: m.frames.measured, notDrawn: [...m.frames.notDrawn] },
    byPhase: m.byPhase.map((p) => ({ phase: p.phase, value: p.value, state: p.state, frame: p.frame })),
    phasesDisagree: m.phasesDisagree === null ? null : { pass: m.phasesDisagree.pass, fail: m.phasesDisagree.fail, sentence: m.phasesDisagree.sentence },
    byRole: { baseline: readingJson(m.byRole.baseline), selection: readingJson(m.byRole.selection), heldOut: readingJson(m.byRole.heldOut) },
  };
  if (m.setupMap !== undefined) out.setupMap = { bone: m.setupMap.bone, linear: [...m.setupMap.linear], singularScales: pair(m.setupMap.singularScales) };
  if (m.uncarried !== undefined) out.uncarried = { reference: m.uncarried.reference.map(pair), candidate: m.uncarried.candidate.map(pair) };
  if (m.folds !== undefined) out.folds = m.folds.map((f) => ({ triangle: f.triangle, frame: f.frame }));
  if (m.degenerateAtSetup !== undefined) out.degenerateAtSetup = m.degenerateAtSetup;
  return out;
}

export function scheduleUsedJson(s: ScheduleUsed): Json {
  const given = scheduleJson(s) as { [key: string]: Json };
  return {
    ...given,
    walked: s.walked.map(frameRefJson),
    roles: [...s.roles],
    heldOutClaim: s.heldOutClaim,
    reset: s.reset,
    walks: s.walks.map((w) => ({ animation: w.animation, phase: w.phase, steps: w.steps })),
  };
}
