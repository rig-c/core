// ---------------------------------------------------------------------------
// attachments — `readAttachment` (SkeletonJson.ts:535-654)
// ---------------------------------------------------------------------------

/**
 * A greyscale sheet, in a part's own pixel grid, giving each vertex a depth —
 * what `yaw` and `pitch` otherwise derive from one cylinder radius.
 * [`src/depth.ts`](../depth.ts) is the model and the order of operations;
 * `docs/FACE.md` §2.1 is when to reach for it.
 *
 * ⚠️ Naming it changes no emitted byte on its own. It puts a `z` on every
 * vertex, which a `yaw` or `pitch` key then reads by saying `"depth": true`
 * instead of a `radius`. A map that nothing reads is reported and otherwise
 * inert — deliberately, so that adding the input and adopting it are two
 * reviewable steps rather than one.
 */
export interface RigDepthMap {
  /**
   * The sheet, relative to the rig's `images` directory, and the same pixel
   * size as this attachment's own `image`.
   *
   * It is NOT packed into the atlas: it is a measurement rigc reads at compile
   * time, not art anything draws. A sheet that reached the atlas would be a
   * page the runtime loads and never samples.
   */
  image: string;
  /**
   * Which end of the range is closest to the viewer. Stated rather than
   * defaulted, because both conventions are in use and a sheet that means the
   * opposite of what the spec assumes produces a part that turns inside out —
   * with every gate still green, since the arithmetic is correct and only the
   * input was backwards.
   */
  near: 'white' | 'black';
  /**
   * How many units the map's full 0..1 range spans: setup world units on an
   * authored mesh, the generator's bind units on a generated mesh.
   *
   * Authored, never measured: 8 bits of level say nothing about scale, so a
   * compiler that picked one would be inventing the depth of the art.
   */
  zScale: number;
  /** Tone curve applied to the nearness. Defaults 1 / 1 / 0, a straight line. */
  gamma?: number;
  contrast?: number;
  bias?: number;
}

/**
 * Which part of a mesh is **soft**, and which bone carries it — so a physics
 * constraint on that bone answers an impact over exactly that region.
 *
 * ## Why this is a painted mask and not a depth threshold
 *
 * 🚨 It was a depth threshold for one day (2026-09-05) and that was wrong.
 * Softness and prominence are different properties of the art: on a face the
 * most prominent thing is the **nose**, and a nose does not wobble. A threshold
 * over the depth map produced a region that was plausible, gated green and
 * carried the wrong pixels — the exact shape of failure this compiler exists to
 * refuse, arrived at by reaching for a number that was already in the manifest.
 *
 * It also claimed something untrue. "No mask painted" was the selling line, and
 * a consumer rendering the same effect had a hand-painted spring mask all
 * along. rigc does not get to delete an input by guessing it.
 *
 * ⇒ The mask is authored, like `zScale` and like every other number here that
 * describes a decision about the art rather than a measurement of it.
 */
export interface RigSoftRegion {
  /**
   * The bone the soft region is carried by. It must already exist — a bone a
   * physics constraint targets is part of the skeleton, not a side effect of a
   * mesh.
   */
  bone: string;
  /**
   * A greyscale sheet in the part's own pixel grid: the level IS the weight,
   * black still and white fully carried, sampled at each vertex.
   *
   * ⭐ The ramp is painted rather than parameterised. A `feather` would be this
   * file guessing the shape of a falloff somebody can simply draw, and a hard
   * edge — which a threshold gives you by default — puts the whole difference
   * between carried and still into one triangle.
   *
   * Before bilinear sampling, a pixel with zero alpha counts as black.
   * Any positive alpha keeps the full greyscale level.
   */
  mask: string;
}

/**
 * Directional authority across an axis — see `sideWeight` in
 * [`mesh.ts`](../mesh.ts).
 *
 * ⭐ It was an inline object type until issue #545. The four generator kinds
 * were too: the union is spelled as four **named** interfaces now because
 * `RIG_KEYS` pairs a key set with an interface by name, and a shape with no name
 * is a shape the pairing cannot reach — so an anonymous corner of this file
 * would have been a corner whose key set nothing checked.
 */
export interface RigMeshBias {
  /** The axis, in SCREEN degrees, y down — a manifest's own convention. */
  axis_deg: number;
  /** Signed distance across that axis over which authority goes 0 -> 1. */
  ramp: [number, number];
}

/** A ring: a seam contour, an aperture inside it, and the bones that open it. */
export interface RigRingGenerator {
  kind: 'ring';
  /** The seam contour, in part-local pixels, y down. At least 6 points. */
  hull: Array<[number, number]>;
  /** Aperture centre, part-local pixels, y down. */
  center: [number, number];
  /** Inner ring position between the centre (0) and the hull (1). */
  inner: number;
  /** Part window size, for UVs. */
  size: [number, number];
  /** Directional authority across an axis — see `sideWeight` in mesh.ts. */
  bias?: RigMeshBias;
  /**
   * Control bones, by name. More than one splits the ring by angle, and the
   * angle of each is measured from where the rig put that bone relative to
   * `center` — never stated here, so the split cannot drift from the skeleton.
   */
  controls: string[];
}

/** A ribbon: a strip of cross rows riding a bone chain. */
export interface RigRibbonGenerator {
  kind: 'ribbon';
  /** Part window size in pixels. The strip spans it. */
  size: [number, number];
  /** Cross rows, entry first. Triangles = 2 * (rows - 1). */
  rows: number;
  /** The bone chain the strip rides, root first. */
  chain: string[];
}

/**
 * A mesh cut to the part's own alpha silhouette: trace the mask, simplify
 * the outline, push it out by a margin, ear-clip it (`buildContourMesh`).
 *
 * ⭐ It takes no `size` and no geometry. The shape is MEASURED off the
 * attachment's own `image` — the same rule a region attachment's
 * `width`/`height` follow (R5) — so there is no number here that can
 * disagree with the pixels, and no polygon to keep in step with the art.
 *
 * 🚨 It is geometry, not a deformation model: every vertex is pinned to
 * the slot bone at weight 1, so an undeformed contour mesh draws exactly
 * what the region drew and no bone can bend it. See the section header in
 * [`src/mesh.ts`](../mesh.ts) for what it buys instead, and reach for `ring`
 * or authored `weights` when a bone has to move the art.
 */
export interface RigContourGenerator {
  kind: 'contour';
  /**
   * Douglas-Peucker tolerance in the drawing's pixels — the unit every other
   * size here is in, on a packed page that declares a `scale:` as on loose
   * parts: there the trace runs on the page's texels and this is applied as
   * `tolerance × scale` of them (issue #779). Bigger spends fewer vertices
   * and cuts more corners; the builder measures how much of the art the
   * result still covers and refuses a mesh that clips it.
   */
  tolerance: number;
  /**
   * How far the outline is pushed out past the traced silhouette, in the
   * drawing's pixels (`margin × scale` texels on a `scale:` page). Default 1. Simplification may bite `tolerance` pixels INTO the art, so
   * `margin >= tolerance` is the setting that survives the coverage check.
   */
  margin?: number;
  /** Refuse rather than emit more outline vertices than this. Default 64. */
  maxVertices?: number;
  /** Alpha at or above which a pixel counts as art, 1..255. Default 1. */
  alpha?: number;
  /** A depth map for this part — see `RigDepthMap`. */
  depth?: RigDepthMap;
  /** A soft region carried by its own bone — see `RigSoftRegion`. */
  soft?: RigSoftRegion;
}

/**
 * A lattice over the part window — the topology `docs/FACE.md` §4 turns a
 * plate into so a turn has columns to move.
 *
 * ⭐ It takes no `size`: like a `contour`, the window is the attachment's
 * own `image`, so there is no number here that can disagree with the
 * pixels. Every vertex is pinned to the slot bone at weight 1, which
 * makes the lattice geometry to DEFORM rather than an authority split —
 * reach for `ring` when bones have to move it.
 */
export interface RigGridGenerator {
  kind: 'grid';
  /**
   * Column positions across the window, 0..1, ascending. At least 2.
   *
   * ⚠️ Positions, not a count, and that is deliberate: FACE §4.1 places
   * columns where the drawing needs them, and the worked example's are
   * dense at the silhouette and sparse across the middle. They need not
   * reach the window edge — that example's run 0.0235 to 0.9765.
   */
  us?: number[];
  /** Row positions down the window, 0..1, ascending. At least 2. */
  vs?: number[];
  /**
   * Even division instead: `cols` columns and `rows` rows spanning the
   * whole window. A convenience for a plate with no shape to follow, and
   * refused beside `us`/`vs`, which say the same thing more precisely.
   */
  cols?: number;
  rows?: number;
  /** A depth map for this part — see `RigDepthMap`. */
  depth?: RigDepthMap;
  /** A soft region carried by its own bone — see `RigSoftRegion`. */
  soft?: RigSoftRegion;
}

/**
 * One segment stated outright, for a pull that no bone's own span describes.
 *
 * `from` and `to` are in the part's own pixels, y down — the frame every other
 * point a generator takes is in (`ring.center`, `ring.hull`). The bone is
 * resolved by name like everything else; the two points belong to this mesh
 * alone, which is the case a bone's `length` cannot cover: two meshes over one
 * bone that each want it to pull along a different line.
 */
export interface RigSegmentSpan {
  bone: string;
  from: [number, number];
  to: [number, number];
}

/**
 * How distance to a segment becomes a weight: `w = 1 / (d + radius)^power`
 * per candidate bone, the strongest `maxBones` kept and normalised, any share
 * under `minWeight` dropped, the rest normalised again.
 */
export interface RigSegmentsFalloff {
  /** The exponent. Default 2. */
  power?: number;
  /**
   * **Required.** Added to every distance, in the part's pixels, so a vertex
   * ON a segment has a finite weight and the blend between two segments is as
   * wide as this says. No default: it is a length on this part's art.
   */
  radius: number;
  /** At most this many bones pull one vertex. Default 4. */
  maxBones?: number;
  /** A normalised share under this is dropped. Default 0.03. */
  minWeight?: number;
}

/** The two curves an `influence` pull falls to zero along — see `RigSegmentsInfluence.shape`. */
export const RIG_INFLUENCE_SHAPES = ['linear', 'smooth'] as const;

/**
 * A falloff that **reaches zero** at a stated distance, so a vertex follows
 * every chain link near it and no link far from it (issue #1415) — the model a
 * cloth surface needs, where a vertex between two chains blends the springs of
 * both and the surface bends as one sheet rather than as strips.
 *
 * Per vertex: `d` is the distance to each link's **segment** (its nearest
 * point, the same distance `falloff` measures), read at the setup pose. A link
 * with `d < radius` pulls `shape(d / radius)` — one whose pull is not above 0
 * in doubles, a hair inside the reach, pulls nothing; the strongest `max` pulls are
 * kept — equal pulls in the order `bones` first names their bones — and
 * normalised; a share the 6-decimal grid would write as 0 is dropped and the
 * rest normalised again. Each vertex lists its bones in the order `bones`
 * names them, so the attachment has one bone order by construction (A52).
 *
 * ⭐ Every number is a field and none has a default: the reach and the cap are
 * judgements about this cloth, and the shape is the one thing that decides
 * how a link enters a vertex's blend.
 */
export interface RigSegmentsInfluence {
  /**
   * **Required.** How far a link reaches, in the part's pixels (the skeleton's
   * units on this generator's route): a link whose segment is `radius` or
   * farther from a vertex never pulls it. Positive.
   */
  radius: number;
  /**
   * **Required.** `true`: every link of every `bones` entry within `radius`
   * pulls. `false`: only the links of ONE entry — the entry holding the link
   * nearest the vertex, the earlier entry on a tie — so a chain moves its own
   * strip and nothing across.
   */
  across: boolean;
  /** **Required.** At most this many links pull one vertex — the strongest. A whole number of at least 1. */
  max: number;
  /**
   * **Required.** How a pull falls from 1 at `d = 0` to 0 at `d = radius`, with
   * `x = d / radius`: `"linear"` is `1 - x`; `"smooth"` is `1 - x²(3 - 2x)`,
   * which also arrives at both ends with zero slope, so a link enters and leaves
   * a vertex's blend without a crease.
   */
  shape: (typeof RIG_INFLUENCE_SHAPES)[number];
}

/**
 * A lattice over the part's alpha, weighted by distance to named bone segments
 * (`buildSegmentsLattice` and `segmentWeights` in [`mesh.ts`](../mesh.ts)).
 *
 * ⭐ The one authoring decision is `bones` — which segments may pull this part.
 * The geometry comes off the attachment's own `image`, the segments off the
 * skeleton's setup pose, and the weights off the distance between the two, so
 * nothing else here is a judgement about the art.
 */
export interface RigSegmentsGenerator {
  kind: 'segments';
  /** **Required.** The lattice's cell, in the part's pixels, a whole number of at least 1. */
  cell: number;
  /**
   * **Required, at least one entry.** Each is a bone name (origin to its
   * `length` tip), a chain — a list of bone names, root first, each link
   * running from its origin to the next link's (the last to its `length` tip) —
   * or a `RigSegmentSpan` stated outright.
   */
  bones: Array<string | string[] | RigSegmentSpan>;
  /**
   * The falloff — see `RigSegmentsFalloff`. Exactly one of `falloff` and
   * `influence` is stated: both turn a distance into a share, in two models,
   * and a mesh weighted by both would be weighted by neither.
   */
  falloff?: RigSegmentsFalloff;
  /** A falloff that reaches zero at a stated distance — see `RigSegmentsInfluence`. */
  influence?: RigSegmentsInfluence;
  /** Alpha at or above which a pixel counts as art, 1..255. Default 1 — `contour`'s own. */
  alpha?: number;
  /**
   * Where the slot bone sits in the part's pixels, y down. Default the window's
   * centre — the placement every generator on this route uses.
   */
  anchor?: [number, number];
}

/**
 * Which builder in `src/mesh.ts` makes this mesh's geometry, and its parameters.
 *
 * The builders stay **code** and are invoked by **data**: they encode a
 * deformation model (what is pinned, what may move, how authority falls off),
 * and a model is not a table of numbers.
 *
 * ⚠️ A cut with a manifest does not use this. There the generator is invoked
 * through the manifest's `mesh` block, because everything a generator needs —
 * the mask contour, the aperture centre, the part window — is *measured art*,
 * and measured art lives in the manifest. `generator` is for a skeleton with no
 * manifest behind it.
 */
export type RigMeshGenerator =
  | RigRingGenerator
  | RigRibbonGenerator
  | RigContourGenerator
  | RigGridGenerator
  | RigSegmentsGenerator;
