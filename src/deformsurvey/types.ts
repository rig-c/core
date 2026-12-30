import type { SurveyMesh, SurveySkin, SurveySlider } from '../deformstructure.ts';

/** A quantity's worst triangle on one key, and which triangle it was. */
export interface DeformExtreme {
  triangle: number;
  value: number;
}

/** One reversed triangle, with everything A39's message names about it. */
export interface DeformReversal {
  triangle: number;
  ids: [number, number, number];
  before: number;
  after: number;
}

/**
 * What the slot is doing with this mesh at one key's own time (issue #401).
 *
 * ⭐ Read off the SAME posed skeleton the geometry came from, one key at a time,
 * so the two halves cannot disagree about which frame they describe.
 */
export interface DeformKeyDraw {
  /** The attachment the slot shows at that time, or `null` when it shows none. */
  shown: string | null;
  /**
   * Whether `shown` IS this timeline's mesh — compared the way spine-core
   * compares it (`Attachment.timelineAttachment`), so a linked mesh counts as
   * the mesh it links to. When this is false the runtime applies no deform to
   * this slot at all (`DeformTimeline.applyToSlot` returns early), which is why
   * the geometry below is the cleared pose and says nothing about the key.
   */
  showsThisMesh: boolean;
  /**
   * `slot.color.a × attachment.color.a` at that time — the product
   * [`src/render.ts`](../render.ts) tints a piece with, which is what decides
   * whether a texel lands. 0 when the slot shows something else, because then
   * none of this mesh is drawn.
   */
  alpha: number;
  /**
   * The skin the skeleton was **wearing** when all of the above was read, off
   * `Skeleton.skin` itself — the skin that holds this timeline's attachment
   * (issue #583) — or `null` when it wore none.
   *
   * ⭐ Read off the posed skeleton rather than passed in beside it, so it cannot
   * disagree with what was actually set. It is what makes `blank` a statement
   * about a pose instead of a verdict on the rig: "the slot shows nothing" and
   * "the slot shows nothing in the dress this mesh lives in" are different
   * claims, and only the second is measurable.
   */
  under: string | null;
  /**
   * Why this mesh puts no pixels on the screen at that time, in the words the
   * `DEFORM` block and A39's stats line both print — or `null` when it puts some
   * there and every figure below is gated normally.
   *
   * ⚠️ The bar is **exactly** 0 and nothing above it. At alpha 0.5 a reversed
   * triangle is plainly visible at half strength, and a floor above 0 would be
   * this repository picking a visibility policy, which is the thing an archetype
   * rule exists not to do.
   */
  blank: string | null;
}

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
 * What one deform timeline is doing to one attachment's geometry at **one posed
 * time**, whatever that time is.
 *
 * ⭐ A key and a between-keys probe (issue #403) are the same measurement taken
 * at two kinds of time, so they are one interface and one function
 * (`measurePosed`). Giving the span scan its own arithmetic would be the second
 * derivation this file's opening paragraph exists to forbid — the count A39
 * refuses on between two keys has to be the count it refuses on at one.
 */
export interface DeformFrameMeasure {
  /** Vertices in the attachment. */
  vertices: number;
  /**
   * How many of them this key moves at all, and the largest world displacement.
   *
   * `moved` counts an exact difference rather than one past an epsilon, and can:
   * both sides come off the same `computeWorldVertices` call with the same bones,
   * so a vertex the key does not touch is bit-identical on the two.
   */
  moved: number;
  maxDisplacement: number;
  maxDisplacementVertex: number;
  /** Triangles compared. `reversed` and `collapsed` are A39's own two counts. */
  triangles: number;
  reversed: DeformReversal[];
  collapsed: number;
  /** Triangles with no area at the cleared pose: no winding, no ratio, no stretch. */
  degenerate: number;
  /**
   * `after / before`, signed. **A negative ratio IS a reversal** — the sign is
   * the same fact `reversed` counts, which is why the two can never disagree.
   */
  areaRatioMin: DeformExtreme | null;
  areaRatioMax: DeformExtreme | null;
  /** Worst stretch and worst squash, over the triangles that have a map. */
  stretchMax: DeformExtreme | null;
  stretchMin: DeformExtreme | null;
  /** The dead band every count above was taken against, in px². */
  band: number;
  /** What the slot draws of this mesh at this time (issue #401). */
  draw: DeformKeyDraw;
  /** How the animation was reached, which is the frame this was posed in (#407). */
  reach: DeformReach;
  /** The dial that selected this time, or `null` on a track frame (#407). */
  dial: DeformDial | null;
}

/** What one deform key does to one attachment's geometry. */
export interface DeformKeyMeasure extends DeformFrameMeasure {
  animation: string;
  skin: string;
  slot: string;
  /** The attachment the timeline resolved to — the name A39's message carries. */
  attachment: string;
  /** The placeholder it sits behind in `skin`, which is what the spec wrote. */
  placeholder: string;
  /** Index into the timeline's own frames, which is the index A39's message names. */
  key: number;
  time: number;
}

/**
 * How the runtime gets from one deform key's geometry to the next one's.
 *
 * The three the format has, and what each does to the span scan in `spans.ts`:
 *
 * - `linear` — the interpolation fraction sweeps `[0, 1]` affinely in time, so a
 *   fraction the closed form names converts to a time exactly;
 * - `stepped` — the fraction is **0 for the whole span**: the runtime does not
 *   interpolate, it holds the earlier key's geometry. So the span introduces no
 *   geometry the key survey has not already measured — but it holds that
 *   geometry across times whose *alpha* differs from the key's, which is the
 *   same hole in another coat and is checked (`DW15`);
 * - `bezier` — the fraction is the stored curve, which spine-core evaluates as a
 *   **polyline** of ten points (`DeformTimeline.getCurvePercent`). The scan reads
 *   that polyline rather than the cubic, so it is exact about the thing the
 *   runtime actually does, overshoot past 0 or 1 included.
 */
export type DeformSpanCurve = 'linear' | 'stepped' | 'bezier';

/**
 * The interval between two consecutive deform keys, scanned (issue #403).
 *
 * ⚠️ A span is recorded whether or not anything was found, because "the scan ran
 * and said nothing" and "the scan did not run" are the two things a gate must
 * never print the same way.
 */
export interface DeformSpan {
  animation: string;
  skin: string;
  slot: string;
  attachment: string;
  placeholder: string;
  /** The frame its two keys were posed in, which is the frame it probes (#407). */
  reach: DeformReach;
  /** The two keys it lies between, by the index A39's own message uses. */
  fromKey: number;
  toKey: number;
  fromTime: number;
  toTime: number;
  curve: DeformSpanCurve;
  /** Triangles the closed form says reverse somewhere strictly inside the span. */
  predicted: number;
  /**
   * Times the closed form named and the scan then measured at, in probe order.
   * **Empty is the ordinary case** — a span nothing is predicted to fold in
   * costs no posed measurement at all.
   */
  probed: number[];
  /** The probe that found a reversal on a frame the mesh DRAWS, or `null`. */
  fold: { time: number; percent: number; measure: DeformFrameMeasure } | null;
  /**
   * Probes that found the predicted reversal at a time the mesh draws no pixels
   * — issue #401's exemption, applied at a time no key lands on, which is what
   * keeps this from refusing a rig that fades out *before* the fold.
   */
  notDrawn: number;
  /**
   * The closed form predicted a fold and no probe reproduced one.
   *
   * Not a failure — refusing on a prediction nothing measured would be the false
   * red this repository has paid for twice (issues #44, #262) — and not a
   * silence either: it is on A39's stats line, because the one case that reaches
   * it is a weighted mesh whose BONES move across the span, and that is a limit
   * a reader has to be able to see.
   */
  unconfirmed: boolean;
}

/** Every deform key in a skeleton, measured — and what was passed over. */
export interface DeformSurvey {
  keys: DeformKeyMeasure[];
  /** Deform timelines seen, whether or not any of them could be measured. */
  timelines: number;
  /** Slots the caller's `exempt` set held, quoted. */
  exempted: string[];
  /** Slots whose attachment has a vertex array and no triangles, quoted. */
  notAMesh: string[];
  /**
   * Triangle samples across every key that draws — one mesh's triangles counted
   * once per key. ⚠️ A key whose `draw.blank` is set is NOT in this figure: it
   * is the sample the gate ran, and the gate does not run on those.
   */
  trianglesMeasured: number;
  /** Triangles pinched onto zero, summed over the same keys. A real idiom, never a bar. */
  collapsed: number;
  /**
   * Keys in `keys` whose `draw.blank` is set — measured, then passed over
   * because the mesh draws no pixels at that time (issue #401).
   *
   * ⚠️ Carried rather than left implicit because an exemption nobody can see is
   * how a gate comes to look kept while checking nothing. Both consumers print
   * it: A39 on its stats line, the `DEFORM` block per key and in its rollup.
   */
  notDrawn: number;
  /** Reversed triangles found on those keys, which nothing gates. */
  notDrawnReversed: number;
  /**
   * Keys whose `dial.unreachable` is set — no value of the slider's driving bone
   * selects that key's time, so the frame posed is not the key's (issue #407).
   *
   * ⚠️ Out of `trianglesMeasured` for the same reason `notDrawn` is: those totals
   * are what the gate ran on, and the gate does not run on these.
   */
  notReachable: number;
  /** Reversed triangles found on those keys, which nothing gates. */
  notReachableReversed: number;
  /**
   * Spans not scanned because one of the two keys bounding them is unreachable.
   *
   * A scan that did not run and a scan that found nothing must never print the
   * same way, and the span list only holds the ones that ran.
   */
  spansNotScanned: number;
  /**
   * Every interval between two consecutive keys, scanned (issue #403).
   *
   * One entry per consecutive pair per timeline, including the pairs where
   * nothing was predicted — a scan that ran and found nothing has to be
   * distinguishable from a scan that never ran.
   */
  spans: DeformSpan[];
  /** Spans whose predicted fold was measured at a time the mesh draws. */
  spanFolds: number;
  /** Spans whose predicted fold landed only where the mesh draws nothing. */
  spansNotDrawn: number;
  /** Spans that predicted a fold no probe reproduced. See `DeformSpan.unconfirmed`. */
  spansUnconfirmed: number;
  /**
   * Extra posed measurements the span scan took — **the cost figure**, and 0 on
   * a rig the closed form flags nothing in, which is every green rig. `CUR`-style
   * accounting rather than a timing: a wall clock in a gate is not reproducible
   * and this is (`DW16`).
   */
  spanProbes: number;
  /**
   * Dials whose probe tied and whose artifact broke the tie, in the skeleton's
   * own constraint order (issue #419). Empty on every rig where it did not.
   */
  dialTies: DeformDialTie[];
  /**
   * Dials the artifact and the probe name differently, in the same order, each
   * carrying both answers, both reaches and the frames the artifact's answer
   * could not have posed (issues #419, #427).
   */
  dialDisputes: DeformDialDispute[];
  /**
   * Which poser the survey posed through, and why when it is not the one
   * asked for (issue #969): `model` — rigc's own core over the model document;
   * `spine-core` — the runtime over the Spine skeleton. Every other field is
   * the same survey whichever it was; `tools/survey_hashes.ts` holds that.
   */
  source: DeformSurveyRecord;
}

/** The survey's record of its poser (`DeformSurvey.source`). */
export interface DeformSurveyRecord {
  used: DeformSurveySource;
  why: string | null;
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

// --- #969 the seam (spine-core's side of it is `./deformmeasure.ts`'s) ---
//
// The survey poses a skeleton and reads four things off it; everything else it
// does is arithmetic over those readings and over the skeleton's structure. So
// the seam is those poses and readings, and there are two posers behind it:
// spine-core over the Spine skeleton (the survey as it always was, and
// `validate.ts`'s A39, which hands it the SkeletonData it round-tripped), and
// rigc's own core over the model document (`./core/hooks.ts`, issue #969),
// which a build carries and `explain` hands in. Since issue #1019 the
// structure comes in the same two kinds, paired with the posers: spine-core's
// parse read by `runtimeSide` (`./deformmeasure.ts`), and the model document read by
// `modelStructure` (`../deformstructure.ts`) — so a build the core poses is
// surveyed without touching the runtime at all. The survey's record names which
// pair it used (`DeformSurvey.source`), and `tools/survey_hashes.ts` holds the
// two to one survey, byte for byte, on every corpus.

/** Which poser a survey used (`DeformSurvey.source`). */
export type DeformSurveySource = 'spine-core' | 'model';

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
