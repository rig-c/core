import { MeshAttachment } from '@esotericsoftware/spine-core';
import { segmentsFixture } from '../../fixtures/public.ts';
import { spawnSync } from 'node:child_process';
import {
  readFileSync,
  mkdirSync,
  copyFileSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  existsSync,
  readdirSync,
} from 'node:fs';
import { join, dirname, sep, resolve } from 'node:path';
import {
  buildContourRig,
  CONTOUR_ATTACHMENT,
  loadedContourMesh,
  CONTOUR_MARGIN,
  CONTOUR_TOLERANCE,
  contourRefusal,
  RING_ATTACHMENT,
  CONTOUR_W,
  CONTOUR_H,
  CONTOUR_BONE,
  CONTOUR_MOTION,
  DEPTH_Z_SCALE,
  DEPTH_FLAT_LEVEL,
  type ContourBuild,
  fanMeshAttachment,
  FAN_SIZE,
  discArt,
  FAN_ART_R,
  FAN_RIM_COVERING,
} from '../support/contour-probes.ts';
import { halvedMeshPacks, compileHalvedMesh, tracedRigWith } from '../support/halved-mesh-probes.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import type { Options } from '../support/legacy-fixtures.ts';
import { A39 } from '../support/mesh-geometry-probes.ts';
import { reportCase, probeDetail, firstFew } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { runCli } from '../support/run-cli.ts';
import { validate, threadedModel } from '../support/supplier-journal.ts';
import { CompileError, compile } from '../../src/compile.ts';
import {
  type FoldLimit,
  depthStepLevels,
  turnCeiling,
  foldPrecedes,
  turnDisplacement,
  type FieldAgreement,
  DEPTH_TONE_IDENTITY,
  compareTurnFields,
} from '../../src/depth.ts';
import {
  traceAlphaOutline,
  contourOvershootBound,
  measureContourFit,
  CONTOUR_MIN_COVERAGE,
  type AlphaMask,
  buildContourMesh,
  buildGridMesh,
  signedArea,
} from '../../src/mesh.ts';
import { modelDocument } from '../../src/model.ts';
import { readPngInfo } from '../../src/png.ts';
import {
  type Posable,
  sampleSetupPose,
  posableFromText,
  viewportFor,
  renderFrame,
  BACKGROUND,
} from '../../src/render.ts';
import type { CompileResult } from '../../src/types.ts';
import { Plate, readPlate } from '../../tools/plate.ts';

/**
 * Copy every module `entry` reaches by a value import, transitively, from the
 * tree at `root` into `dest` at the same relative paths — `entry` itself
 * excepted, because the caller writes a planted copy of it there. A type-only
 * import compiles to nothing and is not followed. Used where a control loads a
 * planted copy of one module in a child (`CT14`): the copy has to resolve its
 * relative imports the way the original does.
 */
function copyValueImportClosure(root: string, entry: string, dest: string): void {
  const seen = new Set<string>([entry]);
  const queue = [entry];
  while (queue.length > 0) {
    const rel = queue.pop()!;
    const text = readFileSync(join(root, rel), 'utf8');
    for (const match of text.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from\s+'(\.{1,2}\/[^']+\.ts)'/gm)) {
      const target = join(dirname(rel), match[1]).split(sep).join('/');
      if (seen.has(target)) continue;
      seen.add(target);
      queue.push(target);
      mkdirSync(join(dest, dirname(target)), { recursive: true });
      copyFileSync(join(root, target), join(dest, target));
    }
  }
}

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








/** The turn the depth cases project, in degrees. */
const DEPTH_DEGREES = 18;







/** The part-local pixel positions of a loaded mesh, recovered from its own uvs. */
function contourPointsOf(mesh: MeshAttachment): Array<[number, number]> {
  const uvs = mesh.regionUVs ?? [];
  const points: Array<[number, number]> = [];
  for (let i = 0; i < uvs.length; i += 2) points.push([uvs[i] * mesh.width, uvs[i + 1] * mesh.height]);
  return points;
}

/**
 * Every geometric property a triangle set has to have, measured in one pass.
 *
 * Written as a function taking geometry rather than as four inline loops so that
 * every case below can run it on a DELIBERATELY BROKEN set as its own control.
 * A property checker nobody has watched reject something is not a check.
 */
function triangleFaults(points: Array<[number, number]>, triangles: ArrayLike<number>): string[] {
  const faults: string[] = [];
  const seen = new Map<string, number>();
  points.forEach(([x, y], i) => {
    const key = `${x.toFixed(6)},${y.toFixed(6)}`;
    const at = seen.get(key);
    if (at !== undefined) faults.push(`vertices ${at} and ${i} are the same point (${key})`);
    else seen.set(key, i);
  });
  if (triangles.length === 0 || triangles.length % 3 !== 0) faults.push(`${triangles.length} indices is not whole triangles`);
  const edges = new Map<string, number>();
  const signs = new Set<number>();
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    const ids = [triangles[t], triangles[t + 1], triangles[t + 2]];
    for (const id of ids) {
      if (!(id >= 0 && id < points.length)) faults.push(`triangle ${t / 3} indexes vertex ${id} of ${points.length}`);
    }
    const [a, b, c] = ids.map((id) => points[id] ?? [0, 0]);
    const twice = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(twice) < 1e-9) faults.push(`triangle ${t / 3} has no area`);
    else signs.add(Math.sign(twice));
    for (let k = 0; k < 3; k++) {
      const u = ids[k];
      const v = ids[(k + 1) % 3];
      const key = `${Math.min(u, v)}-${Math.max(u, v)}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  if (signs.size > 1) faults.push(`the triangles wind both ways (${[...signs].join(' and ')})`);
  for (const [edge, n] of edges) {
    // 1 = a boundary edge of the mesh, 2 = an interior edge shared by its two
    // triangles. 3 or more is a fold: two triangles claim the same side of one
    // edge, which the rasteriser draws twice and source-over blends twice.
    if (n > 2) faults.push(`edge ${edge} is shared by ${n} triangles`);
  }
  return faults;
}

/** Worst and mean per-channel difference between two plates of the same size. */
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

/** The world box of one slot's posed vertices, at the setup pose. */
function slotWorldBox(posable: Posable, slot: string): { cx: number; cy: number; w: number; h: number } {
  const frame = sampleSetupPose(posable.data)[0];
  const piece = frame.pieces.find((p) => p.slot === slot);
  if (!piece) throw new Error(`the setup pose draws nothing on slot "${slot}"`);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < piece.world.length; i += 2) {
    minX = Math.min(minX, piece.world[i]);
    maxX = Math.max(maxX, piece.world[i]);
    minY = Math.min(minY, piece.world[i + 1]);
    maxY = Math.max(maxY, piece.world[i + 1]);
  }
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w: maxX - minX, h: maxY - minY };
}

function runContourMeshSuite(): number {
  let bad = 0;
  console.log('\n── contour meshes and the rig-spec generator path (self-contained) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const build = buildContourRig(CONTOUR_ATTACHMENT);
  const gate = validate({
    skeletonText: build.result.skeletonText,
    atlasText: build.result.atlasText,
    atlasDir: build.opts.outDir,
    declaredDurations: build.result.declaredDurations,
    modelText: threadedModel(build.result, build.result.atlasText),
    rig: build.result.rig,
    profile: 'rig-play',
  });
  const emitted = build.result.meshes[0];
  say(
    'CT00_CONTROL_A_CONTOUR_MESH_COMPILES_AND_GATES_GREEN',
    gate.failures.length === 0 &&
      gate.passed.includes('A21_MESH_RIM_PINNED') &&
      emitted?.kind === 'contour' &&
      emitted.triangles > 0,
    gate.failures.length === 0
      ? `${gate.passed.length} assertions ran under the renderer profile; slot "${emitted?.slot}" is a ` +
          `${emitted?.kind} of ${emitted?.vertices} vertices / ${emitted?.triangles} triangles, and ` +
          `A21_MESH_RIM_PINNED ${gate.passed.includes('A21_MESH_RIM_PINNED') ? 'ran' : 'did NOT run'}`
      : `[${gate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'the generator used to be a NotImplementedError naming itself; everything below would be vacuous without this',
  );
  if (gate.failures.length > 0 || !emitted) {
    // ⭐ Everything below reads the mesh this build did not produce. Until issue
    // #533 this line was `return bad + 8` — a hand-kept count of the controls it
    // was skipping, standing for the thirty-three case lines that follow it and
    // wrong by twenty-five, in a branch no green run takes and whose figure
    // therefore nothing has ever printed. #529 filed that shape as a
    // hypothetical (*"an `MR04` lands and this is silently wrong"*) and it had
    // already happened here, in the same file, by a factor of four.
    //
    // 🔒 A count is the one thing an early return must not state: it is an
    // assertion about lines the suite did not print, and the run's verdict is
    // built out of it. ⚠️ A roster of names, which is what `runMeshSuite`'s
    // guard carries, is right for three and wrong for thirty-three — nothing
    // would check it, and the next control added here would leave it short in
    // exactly the way the count was short. So this says the one thing it knows
    // and states no number at all.
    console.log(
      '  SKIP  CT_EVERY_CONTROL_BELOW_CT00  (the contour rig did not gate green, so nothing below it had a mesh, ' +
        'a triangulation or an artifact to measure)',
    );
    return bad;
  }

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

  // --- issue #1: the placement convention of the no-manifest path ----------
  // ⭐ Ring and ribbon, not contour. A contour's vertices sit on the SILHOUETTE,
  // so its world box is the art's box and not the window's; the two generators
  // that do span their window are the ones this convention is measurable on, and
  // they are the two the issue names.
  const ringControl = [{ name: 'blob_ctl', parent: 'blob', x: 0, y: 0 }];
  const ring = buildContourRig(RING_ATTACHMENT, { bones: ringControl });
  const ribbon = buildContourRig(
    {
      type: 'mesh',
      image: 'blob.png',
      generator: { kind: 'ribbon', size: [CONTOUR_W, CONTOUR_H], rows: 6, chain: ['trail_a', 'trail_b'] },
    },
    {
      bones: [
        { name: 'trail_a', parent: 'blob', x: 0, y: -20 },
        { name: 'trail_b', parent: 'trail_a', x: 0, y: -20 },
      ],
    },
  );
  // The control: the same rig with its slot bone somewhere else. If the boxes did
  // not move with it, the measurement would be about the world origin instead.
  const moved: [number, number] = [-35, 45];
  const ringMoved = buildContourRig(RING_ATTACHMENT, { bones: ringControl, bone: moved });
  const boxes = [
    ['ring', slotWorldBox(posableFromText(ring.result.skeletonText, ring.result.atlasText, ring.opts.outDir), 'blob')],
    [
      'ribbon',
      slotWorldBox(posableFromText(ribbon.result.skeletonText, ribbon.result.atlasText, ribbon.opts.outDir), 'blob'),
    ],
  ] as const;
  const movedBox = slotWorldBox(
    posableFromText(ringMoved.result.skeletonText, ringMoved.result.atlasText, ringMoved.opts.outDir),
    'blob',
  );
  // A thousandth of a pixel. Not exact equality: the bind coordinates are
  // rounded to six decimals on the way into the file and spine-core walks them
  // back out through a world transform, so "centred" is a statement about
  // pixels and has to be measured in them.
  const near = (got: number, want: number): boolean => Math.abs(got - want) < 1e-3;
  const centred = boxes.every(
    ([, box]) => near(box.cx, CONTOUR_BONE[0]) && near(box.cy, CONTOUR_BONE[1]) && near(box.w, CONTOUR_W) && near(box.h, CONTOUR_H),
  );
  const followed = near(movedBox.cx, moved[0]) && near(movedBox.cy, moved[1]);
  say(
    'CT05_A_GENERATOR_WITH_NO_MANIFEST_CENTRES_THE_PART_WINDOW_ON_ITS_SLOT_BONE',
    centred && followed,
    centred
      ? `${boxes.map(([kind, box]) => `${kind} spans ${box.w.toFixed(3)}x${box.h.toFixed(3)} centred on (${box.cx.toFixed(3)}, ${box.cy.toFixed(3)})`).join(', ')}` +
          `, which is the slot bone at (${CONTOUR_BONE.join(', ')}) and the declared ${CONTOUR_W}x${CONTOUR_H} ` +
          `window — and moving that bone to (${moved.join(', ')}) moves the box with it${followed ? '' : ' — IT DID NOT'}`
      : `${boxes
          .map(([kind, box]) => `${kind} spans ${box.w.toFixed(3)}x${box.h.toFixed(3)} centred on (${box.cx.toFixed(3)}, ${box.cy.toFixed(3)})`)
          .join(', ')}; the slot bone is at (${CONTOUR_BONE.join(', ')}), and the moved ring landed at (${movedBox.cx.toFixed(3)}, ${movedBox.cy.toFixed(3)}) for (${moved.join(', ')})`,
    'the convention was a comment on compile.ts and every ring in this repository reaches the builder through a manifest instead (issue #1)',
  );

  // --- what it refuses, by name -------------------------------------------
  // Each of these is a way to get geometry that loads, validates and draws
  // WRONG art, so each has to be refused where the author can read it rather
  // than measured later by somebody comparing pictures.
  const refusals: Array<[string, string | null, string]> = [
    [
      'no image to trace',
      contourRefusal({ type: 'mesh', generator: { kind: 'contour', tolerance: CONTOUR_TOLERANCE } }),
      'needs an "image"',
    ],
    [
      'art with no transparency at all',
      contourRefusal(
        { type: 'mesh', image: 'blob.png', generator: { kind: 'contour', tolerance: CONTOUR_TOLERANCE } },
        { art: () => true },
      ),
      'silhouette IS the part window',
    ],
    [
      'more vertices than the mesh allows',
      contourRefusal({
        type: 'mesh',
        image: 'blob.png',
        generator: { kind: 'contour', tolerance: CONTOUR_TOLERANCE, maxVertices: 4 },
      }),
      'this mesh allows',
    ],
    [
      'art in two islands',
      contourRefusal(
        { type: 'mesh', image: 'blob.png', generator: { kind: 'contour', tolerance: CONTOUR_TOLERANCE } },
        { art: (x, y) => y > 8 && y < 56 && (x < 30 || x > 66) },
      ),
      'one outline can only enclose the largest',
    ],
    [
      'a silhouette pinched to one corner',
      contourRefusal(
        { type: 'mesh', image: 'blob.png', generator: { kind: 'contour', tolerance: CONTOUR_TOLERANCE } },
        {
          width: 12,
          height: 10,
          art: (x, y) => new Set(['2,2', '3,2', '4,2', '2,3', '4,3', '4,4', '3,4']).has(`${x},${y}`),
        },
      ),
      'pinches to a single point',
    ],
    [
      'a tolerance of zero',
      contourRefusal({ type: 'mesh', image: 'blob.png', generator: { kind: 'contour', tolerance: 0 } }),
      'must be a positive number of pixels',
    ],
  ];
  const missed = refusals.filter(([, got, want]) => got === null || !got.includes(want));
  say(
    'CT06_THE_SIX_WAYS_TO_ASK_FOR_A_MESH_THAT_CANNOT_EXIST_ARE_REFUSED_BY_NAME',
    missed.length === 0,
    missed.length === 0
      ? refusals.map(([label]) => label).join('; ')
      : missed
          .map(([label, got, want]) => `${label}: expected "${want}", got ${got === null ? 'a clean compile' : got}`)
          .join(' | '),
    'the parser drops an attachment it cannot read and says nothing, so a generator that cannot deliver has to say so itself',
  );

  // --- CT14: the pinch scan reads the filled silhouette (issue #1209) ------
  //
  // Three masks at threshold 9, `#` = alpha 255. A is a 4x4 block with (1,1) and
  // (2,2) clear: both are holes, they meet at corner (2,2), and the outer outline
  // never visits that corner — so A traces as the square with 2 hole pixels. B is
  // a 3x3 ring with the centre and (2,2) clear: the centre touches the outside at
  // corner (2,2), so it is not a hole, and the outline would have to pass through
  // that corner twice — refused by name. C is the plain ring, the positive
  // control that did not move. Two plants on a copy of src/mesh.ts, each run in a
  // child: the scan and the walk reading the island before the fill (the code
  // before #1209, which refuses A), and the fill flooding background through
  // edges only (which reads B's centre as a hole, fills the pinch and traces B).
  {
    const masks: Record<'A' | 'B' | 'C', string[]> = {
      A: ['####', '#.##', '##.#', '####'],
      B: ['###', '#.#', '##.'],
      C: ['###', '#.#', '###'],
    };
    const maskOf = (rows: readonly string[]): AlphaMask => {
      const width = rows[0].length;
      const alpha = new Uint8Array(width * rows.length);
      rows.forEach((row, y) => [...row].forEach((c, x) => (alpha[y * width + x] = c === '#' ? 255 : 0)));
      return { width, height: rows.length, alpha };
    };
    /** One mask's reading: traced, with its outline length and holes, or the refusal's text. */
    const reading = (rows: readonly string[]): string => {
      try {
        const t = traceAlphaOutline(maskOf(rows), 9);
        return `traced ${t.outline.length} vertices, ${t.holePixels} hole px`;
      } catch (err) {
        return `refused: ${(err as Error).message}`;
      }
    };
    const want = {
      A: (r: string): boolean => r === 'traced 16 vertices, 2 hole px',
      B: (r: string): boolean => r.startsWith('refused: the alpha silhouette pinches to a single point at pixel corner (2,2),'),
      C: (r: string): boolean => r === 'traced 12 vertices, 1 hole px',
    };
    const probes: string[] = [];
    const live = { A: reading(masks.A), B: reading(masks.B), C: reading(masks.C) };
    for (const k of ['A', 'B', 'C'] as const) if (!want[k](live[k])) probes.push(`mask ${k} read "${live[k]}"`);
    let built = '';
    try {
      const g = buildContourMesh({ mask: maskOf(masks.A), threshold: 9, tolerance: 1, margin: 0, maxVertices: 48 });
      built = `buildContourMesh on A builds ${g.points.length} vertices over ${g.contour?.holePixels} hole px`;
      if (g.contour?.holePixels !== 2) probes.push(`${built}, not 2`);
    } catch (err) {
      probes.push(`buildContourMesh on A refused: ${(err as Error).message}`);
    }
    const work = mkdtempSync(join(harnessTemp(), 'rigc-ct14-'));
    /** The three readings through a copy of src/mesh.ts with `from` replaced by `to`, in a child; a string says why there are none. */
    const planted = (label: string, from: string, to: string): Record<'A' | 'B' | 'C', string> | string => {
      const text = readFileSync(join(ROOT, 'src', 'mesh.ts'), 'utf8');
      if (text.split(from).length !== 2) return `the ${label} plant's text is not in src/mesh.ts exactly once`;
      const dir = join(work, label);
      mkdirSync(join(dir, 'src'), { recursive: true });
      writeFileSync(join(dir, 'src', 'mesh.ts'), text.replace(from, to));
      // src/mesh.ts reaches other modules by value since issue #1224 (it re-exports src/meshquality.ts), so
      // the copy carries them beside it at their own relative paths, or the planted module would not load.
      copyValueImportClosure(ROOT, 'src/mesh.ts', dir);
      const script =
        `const { traceAlphaOutline } = await import(${JSON.stringify(join(dir, 'src', 'mesh.ts'))});` +
        `const masks = ${JSON.stringify(masks)};` +
        'const out = {};' +
        'for (const [k, rows] of Object.entries(masks)) {' +
        '  const w = rows[0].length; const alpha = new Uint8Array(w * rows.length);' +
        "  rows.forEach((row, y) => [...row].forEach((c, x) => (alpha[y * w + x] = c === '#' ? 255 : 0)));" +
        '  try { const t = traceAlphaOutline({ width: w, height: rows.length, alpha }, 9);' +
        '    out[k] = `traced ${t.outline.length} vertices, ${t.holePixels} hole px`; }' +
        '  catch (err) { out[k] = `refused: ${err.message}`; }' +
        '}' +
        'process.stdout.write(JSON.stringify(out));';
      const ran = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8' });
      if (ran.status !== 0) return `the ${label} child exited ${ran.status}: ${ran.stderr.slice(0, 300)}`;
      return JSON.parse(ran.stdout) as Record<'A' | 'B' | 'C', string>;
    };
    const AT_FILLED = 'const at = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? 0 : filled[y * w + x]);';
    const beforeFill = planted('island-scan', AT_FILLED, AT_FILLED.replace('filled[y * w + x]', 'inside[y * w + x]'));
    const edgeFlood = planted('edge-flood', 'fillEnclosed(inside, w, h, 8)', 'fillEnclosed(inside, w, h, 4)');
    rmSync(work, { recursive: true, force: true });
    if (typeof beforeFill === 'string') probes.push(beforeFill);
    else if (want.A(beforeFill.A)) probes.push(`the scan planted back before the fill still traces A: "${beforeFill.A}"`);
    if (typeof edgeFlood === 'string') probes.push(edgeFlood);
    else if (want.B(edgeFlood.B)) probes.push(`the fill planted to flood through edges only still refuses B: "${edgeFlood.B}"`);
    const short = (r: string): string => (r.length > 96 ? `${r.slice(0, 96)}…` : r);
    const held = probes.length === 0;
    say(
      'CT14_A_CORNER_BETWEEN_HOLES_IS_NOT_A_PINCH_AND_A_CORNER_ON_THE_OUTLINE_STILL_IS',
      held,
      probeDetail(
        held,
        probes,
        `A ${live.A}; B ${short(live.B)}; C ${live.C}; ${built}. Planted, the scan reading the island before the fill: A ` +
          `${typeof beforeFill === 'string' ? beforeFill : short(beforeFill.A)}; the fill flooding through edges only: B ` +
          `${typeof edgeFlood === 'string' ? edgeFlood : edgeFlood.B}`,
      ),
      'issue #1209: the scan ran on the island before its holes were filled, so a corner between two holes — inside the ' +
        'silhouette the walk traces, never on its outline — refused the part; and a fill that floods background through ' +
        'edges only reads a pixel that meets the outside at a corner as a hole, which fills a pinch rather than a hole',
    );
  }

  // --- a depth map instead of a cylinder (issue #382) ----------------------
  //
  // `yaw` derives z from one radius. A depth map states it per vertex, and what
  // these cases have to establish is that the stated one is what reached the
  // artifact — so every reading below is RECOVERED FROM THE EMITTED SKELETON by
  // inverting the closed form, never read off the compiler's own report. The
  // sampler is not allowed to be its own witness.
  const depthAttachment = (depth: Record<string, unknown>): Record<string, unknown> => ({
    type: 'mesh',
    image: 'blob.png',
    generator: { kind: 'contour', tolerance: CONTOUR_TOLERANCE, margin: CONTOUR_MARGIN, maxVertices: 48, depth },
  });
  const depthMotion = (degrees: number): Record<string, unknown> => ({
    ...CONTOUR_MOTION,
    animations: {
      turn: {
        duration: 1,
        tracks: [],
        deform: [
          {
            slot: 'blob',
            attachment: 'blob',
            keys: [{ t: 1, transform: { kind: 'yaw', depth: true, degrees } }],
          },
        ],
      },
    },
  });

  /**
   * Every vertex's z, recovered from the emitted deform run.
   *
   * `dx = x·(cos t − 1) − z·sin t` with `about` unstated, so `z` falls out as
   * `(x·(cos t − 1) − dx) / sin t`. Both `x` and `dx` are read out of
   * `skeleton.json` — the weighted vertex run gives the bind-space x, the
   * deform key gives the offset — which is what makes this a measurement of the
   * ARTIFACT rather than a restatement of the report.
   */
  const recoverDepths = (skeletonText: string, degrees: number): number[] => {
    // Typed to exactly the two paths this reads. A cast to `any` here would let
    // a rename anywhere along either path go through as `undefined` and come
    // back as NaN, which is the shape of failure this whole file exists to stop.
    interface EmittedSkeleton {
      skins: Array<{ attachments: { blob: { blob: { vertices: number[] } } } }>;
      animations: {
        turn: { attachments: { default: { blob: { blob: { deform: Array<{ vertices: number[] }> } } } } };
      };
    }
    const skel = JSON.parse(skeletonText) as EmittedSkeleton;
    const run = skel.skins[0].attachments.blob.blob.vertices;
    const xs: number[] = [];
    for (let i = 0; i < run.length; ) {
      const n = run[i++];
      if (n !== 1) throw new Error(`a depth case emitted a vertex with ${n} influences; these are pinned meshes`);
      xs.push(run[i + 1]);
      i += 4;
    }
    const offsets = skel.animations.turn.attachments.default.blob.blob.deform[0].vertices;
    const rad = (degrees * Math.PI) / 180;
    const cosMinus1 = Math.cos(rad) - 1;
    const sin = Math.sin(rad);
    return xs.map((x, v) => (x * cosMinus1 - offsets[2 * v]) / sin);
  };

  const flatBuild = buildContourRig(
    depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE }),
    { depth: { kind: 'flat' }, motion: depthMotion(DEPTH_DEGREES) },
  );
  const flatZ = recoverDepths(flatBuild.result.skeletonText, DEPTH_DEGREES);
  // 51/255 · 50 = 10, exactly, at every vertex — the sheet is one level and
  // bilinear sampling of a constant is that constant wherever it lands.
  const flatWant = (DEPTH_FLAT_LEVEL / 255) * DEPTH_Z_SCALE;
  const flatWorst = flatZ.reduce((m, z) => Math.max(m, Math.abs(z - flatWant)), 0);
  say(
    'DP01_A_FLAT_DEPTH_SHEET_PUTS_ITS_STATED_Z_ON_EVERY_VERTEX',
    flatZ.length > 0 && flatWorst < 1e-4,
    `${flatZ.length} vertices, each recovered from the emitted turn at z=${flatWant} (worst error ${flatWorst.toExponential(2)})`,
    'the whole chain — sheet, near, tone, zScale, the key — collapses to one number on a constant sheet, so a wrong step anywhere in it moves this off 10',
  );

  const rampBuild = buildContourRig(
    depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE }),
    { depth: { kind: 'ramp' }, motion: depthMotion(DEPTH_DEGREES) },
  );
  const rampZ = recoverDepths(rampBuild.result.skeletonText, DEPTH_DEGREES);
  const rampPoints = contourPointsOf(loadedContourMesh(rampBuild).mesh);
  // The sheet rises with x, so the leftmost vertex has to come back nearer the
  // far end and the rightmost nearer the near end. A sampler that ignored the
  // position — or read the map transposed — passes DP01 and fails this.
  let leftV = 0;
  let rightV = 0;
  rampPoints.forEach(([x], v) => {
    if (x < rampPoints[leftV][0]) leftV = v;
    if (x > rampPoints[rightV][0]) rightV = v;
  });
  const rampSpread = Math.max(...rampZ) - Math.min(...rampZ);
  say(
    'DP02_A_RAMPED_SHEET_GIVES_EACH_VERTEX_ITS_OWN_Z_IN_THE_DIRECTION_THE_SHEET_RISES',
    rampZ[leftV] < rampZ[rightV] && rampSpread > DEPTH_Z_SCALE * 0.5,
    `leftmost vertex (x=${rampPoints[leftV][0]}) z=${rampZ[leftV].toFixed(3)} < rightmost (x=${rampPoints[rightV][0]}) ` +
      `z=${rampZ[rightV].toFixed(3)}; spread ${rampSpread.toFixed(3)} over ${rampZ.length} vertices`,
    'per-vertex depth is the entire feature, and a cylinder cannot produce a monotone ramp across a concave outline',
  );

  const blackBuild = buildContourRig(
    depthAttachment({ image: 'blob_depth.png', near: 'black', zScale: DEPTH_Z_SCALE }),
    { depth: { kind: 'ramp' }, motion: depthMotion(DEPTH_DEGREES) },
  );
  const blackZ = recoverDepths(blackBuild.result.skeletonText, DEPTH_DEGREES);
  // near: black is the same sheet read the other way round, so every vertex has
  // to land at zScale − its white reading. Stated as an identity rather than as
  // "the order flips", because the order flipping is also what a sign error does.
  const blackWorst = blackZ.reduce((m, z, v) => Math.max(m, Math.abs(z - (DEPTH_Z_SCALE - rampZ[v]))), 0);
  say(
    'DP03_NEAR_BLACK_READS_THE_SAME_SHEET_AS_ZSCALE_MINUS_THE_WHITE_READING',
    blackWorst < 1e-4,
    `${blackZ.length} vertices, worst departure from zScale − z_white: ${blackWorst.toExponential(2)}`,
    'both conventions are in use and a sheet read with the wrong one turns the part inside out with every gate still green, so the convention has to do exactly this and nothing else',
  );

  const depthRefusals: Array<[string, string | null, string]> = [
    [
      'a sheet cut to the art, which covers none of a contour mesh\'s vertices',
      contourRefusal(depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE }), {
        depth: { kind: 'tight' },
      }),
      'does not cover',
    ],
    [
      'a colour sheet',
      contourRefusal(depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE }), {
        depth: { kind: 'colour' },
      }),
      'is not greyscale',
    ],
    [
      'a sheet that is not the part\'s size',
      contourRefusal(depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE }), {
        depth: { kind: 'flat', width: CONTOUR_W / 2, height: CONTOUR_H / 2 },
      }),
      'the part is',
    ],
    [
      'a zScale of zero',
      contourRefusal(depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: 0 }), { depth: { kind: 'flat' } }),
      'positive number',
    ],
    [
      'a contrast of zero, which describes a flat part',
      contourRefusal(
        depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE, contrast: 0 }),
        { depth: { kind: 'ramp' } },
      ),
      'collapses the range',
    ],
    [
      'a near the sheet does not have a convention for',
      contourRefusal(depthAttachment({ image: 'blob_depth.png', near: 'grey', zScale: DEPTH_Z_SCALE }), {
        depth: { kind: 'flat' },
      }),
      'it is "white" or "black"',
    ],
    [
      'a key that says depth: true beside a radius',
      contourRefusal(depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE }), {
        depth: { kind: 'flat' },
        motion: {
          ...CONTOUR_MOTION,
          animations: {
            turn: {
              duration: 1,
              tracks: [],
              deform: [
                {
                  slot: 'blob',
                  attachment: 'blob',
                  keys: [{ t: 1, transform: { kind: 'yaw', depth: true, radius: 40, degrees: DEPTH_DEGREES } }],
                },
              ],
            },
          },
        },
      }),
      'two answers to how far forward',
    ],
    [
      'a key that says depth: true on an attachment that named no sheet',
      contourRefusal(CONTOUR_ATTACHMENT, { motion: depthMotion(DEPTH_DEGREES) }),
      'this attachment has no depth map',
    ],
  ];
  const depthMissed = depthRefusals.filter(([, got, want]) => got === null || !got.includes(want));
  say(
    'DP04_THE_EIGHT_WAYS_A_DEPTH_MAP_CAN_BE_SILENTLY_WRONG_ARE_REFUSED_BY_NAME',
    depthMissed.length === 0,
    depthMissed.length === 0
      ? depthRefusals.map(([label]) => label).join('; ')
      : depthMissed
          .map(([label, got, want]) => `${label}: expected "${want}", got ${got === null ? 'a clean compile' : got}`)
          .join(' | '),
    'every one of these compiles to a plausible number with correct arithmetic behind it — the coverage case is the loudest, since a sheet cut to the art gives the whole rim the background depth and folds the silhouette away from the turn',
  );

  // --- a sheet that is opaque everywhere, and the count that replaced the
  //     silence (issue #449) ---------------------------------------------
  //
  // 🚨 The hole these two cases close. The coverage refusal above is gated on
  // the sheet having a transparent texel somewhere, so a sheet that is opaque
  // EVERYWHERE — which is what monocular depth estimation produces, a
  // full-frame render with the background in it — skipped it entirely. One
  // depth field stored two ways was a named refusal in one and a green build
  // in the other, and `range` did not show it: a map that is half background
  // has exactly as full a range as one that is all subject.
  //
  // The fixture is chosen so that neither the answer nor the oracle is a
  // measured number:
  //
  //   - the art is a stated RECTANGLE rather than the blob, so "does the part
  //     draw here" is a predicate this file can evaluate itself;
  //   - every lattice vertex sits on a texel centre whose whole 2x2 bilinear
  //     footprint is on one side of that rectangle, so the footprint the
  //     compiler walks and the predicate at the vertex cannot disagree —
  //     which is what makes the count checkable at all;
  //   - the two lattices are the whole window and the interior, so the "some
  //     outside" and "none outside" answers are 56 and 0 and can never print
  //     the same figure.
  {
    /** The art: a rectangle whose edges avoid every lattice vertex's footprint. */
    const RECT = { x0: 20, x1: 78, y0: 12, y1: 54 };
    const rectArt = (x: number, y: number): boolean => x >= RECT.x0 && x < RECT.x1 && y >= RECT.y0 && y < RECT.y1;
    // One texel wider and taller than the blob's window, so both lattices below
    // divide the span evenly and land on texel centres: 96 = 8·12 and 64 = 8·8.
    const UNDRAWN_W = 97;
    const UNDRAWN_H = 65;
    /**
     * `writeDepthSheet`'s own `ramp`, written out here so the OPAQUE sheet and
     * the `tight` one carry byte-identical levels and differ only in alpha.
     * That the two really are one depth field is asserted below by digest, not
     * assumed from this line: `depthDigest` is taken over the levels alone.
     */
    const ramp = (x: number): number => Math.round((x / (UNDRAWN_W - 1)) * 255);
    const centresOn = (n: number, first: number, step: number, span: number): number[] =>
      Array.from({ length: n }, (_, i) => (first + step * i) / span);
    // Texel columns 0, 12 … 96 and rows 0, 8 … 64. Inside the rectangle: the
    // five columns 24 … 72 and the five rows 16 … 48.
    const wholeUs = centresOn(9, 0.5, 12, UNDRAWN_W);
    const wholeVs = centresOn(9, 0.5, 8, UNDRAWN_H);
    const innerUs = wholeUs.slice(2, 7);
    const innerVs = wholeVs.slice(2, 7);
    const undrawnRig = (us: number[], vs: number[], sheet: 'opaque' | 'tight') =>
      buildContourRig(
        {
          type: 'mesh',
          image: 'blob.png',
          generator: { kind: 'grid', us, vs, depth: { image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE } },
        },
        {
          art: rectArt,
          width: UNDRAWN_W,
          height: UNDRAWN_H,
          invariants: { meshSlots: 1, meshTriangles: 200 },
          ...(sheet === 'opaque' ? { depthLevels: (x: number) => ramp(x) } : { depth: { kind: 'tight' as const } }),
        },
      );
    /** How many of a build's OWN emitted vertices sit on a texel the rectangle does not draw. */
    const offArt = (build: ContourBuild): number =>
      contourPointsOf(loadedContourMesh(build).mesh).filter(([x, y]) => !rectArt(Math.floor(x), Math.floor(y))).length;

    const whole = undrawnRig(wholeUs, wholeVs, 'opaque');
    const inner = undrawnRig(innerUs, innerVs, 'opaque');
    const innerTight = undrawnRig(innerUs, innerVs, 'tight');
    let cutRefusal: string | null = null;
    try {
      undrawnRig(wholeUs, wholeVs, 'tight');
    } catch (err) {
      cutRefusal = err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }

    {
      const wholeDepth = whole.result.meshes[0].depth;
      const vertices = whole.result.meshes[0].vertices;
      // The two independent readings of the same fact, neither of them a
      // literal: the lattice's own arithmetic, and the predicate applied to the
      // vertices the ARTIFACT carries.
      const byLattice = wholeUs.length * wholeVs.length - innerUs.length * innerVs.length;
      const byArtifact = offArt(whole);
      // ⭐ The refusal counts the same vertices from the other input, so the
      // number it names has to be the number the report now prints. That is the
      // whole of #449 in one comparison: one defect, two encodings, and until
      // this case the second one printed nothing at all.
      const named = cutRefusal === null ? null : /does not cover (\d+) of the mesh's (\d+)/.exec(cutRefusal);
      const agreed =
        wholeDepth !== undefined &&
        wholeDepth.undrawn === byLattice &&
        wholeDepth.undrawn === byArtifact &&
        named !== null &&
        Number(named[1]) === wholeDepth.undrawn &&
        Number(named[2]) === vertices &&
        wholeDepth.undrawn > 0 &&
        // Not vacuous: the sheet is a real one that reports a real ceiling.
        wholeDepth.ceiling.yaw.positive !== null &&
        // And `range` is exactly as full as it would be on a mesh entirely on
        // the art, which is the claim the module header used to make backwards.
        wholeDepth.range[1] - wholeDepth.range[0] > 0;
      say(
        'DP05_A_SHEET_OPAQUE_EVERYWHERE_COUNTS_THE_VERTICES_THAT_SAMPLE_UNDRAWN_ART',
        agreed,
        `a ${wholeUs.length}x${wholeVs.length} lattice over a ${UNDRAWN_W}x${UNDRAWN_H} window whose art is the ` +
          `rectangle [${RECT.x0}, ${RECT.x1}) x [${RECT.y0}, ${RECT.y1}): the report says ` +
          `${wholeDepth?.undrawn} of ${vertices} vertices sample a texel the part does not draw, the lattice's own ` +
          `arithmetic says ${byLattice}, and the predicate over the ${vertices} vertices read back through ` +
          `spine-core says ${byArtifact}. The same field with its alpha cut to the same rectangle is REFUSED at ` +
          `${named === null ? 'NO COUNT — the coverage refusal did not fire' : `${named[1]} of ${named[2]}`}, and ` +
          `the sheet reports range [${wholeDepth?.range[0]}, ${wholeDepth?.range[1]}] with a ` +
          `${wholeDepth?.ceiling.yaw.positive?.degrees.toFixed(2)}° yaw ceiling — a full range and a plausible angle, ` +
          'which is what a build in this shape printed and all it printed',
        'a depth sheet produced by estimation is opaque everywhere, so the coverage refusal has nothing to hold it ' +
          'to and skips — and the defect it exists to catch is still there. `range` was claimed to be where that ' +
          'shows up and it is not: a background level is a legitimate depth, so half a mesh reading background ' +
          'reports exactly as healthy a range as none of it does',
      );
    }

    {
      // 🔒 The negative control, and it is the load-bearing half. A count that
      // fired on every rig would separate nothing, and this one is easy to get
      // wrong in the generous direction — the bilinear footprint reaches a
      // texel past the vertex, so a lattice on the rectangle's own edge would
      // report its whole border.
      const innerDepth = inner.result.meshes[0].depth;
      const explained = runCli([
        'explain',
        '--rig',
        inner.opts.rigPath,
        '--motion',
        inner.opts.motionPath,
        '--out',
        inner.opts.outDir,
        '--images',
        inner.dir,
      ]);
      const wholeExplained = runCli([
        'explain',
        '--rig',
        whole.opts.rigPath,
        '--motion',
        whole.opts.motionPath,
        '--out',
        whole.opts.outDir,
        '--images',
        whole.dir,
      ]);
      const LINE = 'sample a texel the part image does not draw';
      const quiet = explained.status === 0 && !explained.stdout.includes(LINE);
      const loud = wholeExplained.status === 0 && wholeExplained.stdout.includes(LINE);
      const sameField = innerDepth?.digest === whole.result.meshes[0].depth?.digest;
      const sameFieldCut = innerTight.result.meshes[0].depth?.digest === innerDepth?.digest;
      const ok =
        innerDepth !== undefined &&
        innerDepth.undrawn === 0 &&
        offArt(inner) === 0 &&
        // Not vacuous: this mesh sampled a real slope and reports a real ceiling.
        innerDepth.ceiling.yaw.positive !== null &&
        innerDepth.range[1] > innerDepth.range[0] &&
        quiet &&
        loud &&
        sameField &&
        sameFieldCut &&
        // The interior lattice is inside the ART, so the alpha-cut encoding of
        // the same field covers it and is NOT refused — the refusal is about
        // coverage and the count is about the drawing, and this is where the
        // two part company.
        innerTight.result.meshes[0].depth?.undrawn === 0;
      say(
        'DP06_A_MESH_ENTIRELY_ON_THE_ART_REPORTS_ZERO_AND_GAINS_NO_LINE',
        ok,
        `the interior ${innerUs.length}x${innerVs.length} lattice of the same window: ${innerDepth?.undrawn} ` +
          `undrawn by the report and ${offArt(inner)} by the predicate over the emitted vertices, on a mesh that ` +
          `still measures a ${innerDepth?.ceiling.yaw.positive?.degrees.toFixed(2)}° ceiling over range ` +
          `[${innerDepth?.range[0]}, ${innerDepth?.range[1]}]; \`explain\` prints no such line for it ` +
          `${quiet ? '' : '— IT DID '}and prints one for the whole-window lattice ${loud ? '' : '— IT DID NOT '}` +
          `beside it. The three sheets are one depth field, by digest: ${innerDepth?.digest} opaque, ` +
          `${innerTight.result.meshes[0].depth?.digest} cut to the art ` +
          `${sameFieldCut ? '(identical, so only the alpha differs)' : '(DIFFERENT — these are two fields)'}, and ` +
          `the cut encoding of THIS lattice is not refused at all, because the art covers it`,
        'a count that fires on every rig is not a count, and this one has two easy ways to fire on everything: the ' +
          'footprint reaches one texel past the vertex, and a `contour` mesh is pushed outside the silhouette by ' +
          'design. Zero has to be reachable and it has to be silent, or the line stops meaning anything the first ' +
          'time an author sees it on a rig that is correct',
      );
    }

    {
      // 🔸 The count on a `contour`, and the clause that stops it reading as a
      // fault. Its outline is pushed `margin` pixels OUTSIDE the silhouette, so
      // every vertex of one takes its depth from where the part draws nothing —
      // the count is the whole mesh on a correctly authored rig, whatever the
      // sheet's alpha is, and a diagnostic that says "15 of 15" on every
      // contour rig is one authors learn to ignore.
      //
      // ⭐ The line says WHY instead, and rigc is entitled to: it built that
      // outline. `buildContourMesh` returns `hullVertices: points.length` over
      // `offsetPolygon(simplified, margin)`, so "every vertex is traced
      // outline" is what the generator returns rather than something read back
      // off the geometry. This case holds it to the ARTIFACT anyway — the
      // emitted `hull` against the emitted vertex count — because a claim the
      // report makes about the mesh's shape has to be true of the mesh.
      //
      // ⛔ What this is NOT is a margin discount. Subtracting the margin would
      // mean borrowing a number authored for the TRACE to mean "close enough"
      // for the SHEET, which is the guess this compiler refuses to make: on a
      // dilated sheet the rim's depth is the art's and the count is noise, on a
      // full-frame estimate the rim's depth is the background and the count is
      // the failure, and nothing in the part's alpha tells those apart.
      const tracedBuild = buildContourRig(
        depthAttachment({ image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE }),
        { depth: { kind: 'ramp' } },
      );
      const traced = tracedBuild.result.meshes[0];
      interface HulledSkin {
        skins: Array<{ attachments: { blob: { blob: { uvs: number[]; hull: number } } } }>;
      }
      const emittedMesh = (JSON.parse(tracedBuild.result.skeletonText) as HulledSkin).skins[0].attachments.blob.blob;
      const emittedVertices = emittedMesh.uvs.length / 2;
      const tracedLine = runCli([
        'explain',
        '--rig',
        tracedBuild.opts.rigPath,
        '--motion',
        tracedBuild.opts.motionPath,
        '--out',
        tracedBuild.opts.outDir,
        '--images',
        tracedBuild.dir,
      ]);
      const gridLine = runCli([
        'explain',
        '--rig',
        whole.opts.rigPath,
        '--motion',
        whole.opts.motionPath,
        '--out',
        whole.opts.outDir,
        '--images',
        whole.dir,
      ]);
      const TOPOLOGY = 'a contour\'s vertices are all traced outline, pushed out by the margin';
      const SHEET = 'their z is the sheet\'s reading of somewhere the part is not';
      // Two-sided on both halves: each kind has to carry its own clause AND not
      // carry the other's. A report that appended both would satisfy either
      // half alone and attribute a grid's lattice border to a margin it has not
      // got.
      const contourSays = tracedLine.status === 0 && tracedLine.stdout.includes(TOPOLOGY) && !tracedLine.stdout.includes(SHEET);
      const gridSays = gridLine.status === 0 && gridLine.stdout.includes(SHEET) && !gridLine.stdout.includes(TOPOLOGY);
      say(
        'DP07_A_CONTOUR_ATTRIBUTES_ITS_COUNT_TO_THE_OUTLINE_IT_TRACED_AND_A_GRID_DOES_NOT',
        traced.vertices > 0 &&
          traced.depth?.undrawn === traced.vertices &&
          emittedVertices === traced.vertices &&
          emittedMesh.hull === emittedVertices &&
          contourSays &&
          gridSays,
        `a contour at margin ${CONTOUR_MARGIN} over an opaque sheet: ${traced.depth?.undrawn} of ` +
          `${traced.vertices} vertices sample a texel the part does not draw, and the emitted mesh declares hull ` +
          // ⚠️ The clause reads its own term (issue #638). "every one of them
          // outline" IS `emittedMesh.hull === emittedVertices`, and stating it
          // flat printed it over `hull 14 of 15 vertices` on the run where the
          // term fell — both operands on the line, four words away.
          `${emittedMesh.hull} of ${emittedVertices} vertices — ${
            emittedMesh.hull === emittedVertices
              ? 'every one of them outline'
              : `NOT every one of them outline — ${emittedVertices - emittedMesh.hull} short`
          }, which is what the ` +
          `report attributes the count to${contourSays ? '' : ' — BUT IT DOES NOT SAY SO'}. The whole-window grid ` +
          `beside it says the sheet clause and not the topology one${gridSays ? '' : ' — IT DOES NOT'}, and the ` +
          'interior lattice says neither, because it has nothing to report',
        'a line that reads "15 of 15" on every correct contour rig is one an author stops reading, and the fix is ' +
          'not to subtract the margin — it is that rigc BUILT that outline and can say so. On a grid the same ' +
          'sentence would be a lie: a lattice border is where the author\'s `us`/`vs` put it, not where a margin ' +
          'did, so the attribution is absent there and the count stands alone',
      );
    }
  }

  // --- the soft region, and why it is painted (issue #382) -----------------
  //
  // A physics constraint answers an impact over exactly the vertices a mask
  // says are soft.
  //
  // 🚨 This was a DEPTH THRESHOLD for one day. It is not, and the reason is the
  // whole point of these cases: softness and prominence are different
  // properties of a drawing. The most prominent thing on a face is the nose,
  // and a nose does not wobble. A threshold produced a plausible region that
  // gated green and carried the wrong pixels, which is exactly the silence this
  // compiler exists to convert into a refusal — arrived at by reaching for a
  // number that happened to already be in the manifest.
  const softRig = (soft: Record<string, unknown> | undefined) => ({
    type: 'mesh',
    image: 'blob.png',
    generator: { kind: 'grid', cols: 7, rows: 7, ...(soft ? { soft } : {}) },
  });
  const SOFT_BONES = [{ name: 'wobble', parent: 'blob', x: 0, y: 0 }];
  const SOFT_ART = { softmask: { kind: 'softmask' as const }, bones: SOFT_BONES };
  {
    const build = buildContourRig(softRig({ bone: 'wobble', mask: 'blob_soft.png' }), SOFT_ART);
    const report = build.result.meshes[0].soft;
    // Read the weights off the ARTIFACT: every vertex closes at 1 across at
    // most the two declared bones, some vertex fully carried, some untouched —
    // a mask that carried everything, or nothing, would still load and gate.
    interface EmittedRig {
      bones: Array<{ name: string }>;
      skins: Array<{ attachments: { blob: { blob: { vertices: number[] } } } }>;
    }
    const emitted = JSON.parse(build.result.skeletonText) as EmittedRig;
    const run = emitted.skins[0].attachments.blob.blob.vertices;
    const perVertex: Array<Array<{ bone: number; weight: number }>> = [];
    for (let i = 0; i < run.length; ) {
      const n = run[i++];
      const influences: Array<{ bone: number; weight: number }> = [];
      for (let k = 0; k < n; k++) {
        influences.push({ bone: run[i], weight: run[i + 3] });
        i += 4;
      }
      perVertex.push(influences);
    }
    let closed = 0;
    let carried = 0;
    let still = 0;
    let stranger = 0;
    for (const vertex of perVertex) {
      let sum = 0;
      let onWobble = 0;
      for (const { bone, weight } of vertex) {
        const name = emitted.bones[bone].name;
        if (name !== 'blob' && name !== 'wobble') stranger++;
        if (name === 'wobble') onWobble += weight;
        sum += weight;
      }
      if (Math.abs(sum - 1) < 1e-4) closed++;
      if (onWobble >= 1 - 1e-6) carried++;
      else if (onWobble <= 1e-6) still++;
    }
    say(
      'SF01_A_PAINTED_MASK_CARRIES_ITS_REGION_AND_LEAVES_THE_REST_PINNED',
      closed === perVertex.length && stranger === 0 && carried > 0 && still > 0 && report?.bone === 'wobble',
      `${perVertex.length} vertices: ${carried} carried by "wobble", ${still} still on the slot bone, ` +
        `${perVertex.length - carried - still} in the painted falloff; ` +
        // ⚠️ `all ${closed}` was printed whatever `closed` was (issue #638), so a
        // run where some vertex did not close at 1 said `all` over the count that
        // refuted it — with the total four words earlier on the same line.
        `${closed === perVertex.length ? `all ${closed}` : `only ${closed} of ${perVertex.length}`} close at 1, ` +
        `${stranger} stranger bones; the report says bone=${report?.bone} carried=${report?.carried} ` +
        `ramped=${report?.ramped} mask=${report?.mask}`,
      'both ends have to be measured, not the total: a mask that carried every vertex, or none, still produces a mesh that loads and gates',
    );
  }
  {
    const softRefusals: Array<[string, string | null, string]> = [
      [
        'a bone the rig does not declare',
        contourRefusal(softRig({ bone: 'nowhere', mask: 'blob_soft.png' }), SOFT_ART),
        'which this rig does not declare',
      ],
      [
        "the slot's own bone, which moves nothing",
        contourRefusal(softRig({ bone: 'blob', mask: 'blob_soft.png' }), SOFT_ART),
        'moves nothing',
      ],
      [
        'a mask that is black everywhere',
        contourRefusal(softRig({ bone: 'wobble', mask: 'blob_soft.png' }), {
          softmask: { kind: 'flat', level: 0 },
          bones: SOFT_BONES,
        }),
        'carries no vertex',
      ],
      [
        'a colour mask',
        contourRefusal(softRig({ bone: 'wobble', mask: 'blob_soft.png' }), {
          softmask: { kind: 'colour' },
          bones: SOFT_BONES,
        }),
        'is not greyscale',
      ],
      [
        "a mask that is not the part's size",
        contourRefusal(softRig({ bone: 'wobble', mask: 'blob_soft.png' }), {
          softmask: { kind: 'softmask', width: CONTOUR_W / 2, height: CONTOUR_H / 2 },
          bones: SOFT_BONES,
        }),
        'and the part is',
      ],
      [
        'a mask that is not on disk',
        contourRefusal(softRig({ bone: 'wobble', mask: 'no_such_mask.png' }), SOFT_ART),
        'is not at',
      ],
    ];
    const missed = softRefusals.filter(([, got, want]) => got === null || !got.includes(want));
    say(
      'SF02_THE_SIX_WAYS_A_SOFT_REGION_CAN_MOVE_NOTHING_ARE_REFUSED_BY_NAME',
      missed.length === 0,
      missed.length === 0
        ? softRefusals.map(([label]) => label).join('; ')
        : missed.map(([label, got, want]) => `${label}: expected "${want}", got ${got === null ? 'a clean compile' : got}`).join(' | '),
      'each of these compiles to a mesh that loads, draws and gates — and wobbles nothing, which is the silence a physics constraint is least likely to be checked for',
    );
  }
  {
    // ⭐ #382's "two thirds of one", made whole (issue #389). ONE attachment
    // carrying both of the things rigc states about a depth pass: the ANGLE the
    // raised surface turns through, as a depth-driven `yaw`, and the IMPACT the
    // soft part answers, as a painted mask handing its region to a bone a
    // physics constraint wobbles. Until #389 those could not ride one attachment
    // — the mask puts two bones on the vertices in its falloff, and a
    // `transform` key was refused on any attachment that had one — and this case
    // asserted the refusal.
    //
    // What it has to demonstrate is the COMBINATION rather than the absence of a
    // refusal, so all four halves are read off the artifact: the mask really did
    // blend two bones, the turn key really is measured in influences rather than
    // in vertices, the physics constraint really is on the carrying bone, and
    // the whole thing gates green.
    const both = buildContourRig(
      {
        type: 'mesh',
        image: 'blob.png',
        generator: {
          kind: 'grid',
          cols: 7,
          rows: 7,
          depth: { image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE },
          soft: { bone: 'wobble', mask: 'blob_soft.png' },
        },
      },
      {
        depth: { kind: 'ramp' },
        softmask: { kind: 'softmask' },
        bones: SOFT_BONES,
        // The physics table lives in the MOTION spec, which is where
        // `result.physics` — and therefore `drivesMesh` — comes from.
        motion: {
          ...depthMotion(DEPTH_DEGREES),
          physics: { wobble_settle: { bone: 'wobble', x: 0.5, y: 0.5, inertia: 0.55, strength: 90, damping: 0.8, mass: 1, mix: 1 } },
        },
      },
    );
    interface CarriedRig {
      skins: Array<{ attachments: { blob: { blob: { vertices: number[]; uvs: number[] } } } }>;
      animations: { turn: { attachments: { default: { blob: { blob: { deform: Array<{ vertices?: number[] }> } } } } } };
    }
    const emitted = JSON.parse(both.result.skeletonText) as CarriedRig;
    const attachment = emitted.skins[0].attachments.blob.blob;
    const counts: number[] = [];
    for (let i = 0; i < attachment.vertices.length; ) {
      const n = attachment.vertices[i++];
      counts.push(n);
      i += n * 4;
    }
    const influences = counts.reduce((a, b) => a + b, 0);
    const blended = counts.filter((n) => n > 1).length;
    const run = emitted.animations.turn.attachments.default.blob.blob.deform[0].vertices ?? [];
    const gated = validate({
      skeletonText: both.result.skeletonText,
      atlasText: both.result.atlasText,
      atlasDir: both.opts.outDir,
      declaredDurations: both.result.declaredDurations,
      modelText: threadedModel(both.result, both.result.atlasText),
      rig: both.result.rig,
      profile: 'spine',
    });
    const wobbled = both.result.physics.filter((p) => p.bone === 'wobble' && p.drivesMesh);
    say(
      'SF03_A_CARRIED_MESH_TAKES_A_TURN_KEY_TOO',
      blended > 0 &&
        influences > counts.length &&
        run.length === influences * 2 &&
        wobbled.length === 1 &&
        gated.failures.length === 0,
      `${counts.length} vertices carrying ${influences} influences, ${blended} of them blended across two bones; the ` +
        `turn key's run is ${run.length} numbers, which is ${influences} pairs and not ${counts.length}; physics ` +
        `"${wobbled[0]?.name ?? '(none)'}" drives bone "${wobbled[0]?.bone ?? '(none)'}"; the gate reports ` +
        `${gated.failures.length} failure(s)`,
      'the angle a raised surface turns through and the impact a soft one answers are the two things rigc states ' +
        'about a depth pass, and one depth pass now buys both on one part; the run being measured in INFLUENCES is ' +
        'what says the model was pushed through each bone rather than written once per vertex',
    );
  }

  // --- the turn ceiling: the angle the sheet supports, said BEFORE a key ----
  //
  // A `yaw` moves each vertex to `x' = u·cos t − z·sin t`, so a triangle's
  // doubled signed area is linear in the two trig terms — `2A₀·cos t −
  // 2A_yaw·sin t`, where `A_yaw` is the setup area with z substituted for u —
  // and it crosses zero at `tan t = A₀/A_yaw`, exactly. The compiler now
  // reports the smallest such angle over the mesh, per axis and per direction.
  //
  // 🚨 The number is worth nothing unless it is the angle `A39` actually fires
  // at. Two derivations of one wall drift, and the compiler's runs on part
  // geometry while the gate's runs on the posed artifact through spine-core.
  // TC01 is what holds them together, and it is deliberately two-sided on all
  // FOUR ceilings, each of which lands on a DIFFERENT triangle (32, 46, 117, 9
  // on this fixture) — four independent readings, not one printed four times.
  //
  // Run red first, three ways:
  //   - y flipped in the bind mapping: 2/4. The yaw pair is unmoved and the
  //     pitch pair swaps, which is the whole reason this is not a yaw-only
  //     suite. ⚠️ Both ANGLES stayed identical on a symmetric dome, so the half
  //     that caught it is the triangle the report names, not the number.
  //   - the mapping dropped entirely: also 2/4, and only through the same
  //     channel — this fixture's part is at its native size, so the scale
  //     factor is 1 and dropping it is nothing but that y flip.
  //   - positions scaled by 3 with the y direction kept: 0/4, all four wrong
  //     and three of the four naming the wrong triangle too. This is the one
  //     that proves the unit relationship is guarded, and it had to be written
  //     specially, because the first two hid behind one channel.
  //
  // A fourth control comparing the ceiling at two `zScale`s against
  // `atan(tan t / 2)` was written and REMOVED: it is a self-comparison against
  // the same closed form the code runs, it passed the third mutant, and TC01
  // already pins the same quantity to 0.01° against an independent
  // implementation. Folding it in would have grown the pass count and checked
  // nothing new.
  {
    const say = (name: string, ok: boolean, detail: string, why: string): void => {
      bad += reportCase(name, ok, detail, why);
    };
    const ceilingRig = (
      sheetKind: 'dome' | 'ramp' | 'flat',
      depth: Record<string, unknown>,
      motion?: Record<string, unknown>,
    ) =>
      buildContourRig(
        { type: 'mesh', image: 'blob.png', generator: { kind: 'grid', cols: 9, rows: 9, depth } },
        { depth: { kind: sheetKind }, invariants: { meshSlots: 1, meshTriangles: 200 }, motion },
      );
    const sheet = { image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE };
    const turnMotion = (kind: 'yaw' | 'pitch', degrees: number): Record<string, unknown> => ({
      ...CONTOUR_MOTION,
      animations: {
        turn: {
          duration: 1,
          tracks: [],
          deform: [{ slot: 'blob', attachment: 'blob', keys: [{ t: 1, transform: { kind, depth: true, degrees } }] }],
        },
      },
    });
    const gateAt = (kind: 'yaw' | 'pitch', degrees: number) => {
      const build = ceilingRig('dome', sheet, turnMotion(kind, degrees));
      return validate({
        skeletonText: build.result.skeletonText,
        atlasText: build.result.atlasText,
        atlasDir: build.opts.outDir,
        declaredDurations: build.result.declaredDurations,
        modelText: threadedModel(build.result, build.result.atlasText),
        rig: build.result.rig,
        profile: 'rig-play',
      });
    };

    const reported = ceilingRig('dome', sheet).result.meshes[0].depth?.ceiling;
    type Axis = ['yaw' | 'pitch', '+' | '-', FoldLimit | null];
    const axes: Axis[] = reported
      ? [
          ['yaw', '+', reported.yaw.positive],
          ['yaw', '-', reported.yaw.negative],
          ['pitch', '+', reported.pitch.positive],
          ['pitch', '-', reported.pitch.negative],
        ]
      : [];
    // A margin, not an epsilon: the two sides evaluate in different arithmetic
    // (part geometry here, a posed spine-core skeleton there) and the claim is
    // that the wall is in the same place, not that two floats agree.
    //
    // ⭐ 0.01° is chosen rather than picked: swept down, this suite still holds
    // at **0.001°** and separates at 0.0001°, so the margin is ten times the
    // measured disagreement between the two implementations. Tightening it
    // further would be testing float noise, and loosening it costs
    // discrimination — a systematic error smaller than the margin passes.
    const NUDGE = 0.01;
    const verdicts: string[] = [];
    let held = 0;
    for (const [kind, sign, limit] of axes) {
      if (limit === null) continue;
      const dir = sign === '+' ? 1 : -1;
      const under = gateAt(kind, dir * (limit.degrees - NUDGE));
      const over = gateAt(kind, dir * (limit.degrees + NUDGE));
      const overHit = over.failures.find((f) => f.assertion === A39);
      // The triangle the report NAMED has to be among the ones the gate names,
      // which is the half that a coincidentally-similar angle cannot satisfy.
      const named = overHit ? new RegExp(`triangle ${limit.triangle} \\[${limit.ids.join(',')}\\]`).test(overHit.detail) : false;
      const ok = !under.failures.some((f) => f.assertion === A39) && overHit !== undefined && named;
      if (ok) held++;
      verdicts.push(
        `${kind}${sign}${limit.degrees.toFixed(3)}° -> ` +
          `${under.failures.some((f) => f.assertion === A39) ? 'FOLDS under (wrong)' : 'green under'}, ` +
          `${overHit === undefined ? 'green over (wrong)' : named ? `refused over on triangle ${limit.triangle}` : 'refused over on ANOTHER triangle'}`,
      );
    }
    say(
      'TC01_THE_REPORTED_CEILING_IS_THE_ANGLE_A39_FIRES_AT_ON_THE_TRIANGLE_IT_NAMES',
      axes.length === 4 && held === axes.filter(([, , l]) => l !== null).length && held > 0,
      `${held}/${axes.filter(([, , l]) => l !== null).length} ceiling(s) held at ±${NUDGE}°: ${verdicts.join('; ')}`,
      'the compiler measures this wall from part geometry and A39 measures it from a posed artifact through spine-core; ' +
        'two derivations of one number drift, and a ceiling that is not the angle the gate refuses at is worse than none',
    );

    // A flat sheet has no gradient anywhere, so `A₀·cos t` is the whole area
    // and nothing folds short of a right angle. `none` is a different claim
    // from a large number and has to be reachable, or every "no ceiling" the
    // report ever prints is really an unmeasured one.
    const flat = ceilingRig('dome', sheet).result.meshes[0].depth?.ceiling;
    const flatCeiling = ceilingRig('flat', sheet).result.meshes[0].depth?.ceiling;
    // ⚠️ The clause said `all four ceilings` and alternated on ONE of them
    // (issue #638) — `CF17`'s shape: a branch the term selects, over a sentence
    // a different term decides. Planted with the flat sheet given a gradient in
    // y alone, the pitch ceilings appeared, `yaw.positive` stayed null, and the
    // line printed `all four ceilings null` on the run where two were not.
    const CEILING_SIDES = [
      ['yaw', 'positive'],
      ['yaw', 'negative'],
      ['pitch', 'positive'],
      ['pitch', 'negative'],
    ] as const;
    const flatFolded =
      flatCeiling === undefined ? [] : CEILING_SIDES.filter(([axis, side]) => flatCeiling[axis][side] !== null);
    say(
      'TC02_A_SHEET_WITH_NO_GRADIENT_REPORTS_NO_CEILING_RATHER_THAN_A_LARGE_ONE',
      flatCeiling !== undefined &&
        flatCeiling.yaw.positive === null &&
        flatCeiling.yaw.negative === null &&
        flatCeiling.pitch.positive === null &&
        flatCeiling.pitch.negative === null &&
        flatCeiling.measured > 0 &&
        flat?.yaw.positive != null,
      `a flat sheet: ${flatCeiling?.measured} triangle(s) measured, ` +
        `${flatFolded.length === 0 ? 'all four ceilings null' : `${4 - flatFolded.length} of four ceilings null — ${flatFolded.map(([axis, side]) => `${axis}.${side}`).join(', ')} folded`}` +
        `; the dome beside it reports ` +
        `yaw +${flat?.yaw.positive?.degrees.toFixed(2)}°, so the null is the sheet and not the reader`,
      'an assertion with nothing to measure reports SKIP and never a pass — the same rule for a figure: a sheet that ' +
        'cannot fold anything must say so, and printing 90° would be quoting a limit nothing measured',
    );

    // ⭐ Rewritten by its own red run, which is why it is the sharper claim.
    // It first asserted only that the two axes "differ" on a sheet rising in x,
    // and the pitch ceiling came back NULL — not different, absent. That is
    // arithmetic, not an accident: a `pitch` substitutes z into the y slot, so
    // `A_pitch = Δx_b·Δz_c − Δx_c·Δz_b`, and on a sheet where `z = kx` every
    // `Δz` is `kΔx`, which makes that expression identically ZERO. **A depth
    // that varies linearly along one axis cannot fold the other, at any angle.**
    //
    // So the control states the exact zero and puts the dome beside it as the
    // positive control: a reader that always returned null for a pitch would
    // satisfy the first half and fail the second.
    const ramp = ceilingRig('ramp', sheet).result.meshes[0].depth?.ceiling;
    const dome = ceilingRig('dome', sheet).result.meshes[0].depth?.ceiling;
    say(
      'TC03_A_DEPTH_LINEAR_ALONG_ONE_AXIS_CANNOT_FOLD_THE_OTHER_AT_ANY_ANGLE',
      ramp !== undefined &&
        ramp.yaw.positive !== null &&
        ramp.pitch.positive === null &&
        ramp.pitch.negative === null &&
        dome?.pitch.positive != null,
      `a sheet rising linearly in x: yaw +${ramp?.yaw.positive?.degrees.toFixed(3)}° and pitch ` +
        `${ramp?.pitch.positive === null && ramp.pitch.negative === null ? 'unfoldable on both sides, as A_pitch is identically zero' : 'FOLDABLE, which the arithmetic forbids'}; ` +
        `the dome beside it folds a pitch at +${dome?.pitch.positive?.degrees.toFixed(3)}°, so the null is the sheet`,
      'the two axes substitute z into different slots of the same area, and a reader that computed one and reported ' +
        'it twice — or one that returned null for the axis it never implemented — passes every other control here',
    );

    // --- what the minimum alone cannot say (issue #412) -------------------
    //
    // `turnCeiling` reports the minimum of the per-triangle fold angles.
    // `bench/studies/2026-09-05-noise` measured that the minimum ALONE cannot
    // tell a limit set by the shape from one set by the sampling, and that the
    // gap is not small: a clean 8-bit sheet at 4,225 vertices reports 64.58°
    // with a 1st percentile of 64.80°, and the same sheet with ONE texel of
    // 160,000 moved 245 levels reports 6.08° with the same 64.80° behind it.
    // Both are correct — `A39` refuses at each, to 0° — which is exactly the
    // problem. So each fold now carries its side's 1st percentile and the depth
    // step across the triangle that goes first, and neither moves a ceiling.
    //
    // 🚨 Every sheet below is written texel by texel by the fixture, and the
    // lattices are stated as `us`/`vs` rather than a count, because both
    // controls turn on WHICH TEXEL A VERTEX READS. A vertex at a half-integer
    // pixel has `fx = fy = 0` in `sampleLevel`, so its bilinear tap collapses
    // onto exactly one texel at weight 1 — which is what lets the fixture say,
    // by construction rather than by measurement, that the dense lattice reads
    // the bad texel at full weight and the coarse one does not read it at all.
    //
    // ⚠️ `TC04` was DELETED once for being a self-comparison against the same
    // closed form the code runs, so nothing here checks the diagnostic against
    // its own arithmetic. `TC04` compares two sheets that differ in one texel;
    // `TC05` requires a lattice that cannot see that texel to be unmoved by it,
    // BIT for bit, with the dense pair beside it as the positive control; and
    // `TC06`'s two answers are fixed by the fixture — a staircase placed at a
    // stated number of levels per mesh cell, where the study's closed form says
    // the ceiling is `atan(255·h / zScale)`.
    //
    // Run red first, four ways, each the whole suite:
    //   - `p1` taking the population's MINIMUM instead of its first percentile:
    //     `TC04` alone, and it is the only FAIL in the file. Every ratio reads
    //     x1.000 on both sheets, so the separation clause reports "a factor of
    //     1.0" and all four sides say NOT A SPIKE / PERCENTILE MOVED.
    //   - `sampleLevel` sampling at `i` instead of `i + 0.5` — the hazard its
    //     own header names: `TC05` (2/4 sides), plus `TC04` and the `look`
    //     gallery example. ⚠️ The coarse ANGLES did not move (27.795139625 on
    //     both sheets); what moved was the POPULATION, 66 against 68, because
    //     the shifted taps give previously flat cells a gradient. A control
    //     comparing only the angle and the percentile would have passed this.
    //   - `depthStepLevels` dividing the wrong way, `zScale / (255·step)`:
    //     `TC06` alone — and ⭐ its ONE-level rung still reported 1.000000,
    //     which is the entire reason there is a two-level rung. It reads 0.5.
    //   - `depthStep` taking one edge, `|Δz_b|`, instead of the largest of the
    //     three: `TC06` alone, 0.000000 levels on both rungs.
    const SPREAD_ZSCALE = 60;
    /** Vertices on texel CENTRES: `first + step·i`, as a fraction of the window. */
    const centres = (n: number, first: number, step: number, span: number): number[] =>
      Array.from({ length: n }, (_, i) => (first + step * i) / span);
    // Texel columns 0, 2 … 94 and rows 0, 2 … 62 — 1,536 vertices, 2,914 triangles.
    const denseUs = centres(48, 0.5, 2, CONTOUR_W);
    const denseVs = centres(32, 0.5, 2, CONTOUR_H);
    // Texel columns 1, 9 … 89 and rows 1, 9 … 57 — 96 vertices, 154 triangles.
    // The odd offset is deliberate: it makes the coarse lattice's set of read
    // texels DISJOINT from the dense one's (odd against even), while leaving
    // the stray texel below inside a coarse vertex's 2x2 bilinear footprint at
    // weight exactly zero. A sampler that lost its weighting — a box average, a
    // dropped half-pixel shift — would read it, and `TC05` is what says so.
    const coarseUs = centres(12, 1.5, 8, CONTOUR_W);
    const coarseVs = centres(8, 1.5, 8, CONTOUR_H);
    /** A raised cosine: flat at the centre, flat at the rim, slope bounded between. */
    const cosineSheet = (x: number, y: number): number => {
      const r = Math.min(
        1,
        Math.hypot((x + 0.5 - CONTOUR_W / 2) / (CONTOUR_W / 2), (y + 0.5 - CONTOUR_H / 2) / (CONTOUR_H / 2)),
      );
      return Math.round(255 * 0.5 * (1 + Math.cos(Math.PI * r)));
    };
    // (10, 10): both even, so the dense lattice reads it at weight 1.0000, and
    // it is outside the cosine's own footprint, so the clean sheet reads 0
    // there and the edit is the full 255 levels. Neither 10 nor 10 is 1 mod 8,
    // so no coarse vertex reads it AT ALL — but it does sit in the tap window
    // {9, 10} x {9, 10} of the coarse vertex at (9.5, 9.5), at weight exactly
    // zero. That is the placement `TC05` needs: `sampleLevel`'s own header
    // warns that sampling at `i` instead of `i + 0.5` is "invisible on a smooth
    // sheet and wrong at every edge", and dropping that shift puts weight 0.25
    // on this texel. A control the documented hazard cannot reach is not one.
    const STRAY_X = 10;
    const STRAY_Y = 10;
    const strayedSheet = (x: number, y: number): number =>
      x === STRAY_X && y === STRAY_Y ? 255 : cosineSheet(x, y);
    const spreadRig = (us: number[], vs: number[], level: (x: number, y: number) => number, zScale: number) =>
      buildContourRig(
        {
          type: 'mesh',
          image: 'blob.png',
          generator: { kind: 'grid', us, vs, depth: { image: 'blob_depth.png', near: 'white', zScale } },
        },
        { depthLevels: level, invariants: { meshSlots: 1, meshTriangles: 4000 } },
      ).result.meshes[0].depth;
    type Sides = Array<[string, FoldLimit | null]>;
    const sides = (c: { yaw: { positive: FoldLimit | null; negative: FoldLimit | null }; pitch: { positive: FoldLimit | null; negative: FoldLimit | null } }): Sides => [
      ['yaw+', c.yaw.positive],
      ['yaw-', c.yaw.negative],
      ['pitch+', c.pitch.positive],
      ['pitch-', c.pitch.negative],
    ];

    const denseForm = spreadRig(denseUs, denseVs, cosineSheet, SPREAD_ZSCALE);
    const denseStray = spreadRig(denseUs, denseVs, strayedSheet, SPREAD_ZSCALE);

    // A band and a spike, on two sheets that differ in ONE texel of 6,144.
    //
    // The two thresholds are stated here rather than derived, and they are
    // stated with room on both sides: the study measured 1.003 for a clean
    // sheet against 10.652 for one stray pixel, and this coarser fixture
    // measures at worst 1.06 against at worst 8.3. A ratio is a report and
    // nothing in `src/` reads either number — they exist so this control can
    // fail, and the separation clause below is what stops them both passing on
    // a diagnostic that returns one constant.
    const FORM_BAND = 1.5;
    const TEXEL_SPIKE = 5;
    {
      const rows: string[] = [];
      let held = 0;
      const pairs = sides(denseForm?.ceiling ?? { yaw: { positive: null, negative: null }, pitch: { positive: null, negative: null } });
      const strayPairs = sides(denseStray?.ceiling ?? { yaw: { positive: null, negative: null }, pitch: { positive: null, negative: null } });
      let worstForm = 0;
      let bestStray = Infinity;
      for (let i = 0; i < pairs.length; i++) {
        const [name, f] = pairs[i];
        const s = strayPairs[i][1];
        if (f === null || s === null || f.p1 === null || s.p1 === null) {
          rows.push(`${name}: MISSING`);
          continue;
        }
        const fr = f.p1 / f.degrees;
        const sr = s.p1 / s.degrees;
        worstForm = Math.max(worstForm, fr);
        bestStray = Math.min(bestStray, sr);
        // Four claims per side, and they fail for different reasons: the form's
        // percentile sits ON its ceiling, the texel's sits far above it, the
        // ceiling itself collapses, and the percentile does NOT move with it —
        // which is the one a diagnostic that merely tracked the minimum fails.
        const band = fr < FORM_BAND;
        const spike = sr > TEXEL_SPIKE;
        const collapsed = s.degrees * 5 < f.degrees;
        const steady = Math.abs(s.p1 - f.p1) <= 0.1 * f.p1;
        if (band && spike && collapsed && steady) held++;
        rows.push(
          `${name}: form ${f.degrees.toFixed(2)}°/p1 ${f.p1.toFixed(2)}° x${fr.toFixed(3)}${band ? '' : ' NOT A BAND'} -> ` +
            `texel ${s.degrees.toFixed(2)}°/p1 ${s.p1.toFixed(2)}° x${sr.toFixed(3)}` +
            `${spike ? '' : ' NOT A SPIKE'}${collapsed ? '' : ' CEILING HELD'}${steady ? '' : ' PERCENTILE MOVED'}`,
        );
      }
      const separated = bestStray >= 5 * worstForm;
      say(
        'TC04_A_CEILING_SET_BY_ONE_TEXEL_READS_DIFFERENTLY_FROM_ONE_SET_BY_THE_FORM',
        held === 4 && separated && denseForm?.digest !== denseStray?.digest,
        `two sheets differing in one texel of ${CONTOUR_W * CONTOUR_H} (digests ${denseForm?.digest} and ` +
          `${denseStray?.digest}), on one 2,914-triangle lattice: ${held}/4 side(s) separated; worst form ratio ` +
          `x${worstForm.toFixed(3)} against best texel ratio x${bestStray.toFixed(3)}, a factor of ` +
          `${(bestStray / worstForm).toFixed(1)}${separated ? '' : ' — NOT the 5x this asserts'}. ${rows.join('; ')}`,
        'the minimum is the same kind of number either way and both are correct, so the report has to carry ' +
          'something that is not the minimum: 99 % of a mesh surviving to the form\'s angle while the reported ' +
          'number collapses is the one reading that says the sheet has a bad texel in it rather than a steep shape',
      );
    }

    // The case a naive diagnostic cries wolf on: the same bad texel, under a
    // lattice that cannot reach it. The study measured that this costs exactly
    // zero at every amplitude and every density, so the claim is exact equality
    // and not a tolerance — and it is made on all five reported fields at once,
    // because a diagnostic reading the SHEET rather than the mesh's samples
    // would move at least one of them.
    {
      const coarseForm = spreadRig(coarseUs, coarseVs, cosineSheet, SPREAD_ZSCALE);
      const coarseStray = spreadRig(coarseUs, coarseVs, strayedSheet, SPREAD_ZSCALE);
      const fields = (l: FoldLimit | null): string =>
        l === null
          ? 'none'
          : `${l.degrees.toFixed(9)}/${l.p1 === null ? 'unranked' : l.p1.toFixed(9)}/${l.count}/${l.triangle}/${l.depthStep.toFixed(9)}`;
      const coarseRows: string[] = [];
      let same = 0;
      const cf = sides(coarseForm?.ceiling ?? { yaw: { positive: null, negative: null }, pitch: { positive: null, negative: null } });
      const cs = sides(coarseStray?.ceiling ?? { yaw: { positive: null, negative: null }, pitch: { positive: null, negative: null } });
      for (let i = 0; i < cf.length; i++) {
        const a = fields(cf[i][1]);
        const b = fields(cs[i][1]);
        if (a === b) same++;
        else coarseRows.push(`${cf[i][0]}: ${a} != ${b}`);
      }
      // The positive control, and it is not optional: "identical" is also what
      // a diagnostic that ignored the sheet entirely would report.
      const df = sides(denseForm?.ceiling ?? { yaw: { positive: null, negative: null }, pitch: { positive: null, negative: null } });
      const ds = sides(denseStray?.ceiling ?? { yaw: { positive: null, negative: null }, pitch: { positive: null, negative: null } });
      let moved = 0;
      for (let i = 0; i < df.length; i++) if (fields(df[i][1]) !== fields(ds[i][1])) moved++;
      const differing = coarseForm?.digest !== coarseStray?.digest;
      say(
        'TC05_A_TEXEL_NO_VERTEX_READS_MOVES_NOTHING_IN_THE_REPORT',
        same === 4 && moved === 4 && differing && coarseForm !== undefined,
        `the same one-texel edit under a lattice whose taps never reach (${STRAY_X}, ${STRAY_Y}): ${same}/4 side(s) ` +
          `identical in degrees/p1/count/triangle/step${coarseRows.length ? ` — ${coarseRows.join('; ')}` : ''}; the ` +
          `sheets themselves differ (${coarseForm?.digest} vs ${coarseStray?.digest} = ${differing}); and under the ` +
          `dense lattice that DOES read it, ${moved}/4 side(s) move — worst ` +
          `${(cf[0][1]?.degrees ?? 0).toFixed(2)}° unchanged against ${(ds[0][1]?.degrees ?? 0).toFixed(2)}°`,
        'a spread figure is worth having only if it is a reading of what the MESH sampled: one that went looking at ' +
          'the sheet would report a bad texel nothing in this rig can reach, and the author would go and fix a ' +
          'pixel that was never in the geometry',
      );
    }

    // The level step, on two sheets whose answers are arithmetic rather than
    // measurements. Both are a staircase rising along x with a stated number of
    // levels per 8 px mesh cell, at `zScale` 1020 — so one level is exactly 4
    // world units and the study's closed form `ceiling = atan(255·h / zScale)`
    // fixes the angle at `atan(2)` and `atan(1)`.
    //
    // ⚠️ TWO rungs, because one hides a failure mode. At exactly one level the
    // step in world units EQUALS `zScale/255`, so a reader that divided the two
    // the wrong way round would print 1.00 and pass. At two levels the same
    // mistake prints 0.50. The other confusable quantities are 8 (the cell, in
    // pixels), 4 and 8 (the step, in world units) and 1020 — none of them 1 or 2.
    {
      const CELL = 8;
      const LEVEL_ZSCALE = 1020;
      const levelUs = centres(12, 0.5, CELL, CONTOUR_W);
      const levelVs = centres(8, 0.5, CELL, CONTOUR_H);
      const staircase = (perCell: number) => (x: number): number => perCell * Math.floor(x / CELL);
      const rung = (perCell: number) => {
        const d = spreadRig(levelUs, levelVs, staircase(perCell), LEVEL_ZSCALE);
        const l = d?.ceiling.yaw.positive ?? null;
        return {
          d,
          l,
          levels: l === null ? NaN : depthStepLevels(l.depthStep, LEVEL_ZSCALE),
          want: (Math.atan((255 * CELL) / (LEVEL_ZSCALE * perCell)) * 180) / Math.PI,
        };
      };
      const one = rung(1);
      const two = rung(2);
      const NEAR = 1e-6;
      const ok = (r: typeof one, perCell: number): boolean =>
        r.l !== null &&
        Math.abs(r.levels - perCell) < NEAR &&
        Math.abs(r.l.degrees - r.want) < NEAR &&
        // A sheet linear in x cannot fold a pitch at all (TC03), which is also
        // what says this fixture is the staircase it claims to be.
        r.d?.ceiling.pitch.positive === null &&
        r.d?.ceiling.pitch.negative === null &&
        // Every triangle of a uniform staircase folds at the same angle, so the
        // 1st percentile IS the ceiling — the purest band there is.
        r.l.p1 === r.l.degrees;
      // The separation, asserted rather than assumed: doubling the step must
      // halve the tangent, which a constant or a reciprocal cannot do.
      const halved = Math.abs(Math.tan((one.l?.degrees ?? 0) * (Math.PI / 180)) / Math.tan((two.l?.degrees ?? 1) * (Math.PI / 180)) - 2) < 1e-6;
      say(
        'TC06_AT_ONE_LEVEL_PER_CELL_THE_REPORT_SAYS_THE_CEILING_IS_THE_ENCODING',
        ok(one, 1) && ok(two, 2) && halved,
        `a staircase over an ${CELL}px cell at zScale ${LEVEL_ZSCALE}, so one level is ` +
          `${LEVEL_ZSCALE / 255} world units: 1 level/cell reports ${one.levels.toFixed(6)} level(s) at ` +
          `${one.l?.degrees.toFixed(6)}° against atan(255·${CELL}/${LEVEL_ZSCALE}) = ${one.want.toFixed(6)}°, ` +
          `2 levels/cell reports ${two.levels.toFixed(6)} level(s) at ${two.l?.degrees.toFixed(6)}° against ` +
          `${two.want.toFixed(6)}°; tan ratio ` +
          `${(Math.tan((one.l?.degrees ?? 0) * (Math.PI / 180)) / Math.tan((two.l?.degrees ?? 1) * (Math.PI / 180))).toFixed(6)}` +
          `${halved ? '' : ' — NOT the 2 that doubling the step forces'}; pitch ` +
          `${one.d?.ceiling.pitch.positive === null && one.d?.ceiling.pitch.negative === null ? 'unfoldable on both sides' : 'FOLDABLE, which the arithmetic forbids'}` +
          `, and the 1st percentile is the ceiling itself on ${one.l?.count} triangle(s)`,
        'below about three levels per mesh cell the ceiling is arithmetic about the encoding rather than about the ' +
          'form, and at one level it is exactly atan(255·h/zScale) — a plausible-looking angle for a surface whose ' +
          'real answer is anything at all, which the author cannot see unless the report says how many levels it read',
      );
    }

    // A form and a cliff, told apart by the step over the range (issue #448).
    //
    // 🚨 The reading neither figure above can give. On an estimated depth sheet
    // over cut-out art the ceiling is set by the OCCLUSION boundary rather than
    // by the drawing's form, and both existing diagnostics call that healthy:
    // `p1/degrees` reads as a band, because an outline is a band, and
    // `depthStep` reads as plenty said, because the sheet said the whole
    // distance from figure to background in one step. Divided by the range they
    // say the opposite.
    //
    // ⚠️ And the ceiling is not lying when they do. A discontinuity simply has
    // no slope to converge to, so the angle halves with every doubling of the
    // lattice and describes nothing at any density — which is the property
    // these two fixtures are built to show, on the same lattice ladder:
    //
    //   the form  — a raised cosine along x. Its slope is bounded, so the step
    //               halves with the cell and the ceiling settles.
    //   the cliff — half that cosine plus a jump of the other half at one
    //               texel column. The jump is there at every density, so the
    //               step stops shrinking and the ceiling keeps halving.
    //
    // The window is one texel wider and taller than the blob's so that 96 and
    // 64 divide by 8, 16 and 32: every vertex of all three lattices lands on a
    // texel centre, and the planted column sits strictly between two of them at
    // every rung.
    {
      const REFINE_W = 97;
      const REFINE_H = 65;
      const REFINE_ZSCALE = 50;
      /**
       * Levels the cosine spans, and the base it sits on.
       *
       * ⚠️ Even, and every level below is rounded to a whole number before it
       * is written. `depthLevels` hands its result straight to a `Uint8Array`,
       * which TRUNCATES — so a fixture stating halves would plant a cliff of 95
       * levels while this file believed it had planted 95.5.
       */
      const AMP = 190;
      const FLOOR_LEVEL = 64;
      /**
       * A base above zero on purpose. With the sheet reaching level 0 the range
       * and its upper end are the same number, so a `stepShare` that divided by
       * `max z` instead of by `max − min` would read identically and this whole
       * ladder would pass on it.
       */
      const raised = (x: number): number => 0.5 * (1 - Math.cos((2 * Math.PI * (x + 0.5)) / REFINE_W));
      const formSheet = (x: number): number => Math.round(FLOOR_LEVEL + AMP * raised(x));
      /** Not a multiple of 3, 6 or 12, so no lattice vertex ever lands on it. */
      const CLIFF_COLUMN = 50;
      const cliffSheet = (x: number): number =>
        Math.round(FLOOR_LEVEL + (AMP / 2) * raised(x)) + (x >= CLIFF_COLUMN ? AMP / 2 : 0);
      /**
       * What the planted cliff is worth as a share, by construction rather than
       * by measurement: it rises half of the levels the sheet spans.
       */
      const PLANTED_SHARE = AMP / 2 / AMP;
      const refineRig = (cells: number, level: (x: number, y: number) => number): ContourBuild =>
        buildContourRig(
          {
            type: 'mesh',
            image: 'blob.png',
            generator: {
              kind: 'grid',
              us: centres(cells + 1, 0.5, 96 / cells, REFINE_W),
              vs: centres(cells + 1, 0.5, 64 / cells, REFINE_H),
              depth: { image: 'blob_depth.png', near: 'white', zScale: REFINE_ZSCALE },
            },
          },
          {
            art: () => true,
            width: REFINE_W,
            height: REFINE_H,
            depthLevels: level,
            invariants: { meshSlots: 1, meshTriangles: 4000 },
          },
        );
      const tightest = (build: ContourBuild): FoldLimit | null => {
        const c = build.result.meshes[0].depth?.ceiling;
        if (c === undefined) return null;
        const all = [c.yaw.positive, c.yaw.negative, c.pitch.positive, c.pitch.negative].filter(
          (f): f is FoldLimit => f !== null,
        );
        return all.length === 0 ? null : all.reduce((a, b) => (b.degrees < a.degrees ? b : a));
      };
      const RUNGS = [8, 16, 32];
      const ladder = (level: (x: number, y: number) => number): Array<{ build: ContourBuild; limit: FoldLimit | null }> =>
        RUNGS.map((cells) => {
          const build = refineRig(cells, level);
          return { build, limit: tightest(build) };
        });
      const form = ladder(formSheet);
      const cliff = ladder(cliffSheet);
      const tan = (deg: number): number => Math.tan((deg * Math.PI) / 180);
      const ratios = (rungs: typeof form, of: (l: FoldLimit) => number): number[] =>
        rungs.slice(0, -1).map((r, i) => {
          const a = r.limit;
          const b = rungs[i + 1].limit;
          return a === null || b === null ? NaN : of(a) / of(b);
        });
      const shares = (rungs: typeof form): number[] => rungs.map((r) => r.limit?.stepShare ?? NaN);
      const formShares = shares(form);
      const cliffShares = shares(cliff);
      const formShareRatio = ratios(form, (l) => l.stepShare);
      const cliffShareRatio = ratios(cliff, (l) => l.stepShare);
      const formTanRatio = ratios(form, (l) => tan(l.degrees));
      const cliffTanRatio = ratios(cliff, (l) => tan(l.degrees));
      // Every band is stated here with room on both sides and nothing in `src/`
      // reads any of them. Measured on this fixture: the form's share ratio is
      // 1.86 and 2.00 with a tangent ratio of 1.07 and 1.00; the cliff's share
      // ratio is 0.94 and 0.98 with a tangent ratio of 2.25 and 2.07.
      const HALVES: [number, number] = [1.6, 2.4];
      const HOLDS: [number, number] = [0.85, 1.15];
      const SETTLES: [number, number] = [0.85, 1.25];
      const DOUBLES: [number, number] = [1.7, 2.5];
      /** How near the finest rung has to land on the share that was planted. */
      const PLANTED_TOLERANCE = 0.05;
      const within = (v: number, [lo, hi]: [number, number]): boolean => Number.isFinite(v) && v >= lo && v <= hi;
      const every = (vs: number[], band: [number, number]): boolean => vs.length > 0 && vs.every((v) => within(v, band));
      // A share is a fraction of the mesh's own range and cannot exceed one.
      // The clause that catches the arithmetic being skipped altogether, which
      // every ratio above survives: an unnormalised step keeps its ratios.
      const bounded = [...formShares, ...cliffShares].every((s) => Number.isFinite(s) && s > 0 && s <= 1);
      const separated = Math.min(...cliffShares) > Math.max(...formShares);
      const planted = Math.abs(cliffShares[cliffShares.length - 1] - PLANTED_SHARE) <= PLANTED_TOLERANCE;
      // The block an author reads has to carry the figure the struct holds —
      // a control on the struct alone passes a report that prints the wrong one.
      const finest = form[form.length - 1].build;
      const explained = runCli([
        'explain',
        '--rig',
        finest.opts.rigPath,
        '--motion',
        finest.opts.motionPath,
        '--out',
        finest.opts.outDir,
        '--images',
        finest.dir,
      ]);
      const printed = `which is ${(form[form.length - 1].limit?.stepShare ?? NaN).toFixed(3)} of the range this mesh sampled`;
      const inReport = explained.status === 0 && explained.stdout.includes(printed);
      const ok =
        bounded &&
        separated &&
        planted &&
        inReport &&
        every(formShareRatio, HALVES) &&
        every(cliffShareRatio, HOLDS) &&
        every(formTanRatio, SETTLES) &&
        every(cliffTanRatio, DOUBLES) &&
        form.every((r) => r.limit !== null) &&
        cliff.every((r) => r.limit !== null) &&
        form[0].build.result.meshes[0].depth?.digest !== cliff[0].build.result.meshes[0].depth?.digest;
      const table = (name: string, rungs: typeof form, sh: number[]): string =>
        `${name} ${RUNGS.map((cells, i) => `grid-${cells + 1} ${rungs[i].limit?.degrees.toFixed(2) ?? 'none'}°/${sh[i].toFixed(4)}`).join(' ')}`;
      say(
        'TC07_A_PLANTED_CLIFF_PINS_THE_STEP_SHARE_WHILE_A_FORMS_HALVES_UNDER_THE_SAME_REFINEMENT',
        ok,
        `${table('form', form, formShares)} (share x${formShareRatio.map((r) => r.toFixed(3)).join(', x')} per ` +
          `doubling, tangent x${formTanRatio.map((r) => r.toFixed(3)).join(', x')}); ` +
          `${table('cliff', cliff, cliffShares)} (share x${cliffShareRatio.map((r) => r.toFixed(3)).join(', x')}, ` +
          `tangent x${cliffTanRatio.map((r) => r.toFixed(3)).join(', x')}). The cliff was planted at ` +
          `${PLANTED_SHARE.toFixed(3)} of the sheet's own range and the finest lattice reads ` +
          `${cliffShares[cliffShares.length - 1].toFixed(4)}${planted ? '' : ' — NOT what was planted'}; no cliff ` +
          `reading falls to any form reading (${Math.min(...cliffShares).toFixed(4)} against ` +
          `${Math.max(...formShares).toFixed(4)}${separated ? '' : ' — NOT SEPARATED'}), every reading is a ` +
          `fraction${bounded ? '' : ' — ONE IS NOT'}, and \`explain\` prints "${printed}"` +
          `${inReport ? '' : ' — IT DOES NOT'}`,
        'a discontinuity has no slope to converge to, so its ceiling halves with the lattice and means nothing at ' +
          'any density — and the two figures already in the report both read it as healthy, a band reaching the ' +
          'limit together with plenty of levels across it. The form is the half that must NOT fire: a diagnostic ' +
          'that pinned on both would separate nothing, and one that fell on both would miss the cliff',
      );
    }

    // --- which triangle, when two fold at one reported angle (issue #949) ---
    //
    // `turnCeiling` used to take the minimum on full doubles, so two triangles
    // folding within a few ulps of each other were ordered by the platform's
    // libm: on `gallery/look` a one-ulp `Math.pow` perturbation (through the
    // depth tone, into every z) named triangle 50 for 49 and 215 for 174, and
    // 5 or 10 leaves of the model document moved while no printed angle did.
    // The choice is now made on the six-decimal grid the angle is reported on,
    // lowest ordinal first (`foldPrecedes`), which is the order `A39` names
    // reversed triangles in.
    //
    // Run red first, with `foldPrecedes` comparing the full doubles (ordinal
    // clause kept) — the rule before #949 — and all three went red while
    // TC01–TC07 stayed green: TB01 (turnCeiling named triangle 1 with the
    // larger double first and 0 with it second), TB02 (pow +1 moved 5 leaves
    // of gallery/look, pow −1 moved 10, all sixteen functions 5 each way;
    // atan alone nothing), and TB03 (the ceiling named triangle 4 of a
    // 154-triangle tie while A39 named triangle 0 first).
    {
      /** The double one ulp above `x`, for a positive finite `x`. */
      const ulpUp = (x: number): number => {
        const f = new Float64Array([x]);
        const b = new BigInt64Array(f.buffer);
        b[0] += 1n;
        return f[0];
      };
      /** `turnCeiling`'s own yaw angle for a triangle with unit area and a depth step `dz` along x. */
      const yawOf = (dz: number): number => (Math.atan(Math.abs(1 / dz)) * 180) / Math.PI;
      const onGrid = (d: number): number => Math.round(d * 1e6) / 1e6;
      // A depth step whose next double up changes the angle's double and not
      // its six-decimal value, found by walking from a stated start rather
      // than typed in: the plant is "one ulp apart", and a walk is how the
      // fixture knows it has one.
      let dz = 0.75;
      for (let i = 0; i < 64 && yawOf(dz) === yawOf(ulpUp(dz)); i++) dz = ulpUp(dz);
      const dzUp = ulpUp(dz);
      const lo = Math.min(yawOf(dz), yawOf(dzUp));
      const hi = Math.max(yawOf(dz), yawOf(dzUp));
      // How far the pair sits from a six-decimal rounding boundary, in degrees:
      // a pair straddling one would be two reported values, not a tie.
      const boundary = Math.abs(((lo * 1e6) % 1) - 0.5) / 1e6;
      const planted = lo !== hi && onGrid(lo) === onGrid(hi) && boundary > 1e-9;
      // Two unit triangles side by side, the first given one depth step and
      // the second the other; `order` swaps which carries the larger double.
      const pairMesh = (first: number, second: number) =>
        turnCeiling(
          [[0, 0], [1, 0], [0, 1], [10, 0], [11, 0], [10, 1]],
          [0, first, 0, 0, second, 0],
          [0, 1, 2, 3, 4, 5],
        ).yaw.positive;
      const a = pairMesh(dz, dzUp);
      const b = pairMesh(dzUp, dz);
      const endToEnd = a !== null && b !== null && a.triangle === 0 && b.triangle === 0 && a.degrees === b.degrees;
      /** The minimum of a candidate list under a rule, as `turnCeiling` walks it: in ordinal order. */
      type Fold = { degrees: number; triangle: number };
      const pick = (list: Fold[], precedes: (x: Fold, y: Fold) => boolean): number =>
        list.reduce((held, c) => (precedes(c, held) ? c : held)).triangle;
      const eitherOrder = (precedes: (x: Fold, y: Fold) => boolean): [number, number] => [
        pick([{ degrees: hi, triangle: 0 }, { degrees: lo, triangle: 1 }], precedes),
        pick([{ degrees: lo, triangle: 0 }, { degrees: hi, triangle: 1 }], precedes),
      ];
      const real = eitherOrder(foldPrecedes);
      // The plant: the rule before #949, the doubles compared as they are.
      const doubles = eitherOrder((x, y) => x.degrees < y.degrees || (x.degrees === y.degrees && x.triangle < y.triangle));
      const plantRed = doubles[0] !== doubles[1];
      say(
        'TB01_TWO_TRIANGLES_ONE_ULP_APART_ON_ONE_REPORTED_ANGLE_NAME_THE_SAME_TRIANGLE_IN_EITHER_ORDER',
        planted && endToEnd && real[0] === 0 && real[1] === 0 && plantRed,
        `a pair of fold angles ${lo} and ${hi} (one ulp of the depth step apart, dz ${dz} and ${dzUp}; both ` +
          `${onGrid(lo)} on the grid, ${boundary.toExponential(2)}° from a rounding boundary` +
          `${planted ? '' : ' — NOT A PLANTED TIE'}): turnCeiling names triangle ${a?.triangle ?? 'none'} with the ` +
          `larger double first and ${b?.triangle ?? 'none'} with it second, at ${a?.degrees}° and ${b?.degrees}°` +
          `${endToEnd ? '' : ' — THE CHOICE MOVED'}; foldPrecedes picks [${real.join(', ')}] over the two orders, and ` +
          `the planted full-double rule picks [${doubles.join(', ')}]${plantRed ? ' (red, as it must be)' : ' — THE PLANT DID NOT FIRE'}`,
        'a minimum taken on full doubles is taken by the platform libm whenever two triangles fold within an ulp, ' +
          'and the fold names its triangle with that triangle\'s own ids and depth step — so the document moves by ' +
          'whole fields while the angle it prints does not',
      );

      // TB02 — the perturbation #948 measured through a `--preload`, re-run
      // here in process over every gallery row: every libm-backed `Math`
      // function nudged one ulp either way, the row compiled, and its model
      // document compared leaf by leaf with the unperturbed one.
      const galleryRoot = resolve(ROOT, 'gallery');
      const rows = existsSync(galleryRoot)
        ? readdirSync(galleryRoot)
            .sort()
            .filter((n) => existsSync(join(galleryRoot, n, 'rig.json')) && existsSync(join(galleryRoot, n, 'motion.json')))
        : [];
      const LIBM = ['atan', 'pow', 'atan2', 'cos', 'sin', 'hypot', 'log', 'log2', 'exp', 'tan', 'asin', 'acos', 'log10', 'cbrt', 'expm1', 'log1p'] as const;
      const mathTable = Math as unknown as Record<string, (...args: number[]) => number>;
      /** Compile every row with `names` wrapped by `nudge`; the documents and how many results moved. */
      const documentsUnder = (names: readonly string[], nudge: (r: number) => number): { docs: Map<string, string>; moved: number } => {
        const saved = names.map((n) => [n, mathTable[n]] as const);
        let moved = 0;
        for (const [n, f] of saved) {
          mathTable[n] = (...args: number[]): number => {
            const r = f(...args);
            const s = nudge(r);
            if (s !== r) moved++;
            return s;
          };
        }
        const docs = new Map<string, string>();
        const work = mkdtempSync(join(harnessTemp(), 'rigc-tie-'));
        try {
          for (const row of rows) {
            const built = compile({ rigPath: join(galleryRoot, row, 'rig.json'), motionPath: join(galleryRoot, row, 'motion.json'), outDir: join(work, row) });
            docs.set(row, modelDocument(built.model, built.skeletonText, built.atlasText));
          }
        } finally {
          for (const [n, f] of saved) mathTable[n] = f;
        }
        return { docs, moved };
      };
      /** One ulp away from zero (`dir` 1) or towards it (−1); 0, integers and non-finite results are exact and kept. */
      const oneUlp = (dir: 1 | -1) => (r: number): number => {
        if (!Number.isFinite(r) || r === 0 || Number.isInteger(r)) return r;
        const f = new Float64Array([r]);
        const b = new BigInt64Array(f.buffer);
        b[0] += BigInt(dir);
        return f[0];
      };
      const leaves = (x: unknown, y: unknown): number => {
        if (x !== null && y !== null && typeof x === 'object' && typeof y === 'object') {
          const X = x as Record<string, unknown>;
          const Y = y as Record<string, unknown>;
          return [...new Set([...Object.keys(X), ...Object.keys(Y)])].reduce((n, k) => n + leaves(X[k], Y[k]), 0);
        }
        return JSON.stringify(x) === JSON.stringify(y) ? 0 : 1;
      };
      const movedLeaves = (base: Map<string, string>, run: Map<string, string>): string[] =>
        rows.flatMap((row) => {
          const x = base.get(row);
          const y = run.get(row);
          if (x === undefined || y === undefined) return [`${row}: not built`];
          if (x === y) return [];
          return [`${row}: ${leaves(JSON.parse(x), JSON.parse(y))} leaf/leaves`];
        });
      if (rows.length === 0) {
        console.log(`  SKIP  TB02 did not run: no gallery rig under ${galleryRoot}.`);
        console.log('          ⚠️ This is a HOLE in this run, not a pass — the perturbation was not re-run on any row.');
      } else {
        const base = documentsUnder([], (r) => r);
        const runs: Array<[string, readonly string[], 1 | -1]> = [
          ['atan +1', ['atan'], 1],
          ['atan -1', ['atan'], -1],
          ['pow +1', ['pow'], 1],
          ['pow -1', ['pow'], -1],
          [`all ${LIBM.length} +1`, LIBM, 1],
          [`all ${LIBM.length} -1`, LIBM, -1],
        ];
        const readings: string[] = [];
        let still = 0;
        let reached = 0;
        for (const [label, names, dir] of runs) {
          const run = documentsUnder(names, oneUlp(dir));
          const moved = movedLeaves(base.docs, run.docs);
          if (moved.length === 0) still++;
          if (run.moved > 0) reached++;
          readings.push(`${label}: ${run.moved} result(s) nudged, ${moved.length === 0 ? 'no leaf moved' : moved.join(', ')}`);
        }
        // The positive control: the same wrapping, made large enough that the
        // grid cannot absorb it, has to move a document — or "no leaf moved"
        // above would also be what a wrapping that never reached the compiler
        // prints. `pow` is the depth tone's, into every z of a depth mesh.
        const loud = documentsUnder(['pow'], (r) => (Number.isFinite(r) && r !== 0 && !Number.isInteger(r) ? r * (1 + 1e-3) : r));
        const loudMoved = movedLeaves(base.docs, loud.docs);
        say(
          'TB02_A_ONE_ULP_LIBM_PERTURBATION_MOVES_NO_LEAF_OF_ANY_GALLERY_DOCUMENT',
          still === runs.length && reached === runs.length && loudMoved.length > 0,
          `${rows.length} gallery row(s), ${still}/${runs.length} perturbation(s) moving no leaf of any model document ` +
            `(${readings.join('; ')}); the positive control, pow scaled by 1+1e-3 on ${loud.moved} result(s), moves ` +
            `${loudMoved.length === 0 ? 'NOTHING — the wrapping did not reach the compiler' : loudMoved.join(', ')}`,
          'the document is the record a second machine is compared against, and a choice among tied triangles is ' +
            'the one thing in it a grid does not absorb; measured before the fix, pow alone moved 5 leaves of ' +
            'gallery/look one way and 10 the other',
        );
      }

      // TB03 — the report and the gate on one exact tie. A staircase rising
      // one level per mesh cell folds every triangle at one yaw (TC06), so the
      // whole mesh is tied at the ceiling; turned just past it, every triangle
      // reverses and A39 names them in ascending ordinal order. The first one
      // it names has to be the one the report names.
      const CELL = 8;
      const TIE_ZSCALE = 1020;
      const tieRig = (motion?: Record<string, unknown>) =>
        buildContourRig(
          {
            type: 'mesh',
            image: 'blob.png',
            generator: {
              kind: 'grid',
              us: centres(12, 0.5, CELL, CONTOUR_W),
              vs: centres(8, 0.5, CELL, CONTOUR_H),
              depth: { image: 'blob_depth.png', near: 'white', zScale: TIE_ZSCALE },
            },
          },
          { depthLevels: (x) => Math.floor(x / CELL), invariants: { meshSlots: 1, meshTriangles: 4000 }, motion },
        );
      const tied = tieRig().result.meshes[0].depth?.ceiling.yaw.positive ?? null;
      let firstNamed: number | null = null;
      let reversedCount = 'none';
      if (tied !== null) {
        const past = tieRig(turnMotion('yaw', tied.degrees + NUDGE));
        const gated = validate({
          skeletonText: past.result.skeletonText,
          atlasText: past.result.atlasText,
          atlasDir: past.opts.outDir,
          declaredDurations: past.result.declaredDurations,
          modelText: threadedModel(past.result, past.result.atlasText),
          rig: past.result.rig,
          profile: 'rig-play',
        });
        const hit = gated.failures.find((f) => f.assertion === A39);
        const m = hit ? /(\d+) of (\d+) triangle\(s\) reverse winding — triangle (\d+) \[/.exec(hit.detail) : null;
        if (m) {
          firstNamed = Number(m[3]);
          reversedCount = `${m[1]} of ${m[2]}`;
        }
      }
      const agree = tied !== null && firstNamed === tied.triangle && tied.p1 === tied.degrees;
      say(
        'TB03_A39_NAMES_FIRST_THE_TRIANGLE_THE_CEILING_NAMES_ON_A_TIED_MESH',
        agree,
        `a one-level-per-cell staircase at zScale ${TIE_ZSCALE}: the ceiling is yaw +${tied?.degrees}° on triangle ` +
          `${tied?.triangle ?? 'none'} of a population of ${tied?.count ?? 0} with p1 ${tied?.p1 ?? 'unranked'}` +
          `${tied !== null && tied.p1 === tied.degrees ? ' (tied)' : ' — NOT A TIE'}; turned +${NUDGE}° past it, A39 ` +
          `reverses ${reversedCount} and names triangle ${firstNamed ?? 'none'} first` +
          `${agree ? '' : ' — THE REPORT AND THE GATE NAME DIFFERENT TRIANGLES'}`,
        'the report exists to say, before a key is written, what the gate will refuse and where; on a tie the two ' +
          'have to break it the same way, or the triangle an author is sent to fix is not the one the refusal names',
      );

      // TC08 — with `"narrowing": false` (issue #1584), the deformed area is
      // `A₀ − A_axis·sin t` (not `A₀·cos t − A_axis·sin t`), so the ceiling is
      // `asin(|A₀ / A_axis|)` for `|A₀ / A_axis| < 1` and triangles with
      // `|A₀ / A_axis| >= 1` do not fold at any real angle.
      const turnMotionNoNarrow = (kind: 'yaw' | 'pitch', degrees: number): Record<string, unknown> => ({
        ...CONTOUR_MOTION,
        animations: {
          turn: {
            duration: 1,
            tracks: [],
            deform: [{ slot: 'blob', attachment: 'blob', keys: [{ t: 1, transform: { kind, depth: true, degrees, narrowing: false } }] }],
          },
        },
      });
      const bothNoNarrowMotion: Record<string, unknown> = {
        ...CONTOUR_MOTION,
        animations: {
          turn_yaw: {
            duration: 1,
            tracks: [],
            deform: [{ slot: 'blob', attachment: 'blob', keys: [{ t: 1, transform: { kind: 'yaw', depth: true, degrees: 5, narrowing: false } }] }],
          },
          turn_pitch: {
            duration: 1,
            tracks: [],
            deform: [{ slot: 'blob', attachment: 'blob', keys: [{ t: 1, transform: { kind: 'pitch', depth: true, degrees: 5, narrowing: false } }] }],
          },
        },
      };
      const gateAtNoNarrow = (kind: 'yaw' | 'pitch', degrees: number) => {
        const build = ceilingRig('dome', sheet, turnMotionNoNarrow(kind, degrees));
        return validate({
          skeletonText: build.result.skeletonText,
          atlasText: build.result.atlasText,
          atlasDir: build.opts.outDir,
          declaredDurations: build.result.declaredDurations,
          modelText: threadedModel(build.result, build.result.atlasText),
          rig: build.result.rig,
          profile: 'rig-play',
        });
      };
      const reportedNoNarrow = ceilingRig('dome', sheet, bothNoNarrowMotion).result.meshes[0].depth?.ceiling;
      const noNarrowAxes: Array<['yaw' | 'pitch', '+' | '-', FoldLimit | null, FoldLimit | null]> =
        reported && reportedNoNarrow
          ? [
              ['yaw', '+', reportedNoNarrow.yaw.positive, reported.yaw.positive],
              ['yaw', '-', reportedNoNarrow.yaw.negative, reported.yaw.negative],
              ['pitch', '+', reportedNoNarrow.pitch.positive, reported.pitch.positive],
              ['pitch', '-', reportedNoNarrow.pitch.negative, reported.pitch.negative],
            ]
          : [];
      const tc08Probes: string[] = [];
      const tc08Verdicts: string[] = [];
      if (noNarrowAxes.length !== 4) tc08Probes.push('dome ceiling with narrowing=false was not reported');
      for (const [kind, sign, limit, atanLimit] of noNarrowAxes) {
        if (limit === null || atanLimit === null) {
          tc08Probes.push(`${kind}${sign}: missing ceiling (${limit?.degrees ?? 'null'} vs atan ${atanLimit?.degrees ?? 'null'})`);
          continue;
        }
        // Planted mutant check: a ceiling reader that ignores `narrowing: false`
        // and reports the `atan` ceiling is strictly smaller than `asin` on every
        // side (`asin(r) > atan(r)` for `0 < r < 1`) and counts triangles with
        // `|A₀ / A_axis| >= 1` as foldable.
        if (!(limit.degrees > atanLimit.degrees && limit.count < atanLimit.count)) {
          tc08Probes.push(
            `${kind}${sign}: narrowing=false reported ${limit.degrees}° over ${limit.count} triangle(s) where atan reported ${atanLimit.degrees}° over ${atanLimit.count}`,
          );
        }
        const dir = sign === '+' ? 1 : -1;
        const under = gateAtNoNarrow(kind, dir * (limit.degrees - NUDGE));
        const over = gateAtNoNarrow(kind, dir * (limit.degrees + NUDGE));
        const overHit = over.failures.find((f) => f.assertion === A39);
        const named = overHit ? new RegExp(`triangle ${limit.triangle} \\[${limit.ids.join(',')}\\]`).test(overHit.detail) : false;
        if (under.failures.some((f) => f.assertion === A39)) tc08Probes.push(`${kind}${sign}: A39 fired ${NUDGE}° under ${limit.degrees}°`);
        if (overHit === undefined) tc08Probes.push(`${kind}${sign}: A39 stayed green ${NUDGE}° over ${limit.degrees}°`);
        else if (!named) tc08Probes.push(`${kind}${sign}: A39 named ${overHit.detail} instead of triangle ${limit.triangle}`);
        tc08Verdicts.push(`${kind}${sign}${limit.degrees.toFixed(3)}° (atan ${atanLimit.degrees.toFixed(3)}°, ${limit.count}/${atanLimit.count} tris)`);
      }
      // Also verify `turnDisplacement` with `narrowing = false` equals `-z * sin t` to tolerance 0,
      // and a mutant keeping `u * (cos t - 1)` disagrees by `|u * (cos t - 1)|`.
      const dispRad = (18 * Math.PI) / 180;
      const dispGot = turnDisplacement(40, 25, dispRad, false);
      const dispWant = -25 * Math.sin(dispRad);
      const dispMutant = turnDisplacement(40, 25, dispRad, true);
      if (dispGot !== dispWant) tc08Probes.push(`turnDisplacement(40, 25, 18°, false) returned ${dispGot}, wanted ${dispWant}`);
      if (dispMutant === dispWant) tc08Probes.push('planted narrowing=true mutant agreed with narrowing=false on u=40');
      let mixedDomeRefusal: string | null = null;
      try {
        ceilingRig('dome', sheet, {
          ...CONTOUR_MOTION,
          animations: {
            turn_b: {
              duration: 1,
              tracks: [],
              deform: [{ slot: 'blob', attachment: 'blob', keys: [{ t: 1, transform: { kind: 'yaw', depth: true, degrees: 5 } }] }],
            },
            turn_a: {
              duration: 1,
              tracks: [],
              deform: [{ slot: 'blob', attachment: 'blob', keys: [{ t: 1, transform: { kind: 'yaw', depth: true, degrees: 5, narrowing: false } }] }],
            },
          },
        });
      } catch (err) {
        mixedDomeRefusal = (err as Error).message;
      }
      if (
        mixedDomeRefusal === null ||
        !/deform default\/blob\/blob keys "yaw" with narrowing=false in animation "turn_a" and with narrowing=true in animation "turn_b"/.test(
          mixedDomeRefusal,
        )
      ) {
        tc08Probes.push(`mixed narrowing across animations on default/blob/blob refusal was ${JSON.stringify(mixedDomeRefusal)}`);
      }
      const tc08Held = tc08Probes.length === 0;
      say(
        'TC08_NARROWING_FALSE_RECOMPUTES_THE_CEILING_AS_ASIN_AND_MATCHES_A39',
        tc08Held,
        probeDetail(
          tc08Held,
          tc08Probes,
          `4/4 asin ceiling(s) strictly above atan and held by A39 at ±${NUDGE}° (${tc08Verdicts.join('; ')}); ` +
            `turnDisplacement(40, 25, 18°, false) = ${dispGot.toFixed(6)} (diff ${Math.abs(dispGot - dispWant)}, mutant diff ${Math.abs(dispMutant - dispWant).toFixed(6)})`,
        ),
        'issue #1584: without the u·(cos t − 1) term the deformed area is A₀ − A_axis·sin t, so a ceiling left on ' +
          'atan(|A₀ / A_axis|) would report a lower angle than the one A39 actually refuses at',
      );
    }
  }

  // --- the lattice, generated instead of hand-numbered (issue #382) --------
  //
  // The `grid` generator exists because this topology was being written by
  // hand, and its correctness is the least visible in the format: Spine's
  // `hull` is a COUNT, so a perimeter that is not listed first and in walk
  // order makes the loader read interior vertices as the outline. GR01 is the
  // control that matters — the generator has to reproduce the shipped
  // hand-written grid EXACTLY, or it is not a replacement for it.
  {
    const shipped = join(ROOT, 'gallery/portrait/rig.json');
    if (!existsSync(shipped)) {
      say('GR01_THE_GENERATOR_REPRODUCES_THE_SHIPPED_HAND_WRITTEN_GRID', false, `${shipped} is missing`, 'the shipped grid is the reference this generator replaces');
    } else {
      interface AuthoredMesh { uvs: number[]; triangles: number[]; width: number; height: number }
      const head = (
        JSON.parse(readFileSync(shipped, 'utf8')) as {
          skins: { default: { head: { head: AuthoredMesh } } };
        }
      ).skins.default.head.head;
      const axis = (offset: number): number[] =>
        [...new Set(Array.from({ length: head.uvs.length / 2 }, (_, i) => head.uvs[i * 2 + offset]))].sort((a, b) => a - b);
      const built = buildGridMesh({ size: [head.width, head.height], us: axis(0), vs: axis(1) });
      // uvs to the six decimals the emitter writes; triangles exactly, because
      // an index list that differs at all is a different mesh.
      const uvGap = built.uvs.reduce((m, u, i) => Math.max(m, Math.abs(u - head.uvs[i])), 0);
      const sameTris = built.triangles.length === head.triangles.length && built.triangles.every((t, i) => t === head.triangles[i]);
      const ok = built.uvs.length === head.uvs.length && sameTris && uvGap < 2e-4;
      say(
        'GR01_THE_GENERATOR_REPRODUCES_THE_SHIPPED_HAND_WRITTEN_GRID',
        ok,
        ok
          ? `${built.uvs.length / 2} vertices and ${built.triangles.length / 3} triangles identical to gallery/portrait's ` +
            `authored head mesh (worst uv gap ${uvGap.toExponential(1)}), hull ${built.hullVertices}, from its own five ` +
            `column positions [${axis(0).map((u) => u.toFixed(4)).join(', ')}]`
          : `vertices ${built.uvs.length / 2} vs ${head.uvs.length / 2}, triangles equal: ${sameTris}, worst uv gap ${uvGap}`,
        'the shipped grid was a person\'s arithmetic on the one topology whose correctness is least visible; a generator that does not reproduce it is not a replacement for it',
      );
    }
  }

  const gridBuild = buildContourRig({
    type: 'mesh',
    image: 'blob.png',
    generator: { kind: 'grid', cols: 5, rows: 4 },
  });
  {
    const { mesh } = loadedContourMesh(gridBuild);
    // Read back through spine-core: the hull the loader sees, and the fact that
    // every vertex of it is pinned to the slot bone at weight 1 — which is what
    // A21 measures and what makes the lattice geometry rather than an authority
    // split. `hullLength` is in floats, hence the halving.
    const hull = mesh.hullLength / 2;
    const perimeter = 2 * (5 + 4) - 4;
    const pts = contourPointsOf(mesh);
    const faults = triangleFaults(pts, mesh.triangles);
    // ⚠️ Absolute winding, asserted here and not left to `triangleFaults`.
    // That helper checks the triangles agree with EACH OTHER, and a lattice
    // built inside out agrees with itself perfectly — flipping every triangle
    // left it silent (measured: the mutant passed this case until this line
    // existed). uvs are y-DOWN, Spine world is y-up, so the winding the format
    // wants comes out as a NEGATIVE shoelace area in uv space.
    let wrongWay = 0;
    for (let t = 0; t < mesh.triangles.length; t += 3) {
      const [a, b, c] = [mesh.triangles[t], mesh.triangles[t + 1], mesh.triangles[t + 2]];
      const area = signedArea([pts[a], pts[b], pts[c]]);
      if (area >= 0) wrongWay++;
    }
    say(
      'GR02_AN_EVEN_LATTICE_LOADS_WITH_ITS_PERIMETER_AS_THE_HULL_AND_ITS_FACES_THE_RIGHT_WAY_OUT',
      hull === perimeter && faults.length === 0 && wrongWay === 0 && mesh.triangles.length / 3 === 2 * 4 * 3,
      `5x4 lattice: hull ${hull} (perimeter is ${perimeter}), ${mesh.triangles.length / 3} triangles, ` +
        `${wrongWay} wound the wrong way, ${faults.length === 0 ? 'well formed' : faults.join('; ')}`,
      'Spine reads `hull` as a COUNT of leading vertices, so a perimeter listed anywhere but first turns interior vertices into the outline with no error — and a uniformly inverted winding is self-consistent, so it needs an absolute check rather than a comparison',
    );
  }

  const gridRefusals: Array<[string, string | null, string]> = [
    [
      'positions and a count, which are two answers to one question',
      contourRefusal({ type: 'mesh', image: 'blob.png', generator: { kind: 'grid', us: [0, 1], vs: [0, 1], cols: 3 } }),
      'two answers to where the columns go',
    ],
    [
      'neither positions nor a count',
      contourRefusal({ type: 'mesh', image: 'blob.png', generator: { kind: 'grid' } }),
      'A lattice is not a default',
    ],
    [
      'one axis stated and not the other',
      contourRefusal({ type: 'mesh', image: 'blob.png', generator: { kind: 'grid', us: [0, 0.5, 1] } }),
      'a lattice needs both axes',
    ],
    [
      'positions that do not ascend',
      contourRefusal({ type: 'mesh', image: 'blob.png', generator: { kind: 'grid', us: [0, 0.6, 0.6, 1], vs: [0, 1] } }),
      'is not ascending',
    ],
    [
      'a position outside the window',
      contourRefusal({ type: 'mesh', image: 'blob.png', generator: { kind: 'grid', us: [0, 1.4], vs: [0, 1] } }),
      'fractions of the part window',
    ],
    [
      'a single column, which is a line and not a lattice',
      contourRefusal({ type: 'mesh', image: 'blob.png', generator: { kind: 'grid', cols: 1, rows: 4 } }),
      'a whole number of at least 2',
    ],
    [
      'no image, so no window to lay the lattice over',
      contourRefusal({ type: 'mesh', generator: { kind: 'grid', cols: 3, rows: 3 } }),
      'needs an "image"',
    ],
    [
      'a depth sheet the lattice reaches past — named as a GRID, not as a contour',
      contourRefusal(
        {
          type: 'mesh',
          image: 'blob.png',
          generator: { kind: 'grid', cols: 5, rows: 5, depth: { image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE } },
        },
        { depth: { kind: 'tight' } },
      ),
      'A grid spans the whole part window',
    ],
  ];
  const gridMissed = gridRefusals.filter(([, got, want]) => got === null || !got.includes(want));
  say(
    'GR03_THE_EIGHT_WAYS_TO_ASK_FOR_A_LATTICE_THAT_CANNOT_EXIST_ARE_REFUSED_BY_NAME',
    gridMissed.length === 0,
    gridMissed.length === 0
      ? gridRefusals.map(([label]) => label).join('; ')
      : gridMissed
          .map(([label, got, want]) => `${label}: expected "${want}", got ${got === null ? 'a clean compile' : got}`)
          .join(' | '),
    'the last of these is the one a shared message would get wrong: a grid runs out of sheet at the window corners and a contour at the silhouette, and an author sent to the wrong fix is worse off than one sent nowhere',
  );

  // --- the mesh evaluates the same model the pixels do (issue #382 step 3) --
  //
  // The cross-check the issue asks for, as arithmetic rather than as a picture.
  // A consumer that renders a depth sheet in a shader displaces every PIXEL by
  // its own depth; rigc displaces VERTICES and interpolates across triangles.
  // Two evaluations of one model, and the question is whether the second is
  // approaching the first.
  //
  // ⚠️ Both sides read the same sheet through the same sampler, deliberately —
  // DP01–DP03 are what hold the sampler honest, and a comparison whose two
  // sides disagreed about the depth would measure the wrong thing. What differs
  // is the interpolation, which is the whole approximation a mesh IS.
  //
  // ⭐ So the claim is CONVERGENCE, not agreement. It has to be: at a coarse
  // lattice the wrong model reads BETTER than the right one (measured below),
  // so no single reading can tell them apart.
  {
    const D = 128;
    const R = D / 2 - 2;
    // A dome, because a ramp would be reproduced exactly by any lattice and
    // prove nothing: piecewise-linear interpolation is exact on a linear field.
    // A hemisphere is the shape FACE §1's cylinder is a one-dimensional guess at.
    const level = new Uint8Array(D * D);
    const alpha = new Uint8Array(D * D);
    for (let y = 0; y < D; y++) {
      for (let x = 0; x < D; x++) {
        const dx = (x + 0.5 - D / 2) / R;
        const dy = (y + 0.5 - D / 2) / R;
        const r2 = dx * dx + dy * dy;
        if (r2 > 1) continue;
        level[y * D + x] = Math.round(Math.sqrt(1 - r2) * 255);
        alpha[y * D + x] = 255;
      }
    }
    const map = { width: D, height: D, level };
    const zScale = 60;
    const degrees = 18;
    const sizes = [3, 5, 9, 17, 33];
    const good: FieldAgreement[] = [];
    const bad: FieldAgreement[] = [];
    for (const n of sizes) {
      const ticks = Array.from({ length: n }, (_, i) => i / (n - 1));
      const g = buildGridMesh({ size: [D, D], us: ticks, vs: ticks });
      const base = {
        map,
        near: 'white' as const,
        tone: DEPTH_TONE_IDENTITY,
        zScale,
        alpha,
        threshold: 1,
        points: g.points,
        triangles: g.triangles,
        degrees,
        about: D / 2,
      };
      good.push(compareTurnFields(base));
      // The negative control: the SAME lattice at the SAME angle, with z taken
      // from a cylinder of radius R instead of from the sheet. This is the
      // model `yaw` had before #382, evaluated against the surface the art
      // actually has.
      const cylinder = g.points.map(([x]) => {
        const u = x - D / 2;
        const q = R * R - u * u;
        return q > 0 ? Math.sqrt(q) * (zScale / R) : 0;
      });
      bad.push(compareTurnFields({ ...base, vertexDepths: cylinder }));
    }
    const fell = good.every((a, i) => i === 0 || a.mean < good[i - 1].mean);
    const meanDrop = good[0].mean / good[good.length - 1].mean;
    const worstDrop = good[0].worst / good[good.length - 1].worst;
    say(
      'CS01_REFINING_THE_LATTICE_CONVERGES_ON_THE_PER_PIXEL_MODEL',
      fell && meanDrop > 20 && worstDrop > 3 && good[0].skipped === 0,
      `${sizes.map((n, i) => `${n}x${n} mean ${good[i].mean.toFixed(4)}`).join(', ')} — mean falls ${meanDrop.toFixed(1)}x, ` +
        `worst ${good[0].worst.toFixed(2)} -> ${good[good.length - 1].worst.toFixed(2)} (${worstDrop.toFixed(1)}x)`,
      'the worst case converges more slowly than the mean and is expected to: the dome\'s rim has an unbounded depth gradient, so the largest error stays pinned there whatever the lattice does. The mean is the figure that says the mesh is approaching the model',
    );
    const badLast = bad[bad.length - 1];
    const badFirst = bad[0];
    say(
      'CS02_A_MESH_EVALUATING_A_DIFFERENT_MODEL_DOES_NOT_CONVERGE',
      badLast.mean > badFirst.mean / 2 && badLast.mean > good[good.length - 1].mean * 10,
      `cylinder z on the same lattices: ${sizes.map((n, i) => `${n}x${n} ${bad[i].mean.toFixed(4)}`).join(', ')} — ` +
        `settles at ${badLast.mean.toFixed(3)}px while the depth-read mesh reaches ${good[good.length - 1].mean.toFixed(4)}px`,
      'without this, CS01 says only that a fine mesh has small errors — which a fine mesh of the WRONG surface also has, up to a point it never passes',
    );
    say(
      'CS03_AT_A_COARSE_LATTICE_THE_WRONG_MODEL_READS_BETTER_THAN_THE_RIGHT_ONE',
      bad[0].mean < good[0].mean,
      `3x3: cylinder ${bad[0].mean.toFixed(3)}px vs depth ${good[0].mean.toFixed(3)}px — the wrong surface wins by ` +
        `${(good[0].mean - bad[0].mean).toFixed(3)}px, and only refinement separates them`,
      'this is why the claim above is convergence and not agreement: one reading at one density cannot tell the two models apart, and would have picked the wrong one here',
    );
  }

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

  // --- issue #277: an authored mesh is measured against its art too ---------
  //
  // 🚨 The point is the PAIR. One case measuring 90% would only say the number
  // exists; two cases over the same disc, differing only in where the rim sits,
  // say the number tracks the geometry — and the clipping one is the shape that
  // was green. Both build and gate green: a coverage figure on authored geometry
  // is a report and not a bar (#44's rule — rigc did not draw it), so the case
  // that clips has to still compile, and what changes is that the report says so.
  const fanFor = (rim: number): ContourBuild =>
    buildContourRig(fanMeshAttachment(rim, FAN_SIZE), {
      art: discArt(FAN_ART_R, FAN_SIZE),
      width: FAN_SIZE,
      height: FAN_SIZE,
      // No budget declared, on purpose: an authored mesh is exempt from the
      // generator refusal, and the pair would not compile at all if it were not.
      invariants: null,
    });
  const clipsItsArt = fanFor(FAN_ART_R);
  const coversItsArt = fanFor(FAN_RIM_COVERING);
  const clipsMesh = clipsItsArt.result.meshes[0];
  const coversMesh = coversItsArt.result.meshes[0];
  const gateFan = (fan: ContourBuild): ReturnType<typeof validate> =>
    validate({
      skeletonText: fan.result.skeletonText,
      atlasText: fan.result.atlasText,
      atlasDir: fan.opts.outDir,
      declaredDurations: fan.result.declaredDurations,
      modelText: threadedModel(fan.result, fan.result.atlasText),
      rig: fan.result.rig,
      profile: 'spine',
    });
  const clipsGate = gateFan(clipsItsArt);
  // `2√2 / π` is the octagon-in-its-own-circumcircle share, which is what a rim
  // exactly on the silhouette measures. Bounded on both sides so the case fails
  // if the measurement stops being a measurement of that.
  const octagonShare = (2 * Math.SQRT2) / Math.PI;
  // Bound once so the probe row states the same tolerance the check applies.
  const octagonTolerance = 0.01;
  // ⚠️ Only the "is a coverage reported at all" terms picked the branch, so every
  // other term reached the reader through the sentence written for the run where
  // they all held — including "still gates green", which a planted gate failure
  // measurably made this print under its own FAIL (#498).
  const coverageProbes = [
    ...(clipsMesh?.kind === 'authored'
      ? []
      : [`the rim-${FAN_ART_R} mesh reads kind "${clipsMesh?.kind ?? 'no mesh at all'}" where authored geometry reads ` +
          '"authored", so the generator rules would be measuring it instead']),
    ...(coversMesh?.kind === 'authored'
      ? []
      : [`the rim-${FAN_RIM_COVERING} mesh reads kind "${coversMesh?.kind ?? 'no mesh at all'}" where authored ` +
          'geometry reads "authored"']),
    ...(clipsMesh?.coverage === undefined
      ? [`the rim-${FAN_ART_R} mesh reports no coverage at all, so there is no share to hold to anything`]
      : [
          ...(clipsMesh.coverage < CONTOUR_MIN_COVERAGE
            ? []
            : [`rim ${FAN_ART_R} covers ${(clipsMesh.coverage * 100).toFixed(2)}% and a contour of the same art is ` +
                `refused under ${(CONTOUR_MIN_COVERAGE * 100).toFixed(1)}%, so this is no longer the clipping half ` +
                'of the pair']),
          ...(Math.abs(clipsMesh.coverage - octagonShare) < octagonTolerance
            ? []
            : [`rim ${FAN_ART_R} covers ${(clipsMesh.coverage * 100).toFixed(2)}% against the octagon share of ` +
                `${(octagonShare * 100).toFixed(2)}%, further off than the ` +
                `${(octagonTolerance * 100).toFixed(2)} point(s) this holds it to — the measurement has stopped ` +
                'being a measurement of that share']),
        ]),
    ...(coversMesh?.coverage === undefined
      ? [`the rim-${FAN_RIM_COVERING} mesh reports no coverage at all`]
      : coversMesh.coverage >= 0.9999
        ? []
        : [`rim ${FAN_RIM_COVERING} covers ${(coversMesh.coverage * 100).toFixed(2)}% where a rim outside the ` +
            'silhouette covers all of its art']),
    ...firstFew(
      clipsGate.failures.map(
        (f) => `the clipping mesh does NOT gate green: ${f.assertion}: ${f.detail}`,
      ),
      'failure(s)',
    ),
  ];
  const coverageHeld = coverageProbes.length === 0;
  say(
    'CT08_AN_AUTHORED_MESH_REPORTS_THE_SHARE_OF_ITS_ART_IT_COVERS',
    coverageHeld,
    probeDetail(
      coverageHeld,
      coverageProbes,
      `rim ${FAN_ART_R} (on the silhouette of a radius-${FAN_ART_R} disc) covers ` +
        `${((clipsMesh?.coverage ?? 0) * 100).toFixed(2)}% of the art against an octagon share of ` +
        `${(octagonShare * 100).toFixed(2)}%, under the ${(CONTOUR_MIN_COVERAGE * 100).toFixed(1)}% a contour of ` +
        `the same art is refused at; rim ${FAN_RIM_COVERING} covers ${((coversMesh?.coverage ?? 0) * 100).toFixed(2)}% ` +
        `— and the clipping one still gates green over ${clipsGate.passed.length} assertions, because the figure ` +
        'is a report and not a bar',
    ),
    'issue #277: a contour that clipped its art was refused by name and the same geometry authored printed nothing ' +
      'at all — 5.7% of a drawing was not going to be drawn and 18 assertions passed',
  );
  // The mesh itself is bound, not the comparison over it: the sentence beside
  // the verdict used to be the verdict written out in English, so on the run it
  // exists for it said the mesh reported no coverage while holding a number.
  const noImageMesh = (() => {
    const noImage = { ...fanMeshAttachment(FAN_ART_R, FAN_SIZE) };
    delete noImage.image;
    const built = buildContourRig(noImage, {
      art: discArt(FAN_ART_R, FAN_SIZE),
      width: FAN_SIZE,
      height: FAN_SIZE,
      invariants: null,
    });
    return built.result.meshes[0];
  })();
  say(
    'CT09_A_MESH_WITH_NO_IMAGE_TO_MEASURE_AGAINST_REPORTS_NOTHING',
    noImageMesh?.coverage === undefined && noImageMesh?.kind === 'authored',
    noImageMesh === undefined
      ? 'the same fan with no `image` produced no mesh at all, so there is nothing here that could report coverage'
      : `the same fan with no \`image\` compiles to a mesh of kind "${noImageMesh.kind}" whose coverage reads ` +
        `${noImageMesh.coverage === undefined ? 'nothing at all' : String(noImageMesh.coverage)}`,
    'coverage is a measurement between the triangles and a named PNG; with no PNG there is nothing to compare, and ' +
      'inventing a denominator would report a percentage of nothing',
  );

  // --- CT15: every generator emits counter-clockwise in Spine world (#1236) --
  //
  // ⭐ Read where the format reads it: spine-core's posed world vertices at the
  // setup pose, y up — the frame A39 and the renderer draw in. Not uv space and
  // not the module's own points, because the defect this exists for was a
  // comment that derived the winding from the y flip and was never measured:
  // `contour` and `ring` emitted every triangle clockwise in Spine world while
  // `MeshGeometry.triangles` promised the opposite, and every winding check in
  // this suite compared triangles with EACH OTHER (`triangleFaults`), which a
  // uniformly inverted mesh passes. GR02 held the grid alone to the absolute
  // sign. An authored mesh is in the row because rigc emits the author's
  // triples as written: the fan is authored counter-clockwise, and what is
  // measured is that compile keeps it so.
  {
    const segProbe = segmentsFixture();
    const segOpts: Options = { rigPath: segProbe.rigPath, motionPath: segProbe.motionPath, outDir: join(segProbe.dir, 'ct15'), imagesDir: segProbe.imagesDir };
    const segBuild: ContourBuild = { dir: segProbe.dir, opts: segOpts, artPath: '', result: compile(segOpts) };
    const windingBuilds: Array<{ kind: string; build: ContourBuild; slot: string }> = [
      { kind: 'contour', build, slot: 'blob' },
      { kind: 'segments', build: segBuild, slot: 'cloth' },
      { kind: 'grid', build: gridBuild, slot: 'blob' },
      { kind: 'ring', build: ring, slot: 'blob' },
      { kind: 'ribbon', build: ribbon, slot: 'blob' },
      { kind: 'authored', build: coversItsArt, slot: 'blob' },
    ];
    /** Clockwise triangles of one slot's mesh in spine-core's setup-pose world, y up — first index and count. */
    const clockwiseInWorld = (skeletonText: string, b: ContourBuild, slot: string): { triangles: number; clockwise: number; first: number } | string => {
      const frame = sampleSetupPose(posableFromText(skeletonText, b.result.atlasText, b.opts.outDir).data)[0];
      const piece = frame.pieces.find((p) => p.slot === slot);
      if (piece === undefined || piece.kind !== 'mesh') return `slot "${slot}" draws ${piece === undefined ? 'nothing' : `a ${piece.kind}`} at the setup pose`;
      const w = piece.world;
      const t = piece.triangles;
      let clockwise = 0;
      let first = -1;
      for (let i = 0; i + 2 < t.length; i += 3) {
        const [a, b2, c] = [t[i] * 2, t[i + 1] * 2, t[i + 2] * 2];
        const twice = (w[b2] - w[a]) * (w[c + 1] - w[a + 1]) - (w[c] - w[a]) * (w[b2 + 1] - w[a + 1]);
        if (twice < 0) {
          clockwise++;
          if (first === -1) first = i / 3;
        }
      }
      return { triangles: t.length / 3, clockwise, first };
    };
    const verdict = (kind: string, skeletonText: string, b: ContourBuild, slot: string): string | null => {
      const m = clockwiseInWorld(skeletonText, b, slot);
      if (typeof m === 'string') return `${kind}: ${m}`;
      return m.clockwise === 0 ? null : `${kind}: ${m.clockwise} of ${m.triangles} triangle(s) clockwise in Spine world, the first triangle ${m.first}`;
    };
    const probes: string[] = [];
    const counts: string[] = [];
    for (const { kind, build: b, slot } of windingBuilds) {
      const v = verdict(kind, b.result.skeletonText, b, slot);
      if (v !== null) probes.push(v);
      const m = clockwiseInWorld(b.result.skeletonText, b, slot);
      if (typeof m !== 'string') counts.push(`${kind} ${m.triangles}`);
    }
    // The plant: the generator with its swap removed — forged on the emitted
    // skeleton, each triangle's last two corners swapped back, which is the
    // bytes `contour` and `ring` emitted before #1236. The module is not edited.
    const unswapped = (b: ContourBuild, slot: string): string => {
      const doc = JSON.parse(b.result.skeletonText) as { skins: Array<{ attachments: Record<string, Record<string, { triangles?: number[] }>> }> };
      for (const skin of doc.skins) {
        for (const att of Object.values(skin.attachments[slot] ?? {})) {
          const t = att.triangles;
          if (t === undefined) continue;
          for (let i = 0; i + 2 < t.length; i += 3) [t[i + 1], t[i + 2]] = [t[i + 2], t[i + 1]];
        }
      }
      return JSON.stringify(doc);
    };
    const plants: string[] = [];
    for (const { kind, build: b, slot } of windingBuilds.filter((x) => x.kind === 'contour' || x.kind === 'ring')) {
      const named = verdict(kind, unswapped(b, slot), b, slot);
      if (named === null || !named.startsWith(`${kind}: `) || !named.endsWith('the first triangle 0')) probes.push(`the ${kind} plant with its swap removed reads ${named ?? 'counter-clockwise'}, not clockwise naming ${kind} and triangle 0`);
      else plants.push(named);
    }
    const held = probes.length === 0;
    say(
      'CT15_EVERY_GENERATOR_EMITS_EVERY_TRIANGLE_COUNTER_CLOCKWISE_IN_SPINE_WORLD',
      held,
      probeDetail(
        held,
        probes,
        `every triangle counter-clockwise in spine-core's setup-pose world (${counts.join(', ')} triangles); with the swap removed the plant reads ${plants.join('; ')}`,
      ),
      'MeshGeometry.triangles promises counter-clockwise in Spine world and measureMeshQuality holds MQ_ORIENTATION at 0 against it; a generator that winds the other way is self-consistent, so only an absolute sign read where the format reads it can see it (#1236)',
    );
  }

  // --- issue #274: the refusal names the field that fixes it ----------------
  //
  // The refusal itself is deliberate and stays: geometry rigc BUILT is geometry
  // it will not ship unmeasured, and `A13_MESH_BUDGET` has nothing to measure a
  // generated mesh against until the rig declares a budget. What was wrong is
  // that it was the first thing to happen to the first stranger who copied
  // AUTHORING §3.4's own worked example, and the message named no remedy — while
  // three places a reader checks (§3.4's example, §3.7's "optional", §5.2's
  // "SKIP when the rig declares neither") all read as "you do not need this".
  const noBudget = contourRefusal(CONTOUR_ATTACHMENT, { invariants: null });
  say(
    'CT10_A_GENERATOR_WITH_NO_DECLARED_BUDGET_IS_REFUSED_BY_THE_FIELD_THAT_FIXES_IT',
    noBudget !== null &&
      noBudget.includes('allows 0') &&
      noBudget.includes('`invariants.meshSlots`') &&
      noBudget.includes('"meshTriangles"') &&
      noBudget.includes('Authored geometry is exempt'),
    noBudget === null
      ? 'a contour generator under a rig that declares no `invariants.meshSlots` compiled'
      : `refused with: ${noBudget}`,
    'issue #274: `1 mesh slot(s) emitted but the rig "hello" allows 0` named the count, the rig and the number 0, ' +
      'and not one of the three was the thing to change',
  );

  // --- DP08–DP09: the depth sheet's grid on a `scale:` page, and off one (#762)
  //
  // PKR57–PKR59 hold what a `scale:` page reads; these hold the two refusals
  // the sheet's grid decides. A sheet cut to the art on a `scale:` page is
  // refused for the vertices it misses, and names the pixel of the sheet it
  // missed at — which is the same pixel the declared-size page names, because
  // the lattice sits at the same fraction of the window on both. And off a
  // `scale:` page the size refusal is the sentence it always was.
  {
    const packs = halvedMeshPacks();
    if (typeof packs === 'string') {
      console.log(`  SKIP  the sheet-grid refusal cases (DP08, DP09) did not run: ${packs}.`);
    } else {
      const refusalOn = (rig: string, images: string, atlasIn: string | null): string | null => {
        try {
          compile({
            rigPath: rig,
            motionPath: packs.motionPath,
            outDir: join(packs.dir, 'depth-grid'),
            imagesDir: images,
            ...(atlasIn === null ? {} : { atlasInPath: atlasIn }),
          });
          return null;
        } catch (err) {
          return err instanceof Error ? err.message : String(err);
        }
      };
      // DP08 — the coverage refusal names the sheet's pixel, the declared-size page's pixel.
      const onDeclared = refusalOn(packs.rigs.tightSheet, packs.parts, packs.declared);
      const onScaled = refusalOn(packs.rigs.tightSheet, packs.parts, packs.honest);
      const declaredAt = onDeclared === null ? null : /does not cover (\d+) of the mesh's (\d+) vertices — the first is vertex (\d+) at \(([^)]*)\)\./.exec(onDeclared);
      const scaledAt =
        onScaled === null
          ? null
          : /does not cover (\d+) of the mesh's (\d+) vertices — the first is vertex (\d+) at \(([^)]*)\) in the page's texels, pixel \(([^)]*)\) of the drawing-sized sheet\./.exec(onScaled);
      const coverProbes = [
        ...(declaredAt === null ? [`the declared-size page does not refuse the tight sheet by coverage: ${String(onDeclared).slice(0, 200)}`] : []),
        ...(scaledAt === null ? [`the \`scale: ${packs.ratio}\` page does not refuse it by coverage at a named sheet pixel: ${String(onScaled).slice(0, 260)}`] : []),
        ...(declaredAt !== null && scaledAt !== null && declaredAt.slice(1, 4).join() !== scaledAt.slice(1, 4).join()
          ? [`the two pages miss different vertices: ${declaredAt.slice(1, 4).join('/')} against ${scaledAt.slice(1, 4).join('/')}`]
          : []),
        ...(declaredAt !== null && scaledAt !== null && declaredAt[4] !== scaledAt[5]
          ? [`the \`scale:\` page names sheet pixel (${scaledAt[5]}) where the declared-size page's vertex is at (${declaredAt[4]})`]
          : []),
      ];
      const coverHeld = coverProbes.length === 0;
      say(
        'DP08_A_SHEET_CUT_TO_THE_ART_ON_A_SCALE_PAGE_IS_REFUSED_AT_THE_SHEET_PIXEL_THE_DECLARED_PAGE_NAMES',
        coverHeld,
        probeDetail(
          coverHeld,
          coverProbes,
          `both pages refuse ${declaredAt?.[1] ?? '?'} of ${declaredAt?.[2] ?? '?'} vertices, first vertex ` +
            `${declaredAt?.[3] ?? '?'}: at (${declaredAt?.[4] ?? '?'}) on the declared-size page, and at ` +
            `(${scaledAt?.[4] ?? '?'}) texels = sheet pixel (${scaledAt?.[5] ?? '?'}) on \`scale: ${packs.ratio}\``,
        ),
        'the coverage footprint is taken on the sheet at the drawing\'s position, so a vertex the sheet misses is ' +
          'missed at a pixel of the file the author made — and a position quoted in the page\'s texels alone would ' +
          'send them to the wrong pixel of it',
      );

      // DP09 — a route with no `scale:` keeps the sentence it had, word for word.
      const loose = refusalOn(packs.rigs.texelSheet, packs.parts, null);
      const declared = refusalOn(packs.rigs.texelSheet, packs.parts, packs.declared);
      const sheet = readPngInfo(join(packs.parts, 'lattice_texels.png'));
      const part = readPngInfo(join(packs.parts, 'lattice.png'));
      const sentence =
        `the depth map "lattice_texels.png" is ${sheet.width}x${sheet.height} and the part is ${part.width}x${part.height}. ` +
        "It is sampled in the part's own pixel grid, so the two are the same size — resample the sheet, or point at the " +
        'one that was made for this part.';
      const plainProbes = [
        ...[
          ['the loose parts', loose],
          ['the declared-size page', declared],
        ].flatMap(([label, got]) =>
          got !== null && got.endsWith(`: ${sentence}`) ? [] : [`${label} refused with ${JSON.stringify(String(got).slice(0, 260))}`],
        ),
      ];
      const plainHeld = plainProbes.length === 0;
      say(
        'DP09_OFF_A_SCALE_PAGE_THE_SHEET_SIZE_REFUSAL_IS_THE_SENTENCE_IT_WAS',
        plainHeld,
        probeDetail(plainHeld, plainProbes, `both routes refuse with: ${sentence}`),
        'the scale clause is for the one route where the part has two grids; on the loose parts and on a page at ' +
          'scale 1 the texels are the drawing, and a sentence about a ratio of 1 would be a sentence about nothing',
      );
    }
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }

  // --- CT11–CT13: a contour's margin and tolerance on a `scale:` page (#779)
  //
  // The two distances are the drawing's pixels, and on a `scale:` page the
  // trace runs on texels, so they are applied as `value × scale` of them — the
  // scale the header states. A finer page then traces the declared page's
  // outline; a coarser one traces its own texels at the converted figures; and
  // off a `scale:` page the refusals are the sentences they always were.
  {
    const packs = halvedMeshPacks();
    if (typeof packs === 'string') {
      console.log(`  SKIP  the traced-grid cases (CT11, CT12, CT13) did not run: ${packs}.`);
    } else {
      const outcome = (result: CompileResult | string): string =>
        typeof result === 'string' ? `REFUSED: ${result.slice(0, 220)}` : `${result.meshes[0]?.vertices ?? '?'} vertices`;

      // CT11 — the finer page: the declared page's outline, and the same count under the same maxVertices.
      const declared = compileHalvedMesh(packs, packs.rigs.traced, packs.parts, packs.declared);
      const fine = compileHalvedMesh(packs, packs.rigs.traced, packs.parts, packs.twice);
      const declaredOutline = typeof declared === 'string' ? null : emittedOutline(declared, 'blob');
      const fineOutline = typeof fine === 'string' ? null : emittedOutline(fine, 'blob');
      // The coarser of the two grids is the declared page's, whose cell is one pixel of the drawing; the finer
      // page's texel is `ratio` of one.
      const fineStep = Math.max(1, packs.ratio);
      const fineApart = declaredOutline === null || fineOutline === null ? null : outlineHausdorff(declaredOutline.points, fineOutline.points, fineStep);
      const fineProbes = [
        ...(typeof declared === 'string' ? [`the declared-size page does not build the contour: ${declared.slice(0, 200)}`] : []),
        ...(typeof fine === 'string' ? [`the \`scale: ${1 / packs.ratio}\` page does not build the spec the declared page accepts: ${fine.slice(0, 220)}`] : []),
        ...(typeof declared !== 'string' && typeof fine !== 'string' && declared.meshes[0]?.vertices !== fine.meshes[0]?.vertices
          ? [`the \`scale: ${1 / packs.ratio}\` page traces ${outcome(fine)} where the declared page traces ${outcome(declared)}`]
          : []),
        ...(fineApart !== null && fineApart > fineStep
          ? [`the two outlines are ${fineApart.toFixed(2)}px apart, past the ${fineStep}px of the coarser grid's step`]
          : []),
        ...(typeof declared !== 'string' && typeof fine !== 'string' && fineApart === null ? ['an emitted contour carries no outline to compare'] : []),
      ];
      const fineHeld = fineProbes.length === 0;
      say(
        'CT11_ON_A_FINER_SCALE_PAGE_A_CONTOUR_TRACES_THE_DECLARED_PAGES_OUTLINE',
        fineHeld,
        probeDetail(
          fineHeld,
          fineProbes,
          `the declared-size page traces ${outcome(declared)} and the \`scale: ${1 / packs.ratio}\` page ${outcome(fine)}, ` +
            `the emitted outlines ${fineApart?.toFixed(2) ?? '?'}px apart in the drawing's pixels (the coarser grid's step ` +
            `is ${fineStep}px); reaching ${typeof declared === 'string' ? '?' : (declared.meshes[0]?.overshoot ?? NaN).toFixed(2)}px ` +
            `past the art against ${typeof fine === 'string' ? '?' : (fine.meshes[0]?.overshoot ?? NaN).toFixed(2)}px`,
        ),
        'on the branch point the margin and tolerance were applied in the page\'s texels, so on a page twice as fine ' +
          'the same spec asked for half the smoothing and was refused: "simplified to 66 vertices at tolerance 1.5, past ' +
          'the 48 this mesh allows", for a drawing the declared page traces in 15',
      );

      // CT12 — the coarser page: its own texels, traced at the spec's distances times the scale.
      const coarse = compileHalvedMesh(packs, packs.rigs.coarseTraced, packs.parts, packs.honest);
      const texels = compileHalvedMesh(packs, packs.rigs.traced, packs.halfParts, null);
      const coarseDeclared = compileHalvedMesh(packs, packs.rigs.coarseTraced, packs.parts, packs.declared);
      const coarseOutline = typeof coarse === 'string' ? null : emittedOutline(coarse, 'blob');
      const texelOutline = typeof texels === 'string' ? null : emittedOutline(texels, 'blob');
      const coarseDeclaredOutline = typeof coarseDeclared === 'string' ? null : emittedOutline(coarseDeclared, 'blob');
      const coarseStep = 1 / packs.ratio;
      const coarseApart =
        coarseOutline === null || coarseDeclaredOutline === null ? null : outlineHausdorff(coarseOutline.points, coarseDeclaredOutline.points, coarseStep);
      const coarseProbes = [
        ...[
          [`the \`scale: ${packs.ratio}\` page`, coarse],
          ['the half page\'s texels handed over loose', texels],
          ['the declared-size page', coarseDeclared],
        ].flatMap(([label, got]) => (typeof got === 'string' ? [`${String(label)} does not build its contour: ${got.slice(0, 200)}`] : [])),
        ...(coarseOutline !== null && texelOutline !== null && JSON.stringify(coarseOutline.uvs) !== JSON.stringify(texelOutline.uvs)
          ? [
              `the \`scale: ${packs.ratio}\` page traces ${outcome(coarse)} with uvs unlike the ${outcome(texels)} its own ` +
                'texels trace at the converted distances',
            ]
          : []),
      ];
      const coarseHeld = coarseProbes.length === 0;
      say(
        'CT12_ON_A_COARSER_SCALE_PAGE_A_CONTOUR_TRACES_ITS_OWN_TEXELS_AT_THE_SPECS_DISTANCES_TIMES_THE_SCALE',
        coarseHeld,
        probeDetail(
          coarseHeld,
          coarseProbes,
          `the \`scale: ${packs.ratio}\` page traces ${outcome(coarse)}, the uvs its own texels trace loose at the spec's ` +
            `distances times ${packs.ratio}; the declared-size page traces the same spec as ${outcome(coarseDeclared)}, the ` +
            `outlines ${coarseApart?.toFixed(2) ?? '?'}px apart in the drawing's pixels, where a texel of the coarser page is ` +
            `${coarseStep}px; reaching ${typeof coarse === 'string' ? '?' : (coarse.meshes[0]?.overshoot ?? NaN).toFixed(2)}px ` +
            `past the art against ${typeof coarseDeclared === 'string' ? '?' : (coarseDeclared.meshes[0]?.overshoot ?? NaN).toFixed(2)}px`,
        ),
        'a coarser page holds less than the drawing, so its outline is the coarser silhouette and need not be the ' +
          'declared page\'s — what the spec decides is how far that trace may stray and be pushed, and those are the ' +
          'drawing\'s pixels whatever the grid, which is the one relation this page can be held to exactly',
      );

      // CT13 — off a `scale:` page, the two refusals the distances decide are the sentences they were.
      const count = typeof declared === 'string' ? null : (declared.meshes[0]?.vertices ?? null);
      const tight = count === null ? null : tracedRigWith(packs, 'tight-vertices.rig.json', { maxVertices: count - 1 });
      // Under a pixel the outline keeps more vertices than the suite's budget, so the budget is the count the
      // tighter tolerance simplifies to — read off its own refusal — and what remains is the crossing.
      const underFirst = tracedRigWith(packs, 'under-a-pixel.rig.json', { tolerance: CONTOUR_TOLERANCE * packs.ratio });
      const firstSaid = compileHalvedMesh(packs, underFirst, packs.parts, null);
      const underCount = typeof firstSaid === 'string' ? /simplified to (\d+) vertices/.exec(firstSaid)?.[1] : undefined;
      const underPixel =
        underCount === undefined
          ? underFirst
          : tracedRigWith(packs, 'under-a-pixel.rig.json', { tolerance: CONTOUR_TOLERANCE * packs.ratio, maxVertices: Number(underCount) });
      const plainProbes: string[] = [];
      const said: string[] = [];
      for (const [label, atlasIn] of [
        ['the loose parts', null],
        ['the declared-size page', packs.declared],
      ] as const) {
        const tooMany = tight === null ? 'no count to tighten' : compileHalvedMesh(packs, tight, packs.parts, atlasIn);
        const wantMany =
          `the silhouette simplified to ${String(count)} vertices at tolerance ${CONTOUR_TOLERANCE}, past the ${String((count ?? 0) - 1)} ` +
          'this mesh allows — raise the tolerance to spend fewer vertices, or raise maxVertices if the shape needs them';
        if (typeof tooMany !== 'string' || !tooMany.endsWith(`: ${wantMany}`)) {
          plainProbes.push(`${label} refused the tight maxVertices with ${JSON.stringify(outcome(tooMany))}`);
        }
        const crossed = compileHalvedMesh(packs, underPixel, packs.parts, atlasIn);
        const edges = typeof crossed === 'string' ? /edge (\d+) meets edge (\d+)/.exec(crossed) : null;
        const wantCrossed =
          edges === null
            ? null
            : `the outline crosses itself: edge ${edges[1]} meets edge ${edges[2]} after a margin of ${CONTOUR_MARGIN}px was pushed ` +
              'out of a silhouette narrower than that — lower the margin, or the art has a neck too thin to mesh';
        if (typeof crossed !== 'string' || wantCrossed === null || !crossed.endsWith(`: ${wantCrossed}`)) {
          plainProbes.push(`${label} refused a tolerance of ${CONTOUR_TOLERANCE * packs.ratio}px with ${JSON.stringify(outcome(crossed))}`);
        } else said.push(`${label}: edges ${edges?.[1] ?? '?'}/${edges?.[2] ?? '?'}`);
        for (const got of [tooMany, crossed]) {
          if (typeof got === 'string' && got.includes('texel')) plainProbes.push(`${label} names a texel grid: ${got.slice(0, 200)}`);
        }
      }
      const plainHeld = plainProbes.length === 0;
      say(
        'CT13_OFF_A_SCALE_PAGE_A_CONTOURS_REFUSALS_ARE_THE_SENTENCES_THEY_WERE',
        plainHeld,
        probeDetail(
          plainHeld,
          plainProbes,
          `both routes refuse a maxVertices of ${String((count ?? 0) - 1)} at ${String(count)} vertices and a tolerance of ` +
            `${CONTOUR_TOLERANCE * packs.ratio}px by the crossing it leaves (${said.join('; ')}), in the branch point's words`,
        ),
        'the texel clause is for the one route where the trace runs on a grid that is not the drawing; off it nothing is ' +
          'multiplied, and the second refusal is the one a coarser page raises at the tolerance it converts to',
      );
    }
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }

  return bad;
}

/**
 * A compiled contour's outline in the drawing's pixels, read off the emitted skeleton: each hull vertex's uv times
 * the attachment's `width`/`height`, which are the drawing's size on every route. The artifact, not the report.
 */
function emittedOutline(result: CompileResult, slot: string): { uvs: number[]; points: Array<[number, number]> } | null {
  interface EmittedMesh {
    uvs?: number[];
    hull?: number;
    width?: number;
    height?: number;
  }
  const skel = JSON.parse(result.skeletonText) as { skins?: Array<{ attachments?: Record<string, Record<string, EmittedMesh>> }> };
  const mesh = skel.skins?.[0]?.attachments?.[slot]?.[slot];
  if (mesh?.uvs === undefined || mesh.hull === undefined || mesh.width === undefined || mesh.height === undefined) return null;
  const points: Array<[number, number]> = [];
  for (let v = 0; v < mesh.hull; v++) points.push([mesh.uvs[2 * v] * mesh.width, mesh.uvs[2 * v + 1] * mesh.height]);
  return { uvs: mesh.uvs, points };
}

/**
 * The Hausdorff distance between two closed outlines: the furthest any point of either lies from the other.
 *
 * Each edge is walked in steps no longer than `step` and every sample measured to the other outline's nearest
 * edge; a polygon's farthest point from a set of segments lies on a vertex or along an edge, so a walk fine against
 * the answer's own resolution reads it. `step` is the caller's grid step over a hundred.
 */
function outlineHausdorff(a: ReadonlyArray<readonly [number, number]>, b: ReadonlyArray<readonly [number, number]>, step: number): number {
  const toSegment = (p: readonly [number, number], s: readonly [number, number], e: readonly [number, number]): number => {
    const [dx, dy] = [e[0] - s[0], e[1] - s[1]];
    const len = dx * dx + dy * dy;
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / len));
    return Math.hypot(p[0] - (s[0] + t * dx), p[1] - (s[1] + t * dy));
  };
  const directed = (from: ReadonlyArray<readonly [number, number]>, to: ReadonlyArray<readonly [number, number]>): number => {
    let worst = 0;
    for (let i = 0; i < from.length; i++) {
      const [s, e] = [from[i], from[(i + 1) % from.length]];
      const samples = Math.max(1, Math.ceil(Math.hypot(e[0] - s[0], e[1] - s[1]) / (step / 100)));
      for (let k = 0; k < samples; k++) {
        const p: [number, number] = [s[0] + ((e[0] - s[0]) * k) / samples, s[1] + ((e[1] - s[1]) * k) / samples];
        let best = Infinity;
        for (let j = 0; j < to.length; j++) best = Math.min(best, toSegment(p, to[j], to[(j + 1) % to.length]));
        worst = Math.max(worst, best);
      }
    }
    return worst;
  };
  return Math.max(directed(a, b), directed(b, a));
}

export { runContourMeshSuite };
