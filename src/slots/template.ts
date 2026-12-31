import { Plate } from '../../tools/plate.ts';
import { backgroundDistance } from '../framing.ts';
import { frameGeometry, pageFor, projector, rasterisePiece, type Footprint } from '../render_shared.ts';
import { checkBackground } from './inputs.ts';
import type { SlotSource } from './types.ts';

/** How many template pixels a correlation samples, at most. */
const MAX_SAMPLES = 256;

export interface Template {
  /** Patch origin in frame pixels. */
  ox: number;
  oy: number;
  width: number;
  height: number;
  /** The slot alone, composited over the background. */
  patch: Plate;
  /** Offsets into the patch that carry the slot's own VISIBLE pixels. */
  samples: Int32Array;
  /** Mean distance from the background over those samples: how visible it is. */
  contrast: number;
  /** How much of the slot's own ink reaches the picture, and how much does not. */
  ink: number;
  covered: number;
}

/**
 * A template to correlate, or why this slot has none.
 *
 * `covered` is a *reported* outcome and not a quiet miss: a slot every pixel of
 * which the candidate draws over has no position to measure, and saying so is a
 * different fact from a correlation that searched and found nothing.
 */
type TemplateOutcome =
  | { kind: 'template'; template: Template }
  | { kind: 'undrawn' }
  | { kind: 'covered'; ink: number; width: number; height: number };

/**
 * Which slot you would SEE at each pixel of the CANDIDATE's own frame.
 *
 * The composite's own rule, last writer wins, over the candidate's pieces in draw
 * order — `frameGeometry`'s owner mask, which already computes exactly this for
 * the chain split. It is entirely candidate-side: what it answers is *which of my
 * template's pixels do I myself cover*, which is a fact about the thing being
 * looked for and never a reading of the reference.
 *
 * ⚠️ So it is one-sided by construction, and that is the honest half to have. A
 * pixel the candidate leaves visible may be covered in the reference, and nothing
 * here can know it; what it removes is the half that is knowable, which is the
 * half that was moving the answer.
 */
export interface VisibleField {
  owner: Int32Array;
  idOf: Map<string, number>;
  width: number;
  height: number;
}

export function visibleField(source: SlotSource): VisibleField {
  checkBackground('template', source.background);
  const idOf = new Map<string, number>();
  for (const piece of source.frame.pieces) if (!idOf.has(piece.slot)) idOf.set(piece.slot, idOf.size);
  const { owner } = frameGeometry(source.frame, source.pages, source.viewport, idOf);
  return {
    owner: owner ?? new Int32Array(source.viewport.width * source.viewport.height).fill(-1),
    idOf,
    width: source.viewport.width,
    height: source.viewport.height,
  };
}

/**
 * The slot on its own, over the background, at the size it drew — sampled only
 * where the candidate's own composite lets it show.
 *
 * Its own pieces and nothing else — the point of the fallback is that the
 * reference merged this part with its neighbours, so the thing being looked for
 * has to be the part rather than the blob.
 *
 * 🚨 And only the pixels of it that reach the picture. A template pixel the
 * candidate draws something over cannot match the reference at the true offset,
 * so it contributes a residual at *every* offset and the correlation is reading
 * the occluder rather than the part — issue #698's whole finding. ⚠️ It is not a
 * flat penalty that cancels: sliding the template moves those samples onto other
 * pixels, and where the visible basin is shallow their gradient is what decides
 * the winner. `contrast` is taken over the same retained samples, so the residual
 * test below compares two figures measured on one population.
 */
export function templateFor(slot: string, foot: Footprint, source: SlotSource, visible: VisibleField): TemplateOutcome {
  const ox = Math.floor(foot.minX);
  const oy = Math.floor(foot.minY);
  const width = Math.ceil(foot.maxX) - ox;
  const height = Math.ceil(foot.maxY) - oy;
  if (width <= 0 || height <= 0) return { kind: 'undrawn' };
  const patch = new Plate(width, height);
  const bg = source.background;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) patch.set(x, y, bg);
  const project = projector(source.viewport);
  const shifted = (wx: number, wy: number): [number, number] => {
    const [px, py] = project(wx, wy);
    return [px - ox, py - oy];
  };
  let drew = false;
  for (const piece of source.frame.pieces) {
    if (piece.slot !== slot) continue;
    rasterisePiece(pageFor(source.pages, piece), piece, shifted, { width, height }, (px, py, r, g, b, a) => {
      patch.blend(px, py, [r, g, b, a]);
      drew = true;
    });
  }
  if (!drew) return { kind: 'undrawn' };

  const own = visible.idOf.get(slot) ?? -1;
  const hits: number[] = [];
  let ink = 0;
  let sum = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const d = backgroundDistance(patch, x, y, bg);
      if (d <= 0) continue;
      ink++;
      const fx = ox + x;
      const fy = oy + y;
      // Off the frame counts as covered: a pixel outside the reference compares
      // against the background at every offset, which is the same constant.
      if (fx < 0 || fy < 0 || fx >= visible.width || fy >= visible.height) continue;
      if (visible.owner[fy * visible.width + fx] !== own) continue;
      hits.push(y * width + x);
      sum += d;
    }
  }
  if (ink === 0) return { kind: 'undrawn' };
  if (hits.length === 0) return { kind: 'covered', ink, width, height };
  const stride = Math.max(1, Math.ceil(hits.length / MAX_SAMPLES));
  const samples: number[] = [];
  for (let i = 0; i < hits.length; i += stride) samples.push(hits[i]);
  return {
    kind: 'template',
    template: {
      ox,
      oy,
      width,
      height,
      patch,
      samples: Int32Array.from(samples),
      contrast: sum / hits.length,
      ink,
      covered: ink - hits.length,
    },
  };
}
