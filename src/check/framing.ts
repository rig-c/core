/** Frame the candidate against the reference pixels and explain the measured fit. */
export { COINCIDENT_PIXELS, EXTENT_SPREAD_REACH } from './framing/thresholds.ts';
export { extentsOf, refinementOf } from './framing/measurements.ts';
export { pairUpBoxes } from './framing/boxes.ts';
export { frameCandidate } from './framing/candidate.ts';
export { frameByDeclaredBox } from './framing/declared.ts';
export { framingNotes } from './framing/notes.ts';
