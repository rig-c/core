import { CORE_INHERIT_MODES } from '../../src/core/index.ts';
import { BONE_TIMELINE_KINDS, SLOT_TIMELINE_KINDS } from '../../src/core/animation.ts';
import { TRANSFORM_PROPERTIES } from '../../src/core/constraints.ts';

/**
 * The stepped phase's census fields (issue #956), in the order its table
 * prints them: each component a physics constraint drives (above 0), a
 * component stated below 0 (off, though a negative `rotate` or `shearX` still
 * weighs the rotation), each setting stated other than the parser's value
 * (`PHYSICS_DEFAULTS`), each timeline kind keyed, the timeline that names no
 * constraint, a constraint resting at `mix` 0 or keyed to it, two constraints
 * on one bone, a physics bone below another physics bone, and a
 * skin-required one. Each a count of physics constraints (or timelines),
 * over the document.
 */
export const STEPPED_CENSUS_FIELDS = [
  'x', 'y', 'rotate', 'scaleX', 'shearX', 'componentNegative',
  'inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix', 'limit', 'fps',
  'timeline.inertia', 'timeline.strength', 'timeline.damping', 'timeline.mass', 'timeline.wind', 'timeline.gravity', 'timeline.mix', 'timeline.reset',
  'timeline.global', 'mixZero', 'sameBone', 'chain', 'skin',
] as const;
export type SteppedCensusField = (typeof STEPPED_CENSUS_FIELDS)[number];
export type SteppedCensusRow = Record<SteppedCensusField, number>;

/** One row's stepped run: its bones judged under `STEPPED_OPTIONS`, the `dt` both documents state, and the steps the walk takes between samples. */
export interface SteppedRow {
  verdict: BlockVerdict;
  why: string | null;
  /** The `options.dt` both documents carry. */
  dt: number | null;
  boneSamples: number;
  /** Per animation, the steps taken to reach each sample from the one before (the first from the reset at 0). */
  steps: Array<{ animation: string; counts: number[] }>;
  census: SteppedCensusRow;
}

/** The census's bone fields, in the order its table prints them. */
export const CENSUS_FIELDS = ['length', 'scaleX', 'scaleY', 'shearX', 'shearY', 'skinRequired', 'negativeScale', 'rotation360', 'reflectingParent'] as const;
export type CensusField = (typeof CENSUS_FIELDS)[number];

export interface CensusRow {
  bones: number;
  modes: Record<(typeof CORE_INHERIT_MODES)[number], number>;
  fields: Record<CensusField, number>;
}

/** The slots' census fields, in the order its table prints them — the header's list. */
export const SLOT_CENSUS_FIELDS = [
  'secondSkin', 'multiFilled', 'conflicting', 'nullSetup', 'unfilled', 'colour', 'colour6', 'dark', 'dark8', 'blendNormal', 'blendAdditive', 'blendMultiply', 'blendScreen',
  'nameDiffers', 'pathDiffers', 'region', 'mesh', 'linkedmesh', 'boundingbox', 'clipping', 'path', 'inactiveBone', 'sliderKeysSlot',
] as const;
export type SlotCensusField = (typeof SLOT_CENSUS_FIELDS)[number];
export type SlotCensusRow = Record<SlotCensusField, number> & { slots: number };

/**
 * The attachments' census fields (issue #931), each a count of slots shown at
 * setup, in the order its table prints them — the header's list.
 */
export const ATTACHMENT_CENSUS_FIELDS = [
  'weightedMesh', 'multiBoneMesh', 'skewedBinding', 'linkedMesh', 'trimmedRegion', 'scaledOrTurnedRegion', 'mirroredRegion', 'sequenceRegion', 'nullAtlas',
  'clipping', 'clipEnd', 'boundingbox', 'path',
] as const;
export type AttachmentCensusField = (typeof ATTACHMENT_CENSUS_FIELDS)[number];
export type AttachmentCensusRow = Record<AttachmentCensusField, number>;

/**
 * The constraints' census fields (issue #938), in the order its table prints
 * them: the ik and transform constraints and what they state, their
 * timelines, and the order effects — a constraint whose target or source is
 * a bone an earlier constraint moved or placed below one, and a bone a
 * world-space transform moved that a later constraint re-poses. Each a count
 * of constraints (or timelines), over the document.
 */
export const CONSTRAINT_CENSUS_FIELDS = [
  'ik', 'ik.oneBone', 'ik.twoBone', 'ik.mixPartial', 'ik.mixZero', 'ik.softness', 'ik.bendNegative', 'ik.compress', 'ik.stretch', 'ik.scaleYUniform', 'ik.scaleYVolume', 'ik.nonNormal', 'ik.nonUniformParent', 'ik.childOffsetY',
  'transform', ...TRANSFORM_PROPERTIES.map((p) => `transform.${p}`), 'transform.crossMapping', 'transform.localSource', 'transform.localTarget', 'transform.additive', 'transform.clamp',
  'transform.fromOffset', 'transform.toOffset', 'transform.toScale', 'transform.offsets', 'transform.mixNegative', 'transform.mixPartial', 'transform.nonNormal',
  'ik.timeline', 'ik.timelineBezier', 'ik.timelineFlags', 'ik.timelineMixPartial', 'ik.timelineSoftness', 'transform.timeline', 'transform.timelineBezier',
  'order.readsMoved', 'order.worldEditReposed', 'skin',
  'physics', 'physics.timeline',
  'slider', 'slider.boneLocal', 'slider.boneWorld', 'slider.boneless', 'slider.additive', 'slider.mixPartial', 'slider.loop', 'slider.keysBone', 'slider.keysSlot', 'slider.timeline',
  'later',
] as const;
export type ConstraintCensusField = (typeof CONSTRAINT_CENSUS_FIELDS)[number];
export type ConstraintCensusRow = Record<ConstraintCensusField, number>;

/**
 * The path constraints' census fields (issue #938, second cut), in the order
 * its table prints them: the constraints and every mode and setting the walk
 * reads, the curve each walks (open or closed, measured at constant speed or
 * off its stated `lengths`, weighted), a percent position beyond an open
 * path's ends (the walk's straight-line extension), which slot bone the
 * offset reads (brought up to date by an earlier constraint's ordering, or
 * the previous pose's), a slot showing no path at setup, and the three
 * timelines. Each a count of path constraints (or timelines), over the
 * document.
 */
export const PATH_CENSUS_FIELDS = [
  'path', 'path.oneBone', 'path.severalBones', 'path.positionFixed', 'path.positionPercent',
  'path.spacingLength', 'path.spacingFixed', 'path.spacingPercent', 'path.spacingProportional', 'path.spacingNegative',
  'path.tangent', 'path.chain', 'path.chainScale', 'path.offsetRotation', 'path.mixPartial', 'path.mixZero',
  'path.open', 'path.closed', 'path.constantSpeed', 'path.statedLengths', 'path.weighted', 'path.beyondEnds',
  'path.slotBoneEarlier', 'path.slotBonePrevious', 'path.noPathShown', 'path.afterConstraint',
  'path.timelinePosition', 'path.timelineSpacing', 'path.timelineMix', 'path.timelineBezier',
] as const;
export type PathCensusField = (typeof PATH_CENSUS_FIELDS)[number];
export type PathCensusRow = Record<PathCensusField, number>;

/** The blocks the core poses, each judged on its own, in the document's order. */
export const GATE_BLOCKS = [
  'setup.bones', 'setup.slots', 'setup.drawOrder', 'setup.attachments', 'setup.clips', 'setup.clipped', 'setup.uvs',
  'animations.bones', 'animations.slots', 'animations.drawOrder', 'animations.attachments', 'animations.clips', 'animations.clipped', 'animations.uvs', 'animations.events',
] as const;
export type GateBlock = (typeof GATE_BLOCKS)[number];

/**
 * The animations' census fields (issue #936), in the order its table prints
 * them: timelines of each bone and slot kind, keys by the curve that leaves
 * them (`linear`, `stepped`, `bezier`, for bones and for slots), the sample
 * times of the gate's options that fall before a timeline's first key and
 * after its last, a bone keyed by two timelines that pose one channel
 * (`translate` and `translatex`, …) — and, since issue #955, construct 4's
 * remainder per kind: deform timelines (weighted, on a path, on a clipping
 * polygon, played by a linked mesh; keys left by a Bézier or a hold; runs
 * that start past 0 or stop short; keys with no run; in a slider's
 * animation), sequence timelines (on a region; in a slider's animation),
 * draw-order timelines (keys restoring the setup order; in a slider's
 * animation), event timelines, and event keys or definitions stating a
 * payload.
 */
export const ANIMATION_CENSUS_FIELDS = [
  ...BONE_TIMELINE_KINDS.map((k) => `bone.${k}`),
  ...SLOT_TIMELINE_KINDS.map((k) => `slot.${k}`),
  'bone.linear', 'bone.stepped', 'bone.bezier', 'slot.linear', 'slot.stepped', 'slot.bezier',
  'beforeFirstKey', 'afterLastKey', 'overlappingBoneChannels',
  'deform', 'deformWeighted', 'deformPath', 'deformClipping', 'deformLinked', 'deformBezier', 'deformStepped', 'deformPartialRun', 'deformEmptyKey', 'deformSlider',
  'sequence', 'sequenceRegion', 'sequenceSlider', 'drawOrder', 'drawOrderEmpty', 'drawOrderSlider', 'events', 'eventPayload',
] as const;

/**
 * The block each field of construct 4's remainder (issue #955) is judged on:
 * a deform moves the attachments' vertices (a clipping polygon's the clips,
 * a walked path's the bones), a slider's deform, frame and order the setup's
 * as well; a sequence reaches the dump only through a region's corners.
 */
export const REMAINDER_CENSUS_BLOCKS: Readonly<Record<string, GateBlock>> = {
  deform: 'animations.attachments', deformWeighted: 'animations.attachments', deformPath: 'animations.bones', deformClipping: 'animations.clips', deformLinked: 'animations.attachments',
  deformBezier: 'animations.attachments', deformStepped: 'animations.attachments', deformPartialRun: 'animations.attachments', deformEmptyKey: 'animations.attachments', deformSlider: 'setup.attachments',
  sequence: 'animations.attachments', sequenceRegion: 'animations.attachments', sequenceSlider: 'setup.attachments',
  drawOrder: 'animations.drawOrder', drawOrderEmpty: 'animations.drawOrder', drawOrderSlider: 'setup.drawOrder', events: 'animations.events', eventPayload: 'animations.events',
};
export type AnimationCensusField = (typeof ANIMATION_CENSUS_FIELDS)[number];
export type AnimationCensusRow = Record<AnimationCensusField, number> & { animations: number };

/** One animation's verdict on each animation block. */
export interface AnimationVerdict {
  name: string;
  bones: BlockVerdict;
  slots: BlockVerdict;
  drawOrder: BlockVerdict;
  attachments: BlockVerdict;
  clips: BlockVerdict;
  clipped: BlockVerdict;
  uvs: BlockVerdict;
  events: BlockVerdict;
  /** The first difference, on a DIFF. */
  why: string | null;
}

export type GateVerdict = 'IDENTICAL' | 'SKIP' | 'DIFF' | 'REFUSED';
export type BlockVerdict = 'IDENTICAL' | 'SKIP' | 'DIFF';

export interface GateRow {
  name: string;
  verdict: GateVerdict;
  /** Why: the SKIP's constructs, the DIFF's first difference, the REFUSED's cause; null on IDENTICAL. */
  why: string | null;
  /** Each posed block's own verdict and why; null on a REFUSED row. */
  blocks: Record<GateBlock, { verdict: BlockVerdict; why: string | null; worst?: number }> | null;
  /** Bone-samples `compare` compared (the setup pose's bones, when carried). */
  boneSamples: number;
  /** Slot rows compared (the setup pose's slots, when carried). */
  slotRows: number;
  worstXy: number;
  worstM: number;
  census: CensusRow | null;
  slotCensus: SlotCensusRow | null;
  /** Per animation, each animation block's verdict; empty on a REFUSED row. */
  animations: AnimationVerdict[];
  animationCensus: AnimationCensusRow | null;
  /** Attachment rows and vertices compared (the setup pose's attachments and clips, when carried). */
  attachmentRows: number;
  vertices: number;
  attachmentCensus: AttachmentCensusRow | null;
  constraintCensus: ConstraintCensusRow | null;
  pathCensus: PathCensusRow | null;
  /** The stepped run (issue #956); absent on a REFUSED row. */
  stepped?: SteppedRow;
  /** What the spine-core dump draws under a clip (issue #964); absent on a REFUSED row. */
  clippedCensus?: ClippedCensusRow;
  /** What the drawn attachments' page UVs reach (issue #967); absent on a REFUSED row. */
  uvCensus?: UvCensusRow;
  /** One run per declared skin (issue #932) on a row declaring several; empty on a row declaring one or none, absent on a REFUSED row. */
  perSkin?: SkinRun[];
}

/**
 * One skin's run of a row declaring several (issue #932): both dumps under
 * `--skin <name>`, each posed block judged alone as the merged run's are, and
 * the stepped run under the same skin.
 */
export interface SkinRun {
  skin: string;
  verdict: BlockVerdict;
  /** The DIFF's first difference, or the SKIP's blocks; null on IDENTICAL. */
  why: string | null;
  blocks: Record<GateBlock, { verdict: BlockVerdict; why: string | null; worst?: number }>;
  /** Per animation, each animation block's verdict under this skin. */
  animations: AnimationVerdict[];
  stepped: SteppedRow;
}

/**
 * The clipping census's fields (issue #964), each a count of rows of the
 * spine-core dump's `clipped` blocks — the setup and every sample: a slot
 * drawn under a clip, one the clipper left whole (`clipped` 0), one it cut,
 * and one it cut away entirely (no triangle left).
 */
export const CLIPPED_CENSUS_FIELDS = ['drawn', 'whole', 'cut', 'gone'] as const;
export type ClippedCensusRow = Record<(typeof CLIPPED_CENSUS_FIELDS)[number], number>;

/**
 * The page UVs' census fields (issue #967), each a count of drawn rows — the
 * setup pose's and every sample's, as the core resolves them
 * (`drawnRegions` in `src/core/uvs.ts`): a region, a mesh, a linked mesh; a
 * region on the page at `rotate` 90, 180, 270 or another value; a trimmed one
 * (offsets other than 0 or an original size other than the kept one); one of
 * a series; one whose region name is not the attachment's (a `path`) — and
 * `pages`, the number of pages drawn from when it is two or more (0 on a row
 * drawing from one).
 */
export const UV_CENSUS_FIELDS = ['region', 'mesh', 'linkedmesh', 'rotate90', 'rotate180', 'rotate270', 'rotateOther', 'trimmed', 'sequence', 'pathDiffers', 'pages'] as const;
export type UvCensusRow = Record<(typeof UV_CENSUS_FIELDS)[number], number>;
