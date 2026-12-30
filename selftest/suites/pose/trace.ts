import { type PoseTrace, normaliseDegrees } from '../../../src/pose.ts';

/**
 * Every coarse seed whose traced row disagrees with the field it came from: the
 * rung it carries is not the least of its row, or its value there is not the
 * residual the seed was handed down with — by part and seed.
 */
export function coarseRowDisagreements(trace: PoseTrace): string[] {
  const out: string[] = [];
  for (const level of trace.levels) {
    const rows = level.coarseRotations;
    if (rows === null) continue;
    level.seeds.forEach((seed, i) => {
      const row = rows.residuals[i];
      const at = rows.ladder.findIndex((r) => Math.abs(normaliseDegrees(r) - seed.rotationDeg) < 1e-9);
      const least = Math.min(...row);
      if (at < 0) out.push(`${level.part} coarse seed ${i}: carries ${seed.rotationDeg}°, which is not a rung of the ladder`);
      else if (row[at] !== seed.residual) out.push(`${level.part} coarse seed ${i}: its row reads ${row[at]} at ${seed.rotationDeg}°, the seed carries ${seed.residual}`);
      else if (row[at] !== least) {
        out.push(`${level.part} coarse seed ${i}: carries ${seed.rotationDeg}° at ${row[at].toFixed(5)}, but its row has ${least.toFixed(5)} at ${rows.ladder[row.indexOf(least)]}°`);
      }
    });
  }
  return out;
}

/**
 * Every polish in a trace that took a step no lower than the point before it,
 * or ended anywhere but on its last accepted point — by part, level and seed.
 */
export function polishRegressions(trace: PoseTrace): string[] {
  const out: string[] = [];
  for (const level of trace.levels) {
    level.paths.forEach((path, seed) => {
      let before = level.starts[seed];
      path.forEach((step, k) => {
        if (!(step.residual < before)) {
          out.push(`${level.part} level ${level.level} seed ${seed} step ${k}: ${step.residual.toFixed(5)} after ${before.toFixed(5)}`);
        }
        before = step.residual;
      });
      if (level.polished[seed].residual !== before) {
        out.push(
          `${level.part} level ${level.level} seed ${seed}: ended at ${level.polished[seed].residual.toFixed(5)}, ` +
            `its last accepted point ${before.toFixed(5)}`,
        );
      }
    });
  }
  return out;
}
