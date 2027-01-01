import { type MqPt, mqFrame } from '../../support/mesh-quality-probes.ts';
import { probeDetail } from '../../support/report.ts';
import {
  measureMeshQuality, writeMeshQualityReport, type MeshMeasureInput, type MotionAmplitude,
  type NamedLine, type RefinementRegion, type SourceMesh,
} from '../../../src/mesh.ts';
import { mqInput, mqMesh, mqRow, mqRows } from './geometry.ts';
import type { qualityFixtures } from './fixtures.ts';

function hole<T>(values: T[], index: number): T[] {
  const copy = values.slice();
  delete copy[index];
  return copy;
}

export function runAdmission({ noTargets, refusalOf, say }: ReturnType<typeof qualityFixtures>): void {
  const mask = {
    width: 8,
    height: 8,
    alpha: Uint8Array.from({ length: 64 }, (_, i) => (i % 8 >= 1 && i % 8 < 7 && i >= 8 && i < 56 ? 255 : 0)),
  };
  const points: MqPt[] = [[1, 1], [1, 7], [7, 7], [7, 1]];
  const source = mqMesh(points, [0, 1, 2, 0, 2, 3], 4, 8, 8);
  const input = mqInput(mask, mqFrame(8, 8), source, noTargets);
  const who = 'attachment (no skin)/probe-slot/probe';
  const line: NamedLine = { name: 'constructor', vertices: [0, 2], closed: false, maxDeviation: 0 };
  const withLines = { ...input, lines: [line], lineSource: { id: '__proto__', mesh: source } };
  const aboutLineSource = (mesh: SourceMesh): MeshMeasureInput => ({ ...withLines, lineSource: { ...withLines.lineSource, mesh } });

  const check = (cases: Array<[MeshMeasureInput, string, string]>): string[] =>
    cases.flatMap(([candidate, code, detail]) => {
      const actual = refusalOf(candidate);
      const expected = `${code}: ${who}: ${detail}`;
      return actual?.code === code && actual.isMeshError && actual.message === expected ? [] : [`${actual?.message ?? 'returned'}; expected ${expected}`];
    });

  const pair: MotionAmplitude['tracks'][number]['pairs'][number] = { bones: ['__proto__', 'constructor'], theta: 1 };
  const track = { track: 'constructor', epsilon: 1, pairs: [pair] };
  const sparseBones = hole(pair.bones, 1) as [string, string];
  const sparse: Array<[MeshMeasureInput, string, string]> = [
    [{ ...input, referenceHull: hole(points, 1) }, 'REDUCE_INPUT_MISSING', 'referenceHull is not a polygon of at least 3 finite points; required that, or null'],
    [{ ...input, boneOrder: hole(['__proto__', 'constructor'], 1) }, 'REDUCE_INPUT_MISSING', 'boneOrder is not a list of bone names; required that, or null'],
    [{ ...input, motionAmplitude: { tracks: hole([track], 0) } }, 'REDUCE_INPUT_MISSING', 'motionAmplitude.tracks[0] is undefined; required { track: a non-empty name, pairs: a list, epsilon }'],
    [{ ...input, motionAmplitude: { tracks: [{ ...track, pairs: hole(track.pairs, 0) }] } }, 'REDUCE_INPUT_MISSING', 'motionAmplitude.tracks[0].pairs[0].bones is undefined; required two different bone names'],
    [{ ...input, motionAmplitude: { tracks: [{ ...track, pairs: [{ ...pair, bones: sparseBones }] }] } }, 'REDUCE_INPUT_MISSING', 'motionAmplitude.tracks[0].pairs[0].bones is ["__proto__",null]; required two different bone names'],
    [{ ...withLines, lines: hole([line], 0) }, 'REDUCE_INPUT_LINE', 'lines[0] is undefined; required { name, vertices, closed, maxDeviation }'],
    [{ ...withLines, lines: [{ ...line, vertices: hole(line.vertices, 0) }] }, 'REDUCE_INPUT_LINE', 'lines[0] ("constructor").vertices[0] is undefined; required a source vertex index in 0..3'],
  ];
  const sparseProbes = check(sparse);
  const dense = measureMeshQuality({ ...withLines, referenceHull: points, boneOrder: [...pair.bones], motionAmplitude: { tracks: [track] } });
  if (!dense.candidates[0]?.accepted || mqRows(dense).find((r) => r.object.line === line.name)?.state !== 'pass') {
    sparseProbes.push('the dense input did not accept the constructor line');
  }
  say(
    'MQ211_SPARSE_MEASUREMENT_ARRAYS_ARE_REFUSED_BY_NAME',
    sparseProbes.length === 0,
    probeDetail(sparseProbes.length === 0, sparseProbes, `${sparse.length} sparse inputs refused with exact messages and the dense input accepted`),
    'The reference hull, bone order, motion amplitude and feature lines all need actual values at their declared indices.',
  );

  // An out-of-range pair can have the same encoded edge key as a legal pair:
  // (-1)*4 + 6 is 2, the key of the measured line's edge (0, 2).
  const lineSourceCases: Array<[MeshMeasureInput, string, string]> = [
    [aboutLineSource({ ...source, triangles: hole(source.triangles, 1) }), 'REDUCE_INPUT_LINE', 'lineSource is {"id":"__proto__","mesh":"{…}"}; required { id: a non-empty string, mesh: the SourceMesh the lines index into } whenever lines is set'],
    [aboutLineSource({ ...source, triangles: [-1, 6, 1] }), 'REDUCE_INPUT_LINE', 'lineSource.mesh.triangles[0] is -1; required a source vertex index in 0..3'],
    [aboutLineSource({ ...source, uvs: [] }), 'REDUCE_INPUT_LINE', 'lineSource.mesh.uvs is not one u, v pair per point (4); required 8 finite coordinates'],
    [aboutLineSource({ ...source, weights: hole([[], [], [], []], 1) }), 'REDUCE_INPUT_LINE', 'lineSource.mesh.weights[1] is not a list of { bone, weight }; required that with finite weights'],
  ];
  const lineProbes = check(lineSourceCases);
  if (dense.effective.lineSource?.id !== '__proto__' || !/^sha256:[a-f0-9]{64}$/.test(dense.effective.lineSource.digest)) {
    lineProbes.push('the dense line source did not retain its name and digest');
  }
  say(
    'MQ212_LINE_SOURCE_INDICES_AND_DIGEST_FIELDS_MUST_BE_READABLE',
    lineProbes.length === 0,
    probeDetail(lineProbes.length === 0, lineProbes, `${lineSourceCases.length} malformed line sources refused with exact messages and the valid source hashed`),
    'Line-source triangles prove each required edge, and the report hashes the source UVs and weights.',
  );

  const huge = points.slice();
  huge[1] = [1e308, 1];
  const overflow = check([
    [{ ...input, source: { ...source, points: huge } }, 'REDUCE_INPUT_MISSING',
      'source.points gives a triangle area band of Infinity; required coordinates with a finite area band in Spine world'],
  ]);
  const expected = 'REDUCE_INPUT_MISSING: boundary distance at (1, 1) is NaN; required a finite point-to-boundary distance';
  for (const maxBoundaryDeviation of [null, 1]) {
    const reference = refusalOf({ ...input, referenceHull: huge, targets: { ...noTargets, maxBoundaryDeviation } });
    if (!reference?.isMeshError || reference.code !== 'REDUCE_INPUT_MISSING' || reference.message !== expected) {
      overflow.push(`${reference?.message ?? 'returned'}; expected ${expected}`);
    }
  }
  say(
    'MQ214_OVERFLOWING_OUTLINES_STOP_BEFORE_UNBOUNDED_SUBDIVISION',
    overflow.length === 0,
    probeDetail(overflow.length === 0, overflow, 'the source area and reference distance both refused with exact messages'),
    'The distance search cannot prune a segment once its upper bound is NaN.',
  );

  const region: RefinementRegion = {
    name: '__proto__', polygon: [[0, 3], [2, 3], [2, 5], [0, 5]], transition: 8, grade: 1, maxEdgeLength: 10, approximation: null,
  };
  const measured = (over: Partial<RefinementRegion>) =>
    measureMeshQuality(mqInput(mask, input.art.frame, source, { ...noTargets, regions: [{ ...region, ...over }] }));
  const prefix = `REGION_NOT_FINITE: ${who}, region "__proto__": `;
  const regionProbes: string[] = [];
  for (const [report, reason] of [
    [measured({ polygon: hole(region.polygon, 1) }), `${prefix}polygon[1] is undefined; required a finite number`],
    [measured({ grade: 1e308 }), `${prefix}graded bound for edge 0–3 is Infinity (maxEdgeLength 10, grade 1e+308, distance 2); required a finite number`],
  ] as const) {
    const rows = mqRows(report).filter((r) => r.object.region === region.name);
    if (rows.length !== 3 || rows.some((r) => r.state !== 'refused' || r.reason !== reason || r.bound !== null) || report.candidates[0]?.accepted !== false) {
      regionProbes.push(`expected ${reason}; got ${rows.map((r) => `${r.state} ${r.reason}`).join(', ')}`);
    }
  }
  const wide = measured({ grade: 1e305 });
  const row = mqRow(wide, 'MQ_TRANSITION', region.name);
  const finiteBound = 1e305 * Math.SQRT1_2;
  if (row?.state !== 'pass' || row.bound?.value !== finiteBound || !writeMeshQualityReport(wide).includes(`"value": ${finiteBound}`)) {
    regionProbes.push(`wide transition bound: ${row?.state} ${row?.bound?.value}; expected pass at ${finiteBound}`);
  }
  say(
    'MQ213_REGION_POLYGONS_AND_GRADED_BOUNDS_REFUSE_UNREADABLE_VALUES',
    regionProbes.length === 0,
    probeDetail(regionProbes.length === 0, regionProbes, 'the sparse polygon and the overflowing bound refused, and the wide finite bound passed and serialized at its value'),
    'A grade must produce a finite bound on every held edge so the report can retain the bound that was tested.',
  );
}
