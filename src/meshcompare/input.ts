import { MeshReductionError } from '../mesh.ts';
import { validateMotionAmplitude, type AttachmentRef } from '../meshquality.ts';
import type { ComparePlant, MotionComparisonInput } from './contract.ts';

export function refuse(code: string, message: string): never {
  throw new MeshReductionError(code, message);
}

export function nameOf(ref: AttachmentRef): string {
  return `${ref.skin ?? '(no skin)'}/${ref.slot}/${ref.attachment}`;
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function missing(field: string, found: unknown, required: string): never {
  const value = typeof found === 'number' && !Number.isFinite(found) ? String(found) : JSON.stringify(found);
  refuse('COMPARE_INPUT_MISSING', `${field} is ${value}; required ${required} — no field has a default`);
}

/** Array iteration skips holes. A skipped frame or region silently changes the evidence requested. */
function dense(field: string, values: readonly unknown[]): void {
  for (let i = 0; i < values.length; i++) {
    if (!Object.hasOwn(values, i)) missing(`${field}[${i}]`, undefined, 'an entry at every index');
  }
}

function validateFit(field: string, f: unknown): void {
  // `null` on maxOvershoot or maxUndercut is a bound declared absent (issue #1254): measured, reported `undeclared`,
  // never refusing a reference or failing a candidate. A field left out is still refused.
  const distance = (v: unknown): boolean => v === null || (isFiniteNumber(v) && v >= 0);
  if (!isObject(f) || !isFiniteNumber(f.minCoverage) || f.minCoverage < 0 || f.minCoverage > 1 || !distance(f.maxOvershoot) || !distance(f.maxUndercut)) {
    missing(field, f, '{ minCoverage in 0..1, maxOvershoot >= 0 or null, maxUndercut >= 0 or null }');
  }
}

/**
 * Everything the comparison refuses before a document is read, by code. The
 * mask and frame dimensions are checked by the setup measurement. It only
 * receives finalThreshold, so the declared art threshold must be checked here.
 */
export function validateInput(input: MotionComparisonInput, plant: ComparePlant | null): void {
  if (!isObject(input)) missing('the input', input, 'a MotionComparisonInput object');
  const builds = [input.reference, ...(Array.isArray(input.candidates) ? input.candidates : [])];
  if (!Array.isArray(input.candidates) || input.candidates.length === 0) missing('candidates', input.candidates, 'a non-empty list of builds');
  const ids = new Map<string, number>();
  builds.forEach((b, i) => {
    const who = i === 0 ? 'reference' : `candidates[${i - 1}]`;
    if (!isObject(b) || typeof b.id !== 'string' || b.id === '' || typeof b.model !== 'string') missing(who, b, '{ id: a non-empty string, model: the model document text }');
    const before = ids.get(b.id);
    if (before !== undefined) {
      refuse('COMPARE_INPUT_MISSING', `${who} has the id "${b.id}" that ${before === 0 ? 'reference' : `candidates[${before - 1}]`} has; required every build's id unique within one call (correction 1)`);
    }
    ids.set(b.id, i);
  });
  if (!Array.isArray(input.attachments) || input.attachments.length === 0) missing('attachments', input.attachments, 'a non-empty list of the attachments compared');
  dense('attachments', input.attachments);
  const seen = new Set<string>();
  input.attachments.forEach((a, i) => {
    const at = `attachments[${i}]`;
    if (!isObject(a)) missing(at, a, 'a CompareAttachment object');
    const ref = a.attachment;
    if (!isObject(ref) || typeof ref.slot !== 'string' || ref.slot === '' || typeof ref.attachment !== 'string' || ref.attachment === '' || !(ref.skin === null || typeof ref.skin === 'string')) {
      missing(`${at}.attachment`, ref, '{ skin: string | null, slot: string, attachment: string }');
    }
    const key = nameOf(ref);
    if (seen.has(key)) refuse('COMPARE_INPUT_MISSING', `${at}: attachment ${key} is listed twice; required each attachment once`);
    seen.add(key);
    if (a.finalThreshold !== 1) missing(`${at}.finalThreshold`, a.finalThreshold, '1 — P4: the final acceptance is measured at alpha >= 1');
    if (!isObject(a.art)) missing(`${at}.art`, a.art, '{ mask, threshold, frame }');
    if (!Number.isInteger(a.art.threshold) || a.art.threshold < 1 || a.art.threshold > 255) {
      missing(`${at}.art.threshold`, a.art.threshold, 'a whole number in 1..255');
    }
    if (!isObject(a.art.frame)) missing(`${at}.art.frame`, a.art.frame, 'a source frame for the mask');
    if (!Number.isInteger(a.minArtSamples) || a.minArtSamples < 1) missing(`${at}.minArtSamples`, a.minArtSamples, 'a whole number >= 1 (P9)');
    if (!Array.isArray(a.regions)) missing(`${at}.regions`, a.regions, 'a list of regions (empty when none)');
    dense(`${at}.regions`, a.regions);
    const names = new Set<string>();
    a.regions.forEach((r, k) => {
      const rat = `${at}.regions[${k}]`;
      if (!isObject(r) || typeof r.name !== 'string' || r.name === '') missing(rat, r, '{ name: a non-empty string, polygon, minArtSamples }');
      if (names.has(r.name)) refuse('COMPARE_INPUT_MISSING', `${rat}: region "${r.name}" is named twice; required each region once`);
      names.add(r.name);
      if (Array.isArray(r.polygon)) dense(`${rat}.polygon`, r.polygon);
      if (!Array.isArray(r.polygon) || r.polygon.length < 3 || !r.polygon.every((p) => Array.isArray(p) && p.length === 2 && isFiniteNumber(p[0]) && isFiniteNumber(p[1]))) {
        missing(`${rat}.polygon`, r.polygon, 'at least three finite [x, y] points, part-local drawing px');
      }
      if (!Number.isInteger(r.minArtSamples) || r.minArtSamples < 1) missing(`${rat}.minArtSamples`, r.minArtSamples, 'a whole number >= 1 (P9)');
    });
  });
  const skins = new Set(input.attachments.map((a) => a.attachment.skin));
  if (skins.size > 1) {
    refuse('COMPARE_INPUT_MISSING', `attachments name ${skins.size} skins (${[...skins].map((s) => s ?? '(no skin)').join(', ')}); required one skin per call — each skin is posed as its own view, so compare each in its own call`);
  }
  validateFit('referenceArtFit', input.referenceArtFit);
  validateFit('candidateArtFit', input.candidateArtFit);
  const b = input.bounds;
  if (!isObject(b) || !isFiniteNumber(b.maxLocalDeformation) || b.maxLocalDeformation < 0) missing('bounds', b, '{ maxLocalDeformation: a finite world distance >= 0, maxStretch?, minStretch? }');
  if (b.maxStretch !== undefined && (!isFiniteNumber(b.maxStretch) || b.maxStretch < 0)) missing('bounds.maxStretch', b.maxStretch, 'a finite ratio >= 0, or the field left out');
  if (b.minStretch !== undefined && (!isFiniteNumber(b.minStretch) || b.minStretch < 0)) missing('bounds.minStretch', b.minStretch, 'a finite ratio >= 0, or the field left out');
  if (typeof input.motionRequired !== 'boolean') missing('motionRequired', input.motionRequired, 'true or false (P6)');
  if (typeof input.perFrame !== 'boolean') missing('perFrame', input.perFrame, 'true or false (P7)');
  if (plant !== 'amplitude-unvalidated') {
    // Issue #1291: the measurement's own validator, so a comparison and a measurement refuse one value in the same
    // words — under the comparison's code, and here, before any build is read.
    try {
      validateMotionAmplitude('the comparison', input.motionAmplitude);
    } catch (err) {
      if (err instanceof MeshReductionError) refuse('COMPARE_INPUT_MISSING', err.message.slice(err.code.length + 2));
      throw err;
    }
  }
  if (plant !== 'over-bound-unvalidated' && input.overBound !== undefined) {
    // Issue #1315: a request in full, or the field left out. No count is assumed and no table is chosen for the caller.
    const o: unknown = input.overBound;
    const shape = "an OverBoundRequest { maxSamples, triangles }, or the field left out — null asks for nothing, which is what leaving it out says";
    if (!isObject(o)) missing('overBound', o, shape);
    if (!Number.isInteger(o.maxSamples) || (o.maxSamples as number) < 1) missing('overBound.maxSamples', o.maxSamples, 'a whole number >= 1 — the most over-bound samples listed per row; there is no default');
    if (o.triangles !== 'over-bound' && o.triangles !== 'all') missing('overBound.triangles', o.triangles, "'over-bound' or 'all' — which triangles the per-triangle table lists; there is no default");
  }
  const s = input.schedule;
  if (s === null) return;
  if (!isObject(s)) missing('schedule', s, 'a MotionSchedule, or null for no motion');
  const physics = s.physics;
  if (!isObject(physics) || (physics.mode !== 'none' && physics.mode !== 'step')) missing('schedule.physics', physics, "{ mode: 'none' } or { mode: 'step', dt, warmupSteps: 0 }");
  if (physics.mode === 'step') {
    if (!isFiniteNumber(physics.dt) || physics.dt <= 0) missing('schedule.physics.dt', physics.dt, 'a finite step > 0, in seconds (P10)');
    const warmup: unknown = physics.warmupSteps;
    if (warmup !== 0) {
      refuse(
        'COMPARE_WARMUP_UNSUPPORTED',
        `schedule.physics.warmupSteps is ${JSON.stringify(warmup)}; required 0 — P10: no warm-up exists in the tree, so physics resets at time 0 and steps from there, and a nonzero warm-up is refused rather than run as zero`,
      );
    }
  }
  if (Array.isArray(s.phases)) dense('schedule.phases', s.phases);
  if (!Array.isArray(s.phases) || s.phases.length === 0 || !s.phases.every((p) => p === 'grid' || p === 'irr') || new Set(s.phases).size !== s.phases.length) {
    missing('schedule.phases', s.phases, "a non-empty list of distinct phases, each 'grid' or 'irr'");
  }
  if (!Array.isArray(s.frames)) missing('schedule.frames', s.frames, "a list of 'setup', { animation, times } and { animation, fps }");
  dense('schedule.frames', s.frames);
  s.frames.forEach((f, i) => {
    const at = `schedule.frames[${i}]`;
    if (f === 'setup') return;
    if (!isObject(f) || typeof f.animation !== 'string' || f.animation === '') missing(at, f, "'setup', { animation, times: [...] } or { animation, fps }");
    if ('times' in f) {
      if (Array.isArray(f.times)) dense(`${at}.times`, f.times);
      if (!Array.isArray(f.times) || f.times.length === 0 || !f.times.every((t) => isFiniteNumber(t) && t >= 0)) missing(`${at}.times`, f.times, 'a non-empty list of finite times >= 0, in seconds');
    } else if (!isFiniteNumber(f.fps) || f.fps <= 0) missing(`${at}.fps`, (f as { fps?: unknown }).fps, 'a finite rate > 0');
  });
  if (Array.isArray(s.selection)) dense('schedule.selection', s.selection);
  if (!Array.isArray(s.selection) || !s.selection.every((id) => typeof id === 'string')) missing('schedule.selection', s.selection, 'a list of frame ids (P11; empty when no frame chose a candidate)');
}
