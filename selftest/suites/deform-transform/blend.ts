import { blendRig, BLEND_WORLD, BLEND_B_SHARE } from '../../support/blended-weight-probes.ts';
import { worldVertex } from '../../support/mesh-geometry-probes.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { timelineMotion } from '../../support/rig-fixture-variants.ts';
import { poseAtSample } from '../../support/timeline-pose-probes.ts';
import { compile } from '../../../src/compile.ts';
import { type Posable, posableFromText } from '../../../src/render.ts';
import { type CompileResult } from '../../../src/types.ts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The rotation `armB` is keyed to at t=1, in the track's own delta units. */
const BLEND_B_TURN = 25;

/** The model DT09 and DT10 state. Every corner moves, including the origin one. */
export const BLEND_TRANSFORM = { kind: 'affine', scale: [1.4, 0.8], about: [-5, -3] };

/** `[dx, dy]` the stated affine gives a vertex sitting at `(x, y)`, derived here. */
function blendDisplacement(x: number, y: number): [number, number] {
  const [sx, sy] = BLEND_TRANSFORM.scale;
  const [ax, ay] = BLEND_TRANSFORM.about;
  return [(sx - 1) * (x - ax), (sy - 1) * (y - ay)];
}

export function runBlendCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // --- DT09/DT10: a model over a mesh two bones share (issue #389) ----------
  //
  // The refusal DT05 used to assert said a multi-bone attachment has "no single
  // space to evaluate a model in". True of the deform ARRAY, false of the model:
  // the vertex has one setup world position whatever its weighting, and a world
  // displacement `D` written into influence `i` as `Mᵢ⁻¹·D` composes back to
  // `D · Σ wᵢ = D`. These two cases are what makes that a measurement.
  //
  // 🚨 spine-core is the oracle and nothing here compares the compiler with
  // itself. Every expected number below is either READ off the posed skeleton
  // (the setup world position of each vertex, the world rotation each bone is
  // actually in) or derived in this file from the affine's own definition
  // (`blendDisplacement`). ⚠️ `TC04` was deleted for being the other thing — a
  // reading checked against the same closed form the code runs — and the shape
  // to avoid is exactly that.
  const blendDirs = writeProbeRig(blendRig());
  const blendMotion = (tracks: Array<Record<string, unknown>>): Record<string, unknown> =>
    timelineMotion({
      duration: 1,
      loop: false,
      tracks,
      deform: [{ slot: 'band', attachment: 'band', keys: [{ t: 0 }, { t: 1, transform: BLEND_TRANSFORM }] }],
    });
  /** Compile the blended quad, optionally forge the artifact, and load it. */
  const blendPosable = (
    motion: Record<string, unknown>,
    mutate?: (skeleton: Record<string, unknown>, built: CompileResult) => void,
  ): Posable => {
    const motionPath = join(blendDirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
    const built = compile({ rigPath: blendDirs.rigPath, motionPath, outDir: blendDirs.outDir, imagesDir: blendDirs.dir });
    let text = built.skeletonText;
    if (mutate) {
      const skeleton = JSON.parse(text) as Record<string, unknown>;
      mutate(skeleton, built);
      text = `${JSON.stringify(skeleton, null, 2)}\n`;
    }
    return posableFromText(text, built.atlasText, blendDirs.outDir);
  };
  /** Where every vertex sits at t=0 and at t=1, posed by spine-core. */
  const blendMoves = (posable: Posable): Array<{ setup: [number, number]; moved: [number, number] }> => {
    const before = poseAtSample(posable.data, 'move', 1, 0);
    const after = poseAtSample(posable.data, 'move', 1, 1);
    return BLEND_WORLD.map((_, v) => ({ setup: worldVertex(before, 'band', v), moved: worldVertex(after, 'band', v) }));
  };

  const still = blendMoves(blendPosable(blendMotion([])));
  // The claim: with every bone still in its setup pose, each vertex lands at its
  // own setup world position plus the displacement the affine states THERE. The
  // setup position is spine-core's; the displacement is this file's arithmetic.
  const stillErrors = still.map(({ setup, moved }) => {
    const [dx, dy] = blendDisplacement(setup[0], setup[1]);
    return Math.hypot(moved[0] - (setup[0] + dx), moved[1] - (setup[1] + dy));
  });
  const stillWorst = Math.max(...stillErrors);
  say(
    'DT09_A_MODEL_OVER_A_TWO_BONE_MESH_LANDS_EVERY_VERTEX_WHERE_THE_CLOSED_FORM_SAYS',
    stillWorst < 2e-3 && still.length === 4,
    still
      .map(({ setup, moved }, v) => {
        const [dx, dy] = blendDisplacement(setup[0], setup[1]);
        return (
          `v${v} (armB ${BLEND_B_SHARE[v]}) setup (${setup[0].toFixed(3)}, ${setup[1].toFixed(3)}) + ` +
          `(${dx.toFixed(3)}, ${dy.toFixed(3)}) -> posed (${moved[0].toFixed(3)}, ${moved[1].toFixed(3)}), ` +
          `off by ${stillErrors[v].toExponential(2)}`
        );
      })
      .join(' | '),
    'the compiler writes one Mᵢ⁻¹·D pair per INFLUENCE and the runtime sums them; the only way to know it summed ' +
      'back to D is to let spine-core do the summing',
  );

  // And the half the arithmetic is actually FOR: when a bone moves, the
  // displacement is carried by the same blend the vertex is. `armA` does not
  // move, so its share of the displacement stays `D`; `armB` turns, so its share
  // arrives rotated by however far it turned — and the rotation is read off the
  // posed bone rather than assumed from the track's own number, because a
  // `rotate` key is a delta on the setup rotation and this case must not depend
  // on remembering that.
  //
  // ⚠️ The vertex is carried by the turning bone as well, so the displacement
  // has to be isolated: the SAME bone track is compiled twice, once with the
  // deform key and once without, and what is measured is the difference between
  // the two at the same time. Reading it off one build would measure the bone
  // move and the deform together and call the sum the deform.
  const carriedTracks = [{ bone: 'armB', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [BLEND_B_TURN] }] }];
  const carriedWith = blendPosable(blendMotion(carriedTracks));
  const carriedWithout = blendPosable(timelineMotion({ duration: 1, loop: false, tracks: carriedTracks }));
  const boneBefore = poseAtSample(carriedWithout.data, 'move', 1, 0);
  const boneAfter = poseAtSample(carriedWithout.data, 'move', 1, 1);
  const deformed = poseAtSample(carriedWith.data, 'move', 1, 1);
  const turned =
    boneAfter.findBone('armB')!.appliedPose.getWorldRotationX() - boneBefore.findBone('armB')!.appliedPose.getWorldRotationX();
  const turnedRad = (turned * Math.PI) / 180;
  const carriedErrors = BLEND_WORLD.map((_, v) => {
    const setup = worldVertex(boneBefore, 'band', v);
    const [dx, dy] = blendDisplacement(setup[0], setup[1]);
    // armB's share of the displacement turns with armB; armA's does not.
    const b = BLEND_B_SHARE[v];
    const rx = dx * Math.cos(turnedRad) - dy * Math.sin(turnedRad);
    const ry = dx * Math.sin(turnedRad) + dy * Math.cos(turnedRad);
    const want: [number, number] = [(1 - b) * dx + b * rx, (1 - b) * dy + b * ry];
    const plain = worldVertex(boneAfter, 'band', v);
    const moved = worldVertex(deformed, 'band', v);
    const got: [number, number] = [moved[0] - plain[0], moved[1] - plain[1]];
    return { v, got, want, off: Math.hypot(got[0] - want[0], got[1] - want[1]) };
  });
  const carriedWorst = Math.max(...carriedErrors.map((e) => e.off));
  say(
    'DT10_A_MOVING_BONE_CARRIES_ITS_SHARE_OF_THE_DISPLACEMENT',
    carriedWorst < 2e-3 && Math.abs(turned - BLEND_B_TURN) < 1e-3,
    `armB turned ${turned.toFixed(4)}°; ` +
      carriedErrors
        .map(
          (e) =>
            `v${e.v} (armB ${BLEND_B_SHARE[e.v]}) moved (${e.got[0].toFixed(3)}, ${e.got[1].toFixed(3)}) against ` +
            `(${e.want[0].toFixed(3)}, ${e.want[1].toFixed(3)}), off by ${e.off.toExponential(2)}`,
        )
        .join(' | '),
    'this is the behaviour the issue claims over an approximation of it: the vertex fully on the turning bone takes ' +
      'the displacement rotated, the vertex fully off it takes the displacement unturned, and the two shared corners ' +
      'take the weighted blend of both — with no key anywhere stating any of that',
  );

  // --- DT11: the two ways the expansion goes wrong, and DT09 seeing them ----
  //
  // 🚨 A gate nobody has seen fail is not a gate, and DT09 measures a difference
  // of a few pixels — a measurement that generous has to be shown rejecting
  // something. The two mutants are the two mistakes the expansion invites, and
  // they are forged into the ARTIFACT rather than into the compiler so they run
  // on every selftest instead of living in a comment:
  //
  //   one influence  — the displacement written into a vertex's FIRST pair and
  //                    zeros into the rest. The single-influence corners are
  //                    untouched, so this is only visible on the shared ones,
  //                    which is why the fixture has two of them.
  //   no inverse     — the world displacement written into every pair verbatim.
  //                    The runtime then applies each bone's rotation TO it
  //                    instead of undoing it, so the corner on the 60° bone is
  //                    off by the whole turn.
  //
  // ⚠️ Neither is refused by a validator assertion and neither could be: both
  // produce a well-formed rig of the right length, and only the compiler knows
  // which deformation was asked for. That is what makes this control the gate
  // rather than an illustration of one.
  const blendInfluenceCounts = (skeleton: Record<string, unknown>): number[] => {
    const skins = skeleton.skins as Array<{ attachments: { band: { band: { vertices: number[] } } } }>;
    const run = skins[0].attachments.band.band.vertices;
    const counts: number[] = [];
    for (let i = 0; i < run.length; ) {
      const n = run[i++];
      counts.push(n);
      i += n * 4;
    }
    return counts;
  };
  const blendDeformKey = (skeleton: Record<string, unknown>): { vertices: number[] } => {
    const animations = skeleton.animations as Record<
      string,
      { attachments: { default: { band: { band: { deform: Array<{ vertices?: number[] }> } } } } }
    >;
    return animations.move.attachments.default.band.band.deform[1] as { vertices: number[] };
  };
  const worstOf = (posable: Posable): number =>
    Math.max(
      ...blendMoves(posable).map(({ setup, moved }) => {
        const [dx, dy] = blendDisplacement(setup[0], setup[1]);
        return Math.hypot(moved[0] - (setup[0] + dx), moved[1] - (setup[1] + dy));
      }),
    );
  const oneInfluence = worstOf(
    blendPosable(blendMotion([]), (skeleton) => {
      const counts = blendInfluenceCounts(skeleton);
      const key = blendDeformKey(skeleton);
      const kept: number[] = [];
      for (let v = 0, k = 0; v < counts.length; v++) {
        for (let n = 0; n < counts[v]; n++, k++) kept.push(n === 0 ? key.vertices[2 * k] : 0, n === 0 ? key.vertices[2 * k + 1] : 0);
      }
      key.vertices = kept;
    }),
  );
  const noInverse = worstOf(
    blendPosable(blendMotion([]), (skeleton, built) => {
      const counts = blendInfluenceCounts(skeleton);
      const key = blendDeformKey(skeleton);
      // `offsets` is the model's own per-vertex world displacement — the very
      // thing the inverse is supposed to be applied to.
      const displacement = built.deformTransforms[0].offsets;
      const raw: number[] = [];
      for (let v = 0; v < counts.length; v++) {
        for (let n = 0; n < counts[v]; n++) raw.push(displacement[2 * v], displacement[2 * v + 1]);
      }
      key.vertices = raw;
    }),
  );
  say(
    'DT11_THE_EXPANSION_IS_RED_FIRST_ON_ONE_INFLUENCE_AND_ON_A_MISSING_INVERSE',
    // ⚠️ The third clause is the one that keeps the first two apart. Both
    // mutants are worst on the same vertex, and at a bone angle of 60° they are
    // worst by exactly the same amount — one number standing for two checks.
    oneInfluence > 0.5 && noInverse > 0.5 && Math.abs(oneInfluence - noInverse) > 0.5 && stillWorst < 2e-3,
    `the honest build is off by ${stillWorst.toExponential(2)}; writing D into one influence only is off by ` +
      `${oneInfluence.toFixed(4)}; writing D with no bone inverse is off by ${noInverse.toFixed(4)}`,
    'both mutants load, gate and animate — the deform array is the right length and every number in it is finite, so ' +
      'nothing but a measurement of where the vertices actually go can tell them from the correct run',
  );
}
