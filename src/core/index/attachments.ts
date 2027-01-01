import type { ModelAtlasRect, ModelVertices, SkinTableEntry } from '../../model.ts';
import { readGeometry } from '../vertices/read.ts';
import type { CoreGeometry } from '../vertices/geometry.ts';
import { HEX_COLOUR, isRecord } from './fields.ts';
import { readAtlasRect } from './skin-tables.ts';
import type { CoreConstraintKind } from './schema.ts';

/**
 * One attachment record, as far as the slots read it: its kind, and its own
 * name and region path where stated — and a region's atlas rectangle where the
 * record carries one, `null` where the build had no source for it (issue #935);
 * and, for the world vertices (issue #931, `../vertices.ts`), the geometry the
 * record carries, checked field by field (`readGeometry`).
 */
export interface CoreAttachment {
  kind: SkinTableEntry['kind'];
  name?: string;
  path?: string;
  atlas?: ModelAtlasRect | null;
  geometry?: CoreGeometry;
  /** How many frames the record's series holds, where it states a `sequence` — what a sequence key's index is checked against (`../deform.ts`). */
  sequenceCount?: number;
  /** A linked mesh's `timelines`: whether it plays its source's deform and sequence timelines (`../deform.ts`). */
  timelines?: boolean;
  /** The record's `color`, six or eight hex digits, where stated (issue #966): what the raw entry's attachment colour reads (`../raw.ts`); white where unstated. */
  color?: string;
  /** The frame its `sequence` shows at setup (`sequence.setup`, 0 unstated), where it states one (issue #966): the raw entry's sequence index when no timeline set another. */
  sequenceSetup?: number;
}

/** One skin, as far as these constructs read it: its name, the bones and constraints it activates, and its table — slot, then placeholder. */
export interface CoreSkin {
  name: string;
  bones: string[];
  /** The constraints it activates, by kind — a kind the document leaves out lists none (issue #932, `../skins.ts`). */
  constraints: Record<CoreConstraintKind, string[]>;
  attachments: Record<string, Record<string, CoreAttachment>>;
}

/** A table lookup only sees keys declared by the document. */
export function attachmentTable(skin: CoreSkin, slot: string): Record<string, CoreAttachment> | undefined {
  return Object.hasOwn(skin.attachments, slot) ? skin.attachments[slot] : undefined;
}

export function attachmentRecord(skin: CoreSkin, slot: string, placeholder: string): CoreAttachment | undefined {
  const table = attachmentTable(skin, slot);
  return table !== undefined && Object.hasOwn(table, placeholder) ? table[placeholder] : undefined;
}

export function readAttachment(raw: Record<string, unknown>, kind: SkinTableEntry['kind'], where: string, bones: ReadonlySet<string>, slots: ReadonlySet<string>, problems: string[]): CoreAttachment {
  const record: CoreAttachment = { kind };
  for (const key of ['name', 'path'] as const) {
    const v = raw[key];
    if (v === undefined) continue;
    if (typeof v !== 'string' || v === '') problems.push(`${where}: ${key} is ${JSON.stringify(v)}, not a non-empty string`);
    else record[key] = v;
  }
  if (kind === 'region' && raw.atlas !== undefined) {
    const rect = readAtlasRect(raw.atlas, `${where}.atlas`, problems);
    if (rect !== undefined) record.atlas = rect;
  }
  const geometry = readGeometry(raw, kind, where, bones, slots, problems);
  if (geometry !== undefined) record.geometry = geometry;
  // The series' length, whatever the kind: a sequence key's index is a frame of it (`../deform.ts`).
  if (isRecord(raw.sequence)) {
    const count = raw.sequence.count;
    if (typeof count === 'number' && Number.isInteger(count) && count >= 1) record.sequenceCount = count;
    else if (kind !== 'region') problems.push(`${where}.sequence: count is ${JSON.stringify(count)}, not a whole number of at least 1`);
    const setupFrame = raw.sequence.setup === undefined ? 0 : raw.sequence.setup;
    if (typeof setupFrame === 'number' && Number.isInteger(setupFrame) && setupFrame >= 0 && (typeof count !== 'number' || setupFrame < count)) record.sequenceSetup = setupFrame;
    else if (kind !== 'region' || setupFrame === null) problems.push(`${where}.sequence: setup is ${JSON.stringify(raw.sequence.setup)}, not a frame of the ${JSON.stringify(count)}`);
  } else if (raw.sequence !== undefined && (kind === 'mesh' || kind === 'linkedmesh')) {
    problems.push(`${where}.sequence is ${JSON.stringify(raw.sequence)}, not an object`);
  }
  // The attachment's own colour (issue #966): the raw entry forms the tint from it and the slot's.
  if (raw.color !== undefined) {
    if (typeof raw.color !== 'string' || !HEX_COLOUR.test(raw.color)) problems.push(`${where}: color is ${JSON.stringify(raw.color)}, not six or eight hex digits`);
    else record.color = raw.color;
  }
  if (kind === 'linkedmesh') {
    if (typeof raw.timelines !== 'boolean') problems.push(`${where}: timelines is ${JSON.stringify(raw.timelines) ?? 'absent'}, not a boolean — the writer states whether the link plays its source's timelines`);
    else record.timelines = raw.timelines;
  }
  return record;
}

/** Every linked mesh whose `skin`, `slot` and `source` do not resolve to a mesh record, named — the runtime refuses such a file too. */
export function linkProblems(skins: readonly CoreSkin[]): string[] {
  const out: string[] = [];
  skins.forEach((skin, i) => {
    for (const [slot, table] of Object.entries(skin.attachments)) {
      for (const [placeholder, record] of Object.entries(table)) {
        const g = record.geometry;
        if (g?.kind !== 'linkedmesh') continue;
        const why = sourceProblem(skins, g.skin, g.slot, g.source);
        if (why !== null) out.push(`skins[${i}] "${skin.name}".attachments["${slot}"]["${placeholder}"]: ${why}`);
      }
    }
  });
  return out;
}

/** Why a linked mesh's source does not resolve, or null when it is a mesh record. */
function sourceProblem(skins: readonly CoreSkin[], skin: string, slot: string, source: string): string | null {
  const found = skins.find((k) => k.name === skin);
  if (found === undefined) return `the linked mesh's skin "${skin}" is not a skin of this document`;
  const record = attachmentRecord(found, slot, source);
  if (record === undefined) return `the linked mesh's source "${source}" is not in skin "${skin}" slot "${slot}"`;
  if (record.kind !== 'mesh') return `the linked mesh's source "${source}" in skin "${skin}" slot "${slot}" is a ${record.kind}, not a mesh`;
  return null;
}

/** A linked mesh's source vertices, or why they do not resolve — what `poseGeometry` reads a linked mesh through. */
export function sourceOfDoc(doc: { skins: readonly CoreSkin[] }): (skin: string, slot: string, source: string) => ModelVertices | string {
  return (skin, slot, source) => {
    const found = doc.skins.find((k) => k.name === skin);
    const g = found === undefined ? undefined : attachmentRecord(found, slot, source)?.geometry;
    return g?.kind === 'mesh' ? g.vertices : (sourceProblem(doc.skins, skin, slot, source) ?? `the linked mesh's source "${source}" carries no vertices`);
  };
}
