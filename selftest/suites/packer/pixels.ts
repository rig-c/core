import { extractRegion } from '../../../src/atlas.ts';
import { Plate } from '../../../tools/plate.ts';
import type { PackerContext } from './context.ts';

export function checkPixelLift(say: PackerContext['say']): void {
  const page = new Plate(4, 3);
  page.data.set([1, 2, 3, 0, 11, 12, 13, 255], 4);
  page.data.set([21, 22, 23, 255, 31, 32, 33, 0], 20);
  const region = {
    name: 'trimmed', index: 0, x: 1, y: 0, width: 2, height: 2,
    originalWidth: 3, originalHeight: 4, offsetX: 1, offsetY: 1, degrees: 37,
  };
  const trimmed = new Uint8Array(48);
  trimmed.set([1, 2, 3, 0, 11, 12, 13, 255], 16);
  trimmed.set([21, 22, 23, 255, 31, 32, 33, 0], 28);
  const clipped = new Uint8Array(48);
  clipped.set([11, 12, 13, 255], 12);
  clipped.set([31, 32, 33, 0], 24);
  const lifted = extractRegion(page, region);
  const clippedLift = extractRegion(page, { ...region, offsetX: -1 });
  const trimDiff = lifted.data.findIndex((value, i) => value !== trimmed[i]);
  const clipDiff = clippedLift.data.findIndex((value, i) => value !== clipped[i]);
  say(
    'PK108_UNTURNED_LIFTS_KEEP_TRIM_TRANSPARENCY_AND_CLIP_THE_DESTINATION',
    lifted.width === 3 && lifted.height === 4 && clippedLift.width === 3 && clippedLift.height === 4 &&
      trimDiff === -1 && clipDiff === -1,
    `first differing bytes for trimmed and clipped lifts: ${trimDiff}, ${clipDiff} (−1 means identical)`,
    'an unrecognized rotation reads unturned, trim adds transparent borders, and clipping keeps the source column and RGBA bytes aligned',
  );
}
