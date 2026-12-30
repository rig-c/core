import {
  buildContourRig,
  CONTOUR_MARGIN,
  CONTOUR_TOLERANCE,
  contourRefusal,
  loadedContourMesh,
  type ContourBuild,
} from '../../support/contour-probes.ts';
import { compile } from '../../../src/compile.ts';
import { CONTOUR_MIN_COVERAGE, contourOvershootBound, measureContourFit, traceAlphaOutline } from '../../../src/mesh.ts';
import { BACKGROUND, posableFromText, renderFrame, sampleSetupPose, viewportFor, type Posable } from '../../../src/render.ts';
import { readPlate, type Plate } from '../../../tools/plate.ts';
import { contourPointsOf, triangleFaults, type Say } from './shared.ts';

/**
 * How far apart the contour build and the region build of one part may draw.
 *
 * 1/255 on the worst channel of the worst pixel. Not 0, and the reason is
 * arithmetic rather than art: `rasteriseQuad` inverts one affine map to get its
 * (u,v) and `rasteriseMesh` interpolates barycentrics, so the two agree to
 * floating-point and then round to bytes — a pixel whose sample lands on x.5
 * can round either way. Anything a mesh could do WRONG here (a clipped
 * silhouette, a distorted uv, a vertex in the wrong place) moves whole pixels of
 * colour, which is what the 2px control below measures for comparison.
 */
const CONTOUR_REST_TOLERANCE = 1;

/** Worst channel, mean of per-pixel channel maxima, and count of differing pixels. */
function plateDifference(a: Plate, b: Plate): { worst: number; mean: number; differing: number } {
  if (a.width !== b.width || a.height !== b.height) throw new Error('comparing plates of different sizes');
  let worst = 0;
  let sum = 0;
  let differing = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    let d = 0;
    for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(a.data[i + c] - b.data[i + c]));
    worst = Math.max(worst, d);
    sum += d;
    if (d > 0) differing++;
  }
  return { worst, mean: sum / (a.data.length / 4), differing };
}

export function checkContourArtifact(say: Say, build: ContourBuild): void {
  // --- the triangulation, and the checker's own control --------------------
  const { posable, mesh } = loadedContourMesh(build);
  const points = contourPointsOf(mesh);
  const faults = triangleFaults(points, mesh.triangles);
  // The control: fold one triangle back on top of its neighbour, which makes a
  // third claimant for their shared edge and reverses a winding. A checker that
  // cannot see this cannot report the clean set above as evidence.
  const folded = [...Array.from(mesh.triangles), mesh.triangles[0], mesh.triangles[2], mesh.triangles[1]];
  const foldFaults = triangleFaults(points, folded);
  say(
    'CT01_THE_TRIANGULATION_IS_WELL_FORMED_AND_THE_CHECK_CAN_SAY_OTHERWISE',
    faults.length === 0 && foldFaults.length > 0,
    faults.length === 0
      ? `${mesh.triangles.length / 3} triangles over ${points.length} distinct vertices: every one has area, all ` +
          `wind the same way, no edge is claimed more than twice — while one triangle folded back on its ` +
          `neighbour reports [${foldFaults.join('; ')}]`
      : `[${faults.join('; ')}]`,
    'a folded or zero-area triangle loads clean, sums its weights to 1, and renders as a double-blended crease',
  );

  // --- the claim about the art ---------------------------------------------
  // Measured through `src/mesh.ts`'s own instruments on purpose: the generator
  // refuses a build below CONTOUR_MIN_COVERAGE using this same function, so a
  // second implementation here would be a second opinion about what "covered"
  // means. What is independent is the GEOMETRY — it comes back out of the
  // artifact through spine-core, not from the builder.
  const plate = readPlate(build.artPath);
  const alpha = new Uint8Array(plate.width * plate.height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = plate.data[i * 4 + 3];
  const artMask = { width: plate.width, height: plate.height, alpha };
  const traced = traceAlphaOutline(artMask, 1);
  const bound = contourOvershootBound(CONTOUR_MARGIN, CONTOUR_TOLERANCE);
  const fit = measureContourFit(artMask, 1, traced.filled, points, Array.from(mesh.triangles), bound + 1);
  // The wall, from the other side: a margin that cannot pay for the tolerance
  // must be REFUSED rather than shipped as a mesh that bites into the art.
  const clipped = contourRefusal({
    type: 'mesh',
    image: 'blob.png',
    generator: { kind: 'contour', tolerance: 9, margin: 0, maxVertices: 48 },
  });
  say(
    'CT02_THE_EMITTED_TRIANGLES_COVER_THE_ART_AND_A_MESH_THAT_WOULD_NOT_IS_REFUSED',
    fit.coverage >= CONTOUR_MIN_COVERAGE &&
      fit.overshoot <= bound &&
      clipped !== null &&
      clipped.includes('of the art') &&
      clipped.includes('a contour mesh guarantees'),
    fit.coverage >= CONTOUR_MIN_COVERAGE
      ? `${(fit.coverage * 100).toFixed(3)}% of ${fit.artPixels} art px are inside the emitted triangles ` +
          `(guarantee ${(CONTOUR_MIN_COVERAGE * 100).toFixed(1)}%), reaching ${fit.overshoot.toFixed(2)}px past the ` +
          `silhouette against a ${bound.toFixed(2)}px ceiling — and tolerance 9 with margin 0 is refused: ` +
          `${clipped?.split(': ').slice(1).join(': ')}`
      : `only ${(fit.coverage * 100).toFixed(3)}% of ${fit.artPixels} art px are covered ` +
          `(${fit.coveredArt}); the mesh clips the art`,
    'a mesh that clips its own art is invisible in every number a skeleton file carries',
  );

  // --- the spine-core round trip -------------------------------------------
  const emittedJson = JSON.parse(build.result.skeletonText) as {
    skins: Array<{ attachments: Record<string, Record<string, { triangles: number[]; hull: number; uvs: number[] }>> }>;
  };
  const onDisk = emittedJson.skins[0].attachments.blob.blob;
  const slotBone = posable.data.findSlot('blob')?.boneData.name;
  // ⚠️ NOT `weightRuns`: that walks the JSON's `boneCount, (index, x, y, weight)`
  // run, and spine-core splits the same data into two arrays with two strides —
  // `bones` holds `boneCount, index...` and `vertices` holds an `x, y, weight`
  // triple per influence. Reading one with the other's stride finds bone indices
  // where the weights are and reports a correct mesh as unpinned.
  const perVertex: Array<Array<{ bone: number; weight: number }>> = [];
  if (mesh.bones) {
    for (let bi = 0, vi = 0; bi < mesh.bones.length; ) {
      const boneCount = mesh.bones[bi++];
      const vertex: Array<{ bone: number; weight: number }> = [];
      for (let n = 0; n < boneCount; n++, bi++, vi += 3) {
        vertex.push({ bone: mesh.bones[bi], weight: mesh.vertices[vi + 2] });
      }
      perVertex.push(vertex);
    }
  }
  const pinnedToSlot =
    perVertex.length === points.length &&
    perVertex.every(
      (vertex) =>
        vertex.length === 1 &&
        Math.abs(vertex[0].weight - 1) < 1e-9 &&
        posable.data.bones[vertex[0].bone]?.name === slotBone,
    );
  say(
    'CT03_THE_ARTIFACT_LOADS_BACK_AS_THE_MESH_THAT_WAS_WRITTEN',
    mesh.worldVerticesLength === points.length * 2 &&
      mesh.hullLength === points.length * 2 &&
      onDisk.hull === points.length &&
      Array.from(mesh.triangles).join(',') === onDisk.triangles.join(',') &&
      pinnedToSlot,
    `${points.length} vertices and ${mesh.triangles.length / 3} triangles came back with indices identical to the ` +
      `file's, hull ${onDisk.hull} loading as ${mesh.hullLength} (the loader doubles it), and every vertex ` +
      `${pinnedToSlot ? `bound to one bone — the slot's own "${slotBone}" — at weight 1` : 'NOT pinned to the slot bone'}`,
    'the weighted run carries no encoding flag, so a wrong length reads weights as coordinates in silence',
  );

  // --- the honesty check: does the mesh distort the art at rest? -----------
  const regionBuild = buildContourRig({ type: 'region', image: 'blob.png' }, { invariants: null });
  const regionPosable = posableFromText(
    regionBuild.result.skeletonText,
    regionBuild.result.atlasText,
    regionBuild.opts.outDir,
  );
  // One viewport for every render here, generously bigger than the part: fitting
  // each build to its own content would move the pixel grid between them and
  // report the framing as a difference.
  const viewport = viewportFor(-60, -80, 100, 60, 320);
  const drawn = (p: Posable): Plate => renderFrame(sampleSetupPose(p.data)[0], p.pages, viewport, BACKGROUND);
  const asMesh = drawn(posable);
  const asRegion = drawn(regionPosable);
  const rest = plateDifference(asMesh, asRegion);
  // The instrument's control: the same measurement between the region and the
  // same region moved two pixels. Without it, "worst channel 1" is a number with
  // nothing to be small compared to.
  const nudgedBuild = buildContourRig({ type: 'region', image: 'blob.png', x: 2 }, { invariants: null });
  const nudged = plateDifference(
    asRegion,
    drawn(posableFromText(nudgedBuild.result.skeletonText, nudgedBuild.result.atlasText, nudgedBuild.opts.outDir)),
  );
  say(
    'CT04_AN_UNDEFORMED_CONTOUR_MESH_DRAWS_WHAT_THE_REGION_DRAWS',
    rest.worst <= CONTOUR_REST_TOLERANCE && nudged.worst > 8 * CONTOUR_REST_TOLERANCE,
    `over ${viewport.width}x${viewport.height} px the two builds differ by at most ${rest.worst}/255 on any ` +
      `channel (mean ${rest.mean.toFixed(4)}, ${rest.differing} px differ at all), while the same region moved ` +
      `two pixels differs by ${nudged.worst}/255 (mean ${nudged.mean.toFixed(4)}, ${nudged.differing} px)`,
    'a mesh that stretched, clipped or mis-mapped the art at rest would still gate green on every assertion there is',
  );
}

export function checkContourDeterminism(say: Say, build: ContourBuild): void {
  // --- determinism ---------------------------------------------------------
  // A18 says this about a re-emit of the same compile; this says it about the
  // whole pipeline from PIXELS, which is where a contour mesh's numbers come
  // from. Ear clipping picks vertices by scanning a list, and a scan whose order
  // depended on a Map or a Set would produce a different fan every run.
  const again = compile(build.opts);
  say(
    'CT07_TRACING_THE_SAME_PIXELS_TWICE_EMITS_THE_SAME_BYTES',
    again.skeletonText === build.result.skeletonText,
    again.skeletonText === build.result.skeletonText
      ? `two compiles of the same art produced identical skeleton text (${build.result.skeletonText.length} bytes)`
      : 'the second compile of the same art differed from the first',
    'a mesh whose vertices move between runs makes every artifact hash in this repository meaningless',
  );
}
