import { type SkeletonData, Skeleton, MeshAttachment, Physics } from '@esotericsoftware/spine-core';
import {
  type ContourBuild,
  buildContourRig,
  RING_ATTACHMENT,
  CONTOUR_W,
  CONTOUR_H,
  loadedContourMesh,
  contourRefusal,
} from '../support/contour-probes.ts';
import { type Options, optsForFixture, ARTICULATED } from '../support/legacy-fixtures.ts';
import { reportCase } from '../support/report.ts';
import { validate, threadedModel } from '../support/supplier-journal.ts';
import { compile } from '../../src/compile.ts';
import { MeshError, rasteriseTriangles } from '../../src/mesh.ts';
import { artRastersOf, stepRastersOf } from '../../src/meshrasters.ts';
import {
  type Posable,
  type Frame,
  posableFromText,
  sampleAnimation,
  PROTOCOL_FPS,
  sampleSetupPose,
  piecesOf,
  type Piece,
  type Viewport,
  rasterisePiece,
  pageFor,
  projector,
  type Mesh,
  framingViewport,
  frameGeometry,
  type Footprint,
  EMPTY_FOOTPRINT,
} from '../../src/render.ts';
import { Plate } from '../../tools/plate.ts';

/** How far M02's deform pushes the iris mesh, in the rig's own units. */
const DEFORM_NUDGE = 12;

/** The posed pieces of a compiled fixture's first animation, at the protocol rate. */
function poseFixture(opts: Options): { posable: Posable; frames: Frame[] } {
  const built = compile(opts);
  const posable = posableFromText(built.skeletonText, built.atlasText, opts.outDir);
  const animation = posable.data.animations[0];
  const frames = animation
    ? sampleAnimation(posable.data, animation.name, PROTOCOL_FPS)
    : sampleSetupPose(posable.data);
  return { posable, frames };
}

/**
 * Pose one frame with every deform offset of `slotName`'s mesh set to `(dx, dy)`.
 *
 * ⭐ The skeleton pose is untouched — no bone moves, no timeline changes. That is
 * what makes this a test of the *deform* path specifically: if the pixels move,
 * the only thing that can have moved them is `SlotPose.deform` being read.
 *
 * The array's length is `influences x 2` either way. For an unweighted mesh the
 * deform array REPLACES the local vertices, one `x, y` per vertex; for a weighted
 * one it carries an offset per bone influence, and `vertices` holds one
 * `x, y, weight` triple per influence. Same count, two meanings — which is why
 * this derives it from the attachment rather than assuming either.
 */
function poseWithDeform(data: SkeletonData, slotName: string, dx: number, dy: number): Frame {
  const skeleton = new Skeleton(data);
  skeleton.setupPose();
  const slot = skeleton.slots.find((s) => s.data.name === slotName);
  if (!slot) throw new Error(`the fixture has no slot "${slotName}"`);
  const attachment = slot.appliedPose.attachment;
  if (!(attachment instanceof MeshAttachment)) {
    throw new Error(`slot "${slotName}" does not show a mesh in the setup pose`);
  }
  const influences = attachment.bones ? attachment.vertices.length / 3 : attachment.worldVerticesLength / 2;
  const deform = slot.appliedPose.deform;
  deform.length = 0;
  for (let i = 0; i < influences; i++) deform.push(dx, dy);
  skeleton.update(0);
  skeleton.updateWorldTransform(Physics.reset);
  return { index: 0, time: 0, pieces: piecesOf(skeleton) };
}

/** The largest number of times any one destination pixel was drawn by one piece. */
function worstOverdraw(piece: Piece, pages: Map<string, Plate>, viewport: Viewport): number {
  const hits = new Map<number, number>();
  rasterisePiece(pageFor(pages, piece), piece, projector(viewport), viewport, (px, py) => {
    const key = py * viewport.width + px;
    hits.set(key, (hits.get(key) ?? 0) + 1);
  });
  let worst = 0;
  for (const n of hits.values()) worst = Math.max(worst, n);
  return worst;
}

/**
 * The slot the articulated fixture's manifest promotes to a ring mesh.
 *
 * `collar` rather than the overlay probe's `iris`, for one structural reason:
 * `iris` has no setup attachment — its manifest gives it a `closed: null` state —
 * so the setup pose and the `idle` animation both show nothing there, and a
 * deform baseline needs a mesh that is on screen before anything is keyed.
 */
const MESH_SLOT = 'collar';

/** Exercise the package entry directly, before mesh quality can validate the inputs for it. */
function rasterBoundaries(): number {
  let bad = 0;
  const mask = { width: 3, height: 3, alpha: new Uint8Array(9).fill(255) };
  const art = { mask, threshold: 1, frame: { width: 3, height: 3, pageScale: 1, space: 'part-local-drawing-px-y-down', conversion: 'texels = px * pageScale' } } as const;
  const points: [number, number][] = [[0, 0], [3, 0], [3, 3], [0, 3]];
  const steps = stepRastersOf(artRastersOf(art));
  const triangle = [0, 1, 2];
  const first = steps.coverage(points, triangle).covered.slice();
  type Probe = [field: string, read: () => unknown];
  const refuse = (name: string, code: string, cases: Probe[], why: string): void => {
    const misses: string[] = [];
    for (const [field, read] of cases) {
      try {
        read();
        misses.push(`${field} accepted`);
      } catch (err) {
        if (!(err instanceof MeshError && err.message.startsWith(code + ':') && err.message.includes(field) && err.message.includes('required'))) {
          misses.push(`${field} got ${String(err)}`);
        }
      }
    }
    bad += reportCase(name, misses.length === 0, misses.join(', ') || `${cases.length} refused by ${code} with the field and requirement`, why);
  };
  const withMask = (patch: Partial<typeof mask>) => artRastersOf({ ...art, mask: { ...mask, ...patch } });
  refuse('MR12_THE_GRID_AND_ALPHA_BYTES_AGREE', 'REDUCE_MASK_SIZE', [
    ['0x3', () => withMask({ width: 0 }).artCount()],
    ['3x-1', () => withMask({ height: -1 }).artBits()],
    ['NaNx3', () => withMask({ width: NaN }).fills()],
    ['3xInfinity', () => withMask({ height: Infinity }).islands()],
    ['1.5x3', () => withMask({ width: 1.5 }).toFilled(4)],
    ['8 bytes', () => withMask({ alpha: mask.alpha.slice(1) }).artCount()],
    ['10 bytes', () => withMask({ alpha: new Uint8Array(10) }).traced()],
    ['8 bytes', () => stepRastersOf(withMask({ alpha: mask.alpha.slice(1) })).coverage(points, triangle)],
  ], 'a missing alpha byte reads as transparent, and a fractional grid silently loses a pixel');
  refuse('MR13_THRESHOLD_MUST_SELECT_ART_BY_A_BYTE', 'REDUCE_THRESHOLD_RANGE', [
    ['NaN', () => artRastersOf({ ...art, threshold: NaN }).artCount()],
  ], 'a comparison with NaN erases even solid art');
  refuse('MR14_TRACING_REQUIRES_A_SCALE', 'RASTER_SCALE', [
    ['pageScale', () => artRastersOf({ ...art, frame: { ...art.frame, pageScale: 0 } }).traced()],
  ], 'an outline divided by zero cannot describe a drawing');
  const sparse = triangle.slice();
  delete sparse[1];
  refuse('MR15_COVERAGE_READS_COMPLETE_INDEX_TRIPLES', 'RASTER_TRIANGLES', [
    ['length 4', () => steps.coverage(points, [...triangle, 3])],
    ['triangles[1]', () => steps.coverage(points, sparse)],
    ['triangles[2]', () => steps.coverage(points, [0, 1, points.length])],
    ['triangles[2]', () => steps.coverage(points, [0, 1, 1.5])],
    ['triangles[0]', () => steps.coverage(points, [-1, 1, 2])],
  ], 'dropping a trailing index silently measures another mesh');
  refuse('MR16_COVERAGE_READS_FINITE_PAIRS', 'RASTER_POINT', [
    ['points[0]', () => steps.coverage(new Array(3), triangle)],
    ['points[2]', () => steps.coverage([[0, 0], [3, 0], [NaN, 3]], triangle)],
  ], 'a non-finite box skips the triangle without touching a pixel');
  refuse('MR17_THE_REGION_PIXEL_SET_STAYS_ON_THE_GRID', 'RASTER_PIXELS', [
    ['pixels[0]', () => steps.regionPixels(points, () => Int32Array.of(-1))],
    ['pixels[1]', () => steps.regionPixels(points, () => Int32Array.of(1, 1))],
    ['pixels[0]', () => steps.regionFill(points, {
      pixels: Int32Array.of(mask.alpha.length), hull: points, points, centre: () => [0, 0], inHull: () => true, distance: () => 0,
    })],
  ], 'an invalid pixel can otherwise be cached or returned as evidence inside the hull');
  const square = [...triangle, 0, 2, 3];
  const next = steps.coverage(points, square);
  const expected = rasteriseTriangles(points, triangle, mask.width, mask.height);
  const kept = first.every((v, i) => v === expected[i]) && next.coveredArt === mask.alpha.length && steps.tally.readings === 2 && steps.tally.carried === 1;
  const empty = steps.coverage(points, [0, 1, 1]).anyCovered;
  const outside = steps.coverage([[4, 4], [4, 5], [5, 5]], triangle).anyCovered;
  bad += reportCase('MR18_REFUSAL_PRESERVES_THE_LAST_READING_AND_CLIPPING', kept && !empty && !outside,
    `carried square intact ${kept}, degenerate covered ${empty}, off-grid covered ${outside}`,
    'a refused reading must leave the previous one available to carry, and a zero-area or clipped triangle still covers nothing');
  return bad;
}

function runMeshSuite(): number {
  let bad = 0;
  console.log('\n── mesh rasterising (fixture: the articulated probe\'s ring mesh) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): number => reportCase(name, ok, detail, why);
  bad += rasterBoundaries();

  const opts = optsForFixture(ARTICULATED);
  const { posable, frames } = poseFixture(opts);
  const withMesh = frames.find((frame) => frame.pieces.some((p) => p.kind === 'mesh' && p.slot === MESH_SLOT));
  const meshPiece = withMesh?.pieces.find((p): p is Mesh => p.kind === 'mesh' && p.slot === MESH_SLOT);

  bad += say(
    'MR00_CONTROL_A_MESH_RIG_POSES_A_MESH',
    meshPiece !== undefined,
    meshPiece
      ? `slot "${MESH_SLOT}" posed a mesh of ${meshPiece.world.length / 2} vertices and ` +
          `${meshPiece.triangles.length / 3} triangles`
      : `no frame of the fixture posed a mesh on slot "${MESH_SLOT}" — everything below would be vacuous`,
    'a suite that measures mesh pixels on a rig that poses no mesh reports green over nothing',
  );
  // ⭐ The three controls below cannot run without this one, and until issue #529
  // this guard said so with `return bad + 3` — a hand-kept count of names it
  // never printed. Planted (`MESH_SLOT` aimed at a slot the fixture does not
  // have) it printed ONE `FAIL` line and the run's own verdict read
  // `rigc selftest: 4 control(s) failed`: three of the four were invisible, and
  // nothing could see it, because the per-suite floor only refuses a suite that
  // printed NOTHING and no clause reconciles a suite's returned tally against
  // the case lines it printed. A name that could not be measured is a HOLE, and
  // a hole is a SKIP — never a pass, and never a failure this run did not make.
  //
  // ⚠️ This trades a hand-kept COUNT for a hand-kept ROSTER, which is the better
  // of the two on purpose: the roster is checkable against the three `say` calls
  // below it, and a fourth control added here leaves the roster short by one
  // rather than making the run claim a failure it never measured.
  if (!meshPiece || !withMesh) {
    for (const skipped of [
      'MR01_A_POSED_MESH_COVERS_PIXELS',
      'MR02_A_VERTEX_DEFORM_MOVES_THE_CENTROID',
      'MR03_SHARED_EDGES_ARE_DRAWN_ONCE',
    ]) {
      console.log(`  SKIP  ${skipped}  (nothing was posed on slot "${MESH_SLOT}", so there was nothing to measure)`);
    }
    return bad;
  }

  // --- coverage ------------------------------------------------------------
  // `frameGeometry`'s coverage mask and per-slot footprints are what `check`
  // measures a candidate on. A mesh that draws to the plate but not into the mask
  // would read as a part that is simply missing.
  const viewport = framingViewport(posable.data, 256);
  // 👻 Not a control, and issue #529 is why it stopped pretending to be one. It
  // carried a second name for `MR01` six lines below saying the opposite thing,
  // an empty `why` where every control here carries its origin line, and a
  // second hand-kept `3` — none of which any
  // run could print, because `framingViewport` answers null only when nothing it
  // sampled had a finite vertex, and `MR00` has just found a posed mesh in the
  // same skeleton. Measured the way issue #499 measured `probeDetail`'s guard:
  // with the branch's body replaced by a throw the run was 597 PASS / exit 0,
  // unchanged. #374's rule is that a branch nothing reaches is not a control.
  //
  // 🔒 A throw rather than `viewport!`, for the reason `renderRimProbe` throws:
  // if the impossible ever becomes possible, this has to stop the run by name
  // instead of handing `undefined` to the rasteriser and measuring the result.
  if (!viewport) throw new Error(`the mesh fixture posed a mesh on slot "${MESH_SLOT}" and still framed to nothing`);
  const geometry = frameGeometry(withMesh, posable.pages, viewport);
  const footprint = geometry.footprints.get(MESH_SLOT);
  let covered = 0;
  for (const bit of geometry.coverage) covered += bit;
  bad += say(
    'MR01_A_POSED_MESH_COVERS_PIXELS',
    (footprint?.pixels ?? 0) > 0 && covered > 0,
    `slot "${MESH_SLOT}" weighs ${(footprint?.pixels ?? 0).toFixed(1)} px in its own footprint, ` +
      `and the frame's coverage mask holds ${covered} px`,
    'check reads a candidate through the coverage mask, so a mesh missing from it reads as a missing part',
  );

  // --- the deform path -----------------------------------------------------
  // Paired on purpose. An empty deform must leave the pose exactly where the
  // setup pose put it, or "the deform moved it" is not a claim about the deform.
  const still = poseWithDeform(posable.data, MESH_SLOT, 0, 0);
  const nudged = poseWithDeform(posable.data, MESH_SLOT, DEFORM_NUDGE, 0);
  const centroid = (frame: Frame): Footprint =>
    frameGeometry(frame, posable.pages, viewport).footprints.get(MESH_SLOT) ?? EMPTY_FOOTPRINT;
  const base = centroid(still);
  const moved = centroid(nudged);
  const shift = Math.hypot(moved.cx - base.cx, moved.cy - base.cy);
  const setupFootprint = centroid(sampleSetupPose(posable.data)[0]);
  const emptyIsIdentity = Math.hypot(base.cx - setupFootprint.cx, base.cy - setupFootprint.cy) < 1e-9;
  bad += say(
    'MR02_A_VERTEX_DEFORM_MOVES_THE_CENTROID',
    emptyIsIdentity && shift > 1,
    emptyIsIdentity
      ? `an all-zero deform left the centroid exactly where the setup pose put it, and a ${DEFORM_NUDGE}-unit ` +
          `offset moved it ${shift.toFixed(2)} px`
      : 'an all-zero deform already moved the centroid, so this measures the harness rather than the deform',
    'a deform timeline that is stepped and ignored is invisible to every structural measure there is',
  );

  // --- the fill rule -------------------------------------------------------
  // Two triangles that share an edge must cover the pixels along it exactly once;
  // twice is a lattice of double-blended seams and none is a lattice of holes.
  // The synthetic pair is the instrument's own control: it genuinely overlaps, so
  // a counter that cannot see 2 there cannot report 1 anywhere as evidence.
  const overlapping: Mesh = {
    ...meshPiece,
    world: [...meshPiece.world.slice(0, 6), ...meshPiece.world.slice(0, 6)],
    uvs: [...Array.from(meshPiece.uvs).slice(0, 6), ...Array.from(meshPiece.uvs).slice(0, 6)],
    triangles: [0, 1, 2, 3, 4, 5],
  };
  const shared = worstOverdraw(meshPiece, posable.pages, viewport);
  const doubled = worstOverdraw(overlapping, posable.pages, viewport);
  bad += say(
    'MR03_SHARED_EDGES_ARE_DRAWN_ONCE',
    shared === 1 && doubled === 2,
    `the fixture's ${meshPiece.triangles.length / 3} triangles cover their worst pixel ${shared}x, ` +
      `while two deliberately coincident triangles cover theirs ${doubled}x`,
    'source-over blending makes a doubly-covered edge visible wherever the art is not opaque',
  );

  // --- what a ring's `controls` actually bind (issue #684) ------------------
  //
  // 🚨 The defect these four measure was invisible to every per-vertex rule in
  // the gate, and that is the point of them. A rig-spec ring naming two grips
  // built the SINGLE-bone geometry: `buildGeneratedMesh` passed no angles, the
  // angular split collapsed to control 0, and the second bone was printed on the
  // `MESH` line, added to `meshBones`, and bound by nothing. Measured on the
  // branch point: 25 vertices, 40 triangles, `bones=[blob, grip_a, grip_b]`, and
  // a weighted run referencing two bone indices. `--profile rig-play` green.
  //
  // ⭐ Every figure below is read back through spine-core rather than off the
  // emitted JSON, and each vertex's part-local pixel comes from its own
  // `regionUVs` — so "the grip below the centre owns the vertices below the
  // centre" is a statement about the file a runtime loads, not about an
  // intermediate the compiler happens to hold.
  {
    /** A grip `(dx, dy)` from the aperture centre in the ring's own pixels, y DOWN. */
    const grip = (name: string, dx: number, dy: number): Record<string, unknown> => ({ name, parent: 'blob', x: dx, y: -dy });
    /** The generator suite's ring probe, with these bones as its `controls`. */
    const ringOf = (grips: Array<Record<string, unknown>>): ContourBuild =>
      buildContourRig(
        { ...RING_ATTACHMENT, generator: { ...RING_ATTACHMENT.generator, controls: grips.map((b) => String(b.name)) } },
        { bones: grips },
      );
    interface RingVertex {
      /** Part-local pixels, y down, recovered from the vertex's own uv pair. */
      x: number;
      y: number;
      bound: Array<{ bone: string; weight: number }>;
      /** The bind coordinates, which live in each bound bone's own local space. */
      bind: number[];
    }
    const bindingsOfMesh = (p: Posable, mesh: MeshAttachment): RingVertex[] => {
      const out: RingVertex[] = [];
      if (!mesh.bones) return out;
      // ⚠️ Two arrays, two strides — `bones` holds `boneCount, index…` and
      // `vertices` an `x, y, weight` triple per influence. `CT03`'s note is why.
      for (let bi = 0, vi = 0, v = 0; bi < mesh.bones.length; v++) {
        const boneCount = mesh.bones[bi++];
        const bound: Array<{ bone: string; weight: number }> = [];
        const bind: number[] = [];
        for (let n = 0; n < boneCount; n++, bi++, vi += 3) {
          bound.push({ bone: p.data.bones[mesh.bones[bi]].name, weight: mesh.vertices[vi + 2] });
          bind.push(mesh.vertices[vi], mesh.vertices[vi + 1]);
        }
        out.push({ x: mesh.regionUVs[v * 2] * CONTOUR_W, y: mesh.regionUVs[v * 2 + 1] * CONTOUR_H, bound, bind });
      }
      return out;
    };
    const bindingsOf = (build: ContourBuild): RingVertex[] => {
      const loaded = loadedContourMesh(build);
      return bindingsOfMesh(loaded.posable, loaded.mesh);
    };
    const controlsOf = (vertex: RingVertex): Array<{ bone: string; weight: number }> =>
      vertex.bound.filter((b) => b.bone !== 'blob');
    const controlTotal = (vertex: RingVertex): number => controlsOf(vertex).reduce((sum, b) => sum + b.weight, 0);
    const boneNames = (vertices: RingVertex[]): string[] => [
      ...new Set(vertices.flatMap((v) => v.bound.map((b) => b.bone))),
    ];
    const countFor = (vertices: RingVertex[], bone: string): number =>
      vertices.filter((v) => v.bound.some((b) => b.bone === bone)).length;
    const [, ringCy] = RING_ATTACHMENT.generator.center;

    const twoWay = bindingsOf(ringOf([grip('grip_below', 0, 12), grip('grip_above', 0, -12)]));
    // Off the centre LINE, because a vertex on it is equidistant from both grips
    // by construction and a claim about "its own side" would be a coin toss.
    const sided = twoWay.filter((v) => controlsOf(v).length > 0 && Math.abs(v.y - ringCy) > 1e-6);
    const ownSide = sided.filter((v) => {
      const dominant = controlsOf(v).reduce((best, b) => (b.weight > best.weight ? b : best));
      return dominant.bone === (v.y > ringCy ? 'grip_below' : 'grip_above');
    });
    bad += say(
      'M52_A_RIG_SPEC_RING_BINDS_BOTH_CONTROLS_AND_SPLITS_BY_WHERE_THE_RIG_PUT_THEM',
      sided.length > 0 &&
        ownSide.length === sided.length &&
        countFor(twoWay, 'grip_below') > 0 &&
        countFor(twoWay, 'grip_above') > 0,
      `${twoWay.length} vertices bind [${boneNames(twoWay).join(', ')}] — grip_below on ${countFor(twoWay, 'grip_below')} ` +
        `of them and grip_above on ${countFor(twoWay, 'grip_above')} — and of the ${sided.length} shared vertices off ` +
        `the centre line, ${ownSide.length} are dominated by the grip the rig put on their own side`,
      'the branch point bound only the first name and the whole gate was green on it: a bone no vertex references ' +
        'is in no weight, no sum and no index, so every per-vertex rule there is passes over it (issue #684)',
    );

    const singleAtCentre = bindingsOf(ringOf([grip('blob_ctl', 0, 0)]));
    const singleMoved = bindingsOf(ringOf([grip('blob_ctl', 0, 12)]));
    const sameWeights =
      JSON.stringify(singleAtCentre.map((v) => v.bound)) === JSON.stringify(singleMoved.map((v) => v.bound));
    // The bind coordinates are in the control bone's OWN local space, so moving
    // it has to move them. Without this half the case could pass on two builds
    // that were never different.
    const bindMoved = JSON.stringify(singleAtCentre.map((v) => v.bind)) !== JSON.stringify(singleMoved.map((v) => v.bind));
    bad += say(
      'M53_A_ONE_CONTROL_RING_DOES_NOT_ASK_WHERE_ITS_BONE_IS',
      sameWeights && bindMoved && countFor(singleAtCentre, 'blob_ctl') > 0,
      sameWeights
        ? `the same ${singleAtCentre.length} weight lists with the control bone moved 12px below the aperture centre ` +
            `(blob_ctl on ${countFor(singleAtCentre, 'blob_ctl')} of them), while the bind coordinates ` +
            `${bindMoved ? 'moved with it' : 'DID NOT MOVE — the two builds are the same build'}`
        : 'moving the single control bone changed the weights it is not supposed to be consulted for',
      'one control owns the whole ring and a face rig deliberately puts it ON the aperture centre, where there is no ' +
        'radial direction to measure — so the angle path has to stay unasked rather than answer 0 degrees',
    );

    const threeWay = bindingsOf(ringOf([grip('grip_e', 14, 0), grip('grip_s', -7, 12), grip('grip_n', -7, -12)]));
    const spread = ['grip_e', 'grip_s', 'grip_n'].map((bone) => countFor(threeWay, bone));
    // Six decimals per share and six per product, so the sum of N shares can miss
    // the single-control weight by a few ulps of that rounding and nothing more.
    const conserved = singleAtCentre.every(
      (v, i) =>
        Math.abs(controlTotal(v) - controlTotal(twoWay[i])) < 1e-5 &&
        Math.abs(controlTotal(v) - controlTotal(threeWay[i])) < 1e-5,
    );
    bad += say(
      'M54_SPLITTING_A_RING_MOVES_AUTHORITY_RATHER_THAN_MAKING_OR_LOSING_IT',
      conserved && spread.every((count) => count > 0) && singleAtCentre.length === threeWay.length,
      `every one of the ${singleAtCentre.length} vertices gives its controls the same total weight with one, two and ` +
        `three of them (within 1e-5), and the three-way split reaches all three: ${spread.join(' / ')} vertices`,
      'a split that redistributed only part of the authority would leave the aperture stiffer than the one-bone ring ' +
        "and no assertion would see it — A20 reads the sum of ALL a vertex's weights, which the anchor keeps at 1",
    );

    // The positive control for the refactor: the manifest route measured these
    // angles before this landing and must answer identically after it, so this
    // asks the same question of the fixture's two rings and its ribbon.
    const manifestBuild = compile(opts);
    const manifestPosable = posableFromText(manifestBuild.skeletonText, manifestBuild.atlasText, opts.outDir);
    const unbound: string[] = [];
    const measured: string[] = [];
    for (const record of manifestBuild.meshes) {
      const slot = manifestPosable.data.findSlot(record.slot);
      for (const name of record.attachments) {
        const found = slot ? manifestPosable.data.findSkin('default')?.getAttachment(slot.index, name) : null;
        if (!(found instanceof MeshAttachment)) {
          unbound.push(`${record.slot}/${name} is not a mesh in the loaded skin`);
          continue;
        }
        const vertices = bindingsOfMesh(manifestPosable, found);
        const bound = new Set(boneNames(vertices));
        for (const bone of record.bones) {
          if (!bound.has(bone)) unbound.push(`${record.slot} declares ${bone}, nothing binds it`);
        }
        measured.push(`${record.slot} ${record.kind} ${record.bones.length} declared / ${bound.size} bound`);
      }
    }
    bad += say(
      'M55_THE_MANIFEST_ROUTE_STILL_BINDS_EVERY_BONE_ITS_MESHES_DECLARE',
      unbound.length === 0 && measured.length > 0,
      unbound.length === 0
        ? `${measured.length} mesh attachment(s) on this fixture: ${measured.join('; ')}`
        : unbound.join('; '),
      'this route already measured its control angles, so it is what the shared helper has to leave alone — a ' +
        'refactor that fixed the rig-spec route by changing this one would trade a silent bug for a silent change',
    );
  }

  // --- M57–M61: a mesh that borrows another mesh's geometry (issue #691) -----
  //
  // 🔗 A LINKED mesh is the one attachment whose geometry is not its own, which
  // is why it needs its own block here: every rule in this file about a mesh's
  // vertices is a rule about vertices somebody put there, and a link puts none.
  // The source is a rigc `ring` deliberately — a topology the gate HAS an
  // opinion about — and the link sits in a slot on a different bone, which is
  // where that opinion goes wrong if nothing tells the two apart.
  {
    const linkSlot = 'aside';
    const linkBone = [{ name: 'blob_ctl', parent: 'blob', x: 0, y: 0 }, { name: 'aside_bone', parent: 'root', x: 140, y: 40 }];
    /** The ring, plus whatever attachment is put in a second slot beside it. */
    const ringWithLink = (link: Record<string, unknown> | null): NonNullable<Parameters<typeof buildContourRig>[1]> => ({
      bones: linkBone,
      // Two mesh SLOTS, because a link is a mesh slot of its own to
      // `A13_MESH_BUDGET` — the runtime draws it as one. Measured with the
      // helper's own `meshSlots: 1`: `2 mesh slots, the rig budgets 1`, which is
      // the budget working rather than the link being wrong.
      invariants: { meshSlots: 2, meshTriangles: 120 },
      slots: link === null ? [] : [{ name: linkSlot, bone: 'aside_bone', attachment: 'linked' }],
      attachments: link === null ? {} : { [linkSlot]: { linked: link } },
    });
    /** The link's own art is the source's PNG: one file, one region, two attachments. */
    const linkArt = { image: 'blob.png' };
    // 🚨 ONE parse per build, handed to both lookups. `timelineAttachment` is an
    // object identity — the link's is the source object itself — so two calls to
    // `posableFromText` would compare two attachments that were never the same
    // object and report the switch off in every position. Measured: the case
    // below printed `the link's timelineAttachment is NOT the source` on a build
    // where it was.
    const loadOf = (build: ContourBuild): Posable =>
      posableFromText(build.result.skeletonText, build.result.atlasText, build.opts.outDir);
    const loadedIn = (posable: Posable, slot: string, placeholder: string): MeshAttachment | null => {
      const found = posable.data.findSlot(slot);
      const att = found ? posable.data.findSkin('default')?.getAttachment(found.index, placeholder) : null;
      return att instanceof MeshAttachment ? att : null;
    };
    const emitted = (build: ContourBuild, slot: string, placeholder: string): Record<string, unknown> | undefined => {
      const skins = (JSON.parse(build.result.skeletonText) as {
        skins: Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }>;
      }).skins;
      return skins.find((s) => s.name === 'default')?.attachments[slot]?.[placeholder];
    };
    const shapeOf = (mesh: MeshAttachment | null): string =>
      mesh === null
        ? 'not a mesh in the loaded skin'
        : `${mesh.worldVerticesLength / 2} vertices / ${(mesh.triangles?.length ?? 0) / 3} triangles / ` +
          `hull ${mesh.hullLength / 2} / ${mesh.regionUVs?.length ?? 0} uv number(s)`;

    const linkedBuild = buildContourRig(RING_ATTACHMENT, ringWithLink({ type: 'linkedmesh', ...linkArt, source: 'blob', slot: 'blob' }));
    const linkedLoad = loadOf(linkedBuild);
    const sourceMesh = loadedIn(linkedLoad, 'blob', 'blob');
    const linkMesh = loadedIn(linkedLoad, linkSlot, 'linked');
    const sameGeometry =
      sourceMesh !== null &&
      linkMesh !== null &&
      shapeOf(sourceMesh) === shapeOf(linkMesh) &&
      linkMesh.worldVerticesLength > 0 &&
      (linkMesh.bones?.length ?? 0) === (sourceMesh.bones?.length ?? 0);
    bad += say(
      'M57_A_LINKED_MESH_READS_BACK_WITH_ITS_SOURCES_GEOMETRY_AND_ITS_OWN_EMIT',
      sameGeometry && JSON.stringify(emitted(linkedBuild, linkSlot, 'linked')) === JSON.stringify({
        type: 'linkedmesh',
        source: 'blob',
        width: CONTOUR_W,
        height: CONTOUR_H,
        path: 'blob',
        slot: 'blob',
      }),
      `the source loads ${shapeOf(sourceMesh)} and the link loads ${shapeOf(linkMesh)}, binding ` +
        `${linkMesh?.bones?.length ?? 0} bone index/indices against the source's ${sourceMesh?.bones?.length ?? 0}; ` +
        `the file says ${JSON.stringify(emitted(linkedBuild, linkSlot, 'linked'))}`,
      'the emit carries no geometry at all, so everything the link draws has to arrive through the runtime\'s own ' +
        'linked-mesh pass — and `timelines`/`skin` are absent because they are at the parser\'s defaults, which is ' +
        'what keeps the file the editor\'s own shape',
    );

    const geometryOnALink: Array<[string, Record<string, unknown>]> = [
      ['uvs + triangles', { uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2] }],
      ['weights', { weights: [[{ bone: 'blob', x: 0, y: 0, weight: 1 }]] }],
      ['a generator', { generator: RING_ATTACHMENT.generator }],
      ['hull alone', { hull: 4 }],
    ];
    const geometryRefusals = geometryOnALink.map(
      ([what, keys]) =>
        [what, contourRefusal(RING_ATTACHMENT, ringWithLink({ type: 'linkedmesh', ...linkArt, source: 'blob', slot: 'blob', ...keys }))] as const,
    );
    const namesItsKeys = geometryRefusals.every(
      ([, message]) => message !== null && message.includes('a linked mesh states') && message.includes('has no geometry of its own'),
    );
    bad += say(
      'M58_GEOMETRY_ON_A_LINKED_MESH_IS_REFUSED_BY_NAME_AND_THE_SAME_LINK_WITHOUT_IT_BUILDS',
      namesItsKeys && sameGeometry,
      geometryRefusals
        .map(([what, message]) => `${what} — ${message === null ? 'COMPILED, and the parser reads none of it' : gistOf(message)}`)
        .join('; ') + `; the same link with none of it builds and loads ${shapeOf(linkMesh)}`,
      'the parser returns from the `source` branch before `readVertices` (`SkeletonJson.ts:582-586`), so these keys ' +
        'are read by NOTHING: measured on a forged skeleton, a link declaring 5 uvs, 3 triangles, hull 5 and ' +
        'edges [0,2] beside a 4-vertex source loaded the source\'s 8-long worldVerticesLength, 6 triangles, ' +
        'hullLength 8 and 10 edges. The second half is the positive control, or this is a rule against links',
    );

    const missRefusals: Array<[string, string | null]> = [
      [
        'a source no slot holds',
        contourRefusal(RING_ATTACHMENT, ringWithLink({ type: 'linkedmesh', ...linkArt, source: 'nope', slot: 'blob' })),
      ],
      [
        'a source in this slot rather than the one named',
        contourRefusal(RING_ATTACHMENT, ringWithLink({ type: 'linkedmesh', ...linkArt, source: 'blob' })),
      ],
      [
        'a slot the rig does not declare',
        contourRefusal(RING_ATTACHMENT, ringWithLink({ type: 'linkedmesh', ...linkArt, source: 'blob', slot: 'nope' })),
      ],
      [
        'a skin the rig does not declare',
        contourRefusal(RING_ATTACHMENT, ringWithLink({ type: 'linkedmesh', ...linkArt, source: 'blob', slot: 'blob', skin: 'nope' })),
      ],
      [
        'a source that is itself a link',
        contourRefusal(
          RING_ATTACHMENT,
          (() => {
            const shape = ringWithLink({ type: 'linkedmesh', ...linkArt, source: 'blob', slot: 'blob' });
            (shape.attachments![linkSlot] as Record<string, unknown>).chained = {
              type: 'linkedmesh',
              ...linkArt,
              source: 'linked',
            };
            return shape;
          })(),
        ),
      ],
      ['no source at all', contourRefusal(RING_ATTACHMENT, ringWithLink({ type: 'linkedmesh', ...linkArt, slot: 'blob' }))],
    ];
    const namedMisses = [
      missRefusals[0][1]?.includes('slot "blob" holds 1: "blob"') === true,
      missRefusals[1][1]?.includes(`slot "${linkSlot}" (this attachment's own slot`) === true,
      missRefusals[2][1]?.includes('which the rig does not declare as a slot') === true,
      missRefusals[3][1]?.includes('the rig declares no such skin') === true,
      missRefusals[4][1]?.includes('which is itself a linked mesh, and a chain of them is refused') === true,
      missRefusals[5][1]?.includes('a linked mesh needs "source"') === true,
    ];
    bad += say(
      'M59_EVERY_NAME_A_LINK_RESOLVES_IS_REFUSED_UNDER_THE_NAME_IT_MISSED',
      namedMisses.every(Boolean),
      missRefusals
        .map(([what, message], i) => `${what} — ${message === null ? 'COMPILED' : `${namedMisses[i] ? '' : 'WRONG MESSAGE: '}${gistOf(message)}`}`)
        .join('; '),
      'left to the round trip these are the runtime\'s `Source mesh not found`, `Source mesh slot not found` and ' +
        '`Skin not found` — thrown Errors that `A00_ROUNDTRIP_PARSE` reports in the runtime\'s words, naming ' +
        'neither the attachment that asked nor where it looked. The chain has no runtime error at ALL: it loads ' +
        'the source\'s geometry or a 0x0 nothing depending on which key comes first in the file',
    );

    const untimed = buildContourRig(
      RING_ATTACHMENT,
      ringWithLink({ type: 'linkedmesh', ...linkArt, source: 'blob', slot: 'blob', timelines: false }),
    );
    const untimedLoad = loadOf(untimed);
    const untimedLink = loadedIn(untimedLoad, linkSlot, 'linked');
    const untimedSource = loadedIn(untimedLoad, 'blob', 'blob');
    const followsSource = linkMesh !== null && linkMesh.timelineAttachment === sourceMesh;
    const ownsItself = untimedLink !== null && untimedLink.timelineAttachment === untimedLink;
    bad += say(
      'M60_TIMELINES_DECIDES_WHICH_ATTACHMENT_A_DEFORM_KEY_REACHES_AND_IS_WRITTEN_ONLY_WHEN_FALSE',
      followsSource &&
        ownsItself &&
        emitted(untimed, linkSlot, 'linked')?.timelines === false &&
        emitted(linkedBuild, linkSlot, 'linked')?.timelines === undefined &&
        // The other half of the same switch: with `timelines` on, the SOURCE
        // learns the link's slot, which is how a deform keyed on the source
        // reaches a link sitting somewhere else.
        (sourceMesh?.timelineSlots.length ?? 0) > 0 &&
        (untimedSource?.timelineSlots.length ?? 0) === 0,
      `default: the link's timelineAttachment is ${followsSource ? 'the source' : 'NOT the source'} and the source ` +
        `carries timelineSlots [${sourceMesh?.timelineSlots.join(', ') ?? ''}]; with \`timelines: false\` it is ` +
        `${ownsItself ? 'itself' : 'NOT itself'} and the source carries [${untimedSource?.timelineSlots.join(', ') ?? ''}]. ` +
        `The file writes ${JSON.stringify(emitted(untimed, linkSlot, 'linked')?.timelines)} for the first and ` +
        `${JSON.stringify(emitted(linkedBuild, linkSlot, 'linked')?.timelines)} for the second`,
      'the default is TRUE, so writing it out would be a byte the editor\'s own export does not carry — and the ' +
        'key is what decides whether a deform written against the source moves this attachment too, which no ' +
        'other field of a link can be read off',
    );

    const gateOf = (build: ContourBuild): ReturnType<typeof validate> =>
      validate({
        skeletonText: build.result.skeletonText,
        atlasText: build.result.atlasText,
        atlasDir: build.opts.outDir,
        declaredDurations: build.result.declaredDurations,
        modelText: threadedModel(build.result, build.result.atlasText),
        rig: build.result.rig,
        profile: 'rig-play',
      });
    const withLinkReport = gateOf(linkedBuild);
    const ringOnly = buildContourRig(RING_ATTACHMENT, ringWithLink(null));
    const ringOnlyReport = gateOf(ringOnly);
    const rimRule = 'A21_MESH_RIM_PINNED';
    const rimFailures = withLinkReport.failures.filter((f) => f.assertion === rimRule);
    bad += say(
      'M61_THE_RIM_RULE_MEASURES_THE_RING_AND_PASSES_OVER_THE_LINK_THAT_BORROWED_IT',
      rimFailures.length === 0 &&
        withLinkReport.passed.includes(rimRule) &&
        // The positive control, and it is the half that makes the first one mean
        // something: the same rule on the same ring with no link at all.
        ringOnlyReport.passed.includes(rimRule) &&
        ringOnlyReport.failures.length === 0,
      rimFailures.length === 0
        ? `${rimRule} ${withLinkReport.passed.includes(rimRule) ? 'ran and held' : 'did NOT run'} on a rig whose ring ` +
            `sits on bone "blob" and whose link sits on "aside_bone"; the same ring with no link ` +
            `${ringOnlyReport.passed.includes(rimRule) ? 'also holds' : 'does NOT hold'}, with ` +
            `${ringOnlyReport.failures.length} failure(s)`
        : `${rimFailures.length} rim failure(s) on correct geometry: ${rimFailures.slice(0, 3).map((f) => f.detail).join('; ')}`,
      'measured with the link compiling and this clause absent, on a rig of the same shape (a ring on slot "sa", ' +
        'bone "a"; a link to it on slot "sb", bone "b"): **8 failures**, one per hull vertex, reading ' +
        '`mesh "sb" rim vertex 0 is pinned to "a", not the slot bone "b"` — the rim pinned exactly where the ' +
        'ring\'s own slot put it, which is the only place it could be. That is issue #44\'s `|| "ring"` default ' +
        'reached by a new route, because `meshKinds` is keyed by SLOT and a link\'s slot is not its geometry\'s. ' +
        'Writing the link INTO `meshKinds` would have gone the other way and silenced the rule on the ring itself ' +
        'wherever the two share a slot, which is the commonest link there is',
    );
  }

  return bad;
}

/** A refusal with its `where` prefix off and a bound on its length. */
function gistOf(message: string): string {
  const body = message.replace(/^.*?attachment "[^"]*": /, '');
  return body.length > 150 ? `${body.slice(0, 150)}…` : body;
}

export { runMeshSuite };
