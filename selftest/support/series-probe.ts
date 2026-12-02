import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { harnessTemp } from './harness-temp.ts';
import type { ProbeDirs } from './probe-refusal.ts';
import { writeProbePng } from './probe-rig.ts';
import { validate, threadedModel } from './supplier-journal.ts';
import { compile, CompileError } from '../../src/compile.ts';
import type { CompileResult } from '../../src/types.ts';

/** How many frames the series probe draws — chosen, and every figure below is derived from it. */
const SERIES_COUNT = 4;

/** The atlas region frame `i` of the series probe resolves to: `glint_` + the number, four digits. */
function seriesFrame(i: number): string {
  return `glint_${String(1 + i).padStart(4, '0')}`;
}

/**
 * A one-slot rig whose one region is a numbered series (issue #729): the
 * frames `glint_0001` … are PNGs beside the spec, and `attachment` is merged
 * over the attachment. `keys` becomes the one `sequence` track of the one
 * animation, or no track at all for `null`; a bone track pins the animation's
 * length at 1s, because a sequence timeline alone does not lengthen one.
 */
function writeSeriesProbe(
  attachment: Record<string, unknown> = {},
  keys: unknown[] | null = [{ t: 0, mode: 'loop', delay: 0.1 }],
  frames = SERIES_COUNT,
): { dirs: ProbeDirs; motionPath: string } {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-series-'));
  for (let i = 0; i < frames; i++) writeProbePng(join(dir, `${seriesFrame(i)}.png`), 16, 16, [40 * (i + 1), 60, 90, 255]);
  const rigPath = join(dir, 'probe.rig.json');
  writeFileSync(
    rigPath,
    `${JSON.stringify(
      {
        spec: 'rigc-rig/1',
        name: 'series_probe',
        skeleton: { width: 64, height: 64 },
        bones: [{ name: 'root' }],
        slots: [{ name: 'glint', bone: 'root', attachment: 'glint' }],
        skins: {
          default: {
            glint: { glint: { path: 'glint_', sequence: { count: SERIES_COUNT, start: 1, digits: 4 }, ...attachment } },
          },
        },
      },
      null,
      2,
    )}\n`,
  );
  const motionPath = join(dir, 'probe.motion.json');
  writeFileSync(
    motionPath,
    `${JSON.stringify(
      {
        spec: 'rigc-motion/1',
        archetype: 'series_probe',
        cut: 'series_probe',
        easings: {},
        animations: {
          spark: {
            duration: 1,
            tracks: [{ bone: 'root', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [0] }] }],
            ...(keys === null ? {} : { sequence: [{ slot: 'glint', attachment: 'glint', keys }] }),
          },
        },
      },
      null,
      2,
    )}\n`,
  );
  return { dirs: { dir, rigPath, outDir: join(dir, 'spine') }, motionPath };
}

/** Compile and gate a series probe: the refusal, or what was built and what the gate said. */
function buildSeriesProbe(probe: { dirs: ProbeDirs; motionPath: string }, atlasInPath?: string): {
  message: string | null;
  built: CompileResult | null;
  report: ReturnType<typeof validate> | null;
} {
  try {
    const built = compile({
      rigPath: probe.dirs.rigPath,
      motionPath: probe.motionPath,
      outDir: probe.dirs.outDir,
      imagesDir: probe.dirs.dir,
      ...(atlasInPath === undefined ? {} : { atlasInPath }),
    });
    const report = validate({
      skeletonText: built.skeletonText,
      atlasText: built.atlasText,
      atlasDir: probe.dirs.outDir,
      declaredDurations: built.declaredDurations,
      modelText: threadedModel(built, built.atlasText),
      rig: built.rig,
      profile: 'spine',
    });
    return { message: null, built, report };
  } catch (err) {
    return { message: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`, built: null, report: null };
  }
}

export { SERIES_COUNT, seriesFrame, writeSeriesProbe, buildSeriesProbe };
