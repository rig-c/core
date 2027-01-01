import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { InspectError, inspectCandidate, type ShowWord } from '../../../src/inspect.ts';
import { loadCandidate } from '../../../src/render_shared.ts';
import { encodePng, Plate } from '../../../tools/plate.ts';

export function tileControls(work: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const plate = new Plate(8, 8);
  plate.data.fill(255);
  writeFileSync(join(work, 'tile-probe.png'), encodePng(plate.width, plate.height, plate.data));
  const atlasText = 'tile-probe.png\nsize: 8, 8\nformat: RGBA8888\nfilter: Nearest, Nearest\nrepeat: none\npatch\nbounds: 0, 0, 8, 8\n';
  const view = (show: ShowWord[], length = '1', x = 0, scaleX = 1, mesh = false) => {
    const patch = mesh
      ? '{"type":"mesh","uvs":[0,0,1,0,0,1],"triangles":[0,1,2],"vertices":[0,0,2,0,0,2],"hull":3}'
      : '{"type":"region","width":8,"height":8}';
    const skeletonText =
      `{"skeleton":{"spine":"4.3.0"},"bones":[{"name":"__proto__","x":${x},"length":${length},"scaleX":${scaleX}}],` +
      '"slots":[{"name":"constructor","bone":"__proto__","attachment":"patch"}],' +
      `"skins":[{"name":"default","attachments":{"constructor":{"patch":${patch}}}}]}`;
    const candidate = loadCandidate({ skeletonText, atlasText, atlasDir: work, label: 'inspect tile probe' }, null, 'spine');
    return inspectCandidate(candidate, { skeletonText, modelText: undefined }, {
      show, dim: false, animation: null, times: [], fps: 12, skin: undefined,
      frame: { kind: 'viewport', x: -8, y: -8, width: 16, height: 16 }, maxSide: 32,
    }).legend.tiles[0];
  };
  const clean = view(['names', 'slots', 'mesh']);
  const faults: string[] = [];
  if (clean.bones[0]?.name !== '__proto__' || clean.bones[0]?.tip.pixel[0] !== 18 || clean.slots?.[0]?.slot !== 'constructor' || clean.meshes?.[0]?.vertexCount !== 4) {
    faults.push('the finite export did not keep both own names, the bone tip, and the attachment geometry');
  }
  const coordinateReason = '; expected finite world and picture coordinates';
  const lineReason = '; expected a safe integer line step count';
  const refusals: ReadonlyArray<[string, string, () => unknown]> = [
    ['bone "__proto__" tip: world (Infinity,', coordinateReason, () => view(['names'], '1e309')],
    ['bone "__proto__" origin: world (1e+308, 0) projects to (Infinity, 16)', coordinateReason, () => view(['names'], '1', 1e308)],
    ['slot "constructor" attachment "patch" anchor: world (NaN,', coordinateReason, () => view(['slots'], '0', 0, 1e308)],
    ['slot "constructor" attachment "patch" vertex 0: world (-Infinity,', coordinateReason, () => view(['mesh'], '0', 0, 1e308)],
    ['bone "__proto__" line: pixel segment', lineReason, () => view(['bones'], '1e16')],
    ['slot "constructor" attachment "patch" mesh edge 0-1: pixel segment', lineReason, () => view(['mesh'], '0', 0, 1e16, true)],
    ['slot "constructor" attachment "patch" hull edge 0-1: pixel segment', lineReason, () => view(['hull'], '0', 0, 1e16, true)],
  ];
  for (const [subject, reason, run] of refusals) {
    try {
      run();
      faults.push(`returned a legend for ${subject}`);
    } catch (error) {
      const prefix = `inspect tile frame 0 ${subject}`;
      if (!(error instanceof InspectError) || !error.message.startsWith(prefix) || !error.message.endsWith(reason)) {
        faults.push(`expected "${prefix}…${reason}"; got ${String(error)}`);
      }
    }
  }
  say('IN53_TILE_REFUSES_NONFINITE_POINTS_AND_UNSAFE_LINE_WALKS', faults.length === 0, faults.join('; ') || `${refusals.length} named refusals; the finite export kept both of its own names`, 'The legend needs finite coordinates, and the line walk needs a counter that can reach its end.');
}
