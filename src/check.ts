/** Measure a candidate against reference frames. The comparison never reads a reference skeleton. */
import type { CheckOptions } from './check/options.ts';
import { runCheck } from './check/run.ts';
import type { CheckReport } from './check/types.ts';

export type { CheckOptions } from './check/options.ts';
export {
  componentField,
  componentsOf,
  driftBound,
  matchSlots,
  searchRadius,
  SUBPIXEL_CLAMP,
  type Component,
  type ComponentField,
  type MatchMethod,
  type SlotTrack,
} from './slots.ts';
export { chainsOf, chainBySlot, type BoneChain } from './chains.ts';
export type { BoxPair, ContentBox, FramingFit, OffsetGain } from './framing.ts';
export { CheckError } from './check/error.ts';
export type {
  FrameChange,
  TextureFloor,
  FrameCheck,
  ChainCheck,
  SheetCheck,
  AnimationCheck,
  Framing,
  FramingSource,
  FramingHow,
  DeclaredBoxProbe,
  FramingScope,
  FramingReport,
  FramingRefinement,
  Extent,
  TextureFromReport,
  CheckReport,
} from './check/types.ts';
export { COINCIDENT_PIXELS, EXTENT_SPREAD_REACH } from './check/framing.ts';
export { CHANGE_TOLERANCE, CHANGE_RATIO, CHANGE_EXCESS } from './check/change.ts';
export { sheetGeometry } from './check/sheet.ts';
export { OVERDRAW_RATIO, checkLines } from './check/report.ts';
export { WORST_FRAMES, framesToList, type ComparedPlates, CheckPlates } from './check/plates.ts';

export { assertFrameReadable, locateFrames, COMPARISON_FIELD } from './check/reference.ts';

/** Use the same atlas reader for texture substitution as for the candidate. */
export function checkAgainstFrames(options: CheckOptions): CheckReport {
  return runCheck(options, (choice) => choice.core === null ? 'spine' : 'rigc');
}
