import { type Plate, readPlate } from '../../tools/plate.ts';
import { pageFootprint, parseAtlasText } from '../atlas.ts';
import { computeUvs } from '../core/uvs.ts';
import { spinePosingFor } from '../spine_side.ts';
import { atlasPagePath, atlasScales } from './atlas-pages.ts';
import type { Frame, Piece, UvWindow } from './pose.ts';

/** An atlas's pages and regions as the runtime reads them, for a substitution. */
function spineSubstitution(atlasText: string): { pages: string[]; regions: Map<string, SubstituteRegion> } {
  return spinePosingFor('a --texture-from atlas', "read through spine-core's atlas reader, for a candidate spine-core poses").substitution(atlasText);
}

/**
 * The name two atlases have to agree on for a substitution to find a region.
 *
 * Trimmed, because `TextureAtlas` names a region after the raw line it was read
 * from — so the same region in a file written with CRLF and one without would be
 * two different strings, and a substitution would report every region unmatched
 * for a reason that is invisible in both files. The index is folded in because a
 * sequence packs several regions under one name and `findRegion` returns only the
 * first of them.
 */
export function regionKey(region: { name: string; index: number }): string {
  return `${region.name.trim()}#${region.index}`;
}

/**
 * Page names of a substituting atlas carry this prefix, so an own page and a
 * substituted page that happen to share a filename cannot be taken for each other.
 */
export const SUBSTITUTE_PAGE = 'texture-from:';

/**
 * One region of a substituting atlas, as `substituteTexture` reads it: where
 * it sits on which page, and the mapping from the drawing's own coordinates
 * onto it (`MeshAttachment.computeUVs`'s job).
 */
export interface SubstituteRegion {
  page: { name: string; width: number; height: number };
  x: number;
  y: number;
  width: number;
  height: number;
  degrees: number;
  /** Art-space UVs (`u, v` per vertex) mapped onto this region of its page, in doubles. */
  pageUvs(art: readonly number[]): number[];
}

/** An atlas whose texels can stand in for another's — see `substituteTexture`. */
export interface TextureSubstitution {
  /** Prefixed page name → the page, ready to merge into a render's page map. */
  pages: Map<string, Plate>;
  /** The atlas's regions, by the key both sides agree on — see `regionKey`. */
  regions: Map<string, SubstituteRegion>;
  /** Every `scale:` the atlas text declares, in the order the pages declare them. */
  scales: number[];
}

/**
 * Who reads a substituting atlas (issue #1020): `rigc` — `parseAtlasText` and
 * `./core/uvs.ts`'s `computeUvs`, for a candidate the core poses, so a rigc
 * build's `check --texture-from` reads nothing through spine-core — or
 * `spine`, the runtime's `TextureAtlas` and `MeshAttachment.computeUVs`, for
 * everything spine-core poses (an export keeps the reading it always had).
 *
 * The two were measured to agree: the region list (`TextureAtlas.regions` is
 * file order, and so is `parseAtlasText`'s, the pairing the selftest holds on
 * every corpus atlas) and the mapping (`computeUvs`, bit for bit in doubles
 * over 6,000 calls — its header). The PR of #1020 carries the substituted
 * frames, pixel for pixel, on the corpus rows that exercise it.
 */
export type SubstitutionReader = 'rigc' | 'spine';

/** Load an atlas and its pages as a substitution source, read by `reader` — see `SubstitutionReader`. */
export function textureSubstitutionFromText(atlasText: string, atlasDir: string, reader: SubstitutionReader = 'spine'): TextureSubstitution {
  const regions = new Map<string, SubstituteRegion>();
  const names: string[] = [];
  if (reader === 'rigc') {
    for (const page of parseAtlasText(atlasText).pages) {
      names.push(page.name);
      const at = { name: page.name, width: page.width, height: page.height };
      for (const region of page.regions) {
        regions.set(regionKey(region), { page: at, x: region.x, y: region.y, width: region.width, height: region.height, degrees: region.degrees, pageUvs: (art) => computeUvs(region, at, art) });
      }
    }
  } else {
    // spine-core's `TextureAtlas` and `MeshAttachment.computeUVs`, through the seam (`spineSubstitution`, `./render.ts`).
    const read = spineSubstitution(atlasText);
    names.push(...read.pages);
    for (const [key, region] of read.regions) regions.set(key, region);
  }
  const pages = new Map<string, Plate>();
  for (const name of names) {
    if (name.startsWith(SUBSTITUTE_PAGE)) {
      throw new Error(`atlas page "${name}" starts with the reserved prefix ${JSON.stringify(SUBSTITUTE_PAGE)}`);
    }
    pages.set(SUBSTITUTE_PAGE + name, readPlate(atlasPagePath(atlasDir, name)));
  }
  return { pages, regions, scales: atlasScales(atlasText) };
}

/**
 * The page rectangle a region occupies, as UVs — the fence `substituteTexture`
 * puts around a substituted piece.
 *
 * ⚠️ Derived from `region.x/y/width/height` and its rotation rather than read off
 * `region.u2/v2`, and that is not fastidiousness: `TextureAtlas` transposes a
 * rotated region's rectangle when computing `u2/v2` **only at `degrees === 90`**,
 * so at 180 and 270 those two numbers describe a rectangle the page does not have.
 * (The same gap is why `RegionAttachment.computeUVs` draws a 270-packed region
 * wrong, which is what `--atlas` was measuring on rung 7 — issue #199.)
 * `region.u/v` are always `x/pageWidth, y/pageHeight` and are used as they are; the
 * size is `pageFootprint`'s, which is the region's own transposed for a quarter
 * turn — what the atlas format means by `bounds` on a rotated region. That
 * derivation was written out here, and in three other places that wanted the same
 * rectangle; two of them had it wrong at 270 (issue #579), so it is one function
 * now and this is one of its callers.
 */
function windowOf(region: SubstituteRegion): UvWindow {
  const rect = pageFootprint(region);
  const page = region.page;
  return {
    u0: region.x / page.width,
    v0: region.y / page.height,
    u1: (region.x + rect.width) / page.width,
    v1: (region.y + rect.height) / page.height,
  };
}

/**
 * The same posed frame, drawn from another atlas's **texels only**.
 *
 * ## 🔒 What is and is not substituted, and why that is the whole point
 *
 * `world` is copied across untouched — every vertex, both shapes — so the
 * substituted frame draws the candidate's own geometry and nothing else. Only
 * `page` and `uvs` change, and they change through the drawing's own coordinates
 * (`PieceTexture`), so the same point of the artwork lands at the same world
 * position on both sides. What is left between the two renders is a difference of
 * **texels**: the same shapes, in the same places, filtered from a different
 * source.
 *
 * That is what `rigc check --atlas <the frames' own atlas>` was being used for and
 * is not: pointing `--atlas` at another atlas re-loads the skeleton against it, and
 * a region attachment's quad is derived from the region rectangle, so a `rotate:`
 * or a trim in the substituting pack moves the geometry too. Measured on rung 7,
 * whose pack is `rotate: 270` and trimmed: that swap sends the reported MAE **up**
 * on every set, which a texture floor cannot do — a coarser texture can only
 * explain error, never add it (issue #199).
 *
 * ## The window
 *
 * A trimmed pack keeps only the drawing's opaque sub-rectangle, while the
 * candidate's own quad spans the whole drawing. Art-space coordinates outside what
 * the pack kept map to page texels **belonging to whatever was packed next door**,
 * so the substituted piece is fenced to its own rectangle (`UvWindow`) and draws
 * nothing outside it. That is the faithful answer rather than a convenience: a
 * packer trims only fully transparent border, so outside the rectangle the drawing
 * *is* empty.
 */
export function substituteTexture(
  frame: Frame,
  into: TextureSubstitution,
): { frame: Frame; unmatched: string[] } {
  const unmatched: string[] = [];
  const pieces: Piece[] = [];
  for (const piece of frame.pieces) {
    const texture = piece.texture;
    const region = texture ? (into.regions.get(texture.region) ?? null) : null;
    if (!texture || !region) {
      unmatched.push(texture ? texture.region : piece.slot);
      pieces.push(piece);
      continue;
    }
    // The mapping from the drawing's coordinates into a page's, which is where
    // `rotate:` (all four of them) and the trim offsets are handled: spine-core's
    // own `MeshAttachment.computeUVs`, or `./core/uvs.ts`'s `computeUvs`, measured
    // equal to it bit for bit — never a third opinion about the atlas format
    // (`SubstitutionReader`).
    const uvs = region.pageUvs(texture.artUvs);
    // A clipped piece's source map is re-seated the same way, through the drawing's own coordinates (`Mesh.source`).
    if (piece.kind === 'mesh' && piece.source !== undefined) {
      if (texture.sourceArtUvs === undefined) throw new Error(`slot "${piece.slot}": a clipped piece carries no original-art UVs for its source triangles`);
      const sourceUvs = region.pageUvs(texture.sourceArtUvs);
      pieces.push({ ...piece, page: SUBSTITUTE_PAGE + region.page.name, uvs, uvWindow: windowOf(region), source: { world: piece.source.world, uvs: sourceUvs } });
      continue;
    }
    pieces.push({ ...piece, page: SUBSTITUTE_PAGE + region.page.name, uvs, uvWindow: windowOf(region) });
  }
  return { frame: { ...frame, pieces }, unmatched };
}
