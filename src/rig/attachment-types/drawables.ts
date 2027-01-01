import type { RigDepthMap, RigMeshGenerator } from '../mesh-generator-types.ts';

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
