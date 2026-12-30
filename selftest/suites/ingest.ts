import { ingest, IngestSpecRefused } from '../../src/ingest.ts';
import { reportCase } from '../support/report.ts';
import { runRoundTripCases } from './ingest/round-trip-cases.ts';
import { runImagesAndStage } from './ingest/images-and-stage.ts';
import { runCorpusRebuilds } from './ingest/corpus-rebuilds.ts';
import { runStageAndFindings } from './ingest/stage-and-findings.ts';
import { runSourceBoundaries } from './ingest/source-boundaries.ts';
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

  {
    const rotate = [{ time: 0, value: 5 }, { time: 1, value: 9 }];
    const event = { time: 1, name: 'beat' };
    const read = (keys: { time?: number | null; value: number }[], events = [event, event]) => ingest({
      skeleton: { spine: '4.3' },
      bones: [{ name: 'root' }, { name: 'arm', parent: 'root' }],
      events: { beat: { int: 0 } },
      animations: { wave: { bones: { arm: { rotate: keys } }, events } },
    }, { name: 'timeline_probe', art: 'none', source: 'skeleton.json', version: '0' });

    const good = read([{ value: 5 }, rotate[1]]);
    const wave = good.motion.animations.wave;
    const rotationTimes = wave?.tracks[0]?.keys.map((key) => key.t);
    const eventTimes = wave?.events?.map((key) => key.t);
    const faults = good.findings.filter((finding) => finding.kind === 'blocker')
      .map(({ code, where, detail }) => `valid input: ${code} at ${where} (${detail})`);
    if (rotationTimes?.join(',') !== '0,1' || eventTimes?.join(',') !== '1,1') {
      faults.push(`expected rotation times [0,1] and event times [1,1], got ${JSON.stringify({ rotationTimes, eventTimes })}`);
    }

    const rotation = 'wave.bones.arm.rotate';
    for (const [where, found, required, keys, events] of [
      [`${rotation}[0].time`, -1, /\bfinite\b/i, [{ ...rotate[0], time: -1 }, rotate[1]], undefined],
      [`${rotation}[1].time`, 1, /\bafter\b/i, [{ ...rotate[0], time: 2 }, rotate[1]], undefined],
      [`${rotation}[1].time`, null, /\bfinite\b/i, [rotate[0], { ...rotate[1], time: null }], undefined],
      ['wave.events[1].time', 1, /\bafter\b/i, rotate, [{ ...event, time: 2 }, event]],
    ] satisfies [string, number | null, RegExp, Parameters<typeof read>[0], Parameters<typeof read>[1]][]) {
      let findings;
      try {
        findings = read(keys, events).findings;
      } catch (err) {
        if (!(err instanceof IngestSpecRefused)) throw err;
        findings = err.findings;
      }
      const blockers = findings.filter((finding) => finding.kind === 'blocker');
      if (!blockers.some((finding) => finding.code === 'TIMELINE_FIELD' && finding.where === where
        && required.test(finding.detail) && finding.detail.match(/-?\d+(?:\.\d+)?|\bnull\b/g)?.includes(String(found)))) {
        faults.push(`expected TIMELINE_FIELD at ${where} for ${found} with ${required.source}, got ${JSON.stringify(blockers)}`);
      }
    }
    say('IG103_INGEST_VALIDATES_TIMELINE_KEY_TIMES', faults.length === 0,
      faults.length ? faults.join('\n          ') : 'four malformed timelines were refused, omitted first time and simultaneous events were carried',
      'issue #1897 covers malformed key times that ingest silently carried');
  }

  runSourceBoundaries(say);
  return bad;
}

export { runIngestSuite };
