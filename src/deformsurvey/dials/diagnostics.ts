import type { DeformKeyMeasure } from '../types.ts';
import { DIAL_PROPERTY, DIAL_PROBE_MARGIN, type DialDiscovery } from './discovery.ts';
import { DIAL_DRIVE_LIMIT } from './limits.ts';

/**
 * The clause the frame line carries when the two answers did not simply agree —
 * empty on every rig where they did, which is every one in the gallery.
 *
 * ⭐ It names both answers and both responses, because "the probe and the file
 * disagree" without the numbers is a sentence an author cannot act on.
 */
export function dialDiscoveryClause(discovery: DialDiscovery, bone: string): string {
  if (discovery.verdict === 'agreed') return '';
  const drive = `${bone}.${DIAL_PROPERTY[discovery.drive]} ${discovery.driveResponse.toExponential(3)}`;
  if (discovery.verdict === 'settled') {
    const rivals = discovery.rivals
      .map((r) => `${bone}.${DIAL_PROPERTY[r.field]} ${r.response.toExponential(3)}`)
      .join(', ');
    return (
      `, driven through ${bone}.${DIAL_PROPERTY[discovery.drive]} — the probe did not settle that on its own ` +
      `(${drive} against ${rivals}, inside the ${DIAL_PROBE_MARGIN}x margin), so the skeleton's own reader broke ` +
      'the tie'
    );
  }
  const statedName = discovery.stated === null ? discovery.reader : `${bone}.${DIAL_PROPERTY[discovery.stated]}`;
  const statedAt =
    discovery.statedResponse === null ? 'which this file does not know' : `which moves it by ${discovery.statedResponse.toExponential(3)}`;
  return (
    `, driven through ${bone}.${DIAL_PROPERTY[discovery.drive]} — the probe moves the reading by ${drive} while ` +
    `the skeleton says the reader is ${statedName}, ${statedAt}. The two disagree and both are reported: the ` +
    'drive is the one that measurably moves the reading'
  );
}

/**
 * Why no dial value selects this key's time, in the one sentence A39's stats
 * line, its SKIP reason and the `DEFORM` block all print (issue #407).
 *
 * ⭐ One sentence, three readers, for the reason the whole of this file is one
 * survey: a report and a gate that describe the same key differently are two
 * derivations, and the one that drifts is the one nobody exits non-zero on.
 * Empty on a key that IS reachable, so a caller cannot print it by accident.
 */
export function unreachableWhy(key: DeformKeyMeasure): string {
  const dial = key.dial;
  if (dial === null || !dial.unreachable) return '';
  const driven =
    key.reach.bone === null
      ? `slider "${key.reach.slider}"'s own time`
      : `${key.reach.bone}.${key.reach.property} (${key.reach.local ? 'local' : 'world'})`;
  // 🚨 The runaway, named with both numbers instead of printed as a dial (issue
  // #419). This comes first because it is a different fact from the one below: the
  // bone was never put where the mapping asked, so what the runtime applied is the
  // clamp's time and says nothing about whether the key is otherwise reachable.
  if (dial.beyondLimit !== null) {
    const field = key.reach.drive ?? key.reach.property;
    return (
      `the dial for t=${key.time}s is out of bounds: slider "${key.reach.slider}" maps that time back to ` +
      `${dial.value.toFixed(6)}, which needs ${key.reach.bone}.${field} at ${dial.beyondLimit.toExponential(4)} — ` +
      `past the ±${DIAL_DRIVE_LIMIT} this solve will drive a bone field to. Past 2^24 a float32 no longer holds ` +
      'two consecutive integers apart, so a figure up there is not a value anybody can set and read back. The ' +
      'bone was left at its setup value rather than driven there, so what was posed is the setup frame and not ' +
      `the one that mapping names — the runtime applied ${dial.applied.toFixed(6)}s against the ` +
      `${dial.wanted.toFixed(6)}s wanted`
    );
  }
  // The one reader that cannot produce a value it is asked for, named where an
  // author will meet it: a WORLD rotation is an `atan2` ending in
  // `if (value < 0) value += 360`, so **[0, 360) is the whole of its range** and
  // `"local": true` is the fix (issue #405).
  //
  // ⚠️ Both ends, not just the low one — a range running past 360° dies in
  // exactly the way one dipping below 0° does. The compiler refuses both since
  // issue #417 (it refused only the low end when #405 landed), so a rig spec in
  // this repository cannot ask for either. This clause is still not redundant:
  // an artifact reaching the gate from the editor, a hand edit or an older rigc
  // can carry a dead range, and the artifact is what this file reads.
  const wrap =
    key.reach.property === 'rotate' && !key.reach.local && (dial.value < 0 || dial.value >= 360)
      ? '. A world rotation is read through `FromRotate.value`, an `atan2` ending `if (value < 0) value += 360`, ' +
        'so its whole range is [0, 360) and a driving value outside that is one the runtime never produces — ' +
        '`"local": true` on the slider reads the bone\'s own rotation signed and unwrapped'
      : '';
  return (
    `no value of ${driven} selects t=${key.time}s: slider "${key.reach.slider}" maps that time back to ` +
    `${dial.value.toFixed(6)}, and driven there the runtime applies the animation at ${dial.applied.toFixed(6)}s ` +
    `rather than ${dial.wanted.toFixed(6)}s${wrap}`
  );
}
