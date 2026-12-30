import type { ArtFitBounds, ArtInput, AttachmentRef, MotionAmplitude, MotionBounds, MotionSchedule, OverBoundRequest } from '../meshquality.ts';
import type { CarrierPlant } from '../meshcarriers.ts';

// ---------------------------------------------------------------------------
// the input — §3, with what the contract left undefined defined here
// ---------------------------------------------------------------------------

/**
 * One build compared — the reference or a candidate. The contract's
 * revision 2 names three paths (`modelPath`, `skeletonPath`, `atlasPath`);
 * stage C1 takes the model document's TEXT instead, because the core poses the
 * document and nothing else (the Spine pair beside it is never read), and a
 * module under `src/` that opened paths would tie the call to a disk layout.
 */
export interface BuiltCandidate {
  /** Correction 1: the caller's identity for the build, unique within one call, echoed in its report. */
  id: string;
  /** The build's `skeleton.model.json`, as `build` wrote it. */
  model: string;
}

/** One attachment compared: its own art, threshold, frame and sample floors (correction 1, P9). */
export interface CompareAttachment {
  attachment: AttachmentRef;
  art: ArtInput;
  /** P4: the final acceptance threshold. Samples and the setup art fit are taken at it. */
  finalThreshold: 1;
  /** P9: the fewest art samples the attachment's local-deformation row is taken over. */
  minArtSamples: number;
  /** Regions, part-local drawing px, y down; each region's samples are those whose UV falls in its closed polygon. */
  regions: Array<{ name: string; polygon: Array<[number, number]>; minArtSamples: number }>;
}

/**
 * Everything `compareMeshesInMotion` reads. §3's interface, with three fields
 * it did not have, each one the agreed text requires an input for:
 * `motionRequired` (P6), `perFrame` (P7's opt-in), and `schedule` may be null
 * (P6: no motion supplied leaves `motion` null rather than an empty pass).
 */
export interface MotionComparisonInput {
  /** P8: the unreduced, independently gated source build. */
  reference: BuiltCandidate;
  candidates: BuiltCandidate[];
  attachments: CompareAttachment[];
  referenceArtFit: ArtFitBounds;
  candidateArtFit: ArtFitBounds;
  schedule: MotionSchedule | null;
  bounds: MotionBounds;
  motionRequired: boolean;
  perFrame: boolean;
  /**
   * Issue #1291: the motion amplitude the setup art fit's measurement reads — `MeshMeasureInput.motionAmplitude`, the
   * same shape and the same handling, handed to that measurement of every build and to nothing else (no frame, no
   * motion row and no acceptance reads it). Left out, it is not declared and the setup sections' `MQ_DEFORM_LOAD`
   * and `MQ_ALLOCATION_CONTRAST` are `not-measurable` naming it, as before the field existed; `null` declares it
   * absent; set, `MQ_DEFORM_LOAD` is measured on each build's setup section. `MQ_ALLOCATION_CONTRAST` stays
   * `not-measurable` there either way, naming `targets.maxBoundaryDeviation`: the comparison declares no deviation
   * bound and no reference hull. Anything that is not a `MotionAmplitude` in full is refused `COMPARE_INPUT_MISSING`
   * before any build is read, in the measurement's words. Echoed in `effective` when set, `null` included.
   */
  motionAmplitude?: MotionAmplitude | null;
  /**
   * Issue #1315: asks each candidate's report for where its motion rows broke — the samples over each declared
   * `MQ_LOCAL_DEFORMATION` bound (the attachment's row and each measured region's), each with the frame of its worst
   * value and the candidate's UV triangle that carries it, at most `maxSamples` per row, worst first, with the count
   * of all of them; and each candidate triangle's worst value of every declared motion row over the selection frames
   * (`triangles`: the over-bound triangles, or `all` with a reading). Nothing else moves: no row, verdict, acceptance
   * or byte of a report without it. Left out, not asked; anything that is not an `OverBoundRequest` in full — `null`
   * included, since asking for nothing is leaving the field out — is refused `COMPARE_INPUT_MISSING` naming the field,
   * before any build is read. Echoed in `effective` when set.
   */
  overBound?: OverBoundRequest;
}

/** The candidate list is supplied on each use; every other input is bound to the reference. */
export type MotionReferenceInput = Omit<MotionComparisonInput, 'candidates'>;

/** An opaque reference prepared by {@link prepareMotionReference}. Its data is held outside the returned object. */
export interface PreparedMotionReference { readonly kind: 'prepared-motion-reference/1' }

/**
 * Issue #1291's faults in carrying `motionAmplitude` into the setup measurement, for the `mesh-compare` suite's
 * negative controls: the amplitude not handed over; `null` handed over as the field left out; the field not validated
 * before the builds are read; `null` echoed for a field left out; and the load counted as a required row, so the
 * amplitude moves a verdict. `compareMeshesInMotion` plants none. Issue #1389 adds `'frame-physics-clock'`: every
 * build posed with the physics clock moved by the schedule's step itself, the walk before that issue
 * (`comparisonWalk`). Issue #1323 adds `CarrierPlant`
 * (`src/meshcarriers.ts`): a fault in resolving a sample's several carriers, planted in every `uvCarriers` the
 * comparison reads.
 */
export type ComparePlant =
  | 'amplitude-not-carried'
  | 'null-read-as-left-out'
  | 'amplitude-unvalidated'
  | 'echo-when-unset'
  | 'amplitude-gates-acceptance'
  | 'frame-physics-clock'
  | OverBoundPlant
  | CarrierPlant;

/**
 * Issue #1315's faults in `overBound`, for the `mesh-compare` suite's negative controls: a listed sample's triangle
 * taken from the reference's carrier rather than the candidate's; the samples listed in domain order rather than worst
 * first; the total counted off the listed samples; the per-triangle table read over every frame rather than the
 * selection's; the field echoed when left out; and the field not validated, so `null` and a malformed request pass.
 */
export type OverBoundPlant =
  | 'over-bound-reference-carrier'
  | 'over-bound-domain-order'
  | 'over-bound-total-is-listed'
  | 'over-bound-table-every-frame'
  | 'over-bound-echo-when-unset'
  | 'over-bound-unvalidated';
