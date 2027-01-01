import { CompileError } from '../errors.ts';
import type { ReadStop, StopRange } from './types.ts';

/** A degree bound a clamp can reach: a local rotation read off a world copy is in (-180, 180]. */
const BOUND = 180;

/** What the first link's bound refusal names: the link's hang and root, and the point — world, at the setup pose. */
interface FirstLink {
  hang: number;
  root: readonly [number, number];
  point: readonly [number, number];
}

/**
 * Every number a stop's refusal prints, in one place (issue #1463). How it is
 * printed depends on what the number is to the author:
 *
 *   - `stated` — a value the author typed (`inward`, `outward`, `at`), echoed
 *     exactly as JavaScript reads it back, so it can be found in the rig spec.
 *     It is never rounded: two stated ends 2.60251 and 2.60249 would both print
 *     2.603, and the refusal would read "2.603 is greater than 2.603";
 *   - `reading` — a figure the expansion derived (a hang, a world position, a
 *     rest angle), at the three decimals the compiler's other degree refusals
 *     print, rounded to nearest;
 *   - `past` — a figure refused for lying past ±180°, rounded **away from
 *     zero**, so it never prints on the bound: 180.0000001 prints 180.001,
 *     not 180.000, which would read as inside the range;
 *   - `remedy` — a figure the refusal offers the author to state ("at most",
 *     "at least", "within"), rounded **toward zero**, so stating the printed
 *     value is accepted rather than refused again by the digits dropped.
 *
 * The rule is that rounding never moves a figure across the line the
 * refusal is about: a `past` figure stays past it, a `remedy` stays inside.
 */
export function stopFigure(v: number, how: 'stated' | 'reading' | 'past' | 'remedy'): string {
  if (how === 'stated') return String(v);
  const near = Number(v.toFixed(3));
  let r = near;
  if (how === 'past' && Math.abs(near) < Math.abs(v)) r = near + Math.sign(v) * 0.001;
  if (how === 'remedy' && Math.abs(near) > Math.abs(v)) r = near - Math.sign(v) * 0.001;
  const text = r.toFixed(3);
  return text === '-0.000' ? '0.000' : text;
}

/**
 * The first link's half of a bound refusal (issue #1455): where its rest
 * angle came from, and what to move. Every figure is one the expansion
 * already read — the link's root and hang and the point, in the exact frame's
 * world (Spine world, y up) at the setup pose — and the bound is
 * `|rest| + end`, since inward's sign is the opposite of rest's.
 */
const aimed = (stop: ReadStop, rest: number, end: 'inward' | 'outward', at: FirstLink): string => {
  const e = stop[end];
  const off = Math.abs(rest);
  const sum = off + e;
  const position = (p: readonly number[], how: 'stated' | 'reading'): string => p.map((v) => stopFigure(v, how)).join(', ');
  const geometry =
    `. "${stop.links[0]}" hangs at ${stopFigure(at.hang, 'reading')}° from its root at [${position(at.root, 'reading')}], and "${stop.names.point}" ("at" [${position(stop.at, 'stated')}] on "${stop.against}") ` +
    `sits at [${position(at.point, 'reading')}] — Spine world, y up, at the setup pose — so the aim from that root to the point lies ${stopFigure(off, 'reading')}° off the hang (rest ${stopFigure(rest, 'reading')}°): ` +
    `|rest| ${stopFigure(off, 'reading')}° + "${end}" ${stopFigure(e, 'stated')}° is ${stopFigure(sum, 'past')}°`;
  if (sum < -BOUND) return `${geometry}, below -${BOUND}°. State "${end}" at least ${stopFigure(-BOUND - off, 'remedy')}°`;
  if (e >= BOUND) return `${geometry}, above ${BOUND}°, and no point lowers it: |rest| is above 0° for every point a stop accepts. State "${end}" below ${BOUND}°`;
  return (
    `${geometry}, above ${BOUND}°. Move "${stop.names.point}" to within ${stopFigure(BOUND - e, 'remedy')}° (${BOUND}° − "${end}") of the direction "${stop.links[0]}" hangs in from its root, ${stopFigure(at.hang, 'reading')}°, ` +
    `or state "${end}" at most ${stopFigure(BOUND - off, 'remedy')}°`
  );
};
export const stopBounds = (stop: ReadStop, rest: number, sign: number, range: StopRange, field: string, what: string, first?: FirstLink): [number, number] => {
  const a = rest - sign * range.outward;
  const b = rest - sign * range.inward;
  for (const [end, value] of [['outward', a], ['inward', b]] as const) {
    if (Math.abs(value) > BOUND) {
      const why = first === undefined ? '' : aimed(stop, rest, end, first);
      throw new CompileError(
        `${stop.who}: "${field}${end}" ${stopFigure(range[end], 'stated')} puts ${what}'s bound at ${stopFigure(value, 'past')}°, past ±${BOUND}° — the clamp reads a local rotation in (-180, 180], so a bound past it is never reached and the range it states is not the one that holds${why}`, 'CE_STOP_LOCAL_BOUND_RANGE',
      );
    }
  }
  return [Math.min(a, b), Math.max(a, b)];
};
