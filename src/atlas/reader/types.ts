/** One region of a parsed atlas, in `TextureAtlasRegion`'s own field names. */
export interface AtlasRegion {
  /**
   * The region's name, exactly as `TextureAtlas` takes it: the raw line,
   * untrimmed, with the line ending already removed. The runtime's name lookup
   * matches this exact string.
   */
  name: string;
  /** Page-space left edge of the packed rectangle, x right from the page's left. */
  x: number;
  /** Page-space top edge, y DOWN from the page's top. */
  y: number;
  /**
   * The kept rectangle's width, in the DRAWING's orientation.
   *
   * ⚠️ Not the page footprint. At `rotate: 90` / `270` the rectangle on the page
   * is `height x width`; `TextureAtlas` transposes for `u2/v2` at 90 and not at
   * 270, which is a bug in the runtime and the reason every reader here derives
   * the rectangle rather than reading those two numbers. `pageFootprint`
   * is that derivation, spelled once. This field is the atlas's own meaning of
   * `bounds`, untouched.
   */
  width: number;
  height: number;
  /** Trim offset from the drawing's LEFT edge. */
  offsetX: number;
  /** Trim offset from the drawing's BOTTOM edge — art space runs the other way. */
  offsetY: number;
  /** The untrimmed drawing's size: what an attachment's width/height means. */
  originalWidth: number;
  originalHeight: number;
  /** 0, 90, 180 or 270. A `rotate: true` line reads as 90, which is the format's older spelling. */
  degrees: number;
  /** Sequence index, or 0 for a region that is not part of one. */
  index: number;
}

/** One page of a parsed atlas, with the regions that sit on it. */
export interface AtlasPage {
  /** The page name, trimmed — the image path as seen from the atlas file. */
  name: string;
  /** Index into the text's line array of the line the name was read from. */
  nameLine: number;
  width: number;
  height: number;
  pma: boolean;
  /**
   * The page's `scale:` line — how much SMALLER these texels are than the
   * drawings they were packed from — or `1` when the page declares none.
   *
   * ⚠️ The second field on this interface that `TextureAtlas` does not have, and
   * for the same kind of reason as `nameLine`: the runtime drops `scale:` because
   * an attachment's size comes out of the skeleton JSON (`region.width =
   * map.width * scale` in `SkeletonJson`, no atlas involved), so a player never
   * needs it. An IMPORTER does. `--atlas-in` derives an attachment's size from
   * the region when the rig spec declares none, and the region's
   * `originalWidth/Height` are in the page's own texels — at `scale: 0.5` they
   * are half the drawing. Reading the line here is what lets the importer state
   * the drawing's size instead of the pack's (issue #267); dropping it is what
   * made an imported `scale: 0.5` pack halve every attachment in silence.
   *
   * `atlasScales` in [`src/render.ts`](../../render.ts) reads the same field off the
   * raw text for the MAE report, and the selftest holds the two readers to the
   * same answer on every corpus atlas.
   */
  scale: number;
  regions: AtlasRegion[];
}

export interface ParsedAtlas {
  pages: AtlasPage[];
  /** Every region on every page, in file order — `TextureAtlas.regions`'s order. */
  regions: AtlasRegion[];
  /** The text split the way `TextureAtlas` splits it, for `rewritePageNames`. */
  lines: string[];
}
