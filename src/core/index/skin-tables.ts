import type { ModelAtlasRect, SkinTableEntry } from '../../model.ts';
import { declareName, isRecord, unknownFields } from './fields.ts';
import { CORE_ATLAS_RECT_FIELDS, CORE_ATTACHMENT_FIELDS, CORE_CONSTRAINT_KINDS, CORE_SKIN_FIELDS, type CoreConstraintKind } from './schema.ts';

// The table owns names and membership. The caller supplies the geometry
// reader so the table has no dependency on posing or constraint evaluation.
type ReadAttachment<A> = (raw: Record<string, unknown>, kind: SkinTableEntry['kind'], where: string) => A;
type Table<A> = Record<string, Record<string, A>>;

function readAttachments<A>(value: Record<string, unknown>, slots: ReadonlySet<string>, label: string, problems: string[], read: ReadAttachment<A>): Table<A> {
  // Slot and placeholder names are data, including Object.prototype's names.
  // Downstream readers can use bracket lookups on these dictionaries.
  const out = Object.create(null) as Table<A>;
  for (const [slot, table] of Object.entries(value)) {
    const at = `${label}.attachments["${slot}"]`;
    if (!slots.has(slot)) problems.push(`${at}: "${slot}" is not a slot of this document`);
    if (!isRecord(table)) {
      problems.push(`${at} is not an object`);
      continue;
    }
    const entries = Object.create(null) as Record<string, A>;
    for (const [placeholder, raw] of Object.entries(table)) {
      const where = `${at}["${placeholder}"]`;
      if (!isRecord(raw)) {
        problems.push(`${where} is not an object`);
        continue;
      }
      const kinds = Object.keys(CORE_ATTACHMENT_FIELDS) as Array<SkinTableEntry['kind']>;
      const kind = kinds.find((k) => k === raw.kind);
      if (kind === undefined) {
        problems.push(`${where}: kind is ${JSON.stringify(raw.kind)}, none of ${kinds.join(', ')}`);
        continue;
      }
      unknownFields(raw, CORE_ATTACHMENT_FIELDS[kind], where, problems);
      entries[placeholder] = read(raw, kind, where);
    }
    out[slot] = entries;
  }
  return out;
}

/** A region's `atlas`: `null`, or an object holding exactly the six fields, each a finite number. `undefined` when refused. */
export function readAtlasRect(value: unknown, where: string, problems: string[]): ModelAtlasRect | null | undefined {
  if (value === null) return null;
  if (!isRecord(value)) {
    problems.push(`${where} is ${JSON.stringify(value)}, neither null nor an object`);
    return undefined;
  }
  const before = problems.length;
  unknownFields(value, CORE_ATLAS_RECT_FIELDS, where, problems);
  for (const key of CORE_ATLAS_RECT_FIELDS) {
    const v = value[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) problems.push(`${where}: ${key} is ${JSON.stringify(v) ?? 'absent'}, not a finite number`);
  }
  return problems.length === before ? (value as unknown as ModelAtlasRect) : undefined;
}

export function readSkins<A>(value: unknown, bones: ReadonlySet<string>, slots: ReadonlySet<string>, problems: string[], read: ReadAttachment<A>) {
  const out: Array<{ name: string; bones: string[]; constraints: Record<CoreConstraintKind, string[]>; attachments: Table<A> }> = [];
  const seen = new Map<string, string>();
  if (!Array.isArray(value)) {
    problems.push('skins is not a list');
    return out;
  }
  value.forEach((raw, i) => {
    const where = `skins[${i}]`;
    if (!isRecord(raw)) {
      problems.push(`${where} is not an object`);
      return;
    }
    const label = typeof raw.name === 'string' ? `${where} "${raw.name}"` : where;
    unknownFields(raw, CORE_SKIN_FIELDS, label, problems);
    declareName(seen, raw.name, where, problems);
    const members: string[] = [];
    if (!Array.isArray(raw.bones)) problems.push(`${label}: bones is not a list`);
    else {
      raw.bones.forEach((b, j) => {
        if (typeof b !== 'string') problems.push(`${label}: bones[${j}] is not a bone name`);
        else if (!bones.has(b)) problems.push(`${label}: bones[${j}] "${b}" is not a bone of this document`);
        else members.push(b);
      });
    }
    const lists = Object.fromEntries(CORE_CONSTRAINT_KINDS.map((k) => [k, [] as string[]])) as Record<CoreConstraintKind, string[]>;
    if (!isRecord(raw.constraints)) problems.push(`${label}: constraints is not an object`);
    else {
      for (const [kind, list] of Object.entries(raw.constraints)) {
        const known = CORE_CONSTRAINT_KINDS.find((k) => k === kind);
        if (known === undefined) problems.push(`${label}.constraints: "${kind}" is not a constraint kind; a skin lists ${CORE_CONSTRAINT_KINDS.join(', ')}`);
        else if (!Array.isArray(list) || list.some((n) => typeof n !== 'string')) problems.push(`${label}.constraints.${kind} is not a list of constraint names`);
        else lists[known] = list as string[];
      }
    }
    let attachments: Table<A>;
    if (isRecord(raw.attachments)) attachments = readAttachments(raw.attachments, slots, label, problems, read);
    else {
      problems.push(`${label}: attachments is not an object`);
      attachments = Object.create(null) as Table<A>;
    }
    out.push({ name: typeof raw.name === 'string' ? raw.name : '', bones: members, constraints: lists, attachments });
  });
  return out;
}
