import type { BoneChain } from '../chains.ts';
import type { FrameCheck, ChainCheck } from './types.ts';
import { isAttributable, searchRadius, componentField, matchSlots } from '../slots.ts';
import { type Footprint, type Frame, type Viewport, frameGeometry } from '../render_shared.ts';
import type { Plate, RGBA } from '../../tools/plate.ts';
import { isContent } from '../framing.ts';

/**
 * Roll a set's frames up into one row per chain — the dashboard's rows.
 *
 * A chain that owns no slot is left out: it has nothing to attribute, and a row of
 * dashes in every set is noise in a table read sixteen times. The roster at the
 * foot of the report still lists it, so the account of where every bone went stays
 * complete.
 */
export function chainChecks(chains: BoneChain[], frames: FrameCheck[], tally: ChainTally): ChainCheck[] {
  const out: ChainCheck[] = [];
  chains.forEach((chain, index) => {
    if (chain.slots.length === 0) return;
    const own = new Set(chain.slots);
    const drew = new Set<string>();
    let worstDrift = 0;
    let worstDriftSlot: string | null = null;
    let worstDriftFrame = -1;
    let driftSum = 0;
    let driftSamples = 0;
    let driftFrames = 0;
    for (const frame of frames) {
      let sampled = false;
      for (const track of frame.slots) {
        if (!own.has(track.slot)) continue;
        if (track.candidate !== null) drew.add(track.slot);
        if (!isAttributable(track)) continue;
        const drift = track.drift as number;
        driftSum += drift;
        driftSamples++;
        sampled = true;
        if (drift > worstDrift) {
          worstDrift = drift;
          worstDriftSlot = track.slot;
          worstDriftFrame = frame.index;
        }
      }
      if (sampled) driftFrames++;
    }
    out.push({
      chain: chain.name,
      slots: chain.slots.length,
      drewSlots: drew.size,
      worstDrift,
      worstDriftSlot,
      worstDriftFrame,
      meanDrift: driftSamples === 0 ? 0 : driftSum / driftSamples,
      driftSamples,
      driftFrames,
      error: tally.error[index],
      referencePixels: tally.pixels[index],
      mae: tally.pixels[index] === 0 ? 0 : tally.error[index] / tally.pixels[index],
      maeShare: tally.total === 0 ? 0 : tally.error[index] / tally.total,
    });
  });
  return out;
}

/**
 * A set's error, being split between the candidate's chains as its frames are read.
 *
 * Carried across frames rather than parked on each `FrameCheck` because a share is
 * a fact about the SET — and because a per-frame array of it would land in every
 * `--json` report and every `bench.json` for a number nobody reads per frame.
 */
export interface ChainTally {
  /** Absolute difference over reference-drawn pixels attributed to each chain. */
  error: number[];
  /** How many such pixels each chain took. */
  pixels: number[];
  /** The same, over reference pixels no chain could take — the candidate drew nothing. */
  unattributed: number;
  /** Every reference-drawn pixel's difference, chain or not: the share's denominator. */
  total: number;
}

/** How much a diagonal step costs the chamfer pass below. */
const DIAGONAL_STEP = Math.SQRT2;

/**
 * Give every pixel of the frame the chain whose ink is nearest to it.
 *
 * Two chamfer passes over the owner mask — forward then backward, propagating
 * (distance, label) together. It is an approximate Euclidean transform and that is
 * enough: what it decides is which of a handful of well-separated regions a pixel
 * belongs to, not a distance anybody reads.
 *
 * ⚠️ Nearest **ink the candidate drew**, so a chain that draws nothing seeds
 * nothing and is handed no pixels at all — its share reads 0 % while its slots are
 * missing entirely. That is why the table prints `drewSlots` beside the share: 0 %
 * on `0/3 slots` is the loudest row here, not the quietest one.
 *
 * The distance comes back with the label because the caller bounds it — see
 * `chainRadii`.
 */
function nearestOwner(owner: Int32Array, width: number, height: number): { label: Int32Array; dist: Float32Array } {
  const label = Int32Array.from(owner);
  const dist = new Float32Array(width * height);
  for (let i = 0; i < label.length; i++) dist[i] = label[i] >= 0 ? 0 : Infinity;
  const relax = (at: number, from: number, step: number): void => {
    const reach = dist[from] + step;
    if (reach >= dist[at]) return;
    dist[at] = reach;
    label[at] = label[from];
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x;
      if (x > 0) relax(at, at - 1, 1);
      if (y > 0) {
        relax(at, at - width, 1);
        if (x > 0) relax(at, at - width - 1, DIAGONAL_STEP);
        if (x + 1 < width) relax(at, at - width + 1, DIAGONAL_STEP);
      }
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const at = y * width + x;
      if (x + 1 < width) relax(at, at + 1, 1);
      if (y + 1 < height) {
        relax(at, at + width, 1);
        if (x + 1 < width) relax(at, at + width + 1, DIAGONAL_STEP);
        if (x > 0) relax(at, at + width - 1, DIAGONAL_STEP);
      }
    }
  }
  return { label, dist };
}

/**
 * How far each chain's attribution may reach, in frame pixels.
 *
 * The same judgement `src/slots.ts` makes about a slot — *past about its own long
 * side a part no longer overlaps where it was, and something out there is another
 * object rather than this one moved* — applied to the chain's own drawn box. Past
 * it, reference ink is left **unattributed** instead of being handed to whichever
 * chain happens to be nearest.
 *
 * ⚠️ This is the bound that keeps the dashboard honest about its own limits, and
 * it is a bound rather than a fix. Nothing candidate-side can know which part of
 * the REFERENCE a pixel belonged to; nearest-ink is a good guess while the figure
 * is roughly in place and a bad one once a part has left. So a part displaced past
 * its own size stops being blamed on its neighbour and starts showing up in the
 * `(unattributed)` row, next to the `reference component(s) no slot reaches` count
 * that says the same thing a different way.
 */
function chainRadii(
  footprints: Map<string, Footprint>,
  chainOfSlot: Map<string, number>,
  chains: number,
): Float64Array {
  const minX = new Float64Array(chains).fill(Infinity);
  const minY = new Float64Array(chains).fill(Infinity);
  const maxX = new Float64Array(chains).fill(-Infinity);
  const maxY = new Float64Array(chains).fill(-Infinity);
  for (const [slot, foot] of footprints) {
    const chain = chainOfSlot.get(slot);
    if (chain === undefined || foot.pixels === 0) continue;
    if (foot.minX < minX[chain]) minX[chain] = foot.minX;
    if (foot.minY < minY[chain]) minY[chain] = foot.minY;
    if (foot.maxX > maxX[chain]) maxX[chain] = foot.maxX;
    if (foot.maxY > maxY[chain]) maxY[chain] = foot.maxY;
  }
  const out = new Float64Array(chains);
  for (let i = 0; i < chains; i++) {
    out[i] = maxX[i] < minX[i] ? -1 : searchRadius(maxX[i] - minX[i], maxY[i] - minY[i]);
  }
  return out;
}

export function checkOneFrame(
  index: number,
  file: string,
  frame: Frame,
  pages: Map<string, Plate>,
  viewport: Viewport,
  background: RGBA,
  reference: Plate,
  /** The candidate's own frame, rendered by the caller — it needs it too. */
  rendered: Plate,
  /** Slot name → chain index, for the per-chain split. */
  chainOfSlot: Map<string, number>,
  /** Accumulated across the set by the caller — see `ChainTally`. */
  tally: ChainTally,
  /**
   * The same frame drawn through another atlas's texels, when one was asked for —
   * see `TextureFloor`. `null` is the ordinary case and costs nothing.
   */
  floorPlate: Plate | null,
): { check: FrameCheck; coverage: Uint8Array } {
  const { coverage, footprints, owner } = frameGeometry(frame, pages, viewport, chainOfSlot);
  // Only worth the transform when something was drawn to be nearest TO.
  const nearest =
    owner !== null && owner.some((at) => at >= 0) ? nearestOwner(owner, viewport.width, viewport.height) : null;
  const radii = chainRadii(footprints, chainOfSlot, tally.error.length);

  let union = 0;
  let candidatePixels = 0;
  let referencePixels = 0;
  let sum = 0;
  let sumAll = 0;
  // The decomposition's two numerators, over exactly the pixels `sum` runs over —
  // one denominator for all three figures is what makes the triangle bound in
  // `TextureFloor` hold as arithmetic rather than as an approximation.
  let floorSum = 0;
  let aboveSum = 0;
  let floorReferenceSum = 0;
  let aboveReferenceSum = 0;
  for (let y = 0; y < viewport.height; y++) {
    for (let x = 0; x < viewport.width; x++) {
      const inCandidate = coverage[y * viewport.width + x] === 1;
      const inReference = isContent(reference, x, y, background);
      if (inCandidate) candidatePixels++;
      if (inReference) referencePixels++;
      const a = rendered.get(x, y);
      const b = reference.get(x, y);
      const delta = (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;
      sumAll += delta;
      if (floorPlate !== null && (inCandidate || inReference)) {
        const f = floorPlate.get(x, y);
        const floor = (Math.abs(a[0] - f[0]) + Math.abs(a[1] - f[1]) + Math.abs(a[2] - f[2])) / 3;
        const above = (Math.abs(f[0] - b[0]) + Math.abs(f[1] - b[1]) + Math.abs(f[2] - b[2])) / 3;
        floorSum += floor;
        aboveSum += above;
        if (inReference) {
          floorReferenceSum += floor;
          aboveReferenceSum += above;
        }
      }
      if (inReference) {
        // The share's denominator is the reference's own drawn pixels, and the
        // split is over exactly those — issue #119's lesson, as a partition.
        tally.total += delta;
        const at = y * viewport.width + x;
        const found = nearest === null ? -1 : nearest.label[at];
        const chain = found >= 0 && nearest !== null && nearest.dist[at] <= radii[found] ? found : -1;
        if (chain >= 0) {
          tally.error[chain] += delta;
          tally.pixels[chain]++;
        } else {
          tally.unattributed += delta;
        }
      }
      if (!inCandidate && !inReference) continue;
      union++;
      sum += delta;
    }
  }

  const field = componentField(reference, background);
  const components = field.components;
  const { tracks, matchedComponents } = matchSlots(footprints, field, {
    frame,
    pages,
    viewport,
    background,
    reference,
  });

  let worstDrift: number | null = null;
  let worstSlot: string | null = null;
  let attributed = 0;
  let drawn = 0;
  for (const track of tracks) {
    if (track.candidate !== null) drawn++;
    if (!isAttributable(track)) continue;
    attributed++;
    if (worstDrift === null || (track.drift as number) > worstDrift) {
      worstDrift = track.drift;
      worstSlot = track.slot;
    }
  }

  const check: FrameCheck = {
    index,
    file,
    mae: union === 0 ? 0 : sum / union,
    // The same numerator over a denominator the candidate does not control — see
    // `FrameCheck.maeReference`. Both figures are already in hand here, which is
    // why the second one costs nothing to publish.
    maeReference: referencePixels === 0 ? 0 : sum / referencePixels,
    maeFrame: sumAll / (viewport.width * viewport.height),
    unionPixels: union,
    candidatePixels,
    referencePixels,
    components: components.length,
    unmatchedComponents: components.length - matchedComponents,
    worstSlot,
    worstDrift,
    attributed,
    drawn,
    slots: tracks,
    // Filled in by the caller, which is the only place that has the frame before
    // this one — see `frameChange`.
    change: null,
    textureFloor:
      floorPlate === null
        ? null
        : {
            floor: union === 0 ? 0 : floorSum / union,
            aboveFloor: union === 0 ? 0 : aboveSum / union,
            floorReference: referencePixels === 0 ? 0 : floorReferenceSum / referencePixels,
            aboveFloorReference: referencePixels === 0 ? 0 : aboveReferenceSum / referencePixels,
          },
  };
  // The coverage goes back beside the figures because the union it defines is the
  // one a `--out` difference pane is drawn over — see `CheckPlates`.
  return { check, coverage };
}
