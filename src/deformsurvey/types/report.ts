import type { DeformDialDispute, DeformDialTie, DeformReach } from './dial.ts';
import type { DeformFrameMeasure, DeformKeyMeasure } from './frame.ts';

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

/** Which poser a survey used (`DeformSurvey.source`). */
export type DeformSurveySource = 'spine-core' | 'model';
