import { atlasRegionLookup, parseAtlasText } from '../atlas.ts';
import { CoreInputError, type CompiledDocument } from '../core/index.ts';
import { documentPageLookup, type UvRegion, type UvSource } from '../core/uvs.ts';
import { pagesOfAtlas, type ModelPage } from '../model.ts';
import type { PieceArrays } from './arrays.ts';

/** A region as texture substitution reads it: the page-UV rules' numbers, and the name and `index:` its key is made of (`regionKey`). */
export type TextureRegion = UvRegion & { name: string; index: number };

/** Everything a core pose reads besides the pose: the document under one skin, and where each region sits on its page. */
export interface CoreInput {
  doc: CompiledDocument;
  source: UvSource;
  /** The region a name draws — the document's `pages`, or for a `/1` document the atlas's — what an original-art UV reads its trim from. */
  region: (name: string) => TextureRegion | null;
  /** The page UVs and triangle lists the pieces hold (`PieceArrays`), one table for every pose of this poser. */
  arrays: PieceArrays;
}

/**
 * The first place two `pages` sections differ, by path, or `null` when they
 * are the same — the page count, a page's name or size, its `pma` or `scale`
 * where `stated` carries them (a `rigc-compiled/3` document's, issue #1026), a
 * region count, or a region's name or one of its numbers.
 */
export function firstPageDifference(stated: readonly ModelPage[], found: readonly ModelPage[]): string | null {
  if (stated.length !== found.length) return `the document states ${stated.length} page(s), the atlas has ${found.length}`;
  for (let i = 0; i < stated.length; i++) {
    const a = stated[i];
    const b = found[i];
    for (const key of ['name', 'width', 'height'] as const) {
      if (a[key] !== b[key]) return `pages[${i}].${key} is ${JSON.stringify(a[key])} in the document and ${JSON.stringify(b[key])} in the atlas`;
    }
    // A rigc-compiled/3 page states its `pma` and `scale` too (issue #1026), and an atlas edited in either after the build is not the one it was written beside; a /2 page states neither, and is held to its placement alone.
    for (const key of ['pma', 'scale'] as const) {
      if (a[key] !== undefined && a[key] !== b[key]) return `pages[${i}] "${a.name}": ${key} is ${JSON.stringify(a[key])} in the document and ${JSON.stringify(b[key])} in the atlas`;
    }
    if (a.regions.length !== b.regions.length) return `pages[${i}] "${a.name}" holds ${a.regions.length} region(s) in the document and ${b.regions.length} in the atlas`;
    for (let j = 0; j < a.regions.length; j++) {
      const r = a.regions[j];
      const q = b.regions[j];
      for (const key of Object.keys(r) as Array<keyof typeof r>) {
        if (r[key] !== q[key]) return `pages[${i}] "${a.name}" region ${JSON.stringify(r.name)}: ${key} is ${JSON.stringify(r[key])} in the document and ${JSON.stringify(q[key])} in the atlas`;
      }
    }
  }
  return null;
}

/**
 * Where each region a core pose draws sits on its page, read from the
 * document's `pages` section (issue #1016) — or, for a `rigc-compiled/1`
 * document, which has none, from `atlasText` as before. With both, the atlas
 * must be the one the document was written beside: a page or region that
 * differs is refused naming the first difference, so the core never draws the
 * build's placement over another atlas's pages while spine-core, reading that
 * atlas, would draw another picture.
 */
export function placementOf(doc: CompiledDocument, atlasText: string, where: string): { lookup: UvSource['lookup']; region: CoreInput['region'] } {
  if (doc.pages !== null) {
    if (atlasText !== '') {
      const differs = firstPageDifference(doc.pages, pagesOfAtlas(atlasText));
      if (differs !== null) {
        throw new CoreInputError(
          `the atlas beside ${where} is not the one it was written beside: ${differs} — ` +
            'the core would draw the build\'s placement over pages the atlas has rearranged',
        );
      }
    }
    const lookup = documentPageLookup(doc.pages);
    return { lookup, region: (name) => lookup(name)?.region ?? null };
  }
  if (atlasText === '') {
    throw new CoreInputError(
      `${where} is a ${doc.spec} document, which does not state where each region sits on its page (the pages section, issue #1016), ` +
        'and no atlas was given to read it from — rebuild it to carry them, or pose it beside the atlas it was built with',
    );
  }
  const lookup = atlasRegionLookup(parseAtlasText(atlasText));
  return { lookup, region: (name) => lookup(name)?.region ?? null };
}
