/**
 * Pass-through diagnostics for a cloth drawn over a leg. The rule is defined
 * next to the frame reader in `passthrough/read.ts`.
 */
export { drawnCells, drawsAt } from './passthrough/coverage.ts';
export { sameVertices, texelSize } from './passthrough/geometry.ts';
export { readPassPairs } from './passthrough/pairs.ts';
export { passThroughOf } from './passthrough/read.ts';
export { PASS_THROUGH_READING, passFrameLine, passSummaryLine, passThroughFileOf, passThroughText } from './passthrough/report.ts';
export {
  DRAWN_ALPHA, PASS_THROUGH_FILE, PASS_THROUGH_RUN, PASS_THROUGH_SPEC, PassThroughError,
  type PairReading, type PassBox, type PassDepth, type PassFrame, type PassFrameReading,
  type PassPair, type PassPlant, type PassSide, type PassThroughFile,
} from './passthrough/types.ts';
