import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { runAttributionControls } from './check/attribution.ts';
import { runBaselineControls } from './check/baseline.ts';
import { runClippingControls } from './check/clipping.ts';
import { runFramingControls, runFramingRefinementControls, runStagelessControl } from './check/framing.ts';
import { runIdentityControls } from './check/identity.ts';
import { runPictureControls } from './check/pictures.ts';
import { runSidecarlessControls, runSubsetControls } from './check/reference-frames.ts';
import { runSheetControls } from './check/sheets.ts';
import { runSlotDriftControls } from './check/slot-drift.ts';
import { runTextureFloorControls } from './check/texture-floor.ts';
import { CHECK_FRAMES, CHECK_IMAGES } from './check/transcription.ts';

/** Returns the number of failures, or `null` when the example corpus is absent. */
function runCheckSuite(): number | null {
  console.log('\n── rigc check (fixture: the rung 3 transcription vs rung 3 reference frames) ──');
  if (!existsSync(CHECK_IMAGES) || !existsSync(join(CHECK_FRAMES, 'frames.json'))) {
    console.log('  SKIP  the check self-checks did not run.');
    console.log(`          expected art at   ${CHECK_IMAGES}`);
    console.log(`          expected frames at ${CHECK_FRAMES}/frames.json`);
    console.log('          run `bun run fetch-examples`, then `bun bench/render_reference.ts --rung 3`.');
    console.log('          ⚠️ This is a HOLE in this run, not a pass — `rigc check` was not exercised at all.');
    return null;
  }

  const baseline = runBaselineControls();
  const { faithful, faithfulReport, reversed } = baseline;
  let bad = baseline.bad;
  const framing = runFramingControls(baseline);
  bad += framing.bad;
  bad += runAttributionControls(baseline);
  bad += runSheetControls(faithful);
  const refinement = runFramingRefinementControls(faithful, faithfulReport, framing.movedReport);
  bad += refinement.bad;
  bad += runTextureFloorControls(refinement.spread);
  const identity = runIdentityControls();
  bad += identity.bad;
  bad += runSlotDriftControls(identity);
  bad += runStagelessControl(faithful, faithfulReport);
  bad += runSubsetControls();
  bad += runPictureControls(faithful, faithfulReport, reversed);
  bad += runSidecarlessControls();
  bad += runClippingControls();
  return bad;
}

export { runCheckSuite };
