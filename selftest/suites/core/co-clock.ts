import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { seededRandom } from '../../support/seeded-draws.ts';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import { loadOracleData } from '../../../tools/pose_oracle.ts';
import { CoreInputError, readModel, type CompiledDocument } from '../../../src/core/index.ts';
import { CORE_RAW_WALK, noSkinView, physicsClockStep } from '../../../src/render_core.ts';
import { type BuiltRow } from '../../../tools/core_gate.ts';
import { type TimelinePlant } from '../../../src/core/animation.ts';
import { physicsState, stepPhysics } from '../../../src/core/constraints_physics.ts';
import { physicsScaleCases } from '../../../tools/physics_scale_cases.ts';
import { poseRawAnimationEach, type RawPose, type RawReset } from '../../../src/core/raw.ts';
import { openTrack, type PhysicsEnvironment } from '../../../src/core/track.ts';
import { openTracks } from '../../../src/core/tracks.ts';
import { buildSpringLoopProbe, buildWindProbe, buildRespondingLook } from '../../support/physics-render-probes.ts';
import { type CoreContext } from './context.ts';

/**
 * CO53–CO55 (issue #1396): the live tracks' physics clock — `TrackOptions.clock`
 * and `TracksOptions.clock`, what each step moves the skeleton's physics clock
 * by, which a player stepping at a fixed rate passes `physicsClockStep`, the
 * render's (issue #1380). CO53 holds the mechanism on LS05's spring probe —
 * every constraint update takes the whole steps exact arithmetic takes — CO54
 * the clocked poses to the render's walk, to `poseRawAnimationEach` under the
 * same clock, to each other and to spine-core stepped the same way, and CO55
 * that the clock moves the physics and nothing else: the track time, the
 * animation time, the events and every entry's times are those of the walk
 * without it. Each plants the reading the issue rejects: the frame clock
 * (the option ignored) in CO53 and CO54, and the player scaling its own `dt`
 * (the clock applied to the animation time too) in CO55.
 */
function trackClockCases(say: (name: string, ok: boolean, detail: string, why: string) => void, builtGreen: readonly BuiltRow[]): void {
  const RATES = [12, 20, 24, 30, 60];
  const lead = 4;
  const period = 4;
  const springs = ['c0', 'c1'];
  const names = [
    'CO53_A_LIVE_TRACK_ON_THE_RENDERS_CLOCK_TAKES_THE_PHYSICS_STEPS_EXACT_ARITHMETIC_GIVES_AND_THE_FRAME_CLOCK_IS_RED_ON_THE_TIES',
    'CO54_A_LIVE_TRACK_ON_THE_RENDERS_CLOCK_POSES_THE_RENDERS_WALK_AND_SPINE_CORES_STEPPED_THE_SAME_WAY_BIT_FOR_BIT',
    'CO55_THE_CLOCK_MOVES_THE_PHYSICS_ALONE_AND_A_DT_SCALED_BY_THE_PLAYER_IS_RED_ON_THE_TIMES_AND_THE_EVENTS',
  ];
  /** Every number by its exact double (`-0` apart from `0`), so two poses compare bit for bit. */
  const bits = (x: unknown): string => JSON.stringify(x, (_k, v: unknown) => (typeof v === 'number' ? (Object.is(v, -0) ? '-0' : String(v)) : v));
  type Kind = 'held track' | 'looped track' | 'held tracks' | 'looped tracks';
  const KINDS: Kind[] = ['held track', 'looped track', 'held tracks', 'looped tracks'];
  /** A live walk over `steps`: pose 0, then one per step, each handed to `visit`; `clock` passed as the option when given; on the tracks, `current(0)`'s times beside each pose. */
  const liveEach = (doc: CompiledDocument, name: string, kind: Kind, steps: readonly number[], reset: RawReset, clock: ((dt: number) => number) | undefined, plant: TimelinePlant, visit: (pose: RawPose, i: number, entry: string) => void): void => {
    const option = clock === undefined ? {} : { clock };
    if (kind === 'held tracks' || kind === 'looped tracks') {
      const t = openTracks(doc, { reset, ...option }, plant);
      t.setAnimation(0, name, { loop: kind === 'looped tracks', mixDuration: 0 });
      const entry = (): string => {
        const e = t.current(0);
        return e === null ? 'none' : bits([e.trackTime, e.animationTime]);
      };
      visit(t.start(), 0, entry());
      steps.forEach((dt, i) => visit(t.step(dt), i + 1, entry()));
      return;
    }
    const t = openTrack(doc, name, { loop: kind === 'looped track', reset, ...option }, plant);
    visit(t.first, 0, bits([t.trackTime, t.animationTime]));
    steps.forEach((dt, i) => {
      const pose = t.step(dt);
      visit(pose, i + 1, bits([t.trackTime, t.animationTime]));
    });
  };
  const liveWalk = (doc: CompiledDocument, name: string, kind: Kind, steps: readonly number[], reset: RawReset, clock: ((dt: number) => number) | undefined): Array<{ pose: RawPose; entry: string }> => {
    const out: Array<{ pose: RawPose; entry: string }> = [];
    liveEach(doc, name, kind, steps, reset, clock, {}, (pose, _i, entry) => out.push({ pose, entry }));
    return out;
  };
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-track-clock-'));
  try {
    const probe = buildSpringLoopProbe(dir, lead, period);
    if ('why' in probe) {
      for (const name of names) say(name, false, probe.why, 'issue #1396');
      return;
    }
    const modelText = readFileSync(join(probe.out, MODEL_DOCUMENT_FILE), 'utf8');
    const doc = noSkinView(readModel(modelText, 'the spring probe'));
    const spineData = loadOracleData(readFileSync(join(probe.out, 'skeleton.json'), 'utf8'), readFileSync(join(probe.out, 'skeleton.atlas'), 'utf8'), 'the spring probe');
    const frames = (fps: number): number[] => new Array<number>(Math.round((lead + period) * fps)).fill(1 / fps);

    // --- CO53: the mechanism, read off each constraint's own state (LS05's reading, on the live tracks) ---
    {
      const misSteps = (kind: Kind, fps: number, clock: ((dt: number) => number) | undefined): { updates: number; wrong: string[] } => {
        let frame = 0;
        let updates = 0;
        const wrong: string[] = [];
        const recorder = (...args: Parameters<typeof stepPhysics>): boolean => {
          const [r, , , ctx] = args;
          const s = physicsState(ctx, r.name);
          const owed = s.remaining + Math.max(ctx.time - s.lastTime, 0);
          const moved = stepPhysics(...args);
          if (ctx.phase === 'update' && frame >= 1) {
            const f = Math.round(1 / r.step);
            const taken = Math.round((owed - s.remaining) / r.step);
            const exact = Math.floor((frame * f) / fps) - Math.floor(((frame - 1) * f) / fps);
            updates++;
            if (taken !== exact) wrong.push(`${r.name} (bone ${r.bone}) at frame ${frame} took ${taken} step(s) where exact arithmetic takes ${exact}`);
          }
          return moved;
        };
        liveEach(doc, 'loop', kind, frames(fps), 'animation', clock, { physicsStep: recorder }, (_pose, i) => {
          frame = i + 1;
        });
        return { updates, wrong };
      };
      const probes: string[] = [];
      const planted: string[] = [];
      let updates = 0;
      for (const kind of KINDS) {
        for (const fps of RATES) {
          const clocked = misSteps(kind, fps, physicsClockStep);
          updates += clocked.updates;
          if (clocked.updates === 0) probes.push(`${kind} at ${fps} fps: no physics update was read`);
          probes.push(...clocked.wrong.slice(0, 2).map((w) => `${kind} at ${fps} fps on the render's clock: ${w}`));
          const frameClock = misSteps(kind, fps, undefined);
          if (frameClock.wrong.length === 0) probes.push(`${kind} at ${fps} fps, the frame clock planted (the option ignored): NOTHING — no tie was read`);
          else planted.push(`${kind} at ${fps} fps: ${frameClock.wrong.length} update(s), first ${frameClock.wrong[0]}`);
        }
      }
      const ok = probes.length === 0;
      say(
        names[0],
        ok,
        probeDetail(
          ok,
          probes.slice(0, 12),
          `${updates} constraint update(s) of LS05's spring probe at ${RATES.join(', ')} fps through openTrack held and looped and openTracks' track 0 held and looped, each opened with clock: physicsClockStep: every one took the whole steps exact arithmetic takes. ` +
            `The frame clock planted — the same walks opened without the option — is red on ${planted.length} of ${KINDS.length * RATES.length} walk(s); per kind, the first rate:\n          ${planted.filter((_p, k) => k % RATES.length === 0).join('\n          ')}`,
        ),
        'issue #1396: a player that steps a live track at a fixed rate — a capture, an export, a test harness, a "step one frame" control — hands the physics a frame lasting a whole number of physics steps, and the tie between zero time left and a whole step left is decided by rounding (issue #1380). The track takes the render\'s clock the way poseRawAnimationEach does; this reads the constraint\'s own step count, the mechanism rather than a symptom of it',
      );
    }

    // --- CO54: the poses — the render's walk, poseRawAnimationEach, each other and spine-core, all on one clock ---
    {
      const probes: string[] = [];
      const tally = { walks: 0, poses: 0, renderPoses: 0, tracksPoses: 0, spinePoses: 0, refused: 0, frameRed: 0, frameWalks: 0, spineFrameRed: 0 };
      type Subject = { label: string; doc: CompiledDocument; name: string; lists: Array<[string, number[]]> };
      const subjects: Subject[] = [{ label: 'the spring probe', doc, name: 'loop', lists: RATES.map((fps): [string, number[]] => [`${fps} fps`, frames(fps)]) }];
      for (const b of builtGreen) {
        const view = noSkinView(readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8'), b.name));
        if (!view.constraints.some((c) => c.kind === 'physics')) continue;
        for (const anim of view.animations) {
          const n = Math.max(1, Math.round(anim.timelines.duration * 20));
          subjects.push({ label: `${b.name} "${anim.name}"`, doc: view, name: anim.name, lists: [['20 fps held past the duration', new Array<number>(2 * n + 3).fill(1 / 20)], ['60 fps', new Array<number>(3 * n).fill(1 / 60)]] });
        }
      }
      for (const s of subjects) {
        for (const [label, steps] of s.lists) {
          for (const reset of ['animation', 'setup'] as const) {
            tally.walks++;
            const held = liveWalk(s.doc, s.name, 'held track', steps, reset, physicsClockStep).map((w) => w.pose);
            let off = -1;
            poseRawAnimationEach(s.doc, s.name, steps, {}, reset, (want, i) => {
              tally.poses++;
              if (off < 0 && bits(want) !== bits(held[i])) off = i;
            }, physicsClockStep);
            if (off >= 0) probes.push(`${s.label} ${label}, reset at the ${reset}: openTrack on the render's clock differs at pose ${off} from poseRawAnimationEach on it`);
            if (reset === 'animation') {
              let renderOff = -1;
              CORE_RAW_WALK(s.doc, s.name, steps, {}, (want, i) => {
                tally.renderPoses++;
                if (renderOff < 0 && bits(want) !== bits(held[i])) renderOff = i;
              });
              if (renderOff >= 0) probes.push(`${s.label} ${label}: openTrack on the render's clock differs at pose ${renderOff} from the render's walk`);
              // The planted frame clock: the option ignored. Read on the spring probe only, where every rate ties.
              if (s.doc === doc) {
                tally.frameWalks++;
                const frameClock = liveWalk(s.doc, s.name, 'held track', steps, reset, undefined).map((w) => w.pose);
                if (frameClock.some((p, i) => bits(p.bones) !== bits(held[i].bones))) tally.frameRed++;
                else probes.push(`${s.label} ${label}: the frame clock planted posed the render's walk, so the control cannot tell them apart`);
              }
            }
            try {
              const tracks = liveWalk(s.doc, s.name, 'held tracks', steps, reset, physicsClockStep).map((w) => w.pose);
              tally.tracksPoses += tracks.length;
              const tracksOff = tracks.findIndex((p, i) => bits(p) !== bits(held[i]));
              if (tracksOff >= 0 || tracks.length !== held.length) probes.push(`${s.label} ${label}, reset at the ${reset}: openTracks' track 0 on the render's clock differs at pose ${tracksOff} from openTrack on it`);
            } catch (err) {
              if (!(err instanceof CoreInputError)) throw err;
              tally.refused++;
            }
          }
        }
      }
      // spine-core stepped the same way: AnimationState over its time steps, Skeleton.update over the clock's — looping, both resets.
      const flatBones = (bones: ReadonlyArray<{ name: string; a: number; b: number; c: number; d: number; worldX: number; worldY: number }>): string => bits(bones.map((b) => [b.name, b.a, b.b, b.c, b.d, b.worldX, b.worldY]));
      const spineLoop = (steps: readonly number[], reset: RawReset, clock: (dt: number) => number): string[] => {
        const sk = new Skeleton(spineData);
        const st = new AnimationState(new AnimationStateData(spineData));
        st.setAnimation(0, 'loop', true);
        sk.setupPose();
        if (reset === 'animation') st.apply(sk);
        sk.update(0);
        sk.updateWorldTransform(Physics.reset);
        const read = (): string => flatBones(sk.bones.map((b) => ({ name: b.data.name, a: b.appliedPose.a, b: b.appliedPose.b, c: b.appliedPose.c, d: b.appliedPose.d, worldX: b.appliedPose.worldX, worldY: b.appliedPose.worldY })));
        const out = [read()];
        for (const dt of steps) {
          st.update(dt);
          sk.setupPoseBones();
          st.apply(sk);
          sk.update(clock(dt));
          sk.updateWorldTransform(Physics.update);
          out.push(read());
        }
        return out;
      };
      for (const fps of RATES) {
        for (const reset of ['animation', 'setup'] as const) {
          const want = spineLoop(frames(fps), reset, physicsClockStep);
          const frameSpine = spineLoop(frames(fps), reset, (dt) => dt);
          for (const kind of ['looped track', 'looped tracks'] as const) {
            const got = liveWalk(doc, 'loop', kind, frames(fps), reset, physicsClockStep).map((w) => flatBones(w.pose.bones));
            tally.spinePoses += got.length;
            const off = want.findIndex((w, i) => w !== got[i]);
            if (off >= 0) probes.push(`${kind} at ${fps} fps, reset at the ${reset}: pose ${off}'s bones differ from spine-core's AnimationState stepped by the frame and its Skeleton by physicsClockStep`);
            if (frameSpine.some((w, i) => w !== got[i])) tally.spineFrameRed++;
          }
        }
      }
      if (tally.spineFrameRed < 2 * 2 * RATES.length) probes.push(`spine-core on the frame clock agreed with the clocked tracks on ${2 * 2 * RATES.length - tally.spineFrameRed} walk(s), so its oracle cannot tell the clocks apart there`);
      probes.push(
        ...floorProbes(
          [
            [subjects.length - 1, 1, `${subjects.length - 1} built row animation(s) with a physics constraint`],
            [tally.tracksPoses, 1, `${tally.tracksPoses} openTracks pose(s) held`],
            [tally.frameRed, RATES.length, `${tally.frameRed} of ${tally.frameWalks} frame-clock walk(s) red`],
          ],
          'so the clocked tracks were not held where they decide',
        ),
      );
      const ok = probes.length === 0;
      say(
        names[1],
        ok,
        probeDetail(
          ok,
          probes.slice(0, 12),
          `${subjects.length} subject(s) — LS05's spring probe at ${RATES.join(', ')} fps and every built row's animations on a physics rig at 20 fps held past the duration and at 60 fps — ${tally.walks} walk(s) under both resets, every one opened with clock: physicsClockStep: ` +
            `${tally.poses} openTrack pose(s) equal to poseRawAnimationEach's on the same clock in every field, bit for bit, ${tally.renderPoses} of them to the render's walk (CORE_RAW_WALK); ${tally.tracksPoses} openTracks track-0 pose(s) equal to openTrack's (${tally.refused} walk(s) of animations the tracks refuse by name); ` +
            `looping, ${tally.spinePoses} pose(s) of openTrack and openTracks equal at tolerance 0 in every bone's world transform to spine-core 4.3.13's AnimationState updated by each step and its Skeleton by physicsClockStep of it. ` +
            `The frame clock planted (the option ignored) is off the render's walk on ${tally.frameRed} of ${tally.frameWalks} spring-probe walk(s), and spine-core's Skeleton updated by the step itself off the clocked tracks on ${tally.spineFrameRed} of ${2 * 2 * RATES.length}`,
        ),
        'issue #1396: the clock is what lets a player agree with `rigc render` on a physics rig — the render keeps the animation on the frame sum and moves the physics by physicsClockStep (issue #1380) — and the runtime does the same when its AnimationState and its Skeleton are handed those two times',
      );
    }

    // --- CO55: the clock moves the physics and nothing else ---
    {
      const probes: string[] = [];
      // The spring probe with event keys on the times a running sum of 1/fps falls just short of — where a dt scaled by 1 + 2^-30
      // reaches them a step early (read off the arithmetic at 12, 20, 24, 30 and 60 fps).
      const forged = JSON.parse(modelText) as { events: Array<{ name: string }>; animations: Array<{ events: Array<{ time: number; name: string }> }> };
      const keyTimes = [0.25, 0.5, 0.625, 1, 1.25, 1.5, 2.5, 3];
      forged.events = [{ name: 'e' }];
      forged.animations[0].events = keyTimes.map((time) => ({ time, name: 'e' }));
      const evDoc = noSkinView(readModel(JSON.stringify(forged), 'the spring probe with events'));
      const rnd = seededRandom(139601);
      const lists: Array<[string, number[]]> = [
        ...RATES.map((fps): [string, number[]] => [`${fps} fps past a cycle`, new Array<number>(Math.round((lead + period) * fps * 1.25)).fill(1 / fps)]),
        ['seeded', Array.from({ length: 240 }, () => rnd() * 0.07)],
      ];
      const tally = { walks: 0, poses: 0, events: 0, physicsMoved: 0, dtRedTimes: 0, dtRedEvents: 0, early: 0 };
      for (const kind of KINDS) {
        for (const [label, steps] of lists) {
          for (const reset of ['animation', 'setup'] as const) {
            tally.walks++;
            const plain = liveWalk(evDoc, 'loop', kind, steps, reset, undefined);
            const clocked = liveWalk(evDoc, 'loop', kind, steps, reset, physicsClockStep);
            const scaled = liveWalk(evDoc, 'loop', kind, steps.map(physicsClockStep), reset, undefined);
            let moved = false;
            const times = (w: { pose: RawPose; entry: string }): string => bits([w.pose.trackTime, w.pose.animationTime, w.entry]);
            plain.forEach((p, i) => {
              tally.poses++;
              tally.events += p.pose.events.length;
              const c = clocked[i];
              if (times(p) !== times(c) && probes.length < 12) probes.push(`${kind} ${label}, reset at the ${reset}, pose ${i}: the clock moved the times — ${times(p)} without it, ${times(c)} with it`);
              if (bits(p.pose.events) !== bits(c.pose.events) && probes.length < 12) probes.push(`${kind} ${label}, reset at the ${reset}, pose ${i}: the clock moved the events — ${bits(p.pose.events)} without it, ${bits(c.pose.events)} with it`);
              if (springs.some((n) => bits(p.pose.bones.find((b) => b.name === n)) !== bits(c.pose.bones.find((b) => b.name === n)))) moved = true;
            });
            if (moved) tally.physicsMoved++;
            if (scaled.some((p, i) => times(p) !== times(plain[i]))) tally.dtRedTimes++;
            const earlyAt = scaled.findIndex((p, i) => bits(p.pose.events) !== bits(plain[i].pose.events));
            if (earlyAt >= 0) {
              tally.dtRedEvents++;
              if (scaled[earlyAt].pose.events.length > plain[earlyAt].pose.events.length) tally.early++;
            }
          }
        }
      }
      if (tally.dtRedTimes !== tally.walks) probes.push(`a dt scaled by the player left the times as they were on ${tally.walks - tally.dtRedTimes} of ${tally.walks} walk(s)`);
      // The option refused by name: not a function, and a clock that returns no time — at the step, and every step after it.
      const refusals: string[] = [];
      let refusalChecks = 0;
      const refused = (f: () => unknown, says: RegExp, what: string): void => {
        refusalChecks++;
        try {
          f();
          refusals.push(`${what}: accepted`);
        } catch (err) {
          if (!(err instanceof CoreInputError) || !says.test(err.message)) refusals.push(`${what}: ${err instanceof Error ? err.message : String(err)}`);
        }
      };
      const notAFunction = { clock: 2 } as unknown as { clock: (dt: number) => number };
      refused(() => openTrack(doc, 'loop', { loop: true, reset: 'animation', ...notAFunction }), /options\.clock is number, not a function/, 'openTrack with clock 2');
      refused(() => openTracks(doc, { reset: 'animation', ...notAFunction }), /options\.clock is number, not a function/, 'openTracks with clock 2');
      for (const [bad, says] of [[() => Number.NaN, /clock moved the physics by NaN for a step of 0\.05/], [() => -1, /clock moved the physics by -1 for a step of 0\.05/]] as const) {
        const track = openTrack(doc, 'loop', { loop: true, reset: 'animation', clock: (dt) => (dt === 0 ? 0 : bad()) });
        refused(() => track.step(0.05), says, `openTrack's clock returning ${bad()}`);
        refused(() => track.step(0.05), /was refused at step 1/, `openTrack's step after its clock returned ${bad()}`);
        const tracks = openTracks(doc, { reset: 'animation', clock: (dt) => (dt === 0 ? 0 : bad()) });
        tracks.setAnimation(0, 'loop', { loop: true, mixDuration: 0 });
        tracks.start();
        refused(() => tracks.step(0.05), says, `openTracks' clock returning ${bad()}`);
        refused(() => tracks.step(0.05), /were refused at step 1/, `openTracks' step after its clock returned ${bad()}`);
      }
      probes.push(...refusals);
      probes.push(
        ...floorProbes(
          [
            [tally.events, 1, `${tally.events} event(s) fired`],
            [tally.physicsMoved, 1, `${tally.physicsMoved} walk(s) whose springs the clock moved`],
            [tally.early, 1, `${tally.early} walk(s) where the scaled dt fired a key a step early`],
          ],
          'so the clock was not seen to move only the physics',
        ),
      );
      const ok = probes.length === 0;
      say(
        names[2],
        ok,
        probeDetail(
          ok,
          probes.slice(0, 12),
          `LS05's spring probe with ${keyTimes.length} event keys on times a running sum of 1/fps falls just short of, through openTrack held and looped and openTracks' track 0 held and looped, at ${RATES.join(', ')} fps past a cycle and on 240 seeded steps, under both resets: ${tally.walks} walk(s), ${tally.poses} pose(s), ${tally.events} event(s) — ` +
            `opened with clock: physicsClockStep and without it, every pose's track time, animation time, events and (on the tracks) current(0)'s times identical, while the springs moved on ${tally.physicsMoved} of ${tally.walks} walk(s). ` +
            `Planted, the player scaling its own dt by the same factor (the clock applied to the animation time too): the times off on ${tally.dtRedTimes} of ${tally.walks} walk(s), the events on ${tally.dtRedEvents}, a key fired a step early on ${tally.early}; the option refused by name when it is not a function and when it returns NaN or −1, and the track refused at every step after (${refusalChecks - refusals.length} of ${refusalChecks})`,
        ),
        'issue #1396: the clock is the physics clock\'s alone — a player scaling dt moves the track time, the animation time and the event firing with it, fires a key on a step boundary one frame early, and stops agreeing with `rigc render`, which keeps the animation on the frame sum',
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * CO56–CO57 (issue #1416): the environment the physics answers, and the rig
 * moved from outside. A live track's `setEnvironment({ wind, gravity })` is
 * spine-core 4.3.13's `Skeleton.windX, windY, gravityX, gravityY`, and its
 * `physicsTranslate` and `physicsRotate` are the `Skeleton`'s methods of those
 * names. CO56 holds the core to spine-core given the same values, on the wind
 * probe (every branch of the step, under a `referenceScale` of 50), on the
 * gallery's physics rig as it ships (whose `whip` states no `wind` or
 * `gravity`, so only the movement reaches it) and on the same rig with a
 * responding `whip` — every bone's world transform and every drawn vertex at
 * tolerance 0, through `openTrack` and `openTracks` held and looped under
 * both resets, over a side gust at 60 fps and over seeded mixed steps that
 * change the environment and move the rig between poses. Each reading the
 * mapping rejects is planted on the core's side and held red: the environment
 * ignored, its y read up, the translation ignored or read y down, the turn read
 * clockwise or about the origin. CO57 holds that nothing set is the rig
 * posed before the option existed — the runtime's own environment set on every
 * step and a move of 0 pose every walk bit for bit as nothing set — and the
 * refusals by name.
 */
function trackEnvironmentCases(say: (name: string, ok: boolean, detail: string, why: string) => void, builtGreen: readonly BuiltRow[]): void {
  const names = [
    'CO56_THE_LIVE_TRACKS_ENVIRONMENT_AND_MOVEMENT_POSE_WHAT_SPINE_CORES_SKELETON_WIND_GRAVITY_TRANSLATE_AND_ROTATE_POSE_AND_EACH_REJECTED_READING_IS_RED',
    'CO57_NOTHING_SET_IS_THE_RIG_POSED_BEFORE_THE_ENVIRONMENT_EXISTED_AND_A_BAD_ENVIRONMENT_OR_MOVE_IS_REFUSED_BY_NAME',
  ];
  const bits = (x: unknown): string => JSON.stringify(x, (_k, v: unknown) => (typeof v === 'number' ? (Object.is(v, -0) ? '-0' : String(v)) : v));
  type Flat = { bones: Array<[string, number[]]>; drawn: Array<[string, string, number[]]> };
  const flatCore = (p: RawPose): Flat => ({ bones: p.bones.map((b): [string, number[]] => [b.name, [b.a, b.b, b.c, b.d, b.worldX, b.worldY]]), drawn: p.drawn.map((d): [string, string, number[]] => [d.slot, d.attachment, d.vertices]) });
  const flatSpine = (sk: Skeleton): Flat => {
    const drawn: Flat['drawn'] = [];
    for (const slot of sk.drawOrder.appliedPose) {
      const att = slot.appliedPose.attachment;
      if (!(att instanceof MeshAttachment) && !(att instanceof RegionAttachment)) continue;
      const world = new Array<number>(att instanceof MeshAttachment ? att.worldVerticesLength : 8).fill(0);
      if (att instanceof MeshAttachment) att.computeWorldVertices(sk, slot, 0, att.worldVerticesLength, world, 0, 2);
      else att.computeWorldVertices(slot, att.getOffsets(slot.appliedPose), world, 0, 2);
      drawn.push([slot.data.name, att.name, world]);
    }
    return { bones: sk.bones.map((b): [string, number[]] => [b.data.name, [b.appliedPose.a, b.appliedPose.b, b.appliedPose.c, b.appliedPose.d, b.appliedPose.worldX, b.appliedPose.worldY]]), drawn };
  };
  /** What a caller does between two poses: the environment set (either half), the rig moved, the rig turned. */
  type Op = { env?: { wind?: [number, number]; gravity?: [number, number] }; translate?: [number, number]; rotate?: [number, number, number] };
  /** A schedule: each step's `dt` and what is done before it. */
  type Schedule = { label: string; steps: number[]; ops: Op[] };
  /** The readings CO56 plants on the core's side: each a rewrite of what the caller passes. */
  const PLANTS: Array<[string, (op: Op) => Op]> = [
    ['the environment ignored', (op) => ({ ...op, env: undefined })],
    ['the environment\'s y read up', (op) => ({ ...op, env: op.env === undefined ? undefined : { ...(op.env.wind ? { wind: [op.env.wind[0], -op.env.wind[1]] as [number, number] } : {}), ...(op.env.gravity ? { gravity: [op.env.gravity[0], -op.env.gravity[1]] as [number, number] } : {}) } })],
    ['the translation ignored', (op) => ({ ...op, translate: undefined })],
    ['the translation read y down', (op) => ({ ...op, translate: op.translate === undefined ? undefined : [op.translate[0], -op.translate[1]] })],
    ['the turn read clockwise', (op) => ({ ...op, rotate: op.rotate === undefined ? undefined : [op.rotate[0], op.rotate[1], -op.rotate[2]] })],
    ['the turn read about the origin', (op) => ({ ...op, rotate: op.rotate === undefined ? undefined : [0, 0, op.rotate[2]] })],
  ];
  const gust = (fps: number, seconds: number, wind: [number, number]): Schedule => {
    const n = Math.round(seconds * fps);
    const ops: Op[] = Array.from({ length: n }, (_v, k): Op => (k === 0 ? { env: { wind: [0, 0] } } : k === Math.round(n / 3) ? { env: { wind } } : k === Math.round((2 * n) / 3) ? { env: { wind: [0, 0] } } : {}));
    return { label: `a side gust of [${wind.join(', ')}] from ${(seconds / 3).toFixed(2)} s to ${((2 * seconds) / 3).toFixed(2)} s at ${fps} fps`, steps: new Array<number>(n).fill(1 / fps), ops };
  };
  const seeded = (seed: number, n: number): Schedule => {
    const rnd = seededRandom(seed);
    const MIXED = [1 / 60, 1 / 30, 1 / 24, 0];
    const steps: number[] = [];
    const ops: Op[] = [];
    const v = (span: number): number => (rnd() * 2 - 1) * span;
    for (let k = 0; k < n; k++) {
      steps.push(rnd() < 0.2 ? rnd() * 0.08 : MIXED[Math.floor(rnd() * MIXED.length)]);
      const op: Op = {};
      if (rnd() < 0.3) op.env = rnd() < 0.5 ? { wind: [v(2), v(2)] } : rnd() < 0.5 ? { gravity: [v(1.5), v(1.5)] } : { wind: [v(2), v(2)], gravity: [v(1.5), v(1.5)] };
      if (rnd() < 0.3) op.translate = [v(30), v(30)];
      if (rnd() < 0.2) op.rotate = [v(100), v(100), v(20)];
      ops.push(op);
    }
    return { label: `${n} seeded mixed steps (seed ${seed}) changing the environment and moving the rig`, steps, ops };
  };
  type Kind = 'held track' | 'looped track' | 'held tracks' | 'looped tracks';
  const KINDS: Kind[] = ['held track', 'looped track', 'held tracks', 'looped tracks'];
  /** The core's walk: pose 0, then per step the ops and the step. */
  const coreWalk = (doc: CompiledDocument, name: string, kind: Kind, s: Schedule, reset: RawReset, rewrite: (op: Op) => Op = (op) => op): RawPose[] => {
    type Mover = { setEnvironment(e: Op['env'] & object): void; physicsTranslate(x: number, y: number): void; physicsRotate(x: number, y: number, d: number): void; step(dt: number): RawPose };
    let mover: Mover;
    let first: RawPose;
    if (kind === 'held tracks' || kind === 'looped tracks') {
      const t = openTracks(doc, { reset });
      t.setAnimation(0, name, { loop: kind === 'looped tracks', mixDuration: 0 });
      first = t.start();
      mover = t;
    } else {
      const t = openTrack(doc, name, { loop: kind === 'looped track', reset });
      first = t.first;
      mover = t;
    }
    const out = [first];
    s.steps.forEach((dt, k) => {
      const op = rewrite(s.ops[k]);
      if (op.env !== undefined) mover.setEnvironment(op.env);
      if (op.translate !== undefined) mover.physicsTranslate(op.translate[0], op.translate[1]);
      if (op.rotate !== undefined) mover.physicsRotate(op.rotate[0], op.rotate[1], op.rotate[2]);
      out.push(mover.step(dt));
    });
    return out;
  };
  /** spine-core 4.3.13 stepped as CO50 steps it, the ops made on its `Skeleton` before each update. */
  const spineWalk = (data: SkeletonData, name: string, loop: boolean, s: Schedule, reset: RawReset): Flat[] => {
    const sk = new Skeleton(data);
    const st = new AnimationState(new AnimationStateData(data));
    st.setAnimation(0, name, loop);
    sk.setupPose();
    if (reset === 'animation') st.apply(sk);
    sk.update(0);
    sk.updateWorldTransform(Physics.reset);
    const out = [flatSpine(sk)];
    s.steps.forEach((dt, k) => {
      const op = s.ops[k];
      st.update(dt);
      sk.setupPoseBones();
      st.apply(sk);
      if (op.env?.wind !== undefined) [sk.windX, sk.windY] = op.env.wind;
      if (op.env?.gravity !== undefined) [sk.gravityX, sk.gravityY] = op.env.gravity;
      if (op.translate !== undefined) sk.physicsTranslate(op.translate[0], op.translate[1]);
      if (op.rotate !== undefined) sk.physicsRotate(op.rotate[0], op.rotate[1], op.rotate[2]);
      sk.update(dt);
      sk.updateWorldTransform(Physics.update);
      out.push(flatSpine(sk));
    });
    return out;
  };
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-track-environment-'));
  try {
    type Subject = { label: string; doc: CompiledDocument; data: SkeletonData; anims: string[]; responds: boolean };
    const subjects: Subject[] = [];
    const refusedAnims: string[] = [];
    const why: string[] = [];
    const load = (label: string, out: string, responds: boolean): void => {
      const doc = noSkinView(readModel(readFileSync(join(out, MODEL_DOCUMENT_FILE), 'utf8'), label));
      const data = loadOracleData(readFileSync(join(out, 'skeleton.json'), 'utf8'), readFileSync(join(out, 'skeleton.atlas'), 'utf8'), label);
      // An animation every walk refuses by name (a construct the core leaves out) is not a subject; it is counted.
      const anims = doc.animations.map((a) => a.name).filter((name) => {
        try {
          openTrack(doc, name, { loop: true, reset: 'animation' });
          openTracks(doc, { reset: 'animation' }).setAnimation(0, name, { loop: true, mixDuration: 0 });
          return true;
        } catch (err) {
          if (!(err instanceof CoreInputError)) throw err;
          refusedAnims.push(`${label} "${name}"`);
          return false;
        }
      });
      if (anims.length > 0) subjects.push({ label, doc, data, anims, responds });
    };
    mkdirSync(join(dir, 'probe'));
    const probe = buildWindProbe(join(dir, 'probe'));
    if ('why' in probe) why.push(probe.why);
    else load('the wind probe', probe.out, true);
    const galleryPhysics = builtGreen.filter((b) => b.name.startsWith('gallery/') && noSkinView(readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8'), b.name)).constraints.some((c) => c.kind === 'physics'));
    for (const b of galleryPhysics) load(`${b.name} as it ships`, b.out, false);
    mkdirSync(join(dir, 'responding'));
    const responding = buildRespondingLook(join(dir, 'responding'));
    if ('why' in responding) why.push(responding.why);
    else load('gallery/look with whip wind 25 and gravity 30', responding.out, true);
    if (why.length === 0 && subjects.filter((x) => x.responds).length < 2) why.push(`the wind probe and the responding look left ${subjects.filter((x) => x.responds).length} subject(s) answering the environment (refused: ${refusedAnims.join(', ') || 'none'})`);
    if (why.length > 0 || galleryPhysics.length === 0) {
      const detail = [...why, ...(galleryPhysics.length === 0 ? ['no gallery row built green with a physics constraint'] : [])].join('; ');
      for (const name of names) say(name, false, detail, 'issue #1416');
      return;
    }
    const schedules = [gust(60, 3, [1.5, -0.4]), seeded(141601, 150)];

    // --- CO56: the core given the values spine-core's Skeleton is given poses what it poses ---
    {
      const probes: string[] = [];
      const tally = { walks: 0, poses: 0, spineWalks: 0, envMoved: 0, envWalks: 0, moveMoved: 0, moveWalks: 0 };
      const red = PLANTS.map(() => 0);
      const plantedWalks = PLANTS.map(() => 0);
      const still: Schedule[] = schedules.map((s) => ({ label: s.label, steps: s.steps, ops: s.ops.map(() => ({})) }));
      for (const subj of subjects) {
        for (const anim of subj.anims) {
          for (const [si, s] of schedules.entries()) {
            for (const loop of [true, false]) {
              for (const reset of ['animation', 'setup'] as const) {
                const want = spineWalk(subj.data, anim, loop, s, reset);
                tally.spineWalks++;
                const wantStill = spineWalk(subj.data, anim, loop, still[si], reset);
                const envOnly: Schedule = { label: s.label, steps: s.steps, ops: s.ops.map((op) => ({ env: op.env })) };
                const moveOnly: Schedule = { label: s.label, steps: s.steps, ops: s.ops.map((op) => ({ translate: op.translate, rotate: op.rotate })) };
                if (s.ops.some((op) => op.env !== undefined)) {
                  tally.envWalks++;
                  if (bits(spineWalk(subj.data, anim, loop, envOnly, reset)) !== bits(wantStill)) tally.envMoved++;
                }
                if (s.ops.some((op) => op.translate !== undefined || op.rotate !== undefined)) {
                  tally.moveWalks++;
                  if (bits(spineWalk(subj.data, anim, loop, moveOnly, reset)) !== bits(wantStill)) tally.moveMoved++;
                }
                for (const kind of KINDS.filter((k) => k.startsWith(loop ? 'looped' : 'held'))) {
                  const where = `${subj.label} "${anim}" ${kind}, reset at the ${reset}, ${s.label}`;
                  let got: Flat[];
                  try {
                    got = coreWalk(subj.doc, anim, kind, s, reset).map(flatCore);
                  } catch (err) {
                    if (!(err instanceof CoreInputError)) throw err;
                    probes.push(`${where}: refused — ${err.message}`);
                    continue;
                  }
                  tally.walks++;
                  tally.poses += got.length;
                  const off = want.findIndex((w, i) => bits(w) !== bits(got[i]));
                  if (off >= 0 || got.length !== want.length) probes.push(`${where}: pose ${off} differs from spine-core's Skeleton given the same wind, gravity, physicsTranslate and physicsRotate`);
                  if (kind !== 'looped track' && kind !== 'held track') continue;
                  PLANTS.forEach(([, rewrite], p) => {
                    const planted = coreWalk(subj.doc, anim, kind, s, reset, rewrite).map(flatCore);
                    plantedWalks[p]++;
                    if (planted.some((x, i) => bits(x) !== bits(want[i]))) red[p]++;
                  });
                }
              }
            }
          }
        }
      }
      PLANTS.forEach(([label], p) => {
        if (red[p] === 0) probes.push(`${label}, planted on the core's side, posed spine-core on all ${plantedWalks[p]} walk(s), so the control cannot tell the reading from the runtime's`);
      });
      probes.push(
        ...floorProbes(
          [
            [tally.envMoved, 1, `${tally.envMoved} of ${tally.envWalks} spine-core walk(s) the environment alone moved`],
            [tally.moveMoved, 1, `${tally.moveMoved} of ${tally.moveWalks} spine-core walk(s) the movement alone moved`],
          ],
          'so the oracle was not seen to answer what the walks set',
        ),
      );
      const ok = probes.length === 0;
      say(
        names[0],
        ok,
        probeDetail(
          ok,
          probes.slice(0, 12),
          `${subjects.length} subject(s) — ${subjects.map((x) => `${x.label} (${x.anims.length} animation(s)${x.responds ? '' : ', no wind or gravity stated'})`).join('; ')}${refusedAnims.length === 0 ? '' : `; left out, refused by name by every live walk: ${refusedAnims.join(', ')}`} — over ${schedules.map((s) => s.label).join(' and ')}: ` +
            `${tally.walks} walk(s) of openTrack and openTracks' track 0, held and looped, under both resets, ${tally.poses} pose(s) equal at tolerance 0 in every bone's world transform and every drawn vertex to spine-core 4.3.13 (${tally.spineWalks} walk(s)) given the same Skeleton.windX, windY, gravityX, gravityY, physicsTranslate and physicsRotate. ` +
            `On spine-core's side the environment alone moved ${tally.envMoved} of ${tally.envWalks} walk(s) and the movement alone ${tally.moveMoved} of ${tally.moveWalks}. ` +
            `Planted on the core's side, each red: ${PLANTS.map(([label], p) => `${label} on ${red[p]} of ${plantedWalks[p]}`).join(', ')}`,
        ),
        'issue #1416: the consumer sets the world — wind, gravity, the rig moved and turned across the scene — and the rig answers with what each physics constraint states; the Spine export carries the same response, so an official runtime handed the same values on its Skeleton has to pose what the core poses',
      );
    }

    // --- CO57: nothing set is the rig posed before the option existed; a bad environment or move is refused by name ---
    {
      const probes: string[] = [];
      const tally = { walks: 0, poses: 0 };
      const runtimeOwn: Op = { env: { wind: [1, 0], gravity: [0, 1] }, translate: [0, 0], rotate: [0, 0, 0] };
      for (const subj of subjects) {
        for (const anim of subj.anims) {
          for (const s of schedules) {
            const bare: Schedule = { label: s.label, steps: s.steps, ops: s.ops.map(() => ({})) };
            const stated: Schedule = { label: s.label, steps: s.steps, ops: s.ops.map(() => runtimeOwn) };
            for (const kind of KINDS) {
              for (const reset of ['animation', 'setup'] as const) {
                tally.walks++;
                const a = coreWalk(subj.doc, anim, kind, bare, reset);
                const b = coreWalk(subj.doc, anim, kind, stated, reset);
                tally.poses += a.length;
                const off = a.findIndex((p, i) => bits(p) !== bits(b[i]));
                if (off >= 0) probes.push(`${subj.label} "${anim}" ${kind}, reset at the ${reset}, ${s.label}: pose ${off} with the runtime's own environment and a move of 0 set on every step differs from nothing set`);
              }
            }
          }
        }
      }
      const refusals: string[] = [];
      let checks = 0;
      const refused = (f: () => unknown, says: RegExp, what: string): void => {
        checks++;
        try {
          f();
          refusals.push(`${what}: accepted`);
        } catch (err) {
          if (!(err instanceof CoreInputError) || !says.test(err.message)) refusals.push(`${what}: ${err instanceof Error ? err.message : String(err)}`);
        }
      };
      const doc = subjects[0].doc;
      const anim = subjects[0].anims[0];
      const forged = (v: unknown): Partial<PhysicsEnvironment> => v as Partial<PhysicsEnvironment>;
      for (const kind of ['track', 'tracks'] as const) {
        const open = (): { setEnvironment(e: Partial<PhysicsEnvironment>): void; physicsTranslate(x: number, y: number): void; physicsRotate(x: number, y: number, d: number): void; step(dt: number): RawPose; environment: PhysicsEnvironment } => {
          if (kind === 'track') return openTrack(doc, anim, { loop: true, reset: 'animation' });
          const t = openTracks(doc, { reset: 'animation' });
          t.setAnimation(0, anim, { loop: true, mixDuration: 0 });
          t.start();
          return t;
        };
        const who = kind === 'track' ? 'the live track\'s' : 'the live tracks\'';
        const t = open();
        refused(() => t.setEnvironment(forged({ wind: Array(2) })), /wind is \[null,null\], not a pair of finite numbers/, `${who} sparse wind`);
        refused(() => t.setEnvironment(forged({ gravity: [0, ,] })), /gravity is \[0,null\], not a pair of finite numbers/, `${who} sparse gravity`);
        refused(() => t.setEnvironment(forged(null)), /setEnvironment was given null, not an object/, `${who} setEnvironment(null)`);
        refused(() => t.setEnvironment(forged([1, 0])), /setEnvironment was given an array/, `${who} setEnvironment([1, 0])`);
        refused(() => t.setEnvironment(forged({ breeze: [1, 0] })), /setEnvironment names "breeze", which is not one of \[wind, gravity\]/, `${who} setEnvironment({ breeze })`);
        refused(() => t.setEnvironment(forged({ wind: [1] })), /setEnvironment's wind is \[1\], not a pair of finite numbers/, `${who} setEnvironment({ wind: [1] })`);
        refused(() => t.setEnvironment(forged({ gravity: [0, Number.NaN] })), /setEnvironment's gravity is \[0,null\], not a pair of finite numbers/, `${who} setEnvironment({ gravity: [0, NaN] })`);
        refused(() => t.physicsTranslate(Number.POSITIVE_INFINITY, 0), /physicsTranslate's x is Infinity, not a finite distance/, `${who} physicsTranslate(Infinity, 0)`);
        refused(() => t.physicsRotate(0, 0, Number.NaN), /physicsRotate's degrees is NaN, not a finite number/, `${who} physicsRotate(0, 0, NaN)`);
        // A refusal moves nothing: the environment that stood still stands, and a half left out keeps its own.
        t.setEnvironment({ wind: [2, 0] });
        refused(() => t.setEnvironment(forged({ wind: [3, 0], gravity: 'down' })), /setEnvironment's gravity is "down"/, `${who} setEnvironment({ wind, gravity: "down" })`);
        checks++;
        if (bits(t.environment) !== bits({ wind: [2, 0], gravity: [0, 1] })) refusals.push(`${who} environment after a refused setEnvironment reads ${bits(t.environment)}, not the one that stood`);
        const pair: [number, number] = [4, 5];
        t.setEnvironment({ gravity: pair });
        pair[0] = 99;
        checks++;
        if (bits(t.environment) !== bits({ wind: [2, 0], gravity: [4, 5] })) refusals.push(`${who} environment reads ${bits(t.environment)} after setting gravity alone and changing the caller's array, not wind [2, 0] kept and gravity [4, 5] copied`);
      }
      // A refused track refuses every call that would move it.
      const stuck = openTrack(doc, anim, { loop: true, reset: 'animation', clock: (dt) => (dt === 0 ? 0 : Number.NaN) });
      refused(() => stuck.step(0.05), /clock moved the physics by NaN/, 'the live track\'s clock returning NaN');
      refused(() => stuck.setEnvironment({ wind: [0, 0] }), /was refused at step 1 .* \(setEnvironment not made\)/, 'the live track\'s setEnvironment after it was refused');
      refused(() => stuck.physicsTranslate(1, 0), /was refused at step 1 .* \(physicsTranslate not made\)/, 'the live track\'s physicsTranslate after it was refused');
      refused(() => stuck.physicsRotate(0, 0, 1), /was refused at step 1 .* \(physicsRotate not made\)/, 'the live track\'s physicsRotate after it was refused');
      probes.push(...refusals);
      const ok = probes.length === 0;
      say(
        names[1],
        ok,
        probeDetail(
          ok,
          probes.slice(0, 12),
          `${tally.walks} walk(s) over CO56's subjects and schedules, every kind of live track under both resets: ${tally.poses} pose(s) with { wind: [1, 0], gravity: [0, 1] }, physicsTranslate(0, 0) and physicsRotate(0, 0, 0) set before every step equal to nothing set, every field, bit for bit — spine-core's initial Skeleton fields are what a walk nobody set one on answers; ` +
            `${checks - refusals.length} of ${checks} refusal(s) and readings by name: an environment that is not an object, an unknown key, a pair that is not two finite numbers, a non-finite move or turn, a refusal that leaves the environment standing, a half left out kept and the caller's array copied, and a refused track refusing all three`,
        ),
        'issue #1416: absent input is today\'s behaviour, byte for byte — the bases and every control before this one read it unchanged — and a value the consumer sends that the runtime would read as a different world is refused where it is sent',
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function runCoClock(
  { unit, say, built, parent }: CoreContext,
): void {

  unit('CO53+CO54+CO55', () => {
    // The live tracks' physics clock (issue #1396): `trackClockCases`, beside the spring probe it shares with LS05–LS06.
    trackClockCases(say, built.filter((b) => b.exits.every((e) => e === 0)));
  });

  unit('CO56+CO57', () => {
    // The environment the live tracks' physics answers and the rig moved from outside (issue #1416): `trackEnvironmentCases`.
    trackEnvironmentCases(say, built.filter((b) => b.exits.every((e) => e === 0)));
  });

  // Cheap and asset-free: keep this case in the parent rather than loading a
  // worker for it. The standalone command invokes the same native oracle.
  if (parent) {
    const result = physicsScaleCases();
    say(
      'CO58_PHYSICS_TRANSVERSE_SCALE_MODES_MATCH_THE_NATIVE_MATRIX_AND_THE_OMISSION_IS_DETECTED',
      result.ok,
      probeDetail(result.ok, result.problems, `${result.readings.length} mode/setup/state readings exact to native at tolerance 0; None/Uniform/Volume gravity walks all move scale; reciprocal, bounded compression, zero and reflection on aligned and rotated/sheared bones; transverse omission red for Uniform and Volume, None unchanged`),
      'issue #1453: reading scaleY does not establish that the step applies it; compare the actual native matrices with a nonzero scale response and detect the old omission',
    );
  }
}
