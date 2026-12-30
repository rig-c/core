import { readFileSync } from 'node:fs';
import { buildContourRig, CONTOUR_ATTACHMENT } from '../support/contour-probes.ts';
import { ARTICULATED, optsForFixture } from '../support/legacy-fixtures.ts';
import { emittedMeshes, gridMesh } from '../support/mesh-geometry-probes.ts';
import { compileProbe, meshProbe } from '../support/mesh-probe.ts';
import { refusal } from '../support/probe-refusal.ts';
import { reportCase } from '../support/report.ts';
import { STATIC_MOTION } from '../support/static-motion.ts';
import { compile } from '../../src/compile.ts';
import {
  MeshError, buildContourMesh, buildGridMesh, buildRingMesh, buildSegmentsLattice,
  checkHullOrder, earClip, influenceShares, measureContourFit, segmentDistance, traceAlphaOutline,
} from '../../src/mesh.ts';

/** The undirected edge set of a triangle list, as `lo-hi` keys. */
function triangleEdgeKeys(triangles: readonly number[]): Set<string> {
  const keys = new Set<string>();
  for (let i = 0; i < triangles.length; i += 3) {
    const t = [triangles[i], triangles[i + 1], triangles[i + 2]];
    for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) keys.add(`${Math.min(a, b)}-${Math.max(a, b)}`);
  }
  return keys;
}

/**
 * Decode an emitted `edges` list — each entry a vertex index times two, the
 * convention read off the editor's exports — into the same keys, or null when
 * the list is not in that encoding (odd length, an odd entry, an index past the
 * vertex list).
 */
function edgeKeys(edges: readonly number[], vertexCount: number): Set<string> | null {
  if (edges.length % 2 !== 0) return null;
  const keys = new Set<string>();
  for (let i = 0; i < edges.length; i += 2) {
    const [a, b] = [edges[i], edges[i + 1]];
    if (a % 2 !== 0 || b % 2 !== 0 || a < 0 || b < 0 || a / 2 >= vertexCount || b / 2 >= vertexCount) return null;
    keys.add(`${Math.min(a, b) / 2}-${Math.max(a, b) / 2}`);
  }
  return keys;
}

function sameKeys(a: Set<string>, b: Set<string>): boolean {
  return a.size === b.size && [...a].every((k) => b.has(k));
}


function runMeshOutlineSuite(): number {
  let bad = 0;
  console.log('\n── mesh outline: hull derived, edges written, size measured (issue #368) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): number => reportCase(name, ok, detail, why);
  const GRID = 5;
  const PERIMETER = 2 * (GRID + GRID) - 4;
  const INTERIOR = GRID * GRID - PERIMETER;

  // --- control: the derived hull is the number the geometry fixes ------------
  const grid = emittedMeshes(compileProbe(meshProbe(gridMesh(GRID, GRID, 'outline-first'))).skeletonText)[0];
  bad += say(
    'MO00_CONTROL_DERIVED_HULL_IS_THE_GRIDS_PERIMETER',
    grid !== undefined && grid.hull === PERIMETER && grid.vertexCount === GRID * GRID,
    grid === undefined
      ? 'the probe emitted no mesh at all'
      : `a ${GRID}x${GRID} grid listed outline-first emitted hull ${grid.hull}; its perimeter is ` +
        `2·(${GRID}+${GRID})−4 = ${PERIMETER} of ${grid.vertexCount} vertices, with ${INTERIOR} interior`,
    'the spec stated no hull, so the number in the file can only have come from the triangles — and every ' +
      'authored mesh used to get 0 there, which the editor repairs on import by making every vertex a hull vertex',
  );

  // --- the refusals, each named ---------------------------------------------
  const rowMajor = refusal(meshProbe(gridMesh(GRID, GRID, 'row-major')), STATIC_MOTION);
  bad += say(
    'MO01_A_ROW_MAJOR_GRID_IS_REFUSED_WITH_THE_OUTLINE_TO_LIST_FIRST',
    rowMajor !== null &&
      rowMajor.includes('hull vertices must come first; vertex 19 is on the boundary and vertex 6 is not') &&
      rowMajor.includes(`list those ${PERIMETER} vertices first, in that order, then the ${INTERIOR} interior vertices`),
    rowMajor === null ? 'the row-major grid compiled — a wrong hull went to disk' : `refused with: ${rowMajor}`,
    "Spine's hull is the FIRST `hull` vertices in order; a row-major grid interleaves perimeter and interior, " +
      'and the only honest numbers are the outline walk and a refusal that prints it',
  );
  const strip = refusal(meshProbe(gridMesh(2, 6, 'row-major')), STATIC_MOTION);
  bad += say(
    'MO02_A_ZIGZAG_STRIP_IS_REFUSED_EVEN_THOUGH_EVERY_VERTEX_IS_ON_THE_OUTLINE',
    strip !== null &&
      strip.includes('hull vertices must trace the outline in order') &&
      strip.includes('so vertex 3 has to follow vertex 1 in the list, and vertex 2 does'),
    strip === null ? 'the zigzag strip compiled — its hull polygon would self-intersect' : `refused with: ${strip}`,
    'a prefix test alone passes a two-column strip, and the hull it would declare joins 0→1→2→3… across the ' +
      "strip — the self-intersecting outline the editor's own repair produced on gallery/nod",
  );
  const disagree = refusal(meshProbe({ ...gridMesh(GRID, GRID, 'outline-first'), hull: PERIMETER - 4 }), STATIC_MOTION);
  bad += say(
    'MO03_A_STATED_HULL_THAT_DISAGREES_WITH_THE_TRIANGLES_IS_REFUSED',
    disagree !== null &&
      disagree.includes(`hull ${PERIMETER - 4} disagrees with the triangles, whose outline has ${PERIMETER} vertices`),
    disagree === null ? 'the contradiction compiled' : `refused with: ${disagree}`,
    "the binary reader computes the triangle count from `hull` — (2·vertices − hull − 2) — so a hull that " +
      'disagrees with the triangles is a mesh that cannot be read back from a .skel, not a cosmetic slip',
  );
  // Two structural breaks. Doubling a triangle whose three vertices are all
  // interior leaves the outline intact and breaks Euler's count; doubling one on
  // the perimeter uses a boundary edge twice, so the outline no longer closes.
  const tris = gridMesh(GRID, GRID, 'outline-first').triangles as number[];
  let inner = -1;
  for (let i = 0; i < tris.length; i += 3) {
    if (tris[i] >= PERIMETER && tris[i + 1] >= PERIMETER && tris[i + 2] >= PERIMETER) {
      inner = i;
      break;
    }
  }
  const euler = refusal(meshProbe({ ...gridMesh(GRID, GRID, 'outline-first'), triangles: [...tris, ...tris.slice(inner, inner + 3)] }), STATIC_MOTION);
  const pinched = refusal(meshProbe({ ...gridMesh(GRID, GRID, 'outline-first'), triangles: [...tris, ...tris.slice(0, 3)] }), STATIC_MOTION);
  bad += say(
    'MO04_TRIANGLES_THAT_DO_NOT_TILE_ONE_OUTLINE_ARE_REFUSED',
    inner >= 0 &&
      euler !== null &&
      euler.includes('the triangles do not tile the outline') &&
      pinched !== null &&
      pinched.includes("the triangles' outline is not one closed loop"),
    // ⚠️ `inner` is on the line because it is the floor the two readings beside
    // it are taken over, and it cannot fall alone: at −1 the interior slice is
    // empty, so the "doubled" mesh IS the unmodified one and compiles. The old
    // sentence said `a doubled interior triangle: COMPILED` on that run —
    // asserting both that a triangle had been doubled and that it was interior,
    // on a run where neither happened (issue #498).
    `the grid's first all-interior triangle is at index ${inner} of ${tris.length / 3}, and the floor is 0 — below ` +
      `it the slice is empty and nothing is doubled. A doubled interior triangle: ` +
      `${euler === null ? 'COMPILED' : `refused with: ${euler}`} | a doubled boundary triangle: ` +
      `${pinched === null ? 'COMPILED' : `refused with: ${pinched}`}`,
    "Euler's count and a closed boundary walk are the two things the derivation can check about the interior; " +
      'a doubled triangle, an unused vertex or a pinched outline all load through spine-core without a word',
  );

  // --- edges: present, in the export encoding, and exactly the triangle edges -
  const gridEdges = grid?.edges === undefined ? null : edgeKeys(grid.edges, grid.vertexCount);
  const loopFirst =
    grid !== undefined &&
    grid.edges !== undefined &&
    [...Array(PERIMETER).keys()].every((i) => grid.edges![2 * i] === 2 * i && grid.edges![2 * i + 1] === 2 * ((i + 1) % PERIMETER));
  bad += say(
    'MO05_AUTHORED_EDGES_ARE_EVERY_TRIANGLE_EDGE_OUTLINE_LOOP_FIRST',
    grid !== undefined && gridEdges !== null && sameKeys(gridEdges, triangleEdgeKeys(grid.triangles)) && loopFirst,
    grid === undefined
      ? 'no mesh'
      : grid.edges === undefined
        ? 'the mesh has no `edges` key — the editor reports its internal edges lost'
        : gridEdges === null
          ? `edges are not index-times-two pairs: ${JSON.stringify(grid.edges.slice(0, 8))}…`
          : `${grid.edges.length / 2} edge pairs, ${gridEdges.size} distinct, over ${triangleEdgeKeys(grid.triangles).size} ` +
            `triangle edges; the first ${PERIMETER} pairs ${loopFirst ? 'are' : 'are NOT'} the outline loop`,
    "the editor's exports encode `edges` as vertex index × 2 — a 22-vertex mesh tops out at 42 — and carry the " +
      'outline loop plus every drawn interior edge; writing every triangle edge is what lets its constrained ' +
      'triangulation reproduce these exact triangles',
  );

  // --- generated meshes: the same two fields, checked against the fixture ----
  const manifest = JSON.parse(readFileSync(ARTICULATED.manifestPath!, 'utf8')) as {
    parts: Array<{ slot: string; polygon?: number[][]; mesh?: { kind: string; rows?: number } }>;
  };
  const knownHull = (slot: string): number | null => {
    const part = manifest.parts.find((p) => p.slot === slot);
    if (!part?.mesh) return null;
    if (part.mesh.kind === 'ring') return part.polygon?.length ?? null;
    if (part.mesh.kind === 'ribbon') return part.mesh.rows === undefined ? null : 2 * part.mesh.rows;
    return null;
  };
  const generated = emittedMeshes(compile(optsForFixture(ARTICULATED)).skeletonText);
  const contour = emittedMeshes(buildContourRig(CONTOUR_ATTACHMENT).result.skeletonText);
  const generatedReport = [
    ...generated.map((m) => ({ m, known: knownHull(m.slot), kind: manifest.parts.find((p) => p.slot === m.slot)?.mesh?.kind })),
    ...contour.map((m) => ({ m, known: m.vertexCount, kind: 'contour' })),
  ].map(({ m, known, kind }) => {
    const keys = m.edges === undefined ? null : edgeKeys(m.edges, m.vertexCount);
    const ok = known !== null && m.hull === known && keys !== null && sameKeys(keys, triangleEdgeKeys(m.triangles));
    return { ok, line: `${kind} "${m.slot}": hull ${m.hull} (fixture says ${known}), edges ${m.edges === undefined ? 'ABSENT' : `${m.edges.length / 2} pairs, ${keys === null ? 'BAD encoding' : 'the triangle edges'}`}` };
  });
  bad += say(
    'MO06_GENERATED_MESHES_CARRY_THEIR_KNOWN_HULL_AND_THEIR_EDGES',
    generatedReport.length >= 3 && generatedReport.every((r) => r.ok),
    generatedReport.length < 3 ? `only ${generatedReport.length} generated mesh(es) — the control is vacuous` : generatedReport.map((r) => r.line).join('; '),
    "a ring's hull is its manifest polygon's point count, a ribbon's is two per row and a contour's is every " +
      'vertex — numbers the fixture states — and the generators used to write no `edges` at all, so the editor ' +
      'imported every one of them with "mesh internal edges lost"',
  );

  // --- width/height ----------------------------------------------------------
  bad += say(
    'MO07_A_MESH_WITHOUT_A_SIZE_TAKES_ITS_PNGS',
    grid !== undefined && grid.width === 12 && grid.height === 8,
    grid === undefined ? 'no mesh' : `the mesh over the probe's 12x8 block.png emitted width ${grid.width}, height ${grid.height}`,
    'they used to be written as 0 — a size the spec never stated — and the PNG was already measured for the atlas',
  );
  const sized = emittedMeshes(compileProbe(meshProbe({ ...gridMesh(GRID, GRID, 'outline-first'), width: 40, height: 30 })).skeletonText)[0];
  const sizeless = refusal(meshProbe({ ...gridMesh(GRID, GRID, 'outline-first'), image: undefined }), STATIC_MOTION);
  bad += say(
    'MO08_A_STATED_SIZE_WINS_AND_NO_SIZE_AT_ALL_IS_REFUSED',
    sized !== undefined &&
      sized.width === 40 &&
      sized.height === 30 &&
      sizeless !== null &&
      sizeless.includes('a mesh needs width and height — give them, or give an "image" and rigc will measure the PNG'),
    `stated 40x30 emitted as ${sized?.width}x${sized?.height}; with no image and no size: ${sizeless === null ? 'COMPILED' : `refused with: ${sizeless}`}`,
    'the same rule a region follows — the spec wins, the PNG fills in, and 0 is never a fallback',
  );

  // --- tolerance: authored edges are the author's ---------------------------
  const authored = [0, 2, 2, 4, 4, 0];
  const kept = emittedMeshes(compileProbe(meshProbe({ ...gridMesh(GRID, GRID, 'outline-first'), edges: authored })).skeletonText)[0];
  bad += say(
    'MO09_STATED_EDGES_PASS_THROUGH_VERBATIM',
    kept !== undefined && JSON.stringify(kept.edges) === JSON.stringify(authored),
    kept === undefined ? 'no mesh' : `stated ${JSON.stringify(authored)}, emitted ${JSON.stringify(kept.edges)}`,
    "an editor export carries only the edges somebody drew, and a transcription of one keeps them — deriving " +
      'the full set over a stated list would rewrite the author\'s data',
  );

  // Exercise the published mesh entry directly. A later compiler assertion cannot
  // protect a caller that only asked for the polygon or its triangulation.
  const refusalOf = (read: () => unknown): string => {
    try {
      const result = read();
      return `returned ${JSON.stringify(result) ?? 'void'}`;
    } catch (err) {
      if (!(err instanceof MeshError)) throw err;
      return `MeshError: ${err.message}`;
    }
  };
  const thin = earClip([[0, 0], [1, 0], [0, 1e-8]]);
  const flat = refusalOf(() => earClip([[0, 0], [1, 0], [0, 1e-10]]));
  const nan = refusalOf(() => earClip([[0, 0], [1, 0], [0, NaN]]));
  const infinite = refusalOf(() => earClip([[0, 0], [Infinity, 0], [0, 1]]));
  bad += say(
    'MO10_THE_LAST_THREE_VERTICES_NEED_FINITE_COORDINATES_AND_AREA',
    thin.join() === '0,1,2' && flat.startsWith('MeshError: the polygon encloses no area') &&
      nan.startsWith('MeshError: polygon vertex 2 (0,NaN)') && infinite.startsWith('MeshError: polygon vertex 1 (Infinity,0)'),
    `thin triangle [${thin}], below area floor ${flat}, non-finite coordinates ${nan} and ${infinite}`,
    'A three-vertex polygon skips the ear loop. NaN also skips a less-than comparison against the area floor.',
  );

  const crossed = refusalOf(() => earClip([[0, 0], [4, 4], [0, 4], [3, 0]]));
  const duplicate = refusalOf(() => earClip([[0, 0], [4, 0], [0, 4], [0, 4]]));
  bad += say(
    'MO11_A_NONZERO_SIGNED_AREA_CANNOT_CERTIFY_A_SIMPLE_OUTLINE',
    crossed.startsWith('MeshError: polygon edge 0 meets edge 2') && duplicate.startsWith('MeshError: ear clipping stalled with 4 of 4 vertices left'),
    `unequal lobes ${crossed}, repeated vertex ${duplicate}`,
    'Unequal lobes leave a nonzero shoelace sum. A repeated corner also lets nonadjacent edges touch.',
  );

  checkHullOrder({ hull: 3, walk: [0, 2, 1] }, 3);
  const empty = refusalOf(() => checkHullOrder({ hull: 0, walk: [] }, 3));
  const short = refusalOf(() => checkHullOrder({ hull: 3, walk: [0, 1] }, 3));
  const oversized = refusalOf(() => checkHullOrder({ hull: 4, walk: [0, 1, 2, 3] }, 3));
  bad += say(
    'MO12_HULL_ORDER_REQUIRES_A_COMPLETE_WALK_OF_AN_EXISTING_POLYGON',
    empty.startsWith('MeshError: hull 0') && short.startsWith('MeshError: hull 3 has a walk of 2') && oversized.startsWith('MeshError: hull 4'),
    `reverse walk accepted, empty ${empty}, short ${short}, too large ${oversized}`,
    'Array.every accepts both the empty walk and a sorted prefix with the last corner missing.',
  );

  const mask = { width: 4, height: 4, alpha: Uint8Array.from([0, 0, 0, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 0, 0, 0]) };
  const lattice = buildSegmentsLattice({ mask, threshold: 1, cell: 1 });
  const truncated = refusalOf(() => buildSegmentsLattice({ mask: { ...mask, alpha: mask.alpha.slice(0, 8) }, threshold: 1, cell: 1 }));
  const transparent = refusalOf(() => traceAlphaOutline({ ...mask, alpha: new Uint8Array(16) }, 1));
  bad += say(
    'MO13_A_TRUNCATED_ALPHA_PLANE_CANNOT_SHRINK_THE_LATTICE',
    lattice.report.artCells === 4 && truncated.startsWith('MeshError: the alpha mask holds 8 bytes for a 4x4 part') &&
      transparent.startsWith('MeshError: no pixel of the 4x4 part reaches alpha 1'),
    `${lattice.report.artCells} art cells, truncated ${truncated}, transparent ${transparent}`,
    'Half the square survives truncation. Comparing the missing bytes to a threshold silently discards the other half.',
  );

  const spec = { mask, margin: 0, tolerance: 0.25, threshold: 1, maxVertices: 8 };
  const measured = buildContourMesh({ ...spec, pageScale: 1 }).contour;
  const wide = measureContourFit(mask, 1, traceAlphaOutline(mask, 1).filled,
    [[0, 0], [4, 0], [4, 4], [0, 4]], [0, 1, 2, 0, 2, 3], 32);
  const zeroScale = refusalOf(() => buildContourMesh({ ...spec, pageScale: 0 }));
  const badMargin = refusalOf(() => buildContourMesh({ ...spec, margin: Infinity }));
  bad += say(
    'MO14_CONTOUR_DISTANCES_NEED_A_POSITIVE_PAGE_SCALE_AND_FINITE_MARGIN',
    measured?.coverage === 1 && wide.overshoot === Number(Math.SQRT2.toFixed(6)) &&
      zeroScale.startsWith('MeshError: the simplification tolerance') &&
      zeroScale.includes('scale: 0 ') && badMargin.startsWith('MeshError: the margin must be 0 or more pixels, got Infinity'),
    `unit-scale coverage ${measured?.coverage}, corner overshoot ${wide.overshoot}, zero scale ${zeroScale}, infinite margin ${badMargin}`,
    'A scale of zero silently cancels the requested tolerance and margin before the outline is simplified.',
  );

  const collapsed = refusalOf(() => buildGridMesh({ size: [8, 8], us: [0, 1e-8, 1], vs: [0, 1] }));
  const width = refusalOf(() => buildGridMesh({ size: [Infinity, 8], us: [0, 1], vs: [0, 1] }));
  bad += say(
    'MO15_DISTINCT_GRID_FRACTIONS_MUST_STILL_BE_DISTINCT_IN_PART_PIXELS',
    collapsed.startsWith('MeshError: "us" positions 0 and 1') && width.startsWith('MeshError: the part window is Infinityx8'),
    `rounded columns ${collapsed}, infinite window ${width}`,
    'Two increasing fractions can round to one pixel coordinate on the six-decimal grid, collapsing both triangles of a cell.',
  );

  const brokenRing = refusalOf(() => buildRingMesh({
    hull: [[NaN, 3], [2, 2], [6, 2], [7, 4], [6, 6], [2, 6]], center: [4, 4], size: [8, 8], inner: 0.5,
  }));
  bad += say(
    'MO16_A_FINITE_RAY_PARAMETER_DOES_NOT_CERTIFY_BOTH_HULL_COORDINATES',
    brokenRing.startsWith('MeshError: hull point (NaN,3)'),
    brokenRing,
    'The y component alone lets the window ray converge while the x component poisons the seam and UVs.',
  );

  const pointDistance = segmentDistance([3, 4], [0, 0], [0, 0]);
  const missing = refusalOf(() => influenceShares([0, 0], [], { radius: 5, shape: 'smooth', max: 2, across: true }));
  const invalid = refusalOf(() => segmentDistance([NaN, 1], [0, 0], [0, 1]));
  bad += say(
    'MO17_A_NEAREST_SEGMENT_NEEDS_A_CANDIDATE_AND_FINITE_COORDINATES',
    pointDistance === 5 && missing.startsWith('MeshError: influence needs at least one segment') && invalid.startsWith('MeshError: segmentDistance'),
    `point distance ${pointDistance}, missing link ${missing}, invalid point ${invalid}`,
    'A zero-length link is a point. With no link, a nearest bone of zero at infinite distance would invent a candidate.',
  );
  return bad;
}

export { runMeshOutlineSuite };
