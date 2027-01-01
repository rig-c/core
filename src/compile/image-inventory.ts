import { resolve } from 'node:path';
import type { RigSpec } from '../rig.ts';
import type { DroppedState, FaceManifest, FaceManifestPart } from '../types.ts';
import { readAtlasIn } from './atlas-source.ts';
import { gatherManifestImages } from './image-inventory/manifest-images.ts';
import { manifestParts } from './image-inventory/manifest-parts.ts';
import { gatherSkinImages } from './image-inventory/rig-skins.ts';
import { imageSources } from './image-inventory/sources.ts';

/** Resolve the images and atlas together so each region has one source. */
export function gatherImages(
  rig: RigSpec,
  manifest: FaceManifest | null,
  manifestDir: string | null,
  imagesDir: string,
  outDir: string,
  opts: { atlasInPath?: string },
  droppedStates: DroppedState[],
  checkRing: (part: FaceManifestPart) => void,
) {
  const atlasIn = opts.atlasInPath === undefined ? null : readAtlasIn(resolve(opts.atlasInPath));
  const sources = imageSources(atlasIn, outDir);
  const rigSlotIndex = new Map(rig.slots.map((slot, i) => [slot.name, i]));
  const { parts, absentParts, meshBudget } = manifestParts(rig, rigSlotIndex, manifest, checkRing);
  const slotAttachments = gatherManifestImages(parts, manifest, manifestDir, opts.atlasInPath, droppedStates, sources);
  const { rigAttachmentNames, skinNames, skinParts } = gatherSkinImages(rig, rigSlotIndex, imagesDir, slotAttachments, sources);

  return {
    images: sources.images, atlasIn, atlasText: sources.atlasText(), partDirs: sources.partDirs, parts, absentParts, meshBudget,
    slotAttachments, rigAttachmentNames, skinNames, skinParts,
  };
}
