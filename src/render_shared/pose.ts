import type { EnvironmentStep } from '../environment.ts';

// ---------------------------------------------------------------------------
// posing
// ---------------------------------------------------------------------------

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

/** Options for `piecesOf` and the samplers that call it. */
export interface PoseOptions {
  /** Suppress every physics constraint after animation application. */
  physicsMode?: 'off';
  /** Also read local bone/deform channels and mapped slider times, and retain original attachment source identity outside JSON, for --extremes. */
  channels?: boolean;
  /** Also record each piece's original-art UVs — see `PieceTexture`. */
  texture?: boolean;
  /**
   * Also record every bone's world transform — see `BoneSnapshot` and
   * `Frame.bones`. Off by default: nothing that draws needs it, and the
   * one instrument that does (`bonedist.ts`) needs it on every frame.
   */
  bones?: boolean;
  /**
   * Also record every slot's attachment geometry, whole — see `AttachmentPose`
   * and `Frame.attachments` (issue #864). Off by default for `bones`' reason:
   * nothing that draws reads it, and `render --geometry` is the one caller.
   *
   * ⭐ **It is not filtered by `slots`/`hidden` and not cut by a clip.** Those
   * are statements about which pixels are drawn; the geometry is a statement
   * about where the pose put each attachment, and it is the same pose whatever
   * a picture of it leaves out.
   */
  geometry?: boolean;
  /**
   * Pose under this skin, by the name the skeleton declares for it.
   *
   * ⭐ Absent means **no skin is set at all**, which is spine-core's own initial
   * state (`Skeleton.skin` is null) and resolves every slot through
   * `SkeletonData.defaultSkin` alone. That is not the same claim as "the default
   * skin was chosen": it is the absence of a choice, and the two are spelled
   * differently everywhere this travels — the frames sidecar omits the field
   * rather than writing `"default"` into it (issue #571).
   *
   * ⚠️ Read by the SAMPLERS, never by `piecesOf`, which is handed a skeleton
   * somebody else already posed; handing it one is refused by name rather than
   * ignored, because a skin quietly dropped here is exactly the silence this
   * whole flag exists to remove.
   */
  skin?: string;
  /**
   * Draw only these slots, by name (issue #835). `hidden` is the same statement
   * the other way round, and the two together are refused.
   *
   * ⭐ **It is a filter on what is DRAWN, never on what is framed.**
   * `framingViewport` takes both off before it samples, so a frame with `head`
   * hidden sits on exactly the pixel grid of the frame with it and the two
   * overlay — which is the whole use of the picture: *which part is this pixel*
   * is answered by the difference between two frames of one grid, and a subset
   * re-framed to its own extent would have no second frame to differ from.
   *
   * ⚠️ Applied in `piecesOf`, where the pieces are collected, and resolved there
   * against the posed skeleton's own slots and skin — see `slotSubsetOf` — so a
   * name that draws nothing is refused by name rather than quietly matching no
   * piece.
   */
  slots?: string[];
  /** Draw every slot but these — see `slots`. */
  hidden?: string[];
  /**
   * Pose every attachment whole, with no clipping attachment applied — set by
   * `framingViewport` and by nothing that draws.
   *
   * ⭐ **The framing box counts what a clip removes**, for the reason it counts
   * what `--slot`/`--hide` leave out: the box is a property of the shot, and a
   * clip is a statement about which pixels of it are drawn. Framed on the
   * clipped geometry, a rig's viewport would move the moment a clip is added or
   * keyed, and every frame set already on disk for it — `frames.json`'s world
   * box, the grid `check` compares on — would stop describing the frames a
   * second render writes.
   */
  unclipped?: boolean;
  /**
   * The world the physics answers, in time — `render --environment` (issue
   * #1416, `./environment.ts`): each step's change set before the step that
   * poses the first frame at or after its `t`, on the sampler's own frame grid,
   * on whichever poser draws. Absent, nothing is set and every pose is the one
   * it always was.
   *
   * ⭐ **It is part of the shot, so the framing reads it.** Unlike `slots` and
   * `hidden`, which say which pixels are drawn of one pose, an environment
   * changes the pose — a gust can carry a coat past the box a still rig fills —
   * so `framingViewport` keeps it and the box holds what the frames draw.
   */
  environment?: readonly EnvironmentStep[];
  /** Also record the physics constraints the step that posed each frame stepped — see `Frame.physics` (issue #1467). */
  physics?: boolean;
  /**
   * Whole loops walked before the loop recorded — `render --preroll` (issue
   * #1684): the track set looping, walked and drawn by no frame up to track
   * time `preroll · duration` (`prerollTimes`), then the `count + 1` frames of
   * the next loop, frame `i` the pose at track time `preroll · duration + i /
   * fps` — animation time `i / fps` — filed under index `i` and time `i / fps`.
   * The physics is carried across every wrap, as
   * a player's looping track carries it, so a spring that converges is warm
   * on the first frame recorded. Absent, the track holds at its duration and
   * every pose is the one it always was. A whole number at or above 1; not
   * with `environment`, whose clock under a pre-roll nothing settles.
   *
   * ⭐ **It is part of the shot, so the framing reads it**, for `environment`'s
   * reason: a spring warmed from rest swings differently from one released
   * from it, and the box holds what the frames draw.
   */
  preroll?: number;
}

/**
 * A slot subset resolved against a skeleton: which half was asked for, and the
 * names in the skeleton's **draw order** rather than the order they were typed.
 *
 * Draw order because the names are a set and the sidecar records them: `--hide
 * b,a` and `--hide a,b` are one picture, and a sidecar whose bytes depended on
 * the spelling would make two identical frame sets differ.
 */
export interface SlotSubset {
  mode: 'slots' | 'hidden';
  names: string[];
}

/**
 * One bone's world transform in one posed frame.
 *
 * ⚠️ Read off `spine-core`'s own `BonePose` and derived by its own routines —
 * `getWorldRotationX`, `getWorldScaleX` and friends — rather than recomputed
 * from `a b c d` here. A second opinion about what a bone's world rotation *is*
 * is exactly what an instrument comparing two skeletons must not carry: it
 * would show up as a difference between the two rigs.
 */
export interface BoneSnapshot {
  name: string;
  /** World origin. */
  worldX: number;
  worldY: number;
  /**
   * The world matrix's linear part, `[a b][c d]`. **Complete**: rotation, scale
   * and shear all live in these four numbers, and they are dimensionless — they
   * map a local offset to a world offset, both in world units.
   */
  a: number;
  b: number;
  c: number;
  d: number;
  /** The direction the bone points, in degrees CCW. */
  rotationX: number;
  /** The y axis's own direction — the pair with `rotationX` is where shear shows. */
  rotationY: number;
  /** Magnitudes, always positive. */
  scaleX: number;
  scaleY: number;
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

export interface ChannelValue { path: string[]; value: number }

export interface Frame {
  /** Sampled local channels, only when requested. */
  channels?: ChannelValue[];
  /** A failed optional observation does not fail the draw. */
  channelError?: string;
  /** Index within the sampled sequence — the number in `f0000.png`. */
  index: number;
  time: number;
  /**
   * Everything the frame draws, in draw order.
   *
   * Named `pieces` rather than `quads` since meshes joined it: a mesh is not a
   * quad, and a field that says otherwise is the kind of name a reader trusts
   * and then indexes `world[6]` through.
   */
  pieces: Piece[];
  /**
   * Every bone's world transform at this frame — present only when
   * `PoseOptions.bones` asked for it, so a renderer neither pays for it nor
   * sees a field it would have to ignore.
   *
   * ⭐ It rides on `Frame` rather than being sampled by a loop of its own so
   * that the ladder's stage 3 and the reference frames step a skeleton through
   * **one** recipe. `sampleAnimation`'s stepping order — `state.update`,
   * `state.apply`, `skeleton.update`, `updateWorldTransform(Physics.update)`,
   * and `Physics.reset` on the first frame alone — is a sequence two
   * implementations would drift on, and a per-frame pose comparison that
   * drifted from the renderer would report the drift as a difference between
   * the two rigs.
   */
  bones?: BoneSnapshot[];
  /**
   * Every slot's attachment as the pose left it, in draw order — present only
   * when `PoseOptions.geometry` asked for it (issue #864).
   *
   * ⚠️ Not `pieces` again. A piece is what gets DRAWN: `--slot`/`--hide` remove
   * pieces and a clip replaces one with the clipper's own triangle list, whose
   * vertices are not the attachment's and are not numbered like them. A
   * consumer comparing a triangle's edges across frames needs vertex `i` to be
   * the same vertex in every frame, so these are the attachment's own vertices,
   * whole, for every slot that shows a region or a mesh.
   *
   * Read off the same skeleton at the same step as `pieces` and `bones`, which
   * is what puts it on render's frame grid by construction rather than by a
   * second derivation of it.
   */
  attachments?: AttachmentPose[];
  /**
   * The physics constraints the step that posed this frame stepped, by name in
   * code-unit order — present only when `PoseOptions.physics` asked for it
   * (issue #1467). See `Posed.physics` for what counts as a step.
   */
  physics?: string[];
}

/**
 * One slot's region or mesh attachment in one posed frame (issue #864).
 *
 * `vertices` come from the runtime's own `computeWorldVertices` over the whole
 * attachment — the call `pieceOf` makes, through the one helper both share —
 * so skinning and deform live in spine-core and nowhere here.
 */
export interface AttachmentPose {
  slot: string;
  /** The attachment's own name, which is what a deform or attachment timeline keys. */
  attachment: string;
  /**
   * World positions, `x, y` per vertex, **y up**. A region's four corners are in
   * spine-core's order — bottom-left, top-left, top-right, bottom-right — and a
   * mesh's vertices in the attachment's own order, so index `i` names the same
   * vertex in every frame.
   */
  vertices: number[];
  /** Slot colour x attachment colour, straight alpha, 0..1 — the piece's `tint`, by the same arithmetic. */
  color: [number, number, number, number];
}

/** Where the world sits in a frame: the four world numbers plus the scale. */
export interface Viewport {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Frame pixels per world unit. */
  scale: number;
  /** Frame size in pixels. */
  width: number;
  height: number;
}
