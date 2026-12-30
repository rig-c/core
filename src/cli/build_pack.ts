import { type AtlasRegion, type PackInput, packFootprints, type PackShape, type PageEdges, pageFootprint } from '../atlas.ts';
import { type PackPageFigures } from '../assertions/report.ts';
import type { CompileResult } from '../types.ts';

/**
 * The parts of a compile as `packAtlas` takes them — under `polygon` each with
 * the footprint its attachments draw, read off the skeleton text the build
 * emitted (`packFootprints`); under `rect` without, which is the input every
 * pack had before #1099.
 */
export function packInputs(result: CompileResult, shape: PackShape): PackInput[] {
  const sizes = new Map(result.images.map((img) => [img.region, { width: img.width, height: img.height }]));
  const footprints = shape === 'polygon' ? packFootprints(result.skeletonText, (region) => sizes.get(region)) : null;
  return result.images.map((img) => {
    const footprint = footprints?.get(img.region) ?? undefined;
    return {
      region: img.region,
      absPath: img.absPath,
      width: img.width,
      height: img.height,
      ...(footprint === undefined ? {} : { footprint }),
    };
  });
}

/**
 * The rectangle a region occupies **on its page**, for a line that has already
 * said where the region is — and the empty string where the page rectangle is
 * the one `bounds:` already states.
 *
 * ## The fact no surface an author reads carried (issue #718)
 *
 * The atlas line beside this clause prints the DRAWING's size, because that is
 * what an attachment's width and height mean. A packer that turned the drawing a
 * quarter to fit it wrote `bounds:` in the drawing's orientation too. So an
 * author holding the pack and the build report had neither end of the rectangle
 * they have to cut out of the page to measure a part against a rendered frame —
 * and the one place rigc printed it was `A06`'s overlap text, reachable only
 * under `--profile spine-html`. The knowledge was in the tree the whole time:
 * `pageFootprint` has derived this rectangle for every reader of it since issue
 * #579, and nothing an author reads said it.
 *
 * ⚠️ **The condition is `pageFootprint`'s own answer, not a second reading of
 * `degrees`.** Re-spelling that predicate here is the exact duplication #579 was
 * filed on — four readers derived this rectangle and two derived it wrongly — so
 * the clause asks the function whether its answer differs from the `bounds:`
 * line, and prints only then.
 *
 * 🔸 A consequence worth stating rather than leaving to be discovered: a region
 * whose KEPT rectangle is square is silent here, because a quarter turn leaves
 * its footprint the same two numbers and there is nothing the pack does not
 * already say. The general rule — `bounds` is the unturned size, the footprint
 * is its transpose at `rotate: 90` and `rotate: 270`, and which way to turn the
 * rectangle to recover the drawing — belongs to an author's own reading and is
 * stated in `docs/AUTHORING.md` §0.2, which holds for every region including
 * that one.
 */
export function pageRectangle(region: AtlasRegion): string {
  const foot = pageFootprint(region);
  return foot.width === region.width && foot.height === region.height
    ? ''
    : `, occupies ${foot.width}x${foot.height}`;
}

/**
 * One `pack:` line's figures (issue #1213): what the line prints, as values —
 * `coveredPct` at the one decimal the line spells, so the document and the
 * line state the same number.
 */
export function packPageFigures(page: { name: string; width: number; height: number; occupancy: number }, regions: number, padding: number, pageEdges: PageEdges, packShape: PackShape): PackPageFigures {
  return { page: page.name, width: page.width, height: page.height, regions, coveredPct: Number((page.occupancy * 100).toFixed(1)), padding, pageEdges, packShape };
}

/** The `pack:` line, spelled from its figures. */
export function packLine(f: PackPageFigures): string {
  return (
    `  ..    pack: ${f.page} ${f.width}x${f.height}, ` +
    `${f.regions} region(s), ` +
    `${f.coveredPct.toFixed(1)}% covered, padding ${f.padding}` +
    (f.pageEdges === 'free' ? ', page edges free' : '') +
    // Appended, never inserted: a reader that takes the line whole keeps
    // every field it read before #1099, and the mode is named under the
    // default too, so no reader infers it from an absent word.
    `, shape ${f.packShape}`
  );
}
