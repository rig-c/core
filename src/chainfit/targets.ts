import type { Plate } from '../../tools/plate.ts';
import { buildSamples, halvePlate, type Samples } from '../pose.ts';
import type { Target } from './objective.ts';
import type { PartState } from './parts.ts';
import { keptSamples, stampCover, visibleMask } from './visibility.ts';

/** Sample budget per part per evaluation. The reported numbers use every pixel regardless. */
const SEARCH_SAMPLES = 512;

// The sample cache lives for the entire fit. Covers live for just one bone,
// so an occluder that moved earlier in the same pass is already up to date.
export function targetSampler(states: PartState[], frame: Plate) {
  /**
   * The union of everything drawn AFTER each of the named parts, at wherever those
   * later parts currently sit.
   *
   * 🚨 Rebuilt for each bone the moment before that bone is fitted, and NOT once
   * per pass — this is the difference between the instrument working on a stance
   * and not. Building every mask from the rig's setup prediction seems equivalent
   * and is not: a setup pose has the arms hanging down the body, so the first pass
   * masks a thigh with an arm that is not there. Measured on `ess/idle/f0000`,
   * `front-thigh` came back 4.5% visible, was searched over 202 pixels and landed
   * 78° out; with the mask refreshed from the arm's own fitted placement — the arm
   * bones are declared before the thighs, so they are already fitted by then — the
   * same part reads 71% visible and lands on the leg. What remains order-dependent
   * is what `passes` is for.
   *
   * Walked in reverse draw order with one running union, so the union holds
   * exactly the later-drawn parts at each snapshot, and one frame-sized array is
   * all it costs however many parts there are.
   */
  const cover = new Uint8Array(frame.width * frame.height);
  const coversFor = (indices: number[]): Map<number, Uint8Array> => {
    const out = new Map<number, Uint8Array>();
    if (indices.length === 0) return out;
    const wanted = new Set(indices);
    const lowest = Math.min(...indices);
    cover.fill(0);
    for (let i = states.length - 1; i >= lowest; i--) {
      if (i === lowest) {
        out.set(i, cover);
        break;
      }
      if (wanted.has(i)) out.set(i, cover.slice());
      const state = states[i];
      if (state.plate === null || state.place === null) continue;
      stampCover(cover, frame.width, frame.height, state.plate, state.place);
    }
    return out;
  };
  const indexOfState = new Map<PartState, number>();
  states.forEach((state, i) => indexOfState.set(state, i));

  const samplesCache = new Map<string, Samples>();
  const samplesFor = (state: PartState, plate: Plate, scale: number): Samples => {
    // The part is reduced to about the frame's own resolution before it is
    // sampled — comparing full-resolution art against a frame drawn at a fifth of
    // it charges the frame's own downsampling on every edge pixel.
    const mip = Math.max(0, Math.min(8, Math.round(Math.log2(1 / Math.max(1e-6, scale)))));
    const key = `${state.path}:${mip}`;
    const hit = samplesCache.get(key);
    if (hit !== undefined) return hit;
    let reduced = plate;
    for (let i = 0; i < mip; i++) reduced = halvePlate(reduced);
    const built = buildSamples(reduced, 2 ** mip, plate.width / 2, plate.height / 2, SEARCH_SAMPLES);
    samplesCache.set(key, built);
    return built;
  };

  return (boneTargets: PartState[]) => {
    // The occluders do not move while this bone is fitted, so one snapshot per
    // bone serves both the seed below and the freeze after it.
    const covers = coversFor(boneTargets.map((s) => indexOfState.get(s) ?? 0));

    /**
     * Freeze the bone's parts where they currently sit, and report how much of
     * the bone that leaves scoreable.
     *
     * ⭐ Frozen HERE: the visible set is decided once, before the search, and
     * the search cannot change it. A denominator the search can shrink turns
     * "explain these pixels" into "cover yourself up", and the cheapest move is
     * then to slide behind the occluder until a handful of agreeing pixels are
     * all that is scored — measured, that produced parts reporting an 8–20%
     * visible share with a confident residual at rotations 100–140° out on an
     * upright stance.
     */
    const freezeHere = (): { targets: Target[]; visible: number; whole: number } => {
      const targets: Target[] = [];
      let visible = 0;
      let whole = 0;
      for (const state of boneTargets) {
        const cover = covers.get(indexOfState.get(state) ?? -1);
        if (state.plate === null || cover === undefined || state.place === null) continue;
        const set = visibleMask(state.plate, state.place, cover, frame.width, frame.height);
        state.frozen = set;
        visible += set.weight;
        whole += set.total;
        const samples = samplesFor(state, state.plate, state.place.scale);
        const kept = keptSamples(samples, set.keep, state.plate);
        targets.push({
          geometry: state.drawn.geometry,
          plate: state.plate,
          samples,
          flags: kept.flags,
          weight: kept.weight,
        });
      }
      return { targets, visible, whole };
    };

    /** The same parts with nothing masked out — every pixel of them scoreable. */
    const bareTargets = (): Target[] => {
      const out: Target[] = [];
      for (const state of boneTargets) {
        if (state.plate === null || state.place === null) continue;
        const samples = samplesFor(state, state.plate, state.place.scale);
        out.push({
          geometry: state.drawn.geometry,
          plate: state.plate,
          samples,
          flags: new Uint8Array(samples.count).fill(1),
          weight: samples.weight,
        });
      }
      return out;
    };

    return { freezeHere, bareTargets };
  };
}
