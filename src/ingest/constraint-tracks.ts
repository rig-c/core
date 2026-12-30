import { PARSER_DEFAULTS } from '../keyorder.ts';
import type { Reports } from './contract.ts';
import { arr, arrEntries, nameOf, obj, type JsonObject } from './json.ts';
import { constraintTrackKey, IK_FLAGS, IK_KEY_DEFAULTS } from './timeline-keys.ts';

/**
 * `ik` / `transform` — one unnamed timeline per constraint.
 *
 * Inverts `compileConstraintTrack`, and this is the one inversion that has to
 * RESTATE rather than copy. Two reasons, and neither invents a value:
 *
 * 1. **The uniform field set.** Every field of these keys is optional with a
 *    per-key default, so `compileConstraintTrack` refuses a track whose keys do
 *    not all name the same fields — *"state it on every key or on none"*. An
 *    export does not obey that: it omits a field wherever it equals the default.
 *    So a field ANY key states is written on EVERY key, at the value the parser
 *    would have read there. Identical semantics — and, since issue #716, the
 *    same file wherever `PARSER_DEFAULTS` has the key's row, because the
 *    emitter leaves each such value out again. What is still reported is a
 *    value the emitter writes back.
 * 2. 🚨 **`rigFlags`.** `compileConstraintTrack` stamps the rig constraint's
 *    non-default `bendPositive`/`compress`/`stretch` onto a key that omits one
 *    (issue #273). On rigc's own output that is self-consistent — rigc already
 *    wrote the flag on every key, so it is read back as stated. On a FOREIGN
 *    export it would change what plays: the export's omission means the per-key
 *    default, and the stamp would substitute the constraint's setup value. So a
 *    flag the constraint declares non-default is written on every key at the
 *    PARSER default, which is what the export actually plays.
 */
export function constraintGroup(
  group: 'ik' | 'transform',
  animName: string,
  anim: JsonObject,
  root: JsonObject,
  defaults: Record<string, number | boolean | string>,
  seeT: (t: number) => void,
  report: Reports,
): JsonObject[] {
  const fields = Object.keys(defaults);
  const out: JsonObject[] = [];
  for (const [name, keys] of arrEntries(anim[group])) {
    const where = `animation "${animName}" ${group} "${name}"`;
    const stated = new Set<string>();
    for (const raw of keys) {
      const key = obj(raw);
      for (const field of fields) if (key[field] !== undefined) stated.add(field);
    }
    if (group === 'ik') {
      const constraint = arr(root.constraints)
        .map(obj)
        .find((c) => nameOf(c) === name && c.type === 'ik');
      for (const flag of IK_FLAGS) {
        if (constraint !== undefined && constraint[flag] !== undefined && constraint[flag] !== IK_KEY_DEFAULTS[flag]) {
          stated.add(flag);
        }
      }
    }
    // A field filled on a key the source left it off is said only where the
    // emitter will write it: where `PARSER_DEFAULTS`' row for the key would
    // leave it out again, the rebuild is the source's own text (issue #716).
    const row = PARSER_DEFAULTS[`${group} key`];
    let restated = 0;
    const ks = keys.map((raw) => {
      const key = obj(raw);
      const t = typeof key.time === 'number' ? key.time : 0;
      seeT(t);
      const filled = constraintTrackKey(key, t, fields, stated, defaults, row);
      const entry = filled.entry;
      restated += filled.restated;
      if (key.curve === 'stepped') entry.ease = 'stepped';
      else if (key.curve !== undefined) entry.curve = key.curve;
      for (const field of Object.keys(key)) {
        if (field === 'time' || field === 'curve' || fields.includes(field)) continue;
        report.constraintKeyField(group, where, `key field "${field}" is not part of this timeline's shape`);
      }
      return entry;
    });
    if (restated > 0) {
      report.constraintKeyRestated(
        where,
        `${restated} value(s) the source omits are restated at the parser's default, because the motion spec ` +
          'requires one field set per track and the emitter writes them back — the same values the runtime reads, ' +
          'spelled out',
      );
    }
    out.push({ constraint: name, keys: ks });
  }
  return out;
}
