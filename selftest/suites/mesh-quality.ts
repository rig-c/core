import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { harnessTemp } from '../support/harness-temp.ts';
import { reportCase } from '../support/report.ts';
import { qualityFixtures } from './mesh-quality/fixtures.ts';
import { runMeasurement } from './mesh-quality/measurement.ts';
import { runReduction } from './mesh-quality/reduction.ts';
import { runRegions } from './mesh-quality/regions.ts';
import { runCarriedRasters } from './mesh-quality/carried-rasters.ts';
import { runArtFit } from './mesh-quality/art-fit.ts';
import { runReplay } from './mesh-quality/replay.ts';
import { runAllocation } from './mesh-quality/allocation.ts';
import { runFeatureLines } from './mesh-quality/feature-lines.ts';

function runMeshQualitySuite(): number {
  console.log('\n── mesh quality: the geometry rows, states and refusals of mesh-quality-report/1 (issue #1224) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-mesh-quality-'));

  const fixtures = qualityFixtures(dir, say);
  const pinch = runMeasurement(fixtures);
  runReduction(fixtures);
  runRegions(fixtures, pinch);
  runCarriedRasters(fixtures, pinch);
  runArtFit(fixtures, pinch);
  const replay = runReplay(fixtures);
  runAllocation(fixtures, replay);
  runFeatureLines(fixtures);

  rmSync(dir, { recursive: true, force: true });
  return bad;
}

export { runMeshQualitySuite };
