/**
 * How an animation is reached, which is the frame its keys are posed in (#407).
 *
 * ⭐ One per way in. An animation nothing applies has exactly one — the track —
 * and an animation two sliders apply has two, both measured, because a fold only
 * one dial can reach is still a fold.
 */
export interface DeformReach {
  /** `track` — played on track 0; `slider` — applied by the named constraint. */
  kind: 'track' | 'slider';
  /** The slider that applies it, or `null` on the track. */
  slider: string | null;
  /** The slider's driving bone. `null` on the track, and on a bone-less slider. */
  bone: string | null;
  /**
   * The transform property the slider reads off that bone, as a rig spec spells
   * it (`rotate`, `x`, `y`, `scaleX`, …), or `null` when there is no bone.
   *
   * 🚨 Off the **artifact** since issue #419 — spine-core's own `FromProperty`
   * subclass, which is what the parser built out of the rig spec's `property`
   * field. It used to be whichever local field the probe in `dials.ts` found first, and
   * float noise makes `rotation` move a world `sqrt(a² + c²)` reading, so every
   * world `scaleX` / `scaleY` / `shearY` slider was reported as `rotate`.
   */
  property: string | null;
  /**
   * The bone field the solve actually drives, when that is **not** the one
   * `property` names; `null` when they are the same, which is every rig that has
   * a plain parent.
   *
   * They come apart under `local: false`, where the reader goes through the world
   * transform: a `FromX` slider on a bone whose parent is at 90° reads a world x
   * that local `x` does not move at all and local `y` moves entirely.
   */
  drive: string | null;
  /** `SliderData.local` — whether the property is read local or world. */
  local: boolean;
  /** The clause the `DEFORM` block and A39's stats line print. */
  label: string;
}

/** The span of one animation's own `0..duration` a dial can select, in seconds. */
export interface DialSpan {
  lo: number;
  hi: number;
}

/**
 * A dial whose probe **tied** and whose artifact broke the tie (issue #419).
 *
 * 🔒 **Not a disagreement, and it must never be reported as one.** There is one
 * belief here, not two: the probe measured two fields moving the reading by the
 * same amount, named neither, and the skeleton's own reader said which of them
 * the author wrote. A `FromX` slider under `local: false` on a bone whose parent
 * is at 45° is exactly that, and it is legitimate geometry. So there is no second
 * answer, no second reach and nothing to compare — which is why this is a type of
 * its own and not a `verdict` field on the one below.
 */
export interface DeformDialTie {
  /** The slider whose dial this is. */
  slider: string;
  /** Its driving bone. */
  bone: string;
  /** The field the artifact named, which is therefore the one the survey drives. */
  drive: string;
  /** What one step of it moved the reading by. */
  driveResponse: number;
  /** The other fields inside `DIAL_PROBE_MARGIN` of it, and what each moved it by. */
  rivals: Array<{ field: string; response: number }>;
}

/**
 * A dial the artifact and the probe name **differently**, with the span each of
 * their answers can select (issues #419, #427).
 *
 * ⭐ Structured, and on the survey rather than only inside `DeformReach.label`,
 * because that label is prose only `explain` prints. A `build`-only run is the
 * loop an agent that cannot see the rig actually runs, and until this existed the
 * fact that rigc's two halves disagreed about which dial was turned reached that
 * run not at all.
 *
 * 🚨 **What the two reaches settle.** The property's name is not what makes this
 * survey trustworthy — the set of frames it poses is. So both answers are turned
 * into the span of the animation each can select, and `outside` is the part of
 * what was posed that the artifact's answer could not have reached. Measured
 * (issue #427): under a disagreement `driveReach` **always contains**
 * `statedReach`, because the driven field is the largest response the probe found
 * and a disagreement needs it to clear the artifact's field by
 * `DIAL_PROBE_MARGIN`. So the survey never poses fewer frames than the artifact's
 * answer would have, and `outside` is what the artifact's answer would have
 * MISSED — never what this one invented.
 */
export interface DeformDialDispute {
  /** The slider whose dial this is. */
  slider: string;
  /** Its driving bone. */
  bone: string;
  /**
   * The field the artifact names, rig-spec spelled — or the reader's class name
   * when it is one this file does not know.
   */
  stated: string;
  /** What one step of the artifact's field moves the reading by. */
  statedResponse: number | null;
  /**
   * The part of the animation's own `0..duration` the artifact's field can
   * select, or `null` when it can select none of it — and on the one reader
   * this file cannot name, where there is no field to probe.
   */
  statedReach: DialSpan | null;
  /** The field the survey drives, which is the one that measurably moves the reading. */
  drive: string;
  /** What one step of THAT moves the reading by. */
  driveResponse: number;
  /** The part of `0..duration` the drive can select, or `null` when it can select none. */
  driveReach: DialSpan | null;
  /**
   * The deform key times this survey posed through `drive` that no settable value
   * of the artifact's field reaches, in ascending order.
   *
   * ⭐ Empty is a **reading**, not an absence: it says both answers pose the same
   * frames, so the disagreement changed nothing about what was measured. A39
   * prints `outside:none` for it rather than omitting the field, because a
   * comparison that was made and came out equal must not look like one nobody
   * made.
   */
  outside: number[];
}

/**
 * What the slider's dial had to be set to for this key's time to be the one the
 * runtime applies — and whether it worked (issue #407).
 *
 * `null` on a track frame, where there is no dial and the time is the time.
 */
export interface DeformDial {
  /**
   * The property value the mapping inversion asks for.
   *
   * `Slider.update` computes `time = offset + (value − property.offset) · scale`
   * — `to`, `from` and `scale` in a rig spec — so this is that line solved for
   * `value`: `property.offset + (time − offset) / scale`. On a bone-less slider
   * the "value" IS the time and this is the time.
   */
  value: number;
  /**
   * What the driving bone's own LOCAL field was set to so that spine-core's
   * reader returns `value`. The same number under `local: true`, where the
   * reader is `source.rotation` and nothing intervenes; a different one under
   * `local: false`, where the reader goes through the world transform.
   */
  driven: number;
  /**
   * The drive the mapping asked for when it was past `DIAL_DRIVE_LIMIT` and the
   * bone was therefore stopped at the bound instead — `null` on every dial that
   * stayed inside it, which is every correct rig (issue #419).
   *
   * 🚨 The runaway made visible. Before #419 a world scale slider was solved
   * through `rotation`, whose response to it is float noise, and the drive ran to
   * 4.9e9 with nothing saying so. Now the ask is carried here, the bone is not
   * posed there, and the key is reported unreachable naming both numbers.
   */
  beyondLimit: number | null;
  /** `SliderPose.time` the runtime then computed, read off the posed skeleton. */
  applied: number;
  /** What `Slider.update` would have stored for this key's own time. */
  wanted: number;
  /**
   * `applied` is not `wanted`: **no dial value selects this key's time.**
   *
   * The reachable one, and it is not hypothetical: `FromRotate.value` ends
   * `if (value < 0) value += 360` over an `atan2`, so `[0, 360)` is the whole of
   * what a `rotate` slider reading a WORLD rotation can be driven to, and
   * everything the inversion asks for outside it arrives 360° away — below 0°
   * (issue #405) and at or above 360° (issue #417) alike. `Math.max(0, time)` is
   * the other.
   *
   * ⚠️ A key like that is measured — at the frame the runtime does land on, which
   * the report names — and then left OUT of the gate's counts, because the
   * geometry there belongs to some other time. Never silent: A39 puts it on the
   * stats line and the `DEFORM` block gives it a line of its own.
   */
  unreachable: boolean;
}

/**
 * The six local fields of a `BonePose` a `FromProperty` can be made to read.
 *
 * In `SkeletonJson.fromProperty`'s own order, and the property name a reach
 * reports is this list's entry rather than a second table: `rotation` is spelled
 * `rotate` in a rig spec and the rest are spelled as they are here.
 */
export const DIAL_FIELDS = ['rotation', 'x', 'y', 'scaleX', 'scaleY', 'shearY'] as const;
export type DialField = (typeof DIAL_FIELDS)[number];
