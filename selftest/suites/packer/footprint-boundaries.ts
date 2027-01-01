import { a49PackedFootprintsDoNotOverlap } from '../../../src/assertions/bodies/a49.ts';
import type { MeshEntry } from '../../../src/assertions/facts/mesh_attachments.ts';
import { regionFootprints } from '../../../src/assertions/footprints.ts';
import { runtimeFacts, runtimeRigFacts } from '../../../src/validate.ts';
import type { PackerContext } from './context.ts';

const HEADER = 'page.png\nsize: 8, 8\npma: false\n';
const MESH_UVS = [0, 0, 0.5, 0, 0, 0.5];
const MESH_TRIANGLES = [0, 1, 2];

function skeletonText(uvs: readonly unknown[], slot: string, placeholder: string, otherSlot: string, otherPlaceholder: string): string {
  return JSON.stringify({
    skeleton: { spine: '4.3.13' },
    bones: [{ name: 'root' }],
    slots: [{ name: slot, bone: 'root' }, { name: otherSlot, bone: 'root' }],
    skins: [{ name: 'default', attachments: {
      [slot]: { [placeholder]: { type: 'mesh', path: 'meshArt', width: 2, height: 2, uvs, triangles: MESH_TRIANGLES, vertices: [0, 0, 2, 0, 0, 2], hull: 3 } },
      [otherSlot]: { [otherPlaceholder]: { path: 'neighbor', width: 4, height: 4 } },
    } }],
  });
}

function readFacts(json: string, atlasText: string) {
  const facts = runtimeFacts(json, atlasText);
  const rig = runtimeRigFacts(json, atlasText);
  if (facts === null || rig === null || rig.meshes.meshes.length !== 1) throw new Error('footprint boundary fixture needs one loaded mesh');
  return { facts, meshes: rig.meshes };
}

function overlaps({ facts, meshes }: ReturnType<typeof readFacts>): Array<{ assertion: string; detail: string }> {
  const failures: Array<{ assertion: string; detail: string }> = [];
  a49PackedFootprintsDoNotOverlap({
    fail: (assertion, detail) => failures.push({ assertion, detail }),
    skip: (assertion, reason) => { throw new Error(`${assertion} unexpectedly skipped: ${reason}`); },
    stats: {},
  }, facts.atlasRegions, facts.regionJoins, meshes);
  return failures;
}

export function checkFootprintBoundaries(say: PackerContext['say']): void {
  const collision = readFacts(
    skeletonText(MESH_UVS, 'joint', 'piece\u0000tail', 'joint\u0000piece', 'tail'),
    HEADER + 'meshArt\nbounds: 0, 0, 2, 2\nneighbor\nbounds: 4, 4, 4, 4\nthird\nbounds: 7, 7, 1, 1\n',
  );
  const collisionVerdict = overlaps(collision);
  const collisionDetail = collisionVerdict[0];
  say(
    'ATB03_FOOTPRINT_JOIN_KEEPS_SLOT_AND_PLACEHOLDER_NAMES_DISTINCT',
    collisionVerdict.length === 1 &&
      collisionDetail.assertion === 'A49_PACKED_FOOTPRINTS_DO_NOT_OVERLAP' &&
      collisionDetail.detail.includes('regions "neighbor" (4,4 4x4) and "third" (7,7 1x1)') &&
      collisionDetail.detail.includes('which region attachment "tail"') &&
      collisionDetail.detail.includes('the two rectangles share 7,7 1x1'),
    collisionDetail?.detail.replaceAll('\u0000', '\\u0000') ?? 'A49 reported no overlap',
    'the two attachments have different slot and placeholder names even though joining those names with a NUL gives the same string',
  );

  const atlas = HEADER + 'meshArt\nbounds: 0, 0, 6, 6\nneighbor\nbounds: 4, 4, 2, 2\n';
  const read = (uvs: readonly unknown[]) => readFacts(skeletonText(uvs, 'joint', 'constructor', 'other', 'patch'), atlas);
  const numeric = read(MESH_UVS);
  const numericVerdict = overlaps(numeric);
  const uvWhy = 'its whole rectangle (mesh "constructor"\'s UVs leave 0..1, so it samples outside its own rectangle)';
  const malformed = [null, '0'].map((value) => {
    const verdict = overlaps(read([value, ...MESH_UVS.slice(1)]));
    return { value, verdict, refused: verdict.length === 1 &&
      verdict[0].assertion === 'A49_PACKED_FOOTPRINTS_DO_NOT_OVERLAP' && verdict[0].detail.includes(uvWhy) };
  });
  say(
    'ATB04_NONNUMERIC_MESH_UVS_USE_THE_WHOLE_RECTANGLE',
    numericVerdict.length === 0 && malformed.every((one) => one.refused),
    `numeric UVs: ${numericVerdict.length} overlap(s); ` + malformed.map(({ value, verdict }) => `UV ${JSON.stringify(value)}: ${verdict.length} overlap(s)`).join(', '),
    'raw JSON null and numeric strings must not turn an unreadable mesh into a small hull and hide an overlap',
  );

  const sparseUvs = MESH_UVS.slice();
  const sparseTriangles = MESH_TRIANGLES.slice();
  delete sparseUvs[0];
  delete sparseTriangles[1];
  const { facts, meshes } = numeric;
  const footprint = (override: Partial<MeshEntry>) => regionFootprints(facts.atlasRegions, facts.regionJoins, {
    ...meshes,
    meshes: [{ ...meshes.meshes[0], ...override }],
  })[0];
  const intact = footprint({});
  const missingUv = footprint({ regionUVs: sparseUvs });
  const missingIndex = footprint({ triangles: sparseTriangles });
  say(
    'ATB05_SPARSE_MESH_UVS_AND_TRIANGLES_USE_THE_WHOLE_RECTANGLE',
    !intact.whole && missingUv.whole && missingUv.drawn === uvWhy && missingIndex.whole &&
      missingIndex.drawn === 'its whole rectangle (mesh "constructor"\'s triangles do not index its 3 vertex(es))',
    `intact: ${intact.drawn}; UV hole: ${missingUv.drawn}; triangle hole: ${missingIndex.drawn}`,
    'an absent element must take the same rectangle fallback as an invalid element, instead of producing a polygon containing NaN',
  );
}
