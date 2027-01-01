import { frameRegionName } from '../../core/uvs.ts';
import { CompileError } from '../../errors.ts';
import { type ModelSequence } from '../../model.ts';
import { type RigSequence } from '../../rig.ts';
import { type CompiledImage } from '../../types.ts';
import { type AttachmentContext } from '../attachment-context.ts';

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
  const start = seq.start ?? 1;
  // The last usable integer is 2^53: it is exact, but the integer after it
  // rounds back to it. Check before gathering art under a repeated or skipped
  // region name, as the runtime also computes start + i.
  if (seq.count > 1 && seq.count - 1 > 2 ** 53 - start) {
    throw new CompileError(
      `sequence stem ${JSON.stringify(stem)} starts at ${start} and has ${seq.count} frames; consecutive frame numbers must end at or below ${2 ** 53}. ` +
        'Above that limit, start + i can repeat or skip a region name. Lower "start" or "count".', 'CE_COMPILE_SEQUENCE_FRAME_NUMBER_RANGE',
    );
  }
  return frameRegionName(stem, { count: seq.count, start, digits: seq.digits ?? 0, setup: seq.setup ?? 0 }, i);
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
