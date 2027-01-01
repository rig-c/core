import type { Plate } from '../../tools/plate.ts';
import type { Viewport } from '../render_shared.ts';
import { byCodeUnit, drawFrame, drawnPx, framePairs, pairOrder } from './frame.ts';
import type { FrameDraw, FramePair, OverlapFrame, OverlapPlant, OverlapReading, OverlapsFile, PairTotal } from './types.ts';

/** Prefix the first name's length so even a NUL or colon in a name cannot merge two pairs. */
function pairKey({ under, over }: Pick<FramePair, 'under' | 'over'>): string {
  return `${under.length}:${under}${over}`;
}

/** Ascending indices as inclusive runs: `[3, 4, 5, 9]` → `[[3, 5], [9, 9]]`. */
function runsOf(indices: readonly number[]): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  for (const i of indices) {
    const last = runs[runs.length - 1];
    if (last !== undefined && i === last[1] + 1) last[1] = i;
    else runs.push([i, i]);
  }
  return runs;
}

/**
 * One set's reading: `frames` as the sampler returned them (pieces in draw
 * order), `pages` the atlas pages the pieces sample, `viewport` the render's.
 */
export function overlapsOf(frames: readonly OverlapFrame[], pages: ReadonlyMap<string, Plate>, viewport: Viewport, plant: OverlapPlant = {}): OverlapReading {
  const draws: FrameDraw[] = [];
  const perFrame: OverlapsFile['frames'] = [];
  const seen = new Map<string, { under: string; over: string; on: Array<{ index: number; px: number; inside: boolean }> }>();
  for (const frame of frames) {
    const draw = drawFrame(frame, pages, viewport, plant);
    draws.push(draw);
    const pairs = framePairs(draw, viewport.width);
    perFrame.push({ index: frame.index, time: frame.time, pairs });
    const drawn = drawnPx(draw);
    for (const p of pairs) {
      const key = pairKey(p);
      const entry = seen.get(key) ?? { under: p.under, over: p.over, on: [] };
      entry.on.push({ index: frame.index, px: p.px, inside: p.px === drawn.get(p.over) });
      seen.set(key, entry);
    }
  }
  const pairs: PairTotal[] = [...seen.values()]
    .map(({ under, over, on }) => {
      let most = on[0];
      for (const o of on) if (o.px > most.px) most = o;
      const inside = on.every((o) => o.inside);
      const still = on.length === frames.length && (inside || on.every((o) => o.px === on[0].px));
      return {
        under,
        over,
        frames: on.length,
        of: frames.length,
        runs: runsOf(on.map((o) => o.index)),
        most: { index: most.index, px: most.px },
        inside,
        varies: plant.noStatic === true || !still,
      };
    })
    .sort(pairOrder);
  const moving = new Set(pairs.filter((p) => p.varies).map(pairKey));
  const plated = new Map<number, FrameDraw>();
  perFrame.forEach((f, i) => {
    if (f.pairs.some((p) => moving.has(pairKey(p)))) plated.set(f.index, draws[i]);
  });
  return { frames: perFrame, pairs, plated };
}

/** A set's participants: every slot in a varying pair, in code-unit order — what the plate colours index. */
export function plateParticipants(pairs: readonly PairTotal[]): string[] {
  const names = new Set<string>();
  for (const p of pairs) {
    if (!p.varies) continue;
    names.add(p.under);
    names.add(p.over);
  }
  return [...names].sort(byCodeUnit);
}
