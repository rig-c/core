// ---------------------------------------------------------------------------
// constraints — `root.constraints[]` (SkeletonJson.ts:144-369), the 4.3 shape
// ---------------------------------------------------------------------------

/**
 * 4.3 folds every constraint into ONE array with a `type` discriminator. The
 * 4.1/4.2 shape — top-level `ik`/`transform`/`path`/`physics` arrays — still
 * loads clean and the constraints simply vanish, which is `A01`.
 *
 * 🚨 An entry whose `type` matches no case is dropped with no error and no
 * `default:` branch (`:148-367`). rigc therefore refuses an unknown `type` by
 * name rather than passing it through.
 */
export interface RigConstraintCommon {
  name: string;
  /**
   * Default false → `skinRequired` (`:147`): the constraint does not run unless
   * the applied skin lists it under its own type (see `RigSkinEntry`). Half a
   * switch on its own, so rigc refuses the flag without a skin that activates it.
   */
  skin?: boolean;
}

/**
 * `ScaleYMode` (`ConstraintData.ts:37-45`), which an **ik** and a **physics**
 * constraint both carry under the JSON key `scaleY`.
 *
 * ⚠️ Resolved by `Utils.enumValue`, so only the first letter's case is free and
 * an unresolved name is assigned as `undefined` without a word — the hazard
 * `RIG_PATH_POSITION_MODES` is checked for, at a field that had no check at all.
 */
export const RIG_SCALE_Y_MODES = ['None', 'Uniform', 'Volume'] as const;

/** The three names, as a rig spec writes them. */
export type RigScaleYMode = 'none' | 'uniform' | 'volume' | 'None' | 'Uniform' | 'Volume';

/** `type: "ik"` (`:149-176`). `scaleY` is 4.3's replacement for 4.2's `uniform`. */
export interface RigIkConstraint extends RigConstraintCommon {
  type: 'ik';
  /**
   * One bone, or two where the second's parent is the first; resolved by
   * name, and a miss throws in the parser. Any other shape is refused by name
   * (issue #1205): the runtime applies nothing for three or more, and solves
   * a pair through the first bone's matrix from the second's local offset, so
   * a bone standing between them is left out of the triangle it solves.
   */
  bones: string[];
  target: string;
  /** `ConstraintData.ts:50`. Absent → `None`. */
  scaleY?: RigScaleYMode;
  /** Default 1. */
  mix?: number;
  /** Default 0. */
  softness?: number;
  /** Default true → `bendDirection = ±1`. */
  bendPositive?: boolean;
  /** Default false. */
  compress?: boolean;
  stretch?: boolean;
}

/**
 * One entry of a transform constraint's `properties` map: which source property
 * drives which target properties, and by how much (`:241`, `:521`).
 *
 * The `from` and `to` names are drawn from a fixed six — `rotate`, `x`, `y`,
 * `scaleX`, `scaleY`, `shearY` — and **anything else throws in the parser**.
 */
export interface RigTransformProperty {
  offset?: number;
  to: Record<string, RigTransformTo>;
}

/** One driven property of a `RigTransformProperty.to` map. */
export interface RigTransformTo {
  offset?: number;
  max?: number;
  scale?: number;
}

/** `type: "transform"` (`:177-268`) — rebuilt from scratch in 4.3. */
export interface RigTransformConstraint extends RigConstraintCommon {
  type: 'transform';
  bones: string[];
  /** 4.2 called this `target`. */
  source: string;
  localSource?: boolean;
  localTarget?: boolean;
  additive?: boolean;
  clamp?: boolean;
  /** `fromName -> { offset, to: { toName -> { offset, max, scale } } }`. */
  properties?: Record<string, RigTransformProperty>;
  /** The offsets array. Default 0 each. */
  rotation?: number;
  x?: number;
  y?: number;
  scaleX?: number;
  scaleY?: number;
  shearY?: number;
  /**
   * Default 1. ⚠️ Each mix is read **only if the matching `to` property was
   * declared** (`:259-264`), so a mix without its property is dead data.
   */
  mixRotate?: number;
  mixX?: number;
  /** Defaults to `mixX`. */
  mixY?: number;
  mixScaleX?: number;
  /** Defaults to `mixScaleX`. */
  mixScaleY?: number;
  mixShearY?: number;
}

/**
 * `type: "physics"` (`:301-339`), 4.2+.
 *
 * ⚠️ The five components all default to 0, so a constraint that names none of
 * them parses cleanly and does absolutely nothing — `A23`.
 */
export interface RigPhysicsConstraint extends RigConstraintCommon {
  type: 'physics';
  bone: string;
  /** The components. All zero = a constraint that parses and does nothing. */
  x?: number;
  y?: number;
  rotate?: number;
  scaleX?: number;
  shearX?: number;
  /**
   * 4.3; absent → `ScaleYMode.None`. Same field, same enum and same spelling as
   * `RigIkConstraint.scaleY`.
   *
   * 🚨 It was called `scaleYMode` from this file's first commit (c0e9944,
   * 2026-08-22) until issue #545, and the name was not a synonym — it was the
   * one key in this file that no code anywhere read.
   * `SkeletonJson.js:299` is `getValue(constraintMap, "scaleY", null)`, so the
   * emitter copied `scaleY`, an author writing TypeScript against this interface
   * got a type error on the key that works and silence on the key that does
   * nothing, and `scaleYMode` occurred exactly once in the whole tree: here.
   *
   * ⭐ The rename rather than teaching the emitter to read `scaleYMode`, and the
   * argument is not "the format's name wins" in the abstract — the tree had
   * already answered it four hundred lines above. `RigIkConstraint.scaleY`
   * carries the *same* `ScaleYMode` enum through the *same* `Utils.enumValue`
   * call under the *same* JSON key, and spells it `scaleY`. Teaching the emitter
   * the other name would have left one Spine enum with two rig-spec spellings
   * chosen by constraint type, which is a worse format than either name alone.
   */
  scaleY?: RigScaleYMode;
  /** Default 5000. */
  limit?: number;
  /** Default 60 → `step = 1/fps`. */
  fps?: number;
  /** Defaults: 0.5 / 100 / 0.85 / 1 / 0 / 0 / 1. */
  inertia?: number;
  strength?: number;
  damping?: number;
  /** Stored as `massInverse = 1/mass`, so 0 becomes Infinity — `A23`. */
  mass?: number;
  wind?: number;
  gravity?: number;
  mix?: number;
  inertiaGlobal?: boolean;
  strengthGlobal?: boolean;
  dampingGlobal?: boolean;
  massGlobal?: boolean;
  windGlobal?: boolean;
  gravityGlobal?: boolean;
  mixGlobal?: boolean;
}

/**
 * The three enums a path constraint chooses its model with, spelled as the
 * runtime's own enum members (`PathConstraintData.ts:77-87`).
 *
 * 🚨 They are checked, and this is one of the places where checking matters most:
 * `Utils.enumValue` is `type[name[0].toUpperCase() + name.slice(1)]`, so a name
 * outside the set resolves to **`undefined`** and is assigned without complaint.
 * The constraint then behaves as some *other* mode — an unknown `spacingMode`
 * fails the `=== Length` test and spaces bones as though `Fixed` had been asked
 * for; an unknown `rotateMode` is neither `Tangent` nor `ChainScale`, so bones
 * follow the path and never turn along it. Both load, both animate, neither is
 * what was written. Only the first letter's case is free, because that is exactly
 * what `enumValue` normalises.
 */
export const RIG_PATH_POSITION_MODES = ['Fixed', 'Percent'] as const;
export const RIG_PATH_SPACING_MODES = ['Length', 'Fixed', 'Percent', 'Proportional'] as const;
export const RIG_PATH_ROTATE_MODES = ['Tangent', 'Chain', 'ChainScale'] as const;

/** The six property names a slider or a transform constraint may read (`:241`, `:521`). */
export const RIG_FROM_PROPERTIES = ['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearY'] as const;

/**
 * `type: "path"` (`:269-300`).
 *
 * **When you need one:** anything that travels — a cart along a track, a fish
 * along a current, a chain of links wrapping a pulley. The constraint takes a
 * `RigPathAttachment` off `slot` and slides `bones` along it, so one `position`
 * key moves the whole train and the shape of the motion lives in the curve
 * rather than in the keys.
 *
 * ⚠️ `slot` must be a slot that carries a path attachment. `PathConstraint.update`
 * begins `if (!(attachment instanceof PathAttachment)) return` — so a constraint
 * aimed at a slot showing a region does nothing at all, with no error anywhere.
 * rigc refuses a slot that has no path attachment in any skin.
 */
export interface RigPathConstraint extends RigConstraintCommon {
  type: 'path';
  /** At least one, in the order they ride the path. Resolved by name. */
  bones: string[];
  /** The slot whose path attachment the bones follow. Required by the parser. */
  slot: string;
  /** Default `"Percent"`: `position` 0..1 along the path rather than in world units. */
  positionMode?: (typeof RIG_PATH_POSITION_MODES)[number] | 'fixed' | 'percent';
  /** Default `"Length"`: spacing measured in each bone's own length. */
  spacingMode?: (typeof RIG_PATH_SPACING_MODES)[number] | 'length' | 'fixed' | 'percent' | 'proportional';
  /** Default `"Tangent"`: each bone turns to the path's tangent where it sits. */
  rotateMode?: (typeof RIG_PATH_ROTATE_MODES)[number] | 'tangent' | 'chain' | 'chainScale';
  /** Default 0 → `offsetRotation`, degrees added after the path's own rotation. */
  rotation?: number;
  /** Default 0. Where the first bone sits: 0..1 under `Percent`, world units under `Fixed`. */
  position?: number;
  /** Default 0. Gap between bones, in the unit `spacingMode` chooses. */
  spacing?: number;
  /** Default 1. */
  mixRotate?: number;
  mixX?: number;
  /** Defaults to `mixX` (`:283`). */
  mixY?: number;
}

/**
 * `type: "slider"` (`:340-366`) — 4.3's own constraint, and the only one that
 * applies an **animation** rather than a transform.
 *
 * **When you need one:** a pose that has to be driven by a value instead of by
 * time — a dial that opens a door, a blend shape on a face, a suspension that
 * compresses as the wheel rises. `animation` is applied at a time the slider
 * chooses, `mix` is its authority, and everything that animation keys is under
 * its control while it is on.
 *
 * The time comes from one of two models and `bone` is the switch (`:350`):
 *
 * - **property-driven** — with a `bone`, the slider reads one transform
 *   `property` off it and maps it to a time: `time = to + (value - from) * scale`.
 *   This is the dial.
 * - **time-driven** — with no `bone`, `time` is the slider's own setup value and
 *   an `animations.<a>.slider.<name>.time` timeline keys it.
 *
 * ⚠️ `animation` is resolved in a **second pass** over the constraints array,
 * after the animations are read (`:495-507`), and a miss **throws**
 * `Slider animation not found`. It names an animation in the MOTION spec — the
 * one place a rig spec points across the file boundary, and the mirror of
 * `events`, where the rig declares a name the motion spec fires.
 */
export interface RigSliderConstraint extends RigConstraintCommon {
  type: 'slider';
  /** An animation the motion spec declares. Required: a miss throws in the parser. */
  animation: string;
  /** Default 1. The slider's authority over what its animation keys. */
  mix?: number;
  /** Default false. Add the animation to the current pose instead of overwriting it. */
  additive?: boolean;
  /**
   * Default false. Repeat past the animation's duration instead of holding the
   * last frame. ⚠️ With a `bone`, `loop` divides by the animation's duration
   * (`Slider.ts:63-64`), so looping a zero-length animation yields a NaN time.
   */
  loop?: boolean;
  /** The driving bone. Its presence switches the whole model — see above. */
  bone?: string;
  /** Which of the six transform properties to read. Required when `bone` is set. */
  property?: (typeof RIG_FROM_PROPERTIES)[number];
  /** Default 0. The property value that maps to time `to`. */
  from?: number;
  /** Default 0. The time `from` maps to. */
  to?: number;
  /** Default 1. Seconds of animation per unit of the property. */
  scale?: number;
  /** Default 0. Nonessential: the editor's top of the slider's range. */
  max?: number;
  /** Default false. Read the bone's local transform instead of its world one. */
  local?: boolean;
  /** The setup time, for the time-driven model. Read only when `bone` is absent. */
  time?: number;
}

export type RigConstraint =
  | RigIkConstraint
  | RigTransformConstraint
  | RigPathConstraint
  | RigPhysicsConstraint
  | RigSliderConstraint;

/** The five per-type constraint lists a skin entry can carry (`:386-429`). */
export const RIG_SKIN_CONSTRAINT_KEYS = ['ik', 'transform', 'path', 'physics', 'slider'] as const;

export type RigSkinConstraintKey = (typeof RIG_SKIN_CONSTRAINT_KEYS)[number];
