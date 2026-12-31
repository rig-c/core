import { encodePng } from '../../../tools/plate.ts';
import { LOOP_WRAP_FILE, loopSampleFile, loopSeamPixels } from '../../render_loop_seam.ts';
import { BACKGROUND, type Candidate, type Frame, frameSetDir, type PoseOptions, type Poser, prerollStart, prerollWarmPoints, renderFrame, sampleAnimation, sampleLoopWrap, sidecarViewport, type Viewport } from '../../render_shared.ts';
import { WALK_STEPS_HELD } from '../render_limits.ts';
import type { readLoopSeamFlags } from '../render_options.ts';
import { UsageError } from '../shared.ts';

type LoopSeamSample = {
  text: string;
  first?: Uint8Array;
  wrap?: Uint8Array;
  selectedPreroll?: number;
};

/** Read the wrap and select the frame series for the first warmup that meets the bar. */
export function sampleLoopSeams({
  poser, sampled, sampling, pages, viewport, fps, pose, preroll, physicsDeclared, physicsMode, wantsLoopSeam, loopSearch,
}: {
  poser: Poser;
  sampled: Map<string, Frame[]>;
  sampling: PoseOptions;
  pages: Candidate['pages'];
  viewport: Viewport;
  fps: number;
  pose: PoseOptions | undefined;
  preroll: number | undefined;
  physicsDeclared: readonly string[];
  physicsMode: 'off' | undefined;
  wantsLoopSeam: boolean;
  loopSearch: ReturnType<typeof readLoopSeamFlags>;
}): Map<string, LoopSeamSample> {
  const seamSamples = new Map<string, LoopSeamSample>();
  if (wantsLoopSeam) {
    const viewportRecord = sidecarViewport(viewport);
    for (const [name, frames] of sampled) {
      const period = poser.animations.find((animation) => animation.name === name)?.duration;
      const identity = { spec: 'rigc-loop-seam/1', animation: period === undefined ? null : name, period: period ?? null, fps, viewport: viewportRecord };
      if (period === undefined || period <= 0) {
        const reason = period === undefined ? 'the skeleton has no animation' : 'the animation has no positive period';
        if (loopSearch !== undefined) throw new UsageError(`LOOP_SEAM_UNAVAILABLE: ${JSON.stringify(name)}: ${reason}`);
        seamSamples.set(name, { text: JSON.stringify({ ...identity, status: 'skip', code: 'LOOP_SEAM_UNAVAILABLE', reason }, null, 2) });
        continue;
      }
      const from = preroll ?? 0;
      const cap = loopSearch === undefined ? from : physicsDeclared.length === 0 || physicsMode === 'off' ? 0 : loopSearch.cap;
      const gridEnd = (cap + 1) * period * fps;
      const steps = gridEnd >= WALK_STEPS_HELD
        ? Math.ceil(gridEnd)
        : prerollWarmPoints(prerollStart(period, cap), fps) + Math.round(period * fps) + 1;
      if (steps >= WALK_STEPS_HELD) throw new UsageError(`LOOP_SEAM_UNAVAILABLE: ${JSON.stringify(name)} would walk ${steps} steps at ${fps} fps, more than the step list holds`);
      const series: Array<{ warmup: number } & ReturnType<typeof loopSeamPixels>> = [];
      for (let warmup = from; warmup <= cap; warmup++) {
        const take = warmup === from ? frames : sampleAnimation(poser, name, fps, { ...sampling, preroll: warmup });
        const first = renderFrame(take[0], pages, viewport, BACKGROUND);
        const sample = sampleLoopWrap(poser, name, period, fps, warmup, pose);
        const wrap = renderFrame(sample, pages, viewport, BACKGROUND);
        const figures = loopSeamPixels(first, wrap, loopSearch?.bar);
        series.push({ warmup, ...figures });
        if (loopSearch !== undefined && (figures.pixelsAbove ?? Infinity) > loopSearch.bar.pixelsAbove) continue;

        const firstBytes = encodePng(first.width, first.height, first.data);
        const wrapBytes = encodePng(wrap.width, wrap.height, wrap.data);
        const setDir = frameSetDir(name, fps);
        const report = {
          ...identity,
          status: loopSearch === undefined ? 'unjudged' : 'met',
          warmup,
          ...(loopSearch === undefined ? {} : { bar: loopSearch.bar, cap: loopSearch.cap }),
          first: { time: 0, ...loopSampleFile(`${setDir}/f0000.png`, firstBytes) },
          wrap: { time: period, encoding: 'png', ...loopSampleFile(`${setDir}/${LOOP_WRAP_FILE}`, wrapBytes) },
          ...figures,
          series,
        };
        sampled.set(name, take);
        seamSamples.set(name, {
          text: JSON.stringify(report, null, 2),
          first: firstBytes,
          wrap: wrapBytes,
          selectedPreroll: loopSearch !== undefined && warmup > 0 ? warmup : undefined,
        });
        break;
      }
      if (!seamSamples.has(name)) {
        throw new UsageError(`LOOP_SEAM_BAR_UNMET: ${JSON.stringify(name)} at ${fps} fps, bar ${JSON.stringify(loopSearch?.bar)}, cap ${cap}, series ${JSON.stringify(series)}`);
      }
    }
  }
  return seamSamples;
}
