import type { createContext } from './context.ts';
import type { runGrid } from './grid.ts';
import type { runDials } from './dials.ts';
import type { runTargets } from './shared-targets.ts';
import { runResidualReaders } from './world-and-driven-dials/readers.ts';
import { runDrivenDials } from './world-and-driven-dials/driven-dials.ts';
import { runSkinAndQuad } from './world-and-driven-dials/skin-and-quad.ts';

export function runWorld(
  ctx: ReturnType<typeof createContext>,
  grid: ReturnType<typeof runGrid>,
  dials: ReturnType<typeof runDials>,
  targets: ReturnType<typeof runTargets>,
) {
  const readers = runResidualReaders(ctx, grid, dials, targets);
  const driven = runDrivenDials(ctx, grid, dials, readers);
  runSkinAndQuad(ctx, grid, dials, readers);
  /** The update-order rule, named once: four controls below and the census read it. */
  const DRIVEN_RULE = 'A42_DRIVEN_CONSTRAINTS_UPDATE_AFTER_THEIR_DRIVER';
  const { RESIDUAL_BONES, VANE_PLACE } = readers;
  return { RESIDUAL_BONES, VANE_PLACE, DRIVEN_RULE, ...driven };
}
