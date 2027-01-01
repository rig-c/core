/**
 * One influence of a weighted vertex: the bone by NAME, the vertex in that bone's
 * local setup space, and the share it carries. Every number is exactly what the
 * emitted run holds — `f32` (and, for a generated mesh, the generator's `r6` on
 * the weight) already applied where the builder applies it.
 */
export interface ModelBinding {
  bone: string;
  x: number;
  y: number;
  weight: number;
}

/**
 * A vertex attachment's geometry, in one of the format's two encodings.
 *
 * `weighted` is said outright. Spine's reader chooses the encoding by comparing
 * the run's length with the vertex count and nothing else, so a run of the
 * wrong length is read as the other encoding without a word; the model does not
 * inherit that, and the Spine emitter is the one place the choice becomes a
 * length again.
 *
 *   - unweighted: `xy`, one `x, y` per vertex in the attachment's own space (the
 *     slot bone's), the numbers exactly as the emitted array carries them;
 *   - weighted: `bindings`, per vertex its influences in order, each naming its bone.
 */
export type ModelVertices = { weighted: false; xy: number[] } | { weighted: true; bindings: ModelBinding[][] };

/**
 * A numbered series of atlas regions an attachment draws in turn: the four
 * fields exactly as the spec stated them, each optional one only when stated.
 * Which of them Spine leaves out at the parser's default is the emitter's
 * (`emitSequenceBlock`).
 */
export interface ModelSequence {
  count: number;
  start?: number;
  digits?: number;
  setup?: number;
}

/**
 * The rectangle a region draws through, in the atlas's own numbers and under
 * the names the atlas's `bounds:` and `offsets:` lines carry (issue #935): the
 * kept rectangle's `width` and `height`, in the drawing's orientation; the
 * trim's `offsetX` (from the drawing's left) and `offsetY` (from its bottom);
 * and the untrimmed drawing's `originalWidth` and `originalHeight`. All six are
 * in the page's texels, exactly as the atlas states them (`AtlasRegion` in
 * `src/atlas.ts`) — NOT divided by a page's `scale:`, because the pose reads
 * only their ratios to the record's `width` and `height`.
 *
 * ⭐ **Why the model holds it.** A region's four corners are
 * `x1 = -W/2·sx + offsetX·W/originalWidth·sx`, `x2 = x1 + width·W/originalWidth·sx`
 * (and the same in y) before the record's placement and the bone — measured
 * exact on 3000 of 3000 probes against spine-core 4.3.13, and 976 of 3000 with
 * the trim ignored (issue #931). The trim and the original size live only in
 * the atlas, so until this record held them one model document posed two ways:
 * `examples/3-timing-and-spacing` built against two atlases differing only in
 * `square`'s trim wrote byte-identical `skeleton.model.json` and
 * `skeleton.json`, and spine-core moved that region's corners by 11.925 world
 * units. A value any backend posing the rig needs belongs in the model.
 *
 * 🔸 **What it leaves out, and why.** The page, the rectangle's `x`/`y` on it
 * and its `rotate` are WHERE the drawing sits in one arrangement of the pixels,
 * not what the drawing is: `build --pack` repacks every part onto shared pages
 * after this document is spelled, and `--copy-images` renames every page, so
 * those four would state a place the written atlas does not have on two of
 * the three routes that write one. None of them enters a region's corners
 * (#931: the atlas's `rotate` transposed into the corners was exact on 2018 of
 * 3000 probes, ignored on 3000 of 3000). The trim and the original size do not
 * move under either: rigc's packer never trims or rotates (`src/atlas.ts`).
 * The draw, which does need the four — a region's page and page UVs — read
 * them off the atlas written beside this document, as a second input
 * (`src/core/uvs.ts`, issue #967), until issue #1016 gave the document a
 * `pages` section spelled from the atlas text `build` writes (`pagesOfAtlas`
 * below): the four are still not this record's, because they are the written
 * arrangement's, and the section moves with it.
 */
export interface ModelAtlasRect {
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  originalWidth: number;
  originalHeight: number;
}

/**
 * A region's sequence: the four stated fields, and `atlas`, one rectangle per
 * frame in frame order — frame `i` is the region `<path><start + i>`, padded
 * to `digits`, and the runtime draws each frame through its own rectangle
 * (`Sequence.apply` sets the region the corners are computed from).
 *
 * A parallel array rather than a `frames` list of objects: a frame's region
 * NAME is derived from the four fields, so the rectangle is the one thing per
 * frame the record does not already state. Never `null`: the gather pass
 * atlases every frame of every sequence or refuses the missing one by name
 * before any attachment is built. A mesh's or a linked mesh's sequence does not
 * carry it — a mesh's vertices read no atlas (#931, 400 of 400 meshes exact
 * with none), and neither kind's record carries a rectangle.
 */
export interface ModelRegionSequence extends ModelSequence {
  atlas: ModelAtlasRect[];
}

/**
 * A mesh: `buildRigMesh`'s authored geometry, the five generators' output, and a
 * manifest part's ring or ribbon. Fields as the builders compute them today.
 */
export interface ModelMeshAttachment {
  kind: 'mesh';
  /** The spec's own `name`, present exactly when stated (issue #796). */
  name?: string;
  /**
   * The atlas region, present exactly when `attachmentPath` in `compile.ts`
   * returns one: stated, or derived from `image` where the basename differs from
   * the name the attachment carries. See the header's ⚠️ — resolving it to the
   * region always is a later decision, and so is moving that omission here.
   */
  path?: string;
  color?: string;
  uvs: number[];
  triangles: number[];
  vertices: ModelVertices;
  hull: number;
  edges: number[];
  width: number;
  height: number;
  sequence?: ModelSequence;
}

/** A bounding box: a polygon and nothing else. */
export interface ModelBoundingBoxAttachment {
  kind: 'boundingbox';
  name?: string;
  vertexCount: number;
  vertices: ModelVertices;
  /** The editor's display colour; no pose reads it. Spine writes it as `color`. */
  editorColor?: string;
}

/** A clipping polygon, and the slot its clip ends at. */
export interface ModelClippingAttachment {
  kind: 'clipping';
  name?: string;
  end?: string;
  convex?: boolean;
  inverse?: boolean;
  vertexCount: number;
  vertices: ModelVertices;
  editorColor?: string;
}

/** A path: knots and their handles, and the cumulative curve lengths stated or measured on the setup pose. */
export interface ModelPathAttachment {
  kind: 'path';
  name?: string;
  closed?: boolean;
  constantSpeed?: boolean;
  vertexCount: number;
  vertices: ModelVertices;
  lengths: number[];
  editorColor?: string;
}

/** The four attachment kinds that carry a vertex array — the ones a deform timeline can key. */
export type ModelVertexAttachment =
  | ModelMeshAttachment
  | ModelBoundingBoxAttachment
  | ModelClippingAttachment
  | ModelPathAttachment;

/**
 * A region: one quad of one atlas region (or of a numbered series), placed on
 * the slot's bone. `buildRigRegion` for a rig spec's, `placeRegion` for a
 * manifest part's.
 *
 * `x`, `y`, `rotation`, `scaleX`, `scaleY` are present exactly when the spec
 * stated them — and, for a manifest part, `x`, `y` and `rotation` ALWAYS, since
 * `placeRegion` computes all three and 0 is a placement like any other. The
 * Spine emitter leaves a 0 out (`emitRegion`).
 */
export interface ModelRegionAttachment {
  kind: 'region';
  name?: string;
  /** As on a mesh: present exactly when `attachmentPath` returns one (see the header's ⚠️). */
  path?: string;
  x?: number;
  y?: number;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  width: number;
  height: number;
  color?: string;
  sequence?: ModelRegionSequence;
  /**
   * The rectangle this region draws through (`ModelAtlasRect`), present exactly
   * when the record has no `sequence` — a sequence's frames carry theirs. It is
   * looked up under the region NAME the runtime asks for — `path`, else the
   * stated `name`, else the placeholder — in the build's one atlas source:
   *
   *   - `--atlas-in`: the pack's region of that name, first match (as
   *     `TextureAtlas.findRegion` resolves it), its numbers as the pack states
   *     them;
   *   - otherwise: the part PNG atlased under that name, which is its own page —
   *     `width`/`height` and `originalWidth`/`originalHeight` the PNG's size,
   *     offsets 0. `build --pack` keeps all six (it never trims);
   *   - `null` when the source has no region of that name — an ingested region
   *     built without `--atlas-in`, or one naming a region the pack lacks. That
   *     is a statement that the build has no source, never a trim of 0, and a
   *     green build never carries one: the emitted atlas has no such region
   *     either, and `A08_REGION_NAMES_MATCH_ATTACHMENTS` refuses the build.
   */
  atlas?: ModelAtlasRect | null;
}

/**
 * A linked mesh: another mesh's geometry under a region of its own.
 *
 * The link is held IN FULL — `skin`, `slot` and `timelines` as the parser
 * resolves them, the defaults applied: `skin` "default" where none was stated,
 * `slot` the attachment's own slot, `timelines` true unless stated false. The
 * Spine emitter leaves out each one that equals the parser's fallback
 * (`emitLinkedMesh`). Whether the author wrote a key or took its default is a
 * fact only the refusals need, and it stays on `compile.ts`'s `PendingLink`.
 */
export interface ModelLinkedMeshAttachment {
  kind: 'linkedmesh';
  name?: string;
  /** As on a mesh: present exactly when `attachmentPath` returns one (see the header's ⚠️). */
  path?: string;
  /** The PLACEHOLDER of the source mesh in `skin`/`slot`. */
  source: string;
  skin: string;
  slot: string;
  /** Whether the link plays its source's deform and sequence timelines. */
  timelines: boolean;
  width: number;
  height: number;
  color?: string;
  sequence?: ModelSequence;
}

/**
 * What a skin table holds per placeholder: a model record of one of the six
 * attachment kinds rigc builds, told apart by `kind`, whose words are Spine's
 * `type` words (a region's `type` is the one the emitter leaves out). rigc
 * emits no point attachment (`DEFERRED_ATTACHMENTS` in `compile.ts`).
 */
export type SkinTableEntry = ModelVertexAttachment | ModelRegionAttachment | ModelLinkedMeshAttachment;

/** One skin's attachments: slot -> placeholder -> record, in the spec's order. */
export type SkinTable = Record<string, Record<string, SkinTableEntry>>;

/** Whether a skin-table entry is one of the four vertex kinds — the ones a deform timeline can key. */
export function isModelVertexAttachment(entry: SkinTableEntry): entry is ModelVertexAttachment {
  return entry.kind === 'mesh' || entry.kind === 'boundingbox' || entry.kind === 'clipping' || entry.kind === 'path';
}
