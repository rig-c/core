import { needArray, needFinite, needObj, needString, optString, refuse, type MotionReader } from './fields.ts';
import { parseKey } from './key.ts';
import { parseSequence } from './sequence.ts';
import { parseTracks } from './tracks.ts';

function parseEvents(raw: unknown, reader: MotionReader, at: string): void {
  const { where } = reader;
  if (raw === undefined) return;
  const keys = needArray(raw, where, `${at}.events`, 'it is an array of `{ t, name }` firings — one timeline per animation, naming no target');
  for (const [i, k] of keys.entries()) {
    parseKey(k, reader, `${at}.events[${i}]`, 'an event key is an object of `{ t, name, … }`', 'MotionEventKey');
  }
}

/**
 * `drawOrder`.
 *
 * ⚠️ The quiet one is `offsets`: `readDrawOrder` treats a key with no offsets as
 * "restore the setup order", and `compile` tested that with `!key.offsets?.length`
 * — which is true for `{}` and for a string, so a malformed `offsets` silently
 * became a restore key. That is a complete statement of the draw order made by
 * accident.
 */
function parseDrawOrder(raw: unknown, reader: MotionReader, at: string): void {
  const { where, known } = reader;
  if (raw === undefined) return;
  const keys = needArray(raw, where, `${at}.drawOrder`, 'it is an array of `{ t, offsets? }` keys — one timeline per animation, naming no target');
  for (const [i, entry] of keys.entries()) {
    const key = `${at}.drawOrder[${i}]`;
    const dk = parseKey(entry, reader, key, 'a draw-order key is an object of `{ t, offsets? }`', 'MotionDrawOrderKey');
    if (dk.offsets === undefined) continue;
    const offsets = needArray(
      dk.offsets,
      where,
      `${key}.offsets`,
      'it is an array of `{ slot, offset }` moves. Omit the field entirely to restore the setup draw order — a malformed one used to BE that restore key, silently',
    );
    for (const [j, o] of offsets.entries()) {
      const oat = `${key}.offsets[${j}]`;
      const off = needObj(o, where, oat, 'one moved slot is `{ "slot": "<name>", "offset": <places later> }`');
      known(off, 'MotionDrawOrderOffset', oat);
      needString(off.slot, where, `${oat}.slot`, 'it names the slot this key moves');
      // The TYPE only. Whether it is a whole number, and whether it lands inside
      // the emitted slots array, are `compile`'s — both need the slot table.
      needFinite(off.offset, where, `${oat}.offset`, 'it is how many places later the slot is drawn, so a number (negative moves it earlier)');
    }
  }
}

export function parseAnimation(raw: unknown, reader: MotionReader, name: string): void {
  const { where, known } = reader;
  const at = `animations."${name}"`;
  const anim = needObj(raw, where, at, 'an animation is an object of `{ duration, tracks, … }`');
  known(anim, 'MotionAnimation', at);
  const duration = needFinite(anim.duration, where, `${at}.duration`, 'an animation declares its duration in seconds, as a finite number — it is checked against the compiled last key (rule R7), and a comparison against a non-number is silently false');
  if (duration < 0) {
    refuse(where, `${at}.duration`, duration, 'a duration is a length of time, so it is not negative');
  }
  // ⚠️ Optional, and the type used to say otherwise: 20 of the 37 motion specs
  // in this repository declare no `loop` at all. It is a player hint that is not
  // expressible in skeleton JSON, so an absent one costs the artifact nothing —
  // requiring it here would have refused most of the benchmark corpus.
  if (anim.loop !== undefined && typeof anim.loop !== 'boolean') {
    refuse(where, `${at}.loop`, anim.loop, 'it is a player hint, so true or false (absent means the player decides)');
  }
  optString(anim.note, where, `${at}.note`, 'it is prose for a reader');
  parseTracks(anim, reader, at);
  parseSequence(anim.sequence, reader, at);
  parseDrawOrder(anim.drawOrder, reader, at);
  parseEvents(anim.events, reader, at);
}
