import { existsSync, readFileSync } from 'node:fs';
import { arrayAt, numberAt, recordAt, stringAt } from './fields.ts';

/** Decode only the fields the round trip uses. Report both the file and the field on an unreadable result. */
function readReport<T>(
  path: string,
  command: 'diff' | 'check',
  decode: (data: Record<string, unknown>) => T,
): { data: T; issue: null } | { data: null; issue: string } {
  if (!existsSync(path)) return { data: null, issue: `(no ${command} report was written, so nothing was read from one)` };
  try {
    const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
    return { data: decode(recordAt(value, 'report')), issue: null };
  } catch (error) {
    return { data: null, issue: `  FAIL  could not read the ${command} report at ${path}: ${error instanceof Error ? error.message : String(error)}` };
  }
}

interface DiffMeasure {
  id: string;
  what: string;
  matched: number;
  total: number;
  ratio: number;
}

export function readDiffReport(path: string) {
  return readReport(path, 'diff', (report) => {
    const seen = new Set<string>();
    const measuresAt = (block: Record<string, unknown>, at: string): DiffMeasure[] =>
      arrayAt(block.measures, `${at}.measures`).map((raw, index) => {
        const field = `${at}.measures[${index}]`;
        const measure = recordAt(raw, field);
        const id = stringAt(measure.id, `${field}.id`);
        const label = `${field} (${JSON.stringify(id)})`;
        if (seen.has(id)) throw new Error(`${label} repeats a measure ID`);
        seen.add(id);
        const matched = numberAt(measure.matched, `${label}.matched`);
        const total = numberAt(measure.total, `${label}.total`);
        const ratio = numberAt(measure.ratio, `${label}.ratio`);
        if (matched < 0 || total < matched || ratio !== (total === 0 ? 1 : matched / total)) {
          throw new Error(`${label} has ratio ${ratio} for ${matched}/${total}, expected the matching share (1 for 0/0)`);
        }
        return { id, matched, total, ratio, what: stringAt(measure.what, `${label}.what`) };
      });
    const sections: DiffMeasure[] = [];
    const agnostic: DiffMeasure[] = [];
    const reported: DiffMeasure[] = [];
    for (const [index, raw] of arrayAt(report.sections, 'sections').entries()) {
      const at = `sections[${index}]`;
      const section = recordAt(raw, at);
      for (const measure of measuresAt(section, at)) sections.push(measure);
      for (const [key, target] of [['nameAgnostic', agnostic], ['reported', reported]] as const) {
        if (!Object.hasOwn(section, key)) continue;
        const field = `${at}.${key}`;
        for (const measure of measuresAt(recordAt(section[key], field), field)) target.push(measure);
      }
    }
    const header = Object.hasOwn(report, 'header') ? measuresAt(recordAt(report.header, 'header'), 'header') : [];
    if (sections.length === 0 && agnostic.length + reported.length + header.length > 0) {
      throw new Error('sections contain no measures, expected at least one section measure');
    }
    return { sections, agnostic, reported, header };
  });
}

/**
 * Every changed measure, in the order and under the headings used by `diff`.
 * A missing legacy header has its own finding (issue #597, ERT63–65).
 */
export function diffSummaryLines(reportPath: string): string[] {
  return summarizeDiff(readDiffReport(reportPath));
}

export function summarizeDiff(read: ReturnType<typeof readDiffReport>): string[] {
  if (read.data === null) return [read.issue];
  const { sections, agnostic, reported, header } = read.data;
  const blocks = [
    { heading: null, measures: sections },
    { heading: '  name-agnostic — the same two skeletons compared with names thrown away', measures: agnostic },
    { heading: '  reported — unobservable from the frames, so reported and folded into nothing', measures: [...reported, ...header] },
  ];
  const measured = sections.length + agnostic.length + reported.length + header.length;
  if (measured === 0) return ['(the diff report carried no measures — read it before believing this run)'];

  const lines: string[] = [];
  for (const block of blocks) {
    const moved = block.measures.filter((m) => m.ratio !== 1);
    if (moved.length === 0) continue;
    if (block.heading !== null) lines.push(block.heading);
    const indent = block.heading === null ? '  ' : '    ';
    for (const m of moved) {
      lines.push(`${indent}moved  ${m.id}  ${m.matched}/${m.total} (${(m.ratio * 100).toFixed(2)}%) — ${m.what}`);
    }
  }
  if (header.length === 0) {
    lines.push(
      '  the report carries no `skeleton` header block, so the header\'s box was never compared — the `rigc` that wrote ' +
        'it predates the header measures (issue #578), and an absent block must not read here like one that is ' +
        'all 1.000',
    );
  }
  if (lines.length > 0) return lines;
  return [
    `  ${measured} measure(s) — ${sections.length} in the sections, ${agnostic.length} name-agnostic, ${reported.length + header.length} reported ` +
      'and never gating — every one a perfect match',
  ];
}

/** One reading supplies both the per-animation rows and the roll-up over measured frames. */
export function readCheckFigures(path: string): { lines: string[]; mae: number | null } {
  const read = readReport(path, 'check', (report) => {
    const sets = new Set<string>();
    return arrayAt(report.animations, 'animations').map((raw, index) => {
      const at = `animations[${index}]`;
      const row = recordAt(raw, at);
      const animation = row.animation === null ? null : stringAt(row.animation, `${at}.animation`);
      const dir = row.dir === undefined ? null : stringAt(row.dir, `${at}.dir`);
      if (dir !== null) {
        if (sets.has(dir)) throw new Error(`${at}.dir repeats the frame set ${JSON.stringify(dir)}`);
        sets.add(dir);
      }
      const name = animation ?? `(${dir ?? 'setup'})`;
      const compared = numberAt(row.compared, `${at}.compared`);
      if (!Number.isSafeInteger(compared) || compared < 0) {
        throw new Error(`${at}.compared is ${compared}, expected a non-negative frame count`);
      }
      if (compared === 0) return { mae: null, line: `  ${name.padEnd(12)} 0 frame(s)  NOT MEASURED` };
      const mae = numberAt(row.meanMae, `${at}.meanMae`);
      const worstMae = numberAt(row.worstMae, `${at}.worstMae`);
      const drift = numberAt(row.worstDrift, `${at}.worstDrift`);
      const slot = row.worstDriftSlot == null ? null : stringAt(row.worstDriftSlot, `${at}.worstDriftSlot`);
      const frame = slot ? ` on ${slot} @ f${numberAt(row.worstDriftFrame, `${at}.worstDriftFrame`)}` : '';
      return {
        mae,
        line: `  ${name.padEnd(12)} ${compared} frame(s)  mean MAE ${mae.toFixed(4)}  worst ${worstMae.toFixed(4)}` +
          `  worst drift ${drift.toFixed(3)}px${frame}`,
      };
    });
  });
  if (read.data === null) return { lines: [read.issue], mae: null };
  if (read.data.length === 0) return { lines: ['(the check report carried no animations — read it before believing this run)'], mae: null };
  let mae: number | null = null;
  for (const row of read.data) if (row.mae !== null) mae = mae === null ? row.mae : Math.max(mae, row.mae);
  return { lines: read.data.map((row) => row.line), mae };
}
