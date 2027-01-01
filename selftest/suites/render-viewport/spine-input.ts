import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CandidatePairError, loadCandidate, loadPosable, loadPosedSkeleton, posableFromText, spinePoser } from '../../../src/render.ts';
import { Plate } from '../../../tools/plate.ts';
import { probeDetail } from '../../support/report.ts';

export function checkSpineRenderInput(dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  mkdirSync(dir);
  const path = join(dir, 'skeleton.json');
  const atlasPath = join(dir, 'skeleton.atlas');
  const atlas = 'page.png\nsize: 4,4\nart\nbounds: 0,0,4,4\n';
  writeFileSync(atlasPath, atlas);
  new Plate(4, 4).writePng(join(dir, 'page.png'));
  const uvs = [0, 0, 1, 0, 0, 1];
  const plain = [0, 0, 4, 0, 0, 4];
  const weighted = [1, 0, 0, 0, 1, 1, 0, 4, 0, 1, 1, 0, 0, 4, 1];
  const skeleton = (fields: object, setup = 'constructor'): string => JSON.stringify({
    bones: [{ name: 'root' }],
    slots: [{ name: '__proto__', bone: 'root', attachment: setup }],
    skins: [{
      name: 'default',
      attachments: { ['__proto__']: {
        constructor: { type: 'mesh', path: 'art', uvs, vertices: plain, triangles: [0, 1, 2], ...fields },
        ['__proto__']: { type: 'linkedmesh', path: 'art', source: 'constructor' },
      } },
    }],
    animations: { constructor: { bones: { root: { translate: [{ x: 0 }, { time: 1, x: 4 }] } } } },
  });
  const readPair = (source: string) => {
    writeFileSync(path, source);
    return loadPosedSkeleton(path, atlasPath, 'checking mesh geometry');
  };
  const readText = (source: string) => posableFromText(source, atlas, dir).data;
  const readDisk = (source: string) => {
    writeFileSync(path, source);
    return loadPosable(path, atlasPath, dir).data;
  };
  const readCandidate = (skeletonText: string) => loadCandidate(
    { skeletonText, atlasText: atlas, atlasDir: dir, label: 'mesh geometry probe' }, null, 'spine',
  );
  const loaders = [
    { name: 'posableFromText', read: readText, wraps: false },
    { name: 'loadPosable', read: readDisk, wraps: false },
    { name: 'loadPosedSkeleton', read: readPair, wraps: true },
    { name: 'loadCandidate', read: readCandidate, wraps: true },
  ];
  const who = 'skin "default" slot "__proto__" attachment "constructor"';
  const check = (name: string, rows: ReadonlyArray<readonly [object, string]>): void => {
    const faults: string[] = [];
    for (const [fields, reason] of rows) {
      const expected = `${who} ${reason}`;
      for (const { name: route, read, wraps } of loaders) {
        try {
          read(skeleton(fields));
          faults.push(`${route} accepted ${expected}`);
        } catch (err) {
          const matches = wraps
            ? err instanceof CandidatePairError && err.message.includes(JSON.stringify(expected))
            : err instanceof Error && err.message === expected;
          if (!matches) faults.push(`${route}: expected ${expected}, found ${String(err)}`);
        }
      }
    }
    const ok = faults.length === 0;
    say(name, ok, probeDetail(ok, faults, `${rows.length} malformed input(s), refused across ${loaders.length} loader routes`),
      'issue #2018: check the source mesh before the runtime coerces its numbers or walks the wrong number of influences');
  };
  check('VP24_SPINE_MESH_NUMBERS_MUST_SURVIVE_DECODING', [
    [{ uvs: '001001' }, 'mesh uvs must be an array of coordinate pairs'],
    [{ uvs: [null, ...uvs.slice(1)] }, 'mesh uvs[0] is null, expected a finite coordinate'],
    [{ vertices: [null, ...plain.slice(1)] }, 'mesh vertices[0] is null, expected a finite Float32 value'],
    [{ vertices: [1e39, ...plain.slice(1)] }, 'mesh vertices[0] is 1e+39, expected a finite Float32 value'],
  ]);
  check('VP25_SPINE_MESH_INFLUENCE_RUNS_MUST_MATCH_THE_VERTEX_COUNT', [
    [{ vertices: weighted.slice(0, 10) }, 'weighted run supplies 2 vertices, expected 3 from its UVs'],
    [{ vertices: weighted.slice(0, 14) }, 'weighted vertex 2 declares 1 bone(s) but its influence run is truncated'],
    [{ vertices: [...weighted, ...weighted.slice(0, 5)] }, 'weighted run has 5 trailing value(s) after its 3 vertices'],
    [{ vertices: [0, ...weighted.slice(5)] }, 'weighted vertex 0 has bone count 0, expected a positive integer'],
    [{ vertices: [1, 8, ...weighted.slice(2)] }, 'weighted vertex 0 references bone index 8, expected an integer in [0, 1)'],
  ]);

  const draw = { subset: undefined, unclipped: false, texture: true };
  const unweighted = spinePoser(readText(skeleton({}))).setup(undefined).pieces(draw)[0];
  const linkedData = readPair(skeleton({ vertices: weighted }, '__proto__'));
  const linked = spinePoser(linkedData).setup(undefined).pieces(draw)[0];
  const empty = spinePoser(readText(skeleton({ uvs: [], vertices: [], triangles: [] }))).setup(undefined).pieces(draw)[0];
  const linkedOk = linked.kind === 'mesh' && Array.from(linked.world).join() === Array.from(unweighted.world).join() &&
    linked.texture?.artUvs.join() === uvs.join() && Array.from(linked.triangles).join() === '0,1,2' &&
    Object.hasOwn(linkedData.skins[0].attachments[0], '__proto__') && Object.hasOwn(linkedData.skins[0].attachments[0], 'constructor');
  say('VP26_SPINE_MESH_LOADS_LINKED_PROTOTYPE_NAMES_AND_EMPTY_GEOMETRY', linkedOk && empty.world.length === 0,
    `linked weighted mesh matches unweighted: ${linkedOk}; empty mesh coordinates: ${empty.world.length}`,
    'issue #2018: linked meshes inherit geometry through ordinary own keys, and an empty mesh stays empty');

  const poser = spinePoser(linkedData);
  let visits = 0;
  let found = 'accepted';
  try {
    poser.animation('constructor', undefined, 1e-308, 2, () => visits++, undefined, false, undefined, true, [0, 0]);
  } catch (err) {
    found = err instanceof Error ? err.message : String(err);
  }
  const positions: number[] = [];
  poser.animation('constructor', undefined, 4, 2, (_index, posed) => positions.push(posed.bones()[0].worldX),
    undefined, false, [0, 0.25, 0.5], true, [0, 0]);
  say('VP27_SPINE_TRACK_OVERFLOW_IS_REFUSED_BEFORE_THE_FIRST_VISIT',
    found === 'animation "constructor" track clock is non-finite at step 2' && visits === 0 && positions.join() === '0,1,2',
    `${found}; visits: ${visits}; finite track with zero physics steps: [${positions}]`,
    'issue #2018: a finite physics override cannot make an overflowing animation clock safe');
}
