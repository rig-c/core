import { type SkeletonData, Skeleton, MeshAttachment, Physics } from '@esotericsoftware/spine-core';
import { type Options, optsForFixture, ARTICULATED } from '../support/legacy-fixtures.ts';
import { reportCase } from '../support/report.ts';
import { compile } from '../../src/compile.ts';
import { type Posable, type Frame, posableFromText, sampleAnimation, PROTOCOL_FPS, sampleSetupPose, piecesOf, type Piece, type Viewport, rasterisePiece, pageFor, projector, type Mesh, framingViewport, frameGeometry, type Footprint, EMPTY_FOOTPRINT } from '../../src/render.ts';
import { Plate } from '../../tools/plate.ts';
import { rasterBoundaries } from './mesh-rasteriser/boundaries.ts';
import { runRingControls } from './mesh-rasteriser/ring.ts';
import { runLinkedControls } from './mesh-rasteriser/linked.ts';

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

  bad += runRingControls(opts);
  bad += runLinkedControls();
  return bad;
}

export { runMeshSuite };
