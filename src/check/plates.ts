import type { AnimationCheck, FrameCheck } from './types.ts';
import type { Plate } from '../../tools/plate.ts';

/** How many worst frames a set prints when the whole set is too long to list. */
export const WORST_FRAMES = 8;
/** Sets no longer than this print every frame. */
const LIST_EVERY = 24;

/**
 * The frames worth printing: the worst by MAE, plus every change disagreement.
 *
 * The union matters rather than being tidy. The defects `FrameChange` exists to
 * catch are **cheap in MAE by construction** — a plateau sloped through by a
 * fraction of a pixel, a three-pixel reveal that did not fire — so a listing
 * ranked by MAE is exactly the listing that leaves them out. Rung 6's f65–f68 sit
 * near the bottom of that ranking.
 */
export function framesToList(anim: AnimationCheck, allFrames: boolean): FrameCheck[] {
  if (allFrames || anim.frames.length <= LIST_EVERY) return anim.frames;
  const chosen = new Set(
    [...anim.frames]
      .sort((a, b) => b.mae - a.mae)
      .slice(0, WORST_FRAMES)
      .map((f) => f.index),
  );
  for (const frame of anim.frames) if (frame.change && frame.change.verdict !== 'agrees') chosen.add(frame.index);
  return anim.frames.filter((f) => chosen.has(f.index));
}

/** The three rasters one frame's figures were computed on. */
export interface ComparedPlates {
  /** The reference frame, as read from `--frames`. */
  reference: Plate;
  /** The candidate, rendered onto the reference's grid over the frames' background. */
  candidate: Plate;
  /** Which pixels the candidate's geometry covers, 1 or 0 — half of the union alpha. */
  coverage: Uint8Array;
}

/**
 * The rasters behind the frames a report will list, kept at the moment they were
 * compared — what `check --out` draws its pictures from.
 *
 * ## Why they have to be kept, and why not all of them
 *
 * `checkOneSet` holds a frame's two plates for exactly one iteration (and the
 * previous frame's for the change measure); the difference is never a raster at
 * all, only a running sum. And which frames are *worth reading* is not known
 * until the set is finished, because it is the worst by MAE over all of them —
 * `framesToList` decides it at print time. So the choice is between re-rendering
 * the listed frames afterwards and keeping them now, and re-rendering is rejected:
 * a second render that agreed with the first would be a claim about the picture,
 * and this is meant to be the record of it.
 *
 * Keeping every frame is the other simple answer and it does not scale: one
 * frame at 256x116 is 261 KiB of plates and coverage, and a 300-frame set at
 * 512x512 would hold 675 MiB. So a set longer than the listing threshold keeps a
 * running top `WORST_FRAMES` by MAE — ties to the earlier index, which is the
 * order `framesToList`'s stable sort gives them — plus every frame whose change
 * disagrees, and drops the rest as it goes. `--all-frames` keeps everything,
 * because then everything is listed.
 *
 * 🔒 `framesToList` stays the one derivation of the listing. This only has to
 * keep a superset of it, and `writeCheckPictures` refuses by name a listed frame
 * it finds nothing kept for, so the two cannot disagree in silence.
 */
export class CheckPlates {
  /** Whether every compared frame is kept — `--all-frames`. */
  readonly every: boolean;
  private readonly kept = new Map<string, Map<number, ComparedPlates>>();
  /** Per set: whether the whole set will be listed, so everything is kept. */
  private readonly whole = new Map<string, boolean>();
  /** Per set: the running worst by MAE, worst first, at most `WORST_FRAMES`. */
  private readonly ranked = new Map<string, Array<{ index: number; mae: number }>>();
  /** Per set: frames kept because their change disagrees, whatever their MAE. */
  private readonly disagreeing = new Map<string, Set<number>>();
  private held = 0;
  /** The most bytes of raster this held at any one time — the cost `--out` adds. */
  peakBytes = 0;

  constructor(opts: { allFrames: boolean }) {
    this.every = opts.allFrames;
  }

  /** A set is about to be compared, over this many frame pairs. */
  begin(dir: string, compared: number): void {
    this.kept.set(dir, new Map());
    this.whole.set(dir, this.every || compared <= LIST_EVERY);
    this.ranked.set(dir, []);
    this.disagreeing.set(dir, new Set());
  }

  /** One frame has been compared: keep its plates if it can be listed. */
  offer(dir: string, check: FrameCheck, plates: ComparedPlates): void {
    const kept = this.kept.get(dir);
    const ranked = this.ranked.get(dir);
    const disagreeing = this.disagreeing.get(dir);
    if (kept === undefined || ranked === undefined || disagreeing === undefined) {
      throw new Error(`CheckPlates: set ${JSON.stringify(dir)} was offered a frame before it began`);
    }
    if (this.whole.get(dir) === true) {
      this.keep(kept, check.index, plates);
      return;
    }
    const disagrees = check.change !== null && check.change.verdict !== 'agrees';
    if (disagrees) disagreeing.add(check.index);
    // Frames arrive in index order, so a later frame that only ties the last
    // ranked one loses to it — exactly as the stable sort would place them.
    const enters = ranked.length < WORST_FRAMES || check.mae > ranked[ranked.length - 1].mae;
    if (enters) {
      let at = ranked.findIndex((r) => check.mae > r.mae);
      if (at < 0) at = ranked.length;
      ranked.splice(at, 0, { index: check.index, mae: check.mae });
      if (ranked.length > WORST_FRAMES) {
        const out = ranked.pop() as { index: number; mae: number };
        if (!disagreeing.has(out.index)) this.drop(kept, out.index);
      }
    }
    if (enters || disagrees) this.keep(kept, check.index, plates);
  }

  /** The plates kept for one frame of one set, if any. */
  of(dir: string, index: number): ComparedPlates | undefined {
    return this.kept.get(dir)?.get(index);
  }

  private keep(kept: Map<number, ComparedPlates>, index: number, plates: ComparedPlates): void {
    if (kept.has(index)) return;
    kept.set(index, plates);
    this.held += bytesOf(plates);
    if (this.held > this.peakBytes) this.peakBytes = this.held;
  }

  private drop(kept: Map<number, ComparedPlates>, index: number): void {
    const plates = kept.get(index);
    if (plates === undefined) return;
    kept.delete(index);
    this.held -= bytesOf(plates);
  }
}

function bytesOf(plates: ComparedPlates): number {
  return plates.reference.data.length + plates.candidate.data.length + plates.coverage.length;
}
