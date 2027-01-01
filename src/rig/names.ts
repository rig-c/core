import { CompileError } from '../errors.ts';
import { isObj } from './object.ts';
import type { RigBone, RigBoneInherit, RigSlot, RigSlotBlend } from './setup-types.ts';

export const RIG_BONE_INHERIT: readonly RigBoneInherit[] = [
  'normal',
  'onlyTranslation',
  'noRotationOrReflection',
  'noScale',
  'noScaleOrReflection',
];

/**
 * The mode a spelling of `inherit` resolves to, in the table's own spelling —
 * or `undefined` for one the runtime cannot resolve.
 *
 * ⭐ **One rule for both places the format spells a mode**: a bone's setup
 * `inherit` and an `inherit` timeline key are read by the same call,
 * `Utils.enumValue(Inherit, name)`, which is `Inherit[name[0].toUpperCase() +
 * name.slice(1)]` — the FIRST letter is folded and nothing else. So `noScale`
 * and `NoScale` resolve and `NOSCALE` or `noscale` do not, and a spelling that
 * misses loads as `undefined`: the setup pose holds no mode at all and a
 * timeline frame holds NaN, and in both cases `updateWorldTransform`'s switch
 * matches no case and leaves the world matrix where it was. Nothing throws.
 *
 * 🚨 The setup check was **case-insensitive** until issue #733, which is wider
 * than the runtime's rule by exactly that silence: `"inherit": "NOSCALE"`
 * compiled, gated green on all 45 assertions, and loaded `setupPose.inherit ===
 * undefined`. Measured, not argued — and a key read through the same wide rule
 * would have shipped the same spelling into a timeline.
 */
export function resolveBoneInherit(value: unknown): RigBoneInherit | undefined {
  if (typeof value !== 'string' || value.length === 0) return undefined;
  const folded = value[0].toLowerCase() + value.slice(1);
  return RIG_BONE_INHERIT.find((mode) => mode === folded);
}

/**
 * The value REQUIRED, as both refusals of an unresolvable mode print it: the
 * five, and the one liberty the runtime's lookup allows.
 */
export const BONE_INHERIT_KNOWN =
  `known: ${RIG_BONE_INHERIT.join(', ')} — the runtime folds the case of the first letter and of nothing else`;

/** The four modes, as a refusal names them; each also reads with its first letter upper-cased. */
export const RIG_SLOT_BLEND: readonly RigSlotBlend[] = ['normal', 'additive', 'multiply', 'screen'];

/** Whether the runtime resolves a stated blend to a mode: its first letter folded, the rest exactly one of the four. */
export function isRigSlotBlend(value: unknown): value is RigSlotBlend {
  return typeof value === 'string' && (RIG_SLOT_BLEND as readonly string[]).includes(value.charAt(0).toLowerCase() + value.slice(1));
}

export function checkBoneName(bone: RigBone, seen: ReadonlySet<string>, where: string): void {
  if (!isObj(bone) || typeof bone.name !== 'string' || bone.name.length === 0) {
    throw new CompileError(`${where}: every bone needs a "name"`, 'CE_RIG_BONE_NAME_REQUIRED');
  }
  if (seen.has(bone.name)) {
    throw new CompileError(`${where}: two bones are called "${bone.name}"; bone names are the join key for slots, meshes and timelines`, 'CE_RIG_BONE_NAME_DUPLICATE');
  }
}

export function registerSlot(slot: RigSlot, seen: ReadonlySet<string>, slotNames: Set<string>, where: string): void {
  if (!isObj(slot) || typeof slot.name !== 'string' || slot.name.length === 0) {
    throw new CompileError(`${where}: every slot needs a "name"`, 'CE_RIG_SLOT_NAME_REQUIRED');
  }
  if (slotNames.has(slot.name)) throw new CompileError(`${where}: two slots are called "${slot.name}"`, 'CE_RIG_SLOT_NAME_DUPLICATE');
  slotNames.add(slot.name);
  if (typeof slot.bone !== 'string' || !seen.has(slot.bone)) {
    throw new CompileError(
      `${where}: slot "${slot.name}" names bone ${JSON.stringify(slot.bone)}, which this rig does not declare`, 'CE_RIG_SLOT_BONE_UNKNOWN',
    );
  }
}
