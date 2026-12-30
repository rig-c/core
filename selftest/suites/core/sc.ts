import { probeDetail } from '../../support/report.ts';
import { AnimationState, AnimationStateData, Physics, Skeleton, MixFrom, Skin } from '@esotericsoftware/spine-core';
import {
  compareDumps,
  dumpSkeleton,
  loadOracleData,
  type OracleOptions,
  coreDump,
  sampleTime as oracleSampleTime,
  type OracleDocument,
} from '../../../tools/pose_oracle.ts';
import { gridRound, readModel } from '../../../src/core/index.ts';
import { type TimelinePlant } from '../../../src/core/animation.ts';
import { stepPhysics, stepSchedule } from '../../../src/core/constraints_physics.ts';
import { poseRawAnimation } from '../../../src/core/raw.ts';
import { type Obj, type CoreContext } from './context.ts';
import { type runCk } from './ck.ts';

export function runSc(
  { stepPair, stepOptions, ckModels, stepCompare }: ReturnType<typeof runCk>,
  { parent, say }: CoreContext,
) {

  // ===========================================================================
  // The stepped schedule (issue #960): a physics `reset` key is crossed once,
  // by the step that reaches it, as a player applies the animation — both
  // dumpers and the raw walk. The probe is one bone under a physics
  // constraint whose history shows (inertia 0.9, strength 40, damping 0.95),
  // its parent keyed before and after the key; the readings of spine-core it
  // is held to are taken here through the runtime's public API, not through
  // the oracle's code: `Animation.apply` from the previous step's time, and
  // `AnimationState` with one track.
  // ===========================================================================
  const SC_BONES: Obj[] = [{ name: 'root' }, { name: 'p', parent: 'root', x: 10, y: 5 }, { name: 'b', parent: 'p', x: 20, y: 0, rotation: 30, length: 40 }, { name: 'c', parent: 'b', x: 40, y: 0, length: 20 }];
  const SC_CONSTRAINT: Obj = { type: 'physics', name: 'k', bone: 'b', x: 1, y: 1, rotate: 1, inertia: 0.9, strength: 40, damping: 0.95 };
  const SC_KEY = 0.5;
  const scPair = (resetKeys: readonly number[]): { spine: string; model: string } => stepPair(SC_BONES, [SC_CONSTRAINT], {
    a: {
      bones: { p: { translate: [{ time: 0, x: 0, y: 0 }, { time: 0.3, x: 80, y: 30 }, { time: 0.7, x: -40, y: 60 }, { time: 1, x: 20, y: 0 }] } },
      ...(resetKeys.length > 0 ? { physics: { k: { reset: resetKeys.map((time) => ({ time })) } } } : {}),
    },
  });
  const SC_OPTIONS = stepOptions(1 / 60);
  const SC_RAW: OracleOptions = { ...SC_OPTIONS, raw: true };
  /** The samples after `key` on the probe's grid — where a key crossed again moves the bone. */
  const scAfter = (key: number): number[] => Array.from({ length: SC_OPTIONS.samples }, (_x, i) => i).filter((i) => oracleSampleTime('grid', 1, i, SC_OPTIONS.samples) > key);
  /** The core's old schedule, in a copy: after every step the walk's last applied time is put back to 0, so every key after 0 is crossed again at every later step. */
  const FROM_ZERO: TimelinePlant = {
    physicsStep: (r, w, length, ctx) => {
      const moved = stepPhysics(r, w, length, ctx);
      ctx.last = 0;
      return moved;
    },
  };
  /** A key crossed twice, in a copy: the walk's last applied time lags one step, so each key is crossed by the step that reaches it and by the next. */
  const crossedTwice = (): TimelinePlant => {
    const prior = new WeakMap<object, number>();
    return {
      physicsStep: (r, w, length, ctx) => {
        const moved = stepPhysics(r, w, length, ctx);
        const t = ctx.last;
        ctx.last = prior.get(ctx) ?? -1;
        prior.set(ctx, t);
        return moved;
      },
    };
  };
  type ScReading = 'player' | 'from0' | 'track';
  /** Every animation of a Spine file walked through spine-core on the oracle's stepped schedule (`stepSchedule`), every skin applied: per animation, the bones' world matrices at each sample, full doubles. `player` — `Animation.apply` from the previous step's time (−1 before the first); `from0` — from 0 at every step, the oracle's reading until issue #960; `track` — `AnimationState`, one non-looping track, `update(s − previous s)` then `apply`. */
  const scSpineWalk = (spine: string, atlas: string, reading: ScReading, options: OracleOptions): number[][][][] => {
    const data = loadOracleData(spine, atlas, 'the #960 walk');
    const all = new Skin('__all');
    for (const s of data.skins) all.addSkin(s);
    return data.animations.map((anim) => {
      const sk = new Skeleton(data);
      sk.setSkin(all);
      const read = (): number[][] => sk.bones.map((b) => [b.appliedPose.worldX, b.appliedPose.worldY, b.appliedPose.a, b.appliedPose.b, b.appliedPose.c, b.appliedPose.d]);
      const out: number[][][] = [];
      let now = 0;
      const schedule = stepSchedule(options.phase, anim.duration, options.samples, options.dt as number);
      if (reading === 'track') {
        const state = new AnimationState(new AnimationStateData(data));
        state.setAnimation(0, anim, false);
        state.apply(sk);
        sk.update(0);
        sk.updateWorldTransform(Physics.reset);
        for (const steps of schedule) {
          for (const s of steps) {
            state.update(s - now);
            state.apply(sk);
            sk.update(s - now);
            sk.updateWorldTransform(Physics.update);
            now = s;
          }
          out.push(read());
        }
        return out;
      }
      let applied = -1;
      const poseAt = (s: number): void => {
        sk.setupPose();
        anim.apply(sk, reading === 'from0' ? 0 : applied, s, false, null, 1, MixFrom.setup, false, false, false);
        applied = s;
      };
      poseAt(0);
      sk.update(0);
      sk.updateWorldTransform(Physics.reset);
      for (const steps of schedule) {
        for (const s of steps) {
          poseAt(s);
          sk.update(s - now);
          sk.updateWorldTransform(Physics.update);
          now = s;
        }
        out.push(read());
      }
      return out;
    });
  };
  /** A dump's bone matrices per animation and sample, as `scSpineWalk` holds them (a `--raw` dump's doubles; `null` read as NaN). */
  const scRows = (d: OracleDocument): number[][][][] => (d.animations ?? []).map((a) => a.samples.map((x) => (x.bones ?? []).map((r) => [r[1], r[2], r[3], r[4], r[5], r[6]].map((v) => (typeof v === 'number' ? v : Number.NaN)))));
  /** The samples of animation `ai` where the two readings differ in any bit of any bone. */
  const scOff = (a: number[][][][], b: number[][][][], ai = 0): number[] => a[ai].map((s, i) => (s.every((row, k) => row.every((v, m) => Object.is(v, b[ai][i]?.[k]?.[m]))) ? -1 : i)).filter((i) => i >= 0);
  const scList = (xs: readonly number[]): string => `[${xs.join(', ')}]`;

  // --- SC01: the probe under the player's schedule — the oracle is spine-core's player to the bit, both dumpers IDENTICAL, and the old schedule and a key crossed twice go red after the key --
  if (parent) {
    const probes: string[] = [];
    const pair = scPair([SC_KEY]);
    ckModels.push(pair.model);
    const oracle = scRows(dumpSkeleton(loadOracleData(pair.spine, '', 'the #960 probe'), SC_RAW));
    const player = scSpineWalk(pair.spine, '', 'player', SC_OPTIONS);
    const track = scSpineWalk(pair.spine, '', 'track', SC_OPTIONS);
    const from0 = scSpineWalk(pair.spine, '', 'from0', SC_OPTIONS);
    const after = scAfter(SC_KEY);
    if (scOff(oracle, player).length > 0) probes.push(`the oracle's stepped dump against Animation.apply from the previous step: off at samples ${scList(scOff(oracle, player))}`);
    if (scOff(player, track).length > 0) probes.push(`Animation.apply from the previous step against AnimationState: off at samples ${scList(scOff(player, track))}`);
    if (JSON.stringify(scOff(oracle, from0)) !== JSON.stringify(after)) probes.push(`the old schedule (from 0 at every step) off at samples ${scList(scOff(oracle, from0))}, the samples after the key are ${scList(after)}`);
    const grid = stepCompare(pair, SC_OPTIONS);
    if (!grid.identical) probes.push(`the two dumpers on the grid: ${grid.first}`);
    const raw = compareDumps(dumpSkeleton(loadOracleData(pair.spine, '', 'the #960 probe'), SC_RAW), coreDump(readModel(pair.model, 'the #960 probe'), SC_RAW), { xy: 0, m: 0 });
    if (!raw.identical) probes.push(`the two dumpers under --raw: ${raw.first}`);
    const model = readModel(pair.model, 'the #960 probe');
    const planted: Array<[string, TimelinePlant]> = [['the old schedule (every key after 0 crossed at every step)', FROM_ZERO], ['a key crossed twice', crossedTwice()]];
    const plantLines: string[] = [];
    for (const [label, plant] of planted) {
      const off = scOff(oracle, scRows(coreDump(model, SC_RAW, plant)));
      if (off.length === 0) probes.push(`${label}, in a copy of the core's walk: still exact`);
      else if (off.some((i) => !after.includes(i))) probes.push(`${label}, in a copy: off at samples ${scList(off)}, before the key`);
      plantLines.push(`${label} off at samples ${scList(off)}`);
    }
    // Where the key falls: at 0, just after it, between two steps, at the last step, two keys with one at 0, two after 0 — each exact both ways.
    const PLACES: number[][] = [[0], [0.0001], [0.51], [1], [0, 0.5], [0.2, 0.6]];
    let placed = 0;
    for (const keys of PLACES) {
      const p = scPair(keys);
      ckModels.push(p.model);
      const o = scRows(dumpSkeleton(loadOracleData(p.spine, '', 'the #960 probe'), SC_RAW));
      const c = compareDumps(dumpSkeleton(loadOracleData(p.spine, '', 'the #960 probe'), SC_RAW), coreDump(readModel(p.model, 'the #960 probe'), SC_RAW), { xy: 0, m: 0 });
      const t = scSpineWalk(p.spine, '', 'track', SC_OPTIONS);
      if (!c.identical) probes.push(`reset keys ${scList(keys)}: the two dumpers — ${c.first}`);
      else if (scOff(o, t).length > 0) probes.push(`reset keys ${scList(keys)}: the oracle against AnimationState off at samples ${scList(scOff(o, t))}`);
      else placed++;
    }
    const ok = probes.length === 0;
    say(
      'SC01_A_RESET_KEY_IS_CROSSED_ONCE_AS_A_PLAYER_CROSSES_IT_AND_THE_OLD_SCHEDULE_OR_A_KEY_CROSSED_TWICE_GOES_RED_AFTER_IT',
      ok,
      probeDetail(ok, probes, `a reset key at ${SC_KEY} under dt 1/60, ${SC_OPTIONS.samples} grid samples: the oracle's --raw dump equal to the bit to Animation.apply from the previous step and to AnimationState with one track at every sample, and off from the old schedule (from 0 at every step) at exactly the samples after the key ${scList(after)}; both dumpers IDENTICAL on the grid and under --raw; in a copy of the core's walk, ${plantLines.join(', ')}; the key at ${PLACES.map(scList).join(', ')}: ${placed} of ${PLACES.length} IDENTICAL both ways and equal to AnimationState to the bit`),
      'issue #960: the stepped dump applied the animation from 0 at every step, so a reset key reset its constraints at every step from it on and the rig was held still where a player crosses the key once — both dumpers agreed on a schedule no player runs; the dump now applies it from the previous step\'s time, which AnimationState agrees with to the bit',
    );
  }

  return { scPair, scOff, scSpineWalk, SC_OPTIONS, SC_RAW, FROM_ZERO, scRows, scList, SC_KEY };
}

export function runScAfterCorpus(
  { parent, say }: CoreContext,
  { scPair, SC_KEY, SC_OPTIONS, scRows, SC_RAW, scOff, scList, FROM_ZERO }: ReturnType<typeof runSc>,
): void {

  // --- SC03: the raw walk and the stepped grid agree on the probe — the same schedule at two precisions — and the raw walk crosses the key once as render's AnimationState recipe does --
  if (parent) {
    const probes: string[] = [];
    const pair = scPair([SC_KEY]);
    const model = readModel(pair.model, 'the #960 probe');
    const schedule = stepSchedule('grid', 1, SC_OPTIONS.samples, SC_OPTIONS.dt as number);
    const deltas: number[] = [];
    const at: number[] = [];
    let now = 0;
    for (const steps of schedule) {
      for (const s of steps) {
        deltas.push(s - now);
        now = s;
      }
      at.push(deltas.length);
    }
    const walked = poseRawAnimation(model, 'a', deltas);
    const grid = coreDump(model, SC_OPTIONS);
    const rawDump = scRows(coreDump(model, SC_RAW));
    let gridEqual = 0;
    let bitEqual = 0;
    at.forEach((k, i) => {
      const pose = walked[k];
      const want = grid.animations?.[0]?.samples[i]?.bones ?? [];
      const got = pose.bones.map((b) => [b.worldX, b.worldY, b.a, b.b, b.c, b.d].map(gridRound));
      if (got.every((row, j) => row.every((v, m) => Object.is(v, want[j]?.[m + 1])))) gridEqual++;
      else probes.push(`sample ${i} (t ${oracleSampleTime('grid', 1, i, SC_OPTIONS.samples)}): the raw walk's pose on the grid is not the stepped dump's`);
      if (pose.bones.every((b, j) => [b.worldX, b.worldY, b.a, b.b, b.c, b.d].every((v, m) => Object.is(v, rawDump[0][i][j][m])))) bitEqual++;
    });
    // Render's recipe at 60 fps through the key: AnimationState, frame 0 applied and reset, then one step of 1/60 per frame.
    const FPS = 60;
    const data = loadOracleData(pair.spine, '', 'the #960 probe');
    const sk = new Skeleton(data);
    const state = new AnimationState(new AnimationStateData(data));
    state.setAnimation(0, data.animations[0], false);
    const recipe: number[][][] = [];
    for (let i = 0; i <= FPS; i++) {
      const dt = i === 0 ? 0 : 1 / FPS;
      if (i > 0) state.update(dt);
      state.apply(sk);
      sk.update(dt);
      sk.updateWorldTransform(i === 0 ? Physics.reset : Physics.update);
      recipe.push(sk.bones.map((b) => [b.appliedPose.worldX, b.appliedPose.worldY, b.appliedPose.a, b.appliedPose.b, b.appliedPose.c, b.appliedPose.d]));
    }
    const frames = (plant: TimelinePlant): number[][][] => poseRawAnimation(model, 'a', new Array<number>(FPS).fill(1 / FPS), plant).map((p) => p.bones.map((b) => [b.worldX, b.worldY, b.a, b.b, b.c, b.d]));
    const offFrames = (got: number[][][]): number[] => scOff([recipe], [got]);
    const own = offFrames(frames({}));
    if (own.length > 0) probes.push(`the raw walk at ${FPS} fps against AnimationState: off at frames ${scList(own)}`);
    const old = offFrames(frames(FROM_ZERO));
    const keyFrame = recipe.findIndex((_f, i) => i / FPS > SC_KEY);
    if (old.length === 0) probes.push('the old schedule, in a copy of the raw walk: still exact against AnimationState');
    else if (Math.min(...old) < keyFrame) probes.push(`the old schedule, in a copy of the raw walk: off from frame ${Math.min(...old)}, before the key`);
    const ok = probes.length === 0;
    say(
      'SC03_THE_RAW_WALK_AND_THE_STEPPED_GRID_AGREE_ON_THE_PROBE_AND_THE_RAW_WALK_CROSSES_THE_KEY_ONCE_AS_ANIMATIONSTATE_DOES',
      ok,
      probeDetail(ok, probes, `the raw walk given the stepped schedule's ${deltas.length} steps: at ${gridEqual} of ${at.length} samples its bones rounded to the grid are the stepped dump's (agreeing on the r6 grid is the claim: the raw walk's time is the running sum of the steps, the grid walk's each step's own time), and ${bitEqual} of ${at.length} also equal to the bit to the --raw dump; the raw walk at ${FPS} fps through the key at ${SC_KEY} equal to render's AnimationState recipe to the bit on ${FPS + 1 - own.length} of ${FPS + 1} frames, and the old schedule in a copy off from frame ${old.length === 0 ? 'none' : Math.min(...old)} (${old.length} frame(s))`),
      'issue #960: src/core/raw.ts is the consumers\' walk, AnimationState at render\'s steps — its header said so, and yet a reset key fired at every step from it on there too, since it shares the stepped walk\'s reset reading; measured 32 of 61 frames bit-exact on this probe before the fix. None of the nineteen tree rows keys a reset, which is why the raw gate never saw it',
    );
  }
}
