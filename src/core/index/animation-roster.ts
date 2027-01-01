import { declareName, isRecord } from './fields.ts';

interface SampledTarget {
  name: string;
  timelines: ReadonlyArray<{
    kind: string;
    keys: ReadonlyArray<{
      time: number;
      stated: { time: number };
    }>;
  }>;
}

interface SampledTargets {
  bones: readonly SampledTarget[];
  slots: readonly SampledTarget[];
}

/**
 * Keep the raw row and its index until constraint timelines have been read.
 * Skipping a malformed row must not attach the next row's faults to it.
 */
export function readAnimationRoster<T extends SampledTargets>(
  value: unknown,
  slots: ReadonlySet<string>,
  readTimelines: (raw: Record<string, unknown>, label: string) => T,
  problems: string[],
) {
  const out: Array<{
    raw: Record<string, unknown>;
    index: number;
    name: string;
    slots: string[];
    timelines: T;
    deforms: string[];
  }> = [];
  if (!Array.isArray(value)) {
    problems.push('animations is not a list');
    return out;
  }
  const seen = new Map<string, string>();
  value.forEach((raw, i) => {
    const where = `animations[${i}]`;
    if (!isRecord(raw)) {
      problems.push(`${where} is not an object`);
      return;
    }
    declareName(seen, raw.name, where, problems);
    const label = typeof raw.name === 'string' ? `${where} "${raw.name}"` : where;
    const keyed: string[] = [];
    if (!Array.isArray(raw.slots)) problems.push(`${label}: slots is not a list`);
    else {
      raw.slots.forEach((entry, j) => {
        if (!isRecord(entry) || typeof entry.name !== 'string') problems.push(`${label}: slots[${j}] names no slot`);
        else if (!slots.has(entry.name)) problems.push(`${label}: slots[${j}] "${entry.name}" is not a slot of this document`);
        else keyed.push(entry.name);
      });
    }
    const deforms: string[] = [];
    // The timeline reader below diagnoses malformed names. Coercing an
    // object here could throw before it reports the offending field.
    for (const skin of namedRows(raw.attachments)) {
      for (const slot of namedRows(skin.slots)) {
        for (const att of namedRows(slot.attachments)) {
          if (att.deform !== undefined) deforms.push(`${skin.name}/${slot.name}/${att.name}`);
        }
      }
    }
    const before = problems.length;
    const timelines = readTimelines(raw, label);
    // On a valid read these indices still match the source. A malformed row
    // can be compacted by the reader and already has its own diagnostic.
    if (problems.length === before) checkStoredTimes(timelines, label, problems);
    out.push({ raw, index: i, name: typeof raw.name === 'string' ? raw.name : '', slots: keyed, timelines, deforms });
  });
  return out;
}

type NamedRow = Record<string, unknown> & { name: string };

function namedRows(value: unknown): NamedRow[] {
  return Array.isArray(value) ? value.filter((row): row is NamedRow => isRecord(row) && typeof row.name === 'string') : [];
}

/** Distinct stated times can become one usable sample time after storage. */
function checkStoredTimes(timelines: SampledTargets, label: string, problems: string[]): void {
  for (const group of ['bones', 'slots'] as const) {
    timelines[group].forEach((target, i) => {
      target.timelines.forEach((timeline, j) => {
        timeline.keys.forEach((key, k) => {
          const previous = timeline.keys[k - 1]?.time;
          if (previous !== key.time || !Number.isFinite(key.time)) return;
          const where = `${label}.${group}[${i}] "${target.name}".timelines[${j}] "${timeline.kind}".keys[${k}]`;
          problems.push(`${where}: time ${key.stated.time} stores as ${key.time}, expected a float32 time after the previous key's ${previous}`);
        });
      });
    });
  }
}
