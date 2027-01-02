/**
 * Input and output shapes for rigc.
 *
 * Three inputs, one domain each:
 *   - the cut manifest, which owns measured geometry: crop, part offsets, part sizes, mask
 *     polygons, the state machine, anchors, the axis and the measured ceilings.
 *     Optional — a foreign skeleton has none;
 *   - the **rig spec** ([`src/rig.ts`](rig.ts), `spec: "rigc-rig/1"`), which owns
 *     skeleton structure: bones, slots, skins, constraints, invariants. Required.
 *     It replaced the three hard-coded archetype tables that used to be code;
 *   - the motion spec, which owns time: keys, named
 *     easings, groups, declared durations.
 *
 * Nothing else is an input, and the compiler never invents a value that is in
 * none of them.
 */
import type { DeformTransformReport } from './types/deform-report.ts';
import type { TurnCeiling } from './depth/ceiling.ts';
import type { MeshKind } from './mesh/geometry.ts';
import type { CompiledModel } from './model/records.ts';
import type { TrackDeriveReport } from './trackgen.ts';
import type { AlphaClipReport, CompiledImage, DroppedState, RigInfo } from './types/compile-metadata.ts';

export {
  MANIFEST_TYPES,
  MANIFEST_MESH_KINDS,
  MANIFEST_ENUMS,
  type FaceManifestMesh,
  type FaceManifestPart,
  type FaceManifest,
} from './types/manifest.ts';
export type {
  EasingHandles,
  MotionMemberValues,
  MotionKey,
  BoneProperty,
  PhysicsProperty,
  PathProperty,
  SliderProperty,
  MotionPhysics,
  MotionTrack,
  MotionValueKey,
  MotionValueTrack,
  MotionDrawOrderOffset,
  MotionDrawOrderKey,
  MotionEventKey,
  MotionIkKey,
  MotionIkTrack,
  MotionTransformKey,
  MotionTransformTrack,
  MotionDeformKey,
  MotionDeformTrack,
  MotionSequenceKey,
  MotionSequenceTrack,
  MotionAnimation,
  MotionSetupSlot,
  MotionSpec,
  MotionMix,
} from './types/motion.ts';
export type { AlphaClipReport, CompiledImage, DeformSliderCombination, DroppedState, RigInfo } from './types/compile-metadata.ts';

export type {
  SpineBone,
  SpineSlot,
  SpineRegionAttachment,
  SpineSequence,
  SpineMeshAttachment,
  SpineLinkedMeshAttachment,
  SpineBoundingBoxAttachment,
  SpineClippingAttachment,
  SpinePathAttachment,
  SpineAttachment,
  SpineTimelineKey,
  SpineConstraint,
  SpineSkeletonJson,
  SpineSkin,
  SpineAnimation,
  SpineEvent,
} from './types/spine.ts';
import type { SpineSkeletonJson } from './types/spine.ts';

// ---------------------------------------------------------------------------
// Compiler result
// ---------------------------------------------------------------------------

export interface CompileResult {
  /** Present only for generated clipping; does not alter emitted model/skeleton geometry. */
  alphaClips?: AlphaClipReport[];
  /**
   * The compiled model (`src/model.ts`): what the skeleton below was emitted
   * from. This cut fills its `bones` and `setupWorld`; every other field is
   * this result's own, carried by reference.
   */
  model: CompiledModel;
  /**
   * The Spine 4.3 skeleton: `emitSkeleton`'s value over `model` (issue #922),
   * the one call the assembly makes. `build` writes its text, and beside it
   * `modelDocument(model)` as `skeleton.model.json`.
   */
  skeleton: SpineSkeletonJson;
  skeletonText: string;
  atlasText: string;
  images: CompiledImage[];
  /**
   * Every page of an `--atlas-in` pack whose file is not the size the atlas
   * declares, in the pack's page order, each with `pageGridSaid`'s clause.
   * Empty on the loose and packing routes, and on a pack whose pages agree.
   */
  pageGrids: Array<{ page: string; said: string }>;
  /** States listed in the manifest whose PNG is not on disk. */
  droppedStates: DroppedState[];
  /**
   * Parts the manifest declares and the cut does not carry (`image: null`, no
   * states). Reported rather than swallowed: "the optional slots are optional" is
   * a claim about the emit path, so the emit path says out loud which ones it
   * left out.
   */
  absentParts: Array<{ slot: string; why: string }>;
  /** Declared durations, carried into the validator (rule 4). */
  declaredDurations: Record<string, number>;
  /** Bones that drive a mesh attachment: the slot bone plus its control bone. */
  meshBones: string[];
  /** Mesh slots emitted, with triangle counts — reported by `build`. */
  meshes: Array<{
    slot: string;
    kind: MeshKind | 'authored';
    attachments: string[];
    vertices: number;
    triangles: number;
    bones: string[];
    /**
     * Share of the part's own art the triangles cover, 0..1.
     *
     * Measured for every mesh that names an `image`, generated or authored: it is
     * a number between two things the compiler has in front of it — the emitted
     * triangles and the PNG — and it assumes nothing about how the vertices are
     * arranged (issue #277). Absent on a mesh with no `image`, which has nothing
     * to be measured against, and on a `ring` or `ribbon`, whose window size
     * comes from the spec rather than from art.
     */
    coverage?: number;
    /**
     * How far past the silhouette that mesh reaches, in the DRAWING's pixels —
     * the unit `CompiledImage.width` is in, and the one an author draws in.
     *
     * The distance is measured on the grid the part's alpha is read off, and on
     * a page that declares a `scale:` that grid is the page's texels, so it is
     * divided by the stated scale here (issue #762). It printed 8.00px on a
     * `scale: 0.5` page for a mesh that reaches 16.00px past the same drawing
     * on the page it was packed from. `pageScale` says when that happened.
     */
    overshoot?: number;
    /**
     * The `scale:` of the page the fit above was measured on, when it is not 1
     * (`CompiledImage.atlasScale`). Absent on a loose part and on a page at
     * scale 1, where the texel grid is the drawing's. Carried so the report can
     * say the figure was taken on a grid whose step is `1 / pageScale` pixels
     * of the drawing, which is the precision it has.
     */
    pageScale?: number;
    /**
     * Why `coverage` and `overshoot` are absent on a mesh that names an image:
     * its part sits on a packed page whose file is not the size the atlas
     * declares, and this is `pageGridSaid`'s clause for that page (issue #750).
     * The fit is a measurement between the triangles and the part's texels,
     * and the coordinates the atlas states do not locate those texels on such
     * a file, so the figure is withheld rather than taken off the wrong ones.
     */
    fitWithheld?: string;
    /**
     * Transparent pixels the traced outline encloses — inside the mesh, drawing
     * nothing. Only a `contour` has one: it is a property of the trace, and an
     * authored mesh was not traced.
     */
    holePixels?: number;
    /**
     * The soft region a `soft` block carried to its own bone, when one was
     * named — the mask, its digest, and how many vertices it reached.
     *
     * ⚠️ Separate from `depth` on purpose. It WAS a depth threshold and that
     * conflated two properties: the most prominent thing on a face is the nose,
     * and a nose does not wobble.
     */
    soft?: { mask: string; digest: string; bone: string; carried: number; ramped: number };
    /**
     * How a `segments` mesh's bones share its vertices — the figures `build`
     * and `explain` print under its line. Only `segments` has one: it is the
     * generator whose weights are the whole point, and every other generator's
     * weighting is fixed by its kind.
     */
    influence?: {
      /** Most bones any one vertex binds, and the mean over the mesh. */
      maxBones: number;
      meanBones: number;
      /** Vertices bound to exactly one bone. */
      singleBone: number;
      /** The bones some vertex binds, in the order `bones` names them. */
      bound: string[];
      /** The lattice: its cell, cells across and down, cells with art, cells kept, islands joined. */
      cell: number;
      cols: number;
      rows: number;
      artCells: number;
      keptCells: number;
      islands: number;
      /**
       * Present only when the mesh is weighted by an `influence` block (issue
       * #1415): the block as stated, how many vertices had more links in reach
       * than `max` — the vertices the cap dropped a link from — and the most
       * links in reach at any one vertex, which is the `max` that would drop none.
       */
      reach?: {
        radius: number;
        across: boolean;
        max: number;
        shape: 'linear' | 'smooth';
        capped: number;
        widest: number;
      };
    };
    /**
     * What a depth map put on this mesh's vertices, when one was named.
     *
     * The digest is over the levels rather than the file, so a re-encode of the
     * same sheet reports the same provenance; `range` is what was actually
     * sampled. Absent when no map was named — never zeroes, which would read as
     * "sampled and found flat".
     *
     * ⚠️ This comment sat above `soft` rather than above the field it describes
     * until issue #449 came to add to it, which is the same drift `CUR07` was
     * built for one file over — nothing derives a doc comment's neighbour.
     */
    depth?: {
      /** The sheet, as written in the spec. */
      image: string;
      /** First 16 hex of a sha256 over width, height and levels. */
      digest: string;
      near: 'white' | 'black';
      zScale: number;
      /** The stated curve, in full — `1 / 1 / 0` is the straight line. */
      tone: { gamma: number; contrast: number; bias: number };
      /** Least and greatest `z` over the mesh's vertices, in attachment units. */
      range: [number, number];
      /**
       * How many of the mesh's vertices took their depth from a texel **the
       * part image does not draw** (issue #449).
       *
       * ⚠️ Not what `range` says, and this is the field that exists because
       * `range` was claimed to say it. A map that is half background has
       * exactly as full a range as one that is all subject, because a
       * background level is a legitimate depth — so a full-frame sheet over a
       * cut-out part reports a healthy `[0, 223.97]` of 224 with 54 % of the
       * mesh reading background.
       *
       * A count and never a refusal: the same defect is already a named refusal
       * when the sheet's alpha is cut to the art, and a sheet that is opaque
       * everywhere is a statement rigc has no authority to guess away. Zero is
       * a real answer here rather than an absence — every mesh that names a
       * depth map also names an image, so the measurement is taken whenever
       * the image's texels can be located.
       *
       * `null` is the one case they cannot (issue #750): a part lifted off a
       * packed page whose file is not the size its atlas declares, where the
       * coordinates the atlas states are not where the part's texels are. The
       * count is withheld rather than taken off whatever sits there — a
       * number measured over the wrong pixels reads exactly like a right one.
       */
      undrawn: number | null;
      /** `pageGridSaid`'s clause for the page, exactly when `undrawn` is `null`. */
      unlocated?: string;
      /**
       * The turn this geometry takes on this sheet before a triangle reverses,
       * per axis and per direction — `src/depth.ts`'s `turnCeiling`.
       *
       * ⭐ It is what an author needs BEFORE writing a key, and the loop it
       * replaces is "pick an angle, build, read `A39`'s refusal, guess again".
       * A report and never a refusal: `A39` owns the refusal, from the artifact.
       */
      ceiling: TurnCeiling;
    };
  }>;
  /** Structural expectations handed to the validator. */
  rig: RigInfo;
  /** Physics constraints emitted, with the bone each one drives. */
  physics: Array<{ name: string; bone: string; components: string[]; mix: number; drivesMesh: boolean }>;
  /**
   * Deform keys that stated a `transform` instead of a run, one entry per key in
   * emit order — reported by `explain` (issue #294).
   *
   * ⭐ The report carries the offsets it **emitted**, not a second evaluation of
   * the same model, so the printed audit and the artifact cannot disagree — and
   * where the two are not one array, `expanded` carries the second (issue #389).
   * An empty array is the ordinary case: a spec whose deform keys are all
   * authored runs generated nothing to report.
   */
  deformTransforms: Array<
    DeformTransformReport & {
      animation: string;
      skin: string;
      slot: string;
      attachment: string;
      /** The key's own time, as emitted. */
      time: number;
      /**
       * The deform array actually written, when it is not `offsets` itself
       * (issue #389).
       *
       * Present only on a multi-influence attachment, where the model is
       * evaluated at setup **world** positions and `offsets` is therefore one
       * world displacement per vertex, while the array holds one `Mᵢ⁻¹ · D` pair
       * per bone INFLUENCE. Absent everywhere else, because there the two are
       * the same numbers and a second copy of them could only ever drift.
       */
      expanded?: number[];
    }
  >;
  /**
   * Group-track keys whose per-member values were **stated as a map** or
   * **derived from a model**, one entry per key in emit order — reported by
   * `explain` (issue #295).
   *
   * ⭐ Both spellings are here, and that is the point of the report rather than
   * an accident of it: what an author needs to see is the members' values *side
   * by side*, and whether they were transcribed or derived is one column of that
   * table. The values carried are the **emitted** ones, so the printed audit and
   * the artifact cannot disagree.
   */
  trackDerivations: Array<{
    animation: string;
    /** The group the track named, or the bone if a bone track stated a model. */
    target: string;
    /** `group` or `bone` — which field carried the target. */
    targetKind: 'group' | 'bone';
    property: string;
    /** The key's own time, as emitted for the FIRST member (before any `stagger`). */
    time: number;
    /** The authored key time, which is what the spec names. */
    authoredTime: number;
    /** Absent when the key stated a `v` map rather than a model. */
    model: TrackDeriveReport | null;
    /** Every member's emitted value, in member order. */
    members: Array<{ member: string; value: number[] | string | null }>;
  }>;
}
