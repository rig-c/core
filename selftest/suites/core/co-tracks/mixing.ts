import { FORGED_SPINE_SHA256 } from '../../../support/model-document-forgery.ts';
import { floorProbes } from '../../../support/floor-probes.ts';
import { probeDetail } from '../../../support/report.ts';
import { seededRandom } from '../../../support/seeded-draws.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AnimationState,
  AnimationStateData,
  MeshAttachment,
  Physics,
  RegionAttachment,
  Skeleton,
  type SkeletonData,
} from '@esotericsoftware/spine-core';
import { UNSTATED_REFERENCE_SCALE } from '../../../../src/emit_spine.ts';
import { MODEL_DOCUMENT_FILE } from '../../../../src/model.ts';
import { loadOracleData } from '../../../../tools/pose_oracle.ts';
import { CoreInputError, readModel, type CompiledDocument } from '../../../../src/core/index.ts';
import { noSkinView } from '../../../../src/render_core.ts';
import { type RawPose, type RawReset } from '../../../../src/core/raw.ts';
import { openTrack, type TrackOptions } from '../../../../src/core/track.ts';
import { mixPropertyOrder, openTracks, type TracksPlant } from '../../../../src/core/tracks.ts';
import { type LiveTrack } from './live.ts';

export function checkMixing({ exactly, builtGreen, say }: LiveTrack): void {
  // --- CO51: the live tracks set, queue, mix and empty several tracks as spine-core's AnimationState does --
  //
  // Issue #1336 (a). Spine-core 4.3.13: one `AnimationState` driven by a script of calls — `setAnimation` with `entry.mixDuration`,
  // `addAnimation` with `setMixDuration(mix, delay)`, `setEmptyAnimation`, `addEmptyAnimation` — made between steps, pose 0 as CO47 and
  // CO50 take it, then per step `update(dt)`, `setupPoseBones()`, `apply`, `Skeleton.update(dt)`, the player's write on `Bone.pose`,
  // `updateWorldTransform(Physics.update)`; the same calls on `openTracks` and the same write through its `adjust`. Held at tolerance 0:
  // every bone's world transform, every drawn attachment's world vertices, every slot's attachment and colour, the draw order and the
  // events in the listener's order. The script is the consumer's four shapes on roles chosen by structure — the pair of animations
  // keying the most properties in common is the pose replaced on track 1 (held past its end, then mixed over 0.2 s, then mixed back
  // before the first mix ends, so three entries chain) and the one-shot on track 2 (set with mix 0, then `addEmptyAnimation(2, 0.2, 0)`),
  // the animation keying least in common with them loops on track 0 (later emptied over 0.25 s and queued again, and a looping one-shot
  // queued on track 2 and emptied at its next completion); the adjustment writes the bone those animations key most. Subjects: every
  // gallery row whose animations the tracks accept, and an event probe whose three animations fire events (no gallery row keys one).
  //
  // The oracle's reset is CO50's: the skeleton's bones brought back to the setup pose before each `apply`. Measured, and held: with no
  // adjustment, spine-core with no reset at all agrees on every walk — `AnimationState` writes back every property it keyed, across
  // mixes, holds, empties and the queue — so the reset matters only for the player's own write on a channel no entry keys, which
  // without it carries and compounds (red on every walk); `setupPose()`, which resets the slots too, agrees as well. Each reading the
  // brief or the runtime's source could suggest and the measurement rejects is planted (`TracksPlant`) and read red by the oracle:
  // the mix reversed, the tracks above 0 mixed from the setup pose, the hold faded, a queued delay read as "now", and an entry mixing
  // out firing its events until the mix passes one half. Then the positive control — a state with only track 0 set, no mix, equal to
  // `openTrack` on the same animation, every field, bit for bit — and the refusals.
  {
    const probes: string[] = [];
    const TRACK_STEPS = 220;
    type Flat = { bones: Array<[string, number[]]>; drawn: Array<[string, string, number[]]>; slots: Array<[string, string | null, number[], number[] | null]>; order: string[]; events: string[] };
    const flatCore = (p: RawPose): Flat => ({
      bones: p.bones.map((b): [string, number[]] => [b.name, [b.a, b.b, b.c, b.d, b.worldX, b.worldY]]),
      drawn: p.drawn.map((d): [string, string, number[]] => [d.slot, d.attachment, d.vertices]),
      slots: p.slots.map((r): [string, string | null, number[], number[] | null] => [r[0], r[1], [r[2] ?? Number.NaN, r[3] ?? Number.NaN, r[4] ?? Number.NaN, r[5] ?? Number.NaN], r[6] === null ? null : r[6].map((v) => v ?? Number.NaN)]),
      order: p.drawOrder,
      events: p.events.map((e) => `${e[0]}@${e[1]}/${e[2]}/${e[3]}/${e[4]}`),
    });
    const flatSpine = (sk: Skeleton, events: readonly string[]): Flat => {
      const drawn: Flat['drawn'] = [];
      for (const slot of sk.drawOrder.appliedPose) {
        const att = slot.appliedPose.attachment;
        if (!(att instanceof MeshAttachment) && !(att instanceof RegionAttachment)) continue;
        const world = new Array<number>(att instanceof MeshAttachment ? att.worldVerticesLength : 8).fill(0);
        if (att instanceof MeshAttachment) att.computeWorldVertices(sk, slot, 0, att.worldVerticesLength, world, 0, 2);
        else att.computeWorldVertices(slot, att.getOffsets(slot.appliedPose), world, 0, 2);
        drawn.push([slot.data.name, att.name, world]);
      }
      return {
        bones: sk.bones.map((b): [string, number[]] => [b.data.name, [b.appliedPose.a, b.appliedPose.b, b.appliedPose.c, b.appliedPose.d, b.appliedPose.worldX, b.appliedPose.worldY]]),
        drawn,
        slots: sk.slots.map((s): Flat['slots'][number] => {
          const c = s.appliedPose.color;
          const d = s.appliedPose.darkColor;
          return [s.data.name, s.appliedPose.attachment?.name ?? null, [c.r, c.g, c.b, c.a], d === null ? null : [d.r, d.g, d.b]];
        }),
        order: sk.drawOrder.appliedPose.map((s) => s.data.name),
        events: [...events],
      };
    };
    /** The first pose two walks differ at, by exact double in any block, or −1. */
    const firstOff = (want: readonly Flat[], got: readonly Flat[]): number => {
      if (want.length !== got.length) return Math.min(want.length, got.length);
      return want.findIndex((w, i) => exactly(w) !== exactly(got[i]));
    };
    type Call = { at: number; call: 'set' | 'add' | 'setEmpty' | 'addEmpty'; track: number; animation: string; loop: boolean; mix: number; delay: number };
    /** The script (the comment above): the calls made before step `at` (0 before pose 0), on roles `[base, pose, other pose, one-shot]`. */
    const scriptOf = (base: string, pose: string, other: string, shot: string): Call[] => [
      { at: 0, call: 'set', track: 0, animation: base, loop: true, mix: 0, delay: 0 },
      { at: 0, call: 'set', track: 1, animation: pose, loop: false, mix: 0, delay: 0 },
      { at: 60, call: 'set', track: 1, animation: other, loop: false, mix: 0.2, delay: 0 },
      { at: 64, call: 'set', track: 1, animation: pose, loop: false, mix: 0.2, delay: 0 },
      { at: 80, call: 'set', track: 2, animation: shot, loop: false, mix: 0, delay: 0 },
      { at: 80, call: 'addEmpty', track: 2, animation: '', loop: false, mix: 0.2, delay: 0 },
      { at: 140, call: 'set', track: 1, animation: other, loop: false, mix: 0.2, delay: 0 },
      { at: 150, call: 'add', track: 1, animation: base, loop: true, mix: 0.3, delay: 0 },
      { at: 170, call: 'setEmpty', track: 0, animation: '', loop: false, mix: 0.25, delay: 0 },
      { at: 175, call: 'add', track: 0, animation: base, loop: true, mix: 0.1, delay: 0.05 },
      { at: 185, call: 'add', track: 2, animation: shot, loop: true, mix: 0.1, delay: 0 },
      { at: 195, call: 'addEmpty', track: 2, animation: '', loop: false, mix: 0.1, delay: 0 },
    ];
    type Reading = 'oracle' | 'setup pose' | 'no reset';
    type Coverage = { mixing: number; held: number; chained: number; mixEnds: number; wraps: number; queued: number; emptied: number };
    const spineTracks = (data: SkeletonData, calls: readonly Call[], steps: readonly number[], reset: RawReset, reading: Reading, write: ((sk: Skeleton, k: number) => void) | null, cover?: Coverage): Flat[] => {
      const sk = new Skeleton(data);
      const st = new AnimationState(new AnimationStateData(data));
      let events: string[] = [];
      st.addListener({ event: (_e, ev) => events.push(`${ev.data.name}@${ev.time}/${ev.intValue}/${ev.floatValue}/${ev.stringValue}`) });
      const callsAt = (k: number): boolean => {
        let made = false;
        for (const c of calls) {
          if (c.at !== k) continue;
          made = true;
          if (c.call === 'set') st.setAnimation(c.track, c.animation, c.loop).mixDuration = c.mix;
          else if (c.call === 'add') st.addAnimation(c.track, c.animation, c.loop, c.delay).setMixDuration(c.mix, c.delay);
          else if (c.call === 'setEmpty') st.setEmptyAnimation(c.track, c.mix);
          else st.addEmptyAnimation(c.track, c.mix, c.delay);
        }
        return made;
      };
      callsAt(0);
      sk.setupPose();
      if (reset === 'animation') {
        st.apply(sk);
        write?.(sk, 0);
      }
      sk.update(0);
      sk.updateWorldTransform(Physics.reset);
      const out = [flatSpine(sk, events)];
      const mixBefore = new Map<object, number>();
      steps.forEach((dt, i) => {
        events = [];
        const made = callsAt(i + 1);
        const before = st.tracks.map((e) => e);
        const baseTime = st.tracks[0]?.getAnimationTime() ?? null;
        for (const e of st.tracks) for (let m = e; m !== null && m !== undefined; m = m.mixingFrom) mixBefore.set(m, m.mixTime);
        st.update(dt);
        if (cover !== undefined) {
          if (st.tracks.some((e) => e?.mixingFrom !== null && e?.mixingFrom !== undefined)) cover.mixing++;
          if (st.tracks.some((e) => e?.mixingFrom?.mixingFrom !== null && e?.mixingFrom?.mixingFrom !== undefined)) cover.chained++;
          if (st.tracks.some((e) => { for (let m = e?.mixingFrom ?? null; m !== null; m = m.mixingFrom) if (m.timelineMode.some((x) => (x & 4) !== 0)) return true; return false; })) cover.held++;
          if (st.tracks.some((e) => e !== null && e.mixDuration > 0 && (mixBefore.get(e) ?? 0) < e.mixDuration && e.mixTime >= e.mixDuration)) cover.mixEnds++;
          const t0 = st.tracks[0];
          if (t0 !== null && t0 !== undefined && t0 === before[0] && baseTime !== null && t0.loop && t0.getAnimationTime() < baseTime) cover.wraps++;
          if (!made && st.tracks.some((e, k) => e !== null && e !== undefined && before[k] !== null && before[k] !== undefined && e !== before[k])) cover.queued++;
          if (st.tracks.some((e, k) => (e === null || e === undefined) && before[k] !== null && before[k] !== undefined)) cover.emptied++;
        }
        if (reading === 'oracle') sk.setupPoseBones();
        else if (reading === 'setup pose') sk.setupPose();
        st.apply(sk);
        sk.update(dt);
        write?.(sk, i + 1);
        sk.updateWorldTransform(Physics.update);
        out.push(flatSpine(sk, events));
      });
      return out;
    };
    const coreTracks = (doc: CompiledDocument, calls: readonly Call[], steps: readonly number[], reset: RawReset, write: ((locals: Parameters<NonNullable<TrackOptions['adjust']>>[0], k: number) => void) | null, plant: TracksPlant = {}): Flat[] => {
      let k = 0;
      const tracks = openTracks(doc, { reset, ...(write === null ? {} : { adjust: (locals) => write(locals, k) }) }, plant);
      const callsAt = (n: number): void => {
        for (const c of calls) {
          if (c.at !== n) continue;
          if (c.call === 'set') tracks.setAnimation(c.track, c.animation, { loop: c.loop, mixDuration: c.mix });
          else if (c.call === 'add') tracks.addAnimation(c.track, c.animation, { loop: c.loop, mixDuration: c.mix, delay: c.delay });
          else if (c.call === 'setEmpty') tracks.setEmptyAnimation(c.track, c.mix);
          else tracks.addEmptyAnimation(c.track, c.mix, c.delay);
        }
      };
      callsAt(0);
      const out = [flatCore(tracks.start())];
      steps.forEach((dt, i) => {
        callsAt(i + 1);
        k = i + 1;
        out.push(flatCore(tracks.step(dt)));
      });
      return out;
    };
    // The event probe: three animations on a three-bone chain firing events — one keyed every 0.05 s, so that an entry replaced early
    // mixes out across keys in the first half of its mix, where the rejected reading would fire them.
    const eventProbe = (): { data: SkeletonData; doc: CompiledDocument } => {
      const bones = [{ name: 'root' }, { name: 'b1', parent: 'root', length: 10 }, { name: 'b2', parent: 'b1', length: 10, x: 10 }];
      const anims: Array<{ name: string; keyed: Record<string, Array<{ time: number; value: number }>>; events: Array<{ time: number; name: string; int?: number }> }> = [
        { name: 'base', keyed: { b1: [{ time: 0, value: 0 }, { time: 1, value: 90 }] }, events: [{ time: 0, name: 'e' }, { time: 0.15, name: 'g' }, { time: 0.5, name: 'f', int: 3 }, { time: 1, name: 'e' }] },
        { name: 'pose', keyed: { b1: [{ time: 0, value: 30 }, { time: 0.5, value: -40 }], b2: [{ time: 0, value: 10 }, { time: 0.5, value: 70 }] }, events: [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5].map((time) => ({ time, name: 'g' })) },
        { name: 'shot', keyed: { b2: [{ time: 0.1, value: -20 }, { time: 0.8, value: 45 }] }, events: [{ time: 0, name: 'h' }, { time: 0.4, name: 'h' }, { time: 0.8, name: 'f' }] },
      ];
      const spineAnims: Record<string, unknown> = {};
      for (const a of anims) spineAnims[a.name] = { bones: Object.fromEntries(Object.entries(a.keyed).map(([b, keys]) => [b, { rotate: keys }])), events: a.events };
      const spineText = JSON.stringify({ skeleton: { spine: '4.3.13' }, bones, slots: [], skins: [{ name: 'default', attachments: {} }], events: { e: {}, f: {}, g: {}, h: {} }, animations: spineAnims });
      const modelText = JSON.stringify({
        spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE, bones, slots: [], skins: [{ name: 'default', bones: [], constraints: {}, attachments: {} }], constraints: [],
        events: [{ name: 'e' }, { name: 'f' }, { name: 'g' }, { name: 'h' }],
        animations: anims.map((a) => ({ name: a.name, duration: 0, bones: Object.entries(a.keyed).map(([b, keys]) => ({ name: b, timelines: [{ name: 'rotate', keys }] })), slots: [], constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, attachments: [], drawOrder: [], events: a.events })),
        images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
      });
      return { data: loadOracleData(spineText, '', 'the tracks event probe'), doc: readModel(modelText, 'the tracks event probe') };
    };
    type Subject = { label: string; data: SkeletonData; doc: CompiledDocument };
    const subjects: Subject[] = [];
    const refusedRows: string[] = [];
    for (const b of builtGreen.filter((r) => r.name.startsWith('gallery/'))) {
      const doc = noSkinView(readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8'), b.name));
      const refused = doc.animations.filter((a) => {
        try {
          mixPropertyOrder(doc, a.name);
          return false;
        } catch (err) {
          if (err instanceof CoreInputError) return true;
          throw err;
        }
      });
      if (refused.length > 0) {
        refusedRows.push(`${b.name} (${refused.map((a) => `"${a.name}"`).join(', ')})`);
        continue;
      }
      subjects.push({ label: b.name, data: loadOracleData(readFileSync(join(b.out, 'skeleton.json'), 'utf8'), readFileSync(join(b.out, 'skeleton.atlas'), 'utf8'), b.name), doc });
    }
    const probe = eventProbe();
    subjects.push({ label: 'the event probe', ...probe });
    /** Spine-core's property ids by name, as the state spells them (a deform's record id dropped: the runtime's is an object id). */
    const PROPERTY_NAMES = ['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearX', 'shearY', 'inherit', 'rgb', 'alpha', 'rgb2', 'attachment', 'deform', 'event'];
    const spineOrder = (doc: CompiledDocument, data: SkeletonData, name: string): string => (data.findAnimation(name)?.timelines ?? []).map((t) => t.propertyIds.map((id) => {
      const [p, i] = id.split('|');
      const property = PROPERTY_NAMES[Number(p)] ?? `?${p}`;
      if (property === 'event') return 'event';
      return `${property}|${Number(p) <= 7 ? doc.bones[Number(i)]?.name : doc.slots[Number(i)]?.name}`;
    }).join(',')).join(' ');
    const coreOrder = (doc: CompiledDocument, name: string): string => mixPropertyOrder(doc, name).map((ids) => ids.map((id) => (id.startsWith('deform|') ? id.split('|').slice(0, 2).join('|') : id)).join(',')).join(' ');
    const PLANTS: Array<[string, TracksPlant]> = [
      ['the mix reversed', { mixReversed: true }],
      ['the tracks above 0 mixed from the setup pose', { higherTracksFromSetup: true }],
      ['the hold faded', { holdFaded: true }],
      ['a queued delay read as now', { queueDelayNow: true }],
      ['an entry mixing out firing its events below half the mix', { eventsUntilHalfMix: true }],
    ];
    const cover: Coverage = { mixing: 0, held: 0, chained: 0, mixEnds: 0, wraps: 0, queued: 0, emptied: 0 };
    const tally = { walks: 0, poses: 0, events: 0, orders: 0, setupPoseEqual: 0, bareEqual: 0, carriedRed: 0, control: 0, controlPoses: 0, refusals: 0 };
    const plantRed = PLANTS.map(() => 0);
    const roles: string[] = [];
    const rnd = seededRandom(133651);
    const MIXED = [1 / 60, 1 / 30, 1 / 24, 0];
    for (const s of subjects) {
      const names = s.doc.animations.map((a) => a.name);
      for (const name of names) {
        tally.orders++;
        if (spineOrder(s.doc, s.data, name) !== coreOrder(s.doc, name)) probes.push(`${s.label} "${name}": the state applies its timelines' properties in the order [${coreOrder(s.doc, name)}], spine-core's Animation.timelines in [${spineOrder(s.doc, s.data, name)}]`);
      }
      // The roles, by structure: the pair keying the most properties in common, and the animation keying least in common with them.
      const props = new Map(names.map((n) => [n, new Set(mixPropertyOrder(s.doc, n).flat().filter((id) => id !== 'event'))]));
      const shared = (x: string, y: string): number => [...(props.get(x) ?? [])].filter((p) => props.get(y)?.has(p)).length;
      let pair: [string, string] = [names[0], names[1 % names.length]];
      let most = -1;
      for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) if (shared(names[i], names[j]) > most) [most, pair] = [shared(names[i], names[j]), [names[i], names[j]]];
      if (most < 0) most = shared(pair[0], pair[1]);
      const rest = names.filter((n) => !pair.includes(n)).sort((x, y) => shared(x, pair[0]) + shared(x, pair[1]) - shared(y, pair[0]) - shared(y, pair[1]));
      const base = rest[0] ?? pair[0];
      const calls = scriptOf(base, pair[0], pair[1], pair[0]);
      // The adjusted bone: the one the role animations key most, so the write lands on mixed locals.
      const keyedBy = new Map<string, number>();
      for (const n of new Set([base, ...pair])) for (const id of props.get(n) ?? []) {
        const [p, target] = id.split('|');
        if (['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearX', 'shearY'].includes(p)) keyedBy.set(target, (keyedBy.get(target) ?? 0) + 1);
      }
      const bone = s.doc.bones.map((b) => b.name).sort((x, y) => (keyedBy.get(y) ?? 0) - (keyedBy.get(x) ?? 0))[0];
      roles.push(`${s.label}: "${base}" looping on track 0, "${pair[0]}" and "${pair[1]}" (${most} propert${most === 1 ? 'y' : 'ies'} in common) on tracks 1 and 2, the write on "${bone}"`);
      const factorAt = (k: number): number => 1 + 0.3 * Math.sin(k + 1);
      const spineWrite = (sk: Skeleton, k: number): void => {
        const b = sk.findBone(bone);
        if (b === null) throw new Error(`spine-core has no bone "${bone}"`);
        b.pose.scaleY *= factorAt(k);
        b.pose.rotation += 5 * factorAt(k);
      };
      const coreWrite = (locals: Parameters<NonNullable<TrackOptions['adjust']>>[0], k: number): void => {
        const l = locals.bone(bone);
        l.scaleY *= factorAt(k);
        l.rotation += 5 * factorAt(k);
      };
      const steps = Array.from({ length: TRACK_STEPS }, () => (rnd() < 0.2 ? rnd() * 0.08 : MIXED[Math.floor(rnd() * MIXED.length)]));
      for (const reset of ['animation', 'setup'] as const) {
        tally.walks++;
        const where = `${s.label}, reset at the ${reset}`;
        const want = spineTracks(s.data, calls, steps, reset, 'oracle', spineWrite, cover);
        const got = coreTracks(s.doc, calls, steps, reset, coreWrite);
        tally.poses += got.length;
        tally.events += got.reduce((n, p) => n + p.events.length, 0);
        const off = firstOff(want, got);
        if (off >= 0) probes.push(`${where}: pose ${off} differs from spine-core's AnimationState under the same calls, steps and write`);
        if (firstOff(spineTracks(s.data, calls, steps, reset, 'setup pose', spineWrite), got) < 0) tally.setupPoseEqual++;
        else probes.push(`${where}: with setupPose() in place of setupPoseBones() before each apply, spine-core no longer agrees`);
        const bare = coreTracks(s.doc, calls, steps, reset, null);
        if (firstOff(spineTracks(s.data, calls, steps, reset, 'no reset', null), bare) < 0) tally.bareEqual++;
        else probes.push(`${where}: with no adjustment and no reset before each apply, spine-core no longer agrees — AnimationState left a property it keyed unwritten`);
        if (firstOff(spineTracks(s.data, calls, steps, reset, 'no reset', spineWrite), got) >= 0) tally.carriedRed++;
        PLANTS.forEach(([, plant], k) => {
          if (firstOff(want, coreTracks(s.doc, calls, steps, reset, coreWrite, plant)) >= 0) plantRed[k]++;
        });
        // The positive control: only track 0 set, no mix — the single live track on the same animation, every field, bit for bit.
        for (const loop of [true, false]) {
          const state = openTracks(s.doc, { reset });
          state.setAnimation(0, base, { loop, mixDuration: 0 });
          const single = openTrack(s.doc, base, { loop, reset });
          let controlOff = exactly(state.start()) === exactly(single.first) ? -1 : 0;
          steps.forEach((dt, i) => {
            const a = state.step(dt);
            const b = single.step(dt);
            if (controlOff < 0 && exactly(a) !== exactly(b)) controlOff = i + 1;
          });
          tally.control++;
          tally.controlPoses += steps.length + 1;
          if (controlOff >= 0) probes.push(`${where}: track 0 alone on "${base}" (${loop ? 'looping' : 'held'}) differs from openTrack at pose ${controlOff}`);
        }
      }
    }
    // The refusals, each by name, on the first subject.
    const refusal = (f: () => unknown): string => {
      try {
        f();
        return '';
      } catch (err) {
        if (err instanceof CoreInputError) return err.message;
        throw err;
      }
    };
    const first = subjects[0];
    if (first !== undefined) {
      const name = first.doc.animations[0].name;
      const fresh = (): ReturnType<typeof openTracks> => openTracks(first.doc, { reset: 'setup' });
      const expect = (label: string, got: string, mustSay: string): void => {
        if (got.includes(mustSay)) tally.refusals++;
        else probes.push(`${label}: refused ${JSON.stringify(got)}, not naming ${JSON.stringify(mustSay)}`);
      };
      expect('an unknown animation', refusal(() => fresh().setAnimation(0, '__nope', { loop: true, mixDuration: 0 })), 'animation "__nope" is not one of this document\'s');
      expect('a queued unknown animation', refusal(() => fresh().addAnimation(1, '__nope', { loop: true, mixDuration: 0, delay: 0 })), 'animation "__nope" is not one of this document\'s');
      expect('a track outside the array', refusal(() => fresh().current(2 ** 32 - 1)), 'current names track 4294967295, above the last array index 4294967294');
      expect('a negative track', refusal(() => fresh().setAnimation(-1, name, { loop: true, mixDuration: 0 })), 'names track -1, not a whole number at or above 0');
      expect('a fractional track', refusal(() => fresh().setEmptyAnimation(1.5, 0)), 'names track 1.5, not a whole number at or above 0');
      expect('a non-finite mix', refusal(() => fresh().setAnimation(0, name, { loop: true, mixDuration: Number.POSITIVE_INFINITY })), 'mixDuration is Infinity, not a finite time at or above 0');
      expect('a negative mix', refusal(() => fresh().addEmptyAnimation(0, -0.1, 0)), 'mixDuration is -0.1, not a finite time at or above 0');
      expect('a non-finite delay', refusal(() => fresh().addAnimation(0, name, { loop: false, mixDuration: 0, delay: Number.NaN })), 'delay is NaN, not a finite number');
      expect('a loop that is not a boolean', refusal(() => fresh().setAnimation(0, name, { mixDuration: 0 } as unknown as { loop: boolean; mixDuration: number })), 'options.loop is undefined, not true or false');
      expect('a reset that is neither', refusal(() => openTracks(first.doc, { reset: 'never' as RawReset })), 'options.reset is "never"');
      expect('a step before start', refusal(() => fresh().step(1 / 60)), 'step 1 comes before start()');
      const twice = fresh();
      twice.start();
      expect('start twice', refusal(() => twice.start()), 'were started already');
      const nan = fresh();
      nan.setAnimation(0, name, { loop: true, mixDuration: 0 });
      nan.start();
      expect('a step of NaN', refusal(() => nan.step(Number.NaN)), 'step 1 is NaN, not a finite time at or above 0');
      if (refusal(() => nan.step(1 / 60)) !== '') probes.push('after a refused step of NaN, which moves nothing, the next step was refused too');
      // A refusal mid-step — the caller's own adjust throwing on the second step — refuses every later call, naming it.
      let calls = 0;
      const thrown = openTracks(first.doc, { reset: 'setup', adjust: () => { if (++calls === 2) throw new CoreInputError('the player refused'); } });
      thrown.setAnimation(0, name, { loop: true, mixDuration: 0 });
      thrown.start();
      thrown.step(1 / 60);
      expect('the adjust refusing mid-step', refusal(() => thrown.step(1 / 30)), 'the player refused');
      expect('a step after a mid-step refusal', refusal(() => thrown.step(1 / 60)), 'refused at step 2 (the player refused)');
      expect('a call after a mid-step refusal', refusal(() => thrown.setEmptyAnimation(0, 0.2)), 'refused at step 2 (the player refused)');
    }
    // An animation keying what the state does not mix, on the gallery row whose animations key constraint timelines.
    const walkRow = builtGreen.find((b) => b.name === 'gallery/walk');
    if (walkRow !== undefined) {
      const doc = noSkinView(readModel(readFileSync(join(walkRow.out, MODEL_DOCUMENT_FILE), 'utf8'), walkRow.name));
      const keyed = doc.animations.find((a) => a.constraints.ik.length > 0);
      const why = keyed === undefined ? '' : refusal(() => openTracks(doc, { reset: 'setup' }).setAnimation(0, keyed.name, { loop: true, mixDuration: 0 }));
      if (why.includes('keys ik constraint timelines, which the live tracks do not mix')) tally.refusals++;
      else probes.push(`gallery/walk's ik-keying animation: refused ${JSON.stringify(why)}`);
    } else probes.push('gallery/walk was not built, so the refusal of an animation keying constraint timelines was not read');
    probes.push(
      ...floorProbes(
        [
          [subjects.length, 2, `${subjects.length} subject(s)`],
          [tally.poses, 2 * subjects.length * (TRACK_STEPS + 1), `${tally.poses} pose(s) held`],
          [tally.events, 1, `${tally.events} event(s) fired`],
          [cover.mixing, 1, `${cover.mixing} step(s) with an entry mixing out`],
          [cover.held, 1, `${cover.held} step(s) with a held timeline mixing out`],
          [cover.chained, 1, `${cover.chained} step(s) with three entries chained`],
          [cover.mixEnds, 1, `${cover.mixEnds} step(s) across a mix's end`],
          [cover.wraps, 1, `${cover.wraps} step(s) across track 0's wrap`],
          [cover.queued, 1, `${cover.queued} step(s) starting a queued entry`],
          [cover.emptied, 1, `${cover.emptied} step(s) emptying a track`],
          [tally.carriedRed, tally.walks, `${tally.carriedRed} of ${tally.walks} walk(s) red with the write carried (no reset)`],
          ...PLANTS.map(([label], k): [number, number, string] => [plantRed[k], 1, `${plantRed[k]} walk(s) red with ${label}`]),
          [tally.refusals, 17, `${tally.refusals} of 17 refusal(s) by name`],
        ],
        'so the live tracks were not held where they decide',
      ),
    );
    const ok = probes.length === 0;
    say(
      'CO51_THE_LIVE_TRACKS_SET_QUEUE_MIX_AND_EMPTY_SEVERAL_TRACKS_AS_SPINE_CORES_ANIMATIONSTATE_DOES_AND_EACH_REJECTED_READING_IS_RED',
      ok,
      probeDetail(
        ok,
        probes.slice(0, 12),
        `${subjects.length} subject(s) — ${roles.join('; ')}; refused whole: ${refusedRows.length === 0 ? 'none' : refusedRows.join(', ')} — ${tally.walks} walk(s) of ${TRACK_STEPS} seeded mixed step(s) under both resets: ${tally.poses} pose(s) equal to spine-core's AnimationState at tolerance 0 in every bone's world transform, drawn vertex, slot attachment and colour, the draw order and ${tally.events} event(s); ` +
          `covered — ${cover.mixing} step(s) mixing out, ${cover.held} holding, ${cover.chained} with three entries chained, ${cover.mixEnds} across a mix's end, ${cover.wraps} across track 0's wrap, ${cover.queued} starting a queued entry, ${cover.emptied} emptying a track; ${tally.orders} animation(s)' timelines in spine-core's order; ` +
          `the oracle's reset — setupPose() agreed on ${tally.setupPoseEqual} of ${tally.walks}, no reset with no adjustment on ${tally.bareEqual} of ${tally.walks}, the write carried with no reset red on ${tally.carriedRed} of ${tally.walks}; ` +
          `rejected — ${PLANTS.map(([label], k) => `${label} red on ${plantRed[k]} of ${tally.walks}`).join(', ')}; track 0 alone equal to openTrack on ${tally.control} walk(s), ${tally.controlPoses} pose(s), every field, bit for bit; ${tally.refusals} refusal(s) by name`,
      ),
      'issue #1336: a player composes a character on several tracks — a looping base, a pose held and replaced over a mix, a one-shot mixed back out, its own write on the locals — and every pose of that has to be the one spine-core\'s AnimationState poses, or the player migrating from it draws a different picture',
    );

    // --- CO52: an entry's alpha and additive blending on the live tracks, as spine-core's TrackEntry weighs and adds them --
    //
    // Issue #1344. Spine-core 4.3.13 has no `MixBlend` on a track entry: an entry adds when `TrackEntry.additive` is set (the
    // option is named after that field, a boolean), and weighs by `TrackEntry.alpha`, multiplied into the mix (`current.alpha ·
    // mix`, and `from.alpha` and `1 − mix·to.alpha` in `applyMixingFrom`'s hold). One script per subject, the same calls on
    // `AnimationState` (alpha and additive written on the entry the call returns, `getTrack(i).alpha` changed between steps) and on
    // `openTracks` (`MixOptions.alpha`/`additive`, `setAlpha`), held at tolerance 0 as CO51 holds it. Roles by structure: the pair
    // sharing the most bone rotate channels (then the most properties) is the base on track 0 and the layer on track 1 — the
    // one keying more properties layered, so the most timeline kinds are added — and a third animation (else the layer) is a
    // one-shot on track 2. The script: the layer at alpha 0.6 over the looping base, changed to 0.85, 0 and 1 mid-entry, back to
    // 0.6 and mixed out (`setEmptyAnimation`, 0.2 s); the layer set additive, mixing in over 0.2 s, then at alpha 0.6, mixed out
    // and set again additive at 0.85 while the empty mixes; an additive entry replaced by a replacing one and back over 0.2 s; an
    // additive one-shot at alpha 0.6 emptied by `addEmptyAnimation`; track 0 itself at 0.85 and back; a queued entry carrying
    // an alpha; and finally an additive entry on track 0, at alpha 1 (the runtime adds nothing there) and at 0.6. On a subject
    // with an animation keying an attachment, a second script plays it on track 0 and sets it again over itself additive, mixed
    // in over the rest of the walk: measured, in the first script a lower track's or a later entry's retained attachment always
    // decides the slot, so the reading that applies an additive entry's attachments as a plain timeline read green there on
    // every walk — it is read red only where the additive entry is all that keys the slot over the entry mixing out.
    //
    // Subjects: CO51's, and a blend probe (no gallery row keys a pair translate, scale or shear, an inherit or a two-colour
    // timeline, so the probe keys every bone timeline kind and rgba, rgba2 and alpha over setup values that are not the
    // identity). The oracle's reset is `setupPose()` — bones and slots: measured, `setupPoseBones()` alone agrees on every walk
    // but the blend probe's, where the layer's rgba2 at a partial alpha over track 0's rgba mixes the dark colour from what the
    // previous frame left, which carries in a runtime whose slots are not reset; the core poses every frame from the setup pose.
    {
      type BlendCall = { at: number; call: 'set' | 'add' | 'setEmpty' | 'addEmpty' | 'alpha'; track: number; animation: string; loop: boolean; mix: number; delay: number; alpha?: number; additive?: boolean };
      type SpineEntry = ReturnType<AnimationState['setAnimation']>;
      const blendProbes: string[] = [];
      const blendScript = (base: string, layer: string, shot: string): BlendCall[] => {
        const c = (at: number, call: BlendCall['call'], track: number, rest: Partial<BlendCall> = {}): BlendCall => ({ at, call, track, animation: '', loop: false, mix: 0, delay: 0, ...rest });
        return [
          c(0, 'set', 0, { animation: base, loop: true }),
          c(0, 'set', 1, { animation: layer, loop: true, alpha: 0.6 }),
          c(30, 'alpha', 1, { alpha: 0.85 }),
          c(45, 'alpha', 1, { alpha: 0 }),
          c(55, 'alpha', 1, { alpha: 1 }),
          c(58, 'alpha', 1, { alpha: 0.6 }),
          c(60, 'setEmpty', 1, { mix: 0.2 }),
          c(75, 'set', 1, { animation: layer, loop: true, mix: 0.2, additive: true }),
          c(100, 'alpha', 1, { alpha: 0.6 }),
          c(120, 'setEmpty', 1, { mix: 0.2 }),
          c(125, 'set', 1, { animation: layer, loop: true, mix: 0.2, additive: true, alpha: 0.85 }),
          c(140, 'set', 1, { animation: base, loop: true, mix: 0.2, alpha: 0.85 }),
          c(150, 'set', 1, { animation: layer, loop: true, mix: 0.2, additive: true }),
          c(160, 'set', 2, { animation: shot, loop: false, additive: true, alpha: 0.6 }),
          c(160, 'addEmpty', 2, { mix: 0.2 }),
          c(170, 'alpha', 0, { alpha: 0.85 }),
          c(180, 'add', 1, { animation: base, loop: true, mix: 0.3, alpha: 0.6 }),
          c(190, 'alpha', 0, { alpha: 1 }),
          c(195, 'set', 0, { animation: layer, loop: true, mix: 0.2, additive: true }),
          c(205, 'alpha', 0, { alpha: 0.6 }),
        ];
      };
      type BlendCoverage = { alphas: Set<number>; alphaSteps: number; alphaMixingOut: number; addingOverLower: number; additiveMixingIn: number; additiveMixingOut: number; additiveAndAlpha: number; additiveTrack0: number; eventsAtPartialAlpha: number; eventsAtZeroAlpha: number };
      const spineBlend = (data: SkeletonData, calls: readonly BlendCall[], steps: readonly number[], reset: RawReset, bonesOnly: boolean, cover?: BlendCoverage): Flat[] => {
        const sk = new Skeleton(data);
        const st = new AnimationState(new AnimationStateData(data));
        let events: string[] = [];
        st.addListener({
          event: (entry, ev) => {
            events.push(`${ev.data.name}@${ev.time}/${ev.intValue}/${ev.floatValue}/${ev.stringValue}`);
            if (cover !== undefined && entry.alpha === 0) cover.eventsAtZeroAlpha++;
            else if (cover !== undefined && entry.alpha < 1) cover.eventsAtPartialAlpha++;
          },
        });
        const weigh = (e: SpineEntry, c: BlendCall): void => {
          if (c.alpha !== undefined) e.alpha = c.alpha;
          if (c.additive !== undefined) e.additive = c.additive;
        };
        const callsAt = (k: number): void => {
          for (const c of calls) {
            if (c.at !== k) continue;
            if (c.call === 'set') {
              const e = st.setAnimation(c.track, c.animation, c.loop);
              e.mixDuration = c.mix;
              weigh(e, c);
            } else if (c.call === 'add') {
              const e = st.addAnimation(c.track, c.animation, c.loop, c.delay);
              e.setMixDuration(c.mix, c.delay);
              weigh(e, c);
            } else if (c.call === 'setEmpty') st.setEmptyAnimation(c.track, c.mix);
            else if (c.call === 'addEmpty') st.addEmptyAnimation(c.track, c.mix, c.delay);
            else {
              const e = st.getTrack(c.track);
              if (e === null) throw new Error(`spine-core's track ${c.track} plays nothing at step ${k}`);
              e.alpha = c.alpha ?? 1;
            }
          }
        };
        callsAt(0);
        sk.setupPose();
        if (reset === 'animation') st.apply(sk);
        sk.update(0);
        sk.updateWorldTransform(Physics.reset);
        const out = [flatSpine(sk, events)];
        steps.forEach((dt, i) => {
          events = [];
          callsAt(i + 1);
          st.update(dt);
          if (cover !== undefined) {
            const live = st.tracks.filter((e): e is SpineEntry => e !== null && e !== undefined);
            const chain = (e: SpineEntry): SpineEntry[] => {
              const l: SpineEntry[] = [];
              for (let m: SpineEntry | null = e.mixingFrom; m !== null; m = m.mixingFrom) l.push(m);
              return l;
            };
            for (const e of live) if (e.alpha < 1) cover.alphas.add(e.alpha);
            if (live.some((e) => e.alpha < 1)) cover.alphaSteps++;
            if (live.some((e) => chain(e).some((m) => m.alpha < 1))) cover.alphaMixingOut++;
            if (live.some((e) => e.additive && e.timelineMode.some((m) => (m & 3) === 0))) cover.addingOverLower++;
            if (live.some((e) => e.additive && e.mixingFrom !== null)) cover.additiveMixingIn++;
            if (live.some((e) => chain(e).some((m) => m.additive))) cover.additiveMixingOut++;
            if (live.some((e) => e.additive && e.alpha < 1)) cover.additiveAndAlpha++;
            if (st.tracks[0]?.additive === true) cover.additiveTrack0++;
          }
          if (bonesOnly) sk.setupPoseBones();
          else sk.setupPose();
          st.apply(sk);
          sk.update(dt);
          sk.updateWorldTransform(Physics.update);
          out.push(flatSpine(sk, events));
        });
        return out;
      };
      const coreBlend = (doc: CompiledDocument, calls: readonly BlendCall[], steps: readonly number[], reset: RawReset, plant: TracksPlant = {}): Flat[] => {
        const tracks = openTracks(doc, { reset }, plant);
        const weights = (c: BlendCall): { alpha?: number; additive?: boolean } => ({ ...(c.alpha === undefined ? {} : { alpha: c.alpha }), ...(c.additive === undefined ? {} : { additive: c.additive }) });
        const callsAt = (n: number): void => {
          for (const c of calls) {
            if (c.at !== n) continue;
            if (c.call === 'set') tracks.setAnimation(c.track, c.animation, { loop: c.loop, mixDuration: c.mix, ...weights(c) });
            else if (c.call === 'add') tracks.addAnimation(c.track, c.animation, { loop: c.loop, mixDuration: c.mix, delay: c.delay, ...weights(c) });
            else if (c.call === 'setEmpty') tracks.setEmptyAnimation(c.track, c.mix);
            else if (c.call === 'addEmpty') tracks.addEmptyAnimation(c.track, c.mix, c.delay);
            else tracks.setAlpha(c.track, c.alpha ?? 1);
          }
        };
        callsAt(0);
        const out = [flatCore(tracks.start())];
        steps.forEach((dt, i) => {
          callsAt(i + 1);
          out.push(flatCore(tracks.step(dt)));
        });
        return out;
      };
      // The blend probe: every bone timeline kind, an inherit and three colour kinds, over setup values off the identity.
      const blendProbe = (): Subject => {
        const bones = [
          { name: 'root' },
          { name: 'b1', parent: 'root', length: 10, rotation: 10, scaleX: 1.2 },
          { name: 'b2', parent: 'b1', length: 10, x: 10, shearY: 5, scaleY: -0.9 },
          { name: 'b3', parent: 'root', length: 8, x: -10, y: 4, scaleY: 0.8, shearX: -3 },
        ];
        type K = Record<string, number | string>;
        const anims: Array<{ name: string; bones: Record<string, Record<string, K[]>>; slots: Record<string, Record<string, K[]>> }> = [
          {
            name: 'base',
            bones: {
              b1: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 60 }], translate: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 10, y: -5 }] },
              b2: { scale: [{ time: 0, x: 1, y: 1 }, { time: 1, x: 1.5, y: 0.8 }], shear: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 10, y: 5 }] },
              b3: { translatex: [{ time: 0, value: 2 }, { time: 1, value: -6 }], scaley: [{ time: 0, value: 1 }, { time: 1, value: 1.4 }], shearx: [{ time: 0, value: 0 }, { time: 1, value: 12 }] },
            },
            slots: { s1: { rgba: [{ time: 0, color: 'ffffffff' }, { time: 1, color: '80ff40c0' }] } },
          },
          {
            name: 'layer',
            bones: {
              b1: { rotate: [{ time: 0.1, value: -30 }, { time: 0.6, value: 45 }], translate: [{ time: 0, x: 5, y: 5 }, { time: 0.6, x: -5, y: 10 }] },
              b2: { scale: [{ time: 0, x: 0.5, y: 2 }, { time: 0.6, x: -1.2, y: 1.1 }], shear: [{ time: 0.2, x: -8, y: 3 }, { time: 0.6, x: 4, y: -6 }] },
              b3: { translatey: [{ time: 0, value: 3 }, { time: 0.6, value: -3 }], scalex: [{ time: 0, value: 0.7 }, { time: 0.6, value: 1.3 }], sheary: [{ time: 0, value: 5 }, { time: 0.6, value: -5 }], translatex: [{ time: 0.05, value: 4 }, { time: 0.5, value: -2 }], inherit: [{ time: 0, inherit: 'noScale' }, { time: 0.3, inherit: 'normal' }] },
            },
            slots: { s1: { rgba2: [{ time: 0, light: 'ff0000ff', dark: '00ff00' }, { time: 0.6, light: '0000ff80', dark: '404040' }] } },
          },
          {
            name: 'shot',
            bones: { b2: { rotate: [{ time: 0, value: 20 }, { time: 0.8, value: -70 }] }, b3: { rotate: [{ time: 0.1, value: -15 }, { time: 0.7, value: 40 }] } },
            slots: { s1: { alpha: [{ time: 0, value: 1 }, { time: 0.8, value: 0.2 }] } },
          },
        ];
        const spineText = JSON.stringify({ skeleton: { spine: '4.3.13' }, bones, slots: [{ name: 's1', bone: 'b1', color: 'ff8080ff', dark: '102030' }], skins: [{ name: 'default', attachments: {} }], animations: Object.fromEntries(anims.map((a) => [a.name, { bones: a.bones, slots: a.slots }])) });
        const modelText = JSON.stringify({
          spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE, bones, slots: [{ name: 's1', bone: 'b1', setup: null, color: 'ff8080ff', dark: '102030' }], skins: [{ name: 'default', bones: [], constraints: {}, attachments: {} }], constraints: [], events: [],
          animations: anims.map((a) => ({
            name: a.name, duration: 0,
            bones: Object.entries(a.bones).map(([b, tls]) => ({ name: b, timelines: Object.entries(tls).map(([name, keys]) => ({ name, keys })) })),
            slots: Object.entries(a.slots).map(([s, tls]) => ({ name: s, timelines: Object.entries(tls).map(([name, keys]) => ({ name, keys })) })),
            constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, attachments: [], drawOrder: [], events: [],
          })),
          images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
        });
        return { label: 'the blend probe', data: loadOracleData(spineText, '', 'the tracks blend probe'), doc: readModel(modelText, 'the tracks blend probe') };
      };
      const blendSubjects: Subject[] = [...subjects, blendProbe()];
      const BLEND_PLANTS: Array<[string, TracksPlant]> = [
        ['alpha read as 1 − alpha', { alphaInverted: true }],
        ['alpha ignored', { alphaIgnored: true }],
        ['an additive entry applied as a replacing one', { additiveAsReplace: true }],
        ['an additive rotation mixed through the remembered direction', { additiveRotateRemembered: true }],
        ["an additive entry's attachments applied as a plain timeline rather than under the threshold rule", { additiveAttachmentsDirect: true }],
        ['the hold alpha blind to the alpha of the entry mixing in', { holdIgnoresEntryAlpha: true }],
        ['the holds computed as if no entry were additive', { additiveHeld: true }],
        ['an entry below alpha one half keeping no attachment', { attachmentsBelowHalfAlpha: true }],
      ];
      const bc: BlendCoverage = { alphas: new Set(), alphaSteps: 0, alphaMixingOut: 0, addingOverLower: 0, additiveMixingIn: 0, additiveMixingOut: 0, additiveAndAlpha: 0, additiveTrack0: 0, eventsAtPartialAlpha: 0, eventsAtZeroAlpha: 0 };
      const bt = { walks: 0, attachmentWalks: 0, poses: 0, events: 0, sharedRotate: 0, bonesOnlyEqual: 0, control: 0, controlPoses: 0, refusals: 0 };
      const bonesOnlyOff: string[] = [];
      const blendRed = BLEND_PLANTS.map(() => 0);
      const blendRoles: string[] = [];
      const brnd = seededRandom(134452);
      for (const s of blendSubjects) {
        const names = s.doc.animations.map((a) => a.name);
        const props = new Map(names.map((n) => [n, new Set(mixPropertyOrder(s.doc, n).flat().filter((id) => id !== 'event'))]));
        const sharedOf = (x: string, y: string, only?: string): number => [...(props.get(x) ?? [])].filter((p) => props.get(y)?.has(p) === true && (only === undefined || p.startsWith(`${only}|`))).length;
        // The roles, by structure: the pair sharing the most rotate channels, then the most properties; one animation alone pairs with itself.
        let pair: [string, string] = [names[0], names[0]];
        let best: [number, number] = [sharedOf(names[0], names[0], 'rotate'), sharedOf(names[0], names[0])];
        if (names.length > 1) best = [-1, -1];
        for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
          const score: [number, number] = [sharedOf(names[i], names[j], 'rotate'), sharedOf(names[i], names[j])];
          if (score[0] > best[0] || (score[0] === best[0] && score[1] > best[1])) [best, pair] = [score, [names[i], names[j]]];
        }
        const [layer, base] = (props.get(pair[1])?.size ?? 0) > (props.get(pair[0])?.size ?? 0) ? [pair[1], pair[0]] : pair;
        const shot = names.find((n) => n !== base && n !== layer) ?? layer;
        if (best[0] > 0) bt.sharedRotate++;
        blendRoles.push(`${s.label}: "${base}" on track 0, "${layer}" layered on track 1 (${best[0]} rotate channel(s) in common), "${shot}" the one-shot`);
        const steps = Array.from({ length: TRACK_STEPS }, () => (brnd() < 0.2 ? brnd() * 0.08 : MIXED[Math.floor(brnd() * MIXED.length)]));
        // A second script where an animation keys an attachment: it plays on track 0 and is set again over itself, additive, mixed in
        // over the rest of the walk — the one shape where nothing below keeps the slot, so the threshold rule's state decides what shows.
        const scripts: Array<[string, BlendCall[]]> = [['', blendScript(base, layer, shot)]];
        const keyer = names.find((n) => [...(props.get(n) ?? [])].some((p) => p.startsWith('attachment|')));
        if (keyer !== undefined) {
          bt.attachmentWalks += 2;
          scripts.push([`, "${keyer}" mixed into itself additive`, [
            { at: 0, call: 'set', track: 0, animation: keyer, loop: true, mix: 0, delay: 0 },
            { at: 5, call: 'set', track: 0, animation: keyer, loop: true, mix: 1000, delay: 0, additive: true },
          ]]);
        }
        for (const [scriptLabel, calls] of scripts) for (const reset of ['animation', 'setup'] as const) {
          bt.walks++;
          const where = `${s.label}${scriptLabel}, reset at the ${reset}`;
          const want = spineBlend(s.data, calls, steps, reset, false, bc);
          const got = coreBlend(s.doc, calls, steps, reset);
          bt.poses += got.length;
          bt.events += got.reduce((n, p) => n + p.events.length, 0);
          const off = firstOff(want, got);
          if (off >= 0) blendProbes.push(`${where}: pose ${off} differs from spine-core's AnimationState under the same calls, alphas and additive entries`);
          if (firstOff(spineBlend(s.data, calls, steps, reset, true), got) < 0) bt.bonesOnlyEqual++;
          else bonesOnlyOff.push(where);
          BLEND_PLANTS.forEach(([, plant], k) => {
            if (firstOff(want, coreBlend(s.doc, calls, steps, reset, plant)) >= 0) blendRed[k]++;
          });
          // The positive control: CO51's script with alpha 1 and additive false stated on every entry is today's openTracks, bit for bit.
          if (scriptLabel !== '') continue;
          const plainCalls = scriptOf(base, layer, layer, shot);
          const stated = coreBlend(s.doc, plainCalls.map((c): BlendCall => ({ ...c, ...(c.call === 'set' || c.call === 'add' ? { alpha: 1, additive: false } : {}) })), steps, reset);
          const plain = coreTracks(s.doc, plainCalls, steps, reset, null);
          bt.control++;
          bt.controlPoses += plain.length;
          const controlOff = firstOff(plain, stated);
          if (controlOff >= 0) blendProbes.push(`${where}: CO51's script with alpha 1 and additive false stated differs from it unstated at pose ${controlOff}`);
        }
      }
      // The refusals, each by name, on the first subject.
      const firstSubject = blendSubjects[0];
      const anim = firstSubject.doc.animations[0].name;
      const freshTracks = (): ReturnType<typeof openTracks> => openTracks(firstSubject.doc, { reset: 'setup' });
      const expectBlend = (label: string, got: string, mustSay: string): void => {
        if (got.includes(mustSay)) bt.refusals++;
        else blendProbes.push(`${label}: refused ${JSON.stringify(got)}, not naming ${JSON.stringify(mustSay)}`);
      };
      expectBlend('an alpha above 1', refusal(() => freshTracks().setAnimation(0, anim, { loop: true, mixDuration: 0, alpha: 1.5 })), 'setAnimation options.alpha is 1.5, not a number from 0 to 1');
      expectBlend('an alpha below 0', refusal(() => freshTracks().addAnimation(1, anim, { loop: true, mixDuration: 0, delay: 0, alpha: -0.1 })), 'addAnimation options.alpha is -0.1, not a number from 0 to 1');
      expectBlend('an alpha of NaN', refusal(() => freshTracks().setAnimation(0, anim, { loop: true, mixDuration: 0, alpha: Number.NaN })), 'options.alpha is NaN, not a number from 0 to 1');
      expectBlend('an infinite alpha', refusal(() => freshTracks().setAnimation(0, anim, { loop: true, mixDuration: 0, alpha: Number.POSITIVE_INFINITY })), 'options.alpha is Infinity, not a number from 0 to 1');
      expectBlend('a blend named rather than a boolean', refusal(() => freshTracks().setAnimation(0, anim, { loop: true, mixDuration: 0, additive: 'add' as unknown as boolean })), 'options.additive is "add", not true or false');
      expectBlend('setAlpha on a track playing nothing', refusal(() => freshTracks().setAlpha(3, 0.5)), 'setAlpha names track 3, which plays nothing');
      expectBlend('setAlpha out of range', refusal(() => {
        const t = freshTracks();
        t.setAnimation(0, anim, { loop: true, mixDuration: 0 });
        t.setAlpha(0, 2);
      }), 'setAlpha alpha is 2, not a number from 0 to 1');
      expectBlend('setAlpha on a negative track', refusal(() => freshTracks().setAlpha(-1, 0.5)), 'setAlpha names track -1, not a whole number at or above 0');
      const untouched = freshTracks();
      refusal(() => untouched.setAnimation(0, anim, { loop: true, mixDuration: 0, alpha: 7 }));
      if (untouched.current(0) === null) bt.refusals++;
      else blendProbes.push('a setAnimation refused for its alpha set the entry anyway');
      const viewed = freshTracks();
      viewed.setAnimation(1, anim, { loop: true, mixDuration: 0, alpha: 0.6, additive: true });
      viewed.setAlpha(1, 0.85);
      const view = viewed.current(1);
      if (view !== null && view.alpha === 0.85 && view.additive) bt.refusals++;
      else blendProbes.push(`current(1) after alpha 0.6, additive and setAlpha(1, 0.85) read ${JSON.stringify(view)}`);
      blendProbes.push(
        ...floorProbes(
          [
            [bt.poses, 2 * blendSubjects.length * (TRACK_STEPS + 1), `${bt.poses} pose(s) held`],
            [bt.sharedRotate, 1, `${bt.sharedRotate} subject(s) layering over a shared rotate channel`],
            [bt.attachmentWalks, 1, `${bt.attachmentWalks} walk(s) of an attachment-keying animation mixed into itself additive`],
            [[0, 0.6, 0.85].filter((a) => bc.alphas.has(a)).length, 3, `alphas 0, 0.6 and 0.85 seen: [${[...bc.alphas].sort().join(', ')}]`],
            [bc.alphaMixingOut, 1, `${bc.alphaMixingOut} step(s) mixing out an entry below alpha 1`],
            [bc.addingOverLower, 1, `${bc.addingOverLower} step(s) adding over a lower track`],
            [bc.additiveMixingIn, 1, `${bc.additiveMixingIn} step(s) mixing an additive entry in`],
            [bc.additiveMixingOut, 1, `${bc.additiveMixingOut} step(s) mixing an additive entry out`],
            [bc.additiveAndAlpha, 1, `${bc.additiveAndAlpha} step(s) additive below alpha 1`],
            [bc.additiveTrack0, 1, `${bc.additiveTrack0} step(s) additive on track 0`],
            [bc.eventsAtPartialAlpha, 1, `${bc.eventsAtPartialAlpha} event(s) fired below alpha 1`],
            [bc.eventsAtZeroAlpha, 1, `${bc.eventsAtZeroAlpha} event(s) fired at alpha 0`],
            ...BLEND_PLANTS.map(([label], k): [number, number, string] => [blendRed[k], 1, `${blendRed[k]} walk(s) red with ${label}`]),
            [bt.refusals, 10, `${bt.refusals} of 10 refusal(s) and readings by name`],
          ],
          'so alpha and additive entries were not held where they decide',
        ),
      );
      const blendOk = blendProbes.length === 0;
      say(
        'CO52_THE_LIVE_TRACKS_WEIGH_AN_ENTRY_BY_ITS_ALPHA_AND_ADD_AN_ADDITIVE_ONE_AS_SPINE_CORES_TRACKENTRY_DOES_AND_EACH_REJECTED_READING_IS_RED',
        blendOk,
        probeDetail(
          blendOk,
          blendProbes.slice(0, 12),
          `${blendSubjects.length} subject(s) — ${blendRoles.join('; ')} — ${bt.walks} walk(s) of ${TRACK_STEPS} seeded mixed step(s) under both resets (${bt.attachmentWalks} of them an attachment-keying animation mixed into itself additive): ${bt.poses} pose(s) equal to spine-core's AnimationState at tolerance 0 in every bone's world transform, drawn vertex, slot attachment and colour, the draw order and ${bt.events} event(s); ` +
            `covered — alphas [${[...bc.alphas].sort().join(', ')}] on ${bc.alphaSteps} step(s), ${bc.alphaMixingOut} mixing out below alpha 1, ${bc.addingOverLower} adding over a lower track, ${bc.additiveMixingIn} mixing an additive entry in, ${bc.additiveMixingOut} mixing one out, ${bc.additiveAndAlpha} additive below alpha 1, ${bc.additiveTrack0} additive on track 0; ` +
            `measured — the current entry fires its events at any alpha (${bc.eventsAtPartialAlpha} below 1, ${bc.eventsAtZeroAlpha} at 0; eventThreshold 0 leaves an entry mixing out firing none, CO51), keeps its attachments at any alpha (alphaAttachmentThreshold 0; mixAttachmentThreshold 0 leaves one mixing out keeping none), and an additive entry mixing out adds at its faded alpha, never held; the oracle's reset — setupPoseBones() alone agreed on ${bt.bonesOnlyEqual} of ${bt.walks}${bonesOnlyOff.length === 0 ? '' : ` (not on ${bonesOnlyOff.join(', ')})`}; ` +
            `rejected — ${BLEND_PLANTS.map(([label], k) => `${label} red on ${blendRed[k]} of ${bt.walks}`).join(', ')}; CO51's script with alpha 1 and additive false stated equal to it unstated on ${bt.control} walk(s), ${bt.controlPoses} pose(s), every field, bit for bit; ${bt.refusals} refusal(s) and readings by name`,
        ),
        'issue #1344: a player plays the same clip at 0.6 and 0.85 of its amplitude and layers a head turn that adds to the idle\'s neck sway rather than replacing it; spine-core says both on the TrackEntry, and every pose of them has to be the one it poses',
      );
    }
  }
}
