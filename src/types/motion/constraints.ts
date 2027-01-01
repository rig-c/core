/**
 * One physics constraint.
 *
 * Structure, so it could argue for the manifest — but every field here is a
 * tuning number for motion over time, so the starting-parameter table goes into
 * the motion spec. It lives with the keys it competes against.
 *
 * ⚠️ The component fields (`x`/`y`/`rotate`/`scaleX`/`shearX`) all default to 0,
 * which means a constraint that names none of them parses cleanly and does
 * absolutely nothing. That is assertion A23.
 */
export interface MotionPhysics {
  bone: string;
  x?: number;
  y?: number;
  rotate?: number;
  scaleX?: number;
  shearX?: number;
  inertia?: number;
  strength?: number;
  damping?: number;
  mass?: number;
  wind?: number;
  gravity?: number;
  mix?: number;
  fps?: number;
  limit?: number;
  note?: string;
}

/**
 * One key of an IK constraint's timeline (`animations.<a>.ik.<constraint>`).
 *
 * ⚠️ Every field is **optional and absolute**, and that pairing is the trap. The
 * parser reads each one with its own default per key
 * (`SkeletonJson.ts`: `mix` 1, `softness` 0, `bendPositive` true, `compress`
 * false, `stretch` false) — so a key that omits `softness` does not hold the
 * previous key's softness, it snaps to 0. rigc therefore refuses a track whose
 * keys do not all name the SAME set of fields: state the value on every key, or
 * on none of them.
 *
 * `mix` and `softness` are the timeline's two curve channels, in that order.
 * The three booleans are stepped by nature — nothing interpolates them.
 */
export interface MotionIkKey {
  /** Time in seconds. */
  t: number;
  /** 0..1: how much of the constrained rotation is applied. Parser default 1. */
  mix?: number;
  /** Distance from full reach at which the bones stop straightening. Default 0. */
  softness?: number;
  /** Two-bone IK bend direction. Default true. */
  bendPositive?: boolean;
  /** One-bone IK: scale the bone down to reach a close target. Default false. */
  compress?: boolean;
  /** Scale the bone up to reach a far target. Default false. */
  stretch?: boolean;
  /** Named easing from `easings`, or "stepped". Absent = linear. */
  ease?: string;
  /** The raw form: 4 absolute (time, value) numbers per channel — 8 here. */
  curve?: number[] | 'stepped';
}

/**
 * One IK constraint keyed over time.
 *
 * 4.3 writes this as `animations.<a>.ik.<constraint>` — **one unnamed timeline
 * per constraint**, so the constraint name is the only target there is and the
 * group carries no timeline name at all.
 */
export interface MotionIkTrack {
  /** An `ik` constraint the rig spec declares. */
  constraint: string;
  keys: MotionIkKey[];
}

/**
 * One key of a transform constraint's timeline
 * (`animations.<a>.transform.<constraint>`).
 *
 * Six mixes, six curve channels, in the order written here — which is the order
 * the parser reads them and therefore the order a curve array concatenates.
 * The same absent-means-default rule as `MotionIkKey` applies, with one extra
 * quirk: `mixY` defaults to **this key's own `mixX`**, not to 1.
 */
export interface MotionTransformKey {
  /** Time in seconds. */
  t: number;
  /** Parser default 1. */
  mixRotate?: number;
  /** Parser default 1. */
  mixX?: number;
  /** Parser default: the same key's `mixX`. */
  mixY?: number;
  /** Parser default 1. */
  mixScaleX?: number;
  /** Parser default 1. */
  mixScaleY?: number;
  /** Parser default 1. */
  mixShearY?: number;
  ease?: string;
  /** 4 absolute (time, value) numbers per channel — 24 here. */
  curve?: number[] | 'stepped';
}

/** One transform constraint keyed over time. Same shape rule as `MotionIkTrack`. */
export interface MotionTransformTrack {
  /** A `transform` constraint the rig spec declares. */
  constraint: string;
  keys: MotionTransformKey[];
}
