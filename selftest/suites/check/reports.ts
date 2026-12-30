import { checkLines, type AnimationCheck, type ChainCheck, type CheckReport, type FramingHow, type FramingSource } from '../../../src/check.ts';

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
