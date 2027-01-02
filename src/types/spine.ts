// ---------------------------------------------------------------------------
// Emitted Spine 4.3 skeleton JSON
// ---------------------------------------------------------------------------

/**
 * Field order here is the EDITOR's, for every field its exports write — the
 * order `src/keyorder.ts`'s `EDITOR_KEY_ORDER` states per kind and the emitter
 * writes since issue #716 (`length, rotation, x, y` on a bone, `x, y, …, width,
 * height` on a region, `type` before `name` on a constraint). `CUR84` in
 * `selftest.ts` holds each interface below to its row, so this is a checked
 * claim rather than a description. A field no export writes (`shearX`, a
 * region's `name` and `path`) sits where it reads best: the table leaves such a
 * key at the position its constructor gives it.
 *
 * ⚠️ This comment said the opposite until #716 — *"rigc's, not the editor's …
 * changing it would be a byte-level diff that says nothing"*. It says something:
 * a rebuild of an editor export is the export only if it is the same text, and
 * 269 objects over the twelve exports under `examples/` were not.
 *
 * A field is present exactly when the rig spec declared it; see `src/rig.ts`.
 */
export interface SpineBone {
  name: string;
  parent?: string;
  length?: number;
  /** Spine degrees, CCW in a y-up world. */
  rotation?: number;
  x?: number;
  y?: number;
  scaleX?: number;
  scaleY?: number;
  shearX?: number;
  shearY?: number;
  /** 4.2+ name. 4.0/4.1's `transform` still loads and is silently ignored — A02. */
  inherit?: string;
  skin?: boolean;
  color?: string;
  /** Editor-only affordance, read at `SkeletonJson.ts:121-126`. */
  icon?: string;
}

export interface SpineSlot {
  name: string;
  bone: string;
  color?: string;
  attachment?: string;
  dark?: string;
  blend?: string;
}

/**
 * The attachment's own name, as distinct from the placeholder it is filed under.
 *
 * `readAttachment` reads `const name = getValue(map, "name", placeholder)`
 * (`SkeletonJson.ts:526`), so an absent field means "the placeholder is also the
 * name". Nothing in the format resolves by it — skins, setup attachments,
 * attachment and deform timelines and a linked mesh's `source` are keyed by the
 * placeholder — so several skins' entries under one placeholder may carry one
 * name, which is what the editor itself exports (issue #796).
 *
 * 🚨 It moves a second field's default with it. For the three types that carry
 * texture art, `path` defaults to **`name`**, not to the placeholder
 * (`:529`, `:559`), so an attachment given a name and no path resolves the region
 * that name spells. rigc emits it exactly when the rig spec states it
 * (`RigAttachmentName` in `rig.ts`); from #541 to #796 it composed
 * `<skin>/<placeholder>` for a placeholder several skins fill, and that is gone.
 *
 * ⚠️ And the **`default` skin may never be one of the skins sharing a
 * placeholder** — a fact about the editor rather than about the format (issue
 * #567, Spine 4.3.26, round trips 7 and 8), and a `CompileError` rather than a
 * spelling. The editor's named skins hold *skin placeholders*, a key holding a
 * named attachment, and come back untouched. Its default skin holds no
 * placeholders: an attachment there hangs on the slot and is known by its name
 * alone. So writing a name there gets it re-keyed by that name on export and
 * the slot's setup `attachment` stops resolving (trip 7), and NOT writing one
 * makes that attachment's name collide with the named skins' placeholder of the
 * same name, which the editor refuses at import (trip 8). Both spellings are
 * measured, so there is no third; `refuseDefaultSkinContest` in `compile.ts` is
 * where that lives.
 */
export interface SpineRegionAttachment {
  name?: string;
  path?: string;
  x?: number;
  y?: number;
  scaleX?: number;
  scaleY?: number;
  /**
   * Cancels the bone's world rotation so a plate authored in screen space stays
   * screen-upright under a rotated bone. Without it every slot hanging off the
   * `axis` bone would render tilted by the axis angle.
   */
  rotation?: number;
  /** Required. Omitting these yields NaN with no error. */
  width: number;
  height: number;
  color?: string;
  sequence?: SpineSequence;
}

/** `readSequence`'s four fields, emitted as the spec stated them (`RigSequence`). */
export interface SpineSequence {
  count: number;
  start?: number;
  digits?: number;
  setup?: number;
}

/**
 * Weighted mesh. `triangles` and `uvs` are not optional in practice: a missing
 * `triangles` loads as `undefined` and `uvs` is
 * what decides `worldVerticesLength`.
 */
export interface SpineMeshAttachment {
  type: 'mesh';
  /** See `SpineRegionAttachment.name` — and it takes `path` with it. */
  name?: string;
  /** `path` and `color` are written right after `type` — `compile.ts`'s `meshTextureKeys` says where that is measured. */
  path?: string;
  color?: string;
  uvs: number[];
  triangles: number[];
  /** Weighted encoding: boneCount, (boneIndex, bindX, bindY, weight)*n, repeated. */
  vertices: number[];
  /**
   * Hull vertex count — the outline polygon is the first `hull` vertices, in
   * order. The loader stores this doubled, and the binary reader derives the
   * triangle count from it, so it is always the count the triangles state
   * (`traceOutline` in mesh.ts) and never 0.
   */
  hull: number;
  /**
   * Nonessential edge list the editor draws: vertex index pairs, each index
   * TIMES TWO (`meshEdges` in mesh.ts). Always written — authored edges are
   * carried through, every other mesh gets its triangle edges — because a mesh
   * without one imports with its interior edges reported lost.
   */
  edges: number[];
  /** Nonessential, but they make the mesh budget assertions readable. */
  width: number;
  height: number;
  sequence?: SpineSequence;
}

/**
 * A mesh that borrows another mesh's geometry (`RigLinkedMeshAttachment`).
 *
 * Only the keys the parser reads, and only where they differ from its defaults:
 * `slot` defaults to the link's own slot, `skin` to the default skin and
 * `timelines` to true (`SkeletonJson.js:571-581`), so writing one at its default
 * would be a byte the editor's own export does not carry. `width`/`height` are
 * emitted for the editor and overwritten by the source's at load
 * (`MeshAttachment.setSourceMesh`), which is why nothing reads them back.
 */
export interface SpineLinkedMeshAttachment {
  type: 'linkedmesh';
  /** See `SpineRegionAttachment.name` — and it takes `path` with it. */
  name?: string;
  path?: string;
  source: string;
  slot?: string;
  skin?: string;
  timelines?: boolean;
  width: number;
  height: number;
  color?: string;
  sequence?: SpineSequence;
}

/**
 * The two vertex-only attachments: a polygon and nothing else.
 *
 * `vertexCount` is not optional the way a mesh's is absent-by-design: the parser
 * reads `map.vertexCount << 1`, so an omission is `0` and `readVertices` decodes
 * the coordinate array as a weight run and stores nothing.
 */
export interface SpineBoundingBoxAttachment {
  type: 'boundingbox';
  /** See `SpineRegionAttachment.name`. No `path`: this type reads none. */
  name?: string;
  vertexCount: number;
  /** Unweighted x/y pairs, or the weighted run — same encoding as a mesh's. */
  vertices: number[];
  color?: string;
}

export interface SpineClippingAttachment {
  type: 'clipping';
  /** See `SpineRegionAttachment.name`. No `path`: this type reads none. */
  name?: string;
  /** The last slot the clip applies to. Absent = to the bottom of the order. */
  end?: string;
  convex?: boolean;
  inverse?: boolean;
  vertexCount: number;
  vertices: number[];
  color?: string;
}

/**
 * A composite cubic Bezier, for a path constraint to slide bones along.
 *
 * `lengths` is the cumulative length at the end of each curve in the setup pose,
 * measured **the way `PathConstraint` measures it** — a four-sample forward
 * difference per curve (`PathConstraint.js:301-320`), which is also what the
 * Spine editor exports and which reads about **0.5 % below the true arc**.
 * `vertexCount / 3` entries on both shapes — one per curve on a closed path, and
 * one more than the curves on an open one, the wrap-around curve's cumulative,
 * which nothing reads (below). It has no parser default and the parser
 * dereferences `map.lengths.length` unconditionally, so an absent array is one of
 * the format's few loud failures. Since issue #804 rigc emits a stated array as
 * stated and measures only an omitted one — see `buildRigPath`.
 *
 * ⚠️ That sentence read *"the cumulative **arc** length"* until issue #560, and
 * the word was load-bearing in the wrong direction: this is not an arc length,
 * and no refinement of the integral converges on it. It is the number the
 * field's own consumer computes when it is not given one. ⇒ Do not derive a
 * physical quantity from it — how far a wheel rolls, how long a ribbon is.
 * `position` is stated against it; arc length is not it.
 *
 * ⚠️ **The EDITOR writes `vertexCount / 3` entries on BOTH — measured**
 * (round trip 6, 2026-09-16, Spine 4.3.26). It computes the wrap-around curve
 * even for an open path: `gallery/ride`'s 12-vertex open path came back with
 * **four** entries on 2026-09-04 (4.3.23) and the fourth, `2136.228`, is the
 * *closed*-chain cumulative. ⚠️ Neither array is wrong, and this is not a case
 * of the editor knowing something rigc does not. `SkeletonJson.js:601` allocates
 * `Utils.newArray(vertexCount / 3, 0)` and copies whatever is there, while
 * `PathConstraint` reads at most `lengths[curveCount]` with
 * `curveCount = verticesLength / 6 − (closed ? 1 : 2)` — index 2 on that path.
 * The trailing entry the editor adds to an open path is never read by anything.
 * Since issue #804 rigc writes it too, over the closed chain, and the `ride`
 * build ends on the editor's `2136.228`: a rebuild is the file the editor
 * writes rather than one entry short of it.
 *
 * 🚨 **What the editor writes INTO those entries is its own measurement, and it
 * is the runtime's, not calculus'** (issue #560, measured on the same trip).
 * `PathConstraint`'s `constantSpeed` re-measure is a four-sample forward
 * difference per curve — its constants are `0.1875 = 3t²`, `0.09375 = 6t³` and
 * `(cx1 − x1) · 0.75 = 3t` at **t = 1/4**, accumulating four `Math.sqrt` terms —
 * and the editor's stored `lengths` are that same computation. A 4-sample chord
 * sum over the same control points reproduces the editor to every digit it
 * prints, on two rigs and two editor builds: `pathmodes` (closed, 4.3.26) came
 * back `[152.7006, 305.4012, 458.1019, 610.8025]` and `ride` (open, 4.3.23)
 * `[430.8389, 838.0142, 1127.736, …]`. It is a recomputation at **export** — the
 * inflated `.spine` project holds the imported numbers verbatim — so a path rig
 * is re-parameterised by the trip rather than corrupted by it.
 *
 * ⇒ **rigc emits that computation, not a sampler aimed at it** (issue #560).
 * `pathCurveLengths` in [`compile.ts`](compile.ts) measures with the core's
 * curve table (`curveLengthTable` in `src/core/constraints_path.ts`, issue
 * #1015), down to `Math.sqrt(dx * dx + dy * dy)` rather than `Math.hypot` and
 * `0.16666667` rather than `1 / 6`; `PS67`, `PS68` and `PS186` in `selftest.ts`
 * hold it there by requiring it to reproduce a real `PathConstraint.curves`
 * array **bit for bit** on the runtime's own posed chain. Measured after the change, all
 * seven entries of both editor exports above come back at the precision the
 * editor prints them.
 *
 * ⚠️ This paragraph used to point at a constant — `PATH_LENGTH_SAMPLES` — and ask
 * *how finely rigc should sample*. There is no such constant now, and the
 * question was the wrong one. The chord-sum reading above is true and it is not
 * sufficient: a 4-sample chord sum agrees with the forward difference to about
 * **nine significant digits**, which is *below* what float32 can hold — so no
 * editor export can tell the two apart, and that reading can only settle the
 * MODEL — and *above* rigc's six-decimal rounding, so the emitted file can. On
 * both rigs above the two spellings round apart on the **last** curve, where the
 * running total has accumulated most: `610.802519` against `610.802520`, and
 * `1127.735817` against `1127.735818`. So the editor is the evidence for what is
 * being computed and only the runtime is evidence for how.
 *
 * 📌 For the record of what the disagreement cost when it was found: the build
 * rigc **0.21.0** emitted for `pathmodes` sat a uniform **0.70 %** above the
 * editor's four numbers, and `check` read **4.9612 mean MAE** against 0.0000 on
 * the seven rigs of that run without a path. ⚠️ What decides whether that moves a
 * pixel is the POSITION mode, not the spacing mode: `pathmodes` is
 * `positionMode: fixed`, where an absolute `position` is compared against a total
 * that scaled, so the bone slides. Under `positionMode: percent` a uniform scale
 * cancels out of both the position and the spacing — `gallery/ride` is
 * percent/percent and every one of its 74 rendered frames came back **byte
 * identical** across this change, on an emitted array all three of whose numbers
 * moved. `A33_VERTEX_ATTACHMENT_GEOMETRY` asks only that the array strictly
 * increase, which both arrays do, and `diff` does not compare it at all.
 */
export interface SpinePathAttachment {
  type: 'path';
  /** See `SpineRegionAttachment.name`. No texture `path`: this type reads none. */
  name?: string;
  closed?: boolean;
  constantSpeed?: boolean;
  vertexCount: number;
  /** Unweighted x/y pairs, or the weighted run — same encoding as a mesh's. */
  vertices: number[];
  lengths: number[];
  color?: string;
}

export type SpineAttachment =
  | SpineRegionAttachment
  | SpineMeshAttachment
  | SpineLinkedMeshAttachment
  | SpineBoundingBoxAttachment
  | SpineClippingAttachment
  | SpinePathAttachment;

export type SpineTimelineKey = Record<string, unknown>;

/**
 * 4.3 puts every constraint type in ONE top-level `constraints` array and
 * branches on `type` (SkeletonJson.js:129-350). The 4.1-era per-type arrays
 * (`physics: [...]`, `ik: [...]`) are not read at all — the constraint vanishes
 * with no error, which is assertion A01.
 */
export type SpineConstraint = { type: string; name: string } & Record<string, unknown>;

export interface SpineSkeletonJson {
  skeleton: {
    spine: string;
    /**
     * The setup-pose bounding box — and since issue #907 that is what `build`
     * writes here, computed by rigc's core (`headerBoundsOf` in `compile.ts`);
     * it used to copy the stage. All four together or none of them: a rig spec
     * that declares no stage (`skeleton.width`/`height` stated `null` — see
     * `RigSkeletonHeader`) emits a header without any of them, which is what an
     * export of a skeleton whose bounds were never set carries (issue #578).
     *
     * ⚠️ Optional here because the *runtime* leaves them `undefined` when they
     * are absent, not 0. `SkeletonData` declares `x = 0 … height = 0`
     * (`SkeletonData.js:55-61`), and `SkeletonJson` then overwrites all four
     * unconditionally — `skeletonData.x = skeletonMap.x` (`SkeletonJson.js:70-73`,
     * no `getValue` default) — so an absent field lands as `undefined` on a
     * `SkeletonData` whose own `.d.ts` types it `number`. Anything reading these
     * back off a parsed skeleton guards for it; `validate.ts`'s `data.width || 0`
     * is why A14 and A19 were already right about a stage-less file.
     */
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    fps?: number;
    referenceScale?: number;
    images?: string;
    /** Nonessential, carried from `RigSkeletonHeader.audio` as stated — `null` included. */
    audio?: string | null;
  };
  bones: SpineBone[];
  slots: SpineSlot[];
  constraints?: SpineConstraint[];
  /**
   * Field order inside a skin entry is `readSkeletonData`'s reading order —
   * `bones`, then the five constraint lists, then `attachments` — and every one
   * of them but `name` and `attachments` is emitted only when the rig declared
   * it, so a spec that names no per-skin member emits exactly what it always did.
   */
  skins: Array<{
    name: string;
    /** Bone names this skin activates. Each one carries `skin: true`. */
    bones?: string[];
    ik?: string[];
    transform?: string[];
    path?: string[];
    physics?: string[];
    slider?: string[];
    attachments: Record<string, Record<string, SpineAttachment>>;
  }>;
  /**
   * Event definitions, keyed by name (`SkeletonJson.ts:451-464`). An object, not
   * an array — one of the **two** top-level collections in the format that are,
   * `animations` being the other.
   *
   * ⚠️ This sentence said "the one" until issue #535, and the collection it was
   * overlooking is where the defect that card is about lived. The distinction is
   * not cosmetic: the binary format addresses both of these by ORDINAL
   * (`SkeletonBinary`: `animations[readInt()]` for a slider's animation,
   * `events[readInt()]` for an event key), and an editor round trip was measured
   * to re-key every name-keyed object while returning the arrays it was taken
   * over in the order they were given. So a reference into either of these two
   * is a reference whose ordinal an editor can move.
   *
   * ✅ **`events` does not need what `animations` needed, and that is measured
   * rather than owed.** This comment said *unmeasured* until issue #539 carried
   * three of them through the editor on the same session's discriminator rigs:
   * `zebra, mike, alpha` came back keyed `alpha, mike, zebra`, and every firing
   * still resolved **by name** — `0.3 -> mike`, `0.6 -> alpha`, payloads intact.
   * So the editor re-keys `events` and repoints nothing, while the same re-key
   * of `animations` repoints every slider (#535). `animations` is emitted in the
   * editor's order for that reason (`compile.ts`'s `editorAnimationOrder`);
   * `events` is emitted in the order the rig spec declares them.
   *
   * ⚠️ Two more of this paragraph's claims were falsified by the same session,
   * and both stood here for a release because nothing re-read them (#544):
   *
   * - **The re-key is not in codepoint order.** It is natural and
   *   case-insensitive: `Turn, sweep, wave` came back `sweep, Turn, wave` and
   *   `turn10, turn2, zoom` came back `turn2, turn10, zoom` (#539). rigc emits
   *   `animations` in **that** comparator's order since issue #543, and since
   *   #728 the comparator itself is measured rather than quantified over —
   *   five stored round trips, folders and all — so only what those files leave
   *   open is refused by name. See `compile.ts`'s `editorNameOrder` and
   *   `refuseNamesTheEditorCouldKeyDifferently`. It emitted codepoint until
   *   #543, with the refusal widened to cover every pair codepoint could order
   *   differently; that refused both rigs above, which are the only two anybody
   *   had measured then, and it moved no byte to stop doing so.
   * - 🚨 **`skins` is NOT an array the editor leaves alone. It is the first one
   *   measured moved** (#541). A four-skin rig built `default, zulu, mike,
   *   alpha` came back `default, alpha, mike, zulu`: `default` is pinned first
   *   and the rest are re-sorted, and the deform timelines came back keyed
   *   `mike, zulu` rather than `zulu, mike` with it. `SkeletonBinary` addresses
   *   skins by ORDINAL — `skins[readInt()]` for an attachment timeline,
   *   `skins[skinIndex]` for a linked mesh — so this is #535 in the collection
   *   nobody had checked. rigc emits `default` first and the rest in that
   *   order since #541; see `compile.ts`'s `editorSkinOrder`.
   *
   *   ⚠️ **The two readings this replaces, kept because the second is the one
   *   that cost something.** #537's pull request called `skins` "measured
   *   preserved"; #544 corrected that to *unmeasured*, on the grounds that the
   *   arrays the round trip actually returned element for element were `bones`
   *   (30), `slots` (24) and `constraints` (3), that every rig in this tree
   *   declares exactly ONE skin, and that a one-element array comes back in
   *   order whatever the editor does with it. Both readings were reached by
   *   generalising from the three arrays that *were* measured — "an editor does
   *   not move arrays" — and the generalisation is what was false. #544 also
   *   said the measurement could not be taken, because the editor refused a
   *   four-skin rig on import without a word: that refusal was rigc's own
   *   harness discarding the editor's stderr, and the editor had named the
   *   cause all along.
   *
   * - ✅ **What round trip 6 added to the `constraints` line is TYPES, not
   *   order** (2026-09-16, Spine 4.3.26, eight rigs). The three that stood here
   *   were `gallery/look`'s, and they are two types: `yaw` and `tilt`
   *   (**slider**) and `whip` (**physics**). The trip carried a `transform`
   *   with its whole 4.3 `source` + `properties` map, a `path` with three
   *   non-default modes, another `physics` and another `slider`, and every one
   *   came back field for field — so the array is now measured over **four**
   *   of the format's types. `ik` is in none of the rigs anybody has
   *   round-tripped, which is why the count is four and not five.
   *
   *   ⚠️ **None of round 6's own constraint arrays can tell order preserved
   *   from a name sort, and reading them as if they could would be #537's
   *   mistake in a second collection.** The three rigs that carry constraints
   *   hold `aim, hold` (xform), `hold, knob` (physlider) and `ride` alone
   *   (pathmodes). All three came back in the order they were given — and all
   *   three were *already* in name order, so a re-sort and a preservation are
   *   the same picture there, exactly as a one-element array is for `skins`
   *   above. ⇒ The order claim still rests entirely on `gallery/look`, whose
   *   build order `yaw, tilt, whip` is **not** name order (`tilt < whip < yaw`)
   *   and which #539 read back unchanged. That one rig is load-bearing and
   *   nothing in this tree re-takes it.
   */
  events?: Record<string, SpineEvent>;
  animations: Record<
    string,
    {
      slots?: Record<string, Record<string, SpineTimelineKey[]>>;
      bones?: Record<string, Record<string, SpineTimelineKey[]>>;
      /**
       * `ik.<constraint> = keys[]` — the constraint IS the timeline, so there is
       * no timeline name between the two. Same for `transform`.
       */
      ik?: Record<string, SpineTimelineKey[]>;
      transform?: Record<string, SpineTimelineKey[]>;
      /** `path.<constraint>.<position|spacing|mix> = keys[]` — the physics shape. */
      path?: Record<string, Record<string, SpineTimelineKey[]>>;
      physics?: Record<string, Record<string, SpineTimelineKey[]>>;
      /** `slider.<constraint>.<time|mix> = keys[]`. */
      slider?: Record<string, Record<string, SpineTimelineKey[]>>;
      /** `attachments.<skin>.<slot>.<attachment>.<timeline> = keys[]` — four deep. */
      attachments?: Record<string, Record<string, Record<string, Record<string, SpineTimelineKey[]>>>>;
      /** Whole-animation timeline: no target name, one array per animation. */
      drawOrder?: SpineTimelineKey[];
      /** The other whole-animation timeline; same shape, same reason. */
      events?: SpineTimelineKey[];
    }
  >;
}

/** One entry of the emitted `skins` array — what `emitSkins` in `src/emit_spine.ts` writes per skin. */
export type SpineSkin = SpineSkeletonJson['skins'][number];

/** One animation of the emitted `animations` object — what `emitAnimations` in `src/emit_spine.ts` writes per animation. */
export type SpineAnimation = SpineSkeletonJson['animations'][string];

/** One entry of the emitted `events` map: the payload a firing inherits. */
export interface SpineEvent {
  int?: number;
  float?: number;
  string?: string;
  audio?: string;
  volume?: number;
  balance?: number;
}

