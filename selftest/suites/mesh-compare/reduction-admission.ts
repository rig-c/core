import { MeshReductionError, reduceMesh, reduceMeshWith, type MeshReductionInput } from '../../../src/mesh.ts';
import { artRastersOf } from '../../../src/meshrasters.ts';
import { probeDetail } from '../../support/report.ts';
import type { compareContext } from './strip.ts';

export function checkReductionAdmission(base: MeshReductionInput, say: ReturnType<typeof compareContext>['say']): void {
  const who = 'attachment (no skin)/ramp/ramp';
  const attachment = base.attachment;
  const points = [...base.source.points];
  delete points[0];
  const boneOrder = [...base.boneOrder!];
  boneOrder.length++;
  const cases: Array<[string, Partial<MeshReductionInput>, string, string?]> = [
    ['sparse hull with a line', {
      source: { ...base.source, points },
      lines: [{ name: 'constructor', vertices: [1, 2], closed: false, maxDeviation: 0 }],
    }, 'source.points[0] is undefined; required a pair of finite numbers'],
    ['sparse lines', { lines: new Array<NonNullable<MeshReductionInput['lines']>[number]>(1) },
      'lines[0] is undefined; required { name, vertices, closed, maxDeviation }', 'REDUCE_INPUT_LINE'],
    ['sparse protected vertices', { protect: { ...base.protect, vertices: new Array<number>(1) } },
      `protect.vertices[0] is undefined; required a source vertex index in 0..${points.length - 1}`],
    ['sparse protected edges', { protect: { ...base.protect, edges: new Array<[number, number]>(1) } },
      'protect.edges[0] is undefined; required a pair of source indices that is an edge of a source triangle'],
    ['string edge indices', { protect: { ...base.protect, edges: [['0', '1']] as unknown as Array<[number, number]> } },
      'protect.edges[0] is ["0","1"]; required a pair of source indices that is an edge of a source triangle'],
    ['sparse protected regions', { protect: { ...base.protect, regionBoundaries: new Array<string>(1) } },
      'protect.regionBoundaries[0] is undefined, which no region in targets.regions is; required a declared region\'s name'],
    ['sparse protected influences', { protect: { ...base.protect, influences: new Array<string>(1) } },
      'protect.influences[0] is undefined, which boneOrder does not name; required a bone of the skeleton'],
    ['sparse weighted bone order', { boneOrder },
      `boneOrder is ${JSON.stringify(boneOrder)} on a weighted source; required the skeleton's bone names in order (correction 1: the weight tie-break)`],
    ['sparse unweighted bone order', { source: { ...base.source, weights: null }, influences: null, boneOrder: new Array<string>(1) },
      'boneOrder is not a list of bone names; required that, or null'],
    ['sparse linked meshes', { linkedMeshes: new Array<MeshReductionInput['linkedMeshes'][number]>(1) },
      'linkedMeshes[0] is undefined; required an AttachmentRef'],
    ['sparse deform timelines', { deform: new Array<MeshReductionInput['deform'][number]>(1) },
      'deform[0] is not { animation, attachment, keys }; required that'],
    ['sparse deform keys', {
      deform: [{ animation: '__proto__', attachment, keys: new Array<MeshReductionInput['deform'][number]['keys'][number]>(1) }],
    }, 'deform[0] (animation "__proto__") key 0 has no finite time; required one'],
    ['sparse deform scalars', {
      deform: [{ animation: '__proto__', attachment, keys: [{ kind: 'vertices', time: 0, offset: 0, vertices: new Array<number>(1) }] }],
    }, 'deform[0] (animation "__proto__") key 0: vertices is not a list of finite numbers; required the run as the compiler emits it'],
  ];
  const probes: string[] = [];
  const rasters = artRastersOf(base.art);
  for (const [name, over, detail, code = 'REDUCE_INPUT_MISSING'] of cases) {
    const input = { ...base, ...over };
    for (const [entry, call] of [
      ['reduceMesh', () => reduceMesh(input)],
      ['reduceMeshWith', () => reduceMeshWith(input, rasters)],
    ] as const) {
      const expected = `${code}: ${who}: ${detail}`;
      try {
        call();
        probes.push(`${entry}, ${name}: returned; required "${expected}"`);
      } catch (err) {
        if (!(err instanceof MeshReductionError) || err.code !== code || err.message !== expected) {
          probes.push(`${entry}, ${name}: ${String(err)}; required "${expected}"`);
        }
      }
    }
  }
  const held = probes.length === 0;
  say(
    'MQ210_REDUCTION_REFUSES_SPARSE_INPUTS_AND_COERCED_PROTECTED_EDGES',
    held,
    probeDetail(held, probes, `${cases.length} malformed inputs refused by exact code and message through both reduction entries`),
    'A hole must be refused before it can drop a key, echo a missing link, or reach an indexed geometry read. Protected edge indices must be numeric before they enter the edge set.',
  );
}
