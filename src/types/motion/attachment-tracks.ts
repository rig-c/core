import type { DeformTransform } from '../../deformgen.ts';

/**
 * One key of a deform timeline
 * (`animations.<a>.attachments.<skin>.<slot>.<attachment>.deform`).
 *
 * 🚨 This is the only key in the format whose meaning depends on the object it
 * is attached to. The parser builds a zero-filled array as long as the
 * attachment's own deform array, copies this key's `vertices` into it starting at
 * `offset`, and leaves the rest alone — so a key is a **sparse edit of the setup
 * geometry**, and both the length of that array and the meaning of an index into
 * it come from the attachment (`SkeletonJson.ts`, the `deform` branch):
 *
 *   - **unweighted** attachment — the array is one `x, y` pair per VERTEX, and
 *     the parser adds the setup position back on load. The numbers here are
 *     therefore offsets from setup, in the slot bone's space.
 *   - **weighted** attachment — the array is one `x, y` pair per BONE INFLUENCE
 *     (`vertices.length / 3 * 2`), each in the bind space of that influence's
 *     bone. A vertex with three bones on it occupies three pairs.
 *
 * `offset` is an index into that array and works for both. `fromVertex` is
 * rigc's ergonomic form — a VERTEX index, which rigc translates — and it is
 * accepted only where the translation is honest: always on an unweighted
 * attachment, and on a weighted one only when every vertex the run covers has
 * exactly one bone influence. Anything else is refused by name rather than
 * emitted as a plausible-looking lie.
 */
export interface MotionDeformKey {
  /** Time in seconds. */
  t: number;
  /**
   * Where the run starts in the attachment's own deform array. Default 0.
   *
   * Any index the array holds, **odd ones included** (issue #576): the parser
   * copies at this index and does no pair arithmetic, so an odd start is what an
   * editor writes when it trims the leading numbers off a delta run.
   */
  offset?: number;
  /** The same start, given as a vertex index. Never together with `offset`. */
  fromVertex?: number;
  /**
   * The run: consecutive numbers written into the deform array from `offset` on,
   * `x, y` per array slot. Absent or `null` is the parser's own encoding for
   * "back to the setup pose" — the key with no edit.
   *
   * ⚠️ **An ODD count is legal and means something** (issue #576). Both readers
   * copy the run verbatim — `Utils.arrayCopy(vertices, 0, deform, offset,
   * vertices.length)` in `SkeletonJson`, a `for (let v = start; v < end; v++)`
   * fill in `SkeletonBinary` — so a run of three numbers moves one vertex in x
   * and y and the next in x alone, leaving that y at its setup value. Padding a
   * `0` to even it out is a different animation whenever that setup y is
   * non-zero, which is why the even-length rule that stood here could not be kept
   * as a convenience: it left one production export with no spelling in this
   * spec at all.
   */
  vertices?: number[] | null;
  /**
   * The run stated as a **model** instead, which the compiler evaluates over the
   * attachment's own setup geometry (`src/deformgen.ts`, issue #294).
   *
   * ⭐ The same move `generator` already made for geometry: a table of numbers is
   * the wrong way to say a deformation model. `gallery/portrait`'s held 12° yaw
   * is 160 hand-transcribed floats of one closed form, and none of them is a
   * judgement — so the spec states the model and the compiler states the
   * numbers.
   *
   * Never together with `vertices`, for the same reason `generator` and authored
   * geometry cannot sit on one attachment, and never with `offset` or
   * `fromVertex`: a transform covers **every** vertex, because a model applied
   * to part of an attachment leaves a step at the end of its run.
   */
  transform?: DeformTransform;
  ease?: string;
  /**
   * One channel, and it interpolates the deform FRACTION from 0 to 1 rather than
   * any value in `vertices` (`readCurve(..., 0, 1, 1)`). So a raw curve is 4
   * numbers whose value axis runs 0..1.
   */
  curve?: number[] | 'stepped';
}

/** One attachment's geometry keyed over time. */
export interface MotionDeformTrack {
  /** The skin the attachment lives in. Absent = `"default"`. */
  skin?: string;
  slot: string;
  /** The attachment's placeholder name inside that skin and slot. */
  attachment: string;
  keys: MotionDeformKey[];
}

/**
 * One key of a sequence timeline
 * (`animations.<a>.attachments.<skin>.<slot>.<attachment>.sequence`), which
 * picks the frame of an attachment's `sequence` block (see `RigSequence`).
 *
 * From the key's time on, the frame shown is `index` advanced by one every
 * `delay` seconds and folded back into the series by `mode` —
 * `SequenceTimeline.applyToSlot` (`Animation.js`):
 * `index + floor((time - keyTime) / delay + 0.00001)`, then per mode (`hold`
 * never advances; `once` stops on the last frame; `loop` wraps; `pingpong`
 * bounces; the three `Reverse` modes run from the last frame down). Before the
 * first key the frame is the attachment's `setup`.
 *
 * ⚠️ Three silences the compiler refuses, every one measured on spine-core
 * 4.3.13: a `mode` outside the seven loads as `hold`; a `delay` of 0 under an
 * advancing mode divides by zero and `Infinity | 0` is 0, so the frame never
 * moves; an `index` at or past the series' `count` is clamped to the last frame
 * and a fractional one is truncated (`1.5` showed frame 1).
 *
 * 🔑 Each field is optional in the FORMAT and none is invented here: `mode`
 * defaults to `"hold"` and `index` to 0 in the parser, and `delay` defaults to
 * the PREVIOUS key's delay (0 on the first) — so a key that omits it keeps its
 * neighbour's rate, and the compiler emits exactly the fields the spec states.
 */
export interface MotionSequenceKey {
  /** Time in seconds. */
  t: number;
  /** One of the seven `SEQUENCE_MODES`. Parser default `"hold"`. */
  mode?: string;
  /** The frame this key starts on, 0-based. Parser default 0. */
  index?: number;
  /** Seconds per frame. Parser default: the previous key's, 0 on the first. */
  delay?: number;
}

/** One attachment's frame keyed over time — the `deform` family's triple, a sequence's keys. */
export interface MotionSequenceTrack {
  /** The skin the attachment lives in. Absent = `"default"`. */
  skin?: string;
  slot: string;
  /** The attachment's placeholder name inside that skin and slot. */
  attachment: string;
  keys: MotionSequenceKey[];
}
