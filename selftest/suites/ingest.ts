import { reportCase } from '../support/report.ts';
import { runRoundTripCases } from './ingest/round-trip-cases.ts';
import { runImagesAndStage } from './ingest/images-and-stage.ts';
import { runCorpusRebuilds } from './ingest/corpus-rebuilds.ts';
import { runStageAndFindings } from './ingest/stage-and-findings.ts';
import { runRefusals } from './ingest/refusals.ts';
import { runPathDeform } from './ingest/path-deform.ts';
import { runTintAndLinks } from './ingest/tint-and-links.ts';
import { runGeneration } from './ingest/generation.ts';
import { runLinkGeometryAndSkins } from './ingest/link-geometry-and-skins.ts';
import { runSlotColors } from './ingest/slot-colors.ts';
import { runPhysics } from './ingest/physics.ts';
import { runInheritAndSeries } from './ingest/inherit-and-series.ts';
import { runStageBuilds } from './ingest/stage-builds.ts';
import { runCorpusText } from './ingest/corpus-text.ts';
import { runMutedAndKeyOrder } from './ingest/muted-and-key-order.ts';
import { runAttachmentNames } from './ingest/attachment-names.ts';

function runIngestSuite(): number {
  console.log('\n── ingest: build(ingest(build(spec))) is the file it was read from ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const reportCorpusHole = (reason: string): void => {
    console.log(`          ⚠️ This is a HOLE in this run, not a pass — ${reason}`);
  };

  const roundTrips = runRoundTripCases(say, reportCorpusHole);
  runImagesAndStage(say, roundTrips, reportCorpusHole);
  const exportsRead = runCorpusRebuilds(say, reportCorpusHole);
  runStageAndFindings(say, roundTrips);
  runRefusals(say, roundTrips);
  runPathDeform(say, roundTrips);
  runTintAndLinks(say, roundTrips);
  runGeneration(say, roundTrips);
  runLinkGeometryAndSkins(say, roundTrips);
  runSlotColors(say, roundTrips);
  runPhysics(say, roundTrips);
  runInheritAndSeries(say);
  runStageBuilds(say, roundTrips);
  runCorpusText(say, exportsRead);
  runMutedAndKeyOrder(say, exportsRead);
  runAttachmentNames(say, roundTrips, exportsRead);

  return bad;
}

export { runIngestSuite };
