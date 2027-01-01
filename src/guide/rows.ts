import { GUIDE_FILE, GUIDE_RULE_TABLES_ELSEWHERE } from './contract.ts';
import { closesFence, FENCE, guideHeadings, type GuideHeading } from './markdown.ts';

/** A rule row: the rule its first cell names, the row's text, where it is, and the table it sits in. */
export interface GuideRow {
  rule: string;
  /** The row as written. */
  text: string;
  file: string;
  line: number;
  /** The table's header row and its separator, so the cells can be read by their column. */
  header: string[];
  /** The nearest heading above the row. */
  heading: GuideHeading | null;
  /** The anchor id the first cell opens with, or `null` when it carries none. */
  anchor: string | null;
}

/** A rule name as a row spells it: upper-case words joined by `_`, a `<WORD>` standing for a family's member. */
const RULE_CELL = /^\|\s*(?:<a id="([^"]*)"><\/a>)?`([A-Z][A-Z0-9]*(?:<[A-Z]+>)?(?:_(?:[A-Z0-9]+|<[A-Z]+>))*)`\s*\|/;

/**
 * Every rule row of a text. With `section` the rows are those under that
 * heading, up to the next heading of its level or above — the one table of
 * rules a document other than the guide holds; without it, every row of the
 * text whose code carries an underscore (the module comment says why).
 */
export function guideRows(text: string, file: string, section?: string): GuideRow[] {
  const heads = guideHeadings(text);
  const lines = text.split('\n');
  let from = 1;
  let to = lines.length;
  if (section !== undefined) {
    const at = heads.findIndex((h) => `${'#'.repeat(h.level)} ${h.title}`.startsWith(section));
    if (at < 0) return [];
    const next = heads.slice(at + 1).find((h) => h.level <= heads[at].level);
    from = heads[at].line + 1;
    to = next === undefined ? lines.length : next.line - 1;
  }
  const out: GuideRow[] = [];
  let fence: string | null = null;
  let header: string[] = [];
  let h = 0;
  let heading: GuideHeading | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    while (h < heads.length && heads[h].line <= i + 1) heading = heads[h++];
    const opens = FENCE.exec(line);
    if (opens !== null) {
      if (fence === null) fence = opens[1];
      else if (closesFence(line, fence)) fence = null;
      continue;
    }
    if (fence !== null) continue;
    if (line.startsWith('|') && i + 1 < lines.length && /^\|\s*:?-{3,}/.test(lines[i + 1])) header = [line, lines[i + 1]];
    if (i + 1 < from || i + 1 > to) continue;
    const row = RULE_CELL.exec(line);
    if (row === null) continue;
    if (section === undefined && !row[2].includes('_')) continue;
    out.push({ rule: row[2], text: line, file, line: i + 1, header, heading, anchor: row[1] ?? null });
  }
  return out;
}

/** Whether a family row's code (`ATTACHMENT_<TYPE>`) spells `rule`. */
export function familySpells(family: string, rule: string): boolean {
  if (!family.includes('<')) return false;
  const pattern = family.split(/<[A-Z]+>/).map((part) => part.replace(/[^A-Z0-9_]/g, '')).join('[A-Z0-9]+');
  return new RegExp(`^${pattern}$`).test(rule);
}

/** The documents `guide` reads, as their texts: the guide, and each other document a rule table lives in. */
export interface GuideTexts {
  guide: string;
  /** By file, as `GUIDE_RULE_TABLES_ELSEWHERE` names them; a file that could not be read is absent. */
  elsewhere: Readonly<Record<string, string>>;
}

/** Every rule row `guide` can print: the guide's, then each other document's table. */
export function allRuleRows(texts: GuideTexts): GuideRow[] {
  const rows = guideRows(texts.guide, GUIDE_FILE);
  for (const table of GUIDE_RULE_TABLES_ELSEWHERE) {
    if (!Object.hasOwn(texts.elsewhere, table.file)) continue;
    const text = texts.elsewhere[table.file];
    if (text !== undefined) rows.push(...guideRows(text, table.file, table.heading));
  }
  return rows;
}

/**
 * The rows that answer for `rule`: its own rows, in the guide first; or, where
 * it has none anywhere, the family rows that spell it. Empty when nothing does.
 */
export function rowsFor(rule: string, rows: readonly GuideRow[]): GuideRow[] {
  const own = rows.filter((row) => row.rule === rule);
  if (own.length > 0) return own;
  return rows.filter((row) => familySpells(row.rule, rule));
}
