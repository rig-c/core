import { readViewportBox, viewportOfFramesFile, ViewportError } from '../viewportpin.ts';
import { type LoopSeamBar } from '../render_loop_seam.ts';
import { EnvironmentError, readEnvironmentSchedule, type EnvironmentStep } from '../environment.ts';
import { FRAMES_SIDECAR, POSER_NAMES, type PoserName, type SkeletonFacts, type SlotSubset, SlotSubsetError, type Viewport } from '../render_shared.ts';
import { readJsonFile, UsageError } from './shared.ts';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * `--skin`, checked against what the skeleton actually declares.
 *
 * ⭐ Absent is not `default`: it is "set no skin at all", which is what every
 * render did before issue #571 and what `spine-core` starts a skeleton in. The
 * distinction is the whole of the default path's byte-identity — see
 * `FramesSidecar.skin`.
 *
 * The miss is refused by name with the declared names beside it, the way
 * `--animation` is: a skin name is the one place a typo draws a whole rig's
 * worth of the wrong art and reports a number about it.
 */
export function readSkinFlag(flags: Record<string, string>, declared: string[]): string | undefined {
  const name = flags.skin;
  if (name === undefined) return undefined;
  if (!declared.includes(name)) {
    throw new UsageError(
      `no skin ${JSON.stringify(name)} in this skeleton; it declares [${declared.join(', ') || 'none'}]`,
    );
  }
  return name;
}

/**
 * `--slot` / `--hide`, resolved against the skeleton under the skin this run
 * poses it in — or refused as a usage error, nothing written (issue #835).
 *
 * The rule itself is `slotSubsetOf`'s in `src/render.ts`, which `piecesOf`
 * applies too: it is read here only so a miss exits 2 with the usage beside
 * it before a directory is created, rather than surfacing from the sampler.
 */
export function readSlotSubsetFlags(
  flags: Record<string, string>,
  facts: SkeletonFacts,
  skin: string | undefined,
): SlotSubset | undefined {
  const list = (raw: string | undefined): string[] | undefined =>
    raw === undefined ? undefined : raw.split(',').map((name) => name.trim()).filter((name) => name !== '');
  try {
    return facts.subset({ slots: list(flags.slot), hidden: list(flags.hide) }, skin);
  } catch (err) {
    if (err instanceof SlotSubsetError) throw new UsageError(err.message);
    throw err;
  }
}

/** `--poser` as the candidate is loaded with: a known spelling, or the input's own choice — the spelling is refused later, by `readPoserFlag`. */
export function posersAsked(flags: Record<string, string>): PoserName | undefined {
  return POSER_NAMES.find((name) => name === flags.poser);
}

/** A resolved subset as the one field it is spelled as, in `PoseOptions` and in `frames.json` alike. */
export function subsetFields(subset: SlotSubset | undefined): { slots?: string[]; hidden?: string[] } {
  if (subset === undefined) return {};
  return subset.mode === 'slots' ? { slots: subset.names } : { hidden: subset.names };
}

export function readPositiveNumber(flags: Record<string, string>, key: string, fallback: number, least: number): number {
  const raw = flags[key];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < least) throw new UsageError(`--${key} must be a number of at least ${least}`);
  return value;
}

/**
 * `--environment <schedule.json>` read (issue #1416, `../environment.ts`), or
 * refused as a usage error before anything is read off the candidate: a path
 * with nothing at it, a file that is not a schedule, and every malformed entry,
 * by its index, its field, the value found and what is required.
 */
export function readEnvironmentFlag(flags: Record<string, string>): { path: string; steps: EnvironmentStep[] } | undefined {
  const given = flags.environment;
  if (given === undefined) return undefined;
  const path = resolve(given);
  if (!existsSync(path) || !statSync(path).isFile()) throw new UsageError(`--environment ${given}: nothing at ${path} — it takes a schedule file { "spec": "rigc-environment/1", "steps": [...] }`);
  try {
    return { path, steps: readEnvironmentSchedule(readFileSync(path, 'utf8'), given) };
  } catch (err) {
    if (err instanceof EnvironmentError) throw new UsageError(err.message);
    throw err;
  }
}

/**
 * `--preroll <n>` read (issue #1684): how many whole loops of each animation the
 * render walks on a looping track before the loop it records — or refused as a
 * usage error, naming the value found and what is required, before anything is
 * read off the candidate. `undefined` without the flag, which is the render from
 * rest it always was.
 *
 * ⭐ A count of loops rather than a start in seconds: a whole number of loops
 * puts the recorded frame `i` at the loop time the render without the flag draws
 * it at (to the running sum's rounding), so the two renders compare frame for
 * frame and only the physics differs — a start in seconds would need a second
 * rule for where the window falls on the frame grid, and could land mid-loop.
 */
export function readPrerollFlag(flags: Record<string, string>): number | undefined {
  const given = flags.preroll;
  if (given === undefined) return undefined;
  const wants = 'it takes how many whole loops of each animation to walk, on a looping track, before the loop it records — 1 or more';
  const value = given.trim() === '' ? Number.NaN : Number(given);
  if (!Number.isFinite(value)) throw new UsageError(`--preroll ${JSON.stringify(given)}: not a number — ${wants}`);
  if (value < 0) throw new UsageError(`--preroll ${given}: negative — ${wants}`);
  if (!Number.isInteger(value)) throw new UsageError(`--preroll ${given}: not a whole number of loops — ${wants}`);
  if (value === 0) throw new UsageError(`--preroll 0 walks no loop before the one recorded, which is the render from rest — leave --preroll out for it; ${wants}`);
  return value;
}

export function readLoopSeamFlags(flags: Record<string, string>): { bar: LoopSeamBar; cap: number } | undefined {
  const bar = flags['loop-seam-bar'];
  const cap = flags['loop-seam-cap'];
  if (bar === undefined && cap === undefined) return undefined;
  if (bar === undefined || cap === undefined) throw new UsageError('--loop-seam-bar and --loop-seam-cap must be given together');
  const match = /^(\d+),(\d+)$/.exec(bar);
  const channelDelta = Number(match?.[1]);
  const pixelsAbove = Number(match?.[2]);
  if (channelDelta > 255 || !Number.isInteger(channelDelta) || !Number.isSafeInteger(pixelsAbove)) {
    throw new UsageError(`--loop-seam-bar ${JSON.stringify(bar)}: expected <channel-delta,pixels>, with delta in 0..255 and a nonnegative safe integer pixel count`);
  }
  if (!/^\d+$/.test(cap) || !Number.isSafeInteger(Number(cap))) {
    throw new UsageError(`--loop-seam-cap ${JSON.stringify(cap)}: expected a nonnegative safe integer number of loops`);
  }
  for (const flag of ['preroll', 'environment', 'parallax', 'extremes-only']) {
    if (flags[flag] !== undefined) throw new UsageError(`--loop-seam-bar takes no --${flag}`);
  }
  return { bar: { channelDelta, pixelsAbove }, cap: Number(cap) };
}

/**
 * `--frames-at <i,j,…>` read (issue #1831): 0-based integer frame indices on
 * the `--fps` grid, sorted ascending — or refused by name before anything is
 * read off the candidate (an empty list, an empty entry, a non-integer or a
 * duplicate). Range against each rendered set's last index is checked once the
 * candidate's durations are in hand (`framesAtRefusal`). `undefined` without
 * the flag, which is the full render it always was.
 */
export function readFramesAtFlag(flags: Record<string, string>): number[] | undefined {
  const given = flags['frames-at'];
  if (given === undefined) return undefined;
  if (given.trim() === '') {
    throw new UsageError('--frames-at "": empty frame list — pass one or more nonnegative integer frame indices, comma-separated (e.g. --frames-at 0,24)');
  }
  const seen = new Set<number>();
  for (const rawToken of given.split(',')) {
    const token = rawToken.trim();
    if (token === '') {
      throw new UsageError(`--frames-at ${JSON.stringify(given)}: empty entry in frame list — pass nonnegative integer frame indices, comma-separated (e.g. --frames-at 0,24)`);
    }
    if (!/^-?\d+$/.test(token) || token === '-0') {
      throw new UsageError(`--frames-at ${JSON.stringify(given)}: ${JSON.stringify(token)} is not an integer frame index — expected nonnegative integers`);
    }
    const value = Number(token);
    if (!Number.isSafeInteger(value)) {
      throw new UsageError(`--frames-at ${JSON.stringify(given)}: ${JSON.stringify(token)} is not a safe integer frame index`);
    }
    if (seen.has(value)) {
      throw new UsageError(`--frames-at ${JSON.stringify(given)}: duplicate frame index ${value} — list each selected frame index once`);
    }
    seen.add(value);
  }
  return [...seen].sort((a, b) => a - b);
}

/** A box `render` was given rather than fitting one (issue #1414): the box flag's numbers, or an earlier render's grid. */
type GivenViewport =
  | { by: '--viewport'; box: { x: number; y: number; width: number; height: number } }
  | { by: '--viewport-from'; path: string; viewport: Viewport };

/**
 * `--viewport` and `--viewport-from`, read before anything is read off the
 * candidate (`../viewportpin.ts`): the two together are refused, and so is
 * `--max` beside `--viewport-from`, whose file already fixes the pixel size; a
 * malformed box, a path with no `frames.json` and a file whose grid is not one
 * are refused by name. `undefined` without either flag.
 */
export function readGivenViewport(flags: Record<string, string>): GivenViewport | undefined {
  const box = flags.viewport;
  const from = flags['viewport-from'];
  if (box !== undefined && from !== undefined) {
    throw new UsageError('--viewport and --viewport-from both give the box the frames are of; give one of them');
  }
  try {
    if (box !== undefined) return { by: '--viewport', box: readViewportBox(box) };
    if (from === undefined) return undefined;
    if (flags.max !== undefined) {
      throw new UsageError(
        `--viewport-from takes no --max: the frames.json it reads fixes the pixel size as well as the box, so --max ${flags.max} ` +
          'would put this render on another grid. Give --viewport <x,y,w,h> with --max for a box at another size',
      );
    }
    const given = resolve(from);
    const path = existsSync(given) && statSync(given).isDirectory() ? join(given, FRAMES_SIDECAR) : given;
    if (!existsSync(path)) throw new UsageError(`--viewport-from ${from}: no ${FRAMES_SIDECAR} at ${path} — it takes an earlier render's ${FRAMES_SIDECAR}, or the directory \`render --out\` wrote it into`);
    return { by: '--viewport-from', path, viewport: viewportOfFramesFile(readJsonFile(path), path) };
  } catch (err) {
    if (err instanceof ViewportError) throw new UsageError(err.message);
    throw err;
  }
}
