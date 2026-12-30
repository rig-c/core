import { CompileError } from '../errors.ts';
import { isObj } from './object.ts';
import type { RigSkin, RigSkinAttachments, RigSkinEntry, RigSkinParts } from '../rig.ts';

/** The five per-type constraint lists a skin entry can carry (`:386-429`). */
export const RIG_SKIN_CONSTRAINT_KEYS = ['ik', 'transform', 'path', 'physics', 'slider'] as const;

export type RigSkinConstraintKey = (typeof RIG_SKIN_CONSTRAINT_KEYS)[number];

/**
 * Every key the long form of a skin entry owns.
 *
 * ⚠️ Which is exactly the set of names a SLOT may not have, because these are
 * the keys that tell the two forms apart — see `splitRigSkin`. `parseRigSpec`
 * refuses such a slot by name rather than letting one form be read as the other.
 */
export const RIG_SKIN_KEYS = ['attachments', 'bones', ...RIG_SKIN_CONSTRAINT_KEYS] as const;

/**
 * Normalise one skin entry.
 *
 * ⚠️ The two spellings are told apart by the keys in `RIG_SKIN_KEYS`: a skin
 * that uses any of them is the long form. That is the one thing here that could
 * ever be ambiguous, and it is ambiguous in exactly one case — a rig with a SLOT
 * of one of those names — so rigc does not guess: `parseRigSpec` refuses such a
 * slot by name, because the alternative is a member list read as a slot's
 * placeholder table or the other way round.
 *
 * In the long form EVERY key must be one of them. A key outside the set is
 * almost always a slot name left behind by a half-finished conversion from the
 * short form, so it is refused with that as the message rather than ignored — an
 * ignored slot is an attachment that vanishes.
 */
export function splitRigSkin(skin: RigSkin, where: string): RigSkinParts {
  const empty = (): Record<RigSkinConstraintKey, string[]> => ({
    ik: [],
    transform: [],
    path: [],
    physics: [],
    slider: [],
  });
  if (!isObj(skin)) throw new CompileError(`${where}: a skin must be an object`, 'CE_RIG_SKIN_OBJECT');
  const known = new Set<string>(RIG_SKIN_KEYS);
  const keys = Object.keys(skin);
  if (!keys.some((key) => known.has(key))) {
    return { attachments: skin as RigSkinAttachments, bones: [], constraints: empty(), explicit: false };
  }
  const entry = skin as RigSkinEntry;
  if (entry.attachments !== undefined && !isObj(entry.attachments)) {
    throw new CompileError(`${where}: "attachments" is \`slotName -> placeholderName -> attachment\`, not ${JSON.stringify(entry.attachments)}`, 'CE_RIG_SKIN_ATTACHMENTS_SHAPE');
  }
  for (const key of keys) {
    if (known.has(key)) continue;
    throw new CompileError(
      `${where}: uses the long form (it declares ${keys.filter((k) => known.has(k)).map((k) => `"${k}"`).join(', ')}) ` +
        `and also has a key "${key}". In that form every key is one of ${RIG_SKIN_KEYS.join(', ')} — so "${key}" reads ` +
        'as neither a member list nor a slot, and a slot left outside the block is an attachment that vanishes. ' +
        'Move it inside "attachments".', 'CE_RIG_SKIN_LONG_FORM_STRAY_SLOT',
    );
  }
  const nameList = (value: unknown, field: string): string[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) throw new CompileError(`${where}: "${field}" must be an array of names, not ${JSON.stringify(value)}`, 'CE_RIG_SKIN_MEMBERS_ARRAY');
    return value.map((name, i) => {
      if (typeof name !== 'string' || name.length === 0) {
        throw new CompileError(`${where}: ${field}[${i}] is ${JSON.stringify(name)}; a skin lists bones and constraints BY NAME`, 'CE_RIG_SKIN_MEMBER_NAME');
      }
      return name;
    });
  };
  const constraints = empty();
  for (const key of RIG_SKIN_CONSTRAINT_KEYS) constraints[key] = nameList(entry[key], key);
  return {
    attachments: entry.attachments ?? {},
    bones: nameList(entry.bones, 'bones'),
    constraints,
    explicit: true,
  };
}
