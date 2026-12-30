import { reportCase } from '../support/report.ts';
import { rmSync } from 'node:fs';
import { runTurnControls } from './geometry-export/turn.ts';
import { runNonFiniteControls } from './geometry-export/nonfinite.ts';
import { runFramingControls } from './geometry-export/framing.ts';

function runGeometryExportSuite(): number {
  console.log('\n── render --geometry: every frame\'s skinned vertices and bone world transforms (issue #864) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const { turn, spin } = runTurnControls(say);
  runNonFiniteControls(say, turn);
  runFramingControls(say);

  rmSync(turn.dir, { recursive: true, force: true });
  rmSync(spin.dir, { recursive: true, force: true });
  return bad;
}

export { runGeometryExportSuite };
