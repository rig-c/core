import type { CheckReport } from '../../src/check.ts';

/** The figures a check control asserts on, across every animation in the set. */
function checkExtremes(report: CheckReport): {
  meanMae: number;
  refMae: number;
  frameMae: number;
  drift: number;
  drawn: number;
  sets: number;
} {
  let meanMae = 0;
  let refMae = 0;
  let frameMae = 0;
  let drift = 0;
  let drawn = 0;
  for (const anim of report.animations) {
    meanMae = Math.max(meanMae, anim.meanMae);
    refMae = Math.max(refMae, anim.meanMaeReference);
    frameMae = Math.max(frameMae, anim.meanMaeFrame);
    drift = Math.max(drift, anim.worstDrift);
    drawn = Math.max(drawn, anim.compared === 0 ? 0 : anim.drawnRatio);
  }
  return { meanMae, refMae, frameMae, drift, drawn, sets: report.animations.length };
}

export { checkExtremes };
