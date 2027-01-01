// ---------------------------------------------------------------------------
// skeleton header — `root.skeleton` (SkeletonJson.ts:75-87)
// ---------------------------------------------------------------------------

/**
 * The stage and the runtime hints, all optional.
 *
 * 🔁 The four box fields here are rigc's **stage** — the working area the art
 * was painted in, the frame the coordinate transform and `A14`/`A19` read —
 * and not the Spine header's box of the same names, which the format defines
 * as the setup-pose bounding box. Since issue #907 `build` writes that box
 * into the header, computed from the rig (`headerBoundsOf` in
 * `src/compile.ts`), and states the stage in `skeleton.model.json`.
 *
 * `x`/`y` default to 0 and `width`/`height` fall back to the cut manifest's crop
 * when there is one. With neither a manifest nor a declaration here the compile
 * fails by name: `width`/`height` are what `A14_NO_FULL_FRAME_MESH` and
 * `A19_OVERLAY_PNGS_HAVE_ALPHA` measure against, and a guessed stage is a gate
 * that measures against a number nobody wrote down.
 *
 * ⭐ **`width: null, height: null` is the third state: this skeleton declares no
 * stage** (issue #578). Omitting them is silence and stays a refusal by name;
 * stating them `null` is a claim, and the emitted header then carries none of
 * `x`/`y`/`width`/`height` — which is what an editor export of a skeleton whose
 * bounds were never set looks like, and what a transcriber of one has to be able
 * to write down. `null` is this spec's spelling for a stated absence everywhere
 * else it has one (`RigSlot.attachment` = "show nothing", the cut manifest's
 * `image` = "this cut does not carry the part"), so it is the spelling here too
 * and no new key is introduced: the pair already exists, and only a third value
 * of it is new.
 *
 * Two shapes are refused rather than interpreted, both in `parseRigSpec`:
 * stating one of the pair `null` and the other a number (a stage with one
 * extent is not a stage, and guessing which half was meant is inventing), and
 * stating `x` or `y` alongside the absence (an origin for a box that is not
 * there). ⚠️ A stated absence also beats a cut manifest's `crop`, for the reason
 * a stated `width` already does: the rig spec is where a claim about the
 * skeleton is made, and the manifest is a record of what the art measured.
 *
 * `spine` is not here: rigc emits its own version label and `A16` re-checks it.
 * `hash` is not here either — it is the editor's change-detection token and
 * inventing one would be claiming an export this file did not come from.
 */
export interface RigSkeletonHeader {
  x?: number;
  y?: number;
  /** A number, or `null` with `height` for "this skeleton declares no stage". */
  width?: number | null;
  /** A number, or `null` with `width` for "this skeleton declares no stage". */
  height?: number | null;
  /** Nonessential; `SkeletonData.fps` stays 30 when absent. */
  fps?: number;
  /** 4.2+; the runtime's physics/scale reference. Parser default 100. */
  referenceScale?: number;
  /**
   * Nonessential: where the editor's import looks for the part images, as a path
   * from the skeleton file. Declared here it is carried through verbatim; absent,
   * rigc writes the path from `--out` to the one directory the spec names every
   * part PNG in — `--out` itself, spelled `../<its basename>/`, under
   * `--copy-images`, which moved them beside the skeleton and overrides a
   * declaration for the same reason it rewrites the atlas's page names (the
   * editor drops a literal `./` on import; a named directory it keeps). Parts
   * spread over several directories have no single true path, so nothing is
   * written (issue #370).
   */
  images?: string;
  /**
   * Nonessential: where the editor looks for the skeleton's audio files, as a
   * path from the skeleton file — or `null`, which is what an editor export
   * writes when no audio folder is set. Carried verbatim, `null` included, and
   * written only when stated: rigc has no audio to point at, so this is a value
   * a spec states or does not (issue #716 — every one of the twelve editor
   * exports under `examples/` writes `"audio": null`, and `ingest` carries it).
   */
  audio?: string | null;
  /**
   * Carry the stage in the Spine files as a bounding-box attachment — opt-in,
   * and absent changes no emitted byte (issue #1168). See `RigStageBox`.
   */
  stageBox?: RigStageBox;
}

/**
 * Where the stage travels in the shipped Spine files: one bounding-box
 * attachment `build` writes from the stage, never from numbers typed here
 * (issue #1168).
 *
 * ⭐ **Why it is needed.** Since issue #907 the header's `x`, `y`, `width`,
 * `height` are the setup-pose bounding box — what the format says they are —
 * and the stage is stated in `skeleton.model.json`. A consumer that ships
 * `skeleton.json`, the atlas and its pages and nothing else has no stage to
 * fit the rig to. A key the format does not define would be read by no
 * runtime and dropped by the editor without a word; a bounding box is returned
 * by every runtime by slot and name, in JSON and in binary.
 *
 * The box's four vertices are the stage's corners in Spine world — `(x, y)`,
 * `(x + width, y)`, `(x + width, y + height)`, `(x, y + height)`, the
 * bottom-left first and counter-clockwise, y up — written unweighted in the
 * slot bone's space. Its numbers come from the stage alone, so they cannot
 * drift from the frame the coordinate transform reads.
 *
 * 🔒 **The rules, each refused by name in `compile`:**
 *
 *   - `slot` is a slot `slots` declares, and nothing else fills it — no skin
 *     entry and no manifest part. The box is the slot's one attachment, filed
 *     in the `default` skin under `attachment`. Its setup pose is the slot's
 *     own, stated the way any slot's is (the rig slot's `attachment`, or the
 *     motion spec's `setup`) — name the box there for a slot that shows it at
 *     setup, which is what a reader of the slot's current attachment sees.
 *   - The slot hangs on the **root**, and the root states no setup
 *     transform — no `x`, `y`, `rotation`, scale or shear. The vertices are
 *     then the stage's numbers themselves, which a reader of the attachment
 *     data gets without posing anything. A bone below the root is refused
 *     even when it states nothing: the runtime spells an unrotated frame's
 *     `b` as cos 90° at its pi (−2.3e-8), once per level, so the posed box
 *     lands on the stage through the root's frame — the residue the header's
 *     own box already carries — and drifts further at every level below it.
 *     A constraint that moves the root at setup is not seen by `compile`,
 *     which poses none; `A50_STAGE_BOX_IS_THE_STAGE` names it.
 *   - The rig declares a stage. Asking for its box with `"width": null,
 *     "height": null` asks for a box around nothing.
 *
 * ⚠️ The claim is the setup pose's. An animation that keys the root moves the
 * box with it, as it moves anything else on the root; the stage is the
 * attachment's vertices, read at setup or straight off the data.
 */
export interface RigStageBox {
  /** The slot the box goes in, declared in `slots`; its `bone` is the box's bone. */
  slot: string;
  /** The box's attachment name — its placeholder in the `default` skin and its `Attachment.name`. */
  attachment: string;
}

// ---------------------------------------------------------------------------
// bones — `root.bones[]` (SkeletonJson.ts:90-118)
// ---------------------------------------------------------------------------

/**
 * `BoneData.ts:80`. Resolved by `Utils.enumValue`, which upper-cases the first
 * letter, so `"noScale"` and `"NoScale"` both load; rigc accepts either and
 * emits the lower-camel spelling the editor writes.
 *
 * ⚠️ 4.0/4.1 called this field `transform`. That name still *loads* in 4.3 and
 * the inheritance silently falls back to Normal — assertion `A02`.
 */
export type RigBoneInherit = 'normal' | 'onlyTranslation' | 'noRotationOrReflection' | 'noScale' | 'noScaleOrReflection';

/**
 * Take a bone's setup transform from the cut manifest rather than from a literal.
 *
 * ⭐ This is the one place the rig spec deliberately does not mirror Spine, and
 * the reason is the oldest rule in this project: **the compiler never re-measures
 * art, and a measured number lives in exactly one file.** A rig that wrote
 * `x: 456.5` would be a second copy of a part offset the manifest already holds,
 * and the two would drift the first time the art moved — silently, because both
 * files would still be valid.
 *
 * Exactly one of `anchor` / `slotWindow` / `meshCenter` may be given, and it
 * supplies the bone's `x` and `y`. All three name a point in **crop pixels, y
 * down**; the compiler converts it to Spine world (y up, origin at the crop's
 * bottom-left) and then into the parent bone's local space, so a rotated parent
 * is handled by the same inverse the mesh binder uses.
 */
export interface RigBoneFrom {
  /** A key of the manifest's `anchors` block: `[x, y]` or `[x, y, facing_deg]`. */
  anchor?: string;
  /** The centre of a manifest part's window, named by the rig slot it fills. */
  slotWindow?: string;
  /** A manifest part's `mesh.center` — the aperture a ring deforms about. */
  meshCenter?: string;
  /**
   * Where the setup rotation comes from. Omit and no rotation is emitted.
   *
   *   `axis`   — the manifest's `axis.deg`, negated into Spine's y-up CCW. This
   *              is the keystone of an articulated cut: the stroke is a
   *              translateX along this bone, so a sibling cut at another camera
   *              angle changes one number instead of every key.
   *   `anchor` — the third element of the named anchor, a screen-space facing
   *              angle. A grip whose local +X points radially outward turns
   *              "expand the ring" into one shared translate key.
   */
  rotation?: 'axis' | 'anchor';
}

/**
 * One bone. Spine's field set, Spine's defaults (`SkeletonJson.ts:90-118`).
 *
 * `parent` is resolved by name and **must be declared earlier in the array** —
 * the parser resolves against the bones it has already read, so a forward
 * reference is not a rigc restriction.
 */
export interface RigBone {
  name: string;
  /** Omitted only by the skeleton's single root bone. */
  parent?: string;
  /**
   * Default 0. Drawing reads it nowhere, but a physics constraint driving
   * `rotate`, `shearX` or `scaleX` on this bone steps off its tip — `length`
   * along the bone's x axis is the solver's lever — so a length of 0 there is
   * refused by `A23_PHYSICS_CONSTRAINT_EFFECTIVE` (issue #1195).
   */
  length?: number;
  /** Local to the parent. Default 0. Supplied by `from` when that is given. */
  x?: number;
  y?: number;
  /** Degrees, CCW, y up. Default 0. Supplied by `from.rotation` when given. */
  rotation?: number;
  /** Default 1. */
  scaleX?: number;
  scaleY?: number;
  /** Default 0. */
  shearX?: number;
  shearY?: number;
  /** Default `normal`. 4.2+ name; 4.0/4.1 called it `transform` — see A02. */
  inherit?: RigBoneInherit;
  /**
   * Default false → `BoneData.skinRequired`: this bone is **inactive** unless the
   * applied skin names it in its `bones` list (see `RigSkinEntry`). Half a switch
   * on its own, so rigc refuses the flag without a skin that activates it.
   */
  skin?: boolean;
  /** `rrggbbaa`. Editor affordance; no rendering effect. */
  color?: string;
  /**
   * The editor's icon for this bone. Editor affordance; no rendering effect,
   * and no assertion checks the name — the icon vocabulary belongs to the
   * editor, so an unknown one is not rigc's error to raise.
   */
  icon?: string;
  /** rigc extension — see `RigBoneFrom`. */
  from?: RigBoneFrom;
}

// ---------------------------------------------------------------------------
// slots — `root.slots[]` (SkeletonJson.ts:121-141)
// ---------------------------------------------------------------------------

/**
 * `SlotData.ts:64`, read by `SkeletonJson.js:124` through `Utils.enumValue`, so
 * only the first letter's case is free: `additive` and `Additive` read
 * `Additive`, while `ADDITIVE`, `mUlTiPlY` and `foo` read as no mode with no
 * error (issue #946, measured with `tools/pose_oracle.ts dump` on spine-core
 * 4.3.13). The parser refuses those by name and the emitter writes the
 * spelling as stated, which is one the runtime resolves.
 */
export type RigSlotBlend =
  | 'normal'
  | 'additive'
  | 'multiply'
  | 'screen'
  | 'Normal'
  | 'Additive'
  | 'Multiply'
  | 'Screen';

/**
 * One slot. **The array order IS the draw order** — there is no separate setup
 * draw-order field anywhere in the format.
 *
 * The rig's slot list is the CANONICAL table and **every slot in it is emitted**,
 * in this order, whether or not anything fills it. A slot no skin and no manifest
 * part fills is emitted with no setup attachment — the shape an editor export
 * carries for a slot that shows nothing (the slot reader above takes `attachment`
 * with a `null` default) — so the emitted array and this one are the same array.
 * `A26_SLOT_DRAW_ORDER` checks both halves of that: nothing out of order, and
 * nothing missing. Declaring a slot no cut fills is therefore legitimate, and it
 * fixes where that slot sits whether or not this cut has art for it.
 *
 * ⚠️ Until issue #575 such a slot was **dropped**, and the gate licensed it: the
 * emitted array was allowed to be any *subsequence* of this one. What that
 * bought was the format's own silence. Nothing said which slot had gone, and
 * every slot below it moved up one index — the index a `drawOrder` key's offsets
 * are counted against, and the one an index-keyed consumer splits on. Two
 * production exports declaring 53 and 61 slots built green at 51 and 57 and read
 * 0.962 and 0.934 under `diff` against the file they were transcribed from.
 */
export interface RigSlot {
  name: string;
  /** Required. A miss throws in the parser: `Couldn't find bone … for slot …`. */
  bone: string;
  /**
   * The setup-pose attachment name, or `null` for "show nothing".
   *
   * ⚠️ For a cut compiled with a motion spec this is **not** where the setup pose
   * comes from: `motion.setup` owns it, because which of the two overlay
   * mechanisms a slot uses (attachment + alpha 0, or attachment swapping) is a
   * decision about time. Declaring it in both is a compile error.
   *
   * Required for a slot something fills — the compiler will not guess which of
   * the slot's attachments the setup pose shows — and **optional for a slot
   * nothing fills**, where it can only be `null` and saying so changes no
   * emitted byte. Naming an attachment on a slot nothing fills is refused: the
   * name resolves to nothing, which is the shape of a half-finished wiring-up.
   */
  attachment?: string | null;
  /** `rrggbbaa`. Default opaque white. */
  color?: string;
  /** Two-colour tint, `rrggbb`. 🚫 `A12_NO_DARK_COLOR` under `rig-play`. */
  dark?: string;
  /** Default `normal`. Only the first letter's case is free (`RigSlotBlend`). */
  blend?: RigSlotBlend;
}
