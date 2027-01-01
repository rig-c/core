import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { readPlate } from '../../../tools/plate.ts';
import { f32 } from '../../core/float32.ts';
import type { DepthMap } from '../../depth.ts';
import { CompileError } from '../../errors.ts';
import type { AttachmentContext } from '../attachment-context.ts';
import type { SheetGrid } from './grid.ts';

/**
 * Read a one-channel sheet in a part's own pixel grid.
 *
 * Two callers want the same three refusals — the depth map and the soft-region
 * mask — and both are a greyscale image that has to line up with the art. What
 * they do with the levels differs; that a colour file or a mismatched size is a
 * refusal by name does not.
 *
 * `purpose` only spells the messages. It is not a mode: the checks are the same
 * either way, and a reader has to be told which of their inputs is at fault.
 *
 * 📐 **The part's own pixel grid is the drawing's** (issue #762). On a page
 * that declares a `scale:` it used to be the page's texels, so a sheet made at
 * the art's size — the size this attachment's loose `image` is, and the one
 * `docs/AUTHORING.md` asks for — was refused on the restatement `A06` itself
 * prints (`is 96x64 and the part is 48x32`), and the same rig spec stopped
 * resolving against a pack of the same parts. The sheet is now compared to the
 * drawing and read at each vertex's drawing position (`sheetRatio`), so one
 * sheet serves every route. A drawing whose descaled size is not whole — the
 * pack's rounding — has no sheet of its size, and the refusal says both sizes.
 */
export function readGreySheet(
  image: string,
  purpose: 'depth' | 'soft',
  grid: SheetGrid,
  where: string,
  ctx: AttachmentContext,
): { map: DepthMap; cover: Uint8Array; opaqueEverywhere: boolean } {
  const { scaled } = grid;
  const sheetWidth = scaled === undefined ? grid.partWidth : scaled.width;
  const sheetHeight = scaled === undefined ? grid.partHeight : scaled.height;
  const noun = purpose === 'depth' ? 'depth map' : 'soft mask';
  if (typeof image !== 'string' || image.length === 0) {
    throw new CompileError(`${where}: the "${purpose}" block has no image to read`, 'CE_COMPILE_GREY_SHEET_IMAGE_MISSING');
  }
  const path = join(ctx.imagesDir, image);
  if (!existsSync(path)) {
    throw new CompileError(`${where}: the ${noun} "${image}" is not at ${relative(process.cwd(), path)}`, 'CE_COMPILE_GREY_SHEET_IMAGE_NOT_FOUND');
  }
  const sheet = readPlate(path);
  if (sheet.width !== sheetWidth || sheet.height !== sheetHeight) {
    throw new CompileError(
      scaled === undefined
        ? `${where}: the ${noun} "${image}" is ${sheet.width}x${sheet.height} and the part is ` +
            `${grid.partWidth}x${grid.partHeight}. It is sampled in the part's own pixel grid, so the two are the same size — ` +
            'resample the sheet, or point at the one that was made for this part.'
        : `${where}: the ${noun} "${image}" is ${sheet.width}x${sheet.height} and the part is a ` +
            `${scaled.width}x${scaled.height} drawing — ${grid.partWidth}x${grid.partHeight} texels on a page that ` +
            `declares scale: ${scaled.scale}, which makes a texel ${f32(1 / scaled.scale)}px of the drawing. It is ` +
            "sampled in the part's own pixel grid, which is the drawing's, at each vertex's texel position over " +
            `that scale — so the sheet is ${scaled.width}x${scaled.height}, the size of the loose art, whatever the ` +
            'page holds. Resample the sheet, or point at the one that was made for this part.', 'CE_COMPILE_GREY_SHEET_SIZE_MISMATCH',
    );
  }
  // One channel, proved rather than assumed.
  const level = new Uint8Array(sheet.width * sheet.height);
  const cover = new Uint8Array(sheet.width * sheet.height);
  let opaqueEverywhere = true;
  for (let i = 0; i < level.length; i++) {
    const r = sheet.data[i * 4];
    const g = sheet.data[i * 4 + 1];
    const b = sheet.data[i * 4 + 2];
    if (r !== g || g !== b) {
      throw new CompileError(
        `${where}: the ${noun} "${image}" is not greyscale — pixel (${i % sheet.width}, ${Math.floor(i / sheet.width)}) ` +
          `is rgb(${r}, ${g}, ${b}). It is one channel; reading red out of a colour file would use whatever that ` +
          'channel happened to hold.', 'CE_COMPILE_GREY_SHEET_NOT_GREYSCALE',
      );
    }
    const a = sheet.data[i * 4 + 3];
    // Fully transparent mask pixels count as black even when the PNG retains
    // their hidden RGB. A drawn pixel keeps its full level, including at partial alpha.
    level[i] = purpose === 'soft' && a === 0 ? 0 : r;
    cover[i] = a;
    if (a !== 255) opaqueEverywhere = false;
  }
  return { map: { width: sheet.width, height: sheet.height, level }, cover, opaqueEverywhere };
}
