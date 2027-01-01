/**
 * `rigc guide` — read exactly the row of the guide a failure line names, or one
 * numbered section of it, from the shipped `docs/AUTHORING.md` at the moment of
 * the call (issue #1397, the form shared word for word with rig-c/parts#343).
 *
 * ⭐ **The guide stays one ledger.** Nothing here keeps a copy, an index or a
 * generated split of it: every read is a slice of the file's text as it is on
 * disk when the command runs, so there is nothing to drift. The one other file
 * read is the one a code's row lives in when that is not AUTHORING — `ingest`'s
 * finding codes, whose table is `docs/INGEST.md`'s *Every finding code* — and
 * the output names the file it read.
 *
 * Pure: the texts come in as arguments and the lines go out as values, so the
 * CLI owns the reading of the files and the selftest can plant on a text.
 *
 * 📐 What counts as a **rule row** is grammar, not a hand-kept list of tables: a
 * table row (outside a code fence) whose first cell is one code span naming a
 * rule — `` `A20_MESH_WEIGHTS_COHERENT` ``, optionally after its web anchor. In
 * AUTHORING a rule name carries an underscore, which is what tells a rule from
 * the other upper-case words tables there key on (the `BLOCK`/`JUDGE`/`LOSS`
 * gutters, a picture's `REFERENCE` pane); in INGEST's finding-code table every
 * row is a rule, `DURATION` included. A row whose code holds a `<WORD>` is a
 * **family** — `ATTACHMENT_<TYPE>` — and answers for every code it spells
 * (`ATTACHMENT_POINT`) that has no row of its own.
 *
 * 📐 A section is addressed the way the shared form fixes it (HQ's ruling on
 * rig-c/parts#343): `§<n>` is the `## <n>.` heading, and `§<n>.<m>` is the m-th
 * `###` under it, **counted** when the guide is read — never a number read off
 * the heading. AUTHORING also writes the number into each `###`, so the two
 * must agree, and `numberingFaults` is what says where they do not.
 */

import { GUIDE_FILE, GUIDE_RULE_KNOWN, GUIDE_RULE_TABLES_ELSEWHERE, GUIDE_SECTION_KNOWN, type GuideAnswer } from './contract.ts';
import { guideSections, type GuideSection } from './markdown.ts';
import { nearestNames } from './nearest.ts';
import { allRuleRows, rowsFor, type GuideTexts } from './rows.ts';

function kb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/** The `§` address of the section a line of the guide sits in — its deepest addressed heading; `null` outside every numbered section. */
function addressOfLine(sections: readonly GuideSection[], line: number): string | null {
  let best: GuideSection | null = null;
  for (const s of sections) if (s.firstLine <= line && line <= s.lastLine && (best === null || s.heading.level > best.heading.level)) best = s;
  return best === null ? null : best.address;
}

/** A section's children — the addresses one level below it, in the order the guide gives them; `null` is the guide itself. */
function childrenOf(sections: readonly GuideSection[], parent: GuideSection | null): GuideSection[] {
  if (parent === null) return sections.filter((s) => s.heading.level === 2);
  return sections.filter((s) =>
    s.heading.level === parent.heading.level + 1 && s.firstLine > parent.firstLine && s.lastLine <= parent.lastLine,
  );
}

/**
 * `rigc guide <RULE>` and `rigc guide §<n>[.<m>[.<k>]]`, over the texts as read, in the printed form HQ fixed for
 * both packages on rig-c/parts#343:
 *
 * - a rule: per row, `docs/AUTHORING.md §<addr>, line <N> — under "<heading>"`, then the row verbatim;
 * - a section: `docs/AUTHORING.md §<addr> "<title>", lines <a>–<b>, <X.X> KB`, then — when it has children — one
 *   `§<addr>  <X.X KB>  <title>` line per child, then its heading and own prose;
 *   `all` includes its children's bodies too. A leaf is always printed verbatim.
 *   The header and index sizes describe the full ledger spans, not the shortened answer;
 * - an unknown rule or section: a refusal by `GUIDE_RULE_KNOWN` / `GUIDE_SECTION_KNOWN`.
 */
export function guideAnswer(asked: string, texts: GuideTexts, options: { all?: boolean } = {}): GuideAnswer {
  const sections = guideSections(texts.guide);
  if (asked.startsWith('§')) {
    const address = asked.slice(1);
    const section = sections.find((s) => s.address === address);
    if (section === undefined) {
      // The deepest section the address names a prefix of, and its sections: §5.9 -> §5 and §5.1…§5.4.
      const parts = address.split('.');
      let deepest: GuideSection | null = null;
      for (let n = parts.length - 1; n >= 1 && deepest === null; n--) deepest = sections.find((s) => s.address === parts.slice(0, n).join('.')) ?? null;
      const kids = childrenOf(sections, deepest).map((s) => `§${s.address}`);
      const where = deepest === null ? `the guide itself, ${GUIDE_FILE}` : `§${deepest.address} "${deepest.heading.title}"`;
      return {
        ok: false,
        rule: GUIDE_SECTION_KNOWN,
        detail: `"${asked}" — no such section; the deepest that exists is ${where}, whose sections are: ${kids.length === 0 ? 'none' : kids.join(', ')}`,
      };
    }
    const lines = [`${GUIDE_FILE} §${section.address} "${section.heading.title}", lines ${section.firstLine}–${section.lastLine}, ${kb(section.end - section.start)}`];
    // A chapter lists its ###, a ### its #### — each with the address that prints it, its size and its title.
    const subs = childrenOf(sections, section);
    const lastLine = !options.all && subs.length > 0 ? subs[0].firstLine - 1 : section.lastLine;
    const body = texts.guide.split('\n').slice(section.firstLine - 1, lastLine).join('\n').replace(/\n+$/, '');
    const wide = Math.max(0, ...subs.map((sub) => sub.address.length + 1));
    const wideKb = Math.max(0, ...subs.map((sub) => kb(sub.end - sub.start).length));
    for (const sub of subs) lines.push(`${`§${sub.address}`.padEnd(wide)}  ${kb(sub.end - sub.start).padStart(wideKb)}  ${sub.heading.title}`);
    lines.push(body);
    return { ok: true, lines };
  }
  const rows = allRuleRows(texts);
  const found = rowsFor(asked, rows);
  if (found.length === 0) {
    return {
      ok: false,
      rule: GUIDE_RULE_KNOWN,
      // The files actually searched, named (HQ on rig-c/parts#343): the guide, then each other document a rule table lives in.
      detail: `"${asked}" — no row in ${[GUIDE_FILE, ...GUIDE_RULE_TABLES_ELSEWHERE.map((t) => t.file)].join(' or ')} names it; the nearest: ${nearestNames(asked, rows.map((r) => r.rule)).join(', ')}`,
    };
  }
  const lines: string[] = [];
  for (const row of found) {
    const address = row.file === GUIDE_FILE ? addressOfLine(sections, row.line) : null;
    const where = `${row.file}${address === null ? '' : ` §${address}`}, line ${row.line}`;
    lines.push(`${where} — under "${row.heading === null ? '(no heading)' : row.heading.title}"`);
    if (row.rule !== asked) lines.push(`${asked} has no row of its own; the row for the family ${row.rule}, which spells it, answers for it`);
    lines.push(row.text);
  }
  return { ok: true, lines };
}
