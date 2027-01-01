import type { CompileResult } from '../types.ts';
import type { RigSkinConstraintKey } from '../rig/constraint-types.ts';
import type { BoneTransform } from '../transform.ts';

/**
 * One bone, as `buildBone` computes it — a field is present exactly when the rig
 * spec declared it (or, for `x`/`y`/`rotation`, when `from` supplied it), and
 * every number is already `f32`'d.
 */
export interface ModelBone {
  name: string;
  parent?: string;
  length?: number;
  /** Local to the parent, y up. Solved from the manifest when the spec says `from`. */
  x?: number;
  y?: number;
  /** Degrees, CCW, y up. */
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  shearX?: number;
  shearY?: number;
  /**
   * The inherit MODE, as the spec states it (the rig parse admits the runtime's
   * first-letter fold, so `noScale` and `NoScale` both reach here). What key the
   * mode is written under is the emitter's: Spine 4.3 spells it `inherit`.
   */
  inheritMode?: string;
  /** The bone is inactive unless the applied skin names it. Spine 4.3 spells it `skin`. */
  skinRequired?: boolean;
  /** Editor affordances: no pose reads them. */
  editor?: { color?: string; icon?: string };
}

/**
 * The fields of `CompileResult` the model carries as they are today, by
 * reference. A later cut replaces one of these with a model-side form by moving
 * it out of this list.
 */
export type CarriedFromCompileResult = Pick<
  CompileResult,
  | 'images'
  | 'pageGrids'
  | 'droppedStates'
  | 'absentParts'
  | 'meshBones'
  | 'meshes'
  | 'physics'
  | 'deformTransforms'
  | 'trackDerivations'
  | 'rig'
>;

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

/**
 * One slot, as the slot loop computes it. The slot array IS the draw order, so
 * `CompiledModel.slots` is in the rig's declaration order and a draw-order
 * offset counts in it.
 */
export interface ModelSlot {
  name: string;
  bone: string;
  /** The setup attachment's placeholder; `null` is "shows nothing", which Spine spells by leaving the key out. */
  setup: string | null;
  /**
   * The setup tint as 8-bit hex channels: `rgbaHex` of the motion spec's setup
   * colour (the rounding to the 8-bit grid is value), or the rig's as stated.
   */
  color?: string;
  /** The two-colour tint's dark colour, as stated; a slot with none takes no `rgba2`/`rgb2` timeline. */
  dark?: string;
  /**
   * The blend as stated, which `parseRigSpec` has held to a spelling the
   * runtime resolves (`RigSlotBlend`: only the first letter's case is free).
   */
  blend?: string;
}

/**
 * One skin. `bones` and `constraints` are what it activates (`splitRigSkin`'s
 * member lists, empty for a skin the spec gives none — the manifest's `default`
 * among them); `attachments` is its table, in the spec's order.
 */
export interface ModelSkin {
  name: string;
  bones: string[];
  constraints: Record<RigSkinConstraintKey, string[]>;
  attachments: SkinTable;
}

/** The five constraint kinds Spine 4.3 has. */
export type ModelConstraintKind = 'ik' | 'transform' | 'path' | 'physics' | 'slider';

/**
 * One constraint: its `kind` and `name`, and every field `buildRigConstraint`
 * (for a rig spec's) or the motion spec's physics table computes, under the
 * name it has in the spec, numbers already `f32`'d.
 *
 * `declaredIn` says which of the two built it, and it is here because the
 * bytes differ: the physics table writes a physics constraint's fields in
 * another order than `buildRigConstraint`'s physics branch — `inertia` …
 * `mix`, then `fps`, `limit`, where the builder writes `limit`, `fps` first —
 * and the key-order table lists neither `fps` nor `limit`, so the order
 * survives into the file (`MS05` plants it). A table constraint holds every
 * component and parameter the spec stated, 0 and the parser's default
 * included; which of them Spine leaves out is the emitter's.
 */
export type ModelConstraint = {
  kind: ModelConstraintKind;
  name: string;
  declaredIn: 'rig' | 'motion';
} & Record<string, unknown>;

/** An event's payload, as the rig declares it; `float`, `volume`, `balance` `f32`'d. */
export interface ModelEvent {
  int?: number;
  float?: number;
  string?: string;
  audio?: string;
  volume?: number;
  balance?: number;
}

/**
 * One timeline key, as the timeline compilers in `compile.ts` build it: `time`,
 * then the channels its timeline defines, then `curve` — each in the order the
 * compiler inserted it, which the Spine emitter keeps (a key's field order is a
 * byte wherever the key-order table has no row for its kind).
 *
 * Every number is already on the float32 grid (`keyTime` for `time`, `f32` for
 * the rest), for the reason the header gives.
 *
 * 🔸 **The channel names are Spine's** — `value`, `x`/`y`, `mix`, `mixRotate`,
 * `color`, `offset`/`vertices`, `name`, `mode`/`index`/`delay` — because the
 * motion spec's vocabulary is Spine's (docs/COMPILED_MODEL.md §1.1, *The input
 * vocabulary is already Spine's*; docs/AUTHORING.md, *The vocabulary is
 * Spine's*): a channel is named once, by the format the spec was written
 * against, and a second backend maps from it. A later cut may give the model
 * names of its own; this one does not.
 *
 * 🔸 **`curve` is absolute control points, four per channel, or `'stepped'`.**
 * The points are what `bezierForChannel` computes from an easing's handles (the
 * curve the runtime samples, not the handles an editor shows) or a raw curve's
 * own numbers. `'stepped'` is the format's word for a hold, and the model keeps
 * that word because its one consumer reads the same word: a named easing over a
 * segment whose values do not move is held as `'stepped'` (`easingCurve`,
 * issue #369) — a curve over a flat segment draws nothing, so the two encodings
 * play one animation, and `'stepped'` is the one the editor writes. A later cut
 * may spell the hold another way; this one does not.
 *
 * On an ik key the three flags `bendPositive`, `compress` and `stretch` are
 * the flags IN EFFECT on that key: the key's own where the motion states one,
 * else the constraint's, else the constraint's parser default (issue #273 — the
 * 4.3 parser reads the flags per key without inheriting the constraint's, so
 * which flag a key carries is a value). Which of them Spine writes is the
 * emitter's (`emitAnimations`).
 */
export type ModelKey = { time: number; curve?: number[] | 'stepped' } & Record<string, unknown>;

/** One target's timelines: timeline name (`rotate`, `rgba`, `mix` …) -> its keys, in the spec's order. */
export type ModelTimelines = Map<string, ModelKey[]>;

/** The two timelines an attachment can carry, `deform` compiled before `sequence`. */
export interface ModelAttachmentTimelines {
  deform?: ModelKey[];
  sequence?: ModelKey[];
}

/**
 * One animation: every timeline the motion spec's animation compiles to, each
 * collection in the order the spec states its tracks (the order the timelines
 * are built in), and the declared duration the compiler verified against the
 * last key.
 *
 * A collection is empty when the animation keys nothing of its kind — `drawOrder`
 * and `events` included, since the compiler refuses an empty key list for both.
 * Which of them a format writes, in what order, and under what spelling is the
 * emitter's.
 *
 * ⭐ **The physics timeline that names no constraint is held under
 * `EVERY_GLOBAL_PHYSICS` (`'*'`, `src/motion.ts`)** — the motion spec's own
 * name for the target that drives every physics constraint declaring the keyed
 * property global (issue #726). It is a key of `constraints.physics` and not a
 * collection of its own because its POSITION among the named physics
 * constraints is a value: `readAnimation` builds the physics timelines in the
 * order it reads them and applies them in that order, and the file interleaves
 * it — a motion keying `wob_b`, then `*`, then `wob` writes `wob_b, "", wob`.
 * `'*'` cannot name a constraint (the rig parse refuses a physics constraint of
 * that name), so the key is unambiguous. Spine spells it as the empty name;
 * that spelling is the emitter's.
 */
export interface CompiledAnimation {
  /** The motion spec's declared duration, verified by the compiler to be the last key's time within a frame. */
  duration: number;
  /** bone -> its timelines. */
  bones: Map<string, ModelTimelines>;
  /** slot -> its timelines. */
  slots: Map<string, ModelTimelines>;
  /**
   * By constraint kind: `ik` and `transform` hold one unnamed timeline per
   * constraint, so a constraint maps straight to its keys; `path`, `physics`
   * and `slider` hold timelines by name, like a bone.
   */
  constraints: {
    ik: Map<string, ModelKey[]>;
    transform: Map<string, ModelKey[]>;
    path: Map<string, ModelTimelines>;
    physics: Map<string, ModelTimelines>;
    slider: Map<string, ModelTimelines>;
  };
  /** skin -> slot -> attachment placeholder -> its deform and/or sequence keys. */
  attachments: Map<string, Map<string, Map<string, ModelAttachmentTimelines>>>;
  /**
   * Draw-order keys. A key's `offsets` are the moves as the motion spec states
   * them, each resolved and checked; the order the format needs them in (by
   * setup index) is the emitter's. A key with no `offsets` is "back to the setup
   * order".
   */
  drawOrder: ModelKey[];
  /** Event firings, in the spec's (non-decreasing time) order, each naming a declared event. */
  events: ModelKey[];
}

/**
 * The stage the skeleton declares (issue #1026): its origin `x`, `y` and its
 * extent `width`, `height` — the rig spec's `skeleton.width`/`height` (or the
 * manifest's crop), and its `x`/`y` or 0 beside them (issue #578: four fields
 * or none). `null` where the rig declares no stage.
 *
 * ⭐ **Why the model holds it.** `render` and `check` say whether a candidate
 * declares a stage (issue #714), and `A14`/`A19` read its box; until this field
 * the header of `skeleton.json` was the only place the value was written, so a
 * reader of the document had to open the Spine file beside it.
 *
 * 🔁 **And since issue #907 this is the only place it is written.** The Spine
 * emitter used to copy it into the header's `x`, `y`, `width`, `height`,
 * which the format defines as the setup-pose bounding box; the header now
 * carries that box (`headerBoundsOf` in `src/compile.ts`), and every reader of
 * the stage — `A14`, `A19`, `explain` — reads it here.
 */
export interface ModelStage {
  x: number;
  y: number;
  width: number;
  height: number;
  /**
   * Where the stage also travels in the Spine files, when the rig asked for it
   * (`skeleton.stageBox`, issue #1168): the slot and the attachment name of the
   * bounding box `compile` wrote from these four numbers. Absent where the rig
   * did not ask, so no document written before the field existed moves a byte;
   * a `/3` reader that predates it refuses the field by name rather than
   * reading the document without it. `A50_STAGE_BOX_IS_THE_STAGE` reads it on
   * both suppliers.
   */
  box?: ModelStageBox;
}

/** The stage box a rig asked for (`ModelStage.box`): the slot it is in and its attachment name. */
export interface ModelStageBox {
  slot: string;
  attachment: string;
}

/**
 * The orders the Spine file lists two collections in, which are not the
 * model's (issue #1026): `skins` — each skin's name and its slot keys — and
 * `animations`, both in the EDITOR's order. `compile` computes it from the
 * model with the same three functions it hands the Spine emitter
 * (`editorSkinOrder`, `editorSlotKeyOrder`, `editorAnimationOrder` in
 * `src/compile.ts`), so the order stated here and the order `skeleton.json`
 * keys are one computation over one input.
 *
 * ⭐ **Why it is a statement of its own rather than the model's arrays
 * re-sorted.** The model's `skins`, a skin's table and `animations` are in the
 * spec's order on purpose (each field's own doc), and everything that reads
 * them reads that order: a draw-order offset, a binding and a constraint
 * count in the model's arrays; `A18` is held, by `MD04`, to see an animations
 * map inserted in another order; and the model-side suppliers of #1025 put the
 * spec's order through the emitter's rules themselves. Measured on the 19
 * recipes `tools/emit_hashes.ts` generates, writing the arrays in the editor's
 * order would have rewritten 18 of the 19 documents (a skin's slot keys on
 * 18, the animations on 5, where 6,308 leaves move to another index) and told
 * every one of those readers something else; stating the order beside them
 * moves no leaf (`docs/COMPILED_MODEL.md` §9 has both counts).
 *
 * A placeholder's position inside one slot is not here: the emitter keeps a
 * slot's own map as built, which is the model's order already.
 */
export interface ModelEditorOrder {
  /** Every skin, `default` first and the rest by the editor's comparator, each with its table's slot keys in the order the file keys them. */
  skins: Array<{ name: string; slots: string[] }>;
  /** Every animation's name, in the order the file keys `animations`. */
  animations: string[];
}

export interface CompiledModel extends CarriedFromCompileResult {
  /**
   * The stage the skeleton declares, or `null` (issue #1026, `ModelStage`).
   * Not in the Spine header since issue #907, which carries the setup-pose
   * bounding box there.
   */
  stage: ModelStage | null;
  /**
   * The editor's orders the Spine file lists skins, their slot keys and
   * animations in (issue #1026, `ModelEditorOrder`) — computed from this
   * model's own `skins` and `animations`, never read back from the file.
   */
  editorOrder: ModelEditorOrder;
  /**
   * The skeleton's reference scale, which a physics constraint's `wind` and
   * `gravity` act over (issue #958): the rig spec's `skeleton.referenceScale`
   * exactly as stated, or — stating none — the 100 the parser reads a header
   * without one as (`UNSTATED_REFERENCE_SCALE` in `src/emit_spine.ts`). It is
   * the number the Spine file is read as either way: the emitter writes this
   * value into the header and the parser-default pass drops it at 100.
   *
   * ⭐ **Why the model holds it.** A Spine header stating 50 moved 30 of 50
   * wind-and-gravity probes under the stepped oracle, and none without wind
   * or gravity (issue #956); the core read the parser's 100 as a constant
   * until this field. A value any backend posing the rig needs belongs here.
   *
   * 🔸 Not `f32`'d: the runtime reads it as the double the header spells
   * (`SkeletonJson` multiplies it by the loader's `scale` and stores it), so
   * it is the rig's number unchanged, and on the grids `modelDocument`
   * states exactly when the rig spec wrote it on one. It is not a libm
   * result, so no platform moves it; none of the nineteen recipes states one,
   * and all nineteen documents carry 100.
   */
  referenceScale: number;
  /** Every bone, in the rig's declaration order — parents first, as the runtime requires. */
  bones: ModelBone[];
  /** The setup world transform of every bone, computed from `bones`. Never emitted. */
  setupWorld: Map<string, BoneTransform>;
  /** Every slot, in draw order — the rig's declaration order. */
  slots: ModelSlot[];
  /**
   * Every skin, in the order the spec declares them (`default` first when there
   * is one), each with its attachments as model records in the spec's order —
   * NOT the editor's order the emitter sorts skins and slot keys into.
   */
  skins: ModelSkin[];
  /** The rig's constraints in declaration order, then the motion spec's physics table's. */
  constraints: ModelConstraint[];
  /** Event definitions, in the rig's declared order. */
  events: Map<string, ModelEvent>;
  /**
   * Every animation, in the motion spec's order — NOT the editor's order the
   * Spine emitter keys them in (`emitAnimations`).
   */
  animations: Map<string, CompiledAnimation>;
}
