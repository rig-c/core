import { OVERLAPS_FILE, overlapsFileOf } from '../overlaps.ts';
import { type Frame, type FrameSet } from '../render_shared.ts';

/**
 * `frames.json`'s record of one set's overlap reading (issue #1480), so a reader that cannot open a plate still has
 * the figures: the file, how many pairs cover anything, how many of them are static layering, how many plates were
 * drawn, and every pair that moves with its frame count and its most pixels — the figures its line prints.
 */
export function overlapsRecord(file: ReturnType<typeof overlapsFileOf>, plates: number): NonNullable<FrameSet['overlaps']> {
  return {
    file: OVERLAPS_FILE,
    pairs: file.pairs.length,
    static: file.pairs.filter((p) => !p.varies).length,
    plates,
    moving: file.pairs.filter((p) => p.varies).map((p) => ({ under: p.under, over: p.over, frames: p.frames, most: p.most })),
  };
}

/** `render`'s line for a rig that declares no physics constraint (issue #1467): nothing was stepped because nothing could be. */
export const PHYSICS_NONE_LINE = 'physics: none in this rig — it declares no physics constraint, so no frame steps one';

/** The physics constraints any frame of a set stepped (issue #1467), by name in code-unit order. */
export function physicsSteppedOf(frames: readonly Frame[], fps: number): { stepped: string[]; fps: number } {
  const names = new Set<string>();
  for (const frame of frames) for (const name of frame.physics ?? []) names.add(name);
  return { stepped: [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)), fps };
}

/**
 * `render`'s `physics:` line for one set (issue #1467): how many constraints were stepped at the set's rate, and — when
 * fewer than the rig declares — the ones that took no step, by name, with why a constraint takes none.
 */
export function physicsLine(stepped: readonly string[], declared: readonly string[], fps: number, frames: number, physicsMode?: 'off'): string {
  const head = `physics: ${stepped.length} constraint(s) stepped at ${fps} fps`;
  const idle = declared.filter((name) => !stepped.includes(name));
  if (idle.length === 0) return head;
  const why = physicsMode === 'off' ? '--physics off suppresses every physics constraint' : frames === 1 ? 'a single pose takes no step' : 'inactive, or a mix of 0, on every frame';
  return `${head} — ${idle.length} of the ${declared.length} declared took none: ${idle.map((n) => JSON.stringify(n)).join(', ')} (${why})`;
}
