import { GUIDE_SECTION_KNOWN, GUIDE_RULE_KNOWN, guideAnswer, guideHeadings, guideRows } from '../../../src/guide.ts';
import { probeDetail } from '../../support/report.ts';

export function runBoundaryControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const ingestFile = 'docs/INGEST.md';
  const ingest = [
    '~~~markdown',
    '#### Every finding code inside a fence',
    '~~~',
    '#### Every finding code, and what to do about it',
    '| Code | Detail |',
    '| ---- | ------ |',
    '| `DURATION` | Measured time |',
    '',
  ].join('\r\n');
  {
    const lead = '# 🌱\r\n';
    const guide = lead + '## 3. Chapter\r\n### 3.1 Section\r\n| `A_TEST` | detail |\r\n';
    const chapter = guideHeadings(guide)[1];
    const section = guideAnswer('§3.1', { guide, elsewhere: {} });
    const rule = guideAnswer('DURATION', { guide, elsewhere: { [ingestFile]: ingest } });
    const rows = guideRows(guide, 'docs/AUTHORING.md');
    const probes = [
      ...(chapter?.line === 2 && chapter.offset === new TextEncoder().encode(lead).length ? [] : ['the chapter lost its line or UTF-8 offset']),
      ...(section.ok && section.lines[1].startsWith('### 3.1 Section\r\n') ? [] : ['the CRLF section did not print its heading and body']),
      ...(rows[0]?.heading?.title === '3.1 Section' ? [] : ['the rule lost its heading']),
      ...(rule.ok && rule.lines[0].startsWith(`${ingestFile}, line 7 — under "Every finding code, and what to do about it"`) ? [] : ['the CRLF finding-code table or its heading went missing']),
    ];
    say('GD14_CRLF_HEADINGS_KEEP_THEIR_LINE_AND_BYTE_POSITIONS', probes.length === 0,
      probeDetail(probes.length === 0, probes, 'the section and both tables are read under their real headings, with a UTF-8 byte offset'),
      'a checkout with CRLF still carries the lines that section and finding-code lookup need');
  }
  {
    const findingTable = ingest.replaceAll('\r\n', '\n');
    const elsewhere = Object.create({ [ingestFile]: findingTable }) as Record<string, string>;
    const absent = guideAnswer('DURATION', { guide: '', elsewhere });
    const present = guideAnswer('DURATION', { guide: '', elsewhere: { [ingestFile]: findingTable } });
    const held = !absent.ok && absent.rule === GUIDE_RULE_KNOWN && present.ok;
    say('GD15_AN_INHERITED_DOCUMENT_CANNOT_ANSWER_FOR_AN_ABSENT_FILE', held,
      held ? 'only the own document is read' : 'the absent document answered, or the own document did not',
      'the elsewhere record describes which documents were actually supplied');
  }
  {
    const guide = '## 7. First\n### 7.1 First child\n## 7. Second\n### 7.1 Other child\n### 7.2 Other sibling\n';
    const texts = { guide, elsewhere: {} };
    const chapter = guideAnswer('§7', texts, { all: true });
    const missing = guideAnswer('§7.9', texts);
    const probes = [
      ...(chapter.ok && chapter.lines.length === 3 && chapter.lines[1].endsWith('First child') &&
        chapter.lines[2] === '## 7. First\n### 7.1 First child' ? [] : ['the first chapter indexed children from the repeated chapter']),
      ...(!missing.ok && missing.rule === GUIDE_SECTION_KNOWN && missing.detail.endsWith('whose sections are: §7.1')
        ? [] : ['the missing-section refusal suggested a child from the repeated chapter']),
    ];
    say('GD16_A_SECTION_ONLY_INDEXES_CHILDREN_INSIDE_ITS_SPAN', probes.length === 0,
      probeDetail(probes.length === 0, probes, 'with a repeated chapter number, the first match and its missing-child refusal list its own child once'),
      'a numbered heading beyond the selected chapter cannot describe that chapter');
  }
}
