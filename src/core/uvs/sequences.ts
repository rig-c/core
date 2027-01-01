import { isRecord } from '../index/fields.ts';
import { CoreInputError } from '../index/schema.ts';

/** A record's series, as the parser reads the four fields: `start` 1, `digits` 0 and `setup` 0 when unstated. */
export interface UvSequence {
  count: number;
  start: number;
  digits: number;
  setup: number;
}

/** Every record's series, by `skin/slot/placeholder` — `readUvSequences`. */
export type UvSequences = ReadonlyMap<string, UvSequence>;

// Keep the public Map's slash-joined view. A second index preserves exact
// tuples for internal readers when a slash is part of a name.
const slashSequences = new WeakMap<UvSequences, ReadonlyMap<string, UvSequence>>();

function hasSlash(skin: string, slot: string, placeholder: string): boolean {
  return skin.includes('/') || slot.includes('/') || placeholder.includes('/');
}

/** Internal lookup for a complete record address, including a non-sequence that shares a joined key. */
export function uvSequenceOf(sequences: UvSequences, skin: string, slot: string, placeholder: string): UvSequence | undefined {
  if (hasSlash(skin, slot, placeholder)) {
    const exact = slashSequences.get(sequences);
    if (exact !== undefined) return exact.get(JSON.stringify([skin, slot, placeholder]));
  }
  // A caller-supplied Map only carries the joined keys.
  return sequences.get(`${skin}/${slot}/${placeholder}`);
}

/** The region a series' frame draws: `path + (start + frame)`, padded with zeros to `digits` — the header's rule. */
export function frameRegionName(path: string, sequence: UvSequence, frame: number): string {
  return path + String(sequence.start + frame).padStart(sequence.digits, '0');
}

const whole = (v: unknown, min: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min;

/**
 * Every record's `sequence` in a `rigc-compiled/1` document, as the parser
 * reads it — `readModel` keeps a series' count and nothing else of it, and a
 * frame's region name needs `start` and `digits`. Refuses, naming the path, a
 * field that is not a whole number (`count` of at least 1, the others of at
 * least 0) or a `setup` that is not one of the frames.
 */
export function readUvSequences(document: unknown): UvSequences {
  const out = new Map<string, UvSequence>();
  const exact = new Map<string, UvSequence>();
  const problems: string[] = [];
  const skins = isRecord(document) && Array.isArray(document.skins) ? document.skins : [];
  skins.forEach((skin: unknown, k: number) => {
    if (!isRecord(skin) || typeof skin.name !== 'string' || !isRecord(skin.attachments)) return;
    for (const [slot, table] of Object.entries(skin.attachments)) {
      if (!isRecord(table)) continue;
      for (const [placeholder, record] of Object.entries(table)) {
        if (!isRecord(record) || record.sequence === undefined) continue;
        const where = `skins[${k}] "${skin.name}".attachments["${slot}"]["${placeholder}"].sequence`;
        const seq = record.sequence;
        if (!isRecord(seq)) {
          problems.push(`${where} is not an object`);
          continue;
        }
        const before = problems.length;
        if (!whole(seq.count, 1)) problems.push(`${where}: count is ${JSON.stringify(seq.count) ?? 'absent'}, not a whole number of at least 1`);
        for (const key of ['start', 'digits', 'setup'] as const) if (seq[key] !== undefined && !whole(seq[key], 0)) problems.push(`${where}: ${key} is ${JSON.stringify(seq[key])}, not a whole number of at least 0`);
        if (problems.length !== before) continue;
        const count = seq.count as number;
        const setup = (seq.setup as number | undefined) ?? 0;
        if (setup >= count) {
          problems.push(`${where}: setup is ${setup}, and a ${count}-frame series has frames 0 to ${count - 1}`);
          continue;
        }
        const sequence = { count, start: (seq.start as number | undefined) ?? 1, digits: (seq.digits as number | undefined) ?? 0, setup };
        out.set(`${skin.name}/${slot}/${placeholder}`, sequence);
        if (hasSlash(skin.name, slot, placeholder)) exact.set(JSON.stringify([skin.name, slot, placeholder]), sequence);
      }
    }
  });
  if (problems.length > 0) throw new CoreInputError(`the model document's sequences: ${problems.join('; ')}`);
  if (exact.size > 0) slashSequences.set(out, exact);
  return out;
}
