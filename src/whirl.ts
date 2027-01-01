/**
 * The physics readings printed by `rigc explain`. The turn and lever
 * measurements share a setup-pose walk, and neither decides a verdict.
 */
export { WHIRL_HEADER, whirlLines, leverHeader, leverLines } from './whirl/format.ts';
export { WHIRL_HZ, physicsBones, whirlSteps } from './whirl/walk.ts';
export {
  type WhirlPlant,
  type WhirlTurn,
  type WhirlAnimation,
  type TurnRecord,
  axisTurn,
  freshTurnRecord,
  recordTurn,
  whirlReading,
} from './whirl/turn.ts';
export {
  type LeverPlant,
  type LeverRead,
  type LeverCollapse,
  type LeverJump,
  type LeverAnimation,
  type LeverReading,
  leverFractionWhy,
  leverReading,
} from './whirl/lever.ts';
