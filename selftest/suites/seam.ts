import { seamContactControls } from '../../fixtures/seam_contact_controls.ts';
import { seamCellControls } from '../../fixtures/seam_controls.ts';
import { seamGridControls } from '../../fixtures/seam_grid_controls.ts';
import { seamListControls } from '../../fixtures/seam_list_controls.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { runSeamCoverageControls } from './seam/coverage.ts';
import { runMeasurementControls } from './seam/measurements.ts';
import { runCliControls } from './seam/cli.ts';
import { runOwnerAndPlantControls } from './seam/owners.ts';
import { runColonControls } from './seam/colon.ts';
import { readSeamProbe } from './seam/readings.ts';

function runSeamSuite(): number {
  console.log('\n── seam: where two slots that meet stop meeting (issue #1456) ──');
  let bad = 0;
  for (const row of seamGridControls()) bad += reportCase(row.name, row.faults.length === 0, probeDetail(row.faults.length === 0, row.faults, row.detail), 'issue #1740: exact public pair grid, including no-band readings');
  for (const row of seamListControls()) bad += reportCase(row.name, row.faults.length === 0, probeDetail(row.faults.length === 0, row.faults, row.detail), 'issue #1695: exact opt-in cells, setup layers and unchanged default bytes');
  for (const row of seamCellControls()) bad += reportCase(row.name, row.faults.length === 0, probeDetail(row.faults.length === 0, row.faults, row.detail), 'issue #1656: visibility, local material correspondence and whole-slot background exposure');
  for (const row of seamContactControls()) bad += reportCase(row.name, row.faults.length === 0, probeDetail(row.faults.length === 0, row.faults, row.detail), 'issue #1659: raw swept gaps do not establish material separation');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const reading = readSeamProbe(say);
  bad += runSeamCoverageControls(reading.work);
  runMeasurementControls(reading, say);
  runCliControls(reading, say);
  runOwnerAndPlantControls(reading, say);
  runColonControls(reading, say);
  return bad;
}

export { runSeamSuite };
