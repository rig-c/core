import { prerollTimes, sampleAnimation, sampleLoopWrap, type Posed, type Poser } from '../../../src/render_shared.ts';
import { probeDetail } from '../../support/report.ts';
import type { Say } from './shared.ts';

export function samplingClockBoundaries(say: Say): void {
  const probes: string[] = [];
  const posed: Posed = { pieces: () => [], bones: () => [], attachments: () => [], physics: () => [] };
  let walks = 0;
  const name = 'clock-probe';
  const at = (duration: number): Poser => ({
    animations: [{ name, duration }],
    bones: [],
    slots: [],
    setup: () => posed,
    subset: () => undefined,
    rest: () => [],
    animation: (_name, _skin, _fps, count, visit) => {
      walks++;
      for (let i = 0; i <= count; i++) visit(i, posed);
    },
  });
  let refusals = 0;
  const refuses = (run: () => unknown, expected: string): void => {
    try {
      run();
      probes.push(`accepted input needing ${expected}`);
    } catch (error) {
      if (error instanceof Error && error.message === expected) refusals++;
      else probes.push(`got ${String(error)}, expected ${expected}`);
    }
  };
  const fps = 1e-308;
  refuses(() => sampleAnimation(at(Number.MAX_VALUE), name, fps),
    'animation "clock-probe" frame 2 time is Infinity at 1e-308 fps, expected finite seconds');
  const warmRefusal = 'pre-roll track time at step 2 is Infinity at 1e-308 fps, expected finite seconds';
  refuses(() => prerollTimes(1e308, fps, 1), warmRefusal);
  refuses(() => sampleAnimation(at(1e308), name, fps, { preroll: 1 }), warmRefusal);
  refuses(() => sampleLoopWrap(at(8e306), name, 8e306, fps, 20),
    'loop wrap physics clock step 2 is Infinity at 1e-308 fps, expected finite seconds');
  refuses(() => sampleLoopWrap(at(8.5e307), name, 8.5e307, fps, 1),
    'loop wrap physics clock time after step 2 is Infinity at 1e-308 fps, expected finite seconds');
  if (walks !== 0) probes.push(`invalid clocks started ${walks} pose walk(s)`);

  const positive = at(1.03);
  const frames = sampleAnimation(positive, name, 4, { preroll: 1 });
  const wrap = sampleLoopWrap(positive, name, 1.03, 4, 1);
  if (frames.map((frame) => frame.time).join(',') !== '0,0.25,0.5,0.75,1' || wrap.time !== 1.03) {
    probes.push('a finite off-grid wrap or recording changed its time');
  }
  const ok = probes.length === 0;
  say('PRE2013_SAMPLERS_REFUSE_NON_FINITE_CLOCKS', ok,
    probeDetail(ok, probes, `${refusals} exact refusals before any posing and a finite off-grid recording and wrap`),
    'A finite rate and duration can overflow when recording the grid or advancing the physics clock.');
}
