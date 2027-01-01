import type { RigSkinConstraintKey } from './constraint-types.ts';
import type { RigDepthMap, RigMeshGenerator } from './mesh-generator-types.ts';

/**
 * The attachment's own NAME, as distinct from the placeholder key it is filed
 * under — one field, the same on every attachment type (issue #796).
 *
 * `readAttachment` reads `name = getValue(map, "name", placeholder)`
 * (`SkeletonJson.js:526`) for every type, so this is the runtime's
 * `Attachment.name` — what a consumer reads off `slot.attachment.name` — and,
 * on the three types that draw, the default of `path` (`:529`, `:560`). Absent,
 * the runtime names the attachment by its placeholder.
 *
 * 🔑 Nothing in the format resolves BY it. A skin's table, a slot's setup
 * `attachment`, an attachment or deform timeline and a linked mesh's `source`
 * are all keyed by the placeholder (`:415-418`, `:433`, `:1140`) — measured: a
 * link whose `source` spells its source's name rather than its key throws
 * `Source mesh not found`. So two skins may give one placeholder two
 * attachments of one name, and the runtime keeps both.
 *
 * ⭐ rigc writes this field exactly when the spec states it and never derives
 * one. Until #796 it composed `<skin>/<placeholder>` for a placeholder several
 * skins fill, and a transcribed name had no field to live in — so a rebuild of
 * an editor export answered to other names than its source did, which a
 * consumer reading `attachment.name` can see and no gate could.
 */
export type RigAttachmentName = string;

/** `SkeletonJson.ts:540-559`. `type` defaults to `region` (`:539`). */
export interface RigRegionAttachment {
  type?: 'region';
  /** The runtime's attachment name — see `RigAttachmentName`. Absent, it is the placeholder. */
  name?: RigAttachmentName;
  /** The atlas region to resolve. Defaults to the attachment's own name. */
  path?: string;
  /**
   * rigc extension: a PNG, relative to the rig's `images` directory.
   *
   * ⭐ Naming a file instead of a size is the point. `width`/`height` have **no
   * parser default** — an omission loads as `NaN` and every UV collapses with no
   * error — so a spec that restates them by hand carries a number that can
   * disagree with the pixels. Give an `image` and rigc reads the PNG header and
   * fills both in; the atlas page it emits is that same file, so the size in the
   * skeleton and the size in the atlas cannot drift apart.
   */
  image?: string;
  x?: number;
  y?: number;
  /** Degrees. Cancels a rotated bone for a plate authored in screen space. */
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  /** Required by the format; may be omitted here when `image` is given. */
  width?: number;
  height?: number;
  /** `rrggbbaa`. */
  color?: string;
  /** A numbered image series in place of one region — see `RigSequence`. */
  sequence?: RigSequence;
}

/**
 * A numbered image series drawn by ONE attachment — `readSequence`
 * (`SkeletonJson.js:641-649`), on a region, a mesh or a linked mesh.
 *
 * The attachment's `path` (or, with none, its placeholder) is the series'
 * **stem**, and frame `i` is the atlas region `stem + (start + i)` left-padded
 * with zeros to `digits` — `Sequence.getPath` (`Sequence.js:124-132`), which
 * `AtlasAttachmentLoader.findRegions` walks for every `i` below `count`. A
 * `sequence` timeline (the motion spec's `sequence` family) chooses which frame
 * shows; without one, the frame is `setup`.
 *
 * ⭐ **The frames resolve by name and a missing one is refused by name.** On the
 * loose route frame `i` is the PNG `<images>/<region>.png`; under `--atlas-in`
 * it is the pack's region of that name. The compiler looks each one up and names
 * the frame number and the region it looked for when one is absent — it never
 * stands one frame in for another, and the loader's own miss
 * (`Region not found in atlas`) names neither the frame nor the series.
 *
 * ⚠️ An attachment carrying a sequence states no `image`: an image names one
 * region and a sequence names `count` of them, so the pair would be two claims
 * about what the attachment draws. And no `generator`: a generator traces one
 * plate, and which frame it should trace is not something the spec says.
 */
export interface RigSequence {
  /**
   * How many frames. **Required** — the parser's default is 0
   * (`new Sequence(getValue(map, "count", 0), true)`), which loads an attachment
   * holding no region at all and draws nothing, with no error.
   */
  count: number;
  /** The number the first frame's name carries. Parser default 1. */
  start?: number;
  /** Zero-pad the frame number to at least this many digits. Parser default 0 (no padding). */
  digits?: number;
  /**
   * The frame the setup pose shows, 0-based. Parser default 0. Spelled as the
   * FILE spells it (`getValue(map, "setup", 0)`); `setupIndex` is the runtime's
   * field name and is not a key the format has.
   */
  setup?: number;
}

/**
 * `SkeletonJson.ts:568-605`. Either authored geometry or a `generator`, never
 * both.
 *
 * ⚠️ `vertices` has no encoding flag anywhere in the format. If its length
 * equals `uvs.length` the parser reads unweighted x/y pairs; otherwise it reads
 * the weighted run `boneCount, (boneIndex, bindX, bindY, weight) × n, …`. A
 * coincidental length match reads weight data as coordinates, silently — which
 * is `A04_MESH_TRIANGLES_AND_ENCODING`.
 */
/**
 * One bone's pull on one vertex of an authored mesh, **named**.
 *
 * `x`/`y` are the vertex's position in that bone's own setup space — the same
 * pair Spine's weighted run carries after the bone index. `weight` is its share;
 * a vertex's weights sum to 1.
 */
export interface RigMeshBinding {
  /** Resolved against the rig's bone list at emit. An unknown name is refused. */
  bone: string;
  x: number;
  y: number;
  weight: number;
}

export interface RigMeshAttachment {
  type: 'mesh';
  /** The runtime's attachment name — see `RigAttachmentName`. Absent, it is the placeholder. */
  name?: RigAttachmentName;
  path?: string;
  image?: string;
  /** Its length defines `worldVerticesLength`; required with authored geometry. */
  uvs?: number[];
  triangles?: number[];
  /**
   * Geometry, in one of two forms.
   *
   * **Unweighted** — one `x, y` pair per uv pair, and `vertices.length` equals
   * `uvs.length`. Nothing here names a bone, so nothing here can be rebound.
   *
   * **Weighted, raw** — Spine's own encoding,
   * `boneCount, (boneIndex, bindX, bindY, weight) x n` per vertex, where
   * `boneIndex` is a position in the EMITTED bone array. 🚨 That array is not
   * something a rig spec writes or can see, so those indices shift under any
   * edit to the bone list and every vertex silently rebinds — the mesh still
   * loads, every weight still sums to 1, and nothing in the file objects. rigc
   * therefore refuses this form unless the attachment says `boneIndexing: "raw"`
   * out loud. Use `weights` instead.
   */
  vertices?: number[];
  /**
   * Weighted geometry that binds **by name**: one entry per vertex, each a list
   * of `{ bone, x, y, weight }`. This is the default form and the one everything
   * else in a rig spec already uses — a bone's `parent`, a slot's `bone`, a
   * constraint's `bones` and `target` all resolve by name and refuse a miss by
   * name. The compiler resolves these to indices on emit, so inserting a bone
   * moves the indices and changes nothing about what the mesh is bound to.
   *
   * Mutually exclusive with `vertices`.
   */
  weights?: RigMeshBinding[][];
  /**
   * How a weighted `vertices` run names its bones. Default `"name"`, which means
   * "there is no weighted run here — use `weights`". `"raw"` opts into the index
   * encoding above, for a spec transcribed from an export that has not been
   * migrated yet. It is an opt-in because the cost of it is silence.
   */
  boneIndexing?: 'name' | 'raw';
  /** Hull vertex count. The loader stores it doubled. */
  hull?: number;
  /** Edge index pairs; nonessential, editor-drawn. */
  edges?: number[];
  width?: number;
  height?: number;
  color?: string;
  /** Build the geometry instead of authoring it — see `RigMeshGenerator`. */
  generator?: RigMeshGenerator;
  /** A setup-world depth turn over authored geometry; sampled in the part's pixel grid. */
  depth?: RigDepthMap;
  /** A numbered image series over this one triangulation — see `RigSequence`. */
  sequence?: RigSequence;
}

/**
 * A mesh that borrows another mesh's geometry — Spine's `linkedmesh`, the type
 * a skin variant uses to draw its own art over one triangulation.
 *
 * 🔑 **`source` is the source attachment's PLACEHOLDER — the key it is filed
 * under in its skin — and not its `name`.** The resolution is
 * `skin.getAttachment(sourceSlotIndex, source)` (`SkeletonJson.js:433`), and a
 * skin's table is keyed by the JSON key `readSkin` iterated (`:415-418`), so a
 * source that states a `name` of its own is still found under its placeholder
 * alone — and a `source` spelling that name throws `Source mesh not found`.
 * Two skins each filling the source's placeholder are told apart by `skin`,
 * never by a name (issue #796, which retired #541's reading that a link
 * resolves its source by name).
 *
 * 🚨 **A linked mesh states no geometry of its own, and the parser is silent
 * about one that does.** The `source` branch returns before `readVertices`
 * (`:582-586`), so `uvs`, `triangles`, `vertices`, `weights`, `hull` and `edges`
 * on a link are read by nothing at all. Measured on a forged skeleton: a link
 * declaring 5 uvs, 3 triangles, `hull: 5` and `edges: [0, 2]` beside a 4-vertex
 * source loaded with the SOURCE's 8-long `worldVerticesLength`, 6 triangles,
 * `hullLength` 8 and 10 edges — the numbers the author wrote reached nothing and
 * nothing said so. rigc refuses them by name.
 *
 * ⚠️ `width`/`height` are the link's own art, and the RUNTIME overwrites both
 * with the source's at resolution time (`MeshAttachment.setSourceMesh`,
 * `:102-103`; measured: a link stating 99x77 beside a 32x32 source loads as
 * 32x32). They are emitted because the editor reads them off the file and
 * because the spec stated them, and the gate cannot see them — which is the
 * reason this note exists rather than an assertion.
 */
export interface RigLinkedMeshAttachment {
  type: 'linkedmesh';
  /** The runtime's attachment name — see `RigAttachmentName`. Absent, it is the placeholder. */
  name?: RigAttachmentName;
  /** The art this link draws, exactly as a mesh's: its own region. */
  path?: string;
  image?: string;
  /**
   * The placeholder of the mesh whose geometry this one borrows. Required — and
   * required in the strong sense: `getValue(map, "source", null)` is FALSY-tested
   * (`:582`), so an absent or empty `source` is not a link at all and the parser
   * falls through to `map.uvs`, which a link does not have, and throws.
   */
  source: string;
  /**
   * The slot the source lives in. Default: **the link's own slot**
   * (`sourceIndex = slotIndex`, `:571-580`). Resolved by name; a slot the rig
   * does not declare is refused.
   */
  slot?: string;
  /**
   * The skin the source lives in. Default: **the default skin**
   * (`!linkedMesh.skin ? skeletonData.defaultSkin : findSkin(...)`, `:429`).
   * Resolved by name; a skin the rig does not declare is refused.
   */
  skin?: string;
  /**
   * Whether the link plays the source's deform keys. Default **true**, which
   * also sets `timelineAttachment` to the source and adds this link's slot to
   * the source's `timelineSlots` when the two differ (`:437-448`). `false` makes
   * the link its own `timelineAttachment`, so only keys written against the link
   * itself move it.
   */
  timelines?: boolean;
  width?: number;
  height?: number;
  color?: string;
  /** The link's OWN numbered series — see `RigSequence`. */
  sequence?: RigSequence;
  /**
   * 🚫 Every geometry field a mesh may state, refused by name on a link. They
   * are declared so the refusal can name them: a key the shape
   * does not hold at all comes back as *keys this compiler does not read … fix
   * the spelling or remove it*, and the remedy sentence is wrong here — the
   * fault is not a typo, it is that the parser reads none of them on a link.
   */
  uvs?: number[];
  triangles?: number[];
  vertices?: number[];
  weights?: RigMeshBinding[][];
  boneIndexing?: 'name' | 'raw';
  hull?: number;
  edges?: number[];
  generator?: RigMeshGenerator;
}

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
 * [`types.ts`](../types.ts) and it is not the arc: it is `PathConstraint`'s own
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

/**
 * The two types the format holds and rigc's emitter does not cover. They are
 * in the type so a spec can *say* them and get a named `NotImplementedError`;
 * the alternative is the parser's own behaviour, which is to return `null` for
 * an unknown `type` and drop the attachment without a word
 * (`SkeletonJson.ts:653`).
 *
 * 🚧 It appears nowhere in the benchmark corpus, so it is not on the ladder's
 * critical path — which is the reason it is deferred rather than an oversight.
 * `linkedmesh` stood here beside it until issue #691; `RigLinkedMeshAttachment`
 * is the shape that replaced it.
 */
export interface RigUnimplementedAttachment {
  type: 'point';
  [field: string]: unknown;
}

export type RigAttachment =
  | RigRegionAttachment
  | RigLinkedMeshAttachment
  | RigMeshAttachment
  | RigBoundingBoxAttachment
  | RigClippingAttachment
  | RigPathAttachment
  | RigUnimplementedAttachment;

/** `slotName -> placeholderName -> attachment` (`SkeletonJson.ts:431-439`). */
export type RigSkinAttachments = Record<string, Record<string, RigAttachment>>;

/**
 * A skin's full 4.3 shape: attachments, plus the bones and constraints this skin
 * **activates** (`SkeletonJson.ts:377-429`).
 *
 * ⭐ The lists are not a second way to declare a bone or a constraint. They are
 * the other half of a switch whose first half already existed: a bone's
 * `skin: true` and a constraint's `skin: true` set `skinRequired`, and
 * `Skeleton.updateCache` starts every `skinRequired` object **inactive**, turning
 * it on only for the skin that names it here (`Skeleton.ts:191-217`; a listed
 * bone activates its whole ancestor chain). So either half alone is dead data,
 * in opposite directions and both in silence — `skin: true` with no list is a
 * bone that never poses, a list without `skin: true` is a list that changes
 * nothing — which is why rigc refuses both halves by name and
 * `A38_SKIN_MEMBERS_ARE_SKIN_REQUIRED` checks the artifact for them.
 */
export interface RigSkinEntry {
  /** `slotName -> placeholderName -> attachment`. */
  attachments?: RigSkinAttachments;
  /** Bone names this skin activates. Each one must declare `skin: true`. */
  bones?: string[];
  /** `ik` constraint names this skin activates. Each must declare `skin: true`. */
  ik?: string[];
  transform?: string[];
  path?: string[];
  physics?: string[];
  slider?: string[];
}

/**
 * One skin, in either of two spellings.
 *
 * The short one — `slotName -> placeholderName -> attachment` — is the shape
 * every rig spec in this repository already uses and it stays exactly that. The
 * long one carries the 4.3 lists beside the attachments and is recognised by its
 * own keys (`RIG_SKIN_KEYS`); see `splitRigSkin` for the one ambiguity that
 * creates and how it is refused rather than guessed.
 */
export type RigSkin = RigSkinAttachments | RigSkinEntry;

/** The two halves of a skin entry, whichever spelling the spec used. */
export interface RigSkinParts {
  attachments: RigSkinAttachments;
  bones: string[];
  constraints: Record<RigSkinConstraintKey, string[]>;
  /** True when the spec used the long form. Only the messages care. */
  explicit: boolean;
}
