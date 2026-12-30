import { basename, dirname, relative, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { CompileError } from '../errors.ts';
import { nearMisses } from '../keys.ts';
import { type CompileResult, type CompiledImage, type DroppedState, type FaceManifest } from '../types.ts';
import { splitRigSkin, type RigRegionAttachment, type RigSequence, type RigSpec } from '../rig.ts';
import { canonicalAtlasShape, rewritePageNames } from '../atlas.ts';
import { buildAtlasText, fromLoosePng, readAtlasIn, resolveFromAtlas } from './atlas-source.ts';
import { sequenceFrameRegion } from './texture-attachments.ts';
import { rigSlotOf, isBasePlate, meshControlBones } from './manifest-attachments.ts';
import { partWindow } from './bones.ts';
import { refuseDefaultSkinContests } from './skin-names.ts';

/** Resolve the images and atlas together so each region has one source. */
export function gatherImages(
  rig: RigSpec,
  manifest: FaceManifest | null,
  manifestDir: string | null,
  imagesDir: string,
  outDir: string,
  opts: { atlasInPath?: string },
  droppedStates: DroppedState[],
) {
  // -- 1. gather images ------------------------------------------------------
  // Region name = attachment name = PNG basename.
  const images: CompiledImage[] = [];
  // `droppedStates` is the caller's array rather than a local one, so a refusal
  // raised further down still leaves the drops somewhere `compile` can read.
  const seenRegions = new Set<string>();
  /**
   * Region name -> the absolute path of the file whose pixels that region holds.
   *
   * ⭐ A region is named by its PNG's **basename**, so two files in two
   * directories can want one name, and the loser draws the winner's art with
   * nothing said (issue #555). `seenRegions` answers "is this name taken"; this
   * answers "by what", which is the half a refusal has to name — and it is the
   * same record that lets one PNG legitimately serve two skins.
   */
  const regionSource = new Map<string, string>();
  /**
   * Every directory the spec names a part PNG in — `skeletonImagesPath` reads it.
   * Recorded from the spec's own path whether or not the pixels came from there:
   * `--atlas-in` changes the pixel source, not where the rig says its parts are,
   * and the skeleton has to stay byte-identical between the two (PK11).
   */
  const partDirs = new Set<string>();

  /** The pre-packed atlas `--atlas-in` named, parsed once, or null. */
  const atlasIn = opts.atlasInPath === undefined ? null : readAtlasIn(resolve(opts.atlasInPath));

  const addImage = (
    relPath: string,
    baseDir: string,
    isBase: boolean,
    region: string = basename(relPath, '.png'),
    /**
     * The directory this part counts as named in, for `skeletonImagesPath`, or
     * `null` for none. Default: the file's own directory, as it always was.
     */
    partDir: string | null = dirname(resolve(baseDir, relPath)),
  ): CompiledImage => {
    if (seenRegions.has(region)) {
      throw new CompileError(`duplicate region name "${region}" (${relPath})`, 'CE_COMPILE_REGION_NAME_DUPLICATE');
    }
    const loosePath = resolve(baseDir, relPath);
    const img =
      atlasIn === null
        ? fromLoosePng(relPath, loosePath, region, isBase, outDir)
        : resolveFromAtlas(relPath, region, isBase, outDir, atlasIn);
    seenRegions.add(region);
    regionSource.set(region, loosePath);
    if (partDir !== null) partDirs.add(partDir);
    images.push(img);
    return img;
  };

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

  // A manifest may name a part the cut does not carry. A formation can declare
  // more slots than any one cut fills, and a cut that shares a sprite with the
  // scene around it has no plate of its own to point at — the manifest then
  // records the part as `image: null` with no window at all. That entry is a
  // documented ABSENCE, not a part — and it used to crash the compiler on its
  // missing `offset` rather than being tolerated, so "the optional slots are
  // optional" needed this line to actually be true.
  const absentParts: CompileResult['absentParts'] = [];
  const declaredParts = (manifest?.parts ?? []).filter((part) => {
    if (part.image === null && !part.states) {
      absentParts.push({ slot: rigSlotOf(part), why: 'manifest declares `image: null` and no states' });
      return false;
    }
    return true;
  });
  // ⚠️ `rig_slot` is the join key, not `slot`. A cut manifest that doubles as the
  // art pipeline's record carries slot names of its own and that pipeline's
  // scripts select on them; the rig's slot table is what the runtime, the tooling
  // and the viewer join on. So the mapping is manifest data, and the rig's table
  // stays single-valued — one name per slot, which is the only way A26 and a
  // "hide this slot" probe can mean the same thing on every cut.
  const parts = declaredParts
    .map((part) => (part.rig_slot && part.rig_slot !== part.slot ? { ...part, slot: part.rig_slot } : part))
    .sort((a, b) => a.draw_order - b.draw_order);

  const rigSlotIndex = new Map(rig.slots.map((slot, i) => [slot.name, i]));
  for (const part of parts) {
    if (!rigSlotIndex.has(part.slot)) {
      throw new CompileError(
        `the manifest binds a part to slot "${part.slot}" (via rig_slot), which the rig "${rig.name}" does not declare — add the slot to the rig rather than inventing one here`, 'CE_COMPILE_MANIFEST_SLOT_UNKNOWN',
      );
    }
  }
  // 🔑 Two files now state a draw order — the manifest's `draw_order` numbers and
  // the rig's slot array — and two sources for one fact is how they come to
  // disagree. The rig's array wins (it IS the emitted order, which is Spine's own
  // semantics), and a manifest that orders its parts differently is refused here
  // rather than silently overruled.
  let orderCursor = -1;
  for (const part of parts) {
    const at = rigSlotIndex.get(part.slot)!;
    if (at < orderCursor) {
      throw new CompileError(
        `the manifest draws "${part.slot}" (draw_order ${part.draw_order}) out of the rig's slot order; the rig's slots array IS the draw order`, 'CE_COMPILE_MANIFEST_DRAW_ORDER_MISMATCH',
      );
    }
    orderCursor = at;
  }

  /** slot -> [attachment names], in the order the manifest lists the states. */
  const slotAttachments = new Map<string, string[]>();

  // Mesh parts, checked against the rig's budget before any geometry runs.
  const meshBudget = rig.invariants?.meshSlots ?? 0;
  const meshParts = parts.filter((part) => part.mesh);
  if (meshParts.length > meshBudget) {
    throw new CompileError(
      `${meshParts.length} mesh slot(s) declared but the rig "${rig.name}" allows ${meshBudget}` +
        ' — raise `invariants.meshSlots` in the rig spec if that budget is the thing being changed', 'CE_COMPILE_MANIFEST_MESH_SLOT_BUDGET',
    );
  }
  for (const part of meshParts) {
    if (isBasePlate(part, manifest!)) {
      // A base plate mesh is a full-frame canvas every frame.
      throw new CompileError(`slot "${part.slot}" is the base plate; it must never be a mesh`, 'CE_COMPILE_BASE_PLATE_MESH');
    }
    const spec = part.mesh!;
    const kind = spec.kind ?? 'ring';
    if (kind === 'ring') {
      if (!part.polygon?.length) {
        throw new CompileError(`slot "${part.slot}" declares a ring mesh but has no polygon to use as its rim`, 'CE_COMPILE_RING_POLYGON_MISSING');
      }
      if (spec.hull !== 'polygon') {
        throw new CompileError(`slot "${part.slot}": mesh.hull must be "polygon", got ${JSON.stringify(spec.hull)}`, 'CE_COMPILE_RING_HULL_INVALID');
      }
      if (!spec.center || spec.inner === undefined) {
        throw new CompileError(`slot "${part.slot}": a ring mesh needs mesh.center and mesh.inner`, 'CE_COMPILE_RING_PARAMETERS_MISSING');
      }
    } else {
      if (!spec.rows || !spec.chain?.length) {
        throw new CompileError(`slot "${part.slot}": a ribbon mesh needs mesh.rows and a mesh.chain`, 'CE_COMPILE_RIBBON_PARAMETERS_MISSING');
      }
    }
    if (!meshControlBones(part).length) {
      throw new CompileError(`slot "${part.slot}": a mesh with no control bone deforms nothing`, 'CE_COMPILE_MESH_CONTROL_BONE_MISSING');
    }
  }

  /**
   * How to name the thing whose size disagreed with the spec.
   *
   * ⭐ The message has to say which of the two it MEASURED, because the remedy is
   * different: a loose PNG is re-exported, an atlas region is repacked or the
   * spec is wrong about which region it wanted. Reading "torso.png is 40x80 but
   * the window is 40x81" while no torso.png was ever opened is the sort of
   * message that sends an author to the wrong file.
   */
  const measuredFrom = (img: CompiledImage, relPath: string): string =>
    img.atlas === undefined
      ? relPath
      : `region "${img.region}" of ${opts.atlasInPath!} (declared ${img.atlas.originalWidth}x${img.atlas.originalHeight} ` +
        `by its offsets${img.atlasScale === undefined ? '' : `, at scale: ${img.atlasScale}`})`;

  for (const part of parts) {
    const win = partWindow(part, manifest!);
    if (part.image) {
      // One unconditional attachment: the base plate, and every joint part.
      const img = addImage(part.image, manifestDir!, isBasePlate(part, manifest!));
      if (img.width !== win.w || img.height !== win.h) {
        throw new CompileError(
          `${measuredFrom(img, part.image)} is ${img.width}x${img.height} but the manifest window for "${part.slot}" is ${win.w}x${win.h}`, 'CE_COMPILE_MANIFEST_WINDOW_SIZE_MISMATCH',
        );
      }
      slotAttachments.set(part.slot, [img.region]);
      continue;
    }
    const names: string[] = [];
    for (const [state, relPath] of Object.entries(part.states ?? {})) {
      if (relPath === null) continue; // base pixels show through; nothing to emit
      // A manifest can outlive a state whose art was dropped. It still lists
      // it, so the compiler reports the gap rather than pretending either way —
      // and under `--atlas-in` the same question is asked of the atlas, because
      // there the pack IS where the art either is or is not. An OPTIONAL state
      // absent from the pack is that same documented gap; the unconditional
      // `part.image` above is the one that refuses by name (`resolveFromAtlas`).
      const absPath = resolve(manifestDir!, relPath);
      const present = atlasIn === null ? existsSync(absPath) : atlasIn.byName.has(basename(relPath, '.png'));
      if (!present) {
        droppedStates.push({
          slot: part.slot,
          state,
          path: relPath,
          // The DROP line has to name what was CONSULTED. "no PNG at
          // parts/iris_open.png" is a lie about an `--atlas-in` build, which
          // opened no such file, and it sends the reader to a directory instead
          // of to the pack that is missing the region.
          ...(atlasIn === null
            ? {}
            : { why: `no region "${basename(relPath, '.png')}" in ${atlasIn.path}` }),
        });
        continue;
      }
      const img = addImage(relPath, manifestDir!, false);
      if (img.width !== win.w || img.height !== win.h) {
        throw new CompileError(
          `${measuredFrom(img, relPath)} is ${img.width}x${img.height} but slot "${part.slot}" declares ${win.w}x${win.h}`, 'CE_COMPILE_SLOT_IMAGE_SIZE_MISMATCH',
        );
      }
      names.push(img.region);
    }
    slotAttachments.set(part.slot, names);
  }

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

  // -- 2. atlas --------------------------------------------------------------
  //
  // Two shapes. The default builds one page per part out of what was measured.
  // `--atlas-in` emits the imported atlas itself, verbatim except for its page
  // NAMES, which are paths and have to be re-anchored to `outDir`. Re-serialising
  // it from the parse would silently drop every field this compiler has no reader
  // for — `scale:` most expensively — so the text passes through by line and only
  // the name lines are replaced (`rewritePageNames`).
  //
  // 🔸 Its BLANK lines are the one thing put into rigc's shape
  // (`canonicalAtlasShape`, issue #803): none before the first entry, one between
  // blocks, one trailing newline. The runtime reads any run of blank lines as
  // one, and a 3.8-era packer opens every file with one, which `A07` read at
  // `line 1` and refused — the gate refusing a whitespace choice of a packer
  // rigc re-anchored, on a pack every 4.x runtime loads. Non-blank lines are
  // untouched, so a pack already in that shape is emitted byte for byte as before.
  //
  // ⚠️ Regions the rig does not use stay in the emitted atlas. They are not a
  // defect: a real pack is shared between cuts, an unused region costs a consumer
  // nothing, and dropping them would make `--out` disagree with the pack it was
  // built from — which is the one thing an importer must not do.
  const atlasText =
    atlasIn === null
      ? buildAtlasText(images)
      : canonicalAtlasShape(
          rewritePageNames(atlasIn.parsed, (name) => relative(outDir, resolve(atlasIn.dir, name)).split('\\').join('/')),
        );

  return {
    images, atlasIn, atlasText, partDirs, parts, absentParts, meshBudget,
    slotAttachments, rigAttachmentNames, skinNames, skinParts,
  };
}
