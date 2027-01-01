import { r6 } from '../mesh/geometry.ts';
import { segmentsMeet } from '../mesh/polygon.ts';
import { isFiniteNumber, isObject, isPoint, shown, type Refuse } from '../meshskinning/declaration.ts';
import type { MeshMeasureInput, NamedLine } from './contract.ts';
import { segmentLeavesPolygon } from './polygon.ts';

/**
 * Issue #1326: a measurement's `lines` and `lineSource`, refused `REDUCE_INPUT_LINE` before any work — the two together
 * or neither, the source well formed enough to index, then the lines against it (`validateLines`).
 */
export function validateMeasureLines(refuse: Refuse, who: string, input: MeshMeasureInput): void {
  const { lines, lineSource } = input;
  if (lines === undefined) {
    if (lineSource !== undefined) refuse('REDUCE_INPUT_LINE', `${who}: lineSource is set and lines is left out; required lines with it, or neither — a source no line reads is not an input`);
    return;
  }
  const mesh: unknown = isObject(lineSource) ? lineSource.mesh : undefined;
  const ok =
    isObject(lineSource) &&
    typeof lineSource.id === 'string' &&
    lineSource.id !== '' &&
    isObject(mesh) &&
    Array.isArray(mesh.points) &&
    mesh.points.findIndex((p: unknown) => !isPoint(p)) === -1 &&
    Array.isArray(mesh.triangles) &&
    mesh.triangles.findIndex((v: unknown) => !Number.isInteger(v)) === -1 &&
    Number.isInteger(mesh.hull);
  if (!ok) {
    refuse('REDUCE_INPUT_LINE', `${who}: lineSource is ${lineSource === undefined ? 'missing (undefined)' : JSON.stringify(isObject(lineSource) ? { id: lineSource.id, mesh: isObject(mesh) ? '{…}' : mesh } : lineSource)}; required { id: a non-empty string, mesh: the SourceMesh the lines index into } whenever lines is set`);
  }
  const source = lineSource!.mesh;
  const { points, triangles, hull, uvs, weights } = source;
  const at = `${who}: lineSource.mesh`;
  const no = (message: string): never => refuse('REDUCE_INPUT_LINE', `${at}.${message}`);
  if (triangles.length % 3 !== 0) no(`triangles holds ${triangles.length} indices; required complete triples`);
  const badIndex = triangles.findIndex((v) => v < 0 || v >= points.length);
  if (badIndex !== -1) no(`triangles[${badIndex}] is ${triangles[badIndex]}; required a source vertex index in 0..${points.length - 1}`);
  if (hull < 3 || hull > points.length) no(`hull is ${hull}; required the whole number of hull vertices, 3 to ${points.length}`);
  checkLines(refuse, who, 'lines', lines, source);

  // The report also hashes the whole source. Refuse unreadable digest fields
  // here, before the serializer or the hash has to interpret them.
  if (!Array.isArray(uvs) || uvs.length !== 2 * points.length) no(`uvs is not one u, v pair per point (${points.length}); required ${2 * points.length} finite coordinates`);
  const badUv = uvs.findIndex((u) => !isFiniteNumber(u));
  if (badUv !== -1) no(`uvs[${badUv}] is ${shown(uvs[badUv])}; required a finite coordinate`);
  if (weights !== null) {
    if (!Array.isArray(weights) || weights.length !== points.length) no(`weights is not one binding list per point (${points.length}); required that, or null for an unweighted mesh`);
    for (const [i, vertex] of weights.entries()) {
      if (!Array.isArray(vertex) || vertex.findIndex((b) => !isObject(b) || typeof b.bone !== 'string' || !isFiniteNumber(b.weight)) !== -1) {
        no(`weights[${i}] is not a list of { bone, weight }; required that with finite weights`);
      }
    }
  }
}

/**
 * Issue #1326 (docs/MESH_REDUCTION.md §11): `lines` refused `REDUCE_INPUT_LINE` before any work, against the mesh the
 * indices are into — `MeshReductionInput.source`, or `MeshMeasureInput.lineSource.mesh`. `field` is the path the
 * messages name. Each refusal names the line (its index and name), the index or pair, and the rule, in this order:
 * the list and each line's shape (a non-empty name, `closed` a boolean, `maxDeviation` a finite number 0 or more —
 * left out and `null` each named as itself, since neither is a bound), its vertex count (closed 3 or more, open 2 or
 * more), each index a source vertex, no vertex twice, each consecutive pair (closed: and the last–first) an edge of a
 * source triangle, no line vertex whose position another source vertex shares (the measurement reads a kept vertex by
 * its position); then names unique across the lines; then each segment inside the source's outline (its hull
 * polygon, the boundary counting as inside); then no two segments meeting other than at a vertex both list — two
 * lines that cross list the crossing as one shared vertex, and two that run together list every vertex of the run.
 * Nothing is resolved here or later: a crossing is the caller's to list. Shared by the reduction and the measurement,
 * so both refuse one value in the same words; merely exported, as `validateMotionAmplitude` is.
 */
export function checkLines(refuse: Refuse, who: string, field: string, lines: unknown, mesh: { points: ReadonlyArray<readonly [number, number]>; triangles: readonly number[]; hull: number }): void {
  function no(message: string): never {
    return refuse('REDUCE_INPUT_LINE', `${who}: ${message}`);
  }
  if (!Array.isArray(lines)) no(`${field} is ${JSON.stringify(lines)}; required a list of { name, vertices, closed, maxDeviation }, or the field left out (issue #1326: no line is declared)`);
  const list = lines as unknown[];
  const n = mesh.points.length;
  const edges = new Set<number>();
  for (let t = 0; t + 2 < mesh.triangles.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = mesh.triangles[t + k];
      const b = mesh.triangles[t + ((k + 1) % 3)];
      edges.add(a < b ? a * n + b : b * n + a);
    }
  }
  const at = new Map<string, number[]>();
  mesh.points.forEach((p, v) => {
    const key = `${p[0]},${p[1]}`;
    const here = at.get(key);
    if (here === undefined) at.set(key, [v]);
    else here.push(v);
  });
  const named: NamedLine[] = [];
  for (const [i, line] of list.entries()) {
    const it = `${field}[${i}]`;
    if (!isObject(line)) no(`${it} is ${JSON.stringify(line)}; required { name, vertices, closed, maxDeviation }`);
    if (typeof line.name !== 'string' || line.name === '') no(`${it}.name is ${JSON.stringify(line.name)}; required a non-empty string, unique among the lines — the row and every refusal name the line by it`);
    const said = `${it} ("${line.name}")`;
    if (typeof line.closed !== 'boolean') no(`${said}.closed is ${JSON.stringify(line.closed)}; required true (the last vertex joins the first) or false (two ends)`);
    const bound = line.maxDeviation;
    if (bound === undefined) no(`${said}.maxDeviation is missing (undefined); required a finite number of drawing px, 0 or more — the bound MQ_LINE_DEVIATION is held to, which has no default`);
    if (bound === null) no(`${said}.maxDeviation is null; required a finite number of drawing px, 0 or more — a line declares its own bound and has no declared-absent form (a line held whole is protect.edges; a line with no bound is not declared)`);
    if (!isFiniteNumber(bound) || bound < 0) no(`${said}.maxDeviation is ${typeof bound === 'number' ? String(bound) : JSON.stringify(bound)}; required a finite number of drawing px, 0 or more`);
    const vs = line.vertices;
    if (!Array.isArray(vs)) no(`${said}.vertices is ${JSON.stringify(vs)}; required a list of source vertex indices in order along the line`);
    const vertices = vs as unknown[];
    const least = line.closed ? 3 : 2;
    if (vertices.length < least) no(`${said} is ${line.closed ? 'closed' : 'open'} with ${vertices.length} vertex(es); required at least ${least} — ${line.closed ? 'a closed line is a polygon' : 'an open line has two ends'}`);
    for (const [k, v] of vertices.entries()) {
      if (!Number.isInteger(v) || (v as number) < 0 || (v as number) >= n) no(`${said}.vertices[${k}] is ${JSON.stringify(v)}; required a source vertex index in 0..${n - 1}`);
    }
    const ids = vertices as number[];
    const first = new Map<number, number>();
    ids.forEach((v, k) => {
      const was = first.get(v);
      if (was !== undefined) no(`${said} lists vertex ${v} twice (vertices[${was}] and vertices[${k}]); required each vertex once — a line that touches itself is refused, never split`);
      first.set(v, k);
    });
    const pairs = line.closed ? ids.length : ids.length - 1;
    for (let k = 0; k < pairs; k++) {
      const a = ids[k];
      const b = ids[(k + 1) % ids.length];
      if (!edges.has(a < b ? a * n + b : b * n + a)) {
        no(`${said}: the pair ${a}–${b} (vertices[${k}], vertices[${(k + 1) % ids.length}]) is not an edge of a source triangle; required each consecutive pair${line.closed ? ', and the last–first pair,' : ''} to be one — the same test protect.edges applies`);
      }
    }
    for (const v of ids) {
      const p = mesh.points[v];
      const all = at.get(`${p[0]},${p[1]}`)!;
      if (all.length > 1) no(`${said}: vertex ${v} at (${p[0]}, ${p[1]}) shares its position with source vertex ${all.find((u) => u !== v)}; required a line vertex at a position no other source vertex has — a measurement reads a kept line vertex by its position`);
    }
    named.push({ name: line.name, vertices: ids, closed: line.closed, maxDeviation: bound as number });
  }
  const byName = new Map<string, number>();
  named.forEach((line, i) => {
    const was = byName.get(line.name);
    if (was !== undefined) no(`${field}[${i}] is named "${line.name}", as ${field}[${was}] is; required one name per line — its row is keyed by it`);
    byName.set(line.name, i);
  });
  const hull = mesh.points.slice(0, Math.max(0, mesh.hull));
  type Segment = { line: number; a: number; b: number; lo: [number, number]; hi: [number, number] };
  const segments: Segment[] = [];
  named.forEach((line, i) => {
    const pairs = line.closed ? line.vertices.length : line.vertices.length - 1;
    for (let k = 0; k < pairs; k++) {
      const a = line.vertices[k];
      const b = line.vertices[(k + 1) % line.vertices.length];
      if (hull.length >= 3) {
        const off = segmentLeavesPolygon(mesh.points[a], mesh.points[b], hull);
        if (off !== null) no(`${field}[${i}] ("${line.name}"): the segment ${a}–${b} leaves the source's outline at (${r6(off[0])}, ${r6(off[1])}); required every segment inside the hull polygon — a hull vertex on a line is allowed, a segment off the art is not`);
      }
      const p = mesh.points[a];
      const q = mesh.points[b];
      segments.push({ line: i, a, b, lo: [Math.min(p[0], q[0]), Math.min(p[1], q[1])], hi: [Math.max(p[0], q[0]), Math.max(p[1], q[1])] });
    }
  });
  const slack = 1e-9;
  for (let s = 0; s < segments.length; s++) {
    const u = segments[s];
    for (let t = s + 1; t < segments.length; t++) {
      const w = segments[t];
      // A shared endpoint is a vertex both lines list (each segment's ends are its own line's vertices): a meeting there is the crossing or the run, declared.
      if (u.a === w.a || u.a === w.b || u.b === w.a || u.b === w.b) continue;
      if (u.hi[0] < w.lo[0] - slack || w.hi[0] < u.lo[0] - slack || u.hi[1] < w.lo[1] - slack || w.hi[1] < u.lo[1] - slack) continue;
      if (segmentsMeet(mesh.points[u.a], mesh.points[u.b], mesh.points[w.a], mesh.points[w.b])) {
        const lu = named[u.line];
        const lw = named[w.line];
        no(
          `${field}[${u.line}] ("${lu.name}")'s segment ${u.a}–${u.b} meets ${u.line === w.line ? 'its own' : `${field}[${w.line}] ("${lw.name}")'s`} segment ${w.a}–${w.b} other than at a vertex both list; required two lines that cross to list the crossing as one shared source vertex, and a line not to cross itself — rig-c resolves no crossing`,
        );
      }
    }
  }
}
