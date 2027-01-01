import { existsSync } from 'node:fs';
import { relative } from 'node:path';
import { extractRegion } from '../../atlas.ts';
import { CompileError } from '../../errors.ts';
import { readPngHeader } from '../../png.ts';
import type { CompiledImage } from '../../types.ts';
import { readPlate, type Plate } from '../../../tools/plate.ts';

/** One part resolved out of a loose PNG on disk — the default, and unchanged. */
export function fromLoosePng(
  relPath: string,
  absPath: string,
  region: string,
  isBase: boolean,
  outDir: string,
): CompiledImage {
  if (!existsSync(absPath)) {
    // Left to `readFileSync` this arrives as a raw ENOENT with a stack, which
    // is the tool telling an agent about its own internals instead of about
    // the rig. The validator's messages are the UI, and so are these.
    throw new CompileError(`image "${relPath}" is not on disk at ${absPath}`, 'CE_COMPILE_IMAGE_MISSING');
  }
  // A loose part IS a page of the atlas this route emits, so it is refused the
  // way a pack's page is (issue #732): by the one reader's sentence, as a
  // CompileError, rather than as that reader's throw with a stack under it.
  const header = readPngHeader(absPath);
  if (header.problem !== null) throw new CompileError(`image "${relPath}": ${header.problem}`, 'CE_COMPILE_IMAGE_PNG_INVALID');
  const info = header.info;
  // Page name is the PNG path *relative to the atlas file*, so the viewer
  // resolves it the way every Spine consumer does: against the atlas URL.
  // The PNGs are not copied: they pass through untouched, and the atlas points
  // at wherever they already live.
  const page = relative(outDir, absPath).split('\\').join('/');
  return { region, page, absPath, width: info.width, height: info.height, hasAlpha: info.hasAlpha, isBase };
}

/**
 * A part's own pixel grid, wherever its bytes live.
 *
 * The only reader of pixels in the compiler is the contour generator, which
 * traces a part's alpha — and a part imported from a pack has no file of its
 * own, only a rectangle of somebody's page. `extractRegion` lifts the drawing
 * back out, so the generator sees the same grid either way and its output does
 * not depend on how the art was delivered.
 *
 * ⭐ *Either way* was not true for a pack that turns a region until issue #570:
 * `extractRegion` refused a `rotate: 90`, so how the art was delivered decided
 * whether a measurement could be taken at all — on a foreign pack, where turning
 * is the norm rather than the exception. It now lifts every rotation, measured
 * as `extractRegion` states (`PKR02` against the runtime's own sampling, `PK29`
 * against the packer's fixture), which is what makes the sentence above a
 * description rather than an aspiration.
 */
export function partPlate(img: CompiledImage): Plate {
  const page = readPlate(img.absPath);
  return img.atlas === undefined ? page : extractRegion(page, img.atlas);
}

/**
 * A part's alpha channel on its own grid — where the drawing is, and where it
 * is not.
 *
 * Two readers want exactly this and they used to be one inline loop and one
 * absence: the contour generator traces it, and `sampleMeshDepth` counts the
 * vertices whose depth came from outside it (issue #449). One function so the
 * two cannot come to mean different things by "the part draws here".
 */
export function plateAlpha(plate: Plate): Uint8Array {
  const alpha = new Uint8Array(plate.width * plate.height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = plate.data[i * 4 + 3];
  return alpha;
}
