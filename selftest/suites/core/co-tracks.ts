import { type runCl } from './cl.ts';
import { type CoreContext } from './context.ts';
import { checkWalks } from './co-tracks/walks.ts';
import { checkScans } from './co-tracks/scan.ts';
import { checkDrawn } from './co-tracks/drawn.ts';
import { checkLiveTrack } from './co-tracks/live.ts';
import { checkAdjustments } from './co-tracks/adjustments.ts';
import { checkMixing } from './co-tracks/mixing.ts';
import { CoreInputError, readModel } from '../../../src/core/index.ts';
import { openTracks } from '../../../src/core/tracks.ts';
import { Mixer } from '../../../src/core/tracks/mixer.ts';
import { Pose } from '../../../src/core/tracks/pose.ts';
import { FORGED_SPINE_SHA256 } from '../../support/model-document-forgery.ts';

export function runCoTracks(
  { unit, built, say, examplesHole }: CoreContext,
  { clipPair }: ReturnType<typeof runCl>,
): void {

  unit('CO25+CO26', () => {
    const context = { built, say };
    const walks = checkWalks(context, () => {
      if (examplesHole !== null) console.log(`          ⚠️ HOLE: ${examplesHole} — the walk was held on the gallery's rows, the seeded rigs and the forged walks alone`);
    });
    const clipModels = checkScans(context, walks, clipPair);
    checkDrawn(context, clipModels);
    const live = checkLiveTrack(context, walks, clipPair, () => {
      console.log(`          ⚠️ HOLE: ${examplesHole ?? 'no built row keys an event'} — the wrap was held on the seeded population alone`);
    });
    checkAdjustments(live);
    checkMixing(live);
    checkMixerBoundaries(say);
  });
}

function checkMixerBoundaries(say: CoreContext['say']): void {
  const target = (name: string, kind: string, value: number, end = 1) => ({
    name, timelines: [{ name: kind, keys: [{ time: 0, value }, { time: end, value }] }],
  });
  const animation = (name: string, bones: ReturnType<typeof target>[], slots: ReturnType<typeof target>[] = []) => ({
    name, duration: 0, bones, slots, attachments: [], drawOrder: [], events: [],
    constraints: { ik: [], transform: [], path: [], physics: [], slider: [] },
  });
  const doc = readModel(JSON.stringify({
    spec: 'rigc-compiled/1', referenceScale: 100,
    bones: [{ name: 'root' }], slots: [{ name: 'slot', bone: 'root', setup: null }],
    skins: [{ name: 'default', bones: [], constraints: {}, attachments: {} }], constraints: [], events: [],
    animations: [
      animation('loop', [target('root', 'translatex', 4)]),
      animation('follow', [target('root', 'translatex', 10)]),
      animation('wideX', [target('root', 'translatex', Number.MAX_VALUE)]),
      animation('wideAlpha', [], [target('slot', 'alpha', Number.MAX_VALUE)]),
      animation('wide', [target('root', 'translatex', 4, Number.MAX_VALUE)]),
      animation('duplicate', [target('root', 'translatex', 4), target('root', 'translatey', 7)],
        [target('slot', 'alpha', 0.25), { name: 'slot', timelines: [] }]),
    ],
    images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [],
    deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
  }), 'the live mixer boundary probe');
  const loop = { loop: true, mixDuration: 0 };
  const tracks = () => openTracks(doc, { reset: 'animation' });
  const refusal = (f: () => unknown): string => {
    try {
      f();
      return 'returned';
    } catch (err) {
      return err instanceof CoreInputError ? err.message : String(err);
    }
  };

  const overflow = tracks();
  overflow.setAnimation(0, 'loop', loop);
  overflow.start();
  const finite = overflow.step(1e308);
  const overflowWhy = refusal(() => overflow.step(1e308));
  const afterOverflow = refusal(() => overflow.step(0));
  const wide = tracks();
  const wideWhy = refusal(() => wide.setAnimation(0, 'wide', loop));
  const cycles = 2 ** 31;
  const late = tracks();
  late.setAnimation(0, 'loop', loop);
  late.start();
  const wrapped = late.step(cycles + 0.25);
  const queueWhy = refusal(() => late.addAnimation(0, 'follow', { ...loop, delay: 0 }));
  late.addAnimation(0, 'follow', { ...loop, delay: cycles + 1 });
  late.step(0.75);
  const beforeExplicit = late.current(0)?.animation;
  late.step(0.25);
  const afterExplicit = late.current(0)?.animation;
  const edge = tracks();
  edge.setAnimation(0, 'loop', loop);
  edge.start();
  edge.step(cycles - 0.25);
  edge.addAnimation(0, 'follow', { ...loop, delay: 0 });
  edge.step(0.25);
  const beforeRelative = edge.current(0)?.animation;
  edge.step(0.25);
  const afterRelative = edge.current(0)?.animation;
  // Seed a finite internal accumulator to isolate the mixTime sum. The public
  // calls above are the controls for inputs a player can actually supply.
  const mix = new Mixer(doc, {});
  mix.setAnimation(0, mix.animation('loop'), true);
  const mixing = mix.setAnimation(0, mix.animation('follow'), true);
  mixing.mixDuration = Number.MAX_VALUE;
  mixing.mixTime = 1e308;
  const mixWhy = refusal(() => mix.update(1e308));
  say(
    'CO72_LIVE_TRACKS_REFUSE_NONFINITE_TIMING_AND_QUEUE_CYCLE_OVERFLOW_BY_NAME',
    Number.isFinite(finite.animationTime) && overflowWhy.startsWith('the live tracks\' track 0, animation "loop": trackTime is Infinity') &&
      afterOverflow.startsWith('the live tracks were refused at step 2') && wideWhy.startsWith('animation "wide" has live track duration Infinity') && wide.current(0) === null &&
      mixWhy.startsWith('the live tracks\' track 0, animation "follow": mixTime is Infinity') &&
      wrapped.animationTime === 0.25 && queueWhy.startsWith('animation "loop" cannot compute a relative live track queue delay') &&
      queueWhy.includes(`cycle index below ${cycles}`) && beforeExplicit === 'loop' && afterExplicit === 'follow' &&
      beforeRelative === 'loop' && afterRelative === 'follow',
    `finite step ${finite.animationTime}, accumulated time ${overflowWhy}, next call ${afterOverflow}, duration ${wideWhy}, wrap ${wrapped.animationTime}, queue ${queueWhy}, explicit ${beforeExplicit} → ${afterExplicit}, last signed cycle ${beforeRelative} → ${afterRelative}, isolated mix accumulator ${mixWhy}`,
    'finite public steps can overflow accumulated time, finite key times can round to infinity, and a relative queue delay must not wrap its signed cycle counter',
  );

  const empty = tracks();
  empty.start();
  empty.step(1e308);
  const elapsed = refusal(() => empty.step(1e308));
  const channels = ['wideX', 'wideAlpha'].map((name) => refusal(() => wide.setAnimation(0, name, loop)));
  say(
    'CO75_LIVE_TRACKS_REFUSE_CLOCK_AND_CHANNEL_OVERFLOW_WITHOUT_A_POSED_ENTRY',
    elapsed.includes('elapsed time is Infinity') && channels[0].includes('bone target "root" translatex') &&
      channels[1].includes('colour target "slot" alpha') && channels.every((s) => s.includes('stores as Infinity')) && wide.current(0) === null,
    [elapsed, ...channels].join('; '),
    'an empty mixer still advances its clock, and finite inputs can overflow before a bone or colour channel is sampled',
  );

  const duplicate = tracks();
  duplicate.setAnimation(0, 'duplicate', loop);
  const { bones: [bone], slots: [slot] } = duplicate.start();
  say(
    'CO73_THE_MIXER_USES_THE_LAST_RECORD_FOR_DUPLICATE_TRACK_TARGETS',
    bone.worldX === 0 && bone.worldY === 7 && slot[5] === 1,
    `duplicate bone x ${bone.worldX}, y ${bone.worldY}, duplicate slot alpha ${slot[5]} with an empty last target`,
    'RP29 allows duplicate targets, and an earlier target must not contribute channels absent from the last record on a track',
  );

  const sparse = new Mixer(doc, {});
  sparse.setAnimation(65_536, sparse.animation('follow'), true).alpha = 0.5;
  sparse.setAnimation(2, sparse.animation('loop'), true);
  sparse.update(0.25);
  const pose = new Pose(doc, {});
  const base = sparse.apply(pose);
  const stored = Object.keys(sparse.tracks).length;
  say(
    'CO74_SPARSE_MIXER_TRACKS_APPLY_IN_INDEX_ORDER_WITHOUT_FILLING_GAPS',
    stored === 2 && base === 0 && pose.bones[0].x === 7,
    `tracks 2 and 65536 occupy ${stored} array indices, track 0 time ${base}, blended x ${pose.bones[0].x}`,
    'a legal high track index should keep its layering order without allocating or stepping the empty indices below it',
  );
}
