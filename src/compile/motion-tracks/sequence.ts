import { CompileError } from '../../errors.ts';
import type { ModelKey, SkinTableEntry } from '../../model.ts';
import type { MotionSequenceTrack } from '../../types.ts';
import { checkKeyTime } from '../keys-colour.ts';
import { trackFloat, trackTime, type RefuseKeyOrder } from './key.ts';

/**
 * One sequence timeline — `animations.<a>.attachments.<skin>.<slot>.<attachment>.sequence`
 * — keyed on an attachment that carries a numbered series (issue #729).
 *
 * The key's own shape (`mode` among the seven, a whole `index`, a delay the
 * parser will not divide by zero) is `parseMotionSpec`'s; what is refused here
 * needs the emitted attachment:
 *
 *   - an attachment with no `sequence` block. The parser gives every region and
 *     mesh a one-region series (`readSequence(null)` is `new Sequence(1,
 *     false)`), so the timeline loads and every mode shows that one region —
 *     measured: a `loop` key on a plain region showed it at every time.
 *   - an `index` at or past the series' `count`. `Sequence.resolveIndex` clamps
 *     it to the last frame (measured: `hold` at index 5 of 4 showed frame 4).
 *   - a linked mesh that plays its source's timelines (`timelines` absent or
 *     true). Its `timelineAttachment` is the SOURCE (`SkeletonJson.js:437-448`),
 *     and `SequenceTimeline.applyToSlot` returns unless the slot's attachment's
 *     `timelineAttachment` is the one the timeline was built for — so a key
 *     aimed at the link itself is applied to nothing.
 *
 * Fields are emitted exactly as stated: an omitted `mode` is the parser's
 * `"hold"`, an omitted `index` its 0, an omitted `delay` the previous key's —
 * none of which the compiler writes for the spec.
 */
export function compileSequenceTrack(
  refuseKeyOrder: RefuseKeyOrder,
  track: MotionSequenceTrack,
  duration: number,
  attachment: SkinTableEntry,
  where: string,
): ModelKey[] {
  const series =
    attachment.kind === 'region' || attachment.kind === 'mesh' || attachment.kind === 'linkedmesh' ? attachment.sequence : undefined;
  if (series === undefined) {
    throw new CompileError(
      `${where}: attachment "${track.attachment}" carries no "sequence" block, so there is no series to step. The ` +
        'parser gives every region and mesh a series of ONE region (`readSequence(null)` is `new Sequence(1, ' +
        'false)`), so this timeline would load and show that region under every mode at every time. Give the ' +
        'attachment a "sequence" in the rig spec, or remove the track.', 'CE_COMPILE_SEQUENCE_ATTACHMENT_NO_SERIES',
    );
  }
  if (attachment.kind === 'linkedmesh' && attachment.timelines) {
    const source = attachment.source;
    throw new CompileError(
      `${where}: attachment "${track.attachment}" is a linked mesh that plays its source's timelines ("timelines" ` +
        `is not false), so its \`timelineAttachment\` is "${source}" (\`SkeletonJson.js:437-448\`) and ` +
        '`SequenceTimeline` applies only where the slot\'s attachment\'s `timelineAttachment` is the one it was ' +
        `built for — a key aimed at the link is applied to nothing. Key "${source}" instead (the link steps its own ` +
        'series by it), or set "timelines": false on the link.', 'CE_COMPILE_SEQUENCE_LINK_TIMELINE_INERT',
    );
  }
  if (track.keys.length === 0) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');
  const out: ModelKey[] = [];
  let delay = 0;
  for (let i = 0; i < track.keys.length; i++) {
    const key = track.keys[i];
    const time = trackTime(where, key.t);
    if (i > 0 && time <= (out[i - 1].time as number)) refuseKeyOrder(where, track.keys, i, time, out[i - 1].time as number);
    checkKeyTime(where, time, key.t, duration);
    if (key.index !== undefined && key.index >= series.count) {
      throw new CompileError(
        `${where} (t=${key.t}): index ${key.index} is past the end of a ${series.count}-frame series (frames 0 to ` +
          `${series.count - 1}). \`Sequence.resolveIndex\` clamps it to the last frame, so the key would start on a ` +
          'frame it does not name. `index` is 0-based.', 'CE_COMPILE_SEQUENCE_KEY_INDEX_OUTSIDE_SERIES',
      );
    }
    const entry: ModelKey = { time };
    if (key.mode !== undefined) entry.mode = key.mode;
    if (key.index !== undefined) entry.index = key.index;
    if (key.delay !== undefined) {
      delay = key.delay;
      entry.delay = trackFloat(where, 'delay', delay);
    }
    // The parser checks the authored delay. A positive one can round to
    // zero, including when a later advancing key inherits it from a hold.
    if (key.mode !== undefined && key.mode !== 'hold' && Math.fround(delay) === 0) {
      throw new CompileError(
        `${where}: \`${JSON.stringify({ t: key.t, delay })}\` plays "${key.mode}" at a delay of 0` +
          '. State the seconds per frame, or write "hold"', 'CE_MOTION_SEQUENCE_ADVANCE_ZERO_DELAY',
      );
    }
    out.push(entry);
  }
  return out;
}
