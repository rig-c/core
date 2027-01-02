/**
 * Markdown tables and JSON document formatting for `tools/pack_anchor.ts`.
 */
import { ANCHOR_COLUMNS, PACK_ANCHOR_SPEC, type AnchorRow, type EdgeRow, type TracedPack, type TracedRow } from './types.ts';

function count(n: number): string {
  if (!Number.isFinite(n)) return '—';
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** `min / median / max` of a list of whole numbers, or `—`. */
function spread(values: readonly number[]): string {
  if (values.length === 0) return '—';
  const s = values.slice().sort((a, b) => a - b);
  return `${s[0]} / ${s[Math.floor((s.length - 1) / 2)]} / ${s[s.length - 1]}`;
}

function ratio(n: number, d: number): string {
  return Number.isFinite(n) && Number.isFinite(d) && d > 0 ? `${(n / d).toFixed(2)}x` : '—';
}

function share(n: number, d: number): string {
  return Number.isFinite(n) && Number.isFinite(d) && d > 0 ? (n / d).toFixed(3) : '—';
}

function refusalNote(p: TracedPack): string {
  const parts = Object.entries(p.refused).map(([why, n]) => `${n} ${why}`);
  return parts.length === 0 ? '' : ` (rect: ${parts.join(', ')})`;
}

/** The table as markdown lines: the census, then the pages and the cost. */
export function anchorTable(rows: readonly AnchorRow[]): string[] {
  const out: string[] = [];
  out.push('| set | cells | mesh cells | inset | dx min / median / max | dy min / median / max | first pass: refused by the page edge | first pass: cells missed | duplicates |');
  out.push('| --- | ---: | ---: | ---: | --- | --- | ---: | ---: | ---: |');
  for (const r of rows) {
    if (r.refused !== null) {
      out.push(`| ${r.name} | REFUSED: ${r.refused} | | | | | | | |`);
      continue;
    }
    out.push(`| ${r.name} | ${r.cells} | ${r.meshCells} | ${r.insets.length} | ${spread(r.insets.map(([dx]) => dx))} | ${spread(r.insets.map(([, dy]) => dy))} | ${count(r.firstPass.refused)} | ${r.firstPass.missed} | ${r.duplicates} |`);
  }
  out.push('');
  out.push(`| set | edges | rect | ${ANCHOR_COLUMNS.map((a) => (a === 'polygon' ? 'polygon (kept)' : `${a} alone`)).join(' | ')} |`);
  out.push(`| --- | --- | --- | ${ANCHOR_COLUMNS.map(() => '---').join(' | ')} |`);
  const sums: Record<'free' | 'pot', { rect: number; polygon: Record<string, number> }> = { free: { rect: 0, polygon: {} }, pot: { rect: 0, polygon: {} } };
  for (const r of rows) {
    for (const edges of ['free', 'pot'] as const) {
      const e = r[edges];
      if (e === null) continue;
      sums[edges].rect += e.rect.area;
      const cells = ANCHOR_COLUMNS.map((a) => {
        const p = e.polygon[a];
        sums[edges].polygon[a] = (sums[edges].polygon[a] ?? 0) + p.area;
        const marks = [...(p.area > e.polygon.box.area ? ['>box'] : []), ...(p.area > e.rect.area ? ['>rect'] : [])];
        return `${p.pages} = ${count(p.area)}${marks.length === 0 ? '' : ` **${marks.join(' ')}**`}${a === 'polygon' ? ` (${e.kept})` : ''}`;
      });
      out.push(`| ${r.name} | ${edges} | ${e.rect.pages} = ${count(e.rect.area)} | ${cells.join(' | ')} |`);
    }
  }
  const measured = rows.filter((r) => r.refused === null).length;
  const refusedNote = `over ${measured} measured set(s); ${rows.length - measured} refused`;
  for (const edges of ['free', 'pot'] as const) out.push(`| **Σ** ${refusedNote} | ${edges} | ${count(sums[edges].rect)} | ${ANCHOR_COLUMNS.map((a) => count(sums[edges].polygon[a] ?? 0)).join(' | ')} |`);
  out.push('');
  out.push(`| set | rect splits | ${ANCHOR_COLUMNS.map((a) => `${a === 'polygon' ? 'polygon (every candidate)' : a} splits (x rect)`).join(' | ')} | deterministic |`);
  out.push(`| --- | ---: | ${ANCHOR_COLUMNS.map(() => '---:').join(' | ')} | --- |`);
  for (const r of rows) {
    if (r.cost === null) continue;
    const c = r.cost;
    out.push(`| ${r.name} | ${count(c.rect.splits)} | ${ANCHOR_COLUMNS.map((a) => `${count(c.polygon[a].splits)} (${ratio(c.polygon[a].splits, c.rect.splits)})`).join(' | ')} | ${r.deterministic === true ? 'yes' : 'NO'} |`);
  }
  if (rows.some((r) => r.traced !== undefined)) out.push('', ...tracedTable(rows));
  return out;
}

/** `--trace-regions` markdown table. */
export function tracedTable(rows: readonly AnchorRow[]): string[] {
  const withTrace = rows.filter((r) => r.traced !== undefined && r.free !== null && r.pot !== null);
  const first = withTrace[0]?.traced;
  if (first === undefined) return [];
  const t = `traced:t=${first.tolerance}`;
  const out: string[] = [
    `Region-kind regions packed by their traced contour: traced:0 = the corner-lattice outline at threshold 1, unsimplified, no margin; ${t} = buildContourMesh at tolerance ${first.tolerance}, margin ${first.margin}, maxVertices ${first.maxVertices}, alpha 1. A refused region keeps its rectangle and is counted by reason.`,
    '',
    `| set | edges | rect | polygon | ratio | traced:0 | ratio | ${t} | ratio | by contour / region-kind, traced:0 | by contour / region-kind, ${t} | deterministic |`,
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |',
  ];
  const sums = { free: { rect: 0, polygon: 0, lattice: 0, mesher: 0 }, pot: { rect: 0, polygon: 0, lattice: 0, mesher: 0 } };
  const regions = { kind: 0, lattice: 0, mesher: 0 };
  for (const r of withTrace) {
    const tr = r.traced as TracedRow;
    regions.kind += tr.lattice.regionKind;
    regions.lattice += tr.lattice.byContour;
    regions.mesher += tr.mesher.byContour;
    for (const edges of ['free', 'pot'] as const) {
      const e = r[edges] as EdgeRow;
      const rect = e.rect.area;
      const poly = e.polygon.polygon.area;
      const l = tr.lattice[edges];
      const m = tr.mesher[edges];
      sums[edges].rect += rect;
      sums[edges].polygon += poly;
      sums[edges].lattice += l.area;
      sums[edges].mesher += m.area;
      out.push(
        `| ${r.name} | ${edges} | ${count(rect)} | ${count(poly)} | ${share(poly, rect)} | ${l.pages} = ${count(l.area)} (${l.kept}) | ${share(l.area, rect)} | ${m.pages} = ${count(m.area)} (${m.kept}) | ${share(m.area, rect)} | ` +
          `${tr.lattice.byContour} / ${tr.lattice.regionKind}${refusalNote(tr.lattice)} | ${tr.mesher.byContour} / ${tr.mesher.regionKind}${refusalNote(tr.mesher)} | ${tr.lattice.deterministic && tr.mesher.deterministic ? 'yes' : 'NO'} |`,
      );
    }
  }
  for (const edges of ['free', 'pot'] as const) {
    const s = sums[edges];
    out.push(
      `| **Σ** over ${withTrace.length} built set(s) | ${edges} | ${count(s.rect)} | ${count(s.polygon)} | ${share(s.polygon, s.rect)} | ${count(s.lattice)} | ${share(s.lattice, s.rect)} | ${count(s.mesher)} | ${share(s.mesher, s.rect)} | ` +
        `${regions.lattice} / ${regions.kind} | ${regions.mesher} / ${regions.kind} | |`,
    );
  }
  const untraced = rows.filter((r) => r.refused === null && r.traced === undefined).length;
  if (untraced > 0) out.push('', `${untraced} measured set(s) have no build behind them (a generator seed or a --regions set: no region attachment, no art to trace) and carry no traced reading.`);
  return out;
}

/** The JSON document: the rows, key order fixed. */
export function anchorText(rows: readonly AnchorRow[]): string {
  return `${JSON.stringify({ spec: PACK_ANCHOR_SPEC, sets: rows }, null, 2)}\n`;
}
