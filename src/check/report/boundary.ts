import type { AnimationCheck, CheckReport, Framing, FramingReport, FrameCheck } from '../types.ts';
import { finite, refuse } from './format.ts';

function record(path: string, value: unknown): void {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) refuse(path, value, 'an object');
}

function text(path: string, value: string): void {
  if (typeof value !== 'string') refuse(path, value, 'a string');
}

function figures<T extends object>(path: string, row: T, ...fields: (keyof T & string)[]): void {
  record(path, row);
  for (const field of fields) {
    const value = Object.hasOwn(row, field) ? row[field] : undefined;
    if (!Number.isFinite(value)) refuse(`${path}.${field}`, value, 'a finite number');
  }
}

// map, reduce and join can silently skip a hole. An inherited array entry is
// not a measurement either. Check the original indices before ranking frames.
function each<T>(path: string, rows: T[], visit: (path: string, row: T) => void): void {
  if (!Array.isArray(rows)) refuse(path, rows, 'an array');
  for (let i = 0; i < rows.length; i++) {
    const at = `${path}[${i}]`;
    if (!Object.hasOwn(rows, i)) refuse(at, undefined, 'an own array entry');
    visit(at, rows[i]);
  }
}

function unique(path: string, name: string, seen: Set<string>): void {
  text(path, name);
  if (seen.has(name)) refuse(path, name, 'a unique name in this list');
  seen.add(name);
}

// Only -1 means exact. A different negative index must not certify identity.
function worstIndex(path: string, index: number): void {
  if (!Number.isSafeInteger(index) || index < -1) refuse(path, index, '-1 or a nonnegative safe integer');
}

function framingHow(path: string, how: CheckReport['framing']): void {
  if (how !== 'candidate-pixels' && how !== 'frames-viewport' && how !== 'viewport-flag') {
    refuse(path, how, 'candidate-pixels, frames-viewport or viewport-flag');
  }
}

function viewport(path: string, v: Framing): void {
  figures(path, v, 'x', 'y', 'width', 'height', 'pixelWidth', 'pixelHeight', 'scale');
  finite(`${path}.x + width`, v.x + v.width);
  finite(`${path}.y + height`, v.y + v.height);
}

function framing(path: string, report: FramingReport | null): void {
  if (report === null) return;
  figures(path, report, 'passes');
  const { fit, units, refinement } = report;
  figures(`${path}.fit`, fit, 'frames', 'scale', 'dx', 'dy', 'rms', 'residualWidth', 'residualHeight', 'aspectError');
  finite(`${path}.fit edge count`, fit.frames * 4);
  for (const side of ['candidate', 'reference'] as const) {
    figures(`${path}.fit.${side}`, fit[side], 'left', 'right', 'top', 'bottom');
  }
  if (units !== null) {
    figures(`${path}.units`, units, 'ratio');
    figures(`${path}.units.candidate`, units.candidate, 'width', 'height');
    figures(`${path}.units.reference`, units.reference, 'width', 'height');
  }
  if (refinement !== null) figures(`${path}.refinement`, refinement, 'dx', 'dy', 'before', 'after', 'radius', 'frames');
}

function frameReadings(path: string, frame: FrameCheck): void {
  figures(path, frame, 'index', 'mae', 'unionPixels', 'candidatePixels', 'referencePixels', 'attributed', 'drawn', 'unmatchedComponents');
  if (frame.worstDrift !== null) finite(`${path}.worstDrift`, frame.worstDrift);
  if (frame.change !== null) {
    figures(`${path}.change`, frame.change, 'candidate', 'reference');
    const { verdict } = frame.change;
    if (verdict !== 'agrees' && verdict !== 'moves' && verdict !== 'holds') {
      refuse(`${path}.change.verdict`, verdict, 'agrees, moves or holds');
    }
  }
  const slots = new Set<string>();
  each(`${path}.slots`, frame.slots, (at, track) => {
    record(at, track);
    unique(`${at}.slot`, track.slot, slots);
    if (track.method !== 'component' && track.method !== 'template' && track.method !== 'none') {
      refuse(`${at}.method`, track.method, 'component, template or none');
    }
    if (track.drift !== null) finite(`${at}.drift`, track.drift);
    if (track.searchRadius !== null) finite(`${at}.searchRadius`, track.searchRadius);
    if (track.confidence !== null) finite(`${at}.confidence`, track.confidence);
    if (track.wholePixel !== null) figures(`${at}.wholePixel`, track.wholePixel, 'dx', 'dy');
  });
  if (frame.worstSlot !== null && !slots.has(frame.worstSlot)) {
    refuse(`${path}.worstSlot`, frame.worstSlot, 'a slot in this frame');
  }
}

function animationReadings(path: string, anim: AnimationCheck): void {
  figures(path, anim, 'fps', 'referenceFrames', 'candidateFrames', 'compared');
  text(`${path}.dir`, anim.dir);
  // The heading distinguishes a setup pose from an unmatched animation by
  // the two explicit nulls. Missing names cannot make that decision.
  for (const key of ['animation', 'candidateAnimation'] as const) {
    const value = Object.hasOwn(anim, key) ? anim[key] : undefined;
    if (value !== null && typeof value !== 'string') refuse(`${path}.${key}`, value, 'a string or null');
  }
  framingHow(`${path}.framing`, anim.framing);
  each(`${path}.notes`, anim.notes, text);
  viewport(`${path}.viewport`, anim.viewport);
  framing(`${path}.framingFit`, anim.framingFit);
  if (anim.declaredBox !== null) figures(`${path}.declaredBox`, anim.declaredBox, 'distance', 'reach', 'rms', 'frames');
  // A sparse set can have nonconsecutive indices. Membership, not the
  // array length, tells us whether the reported worst frame exists.
  const indices = new Set<number>();
  each(`${path}.frames`, anim.frames, (at, frame) => {
    frameReadings(at, frame);
    if (!Number.isSafeInteger(frame.index) || frame.index < 0) {
      refuse(`${at}.index`, frame.index, 'a nonnegative safe integer');
    }
    if (indices.has(frame.index)) refuse(`${at}.index`, frame.index, 'a unique frame index in this set');
    indices.add(frame.index);
  });
  if (anim.compared !== anim.frames.length) refuse(`${path}.compared`, anim.compared, `${anim.frames.length} frame(s)`);
  if (anim.compared === 0) return;
  figures(path, anim, 'meanMae', 'meanMaeReference', 'meanMaeFrame', 'worstMae', 'worstMaeFrame', 'drawnRatio',
    'worstDrift', 'worstDriftFrame', 'framesWithoutDrift', 'changePairs', 'changeDisagreements', 'worstChangeFrame',
    'chainDenominator', 'unattributedError');
  worstIndex(`${path}.worstMaeFrame`, anim.worstMaeFrame);
  if (anim.worstMaeFrame === -1) {
    if (anim.worstMae !== 0 || anim.frames.some(frame => frame.mae !== 0)) {
      refuse(`${path}.worstMaeFrame`, -1, 'a compared frame index for nonzero worstMae');
    }
  } else if (!indices.has(anim.worstMaeFrame)) {
    refuse(`${path}.worstMaeFrame`, anim.worstMaeFrame, 'a compared frame index');
  }
  const { sheet, textureFloor } = anim;
  if (sheet !== null) {
    figures(`${path}.sheet`, sheet, 'compared', 'tiles', 'tileWidth', 'tileHeight', 'columns', 'meanMae',
      'worstMae', 'worstTile', 'meanMaeReference');
    text(`${path}.sheet.file`, sheet.file);
    worstIndex(`${path}.sheet.worstTile`, sheet.worstTile);
    if (sheet.worstTile === -1 && sheet.worstMae !== 0) {
      refuse(`${path}.sheet.worstTile`, -1, 'a compared tile index for nonzero worstMae');
    }
    each(`${path}.sheet.worst`, sheet.worst, (at, tile) => figures(at, tile, 'index', 'mae'));
  }
  if (textureFloor !== null) {
    figures(`${path}.textureFloor`, textureFloor, 'floor', 'aboveFloor', 'floorReference', 'aboveFloorReference');
  }
  // Across sets the same chain must roll up together. Within a set a second
  // row would charge its error twice against the same denominator.
  const names = new Set<string>();
  each(`${path}.chains`, anim.chains, (at, chain) => {
    record(at, chain);
    unique(`${at}.chain`, chain.chain, names);
    figures(at, chain, 'drewSlots', 'slots', 'worstDrift', 'worstDriftFrame', 'driftSamples', 'meanDrift',
      'mae', 'maeShare', 'error', 'referencePixels');
  });
}

/** Validate the data the text report consumes, before thresholding or summarising it. */
export function checkReport(report: CheckReport): void {
  record('input', report);
  record('candidate', report.candidate);
  text('candidate.skeleton', report.candidate.skeleton);
  text('candidate.atlas', report.candidate.atlas);
  record('poser', report.poser);
  text('poser.note', report.poser.note);
  text('framesDir', report.framesDir);
  if (report.framingScope !== 'per-shot' && report.framingScope !== 'shared') {
    refuse('framingScope', report.framingScope, 'per-shot or shared');
  }
  if (report.framing !== null || report.viewport !== null) framingHow('framing', report.framing);
  each('notes', report.notes, text);
  if (report.viewport !== null) viewport('viewport', report.viewport);
  if (report.referenceViewport !== null) viewport('referenceViewport', report.referenceViewport);
  framing('framingFit', report.framingFit);
  framing('sharedFraming', report.sharedFraming);
  if (report.declaredBox !== null) figures('declaredBox', report.declaredBox, 'distance', 'reach', 'rms', 'frames');
  const texture = report.textureFrom;
  if (texture !== null) {
    record('textureFrom', texture);
    each('textureFrom.scales', texture.scales, finite);
    if (texture.candidateScales !== null) each('textureFrom.candidateScales', texture.candidateScales, finite);
    each('textureFrom.unmatched', texture.unmatched, text);
  }
  const roster = new Set<string>();
  each('chains', report.chains, (path, chain) => {
    record(path, chain);
    unique(`${path}.name`, chain.name, roster);
    each(`${path}.bones`, chain.bones, text);
    each(`${path}.slots`, chain.slots, text);
  });
  each('animations', report.animations, animationReadings);
}
