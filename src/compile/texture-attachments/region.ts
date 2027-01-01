import { f32 } from '../../core/float32.ts';
import { CompileError } from '../../errors.ts';
import { type ModelRegionAttachment, type ModelRegionSequence } from '../../model.ts';
import { type RigRegionAttachment } from '../../rig.ts';
import { type AttachmentContext } from '../attachment-context.ts';
import { atlasedImage, attachmentPath, imageAtlasRect, regionAtlasRect } from './atlas-art.ts';
import { buildSequence, sequenceFrames, sequenceFrameSize } from './sequence.ts';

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
