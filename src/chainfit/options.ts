import { DEFAULT_MAX_RESIDUAL } from '../pose.ts';
import {
  ANCHOR_MAX_RESIDUAL, ANCHOR_MAX_UNEXPLAINED, ChainFitError, type ChainFitOptions,
  DEFAULT_MIN_LEVER_PX, DEFAULT_MIN_VISIBLE, DEFAULT_PASSES, DEFAULT_STRETCH_RATIO,
} from './contract.ts';

// Library callers do not pass through the CLI's number and range checks.
export function searchSettings(options: ChainFitOptions) {
  for (const field of ['minVisible', 'maxResidual', 'anchorMaxResidual', 'anchorMaxUnexplained'] as const) {
    const value = options[field];
    if (value === undefined) continue;
    const positive = field === 'maxResidual' || field === 'anchorMaxResidual';
    if (!Number.isFinite(value) || value > 1 || (positive ? value <= 0 : value < 0)) {
      throw new ChainFitError(`${field} is ${value}; expected a number in ${positive ? '(0, 1]' : '[0, 1]'}`);
    }
  }
  const { stretch, passes, minLeverPx } = options;
  // The geometric ladder divides its last endpoint by its first.
  if (stretch !== undefined && (!Number.isFinite(stretch) || stretch < 1 || !Number.isFinite(stretch / (1 / stretch)))) {
    throw new ChainFitError(`stretch is ${stretch}; expected a ratio of at least 1 with a finite max/min`);
  }
  if (passes !== undefined && (!Number.isInteger(passes) || passes < 1 || passes > 8)) {
    throw new ChainFitError(`passes is ${passes}; expected a whole number in 1..8`);
  }
  if (minLeverPx !== undefined && (!Number.isFinite(minLeverPx) || minLeverPx < 0)) {
    throw new ChainFitError(`minLeverPx is ${minLeverPx}; expected a finite, non-negative distance in frame pixels`);
  }
  return {
    stretchRatio: stretch ?? DEFAULT_STRETCH_RATIO,
    stretchEverywhere: stretch !== undefined,
    minVisible: options.minVisible ?? DEFAULT_MIN_VISIBLE,
    maxResidual: options.maxResidual ?? DEFAULT_MAX_RESIDUAL,
    passes: passes ?? DEFAULT_PASSES,
    minLeverPx: minLeverPx ?? DEFAULT_MIN_LEVER_PX,
    criterion: {
      maxResidual: options.anchorMaxResidual ?? ANCHOR_MAX_RESIDUAL,
      maxUnexplained: options.anchorMaxUnexplained ?? ANCHOR_MAX_UNEXPLAINED,
    },
  };
}
