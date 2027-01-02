/**
 * Markdown table and JSON document formatters for `tools/hull_ceiling.ts`.
 */
import { CEILING_SPEC, type CeilingRow } from './types.ts';

function ratio(n: number, d: number): string {
  return d > 0 ? (n / d).toFixed(3) : '—';
}

function count(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function fallbackNote(row: CeilingRow): string {
  const parts: string[] = [];
  const empty = Object.entries(row.emptyRegions).sort(([a], [b]) => Number(a) - Number(b));
  if (empty.length > 0) {
    const n = empty.reduce((t, [, v]) => t + v, 0);
    parts.push(`${n} region(s) with a rectangle read no texel of alpha > 0 (${empty.map(([p, v]) => `${v} on page ${p}`).join(', ')} of ${row.pages.length}; per region in --json)`);
  }
  if (row.emptyPages.length > 0) parts.push(`page(s) ${row.emptyPages.join(', ')} of ${row.pages.length} hold no texel of alpha > 0 anywhere`);
  if (row.fallbacks.selfIntersecting > 0) parts.push(`${row.fallbacks.selfIntersecting} mesh hull(s) self-intersecting, counted as the rectangle`);
  if (row.fallbacks.hullsDiffer > 0) parts.push(`${row.fallbacks.hullsDiffer} region(s) whose meshes' hulls differ, counted as the rectangle`);
  return parts.length === 0 ? '' : parts.join('; ');
}

/** How many regions the tracer agreed with, and the ones it refused by reason with the texels they keep as rectangles. */
function tracerNote(checked: number, traceRefused: Record<string, number>, refusedRect: number): string {
  const refused = Object.entries(traceRefused).sort(([a], [b]) => (a < b ? -1 : 1));
  return `${checked} = silhouette${refused.length === 0 ? '' : `; refuses ${refused.map(([why, n]) => `${n} ${why}`).join(', ')}, kept as ${count(refusedRect)} texels of rectangle`}`;
}

/** The table as markdown lines: one row per recipe, then the sums. */
export function ceilingTable(rows: readonly CeilingRow[]): string[] {
  const head = [
    'recipe',
    'packer',
    'attachments region / mesh / linked',
    'regions region-kind / mesh-kind / rotated',
    'Σ rectangle',
    'Σ hull, meshes only',
    'ratio',
    'Σ hull, regions traced (refused: rectangle)',
    'ratio',
    'Σ hull, regions convex (no art: rectangle)',
    'ratio',
    'Σ opaque, drawn',
    'floor: drawn opaque / rectangle',
    'Σ opaque, every texel',
    'covered',
    'tracer witness',
    'notes',
  ];
  const out = [`| ${head.join(' | ')} |`, `| ${head.map((_h, i) => (i < 4 || i >= head.length - 2 ? '---' : '---:')).join(' | ')} |`];
  const sum = { checked: 0, opaqueDrawn: 0, rect: 0, hullMeshes: 0, hullTraced: 0, hullConvex: 0, opaque: 0, a: [0, 0, 0], r: [0, 0, 0], refused: {} as Record<string, number>, refusedRect: 0 };
  for (const row of rows) {
    if (row.refused !== null) {
      out.push(`| ${row.name} | ${row.packer} | REFUSED: ${row.refused} |${' |'.repeat(head.length - 3)}`);
      continue;
    }
    sum.rect += row.rect;
    sum.hullMeshes += row.hullMeshes;
    sum.hullTraced += row.hullTraced;
    sum.hullConvex += row.hullConvex;
    sum.opaque += row.opaque;
    sum.opaqueDrawn += row.opaqueDrawn;
    sum.checked += row.checked;
    sum.refusedRect += row.fallbacks.refusedRect;
    for (const [why, n] of Object.entries(row.fallbacks.traceRefused)) sum.refused[why] = (sum.refused[why] ?? 0) + n;
    [row.attachments.region, row.attachments.mesh, row.attachments.linked].forEach((v, i) => (sum.a[i] += v));
    [row.regions.region, row.regions.mesh, row.regions.rotated].forEach((v, i) => (sum.r[i] += v));
    out.push(
      `| ${[
        row.name,
        row.packer,
        `${row.attachments.region} / ${row.attachments.mesh} / ${row.attachments.linked}`,
        `${row.regions.region} / ${row.regions.mesh} / ${row.regions.rotated}`,
        count(row.rect),
        count(row.hullMeshes),
        ratio(row.hullMeshes, row.rect),
        count(row.hullTraced),
        ratio(row.hullTraced, row.rect),
        count(row.hullConvex),
        ratio(row.hullConvex, row.rect),
        count(row.opaqueDrawn),
        ratio(row.opaqueDrawn, row.rect),
        count(row.opaque),
        row.covered === null ? '—' : `${(row.covered.value * 100).toFixed(1)} %`,
        tracerNote(row.checked, row.fallbacks.traceRefused, row.fallbacks.refusedRect),
        fallbackNote(row),
      ].join(' | ')} |`,
    );
  }
  out.push(
    `| **all rows** | | ${sum.a.join(' / ')} | ${sum.r.join(' / ')} | ${count(sum.rect)} | ${count(sum.hullMeshes)} | ${ratio(sum.hullMeshes, sum.rect)} | ` +
      `${count(sum.hullTraced)} | ${ratio(sum.hullTraced, sum.rect)} | ${count(sum.hullConvex)} | ${ratio(sum.hullConvex, sum.rect)} | ` +
      `${count(sum.opaqueDrawn)} | ${ratio(sum.opaqueDrawn, sum.rect)} | ${count(sum.opaque)} | | ${tracerNote(sum.checked, sum.refused, sum.refusedRect)} | |`,
  );
  return out;
}

/** The JSON document: the rows, key order fixed, areas to six decimals. */
export function ceilingText(rows: readonly CeilingRow[]): string {
  const r6 = (n: number): number => Math.round(n * 1e6) / 1e6;
  const doc = {
    spec: CEILING_SPEC,
    recipes: rows.map((row) => ({
      name: row.name,
      packer: row.packer,
      refused: row.refused,
      attachments: row.attachments,
      regionCounts: row.regions,
      rect: row.rect,
      hullMeshes: r6(row.hullMeshes),
      hullTraced: r6(row.hullTraced),
      hullConvex: r6(row.hullConvex),
      opaque: row.opaque,
      opaqueDrawn: row.opaqueDrawn,
      emptyRegions: row.emptyRegions,
      emptyPages: row.emptyPages,
      fallbacks: {
        selfIntersecting: row.fallbacks.selfIntersecting,
        hullsDiffer: row.fallbacks.hullsDiffer,
        traceRefused: Object.fromEntries(Object.entries(row.fallbacks.traceRefused).sort(([a], [b]) => (a < b ? -1 : 1))),
        refusedRect: row.fallbacks.refusedRect,
      },
      checked: row.checked,
      covered: row.covered === null ? null : { value: r6(row.covered.value), of: row.covered.of },
      pages: row.pages.map((p) => ({ name: p.name, width: p.width, height: p.height, opaque: p.opaque })),
      regions: row.measures.map((m) => ({
        name: m.name,
        page: m.page,
        pageIndex: m.pageIndex,
        rotate: m.degrees,
        kind: m.kind,
        resolvedBy: m.resolvedBy,
        rect: m.rect,
        meshHull: m.meshHull === null ? null : r6(m.meshHull),
        meshFallback: m.meshFallback,
        silhouette: m.silhouette,
        traced: 'area' in m.traced ? { area: m.traced.area, islands: m.traced.islands } : { refused: m.traced.refused },
        convex: r6(m.convex),
        opaque: m.opaque,
        opaqueDrawn: m.opaqueDrawn,
      })),
    })),
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}
