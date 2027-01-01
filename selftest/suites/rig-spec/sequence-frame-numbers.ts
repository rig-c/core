import { join } from 'node:path';
import { compile, CompileError } from '../../../src/compile.ts';
import { writeProbePng } from '../../support/probe-rig.ts';
import { reportCase } from '../../support/report.ts';
import { writeSeriesProbe } from '../../support/series-probe.ts';

export function checkSequenceFrameNumbers(): number {
  const stem = 'mark_';
  const limit = Number.MAX_SAFE_INTEGER + 1;
  function measure(start: number, count: number, files: number[]): string {
    const { dirs, motionPath } = writeSeriesProbe({ path: stem, sequence: { count, start } }, null, 0);
    for (const file of files) writeProbePng(join(dirs.dir, `${stem}${file}.png`), 8, 8, [90, 50, 220, 255]);
    try {
      return compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir }).images.map((image) => image.region).join(',');
    } catch (err) {
      return err instanceof CompileError ? `${err.code}: ${err.message}` : String(err);
    }
  }

  // Supply what the rounded lookup used before the guard, so missing art
  // cannot accidentally make these probes pass.
  const repeated = measure(limit, 2, [limit]);
  const skipped = measure(limit + 2, 2, [limit + 2, limit + 4]);
  const single = measure(Number.MAX_SAFE_INTEGER, 1, [Number.MAX_SAFE_INTEGER]);
  const edge = measure(Number.MAX_SAFE_INTEGER, 2, [Number.MAX_SAFE_INTEGER, limit]);
  const refused = [repeated, skipped].every((result) =>
    result.startsWith(`CE_COMPILE_SEQUENCE_FRAME_NUMBER_RANGE: sequence stem "${stem}" starts at `) &&
    result.includes('has 2 frames') && result.includes('start + i can repeat or skip a region name'),
  );
  return reportCase(
    'RF157_SEQUENCE_FRAME_NUMBERS_MUST_STAY_CONSECUTIVE',
    refused && single === `${stem}${Number.MAX_SAFE_INTEGER}` && edge === `${stem}${Number.MAX_SAFE_INTEGER},${stem}${limit}`,
    `repeat: ${repeated}; skip: ${skipped}; single: ${single}; last exact pair: ${edge}`,
    'neither two frames sharing a file nor a frame drawn from the following number is the consecutive series the rig states',
  );
}
