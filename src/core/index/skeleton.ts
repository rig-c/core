import type { ModelBone, ModelSlot } from '../../model.ts';
import { declareName, HEX_COLOUR, isRecord, unknownFields } from './fields.ts';
import { CORE_BLEND_MODES, CORE_BONE_FIELDS, CORE_INHERIT_MODES, CORE_SLOT_FIELDS, foldBlend, foldInheritMode } from './schema.ts';

const BONE_NUMBERS = ['length', 'x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY'] as const;

export function readBones(value: unknown, problems: string[]): ModelBone[] {
  if (!Array.isArray(value)) {
    problems.push('bones is not a list');
    return [];
  }
  const out: ModelBone[] = [];
  const seen = new Set<string>();
  value.forEach((raw, i) => {
    const where = `bones[${i}]`;
    if (!isRecord(raw)) {
      problems.push(`${where} is not an object`);
      return;
    }
    const label = typeof raw.name === 'string' ? `${where} "${raw.name}"` : where;
    unknownFields(raw, CORE_BONE_FIELDS, label, problems);
    if (typeof raw.name !== 'string' || raw.name === '') problems.push(`${where}: name is ${JSON.stringify(raw.name)}, not a non-empty string`);
    else if (seen.has(raw.name)) problems.push(`${label}: the name is declared twice`);
    if (raw.parent !== undefined) {
      if (typeof raw.parent !== 'string') problems.push(`${label}: parent is ${JSON.stringify(raw.parent)}, not a bone name`);
      else if (!seen.has(raw.parent)) problems.push(`${label}: parent "${raw.parent}" is not declared before it; bones are parents first`);
    }
    for (const key of BONE_NUMBERS) {
      const v = raw[key];
      if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v))) problems.push(`${label}: ${key} is ${JSON.stringify(v)}, not a finite number`);
    }
    if (raw.inheritMode !== undefined) {
      if (typeof raw.inheritMode !== 'string' || foldInheritMode(raw.inheritMode) === null) {
        problems.push(`${label}: inheritMode is ${JSON.stringify(raw.inheritMode)}, which folds to none of ${CORE_INHERIT_MODES.join(', ')}`);
      }
    }
    if (raw.skinRequired !== undefined && typeof raw.skinRequired !== 'boolean') problems.push(`${label}: skinRequired is ${JSON.stringify(raw.skinRequired)}, not a boolean`);
    if (raw.editor !== undefined) {
      if (!isRecord(raw.editor)) problems.push(`${label}: editor is not an object`);
      else {
        unknownFields(raw.editor, ['color', 'icon'], `${label}.editor`, problems);
        for (const key of ['color', 'icon'] as const) {
          if (raw.editor[key] !== undefined && typeof raw.editor[key] !== 'string') problems.push(`${label}.editor: ${key} is not a string`);
        }
      }
    }
    if (typeof raw.name === 'string' && raw.name !== '') seen.add(raw.name);
    out.push(raw as unknown as ModelBone);
  });
  return out;
}

export function readSlots(value: unknown, bones: ReadonlySet<string>, problems: string[]): ModelSlot[] {
  if (!Array.isArray(value)) {
    problems.push('slots is not a list');
    return [];
  }
  const out: ModelSlot[] = [];
  const seen = new Map<string, string>();
  value.forEach((raw, i) => {
    const where = `slots[${i}]`;
    if (!isRecord(raw)) {
      problems.push(`${where} is not an object`);
      return;
    }
    const label = typeof raw.name === 'string' ? `${where} "${raw.name}"` : where;
    unknownFields(raw, CORE_SLOT_FIELDS, label, problems);
    declareName(seen, raw.name, where, problems);
    if (typeof raw.bone !== 'string') problems.push(`${label}: bone is ${JSON.stringify(raw.bone)}, not a bone name`);
    else if (!bones.has(raw.bone)) problems.push(`${label}: bone "${raw.bone}" is not a bone of this document`);
    if (raw.setup !== null && typeof raw.setup !== 'string') problems.push(`${label}: setup is ${JSON.stringify(raw.setup)}, not a placeholder name or null`);
    for (const key of ['color', 'dark', 'blend'] as const) {
      if (raw[key] !== undefined && typeof raw[key] !== 'string') problems.push(`${label}: ${key} is ${JSON.stringify(raw[key])}, not a string`);
    }
    for (const key of ['color', 'dark'] as const) {
      const v = raw[key];
      if (typeof v === 'string' && !HEX_COLOUR.test(v)) problems.push(`${label}: ${key} is ${JSON.stringify(v)}, not six or eight hex digits (rrggbb or rrggbbaa) — the only spellings whose reading was measured to be a colour`);
    }
    if (typeof raw.blend === 'string' && foldBlend(raw.blend) === null) {
      problems.push(`${label}: blend is ${JSON.stringify(raw.blend)}, which the runtime reads as no mode — one of ${CORE_BLEND_MODES.join(', ')}, first letter in either case, is the only spelling measured to be one`);
    }
    out.push(raw as unknown as ModelSlot);
  });
  return out;
}
