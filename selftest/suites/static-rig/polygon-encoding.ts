import { validate } from '../../../src/validate.ts';
import { probeDetail } from '../../support/report.ts';
import type { StaticRigCaseReporter } from './static-pose.ts';

export function runPolygonEncodingCases(say: StaticRigCaseReporter): void {
  const assertion = 'A33_VERTEX_ATTACHMENT_GEOMETRY';
  const triangle = [0, 0, 10, 0, 0, 10];
  const weighted = [1, 0, 0, 0, 1, 1, 0, 10, 0, 1, 1, 0, 0, 10, 1];
  const path = [0, 0, 0, 0, 3, 0, 6, 0, 10, 0, 10, 0];
  const overflow = 3.5e38;
  const limit = 3.4028234663852886e38;
  const stored = (at: string, index: number, value: string): string =>
    `${at} loaded vertices[${index}] as ${value}; expected a finite stored coordinate or weight`;
  const weightIndex = (value: string): string =>
    `bounding box "outline" vertex 0 references bone index ${value}; expected an integer in 0..0`;
  const count = (value: string): string =>
    `bounding box "constructor" states vertexCount ${value} but loaded 3 vertices; expected the declared integer count`;
  const cases: Array<{ label: string; vertices: unknown[]; detail?: string; type?: 'clipping' | 'path'; count?: number | string }> = [
    { label: 'unweighted triangle', vertices: triangle },
    { label: 'weighted triangle', vertices: weighted },
    { label: 'largest finite float32', vertices: [limit, ...triangle.slice(1)] },
    { label: 'unweighted overflow', vertices: [overflow, ...triangle.slice(1)], detail: stored('bounding box "outline"', 0, 'Infinity') },
    { label: 'weighted overflow', vertices: [1, 0, -overflow, ...weighted.slice(3)], detail: stored('bounding box "outline"', 0, '-Infinity') },
    { label: 'nonnumeric coordinate', vertices: ['bad', ...triangle.slice(1)], detail: stored('bounding box "outline"', 0, 'NaN') },
    { label: 'null coordinate', vertices: [null, ...triangle.slice(1)], detail: 'bounding box "outline" vertices[0] is null; expected a number' },
    { label: 'fractional bone index', vertices: [1, 0.5, ...weighted.slice(2)], detail: weightIndex('0.5') },
    { label: 'null bone index', vertices: [1, null, ...weighted.slice(2)], detail: weightIndex('null') },
    { label: 'negative bone index', vertices: [1, -1, ...weighted.slice(2)], detail: 'bounding box "outline" vertex 0 references bone index -1' },
    { label: 'empty binding run', vertices: [0, ...weighted.slice(5)], detail: 'bounding box "outline" vertex 0 claims 0 bone(s); the run is malformed' },
    { label: 'integer count on own constructor key', vertices: triangle, count: 3 },
    { label: 'truncated count', vertices: triangle, count: 3.5, detail: count('3.5') },
    { label: 'wrapped count', vertices: triangle, count: 2 ** 31 + 3, detail: count(String(2 ** 31 + 3)) },
    { label: 'coerced count', vertices: triangle, count: '3', detail: count('"3"') },
    { label: 'valid clipping polygon', vertices: triangle, type: 'clipping' },
    { label: 'clipping overflow', vertices: [overflow, ...triangle.slice(1)], type: 'clipping', detail: stored('clipping attachment "outline"', 0, 'Infinity') },
    { label: 'valid open path', vertices: path, type: 'path' },
    { label: 'path overflow', vertices: [overflow, ...path.slice(1)], type: 'path', detail: stored('path "outline"', 0, 'Infinity') },
  ];
  const faults: string[] = [];
  for (const one of cases) {
    const placeholder = one.count === undefined ? 'outline' : 'constructor';
    const attachment = {
      type: one.type ?? 'boundingbox',
      vertexCount: one.count ?? (one.type === 'path' ? 6 : 3),
      vertices: one.vertices,
      ...(one.type === 'path' ? { closed: false, lengths: [10] } : {}),
    };
    const skeletonText = JSON.stringify({
      skeleton: { spine: '4.3' },
      bones: [{ name: 'root' }],
      slots: [{ name: 'panel', bone: 'root' }],
      skins: [{ name: 'default', attachments: { panel: { [placeholder]: attachment } } }],
    });
    const report = validate({ skeletonText, atlasText: '', atlasDir: '.', profile: 'spine' });
    const expected = one.detail === undefined ? [] : [{ assertion, detail: one.detail }];
    if (JSON.stringify(report.failures) !== JSON.stringify(expected) || report.passed.includes(assertion) !== (one.detail === undefined)) {
      faults.push(`${one.label}: got ${JSON.stringify(report.failures)}, expected ${JSON.stringify(expected)} and A33 ${one.detail === undefined ? 'PASS' : 'FAIL'}`);
    }
  }
  const ok = faults.length === 0;
  say(
    'S2018_POLYGON_ENCODING_SURVIVES_ROUND_TRIP',
    ok,
    probeDetail(ok, faults, `${cases.length} polygon controls with exact validator verdicts`),
    'The runtime coerces the declared count and stores vertex values as float32. A33 must catch lost geometry and unusable bone indices even on an attachment the setup pose never draws.',
  );
}
