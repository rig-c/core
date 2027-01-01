import { gateProbe } from '../../support/gate-probe.ts';
import { type ProbeDirs } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { reportCase, probeDetail } from '../../support/report.ts';
import { buildSeriesProbe, writeSeriesProbe, SERIES_COUNT, seriesFrame } from '../../support/series-probe.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { compile } from '../../../src/compile.ts';
import { SKIP_NO_SEQUENCE } from '../../../src/validate.ts';
import {
  Skeleton,
  AnimationState,
  AnimationStateData,
  Physics,
  SkeletonJson,
  AtlasAttachmentLoader,
  TextureAtlas,
  RegionAttachment,
  type TextureAtlasRegion,
  MeshAttachment,
} from '@esotericsoftware/spine-core';
import { join } from 'node:path';
import { checkSequenceFrameNumbers } from './sequence-frame-numbers.ts';

export function checkSeries(): number {
  let bad = 0;
  // --- RF71–RF76: a numbered image series on one attachment (issue #729) ----
  //
  // The rig spec could not say a `sequence` on the branch point, so every case
  // here but RF76 is red-first by construction there: the key was refused as one
  // this compiler does not read, and the motion spec had no family to key it.
  // Each probe is the series probe with one thing changed, so the refusal can
  // only be about that thing — RF73 is the probe unchanged, gating green.
  {
    const refused = (probe: { dirs: ProbeDirs; motionPath: string }): string | null => buildSeriesProbe(probe).message;

    const short = refused(writeSeriesProbe({ sequence: { count: SERIES_COUNT + 1, start: 1, digits: 4 } }));
    const whole = refused(writeSeriesProbe());
    const missingFrame = `sequence frame ${SERIES_COUNT} of ${SERIES_COUNT + 1} (number ${SERIES_COUNT + 1}) is the region "${seriesFrame(SERIES_COUNT)}"`;
    bad += reportCase(
      'RF71_A_SEQUENCE_FRAME_THE_ART_DOES_NOT_HAVE_IS_REFUSED_WITH_ITS_NUMBER_AND_THE_REGION_LOOKED_FOR',
      short !== null && short.includes(missingFrame) && short.includes('the compiler draws no frame in place of another') && whole === null,
      short === null
        ? `a ${SERIES_COUNT + 1}-frame series over ${SERIES_COUNT} frames compiled — the missing one was invented or dropped`
        : `${short}; the same series at count ${SERIES_COUNT} ${whole === null ? 'compiles' : `was ALSO refused: ${whole}`}`,
      'a missing frame is the one fault the compiler can only report, never repair: any frame put in its place is a ' +
        'frame the spec did not name. The loader\'s own miss is `Region not found in atlas: <name> (attachment: ' +
        '<name>)`, which says neither that the region was a frame nor of which series — so the refusal carries the ' +
        'frame number, the count and the region it looked for, and the other half is the positive control',
    );

    const kinds = [
      {
        what: 'a sequence on a boundingbox',
        message: refused(writeSeriesProbe({ type: 'boundingbox', vertexCount: 3, vertices: [0, 0, 8, 0, 0, 8], path: undefined }, null)),
        wants: 'only the 3 kinds that draw a region carry one — region, mesh, linkedmesh',
      },
      { what: 'no count', message: refused(writeSeriesProbe({ sequence: { start: 1, digits: 4 } }, null)), wants: 'states no "count"' },
      {
        what: 'a setup past the end',
        message: refused(writeSeriesProbe({ sequence: { count: SERIES_COUNT, setup: SERIES_COUNT, digits: 4 } }, null)),
        wants: `"sequence".setup is ${SERIES_COUNT}, and a ${SERIES_COUNT}-frame series has frames 0 to ${SERIES_COUNT - 1}`,
      },
      {
        what: 'the runtime\'s field name',
        message: refused(writeSeriesProbe({ sequence: { count: SERIES_COUNT, digits: 4, setupIndex: 1 } }, null)),
        wants: '"setupIndex" (did you mean "setup"?)',
      },
      {
        what: 'an image beside it',
        message: refused(writeSeriesProbe({ image: `${seriesFrame(0)}.png` }, null)),
        wants: 'states "image" beside "sequence"',
      },
      {
        what: 'a fractional start',
        message: refused(writeSeriesProbe({ sequence: { count: SERIES_COUNT, start: 1.5, digits: 4 } }, null)),
        wants: '"sequence".start is 1.5; it is a whole number',
      },
    ];
    const kindProbes = kinds.filter(({ message, wants }) => message === null || !message.includes(wants));
    bad += reportCase(
      'RF72_A_SEQUENCE_THE_PARSER_WOULD_READ_AS_ANOTHER_SERIES_IS_REFUSED_BY_NAME',
      kindProbes.length === 0,
      probeDetail(
        kindProbes.length === 0,
        kindProbes.map(({ what, message, wants }) => `${what} does not say ${JSON.stringify(wants)}: ${message ?? 'it compiled'}`),
        kinds.map(({ what, message }) => `${what}: ${message}`).join('\n          '),
        (count) => `${count} shape(s) not refused as themselves:`,
      ),
      'six files the parser loads without a word, each into a series other than the one written — measured: a ' +
        'block with no count holds no region, `setup: 7` on four frames showed frame 4, and on a boundingbox the ' +
        'key is never read. `setupIndex` is the runtime\'s field and not the file\'s (`getValue(map, "setup", 0)`), ' +
        'so it is the likeliest misspelling and is named as one',
    );

    const green = buildSeriesProbe(writeSeriesProbe({}, [{ t: 0, mode: 'loop', delay: 0.1 }, { t: 0.5, mode: 'pingpong', index: 1, delay: 0.1 }]));
    const skin = green.built === null ? null : (JSON.parse(green.built.skeletonText) as { skins: Array<{ attachments: Record<string, Record<string, unknown>> }> }).skins[0].attachments.glint.glint;
    const keyed = green.built === null ? null : (JSON.parse(green.built.skeletonText) as { animations: Record<string, { attachments?: unknown }> }).animations.spark.attachments;
    // As stated, less what the 4.3 parser reads the same way without it (issue
    // #716): the block's `start: 1`, the first key's `time: 0`, and the second
    // key's `delay`, which is the first key's — the parser's `lastDelay`.
    const wantSkin = { width: 16, height: 16, path: 'glint_', sequence: { count: SERIES_COUNT, digits: 4 } };
    const wantKeys = { default: { glint: { glint: { sequence: [{ mode: 'loop', delay: 0.1 }, { time: 0.5, mode: 'pingpong', index: 1 }] } } } };
    const seqPassed = green.report?.passed.includes('A46_SEQUENCE_ATTACHMENTS_SHOW_THE_FRAME_THE_FILE_STATES') ?? false;
    const samples = Number(green.report?.stats.sequenceSamples ?? 0);
    bad += reportCase(
      'RF73_A_SERIES_AND_ITS_TRACK_ARE_EMITTED_AS_STATED_AND_THE_GATE_POSES_THEM',
      JSON.stringify(skin) === JSON.stringify(wantSkin) &&
        JSON.stringify(keyed) === JSON.stringify(wantKeys) &&
        seqPassed &&
        samples > 0 &&
        (green.report?.failures.length ?? 1) === 0,
      green.message !== null
        ? `refused: ${green.message}`
        : `skin entry ${JSON.stringify(skin)}; attachments timelines ${JSON.stringify(keyed)}; A46 ${seqPassed ? 'PASSED' : 'did not pass'} ` +
          `over ${samples} posed sample(s), ${green.report?.failures.length} failure(s) in the report`,
      'the positive control for the construct, and the emitted shape is the whole of what an emitter can get ' +
        'wrong here without a throw: the size is the frames\' own (all four measure the same), no `setup` or ' +
        '`index` is written where the spec stated none, and the second key\'s `index` is. The sample count is ' +
        'read so that a gate which posed nothing cannot pass for one that posed the series',
    );

    // The delay, measured through the runtime rather than read back: one key at
    // t0, and the frame at t0 + 2.5 delays is the one the arithmetic gives.
    const t0 = 0.2;
    const at = (delay: number): { frame: number; shown: string | null } => {
      const built = buildSeriesProbe(writeSeriesProbe({}, [{ t: t0, mode: 'loop', delay }])).built;
      const time = t0 + 2.5 * 0.1;
      return {
        frame: Math.floor((time - t0) / delay + 0.00001) % SERIES_COUNT,
        shown: built === null ? null : shownRegion(built.skeletonText, built.atlasText, 'spark', 'glint', time),
      };
    };
    const slow = at(0.1);
    const fast = at(0.05);
    bad += reportCase(
      'RF74_A_KEYS_DELAY_IS_THE_TIME_EACH_FRAME_SHOWS_FOR_MEASURED_THROUGH_THE_RUNTIME',
      slow.shown === seriesFrame(slow.frame) && fast.shown === seriesFrame(fast.frame) && slow.frame !== fast.frame,
      `a "loop" key at t=${t0}, posed at t=${t0 + 0.25}: at delay 0.1 the runtime shows ${JSON.stringify(slow.shown)} ` +
        `(frame ${slow.frame} wanted), at delay 0.05 ${JSON.stringify(fast.shown)} (frame ${fast.frame} wanted)`,
      'the delay is the one field whose effect is only visible in time, and a timeline that kept its keys and lost ' +
        'its rate would read back identical to the file. The two delays are chosen to land on different frames at ' +
        'one time, so an emitter that wrote either rate for both is red on one of them',
    );

    const dead = [
      {
        what: 'an attachment with no series',
        message: refused(writeSeriesProbe({ sequence: undefined, path: undefined, image: `${seriesFrame(0)}.png` })),
        wants: 'carries no "sequence" block, so there is no series to step',
      },
      {
        what: 'an index past the end',
        message: refused(writeSeriesProbe({}, [{ t: 0, mode: 'hold', index: SERIES_COUNT }])),
        wants: `index ${SERIES_COUNT} is past the end of a ${SERIES_COUNT}-frame series`,
      },
    ];
    const deadProbes = dead.filter(({ message, wants }) => message === null || !message.includes(wants));
    bad += reportCase(
      'RF75_A_SEQUENCE_TRACK_THE_RUNTIME_WOULD_PLAY_AS_ONE_FRAME_IS_REFUSED_WITH_THE_ATTACHMENT_NAMED',
      deadProbes.length === 0,
      probeDetail(
        deadProbes.length === 0,
        deadProbes.map(({ what, message, wants }) => `${what} does not say ${JSON.stringify(wants)}: ${message ?? 'it compiled'}`),
        dead.map(({ what, message }) => `${what}: ${message}`).join('\n          '),
        (count) => `${count} track(s) not refused as themselves:`,
      ),
      'both need the RIG, which is why they are compile refusals rather than parse ones: the parser gives every ' +
        'region a one-region series (`readSequence(null)`), so a loop keyed on a plain region loads and shows that ' +
        'region at every time (measured), and `Sequence.resolveIndex` clamps an index at the count to the last ' +
        'frame, so the key starts on a frame it does not name',
    );

    const plain = writeProbeRig();
    const plainReport = gateProbe(plain, STATIC_MOTION);
    const plainSkip = plainReport.skipped.find((entry) => entry.assertion === 'A46_SEQUENCE_ATTACHMENTS_SHOW_THE_FRAME_THE_FILE_STATES');
    const plainText = compile({ rigPath: plain.rigPath, motionPath: join(plain.dir, 'probe.motion.json'), outDir: plain.outDir, imagesDir: plain.dir }).skeletonText;
    bad += reportCase(
      'RF76_A_RIG_WITH_NO_SERIES_EMITS_NO_SEQUENCE_AND_THE_GATE_SKIPS_BY_NAME',
      plainSkip?.reason === SKIP_NO_SEQUENCE &&
        !plainReport.passed.includes('A46_SEQUENCE_ATTACHMENTS_SHOW_THE_FRAME_THE_FILE_STATES') &&
        !plainText.includes('"sequence"'),
      `${plainSkip ? `skipped: ${plainSkip.reason}` : 'A46 reported no skip on a rig with no series'}; the emitted ` +
        `skeleton (${plainText.length} B) ${plainText.includes('"sequence"') ? 'CARRIES' : 'carries no'} "sequence" key`,
      'almost every rig is this one, so the two halves are what keep the feature from costing it anything: the ' +
        'emitter writes the key only where a spec states a series (the gallery builds are the same claim measured ' +
        'byte for byte against the branch point), and a gate that passed here would print a green line about a ' +
        'series it never saw, on every build in the repository',
    );
  }

  return bad + checkSequenceFrameNumbers();
}

/** The region the runtime shows on `slot` at `time` of `animation`, stepping the file through spine-core. */
function shownRegion(skeletonText: string, atlasText: string, animation: string, slot: string, time: number): string | null {
  const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(skeletonText);
  const skeleton = new Skeleton(data);
  const state = new AnimationState(new AnimationStateData(data));
  state.setAnimation(0, animation, false);
  skeleton.setupPose();
  skeleton.update(0);
  skeleton.updateWorldTransform(Physics.reset);
  state.update(time);
  state.apply(skeleton);
  const pose = skeleton.findSlot(slot)?.appliedPose;
  const shown = pose?.attachment;
  if (!pose || !(shown instanceof RegionAttachment || shown instanceof MeshAttachment)) return null;
  return (shown.sequence.regions[shown.sequence.resolveIndex(pose)] as TextureAtlasRegion | null)?.name ?? null;
}
