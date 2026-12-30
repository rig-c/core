import { join } from 'node:path';
import {
  type Viewport,
  viewportOfSize,
  renderFrame,
  type TextureSubstitution,
  substituteTexture,
  SHEET_FILE,
  SHEET_GAP,
} from '../render_shared.ts';
import { existsSync } from 'node:fs';
import { type AnimationCheck, type PreparedSet, type FrameCheck, type SheetCheck } from './types.ts';
import { type CheckPlates, WORST_FRAMES } from './plates.ts';
import type { Posable } from '../render.ts';
import { type RGBA, type Plate } from '../../tools/plate.ts';
import { isContent } from '../framing.ts';
import { type BoneChain } from '../chains.ts';
import { type ChainTally, checkOneFrame, chainChecks } from './measurement.ts';
import { frameChange } from './change.ts';
import { sheetGeometry, labelBox, validGridSize } from './sheet.ts';
import { framesOnDisk, readPlateFrom } from './reference.ts';
import { type SetFraming, framingOfViewport } from './prepare.ts';

export function checkOneSet(
  root: string,
  prepared: PreparedSet,
  posable: Pick<Posable, 'pages'>,
  framing: SetFraming,
  background: RGBA,
  chains: BoneChain[],
  /** Slot name → its index in `chains`. */
  chainOfSlot: Map<string, number>,
  /** The texture-only substitution to attribute against, when one was asked for. */
  substitution: TextureSubstitution | null,
  /** Region names it could not reach, unioned across every set by the caller. */
  unmatched: Set<string>,
  /** Where to keep the rasters of the frames the report will list — `null` keeps none. */
  plates: CheckPlates | null,
): AnimationCheck {
  const { set } = prepared;
  const viewport = framing.viewport;
  const blank: AnimationCheck = {
    dir: set.dir,
    animation: set.animation,
    candidateAnimation: prepared.candidateAnimation,
    fps: set.fps,
    referenceFrames: prepared.referenceFrames,
    candidateFrames: prepared.candidateFrames,
    compared: 0,
    meanMae: 0,
    meanMaeReference: 0,
    drawnRatio: 1,
    meanMaeFrame: 0,
    textureFloor: null,
    worstMae: 0,
    worstMaeFrame: -1,
    worstDrift: 0,
    worstDriftFrame: -1,
    worstDriftSlot: null,
    framesWithoutDrift: 0,
    changePairs: 0,
    changeDisagreements: 0,
    worstChangeFrame: -1,
    chains: [],
    chainDenominator: 0,
    unattributedError: 0,
    frames: [],
    viewport: framingOfViewport(viewport),
    framing: framing.how,
    framingFit: framing.fit,
    declaredBox: framing.declaredBox,
    sheet: null,
    notes: prepared.missing ? [prepared.missing] : [...framing.notes, ...prepared.notes],
  };
  if (prepared.missing !== null || prepared.pairs.length === 0) return blank;

  const frames: FrameCheck[] = [];
  let maeSum = 0;
  let maeReferenceSum = 0;
  let drawnRatioSum = 0;
  let maeFrameSum = 0;
  let worstMae = 0;
  let worstMaeFrame = -1;
  let worstDrift = 0;
  let worstDriftFrame = -1;
  let worstDriftSlot: string | null = null;
  let framesWithoutDrift = 0;
  let changePairs = 0;
  let changeDisagreements = 0;
  let worstChangeFrame = -1;
  let worstChangeGap = 0;
  // The previous frame's two plates, kept so each side can be compared against
  // ITSELF a frame earlier. Both are already rendered or read for this frame, so
  // holding one frame of each costs one extra plate and no extra work.
  let previous: { index: number; candidate: Plate; reference: Plate } | null = null;
  const tally: ChainTally = {
    error: new Array<number>(chains.length).fill(0),
    pixels: new Array<number>(chains.length).fill(0),
    unattributed: 0,
    total: 0,
  };

  // One page map for the substituted render, holding both sides: a piece whose
  // region the substituting atlas does not have keeps its own page, and a page
  // that happens to share a filename with one of the candidate's cannot shadow it
  // because `substituteTexture` prefixes every name it writes.
  const floorPages = substitution === null ? null : new Map([...posable.pages, ...substitution.pages]);
  const floorSum = { floor: 0, aboveFloor: 0, floorReference: 0, aboveFloorReference: 0 };
  plates?.begin(set.dir, prepared.pairs.length);

  for (const { index, file, frame } of prepared.pairs) {
    const reference = readPlateFrom(root, file);
    const rendered = renderFrame(frame, posable.pages, viewport, background);
    let floorPlate: Plate | null = null;
    if (substitution !== null && floorPages !== null) {
      const swapped = substituteTexture(frame, substitution);
      for (const name of swapped.unmatched) unmatched.add(name);
      floorPlate = renderFrame(swapped.frame, floorPages, viewport, background);
    }
    const { check, coverage } = checkOneFrame(
      index,
      file,
      frame,
      posable.pages,
      viewport,
      background,
      reference,
      rendered,
      chainOfSlot,
      tally,
      floorPlate,
    );
    check.change = previous && previous.index === index - 1 ? frameChange(previous, rendered, reference) : null;
    previous = { index, candidate: rendered, reference };
    // After the change is known, because whether a frame will be listed depends
    // on it — see `CheckPlates.offer`.
    plates?.offer(set.dir, check, { reference, candidate: rendered, coverage });
    frames.push(check);
    maeSum += check.mae;
    maeReferenceSum += check.maeReference;
    if (check.textureFloor !== null) {
      floorSum.floor += check.textureFloor.floor;
      floorSum.aboveFloor += check.textureFloor.aboveFloor;
      floorSum.floorReference += check.textureFloor.floorReference;
      floorSum.aboveFloorReference += check.textureFloor.aboveFloorReference;
    }
    drawnRatioSum += check.referencePixels === 0 ? 1 : check.candidatePixels / check.referencePixels;
    maeFrameSum += check.maeFrame;
    if (check.attributed === 0) framesWithoutDrift++;
    if (check.change) {
      changePairs++;
      if (check.change.verdict !== 'agrees') {
        changeDisagreements++;
        const gap = Math.abs(check.change.candidate - check.change.reference);
        if (gap > worstChangeGap) {
          worstChangeGap = gap;
          worstChangeFrame = index;
        }
      }
    }
    if (check.mae > worstMae) {
      worstMae = check.mae;
      worstMaeFrame = index;
    }
    if (check.worstDrift !== null && check.worstDrift > worstDrift) {
      worstDrift = check.worstDrift;
      worstDriftFrame = index;
      worstDriftSlot = check.worstSlot;
    }
  }

  // The frames the set does not commit as files, against the sheet that holds
  // them — see `SheetCheck`. After the frame loop, because it is measured in the
  // box that loop was measured in.
  const sheet = checkAgainstSheet(root, prepared, posable, viewport, background);

  return {
    ...blank,
    compared: frames.length,
    sheet: sheet.sheet,
    chains: chainChecks(chains, frames, tally),
    chainDenominator: tally.total,
    unattributedError: tally.unattributed,
    meanMae: maeSum / frames.length,
    meanMaeReference: maeReferenceSum / frames.length,
    drawnRatio: drawnRatioSum / frames.length,
    meanMaeFrame: maeFrameSum / frames.length,
    textureFloor:
      substitution === null
        ? null
        : {
            floor: floorSum.floor / frames.length,
            aboveFloor: floorSum.aboveFloor / frames.length,
            floorReference: floorSum.floorReference / frames.length,
            aboveFloorReference: floorSum.aboveFloorReference / frames.length,
          },
    worstMae,
    worstMaeFrame,
    worstDrift,
    worstDriftFrame,
    worstDriftSlot,
    framesWithoutDrift,
    changePairs,
    changeDisagreements,
    worstChangeFrame,
    frames,
    notes: [...framing.notes, ...prepared.notes, ...sheet.notes],
  };
}

/**
 * One frame set against its contact sheet, tile by tile.
 *
 * The candidate is rendered into the SAME world box the set was framed in, at the
 * sheet's own scale — so a set framed by `frames.json`'s own box is compared here
 * with no correction at all, and a set framed by a fit carries that fit (which,
 * for a stills-plus-sheet set, was measured on the stills). The report says which.
 */
function checkAgainstSheet(
  root: string,
  prepared: PreparedSet,
  posable: Pick<Posable, 'pages'>,
  viewport: Viewport,
  background: RGBA,
): { sheet: SheetCheck | null; notes: string[] } {
  const { set } = prepared;
  const file = join(root, set.dir, SHEET_FILE);
  if (!existsSync(file)) return { sheet: null, notes: [] };
  const onDisk = framesOnDisk(root, set.dir).length;
  if (!validGridSize(set.sampled, viewport.width, viewport.height)) {
    return {
      sheet: null,
      notes: [
        `${file} cannot be compared: found sampled=${set.sampled}, frame ${viewport.width}x${viewport.height} px. ` +
          'The tile count and both frame dimensions must be positive safe integers. Re-render the reference set.',
      ],
    };
  }
  // Every sampled frame already has a file of its own: the sheet is the same
  // pictures again, smaller, and measuring them twice would just report the
  // resampling.
  if (onDisk >= set.sampled) return { sheet: null, notes: [] };
  if (prepared.frames.length === 0) return { sheet: null, notes: [] };

  const plate = readPlateFrom(root, file);
  const geometry = sheetGeometry(plate, set.sampled, viewport.width, viewport.height);
  if (geometry === null) {
    return {
      sheet: null,
      notes: [
        `${file} is ${plate.width}x${plate.height} px, which is not a grid of ${set.sampled} tile(s) at the ` +
          `${viewport.width}x${viewport.height} aspect of these frames — so the whole shot was NOT compared, only ` +
          `the ${onDisk} still(s) on disk. Re-render the set with bench/render_reference.ts if the sheet is stale.`,
      ],
    };
  }

  const { columns, tileWidth, tileHeight, tileScale } = geometry;
  const tileViewport = viewportOfSize(
    viewport.minX,
    viewport.minY,
    viewport.maxX - viewport.minX,
    viewport.maxY - viewport.minY,
    viewport.scale * tileScale,
    tileWidth,
    tileHeight,
  );
  const compared = Math.min(set.sampled, prepared.frames.length);
  let maeSum = 0;
  let maeReferenceSum = 0;
  let worstMae = 0;
  let worstTile = -1;
  const per: Array<{ index: number; mae: number }> = [];
  for (let index = 0; index < compared; index++) {
    const frame = prepared.frames[index];
    const rendered = renderFrame(frame, posable.pages, tileViewport, background);
    const ox = SHEET_GAP + (index % columns) * (tileWidth + SHEET_GAP);
    const oy = SHEET_GAP + Math.floor(index / columns) * (tileHeight + SHEET_GAP);
    const label = labelBox(index);
    let union = 0;
    let referencePixels = 0;
    let sum = 0;
    for (let y = 0; y < tileHeight; y++) {
      for (let x = 0; x < tileWidth; x++) {
        if (y < label.height && x < label.width) continue;
        const sx = ox + x;
        const sy = oy + y;
        if (sx >= plate.width || sy >= plate.height) continue;
        const inReference = isContent(plate, sx, sy, background);
        const inCandidate = isContent(rendered, x, y, background);
        if (inReference) referencePixels++;
        if (!inReference && !inCandidate) continue;
        const a = rendered.get(x, y);
        const b = plate.get(sx, sy);
        union++;
        sum += (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;
      }
    }
    const mae = union === 0 ? 0 : sum / union;
    maeSum += mae;
    maeReferenceSum += referencePixels === 0 ? 0 : sum / referencePixels;
    per.push({ index, mae });
    if (mae > worstMae) {
      worstMae = mae;
      worstTile = index;
    }
  }
  per.sort((a, b) => b.mae - a.mae);
  return {
    sheet: {
      file,
      columns,
      tileWidth,
      tileHeight,
      tileScale,
      tiles: set.sampled,
      compared,
      meanMae: compared === 0 ? 0 : maeSum / compared,
      meanMaeReference: compared === 0 ? 0 : maeReferenceSum / compared,
      worstMae,
      worstTile,
      worst: per.slice(0, WORST_FRAMES),
    },
    notes: [],
  };
}
