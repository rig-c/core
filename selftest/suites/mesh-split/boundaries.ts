import { meshPieces, SplitError, splitMesh, type SplitRequest } from '../../../src/meshsplit.ts';
import { probeDetail, type reportCase } from '../../support/report.ts';
import { splitPartitionFaults } from './partition.ts';

// Two disjoint triangles and one orphan. The odd run crosses the piece boundary.
function fixture(slot = 'panel') {
  const uvs = [0, 0, 0.4, 0, 0, 1, 0.6, 0, 1, 0, 1, 1, 0.5, 0.5];
  const weights = Array.from({ length: uvs.length / 2 }, (_, i) => [
    { bone: 'root', x: uvs[2 * i], y: uvs[2 * i + 1], weight: 1 },
  ]);
  const mesh = { type: 'mesh' as const, image: 'tile.png', uvs, weights, triangles: [0, 1, 2, 3, 4, 5], edges: [0, 2, 6, 8] };
  const key = { t: 1, offset: 5, vertices: [7, 2, 4] };
  const request: SplitRequest = {
    slot,
    rig: {
      spec: 'rigc-rig/1', name: 'tiles', bones: [{ name: 'root' }], slots: [{ name: slot, bone: 'root' }],
      skins: { default: { [slot]: { tile: mesh } } },
    },
    motion: {
      spec: 'rigc-motion/1', cut: 'tiles', archetype: 'tiles', easings: {}, setup: { [slot]: { attachment: 'tile' } },
      animations: { shift: { duration: 1, tracks: [], deform: [{ slot, attachment: 'tile', keys: [{ t: 0 }, key] }] } },
    },
  };
  return { request, mesh, key };
}

export function checkSplitBoundaries(say: (...args: Parameters<typeof reportCase>) => void): void {
  {
    const faults: string[] = [];
    const cases: Array<[string, (f: ReturnType<typeof fixture>) => void, string, (1 | 2)?, string?]> = [
      ['empty', ({ mesh }) => { mesh.triangles = []; }, 'has no triangles'],
      ['repeated vertex', ({ mesh }) => { mesh.triangles = [0, 0, 2]; }, 'repeats a vertex'],
      ['three faces on one edge', ({ mesh }) => { mesh.triangles = [0, 1, 2, 0, 1, 3, 0, 1, 4]; }, 'not one closed loop'],
      ['sparse triangle', ({ mesh }) => { delete mesh.triangles[1]; }, 'triangle 0 names vertex undefined'],
      ['sparse uv', ({ mesh }) => { delete mesh.uvs[1]; }, 'uvs[1] is undefined'],
      ['odd edges', ({ mesh }) => { mesh.edges.push(2); }, 'pairs of doubled vertex indices'],
      ['odd endpoints', ({ mesh }) => { mesh.edges = [1, 3]; }, 'edges[0] is 1'],
      ['out-of-range edge', ({ mesh }) => { mesh.edges = [14, 16]; }, 'edges[0] is 14'],
      ['duplicate slot', ({ request }) => { request.rig.slots.push({ ...request.rig.slots[0] }); }, 'repeats "panel"'],
      ['empty slot', () => {}, 'non-empty name', 1, ''],
      ['absent skin', ({ request }) => { request.skin = 'constructor'; }, 'no skin "constructor"', 2],
      ['absent placeholder', ({ request }) => { request.attachment = '__proto__'; }, 'no attachment "__proto__"', 2],
      ['absent slot fill', ({ request }) => { request.rig.skins = { default: {} }; }, 'fills nothing in slot "constructor"', 2, 'constructor'],
      ['empty bindings', ({ mesh }) => { mesh.weights[0] = []; }, 'weights[0] is []'],
      ['sparse bindings', ({ mesh }) => { delete mesh.weights[1]; }, 'weights[1] is undefined'],
      ['sparse influence', ({ mesh }) => { delete mesh.weights[1][0]; }, 'weights[1][0] is undefined'],
      ['no bone name', ({ mesh }) => { mesh.weights[0][0].bone = ''; }, 'non-empty bone name'],
      ['bad coordinate', ({ mesh }) => { mesh.weights[0][0].x = Infinity; }, 'weights[0][0].x is Infinity'],
      ['bad weight', ({ mesh }) => { mesh.weights[0][0].weight = NaN; }, 'weights[0][0].weight is NaN'],
      ['negative weight', ({ mesh }) => { mesh.weights[0][0].weight = -1; }, 'non-negative weight'],
      ['wrong sum', ({ mesh }) => { mesh.weights[0][0].weight = 0.5; }, 'weights[0] sum to 0.5'],
      ['sparse run', ({ key }) => { delete key.vertices[1]; }, 'vertices[1] is undefined'],
      ['empty run', ({ key }) => { key.vertices = []; }, 'vertices is empty'],
      ['setup start', ({ key }) => { Object.assign(key, { vertices: null }); }, 'start 5 without vertices'],
      ['two starts', ({ key }) => { Object.assign(key, { fromVertex: 0 }); }, 'both "offset" 5 and "fromVertex" 0'],
      ['fractional start', ({ key }) => { key.offset = 0.5; }, '"offset" 0.5 must be an integer'],
    ];
    function refused(label: string, run: () => unknown, want: string, status = 1): void {
      try {
        run();
        faults.push(`${label}: accepted`);
      } catch (err) {
        if (!(err instanceof SplitError) || err.status !== status || !err.message.includes(want)) {
          faults.push(`${label}: ${String(err)}, expected SplitError ${status} naming ${want}`);
        }
      }
    }
    for (const [label, edit, want, status, slot] of cases) {
      const f = fixture(slot);
      edit(f);
      refused(label, () => splitMesh(f.request), want, status);
    }
    refused('negative count', () => meshPieces(-1, []), 'vertex count -1');
    refused('trailing index', () => meshPieces(3, [0, 1, 2, 0]), '4 triangle indices');
    refused('past end', () => meshPieces(3, [0, 1, 3]), 'triangle 0 names vertex 3');
    const sparse = [0, 1, 2];
    delete sparse[1];
    refused('hole', () => meshPieces(3, sparse), 'triangle 0 names vertex undefined');
    say('SPL15_MALFORMED_SPLIT_INPUTS_ARE_REFUSED_BY_NAME', faults.length === 0,
      probeDetail(faults.length === 0, faults, `${cases.length} split requests and four direct partition calls refused by name and status`),
      'issue #1974: a connected shell still needs an outline, and holes in the source arrays must not disappear during renumbering');
  }

  {
    const faults: string[] = [];
    for (const slot of ['constructor', '__proto__']) {
      const { request, mesh } = fixture(slot);
      request.rig.skins!.alt = {};
      mesh.weights[0].push({ ...mesh.weights[0][0], weight: 0 });
      const result = splitMesh(request);
      if (result.kind !== 'split') {
        faults.push(result.line);
        continue;
      }
      const expected = [slot, slot + '_2'];
      for (const table of [result.rig.skins!.default, result.motion.setup!]) {
        if (JSON.stringify(Object.keys(table)) !== JSON.stringify(expected)) faults.push(`${slot}: keys ${Object.keys(table)}`);
      }
      request.motion.setup = {};
      const absent = splitMesh(request);
      if (absent.kind !== 'split' || Object.keys(absent.motion.setup!).length !== 0) faults.push(`${slot}: inherited a setup entry`);
    }
    say('SPL16_OWN_SLOT_NAMES_SURVIVE_SKIN_AND_SETUP_REBUILD', faults.length === 0,
      probeDetail(faults.length === 0, faults, 'constructor and __proto__ kept in order, absent setup stays empty, zero authored weight accepted'),
      'issue #1974: only declared names fill a slot, and rebuilding a table must keep each own data property');
  }

  {
    const { request, mesh } = fixture();
    const result = splitMesh(request);
    const faults: string[] = [];
    if (result.kind !== 'split') faults.push(result.line);
    else {
      const { record, rig } = result;
      faults.push(...splitPartitionFaults(record, mesh, rig, 'original'));
      for (const [bad, want] of [
        [{ ...record, vertices: record.vertices + 1 }, 'vertices, expected'],
        [{ ...record, triangles: record.triangles + 1 }, 'triangles, expected'],
        [{ ...record, dropped: [...record.dropped, ...record.dropped] }, 'listed twice'],
      ] satisfies Array<[typeof record, string]>) {
        if (!splitPartitionFaults(bad, mesh, rig, 'edited').some((line) => line.includes(want))) faults.push(`record edit missed: ${want}`);
      }
    }
    say('SPL17_PARTITION_READER_CHECKS_TOTALS_AND_DUPLICATE_DROPS', faults.length === 0,
      probeDetail(faults.length === 0, faults, 'clean partition accepted, two false totals and a repeated dropped vertex detected'),
      'issue #1974: the split record is an output. Check its counts against the input and count each orphan exactly once');
  }
}
