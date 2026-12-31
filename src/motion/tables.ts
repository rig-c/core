import { CompileError } from '../errors.ts';
import { needArray, needFinite, needObj, needString, optFinite, optionalTable, optString, refuse, type MotionReader } from './fields.ts';

/** Every numeric field of a `physics` table entry — `bone` and `note` are not numbers. */
const PHYSICS_NUMBERS = [
  'x',
  'y',
  'rotate',
  'scaleX',
  'shearX',
  'inertia',
  'strength',
  'damping',
  'mass',
  'wind',
  'gravity',
  'mix',
  'fps',
  'limit',
] as const;

/**
 * `setup` — the entry-shape guard of #293/#303, moved here and widened.
 *
 * 🚨 The guard used to live in the emit loop, which walks the RIG's slots and
 * `continue`s past a slot with no attachments before it ever reads `setup`. So
 * two corners of the very shape it was written for stayed green: a `setup` entry
 * for a slot the rig declares without attachments, and one for a slot the rig
 * does not declare at all. Both are the reader's most likely spelling of the
 * mistake — you write the entry, and the slot it names is exactly the one you
 * have not finished wiring up. Parsing the table on its own terms has no such
 * blind spot: every key is checked, and whether the rig knows the slot is a
 * separate question `compile` still asks.
 */
export function parseSetup(root: Record<string, unknown>, reader: MotionReader): void {
  const { where, known } = reader;
  const setup = optionalTable(root, 'setup', where, 'it is a table keyed by slot name, `{ "<slot>": { "attachment": … } }`');
  if (setup === undefined) return;
  for (const [slot, rawEntry] of Object.entries(setup)) {
    const key = `setup."${slot}"`;
    const entry = needObj(
      rawEntry,
      where,
      key,
      'a setup entry is an object of `{ attachment?: string | null, color?: [r, g, b, a] }` — to show nothing ' +
        `there write \`"${slot}": { "attachment": null }\`, and to show an attachment write ` +
        `\`"${slot}": { "attachment": "<name>" }\``,
    );
    if (entry.attachment !== undefined && entry.attachment !== null && typeof entry.attachment !== 'string') {
      refuse(where, `${key}.attachment`, entry.attachment, 'it is an attachment name, or null for "show nothing"');
    }
    known(entry, 'MotionSetupSlot', key);
    if (entry.color !== undefined) {
      const hint = 'a setup colour is [r, g, b, a], four finite numbers in 0..1 — a channel that is not one is clamped to `NaN` and written into the slot as the text "NaN"';
      const color = needArray(entry.color, where, `${key}.color`, hint);
      if (color.length !== 4) refuse(where, `${key}.color`, color, hint);
      for (const [i, n] of color.entries()) {
        const at = `${key}.color[${i}]`;
        needFinite(n, where, at, hint);
        if ((n as number) < 0 || (n as number) > 1) refuse(where, at, n, hint);
      }
    }
  }
}

/**
 * `physics` — the tuning table.
 *
 * Every field but `bone` and `note` goes straight into `r6`, which is NaN in and
 * NaN out, and the emitter writes that NaN as `null`: `"mass": "heavy"` shipped
 * `"mass": null` in the constraint, which the runtime reads as zero mass. A
 * constraint with zero mass is assertion A23's own example of one that never
 * settles, and it arrived without a word from either layer.
 */
export function parsePhysics(root: Record<string, unknown>, reader: MotionReader): void {
  const { where, known } = reader;
  const table = optionalTable(root, 'physics', where, 'it is a table keyed by constraint name, `{ "<name>": { "bone": … } }`');
  if (table === undefined) return;
  for (const [name, entry] of Object.entries(table)) {
    const key = `physics."${name}"`;
    if (name === reader.globalPhysics) {
      throw new CompileError(
        `${where}: \`${key}\` names a physics constraint "${reader.globalPhysics}", and that name is reserved: a ` +
          `track's \`"physics": "${reader.globalPhysics}"\` is the timeline that names no constraint and drives ` +
          'every one declaring the keyed property global, so a constraint called ' +
          `"${reader.globalPhysics}" could not be keyed by name. Give it another name`, 'CE_MOTION_PHYSICS_NAME_RESERVED',
      );
    }
    const spec = needObj(entry, where, key, 'a physics constraint is an object naming the bone it drives and the components it drives it in');
    known(spec, 'MotionPhysics', key);
    needString(spec.bone, where, `${key}.bone`, 'a physics constraint drives one bone, named here');
    for (const field of PHYSICS_NUMBERS) {
      optFinite(spec[field], where, `${key}.${field}`, 'every tuning field of a physics constraint is a finite number — a non-number is rounded to `NaN` and emitted as `null`, which the runtime reads as zero');
    }
    optString(spec.note, where, `${key}.note`, 'it is prose for a reader');
  }
}

/**
 * `mix` — the player-side `AnimationStateData` config.
 *
 * Not emitted into skeleton JSON, which is why nothing had ever looked at it:
 * `{ "default": "fast" }` passed the compiler, the gate and the round trip, and
 * became a `NaN` mix duration in whatever player read the spec.
 */
export function parseMix(root: Record<string, unknown>, reader: MotionReader): void {
  const { where, known } = reader;
  const mix = optionalTable(root, 'mix', where, 'it is `{ "default": <seconds>, "pairs"?: [["<from>", "<to>", <seconds>], …] }`');
  if (mix === undefined) return;
  known(mix, 'MotionMix', 'mix');
  needFinite(mix.default, where, 'mix.default', 'the default mix duration is a finite number of seconds');
  if (mix.pairs === undefined) return;
  const pairs = needArray(mix.pairs, where, 'mix.pairs', 'it is an array of `["<from>", "<to>", <seconds>]` triples');
  for (const [i, pair] of pairs.entries()) {
    const key = `mix.pairs[${i}]`;
    const hint = 'a mix pair is `["<from animation>", "<to animation>", <seconds>]` — three entries, two names and a duration';
    const triple = needArray(pair, where, key, hint);
    if (triple.length !== 3) refuse(where, key, triple, hint);
    needString(triple[0], where, `${key}[0]`, hint);
    needString(triple[1], where, `${key}[1]`, hint);
    needFinite(triple[2], where, `${key}[2]`, hint);
  }
}
