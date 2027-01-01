import type { SurveyMesh, SurveySkin, SurveySlider } from '../../deformstructure.ts';
import type { DialField } from './dial.ts';

// --- #969 the seam (spine-core's side of it is `src/deformmeasure.ts`'s) ---
//
// The survey poses a skeleton and reads four things off it; everything else it
// does is arithmetic over those readings and over the skeleton's structure. So
// the seam is those poses and readings, and there are two posers behind it:
// spine-core over the Spine skeleton (the survey as it always was, and
// `validate.ts`'s A39, which hands it the SkeletonData it round-tripped), and
// rigc's own core over the model document (`src/core/hooks.ts`, issue #969),
// which a build carries and `explain` hands in. Since issue #1019 the
// structure comes in the same two kinds, paired with the posers: spine-core's
// parse read by `runtimeSide` (`src/deformmeasure.ts`), and the model document read by
// `modelStructure` (`src/deformstructure.ts`) — so a build the core poses is
// surveyed without touching the runtime at all. The survey's record names which
// pair it used (`DeformSurvey.source`), and `tools/survey_hashes.ts` holds the
// two to one survey, byte for byte, on every corpus.

/** What one slot shows of a mesh at one pose, and at what alpha — `shownAt`'s reading. */
export interface ShownReading {
  /** The shown attachment's name, or `null` when the slot shows none. */
  shown: string | null;
  showsThisMesh: boolean;
  slotAlpha: number;
  attachmentAlpha: number;
  alpha: number;
}

/**
 * One posed skeleton as the survey reads it.
 *
 * ⚠️ spine-core's side is a live skeleton: `plain` empties the slot's deform
 * array for good and `withDeform` writes one and empties it again, exactly as
 * the survey always did — the survey reads `deformed` before `plain` on a pose
 * and never after, so the core's side, which holds no state, reads the same.
 */
export interface SurveyPose {
  /** The skin the skeleton wears, off the pose itself (`DeformKeyDraw.under`). */
  under(): string | null;
  shownAt(slotIndex: number, attachment: SurveyMesh): ShownReading;
  /** The mesh's world vertices with the slot's deform as posed. */
  deformed(slotIndex: number, attachment: SurveyMesh): Float32Array;
  /** The same bones with the slot's deform cleared. */
  plain(slotIndex: number, attachment: SurveyMesh): Float32Array;
  /** The same bones with `deform` written into the slot. */
  withDeform(slotIndex: number, attachment: SurveyMesh, deform: ArrayLike<number>): Float32Array;
  /**
   * The doubles those three are stored from — the slot's deform as posed,
   * cleared, or replaced — leaving the pose as it found it. The survey reads
   * the float32 rows; this is what measures the rows' source (`tools/survey_hashes.ts hooks`).
   */
  rows(slotIndex: number, attachment: SurveyMesh, deform: 'posed' | 'cleared' | ArrayLike<number>): number[];
}

/** One slider's dial, posed again and again (`planDial`'s probe, `poseDial`'s solve). */
export interface DialSession {
  /** Whether the slider has a driving bone — `false` on the bone-less form, whose dial is its time. */
  hasBone: boolean;
  /** The driving bone's setup value of `field`. */
  base(field: DialField): number;
  /** Posed with `field` at `candidate` (the slider's time when `field` is `null`): the property read, and `SliderPose.time`. */
  at(field: DialField | null, candidate: number): { read: number; applied: number };
  /** The pose the last `at` left. */
  pose(): SurveyPose;
}

/** The two ways the survey poses: a jump on a track, and a slider's dial. */
export interface SurveyPoser {
  track(skin: SurveySkin | null, animation: string, time: number): SurveyPose;
  /** `null` when the skeleton carries no such slider. */
  dial(skin: SurveySkin | null, slider: SurveySlider): DialSession | null;
}

/** One input write, after resolving the local driver field. A bone-less slider writes its time. */
export interface CombinedDialInput {
  slider: SurveySlider;
  field: DialField | null;
  value: number;
}

export interface CombinedSurveyPoser extends SurveyPoser {
  combination(skin: SurveySkin | null, inputs: readonly CombinedDialInput[]): { pose: SurveyPose; applied: ReadonlyMap<string, number> };
}
