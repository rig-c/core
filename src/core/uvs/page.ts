/**
 * ## How every rule below was fixed
 *
 * By loading hand-written atlases and skeletons through spine-core 4.3.13
 * (`TextureAtlas`, `AtlasAttachmentLoader`, `SkeletonJson`) and reading what
 * the loaded attachments hold — `sequence.getUVs(i)`, `sequence.regions[i]`,
 * `region.page.name` — and what `MeshAttachment.computeUVs` writes, then
 * comparing a formula over the atlas's own numbers, bit for bit (not on the
 * oracle's grid). The runtime's source was not read. Regions were random:
 * pages of power-of-two and other sizes, one to three pages, `bounds` anywhere
 * on the page, 70% trimmed (`offsets` other than `0, 0, width, height`), and
 * `rotate` spelled `0`, `90`, `180`, `270`, `true`, `false` and, for the
 * branch rules, `45`, `-90`, `360` and `450`; mesh and art UVs spelled with
 * five non-float32 decimals, some outside `[0, 1]`.
 *
 * ### The region's own numbers
 *
 * With `W, H` the page's `size`, the region's `u = x/W`, `v = y/H`, and its far
 * corner `u2 = (x + width)/W`, `v2 = (y + height)/H` — with `width` and
 * `height` exchanged at `rotate: 90` (and `true`) ONLY. 1,500 of 1,500
 * regions, as doubles; exchanged at 270 as well missed 262, never exchanged
 * 484. (That 270 is not exchanged is the runtime's, and the reason
 * `pageFootprint` in `src/atlas.ts` derives the page rectangle rather than
 * reading these two numbers.)
 *
 * ### A region attachment's four UVs
 *
 * In the corner order of its world vertices (bottom-left, upper-left,
 * upper-right, bottom-right — `../vertices.ts`): at `degrees === 90`
 * `(u2, v2) (u, v2) (u, v) (u2, v)`, at every other value — 0, 180, 270 and
 * the odd spellings alike — `(u, v2) (u, v) (u2, v) (u2, v2)`; each held as
 * float32. 1,500 of 1,500 through `Math.fround`; as doubles, 575 missed. The
 * readings rejected, on the same 1,500:
 *
 * | reading | misses |
 * | --- | ---: |
 * | 270 turned as 90 over a transposed rectangle | 262 |
 * | 90's corners the other way round, `(u, v) (u2, v) (u2, v2) (u, v2)` | 487 |
 * | 180 turned, `(u2, v) (u2, v2) (u, v2) (u, v)` | 260 |
 * | the trim inset into the UVs | 724 |
 *
 * The trim does not enter a region's UVs: it enters its corners
 * (`regionCorners` in `../vertices.ts`, through `ModelAtlasRect`).
 *
 * ### A mesh's page UVs — `MeshAttachment.computeUVs`
 *
 * From the attachment's own UVs `(s, t)` — art space, over the untrimmed
 * drawing — per `degrees`, in doubles, starting from `u = x/W`, `v = y/H`:
 *
 * | degrees | `u −=` | `v −=` | span `w, h` | `(u′, v′)` |
 * | --- | --- | --- | --- | --- |
 * | 90 | `(oh − oy − height)/W` | `(ow − ox − width)/H` | `oh/W, ow/H` | `u + t·w, v + (1 − s)·h` |
 * | 180 | `(ow − ox − width)/W` | `oy/H` | `ow/W, oh/H` | `u + (1 − s)·w, v + (1 − t)·h` |
 * | 270 | `oy/W` | `ox/H` | `oh/W, ow/H` | `u + (1 − t)·w, v + s·h` |
 * | any other | `ox/W` | `(oh − oy − height)/H` | `ow/W, oh/H` | `u + s·w, v + t·h` |
 *
 * (`ox, oy, ow, oh` the region's `offsetX, offsetY, originalWidth,
 * originalHeight`; `width, height` its `bounds` size.) The subtraction is its
 * own step: called into a plain array, the rule read 6,000 of 6,000 calls bit
 * for bit in doubles, while one fraction `(x − ox)/W` missed 936 and texels
 * first, `(x − ox + s·ow)/W`, 2,227. Into a plain array the function writes
 * these doubles — 4,000 of 4,000 calls wrote a value that is not a float32 —
 * and what an attachment HOLDS is each through `Math.fround`, because its
 * array is a `Float32Array`: 1,500 of 1,500 meshes, and `computeUVs` over the
 * attachment's region and own UVs reproduced the held array on all 1,500. The
 * rule through `Math.fround` held on 4,000 direct calls into a `Float32Array`,
 * 400 per spelling, the odd spellings taking the last row.
 *
 * ⚠️ **The mesh's own UVs are read as the doubles the text spells, not as
 * float32.** Reading them through `Math.fround` first missed 311 of 1,500
 * meshes (worst 4.8e-7, one float32 step of a UV near 1); every intermediate
 * in float32 missed 844. So `computeUvs` takes the model's `uvs` as they are.
 */

import type { ModelPage, ModelPageRegion } from '../../model.ts';

/** A region as these rules read it — `AtlasRegion` in `src/atlas.ts` is one, and so is spine-core's `TextureAtlasRegion`. */
export interface UvRegion {
  x: number;
  y: number;
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  originalWidth: number;
  originalHeight: number;
  degrees: number;
}

/** A page as these rules read it: its trimmed name and its `size`. */
export interface UvPage {
  name: string;
  width: number;
  height: number;
}

/** The region an atlas draws under a name, and its page — the first of that name, as the header states; `null` when there is none. */
export type UvLookup = (name: string) => { page: UvPage; region: UvRegion } | null;

/**
 * The lookup over a document's `pages` section (issue #1016): the first region
 * of a name in file order, pages in order and regions in each page's order —
 * the order `pagesOfAtlas` in `src/model.ts` copies from the atlas, so this is
 * `atlasRegionLookup` over the same text, with no atlas read. The name is
 * compared as stored, untrimmed, as the header's *Which region* states.
 */
export function documentPageLookup(pages: readonly ModelPage[]): (name: string) => { page: UvPage; region: ModelPageRegion } | null {
  const first = new Map<string, { page: UvPage; region: ModelPageRegion }>();
  for (const page of pages) {
    const at: UvPage = { name: page.name, width: page.width, height: page.height };
    for (const region of page.regions) if (!first.has(region.name)) first.set(region.name, { page: at, region });
  }
  return (name) => first.get(name) ?? null;
}

/**
 * The readings the header's tables rejected, each a switch — what the core
 * suite's `CU` plants pass to show the gate names it. The functions below with
 * none set are the rules measured; nothing but a plant sets one.
 */
export interface UvReading {
  /** A region at 90 in the other corner order, `(u, v) (u2, v) (u2, v2) (u, v2)` — the rotation flipped. */
  rotationFlipped?: boolean;
  /** A region at 270 turned as one at 90, over a transposed rectangle; a mesh at 270 mapped by 90's `(u + t·w, v + (1 − s)·h)`. */
  turned270?: boolean;
  /** A mesh's page UVs with the trim offsets dropped (`ox = oy = 0`, the original size the kept one). */
  trimDropped?: boolean;
  /** A mesh's own UVs read through `Math.fround` first. */
  artAsFloat32?: boolean;
}

/** A region attachment's four page UVs as the runtime holds them — the header's rule, in the world corners' order. */
export function regionPageUvs(region: UvRegion, page: UvPage, reading: UvReading = {}): number[] {
  const turned = region.degrees === 90 || (reading.turned270 === true && region.degrees === 270);
  const u = region.x / page.width;
  const v = region.y / page.height;
  const u2 = (region.x + (turned ? region.height : region.width)) / page.width;
  const v2 = (region.y + (turned ? region.width : region.height)) / page.height;
  let out: number[];
  if (turned) out = reading.rotationFlipped === true ? [u, v, u2, v, u2, v2, u, v2] : [u2, v2, u, v2, u, v, u2, v];
  else out = [u, v2, u, v, u2, v, u2, v2];
  return out.map(Math.fround);
}

/**
 * `MeshAttachment.computeUVs`: art-space UVs over the untrimmed drawing mapped
 * onto `region` of `page`, in doubles — the header's table. What texture
 * substitution writes into its plain array; an attachment holds each value
 * through `Math.fround` (`meshPageUvs`).
 */
export function computeUvs(region: UvRegion, page: UvPage, art: readonly number[], reading: UvReading = {}): number[] {
  const dropped = reading.trimDropped === true;
  const ox = dropped ? 0 : region.offsetX;
  const oy = dropped ? 0 : region.offsetY;
  const ow = dropped ? region.width : region.originalWidth;
  const oh = dropped ? region.height : region.originalHeight;
  const W = page.width;
  const H = page.height;
  const s = reading.artAsFloat32 === true ? art.map(Math.fround) : art;
  let u = region.x / W;
  let v = region.y / H;
  const out: number[] = [];
  switch (region.degrees) {
    case 90: {
      u -= (oh - oy - region.height) / W;
      v -= (ow - ox - region.width) / H;
      const w = oh / W;
      const h = ow / H;
      for (let i = 0; i + 1 < s.length; i += 2) out.push(u + s[i + 1] * w, v + (1 - s[i]) * h);
      return out;
    }
    case 180: {
      u -= (ow - ox - region.width) / W;
      v -= oy / H;
      const w = ow / W;
      const h = oh / H;
      for (let i = 0; i + 1 < s.length; i += 2) out.push(u + (1 - s[i]) * w, v + (1 - s[i + 1]) * h);
      return out;
    }
    case 270: {
      u -= oy / W;
      v -= ox / H;
      const w = oh / W;
      const h = ow / H;
      if (reading.turned270 === true) for (let i = 0; i + 1 < s.length; i += 2) out.push(u + s[i + 1] * w, v + (1 - s[i]) * h);
      else for (let i = 0; i + 1 < s.length; i += 2) out.push(u + (1 - s[i + 1]) * w, v + s[i] * h);
      return out;
    }
    default: {
      u -= ox / W;
      v -= (oh - oy - region.height) / H;
      const w = ow / W;
      const h = oh / H;
      for (let i = 0; i + 1 < s.length; i += 2) out.push(u + s[i] * w, v + s[i + 1] * h);
      return out;
    }
  }
}

/** A mesh's page UVs as the attachment holds them: `computeUvs`, each through `Math.fround`. */
export function meshPageUvs(region: UvRegion, page: UvPage, art: readonly number[], reading: UvReading = {}): number[] {
  return computeUvs(region, page, art, reading).map(Math.fround);
}
