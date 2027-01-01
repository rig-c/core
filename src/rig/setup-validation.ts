import { CompileError } from '../errors.ts';
import { isRigSlotBlend, RIG_SLOT_BLEND } from './names.ts';
import { isObj } from './object.ts';
import type { RigBone, RigSlot } from './setup-types.ts';

export function checkBoneSource(bone: RigBone, where: string): void {
  const from = bone.from;
  if (from !== undefined) {
    if (!isObj(from)) {
      throw new CompileError(
        `${where}: bone "${bone.name}" has from ${JSON.stringify(from)}; from must be an object`, 'CE_RIG_BONE_FROM_OBJECT',
      );
    }
    const sources = (['anchor', 'slotWindow', 'meshCenter'] as const).filter((key) => from[key] !== undefined);
    if (sources.length > 1) {
      throw new CompileError(
        `${where}: bone "${bone.name}" takes its position from more than one source (${sources.join(', ')}); name exactly one`, 'CE_RIG_BONE_POSITION_SOURCES',
      );
    }
    if ((bone.x !== undefined || bone.y !== undefined) && sources.length === 1) {
      throw new CompileError(
        `${where}: bone "${bone.name}" declares both a literal x/y and from.${sources[0]}; the two would disagree the first time the art moved`, 'CE_RIG_BONE_POSITION_CONFLICT',
      );
    }
    if (from.rotation !== undefined && bone.rotation !== undefined) {
      throw new CompileError(`${where}: bone "${bone.name}" declares both a literal rotation and from.rotation`, 'CE_RIG_BONE_ROTATION_CONFLICT');
    }
    if (from.rotation === 'anchor' && from.anchor === undefined) {
      throw new CompileError(`${where}: bone "${bone.name}" wants its rotation from an anchor but names no from.anchor`, 'CE_RIG_BONE_ROTATION_ANCHOR_REQUIRED');
    }
  }
}

export function checkSlotBlend(slot: RigSlot, where: string): void {
  // Issue #946: this used to compare case-insensitively, so `ADDITIVE` built
  // green and the runtime read the slot as no mode at all. The rule is now the
  // runtime's own, the one `buildRigConstraint`'s enums state.
  if (slot.blend !== undefined && !isRigSlotBlend(slot.blend)) {
    throw new CompileError(
      `${where}: slot "${slot.name}" has blend ${JSON.stringify(slot.blend)}; known: ${RIG_SLOT_BLEND.join(', ')} ` +
        "(only the first letter's case is free — the parser's enumValue uppercases that one character and nothing " +
        'else, and an unresolved name becomes undefined without an error)', 'CE_RIG_SLOT_BLEND_MODE',
    );
  }
}
