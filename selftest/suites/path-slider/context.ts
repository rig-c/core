import { writeProbeRig } from '../../support/probe-rig.ts';
import { PATH_RIG, pathMotion, PATH_MOVE } from '../../support/rig-fixture-variants.ts';
import { reportCase } from '../../support/report.ts';

export function createContext() {
  const dirs = writeProbeRig(PATH_RIG);
  let bad = 0;
  console.log('\n── path constraints, sliders and per-skin lists (self-contained: a straight 180-long path) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const near = (a: number, b: number, tol = 1e-4): boolean => Math.abs(a - b) <= tol;
  const motion = pathMotion(PATH_MOVE);

  return { dirs, motion, say, near, failures: () => bad };
}
