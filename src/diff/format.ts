import type { DiffMeasure, DiffReport, DiffSection } from './report-types.ts';

/**
 * `skeleton 1.000 · bones 1.000 · …`, the same one-line shape `reportedFigures`
 * has, and with no roll-up for the same reason: a mean over "did the times move"
 * and "did the vertices move" is a number with no referent.
 */
export function valueFigures(measures: DiffMeasure[]): string {
  return measures.map((m) => `${m.id.slice(m.id.indexOf('.') + 1)} ${fmt(m.ratio)}`).join(' · ');
}

const fmt = (n: number): string => n.toFixed(3);

/**
 * `mesh_edges 1.000 · key_density 0.333`, or `null` when nothing is reported.
 *
 * Every reported measure by name, and no roll-up of any kind: these have unlike
 * units, so a digest over them would be the mean `DiffReported` exists to
 * refuse. The section is dropped from the id because the ids are unique across
 * the report and the line is a summary.
 */
export function reportedFigures(report: DiffReport): string | null {
  const measures = [...report.sections.flatMap((s) => s.reported?.measures ?? []), ...report.header.measures];
  if (measures.length === 0) return null;
  return measures.map((m) => `${m.id.slice(m.id.indexOf('.') + 1)} ${fmt(m.ratio)}`).join(' · ');
}

/** `bones 0.567 (name-matched) · 1.000 (name-agnostic)`, or just the one figure. */
export function sectionFigures(section: DiffSection): string {
  const matched = `${fmt(section.ratio)} (name-matched)`;
  return section.nameAgnostic === undefined
    ? `${section.name} ${matched}`
    : `${section.name} ${matched} · ${fmt(section.nameAgnostic.ratio)} (name-agnostic)`;
}

function measureLines(measures: DiffMeasure[], strip: number): string[] {
  return measures.map((m) => {
    const counts = `${m.matched}/${m.total}`;
    return `      ${fmt(m.ratio)}  ${m.id.slice(strip).padEnd(28)} ${counts.padEnd(11)} ${m.what}${m.note ? `  — ${m.note}` : ''}`;
  });
}

export function diffLines(report: DiffReport, labels: { candidate: string; reference: string }): string[] {
  const lines: string[] = [];
  lines.push(`  candidate  ${labels.candidate}`);
  lines.push(`  reference  ${labels.reference}`);
  const keys = Object.keys(report.reference);
  lines.push(`  ..         ${keys.map((k) => `${k}=${report.candidate[k]}/${report.reference[k]}`).join('  ')}   (candidate/reference)`);
  lines.push('');
  // The `skeleton` block, first because that is where it sits in the file, and
  // with `(no mean)` for the same reason a section's `(reported)` block has one.
  lines.push(
    `  ${'skeleton (reported)'.padEnd(21)} (no mean)   over ${report.header.measures.length} measures` +
      '  — the header\'s setup-pose bounding box, which no reading of the frames could decide',
  );
  lines.push(...measureLines(report.header.measures, 'skeleton.'.length));
  lines.push('');
  // Wide enough for `bones (name-agnostic)` and `animations (reported)`, both
  // exactly 21, so that most of a section's headings line their figures up
  // under each other and read as a pair.
  //
  // ⚠️ Two headings are longer and push their own figure right instead:
  // `attachments (reported)`, which has done so since that block existed, and
  // `animations (name-agnostic)` (issue #720). Widening the column is the
  // obvious repair and it is the wrong one — it moves every heading line of
  // every report, and those lines are quoted verbatim in `docs/LADDER.md` and
  // in the landed run records under `bench/runs/`, which are sealed. A
  // cosmetic alignment is not worth a byte change in every transcript already
  // written, and the overflow is visible rather than silent.
  const head = (label: string, ratio: number, n: number): string =>
    `  ${label.padEnd(21)} mean ${fmt(ratio)}  over ${n} measures`;
  for (const section of report.sections) {
    lines.push(head(section.name, section.ratio, section.measures.length));
    lines.push(...measureLines(section.measures, section.name.length + 1));
    const agnostic = section.nameAgnostic;
    if (agnostic) {
      lines.push('');
      lines.push(
        `${head(`${section.name} (name-agnostic)`, agnostic.ratio, agnostic.measures.length)}` +
          '  — the same two skeletons compared with names thrown away' +
          // The pairing is part of the figure, not decoration: see `DiffAgnostic.pairedBy`.
          (agnostic.pairedBy === undefined ? '' : `, ${agnostic.pairedBy}`),
      );
      lines.push(...measureLines(agnostic.measures, section.name.length + '.agnostic.'.length));
    }
    // No mean on this heading, and the absence is the statement: see
    // `DiffReported`. `(no mean)` sits where `mean 0.000` would, so the column
    // the eye follows down the report is unbroken.
    const reported = section.reported;
    if (reported) {
      lines.push('');
      lines.push(
        `  ${`${section.name} (reported)`.padEnd(21)} (no mean)   over ${reported.measures.length} ` +
          `measure${reported.measures.length === 1 ? '' : 's'}` +
          '  — unobservable from the frames, so reported and folded into nothing',
      );
      lines.push(...measureLines(reported.measures, section.name.length + 1));
    }
    lines.push('');
  }
  lines.push('  There is no overall score, on purpose: a section mean is an average of the');
  lines.push('  measures printed under it, and averaging those together would hide which');
  lines.push('  half of a rig is wrong. Read the measures.');
  lines.push('');
  lines.push('  `bones` and `slots` carry two figures because most of their measures are');
  lines.push('  keyed on names, and a candidate is entitled to its own. They are two');
  lines.push('  comparisons, not two halves of one: name-agnostic 1.000 beside a low');
  lines.push('  name-matched figure means the shape is right and the vocabulary differs.');
  lines.push('');
  lines.push('  `animations` carries the same pair, and only once something has PAIRED the two');
  lines.push('  sides\' shots: `--as <candidate>=<reference>`, or one animation each side, which');
  lines.push('  pairs by position. With neither there is no reading of which shot is which, so');
  lines.push('  the block is absent rather than guessed — and its absence beside `names` 0.000');
  lines.push('  is the report saying the candidate named its shots itself and nothing said how.');
  lines.push('');
  lines.push('  `skeleton` is the file\'s own header block and reports two measures for its box.');
  lines.push('  It has no mean for the reason a `(reported)` block never does, and it never');
  lines.push('  gates for two: no reading of the frames recovers a setup-pose bounding box, and');
  lines.push('  each side\'s box is its writer\'s own arithmetic.');
  lines.push('');
  lines.push('  A `(reported)` block has no mean because its measures have unlike units, and');
  lines.push('  it stays out of the section mean above it for the same reason no clause may');
  lines.push('  read it: no reading of the reference frames could have decided these. They are');
  lines.push('  findings against the reference export all the same — each states its own');
  lines.push('  convention, and a rate states which side is the bigger one.');
  return lines;
}
