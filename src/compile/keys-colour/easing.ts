import { f32 } from '../../core/float32.ts';
import type { EasingHandles } from '../../types.ts';

/**
 * Graph-view handles -> ABSOLUTE (time, value) control points.
 *
 * `Animation.setBezier` samples the cubic in the (time, value) plane, so the
 * normalised handles an editor shows are NOT what the JSON holds. Writing the
 * handles straight into the file loads without error and produces a different
 * curve.
 *
 * Four numbers PER VALUE CHANNEL, concatenated in channel order. A short array
 * multiplies `undefined` and yields a NaN curve, silently (case 6g).
 */
export function bezierForChannel(
  handles: EasingHandles,
  t1: number,
  t2: number,
  v1: number,
  v2: number,
): [number, number, number, number] {
  const [hx1, hy1, hx2, hy2] = handles;
  return [
    f32(t1 + (t2 - t1) * hx1),
    f32(v1 + (v2 - v1) * hy1),
    f32(t1 + (t2 - t1) * hx2),
    f32(v1 + (v2 - v1) * hy2),
  ];
}

/**
 * True when a key's value channels, AS EMITTED, equal the next key's — a hold.
 *
 * The comparison is on the values the file will hold (`f32`, each number's
 * float32), not on the authored numbers: two values that land on the same float
 * are one value in the file, and the file is what the runtime interpolates and what the editor
 * compares. A multi-channel key holds only when EVERY channel does — a `translate`
 * whose x moves and whose y does not is a moving key.
 */
function isHold(from: number[], to: number[]): boolean {
  return from.length === to.length && from.every((v, c) => f32(v) === f32(to[c]));
}

/**
 * The curve a NAMED easing emits between a key and the next: the bezier its
 * handles describe, or `stepped` when the segment is a hold.
 *
 * A curve over a flat segment draws nothing — the cubic runs from a value to the
 * same value — so the two encodings are one animation, and the editor writes the
 * second: its export rewrites a bezier on a hold as `"curve": "stepped"` (issue
 * #369; 14 keys on the nod example alone, every rendered frame byte-identical
 * either way). Emitting what the editor writes keeps `diff`'s
 * `animations.curve_kinds` from reporting a difference where the animation has
 * none — the same "one meaning, one file" rule under which an authored
 * `offset: 0` on a deform key and an absent one emit the same bytes.
 *
 * ⚠️ Only a NAMED easing takes this path; `rawCurve` does not. A raw `curve` is
 * the escape hatch that states the file's own numbers verbatim, and the editor's
 * own exports DO carry beziers over holds (18 keys across the reference corpus —
 * spineboy-pro, sack-pro, squash-and-stretch), so a transcription has to be able
 * to write one back. Rewriting those would make rigc unable to state what the
 * format holds, which is the blocker `rawCurve` exists to remove. An easing names
 * a SHAPE, and on a hold the editor's encoding of that shape is `stepped`.
 *
 * `hold` is a parameter because "as emitted" is not always `f32` of a number: an
 * rgba key emits a hex string and a deform key emits a run, and each site says
 * what its file value is.
 */
export function easingCurve(
  handles: EasingHandles,
  t1: number,
  t2: number,
  from: number[],
  to: number[],
  hold: boolean = isHold(from, to),
): number[] | 'stepped' {
  if (hold) return 'stepped';
  const curve: number[] = [];
  for (let c = 0; c < from.length; c++) curve.push(...bezierForChannel(handles, t1, t2, from[c], to[c]));
  return curve;
}
