import type { CompiledDocument, CoreBlendMode } from '../../core/index.ts';
import type { CorePathRecord } from '../../core/constraints_path.ts';
import type { CorePhysicsRecord, PhysicsTimelineKind } from '../../core/constraints_physics.ts';
import type { CoreSliderRecord } from '../../core/constraints_slider.ts';
import type { RuntimeCurve } from '../curves.ts';
import type { RuntimeFeature, RuntimeMissing } from './refusals.ts';

/** What a consumer states at load. */
export interface RuntimeOptions {
  /** Constructs that move no pose, posed as absent on request. `events` is the only one. */
  readonly ignore?: readonly 'events'[];
}

/**
 * What a control passes in place of a part of the load (the selftest's
 * `runtime-poser` suite); nothing else passes one. Each acts at load only, so
 * a pose runs the same code with or without one.
 */
export interface RuntimePlant {
  /** Added to one bone's setup local value: the planted perturbation. */
  readonly setupNudge?: { readonly bone: string; readonly field: number; readonly delta: number };
  /** A weighted binding's bone index rewritten: the wrong-index plant. */
  readonly bindingIndex?: (index: number, bones: number) => number;
  /** Refusals let through, the construct posed as if absent: the smuggling plant. */
  readonly admit?: readonly RuntimeFeature[];
  /** The update order's scratch sized by the bone count instead of the longest target list: the short-buffer plant. */
  readonly scratchByBones?: boolean;
  /** Wrong-skin source selected by a control, never by a consumer. */
  readonly attachmentSkin?: string;
  /** Drops a key at zero on a wrap, the event boundary plant. */
  readonly eventWrapOffByOne?: boolean;
  /** The old restore behavior, which repeats keys up to the restored time. */
  readonly restoreEventsFromStart?: boolean;
  /** Omit deform / multiply offsets by weights too early / omit path / ignore physics scope: negative controls only. */
  readonly omitPhysics?: boolean;
  readonly sliderAsTrack?: boolean;
  readonly omitDeform?: boolean;
  readonly deformAfterWeights?: boolean;
  readonly omitPath?: boolean;
  readonly ignorePhysicsScope?: boolean;
  readonly omitDrawOrder?: boolean;
  readonly omitDarkColour?: boolean;
  /** Omit local-source/target transforms at load, to prove the stage-six gate. */
  readonly omitLocalTransform?: boolean;
  /** Omit world transforms with parented no-scale targets, to prove stage seven. */
  readonly omitNoScaleWorldTransform?: boolean;
  /** Omit additive transforms at load, to prove stage eight. */
  readonly omitAdditiveTransform?: boolean;
}

/**
 * One record a slot can show, resolved at load: the row's name and path (the
 * oracle's `shownRow`), how it draws, its bone, where its world vertices go in
 * a pose's buffer and the numbers they are computed from — a region's four
 * corners before the bone (`regionCorners`' local half, the same operations),
 * an unweighted mesh's coordinates through `Math.fround`, a weighted mesh's
 * bindings (bone index, float32 coordinates, float32 weight) in their order.
 */
export interface RuntimeAttachment {
  /** Source topology resolved at load for models containing clipping. */
  readonly clipTopology?: { readonly triangles: Int32Array; readonly uvs: Float64Array };
  /** Clip polygon metadata, resolved once with the attachment. */
  readonly clip?: { readonly end: string | null; readonly inverse: boolean; readonly convex: boolean };
  /** Source timeline identity, including linked-mesh inheritance, resolved once. */
  readonly timeline: string | null;
  readonly deformOffset: number;
  readonly deformCount: number;
  readonly slot: number;
  readonly name: string;
  /** Exact resolved source table identity; display names need not be unique. */
  readonly skin: string;
  readonly placeholder: string;
  readonly path: string | null;
  readonly draw: number;
  readonly bone: number;
  /** Offset into `RuntimePose.vertices`, and how many numbers (two per vertex). */
  readonly offset: number;
  readonly count: number;
  readonly local: Float64Array;
  readonly bindingCounts: Int32Array;
  readonly bindingBones: Int32Array;
  readonly bindingX: Float64Array;
  readonly bindingY: Float64Array;
  readonly bindingWeights: Float64Array;
}

/** One slot: its bone, whether its timelines apply, what it shows at setup (an attachment index or −1), its colours and blend. */
export interface RuntimeSlot {
  readonly name: string;
  readonly bone: number;
  readonly live: boolean;
  readonly setupAttachment: number;
  readonly light: Float64Array;
  readonly dark: Float64Array | null;
  readonly blend: CoreBlendMode;
}

/** An ik constraint as the plan runs it. */
export interface RuntimeIk {
  readonly kind: 'ik';
  readonly name: string;
  readonly index: number;
  readonly applied: boolean;
  readonly bones: Int32Array;
  readonly target: number;
  readonly scaleY: number;
  readonly mix: number;
  readonly softness: number;
  readonly flags: number;
}

/** An absolute or additive transform constraint as the plan runs it: each source property's offset and its targets'. */
export interface RuntimeTransform {
  readonly kind: 'transform';
  readonly name: string;
  readonly index: number;
  readonly applied: boolean;
  readonly bones: Int32Array;
  readonly source: number;
  readonly fromProperty: Int32Array;
  readonly fromOffset: Float64Array;
  readonly toStart: Int32Array;
  readonly toEnd: Int32Array;
  readonly toProperty: Int32Array;
  readonly toOffset: Float64Array;
  readonly toScale: Float64Array;
  readonly toMax: Float64Array;
  /** The constraint's offsets and its setup mixes, by `TRANSFORM_PROPERTIES` index. */
  readonly offsets: Float64Array;
  readonly mixes: Float64Array;
  readonly clamp: boolean;
  readonly localSource: boolean;
  readonly localTarget: boolean;
  readonly additive: boolean;
}

export interface RuntimePhysics {
  readonly kind: 'physics';
  readonly name: string;
  readonly index: number;
  readonly applied: boolean;
  readonly bones: Int32Array;
  readonly setup: CorePhysicsRecord;
}

export interface RuntimeSlider {
  readonly kind: 'slider';
  readonly name: string;
  readonly index: number;
  readonly applied: boolean;
  readonly bones: Int32Array;
  readonly bone: number;
  readonly property: number;
  readonly setup: CoreSliderRecord;
  /** Resolved after every animation is compiled. Never a track. */
  animation: RuntimeAnimation;
}

export interface RuntimePath {
  readonly kind: 'path';
  readonly name: string;
  readonly index: number;
  readonly applied: boolean;
  readonly bones: Int32Array;
  readonly slot: number;
  readonly slotBone: number;
  /** Setup path attachment index into `model.attachments`, or −1 when the slot shows no path. */
  attachment: number;
  /** Number of vertex coordinates (`2 * vertexCount`) in the setup path attachment. */
  pathVertices: number;
  readonly closed: boolean;
  readonly constantSpeed: boolean;
  readonly lengths: Float64Array;
  readonly positionMode: number;
  readonly spacingMode: number;
  readonly rotateMode: number;
  readonly offsetRotation: number;
  readonly position: number;
  readonly spacing: number;
  readonly mixRotate: number;
  readonly mixX: number;
  readonly mixY: number;
  /** Constraint index whose `before` or `after` state sets the slot bone's determinant sign (`slotBonePlan`), or −1. */
  readonly slotEventAt: number;
  readonly slotEventAfter: boolean;
  readonly setup: CorePathRecord;
}

export interface RuntimePhysicsTimeline {
  readonly kind: PhysicsTimelineKind;
  readonly targets: Int32Array;
  readonly curve: RuntimeCurve;
  readonly cursor: number;
}
export interface RuntimeSliderTimeline {
  readonly time: RuntimeCurve | null;
  readonly mix: RuntimeCurve | null;
  readonly timeCursor: number;
  readonly mixCursor: number;
}
export interface RuntimePathTimeline {
  readonly position: RuntimeCurve | null;
  readonly spacing: RuntimeCurve | null;
  readonly mix: RuntimeCurve | null;
  readonly positionCursor: number;
  readonly spacingCursor: number;
  readonly mixCursor: number;
}
export type RuntimeConstraint = RuntimeIk | RuntimeTransform | RuntimePhysics | RuntimeSlider | RuntimePath;

/** A bone timeline: the bone, its curve, and per channel the local field it writes and whether it multiplies the setup value (scale) or adds to it. */
export interface RuntimeBoneTimeline {
  readonly bone: number;
  readonly curve: RuntimeCurve;
  readonly cursor: number;
  readonly fields: Int32Array;
  readonly multiply: Uint8Array;
}

/** A slot timeline: an attachment timeline (each key's attachment index, −1 nothing) or a colour timeline (each channel's index into the light or dark colour). */
export interface RuntimeSlotTimeline {
  readonly slot: number;
  readonly curve: RuntimeCurve;
  readonly cursor: number;
  readonly attachments: Int32Array | null;
  readonly channels: Int32Array | null;
}

/** A constraint timeline: its constraint's index in the plan, its curve, and an ik key's flags. */
export interface RuntimeConstraintTimeline {
  readonly constraint: number;
  readonly curve: RuntimeCurve;
  readonly cursor: number;
  readonly flags: Uint8Array | null;
}

/** One immutable event delivery, reused by every pose of this model. */
export interface RuntimeEvent {
  readonly name: string;
  readonly time: number;
  readonly int: number;
  readonly float: number;
  readonly string: string;
  readonly volume: number;
  readonly balance: number;
}

/** One source record's deform, its held arrays by key, matched after attachment switches. */
export interface RuntimeDeformTimeline {
  readonly identity: string;
  readonly curve: RuntimeCurve;
  readonly cursor: number;
  readonly held: Float64Array;
  readonly count: number;
}

/** An animation's draw-order timeline: each key's slot-index permutation of `slots.length` (`orderOf` in `src/core/draw_order.ts`), expanded once at load. */
export interface RuntimeDrawOrderTimeline {
  readonly curve: RuntimeCurve;
  readonly cursor: number;
  readonly orders: Int32Array;
}

/** One covered animation, compiled. */
export interface RuntimeAnimation {
  readonly name: string;
  readonly duration: number;
  readonly bones: readonly RuntimeBoneTimeline[];
  /** Every authored target in order; sliders compose duplicates that tracks discard. */
  readonly sliderBones: readonly RuntimeBoneTimeline[];
  readonly deforms: readonly RuntimeDeformTimeline[];
  readonly physics: readonly RuntimePhysicsTimeline[];
  readonly sliders: ReadonlyArray<RuntimeSliderTimeline | null>;
  readonly paths: ReadonlyArray<RuntimePathTimeline | null>;
  readonly slots: readonly RuntimeSlotTimeline[];
  readonly drawOrder: RuntimeDrawOrderTimeline | null;
  /** Per constraint of the plan, its timeline in this animation or `null`. */
  readonly constraints: ReadonlyArray<RuntimeConstraintTimeline | null>;
  /** How many key cursors a pose keeps for it. */
  readonly cursors: number;
  /** Number of authored event keys (including an explicitly muted diagnostic). */
  readonly events: number;
  readonly eventKeys: readonly RuntimeEvent[];
}

/** The compiled model a pose is made of (`compileRuntime`). Read-only once built. */
export interface RuntimeModel {
  /** Control-only boundary defect; fixed at load. */
  readonly omitDeform: boolean;
  readonly deformAfterWeights: boolean;
  readonly omitPhysics: boolean;
  readonly sliderAsTrack: boolean;
  readonly omitPath: boolean;
  readonly ignorePhysicsScope: boolean;
  readonly omitDrawOrder: boolean;
  readonly omitDarkColour: boolean;
  readonly hasPath: boolean;
  readonly maxPathSpaces: number;
  readonly maxPathVertices: number;
  readonly deformCount: number;
  readonly eventWrapOffByOne: boolean;
  readonly restoreEventsFromStart: boolean;
  readonly doc: CompiledDocument;
  readonly boneNames: readonly string[];
  readonly parents: Int32Array;
  readonly modes: Uint8Array;
  readonly active: Uint8Array;
  readonly lengths: Float64Array;
  /** Every bone's setup local values, `LOCALS` per bone. */
  readonly setup: Float64Array;
  /** Each bone's subtree, itself first, ascending: `subtrees[subtreeStart[b] … subtreeStart[b + 1])`. */
  readonly subtreeStart: Int32Array;
  readonly subtrees: Int32Array;
  readonly slots: readonly RuntimeSlot[];
  readonly attachments: readonly RuntimeAttachment[];
  readonly vertexCount: number;
  readonly constraints: readonly RuntimeConstraint[];
  readonly animations: ReadonlyMap<string, RuntimeAnimation>;
  /** The animations refused, in the document's order, each with what it misses. */
  readonly refused: ReadonlyArray<{ readonly animation: string; readonly missing: readonly RuntimeMissing[] }>;
  /** The most key cursors any covered animation needs. */
  readonly cursors: number;
  /**
   * How many bones one constraint can change at once: the longest target list,
   * and never less than the bone count. A transform constraint may name a bone
   * more than once (`readConstraintRecord` reads the list as written, and the
   * oracle applies each entry in turn), so the list, not the skeleton, bounds it.
   */
  readonly scratch: number;
  /** A covered animation by name; a refused one throws its `RuntimeRefusal`, an unknown one a `RuntimeInputError`. */
  animation(name: string): RuntimeAnimation;
}
