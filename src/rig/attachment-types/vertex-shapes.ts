import type { RigAttachmentName, RigMeshBinding } from './drawables.ts';

/**
 * The geometry every non-region attachment shares: a polygon, either pinned to
 * one bone or weighted across several.
 *
 * ⭐ `vertexCount` is REQUIRED and cross-checked, and that is the whole design of
 * these two types. A mesh gets its vertex count from `uvs.length`, so there is
 * nothing to state; a bounding box and a clipping polygon have no uvs, and the
 * parser reads `map.vertexCount << 1` — with the field absent that is
 * `undefined << 1` = **0**, so `readVertices` takes the weighted branch,
 * decodes coordinates as a weight run, and hands back an attachment with no
 * vertices at all. Nothing throws. So the count is declared here and checked
 * against whichever encoding the spec used.
 *
 * The two encodings are the mesh's, unchanged, and for the same reason:
 * `weights` binds by NAME and is the default; `vertices` is either an unweighted
 * `x, y` run (one pair per vertex) or Spine's index-encoded weighted run, and
 * the second of those needs `boneIndexing: "raw"` said out loud because a bone
 * inserted anywhere above shifts every index in silence (issue #45).
 */
export interface RigVertexGeometry {
  /** Required. No parser default: absent reads as 0 and the polygon vanishes. */
  vertexCount: number;
  /**
   * Unweighted `x, y` pairs (`vertices.length === vertexCount * 2`), or Spine's
   * weighted run behind `boneIndexing: "raw"`. Mutually exclusive with `weights`.
   */
  vertices?: number[];
  /** Weighted geometry bound by name — one entry per vertex. The default form. */
  weights?: RigMeshBinding[][];
  /** `"raw"` opts a `vertices` weighted run into the index encoding. */
  boneIndexing?: 'name' | 'raw';
  /** `rrggbbaa`. Editor affordance: the colour the box is drawn in. */
  color?: string;
}

/**
 * `type: "boundingbox"` (`SkeletonJson.ts:560-567`).
 *
 * **When you need one:** a polygon the game can hit-test against — a hurt box, a
 * pick region, a trigger volume — that moves with the skeleton and draws
 * nothing. It is the only attachment type whose entire purpose is outside the
 * renderer, which is why it has no `path`, no size and no uvs.
 */
export interface RigBoundingBoxAttachment extends RigVertexGeometry {
  type: 'boundingbox';
  /** The runtime's attachment name — see `RigAttachmentName`. Absent, it is the placeholder. */
  name?: RigAttachmentName;
}

/**
 * `type: "clipping"` (`SkeletonJson.ts:635-651`).
 *
 * **When you need one:** a mask. The polygon clips every slot drawn from the one
 * carrying it up to and including `end`, so a window, a portal or a wipe is one
 * attachment rather than a second set of art.
 *
 * ⚠️ `end` is resolved with `skeletonData.findSlot(end)`, which returns **null**
 * on a miss and assigns that null without complaint (`:626-627`). The clip then
 * never ends — it runs to the bottom of the draw order and takes every slot
 * below it with it. rigc refuses a name the rig does not declare.
 */
/** A clipping outline measured from one named attachment's plate. No inferred parameters. */
export interface RigAlphaClip {
  slot: string;
  skin: string;
  attachment: string;
  alpha: number;
  tolerance: number;
  maxVertices: number;
}

export interface RigClippingAttachment {
  /** Authored geometry uses the same named/raw contract as RigVertexGeometry. */
  vertices?: number[];
  weights?: RigMeshBinding[][];
  boneIndexing?: 'name' | 'raw';
  color?: string;
  /** Required for authored geometry; derived for alphaClip. */
  vertexCount?: number;
  /** Exclusive with authored vertexCount/vertices/weights/boneIndexing. */
  alphaClip?: RigAlphaClip;
  type: 'clipping';
  /** The runtime's attachment name — see `RigAttachmentName`. Absent, it is the placeholder. */
  name?: RigAttachmentName;
  /**
   * The last slot this clip applies to, by name. Absent leaves `endSlot` null,
   * which is the parser's own encoding for "clip everything after this one".
   */
  end?: string;
  /** 4.3. Default false. */
  convex?: boolean;
  /** 4.3. Default false. */
  inverse?: boolean;
}

/**
 * `type: "path"` (`SkeletonJson.ts:606-623`) — a composite cubic Bezier the
 * skeleton carries as an attachment.
 *
 * **When you need one:** a path constraint has nowhere to aim without it. The
 * polygon here is not drawn (no runtime renders a path); it is the curve
 * `RigPathConstraint` slides bones along, and it deforms with the slot's bone
 * like any other vertex attachment.
 *
 * 🚨 **`vertexCount` is knots AND handles, and it must be a multiple of 3.**
 * The parser hands `vertexCount << 1` to `readVertices` and then walks the
 * result in groups of six (`PathConstraint.computeWorldPositions`): the first
 * and last points are the outer control handles of the end knots and are
 * dropped, leaving a `3K + 1` chain — so an OPEN path of K curves has
 * `vertexCount = 3(K + 1)` (minimum 6) and a CLOSED one has `3K` (minimum 3,
 * because the chain wraps). A count that is not a multiple of 3 does not throw:
 * `Utils.newArray(vertexCount / 3, 0)` accepts a fractional size, the groups of
 * six then straddle the knots, and the constraint slides bones along a curve
 * nobody drew.
 *
 * ⭐ `lengths` is **stated or measured** (issue #804). It is the cumulative
 * length at the end of each curve, in world units, and `vertexCount / 3` entries
 * on an open path and a closed one alike — the parser's allocation, one more
 * than an open path's curves, the last being the wrap-around curve's cumulative,
 * which nothing reads. Stated, it is emitted as stated: that is what `ingest`
 * writes from an export, because the editor measured it on a pose rigc does not
 * reproduce (below). Left out, rigc measures it off the geometry on the
 * unconstrained setup pose. Only `constantSpeed: false` reads it.
 *
 * ⚠️ Why a stated one is not re-measured: the editor's numbers are
 * `PathConstraint`'s own measurement of the pose the first update gives it —
 * with every constraint ordered before the path constraint applied. rigc does
 * not pose, so an authored path whose bones a constraint moves at rest gets the
 * unconstrained figure, and an export's own array is the only way to carry the
 * constrained one. Re-deriving it moved 232 of a production rig's 259 bones in
 * issue #804's pose comparison.
 *
 * 🔸 *Which* length, exactly, is `SpinePathAttachment`'s subject in
 * [`types.ts`](../../types.ts) and it is not the arc: it is `PathConstraint`'s own
 * four-sample forward difference, about 0.5 % below the arc, which is what the
 * Spine editor writes back too (issue #560). This comment said "arc length"
 * until then.
 */
export interface RigPathAttachment extends RigVertexGeometry {
  type: 'path';
  /** The runtime's attachment name — see `RigAttachmentName`. Absent, it is the placeholder. */
  name?: RigAttachmentName;
  /** Default false. When true the last knot joins the first. */
  closed?: boolean;
  /**
   * Default **true** (`:610`) — note the direction: leaving it out asks for the
   * expensive-and-correct traversal, in which the runtime re-measures the path
   * every frame and `lengths` is never read. `false` makes the runtime trust the
   * emitted `lengths` instead: cheaper, exact only while the path holds its setup
   * shape, and the reason a deformed path wants the default.
   */
  constantSpeed?: boolean;
  /**
   * Stated: exactly `vertexCount / 3` finite entries, none below the one before
   * it, emitted as stated. Absent: measured — see the note above.
   */
  lengths?: number[];
}
