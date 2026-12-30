import { ORACLE_EPS_DET } from './document.ts';
import { GRID_METRIC, RAW_METRIC } from './metric.ts';

export interface OracleTolerance {
  xy: number;
  m: number;
}

interface Worst {
  d: number;
  what: string;
}

/** One row of the comparison: the setup pose, or one animation. */
export interface OracleRowReport {
  name: string;
  samples: number;
  boneSamples: number;
  exact: number;
  over: number;
  excluded: number;
  worstXy: Worst;
  worstM: Worst;
  vertices: number;
  verticesOver: number;
  worstVertex: Worst;
  mismatches: Record<string, number>;
  /** Every named difference, in the order found; `first` is the first. */
  findings: string[];
}

export interface OracleComparison {
  /** Two `--raw` documents (issue #966): every worst below is in ulps, and every tolerance was 0. */
  raw?: boolean;
  identical: boolean;
  /**
   * `<block>: not produced by <dumper>[ — why]`, one per block exactly one side
   * leaves absent, in document order. Neither compared nor counted: IDENTICAL
   * is a statement about the blocks both documents carry.
   */
  skipped: string[];
  rows: OracleRowReport[];
  /** Differences that belong to no row: rosters, constraints, parameters. */
  document: string[];
  first: string | null;
  worstXy: number;
  worstM: number;
  worstVertex: number;
  excluded: number;
  boneSamples: number;
}

export function newRow(name: string): OracleRowReport {
  return {
    name,
    samples: 0,
    boneSamples: 0,
    exact: 0,
    over: 0,
    excluded: 0,
    worstXy: { d: 0, what: '' },
    worstM: { d: 0, what: '' },
    vertices: 0,
    verticesOver: 0,
    worstVertex: { d: 0, what: '' },
    mismatches: {},
    findings: [],
  };
}

/** The report `compare` prints, one line per row, then the verdict. */
export function comparisonLines(c: OracleComparison, listed = 5): string[] {
  const { fmt } = c.raw === true ? RAW_METRIC : GRID_METRIC;
  const out: string[] = [];
  for (const s of c.skipped) out.push(`  SKIP  ${s}`);
  for (const d of c.document.slice(0, listed * 4)) out.push(`  DOC   ${d}`);
  if (c.document.length > listed * 4) out.push(`  DOC   … ${c.document.length - listed * 4} more`);
  for (const row of c.rows) {
    const kinds = Object.entries(row.mismatches)
      .sort((x, y) => (x[0] < y[0] ? -1 : 1))
      .map(([k, v]) => `${k}×${v}`);
    out.push(
      `  ${row.findings.length === 0 ? 'SAME' : 'DIFF'}  ${row.name === '(setup)' ? '(setup)' : JSON.stringify(row.name)}: ` +
        `${row.samples} sample(s), ${row.boneSamples} bone-sample(s) compared (${row.exact} exact), ${row.over} over tolerance, ` +
        `${row.excluded} excluded (|det| < ${ORACLE_EPS_DET}); worst Δxy ${fmt(row.worstXy.d)}${row.worstXy.what ? ` (${row.worstXy.what})` : ''}, ` +
        `worst Δabcd ${fmt(row.worstM.d)}${row.worstM.what ? ` (${row.worstM.what})` : ''}; ${row.vertices} vertex-sample(s), ` +
        `${row.verticesOver} attachment-sample(s) over, worst Δvertex ${fmt(row.worstVertex.d)}${row.worstVertex.what ? ` (${row.worstVertex.what})` : ''}` +
        (kinds.length === 0 ? '' : `; mismatches ${kinds.join(' ')}`),
    );
    for (const f of row.findings.slice(0, listed)) out.push(`          ${f}`);
    if (row.findings.length > listed) out.push(`          … ${row.findings.length - listed} more`);
  }
  out.push(
    (c.identical
      ? `IDENTICAL — ${c.boneSamples} bone-sample(s) over ${c.rows.length} row(s), ${c.excluded} excluded as ill-conditioned`
      : `DIFF — first difference: ${c.first}`) +
      (c.skipped.length === 0 ? '' : `; ${c.skipped.length} block(s) SKIPPED, not compared: ${c.skipped.map((x) => x.slice(0, x.indexOf(':'))).join(', ')}`),
  );
  return out;
}
