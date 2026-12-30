import { type AttachmentContext, type PendingLink } from './attachment-context.ts';
import { type CompiledImage } from '../types.ts';
import { basename } from 'node:path';
import { nearMisses } from '../keys.ts';
import { CompileError } from '../errors.ts';
import { type RigSequence, type RigRegionAttachment, type RigLinkedMeshAttachment } from '../rig.ts';
import { frameRegionName } from '../core/uvs.ts';
import {
  type ModelSequence,
  type ModelRegionAttachment,
  type ModelRegionSequence,
  type ModelAtlasRect,
  type ModelLinkedMeshAttachment,
  type SkinTable,
} from '../model.ts';
import { f32 } from '../core/float32.ts';
import { type AtlasRegion } from '../atlas.ts';

/**
 * The compiled image an attachment's `image` names — or a refusal that names the
 * file and says what is actually wrong with it.
 *
 * 🚨 This exists because of what the four call sites used to do instead, which
 * was nothing (issue #555). `ctx.images.find(...)` returning `undefined` fell
 * through to the size branch, so an attachment that named a PNG rigc had not
 * atlased was refused with *a region needs width and height — give them, or give
 * an "image" and rigc will measure the PNG*: the remedy sentence handed to the
 * one author who had already done both halves of it. The two mesh generators
 * said `no compiled image for "x.png"`, which names the file and not the fault.
 *
 * ⭐ What the message may not do is guess at the spec. Every image a skin
 * attachment names is measured and atlased, one per file, so an attachment
 * standing in front of a region that does not exist is rigc having skipped a
 * measurement — the author cannot repair it by writing anything. Saying so is
 * the whole difference between a message that ends a session and one that starts
 * a bug report, and it is why this refusal reads as an invariant rather than as
 * advice. The near-miss list is `resolveFromAtlas`'s, for the case where the
 * spec did misspell a name in a way something upstream let through.
 */
export function atlasedImage(image: string, where: string, ctx: AttachmentContext): CompiledImage {
  const region = basename(image, '.png');
  const img = ctx.images.find((im) => im.region === region);
  if (img) return img;
  const near = nearMisses(region, ctx.images.map((im) => im.region));
  const built = ctx.images.map((im) => im.region).sort();
  throw new CompileError(
    `${where}: the image "${image}" was never added to the atlas, so there is no region "${region}" for this ` +
      'attachment to draw and no measurement of it to take a size from. Every image an attachment names is ' +
      'measured and atlased — one per file, whichever skin names it (issue #555) — so reaching this means rigc ' +
      'skipped one, not that the spec left anything out. ' +
      (near.length ? `The nearest region(s) built are ${near.map((n) => JSON.stringify(n)).join(', ')}. ` : '') +
      `The atlas holds ${built.length} region(s): ${built.join(', ')}`, 'CE_COMPILE_INTERNAL_IMAGE_NOT_ATLASED',
  );
}

/**
 * The atlas region this attachment resolves its art from — **one rule for every
 * attachment kind that has art**, which is region and mesh (the parser's own two
 * `getValue(map, "path", name)` sites, `:541` and `:570`).
 *
 * `path` defaults to the attachment's NAME, not to the placeholder, so a
 * placeholder called anything other than its PNG's basename resolves a region no
 * atlas has. Stating it is therefore not decoration: without it the loader
 * throws `Region not found in atlas`, which `A00_ROUNDTRIP_PARSE` reports in the
 * parser's own words.
 *
 * 🚨 The tree answered this in three different ways until issue #577, and
 * `docs/AUTHORING.md` §3.4 documented only one of them — *"rigc sets it for you
 * when the PNG basename differs from the placeholder"*. A region derived it, the
 * `contour` and `grid` generators derived it (one of them with a comment reading
 * "Same rule a region attachment follows"), and an authored mesh and the
 * `ring`/`ribbon` generators wrote `path` only when the spec stated one.
 * Measured on the probe rig: a region with `image: hair_short.png` under
 * placeholder `hair` gated green with `"path": "hair_short"`; the same image on
 * an authored mesh emitted no `path` and failed `A00_ROUNDTRIP_PARSE: threw:
 * Region not found in atlas: hair (attachment: hair)`. The asymmetry had already
 * been paid for by hand — `selftest.ts`'s own `TIMELINE_RIG` restates
 * `path: "block"` and `path: "marker"` on two authored meshes for no other
 * reason.
 *
 * ⭐ Deriving is the reading that was already written down, in the doc and in
 * two of the five emit sites. The alternative — document the asymmetry and
 * refuse a mesh whose basename differs without a `path` — was rejected because
 * it makes a hand-kept exception out of a rule the format applies to both kinds
 * through one line of parser, and it would have had to contradict §3.4 rather
 * than satisfy it.
 */
export function attachmentPath(att: { name?: string; path?: string; image?: string }, placeholder: string): string | undefined {
  if (att.path !== undefined) return att.path;
  if (att.image === undefined) return undefined;
  const region = basename(att.image, '.png');
  // Against the NAME the attachment will carry, because that is what `path`
  // defaults to — the stated `name`, else the placeholder (issue #796). Read
  // against the placeholder alone, an image named after a stated name would
  // restate it as `path`, a field the source never wrote.
  return region === (att.name ?? placeholder) ? undefined : region;
}

/**
 * The atlas region frame `i` of a sequence resolves to — the core's
 * `frameRegionName` (`src/core/uvs.ts`, issue #1015): the stem, then `start + i`
 * left-padded with zeros to `digits`. `start` and `digits` take the parser's
 * defaults when the spec leaves them out (`readSequence`: 1 and 0).
 *
 * ⚠️ The same name is derived in `validate.ts` (`attachmentRegionLookups`, the
 * walk `A08` joins the atlas with) through the same function. What holds it to
 * the loader is a measurement, not this sentence: the core suite reads
 * `Sequence.getPath` and the parser's defaults off spine-core over 7,680 cases
 * and compares this function, the core's and A08's walk with them, and `A00`'s
 * round trip asks the runtime's own `getPath` for every frame a build emits.
 *
 * Exported for the selftest alone.
 */
export function sequenceFrameRegion(stem: string, seq: RigSequence, i: number): string {
  return frameRegionName(stem, { count: seq.count, start: seq.start ?? 1, digits: seq.digits ?? 0, setup: seq.setup ?? 0 }, i);
}

/** The model's `sequence` record: the four fields exactly as the spec stated them. */
export function buildSequence(seq: RigSequence): ModelSequence {
  const out: ModelSequence = { count: seq.count };
  if (seq.start !== undefined) out.start = seq.start;
  if (seq.digits !== undefined) out.digits = seq.digits;
  if (seq.setup !== undefined) out.setup = seq.setup;
  return out;
}

/**
 * What a sequence attachment's frames measure, for the `width`/`height` a spec
 * leaves out — or the refusal when they do not agree.
 *
 * An attachment has ONE size and every frame is mapped into it
 * (`RegionAttachment.computeUVs(regions[i], … width, height …)` for each `i` in
 * `Sequence.update`), so an omitted size is derivable only when every frame
 * measures the same: that is the one number the frames state. Frames of
 * different sizes state several, and picking one — the first, the setup frame,
 * the largest — would be the compiler choosing a value the spec did not.
 *
 * ⭐ A STATED size is emitted as stated and compared with no frame, on either
 * route. It is the quad, and the frames are what is drawn into it:
 * `computeUVs` scales each region by `width / region.originalWidth`, so a frame
 * of another size is drawn at the attachment's size, filling it (issue #795,
 * measured on spine-core 4.3.13: frames of 40, 60 and 80 under a stated 40 give
 * every frame the same ±20 quad, each with its own region's UVs). That is the
 * shape an editor exports whenever a series mixes image sizes — it writes the
 * setup frame's size and leaves the others as they are.
 *
 * ⚠️ The single-region rule in `buildRigRegion` does not transfer, though it
 * reads the same. There the attachment has one region, the editor always writes
 * that region's own size, and a spec stating another is contradicting the pack
 * it is resolved against. Here the attachment has `count` regions and one size,
 * so every frame but the setup frame differing from it is the ordinary case, and
 * refusing it refused correct editor exports.
 */
export function sequenceFrameSize(
  frames: readonly CompiledImage[],
  stated: { width?: number; height?: number },
  where: string,
): { width?: number; height?: number } {
  const out: { width?: number; height?: number } = {};
  for (const field of ['width', 'height'] as const) {
    const sizes = [...new Set(frames.map((img) => img[field]))];
    if (stated[field] !== undefined) {
      out[field] = stated[field];
    } else if (sizes.length === 1) {
      out[field] = sizes[0];
    } else {
      throw new CompileError(
        `${where}: the ${frames.length} frames of this sequence measure ${sizes.join(', ')} in ${field} ` +
          `(${frames.map((img) => `"${img.region}" ${img[field]}`).join(', ')}), and an attachment has one ` +
          `${field} every frame is drawn into. State "${field}" — the frames do not agree on one`, 'CE_COMPILE_SEQUENCE_FRAME_SIZE_AMBIGUOUS',
      );
    }
  }
  return out;
}

/** Every frame of `att`'s sequence, already atlased by the gather pass. */
export function sequenceFrames(att: { path?: string; sequence?: RigSequence }, placeholder: string, where: string, ctx: AttachmentContext): CompiledImage[] {
  const seq = att.sequence!;
  // `path`, else what `path` defaults to: the stated `name`, else the placeholder (issue #796).
  const stem = att.path ?? (att as { name?: string }).name ?? placeholder;
  const frames: CompiledImage[] = [];
  for (let i = 0; i < seq.count; i++) {
    // By the frame's FULL region name — `atlasedImage` takes a basename, and a
    // series in an images subfolder is named `fx/flame_0001`.
    const region = sequenceFrameRegion(stem, seq, i);
    const img = ctx.images.find((im) => im.region === region);
    if (img === undefined) {
      // Unreachable while the gather pass atlases every frame of every sequence
      // or refuses the missing one by name; stated so that a gather that stops
      // doing so is a sentence rather than a quad with no region.
      throw new CompileError(
        `${where}: sequence frame ${i} is the region "${region}", which was never added to the atlas — every frame ` +
          'of a sequence is atlased or refused by name before any attachment is built, so reaching this means rigc ' +
          'skipped one', 'CE_COMPILE_INTERNAL_SEQUENCE_FRAME_NOT_ATLASED',
      );
    }
    frames.push(img);
  }
  return frames;
}

export function buildRigRegion(
  att: RigRegionAttachment,
  placeholder: string,
  where: string,
  ctx: AttachmentContext,
): ModelRegionAttachment {
  if (att.sequence !== undefined) {
    const frames = sequenceFrames(att, placeholder, where, ctx);
    const size = sequenceFrameSize(frames, att, where);
    const out: ModelRegionAttachment = { kind: 'region', width: f32(size.width!), height: f32(size.height!) };
    if (att.path !== undefined) out.path = att.path;
    if (att.x !== undefined) out.x = f32(att.x);
    if (att.y !== undefined) out.y = f32(att.y);
    if (att.rotation !== undefined) out.rotation = f32(att.rotation);
    if (att.scaleX !== undefined) out.scaleX = f32(att.scaleX);
    if (att.scaleY !== undefined) out.scaleY = f32(att.scaleY);
    if (att.color !== undefined) out.color = att.color;
    // Each frame draws through its own rectangle (`Sequence.apply`), in frame order.
    const sequence: ModelRegionSequence = { ...buildSequence(att.sequence), atlas: frames.map(imageAtlasRect) };
    out.sequence = sequence;
    return out;
  }
  const img = att.image === undefined ? null : atlasedImage(att.image, where, ctx);
  // ⭐ An IMPORTED region's size is not a default the spec may override. On the
  // loose path `att.width` and the PNG's width are two legitimate numbers — "draw
  // this drawing at this size" is a scale, and the region covers its page either
  // way. A packed region's rectangle is already fixed in the atlas, so a spec that
  // states a different size is stating a disagreement with the file it is being
  // resolved against, and the two would produce a quad the pack cannot fill.
  if (img?.atlas !== undefined) {
    for (const [field, stated, measured] of [
      ['width', att.width, img.width],
      ['height', att.height, img.height],
    ] as const) {
      if (stated !== undefined && stated !== measured) {
        throw new CompileError(
          `${where}: the spec says ${field} ${stated} and region "${img.region}" of the imported atlas is ` +
            `${measured} (bounds ${img.atlas.width}x${img.atlas.height}, offsets state a ` +
            `${img.atlas.originalWidth}x${img.atlas.originalHeight} drawing` +
            // The descaled number is in neither file, so the message says how it
            // was reached — otherwise "the spec says 745 and the region is 746"
            // reads as an off-by-one in the spec rather than as the pack's own
            // rounding, and the remedy is the opposite one.
            (img.atlasScale === undefined
              ? ''
              : ` in the page's texels, which its scale: ${img.atlasScale} makes a ` +
                `${img.width}x${img.height} drawing (+/- ${f32(0.5 / img.atlasScale)}px, the pack's rounding)`) +
            ')', 'CE_COMPILE_REGION_ATLAS_SIZE_MISMATCH',
        );
      }
    }
  }
  const width = att.width ?? img?.width;
  const height = att.height ?? img?.height;
  if (width === undefined || height === undefined) {
    // No parser default: an omission loads as NaN and every UV collapses, with
    // no error at all. So it is this or nothing.
    throw new CompileError(
      `${where}: a region needs width and height — give them, or give an "image" and rigc will measure the PNG`, 'CE_COMPILE_REGION_SIZE_MISSING',
    );
  }
  const out: ModelRegionAttachment = { kind: 'region', width: f32(width), height: f32(height) };
  const path = attachmentPath(att, placeholder);
  if (path !== undefined) out.path = path;
  if (att.x !== undefined) out.x = f32(att.x);
  if (att.y !== undefined) out.y = f32(att.y);
  if (att.rotation !== undefined) out.rotation = f32(att.rotation);
  if (att.scaleX !== undefined) out.scaleX = f32(att.scaleX);
  if (att.scaleY !== undefined) out.scaleY = f32(att.scaleY);
  if (att.color !== undefined) out.color = att.color;
  // The region the runtime asks the atlas for: `path`, else the name
  // (`getValue(map, "path", name)`), which is the stated `name`, else the placeholder.
  out.atlas = regionAtlasRect(path ?? att.name ?? placeholder, ctx.images, ctx.atlasRegions);
  return out;
}

/**
 * The rectangle a region draws through, as the atlas states it — the six
 * fields `ModelAtlasRect` holds, copied, nothing derived.
 */
function atlasRectOf(region: AtlasRegion): ModelAtlasRect {
  return {
    width: region.width,
    height: region.height,
    offsetX: region.offsetX,
    offsetY: region.offsetY,
    originalWidth: region.originalWidth,
    originalHeight: region.originalHeight,
  };
}

/**
 * The rectangle an atlased image draws through: the pack's region under
 * `--atlas-in`, else the loose PNG as its own page, which is exactly the region
 * `buildAtlasText` writes for it — kept size and original size the PNG's,
 * offsets 0.
 */
export function imageAtlasRect(img: CompiledImage): ModelAtlasRect {
  if (img.atlas !== undefined) return atlasRectOf(img.atlas);
  return { width: img.width, height: img.height, offsetX: 0, offsetY: 0, originalWidth: img.width, originalHeight: img.height };
}

/**
 * The rectangle of the region named `name` in the build's one atlas source —
 * the `--atlas-in` pack when there is one, else the images atlased from loose
 * PNGs — or `null` when that source has no region of the name (issue #935).
 *
 * `null` is the build saying it has no source, never a guessed trim of 0: the
 * atlas this build emits is that same source, so the region is missing from it
 * too, and `A08_REGION_NAMES_MATCH_ATTACHMENTS` refuses the build by the name.
 */
function regionAtlasRect(
  name: string,
  images: readonly CompiledImage[],
  atlasRegions: ReadonlyMap<string, { region: AtlasRegion }> | null,
): ModelAtlasRect | null {
  if (atlasRegions !== null) {
    const found = atlasRegions.get(name);
    return found === undefined ? null : atlasRectOf(found.region);
  }
  const img = images.find((im) => im.region === name);
  return img === undefined ? null : imageAtlasRect(img);
}

/**
 * A mesh that borrows another mesh's geometry. `type: "linkedmesh"`, or
 * `type: "mesh"` carrying `source` — one parser branch, one builder.
 *
 * 🚨 **Everything this refuses, the parser reads in silence**, which is the whole
 * reason the refusals exist. Measured on forged skeletons through spine-core
 * 4.3.13:
 *
 *   - Geometry beside `source`: the branch returns at `:586`, BEFORE
 *     `readVertices`. A link declaring 5 uvs, 3 triangles, `hull: 5` and
 *     `edges: [0, 2]` beside a 4-vertex source loaded with the source's 8-long
 *     `worldVerticesLength`, 6 triangles, `hullLength` 8 and 10 edges. Nothing
 *     the author wrote was read and nothing said so.
 *   - A chain — a link whose source is itself a link — resolves in the order
 *     `linkedMeshes` was FILLED, which is the order the skins' JSON keys are
 *     iterated in. Source-first, the chained link loaded the full geometry; with
 *     the two keys swapped in the same file it loaded `worldVerticesLength` 0,
 *     0 triangles, 0 bones and a 0x0 size, silently. A construct whose meaning
 *     depends on key order is a construct rigc will not write.
 *   - A link to itself is that chain at length one, and loads the same nothing.
 *
 * What is NOT refused here is `source` naming something in a skin or a slot this
 * builder has not reached yet: that is `resolveLinkedMeshes`' job, and doing it
 * here would refuse a correct rig on declaration order — the very thing the
 * chain measurement above condemns.
 */
export function buildRigLinkedMesh(
  att: RigLinkedMeshAttachment,
  placeholder: string,
  where: string,
  ctx: AttachmentContext,
): ModelLinkedMeshAttachment {
  // The mesh keys the parser does not reach on this branch. Named one by one,
  // because "remove what does not belong" is not an instruction an author can
  // act on and the remedy for each of these is the same single sentence.
  const geometry = (['uvs', 'triangles', 'vertices', 'weights', 'boneIndexing', 'hull', 'edges', 'generator'] as const)
    .filter((key) => att[key] !== undefined);
  if (geometry.length > 0) {
    throw new CompileError(
      `${where}: a linked mesh states ${geometry.map((k) => JSON.stringify(k)).join(', ')}, and a linked mesh has ` +
        'no geometry of its own — it draws the geometry of the attachment "source" names. The parser returns from ' +
        'the `source` branch before `readVertices` (`SkeletonJson.ts:582-586`), so these keys are read by nothing ' +
        "at all: a link declaring 5 uvs beside a 4-vertex source loads the SOURCE's 4 vertices and says nothing. " +
        `Remove ${geometry.length === 1 ? 'it' : 'them'}, or remove "source" and author this as a mesh of its own.`, 'CE_COMPILE_LINKED_MESH_GEOMETRY_IGNORED',
    );
  }
  const source = att.source;
  if (typeof source !== 'string' || source.length === 0) {
    throw new CompileError(
      `${where}: a linked mesh needs "source" — the PLACEHOLDER of the mesh whose geometry it draws (the key that ` +
        `attachment is filed under in its skin, not its "name"), and this one states ${JSON.stringify(source) ?? String(source)}. ` +
        '"source" is what MAKES a mesh linked: `getValue(map, "source", null)` is falsy-tested ' +
        '(`SkeletonJson.ts:582`), so an absent or empty one is read as an ordinary mesh, whose `uvs` this ' +
        'attachment does not have — the parser dereferences `map.uvs.length` and throws.', 'CE_COMPILE_LINKED_MESH_SOURCE_MISSING',
    );
  }
  if (att.slot !== undefined && !ctx.slotNames.has(att.slot)) {
    throw new CompileError(
      `${where}: "slot" is ${JSON.stringify(att.slot)}, which the rig does not declare as a slot. It names where ` +
        'the source lives and is resolved through `skeletonData.findSlot` (`SkeletonJson.ts:575`), which throws ' +
        `\`Source mesh slot not found\` on a miss. The rig's slots are ${[...ctx.slotNames].sort().map((s) => JSON.stringify(s)).join(', ')}. ` +
        "Leave it out and the source is looked for in this attachment's own slot, which is the parser's default.", 'CE_COMPILE_LINKED_MESH_SLOT_UNKNOWN',
    );
  }
  ctx.links.push({
    where,
    skin: att.skin ?? 'default',
    slot: att.slot ?? ctx.slotName,
    source,
    skinStated: att.skin !== undefined,
    slotStated: att.slot !== undefined,
  });
  // The art side is a mesh's, unchanged: a link draws its OWN region, which is
  // the reason the type exists — one triangulation, one outfit's pixels each.
  const img = att.image === undefined ? undefined : atlasedImage(att.image, where, ctx);
  const seqSize = att.sequence === undefined ? null : sequenceFrameSize(sequenceFrames(att, placeholder, where, ctx), att, where);
  const width = seqSize !== null ? seqSize.width : (att.width ?? img?.width);
  const height = seqSize !== null ? seqSize.height : (att.height ?? img?.height);
  if (width === undefined || height === undefined) {
    throw new CompileError(
      `${where}: a linked mesh needs width and height — give them, or give an "image" and rigc will measure the PNG`, 'CE_COMPILE_LINKED_MESH_SIZE_MISSING',
    );
  }
  // The link in full — skin, slot and `timelines` as the parser resolves them.
  // Writing each only where it differs from the parser's own default (a
  // `timelines: true` or a `skin` of "default" would be a byte the editor's own
  // export does not carry) is the emitter's (`emitLinkedMesh`).
  const out: ModelLinkedMeshAttachment = {
    kind: 'linkedmesh',
    source,
    skin: att.skin ?? 'default',
    slot: att.slot ?? ctx.slotName,
    timelines: att.timelines !== false,
    width: f32(width),
    height: f32(height),
  };
  const path = attachmentPath(att, placeholder);
  if (path !== undefined) out.path = path;
  if (att.color !== undefined) out.color = att.color;
  if (att.sequence !== undefined) out.sequence = buildSequence(att.sequence);
  // 🚫 NOT registered in `ctx.meshes`, and that is a decision rather than an
  // omission. `meshKinds` is keyed by SLOT and the commonest linked mesh shares
  // its source's slot from another skin, so an entry here would overwrite the
  // source's own `ring`/`ribbon`/`contour` kind and silence `A21_MESH_RIM_PINNED`
  // on the mesh rigc actually built — a gate turned off by a feature, which is
  // the failure mode issue #44 is about, pointed the other way. The validator
  // tells a link apart from the ARTIFACT instead — off the file's own `source`
  // keys, joined to the loaded attachment by (skin, slot, placeholder) — which
  // is the archetype rule's own words: an assertion reads the rig, never a name.
  return out;
}

/**
 * Resolve every `source` against the skins that were built, and refuse a miss by
 * name.
 *
 * Three of the four refusals are one per throw the runtime would have made
 * (`SkeletonJson.js:427-436`) — `Skin not found`, `Source mesh slot not found`,
 * `Source mesh not found`. Those are thrown `Error`s, so left to the round trip
 * they arrive as `A00_ROUNDTRIP_PARSE`'s report of the runtime's sentence, which
 * names neither the attachment that asked nor the skin and slot it searched. The
 * fourth has no runtime throw behind it at all: a source that is not a mesh is
 * read field by field off whatever was found, and `undefined` is not an error.
 */
export function resolveLinkedMeshes(
  links: readonly PendingLink[],
  tables: ReadonlyMap<string, SkinTable>,
): void {
  const skinNames = [...tables.keys()];
  for (const link of links) {
    // ⚠️ An omitted `skin` can miss here too since issue #801: rigc emits a
    // `default` skin only when the spec has one, and the parser's default for a
    // link is `skeletonData.defaultSkin`, which is then null — the runtime reads
    // `getAttachment` off it and throws a `TypeError` naming neither. So the
    // omitted case is said separately, because "the skin is default" would be a
    // sentence about a value nobody wrote.
    const table = tables.get(link.skin);
    if (table === undefined && !link.skinStated) {
      throw new CompileError(
        `${link.where}: no "skin" is stated, so the parser looks for the source "${link.source}" in the default ` +
          `skin — and this rig declares no default skin. The rig's skins are ${skinNames.map((s) => JSON.stringify(s)).join(', ')}. ` +
          'State the skin the source is filed under. Left to the round trip this is a `TypeError` off the null ' +
          '`SkeletonData.defaultSkin`, which names neither this attachment nor where it was looking.', 'CE_COMPILE_LINKED_MESH_DEFAULT_SKIN_MISSING',
      );
    }
    if (table === undefined) {
      throw new CompileError(
        `${link.where}: "skin" is ${JSON.stringify(link.skin)}, and the rig declares no such skin. The rig's skins ` +
          `are ${skinNames.map((s) => JSON.stringify(s)).join(', ')}. ` +
          "Left to the round trip this is the runtime's `Skin not found`, which names neither this attachment nor " +
          'where it was looking.', 'CE_COMPILE_LINKED_MESH_SKIN_UNKNOWN',
      );
    }
    const slot = table[link.slot];
    const held = slot === undefined ? [] : Object.keys(slot).sort();
    const found = slot?.[link.source];
    if (found === undefined) {
      throw new CompileError(
        `${link.where}: "source" is ${JSON.stringify(link.source)}, and skin ${JSON.stringify(link.skin)}` +
          `${link.skinStated ? '' : ' (the default skin, because no "skin" was stated — never the skin this attachment is written in)'}` +
          ` slot ${JSON.stringify(link.slot)}${link.slotStated ? '' : ' (this attachment\'s own slot, because no "slot" was stated)'} ` +
          `holds ${held.length === 0 ? 'no attachment at all' : `${held.length}: ${held.map((k) => JSON.stringify(k)).join(', ')}`}. ` +
          '"source" is the PLACEHOLDER the source is filed under — `skin.getAttachment(slotIndex, source)` ' +
          "(`SkeletonJson.ts:433`), whose table is keyed by the JSON key, not by the attachment's `name`. " +
          "Left to the round trip this is the runtime's `Source mesh not found`.", 'CE_COMPILE_LINKED_MESH_SOURCE_UNKNOWN',
      );
    }
    const type = found.kind;
    if (type === 'linkedmesh') {
      throw new CompileError(
        `${link.where}: "source" is ${JSON.stringify(link.source)}, which is itself a linked mesh, and a chain of ` +
          'them is refused. Measured through spine-core: the runtime resolves links in the order they were read, ' +
          "so a link whose source is a link loads the source's geometry when the source comes first in the file " +
          'and loads NOTHING — `worldVerticesLength` 0, 0 triangles, a 0x0 size — when the two are swapped, in ' +
          'silence either way. Point "source" at the mesh itself.', 'CE_COMPILE_LINKED_MESH_SOURCE_IS_LINK',
      );
    }
    if (type !== 'mesh') {
      throw new CompileError(
        `${link.where}: "source" is ${JSON.stringify(link.source)}, which is a ${JSON.stringify(type)} attachment ` +
          "and not a mesh. A linked mesh takes another MESH's `uvs`, `triangles`, `vertices`, `hull` and `edges` " +
          '(`MeshAttachment.setSourceMesh`); the runtime casts whatever it finds and reads those fields off it, ' +
          'which on any other type is `undefined` and no error.', 'CE_COMPILE_LINKED_MESH_SOURCE_NOT_MESH',
      );
    }
  }
}
