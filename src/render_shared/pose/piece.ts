/** What every drawable has in common, whatever shape it is. */
export interface PieceCommon {
  /** Opt-in atlas identity for texture-scale; absent on ordinary renders. */
  regionInfo?: { attachment: string; region: string; index: number; width: number; height: number };
  /**
   * World-space vertex positions, `x, y` per vertex.
   *
   * ⭐ The one field the framing code reads, and the reason it is spelled the
   * same on both shapes: a union over "every posed point" is a loop over this
   * array in steps of two, and it does not need to know whether four numbers are
   * a rectangle's corners or two hundred are a mesh's hull.
   */
  world: number[];
  /** Slot colour x attachment colour, straight alpha, 0..1. */
  tint: [number, number, number, number];
  /**
   * The slot's **dark** colour, 0..1 — the other half of Spine's two-colour
   * tint, and absent on every slot that does not carry one.
   *
   * ⚠️ Absent rather than black, and that is the whole of why it is optional.
   * `(0, 0, 0)` is a real dark colour and the identity of the blend, so the two
   * spellings paint the same pixels — but the runtime distinguishes them
   * (`SlotPose.darkColor` is `null` for a slot with no `dark`, and `Slot`'s
   * constructor never allocates one), and a piece that carried a black default
   * would take the two-colour path for every slot in every frame this
   * repository renders. `undefined` is what keeps the arithmetic below off the
   * ordinary case (issue #690).
   *
   * Three channels, not four: the format writes `dark` as `rrggbb` and
   * `RGBA2Timeline` stores three dark channels. The alpha a shader reads on the
   * dark colour is not a colour at all — see `tintChannel`.
   */
  dark?: [number, number, number];
  /** The slot this was drawn for — what per-slot tracking is keyed by. */
  slot: string;
  /** The atlas page name this samples, so a multi-page atlas resolves. */
  page: string;
  /**
   * What a **texture-only** substitution needs to re-seat this piece on another
   * atlas — see `PieceTexture`.
   *
   * Absent unless `piecesOf` was asked for it, because it is a second copy of the
   * UVs and every posed frame of every set is held in memory at once.
   */
  texture?: PieceTexture;
  /**
   * The page-UV rectangle this piece may sample, and no further — see `UvWindow`.
   *
   * Absent on a piece posed from its own atlas: its UVs cover its own region's
   * rectangle exactly, so there is nothing to fence off. It is set by
   * `substituteTexture`, where the piece's geometry spans an area of the original
   * drawing that the substituting atlas may have trimmed away.
   */
  uvWindow?: UvWindow;
}

/**
 * One piece's texture coordinates in the **original drawing's** own space, plus
 * the name of the region it came from.
 *
 * ## Why original-art space and not the page's
 *
 * Page UVs are useless for substitution: they name texels in *this* atlas, and
 * two atlases pack the same drawing at different places, at different scales, and
 * possibly rotated or trimmed. What survives a repack is the position **within the
 * drawing** — the coordinate an artist would point at — so that is the space a
 * substitution goes through. `(0, 0)` is the untrimmed drawing's top-left corner
 * and `(1, 1)` its bottom-right, which is the convention `spine-core`'s own
 * `MeshAttachment.computeUVs` reads its `regionUVs` in; going through it is what
 * lets `substituteTexture` reuse the runtime's rotation and trim arithmetic
 * instead of holding a second opinion about it.
 */
export interface PieceTexture {
  /** The atlas region this piece samples, by the name its atlas gives it. */
  region: string;
  /** Original-art coordinates, `u, v` per vertex, parallel to `uvs`. */
  artUvs: number[];
  /**
   * A clipped piece only (`Mesh.source`): the original-art UVs of each drawn
   * triangle's SOURCE triangle, six numbers per drawn triangle, parallel to
   * `Mesh.source.uvs` — what `substituteTexture` re-seats the source map with.
   */
  sourceArtUvs?: number[];
}

/** A page-UV rectangle outside which a piece samples nothing. */
export interface UvWindow {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

export interface Quad extends PieceCommon {
  kind: 'region';
  /** World-space corners, in spine-core's region order: bl, ul, ur, br (verified against computeWorldVertices — the 2026-09-03 run reconstructed this from measurement after the old comment cost it days). */
  world: number[];
  /** Page UVs for the same four corners. */
  uvs: ArrayLike<number>;
}

/**
 * A posed mesh attachment: world vertices, page UVs, and the triangulation.
 *
 * The vertices arrive from `MeshAttachment.computeWorldVertices`, which is the
 * runtime's own routine and therefore the only place the weighting and deform
 * arithmetic lives. Reimplementing either here would give `check` a second
 * opinion about where a vertex is, and a second opinion is exactly what a gate
 * must not have.
 */
export interface Mesh extends PieceCommon {
  kind: 'mesh';
  /** Page UVs, `u, v` per vertex, parallel to `world`. */
  uvs: ArrayLike<number>;
  /** Vertex index triplets. */
  triangles: ArrayLike<number>;
  /**
   * A piece a clip cut only: for each drawn triangle, in triangle order, the
   * SOURCE triangle it was cut from — its three world corners and their page
   * UVs, six numbers each per drawn triangle (`ClipSource`). The rasteriser
   * samples such a triangle's pixels at the source triangle's affine UV map,
   * so the picture does not depend on which convex pieces the clipper cut
   * (issue #964). Absent on every piece no clip cut, whose path is unchanged.
   */
  source?: ClipSource;
}

/** The source triangles of a clipped piece's drawn triangles — see `Mesh.source`. */
export interface ClipSource {
  /** Three world corners (`x, y` each) per drawn triangle. */
  world: number[];
  /** The page UVs of those corners, parallel to `world`. */
  uvs: number[];
}

/** One drawable in a posed frame. */
export type Piece = Quad | Mesh;
