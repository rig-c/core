import { reportCase } from '../../support/report.ts';
import { CheckError, checkLines, OVERDRAW_RATIO, type AnimationCheck, type ChainCheck, type CheckReport, type FramingHow, type FramingSource } from '../../../src/check.ts';

/** How many sets of a report printed the overdraw warning. */
function overdrawWarnings(report: CheckReport): number {
  return checkLines(report).filter((line) => line.includes('⚠️ overdraw:')).length;
}

/** Every set that was actually compared — each carries its own framing since #100. */
function comparedSets(report: CheckReport): AnimationCheck[] {
  return report.animations.filter((a) => a.compared > 0);
}

/**
 * Did EVERY compared set reach this framing?
 *
 * The report's top-level framing fields are `null` under the default per-shot
 * scope with more than one set, and rightly: there is no single answer then. So a
 * control that used to read one field now asks the stronger question, which is
 * also the one it always meant — *did every set land here?*
 */
function framedBy(report: CheckReport, how: FramingHow, source: FramingSource): boolean {
  const sets = comparedSets(report);
  return sets.length > 0 && sets.every((a) => a.framing === how && a.framingFit?.source === source);
}

/** One compared set's MAE by directory name. */
function maeOf(report: CheckReport, dir: string): number | null {
  return report.animations.find((a) => a.dir === dir)?.meanMae ?? null;
}

/** Every compared set's row for one chain, by the name `src/chains.ts` gives it. */
function chainRows(report: CheckReport, chain: string): ChainCheck[] {
  return comparedSets(report)
    .map((anim) => anim.chains.find((row) => row.chain === chain))
    .filter((row): row is ChainCheck => row !== undefined);
}

/** The widest reading one chain gives anywhere in a report, on either measure. */
function chainWorst(report: CheckReport, chain: string): { mae: number; drift: number } {
  let mae = 0;
  let drift = 0;
  for (const row of chainRows(report, chain)) {
    mae = Math.max(mae, row.mae);
    drift = Math.max(drift, row.worstDrift);
  }
  return { mae, drift };
}

export { chainWorst, comparedSets, framedBy, maeOf, overdrawWarnings };

/** Exercise the formatter directly. A producer refusal cannot satisfy these controls. */
export function runReportControls(faithful: CheckReport): number {
  const set = comparedSets(faithful).find((a) => a.frames[0]?.slots.length && a.chains.length);
  if (!set || !faithful.chains.length) {
    return reportCase('CH1977B00_FIXTURE', false, 'expected a compared frame with tracks and a chain', 'report inputs');
  }
  const base: CheckReport = structuredClone({ ...faithful, animations: [set], notes: [] });
  const anim = base.animations[0];
  const first = anim.frames[0];
  const track = first.slots[0];
  // Make the first slot the template winner so the bound is exercised even
  // when the original frame had only component matches.
  track.method = 'template';
  track.wholePixel = { dx: 1, dy: 0 };
  track.confidence = 0.75;
  track.drift = first.worstDrift = anim.worstDrift = 1;
  first.worstSlot = anim.worstDriftSlot = track.slot;
  anim.worstDriftFrame = first.index;
  anim.drawnRatio = OVERDRAW_RATIO;

  let bad = 0;
  function refusal(id: string, plant: (r: CheckReport, a: AnimationCheck) => void, detail: string): void {
    const copy = structuredClone(base);
    plant(copy, copy.animations[0]);
    const expected = 'check report ' + detail;
    let actual = 'returned lines';
    let held = false;
    try {
      checkLines(copy);
    } catch (err) {
      actual = err instanceof CheckError ? err.message : String(err);
      held = err instanceof CheckError && actual === expected;
    }
    bad += reportCase(id, held, held ? actual : `found ${actual}, expected CheckError ${expected}`,
      'a malformed measurement must be named before a report can present it as a reading');
  }

  refusal('CH1977B01_NAN_RATIO', (_, a) => { a.drawnRatio = NaN; },
    'animations[0].drawnRatio: found NaN, expected a finite number');
  refusal('CH1977B02_MISSING_RATIO', (_, a) => { Reflect.deleteProperty(a, 'drawnRatio'); },
    'animations[0].drawnRatio: found undefined, expected a finite number');
  refusal('CH1977B03_INFINITE_MAE', (_, a) => { a.meanMae = Infinity; },
    'animations[0].meanMae: found Infinity, expected a finite number');
  refusal('CH1977B04_FLOAT32_CONFIDENCE', (_, a) => { a.frames[0].slots[0].confidence = Math.fround(1e40); },
    'animations[0].frames[0].slots[0].confidence: found Infinity, expected a finite number');
  refusal('CH1977B05_DRIFT_BOUND', (_, a) => { a.frames[0].slots[0].wholePixel = { dx: 1e200, dy: 0 }; },
    `set ${JSON.stringify(anim.dir)} frame ${first.index} slot ${JSON.stringify(track.slot)} drift bound: found Infinity, expected a finite number`);
  refusal('CH1977B06_VIEWPORT_END', (r, a) => {
    r.referenceViewport = { ...a.viewport, x: Number.MAX_VALUE, width: Number.MAX_VALUE };
  }, 'referenceViewport.x + width: found Infinity, expected a finite number');
  refusal('CH1977B07_REFINEMENT', (_, a) => {
    const box = { left: 0, top: 0, right: 1, bottom: 1 };
    a.framingFit = {
      fit: { candidate: box, reference: box, frames: 1, scale: 1, dx: 0, dy: 0, rms: 0,
        residualWidth: 0, residualHeight: 0, aspectError: 0 },
      passes: 1, source: 'declared', settled: true, applied: true, cycled: false, agrees: true, units: null,
      refinement: { dx: 0, dy: 0, applied: false, before: NaN, after: 1, radius: 2, frames: 1, declined: 'identity' },
    };
  }, 'animations[0].framingFit.refinement.before: found NaN, expected a finite number');
  refusal('CH1977B08_FALSE_EXACT', (_, a) => { a.worstMaeFrame = -2; },
    'animations[0].worstMaeFrame: found -2, expected -1 or a nonnegative safe integer');
  refusal('CH1977B09_COMPARED', (_, a) => { a.compared = 0; },
    `animations[0].compared: found 0, expected ${anim.frames.length} frame(s)`);
  refusal('CH1977B10_MISSING_TRACK', (_, a) => { a.frames[0].slots = []; },
    `animations[0].frames[0].worstSlot: found ${JSON.stringify(track.slot)}, expected a slot in this frame`);
  refusal('CH1977B11_TRACK_METHOD', (_, a) => { Object.assign(a.frames[0].slots[0], { method: 'unknown' }); },
    'animations[0].frames[0].slots[0].method: found "unknown", expected component, template or none');
  refusal('CH1977B12_CHANGE_VERDICT', (_, a) => {
    Object.assign(a.frames[0], { change: { candidate: 1, reference: 1, verdict: 'unknown' } });
  }, 'animations[0].frames[0].change.verdict: found "unknown", expected agrees, moves or holds');
  refusal('CH1977B13_SPARSE_NOTES', (r) => { r.notes.length = 1; },
    'notes[0]: found undefined, expected an own array entry');
  refusal('CH1977B14_SPARSE_ANIMATIONS', (r) => { delete r.animations[0]; },
    'animations[0]: found undefined, expected an own array entry');
  refusal('CH1977B15_SPARSE_FRAMES', (_, a) => { delete a.frames[0]; },
    'animations[0].frames[0]: found undefined, expected an own array entry');
  refusal('CH1977B16_SPARSE_TRACKS', (_, a) => { a.frames[0].slots.length++; },
    `animations[0].frames[0].slots[${first.slots.length}]: found undefined, expected an own array entry`);
  refusal('CH1977B17_MALFORMED_CHAINS', (_, a) => { Object.assign(a, { chains: {} }); },
    'animations[0].chains: found object, expected an array');
  refusal('CH1977B18_DUPLICATE_SLOT', (_, a) => { a.frames[0].slots.push(a.frames[0].slots[0]); },
    `animations[0].frames[0].slots[${first.slots.length}].slot: found ${JSON.stringify(track.slot)}, expected a unique name in this list`);
  refusal('CH1977B19_DUPLICATE_CHAIN', (_, a) => { a.chains.push(a.chains[0]); },
    `animations[0].chains[${anim.chains.length}].chain: found ${JSON.stringify(anim.chains[0].chain)}, expected a unique name in this list`);
  refusal('CH1977B20_DUPLICATE_ROSTER', (r) => { r.chains.push(r.chains[0]); },
    `chains[${base.chains.length}].name: found ${JSON.stringify(base.chains[0].name)}, expected a unique name in this list`);

  refusal('C53_REPORT_REFUSES_AN_UNKNOWN_FRAMING_SCOPE', (r) => {
    Object.assign(r, { framingScope: 'constructor' });
  }, 'framingScope: found "constructor", expected per-shot or shared');
  refusal('C54_REPORT_REFUSES_UNKNOWN_TOP_LEVEL_FRAMING', (r, a) => {
    Object.assign(r, { viewport: a.viewport, framing: '__proto__' });
  }, 'framing: found "__proto__", expected candidate-pixels, frames-viewport or viewport-flag');
  refusal('C55_REPORT_REFUSES_UNKNOWN_PER_SHOT_FRAMING', (r, a) => {
    Object.assign(r, { framingScope: 'per-shot', framing: null, viewport: null });
    Object.assign(a, { framing: 'constructor' });
  }, 'animations[0].framing: found "constructor", expected candidate-pixels, frames-viewport or viewport-flag');
  const unpaired = anim.frames.reduce((max, frame) => Math.max(max, frame.index), -1) + 1;
  refusal('C56_REPORT_REFUSES_A_WORST_FRAME_THAT_WAS_NEVER_COMPARED', (_, a) => {
    a.worstMae = 4;
    a.worstMaeFrame = unpaired;
  }, `animations[0].worstMaeFrame: found ${unpaired}, expected a compared frame index`);
  refusal('C57_REPORT_REFUSES_INHERITED_FRAME_MEASUREMENTS', (_, a) => {
    const frame = a.frames[0];
    Object.setPrototypeOf(frame, { mae: frame.mae });
    Reflect.deleteProperty(frame, 'mae');
  }, 'animations[0].frames[0].mae: found undefined, expected a finite number');
  refusal('C58_REPORT_REFUSES_DUPLICATE_FRAME_INDICES', (_, a) => {
    a.frames.push({ ...a.frames[0] });
    a.compared = a.frames.length;
  }, `animations[0].frames[${anim.frames.length}].index: found ${first.index}, expected a unique frame index in this set`);
  refusal('C59_REPORT_REFUSES_AN_EXACT_SENTINEL_ON_NONZERO_WORST_MAE', (_, a) => {
    a.worstMae = 4;
    a.worstMaeFrame = -1;
  }, 'animations[0].worstMaeFrame: found -1, expected a compared frame index for nonzero worstMae');
  refusal('C60_REPORT_REFUSES_MISSING_CANDIDATE_ANIMATION', (_, a) => {
    Reflect.deleteProperty(a, 'candidateAnimation');
  }, 'animations[0].candidateAnimation: found undefined, expected a string or null');
  refusal('C61_REPORT_REFUSES_NON_STRING_ANIMATION', (_, a) => {
    Object.assign(a, { animation: Infinity });
  }, 'animations[0].animation: found Infinity, expected a string or null');
  refusal('C62_REPORT_REFUSES_INHERITED_ANIMATION', (_, a) => {
    Object.setPrototypeOf(a, { animation: 'constructor' });
    Reflect.deleteProperty(a, 'animation');
  }, 'animations[0].animation: found undefined, expected a string or null');

  const still = structuredClone(base);
  const shot = still.animations[0];
  const index = Math.max(shot.candidateFrames, unpaired);
  shot.frames = [{ ...shot.frames[0], index, mae: 4, change: null }];
  shot.compared = shot.referenceFrames = 1;
  shot.candidateFrames = index + 1;
  shot.worstMae = 4;
  shot.worstMaeFrame = shot.worstDriftFrame = index;
  shot.changePairs = shot.changeDisagreements = 0;
  shot.worstChangeFrame = -1;
  const worst = `worst 4.00 at f${String(index).padStart(4, '0')}`;
  const kept = checkLines(still).some((line) => line.includes(worst));
  bad += reportCase('C52_A_MEASURED_WORST_FRAME_IS_PRINTED', kept, `expected ${JSON.stringify(worst)}, found: ${kept}`,
    'a reference may keep one late still, so a valid compared frame index can exceed the number of rows');

  // These names are data. A chain recurring across sets must still roll up once.
  const oldName = anim.chains[0].chain;
  base.chains = base.chains.map(c => c.name === oldName ? { ...c, name: '__proto__' } : c);
  anim.chains[0].chain = '__proto__';
  first.worstSlot = anim.worstDriftSlot = track.slot = 'constructor';
  base.animations.push({ ...anim, dir: 'other' });
  base.referenceViewport = { ...anim.viewport, scale: 1e40 };
  const lines = checkLines(base, { allFrames: true });
  const rows = lines.filter(line => line.startsWith('    __proto__ '));
  const templates = lines.filter(line => line.includes('constructor') && line.includes('tmpl 0.75'));
  const warnings = lines.filter(line => line.includes('⚠️ overdraw:'));
  const wideScale = lines.some(line => line.includes('1e+40 px/unit'));
  bad += reportCase('CH1977B21_FINITE_DOUBLE', wideScale, `finite world scale printed: ${wideScale}`,
    'only a value that has already overflowed is nonfinite');
  bad += reportCase('CH1977B22_NAMES_AND_THRESHOLD', rows.length === 2 && templates.length === 2 && warnings.length === 0,
    `${rows.length} roster and rollup rows, ${templates.length} template rows, ${warnings.length} warnings at ${OVERDRAW_RATIO}x`,
    'prototype names are ordinary labels and the overdraw threshold is strict');
  return bad;
}
