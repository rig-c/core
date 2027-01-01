import { basename, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { CompileError } from '../../errors.ts';
import { nearMisses } from '../../keys.ts';
import { splitRigSkin, type RigRegionAttachment, type RigSequence, type RigSpec } from '../../rig.ts';
import { refuseDefaultSkinContests } from '../skin-names.ts';
import { sequenceFrameRegion } from '../texture-attachments.ts';
import type { ImageSources } from './sources.ts';

export function gatherSkinImages(
  rig: RigSpec,
  rigSlotIndex: ReadonlyMap<string, number>,
  imagesDir: string,
  slotAttachments: ReadonlyMap<string, string[]>,
  { addImage, atlasIn, regionSource }: ImageSources,
) {
  /**
   * Measure and atlas the art ONE skin attachment names — once per file, not
   * once per placeholder (issue #555).
   *
   * 🚨 The defect this replaces. The gather loop below deduplicated the slot's
   * attachment NAMES, and the call to `addImage` stood behind that `continue`,
   * so a placeholder two skins fill reached the atlas with the FIRST skin's art
   * and every later skin's PNG was never opened. Measured on a two-skin rig
   * before the repair: without stated sizes the compile refused with *a region
   * needs width and height — give them, or give an "image" and rigc will measure
   * the PNG*, which is the message telling the author to give the image they
   * gave; with sizes stated it built and `A00_ROUNDTRIP_PARSE` refused the
   * skeleton with *Region not found in atlas: patch_b*. Neither names the cause,
   * and both are the doctrine's own second bullet inverted — a miss refused
   * under somebody else's name.
   *
   * ⚠️ Two skins may legitimately share one PNG, which is why this is not simply
   * `addImage` unguarded: `addImage` refuses any repeat of a region name, and a
   * placeholder both skins point at the SAME file is one region on purpose. The
   * distinction is the FILE, so that is what is compared — and two different
   * files whose basenames collide are refused here by name rather than aliased,
   * because the loser silently draws the winner's pixels at the winner's size
   * and the whole gate stays green (measured: 15 assertions passed on exactly
   * that rig).
   */
  const addSkinImage = (relPath: string, where: string): void => {
    const region = basename(relPath, '.png');
    const already = regionSource.get(region);
    if (already === undefined) {
      addImage(relPath, imagesDir, false);
      return;
    }
    const wanted = resolve(imagesDir, relPath);
    if (already === wanted) return; // one file, two attachments: one region, deliberately
    throw new CompileError(
      `${where}: "${relPath}" and the art already atlased as region "${region}" are two different files — ` +
        `${wanted} and ${already}. An atlas region is named by its PNG's basename, so only one of the two can ` +
        'hold that name and this attachment would draw the other file\'s pixels. Rename one of the PNGs.', 'CE_COMPILE_REGION_FILE_CONFLICT',
    );
  };

  /**
   * Measure and atlas every frame of one attachment's `sequence` — by NAME, the
   * way the loader will ask for them (issue #729).
   *
   * Frame `i` is the region `sequenceFrameRegion(stem, …, i)`; on the loose
   * route its pixels are the PNG of that name under the images directory, and
   * under `--atlas-in` they are the pack's region of that name. A frame that is
   * not there is refused with its number and the name looked for: the loader's
   * own miss is `Region not found in atlas: <name> (attachment: <name>)`, which
   * says neither that the region was frame 3 of a series nor which series.
   *
   * ⚠️ The region is the frame's FULL name, not a basename — an editor names a
   * series in an images subfolder `fx/flame_0001`, and that string is what the
   * loader looks up. A frame another attachment already atlased from the same
   * file is the same region on purpose, as `addSkinImage` allows for one PNG.
   */
  const addSequenceFrames = (stem: string, seq: RigSequence, where: string): void => {
    for (let i = 0; i < seq.count; i++) {
      const region = sequenceFrameRegion(stem, seq, i);
      const relPath = `${region}.png`;
      const wanted = resolve(imagesDir, relPath);
      const frame = `frame ${i} of ${seq.count} (number ${(seq.start ?? 1) + i})`;
      if (atlasIn === null && !existsSync(wanted)) {
        throw new CompileError(
          `${where}: sequence ${frame} is the region "${region}", and there is no PNG for it at ${wanted}. A ` +
            `sequence's frames are the regions "<stem><start + i>", zero-padded to "digits" — here stem ` +
            `${JSON.stringify(stem)}, start ${seq.start ?? 1}, digits ${seq.digits ?? 0} — and the compiler draws ` +
            'no frame in place of another. Add the file, or state the "count" the series really has.', 'CE_COMPILE_SEQUENCE_FRAME_PNG_MISSING',
        );
      }
      if (atlasIn !== null && !atlasIn.byName.has(region)) {
        const near = nearMisses(region, atlasIn.byName.keys());
        throw new CompileError(
          `${where}: sequence ${frame} is the region "${region}", which the atlas at ${atlasIn.path} does not have. ` +
            (near.length ? `Did you mean ${near.map((n) => JSON.stringify(n)).join(', ')}? ` : '') +
            `A sequence's frames are the regions "<stem><start + i>", zero-padded to "digits" — here stem ` +
            `${JSON.stringify(stem)}, start ${seq.start ?? 1}, digits ${seq.digits ?? 0} — and the compiler draws ` +
            'no frame in place of another.', 'CE_COMPILE_SEQUENCE_FRAME_REGION_MISSING',
        );
      }
      const already = regionSource.get(region);
      if (already === wanted) continue;
      if (already !== undefined) {
        throw new CompileError(
          `${where}: sequence ${frame} is the region "${region}", and the art already atlased under that name is ` +
            `${already}, not ${wanted}. One region name is one set of pixels, so this frame would draw the other ` +
            "file's. Rename one of them.", 'CE_COMPILE_SEQUENCE_FRAME_FILE_CONFLICT',
        );
      }
      // The directory the frame NAMES are relative to — the images root, not
      // the frame's own subfolder, because the region name carries the folder —
      // and only on the loose route: under `--atlas-in` the spec names no file
      // for a frame, where an `image` is still a file the spec names.
      addImage(relPath, imagesDir, false, region, atlasIn === null ? imagesDir : null);
    }
  };

  // Attachments the RIG declares. A cut with a manifest leaves `skins` empty and
  // gets its attachments from the parts above; a foreign skeleton has no manifest
  // and states them here. A slot filled from both is a compile error, because the
  // two would then be two records of one thing.
  const skinNames = Object.keys(rig.skins ?? {});
  // The two spellings of a skin entry, normalised once — every reader below takes
  // its attachments and its member lists from here rather than re-deciding which
  // form the spec used.
  const skinParts = new Map(
    skinNames.map((skinName) => [skinName, splitRigSkin(rig.skins![skinName], `rig skin "${skinName}"`)] as const),
  );
  const rigAttachmentNames = new Map<string, string[]>();
  for (const skinName of skinNames) {
    for (const [slotName, placeholders] of Object.entries(skinParts.get(skinName)!.attachments)) {
      if (!rigSlotIndex.has(slotName)) {
        throw new CompileError(`rig skin "${skinName}" gives attachments to slot "${slotName}", which the rig does not declare`, 'CE_COMPILE_SKIN_SLOT_UNKNOWN');
      }
      if (slotAttachments.has(slotName)) {
        throw new CompileError(
          `slot "${slotName}" is filled by a manifest part AND by rig skin "${skinName}"; one slot, one source of attachments`, 'CE_COMPILE_SLOT_ATTACHMENT_SOURCES_CONFLICT',
        );
      }
      const names = rigAttachmentNames.get(slotName) ?? [];
      for (const [placeholder, att] of Object.entries(placeholders)) {
        // Two concerns, two conditions. The list is the slot's PLACEHOLDER list
        // and a placeholder several skins fill belongs in it once; the art is
        // per ATTACHMENT, and there are as many of those as there are skins
        // filling it. Standing behind one `continue`, the second was the first's
        // arithmetic (issue #555).
        if (!names.includes(placeholder)) names.push(placeholder);
        const image = (att as RigRegionAttachment).image;
        if (typeof image === 'string') {
          addSkinImage(image, `skin "${skinName}" slot "${slotName}" attachment "${placeholder}"`);
        }
        // `parseRigSpec` has refused a sequence on any kind but these three and
        // proved its shape, so what is left is whether its frames exist. The stem
        // is the region `path` the attachment resolves through, which with no
        // `path` stated is the attachment's NAME — its stated `name`, else the
        // placeholder (`path = getValue(map, "path", name)`, issue #796).
        const sequence = (att as RigRegionAttachment).sequence;
        if (sequence !== undefined) {
          addSequenceFrames(
            (att as RigRegionAttachment).path ?? (att as RigRegionAttachment).name ?? placeholder,
            sequence,
            `skin "${skinName}" slot "${slotName}" attachment "${placeholder}"`,
          );
        }
      }
      rigAttachmentNames.set(slotName, names);
    }
  }
  // The one contested shape the editor cannot hold — a placeholder the default
  // skin shares with a named skin — refused here, off the normalised skin
  // table, before anything is built. Every other contested placeholder is
  // emitted exactly as the spec states it (issue #796).
  refuseDefaultSkinContests(skinNames, skinParts);

  return { rigAttachmentNames, skinNames, skinParts };
}
