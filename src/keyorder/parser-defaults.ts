import { PARSER_DEFAULTS, type ParserDefault, type ParserDefaultTable } from './parser-default-table.ts';
import { forEachKindedObject, type Rec } from './walk.ts';

/** `….rotate[3]` → its stem and 3; anything that does not end in an index → null. */
function trailingIndex(path: string): { stem: string; index: number } | null {
  // The stem includes names as written, including any line terminator.
  const m = /^(.*)\[(\d+)\]$/s.exec(path);
  return m === null ? null : { stem: m[1], index: Number(m[2]) };
}

/** An object a row is read on, and — for a timeline key — the key before it. */
export interface ParserReadingSite {
  readonly object: Readonly<Record<string, unknown>>;
  /** The timeline's previous key; null on key 0 and on anything that is not a timeline key. */
  readonly previous: () => ParserReadingSite | null;
}

/**
 * What the parser reads for `field` at `site`: the value written, or the row's
 * where it is absent — `undefined` when the row does not list the field and it
 * is absent.
 */
export function parserReading(row: Readonly<Record<string, ParserDefault>>, site: ParserReadingSite, field: string): unknown {
  if (Object.hasOwn(site.object, field)) return site.object[field];
  if (!Object.hasOwn(row, field)) return undefined;
  const rule = row[field];
  if (rule === undefined || rule === null || typeof rule !== 'object') return rule;
  if ('field' in rule) return parserReading(row, site, rule.field);
  const previous = site.previous();
  return previous === null ? rule.first : parserReading(row, previous, rule.previous);
}

/**
 * Whether the emitter leaves `field` out of the object at `site`: it is
 * written, its row lists it, and the parser reads the same value without it —
 * at the row's `only` value, where the row has one. The one decision, shared by
 * the pass below and by `ingest`, which says a restated default out loud only
 * where this would still write it.
 */
export function parserOmits(row: Readonly<Record<string, ParserDefault>>, site: ParserReadingSite, field: string): boolean {
  if (!Object.hasOwn(site.object, field) || !Object.hasOwn(row, field)) return false;
  const rule = row[field];
  if (rule === undefined) return false;
  const value = site.object[field];
  if (rule !== null && typeof rule === 'object' && 'field' in rule && rule.only !== undefined && !Object.is(value, rule.only)) {
    return false;
  }
  const without: Rec = { ...site.object };
  delete without[field];
  return Object.is(parserReading(row, { object: without, previous: site.previous }, field), value);
}

/**
 * Every key of `skeleton` whose value is the one the 4.3 parser reads in its
 * absence, removed — in place, and returned. Each is decided against the object
 * as its constructor built it, before anything is removed, so a `{ field }` or
 * `{ previous }` row reads exactly what the parser will. `table` is a parameter
 * so the selftest can plant a wrong row; the emitter passes nothing.
 */
export function withoutParserDefaults<T extends object>(skeleton: T, table: ParserDefaultTable = PARSER_DEFAULTS): T {
  const byPath = new Map<string, Rec>();
  const siteAt = (path: string, object: Rec): ParserReadingSite => ({
    object,
    previous: () => {
      const at = trailingIndex(path);
      if (at === null || at.index === 0) return null;
      const stem = `${at.stem}[${at.index - 1}]`;
      const before = byPath.get(stem);
      return before === undefined ? null : siteAt(stem, before);
    },
  });
  const removed: Array<{ object: Rec; field: string }> = [];
  forEachKindedObject(skeleton, (kind, object, path) => {
    byPath.set(path, object);
    const row = table[kind];
    if (row === undefined) return;
    const site = siteAt(path, object);
    for (const field of Object.keys(row)) if (parserOmits(row, site, field)) removed.push({ object, field });
  });
  for (const { object, field } of removed) delete object[field];
  return skeleton;
}
