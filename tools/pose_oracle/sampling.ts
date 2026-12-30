import { gridRound, rawNumber } from '../../src/core/index.ts';
import { IRR_OFFSET as CORE_IRR_OFFSET, sampleTime as coreSampleTime } from '../../src/core/animation.ts';
import { type OracleOptions, type OraclePhase, OracleInputError, type Num } from './document.ts';

/** `1 − 1/φ`, the prototype's irrational offset, to the nine places it wrote — held by the core (`src/core/animation.ts`), so the two dumpers sample at one set of times. */
export const IRR_OFFSET = CORE_IRR_OFFSET;

/**
 * `--skin none` (issue #1051): no skin set — spine-core's `new Skeleton(data)`
 * with `setSkin` never called, and the core's `noSkinView`, the state
 * `render` without `--skin`, A10's walk and `validate()` pose in. A skin
 * literally named `none` is reached as `all`'s namesake is: not at all.
 */
export const ORACLE_NO_SKIN = 'none';

/**
 * Six decimals, round half up; `null` for a value that is not finite. The
 * function is the core's (`gridRound` in `src/core/index.ts`), so the two
 * dumpers round with one body rather than two that could drift.
 */
export function r(v: number): Num {
  return gridRound(v);
}

/** Sample `i` of `n` over duration `d` under `phase` — see tools/pose_oracle.ts. */
export function sampleTime(phase: OraclePhase, d: number, i: number, n: number): number {
  return coreSampleTime(phase, d, i, n);
}

/** `1/60`, `0.02` — a positive step in seconds, or a refusal naming the spelling. */
export function parseDt(text: string): number {
  const ratio = /^(\d+)\/(\d+)$/.exec(text);
  const value = ratio ? Number(ratio[1]) / Number(ratio[2]) : /^\d*\.?\d+(e-?\d+)?$/i.test(text) ? Number(text) : NaN;
  if (!Number.isFinite(value) || value <= 0) {
    throw new OracleInputError(`--dt ${JSON.stringify(text)} is not a positive step in seconds (write 1/60 or 0.016667)`);
  }
  return value;
}

/** Validate in-process callers too. A zero step never advances the schedule. */
export function checkSampling(options: OracleOptions, prefix = ''): void {
  if (!Number.isSafeInteger(options.samples) || options.samples < 1) {
    throw new OracleInputError(`${prefix}--samples ${options.samples} is not a whole number of at least 1`);
  }
  if (options.physics === 'step' && (options.dt === null || !Number.isFinite(options.dt) || options.dt <= 0)) {
    throw new OracleInputError(`${prefix}--physics step needs a positive --dt`);
  }
}

/** Preserve the sign of zero for in-memory unposed readings. */
export function signedNumber(v: number): Num {
  return Number.isFinite(v) ? v : null;
}

/** The number a dump writes: the grid (`gridRound`), or under `--raw` the double itself (`rawNumber`). */
export const roundOf = (options: { raw?: boolean; signed?: boolean }): ((v: number) => Num) => (options.signed === true ? signedNumber : options.raw === true ? rawNumber : gridRound);
