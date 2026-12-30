import type { CorePathGeometry, CorePathRecord } from './read.ts';

// ---------------------------------------------------------------------------
// the dump's two path blocks
// ---------------------------------------------------------------------------

/** A mode as the runtime's enum names it: the first letter upper-cased (`chainScale` → `ChainScale`). */
const enumName = (mode: string): string => mode[0].toUpperCase() + mode.slice(1);

/** One `paths` row, the oracle's shape (`OraclePathRow` in `tools/pose_oracle.ts`). */
export interface CorePathRow {
  name: string;
  slot: string;
  bones: string[];
  positionMode: string;
  spacingMode: string;
  rotateMode: string;
  offsetRotation: number | null;
  position: number | null;
  spacing: number | null;
  mixRotate: number | null;
  mixX: number | null;
  mixY: number | null;
}

/** One `pathAttachments` row, the oracle's shape. */
export interface CorePathAttachmentRow {
  skin: string;
  slot: string;
  placeholder: string;
  closed: boolean;
  constantSpeed: boolean;
  lengths: Array<number | null>;
}

/** The `paths` block: every path record in the document's order, its modes as the runtime names them, its numbers through `round`. */
export function pathRows(records: readonly CorePathRecord[], round: (v: number) => number | null): CorePathRow[] {
  return records.map((r) => ({
    name: r.name, slot: r.slot, bones: [...r.bones],
    positionMode: enumName(r.positionMode), spacingMode: enumName(r.spacingMode), rotateMode: enumName(r.rotateMode),
    offsetRotation: round(r.offsetRotation), position: round(r.position), spacing: round(r.spacing), mixRotate: round(r.mixRotate), mixX: round(r.mixX), mixY: round(r.mixY),
  }));
}

/** The `pathAttachments` block: every path attachment of every skin, its two flags as read and its `lengths` through `round`. */
export function pathAttachmentRows(skins: ReadonlyArray<{ name: string; attachments: Record<string, Record<string, { geometry?: { kind: string } & Partial<CorePathGeometry> }>> }>, round: (v: number) => number | null): CorePathAttachmentRow[] {
  const out: CorePathAttachmentRow[] = [];
  for (const skin of skins) {
    for (const [slot, table] of Object.entries(skin.attachments)) {
      for (const [placeholder, record] of Object.entries(table)) {
        const g = record.geometry;
        if (g?.kind !== 'path') continue;
        out.push({ skin: skin.name, slot, placeholder, closed: g.closed === true, constantSpeed: g.constantSpeed !== false, lengths: (g.lengths ?? []).map(round) });
      }
    }
  }
  return out;
}
