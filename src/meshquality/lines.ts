import { r6 } from '../mesh/geometry.ts';
import { distanceToSegment } from '../mesh/polygon.ts';
import { nameOf } from './attachment.ts';
import type { AttachmentRef, MeasureRow, MeshMeasureInput, NamedLine, WorstSample } from './contract.ts';
import { hausdorff } from './hausdorff.ts';
import { NOTHING_WORSE, judged, type Built } from './rows.ts';

/**
 * Issue #1326: `MQ_LINE_DEVIATION`'s distance — the symmetric Hausdorff distance between a line's kept chain and its
 * source polyline, by the outline rows' own function (`hausdorff`, exact to `HAUSDORFF_TOLERANCE`), a closed line as
 * two polygons and an open one as two open polylines, with the chain edge the worst value belongs to. The reduction
 * reads it on the chain an attempt would leave before it builds anything, and the row reads it on the measured mesh:
 * one function of the same points in the same order, so the two are the same number.
 */
export function lineDeviation(kept: ReadonlyArray<readonly [number, number]>, reference: ReadonlyArray<readonly [number, number]>, closed: boolean): { d: number; chainEdge: number } {
  const hd = hausdorff(distanceToSegment, kept, reference, null, closed);
  return { d: hd.d, chainEdge: hd.candidateEdge };
}

/**
 * Issue #1326: one `MQ_LINE_DEVIATION` row per line, in declared order. `reference` holds the points the lines' indices
 * are into; `keptAt(v)` is the measured mesh's index of line vertex v, or null when the mesh does not keep it. The row:
 * `object.line` the name and `object.region` null, drawing px, bound `<= maxDeviation`, required; the value the
 * distance on the `r6` grid; the worst sample the chain edge it belongs to (as the measured mesh's indices; one kept
 * vertex is its own `vertex`), nothing when the value is 0; `not-measurable` when the mesh keeps no vertex of the line.
 * Merely exported — the reduction reads its steps' rows through it, so no row is written twice.
 */
export function lineDeviationRows(attachment: AttachmentRef, lines: readonly NamedLine[], reference: ReadonlyArray<readonly [number, number]>, keptAt: (v: number) => number | null): MeasureRow[] {
  return lines.map((line): MeasureRow => {
    const object = { attachment, region: null, line: line.name };
    const chain = line.vertices.filter((v) => keptAt(v) !== null);
    if (chain.length === 0) {
      const reason = `attachment ${nameOf(attachment)}: line "${line.name}" has no vertex the measured mesh keeps (none of its ${line.vertices.length} source positions is a vertex of it), so there is no chain to measure`;
      return { code: 'MQ_LINE_DEVIATION', object, state: 'not-measurable', value: null, bound: null, unit: 'px', worst: null, reason };
    }
    const hd = lineDeviation(
      chain.map((v) => reference[v]),
      line.vertices.map((v) => reference[v]),
      line.closed,
    );
    const value = r6(hd.d);
    const bound = { op: '<=' as const, value: line.maxDeviation };
    let worst: WorstSample = NOTHING_WORSE;
    if (hd.d !== 0) {
      worst = chain.length === 1 ? { at: { vertex: keptAt(chain[0])! } } : { at: { edge: [keptAt(chain[hd.chainEdge])!, keptAt(chain[(hd.chainEdge + 1) % chain.length])!] } };
    }
    return { code: 'MQ_LINE_DEVIATION', object, state: judged(value, bound), value, bound, unit: 'px', worst, reason: null };
  });
}

export function namedLineRows(input: MeshMeasureInput): Built[] {
  const { lines, lineSource, source, attachment } = input;
  if (lines === undefined) return [];
  const lineSourceMesh = lineSource!.mesh;
  const byPosition = new Map<string, number>();
  source.points.forEach((p, v) => {
    const key = `${p[0]},${p[1]}`;
    if (!byPosition.has(key)) byPosition.set(key, v);
  });
  const keptAt = (v: number): number | null => byPosition.get(`${lineSourceMesh.points[v][0]},${lineSourceMesh.points[v][1]}`) ?? null;
  const rows: Built[] = [];
  for (const row of lineDeviationRows(attachment, lines, lineSourceMesh.points, keptAt)) rows.push({ row, required: true });
  return rows;
}
