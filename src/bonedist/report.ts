export class BoneDistError extends Error {}

/** The scale one skeleton's positions are expressed in, and where it came from. */
export interface SkeletonSize {
  /** The root bone the positions are taken relative to. */
  root: string;
  /** Greatest root-to-bone distance in the setup pose, in the rig's own units. */
  size: number;
  /** The bone that set it — the report names it so the figure can be checked. */
  farthest: string | null;
  /**
   * Set when `size` came out 0 — every bone sits on the root, so there is no
   * length in the rig to divide by. Positions are then reported in **raw units**
   * and this says so, rather than a division by zero arriving as `Infinity`
   * three tables later.
   */
  degenerate: boolean;
}

/** The four quantities, for one bone pair in one frame. See boneDistConventions. */
export interface BoneDelta {
  position: number;
  rotation: number;
  scale: number;
  linear: number;
}

/** Every field of `BoneDelta`, so a caller cannot iterate three of the four. */
export const BONE_QUANTITIES = ['position', 'rotation', 'scale', 'linear'] as const;

export type BoneQuantity = (typeof BONE_QUANTITIES)[number];

/** A mean and a worst over frames, with the frame the worst landed on. */
export interface Extremes {
  mean: number;
  worst: number;
  worstFrame: number;
}

export interface BoneDistBone {
  candidate: string;
  reference: string;
  /** Frames this pair was compared over. */
  frames: number;
  position: Extremes;
  rotation: Extremes;
  scale: Extremes;
  linear: Extremes;
}

/** The worst single reading of one quantity, and where it was. */
export interface WorstReading {
  value: number;
  bone: string;
  frame: number;
}

export interface BoneDistAnimation {
  candidate: string;
  reference: string;
  fps: number;
  /** Frames compared — the shorter of the two sampled counts. */
  compared: number;
  candidateFrames: number;
  referenceFrames: number;
  candidateDuration: number;
  referenceDuration: number;
  bones: BoneDistBone[];
  /** The mean of the per-bone means, per quantity. */
  means: Record<BoneQuantity, number>;
  /** The single worst (bone, frame) reading, per quantity. */
  worst: Record<BoneQuantity, WorstReading>;
}

export interface BoneDistSide {
  skeleton: string;
  atlas: string;
  size: SkeletonSize;
  bones: number;
  animations: string[];
}

export interface BoneDistReport {
  spec: string;
  fps: number;
  candidate: BoneDistSide;
  reference: BoneDistSide;
  correspondence: {
    source: string;
    /** Pairs that resolved to a bone on both sides — what the figures are over. */
    pairs: number;
    /** Named on one side and absent on the other. Reported, never guessed at. */
    candidateUnmatched: string[];
    referenceUnpaired: string[];
    /** How the shots were paired: by the file's `animations`, or by name. */
    animations: 'declared' | 'by-name';
    candidateAnimationsUnmatched: string[];
    referenceAnimationsUnpaired: string[];
  };
  animations: BoneDistAnimation[];
  /** The worst reading of each quantity over every animation. */
  worst: Record<BoneQuantity, WorstReading & { animation: string }>;
  /** The conventions every figure above was measured under, verbatim. */
  conventions: string[];
}

export interface BoneDistOptions {
  candidateSkeleton: string;
  candidateAtlas: string;
  /**
   * Where the candidate's atlas pages are. Not read since issue #1042: no
   * figure here samples a pixel, so no page is opened, and a pair whose pages
   * are elsewhere measures the same. Kept optional so a caller that passes it
   * still compiles.
   */
  candidateAtlasDir?: string;
  referenceSkeleton: string;
  referenceAtlas: string;
  /** The reference's, as `candidateAtlasDir` — not read. */
  referenceAtlasDir?: string;
  /** A correspondence file path, or `identity`. */
  bones: string;
  fps?: number;
}
