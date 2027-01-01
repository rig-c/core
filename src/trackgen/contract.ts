/** The kinds this module evaluates, in the order the docs list them. */
export const TRACK_DERIVE_KINDS = ['yaw', 'pitch'] as const;

export type TrackDeriveKind = (typeof TRACK_DERIVE_KINDS)[number];

/**
 * Which bone property each kind projects onto, and which setup coordinate it
 * reads.
 *
 * ⭐ **The property picks the projection.** A turn does two things to a part
 * sitting on a curved surface — it moves it, and it narrows it — and those are
 * two Spine timelines rather than two models. So the track's `property`, which
 * the author has already stated, says which half of the same turn this key is;
 * a property the kind has no projection onto is refused by name rather than
 * quietly driven by the wrong half.
 */
export const TRACK_DERIVE_PROJECTIONS: Record<
  TrackDeriveKind,
  { coordinate: 'x' | 'y'; shift: string; foreshorten: string }
> = {
  yaw: { coordinate: 'x', shift: 'translatex', foreshorten: 'scalex' },
  pitch: { coordinate: 'y', shift: 'translatey', foreshorten: 'scaley' },
};

/** One member, as the compiler resolved it against the rig. */
export interface TrackDeriveMember {
  /** The bone's name. */
  name: string;
  /** Its setup coordinate on the kind's driving axis, in its parent's space. */
  at: number;
}

/** One evaluated member row, for `explain` to print and a reviewer to check. */
export interface TrackDeriveMemberValue {
  member: string;
  /** The setup coordinate read off the rig, already relative to `about`. */
  at: number;
  /** The depth the spec stated for this member. */
  depth: number;
  /** The emitted value, quantised by the caller's rounder. */
  value: number;
}

/**
 * What one evaluation did.
 *
 * `stated` is the spec's own parameters, `derived` the scalars the closed form
 * got out of them, and `members` the per-member rows in member order — the
 * three things that let somebody re-derive a row by hand. The values are the
 * **emitted** ones, so the report and the artifact cannot disagree (the same
 * rule `DeformTransformReport` holds to, and issue #319's `DEFORM` block reads
 * that report rather than recomputing it).
 */
export interface TrackDeriveReport {
  kind: TrackDeriveKind;
  /** Which half of the turn this key is: the displacement or the foreshortening. */
  projection: 'shift' | 'foreshorten';
  /** The model as the spec states it. */
  stated: string;
  /** The closed form, written out. */
  formula: string;
  /** The scalars the closed form derived, e.g. `sin t = 0.207912`. */
  derived: string[];
  members: TrackDeriveMemberValue[];
}

/** The compiler's `onModelGrid` (1e-6, then float32), passed in so the quantiser stays in one place. */
export type Rounder = (n: number) => number;
