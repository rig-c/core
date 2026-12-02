import { type ProbeDirs, refusal } from '../support/probe-refusal.ts';
import { writeProbeRig, writeProbePng, writeOverlayProbePng } from '../support/probe-rig.ts';
import { PATH_LENGTH_OPEN_VERTICES, PATH_RIG, pathMotion, PATH_MOVE, PATH_RIDE_CONSTRAINT } from '../support/rig-fixture-variants.ts';
import { join, dirname, resolve } from 'node:path';
import { writeFileSync, readFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { compile, CompileError, editorNamesInOrder } from '../../src/compile.ts';
import { posableFromText } from '../../src/render.ts';
import {
  PathAttachment,
  Skeleton,
  Physics,
  PathConstraint,
  Slider,
  IkConstraint,
  AtlasAttachmentLoader,
  type TextureAtlasRegion,
  TextureAtlas,
  SkeletonJson,
  Sequence,
  type SkeletonData,
  MathUtils,
  PhysicsConstraint,
  TransformConstraint,
  PhysicsConstraintPose,
  Inherit,
  Property,
} from '@esotericsoftware/spine-core';
import { ROOT } from '../support/root.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { gateProbe } from '../support/gate-probe.ts';
import { timelinePosable, poseAtSample, PROBE_BLOCK_ONLY_SKIN } from '../support/timeline-pose-probes.ts';
import { gateProbeArtifacts } from '../support/probe-build.ts';
import { docRecord, docRepathTwin } from '../support/document-skin-probes.ts';
import { docAnimationConstraints, type DocTimeline } from '../support/document-timeline-probes.ts';
import { validate, type ModelTwin, threadedModel } from '../support/supplier-journal.ts';
import { STATIC_MOTION } from '../support/static-motion.ts';
import type { RGBA } from '../../tools/plate.ts';
import { type Options, optsForFixture, ARTICULATED } from '../support/legacy-fixtures.ts';
import { parseAtlasText } from '../../src/atlas.ts';
import { modelDocument } from '../../src/model.ts';
import { runtimeCurveLengths, pathChainOf } from '../support/path-curve-probes.ts';
import {
  type ValidateProfile,
  VALIDATE_PROFILES,
  ASSERTION_NAMES,
  attachmentRegionJoins,
  timelineAddBehaviour,
} from '../../src/validate.ts';
import { ATLAS_EDIT_TWIN } from '../support/atlas-fixture-probes.ts';
import { differingJsonPaths } from '../support/ingest-json.ts';
import { loadedAttachments } from '../support/skeleton-probes.ts';
import { writeSeriesProbe, seriesFrame, SERIES_COUNT } from '../support/series-probe.ts';
import { runCli } from '../support/run-cli.ts';
import { skeletonDataFromText } from '../../src/deformmeasure.ts';

// ---------------------------------------------------------------------------
// two sliders meeting on one target (issue #402)
// ---------------------------------------------------------------------------
//
// ⭐ The shape a parameter-driven face has — one slider per axis, all of them on
// the same bones — and the one A37 had no opinion about. Two dials drive two
// animations that key the SAME bone, so "did they compose or did one erase the
// other" is a number this rig can be asked for rather than a claim.
//
// The arithmetic is chosen to be exact at the sample the controls read. At
// sample 2 of 4 the played animation has each dial at 22.5°, `scale` 0.011111
// (≈ 1/90) makes that time 0.25, and the two animations reach 30° and 75° at
// their own t=1 — so yaw contributes 7.50°, pitch 18.75°, and the three
// outcomes are 7.50 (yaw alone), 18.75 (pitch alone) and 26.25 (the sum). No
// tolerance can hide which of those a build landed on.
const SLIDER_PAIR_BONES = [
  { name: 'root' },
  // The base probe's own slots hang off `block`, so it stays.
  { name: 'block', parent: 'root', x: 0, y: 0, length: 12 },
  { name: 'yaw-dial', parent: 'root', x: 0, y: 40 },
  { name: 'pitch-dial', parent: 'root', x: 20, y: 40 },
  { name: 'flag', parent: 'root', x: 40, y: 0, length: 20 },
  { name: 'tilt', parent: 'root', x: 60, y: 0, length: 20 },
];

/** `writeProbeRig`'s own default skin, restated so a control can add skins beside it. */
const PROBE_DEFAULT_SKIN = {
  block: { block: { image: 'block.png' } },
  marker: { marker: { image: 'marker.png' } },
};

/** One slider on one dial, with whatever flags the case is about. */
function pairSlider(name: string, animation: string, bone: string, patch: Record<string, unknown> = {}): Record<string, unknown> {
  return { name, type: 'slider', animation, bone, property: 'rotate', scale: 0.011111, ...patch };
}

function sliderPairDirs(constraints: Array<Record<string, unknown>>, skins?: Record<string, unknown>): ProbeDirs {
  return writeProbeRig({ bones: SLIDER_PAIR_BONES, constraints, ...(skins ? { skins } : {}) });
}

/** The animations the sliders apply, plus `turn`, which is what a player is running. */
function sliderPairMotion(extra: Record<string, unknown> = {}): Record<string, unknown> {
  const ramp = (bone: string, at: number): Record<string, unknown> => ({
    duration: 1,
    loop: false,
    tracks: [{ bone, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [at] }] }],
  });
  return {
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {
      'yaw-pose': ramp('flag', 30),
      'pitch-pose': ramp('flag', 75),
      'tilt-pose': ramp('tilt', 75),
      turn: {
        duration: 1,
        loop: false,
        tracks: [
          { bone: 'yaw-dial', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [45] }] },
          { bone: 'pitch-dial', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [45] }] },
        ],
      },
      ...extra,
    },
  };
}

/** A closed path of four curves, in the 3K point encoding, deliberately asymmetric. */
const PATH_LENGTH_CLOSED_VERTICES = [
  -200, -40, -200, 40, -200, 120,
  -40, 240, 40, 240, 120, 240,
  280, 80, 280, 0, 280, -80,
  80, -200, 0, -200, -120, -200,
];

/** The probe rig one of those two paths makes, with a path constraint that poses it. */
function pathLengthRig(closed: boolean): Record<string, unknown> {
  return {
    bones: [
      { name: 'root' },
      { name: 'rider', parent: 'root', x: 0, y: 0, length: 20 },
    ],
    slots: [
      { name: 'track', bone: 'root', attachment: 'track' },
      { name: 'block', bone: 'rider', attachment: 'block' },
    ],
    skins: {
      default: {
        track: {
          track: {
            type: 'path',
            ...(closed ? { closed: true } : {}),
            vertexCount: 12,
            vertices: closed ? PATH_LENGTH_CLOSED_VERTICES : PATH_LENGTH_OPEN_VERTICES,
          },
        },
        block: { block: { image: 'block.png' } },
      },
    },
    constraints: [
      {
        name: 'ride',
        type: 'path',
        bones: ['rider'],
        slot: 'track',
        positionMode: 'percent',
        spacingMode: 'percent',
        rotateMode: 'tangent',
        position: 0.25,
      },
    ],
  };
}

/** A motion spec whose only track drives that constraint's position. */
const PATH_LENGTH_MOTION = {
  spec: 'rigc-motion/1',
  archetype: 'static_probe',
  cut: 'static_probe',
  easings: {},
  animations: {
    move: {
      duration: 1,
      loop: false,
      tracks: [{ path: 'ride', property: 'position', keys: [{ t: 0, v: [0] }, { t: 1, v: [0.5] }] }],
    },
  },
};

/**
 * The float the file carries for `n`: since issue #716 every emitted number is
 * the shortest name of its float32, so an emitted length and a measured one
 * agree exactly when they land on the same float. Compared as floats rather
 * than as text so the compiler's formatter is not what judges its own output.
 */
function pathFloat(n: number): number {
  return Math.fround(n);
}

/** The sampler rigc ran until #560, kept as the thing the controls must NOT read back. */
function chordCurveLengths(chain: number[], samples: number): number[] {
  const out: number[] = [];
  let total = 0;
  for (let c = 0; c + 6 < chain.length - 1; c += 6) {
    const x1 = chain[c];
    const y1 = chain[c + 1];
    const cx1 = chain[c + 2];
    const cy1 = chain[c + 3];
    const cx2 = chain[c + 4];
    const cy2 = chain[c + 5];
    const x2 = chain[c + 6];
    const y2 = chain[c + 7];
    let px = x1;
    let py = y1;
    for (let s = 1; s <= samples; s++) {
      const t = s / samples;
      const u = 1 - t;
      const a = u * u * u;
      const b = 3 * u * u * t;
      const d = 3 * u * t * t;
      const e = t * t * t;
      const x = a * x1 + b * cx1 + d * cx2 + e * x2;
      const y = a * y1 + b * cy1 + d * cy2 + e * y2;
      total += Math.hypot(x - px, y - py);
      px = x;
      py = y;
    }
    out.push(total);
  }
  return out;
}

/** What one path fixture gives a control: what rigc wrote, and what the runtime says. */
interface PathLengthReading {
  /** The `lengths` array rigc emitted. */
  emitted: number[];
  /** The path attachment's own `vertexCount`, as the emitted file states it. */
  vertexCount: number;
  /**
   * The emitted vertices. The fixture's path slot hangs off `root` at the origin
   * with no rotation, so these ARE the world points the compiler measured — which
   * is what lets a control recompute the emitted figure exactly rather than to a
   * tolerance the runtime's own posed shear would set.
   */
  vertices: number[];
  /** `PathConstraint.curves` off a posed skeleton with `constantSpeed` forced on. */
  curves: number[];
  /** The world chain the runtime measured those `curves` from. */
  world: number[];
  /** `PathAttachment.worldVerticesLength`, read off the loaded attachment. */
  worldVerticesLength: number;
}

/**
 * Compile one path fixture and read both sides of the comparison off it.
 *
 * `constantSpeed` is forced ON after the parse, because the two branches of
 * `computeWorldPositions` are exactly "read the stored `lengths`" and "measure
 * them", and only the second one leaves the runtime's own arithmetic somewhere a
 * control can see it.
 */
function readPathLengths(closed: boolean): PathLengthReading {
  const dirs = writeProbeRig(pathLengthRig(closed));
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(PATH_LENGTH_MOTION, null, 2)}\n`);
  const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
  const skeleton = JSON.parse(built.skeletonText) as {
    skins: Array<{
      name: string;
      attachments: Record<string, Record<string, { lengths?: number[]; vertexCount?: number; vertices?: number[] }>>;
    }>;
  };
  const attachment = skeleton.skins.find((skin) => skin.name === 'default')!.attachments.track.track;
  const data = posableFromText(built.skeletonText, built.atlasText, dirs.outDir).data;
  for (const skin of data.skins) {
    for (const entry of skin.getAttachments()) {
      if (entry.attachment instanceof PathAttachment) entry.attachment.constantSpeed = true;
    }
  }
  const posed = new Skeleton(data);
  posed.setupPose();
  posed.update(0);
  posed.updateWorldTransform(Physics.reset);
  const constraint = posed.findConstraint('ride', PathConstraint)!;
  const loaded = constraint.slot.appliedPose.attachment as PathAttachment;
  return {
    emitted: attachment.lengths ?? [],
    vertexCount: attachment.vertexCount ?? 0,
    vertices: attachment.vertices ?? [],
    curves: constraint.curves.slice(),
    world: constraint.world.slice(),
    worldVerticesLength: loaded.worldVerticesLength,
  };
}

function runPathAndSliderSuite(): number {
  const dirs = writeProbeRig(PATH_RIG);
  let bad = 0;
  console.log('\n── path constraints, sliders and per-skin lists (self-contained: a straight 180-long path) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const near = (a: number, b: number, tol = 1e-4): boolean => Math.abs(a - b) <= tol;
  const motion = pathMotion(PATH_MOVE);

  const gate = gateProbe(dirs, motion);
  const wanted = [
    'A33_VERTEX_ATTACHMENT_GEOMETRY',
    'A34_CONSTRAINT_TIMELINE_TARGETS',
    'A36_PATH_CONSTRAINT_EFFECTIVE',
    'A37_SLIDER_CONSTRAINT_EFFECTIVE',
    'A38_SKIN_MEMBERS_ARE_SKIN_REQUIRED',
  ];
  say(
    'CONTROL_A_PATH_A_SLIDER_AND_TWO_SKINS_ARE_GREEN',
    gate.failures.length === 0 && wanted.every((a) => gate.passed.includes(a)),
    gate.failures.length === 0
      ? `${gate.passed.length} assertions ran; ${wanted.filter((a) => !gate.passed.includes(a)).join(', ') || 'all five new ones ran'}`
      : `[${gate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'a suite of refusals cannot tell a compiler that emits nothing from one that emits the right thing',
  );

  const data = timelinePosable(dirs, motion).data;
  const boneOf = (skeleton: Skeleton, name: string) => skeleton.bones.find((b) => b.data.name === name)!.appliedPose;

  // --- the path: is the bone ON the curve? ---------------------------------
  const emitted = JSON.parse(
    compile({
      rigPath: dirs.rigPath,
      motionPath: join(dirs.dir, 'probe.motion.json'),
      outDir: dirs.outDir,
      imagesDir: dirs.dir,
    }).skeletonText,
  ) as Record<string, unknown>;
  // ⚠️ By NAME, not `skins[0]`. `PATH_RIG` declares two skins, and the positional
  // read was correct only because rigc pins `default` first — so the plant that
  // takes the pinning away (issue #541) threw HERE, 469 cases before `PS61`, the
  // row written to catch it. A control placed behind an unrelated positional read
  // is worse than a missing one: the run still goes red and names the wrong thing.
  const emittedPath = (
    (emitted.skins as Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }>)
      .find((skin) => skin.name === 'default')!.attachments.track.track
  );
  say(
    'PS01_the_path_lengths_are_MEASURED_off_the_geometry',
    // Three entries for two curves since issue #804: `vertexCount / 3`, the
    // parser's allocation, the third being the wrap-around curve from x = 180
    // back to x = 0 through the outer handles — 360 on this straight line.
    Array.isArray(emittedPath.lengths) &&
      (emittedPath.lengths as number[]).length === 3 &&
      near((emittedPath.lengths as number[])[0], 90) &&
      near((emittedPath.lengths as number[])[1], 180) &&
      near((emittedPath.lengths as number[])[2], 360),
    `lengths = [${(emittedPath.lengths as number[]).join(', ')}] for two curves whose knots sit at x = 0, 90, 180, and the wrap-around curve back to 0`,
    'the field has no parser default and a restated number that disagrees with the vertices is invisible until constantSpeed is false',
  );

  const setup = poseAtSample(data, 'move', 4, 0);
  const riderSetup = boneOf(setup, 'rider');
  say(
    'PS02_a_bone_lands_on_the_path_at_the_position_it_was_given',
    near(riderSetup.worldX, 0) && near(riderSetup.worldY, 0),
    `at position 0 the rider is at (${riderSetup.worldX.toFixed(4)}, ${riderSetup.worldY.toFixed(4)}); ` +
      `the setup constraint's own position 0.25 puts it at ${boneOf(
        poseAtSample(timelinePosable(dirs, pathMotion({ duration: 0, loop: false, tracks: [] })).data, 'move', 4, 0),
        'rider',
      ).worldX.toFixed(4)}`,
    'PathConstraint.update returns before touching a bone unless the slot shows a path, so "it moved at all" is the claim',
  );

  const riderAt = (sample: number): [number, number] => {
    const bone = boneOf(poseAtSample(data, 'move', 4, sample), 'rider');
    return [bone.worldX, bone.worldY];
  };
  const walk = [0, 1, 2, 4].map(riderAt);
  say(
    'PS03_a_position_timeline_slides_the_bone_along_the_path',
    walk.every(([, y]) => near(y, 0)) &&
      near(walk[0][0], 0) &&
      near(walk[1][0], 22.5) &&
      near(walk[2][0], 45) &&
      near(walk[3][0], 90),
    `worldX ${walk.map(([x]) => x.toFixed(3)).join(' -> ')} for position 0 -> 0.5 over a 180-long path`,
    'position is a fraction of the arc length under Percent, so 0.125 of 180 is 22.5 and any other number is a wrong traversal',
  );

  const slowDirs = writeProbeRig({
    ...PATH_RIG,
    skins: {
      ...PATH_RIG.skins,
      default: {
        attachments: {
          ...PATH_RIG.skins.default.attachments,
          track: { track: { ...PATH_RIG.skins.default.attachments.track.track, constantSpeed: false } },
        },
      },
    },
  });
  const slowRider = boneOf(poseAtSample(timelinePosable(slowDirs, motion).data, 'move', 4, 2), 'rider');
  say(
    'PS04_constantSpeed_false_lands_in_the_same_place_as_true',
    near(slowRider.worldX, 45) && near(slowRider.worldY, 0),
    `with constantSpeed false the rider is at x=${slowRider.worldX.toFixed(4)}, where the re-measuring traversal puts it at 45`,
    'this is the only case that reads the emitted lengths at all: `false` trusts them, `true` recomputes, and a wrong array shows up as a different place',
  );

  // A path weighted across two bones 180 apart is the one shape where measuring
  // the arc length in a bone's own space and measuring it in the world give
  // different answers.
  const spanDirs = writeProbeRig({
    ...PATH_RIG,
    bones: [...PATH_RIG.bones, { name: 'left', parent: 'root', x: 0, y: 0 }, { name: 'right', parent: 'root', x: 180, y: 0 }],
    skins: {
      ...PATH_RIG.skins,
      default: {
        attachments: {
          ...PATH_RIG.skins.default.attachments,
          track: {
            track: {
              type: 'path',
              vertexCount: 9,
              weights: [-30, 0, 30, 60, 90, 120, 150, 180, 210].map((x, i) =>
                i < 5 ? [{ bone: 'left', x, y: 0, weight: 1 }] : [{ bone: 'right', x: x - 180, y: 0, weight: 1 }],
              ),
            },
          },
        },
      },
    },
  });
  const spanRider = boneOf(poseAtSample(timelinePosable(spanDirs, motion).data, 'move', 4, 2), 'rider');
  say(
    'PS05_a_weighted_path_is_measured_in_WORLD_space',
    near(spanRider.worldX, 45) && near(spanRider.worldY, 0),
    `the same curve bound half to a bone at x=0 and half to one at x=180 puts the rider at x=${spanRider.worldX.toFixed(4)}`,
    'each influence has to go to the world through its OWN bone before the arc length is summed; a per-attachment shortcut gets this one wrong',
  );

  // --- the slider: does the animation it applies actually arrive? -----------
  const dialAt = (sample: number): { time: number; flag: number; knob: number } => {
    const skeleton = poseAtSample(data, 'move', 4, sample);
    return {
      time: skeleton.findConstraint('dial', Slider)!.appliedPose.time,
      flag: boneOf(skeleton, 'flag').rotation,
      knob: boneOf(skeleton, 'knob').rotation,
    };
  };
  const dial0 = dialAt(0);
  const dialHalf = dialAt(2);
  const dialEnd = dialAt(4);
  say(
    'PS06_a_slider_maps_a_bone_property_to_the_time_of_the_animation_it_applies',
    near(dial0.flag, 0) && near(dialHalf.flag, 45, 0.01) && near(dialEnd.flag, 90, 0.01) && near(dialHalf.time, 0.5, 0.01),
    `knob ${dial0.knob.toFixed(1)}° -> ${dialHalf.knob.toFixed(1)}° -> ${dialEnd.knob.toFixed(1)}° drives slider time ` +
      `${dial0.time.toFixed(3)} -> ${dialHalf.time.toFixed(3)} -> ${dialEnd.time.toFixed(3)}, and the animation it applies ` +
      `puts flag at ${dial0.flag.toFixed(1)}° -> ${dialHalf.flag.toFixed(1)}° -> ${dialEnd.flag.toFixed(1)}°`,
    'nothing else in this format applies an animation, so the only proof that a slider works is a bone moving that no timeline in the playing animation touches',
  );

  const muted = timelinePosable(
    dirs,
    pathMotion({
      duration: 1,
      loop: false,
      tracks: [
        { bone: 'knob', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [90] }] },
        { slider: 'dial', property: 'mix', keys: [{ t: 0, v: [0] }, { t: 1, v: [0] }] },
      ],
    }),
  ).data;
  const mutedFlag = boneOf(poseAtSample(muted, 'move', 4, 2), 'flag').rotation;
  say(
    'PS07_a_slider_mix_timeline_mutes_it',
    near(mutedFlag, 0),
    `with the mix keyed to 0 while the dial still turns to 45°, flag stays at ${mutedFlag.toFixed(3)}°`,
    'update() returns on mix 0, so a mix timeline is the difference between a slider that is off and one nobody keyed',
  );

  // --- the per-skin lists: which skin has the bone? ------------------------
  const withSkin = (skin: string | null): { active: boolean; ik: boolean; rotation: number } => {
    const skeleton = new Skeleton(data);
    if (skin) skeleton.setSkin(skin);
    skeleton.setupPose();
    skeleton.update(0);
    skeleton.updateWorldTransform(Physics.reset);
    const bone = skeleton.bones.find((b) => b.data.name === 'pauldron')!;
    return {
      active: bone.active,
      ik: skeleton.findConstraint('pauldron-ik', IkConstraint)!.active,
      rotation: bone.appliedPose.getWorldRotationX(),
    };
  };
  const bare = withSkin(null);
  const asDefault = withSkin('default');
  const armoured = withSkin('armoured');
  say(
    'PS08_a_per_skin_list_gates_which_bones_and_constraints_are_active',
    !bare.active && !bare.ik && !asDefault.active && armoured.active && armoured.ik &&
      near(asDefault.rotation, 0) && near(armoured.rotation, 90),
    `pauldron active: no skin ${String(bare.active)}, "default" ${String(asDefault.active)}, "armoured" ` +
      `${String(armoured.active)}; its IK ${String(armoured.ik)} under "armoured", and the bone poses to ` +
      `${armoured.rotation.toFixed(2)}° there against ${asDefault.rotation.toFixed(2)}° elsewhere`,
    'the pose is the claim: skinRequired members are switched off until a skin names them, and "listed" without the flag would look identical here',
  );

  // --- the refusals ---------------------------------------------------------
  const noPath = refusal(
    writeProbeRig({
      ...PATH_RIG,
      constraints: [{ ...PATH_RIG.constraints[0], slot: 'block' }, PATH_RIG.constraints[1], PATH_RIG.constraints[2]],
    }),
    motion,
  );
  say(
    'PS09_a_path_constraint_on_a_slot_with_no_path_is_refused',
    noPath !== null && noPath.includes('has no path attachment in any skin'),
    noPath === null ? 'the compile went through' : `refused with: ${noPath}`,
    'PathConstraint.update returns on its first line unless the slot shows a path, so the constraint loads, reports its mixes and moves nothing',
  );

  const pathAttachment = (patch: Record<string, unknown>): ProbeDirs =>
    writeProbeRig({
      ...PATH_RIG,
      skins: {
        ...PATH_RIG.skins,
        default: {
          attachments: {
            ...PATH_RIG.skins.default.attachments,
            track: { track: { ...PATH_RIG.skins.default.attachments.track.track, ...patch } },
          },
        },
      },
    });

  const notThree = refusal(pathAttachment({ vertexCount: 8, vertices: new Array(16).fill(0).map((_, i) => (i % 2 ? 0 : i * 10)) }), motion);
  say(
    'PS10_a_vertexCount_that_is_not_a_multiple_of_3_is_refused',
    notThree !== null && notThree.includes('not a multiple of 3'),
    notThree === null ? 'the compile went through' : `refused with: ${notThree}`,
    '`Utils.newArray(vertexCount / 3, 0)` accepts a fractional size without a word and the groups of six then straddle the knots',
  );

  const tooShort = refusal(pathAttachment({ vertexCount: 3, vertices: [0, 0, 30, 0, 60, 0] }), motion);
  say(
    'PS11_an_open_path_with_less_than_one_curve_is_refused',
    tooShort !== null && tooShort.includes('needs at least 6'),
    tooShort === null ? 'the compile went through' : `refused with: ${tooShort}`,
    'an open path drops its first and last point, so three of them leave a one-point chain and no curve at all',
  );

  // `PS12` stood here and required an authored `lengths` to be refused. Issue
  // #804 retired it: a stated array is the record of what the editor measured,
  // on a pose rigc cannot reproduce, so it is carried — `PS185`, and `PS188`–
  // `PS189` for the shapes that are still refused.

  const badMode = refusal(
    writeProbeRig({
      ...PATH_RIG,
      constraints: [{ ...PATH_RIG.constraints[0], rotateMode: 'CHAINSCALE' }, PATH_RIG.constraints[1], PATH_RIG.constraints[2]],
    }),
    motion,
  );
  say(
    'PS13_an_enum_name_the_parser_cannot_resolve_is_refused',
    badMode !== null && badMode.includes('rotateMode is "CHAINSCALE"') && badMode.includes('first letter'),
    badMode === null ? 'the compile went through' : `refused with: ${badMode}`,
    'enumValue uppercases the first letter and nothing else, so an unresolved name is assigned as undefined and the constraint runs a mode nobody chose',
  );

  const noAnimation = refusal(
    writeProbeRig({
      ...PATH_RIG,
      constraints: [PATH_RIG.constraints[0], { ...PATH_RIG.constraints[1], animation: 'dial-posee' }, PATH_RIG.constraints[2]],
    }),
    motion,
  );
  say(
    'PS14_a_slider_naming_an_animation_the_motion_spec_lacks_is_refused',
    noAnimation !== null && noAnimation.includes('which the motion spec does not declare') && noAnimation.includes('dial-pose'),
    noAnimation === null ? 'the compile went through' : `refused with: ${noAnimation}`,
    'a slider is the one field in a rig spec that points across the file boundary, and the parser resolves it in a second pass and throws',
  );

  const bothModels = refusal(
    writeProbeRig({
      ...PATH_RIG,
      constraints: [PATH_RIG.constraints[0], { ...PATH_RIG.constraints[1], time: 0.5 }, PATH_RIG.constraints[2]],
    }),
    motion,
  );
  say(
    'PS15_a_slider_that_mixes_its_two_models_is_refused',
    bothModels !== null && bothModels.includes('declares both a "bone" and "time"'),
    bothModels === null ? 'the compile went through' : `refused with: ${bothModels}`,
    '`bone` switches the whole model and the parser reads `time` only in the other branch, so it would be dropped in silence',
  );

  const unflagged = refusal(
    writeProbeRig({
      ...PATH_RIG,
      bones: PATH_RIG.bones.map((b) => (b.name === 'pauldron' ? { ...b, skin: undefined } : b)),
    }),
    motion,
  );
  say(
    'PS16_a_skin_member_without_skin_true_is_refused',
    unflagged !== null && unflagged.includes('does not declare `"skin": true`'),
    unflagged === null ? 'the compile went through' : `refused with: ${unflagged}`,
    'updateCache starts a bone active unless it is skinRequired, so the list would change nothing and the rig would look skinned',
  );

  const orphan = refusal(
    writeProbeRig({ ...PATH_RIG, skins: { default: PATH_RIG.skins.default, armoured: { ik: ['pauldron-ik'] } } }),
    motion,
  );
  say(
    'PS17_a_skin_true_member_no_skin_activates_is_refused',
    orphan !== null && orphan.includes('but no skin activates it'),
    orphan === null ? 'the compile went through' : `refused with: ${orphan}`,
    'the other direction of the same switch, and the one that costs a pose: the bone is inactive under every skin there is',
  );

  const strayKey = refusal(
    writeProbeRig({
      ...PATH_RIG,
      skins: { ...PATH_RIG.skins, armoured: { bones: ['pauldron'], ik: ['pauldron-ik'], block: { block: { image: 'block.png' } } } },
    }),
    motion,
  );
  say(
    'PS18_a_slot_left_outside_a_long_form_skin_is_refused',
    strayKey !== null && strayKey.includes('Move it inside "attachments"'),
    strayKey === null ? 'the compile went through' : `refused with: ${strayKey}`,
    'the two spellings of a skin are told apart by these keys, so a slot beside them is an attachment table nobody would read',
  );

  const wrongType = refusal(
    dirs,
    pathMotion({
      duration: 1,
      loop: false,
      tracks: [{ path: 'dial', property: 'position', keys: [{ t: 0, v: [0] }, { t: 1, v: [0.5] }] }],
    }),
  );
  say(
    'PS19_keying_a_slider_as_a_path_constraint_is_refused_by_type',
    wrongType !== null && wrongType.includes('but the rig declares it as a "slider"'),
    wrongType === null ? 'the compile went through' : `refused with: ${wrongType}`,
    'findConstraint(name, PathConstraintData) resolves by name AND type, so a right name of the wrong type is a miss and the loader throws',
  );

  const deadSlider = gateProbe(
    writeProbeRig({
      ...PATH_RIG,
      constraints: [PATH_RIG.constraints[0], { ...PATH_RIG.constraints[1], animation: 'still', loop: true }, PATH_RIG.constraints[2]],
    }),
    {
      ...pathMotion(PATH_MOVE),
      animations: {
        ...(pathMotion(PATH_MOVE).animations as Record<string, unknown>),
        still: { duration: 0, loop: false, tracks: [] },
      },
    },
  );
  say(
    'PS20_A37_fires_on_a_slider_that_loops_an_empty_animation',
    deadSlider.failures.filter((f) => f.assertion === 'A37_SLIDER_CONSTRAINT_EFFECTIVE').length === 2,
    deadSlider.failures
      .filter((f) => f.assertion === 'A37_SLIDER_CONSTRAINT_EFFECTIVE')
      .map((f) => f.detail)
      .join(' | ') || 'A37 accepted a slider whose animation has no timelines and whose loop divides by its duration',
    'looping divides by the animation duration, so a zero-length one applies the animation at NaN — and an animation with no timelines applies nothing at all',
  );

  /**
   * `PATH_RIG`'s DEFAULT skin, by name.
   *
   * ⚠️ These mutants said `skins[0]`, which is the same skin only because rigc
   * pins `default` at index 0 — and `PATH_RIG` declares two. See the note at
   * `PS01`: a mutant that reaches through a positional read takes the run down
   * before the case that was written to catch the positional assumption.
   */
  const defaultSkinOf = (
    skeleton: Record<string, unknown>,
  ): { attachments: Record<string, Record<string, Record<string, unknown>>> } => {
    const skins = skeleton.skins as Array<{
      name: string;
      attachments: Record<string, Record<string, Record<string, unknown>>>;
    }>;
    return skins.find((skin) => skin.name === 'default')!;
  };

  const brokenPath = gateProbeArtifacts(
    dirs,
    motion,
    (skeleton) => {
      defaultSkinOf(skeleton).attachments.track.track.type = 'boundingbox';
    },
    'spine',
    {
      // The same polygon as a bounding box: the path's own fields are not a box's, and the reader refuses a field its kind does not carry.
      forge: (doc) => {
        const record = docRecord(doc, 'track', 'track');
        record.kind = 'boundingbox';
        for (const key of ['closed', 'constantSpeed', 'lengths']) delete record[key];
      },
    },
  );
  say(
    'PS21_A36_fires_when_the_constrained_slot_stops_showing_a_path',
    brokenPath.failures.some((f) => f.assertion === 'A36_PATH_CONSTRAINT_EFFECTIVE'),
    brokenPath.failures.find((f) => f.assertion === 'A36_PATH_CONSTRAINT_EFFECTIVE')?.detail ??
      'A36 accepted a path constraint whose slot shows no path',
    'the artifact is internally consistent — the slot exists, the attachment loads, every mix is 1 — and the constraint still does nothing',
  );

  const brokenLengths = gateProbeArtifacts(
    dirs,
    motion,
    (skeleton) => {
      (defaultSkinOf(skeleton).attachments.track.track.lengths as number[])[1] = 45;
    },
    'spine',
    { forge: (doc) => void ((docRecord(doc, 'track', 'track').lengths as number[])[1] = 45) },
  );
  say(
    'PS22_A33_fires_on_a_lengths_array_that_does_not_increase',
    brokenLengths.failures.some((f) => f.assertion === 'A33_VERTEX_ATTACHMENT_GEOMETRY'),
    brokenLengths.failures.find((f) => f.assertion === 'A33_VERTEX_ATTACHMENT_GEOMETRY')?.detail ??
      'A33 accepted a cumulative length that went backwards',
    'the array is cumulative, so a value below its predecessor is either a zero-length curve or an array shorter than the geometry',
  );

  const unflaggedArtifact = gateProbeArtifacts(
    dirs,
    motion,
    (skeleton) => {
      const bones = skeleton.bones as Array<Record<string, unknown>>;
      delete bones.find((b) => b.name === 'pauldron')!.skin;
    },
    'spine',
    // The same flag, off the document's bone (issue #1025, cut 4c-1).
    {
      forge: (doc) => {
        const bones = doc.bones as Array<Record<string, unknown>>;
        delete bones.find((b) => b.name === 'pauldron')!.skinRequired;
      },
    },
  );
  say(
    'PS23_A38_fires_on_a_listed_bone_that_is_not_skinRequired',
    unflaggedArtifact.failures.some((f) => f.assertion === 'A38_SKIN_MEMBERS_ARE_SKIN_REQUIRED'),
    unflaggedArtifact.failures.find((f) => f.assertion === 'A38_SKIN_MEMBERS_ARE_SKIN_REQUIRED')?.detail ??
      'A38 accepted a skin list whose member is active under every skin',
    'the pairing is what is wrong, so nothing else can see it: the bone loads, the list loads, and the skin changes nothing',
  );

  const emptyKeys = gateProbeArtifacts(
    dirs,
    motion,
    (skeleton) => {
      const animations = skeleton.animations as Record<string, Record<string, unknown>>;
      (animations.move.path as Record<string, Record<string, unknown[]>>).ride.position = [];
    },
    'spine',
    // The same key array emptied in the document (issue #1025, cut 4c-5): the reader refuses it, by the animation's name.
    {
      forge: (doc) => {
        const ride = (docAnimationConstraints(doc, 'move').path as Array<{ name: string; timelines: DocTimeline[] }>).find((t) => t.name === 'ride');
        const position = ride?.timelines.find((t) => t.name === 'position');
        if (position === undefined) throw new Error('the document\'s animation "move" keys no position on path "ride"');
        position.keys = [];
      },
    },
  );
  say(
    'PS24_A34_fires_on_a_path_timeline_with_no_keys',
    emptyKeys.failures.some((f) => f.assertion === 'A34_CONSTRAINT_TIMELINE_TARGETS'),
    emptyKeys.failures.find((f) => f.assertion === 'A34_CONSTRAINT_TIMELINE_TARGETS')?.detail ??
      'A34 accepted an empty key array on a path timeline',
    '`let keyMap = timelineMap[0]; if (!keyMap) continue;` — the group is walked, the timeline is skipped, and nothing is said',
  );

  // --- two sliders meeting on one target (issue #402) -----------------------
  const composedFlag = (constraints: Array<Record<string, unknown>>): number =>
    boneOf(poseAtSample(timelinePosable(sliderPairDirs(constraints), sliderPairMotion()).data, 'turn', 4, 2), 'flag').rotation;
  const yawSlider = (patch: Record<string, unknown> = {}) => pairSlider('yaw', 'yaw-pose', 'yaw-dial', patch);
  const pitchSlider = (patch: Record<string, unknown> = {}) => pairSlider('pitch', 'pitch-pose', 'pitch-dial', patch);
  const pairGate = (
    constraints: Array<Record<string, unknown>>,
    motionExtra: Record<string, unknown> = {},
    skins?: Record<string, unknown>,
  ): ReturnType<typeof validate> => gateProbe(sliderPairDirs(constraints, skins), sliderPairMotion(motionExtra));
  const a40Of = (report: ReturnType<typeof validate>): string[] =>
    report.failures.filter((f) => f.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET').map((f) => f.detail);

  const defaultPair = composedFlag([yawSlider(), pitchSlider()]);
  const swappedPair = composedFlag([pitchSlider(), yawSlider()]);
  const additivePair = composedFlag([yawSlider({ additive: true }), pitchSlider({ additive: true })]);
  const mixedPair = composedFlag([yawSlider({ additive: false }), pitchSlider({ additive: true })]);
  say(
    'PS25_two_sliders_on_one_bone_compose_only_when_the_LATER_one_is_additive',
    near(defaultPair, 18.75, 0.01) &&
      near(swappedPair, 7.5, 0.01) &&
      near(additivePair, 26.25, 0.01) &&
      near(mixedPair, 26.25, 0.01),
    `yaw contributes 7.50° and pitch 18.75°: both at the default pose flag at ${defaultPair.toFixed(4)}°, the same two ` +
      `with the constraints array swapped pose ${swappedPair.toFixed(4)}°, both additive pose ${additivePair.toFixed(4)}° ` +
      `and a non-additive yaw under an additive pitch poses ${mixedPair.toFixed(4)}°`,
    'the whole assertion below rests on this being an ERASURE rather than a blend, and on the erasing one being the later ' +
      'entry in the constraints array — both are read off a posed skeleton here rather than asserted',
  );

  const bothDefault = pairGate([yawSlider(), pitchSlider()]);
  const bothDefaultDetail = a40Of(bothDefault)[0] ?? '';
  say(
    'PS26_A40_fires_on_two_non_additive_sliders_that_key_one_bone',
    a40Of(bothDefault).length === 1 &&
      bothDefaultDetail.includes('bone "flag" rotate') &&
      bothDefaultDetail.includes('"yaw"') &&
      bothDefaultDetail.includes('"pitch"') &&
      bothDefaultDetail.includes('Today "pitch"'),
    a40Of(bothDefault).join(' | ') || 'A40 accepted two sliders whose animations key one bone with neither of them additive',
    'the rig PS25 measured at 18.75° — one axis of two alive — with every other assertion green',
  );

  const bothAdditive = pairGate([yawSlider({ additive: true }), pitchSlider({ additive: true })]);
  say(
    'PS27_two_ADDITIVE_sliders_on_one_bone_are_green',
    bothAdditive.failures.length === 0 && bothAdditive.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET'),
    bothAdditive.failures.length === 0
      ? `${bothAdditive.passed.length} assertions ran and A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET ${
          bothAdditive.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET') ? 'is one of them' : 'is NOT one of them'
        }`
      : `[${bothAdditive.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'the positive control, and the point of the whole rule: this is the CORRECT two-axis rig — PS25 poses it at 26.25°, ' +
      'the sum — so an assertion that refused it would have taken the feature away rather than gated it',
  );

  const mixedGate = pairGate([yawSlider({ additive: true }), pitchSlider({ additive: false })]);
  const mixedDetail = a40Of(mixedGate)[0] ?? '';
  say(
    'PS28_A40_fires_on_a_mixed_pair_whose_LATER_slider_is_not_additive',
    a40Of(mixedGate).length === 1 && mixedDetail.includes('Today "pitch"') && mixedDetail.includes('"yaw"'),
    a40Of(mixedGate).join(' | ') || 'A40 accepted an additive slider under a non-additive one',
    'the flag that decides is the LATER slider\'s: PS25 measures the same pair the other way round at 26.25° because a ' +
      'non-additive apply that runs FIRST is overwritten by nothing, and the assertion has to draw the line where the arithmetic does',
  );

  const disjoint = pairGate([yawSlider(), pairSlider('tilt', 'tilt-pose', 'pitch-dial')]);
  say(
    'PS29_two_sliders_on_DISJOINT_targets_are_green',
    disjoint.failures.length === 0 && disjoint.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET'),
    disjoint.failures.length === 0
      ? 'two non-additive sliders, one keying bone "flag" and one keying bone "tilt": A40 ' +
        `${disjoint.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET') ? 'ran and passed' : 'did NOT run'}`
      : `[${disjoint.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'the unit is spine-core\'s own propertyIds, so "two sliders" is never the finding — "two sliders on one property" is. ' +
      'A PASS rather than a SKIP because the comparison was made and answered',
  );

  const alone = pairGate([yawSlider()]);
  const aloneSkip = alone.skipped.find((s) => s.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET');
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). Two of the four
  // terms went unread — the failure list and the pass list — and the sentence
  // that printed instead was the SKIP itself, which is the control's own
  // success claim. Planted with `check()` recording a skipped assertion as
  // passed as well, this printed `SKIP: the skeleton declares 1 slider
  // constraint…` on the run where A40 was in the skips AND in `passed`.
  const aloneProbes = [
    ...(alone.failures.length === 0
      ? []
      : [`the single-slider rig failed ${alone.failures.length}: ${alone.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
    ...(aloneSkip === undefined ? ['A40 reported no skip at all on a single-slider rig'] : []),
    ...(aloneSkip !== undefined && !aloneSkip.reason.includes('1 slider constraint')
      ? [`the skip does not name the count it turned on: "${aloneSkip.reason}"`]
      : []),
    ...(alone.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET')
      ? ['A40 is in `passed` as well as in the skips — the vacuous pass beside the skip, which is the whole subject']
      : []),
  ];
  const aloneHeld = aloneProbes.length === 0;
  say(
    'PS30_one_non_additive_slider_leaves_A40_with_nothing_to_compare',
    aloneHeld,
    probeDetail(
      aloneHeld,
      aloneProbes,
      aloneSkip ? `SKIP: ${aloneSkip.reason}` : 'A40 did not report a skip on a single-slider rig',
      (count) => `${count} way(s) the single-slider rig is not the clean skip:`,
    ),
    'a lone non-additive slider is the ordinary case and must stay legal — and an assertion with nothing to look at reports ' +
      'SKIP, never a pass, or the count says a rig was checked for something nobody could check',
  );

  const skinned = pairGate(
    [yawSlider({ skin: true }), pitchSlider({ skin: true })],
    {},
    { default: PROBE_DEFAULT_SKIN, left: { slider: ['yaw'] }, right: { slider: ['pitch'] } },
  );
  say(
    'PS31_two_sliders_a_SKIN_SWITCH_keeps_apart_are_green',
    skinned.failures.length === 0 && skinned.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET'),
    skinned.failures.length === 0
      ? 'the same two non-additive sliders on bone "flag", each skinRequired and listed by a different skin: A40 ' +
        `${skinned.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET') ? 'ran and passed' : 'did NOT run'}`
      : `[${skinned.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'updateCache activates a skinRequired constraint only while the CURRENT skin lists it, and a skeleton wears one skin, ' +
      'so these two are never in the same frame — the exemption is structural, and this is the control that it exists',
  );

  const fade = {
    duration: 1,
    loop: false,
    tracks: [{ slot: 'marker', property: 'rgba', keys: [{ t: 0, v: [1, 1, 1, 1] }, { t: 1, v: [1, 1, 1, 0] }] }],
  };
  const dim = {
    duration: 1,
    loop: false,
    tracks: [{ slot: 'marker', property: 'rgba', keys: [{ t: 0, v: [1, 1, 1, 1] }, { t: 1, v: [0.2, 0.2, 0.2, 1] }] }],
  };
  const colours = pairGate(
    [
      pairSlider('fade', 'marker-fade', 'yaw-dial', { additive: true }),
      pairSlider('dim', 'marker-dim', 'pitch-dial', { additive: true }),
    ],
    { 'marker-fade': fade, 'marker-dim': dim },
  );
  const colourDetails = a40Of(colours);
  say(
    'PS32_A40_fires_when_the_shared_timeline_cannot_be_additive_AT_ALL',
    colourDetails.length === 2 &&
      colourDetails.some((d) => d.includes('slot "marker" rgb')) &&
      colourDetails.some((d) => d.includes('slot "marker" alpha')) &&
      colourDetails.every((d) => d.includes('writes its value outright whatever the flags say')) &&
      colourDetails.every((d) => d.includes('`RGBATimeline.apply` posed twice with `add` set')),
    colourDetails.join(' | ') || 'A40 accepted two additive sliders sharing one slot colour',
    'both sliders say `additive: true` and it buys them nothing: `RGBATimeline.apply1` never reads the flag, so the later ' +
      'one still overwrites — a message that told this author to set the flag they already set would be a gate teaching a ' +
      'fix that does not work. ⭐ Since #655 the message names what was MEASURED rather than what the class declares: ' +
      '`Timeline.additive` said the same thing here and said the wrong thing about two other classes, so this control ' +
      'pins the posed sentence and not the flag\'s',
  );

  const weighted = pairGate([yawSlider({ mix: 0.5 }), pitchSlider({ mix: 0.5 })]);
  const weightedSkip = weighted.skipped.find((s) => s.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET');
  // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498), and `S01`'s shape
  // one suite over: exactly one term of three went unread — that the gate came
  // back with nothing failing — and the other two have a branch that names
  // them. Planted with A37's mix floor raised so a half-mixed pair faults on
  // A37, the old detail printed `SKIP: 0 of the 2 slider constraints apply at
  // full authority …`, which is TRUE, COMPLETE and this control's own success
  // sentence: the skip is reported and the two failures standing beside it are
  // not, which is the whole subject.
  say(
    'PS33_two_sliders_BELOW_full_authority_are_left_alone',
    weighted.failures.length === 0 && weightedSkip !== undefined && weightedSkip.reason.includes('full authority'),
    `${weightedSkip ? `SKIP: ${weightedSkip.reason}` : 'A40 had an opinion about a pair of half-mixed sliders'}` +
      ` — ${
        weighted.failures.length === 0
          ? 'and nothing else on this rig failed'
          : `while ${weighted.failures.length} assertion(s) DID fail on the same rig: ` +
            `${weighted.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`
      }`,
    'at mix < 1 the apply is `current + (value + setup - current) * alpha` — a lerp FROM the pose it found, so the earlier ' +
      'slider still contributes. The erasure this rule refuses is only total at full authority, and a rule that fired here ' +
      'would be refusing a legitimate weighting',
  );

  const sweep = {
    duration: 1,
    loop: false,
    tracks: [{ bone: 'yaw-dial', property: 'rotate', keys: [{ t: 0, v: [-15] }, { t: 1, v: [15] }] }],
  };
  // -15°..+15° onto 0..1s: to = 0.5 at the neutral, 1/30 of a second per degree.
  const crossesZero = (patch: Record<string, unknown> = {}): Array<Record<string, unknown>> => [
    pairSlider('yaw', 'yaw-pose', 'yaw-dial', { from: 0, to: 0.5, scale: 1 / 30, ...patch }),
  ];
  const wrapped = refusal(sliderPairDirs(crossesZero()), sliderPairMotion({ sweep }));
  say(
    'PS34_a_rotate_slider_whose_range_crosses_zero_with_local_false_is_refused',
    wrapped !== null &&
      wrapped.includes('run from -15.000° to 15.000°') &&
      wrapped.includes('read as 345.000°') &&
      wrapped.includes('maps to time 12.000s') &&
      // …and the computed consequence, which this end shares with the other one
      // (issue #423): the window is -15°..15°, the reader returns [0, 360), so
      // 0°..15° is all of the circle that lands in the animation — 0.500s..1.000s
      // of it — and the 345° above 15° is held on the last frame.
      wrapped.includes("reaches only 0.500s..1.000s of the animation's 1s") &&
      wrapped.includes('95.8% of the circle — every reading above 15.000° — is held on the frame at 1.000s') &&
      wrapped.includes('"local": true'),
    wrapped === null ? 'the compile went through' : `refused with: ${wrapped}`,
    'FromRotate.value ends `if (value < 0) value += 360`, so the negative half of the axis is not merely wrong, it is ' +
      'unreachable — and the refusal has to carry the arithmetic, because the author cannot see the frame it pins to',
  );

  const unwrapped = pairGate(crossesZero({ local: true }), { sweep });
  const sweptData = timelinePosable(sliderPairDirs(crossesZero({ local: true })), sliderPairMotion({ sweep })).data;
  const swept = [0, 2, 4].map((sample) => boneOf(poseAtSample(sweptData, 'sweep', 4, sample), 'flag').rotation);
  say(
    'PS35_the_same_range_with_local_true_compiles_and_drives_its_whole_negative_half',
    unwrapped.failures.length === 0 && near(swept[0], 0, 0.01) && near(swept[1], 15, 0.01) && near(swept[2], 30, 0.01),
    `the dial sweeping -15° -> 0° -> +15° poses flag at ${swept.map((v) => `${v.toFixed(3)}°`).join(' -> ')}` +
      (unwrapped.failures.length ? ` — but the gate said [${unwrapped.failures.map((f) => f.assertion).join(', ')}]` : ''),
    'the refusal above is only worth having if the form it points at works: `local: true` reads `source.rotation` signed ' +
      'and unwrapped, so the negative half maps to the first half of the animation instead of past its end',
  );

  // --- the other end of the same circle (issue #417) ------------------------
  //
  // `[0, 360)` is the whole of what `FromRotate.value` produces under
  // `local: false`, so a range running PAST 360° is dead in exactly the way one
  // dipping below 0° is — and #405's refusal computed `highest` and never tested
  // it. These five cases are the pair: the two refusals, the proof that they are
  // two, the two shapes that must still build, and the boundary between them.
  //
  // ⭐ The numbers are chosen so no two of these cases can print the same figure.
  // The low end runs -15°..15°, reads 345° and lands at 12.000s; the high end
  // runs 300°..500°, reads 140° and lands at -0.800s; the boundary case runs
  // 160.001°..360.001°, reads 0.001° and lands at -0.400s. A sign flipped in
  // either branch, or the two branches collapsed into one, moves a number that no
  // other case here carries.
  //
  // 300° + 1s / 0.005 s-per-degree = 500°, which is issue #417's own example.
  const pastTheCircle = (patch: Record<string, unknown> = {}): Array<Record<string, unknown>> => [
    pairSlider('yaw', 'yaw-pose', 'yaw-dial', { from: 300, to: 0, scale: 0.005, ...patch }),
  ];
  /** A dial sweep over whatever range the case is about, for the two builds below. */
  const sweepFrom = (a: number, b: number): Record<string, unknown> => ({
    duration: 1,
    loop: false,
    tracks: [{ bone: 'yaw-dial', property: 'rotate', keys: [{ t: 0, v: [a] }, { t: 1, v: [b] }] }],
  });
  const overflowed = refusal(sliderPairDirs(pastTheCircle()), sliderPairMotion({ sweep: sweepFrom(300, 500) }));
  say(
    'PS36_a_rotate_slider_whose_range_runs_PAST_360_with_local_false_is_refused',
    overflowed !== null &&
      overflowed.includes('run from 300.000° to 500.000°') &&
      overflowed.includes('read as 140.000°') &&
      overflowed.includes('maps to time -0.800s') &&
      // The computed consequence, and the exact numbers issue #423's comment
      // derives in closed form: [0, 360) ∩ [300, 500] is 300°..360°, which maps
      // to 0.000s..0.300s, and the 300° below it is held on frame 0.
      overflowed.includes("reaches only 0.000s..0.300s of the animation's 1s") &&
      overflowed.includes('83.3% of the circle — every reading below 300.000° — is held on the frame at 0.000s') &&
      overflowed.includes('past 360°') &&
      overflowed.includes('move the range so it does not run past 360°') &&
      overflowed.includes('"local": true'),
    overflowed === null ? 'the compile went through' : `refused with: ${overflowed}`,
    'issue #417: `Math.atan2` returns (-180, 180] and the slider hands that reader an all-zero offsets array, so [0, 360) ' +
      'is its whole output — there is nothing above 360 to wrap FROM, and a bone turned to 500° reads 140° and selects a ' +
      'time the author never meant. Measured, this rig reaches only 0.000s..0.2995s of its own 1s animation. #405 ' +
      'computed this end of the range and tested only the other one',
  );

  say(
    'PS37_the_two_ends_are_two_refusals_and_neither_says_the_other_thing',
    wrapped !== null &&
      overflowed !== null &&
      wrapped.includes('below 0°') &&
      !wrapped.includes('past 360°') &&
      overflowed.includes('past 360°') &&
      !overflowed.includes('below 0°') &&
      wrapped.includes('does not cross 0°') &&
      !wrapped.includes('does not run past 360°') &&
      overflowed.includes('does not run past 360°') &&
      !overflowed.includes('does not cross 0°') &&
      // …and the arithmetic each carries is its own, not the other's.
      !wrapped.includes('140.000°') &&
      !overflowed.includes('345.000°'),
    // ⚠️ Read out of the two messages rather than restated, so a FAIL says what
    // they actually carry. A detail that recites the wanted answer is how a
    // control comes to look like it passed while the run says otherwise.
    ((): string => {
      if (wrapped === null || overflowed === null) {
        return `one of the two compiled: low=${wrapped === null ? 'compiled' : 'refused'} high=${overflowed === null ? 'compiled' : 'refused'}`;
      }
      const carries = (message: string): string =>
        [
          [
            'below 0°',
            'past 360°',
            'does not cross 0°',
            'does not run past 360°',
            '345.000°',
            '140.000°',
          ].filter((clause) => message.includes(clause)),
        ]
          .map((found) => (found.length ? found.join(' + ') : 'none of the six clauses'))
          .join('');
      return `the low end carries [${carries(wrapped)}]; the high end carries [${carries(overflowed)}]`;
    })(),
    'the two branches share their arithmetic on purpose, and the failure that buys is a message that stops naming which ' +
      'end went dead. An author who is told only "out of range" has to work out which way to move the dial',
  );

  // 🚨 The canonical FULL-CIRCLE dial — a wheel, a turntable, a head that goes
  // all the way round — written the natural way: `from: 0`, and a `scale` that
  // puts 360° on the animation's last frame. `highest` is exactly 360.000, and
  // this must build.
  //
  // ⭐ Why nothing is dead there, which is the claim the threshold rests on: the
  // one value the reader cannot return is the range's own supremum, and 360° is
  // not a dial position that 0° is not — the same bone, the same pose, the same
  // frame. The clause below measures exactly that rather than asserting it.
  //
  // 0.9s at 0.0025 s-per-degree is 360° exactly, and 0.0025 is exact at the six
  // decimals rigc emits, so no rounding sits between the spec and the runtime.
  const CIRCLE_POSE = {
    duration: 0.9,
    loop: false,
    tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.9, v: [30] }] }],
  };
  const wholeCircle = (patch: Record<string, unknown> = {}): Array<Record<string, unknown>> => [
    pairSlider('yaw', 'circle-pose', 'yaw-dial', { from: 0, to: 0, scale: 0.0025, ...patch }),
  ];
  const circleExtra = { 'circle-pose': CIRCLE_POSE, sweep: sweepFrom(0, 359.9) };
  // ⚠️ Asked for the refusal FIRST, and everything after it guarded on there not
  // being one. A control that reaches `compile` unguarded turns "the rig this
  // case exists to defend was refused" into a thrown error that takes every
  // suite after it down — DW21 makes the same note about its own report read.
  const wholeRefused = refusal(sliderPairDirs(wholeCircle()), sliderPairMotion(circleExtra));
  const whole = wholeRefused === null ? pairGate(wholeCircle(), circleExtra) : null;
  const wholeData =
    wholeRefused === null ? timelinePosable(sliderPairDirs(wholeCircle()), sliderPairMotion(circleExtra)).data : null;
  const wholeSwept =
    wholeData === null
      ? []
      : [0, 2, 4].map((sample) => boneOf(poseAtSample(wholeData, 'sweep', 4, sample), 'flag').rotation);
  /** The flag with the dial parked at one reading, posed by this file off spine-core. */
  const flagAtDial = (value: number): number => {
    if (wholeData === null) return Number.NaN;
    const skeleton = new Skeleton(wholeData);
    skeleton.setupPose();
    skeleton.update(0);
    const knob = skeleton.bones.find((b) => b.data.name === 'yaw-dial');
    if (knob !== undefined) knob.pose.rotation = value;
    skeleton.updateWorldTransform(Physics.reset);
    return boneOf(skeleton, 'flag').rotation;
  };
  const atSupremum = flagAtDial(360);
  const atOrigin = flagAtDial(0);
  const seam = Math.abs(atSupremum - atOrigin);
  say(
    'PS38_THE_FULL_CIRCLE_DIAL_IS_GREEN_AND_ITS_SUPREMUM_IS_NOT_A_SEPARATE_POSE',
    wholeRefused === null &&
      whole !== null &&
      whole.failures.length === 0 &&
      near(wholeSwept[0], 0, 0.02) &&
      near(wholeSwept[1], 15, 0.02) &&
      near(wholeSwept[2], 29.99, 0.02) &&
      // The measurement the threshold rests on: 360° and 0° are one pose.
      //
      // ⚠️ Not `===`. `Math.cos(2π)`/`Math.sin(2π)` leave the bone matrix a few
      // parts in 1e11 off the identity, so the reader returns 5.3e-6° rather than
      // 0 and the flag follows it. The bound is 1e-4° against a 30° swing — five
      // orders under the smallest real disagreement there is, which would be the
      // whole animation (0° against 30°) if the supremum were a frame of its own.
      seam < 1e-4,
    wholeRefused !== null
      ? `the full turn was REFUSED at compile: ${wholeRefused}`
      : `0°..360.000° over a 0.9s animation: the dial sweeping 0° -> 179.95° -> 359.9° poses flag at ` +
        `${wholeSwept.map((v) => `${v.toFixed(3)}°`).join(' -> ')}, and parked at exactly 360° it poses ` +
        `${atSupremum.toExponential(3)}° against ${atOrigin.toExponential(3)}° at 0° — a seam of ` +
        `${seam.toExponential(3)}° in a 30° swing` +
        (whole !== null && whole.failures.length
          ? ` — but the gate said [${whole.failures.map((f) => f.assertion).join(', ')}]`
          : ''),
    '🚨 the load-bearing one, twice over. A compiler that refused every rotate slider would pass both refusals above; ' +
      'and a threshold set AT 360 rather than past it would refuse this rig, whose only unreachable value is a ' +
      'supremum no dial can be parked at separately — measured here, not argued. Swept at 0.1° through spine-core, ' +
      'every reading in [0°, 360°) lands within 1.7e-8s of the time the mapping asks for',
  );

  const unwound = pairGate(pastTheCircle({ local: true }), { sweep: sweepFrom(300, 500) });
  const unwoundData = timelinePosable(
    sliderPairDirs(pastTheCircle({ local: true })),
    sliderPairMotion({ sweep: sweepFrom(300, 500) }),
  ).data;
  const unwoundSwept = [0, 2, 4].map((sample) => boneOf(poseAtSample(unwoundData, 'sweep', 4, sample), 'flag').rotation);
  say(
    'PS39_the_same_300_to_500_range_with_local_true_compiles_and_drives_all_of_it',
    unwound.failures.length === 0 &&
      near(unwoundSwept[0], 0, 0.01) &&
      near(unwoundSwept[1], 15, 0.01) &&
      near(unwoundSwept[2], 30, 0.01),
    `the dial sweeping 300° -> 400° -> 500° poses flag at ${unwoundSwept.map((v) => `${v.toFixed(3)}°`).join(' -> ')}` +
      (unwound.failures.length ? ` — but the gate said [${unwound.failures.map((f) => f.assertion).join(', ')}]` : ''),
    'the same numbers PS36 refuses, under the flag PS36 tells the author to add: `FromRotate` is not what reads a ' +
      '`local: true` slider, so 400° and 500° are ordinary readings and the refusal must not fire on them',
  );

  // --- and where exactly the line is ---------------------------------------
  //
  // ⭐ PS38 shows a full circle building and PS36 shows 500° refused; between
  // them lies the question the threshold actually answers, and 140° of slop is
  // not an answer. These two rigs are **one thousandth of a degree apart** and on
  // opposite sides of it: 160°..360.000° builds, 160.001°..360.001° does not.
  //
  // ⚠️ Note the low end is 160°, not 0°: exactly-360 is legal because the missing
  // value is a supremum, not because the circle happens to close on the range's
  // own start. A rule that only spared `from: 0` would pass PS38 and fail here.
  //
  // The span is 200°, deliberately under a full turn, so the wrapped reading
  // (0.001°) lands BELOW the animation: -0.400s against a 0.5s one. (That used
  // to matter because the message ASSERTED "outside the animation" and this was
  // the fixture where the assertion happened to be true; since issue #423 the
  // clause is computed, so what this rig gives is a third, distinct pair of
  // figures — 44.4% of the circle held, and 160.001° as the bound.)
  const ARC_POSE = {
    duration: 0.5,
    loop: false,
    tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [30] }] }],
  };
  const arc = (from: number): Array<Record<string, unknown>> => [
    pairSlider('yaw', 'arc-pose', 'yaw-dial', { from, to: 0, scale: 0.0025 }),
  ];
  // Same guard as PS38: ask whether it was refused before trying to gate it.
  const onTheLineRefused = refusal(sliderPairDirs(arc(160)), sliderPairMotion({ 'arc-pose': ARC_POSE }));
  const onTheLine = onTheLineRefused === null ? pairGate(arc(160), { 'arc-pose': ARC_POSE }) : null;
  const overTheLine = refusal(sliderPairDirs(arc(160.001)), sliderPairMotion({ 'arc-pose': ARC_POSE }));
  say(
    'PS40_the_line_is_PAST_360_and_a_thousandth_of_a_degree_decides_it',
    onTheLineRefused === null &&
      onTheLine !== null &&
      onTheLine.failures.length === 0 &&
      overTheLine !== null &&
      overTheLine.includes('run from 160.001° to 360.001°') &&
      overTheLine.includes('read as 0.001°') &&
      overTheLine.includes('maps to time -0.400s') &&
      // A thousandth of a degree past the line, the computed clause is a
      // thousandth of a degree's worth of dead arc short of the whole 200° span:
      // 160.001°..360° reaches 0.000s..0.500s and 160.001° of circle is held.
      overTheLine.includes("reaches only 0.000s..0.500s of the animation's 0.5s") &&
      overTheLine.includes('44.4% of the circle — every reading below 160.001° — is held on the frame at 0.000s') &&
      overTheLine.includes('past 360°'),
    onTheLineRefused !== null
      ? `160°..360.000° was REFUSED at compile — the line sits AT 360 rather than past it: ${onTheLineRefused}`
      : onTheLine === null || onTheLine.failures.length > 0
        ? `160°..360.000° did not gate green: [${(onTheLine?.failures ?? []).map((f) => f.assertion).join(', ')}]`
        : overTheLine === null
          ? '160.001°..360.001° compiled: the line is somewhere above 360.001, not just past 360'
          : `160°..360.000° built green (${onTheLine.passed.length} assertions ran) and 160.001°..360.001° was refused: ` +
            `"…${(overTheLine.match(/run from -?\d+\.\d+° to -?\d+\.\d+°/) ?? ['(no range clause)'])[0]}…` +
            `read as ${(overTheLine.match(/read as (-?\d+\.\d+)°/) ?? [, '?'])[1]}°…"`,
    'a threshold is a claim about a boundary, and a control that only tests points far from it checks the sign and ' +
      'not the number. 360.000 and 360.001 are the two nearest cases this fixture can state, and they must land on ' +
      'opposite sides',
  );

  // --- the two corners the COMPUTED consequence has to tell apart (issue #423)
  //
  // ⭐ The clause both refusals end on used to ASSERT one — *"— outside the
  // animation's Ds. With `loop`: false that is `Math.max(0, time)` holding the
  // last frame; with `loop`: true it wraps to some other frame"* — and an
  // asserted consequence is wrong somewhere. It is wrong for a range spanning a
  // full turn, where the wrapped reading lands INSIDE the animation: `0°..500°`
  // over 1 s reads 140° and maps to 0.280s, comfortably in range. It is also two
  // answers with the reader left to pick one. Both halves of the replacement are
  // read off `[0, 360)` met with the driving window the range clause already
  // prints — the reachable interval of the animation, and the arc of the circle
  // that is held on one frame.
  //
  // Two shapes on opposite corners of what that clause can say, and **no figure
  // in either appears in the other**, which is PS37's rule applied to the
  // arithmetic instead of to the side clauses:
  //
  //   PS36  a full turn and more    300°..500° / 1s      0.000s..0.300s  83.3% at 0.000s
  //   PS41  over the edge by 8°      -8°..350° / 0.895s  0.020s..0.895s   2.8% at 0.895s
  //
  // ⚠️ PS41 is a LOW-end refusal on purpose. The leftover arc is then at the TOP
  // of the circle and the frame it holds is the animation's LAST one, so the two
  // corners also cover both signs of the arithmetic that picks the bound and the
  // frame — a mirrored sign in either would print the other corner's shape.
  //
  // 📐 Both were checked against a sweep through spine-core before they were
  // written, on DW21's artifact idiom (compile the range under `local: true`,
  // flip the emitted flag off): 3600 dials at 0.1° over the whole circle, the
  // runtime's own applied time against the closed form to **3.2e-8s** on PS36's
  // rig and **1.7e-8s** on PS41's — the reader's `atan2` noise, the same order
  // PS38 measures — with 3000 of 3600 readings outside PS36's window against a
  // predicted 83.3333%, and the pose of a reading in the held arc within
  // **9.5e-7°** of the pose at the frame the clause names.
  const TIP_POSE = {
    duration: 0.895,
    loop: false,
    tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.895, v: [30] }] }],
  };
  const overTheEdge = (patch: Record<string, unknown> = {}): Array<Record<string, unknown>> => [
    pairSlider('yaw', 'tip-pose', 'yaw-dial', { from: 0, to: 0.02, scale: 0.0025, ...patch }),
  ];
  const overshot = refusal(sliderPairDirs(overTheEdge()), sliderPairMotion({ 'tip-pose': TIP_POSE }));
  /** Which of the two corners' figures a message carries, read out of it rather than restated. */
  const corner = (message: string): string[] =>
    [
      '300.000°',
      '500.000°',
      '140.000°',
      '0.000s..0.300s',
      '83.3%',
      'at 0.000s',
      '-8.000°',
      '350.000°',
      '352.000°',
      '0.020s..0.895s',
      '2.8%',
      'at 0.895s',
    ].filter((clause) => message.includes(clause));
  say(
    'PS41_AN_OVERSHOOT_BY_A_LITTLE_PRINTS_ITS_OWN_FIGURES_AND_NONE_OF_THE_FULL_TURNS',
    overshot !== null &&
      overflowed !== null &&
      overshot.includes('run from -8.000° to 350.000°') &&
      overshot.includes('read as 352.000°') &&
      overshot.includes('maps to time 0.900s') &&
      overshot.includes("reaches only 0.020s..0.895s of the animation's 0.895s") &&
      overshot.includes('2.8% of the circle — every reading above 350.000° — is held on the frame at 0.895s') &&
      overshot.includes('below 0°') &&
      // …and neither corner carries a single one of the other's numbers.
      !overshot.includes('300.000°') &&
      !overshot.includes('500.000°') &&
      !overshot.includes('140.000°') &&
      !overshot.includes('0.000s..0.300s') &&
      !overshot.includes('83.3%') &&
      !overshot.includes('at 0.000s') &&
      !overflowed.includes('-8.000°') &&
      !overflowed.includes('350.000°') &&
      !overflowed.includes('352.000°') &&
      !overflowed.includes('0.020s..0.895s') &&
      !overflowed.includes('2.8%') &&
      !overflowed.includes('at 0.895s'),
    overshot === null || overflowed === null
      ? `one of the two corners compiled: overshoot=${overshot === null ? 'compiled' : 'refused'} ` +
        `full-turn=${overflowed === null ? 'compiled' : 'refused'}`
      : `the 8°-over corner carries [${corner(overshot).join(' + ') || 'none of the twelve figures'}]; the ` +
        `full-turn corner carries [${corner(overflowed).join(' + ') || 'none of the twelve figures'}]`,
    'a consequence that is computed can be computed WRONG, and the way that shows is one refusal printing the ' +
      "other's arithmetic. These two are the extremes of the clause — nearly the whole animation reachable with a " +
      'sliver of circle held, against a sliver of animation with five sixths of the circle held — so a sign ' +
      'flipped in the intersection, or the reachable interval read off the wrong bound, moves a figure that only ' +
      'one of them carries',
  );

  // --- and the flag that decides which consequence there IS -----------------
  //
  // 🚨 `Slider.js:63-66` is the whole of it: `p.time = duration + (p.time %
  // duration)` when the slider loops, `Math.max(0, p.time)` when it does not. So
  // "held on one frame" is not a property of the range at all — it is a property
  // of that flag, and a message asserting the clamp on a looping slider would be
  // issue #423's own defect one field over.
  //
  // 📐 Measured, not argued: the same 300°..500° rig PS36 refuses was swept at
  // 0.1° through spine-core with `loop: true`, and NOTHING is held — the applied
  // time runs 0.000s..1.2995s and all 3600 readings land inside the animation,
  // against 3000 of 3600 outside it under the default. (The one sample that
  // disagreed with the closed form is the dial at 100°, where the mapping lands
  // on exactly −1×duration and `duration + (time % duration)` is discontinuous;
  // the reader's own noise decides the side. That is the wrap's knife edge, not
  // a model error.)
  const looped = refusal(sliderPairDirs(pastTheCircle({ loop: true })), sliderPairMotion({ sweep: sweepFrom(300, 500) }));
  say(
    'PS42_A_LOOPING_SLIDER_IS_TOLD_ABOUT_THE_WRAP_AND_NOT_ABOUT_A_CLAMP',
    looped !== null &&
      overflowed !== null &&
      // the same range, so the range clause and the reading are word for word
      // PS36's — only the consequence moves.
      looped.includes('run from 300.000° to 500.000°') &&
      looped.includes('read as 140.000°') &&
      looped.includes('past 360°') &&
      looped.includes('Nothing is held: "loop": true wraps the time as `duration + (time % duration)`') &&
      looped.includes('the 140.000° of the range past 360° selects nothing a reading inside the circle') &&
      // …and not one word of the clamp clause, which is false here.
      !looped.includes('is held on the frame at') &&
      !looped.includes('reaches only') &&
      !looped.includes('83.3%') &&
      // …while the default spelling of the same rig still carries all of it.
      overflowed.includes('is held on the frame at 0.000s') &&
      !overflowed.includes('Nothing is held'),
    looped === null
      ? 'the looping slider compiled: the guard reads `loop` as a reason not to refuse, which it is not'
      : `loop: true is refused with "…${(looped.match(/Nothing is held.*?(?= The whole part of the range)/) ?? ['(no wrap clause)'])[0]}…" and ` +
        `carries ${looped.includes('is held on the frame at') ? 'the clamp clause anyway' : 'no clamp clause'}; ` +
        `the same range at the default carries ` +
        `"${(overflowed?.match(/This dial reaches.*?(?= The whole part of the range)/) ?? ['(no clamp clause)'])[0]}"`,
    'the clause this issue replaced was false because it asserted a consequence. Reading the animation window and ' +
      'the circle and then asserting the CLAMP would be the same mistake at one remove — `loop: true` clamps ' +
      'nothing, so five sixths of a circle that pins to frame 0 under the default pins to nothing here',
  );

  // --- the two shapes where the general sentence would be a lie -------------
  //
  // ⭐ Computing a consequence puts two edges in the arithmetic that asserting
  // one did not have, and both are reachable rigs rather than curiosities:
  //
  //   0°..500° over 1s     the circle is INSIDE the window, so nothing is held —
  //                        0.0% and "every reading below 0.000°" would be a
  //                        vacuous clause dressed as a measurement. What is
  //                        wrong with this rig is the other half: 0.720s..1s of
  //                        the animation is not reachable at all. 🚨 This is
  //                        issue #423's OWN headline example, the one whose
  //                        wrapped reading lands INSIDE the animation (0.280s)
  //                        and which the retired clause called "outside".
  //   -200°..-50° over 0.6s  the window misses the circle entirely, so there is
  //                        no reachable interval to print and every reading is
  //                        held.
  //
  // ⚠️ The first deliberately shares PS36's 500.000° and 140.000°: the same bone
  // position, read the same way, with a completely different consequence — which
  // is the whole claim that the clause is computed off the range rather than
  // attached to the reading. So this case asserts its own text and makes no
  // disjointness claim; PS41 is where that rule lives.
  //
  // ⭐ The second stays within ONE turn of the circle (-200°, not -500°), and it
  // is worth saying why it was chosen that way, because the reason has changed
  // shape rather than gone away. It was chosen to avoid freezing a defect: the
  // reading was `end ± 360` rather than a modulo, inherited from #405, so a range
  // further out than one turn printed a reading no bone can have — `from: -500,
  // scale: 0.005` over 1s said *"the bone at -500.000° is read as -140.000°"*
  // where the reader returns 220.000°. Issue #431 fixed that, and the wrap is now
  // `((end % 360) + 360) % 360`, so a -500° fixture would be honest today.
  //
  // What keeps -200° here is what the case is FOR. Within one turn the modulo and
  // the subtraction agree to the bit, so this fixture cannot tell them apart —
  // it is aimed at the two edges of the COMPUTED CONSEQUENCE, not at the reading,
  // and 160.000° is true under either arithmetic. The turns-out ranges have their
  // own case below (`PS44`), where they are the whole subject rather than a
  // second variable in somebody else's control.
  const INSIDE_POSE = {
    duration: 1,
    loop: false,
    tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [30] }] }],
  };
  const MISSES_POSE = {
    duration: 0.6,
    loop: false,
    tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.6, v: [30] }] }],
  };
  const nothingHeld = refusal(
    sliderPairDirs([pairSlider('yaw', 'inside-pose', 'yaw-dial', { from: 0, to: 0, scale: 0.002 })]),
    sliderPairMotion({ 'inside-pose': INSIDE_POSE }),
  );
  const nothingReached = refusal(
    sliderPairDirs([pairSlider('yaw', 'misses-pose', 'yaw-dial', { from: 0, to: 0.8, scale: 0.004 })]),
    sliderPairMotion({ 'misses-pose': MISSES_POSE }),
  );
  say(
    'PS43_THE_TWO_EDGES_OF_THE_COMPUTED_CLAUSE_SAY_WHAT_IS_TRUE_INSTEAD_OF_A_VACUOUS_ZERO',
    nothingHeld !== null &&
      nothingReached !== null &&
      nothingHeld.includes('run from 0.000° to 500.000°') &&
      // the reading #423 says lands INSIDE the animation, where the retired
      // clause asserted it was outside
      nothingHeld.includes('read as 140.000° and maps to time 0.280s') &&
      nothingHeld.includes("reaches only 0.000s..0.720s of the animation's 1s") &&
      nothingHeld.includes('no reading of the circle reaches the rest of it') &&
      !nothingHeld.includes('0.0% of the circle') &&
      !nothingHeld.includes('is held on the frame at') &&
      nothingReached.includes('run from -200.000° to -50.000°') &&
      nothingReached.includes('read as 160.000° and maps to time 1.440s') &&
      nothingReached.includes("reaches none of the animation's 0.6s — the whole circle is held on the frame at 0.600s") &&
      !nothingReached.includes('reaches only') &&
      !nothingReached.includes('% of the circle'),
    nothingHeld === null || nothingReached === null
      ? `one of the two edges compiled: circle-inside=${nothingHeld === null ? 'compiled' : 'refused'} ` +
        `window-misses=${nothingReached === null ? 'compiled' : 'refused'}`
      : `the circle inside the window is told "…${(nothingHeld.match(/This dial reaches.*?(?= The whole part of the range)/) ?? ['(no reach clause)'])[0]}…", ` +
        `and the window that misses the circle "…${(nothingReached.match(/This dial reaches.*?(?= The whole part of the range)/) ?? ['(no reach clause)'])[0]}…"`,
    'an assertion has one shape and a measurement has as many as the arithmetic does. These are the two the ' +
      'general sentence cannot cover — a held arc of zero width, and no reachable interval at all — and a branch ' +
      'that prints "0.0% of the circle — every reading below 0.000°" is a vacuous clause wearing a number, which ' +
      'is exactly the dressing this issue took off',
  );

  // --- the wrap is a MODULO, not one subtraction (issue #431) ---------------
  //
  // 🚨 The reading was computed as `end ± 360` — one turn — inside a refusal
  // whose entire subject is which readings `FromRotate.value` can produce. A
  // range further out than one turn therefore named a reading the runtime
  // cannot give, and named the wrong frame with it. The two cases below are the
  // two directions, both past the point where a single subtraction stops
  // agreeing with `((end % 360) + 360) % 360`.
  //
  // 📐 Both figures were measured through spine-core before they were written,
  // on DW21's artifact idiom (compile the range under `local: true`, flip the
  // emitted flag off, park the dial and read `Slider.appliedPose.time`):
  //
  //   -500°   applied time 3.600000s — the same six decimals as a dial at 220°
  //    900°   applied time 0.200000s — the same six decimals as a dial at 180°
  //
  // So the reading is the modulo in both directions, and the old text was wrong
  // twice over each time: 220° against -140° and 3.600s against 1.800s on the
  // low end, 180° against 540° — not even a value in `[0, 360)` — and 0.200s
  // against 1.100s on the high one.
  //
  // ⭐ **The consequence clause does NOT move**, and that is measured rather
  // than assumed (issue #423's own sweep, re-run on both of these ranges at
  // 0.1° over the whole circle, 3600 dials):
  //
  //   -500°..-300° / 1s   3600/3600 readings held, all of them at 1.000s;
  //                       the clause says 100.0% at 1.000s
  //    100°..900° / 2s    1000/3600 readings held, all of them at 0.000s;
  //                       the clause says 27.8% at 0.000s, reachable
  //                       0.000s..0.650s against a measured 0.000s..0.649750s
  //
  // and `Slider.appliedPose.time` tracks the closed form to 3.3e-8s — the
  // reader's own `atan2` noise, the order PS38 and PS41 already measure. The
  // reason it does not move is structural: `reachLo`/`reachHi` intersect the
  // driving window with `[0, 360)` directly, which is the same set however many
  // turns out the window sits, and `heldAt` names an END of that intersection
  // rather than the wrapped reading.
  //
  // ⚠️ No figure below appears in the other case, PS41's rule: the low end
  // carries -500.000°, -300.000°, 220.000°, 3.600s and a hold at 1.000s over a
  // 1 s animation; the high end carries 100.000°, 900.000°, 180.000°, 0.200s,
  // 0.000s..0.650s, 27.8% and a hold at 0.000s over a 2 s one. A modulo applied
  // to the wrong end, or a sign edited into it, moves a number that only one of
  // them has.
  const TWO_SECOND_POSE = {
    duration: 2,
    loop: false,
    tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 2, v: [30] }] }],
  };
  const beyondBelow = refusal(
    sliderPairDirs([pairSlider('yaw', 'yaw-pose', 'yaw-dial', { from: -500, to: 0, scale: 0.005 })]),
    sliderPairMotion(),
  );
  const beyondPast = refusal(
    sliderPairDirs([pairSlider('yaw', 'wide-pose', 'yaw-dial', { from: 100, to: 0, scale: 0.0025 })]),
    sliderPairMotion({ 'wide-pose': TWO_SECOND_POSE }),
  );
  /** Which of the two cases' figures a message carries, read out of it rather than restated. */
  const turnsOut = (message: string): string[] =>
    [
      '-500.000°',
      '-300.000°',
      '220.000°',
      '3.600s',
      "animation's 1s",
      'at 1.000s',
      '100.000°',
      '900.000°',
      '180.000°',
      '0.200s',
      '0.000s..0.650s',
      '27.8%',
      "animation's 2s",
      'at 0.000s',
    ].filter((clause) => message.includes(clause));
  say(
    'PS44_A_RANGE_FURTHER_OUT_THAN_ONE_TURN_IS_READ_BY_MODULO_AT_BOTH_ENDS',
    beyondBelow !== null &&
      beyondPast !== null &&
      beyondBelow.includes('run from -500.000° to -300.000°') &&
      beyondBelow.includes('read as 220.000° and maps to time 3.600s') &&
      beyondBelow.includes("reaches none of the animation's 1s — the whole circle is held on the frame at 1.000s") &&
      beyondBelow.includes('below 0°') &&
      beyondPast.includes('run from 100.000° to 900.000°') &&
      beyondPast.includes('read as 180.000° and maps to time 0.200s') &&
      beyondPast.includes("reaches only 0.000s..0.650s of the animation's 2s") &&
      beyondPast.includes('27.8% of the circle — every reading below 100.000° — is held on the frame at 0.000s') &&
      beyondPast.includes('past 360°') &&
      // 🚫 and neither of them says what one subtraction used to say — both of
      // which are readings, or frames, the runtime does not produce here.
      !beyondBelow.includes('-140.000°') &&
      !beyondBelow.includes('1.800s') &&
      !beyondPast.includes('540.000°') &&
      !beyondPast.includes('1.100s') &&
      // …and no figure of either case appears in the other.
      !beyondBelow.includes('100.000°') &&
      !beyondBelow.includes('900.000°') &&
      !beyondBelow.includes('180.000°') &&
      !beyondBelow.includes('0.200s') &&
      !beyondBelow.includes('27.8%') &&
      !beyondBelow.includes('at 0.000s') &&
      !beyondPast.includes('-500.000°') &&
      !beyondPast.includes('-300.000°') &&
      !beyondPast.includes('220.000°') &&
      !beyondPast.includes('3.600s') &&
      !beyondPast.includes('at 1.000s'),
    beyondBelow === null || beyondPast === null
      ? `one of the two turns-out ranges compiled: below=${beyondBelow === null ? 'compiled' : 'refused'} ` +
        `past=${beyondPast === null ? 'compiled' : 'refused'}`
      : `the range below carries [${turnsOut(beyondBelow).join(' + ') || 'none of the fourteen figures'}]; ` +
        `the range past carries [${turnsOut(beyondPast).join(' + ') || 'none of the fourteen figures'}]`,
    'issue #431: `FromRotate.value` wraps by modulo, so a range more than a turn outside [0, 360) was told a reading ' +
      'no bone can have — -140.000° on the low end, and 540.000° on the high one, which is not even inside the ' +
      'circle the same sentence says is the whole of the output. Measured, a dial at -500° drives the slider to ' +
      '3.600000s and a dial at 900° to 0.200000s, which are the times 220° and 180° drive it to',
  );

  // --- the dead width is a WIDTH, not the distance to the far end (issue #434)
  //
  // 🚨 The `loop: true` consequence names how much of the range is a bone
  // position no reader ever returns, and it computed that as `-lowest` /
  // `highest - 360` — the distance from the boundary to the FAR end. That is
  // the dead width only while the range STRADDLES the boundary. Lying wholly
  // outside, the gap between the boundary and the NEAR end was counted too:
  //
  //     400°..500°     printed 140.000°   true width 100.000°
  //    -340°..-305°    printed 340.000°   true width  35.000°
  //
  // The first is inside one turn and reachable today — a 100°-wide range told
  // that 140° of it is dead, wider than the range itself.
  //
  // ⭐ **This is the third instance of one shape in this one clause.** #417 was
  // a range clause that tested one end because its fixture only ever left the
  // circle at that end; #431 was a reading computed as one subtraction because
  // every fixture sat within one turn; this is a width computed to the far end
  // because `PS42` — the ONLY control that reads this string — straddles 360°,
  // where the two arithmetics agree to the bit. Each time the computation was
  // right about the case its fixture happened to be and silent about the case
  // beside it, and each time nothing caught it because no second fixture stood
  // anywhere else. That is the pattern worth more than the fix.
  //
  // ⭐ And it read as a measurement rather than as a bug because the wrong
  // figure is always a number ALREADY IN THE SENTENCE: past 360°,
  // `highest - 360` reproduces `readAs` (`400°..500°` printed `140.000°`
  // twice, once as the reading and once as a width); below 0°, `-lowest`
  // reproduces `dead.end` with the sign dropped.
  //
  // ⚠️ No figure below appears in the other case, PS41's rule, and the two
  // ranges are chosen so it holds as a SUBSTRING and not just as a number: the
  // past-360° case carries 400.000°, 500.000°, 140.000°, -2.600s, 100.000° and
  // a 1s animation; the below-0° case carries -340.000°, -305.000°, 20.000°,
  // 7.200s, 35.000° and a 0.7s one. The old arithmetic reprints an end of the
  // range as the width, so a control whose ends and width share digits cannot
  // tell the two apart.
  const BELOW_POSE = {
    duration: 0.7,
    loop: false,
    tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.7, v: [30] }] }],
  };
  const whollyPast = refusal(
    sliderPairDirs([pairSlider('yaw', 'yaw-pose', 'yaw-dial', { from: 400, to: 0, scale: 0.01, loop: true })]),
    sliderPairMotion(),
  );
  const whollyBelow = refusal(
    sliderPairDirs([pairSlider('yaw', 'below-pose', 'yaw-dial', { from: -340, to: 0, scale: 0.02, loop: true })]),
    sliderPairMotion({ 'below-pose': BELOW_POSE }),
  );
  /** Which of the two cases' figures a message carries, read out of it rather than restated. */
  const whollyOut = (message: string): string[] =>
    [
      '400.000°',
      '500.000°',
      '140.000°',
      '-2.600s',
      '100.000°',
      '(0s..1s)',
      '-340.000°',
      '-305.000°',
      '20.000°',
      '7.200s',
      '35.000°',
      '(0s..0.7s)',
    ].filter((clause) => message.includes(clause));
  say(
    'PS45_A_RANGE_WHOLLY_OUTSIDE_THE_CIRCLE_IS_TOLD_ITS_OWN_WIDTH_AND_NOT_THE_REACH_TO_THE_FAR_END',
    whollyPast !== null &&
      whollyBelow !== null &&
      whollyPast.includes('run from 400.000° to 500.000°') &&
      whollyPast.includes('the 100.000° of the range past 360° selects nothing a reading inside the circle') &&
      // 🚫 the far-end reach, which is this range's READING and not its width
      !whollyPast.includes('the 140.000° of the range past 360°') &&
      whollyBelow.includes('run from -340.000° to -305.000°') &&
      whollyBelow.includes('the 35.000° of the range below 0° selects nothing a reading inside the circle') &&
      // 🚫 the far-end reach, which is this range's own printed end unsigned
      !whollyBelow.includes('the 340.000° of the range below 0°') &&
      // …and no figure of either case appears in the other.
      !whollyPast.includes('-340.000°') &&
      !whollyPast.includes('-305.000°') &&
      !whollyPast.includes('20.000°') &&
      !whollyPast.includes('7.200s') &&
      !whollyPast.includes('35.000°') &&
      !whollyPast.includes('(0s..0.7s)') &&
      !whollyBelow.includes('400.000°') &&
      !whollyBelow.includes('500.000°') &&
      !whollyBelow.includes('140.000°') &&
      !whollyBelow.includes('-2.600s') &&
      !whollyBelow.includes('100.000°') &&
      !whollyBelow.includes('(0s..1s)'),
    whollyPast === null || whollyBelow === null
      ? `one of the two wholly-outside ranges compiled: past=${whollyPast === null ? 'compiled' : 'refused'} ` +
        `below=${whollyBelow === null ? 'compiled' : 'refused'}`
      : `400°..500° is told "…${(whollyPast.match(/so the -?\d+\.\d+° of the range[^.]*\./) ?? ['(no width clause)'])[0]}…" ` +
        `and -340°..-305° "…${(whollyBelow.match(/so the -?\d+\.\d+° of the range[^.]*\./) ?? ['(no width clause)'])[0]}…"; ` +
        `the past case carries [${whollyOut(whollyPast).join(' + ') || 'none of the twelve figures'}] and the below ` +
        `case [${whollyOut(whollyBelow).join(' + ') || 'none of the twelve figures'}]`,
    'issue #434: `-lowest` and `highest - 360` measure from the boundary to the FAR end, which is the dead width ' +
      'only when the range straddles the boundary. A range lying wholly outside had the gap between the boundary ' +
      'and its NEAR end counted as dead too, so a 100°-wide dial was told 140° of it selects nothing — wider than ' +
      'the range. The near end has to be clamped to the boundary',
  );

  // --- and the four ranges the clamp must NOT move --------------------------
  //
  // ⭐ A guard tested only on the cases it changes would pass a formula that
  // changed everything, so these four are the load-bearing half — every one of
  // them prints, under the clamp, exactly what it printed before it:
  //
  //   100°..900°     wider than a full turn. The range still STARTS inside the
  //                  circle, so `Math.max(360, lowest)` is 360 and the high
  //                  clamp is inert. This is the row issue #434 names.
  //   -200°..0°      the far end sits EXACTLY on the boundary, so
  //                  `Math.min(0, highest)` is the boundary itself and the low
  //                  clamp is an identity.
  //   -40°..360°     the far end sits exactly on the OTHER boundary — a low-end
  //                  refusal whose `highest` is 360.000° to the bit, so the
  //                  high term's `highest > 360` test is false by a hair and
  //                  the whole of the answer comes from the low term.
  //   -100°..525°    BOTH ends are outside, so both terms fire and both clamps
  //                  are inert: 100° below plus 165° past is 265.000°.
  //
  // 📐 Which of them earns its place is measured rather than asserted. Five
  // ways of writing this arithmetic against the seven rows PS42/PS45/PS46 read,
  // `<-` marking a row that moves:
  //
  //                past    below    turn     zero     360      both     straddle
  //   shipped      100.000  35.000  540.000  200.000   40.000  265.000  140.000
  //   #434's old   140<-    340<-   540      200       40      265      140
  //   no `lo<0`   -300<-     35     440<-    200       40      265     -160<-
  //   no `hi>360`  100     -630<-   540     -160<-     40      265      140
  //   width only   100       35     800<-    200      400<-    625<-    200<-
  //   if/else      100       35     540      200       40      100<-    140
  //
  // ⭐ Two rows are the only witness to their column. `-200°..0°` is the only
  // one of the seven that moves when the `highest > 360` guard comes off — the
  // guard whose absence PS45 catches on the other side. And `-100°..525°` is
  // the only one that moves when the two terms are made an if/else instead of a
  // sum, which is the tidier-looking shape somebody will reach for. `-40°..360°`
  // is the weakest of the four on this table, caught only where three other
  // rows are: it is kept because it is a boundary, and the sibling of the
  // boundary #417 already had to measure rather than reason about.
  //
  // 🔒 `PS42` is the fifth row and it is deliberately somewhere else: it
  // straddles 360°, it is the control that was ALREADY reading this string, and
  // the whole claim of this fix is that it does not move. Restating its figure
  // here would let a later edit satisfy the copy and change the original.
  const STRADDLE_BOTH_POSE = {
    duration: 1,
    loop: false,
    tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [30] }] }],
  };
  const unmoved: Array<[string, string, string | null]> = [
    [
      'wider than a turn 100°..900°',
      'the 540.000° of the range past 360°',
      refusal(
        sliderPairDirs([pairSlider('yaw', 'wide-pose', 'yaw-dial', { from: 100, to: 0, scale: 0.0025, loop: true })]),
        sliderPairMotion({ 'wide-pose': TWO_SECOND_POSE }),
      ),
    ],
    [
      'far end exactly on 0° -200°..0°',
      'the 200.000° of the range below 0°',
      refusal(
        sliderPairDirs([pairSlider('yaw', 'yaw-pose', 'yaw-dial', { from: -200, to: 0, scale: 0.005, loop: true })]),
        sliderPairMotion(),
      ),
    ],
    [
      'far end exactly on 360° -40°..360°',
      'the 40.000° of the range below 0°',
      refusal(
        sliderPairDirs([pairSlider('yaw', 'yaw-pose', 'yaw-dial', { from: -40, to: 0, scale: 0.0025, loop: true })]),
        sliderPairMotion(),
      ),
    ],
    [
      'both ends outside -100°..525°',
      'the 265.000° of the range below 0°',
      refusal(
        sliderPairDirs([pairSlider('yaw', 'straddle-pose', 'yaw-dial', { from: -100, to: 0, scale: 0.0016, loop: true })]),
        sliderPairMotion({ 'straddle-pose': STRADDLE_BOTH_POSE }),
      ),
    ],
  ];
  const moved = unmoved.filter(([, wanted, message]) => message === null || !message.includes(wanted));
  say(
    'PS46_THE_CLAMP_LEAVES_EVERY_RANGE_THAT_ALREADY_TOUCHES_THE_CIRCLE_WHERE_IT_WAS',
    moved.length === 0,
    moved.length === 0
      ? `all four print what they printed before the clamp: ${unmoved.map(([label, wanted]) => `${label} → "${wanted}"`).join('; ')}`
      : moved
          .map(
            ([label, wanted, message]) =>
              `${label} wanted "${wanted}" but ` +
              (message === null
                ? 'compiled instead of being refused'
                : `got "${(message.match(/so the -?\d+\.\d+° of the range[^.]*\./) ?? ['(no width clause)'])[0]}"`),
          )
          .join(' | '),
    'a fix measured only on the rows it is supposed to change is a fix nobody has bounded. These four are the rows ' +
      'the clamp has to be inert on — a range that starts inside the circle, a range ending exactly on either ' +
      'boundary, and a range hanging off both ends at once. Two of them are the only witness to a mutant on the ' +
      'table above: the far end on 0° is the one row that moves when the `highest > 360` guard comes off, and both ' +
      'ends outside is the one row that moves when the two terms are made an if/else instead of a sum',
  );

  // --- the order `animations` is emitted in, and what a re-sort of it does to
  //     a slider (issue #535) ------------------------------------------------
  //
  // 🔑 A slider names its animation and the emitted JSON carries that name on
  // both sides — but the same reference is an ORDINAL in the format's binary
  // half (`SkeletonBinary.js`: `constraint.animation = animations[readInt()]`),
  // so an editor holding the ordinal writes back whatever stands at that
  // position when it exports. Measured: `gallery/look` went into a licensed
  // editor as `turn, tilt, sweep` with `yaw -> "turn"` and came back
  // `sweep, tilt, turn` with `yaw -> "sweep"`. The compiler now emits in the
  // editor's own order, so its re-sort moves no index and repoints nothing.
  //
  // ⚠️ **This is here and not in `bench`, `check` or `diff` because all three
  // were measured blind to it**, which is the whole reason the defect could
  // land: re-ordering every gallery example left `bench 4 --frames` identical
  // to the byte, `check` reported MAE 0.00 against the frames of the build it
  // replaced, and all 52 `diff` measures read 1.000 on all seven examples. A
  // green gate and an unmoved `diff` over a silently repointed reference is
  // issue #45 again, one collection over.
  const sortedByCodepoint = (names: string[]): string[] => [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  /**
   * What the editor's re-sort would do to every slider in an emitted skeleton:
   * hold each slider's INDEX into the animation list and read the name back at
   * that index once the list is sorted. A row means the slider comes back
   * applying a different animation; no rows means the sort is a no-op.
   */
  const repointedByASort = (skeleton: Record<string, unknown>): string[] => {
    const names = Object.keys(skeleton.animations as Record<string, unknown>);
    const sorted = sortedByCodepoint(names);
    const constraints = (skeleton.constraints ?? []) as Array<Record<string, unknown>>;
    return constraints
      .filter((c) => c.type === 'slider')
      .map((c) => {
        const was = String(c.animation);
        return { slider: String(c.name), was, becomes: sorted[names.indexOf(was)] };
      })
      .filter((r) => r.becomes !== r.was)
      .map((r) => `${r.slider}: "${r.was}" -> "${r.becomes}"`);
  };
  const orderDirs = sliderPairDirs([pairSlider('yaw', 'yaw-pose', 'yaw-dial')]);
  const orderMotion = sliderPairMotion();
  const orderMotionPath = join(orderDirs.dir, 'probe.motion.json');
  writeFileSync(orderMotionPath, `${JSON.stringify(orderMotion, null, 2)}\n`);
  const orderEmitted = JSON.parse(
    compile({
      rigPath: orderDirs.rigPath,
      motionPath: orderMotionPath,
      outDir: orderDirs.outDir,
      imagesDir: orderDirs.dir,
    }).skeletonText,
  ) as Record<string, unknown>;
  const declaredOrder = Object.keys(orderMotion.animations as Record<string, unknown>);
  const emittedOrder = Object.keys(orderEmitted.animations as Record<string, unknown>);
  const emittedRepointed = repointedByASort(orderEmitted);
  say(
    'PS47_THE_EMITTED_ANIMATION_ORDER_IS_A_FIXED_POINT_OF_THE_EDITORS_SORT',
    emittedRepointed.length === 0 &&
      JSON.stringify(emittedOrder) === JSON.stringify(sortedByCodepoint(emittedOrder)) &&
      JSON.stringify(declaredOrder) !== JSON.stringify(emittedOrder),
    `the motion spec declares [${declaredOrder.join(', ')}] and the emit is keyed [${emittedOrder.join(', ')}], ` +
      `which a codepoint sort leaves at [${sortedByCodepoint(emittedOrder).join(', ')}]; ` +
      `${emittedRepointed.length} slider(s) would be repointed by that sort` +
      (emittedRepointed.length ? ` — ${emittedRepointed.join('; ')}` : ''),
    'the claim is not that the keys are sorted but that sorting them moves nothing, which is the property the ' +
      'editor exercises. The third clause is what stops the case being vacuous: a fixture whose declaration order ' +
      'already matched would pass without the emitter doing anything at all',
  );

  // The plant is the emit this repair replaced: the same skeleton re-keyed into
  // the motion spec's own declaration order, which is what rigc wrote until
  // #535. It is tested by the fault it raises, and the fault is the measured
  // one — the slider naming the animation at index 0 comes back naming
  // whichever animation sorts first.
  const declaredKeyed: Record<string, unknown> = { ...orderEmitted };
  const byDeclaration: Record<string, unknown> = {};
  const emittedAnimations = orderEmitted.animations as Record<string, unknown>;
  for (const name of declaredOrder) byDeclaration[name] = emittedAnimations[name];
  declaredKeyed.animations = byDeclaration;
  const declaredRepointed = repointedByASort(declaredKeyed);
  const wouldMove = declaredOrder.filter(
    (name, i) => sortedByCodepoint(declaredOrder)[i] !== name,
  );
  say(
    'PS48_THE_SORT_REPOINTS_A_SLIDER_WHEN_THE_EMIT_IS_IN_DECLARATION_ORDER',
    declaredRepointed.length > 0 && wouldMove.length > 0 && declaredOrder.length === emittedOrder.length,
    `keyed [${Object.keys(byDeclaration).join(', ')}] the sort moves ${wouldMove.length} of ` +
      `${declaredOrder.length} name(s) off their index and reports ${declaredRepointed.length} repointed slider(s)` +
      (declaredRepointed.length ? `: ${declaredRepointed.join('; ')}` : ''),
    'a detector that never fires is not a detector, and one that fires on everything is not either — the case above ' +
      'is the silent half over the same rig and the same reader, so the two together say the reader can tell them apart',
  );

  // --- the names that order IS unambiguous for (issue #539) -----------------
  //
  // #537 sorted by codepoint on the stated assumption that codepoint was the
  // editor's rule, and #539 measured the assumption false. Two rigs, each
  // varying one axis: `Turn, sweep, wave` came back **`sweep, Turn, wave`**,
  // and `turn10, turn2, zoom` came back **`turn2, turn10, zoom`**. Natural
  // order, case-insensitive, is the only hypothesis both leave standing.
  //
  // ⇒ rigc emitted a member of that family and refused every name set on which
  // the family's four UNMEASURED choices — leading zeros, a pure case tie,
  // digits against words, what a separator is worth — could decide a pair.
  //
  // ⚠️ It emitted **codepoint** until issue #543, with the refusal widened to
  // cover every pair codepoint and the family could order differently. That is
  // sound and it over-refuses by construction, because codepoint is not in the
  // family — so the two rigs above, the only ones the editor was ever measured
  // on, were refused rather than emitted in the order it returned. `PS52` is
  // that correction.
  //
  // ⭐ All four of those choices are MEASURED since issue #728 — five stored
  // round trips, `PS165`-`PS172` — so none of them is a row below any more. The
  // rows that are left are what the round trips still leave open, and each of
  // them is a pair two readings of the SAME measurement order differently.
  const named = (names: string[]): { dirs: ProbeDirs; motion: Record<string, unknown> } => {
    const base = sliderPairMotion();
    const body = (base.animations as Record<string, unknown>)['yaw-pose'];
    const animations: Record<string, unknown> = {};
    for (const name of names) animations[name] = body;
    return { dirs: sliderPairDirs([pairSlider('yaw', names[0], 'yaw-dial')]), motion: { ...base, animations } };
  };

  // Every branch of the predicate, one rig each, and the two names each rig's
  // message has to carry. One row per choice the round trips leave open, which
  // is what the refusal is now stated on.
  const ambiguous: Array<[string, string[], [string, string], string]> = [
    ['two digit runs deferred in opposite directions', ['x01y1', 'x1y01'], ['x01y1', 'x1y01'], 'number'],
    ['whitespace that is not a space', ['gust\tx', 'gustx'], ['gust\tx', 'gustx'], 'separator'],
    ['two sibling folders one fold apart', ['Fx/a', 'fx/b'], ['Fx/a', 'fx/b'], 'folder'],
  ];
  const refused = ambiguous.map(([label, names, [x, y], kind]) => {
    const rig = named(names);
    const message = refusal(rig.dirs, rig.motion);
    const missing = [
      message === null ? 'compiled instead of being refused' : null,
      message?.includes(`"${x}"`) ? null : `does not name "${x}"`,
      message?.includes(`"${y}"`) ? null : `does not name "${y}"`,
      message?.includes(kind) ? null : `does not say which kind (${kind})`,
      message && /\b(rename|pad)\b/.test(message) ? null : 'says nothing to do about it',
    ].filter((m): m is string => m !== null);
    return { label, names, kind, message, missing };
  });
  const kindsRaised = [...new Set(refused.filter((r) => !r.missing.length).map((r) => r.kind))].sort();
  // The kinds are not a list kept here: they are read off the union the compiler
  // declares, so a fourth one added there with no rig above it is a fault.
  const kindsDeclared = (
    readFileSync('src/compile.ts', 'utf8').match(/kind:\s*((?:'[a-z]+'\s*\|\s*)*'[a-z]+')/) ?? ['', '']
  )[1]
    .split('|')
    .map((k) => k.trim().replace(/'/g, ''))
    .filter(Boolean)
    .sort();
  const unraised = kindsDeclared.filter((k) => !kindsRaised.includes(k));
  const shortfall = refused.filter((r) => r.missing.length);
  say(
    'PS49_A_NAME_SET_THE_EDITOR_COULD_KEY_TWO_WAYS_IS_REFUSED_BY_BOTH_NAMES',
    shortfall.length === 0 && kindsDeclared.length > 0 && unraised.length === 0,
    shortfall.length === 0
      ? `${refused.length} rigs refused, each naming both names, its kind and a repair — ` +
        `${refused.map((r) => `[${r.names.join(', ')}] ${r.kind}`).join('; ')}; the compiler declares ` +
        `${kindsDeclared.length} kind(s) (${kindsDeclared.join(', ')}) and every one has a rig above that raises it`
      : shortfall.map((r) => `[${r.names.join(', ')}] ${r.missing.join(', ')}`).join(' | ') +
        (unraised.length ? ` | kind(s) the compiler declares and no rig raises: ${unraised.join(', ')}` : ''),
    'the message is the whole interface here: an author who cannot see the rig cannot act on "ambiguous animation ' +
      'names". Both names, which of the three things decides them, and what to do are each asserted, and the kind ' +
      'list is read off the compiler rather than kept here, so a fourth kind with no rig is a fault',
  );

  /** The order a name set is actually keyed in once emitted, or `null` if refused. */
  const emittedOrderOf = (names: string[]): string[] | null => {
    const rig = named(names);
    if (refusal(rig.dirs, rig.motion) !== null) return null;
    const skeleton = JSON.parse(
      compile({
        rigPath: rig.dirs.rigPath,
        motionPath: join(rig.dirs.dir, 'probe.motion.json'),
        outDir: rig.dirs.outDir,
        imagesDir: rig.dirs.dir,
      }).skeletonText,
    ) as Record<string, unknown>;
    return Object.keys(skeleton.animations as Record<string, unknown>);
  };

  // ⭐ The two rigs the editor was ACTUALLY measured on, and the case that says
  // rigc now reproduces what it returned rather than refusing to guess. Until
  // issue #543 both of these were a `CompileError` whose only repair was a
  // rename — which is the one repair a transcription cannot take, and the whole
  // of that card.
  //
  // 🔒 The second clause is what stops it being vacuous, and it is the reason
  // the pair is worth a case at all: on both rigs a CODEPOINT sort produces a
  // different order, so a case that only asserted "it compiled" would pass on
  // the emit this replaced, and one that only asserted the emitted order would
  // pass on any rig whose two orders happen to agree.
  const measuredRigs: Array<[string[], string[]]> = [
    [['Turn', 'sweep', 'wave'], ['sweep', 'Turn', 'wave']],
    [['turn10', 'turn2', 'zoom'], ['turn2', 'turn10', 'zoom']],
  ];
  const reproduced = measuredRigs.map(([names, editorReturned]) => {
    const order = emittedOrderOf(names);
    const codepointOrder = sortedByCodepoint(names);
    return {
      names,
      editorReturned,
      order,
      codepointOrder,
      faults: [
        order === null ? 'was refused instead of being emitted' : null,
        order !== null && JSON.stringify(order) !== JSON.stringify(editorReturned)
          ? `is keyed [${order.join(', ')}] and the editor returned [${editorReturned.join(', ')}]`
          : null,
        JSON.stringify(codepointOrder) === JSON.stringify(editorReturned)
          ? 'a codepoint sort produces the same order, so this rig discriminates nothing'
          : null,
      ].filter((f): f is string => f !== null),
    };
  });
  const notReproduced = reproduced.filter((r) => r.faults.length);
  say(
    'PS52_THE_TWO_RIGS_THE_EDITOR_WAS_MEASURED_ON_ARE_EMITTED_IN_THE_ORDER_IT_RETURNED',
    notReproduced.length === 0 && reproduced.length > 0,
    probeDetail(
      notReproduced.length === 0,
      notReproduced.map((r) => `[${r.names.join(', ')}] ${r.faults.join('; ')}`),
      reproduced
        .map(
          (r) =>
            `[${r.names.join(', ')}] declared, [${(r.order ?? []).join(', ')}] emitted, which is what the editor ` +
            `returned and is not [${r.codepointOrder.join(', ')}], the codepoint order`,
        )
        .join('; '),
    ),
    'these are the only two name sets anyone has put through a licensed editor and read the answer back, so they ' +
      'are the only two where "the emitted order is the editor\'s order" is a measured claim rather than a ' +
      'quantifier over comparators. A tool that refuses the pairs it knows most about is refusing its own evidence',
  );

  // 🎯 The shape issue #543 was filed about, and the reason it was a 1.0 blocker
  // rather than a curiosity: a numbered series that crosses 9 → 10. It is the
  // commonest naming scheme there is, the editor writes it itself — `spineboy-pro`
  // keys `portal-flare9` **before** `portal-flare10`, in its default skin's
  // attachment map and in two of `portal`'s timeline maps — and under the
  // codepoint rule every such series was a refusal whose only repair was to
  // rename every member of it. A transcription cannot take that repair without
  // ceasing to be one, and neither can a name a consumer already calls by string.
  const series = Array.from({ length: 12 }, (_, i) => `shot${i + 1}`);
  const seriesOrder = emittedOrderOf(series);
  const seriesCodepoint = sortedByCodepoint(series);
  // The rule this replaced, stated here rather than imported, so the case says
  // what changed rather than asserting the compiler agrees with itself: two digit
  // runs of unequal width were refused however they compared.
  const widthsRefused = series.filter((name, i) =>
    series.some((other, j) => i !== j && name.replace(/\d+$/, '') === other.replace(/\d+$/, '') &&
      (name.match(/\d+$/) ?? [''])[0].length !== (other.match(/\d+$/) ?? [''])[0].length),
  );
  const seriesFaults = [
    seriesOrder === null ? 'the series was refused' : null,
    seriesOrder !== null && JSON.stringify(seriesOrder) !== JSON.stringify(series)
      ? `is keyed [${seriesOrder.join(', ')}] rather than in its own numeric order`
      : null,
    JSON.stringify(seriesCodepoint) === JSON.stringify(series)
      ? 'a codepoint sort produces the same order, so this series discriminates nothing'
      : null,
    widthsRefused.length === 0 ? 'no member of this series is one the digit-run-width rule would have refused' : null,
  ].filter((f): f is string => f !== null);
  say(
    'PS53_A_NUMBERED_SERIES_CROSSING_NINE_TO_TEN_BUILDS_IN_ITS_OWN_NUMERIC_ORDER',
    seriesFaults.length === 0,
    probeDetail(
      seriesFaults.length === 0,
      seriesFaults,
      `[${series.join(', ')}] is keyed exactly as declared, where a codepoint sort gives ` +
        `[${seriesCodepoint.join(', ')}]; ${widthsRefused.length} of the ${series.length} name(s) are ones the ` +
        'digit-run-width rule refused, and the repair it offered was to rename all of them',
    ),
    'the last two clauses are the two ways this could be vacuous — a series codepoint already orders correctly ' +
      'would pass without the emitter doing anything, and a series the old rule never refused would not be ' +
      'evidence that anything was unblocked',
  );

  // The other side, and the one that says the rule refuses AMBIGUITY rather than
  // refusing capitals and digits: a set carrying both, unambiguous, still builds.
  const fine = named(['Sweep', 'Turn', 'Wave', 'Zoom02', 'Zoom10']);
  const fineNames = Object.keys(fine.motion.animations as Record<string, unknown>);
  const fineRefusal = refusal(fine.dirs, fine.motion);
  const fineMotionPath = join(fine.dirs.dir, 'probe.motion.json');
  const fineOrder =
    fineRefusal === null
      ? Object.keys(
          (
            JSON.parse(
              compile({
                rigPath: fine.dirs.rigPath,
                motionPath: fineMotionPath,
                outDir: fine.dirs.outDir,
                imagesDir: fine.dirs.dir,
              }).skeletonText,
            ) as Record<string, unknown>
          ).animations as Record<string, unknown>,
        )
      : [];
  say(
    'PS50_CAPITALS_AND_DIGITS_ARE_NOT_WHAT_IS_REFUSED',
    fineRefusal === null &&
      fineNames.some((n) => /[A-Z]/.test(n)) &&
      fineNames.some((n) => /\d/.test(n)) &&
      JSON.stringify(fineOrder) === JSON.stringify(sortedByCodepoint(fineNames)),
    fineRefusal === null
      ? `[${fineNames.join(', ')}] compiled and is keyed [${fineOrder.join(', ')}] — a set the stored round ` +
        'trips settle, so the editor\'s comparator and a codepoint sort agree on it; ' +
        `${fineNames.filter((n) => /[A-Z]/.test(n)).length} of them carry a capital and ` +
        `${fineNames.filter((n) => /\d/.test(n)).length} carry digits`
      : `a set with no ambiguous pair was refused: ${fineRefusal}`,
    'a rule that refused every capital and every digit would pass the case above and be a far worse tool. The two ' +
      'properties are tested for rather than read off the spelling, so the case cannot quietly lose them',
  );

  // 🌱 The plant, and it is the predicate #539 PROPOSED. That card named two
  // shapes to look for — names differing only in case, and a shared prefix
  // followed by digit runs of unequal length — and the first rig the editor was
  // measured on is neither: `Turn` and `sweep` differ in far more than case and
  // carry no digits. A hazard list is open-ended, which is why the compiler
  // certifies the deciding position instead.
  const asProposed = (names: string[]): string[] => {
    const hits: string[] = [];
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const [a, b] = [names[i], names[j]];
        const onlyCase = a !== b && a.toLowerCase() === b.toLowerCase();
        const prefix = a.match(/^(\D*)(\d+)$/);
        const other = b.match(/^(\D*)(\d+)$/);
        const digitRuns = prefix !== null && other !== null && prefix[1] === other[1] && prefix[2].length !== other[2].length;
        if (onlyCase || digitRuns) hits.push(`${a}/${b}`);
      }
    }
    return hits;
  };
  const [measuredCase, caseReturned] = measuredRigs[0];
  const [measuredDigits] = measuredRigs[1];
  const proposedOnCase = asProposed(measuredCase);
  const proposedOnDigits = asProposed(measuredDigits);
  const shippedOnCase = emittedOrderOf(measuredCase);
  say(
    'PS51_THE_SHAPES_539_PROPOSED_MISS_THE_RIG_539_WAS_MEASURED_ON',
    proposedOnCase.length === 0 &&
      proposedOnDigits.length > 0 &&
      shippedOnCase !== null &&
      JSON.stringify(shippedOnCase) === JSON.stringify(caseReturned),
    `over [${measuredCase.join(', ')}] — the rig the editor returned as [${caseReturned.join(', ')}] — the ` +
      `proposed shapes find ${proposedOnCase.length} pair(s), so under them the rig would have been keyed ` +
      `[${sortedByCodepoint(measuredCase).join(', ')}] and its slider repointed; the compiler keys it ` +
      `[${(shippedOnCase ?? []).join(', ')}]. Over [${measuredDigits.join(', ')}] the proposed shapes do find ` +
      `${proposedOnDigits.join(', ')}`,
    'the second clause is what stops this being vacuous: a predicate that never fires would satisfy the first on ' +
      'its own. Together they say the proposed rule is blind to the one rig anybody actually round-tripped, and ' +
      'that the compiler now emits what the editor returned on it rather than a codepoint order it would re-sort',
  );

  // --- skins: one placeholder, several attachments, and the array's order ----
  //
  // 🚨 Issue #541, and it was read as two defects that were one symptom. A
  // four-skin rig built green, parsed in spine-core, and the Spine editor refused
  // the import outright; #541 read that as "several attachments named `patch`,
  // and a linked mesh resolves its parent BY NAME", and #552 composed
  // `<skin>/<placeholder>` for it. ⚠️ Issue #796 measured both halves false: a
  // link resolves its source by skin, slot and KEY (`PS175`), the editor imports
  // same-named attachments across named skins, and what the rig had was a
  // DEFAULT skin filling the contested placeholder — refused on its own
  // measurement since #567 (`PS70`). The composition is gone (`PS174`). With the
  // import unblocked, the export answered the other question the wrong way:
  // `default, zulu, mike, alpha` came back `default, alpha, mike, zulu`, which
  // makes `skins` the first array measured NOT preserved.
  interface EmittedSkin {
    name: string;
    // `width`/`height` are here for #555's controls and they are the load-bearing
    // pair there: they are the size rigc MEASURED off the PNG this attachment
    // named, so reading them says which file was opened for it.
    attachments: Record<string, Record<string, { name?: string; path?: string; width?: number; height?: number }>>;
  }
  /** The probe rig with these skins, emitted — or the message it was refused with. */
  const skinEmit = (skins: Record<string, unknown>): EmittedSkin[] | string => {
    const probe = writeProbeRig({ skins });
    const motionPath = join(probe.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    try {
      const text = compile({
        rigPath: probe.rigPath,
        motionPath,
        outDir: probe.outDir,
        imagesDir: probe.dir,
      }).skeletonText;
      return (JSON.parse(text) as { skins: EmittedSkin[] }).skins;
    } catch (err) {
      return err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }
  };
  /** `skin/slot/placeholder -> the name the emit gives that attachment`. */
  const namesOf = (skins: EmittedSkin[]): Map<string, string> => {
    const out = new Map<string, string>();
    for (const skin of skins) {
      for (const [slot, table] of Object.entries(skin.attachments)) {
        for (const [placeholder, att] of Object.entries(table)) {
          out.set(`${skin.name}/${slot}/${placeholder}`, att.name ?? placeholder);
        }
      }
    }
    return out;
  };
  /** Every attachment name a slot holds more than once — the editor's objection. */
  const sharedNames = (skins: EmittedSkin[]): string[] => {
    const perSlot = new Map<string, string[]>();
    for (const skin of skins) {
      for (const [slot, table] of Object.entries(skin.attachments)) {
        for (const [placeholder, att] of Object.entries(table)) {
          perSlot.set(slot, [...(perSlot.get(slot) ?? []), att.name ?? placeholder]);
        }
      }
    }
    const shared: string[] = [];
    for (const [slot, names] of perSlot) {
      for (const name of new Set(names)) {
        const held = names.filter((n) => n === name).length;
        if (held > 1) shared.push(`${slot}: "${name}" x${held}`);
      }
    }
    return shared;
  };
  /** One skin filling `marker` with art shifted by `x`, so the entries differ. */
  const markerSkin = (x: number): Record<string, unknown> => ({ marker: { marker: { image: 'marker.png', x } } });
  // ⚠️ The default skin holds `block` only, and that is a change issue #567 made
  // to a fixture rather than a change of what it measures. It used to fill
  // `marker` beside the other three, which is now REFUSED: the editor holds no
  // placeholder that the default skin and a named skin both fill. The four skin
  // NAMES are kept exactly, because `PS59`-`PS61` measure the editor's skin
  // ORDER on these four and a fifth skin would retire that measurement; what the
  // fixture loses is a default-skin filler, and `PS70` is where that shape lives
  // now — as a refusal.
  const FOUR_SKINS = {
    default: { ...PROBE_BLOCK_ONLY_SKIN },
    zulu: markerSkin(1),
    mike: markerSkin(2),
    alpha: markerSkin(3),
  };
  /** How many skins of that table fill `marker` — derived, never counted by hand. */
  const markerFillers = Object.values(FOUR_SKINS).filter((skin) => 'marker' in skin).length;

  const four = skinEmit(FOUR_SKINS);
  const distinct = skinEmit({
    default: { ...PROBE_DEFAULT_SKIN },
    zulu: { marker: { fancy: { image: 'marker.png', x: 1 } } },
  });
  const distinctNames = typeof distinct === 'string' ? new Map<string, string>() : namesOf(distinct);
  say(
    'PS56_TWO_SKINS_THAT_SHARE_NO_PLACEHOLDER_ARE_EMITTED_UNCHANGED',
    typeof distinct !== 'string' &&
      [...distinctNames.values()].every((name) => !name.includes('/')) &&
      distinctNames.get('default/marker/marker') === 'marker' &&
      distinctNames.get('zulu/marker/fancy') === 'fancy' &&
      sharedNames(distinct).length === 0,
    typeof distinct === 'string'
      ? `refused: ${distinct}`
      : `two skins fill slot "marker" under the placeholders [${[...distinctNames]
          .filter(([s]) => s.includes('/marker/'))
          .map(([s]) => s.split('/')[2])
          .join(', ')}] and the emitted names are [${[...distinctNames].filter(([s]) => s.includes('/marker/')).map(([, n]) => n).join(', ')}]`,
    'the rule is about a NAME that two attachments answer to, not about a rig having more than one skin — a ' +
      'multi-skin rig whose skins disagree about the placeholder was never ambiguous and must not be rewritten',
  );

  // --- the order the array is written in ------------------------------------
  const skinOrderOf = (skins: EmittedSkin[] | string): string[] =>
    typeof skins === 'string' ? [] : skins.map((s) => s.name);
  const measuredSkins = skinOrderOf(four);
  const declaredSkins = Object.keys(FOUR_SKINS);
  /**
   * What a re-sort of the skins array does to a reference that holds an INDEX
   * into it — `skins[readInt()]` for an attachment timeline, `skins[skinIndex]`
   * for a linked mesh. A row means the reference comes back pointing at another
   * skin; no rows means the order is a fixed point.
   */
  const repointedBySkinSort = (order: string[]): string[] => {
    const pinned = order.filter((n) => n === 'default');
    const sorted = [...pinned, ...order.filter((n) => n !== 'default').sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))];
    return order.map((name, i) => ({ name, becomes: sorted[i] })).filter((r) => r.becomes !== r.name).map((r) => `[${order.indexOf(r.name)}] "${r.name}" -> "${r.becomes}"`);
  };
  say(
    'PS59_THE_EMITTED_SKIN_ORDER_IS_WHAT_THE_EDITOR_RETURNED_AND_A_FIXED_POINT_OF_ITS_SORT',
    JSON.stringify(measuredSkins) === JSON.stringify(['default', 'alpha', 'mike', 'zulu']) &&
      repointedBySkinSort(measuredSkins).length === 0 &&
      JSON.stringify(declaredSkins) !== JSON.stringify(measuredSkins),
    `the rig declares [${declaredSkins.join(', ')}] and the emit writes [${measuredSkins.join(', ')}]; ` +
      `${repointedBySkinSort(measuredSkins).length} ordinal(s) would move under the editor's own re-sort`,
    'these are the four skin names the editor was measured on (#541): built `default, zulu, mike, alpha`, exported ' +
      '`default, alpha, mike, zulu`. The third clause stops the case being vacuous — a rig declared in the emitted ' +
      'order would pass it without the emitter doing anything',
  );
  say(
    'PS60_IN_DECLARATION_ORDER_THE_SAME_SORT_REPOINTS_AN_ORDINAL',
    repointedBySkinSort(declaredSkins).length > 0 && declaredSkins.length === measuredSkins.length,
    `keyed [${declaredSkins.join(', ')}] — which is what rigc emitted until #541 — the sort moves ` +
      `${repointedBySkinSort(declaredSkins).length} of ${declaredSkins.length} skin(s) off their index: ` +
      repointedBySkinSort(declaredSkins).join('; '),
    'the silent half over the same reader: a detector that fires on everything is no better than one that fires ' +
      'on nothing, and PS59 is this rig in the order it now ships. ⚠️ The count is read off the fixture rather ' +
      'than stated — this case named "three of the four" on the way in and the fixture says two, because `mike` ' +
      'sits at index 2 in both orders and only the ends swap',
  );

  const pinnedFirst = skinEmit({ default: { ...PROBE_BLOCK_ONLY_SKIN }, aardvark: markerSkin(1) });
  say(
    'PS61_DEFAULT_IS_PINNED_AND_NOT_SORTED',
    JSON.stringify(skinOrderOf(pinnedFirst)) === JSON.stringify(['default', 'aardvark']),
    `[default, aardvark] is emitted [${skinOrderOf(pinnedFirst).join(', ')}], where any comparator that sorted ` +
      'the whole array would put "aardvark" first',
    'the pinning is separable only by a name that sorts before "default" — `alpha` in #541\'s rig did exactly ' +
      'that, and came back second. `PS172` is the same fact off the stored round trips, on names a digit and a ' +
      'capital put below "default" rather than a letter',
  );

  // --- the ART behind a contested placeholder (issue #555) ------------------
  //
  // 🚨 The other half of #541's rig, and the half that made that rig unbuildable
  // whichever way #541 was fixed. The compiler's gather loop deduplicated a
  // slot's PLACEHOLDER list, and the call that measures a PNG and puts it in the
  // atlas stood behind that `continue` — so a placeholder two skins fill reached
  // the atlas with the FIRST skin's art and every later skin's file was never
  // opened. Every control above is green over it because #552's fixtures make
  // their four attachments differ in GEOMETRY rather than in art: until these
  // cases, nothing in this tree had ever pointed two skins at two files.

  interface ArtBuild {
    skins: EmittedSkin[];
    /** Every region the emitted atlas declares, by name, with the size it states. */
    regions: Array<{ name: string; size: string }>;
    gate: ReturnType<typeof validate> | null;
    refused: string | null;
  }

  /**
   * A probe rig whose two skins fill ONE placeholder, each from the file it
   * names — written to disk at the size it is given, so a measurement can tell
   * the two apart.
   *
   * ⚠️ Both fillers are NAMED skins (`base` and `zulu`). The first of them was
   * the default skin until issue #567, which refuses a placeholder the default
   * skin shares with a named one; moving that entry into a named skin is the
   * refusal's own remedy and changes nothing this helper measures — two skins,
   * two files, two regions, each attachment drawing its own.
   */
  const artRig = (a: string, b: string, aSize: [number, number], bSize: [number, number]): ProbeDirs => {
    const dirs = writeProbeRig({
      skins: {
        default: { ...PROBE_BLOCK_ONLY_SKIN },
        base: { marker: { marker: { image: a } } },
        zulu: { marker: { marker: { image: b } } },
      },
    });
    const plates: Array<[string, [number, number], RGBA]> = [
      [a, aSize, [200, 90, 60, 255]],
      [b, bSize, [60, 90, 200, 255]],
    ];
    for (const [rel, [w, h], colour] of plates) {
      mkdirSync(dirname(join(dirs.dir, rel)), { recursive: true });
      writeProbePng(join(dirs.dir, rel), w, h, colour);
    }
    return dirs;
  };

  /** Compile one of those rigs and read back the atlas, the skins and the gate. */
  const artBuild = (dirs: ProbeDirs): ArtBuild => {
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const opts: Options = { rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir };
    try {
      const result = compile(opts);
      return {
        skins: (JSON.parse(result.skeletonText) as { skins: EmittedSkin[] }).skins,
        regions: parseAtlasText(result.atlasText).pages.flatMap((page) =>
          page.regions.map((r) => ({ name: r.name.trim(), size: `${r.width}x${r.height}` })),
        ),
        gate: validate({
          skeletonText: result.skeletonText,
          atlasText: result.atlasText,
          atlasDir: opts.outDir,
          declaredDurations: result.declaredDurations,
          modelText: modelDocument(result.model, result.skeletonText, result.atlasText),
          rig: result.rig,
          profile: 'spine',
        }),
        refused: null,
      };
    } catch (err) {
      return {
        skins: [],
        regions: [],
        gate: null,
        refused: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`,
      };
    }
  };

  /** `skin/placeholder -> the attachment slot "marker" holds for it`. */
  const markerAttachments = (build: ArtBuild): Map<string, EmittedSkin['attachments'][string][string]> =>
    new Map(
      build.skins.flatMap((skin) =>
        Object.entries(skin.attachments.marker ?? {}).map(
          ([placeholder, att]) => [`${skin.name}/${placeholder}`, att] as const,
        ),
      ),
    );

  const twoFiles = artBuild(artRig('art_a.png', 'art_b.png', [14, 9], [22, 11]));
  const twoFileRegions = new Map(twoFiles.regions.map((r) => [r.name, r.size]));
  const twoFileAtts = markerAttachments(twoFiles);
  const twoFileProbes: string[] = [];
  if (twoFiles.refused !== null) {
    twoFileProbes.push(`the rig was refused: ${twoFiles.refused}`);
  } else {
    // The atlas half: both files measured, each under its own region name.
    for (const [region, size] of [
      ['art_a', '14x9'],
      ['art_b', '22x11'],
    ] as const) {
      const held = twoFileRegions.get(region);
      if (held !== size) {
        twoFileProbes.push(
          `the emitted atlas holds region "${region}" as ${held ?? 'NO SUCH REGION'} and it has to hold it as ` +
            `${size}, the size of the PNG that skin's attachment names`,
        );
      }
    }
    // The skeleton half: each attachment draws the region it named, at the size
    // that was measured off ITS file rather than off the other skin's.
    //
    // ⚠️ The `name` column is `undefined` on both rows: the spec states no name,
    // so the emit writes none and the runtime names each attachment by its
    // placeholder (issue #796). It said `base/marker` and `zulu/marker` until
    // then — the composed names — and is kept as a column so that a name the
    // emit invented would be a row here rather than a field nothing reads.
    for (const [key, name, path, size] of [
      ['base/marker', undefined, 'art_a', '14x9'],
      ['zulu/marker', undefined, 'art_b', '22x11'],
    ] as const) {
      const att = twoFileAtts.get(key);
      const found =
        att === undefined
          ? 'no such attachment'
          : `name=${JSON.stringify(att.name ?? null)} path="${att.path}" ${att.width}x${att.height}`;
      if (att === undefined || att.name !== name || att.path !== path || `${att.width}x${att.height}` !== size) {
        twoFileProbes.push(
          `slot "marker" holds ${found} for ${key}, and it has to hold name=${JSON.stringify(name ?? null)} ` +
            `path="${path}" ${size}`,
        );
      }
    }
    if (twoFiles.gate === null || twoFiles.gate.failures.length > 0) {
      twoFileProbes.push(
        `the gate said ${twoFiles.gate?.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ') ?? 'nothing at all'}`,
      );
    } else if (!twoFiles.gate.passed.includes('A00_ROUNDTRIP_PARSE')) {
      twoFileProbes.push('A00_ROUNDTRIP_PARSE did not run, so nothing read the emitted skeleton back through the parser');
    }
  }
  const twoFilesHeld = twoFileProbes.length === 0;
  say(
    'PS63_EACH_SKIN_FILLING_ONE_PLACEHOLDER_BRINGS_ITS_OWN_ART_TO_THE_ATLAS',
    twoFilesHeld,
    probeDetail(
      twoFilesHeld,
      twoFileProbes,
      `two skins fill slot "marker" under the one placeholder "marker" from two files; the atlas holds ` +
        `[${twoFiles.regions.map((r) => `${r.name} ${r.size}`).join(', ')}] and the slot holds ` +
        `base/marker path="${twoFileAtts.get('base/marker')?.path}" ` +
        `${twoFileAtts.get('base/marker')?.width}x${twoFileAtts.get('base/marker')?.height} beside ` +
        `zulu/marker path="${twoFileAtts.get('zulu/marker')?.path}" ` +
        `${twoFileAtts.get('zulu/marker')?.width}x${twoFileAtts.get('zulu/marker')?.height}, with ` +
        `${twoFiles.gate?.passed.length} assertion(s) green including A00_ROUNDTRIP_PARSE`,
    ),
    'this rig could not be built at all before #555, and which of two wrong answers an author met depended only on ' +
      'whether they had written `width`/`height` by hand: without them the compile refused with `a region needs ' +
      'width and height — give them, or give an "image" and rigc will measure the PNG`, the sentence telling an ' +
      'author to give the image they gave; with them it built a skeleton A00 then refused with `Region not found ' +
      'in atlas`. Both sizes are read off the EMITTED attachments rather than off the spec, so the case cannot ' +
      'pass on a rig that stated them, and both are read off the atlas too, so it cannot pass on a skeleton whose ' +
      'numbers no page backs',
  );

  // The dedup that survives, and the one that was removed, stated together —
  // because "measure every attachment" and "one region per file" are the two
  // halves of one rule and a control that watched only the first would go green
  // on a compiler that atlased the same PNG four times under four names.
  const oneFile = artBuild(artRig('art_a.png', 'art_a.png', [14, 9], [14, 9]));
  const fourSkinsOneFile = artBuild(writeProbeRig({ skins: FOUR_SKINS }));
  const regionsNamed = (build: ArtBuild, name: string): number => build.regions.filter((r) => r.name === name).length;
  const perFileProbes: string[] = [];
  for (const [what, build, region, held] of [
    ['two skins naming one file', oneFile, 'art_a', 1],
    ['four skins naming one file', fourSkinsOneFile, 'marker', 1],
    ['two skins naming two files', twoFiles, 'art_a', 1],
    ['two skins naming two files', twoFiles, 'art_b', 1],
  ] as const) {
    if (build.refused !== null) perFileProbes.push(`${what} was refused: ${build.refused}`);
    else if (regionsNamed(build, region) !== held) {
      perFileProbes.push(
        `${what} put region "${region}" in the atlas ${regionsNamed(build, region)} time(s), and one file is one region`,
      );
    }
  }
  const oneFileAtts = markerAttachments(oneFile);
  if (
    oneFile.refused === null &&
    (oneFileAtts.get('base/marker')?.path !== 'art_a' || oneFileAtts.get('zulu/marker')?.path !== 'art_a')
  ) {
    perFileProbes.push(
      `two skins naming one file resolve to [${[...oneFileAtts].map(([k, a]) => `${k} path="${a.path}"`).join(', ')}] ` +
        'and both have to resolve to the one region that file made',
    );
  }
  const perFileHeld = perFileProbes.length === 0;
  say(
    'PS64_THE_ATLAS_HOLDS_ONE_REGION_PER_FILE_NOT_ONE_PER_PLACEHOLDER',
    perFileHeld,
    probeDetail(
      perFileHeld,
      perFileProbes,
      `four skins naming one file make ${regionsNamed(fourSkinsOneFile, 'marker')} region ("marker"), two skins ` +
        `naming one file make ${regionsNamed(oneFile, 'art_a')} and both resolve to it, and two skins naming two ` +
        `files make ${regionsNamed(twoFiles, 'art_a') + regionsNamed(twoFiles, 'art_b')} — the atlases are ` +
        `[${fourSkinsOneFile.regions.map((r) => r.name).join(', ')}] and [${twoFiles.regions.map((r) => r.name).join(', ')}]`,
    ),
    'the repair moves the measurement out from behind a `continue` that was deduplicating something else, and the ' +
      'hazard in doing that is the opposite defect: `addImage` refuses any repeat of a region name, so a compiler ' +
      'that simply called it per attachment would refuse `PS174`\'s four-skin rig — which is every existing skin ' +
      'fixture in this file — with `duplicate region name "marker"`. The dedup that had to stay is by FILE, and ' +
      'these are the two sides of it measured in one place',
  );

  // Two files, one basename. The region name IS the basename, so one of the two
  // must lose it — and losing it silently is the same defect wearing a different
  // hat: measured before the refusal existed, this rig gated GREEN with `zulu`
  // drawing `default`'s pixels.
  const sharedBasename = artBuild(artRig('a/patch.png', 'b/patch.png', [14, 9], [22, 11]));
  const apartBasename = artBuild(artRig('a/patch.png', 'b/patch_b.png', [14, 9], [22, 11]));
  const collisionProbes: string[] = [];
  if (sharedBasename.refused === null) {
    collisionProbes.push(
      `two files that would both be region "patch" compiled, and slot "marker" came back as ` +
        `[${[...markerAttachments(sharedBasename)].map(([k, a]) => `${k} path="${a.path}" ${a.width}x${a.height}`).join(', ')}]`,
    );
  } else {
    for (const phrase of [
      'skin "zulu" slot "marker" attachment "marker"',
      '"b/patch.png"',
      'region "patch"',
      'a/patch.png',
      'two different files',
    ]) {
      if (!sharedBasename.refused.includes(phrase)) {
        collisionProbes.push(`the refusal does not say ${JSON.stringify(phrase)}: ${sharedBasename.refused}`);
      }
    }
  }
  if (apartBasename.refused !== null) {
    collisionProbes.push(`the same two files with different basenames were ALSO refused: ${apartBasename.refused}`);
  } else if (regionsNamed(apartBasename, 'patch') !== 1 || regionsNamed(apartBasename, 'patch_b') !== 1) {
    collisionProbes.push(
      `the same two files with different basenames made [${apartBasename.regions.map((r) => r.name).join(', ')}], ` +
        'which is not one region each',
    );
  }
  const collisionHeld = collisionProbes.length === 0;
  say(
    'PS65_TWO_FILES_THAT_WOULD_BE_ONE_REGION_ARE_REFUSED_AND_BOTH_ARE_NAMED',
    collisionHeld,
    probeDetail(
      collisionHeld,
      collisionProbes,
      `"a/patch.png" and "b/patch.png" are refused with: ${sharedBasename.refused} — and the same pair spelled ` +
        `"a/patch.png" and "b/patch_b.png" compiles to [${apartBasename.regions.map((r) => r.name).join(', ')}]`,
    ),
    'a region is named by its PNG\'s basename, so two files in two directories can want one name and only one can ' +
      'have it. Before the refusal existed this rig GATED GREEN — 15 assertions, no failures — with the second ' +
      'skin drawing the first\'s pixels at the first\'s size, which is the loudest form of the silence this tool ' +
      'exists to convert into a named failure. The second half is what stops this being a rule against ' +
      'directories: one character apart, the same two files build',
  );

  // The message, held to the one thing it must never do.
  const noImageAtAll = writeProbeRig({ skins: { default: { ...PROBE_DEFAULT_SKIN, marker: { marker: { x: 3 } } } } });
  const noImageRefusal = refusal(noImageAtAll, STATIC_MOTION);
  const notOnDisk = writeProbeRig({ skins: { default: { ...PROBE_DEFAULT_SKIN, marker: { marker: { image: 'gone.png' } } } } });
  const notOnDiskRefusal = refusal(notOnDisk, STATIC_MOTION);
  const GAVE_NO_IMAGE = 'give an "image" and rigc will measure the PNG';
  const messageProbes: string[] = [];
  for (const [what, message, mustSay] of [
    ['an attachment that names no image and no size', noImageRefusal, ['a region needs width and height', GAVE_NO_IMAGE]],
    ['an attachment whose image is not on disk', notOnDiskRefusal, ['"gone.png"', 'is not on disk at']],
    ['an attachment whose image cannot hold its region name', sharedBasename.refused, ['b/patch.png', 'a/patch.png']],
  ] as Array<[string, string | null, string[]]>) {
    if (message === null) {
      messageProbes.push(`${what} was not refused at all`);
      continue;
    }
    for (const phrase of mustSay) {
      if (!message.includes(phrase)) messageProbes.push(`${what} was refused without saying ${JSON.stringify(phrase)}: ${message}`);
    }
    // The negative: the remedy sentence may only be printed to an author who has
    // NOT given an image. It is the first row's own text, so the row above is
    // what stops this from being satisfied by deleting the sentence.
    if (mustSay.includes(GAVE_NO_IMAGE)) continue;
    if (message.includes(GAVE_NO_IMAGE)) {
      messageProbes.push(`${what} was told to give an image it had already given: ${message}`);
    }
  }
  const messageHeld = messageProbes.length === 0;
  say(
    'PS66_ONLY_AN_ATTACHMENT_THAT_GAVE_NO_IMAGE_IS_TOLD_TO_GIVE_ONE',
    messageHeld,
    probeDetail(
      messageHeld,
      messageProbes,
      `the three refusals an author can reach for art that will not be in the atlas are: "${noImageRefusal}", ` +
        `"${notOnDiskRefusal}", and the two-files-one-region refusal above — and of those only the first, which ` +
        'is the one whose attachment named no image, carries the sentence asking for one',
    ),
    'this is the defect #555 was filed on, stated as a rule rather than as one case: the compiler dropped a value ' +
      'the spec had written and then refused the spec for not writing it. The two-sided shape is the whole point — ' +
      'deleting the remedy sentence would satisfy a one-sided check and make the message worse for the author it ' +
      'was written for, so the first row requires it exactly where it is true. ⚠️ A fourth refusal exists and no ' +
      'rig can reach it: an attachment whose image was never atlased at all, which after #555 means rigc skipped a ' +
      'measurement rather than the spec omitting one. It says so in those words, and the only thing that produces ' +
      'it is planting the defect back',
  );

  // --- the arc lengths ARE the runtime's own measurement (issue #560) --------
  //
  // Two shapes, one control each, both built the same way: anchor the
  // transcription to the real `PathConstraint` on the runtime's own chain, then
  // read the emitted figure off the chain the COMPILER measured — which for this
  // fixture is the emitted vertices themselves, because its path slot hangs off
  // `root` at the origin.
  const arcLengthProbes = (what: string, closed: boolean): string[] => {
    const read = readPathLengths(closed);
    const probes: string[] = [];
    // 1. The transcription is the runtime's, proved against the runtime.
    const onRuntimeChain = runtimeCurveLengths(read.world);
    if (onRuntimeChain.length !== read.curves.length) {
      probes.push(
        `${what}: the transcription measured ${onRuntimeChain.length} curve(s) on the chain PathConstraint ` +
          `measured ${read.curves.length} on, so nothing below is comparing the same curves`,
      );
    }
    for (let i = 0; i < Math.min(onRuntimeChain.length, read.curves.length); i++) {
      if (!Object.is(onRuntimeChain[i], read.curves[i])) {
        probes.push(
          `${what}: on PathConstraint's OWN world chain the transcription gives curve ${i} = ` +
            `${onRuntimeChain[i].toPrecision(17)} where PathConstraint.curves holds ` +
            `${read.curves[i].toPrecision(17)} — the two are not the same computation`,
        );
      }
    }
    // 2. The emitted figure is that computation on the compiler's own chain —
    //    the CLOSED one on both shapes since issue #804, because the array is
    //    `vertexCount / 3` long on both and an open path's last entry is the
    //    wrap-around curve. The open chain is its prefix, so every entry the
    //    runtime reads is compared exactly as before.
    const chain = pathChainOf(read.vertices, true);
    const want = runtimeCurveLengths(chain);
    const chord4 = chordCurveLengths(chain, 4);
    const chord64 = chordCurveLengths(chain, 64);
    if (read.emitted.length !== want.length) {
      probes.push(`${what}: rigc emitted ${read.emitted.length} length(s) for ${want.length} curve(s)`);
    }
    let separated = 0;
    for (let i = 0; i < Math.min(read.emitted.length, want.length); i++) {
      if (pathFloat(read.emitted[i]) !== pathFloat(want[i])) {
        probes.push(
          `${what}: curve ${i} was emitted as ${read.emitted[i]} (float ${pathFloat(read.emitted[i])}) where ` +
            `PathConstraint's forward difference measures ${want[i].toPrecision(17)} (float ${pathFloat(want[i])}) — ` +
            `a 4-chord sum would give ${chord4[i].toPrecision(17)} and a 64-chord sum ${chord64[i].toPrecision(17)}`,
        );
      }
      if (pathFloat(want[i]) !== pathFloat(chord64[i])) separated++;
    }
    // 3. The fixture still discriminates: a control that cannot tell the
    //    runtime's computation from the sampler #560 replaced, at the precision
    //    the file carries, is checking nothing. ⚠️ The 64-chord sum and not the
    //    4-chord one, since issue #716: the 4-chord sum agrees with the forward
    //    difference to about nine significant digits, below a float32's, so an
    //    emitted file — the editor's or, now, rigc's — separates the two only
    //    where they straddle a float's boundary, and clause 1 is what pins the
    //    transcription at double precision.
    if (separated === 0) {
      probes.push(
        `${what}: no curve of this fixture separates the forward difference from a 64-chord sum at the emitted ` +
          'float precision, so the comparison above would pass on that sampler as well — the fixture has stopped ' +
          'discriminating',
      );
    }
    return probes;
  };
  const ARC_LENGTH_ORIGIN =
    'issue #560. `lengths` is not a measurement of the Bezier, it is the number the field\'s consumer computes when ' +
    'it is not given one, and the consumer is `PathConstraint`. rigc ran a 64-chord sum instead — closer to ' +
    'calculus, 0.70 % away from the runtime, and worth 4.96 px mean MAE on the round trip of a rig with a path ' +
    'constraint on it. ⭐ The negative half is the point: a 4-chord sum agrees with the forward difference to ' +
    'about nine significant digits, which no emitted file can resolve because float32 cannot hold it — so the ' +
    'transcription is asserted against the runtime\'s own chain at double precision, and the emitted lengths at the ' +
    'float the file carries (issue #716: under the six decimals rigc emitted until then, the file could resolve it)';
  const ARC_LENGTH_CLEAN =
    'the selftest\'s forward difference (runtimeCurveLengths) reproduces PathConstraint.curves bit for bit on the runtime\'s ' +
    'own posed chain, and every emitted length is that same computation on the compiler\'s chain, on the same ' +
    'float32 — with at least one curve where the 64-chord sum #560 replaced lands on a different float';
  const openArc = arcLengthProbes('open path', false);
  const openArcHeld = openArc.length === 0;
  say(
    'PS67_AN_OPEN_PATHS_ARC_LENGTHS_ARE_THE_RUNTIMES_OWN_FORWARD_DIFFERENCE_NOT_A_SAMPLER_THAT_AGREES',
    openArcHeld,
    probeDetail(openArcHeld, openArc, ARC_LENGTH_CLEAN),
    ARC_LENGTH_ORIGIN,
  );
  const closedArc = arcLengthProbes('closed path', true);
  const closedArcHeld = closedArc.length === 0;
  say(
    'PS68_A_CLOSED_PATHS_ARC_LENGTHS_ARE_THE_SAME_COMPUTATION_OVER_THE_WRAPPED_CHAIN',
    closedArcHeld,
    probeDetail(closedArcHeld, closedArc, ARC_LENGTH_CLEAN),
    `${ARC_LENGTH_ORIGIN}. The closed shape is a separate case because the chain it measures is a different one — ` +
      'the runtime rotates the points by one and repeats the first knot at the end, so a compiler that got the ' +
      'wrap-around curve wrong would still reproduce every open path it was ever shown',
  );

  // `PS69` stood here: ONE entry per curve the constraint reads, and the editor
  // writing one more on an open path. Issue #804 retired it by making rigc write
  // the editor's count — `vertexCount / 3` on both shapes — which `PS187` holds,
  // keeping the clause that mattered: never an entry SHORT of what is read.

  // --- the default skin may not share a placeholder (issue #567) ------------
  //
  // 🚨 Two editor round trips, both Spine 4.3.26, on a rig whose three skins
  // fill one placeholder `patch` from three PNGs — and between them they close
  // the case, because each ruled out one of the only two spellings there are.
  //
  // **Trip 7**, the default skin's entry given a name of its own (`#552`):
  //
  //     built     "default": { "patch": { "patch":         { "name": "default/patch", … } } }
  //     exported  "default": { "patch": { "default/patch": {                          … } } }
  //
  // The editor IMPORTS it and re-keys the default skin's attachment by its own
  // name, because the editor's default skin holds no skin placeholders: an
  // attachment there hangs on the slot and is known by its name alone. The
  // slot's setup `attachment: "patch"` then resolves in no default-skin key and
  // the default skin draws NOTHING — `check` mean MAE 98.52, `drewSlots: 0` on
  // the `patch` chain, `validate --profile spine` green.
  //
  // **Trip 8**, the same rig with that entry left as its placeholder (no
  // `name`, the obvious repair, and what this suite asserted for one day). The
  // editor REFUSES the import:
  //
  //     ERROR: Unable to import skeleton.
  //     Cause: [error] Error reading attachment: mike/patch (nSX)
  //     Cause: [error] Multiple attachments have the same name:
  //     patch
  //     patch
  //
  // ⇒ **The editor has no representation for a placeholder the default skin and
  // a named skin both fill.** In one slot, a default-skin attachment name and a
  // named skin's placeholder name are the same namespace. So this is a refusal
  // and not a scheme — #543's shape: refuse by name and say what to do.
  //
  // ⚠️ The other half of trip 8 was a positive control: two NAMED skins filling
  // one placeholder, the default skin holding `block` only, imported and
  // exported at **0.0000 mean MAE** — then with #552's composed names on them.
  // Issue #796 retired the composition (the editor imports that shape without
  // names — it is the shape it exports), and `PS176` is the remedy building
  // green as the spec states it.
  const threeSkinDirs = (defaultSkinFills: boolean): ProbeDirs => {
    const shared = { marker: { marker: { image: 'art_a.png' } } };
    const dirs = writeProbeRig({
      skins: {
        // The contested entry sits in `default` or in a named `base`, which is
        // the difference the refusal is about and the only difference between
        // these two rigs.
        default: defaultSkinFills ? { ...PROBE_BLOCK_ONLY_SKIN, ...shared } : { ...PROBE_BLOCK_ONLY_SKIN },
        ...(defaultSkinFills ? {} : { base: shared }),
        zulu: { marker: { marker: { image: 'art_b.png' } } },
        mike: { marker: { marker: { image: 'art_c.png' } } },
      },
    });
    for (const [rel, size] of [
      ['art_a.png', [14, 9]],
      ['art_b.png', [22, 11]],
      ['art_c.png', [18, 18]],
    ] as Array<[string, [number, number]]>) {
      writeProbePng(join(dirs.dir, rel), size[0], size[1], [200, 90, 60, 255]);
    }
    return dirs;
  };
  interface SkinTexts {
    skins: EmittedSkin[];
    atlasRegions: string[];
    gate: ReturnType<typeof validate> | null;
    refused: string | null;
  }
  const buildSkinTexts = (dirs: ProbeDirs): SkinTexts => {
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const opts: Options = { rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir };
    try {
      const built = compile(opts);
      return {
        skins: (JSON.parse(built.skeletonText) as { skins: EmittedSkin[] }).skins,
        atlasRegions: parseAtlasText(built.atlasText).pages.flatMap((page) => page.regions.map((r) => r.name.trim())),
        gate: validate({
          skeletonText: built.skeletonText,
          atlasText: built.atlasText,
          atlasDir: opts.outDir,
          declaredDurations: built.declaredDurations,
          modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
          rig: built.rig,
          profile: 'spine',
        }),
        refused: null,
      };
    } catch (err) {
      return {
        skins: [],
        atlasRegions: [],
        gate: null,
        refused: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`,
      };
    }
  };
  /** `skin -> the attachment slot "marker" holds for it under placeholder "marker"`. */
  const markerOf = (build: SkinTexts, skin: string): { name?: string; path?: string } | undefined =>
    build.skins.find((s) => s.name === skin)?.attachments.marker?.marker;

  const defaultContests = buildSkinTexts(threeSkinDirs(true));
  const contestProbes: string[] = [];
  if (defaultContests.refused === null) {
    contestProbes.push(
      'a rig whose default skin shares placeholder "marker" with two named skins COMPILED, emitting ' +
        `[${defaultContests.skins
          .map((s) => `${s.name}:${JSON.stringify(markerOf(defaultContests, s.name)?.name ?? null)}`)
          .join(', ')}] — the editor holds neither spelling of that rig`,
    );
  } else {
    // The message is the UI, so every part an author has to act on is required
    // by name: which slot, which placeholder, which skins, both measured
    // outcomes, and the remedy.
    for (const phrase of [
      'slot "marker"',
      'placeholder "marker"',
      'filled by the "default" skin',
      '"zulu", "mike"',
      'Multiple attachments have the same name: marker marker',
      'a name of its own',
      'resolves in no default-skin key',
      'Move the default skin\'s entry for this slot into a named skin',
      '"base"',
    ]) {
      if (!defaultContests.refused.includes(phrase)) {
        contestProbes.push(`the refusal does not say ${JSON.stringify(phrase)}: ${defaultContests.refused}`);
      }
    }
  }
  const contestHeld = contestProbes.length === 0;
  say(
    'PS70_A_PLACEHOLDER_THE_DEFAULT_SKIN_SHARES_WITH_A_NAMED_SKIN_IS_REFUSED_BY_NAME',
    contestHeld,
    probeDetail(
      contestHeld,
      contestProbes,
      `refused with: ${defaultContests.refused ?? '(not refused)'}`,
    ),
    'this is the one shape the Spine editor cannot hold, and it took two round trips to establish because each ' +
      'spelling fails differently: NAME the default skin\'s attachment and the editor re-keys it by that name on ' +
      'export, so the slot\'s setup attachment resolves in no default-skin key and the default skin draws nothing ' +
      '(trip 7, mean MAE 98.52 with the gate green); leave it as the placeholder and the import is refused with ' +
      '`Multiple attachments have the same name: patch patch`, because a default-skin attachment hangs on the slot ' +
      'beside the named skins\' placeholder of that name (trip 8). ⭐ With both spellings measured there is no ' +
      'third to find, which is what makes a refusal the repair rather than a scheme — and the message carries both ' +
      'readings, because an author who has only seen one of them will otherwise go looking for the other',
  );

  // --- A08 is one assertion again, under both profiles (issue #574) ---------
  //
  // 🚨 `PS176` builds the very rig #574 was filed on — three fillers of one
  // placeholder, in named skins — and gates it under `spine`. That is the
  // profile A08's retired policy clause was invisible under, which is how the
  // defect reached a consumer with this file green. The clause required a skin
  // entry's PLACEHOLDER to be spelled exactly like the region it resolves to,
  // and #567 made `<skin>/<placeholder>` over a restated `path` the ONLY
  // spelling the Spine editor holds for a shared placeholder. Between #567 and
  // #574, the editor-valid shape and a green `--profile spine-html` were
  // mutually exclusive — and so was any rig that merely named a part something
  // other than its placeholder, which `path` exists to allow (R5).
  //
  // The renderer that profile stands for never performed that join.
  // `spine-html@0.4.1` builds its image map as `put(atlasRegion.name, …)` over
  // the atlas (`DomTexture.js:78,102`) and reads it back at
  // `SpineHtmlRenderer.js:172` as `this.regionImages.get(region.name)`, where
  // `region` came off the attachment — resolved by `AtlasAttachmentLoader`
  // through `path`. No published version of that renderer reads a placeholder.
  //
  // ⇒ These three ask what `PS70` and `PS176` do not: is A08 the same assertion
  // under both profiles now? The middle one is also the first mutant A08 has
  // ever had — it shipped its whole life with no case in this file that made it
  // fire, which is the gate this repository says is not a gate.
  const a08 = 'A08_REGION_NAMES_MATCH_ATTACHMENTS';
  /** A08's whole say about one artifact, as one comparable string. */
  const a08Verdict = (report: ReturnType<typeof validate>): string => {
    const failed = report.failures.filter((f) => f.assertion === a08).map((f) => f.detail);
    if (failed.length > 0) return `FAIL ${[...failed].sort().join(' | ')}`;
    if (report.passed.includes(a08)) return 'PASS';
    const held = report.skipped.find((s) => s.assertion === a08);
    if (held) return `SKIP ${held.reason}`;
    const out = report.profileSkipped.find((s) => s.assertion === a08);
    return out ? `PROF ${out.kind}` : 'did not run at all';
  };
  const a08Compile = (probe: ProbeDirs): ReturnType<typeof compile> => {
    const motionPath = join(probe.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const opts: Options = { rigPath: probe.rigPath, motionPath, outDir: probe.outDir, imagesDir: probe.dir };
    return compile(opts);
  };
  /**
   * The same texts judged by EVERY profile there is, read off `VALIDATE_PROFILES`
   * so a third profile is covered the day it exists rather than the day somebody
   * remembers this line.
   */
  const a08PerProfile = (
    probe: ProbeDirs,
    built: ReturnType<typeof compile>,
    texts: { skeletonText?: string; atlasText?: string } = {},
    twin?: ModelTwin,
  ): Array<[ValidateProfile, string]> =>
    VALIDATE_PROFILES.map((profile): [ValidateProfile, string] => [
      profile,
      a08Verdict(
        validate({
          skeletonText: texts.skeletonText ?? built.skeletonText,
          atlasText: texts.atlasText ?? built.atlasText,
          atlasDir: probe.outDir,
          declaredDurations: built.declaredDurations,
          modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
          rig: built.rig,
          profile,
        }, twin),
      ),
    ]);

  const a08SharedProbe = threeSkinDirs(false);
  const a08SharedBuilt = a08Compile(a08SharedProbe);
  // Every (skin, placeholder, attachment) triple slot "marker" carries, so the
  // control states the SHAPE it is judging rather than trusting the fixture.
  const a08Fillers = (JSON.parse(a08SharedBuilt.skeletonText) as { skins: EmittedSkin[] }).skins.flatMap((skin) =>
    Object.entries(skin.attachments.marker ?? {}).map(
      ([placeholder, att]): [string, string, { name?: string; path?: string }] => [skin.name, placeholder, att],
    ),
  );
  const a08SharedVerdicts = a08PerProfile(a08SharedProbe, a08SharedBuilt);
  const a08SharedProbes = [
    ...a08SharedVerdicts.flatMap(([profile, verdict]) => (verdict === 'PASS' ? [] : [`--profile ${profile} said ${verdict}`])),
    ...(a08Fillers.length >= 2
      ? []
      : [`slot "marker" holds ${a08Fillers.length} filler(s), and a contested placeholder needs at least two`]),
    // ⚠️ The shape judged moved with issue #796: the fillers carry NO name
    // (nothing is composed) over a `path` that differs from the placeholder,
    // which is what makes A08's join a join and not the placeholder read twice.
    ...a08Fillers.flatMap(([skin, placeholder, att]) =>
      att.name === undefined && att.path !== undefined && att.path !== placeholder
        ? []
        : [
            `skin "${skin}" fills "${placeholder}" with name=${JSON.stringify(att.name ?? null)} ` +
              `path=${JSON.stringify(att.path ?? null)}, which is not an unnamed entry over a path that differs ` +
              'from the placeholder — the shape this control exists to judge',
          ],
    ),
  ];
  const a08SharedHeld = a08SharedProbes.length === 0;
  say(
    'PS89_A_PLACEHOLDER_TWO_NAMED_SKINS_SHARE_IS_GREEN_ON_A08_UNDER_EVERY_PROFILE',
    a08SharedHeld,
    probeDetail(
      a08SharedHeld,
      a08SharedProbes,
      `slot "marker" holds [${a08Fillers
        .map(([skin, placeholder, att]) => `${skin}: name=${JSON.stringify(att.name ?? null)} path="${att.path}" under placeholder "${placeholder}"`)
        .join(', ')}] and A08 says ${a08SharedVerdicts.map(([p, v]) => `${v} under ${p}`).join(', ')}`,
    ),
    'the consumer in #574 measured the same shape drawn correctly by `spine-html` — three skins, one placeholder, ' +
      'three PNGs, 39 <img> for 3 copies x 13 slots and no console error — while `--profile spine-html` failed it ' +
      'three times on A08. Before the retirement this case reads `FAIL attachment "marker" resolves to region ' +
      '"art_a"; v0 requires them identical` and two more like it. ⚠️ The shape probes are the load-bearing half: ' +
      'a green here over a rig whose paths happened to equal their placeholders would be this control passing on ' +
      'the one input that could never have failed',
  );

  // A08's last loop is the only clause of it a rig can still reach. The two
  // above it — a `path` with stray whitespace, and a `path` naming no region —
  // are preempted by the loader: `AtlasAttachmentLoader.findRegion` throws
  // `Region not found in atlas: <path>` before `readSkeletonData` returns, so
  // A00 reports it and A08 never runs at all (measured both ways under both
  // profiles, #574). ⇒ The mutant is an UNREFERENCED region: nothing joins to
  // it, the loader never looks for it, and A08's walk over `atlas.regions` is
  // the only thing in the gate that sees its name.
  const a08Blocks = a08SharedBuilt.atlasText.trimEnd().split('\n\n');
  const a08Spare = a08Blocks[a08Blocks.length - 1].split('\n');
  // Every header line in this format is `key: value` and a region name is not,
  // so the name is found rather than counted to.
  const a08NameAt = a08Spare.findIndex((line, i) => i > 0 && !line.includes(': '));
  const a08StrayText =
    a08NameAt < 0
      ? null
      : `${a08SharedBuilt.atlasText.trimEnd()}\n\n${a08Spare
          .map((line, i) => (i === a08NameAt ? ` ${line}_unreferenced ` : line))
          .join('\n')}\n`;
  const a08StrayVerdicts =
    a08StrayText === null ? [] : a08PerProfile(a08SharedProbe, a08SharedBuilt, { atlasText: a08StrayText }, ATLAS_EDIT_TWIN);
  const a08StrayProbes = [
    ...(a08NameAt < 0 ? ['no region-name line was found in the last atlas page block, so nothing was mutated'] : []),
    ...a08StrayVerdicts.flatMap(([profile, verdict]) =>
      verdict.startsWith('FAIL') && verdict.includes('has stray whitespace')
        ? []
        : [`--profile ${profile} said ${verdict}, and a region name padded on both sides has to be named by A08`],
    ),
  ];
  const a08StrayHeld = a08StrayProbes.length === 0;
  say(
    'PS90_A_REGION_NAME_WITH_STRAY_WHITESPACE_STILL_MAKES_A08_FIRE_UNDER_EVERY_PROFILE',
    a08StrayHeld,
    probeDetail(
      a08StrayHeld,
      a08StrayProbes,
      a08StrayVerdicts.map(([p, v]) => `${p}: ${v}`).join('; '),
    ),
    'retiring a clause is only honest if what is left can still fail, and A08 had no mutant in this file at all ' +
      'before #574 — it was a gate nobody had seen fire. ⭐ The case also records which clause survived: the ' +
      'attachment-join clauses are unreachable because the loader refuses first, so this is the one A08 still ' +
      'answers for. That A07 names the same defect with a line number is worth knowing and is not this case\'s ' +
      'business — these read A08\'s own failures and nothing else',
  );

  // A rig whose placeholder is simply not its PNG's basename: one skin, no
  // contest, `path` written because R5 says the region name is the basename.
  // This is the shape that shows the retired clause was never about named skins
  // — it refused this too, and this is a spelling §3.4 tells authors to use.
  const a08RenamedProbe = writeProbeRig({
    skins: { default: { ...PROBE_BLOCK_ONLY_SKIN, marker: { marker: { image: 'art_a.png' } } } },
  });
  writeProbePng(join(a08RenamedProbe.dir, 'art_a.png'), 14, 9, [200, 90, 60, 255]);
  const a08RenamedBuilt = a08Compile(a08RenamedProbe);
  const a08RenamedVerdicts = a08PerProfile(a08RenamedProbe, a08RenamedBuilt);
  const a08Family: Array<[string, Array<[ValidateProfile, string]>]> = [
    ['a placeholder two named skins share', a08SharedVerdicts],
    ['a placeholder that is not its PNG basename', a08RenamedVerdicts],
    ['an atlas region name padded with whitespace', a08StrayVerdicts],
  ];
  // ⚠️ The outcome probe is not decoration and it was added because the case
  // failed its own claim: with A08's surviving clause deleted, every artifact
  // here read PASS under every profile and agreement was unanimous, so a case
  // that only compared profiles printed green over a validator that had stopped
  // checking anything. Agreement is worth measuring across a PASS **and** a
  // FAIL, or it is agreement about nothing.
  const a08Outcomes = new Set(a08Family.map(([, verdicts]) => (verdicts[0]?.[1] ?? '(nothing)').split(' ')[0]));
  const a08BlindProbes = [
    ...(a08Outcomes.has('PASS') && a08Outcomes.has('FAIL')
      ? []
      : [
          `the three artifacts produced [${[...a08Outcomes].join(', ')}], and profile agreement is only worth ` +
            'measuring when one of them passes and another fails',
        ]),
    ...a08Family.flatMap(([what, verdicts]) => {
      if (verdicts.length !== VALIDATE_PROFILES.length) {
        return [`${what} was judged by ${verdicts.length} profile(s) and there are ${VALIDATE_PROFILES.length}`];
      }
      const distinct = new Set(verdicts.map(([, verdict]) => verdict));
      return distinct.size === 1 ? [] : [`${what}: ${verdicts.map(([p, v]) => `${p} said ${v}`).join(', but ')}`];
    }),
  ];
  const a08BlindHeld = a08BlindProbes.length === 0;
  say(
    'PS91_A08_SAYS_THE_SAME_THING_UNDER_EVERY_PROFILE_ON_A_RIG_THAT_PASSES_AND_ONE_THAT_FAILS',
    a08BlindHeld,
    probeDetail(
      a08BlindHeld,
      a08BlindProbes,
      a08Family.map(([what, verdicts]) => `${what}: ${verdicts[0]?.[1] ?? '(nothing)'} under all of them`).join('; '),
    ),
    'this is the retirement stated as a property rather than as an absence, and it is two-sided on purpose: one ' +
      'of the three artifacts FAILS A08 and it has to fail identically everywhere, so a clause re-gated on ' +
      '`profile` cannot hide in either direction. ⚠️ The second half was learned the hard way rather than ' +
      'designed: stated as profile agreement ALONE it printed green under a validator whose A08 body had been ' +
      'emptied, because unanimous silence is unanimous. So the outcomes are asserted before the agreement is',
  );

  // --- issue #589: the two clauses no input could reach ---------------------
  //
  // 🚨 The comment `PS90` stands on was a measurement and it was also a defect
  // report: two of A08's three clauses were preempted by the loader, so *the
  // assertion named after the join could only ever fire when the join was
  // fine*. Reproduced on `examples/spineboy`, three weakenings × both profiles,
  // before the repair — every one printed `A00 FAIL threw: Region not found in
  // atlas: …` and `A08 SKIP the round trip did not produce a skeleton to
  // measure`. ⚠️ The card predicted `A08 = did not run`; #568's sweep had
  // already turned that absence into a SKIP row, which is the same body not
  // running and a different thing to read.
  //
  // A08 now performs the join on the RAW file, so the three cases below are the
  // two clauses firing by name plus the agreement that makes them safe. What
  // they are worth turns on one thing the loader cannot do: its message is
  // `Region not found in atlas: <path> (attachment: <name>)`, where `<name>` is
  // the attachment's name and never the placeholder or the skin, and where a
  // padded path prints unquoted — `…atlas:  marker  (attachment: marker)` — so
  // the defect is invisible in the only sentence that mentioned it.
  const a08A00 = 'A00_ROUNDTRIP_PARSE';
  // ⚠️ The rig these cases weaken STATES a name on every named-skin entry. Until
  // issue #796 PS89's rig served, because rigc composed `<skin>/<placeholder>`
  // on it; nothing is composed any more, so the three-different-strings entry
  // these cases need is one the spec writes — `<skin>-art` over the `path` its
  // image derives — and the probe states it rather than inheriting it.
  const a08NamedProbe = threeSkinDirs(false);
  {
    const spec = JSON.parse(readFileSync(a08NamedProbe.rigPath, 'utf8')) as {
      skins: Record<string, Record<string, Record<string, Record<string, unknown>>>>;
    };
    for (const [skin, table] of Object.entries(spec.skins)) {
      if (skin === 'default') continue;
      for (const perSlot of Object.values(table)) for (const att of Object.values(perSlot)) att.name = `${skin}-art`;
    }
    writeFileSync(a08NamedProbe.rigPath, `${JSON.stringify(spec, null, 2)}\n`);
  }
  const a08NamedBuilt = a08Compile(a08NamedProbe);
  /** The same four texts judged by every profile, as whole reports. */
  const a08ReportsFor = (
    texts: { skeletonText?: string; atlasText?: string },
    twin?: ModelTwin,
  ): Array<[ValidateProfile, ReturnType<typeof validate>]> =>
    VALIDATE_PROFILES.map((profile): [ValidateProfile, ReturnType<typeof validate>] => [
      profile,
      validate({
        skeletonText: texts.skeletonText ?? a08NamedBuilt.skeletonText,
        atlasText: texts.atlasText ?? a08NamedBuilt.atlasText,
        atlasDir: a08NamedProbe.outDir,
        declaredDurations: a08NamedBuilt.declaredDurations,
        modelText: threadedModel(a08NamedBuilt, a08NamedBuilt.atlasText),
        rig: a08NamedBuilt.rig,
        profile,
      }, twin),
    ]);
  /** Which of the four lists an assertion appears in — #568's row, read back. */
  const a08RowsOf = (report: ReturnType<typeof validate>, name: string): string[] => {
    const where: string[] = [];
    if (report.passed.includes(name)) where.push('PASS');
    if (report.failures.some((f) => f.assertion === name)) where.push('FAIL');
    if (report.skipped.some((s) => s.assertion === name)) where.push('SKIP');
    if (report.profileSkipped.some((p) => p.assertion === name)) where.push('PROF');
    return where;
  };
  const a08Said = (report: ReturnType<typeof validate>, name: string): string[] =>
    report.failures.filter((f) => f.assertion === name).map((f) => f.detail);
  /**
   * The entry to weaken, found by its SHAPE rather than by its name: an emitted
   * attachment whose placeholder, whose `name` and whose `path` are three
   * DIFFERENT strings. A fixture where any two of them coincide would let a
   * message naming one of them pass for a message naming all three, which is
   * the defect the card names beside the reachability one.
   */
  const a08Target = ((): { skin: string; slot: string; placeholder: string; name: string; path: string } | null => {
    const skel = JSON.parse(a08NamedBuilt.skeletonText) as { skins: EmittedSkin[] };
    for (const skin of skel.skins) {
      for (const [slot, entries] of Object.entries(skin.attachments)) {
        for (const [placeholder, att] of Object.entries(entries)) {
          const { name, path } = att;
          if (typeof name !== 'string' || typeof path !== 'string') continue;
          if (name === placeholder || path === placeholder || path === name) continue;
          return { skin: skin.name, slot, placeholder, name, path };
        }
      }
    }
    return null;
  })();
  /** That one entry's `path` rewritten, and nothing else in the file touched. */
  const a08Repath = (path: string): string => {
    const skel = JSON.parse(a08NamedBuilt.skeletonText) as { skins: EmittedSkin[] };
    for (const skin of skel.skins) {
      if (a08Target === null || skin.name !== a08Target.skin) continue;
      skin.attachments[a08Target.slot][a08Target.placeholder].path = path;
    }
    return `${JSON.stringify(skel, null, 2)}\n`;
  };
  /** The atlas with one region name padded on both sides — `PS90`'s edit, aimed. */
  const a08PadRegion = (region: string): string =>
    `${a08NamedBuilt.atlasText
      .trimEnd()
      .split('\n')
      .map((line) => (line === region ? ` ${line} ` : line))
      .join('\n')}\n`;

  const a08MissPath = a08Target === null ? '' : `${a08Target.path}_no_such_region`;
  const a08MissReports =
    a08Target === null ? [] : a08ReportsFor({ skeletonText: a08Repath(a08MissPath) }, docRepathTwin(a08Target.skin, a08Target.slot, a08Target.placeholder, a08MissPath));
  const a08MissProbes = [
    ...(a08Target === null
      ? ['no emitted attachment has a placeholder, a name and a path that are three different strings']
      : []),
    ...a08MissReports.flatMap(([profile, report]) => {
      const out: string[] = [];
      const said = a08Said(report, a08);
      const whole = said.filter(
        (detail) =>
          detail.includes(`skin "${a08Target?.skin}"`) &&
          detail.includes(`placeholder "${a08Target?.placeholder}"`) &&
          detail.includes(`attachment "${a08Target?.name}"`) &&
          detail.includes(`"${a08MissPath}"`),
      );
      if (whole.length !== 1) {
        out.push(
          `--profile ${profile}: A08 is [${a08RowsOf(report, a08).join(', ') || 'in no list'}] and says [${
            said.join(' | ') || 'nothing'
          }] — one sentence naming the skin, the placeholder, the attachment and the path is what this asks for`,
        );
      }
      const parse = a08Said(report, a08A00);
      if (a08RowsOf(report, a08A00).join(',') !== 'FAIL') {
        out.push(`--profile ${profile}: A00 is [${a08RowsOf(report, a08A00).join(', ') || 'in no list'}]`);
      } else if (!parse.every((detail) => detail.includes(a08) && !detail.includes(a08MissPath))) {
        out.push(`--profile ${profile}: A00 says [${parse.join(' | ')}], which restates the miss instead of deferring`);
      }
      const rowless = ASSERTION_NAMES.filter((name) => a08RowsOf(report, name).length !== 1);
      if (rowless.length > 0) out.push(`--profile ${profile}: ${rowless.length} assertion(s) without exactly one row`);
      return out;
    }),
  ];
  const a08MissHeld = a08MissProbes.length === 0;
  say(
    'PS125_A_PATH_NAMING_NO_REGION_IS_REFUSED_BY_A08_AND_A00_DEFERS_TO_IT',
    a08MissHeld,
    probeDetail(
      a08MissHeld,
      a08MissProbes,
      a08MissReports.length === 0
        ? 'nothing was weakened'
        : `${a08Said(a08MissReports[0][1], a08).join(' | ')} — and A00 says ${
            a08Said(a08MissReports[0][1], a08A00).join(' | ') || 'nothing'
          }`,
    ),
    'this clause was unreachable for A08\'s whole life: the loader threw first and the report named the file that ' +
      'did not load rather than the attachment that broke it. ⚠️ The A00 half is the one that can rot — if A00 ' +
      'went back to restating the throw, the first probe would still be green and a reader would meet one fact ' +
      'twice, in the weaker words second. The row count is the third side: deferring must not cost any assertion ' +
      'its row (issue #568)',
  );

  // The other unreachable clause, and it is the one that can be measured with
  // the round trip GREEN — which is why the second half below exists. A padded
  // path against a padded region resolves, so nothing throws, and A08 is then
  // the only thing in the gate with an opinion about it.
  const a08PadPath = a08Target === null ? '' : ` ${a08Target.path} `;
  const a08StrayPathReports =
    a08Target === null ? [] : a08ReportsFor({ skeletonText: a08Repath(a08PadPath) }, docRepathTwin(a08Target.skin, a08Target.slot, a08Target.placeholder, a08PadPath));
  const a08BothPaddedReports =
    a08Target === null
      ? []
      : a08ReportsFor(
          { skeletonText: a08Repath(a08PadPath), atlasText: a08PadRegion(a08Target.path) },
          docRepathTwin(a08Target.skin, a08Target.slot, a08Target.placeholder, a08PadPath, true),
        );
  const a08StrayPathProbes = [
    ...(a08Target === null ? ['there is no attachment to pad'] : []),
    ...a08StrayPathReports.flatMap(([profile, report]) => {
      const said = a08Said(report, a08);
      const out: string[] = [];
      if (!said.some((detail) => detail.includes('stray whitespace') && detail.includes(JSON.stringify(a08PadPath)))) {
        out.push(
          `--profile ${profile}: A08 is [${a08RowsOf(report, a08).join(', ') || 'in no list'}] and says [${
            said.join(' | ') || 'nothing'
          }] — the padding has to be QUOTED or the message hides what it is reporting`,
        );
      }
      if (!a08Said(report, a08A00).every((detail) => detail.includes(a08) && !detail.includes(a08PadPath))) {
        out.push(`--profile ${profile}: A00 says [${a08Said(report, a08A00).join(' | ')}]`);
      }
      return out;
    }),
    ...a08BothPaddedReports.flatMap(([profile, report]) => {
      const out: string[] = [];
      if (!report.passed.includes(a08A00)) {
        out.push(
          `--profile ${profile}: with the region padded to match, the round trip is [${
            a08RowsOf(report, a08A00).join(', ') || 'in no list'
          }] — this half is only worth anything while it LOADS`,
        );
      }
      if (!a08Said(report, a08).some((detail) => detail.includes('stray whitespace'))) {
        out.push(`--profile ${profile}: the file loads and A08 is [${a08RowsOf(report, a08).join(', ')}] about it`);
      }
      return out;
    }),
  ];
  const a08StrayPathHeld = a08StrayPathProbes.length === 0;
  say(
    'PS126_A_PATH_WITH_STRAY_WHITESPACE_IS_NAMED_BY_A08_WITH_THE_PADDING_SHOWN',
    a08StrayPathHeld,
    probeDetail(
      a08StrayPathHeld,
      a08StrayPathProbes,
      a08StrayPathReports.length === 0
        ? 'nothing was padded'
        : `padded alone: ${a08Said(a08StrayPathReports[0][1], a08).join(' | ')}; padded on both sides of the join, ` +
          `A00 ${a08BothPaddedReports[0]?.[1].passed.includes(a08A00) ? 'PASSES' : 'does not pass'} and A08 still fires`,
    ),
    'the loader prints a path unquoted, so ` marker ` and `marker` read the same in the only sentence that used to ' +
      'mention either — a defect a reader cannot see is the silence this tool converts. ⭐ The second half is the ' +
      'load-bearing one: with the atlas region padded to match, nothing throws at all, and an A08 that had merely ' +
      'been moved in front of a failure it did not understand would have nothing to say here',
  );

  // --- the join is the loader's own join, measured against it ---------------
  //
  // 🚨 A08 now holds a SECOND implementation of a resolution `spine-core`
  // performs, and this tree's standing judgment about a second opinion on
  // somebody else's format is `PKR01`'s: measure it against the runtime that
  // owns it. The cost of being wrong here is worse than the silence #589
  // removed — a mis-derived lookup would refuse correct foreign data BY NAME,
  // which is the one thing an authoring agent has no way to argue with.
  class RecordingAtlasLoader extends AtlasAttachmentLoader {
    readonly asked: string[] = [];
    protected findRegion(name: string, path: string): TextureAtlasRegion | null {
      this.asked.push(path);
      return super.findRegion(name, path);
    }
  }
  /** Every candidate here whose round trip succeeds, so the recording is complete. */
  const a08JoinCandidates: Array<[string, string, string]> = [
    ['the shared-placeholder probe', a08NamedBuilt.skeletonText, a08NamedBuilt.atlasText],
    ['the renamed-placeholder probe', a08RenamedBuilt.skeletonText, a08RenamedBuilt.atlasText],
  ];
  const a08CorpusDir = resolve(ROOT, 'examples');
  if (existsSync(a08CorpusDir)) {
    for (const example of readdirSync(a08CorpusDir).sort()) {
      const exportDir = join(a08CorpusDir, example, 'export');
      if (!existsSync(exportDir)) continue;
      const files = readdirSync(exportDir).sort();
      // Every (skeleton, atlas) pair in the directory, because no naming
      // convention pairs them and a wrong pair simply does not load — which is
      // the filter below, rather than a guess written here.
      for (const skeleton of files.filter((f) => f.endsWith('.json'))) {
        for (const atlas of files.filter((f) => f.endsWith('.atlas'))) {
          a08JoinCandidates.push([
            `${example}/${skeleton} × ${atlas}`,
            readFileSync(join(exportDir, skeleton), 'utf8'),
            readFileSync(join(exportDir, atlas), 'utf8'),
          ]);
        }
      }
    }
  }
  let a08JoinsMeasured = 0;
  let a08LookupsMeasured = 0;
  const a08JoinProbes = a08JoinCandidates.flatMap(([label, skeletonText, atlasText]) => {
    const loader = new RecordingAtlasLoader(new TextureAtlas(atlasText));
    try {
      new SkeletonJson(loader).readSkeletonData(JSON.parse(skeletonText));
    } catch {
      return []; // not a pair; the recording stops at the first miss and proves nothing
    }
    const joins = attachmentRegionJoins(JSON.parse(skeletonText));
    const unguessed = joins.filter((j) => j.lookups === null);
    const predicted = joins.flatMap((j) => j.lookups ?? []);
    a08JoinsMeasured++;
    a08LookupsMeasured += predicted.length;
    if (unguessed.length > 0) {
      return [`${label}: ${unguessed.length} entr(ies) the walk declined to predict, so the lists cannot be compared`];
    }
    if (JSON.stringify(predicted) === JSON.stringify(loader.asked)) return [];
    const first = predicted.findIndex((p, i) => p !== loader.asked[i]);
    return [
      `${label}: A08 predicts ${predicted.length} lookup(s) and the loader asked for ${loader.asked.length}` +
        (first < 0 ? '' : `, first differing at ${first}: ${JSON.stringify(predicted[first])} vs ${JSON.stringify(loader.asked[first])}`),
    ];
  });
  // The `sequence` arithmetic against the class that owns it. Nothing in
  // `examples/` declares a sequence (measured: 0 occurrences in all twelve
  // exports), so without this the branch that keeps A08 off sequence data would
  // ship unmeasured — and a wrong one refuses a correct editor export by name.
  interface SequenceDecl {
    count?: number;
    start?: number;
    digits?: number;
  }
  const a08SequenceTable: Array<[SequenceDecl | undefined, string, string[]]> = [
    [undefined, 'art', ['art']],
    [{ count: 3 }, 'art', ['art1', 'art2', 'art3']],
    [{ count: 2, start: 0 }, 'art', ['art0', 'art1']],
    [{ count: 2, start: 9, digits: 3 }, 'art', ['art009', 'art010']],
    [{}, 'art', []],
  ];
  const a08SequenceProbes = a08SequenceTable.flatMap(([sequence, base, expected]) => {
    const raw = {
      skins: [{ name: 'default', attachments: { slot: { placeholder: { path: base, ...(sequence ? { sequence } : {}) } } } }],
    };
    const predicted = attachmentRegionJoins(raw)[0]?.lookups ?? null;
    // What the runtime does with the same declaration, read off `Sequence`
    // rather than restated: `readSequence` turns an absent map into
    // `new Sequence(1, false)` and a present one into `new Sequence(count ?? 0,
    // true)` with `start`/`digits` assigned after.
    const runtime = ((): string[] => {
      if (sequence === undefined) return [base];
      const seq = new Sequence(sequence.count ?? 0, true);
      seq.start = sequence.start ?? 1;
      seq.digits = sequence.digits ?? 0;
      // ⚠️ `new Sequence(n, …)` allocates `new Array(n)`, whose holes `.map`
      // skips — the first spelling of this line read back `[null, null, null]`
      // and the stated row is what caught it. Index the length instead.
      return Array.from({ length: seq.regions.length }, (_, i) => seq.getPath(base, i));
    })();
    const out: string[] = [];
    if (JSON.stringify(runtime) !== JSON.stringify(expected)) {
      out.push(`${JSON.stringify(sequence)}: the runtime produced ${JSON.stringify(runtime)}, and this row states ${JSON.stringify(expected)}`);
    }
    if (JSON.stringify(predicted) !== JSON.stringify(runtime)) {
      out.push(`${JSON.stringify(sequence)}: A08 predicts ${JSON.stringify(predicted)} and the runtime asks ${JSON.stringify(runtime)}`);
    }
    return out;
  });
  const a08JoinHeld = a08JoinProbes.length === 0 && a08SequenceProbes.length === 0 && a08JoinsMeasured >= 2;
  say(
    'PS127_THE_JOIN_A08_DERIVES_IS_THE_ONE_THE_LOADER_PERFORMS',
    a08JoinHeld,
    probeDetail(
      a08JoinHeld,
      [
        ...a08JoinProbes,
        ...a08SequenceProbes,
        ...(a08JoinsMeasured >= 2 ? [] : [`only ${a08JoinsMeasured} candidate(s) loaded, so this compared almost nothing`]),
      ],
      `${a08LookupsMeasured} lookup(s) over ${a08JoinsMeasured} candidate(s) that load — the paths A08 derives from ` +
        'the raw file are the paths `AtlasAttachmentLoader.findRegion` asked for, in order; and five sequence ' +
        'declarations agree with `Sequence.getPath` itself',
    ),
    'A08 refuses foreign data by name now, so its walk has to BE the parser\'s and not merely resemble it — ' +
      '`findRegion` is overridden to record what it was asked for, which is the one reading neither side can fake. ' +
      '⚠️ A pair whose round trip throws is dropped rather than counted: the recording stops at the first miss, so ' +
      'a truncated list would agree with a truncated prediction for the wrong reason, and the floor on how many ' +
      'candidates loaded is what stops that dropping everything',
  );
  // 🚨 The floor above is met by the two probes written just here, so an absent
  // corpus takes this case from twelve editor exports down to rigc's own art and
  // still prints PASS — measured at 195 lookups over 14 candidates with
  // `examples/` on disk and 6 over 2 without it, the same verdict both times
  // (issue #617). Every other suite that reads the corpus says so out loud; this
  // one did not, and the header's stale count was only the symptom of it. A
  // detail line rather than a verdict, because the case is not vacuous without
  // the corpus — it measured less, and the run has to say which.
  if (!existsSync(a08CorpusDir)) {
    console.log(
      `          ⚠️ This is a HOLE in this run, not a pass — \`examples/\` is absent, so the join above was ` +
        `measured over the ${a08JoinsMeasured} candidate(s) this file wrote and not one skeleton the editor did.`,
    );
  }

  // --- issue #577: the attachment `type` a spec may say, and the `path` it gets
  //
  // Both halves of that card are the same shape — a refusal that names somebody
  // else's fault — and neither was the shape the card predicted, so the two
  // cases below measure what the tree does rather than what it was said to do.
  //
  // 🚨 The fixture uses `marker.png` under a placeholder called `plate`, so
  // "the PNG's basename differs from the placeholder" needs no third PNG: the
  // region is `marker` and the placeholder is not.
  const OFF_NAME = 'plate';
  const SQUARE = {
    uvs: [0, 0, 1, 0, 1, 1, 0, 1],
    triangles: [0, 1, 2, 0, 2, 3],
    vertices: [0, 0, 6, 0, 6, 6, 0, 6],
    hull: 4,
  };
  interface AttachmentBuild {
    /** The `path` the emit wrote for that attachment — `undefined` where it wrote none. */
    path: string | undefined;
    failures: string[];
    passed: string[];
  }
  /**
   * The probe rig with ONE attachment under `placeholder` on slot `marker`,
   * compiled and gated: what it emitted, or the message it was refused with.
   *
   * The slot's setup attachment is rewritten to the placeholder, because the
   * base probe's is `marker` and a setup pose naming an attachment the slot does
   * not have is a different refusal that would arrive first.
   */
  const attachmentBuild = (placeholder: string, att: Record<string, unknown>): AttachmentBuild | string => {
    const probe = writeProbeRig({
      slots: [
        { name: 'block', bone: 'block', attachment: 'block' },
        { name: 'marker', bone: 'block', attachment: placeholder },
      ],
      skins: { default: { block: { block: { image: 'block.png' } }, marker: { [placeholder]: att } } },
    });
    const motionPath = join(probe.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    try {
      const built = compile({
        rigPath: probe.rigPath,
        motionPath,
        outDir: probe.outDir,
        imagesDir: probe.dir,
      });
      const report = validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: probe.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      });
      const skins = (JSON.parse(built.skeletonText) as { skins: EmittedSkin[] }).skins;
      return {
        path: skins[0].attachments.marker[placeholder].path,
        failures: report.failures.map((f) => `${f.assertion}: ${f.detail}`),
        passed: report.passed,
      };
    } catch (err) {
      return err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }
  };
  /** The same, reduced to the refusal — or the word for "it went through". */
  const typeRefusal = (type: unknown): string => {
    const out = attachmentBuild('marker', { type, image: 'marker.png' });
    return typeof out === 'string' ? out : '(compiled)';
  };
  /**
   * A refusal with its `where` prefix off and a bound on its length.
   *
   * ⚠️ It is a prefix rather than a slice between two markers, because a marker
   * the message does not carry slices to nothing — which is what these two cases
   * printed on the run that proved they fire: `("", "")`, a detail saying only
   * that the clause it reports failed.
   */
  const gist = (message: string): string => {
    const body = message.replace(/^.*?attachment "[^"]*": /, '');
    return body.length > 160 ? `${body.slice(0, 160)}…` : body;
  };

  // ⚠️ `linkedmesh` is no longer a DEFERRED type (issue #691), so the map below
  // — which states no `source` — is refused as the construct it is trying to be
  // rather than as one rigc will not write. That is the transition this clause
  // records: the type string is still refused by its own name, and the sentence
  // it is refused with is now actionable.
  const linkedByType = typeRefusal('linkedmesh');
  const pointByType = typeRefusal('point');
  const notAType = typeRefusal('sequence');
  const nulledType = typeRefusal(null);
  // `undefined` does not survive `JSON.stringify`, so this is the key ABSENT —
  // the parser's own default, and the clause that keeps the case from being a
  // rule against writing attachments at all.
  const absentType = typeRefusal(undefined);
  const deferred = [pointByType];
  say(
    'PS98_EACH_ATTACHMENT_TYPE_A_SPEC_CAN_SAY_IS_REFUSED_UNDER_ITS_OWN_NAME',
    deferred.every((m) => m.includes('rigc does not emit it yet') && m.includes('docs/SPEC_COVERAGE.md part 1-6')) &&
      linkedByType.includes('a linked mesh needs "source"') &&
      !linkedByType.includes('rigc does not emit it yet') &&
      pointByType.includes('"x", "y", "rotation"') &&
      notAType.includes('is not one of the 7 the Spine 4.3 format defines') &&
      // The false promise, and the reason the two refusals are two: `sequence`
      // is not a name the format has, so "rigc does not emit it yet" would be
      // promising work on a spelling that is simply wrong.
      !notAType.includes('rigc does not emit it yet') &&
      nulledType.includes('is not a name') &&
      nulledType.includes('dropped from the skeleton without a word') &&
      absentType === '(compiled)',
    `linkedmesh (emitted since #691, and this map states no source) — ${gist(linkedByType)}; ` +
      `point — ${gist(pointByType)}; sequence — ${gist(notAType)}; ` +
      `\`"type": null\` — ${gist(nulledType)}; and with the key left out, ` +
      `${absentType === '(compiled)' ? 'the attachment still reads as a region and builds' : `it was refused: ${gist(absentType)}`}`,
    'the parser has no default branch — an unrecognised `type` returns null and the attachment vanishes ' +
      '(`SkeletonJson.ts:653`) — so every spelling has to be refused HERE. ⚠️ `"type": null` was the one real ' +
      'fall-through: `att.type ?? "region"` read it as a region and compiled one, while `getValue(map, "type", ' +
      '"region")` takes the default only when the key is MISSING, so the parser would have dropped it. Measured ' +
      'before the repair: `{"type": null, "image": "marker.png"}` gated green, and the same map with no size was ' +
      'refused as *a region needs width and height* — which is the message issue #577 quoted and read as a ' +
      '`linkedmesh` fault. `"type": "linkedmesh"` was refused by that name throughout, and since #691 it is ' +
      'refused by that name for a reason an author can act on: the map states no `source`, which is the key that ' +
      'makes a mesh linked',
  );

  const meshOffName = attachmentBuild(OFF_NAME, { type: 'mesh', image: 'marker.png', ...SQUARE });
  const regionOffName = attachmentBuild(OFF_NAME, { image: 'marker.png' });
  const meshOnName = attachmentBuild('marker', { type: 'mesh', image: 'marker.png', ...SQUARE });
  const regionOnName = attachmentBuild('marker', { image: 'marker.png' });
  const pathCases: Array<[string, AttachmentBuild | string]> = [
    [`mesh under "${OFF_NAME}"`, meshOffName],
    [`region under "${OFF_NAME}"`, regionOffName],
    ['mesh under "marker"', meshOnName],
    ['region under "marker"', regionOnName],
  ];
  const offName = [meshOffName, regionOffName];
  const onName = [meshOnName, regionOnName];
  const built = pathCases.filter(([, b]) => typeof b !== 'string');
  say(
    'PS99_A_MESH_AND_A_REGION_DERIVE_PATH_FROM_IMAGE_BY_ONE_RULE',
    built.length === pathCases.length &&
      offName.every((b) => typeof b !== 'string' && b.path === 'marker') &&
      // The half that keeps this from being "always write a path": the same two
      // attachments under the placeholder their PNG is named after write none.
      onName.every((b) => typeof b !== 'string' && b.path === undefined) &&
      pathCases.every(([, b]) => typeof b !== 'string' && b.failures.length === 0 && b.passed.includes('A00_ROUNDTRIP_PARSE')),
    pathCases
      .map(([what, b]) =>
        typeof b === 'string'
          ? `${what} was REFUSED: ${b}`
          : `${what} emits path ${JSON.stringify(b.path)} and gates ${b.failures.length === 0 ? 'green' : `RED: ${b.failures.join('; ')}`}` +
            `${b.passed.includes('A00_ROUNDTRIP_PARSE') ? '' : ' (A00_ROUNDTRIP_PARSE did not run)'}`,
      )
      .join('; ') + ` — the PNG is marker.png in all four, so "marker" is the region and "${OFF_NAME}" is not`,
    'the parser resolves a texture by `path` and `path` defaults to the NAME, not to the placeholder ' +
      '(`SkeletonJson.ts:541` for a region, `:570` for a mesh — one line each, the same rule). Until #577 a ' +
      'region derived it and an authored mesh did not, so `image: hair_short.png` under placeholder `hair` built ' +
      'and then failed `A00_ROUNDTRIP_PARSE: threw: Region not found in atlas: hair`. `docs/AUTHORING.md` §3.4 ' +
      'had documented the derivation for both kinds the whole time, and two of the five emit sites — the ' +
      '`contour` and `grid` generators — already did it, one of them under a comment reading "Same rule a region ' +
      'attachment follows". So this is the tree agreeing with itself, not a new convention',
  );

  // `source` beside the geometry the same map states: two readings, one file.
  // The geometry is what makes it refusable at all now that a link compiles —
  // `SQUARE` is exactly what a link may not carry.
  const sourcedMesh = attachmentBuild('marker', { type: 'mesh', image: 'marker.png', source: 'block', skin: 'default', ...SQUARE });
  // The probe's `block` slot holds a REGION, so this one resolves its name and
  // then finds the wrong kind of thing — which is the clause proving `source`
  // was resolved at all rather than merely tolerated.
  const linkedMesh = attachmentBuild('marker', { type: 'mesh', image: 'marker.png', source: 'block', slot: 'block' });
  const plainMesh = attachmentBuild('marker', { type: 'mesh', image: 'marker.png', ...SQUARE });
  say(
    'PS100_A_MESH_CARRYING_SOURCE_IS_READ_AS_THE_LINKED_MESH_IT_IS',
    typeof sourcedMesh === 'string' &&
      sourcedMesh.includes('a linked mesh states') &&
      sourcedMesh.includes('has no geometry of its own') &&
      // The message it must NOT be any more: an unknown-key fault whose remedy
      // is to delete `source`, which is the key that makes it a linked mesh.
      !sourcedMesh.includes('keys this compiler does not read') &&
      // …nor the deferral it was until #691, which told an author to stop.
      !sourcedMesh.includes('rigc does not emit it yet') &&
      typeof linkedMesh === 'string' &&
      linkedMesh.includes('which is a "region" attachment and not a mesh') &&
      typeof plainMesh !== 'string' &&
      plainMesh.failures.length === 0,
    typeof sourcedMesh !== 'string'
      ? 'a mesh carrying `source` AND geometry compiled, and the parser reads the geometry off neither'
      : `refused with: ${gist(sourcedMesh)}` +
        `; the same map without the geometry, whose \`source\` names this probe's region, ${typeof linkedMesh === 'string' ? gist(linkedMesh) : 'COMPILED — the name was not resolved'}` +
        `; the same mesh with \`source\` removed ${typeof plainMesh === 'string' ? `was ALSO refused: ${gist(plainMesh)}` : 'builds and gates green'}`,
    '`type: "mesh"` and `type: "linkedmesh"` share ONE parser branch and the `source` key is what decides between ' +
      'them (`SkeletonJson.ts:568-569`, `:582`; docs/SPEC_COVERAGE.md part 1-6 says so outright). So a mesh ' +
      'carrying `source` is a linked mesh whatever its `type` says. It was refused as *2 keys this compiler does ' +
      'not read: "source", "skin" … fix the spelling or remove it* — and removing `source` is precisely what ' +
      'unmakes the linked mesh, so the remedy sentence destroyed the construct (#577); then as a deferral, which ' +
      'named the construct and still told the author to stop (#691). Three readings of one map: the geometry ' +
      'sentence says it was read as a LINK, the "not a mesh" sentence says its `source` was resolved by name and ' +
      'not merely tolerated, and the mesh with `source` removed is the positive control — without it this would ' +
      'be a rule against meshes',
  );

  // --- the INTERIOR of the two-value space (issue #399) ---------------------
  //
  // ⭐ `PS25` above poses at ONE sample and varies the CONFIGURATION, which is
  // what settles the rule — erasure against sum, decided by the constraints-array
  // order and the later slider's flag. `gallery/look` reads its two dials at
  // their extremes, which is four corners. Neither reaches the claim a parameter
  // face actually rests on: that every point BETWEEN them is the arithmetic
  // AUTHORING §3.5.2 states. Issue #399 asked for the grid and nothing here had
  // swept one, so the linearity of the interior stood on the runtime's formula
  // rather than on a measurement taken in this repository.
  //
  // The arithmetic, in full, because the whole of these four controls is a
  // comparison against it:
  //
  //     time_i     = max(0, to_i + (value_i - from_i) x scale_i)   §3.5.2's map
  //     contrib_i  = amplitude_i x min(1, time_i / duration)       a LINEAR 2-key ramp
  //     posed      = setup + SUM_i  mix_i x contrib_i              every slider additive
  //
  // 🔒 The prediction is closed form and reads nothing the runtime produced: the
  // amplitudes are the fixture's own keys, the mapping is the rig spec's own
  // fields, and the setup is the emitted skeleton's. A prediction taken by
  // applying the same animation through spine-core would be the gate agreeing
  // with itself, which is the one shape this file refuses.
  //
  // 📐 **The grid, and why this density.** Nine readings of the yaw dial and
  // eleven of the pitch — 99 cells — at even steps from the bottom of each dial
  // to the top, so each axis carries its two endpoints, its neutral, and seven
  // and nine points strictly inside. Issue #399 asks for 5x5 interior plus the
  // four corners and the two axes: the shorter axis meets that and the longer one
  // exceeds it. The two are deliberately DIFFERENT lengths over different spans,
  // so no cell's pair of times repeats another's and a mapping applied to the
  // wrong dial moves a number in every cell rather than in some. ⭐ The samples
  // are derived from each dial's own mapping rather than written out, so a
  // fixture whose `scale` moves re-derives its grid instead of sweeping past the
  // end of its own animation.
  //
  // ⚠️ **The interior is where the measurement lives, and `PS129` is why.**
  // Measured there: the format's default on the later slider is caught by two of
  // the four corners and invisible at the other two, and an `ease` on one
  // animation is caught by NONE of them — a bezier between two keys meets the
  // chord at both ends, so an axis read only at its extremes cannot see what it
  // does to everything between.
  interface SliderDial {
    from: number;
    to: number;
    scale: number;
  }
  /** Both fixture animations are one second long, which is what makes `time` and `t` the same number. */
  const GRID_DURATION = 1;
  /** Each its own float's shortest name, so the file states it exactly: `PS131` is where a `scale` that is not takes its own measurement. */
  const GRID_YAW: SliderDial = { from: -50, to: 0, scale: 0.01 };
  const GRID_PITCH: SliderDial = { from: -25, to: 0, scale: 0.02 };
  /** The two ramps the two sliders apply — rotation and translation, so no claim below is one property's. */
  const GRID_YAW_ROTATE = 30;
  const GRID_YAW_X = 12;
  const GRID_PITCH_ROTATE = 75;
  const GRID_PITCH_X = -20;
  const GRID_EASE = 'lateBloom';

  /** The dial reading that maps to the END of the animation, from the mapping and nowhere else. */
  const dialTop = (dial: SliderDial): number => dial.from + (GRID_DURATION - dial.to) / dial.scale;
  /** `steps + 1` readings from the bottom of the dial to the top, both endpoints included. */
  const dialSamples = (dial: SliderDial, steps: number): number[] =>
    Array.from({ length: steps + 1 }, (_, i) => dial.from + ((dialTop(dial) - dial.from) * i) / steps);
  const GRID_YAWS = dialSamples(GRID_YAW, 8);
  const GRID_PITCHES = dialSamples(GRID_PITCH, 10);

  const gridRamp = (rotate: number, x: number, ease?: string): Record<string, unknown> => {
    const first = ease === undefined ? {} : { ease };
    return {
      duration: GRID_DURATION,
      loop: false,
      tracks: [
        { bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0], ...first }, { t: GRID_DURATION, v: [rotate] }] },
        { bone: 'flag', property: 'translate', keys: [{ t: 0, v: [0, 0], ...first }, { t: GRID_DURATION, v: [x, 0] }] },
      ],
    };
  };
  /** The motion spec both dials read. `yawEase` is `PS129`'s second plant and nothing else touches it. */
  const gridMotion = (yawEase?: string): Record<string, unknown> => ({
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: { [GRID_EASE]: [0.9, 0, 1, 0.35] },
    animations: {
      'yaw-pose': gridRamp(GRID_YAW_ROTATE, GRID_YAW_X, yawEase),
      'pitch-pose': gridRamp(GRID_PITCH_ROTATE, GRID_PITCH_X),
    },
  });
  const gridSlider = (
    name: string,
    animation: string,
    bone: string,
    dial: SliderDial,
    patch: Record<string, unknown>,
  ): Record<string, unknown> => ({ name, type: 'slider', animation, bone, property: 'rotate', local: true, additive: true, ...dial, ...patch });
  /** The pair, in constraints order, with whatever each case is about patched over each one. */
  const gridPair = (
    yawPatch: Record<string, unknown> = {},
    pitchPatch: Record<string, unknown> = {},
    yawDial: SliderDial = GRID_YAW,
  ): Array<Record<string, unknown>> => [
    gridSlider('yaw', 'yaw-pose', 'yaw-dial', yawDial, yawPatch),
    gridSlider('pitch', 'pitch-pose', 'pitch-dial', GRID_PITCH, pitchPatch),
  ];
  const gridBuild = (constraints: Array<Record<string, unknown>>, yawEase?: string): SkeletonData =>
    timelinePosable(sliderPairDirs(constraints), gridMotion(yawEase)).data;

  /**
   * Pose by putting the two driving bones at a reading and running the
   * constraints — which is what a consumer holding a value does, and the only
   * way to reach a cell of a GRID: an animation that drives both dials traces a
   * path through the two-value space and can never leave it.
   */
  const posedFlag = (data: SkeletonData, yaw: number, pitch: number): { rotate: number; x: number } => {
    const skeleton = new Skeleton(data);
    skeleton.setupPose();
    skeleton.bones.find((bone) => bone.data.name === 'yaw-dial')!.pose.rotation = yaw;
    skeleton.bones.find((bone) => bone.data.name === 'pitch-dial')!.pose.rotation = pitch;
    skeleton.update(0);
    skeleton.updateWorldTransform(Physics.update);
    const flag = skeleton.bones.find((bone) => bone.data.name === 'flag')!.appliedPose;
    return { rotate: flag.rotation, x: flag.x };
  };

  const dialTime = (value: number, dial: SliderDial): number => Math.max(0, dial.to + (value - dial.from) * dial.scale);
  const gridContribution = (value: number, dial: SliderDial, amplitude: number): number =>
    amplitude * Math.min(1, dialTime(value, dial) / GRID_DURATION);

  interface GridCell {
    yaw: number;
    pitch: number;
    rotate: number;
    x: number;
    wantRotate: number;
    wantX: number;
  }
  interface GridSweep {
    data: SkeletonData;
    yawDial?: SliderDial;
    yaws?: number[];
    yawMix?: number;
    pitchMix?: number;
  }
  const gridSweep = (opts: GridSweep): GridCell[] => {
    const yawDial = opts.yawDial ?? GRID_YAW;
    const yaws = opts.yaws ?? GRID_YAWS;
    const yawMix = opts.yawMix ?? 1;
    const pitchMix = opts.pitchMix ?? 1;
    const setup = opts.data.findBone('flag')!.setupPose;
    const cells: GridCell[] = [];
    for (const yaw of yaws) {
      for (const pitch of GRID_PITCHES) {
        const posed = posedFlag(opts.data, yaw, pitch);
        cells.push({
          yaw,
          pitch,
          rotate: posed.rotate,
          x: posed.x,
          wantRotate:
            setup.rotation +
            yawMix * gridContribution(yaw, yawDial, GRID_YAW_ROTATE) +
            pitchMix * gridContribution(pitch, GRID_PITCH, GRID_PITCH_ROTATE),
          wantX:
            setup.x + yawMix * gridContribution(yaw, yawDial, GRID_YAW_X) + pitchMix * gridContribution(pitch, GRID_PITCH, GRID_PITCH_X),
        });
      }
    }
    return cells;
  };
  const cellError = (cell: GridCell): number =>
    Math.max(Math.abs(cell.rotate - cell.wantRotate), Math.abs(cell.x - cell.wantX));
  const worstCell = (cells: GridCell[]): GridCell =>
    cells.reduce((worst, cell) => (cellError(cell) > cellError(worst) ? cell : worst), cells[0]);
  /** The sentence a FAIL prints: the cell, the value found and the value required, per property. */
  const cellSays = (cell: GridCell): string =>
    `yaw ${cell.yaw.toFixed(3)}° x pitch ${cell.pitch.toFixed(3)}°: flag rotate posed ${cell.rotate.toFixed(6)}° and the ` +
    `arithmetic requires ${cell.wantRotate.toFixed(6)}°; flag x posed ${cell.x.toFixed(6)} and requires ` +
    `${cell.wantX.toFixed(6)} (off by ${cellError(cell).toExponential(3)})`;

  // 🔒 **The two floors, both derived and neither measured.**
  //
  //  * `GRID_EMIT_FLOOR` — rigc emits every number as its float32's shortest
  //    name (issue #716), so an emitted `scale` can sit half a float32 step from
  //    the one the spec states. That moves the slider's time by at most
  //    `(top - from) x half a step` and the pose by that times the ramp's own
  //    rate, and the two sliders add. It is the most the emit can cost an author
  //    who reasons from the numbers they wrote. ⚠️ It was half a unit of the
  //    sixth decimal (5e-7, absolute) while rigc emitted six decimals, which `PS131`'s
  //    name said until #716 renamed it; at `1/90` the float's half step is
  //    4.7e-10, so the bound tightened a thousandfold and still holds.
  //  * `GRID_FLOAT_FLOOR` — float64 noise over the same chain: the largest
  //    magnitude it carries times an op count. A comparison whose tolerance were
  //    the emit floor would pass a rig whose interior was wrong by a thousandth
  //    of a degree, so the cells are held to THIS one and the emit floor is
  //    reported beside them — and driven, by `PS131`, where it is what stands
  //    between the authored mapping and the pose.
  const halfFloatStep = (n: number): number => (n === 0 ? 0 : 2 ** (Math.floor(Math.log2(Math.abs(n))) - 24));
  const gridEmitFloor = (yawDial: SliderDial, yawAmplitude: number, pitchAmplitude: number): number =>
    ((dialTop(yawDial) - yawDial.from) * halfFloatStep(yawDial.scale) * Math.abs(yawAmplitude)) / GRID_DURATION +
    ((dialTop(GRID_PITCH) - GRID_PITCH.from) * halfFloatStep(GRID_PITCH.scale) * Math.abs(pitchAmplitude)) / GRID_DURATION;
  const gridEmitBound = (yawDial: SliderDial): number =>
    Math.max(
      gridEmitFloor(yawDial, GRID_YAW_ROTATE, GRID_PITCH_ROTATE),
      gridEmitFloor(yawDial, GRID_YAW_X, GRID_PITCH_X),
    );
  const GRID_FLOAT_OPS = 8;
  const GRID_FLOAT_FLOOR =
    (Math.abs(GRID_YAW_ROTATE) + Math.abs(GRID_PITCH_ROTATE) + Math.abs(GRID_YAW_X) + Math.abs(GRID_PITCH_X)) *
    Number.EPSILON *
    GRID_FLOAT_OPS;

  const gridGate = gateProbe(sliderPairDirs(gridPair()), gridMotion());
  const gridData = gridBuild(gridPair());
  const gridCells = gridSweep({ data: gridData });
  const gridProbes = [
    ...(gridGate.failures.length === 0 && gridGate.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET')
      ? []
      : [
          'the fixture these four controls sweep does not gate green, so every cell below is a reading of a rig the ' +
            `validator refuses: [${gridGate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]` +
            `${gridGate.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET') ? '' : ' — and A40 did not run on it'}`,
        ]),
    ...gridCells.filter((cell) => cellError(cell) > GRID_FLOAT_FLOOR).map(cellSays),
  ];
  const gridHeld = gridProbes.length === 0;
  say(
    'PS128_TWO_ADDITIVE_SLIDERS_ARE_THE_ARITHMETIC_AT_EVERY_CELL_OF_THE_GRID_AND_NOT_ONLY_AT_ITS_CORNERS',
    gridHeld,
    probeDetail(
      gridHeld,
      gridProbes,
      `${GRID_YAWS.length} x ${GRID_PITCHES.length} = ${gridCells.length} readings of the two dials, each from the ` +
        `bottom of its own mapping to the top (yaw ${GRID_YAWS[0].toFixed(3)}°..${GRID_YAWS[GRID_YAWS.length - 1].toFixed(3)}° ` +
        `at scale ${GRID_YAW.scale}, pitch ${GRID_PITCHES[0].toFixed(3)}°..${GRID_PITCHES[GRID_PITCHES.length - 1].toFixed(3)}° ` +
        `at scale ${GRID_PITCH.scale}): flag rotate and flag x are the closed-form sum at every one of them, worst ` +
        `${cellError(worstCell(gridCells)).toExponential(3)} against a float64 floor of ` +
        `${GRID_FLOAT_FLOOR.toExponential(3)} and a float32 emit bound of ${gridEmitBound(GRID_YAW).toExponential(3)}. ` +
        `The worst cell is ${cellSays(worstCell(gridCells))}`,
      (count) => `${count} of the grid's cells are not the arithmetic:`,
    ),
    'issue #399 turned on ONE measurement and this is it: two sliders posed at a grid of the two values. Every ' +
      'sentence this repository has about composing sliders was taken at a single sample (`PS25`) or at the four ' +
      'corners (`gallery/look`), and a claim about the INTERIOR taken at neither is the runtime\'s formula repeated ' +
      'rather than a thing measured here. The comparison is against arithmetic stated in this file — the map, a ' +
      'linear ramp read at the mapped time, and a sum — so nothing in it can be satisfied by the runtime agreeing ' +
      'with itself; and it covers two property kinds, because a rotation-only claim would not have caught a ' +
      'translation that composed differently',
  );

  // --- the two ways that interior moves, both driven (issue #399) -----------
  //
  // 🚨 The plants break DATA and not the predicate, and they are chosen for what
  // the CORNERS can see, because the corners are what the tree already had:
  //
  //  * the later slider left at the format's own default — `A40`'s subject, and
  //    the shape `PS26` gates from the artifact side. Two of the four corners
  //    still read the arithmetic exactly: at the bottom of the yaw dial the
  //    erased contribution is zero, so erasing it is invisible.
  //  * an `ease` on the first slider's own animation, which leaves BOTH its keys
  //    where they were. Every corner reads an endpoint of the bezier, and a
  //    bezier meets its chord at both ends — so all four corners are exact and
  //    the whole of the plant is inside.
  const gridCorners: Array<[number, number]> = [
    [GRID_YAWS[0], GRID_PITCHES[0]],
    [GRID_YAWS[GRID_YAWS.length - 1], GRID_PITCHES[0]],
    [GRID_YAWS[0], GRID_PITCHES[GRID_PITCHES.length - 1]],
    [GRID_YAWS[GRID_YAWS.length - 1], GRID_PITCHES[GRID_PITCHES.length - 1]],
  ];
  const isCorner = (cell: GridCell): boolean =>
    gridCorners.some(([yaw, pitch]) => yaw === cell.yaw && pitch === cell.pitch);
  const gridPlants: Array<{ what: string; cells: GridCell[]; cornersBlind: boolean }> = [
    {
      what: 'the later slider left at the format default (`"additive": false`)',
      cells: gridSweep({ data: gridBuild(gridPair({}, { additive: false })) }),
      cornersBlind: false,
    },
    {
      what: `an \`"ease": "${GRID_EASE}"\` on the first slider's own animation, both keys left where they were`,
      cells: gridSweep({ data: gridBuild(gridPair(), GRID_EASE) }),
      cornersBlind: true,
    },
  ];
  const plantRows: string[] = [];
  const plantSays: string[] = [];
  for (const plant of gridPlants) {
    const moved = plant.cells.filter((cell) => cellError(cell) > GRID_FLOAT_FLOOR);
    const cornersMoved = moved.filter(isCorner);
    if (moved.length === 0) {
      plantRows.push(`${plant.what}: every cell of the grid still read the arithmetic, so this plant is one PS128 is blind to`);
      continue;
    }
    if (cornersMoved.length >= gridCorners.length) {
      plantRows.push(
        `${plant.what}: all ${gridCorners.length} corners moved, so this plant says nothing about what the interior is for`,
      );
    }
    if (plant.cornersBlind && cornersMoved.length > 0) {
      plantRows.push(
        `${plant.what}: ${cornersMoved.length} of the ${gridCorners.length} corners moved, and the whole reason this ` +
          'plant is here is that a bezier meets its chord at both ends',
      );
    }
    plantSays.push(
      `${plant.what} — ${moved.length} of ${plant.cells.length} cells leave the arithmetic, ${cornersMoved.length} of ` +
        `${gridCorners.length} corners among them; worst ${cellSays(worstCell(plant.cells))}`,
    );
  }
  const plantsHeld = plantRows.length === 0;
  say(
    'PS129_THE_TWO_WAYS_THE_INTERIOR_MOVES_ARE_BOTH_DRIVEN_AND_ONE_OF_THEM_IS_INVISIBLE_AT_EVERY_CORNER',
    plantsHeld,
    probeDetail(plantsHeld, plantRows, plantSays.join('\n          '), (count) => `${count} plant(s) behaved wrongly:`),
    'a comparison nobody has seen refuse is a sentence, and this one would have been: it is a tolerance over a ' +
      'sum, so a tolerance set too wide passes everything and reports a clean grid. Both plants edit the fixture\'s ' +
      'own data rather than the predicate — one rig spec flag, one motion spec key — and the second is the whole ' +
      'argument for measuring an interior at all: it is a legal edit that every corner of the space reads as ' +
      'correct. ⚠️ The first is deliberately the one `A40` already refuses, which makes its corner count the ' +
      'answer to a question the tree could not otherwise ask — how much of that refusal a four-corner reading ' +
      'would have found on its own',
  );

  // --- mix below 1, measured rather than quoted (issue #399) ----------------
  //
  // 🚨 Issue #399's first comment said several sliders compose "scaled cleanly by
  // `mix`" and NOTHING in this tree measured it: `PS33` asserts only that `A40`
  // SKIPS below full authority, quoting the runtime's lerp as its rationale. The
  // two halves below are what that sentence is worth.
  //
  //  * **Additive, at any mix**: `getRelativeValue` returns `current + value x
  //    alpha`, so a slider's whole contribution scales by its own `mix` and the
  //    two still add. Measured over the same grid at six pairs of mixes, `mix: 0`
  //    included — where `Slider.update` returns before applying anything, which
  //    is the same number the formula gives and a different code path.
  //  * **Non-additive, at a fraction**: `current + (value + setup - current) x
  //    alpha` is a lerp FROM the pose it found, so the EARLIER slider survives —
  //    attenuated by `1 - alpha`. That is a weighting rather than the erasure
  //    `A40` refuses, so ⇒ **the skip stays**; but `mix x contribution` is NOT
  //    what it computes, and the cross-term is measured here rather than assumed.
  const GRID_MIXES: Array<[number, number]> = [
    [1, 1],
    [0.5, 1],
    [1, 0.25],
    [0.5, 0.25],
    [0.25, 0.5],
    [0, 1],
  ];
  const mixRows: string[] = [];
  const mixSays: string[] = [];
  for (const [yawMix, pitchMix] of GRID_MIXES) {
    const cells = gridSweep({
      data: gridBuild(gridPair({ mix: yawMix }, { mix: pitchMix })),
      yawMix,
      pitchMix,
    });
    const off = cells.filter((cell) => cellError(cell) > GRID_FLOAT_FLOOR);
    if (off.length > 0) mixRows.push(`mix ${yawMix} / ${pitchMix} — ${off.length} of ${cells.length} cells: ${cellSays(worstCell(cells))}`);
    mixSays.push(`${yawMix}/${pitchMix} worst ${cellError(worstCell(cells)).toExponential(3)}`);
  }
  // The other half: a LATER slider that is not additive, below full authority.
  const GRID_LERP_MIX = 0.5;
  const lerpData = gridBuild(gridPair({}, { additive: false, mix: GRID_LERP_MIX }));
  const lerpSetup = lerpData.findBone('flag')!.setupPose;
  let lerpWorst = 0;
  let scaledWorst = 0;
  let scaledAt = '';
  for (const yaw of GRID_YAWS) {
    for (const pitch of GRID_PITCHES) {
      const posed = posedFlag(lerpData, yaw, pitch);
      const earlier = gridContribution(yaw, GRID_YAW, GRID_YAW_ROTATE);
      const later = gridContribution(pitch, GRID_PITCH, GRID_PITCH_ROTATE);
      const lerp = (lerpSetup.rotation + earlier) * (1 - GRID_LERP_MIX) + GRID_LERP_MIX * (lerpSetup.rotation + later);
      const scaled = lerpSetup.rotation + earlier + GRID_LERP_MIX * later;
      lerpWorst = Math.max(lerpWorst, Math.abs(posed.rotate - lerp));
      if (Math.abs(posed.rotate - scaled) > scaledWorst) {
        scaledWorst = Math.abs(posed.rotate - scaled);
        scaledAt = `yaw ${yaw.toFixed(3)}° x pitch ${pitch.toFixed(3)}°: posed ${posed.rotate.toFixed(6)}°, the lerp ` +
          `requires ${lerp.toFixed(6)}° and "mix x contribution" would require ${scaled.toFixed(6)}°`;
      }
    }
  }
  if (lerpWorst > GRID_FLOAT_FLOOR) {
    mixRows.push(
      `a non-additive later slider at mix ${GRID_LERP_MIX} is not the lerp either — worst ` +
        `${lerpWorst.toExponential(3)} against a float64 floor of ${GRID_FLOAT_FLOOR.toExponential(3)}`,
    );
  }
  if (scaledWorst <= GRID_FLOAT_FLOOR) {
    mixRows.push(
      `a non-additive later slider at mix ${GRID_LERP_MIX} read the SAME as "mix x contribution" over the whole grid, ` +
        'so this half distinguishes nothing and the sentence under it would be unfalsifiable',
    );
  }
  const mixHeld = mixRows.length === 0;
  say(
    'PS130_AN_ADDITIVE_SLIDER_SCALES_ITS_WHOLE_CONTRIBUTION_BY_MIX_AND_A_NON_ADDITIVE_ONE_LERPS_INSTEAD',
    mixHeld,
    probeDetail(
      mixHeld,
      mixRows,
      `over the same grid, with each \`mix\` declared in the rig spec: ${mixSays.join(', ')} — every pair exact to ` +
        `the float64 floor of ${GRID_FLOAT_FLOOR.toExponential(3)}, mix 0 included, where the runtime returns before ` +
        `applying anything at all. And the other model: a NON-additive later slider at mix ${GRID_LERP_MIX} is the ` +
        `runtime's lerp to ${lerpWorst.toExponential(3)}, while "mix x contribution" is wrong by as much as ` +
        `${scaledWorst.toFixed(6)}° — ${scaledAt}. ⇒ the earlier slider is not erased below full authority, it is ` +
        `attenuated by 1 - mix, which is a weighting and not the erasure A40 refuses`,
      (count) => `${count} mix reading(s) are not what this control claims:`,
    ),
    'issue #399\'s own first comment claims sliders compose "scaled cleanly by `mix`" and the tree measured that ' +
      'nowhere — `PS33` gates only that A40 SKIPS below full authority, and quotes the lerp as its rationale rather ' +
      'than posing anything at a fraction. Both halves are here because they answer different questions: the ' +
      'additive half makes the claim true as stated, and the non-additive half is what the SKIP is worth. It shows ' +
      'the skip is right — the earlier slider survives, so refusing it would refuse a legitimate weighting — and ' +
      'that the arithmetic an author would guess is not the one that runs: at mix 0.5 the earlier dial loses half ' +
      'of itself as a side effect of the later one, which is in no document and is a number rather than an opinion',
  );

  // --- what the emit costs an author (issue #399) ----------------------------
  //
  // ⭐ `FACE.md` §8 says `scale` is chosen FOR THE ENDPOINT, because rigc emits
  // every number as its float32 (six decimals until issue #716) and a `scale`
  // the file cannot state exactly moves the top of the dial. `PS128`'s fixture takes that advice, which is
  // exactly why it cannot measure the cost of not taking it — so this one states
  // the same rig at `1/90`, the shape §3.5.2's own example uses, and asks what
  // the whole gap between the numbers an author wrote and the pose they get is.
  //
  // 🔒 Two-sided, and the lower bound is the half that matters: without it this
  // is a tolerance, and a tolerance is satisfied by a rig where the emit costs
  // nothing at all — which `PS128`'s own fixture is, measured below as the plant.
  const GRID_INEXACT_YAW: SliderDial = { from: -45, to: 0, scale: 1 / 90 };
  const inexactDirs = sliderPairDirs(gridPair({}, {}, GRID_INEXACT_YAW));
  const inexactMotionPath = join(inexactDirs.dir, 'probe.motion.json');
  writeFileSync(inexactMotionPath, `${JSON.stringify(gridMotion(), null, 2)}\n`);
  const inexactBuilt = compile({
    rigPath: inexactDirs.rigPath,
    motionPath: inexactMotionPath,
    outDir: inexactDirs.outDir,
    imagesDir: inexactDirs.dir,
  });
  const emittedYawScale = (
    JSON.parse(inexactBuilt.skeletonText) as { constraints: Array<{ name: string; scale?: number }> }
  ).constraints.find((constraint) => constraint.name === 'yaw')!.scale!;
  const inexactData = posableFromText(inexactBuilt.skeletonText, inexactBuilt.atlasText, inexactDirs.outDir).data;
  const inexactYaws = dialSamples(GRID_INEXACT_YAW, 8);
  const asAuthored = gridSweep({ data: inexactData, yawDial: GRID_INEXACT_YAW, yaws: inexactYaws });
  const asEmitted = gridSweep({
    data: inexactData,
    yawDial: { ...GRID_INEXACT_YAW, scale: emittedYawScale },
    yaws: inexactYaws,
  });
  const authoredWorst = cellError(worstCell(asAuthored));
  const emittedWorst = cellError(worstCell(asEmitted));
  const inexactBound = gridEmitBound(GRID_INEXACT_YAW);
  // The plant: the same comparison on `PS128`'s own fixture, whose `scale` is
  // its own float's shortest name, so the file states it exactly. Its gap has
  // to vanish, or the lower bound below is measuring something other than the
  // rounding.
  const exactGap = cellError(worstCell(gridCells));
  const emitRows = [
    ...(authoredWorst <= inexactBound
      ? []
      : [
          `predicted from the \`scale\` the spec states, the grid is off by ${authoredWorst.toExponential(3)}, past the ` +
            `${inexactBound.toExponential(3)} a float32 emit can account for — so something other than the rounding moved it`,
        ]),
    ...(authoredWorst > GRID_FLOAT_FLOOR
      ? []
      : [
          `the emit cost this rig ${authoredWorst.toExponential(3)}, at or under the float64 floor of ` +
            `${GRID_FLOAT_FLOOR.toExponential(3)} — the bound above is then satisfied by a fixture that never tests it`,
        ]),
    ...(emittedWorst <= GRID_FLOAT_FLOOR
      ? []
      : [
          `predicted from the \`scale\` rigc EMITTED, the grid is still off by ${emittedWorst.toExponential(3)}, so the ` +
            'rounding is not the whole of the gap and something else is in it',
        ]),
    ...(exactGap <= GRID_FLOAT_FLOOR
      ? []
      : [
          `PS128's fixture, whose \`scale\` the file states exactly, shows a gap of ${exactGap.toExponential(3)} under ` +
            'the same comparison — so the lower bound above is not the rounding speaking',
        ]),
  ];
  const emitHeld = emitRows.length === 0;
  say(
    'PS131_THE_WHOLE_GAP_BETWEEN_THE_MAPPING_AN_AUTHOR_WROTE_AND_THE_POSE_IS_THE_EMITTED_SCALES_HALF_FLOAT32_STEP',
    emitHeld,
    probeDetail(
      emitHeld,
      emitRows,
      `the same pair with the yaw dial at 1/90 — which rigc emits as ${emittedYawScale} — swept over ` +
        `${asAuthored.length} cells: against the \`scale\` the spec STATES the worst cell is off by ` +
        `${authoredWorst.toExponential(3)}, inside the ${inexactBound.toExponential(3)} the rounding can account for ` +
        `and well above the ${GRID_FLOAT_FLOOR.toExponential(3)} float64 floor; against the \`scale\` rigc EMITTED it ` +
        `is off by ${emittedWorst.toExponential(3)}. ⇒ the rounding is the whole of the gap and none of it is the ` +
        `composition. The plant is PS128's own fixture, whose \`scale\` the file states exactly, whose gap is ${exactGap.toExponential(3)}`,
      (count) => `${count} clause(s) of the emit-cost measurement did not hold:`,
    ),
    'FACE §8 tells an author to pick a `scale` the file can state exactly and says why, and the number it costs ' +
      'to ignore that was nowhere in the tree — the page states the consequence (`1/60` ships as `0.016666668`, and a ' +
      '60° turn then applies at 1.00000008 s; `0.016667` and 1.00002 s under the six decimals rigc emitted until ' +
      '#716) without a reading of what it does to the pose. This is that reading, and ' +
      'it is what makes PS128\'s exactness mean something: a grid that agreed to a thousandth of a degree would be ' +
      'reported the same way by a runtime that composed sliders correctly and by one that did not quite, so the ' +
      'question "how much of the residue is ours" has to have an answer. Here it is all of it, and the fixture that ' +
      'follows the page\'s advice has none',
  );


  // --- the five branches of the format no cell of that grid enters (#644) ---
  //
  // ⭐ `PS128`–`PS131` above sweep ONE shape: two additive `local: true` sliders
  // reading `rotate`, non-looping, over bone timelines. That is the shape a face
  // is written in, and it is not the shape the FORMAT allows — five branches of
  // it are on no cell of that grid, and issue #644 is the list. Each control
  // below takes one of them, and every prediction is the same arithmetic
  // `PS128` states, read at whatever the branch changes:
  //
  //     time_i     = to_i + (reading_i - from_i) x scale_i          §3.5.2's map
  //     share_i    = min(1, max(0, time_i) / duration)              a LINEAR 2-key ramp
  //                = ((time_i % duration) + duration) % duration    when the slider LOOPS
  //     posed      = setup + SUM_i  share_i x amplitude_i           every slider additive
  //
  // 🔒 Nothing in it reads what the runtime produced: `reading_i` is the number
  // the dial bone is posed at, the mapping is the rig spec's own fields, the
  // amplitudes are the motion spec's own keys, and the setup is the emitted
  // skeleton's. The two ways to break that rule are both refused here — a
  // prediction taken by applying the same animation through spine-core, and a
  // tolerance wide enough to make one unnecessary.
  type DialProperty = 'rotate' | 'x' | 'y' | 'scaleX' | 'scaleY' | 'shearY';
  /** One dial of a grid: the constraint that reads it, and the animation's own two amplitudes. */
  interface ComposedDial {
    name: string;
    bone: string;
    property: DialProperty;
    dial: SliderDial;
    /** The `rotate` and `x` a key of this dial's animation states at its own t=1. */
    rotate: number;
    x: number;
    /** Sample count is `steps + 1`; the axes are deliberately different lengths. */
    steps: number;
    loop?: boolean;
    local?: boolean;
  }
  /** The third dial's bone. `tilt` is not reused: `sliderPairMotion` keys it, and a fixture that shares a bone with another suite's animation is one nobody can reason about. */
  const SLIDER_BONES = [...SLIDER_PAIR_BONES, { name: 'roll-dial', parent: 'root', x: -20, y: 0 }];
  /**
   * §3.5.2.1's map from a `property` to the pose field the reader returns — the
   * table this file is allowed to state, because it is the FORMAT's rule and not
   * a measurement. `rotate` is the one spelling that differs between the two.
   */
  const poseDialProperty = (skeleton: Skeleton, bone: string, property: DialProperty, value: number): void => {
    const pose = skeleton.bones.find((one) => one.data.name === bone)!.pose;
    switch (property) {
      case 'rotate': pose.rotation = value; break;
      case 'x': pose.x = value; break;
      case 'y': pose.y = value; break;
      case 'scaleX': pose.scaleX = value; break;
      case 'scaleY': pose.scaleY = value; break;
      case 'shearY': pose.shearY = value; break;
    }
  };
  /** One slider of the pair/trio, with whatever the case is about patched over it. */
  const dialConstraint = (dial: ComposedDial, patch: Record<string, unknown> = {}): Record<string, unknown> => ({
    name: dial.name,
    type: 'slider',
    animation: `${dial.name}-pose`,
    bone: dial.bone,
    property: dial.property,
    local: dial.local ?? true,
    additive: true,
    ...(dial.loop === true ? { loop: true } : {}),
    ...dial.dial,
    ...patch,
  });
  /** The motion spec a set of dials reads: one two-key ramp each, over a rotation AND a translation. */
  const dialMotion = (dials: ComposedDial[], eased?: string): Record<string, unknown> => ({
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: { [GRID_EASE]: [0.9, 0, 1, 0.35] },
    animations: Object.fromEntries(
      dials.map((dial) => [`${dial.name}-pose`, gridRamp(dial.rotate, dial.x, dial.name === eased ? GRID_EASE : undefined)]),
    ),
  });
  const buildDialRig = (dials: ComposedDial[], patches: Array<Record<string, unknown>> = [], eased?: string): SkeletonData =>
    timelinePosable(
      writeProbeRig({ bones: SLIDER_BONES, constraints: dials.map((dial, i) => dialConstraint(dial, patches[i] ?? {})) }),
      dialMotion(dials, eased),
    ).data;
  const gateDials = (dials: ComposedDial[]): ReturnType<typeof validate> =>
    gateProbe(
      writeProbeRig({ bones: SLIDER_BONES, constraints: dials.map((dial) => dialConstraint(dial)) }),
      dialMotion(dials),
    );

  /** `time = to + (reading - from) x scale`, before the runtime clamps or wraps it. */
  const mappedDialTime = (reading: number, dial: SliderDial): number => dial.to + (reading - dial.from) * dial.scale;
  /**
   * How much of a dial's animation has been reached at a reading — the ONE place
   * the two `Slider.update` branches differ.
   *
   * `loop: false` is `Math.max(0, time)` and then a 2-key ramp that holds its
   * last frame; `loop: true` is `duration + (time % duration)`, which is a
   * POSITIVE modulo once `Animation.apply`'s own `time %= duration` has run over
   * it, so nothing is ever held and the frame at `duration` is unreachable.
   */
  const dialShare = (reading: number, dial: ComposedDial): number => {
    const time = mappedDialTime(reading, dial.dial);
    if (dial.loop !== true) return Math.min(1, Math.max(0, time) / GRID_DURATION);
    return (((time % GRID_DURATION) + GRID_DURATION) % GRID_DURATION) / GRID_DURATION;
  };
  /** The cartesian product of every dial's own samples — the grid, from the mappings and nothing else. */
  const composedRows = (dials: ComposedDial[], axes?: number[][]): number[][] => {
    let rows: number[][] = [[]];
    for (const [i, dial] of dials.entries()) {
      const axis = axes?.[i] ?? dialSamples(dial.dial, dial.steps);
      rows = rows.flatMap((row) => axis.map((value) => [...row, value]));
    }
    return rows;
  };
  interface ComposedCell {
    at: number[];
    rotate: number;
    x: number;
    wantRotate: number;
    wantX: number;
  }
  /**
   * Pose the dials at one row and read the shared bone back.
   *
   * By putting the driving bones at a reading and running the constraints, which
   * is what a consumer holding a value does — `PS128`'s own reason, and the only
   * way to reach a grid at all.
   */
  const skeletonPosedAt = (data: SkeletonData, dials: ComposedDial[], at: number[]): Skeleton => {
    const skeleton = new Skeleton(data);
    skeleton.setupPose();
    for (const [i, dial] of dials.entries()) poseDialProperty(skeleton, dial.bone, dial.property, at[i]);
    skeleton.update(0);
    skeleton.updateWorldTransform(Physics.update);
    return skeleton;
  };
  const flagPosedAt = (data: SkeletonData, dials: ComposedDial[], at: number[]): { rotate: number; x: number } => {
    const flag = skeletonPosedAt(data, dials, at).bones.find((bone) => bone.data.name === 'flag')!.appliedPose;
    return { rotate: flag.rotation, x: flag.x };
  };
  /**
   * The grid, with one weight per dial.
   *
   * ⭐ The weights are what let a PLANT state its own closed form rather than
   * only "something moved": a later slider left at the format default makes the
   * weights of every dial before it 0, and the control then requires the pose to
   * be THAT arithmetic at every cell.
   */
  const composedSweep = (
    data: SkeletonData,
    dials: ComposedDial[],
    rows: number[][],
    weights: number[] = dials.map(() => 1),
    readings?: (at: number[]) => number[],
  ): ComposedCell[] => {
    const setup = data.findBone('flag')!.setupPose;
    return rows.map((at) => {
      const posed = flagPosedAt(data, dials, at);
      const read = readings?.(at) ?? at;
      const share = dials.map((dial, i) => weights[i] * dialShare(read[i], dial));
      return {
        at,
        rotate: posed.rotate,
        x: posed.x,
        wantRotate: setup.rotation + dials.reduce((sum, dial, i) => sum + share[i] * dial.rotate, 0),
        wantX: setup.x + dials.reduce((sum, dial, i) => sum + share[i] * dial.x, 0),
      };
    });
  };
  const composedError = (cell: ComposedCell): number =>
    Math.max(Math.abs(cell.rotate - cell.wantRotate), Math.abs(cell.x - cell.wantX));
  const worstComposedCell = (cells: ComposedCell[]): ComposedCell =>
    cells.reduce((worst, cell) => (composedError(cell) > composedError(worst) ? cell : worst), cells[0]);
  /** The sentence a FAIL prints: the cell, the value found and the value required, per property. */
  const composedSays = (dials: ComposedDial[], cell: ComposedCell): string =>
    `${dials.map((dial, i) => `${dial.name} ${dial.property} ${cell.at[i].toFixed(3)}`).join(' x ')}: flag rotate posed ` +
    `${cell.rotate.toFixed(6)}° and the arithmetic requires ${cell.wantRotate.toFixed(6)}°; flag x posed ` +
    `${cell.x.toFixed(6)} and requires ${cell.wantX.toFixed(6)} (off by ${composedError(cell).toExponential(3)})`;
  /** Float64 noise over the chain: the largest magnitude it carries times `PS128`'s own op count. */
  const dialFloatFloor = (dials: ComposedDial[]): number =>
    dials.reduce((sum, dial) => sum + Math.abs(dial.rotate) + Math.abs(dial.x), 0) * Number.EPSILON * GRID_FLOAT_OPS;
  /** What the float32 emit can cost these dials, reported beside the cells and never used as a tolerance (`PS131` owns it). */
  const dialEmitBound = (dials: ComposedDial[]): number =>
    Math.max(
      ...(['rotate', 'x'] as const).map((field) =>
        dials.reduce(
          (sum, dial) =>
            sum + ((dialTop(dial.dial) - dial.dial.from) * halfFloatStep(dial.dial.scale) * Math.abs(dial[field])) / GRID_DURATION,
          0,
        ),
      ),
    );
  // =========================================================================
  // 1. five of the six `property` readings (#644 item 1)
  // =========================================================================
  const SLIDER_READER_PAIRS: Array<[ComposedDial, ComposedDial]> = [
    [
      { name: 'yaw', bone: 'yaw-dial', property: 'x', dial: { from: 0, to: 0, scale: 0.02 }, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 8 },
      { name: 'pitch', bone: 'pitch-dial', property: 'scaleX', dial: { from: 1, to: 0, scale: 0.5 }, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10 },
    ],
    [
      { name: 'yaw', bone: 'yaw-dial', property: 'y', dial: { from: 0, to: 0, scale: 0.01 }, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 8 },
      { name: 'pitch', bone: 'pitch-dial', property: 'scaleY', dial: { from: 1, to: 0, scale: 0.25 }, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10 },
    ],
    [
      { name: 'yaw', bone: 'yaw-dial', property: 'shearY', dial: { from: 0, to: 0, scale: 0.005 }, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 8 },
      { name: 'pitch', bone: 'pitch-dial', property: 'x', dial: { from: 0, to: 0, scale: 0.04 }, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10 },
    ],
  ];
  const readerRows: string[] = [];
  const readerSays: string[] = [];
  for (const pair of SLIDER_READER_PAIRS) {
    const dials = [...pair];
    const rows = composedRows(dials);
    const floor = dialFloatFloor(dials);
    const gate = gateDials(dials);
    const cells = composedSweep(buildDialRig(dials), dials, rows);
    const off = cells.filter((cell) => composedError(cell) > floor);
    const label = `${pair[0].property} x ${pair[1].property}`;
    if (gate.failures.length > 0) {
      readerRows.push(`${label}: the fixture does not gate green, so every cell of it is a reading of a rig the validator refuses: ${gate.failures.map((f) => f.assertion).join(', ')}`);
    }
    if (off.length > 0) readerRows.push(`${label} — ${off.length} of ${cells.length} cells: ${composedSays(dials, worstComposedCell(cells))}`);
    readerSays.push(`${label} worst ${composedError(worstComposedCell(cells)).toExponential(3)} over ${cells.length} cells (floor ${floor.toExponential(3)}, emit bound ${dialEmitBound(dials).toExponential(3)})`);
  }
  // The plants, both DATA: the later slider's own flag, and the pair of
  // `property` fields exchanged between the two dials — which leaves each
  // slider reading a field this sweep never moves, so what it reads is the
  // bone's setup value and its contribution is a constant.
  const readerPlants: Array<{ what: string; cells: ComposedCell[]; floor: number; dials: ComposedDial[] }> = [];
  {
    const dials = [...SLIDER_READER_PAIRS[0]];
    const rows = composedRows(dials);
    const floor = dialFloatFloor(dials);
    readerPlants.push({
      what: 'the later slider left at the format default (`"additive": false`)',
      cells: composedSweep(buildDialRig(dials, [{}, { additive: false }]), dials, rows),
      floor,
      dials,
    });
    const swapped: ComposedDial[] = [
      { ...dials[0], property: dials[1].property },
      { ...dials[1], property: dials[0].property },
    ];
    readerPlants.push({
      what: 'the two `property` fields exchanged between the dials, the rig otherwise identical',
      // Built from the swapped rig, swept at the ORIGINAL dials — so the poser
      // still moves `x` and `scaleX` and the sliders read the other one.
      cells: composedSweep(buildDialRig(swapped), dials, rows),
      floor,
      dials,
    });
  }
  for (const plant of readerPlants) {
    const moved = plant.cells.filter((cell) => composedError(cell) > plant.floor);
    if (moved.length === 0) {
      readerRows.push(`${plant.what}: every cell still read the arithmetic, so this plant is one the comparison above is blind to`);
      continue;
    }
    readerSays.push(`${plant.what} — ${moved.length} of ${plant.cells.length} cells leave the arithmetic, worst ${composedError(worstComposedCell(plant.cells)).toExponential(3)}`);
  }
  const readersHeld = readerRows.length === 0;
  say(
    'PS132_THE_OTHER_FIVE_PROPERTY_READINGS_COMPOSE_BY_THE_SAME_ARITHMETIC_AS_ROTATE',
    readersHeld,
    probeDetail(
      readersHeld,
      readerRows,
      `${SLIDER_READER_PAIRS.length} pairs of unlike readers, each swept at ${composedRows([...SLIDER_READER_PAIRS[0]]).length} cells of ` +
        `its own two mappings: ${readerSays.join('; ')}. ⇒ under \`local: true\` every one of the six readers is ` +
        '`source.<field> + offsets[...]` with `Slider.offsets` all zero, so the map from the property to the time stays ' +
        'affine and ONE arithmetic covers all six',
      (count) => `${count} reading(s) of the grid are not the arithmetic:`,
    ),
    'issue #644 item 1: `AUTHORING §3.5.2` lists six properties a dial can be read by and every slider in `PS128`\'s ' +
      'grid reads `rotate`. The readers themselves are gated by the slider-reader suite; their COMPOSITION was not, ' +
      'and a composition claim taken on one reader is a claim about that reader. The two plants are what keep this ' +
      'from being a rule about nothing: the first is the flag `A40` refuses, and the second exchanges the two ' +
      '`property` fields, which a control that ignored the reader entirely would pass',
  );

  // =========================================================================
  // 2. `local: false` — the world-reading form (#644 item 2)
  // =========================================================================
  //
  // 🚨 A world reader cannot return the number the dial was set to, and the two
  // reasons are both the reference runtime's float32 π (`MathUtils.PI` is
  // `3.1415927`, AUTHORING §3.5.2.1):
  //
  //  * the ROOT's own matrix is not the identity — its `b` is `cosDeg(90)`,
  //    which is 2.3e-8 rather than 0 — and every child's `a` inherits that
  //    times its own `sin`, so `atan2` reads an angle a little past the one the
  //    bone holds. `radDeg x |cosDeg(90)|` bounds it, at `sin² = 1`;
  //  * a reading that passes π lands on the far side of `atan2`'s branch and
  //    comes back through `+= 360`, where `radDeg x 2π` is not 360 —
  //    `360 x (1 - π / MathUtils.PI)` is exactly what is left over.
  //
  // ⭐ Both terms are CLOSED FORM off the runtime's own published constant, and
  // neither is a number anybody measured. What makes them a floor rather than a
  // free tolerance is the other half of this control: the same two mappings and
  // the same two amplitudes read `local: true` have to come in at or under the
  // float64 floor, and the world ones have to come in ABOVE it. A tolerance is
  // satisfied by a rig where the reader costs nothing; this one names the rig
  // where it costs nothing and requires it to be the local one.
  const SLIDER_WRAP_RESIDUE = 360 * (1 - Math.PI / MathUtils.PI);
  const SLIDER_ROOT_SHEAR = Math.abs(MathUtils.cosDeg(90));
  /** How far a world reading can sit from the number the bone was posed at, in the property's own unit. */
  const worldReadingError = (dial: ComposedDial, boneY: number): number =>
    dial.property === 'rotate' ? SLIDER_WRAP_RESIDUE + MathUtils.radDeg * SLIDER_ROOT_SHEAR : SLIDER_ROOT_SHEAR * Math.abs(boneY);
  /** That reading error carried through the mapping and the ramp, per property, and summed over the dials. */
  const worldReadingBound = (dials: ComposedDial[], bonesY: number[]): number =>
    Math.max(
      ...(['rotate', 'x'] as const).map((field) =>
        dials.reduce(
          (sum, dial, i) => sum + (worldReadingError(dial, bonesY[i]) * Math.abs(dial.dial.scale) * Math.abs(dial[field])) / GRID_DURATION,
          0,
        ),
      ),
    ) + dialFloatFloor(dials);
  /** `FromRotate.value`'s own range: `[0, 360)`, reached by a modulo and not by one subtraction (`PS44`). */
  const intoCircle = (value: number): number => ((value % 360) + 360) % 360;

  // The yaw dial's range is 40°..240°, inside the circle so the rig compiles at
  // all (`PS34`–`PS46` refuse both ends of it), and past 180° so the wrap term
  // above is on cells rather than only in the arithmetic. The second dial reads
  // a world `x` off a bone at y = 0, where the root's shear term is exactly
  // zero — so ONE of the two readers is exact and the other cannot be, which is
  // what the world form actually looks like.
  const SLIDER_WORLD: ComposedDial[] = [
    { name: 'yaw', bone: 'yaw-dial', property: 'rotate', dial: { from: 40, to: 0, scale: 0.005 }, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 8, local: false },
    { name: 'pitch', bone: 'roll-dial', property: 'x', dial: { from: 0, to: 0, scale: 0.02 }, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10, local: false },
  ];
  const SLIDER_WORLD_BONE_Y = SLIDER_WORLD.map((dial) => {
    const bone = SLIDER_BONES.find((one) => one.name === dial.bone);
    return bone === undefined || bone.y === undefined ? 0 : bone.y;
  });
  const worldFloor = dialFloatFloor(SLIDER_WORLD);
  const worldTolerance = worldReadingBound(SLIDER_WORLD, SLIDER_WORLD_BONE_Y);
  const worldGate = gateDials(SLIDER_WORLD);
  const worldData = buildDialRig(SLIDER_WORLD);
  const worldRows = composedRows(SLIDER_WORLD);
  const worldCells = composedSweep(worldData, SLIDER_WORLD, worldRows);
  const worldWorst = composedError(worstComposedCell(worldCells));
  // The same two mappings and amplitudes, read locally. Nothing else moves.
  const localTwin = SLIDER_WORLD.map((dial) => ({ ...dial, local: true }));
  const localCells = composedSweep(buildDialRig(localTwin), localTwin, worldRows);
  const localWorst = composedError(worstComposedCell(localCells));
  // The cells that cross the circle: every yaw sample one whole turn below it,
  // which is a bone position no reader can return. Derived from the sample and
  // the reader's own period, not written out.
  const aliasRows = worldRows.map((at) => [at[0] - 360, ...at.slice(1)]);
  const aliasAsRead = composedSweep(worldData, SLIDER_WORLD, aliasRows, undefined, (at) => [intoCircle(at[0]), ...at.slice(1)]);
  const aliasAsPosed = composedSweep(worldData, SLIDER_WORLD, aliasRows);
  const aliasReadWorst = composedError(worstComposedCell(aliasAsRead));
  const aliasPosedWorst = composedError(worstComposedCell(aliasAsPosed));
  const outside = aliasRows.filter((at) => at[0] < 0 || at[0] > 360).length;
  const worldPlantCells = composedSweep(buildDialRig(SLIDER_WORLD, [{}, { additive: false }]), SLIDER_WORLD, worldRows);
  const worldPlantMoved = worldPlantCells.filter((cell) => composedError(cell) > worldTolerance).length;
  const worldRowsSaid: string[] = [
    ...(worldGate.failures.length === 0 && worldGate.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET')
      ? []
      : [`the world fixture does not gate green, so every cell below reads a rig the validator refuses: ${worldGate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
    ...worldCells
      .filter((cell) => composedError(cell) > worldTolerance)
      .slice(0, 3)
      .map((cell) => composedSays(SLIDER_WORLD, cell)),
    ...(worldWorst > worldFloor
      ? []
      : [`the world readers cost this grid ${worldWorst.toExponential(3)}, at or under the float64 floor of ${worldFloor.toExponential(3)} — the bound above is then satisfied by a fixture that never tests it`]),
    ...(localWorst <= worldFloor
      ? []
      : [`the same two mappings read \`local: true\` are off by ${localWorst.toExponential(3)}, past the float64 floor of ${worldFloor.toExponential(3)} — so the gap above is not the world reader's`]),
    ...(aliasReadWorst <= worldTolerance
      ? []
      : [`predicted from the reading the circle returns, the ${outside} cell(s) outside it are off by ${aliasReadWorst.toExponential(3)}, past the ${worldTolerance.toExponential(3)} the reader can account for`]),
    ...(aliasPosedWorst > worldTolerance
      ? []
      : [`predicted from the number the bone was POSED at, the ${outside} cell(s) outside the circle are off by only ${aliasPosedWorst.toExponential(3)} — the absence names nothing, because both readings pose the same`]),
    ...(worldPlantMoved > 0
      ? []
      : ['the later slider left at the format default moved no cell of the world grid, so this comparison is one that plant is blind to']),
  ];
  const worldHeld = worldRowsSaid.length === 0;
  say(
    'PS133_TWO_WORLD_READING_SLIDERS_COMPOSE_AS_THE_LOCAL_ONES_DO_AND_A_CELL_OUTSIDE_THE_CIRCLE_IS_NAMED',
    worldHeld,
    probeDetail(
      worldHeld,
      worldRowsSaid,
      `${worldCells.length} cells of two \`local: false\` dials — a world \`rotate\` over ${SLIDER_WORLD[0].dial.from.toFixed(3)}°..` +
        `${dialTop(SLIDER_WORLD[0].dial).toFixed(3)}° (inside the circle, and past 180° where the wrap term lands) and a world ` +
        `\`x\` off a bone at y = ${SLIDER_WORLD_BONE_Y[1]} — are the same closed-form sum, worst ${worldWorst.toExponential(3)} ` +
        `against a derived reader bound of ${worldTolerance.toExponential(3)} (wrap ${SLIDER_WRAP_RESIDUE.toExponential(3)}°, root shear ` +
        `${(MathUtils.radDeg * SLIDER_ROOT_SHEAR).toExponential(3)}°) and ABOVE the ${worldFloor.toExponential(3)} float64 floor. ` +
        `The same two mappings read \`local: true\` are off by ${localWorst.toExponential(3)} — so the bound is the reader's and not slack. ` +
        `⚠️ NAMED ABSENCE — ${outside} further cell(s) put the yaw bone one whole turn below its own range, at ` +
        `${aliasRows[0][0].toFixed(3)}°..${aliasRows[aliasRows.length - 1][0].toFixed(3)}°, which \`FromRotate\` cannot return: each is read as ` +
        `its value mod 360 and poses as that cell instead, to ${aliasReadWorst.toExponential(3)}, while the reading the number ` +
        `asks for would be off by ${aliasPosedWorst.toExponential(3)}. The plant, on the same grid: the later slider at the ` +
        `format default moves ${worldPlantMoved} of ${worldPlantCells.length} cells`,
      (count) => `${count} clause(s) of the world-reading measurement did not hold:`,
    ),
    'issue #644 item 2: every slider in `PS128`\'s grid is `local: true`, and the world form is a different reader with ' +
      'a family of its own (`PS34`–`PS46`, the circle a `rotate` dial has to stay inside). Two things were unmeasured ' +
      'and they are opposite in kind: whether the COMPOSITION is still the sum (it is), and what the circle does to a ' +
      'grid whose cells leave it (they alias — the dial one turn away is not a second position, it is the same one). ' +
      'The alias is published as a named absence rather than skipped, because a cell a gate silently drops is a cell ' +
      'nobody knows was not measured',
  );

  // =========================================================================
  // 3. more than two dials (#644 item 3)
  // =========================================================================
  //
  // ⭐ **Why three is not two plus one.** A non-additive slider in the MIDDLE of
  // three is a state no two-dial rig has: it erases everything before it and is
  // then added to by everything after it, so the pose is neither the sum nor
  // the last dial alone. The cube measures that as its own closed form — the
  // same arithmetic with the weights of the erased dials set to 0 — rather than
  // as "something moved".
  //
  // 📐 **The density, and why.** 5 x 6 x 7 = 210 readings, each axis from the
  // bottom of its own mapping to the top: every axis carries its two endpoints
  // and three or more points strictly inside, the three lengths are pairwise
  // different over different spans so no cell's triple of times repeats
  // another's, and the total is larger than the 99 of the two-dial grid — the
  // third dial is not measured more thinly than the pair was.
  const SLIDER_ROLL_ROTATE = -18;
  const SLIDER_ROLL_X = 7;
  const SLIDER_TRIO: ComposedDial[] = [
    { name: 'yaw', bone: 'yaw-dial', property: 'rotate', dial: GRID_YAW, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 4 },
    { name: 'pitch', bone: 'pitch-dial', property: 'rotate', dial: GRID_PITCH, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 5 },
    { name: 'roll', bone: 'roll-dial', property: 'rotate', dial: { from: 10, to: 0, scale: 0.005 }, rotate: SLIDER_ROLL_ROTATE, x: SLIDER_ROLL_X, steps: 6 },
  ];
  const trioFloor = dialFloatFloor(SLIDER_TRIO);
  const trioRows = composedRows(SLIDER_TRIO);
  const trioAxes = SLIDER_TRIO.map((dial) => dialSamples(dial.dial, dial.steps));
  const trioCorner = (cell: ComposedCell): boolean =>
    cell.at.every((value, i) => value === trioAxes[i][0] || value === trioAxes[i][trioAxes[i].length - 1]);
  const trioGate = gateDials(SLIDER_TRIO);
  const trioCells = composedSweep(buildDialRig(SLIDER_TRIO), SLIDER_TRIO, trioRows);
  const trioOff = trioCells.filter((cell) => composedError(cell) > trioFloor);
  // Plant 1: the MIDDLE slider at the format default. Its own closed form is
  // the same sum with the weights of every dial before it set to 0.
  const middleData = buildDialRig(SLIDER_TRIO, [{}, { additive: false }, {}]);
  const middleAsErasing = composedSweep(middleData, SLIDER_TRIO, trioRows, [0, 1, 1]);
  const middleAsSum = composedSweep(middleData, SLIDER_TRIO, trioRows);
  const middleOff = middleAsErasing.filter((cell) => composedError(cell) > trioFloor);
  const middleMoved = middleAsSum.filter((cell) => composedError(cell) > trioFloor);
  // Plant 2: an easing on the middle animation, which every corner of the cube
  // reads as correct — `PS129`'s argument, one dimension up.
  const easedCells = composedSweep(buildDialRig(SLIDER_TRIO, [], 'pitch'), SLIDER_TRIO, trioRows);
  const easedMoved = easedCells.filter((cell) => composedError(cell) > trioFloor);
  const easedCorners = easedMoved.filter(trioCorner);
  const trioSaid: string[] = [
    ...(trioGate.failures.length === 0 && trioGate.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET')
      ? []
      : [`the three-dial fixture does not gate green: ${trioGate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
    ...trioOff.slice(0, 3).map((cell) => composedSays(SLIDER_TRIO, cell)),
    ...(middleOff.length === 0
      ? []
      : [`with the middle slider at the format default the cube is not the erasing arithmetic either — ${middleOff.length} of ${middleAsErasing.length} cells: ${composedSays(SLIDER_TRIO, worstComposedCell(middleAsErasing))}`]),
    ...(middleMoved.length > 0
      ? []
      : ['the middle slider left at the format default moved no cell of the cube, so this comparison is one that plant is blind to']),
    ...(easedMoved.length > 0
      ? []
      : ['an easing on the middle dial\'s own animation moved no cell of the cube, so the interior of a cube is measuring nothing a corner does not']),
    ...(easedCorners.length === 0
      ? []
      : [`the easing plant moved ${easedCorners.length} of the cube's corners, and the whole reason it is here is that a bezier meets its chord at both ends`]),
  ];
  const trioHeld = trioSaid.length === 0;
  say(
    'PS134_THREE_ADDITIVE_SLIDERS_ARE_THE_SAME_SUM_AND_A_NON_ADDITIVE_ONE_IN_THE_MIDDLE_IS_A_SHAPE_TWO_CANNOT_MAKE',
    trioHeld,
    probeDetail(
      trioHeld,
      trioSaid,
      `${trioAxes.map((axis) => axis.length).join(' x ')} = ${trioCells.length} readings of three dials, each from the bottom of ` +
        `its own mapping to the top: flag rotate and flag x are the closed-form sum at every one of them, worst ` +
        `${composedError(worstComposedCell(trioCells)).toExponential(3)} against a float64 floor of ${trioFloor.toExponential(3)} and a ` +
        `float32 emit bound of ${dialEmitBound(SLIDER_TRIO).toExponential(3)}. The two plants: the MIDDLE slider at the format ` +
        `default moves ${middleMoved.length} of ${middleAsSum.length} cells away from the sum and lands on the erasing ` +
        `arithmetic — the first dial dead, the third still adding — at every one of them to ` +
        `${composedError(worstComposedCell(middleAsErasing)).toExponential(3)}; an \`"ease": "${GRID_EASE}"\` on that same middle animation moves ` +
        `${easedMoved.length} of ${easedCells.length} cells and ${easedCorners.length} of the cube's ${trioRows.filter((at) => at.every((value, i) => value === trioAxes[i][0] || value === trioAxes[i][trioAxes[i].length - 1])).length} corners`,
      (count) => `${count} reading(s) of the cube are not the arithmetic:`,
    ),
    'issue #644 item 3: the sum over two says nothing about three until it is posed, and the card names the reason — a ' +
      'parameter face is `angle x angle x breath` rather than two axes. What three can state and two cannot is the ' +
      'middle plant: at the format default a middle slider is neither the sum nor the last dial alone, and the ' +
      'arithmetic it lands on names which dials are dead. That is measured as its own closed form rather than as a ' +
      'difference, so the control says what the rig DOES and not only that it changed',
  );

  // =========================================================================
  // 4. shared targets that are not a bone transform (#644 item 4)
  // =========================================================================
  //
  // 🚨 `A40`'s second clause says a slot colour, an attachment swap, a draw
  // order or a sequence IGNORES `add` — so `"additive": true` does not compose
  // them — and the rest of the timelines a slider can key were never posed under
  // two dials at all. The two controls below are the two halves of that, and
  // they differ in what can be claimed:
  //
  //  * where the timeline ignores the flag there is no arithmetic to hold it to,
  //    so the RULE is measured instead: the later slider in the `constraints`
  //    array puts its own animation there and the earlier one changes nothing —
  //    at every cell, both flags set to `true`. ⭐ The rejected readings are
  //    driven rather than argued: the same two sliders with the ARRAY ORDER
  //    swapped answer the other way, which refutes "the first wins", "the
  //    animation named first in the file wins" and "the flags decide it" in one
  //    measurement;
  //  * where it supports the flag the closed form is the same sum `PS128`
  //    states, over the kind's own setup value.
  //
  // ⚠️ **`sequence` is a named absence and not a measurement.** No rig spec
  // compiles to a sequence timeline — rigc's motion vocabulary has no such
  // track — so two sliders cannot share one today, and the clause below says so
  // by compiling the nearest spelling and reporting what the gate does with it.
  const SLIDER_KIND_BONES = [
    ...SLIDER_BONES,
    { name: 'thigh', parent: 'root', x: 0, y: 0, length: 20 },
    { name: 'shin', parent: 'thigh', x: 20, y: 0, length: 20 },
    { name: 'foot-target', parent: 'root', x: 30, y: -10 },
    { name: 'aim', parent: 'root', x: 0, y: 30, rotation: 40 },
    { name: 'tip', parent: 'block', x: 12, y: 0 },
  ];
  /** The mesh the deform kind keys, and the setup geometry its closed form is written against. */
  const SLIDER_MESH_VERTICES = [0, 0, 12, 0, 12, 8, 0, 8];
  const SLIDER_MESH = {
    type: 'mesh',
    image: 'block.png',
    path: 'block',
    uvs: [0, 0, 1, 0, 1, 1, 0, 1],
    triangles: [0, 1, 2, 0, 2, 3],
    vertices: SLIDER_MESH_VERTICES,
    hull: 4,
    width: 12,
    height: 8,
  };
  /** One shared target a slider's animation can key, and the closed form of ONE slider on it. */
  interface SharedTargetKind {
    /** What this target is, in the words `A40`'s own message uses. */
    kind: string;
    /** Extra rig blocks — slots, skins — merged over the probe rig. */
    rig: Record<string, unknown>;
    /**
     * The constraints a kind's animations key, which sit AFTER the dials.
     *
     * 🔒 That is the only order in which the constraint READS what the dials
     * wrote: the `constraints` array is the update order, so a constraint
     * declared before them updates with the pose it had and the composed value
     * is a write nothing reads (`A42`, issue #665). These fixtures sat that way
     * until then and measured the same numbers — the composition is in the
     * apply, and a pose holds it either way — so what moved is that the value
     * they read is now also the value the constraint runs on.
     */
    after: Array<Record<string, unknown>>;
    /** The animation slider `which` applies. */
    animation: (which: number) => Record<string, unknown>;
    /** The target's setup value, read off the rig spec and never off a pose. */
    setup: number[];
    /** What slider `which` ALONE puts there when its dial has reached `share` of its animation. */
    alone: (which: number, share: number) => number[];
    /** The value in words, for the sentence a FAIL prints. */
    describe: (values: number[]) => string;
    /** What the target holds after a pose. */
    read: (skeleton: Skeleton) => number[];
  }
  const SLIDER_RGBA_TO: number[][] = [
    [1, 0, 0, 1],
    [0, 0, 1, 1],
  ];
  const SLIDER_RGBA_SETUP = [1, 1, 1, 1];
  /**
   * The two-colour tint's seven channels — light r g b a, then dark r g b — for
   * the census row below (issue #690). Every value is a whole byte at 1/255, and
   * both dark and light move between the two animations, so a composition that
   * carried one half and dropped the other is visible.
   */
  const SLIDER_RGBA2_SETUP = [1, 1, 1, 1, 0.2, 0.2, 0.2];
  const SLIDER_RGBA2_TO: number[][] = [
    [1, 0, 0, 1, 1, 0.4, 0],
    [0, 0, 1, 1, 0, 0.4, 1],
  ];
  const SLIDER_SWAP_AT = 0.5;
  const SLIDER_IK_TO = [1, 0.25];
  const SLIDER_WIND_TO = [24, -9];
  const SLIDER_TRANSFORM_TO = [0.5, 0.25];
  const SLIDER_DEFORM_TO: number[][] = [
    [3, 0],
    [0, 6],
  ];
  /** The one vertex the deform keys, and where its pair sits in the attachment's own array. */
  const SLIDER_DEFORM_VERTEX = 1;
  /**
   * The keys a stepped kind is written with, and the ONE table its closed form
   * reads: `[time, state]`, where the state is 1 for the attachment shown / the
   * slot moved and 0 for the other. The third key repeats the second because a
   * motion spec's declared duration has to equal its last key time.
   */
  const steppedKeys = (which: number): Array<[number, number]> =>
    which === 0
      ? [[0, 1], [SLIDER_SWAP_AT, 0], [GRID_DURATION, 0]]
      : [[0, 0], [SLIDER_SWAP_AT, 1], [GRID_DURATION, 1]];
  /** A stepped timeline's value at a time: the last key at or before it. That is the FORMAT's rule for attachment and draw-order timelines, not a reading of one. */
  const steppedValueAt = (keys: Array<[number, number]>, time: number): number => {
    let held = keys[0][1];
    for (const [at, value] of keys) if (time >= at) held = value;
    return held;
  };
  const SLIDER_IGNORES_ADD: SharedTargetKind[] = [
    {
      kind: 'slot "marker" rgb',
      rig: {},
      after: [],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [{ slot: 'marker', property: 'rgba', keys: [{ t: 0, v: SLIDER_RGBA_SETUP }, { t: GRID_DURATION, v: SLIDER_RGBA_TO[which] }] }],
      }),
      setup: SLIDER_RGBA_SETUP,
      alone: (which, share) => SLIDER_RGBA_SETUP.map((at, i) => at + (SLIDER_RGBA_TO[which][i] - at) * share),
      describe: (values) => `rgba ${values.map((v) => v.toFixed(4)).join('/')}`,
      read: (skeleton) => {
        const colour = skeleton.slots.find((slot) => slot.data.name === 'marker')!.appliedPose.color;
        return [colour.r, colour.g, colour.b, colour.a];
      },
    },
    {
      kind: 'slot "marker" attachment',
      rig: {},
      after: [],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [
          {
            slot: 'marker',
            property: 'attachment',
            keys: steppedKeys(which).map(([t, shown]) => ({ t, v: shown === 1 ? 'marker' : null })),
          },
        ],
      }),
      setup: [1],
      alone: (which, share) => [steppedValueAt(steppedKeys(which), share * GRID_DURATION)],
      describe: (values) => `attachment ${values[0] === 1 ? '"marker"' : 'none'}`,
      read: (skeleton) => [skeleton.slots.find((slot) => slot.data.name === 'marker')!.appliedPose.attachment === null ? 0 : 1],
    },
    {
      kind: "the skeleton's drawOrder",
      rig: {},
      after: [],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [],
        // A key with no `offsets` restores the setup order, which is the
        // parser's own encoding — so `0` below is the setup and `1` is `block`
        // one place later, and the closed form reads the same two numbers.
        drawOrder: steppedKeys(which === 0 ? 1 : 0).map(([t, moved]) => ({ t, ...(moved === 1 ? { offsets: [{ slot: 'block', offset: 1 }] } : {}) })),
      }),
      setup: [0],
      alone: (which, share) => [steppedValueAt(steppedKeys(which === 0 ? 1 : 0), share * GRID_DURATION)],
      describe: (values) => `slot "block" drawn at index ${values[0]}`,
      read: (skeleton) => [skeleton.drawOrder.appliedPose.findIndex((slot) => slot.data.name === 'block')],
    },
    {
      kind: 'constraint "leg-ik" ikConstraint',
      rig: {},
      after: [{ name: 'leg-ik', type: 'ik', bones: ['thigh', 'shin'], target: 'foot-target', mix: 0 }],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [],
        ik: [{ constraint: 'leg-ik', keys: [{ t: 0, mix: 0 }, { t: GRID_DURATION, mix: SLIDER_IK_TO[which] }] }],
      }),
      setup: [0],
      alone: (which, share) => [SLIDER_IK_TO[which] * share],
      describe: (values) => `ik mix ${values[0].toFixed(6)}`,
      read: (skeleton) => [skeleton.findConstraint('leg-ik', IkConstraint)!.appliedPose.mix],
    },
  ];
  const SLIDER_SUPPORTS_ADD: SharedTargetKind[] = [
    {
      kind: 'slot "flat" deform of "flat"',
      rig: {
        slots: [
          { name: 'block', bone: 'block', attachment: 'block' },
          { name: 'flat', bone: 'root', attachment: 'flat' },
        ],
        skins: { default: { block: { block: { image: 'block.png' } }, flat: { flat: SLIDER_MESH } } },
      },
      after: [],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [],
        deform: [
          {
            slot: 'flat',
            attachment: 'flat',
            keys: [
              { t: 0, fromVertex: SLIDER_DEFORM_VERTEX, vertices: [0, 0] },
              { t: GRID_DURATION, fromVertex: SLIDER_DEFORM_VERTEX, vertices: SLIDER_DEFORM_TO[which] },
            ],
          },
        ],
      }),
      setup: SLIDER_MESH_VERTICES,
      alone: (which, share) =>
        SLIDER_MESH_VERTICES.map((at, i) =>
          i === SLIDER_DEFORM_VERTEX * 2 || i === SLIDER_DEFORM_VERTEX * 2 + 1
            ? at + SLIDER_DEFORM_TO[which][i - SLIDER_DEFORM_VERTEX * 2] * share
            : at,
        ),
      describe: (values) => `deform [${values.map((v) => v.toFixed(3)).join(', ')}]`,
      read: (skeleton) => Array.from(skeleton.slots.find((slot) => slot.data.name === 'flat')!.appliedPose.deform),
    },
    {
      kind: 'constraint "jiggle" physicsWind',
      rig: {},
      after: [
        { name: 'jiggle', type: 'physics', bone: 'tip', x: 1, y: 1, inertia: 0.5, strength: 100, damping: 0.85, mass: 1, wind: 0, gravity: 0, mix: 1 },
      ],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [{ physics: 'jiggle', property: 'wind', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [SLIDER_WIND_TO[which]] }] }],
      }),
      setup: [0],
      alone: (which, share) => [SLIDER_WIND_TO[which] * share],
      describe: (values) => `wind ${values[0].toFixed(6)}`,
      read: (skeleton) => [skeleton.findConstraint('jiggle', PhysicsConstraint)!.appliedPose.wind],
    },
    {
      kind: 'constraint "aim-shin" transformConstraintRotate',
      rig: {},
      after: [
        { name: 'aim-shin', type: 'transform', bones: ['shin'], source: 'aim', properties: { rotate: { to: { rotate: {} } } }, mixRotate: 0 },
      ],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [],
        transform: [{ constraint: 'aim-shin', keys: [{ t: 0, mixRotate: 0 }, { t: GRID_DURATION, mixRotate: SLIDER_TRANSFORM_TO[which] }] }],
      }),
      setup: [0],
      alone: (which, share) => [SLIDER_TRANSFORM_TO[which] * share],
      describe: (values) => `mixRotate ${values[0].toFixed(9)}`,
      read: (skeleton) => [skeleton.findConstraint('aim-shin', TransformConstraint)!.appliedPose.mixRotate],
    },
  ];
  /** The two dials every kind is read at: three readings each, from the bottom of the mapping to the top. */
  const SLIDER_KIND_DIALS: ComposedDial[] = [
    { name: 'yaw', bone: 'yaw-dial', property: 'rotate', dial: GRID_YAW, rotate: 0, x: 0, steps: 2 },
    { name: 'pitch', bone: 'pitch-dial', property: 'rotate', dial: GRID_PITCH, rotate: 0, x: 0, steps: 2 },
  ];
  /** Compile one kind's rig once, and hand back both the gate's report and a posable skeleton. */
  const compileKindRig = (
    kind: SharedTargetKind,
    order: number[],
    patches: Array<Record<string, unknown>> = [],
  ): { data: SkeletonData; report: ReturnType<typeof validate> } => {
    const dirs = writeProbeRig({
      bones: SLIDER_KIND_BONES,
      ...kind.rig,
      constraints: [
        ...order.map((which, seat) => dialConstraint(SLIDER_KIND_DIALS[which], patches[seat] ?? {})),
        ...kind.after,
      ],
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          archetype: 'static_probe',
          cut: 'static_probe',
          easings: {},
          animations: Object.fromEntries(order.map((which) => [`${SLIDER_KIND_DIALS[which].name}-pose`, kind.animation(which)])),
        },
        null,
        2,
      )}\n`,
    );
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    return {
      data: posableFromText(built.skeletonText, built.atlasText, dirs.outDir).data,
      report: validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: dirs.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      }),
    };
  };
  /** The largest magnitude a kind's own values carry, which is what its float64 floor is off. */
  const kindFloatFloor = (kind: SharedTargetKind): number =>
    Math.max(...[...kind.setup, ...kind.alone(0, 1), ...kind.alone(1, 1)].map((value) => Math.abs(value)), 1) *
    Number.EPSILON *
    GRID_FLOAT_OPS;
  const kindGridRows = composedRows(SLIDER_KIND_DIALS);
  /** The share each dial of a row has reached — the same map and ramp every control here uses. */
  const kindShares = (at: number[]): number[] => SLIDER_KIND_DIALS.map((dial, i) => dialShare(at[i], dial));
  const maxApart = (a: number[], b: number[]): number =>
    Math.max(...a.map((value, i) => Math.abs(value - (b[i] ?? Number.NaN))));

  const ignoreRows: string[] = [];
  const ignoreSays: string[] = [];
  for (const kind of SLIDER_IGNORES_ADD) {
    const floor = kindFloatFloor(kind);
    // 🔒 The clause that keeps "the later one alone" from being unfalsifiable:
    // two animations that put the SAME value there would satisfy it whichever
    // slider won, so the fixture has to make them differ somewhere on the grid.
    const apart = Math.max(
      ...kindGridRows.flatMap((at) => kindShares(at).map((share) => maxApart(kind.alone(0, share), kind.alone(1, share)))),
    );
    if (apart <= floor) {
      ignoreRows.push(
        `${kind.kind}: the two animations put the same value there at every cell of the grid, so "the later slider alone" and ` +
          '"the earlier slider alone" are the same sentence and this kind distinguishes nothing',
      );
    }
    const orders: Array<[string, number[]]> = [
      ['as declared', [0, 1]],
      ['with the array order swapped', [1, 0]],
    ];
    const seen: string[] = [];
    for (const [label, order] of orders) {
      const { data, report } = compileKindRig(kind, order);
      const later = order[order.length - 1];
      let worst = 0;
      let worstSaid = '';
      for (const at of kindGridRows) {
        const shares = kindShares(at);
        const got = kind.read(skeletonPosedAt(data, SLIDER_KIND_DIALS, at));
        const want = kind.alone(later, shares[later]);
        const apart = maxApart(got, want);
        if (apart > worst) {
          worst = apart;
          worstSaid =
            `${SLIDER_KIND_DIALS.map((dial, i) => `${dial.name} ${at[i].toFixed(3)}°`).join(' x ')}: ${kind.kind} holds ` +
            `${kind.describe(got)} and slider "${SLIDER_KIND_DIALS[later].name}" alone requires ${kind.describe(want)}`;
        }
      }
      if (worst > floor) {
        ignoreRows.push(`${kind.kind} ${label} — ${worstSaid} (off by ${worst.toExponential(3)}, floor ${floor.toExponential(3)})`);
      }
      // The strict half of "the earlier one contributes nothing": with the later
      // dial held, every reading of the earlier one has to give the same value.
      let spread = 0;
      for (const held of dialSamples(SLIDER_KIND_DIALS[later].dial, SLIDER_KIND_DIALS[later].steps)) {
        const values = dialSamples(SLIDER_KIND_DIALS[1 - later].dial, SLIDER_KIND_DIALS[1 - later].steps).map((moving) => {
          const at = later === 0 ? [held, moving] : [moving, held];
          return kind.read(skeletonPosedAt(data, SLIDER_KIND_DIALS, at));
        });
        for (const value of values) spread = Math.max(spread, maxApart(value, values[0]));
      }
      if (spread > floor) {
        ignoreRows.push(
          `${kind.kind} ${label}: the EARLIER dial moves it by as much as ${spread.toExponential(3)}, so "the later one alone" is not what this target holds`,
        );
      }
      const named = report.failures.filter((failure) => failure.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET' && failure.detail.includes(kind.kind));
      if (named.length === 0) {
        ignoreRows.push(
          `${kind.kind} ${label}: A40 did not refuse this rig by that name, and the rule measured here is the one it exists to refuse — it said [${report.failures.map((f) => f.assertion).join(', ') || 'nothing'}]`,
        );
      }
      seen.push(`${label}: ${kind.describe(kind.alone(later, 1))} at the top of "${SLIDER_KIND_DIALS[later].name}"`);
    }
    ignoreSays.push(`${kind.kind} — ${seen.join('; ')}`);
  }
  // The absence, stated by compiling the nearest spelling a rig spec has.
  let sequenceSaid = 'compiled a sequence timeline';
  {
    const dirs = writeProbeRig({
      bones: SLIDER_KIND_BONES,
      constraints: [dialConstraint(SLIDER_KIND_DIALS[0])],
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          archetype: 'static_probe',
          cut: 'static_probe',
          easings: {},
          animations: {
            'yaw-pose': {
              duration: GRID_DURATION,
              loop: false,
              tracks: [{ slot: 'marker', property: 'sequence', keys: [{ t: 0, v: [0, 0, 0, 0] }, { t: GRID_DURATION, v: [1, 0, 0, 0] }] }],
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    try {
      const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
      const report = validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: dirs.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      });
      sequenceSaid =
        report.failures.length === 0
          ? 'compiled and gated green, so a sequence timeline IS reachable and this absence is no longer one'
          : `compiled an rgba-shaped timeline under that name and the gate refused it: ${report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`;
    } catch (error) {
      sequenceSaid = `refused at compile: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  if (sequenceSaid.includes('gated green')) {
    ignoreRows.push(`the sequence absence: a slot track spelled \`sequence\` ${sequenceSaid}`);
  }
  const ignoreHeld = ignoreRows.length === 0;
  say(
    'PS135_A_SHARED_TARGET_THAT_IGNORES_ADD_IS_WHAT_THE_LAST_SLIDER_IN_THE_ARRAY_PUTS_THERE_AND_THE_FLAGS_DO_NOT_MOVE_IT',
    ignoreHeld,
    probeDetail(
      ignoreHeld,
      ignoreRows,
      `${SLIDER_IGNORES_ADD.length} kinds of shared target that ignore \`add\`, each under two sliders BOTH declaring ` +
        `\`"additive": true\`, read at ${kindGridRows.length} cells of the two dials and then again with the ` +
        `\`constraints\` array order swapped: ${ignoreSays.join('; ')}. At every cell the target is what the LAST slider ` +
        'in the array puts there, the earlier dial moves it by nothing at all, and the winner follows the array rather ' +
        'than the flags or the animation names. A40 refuses every one of them by name. ⭐ The ik constraint among them is ' +
        'declared AFTER both dials since #665, so the mix they fight over is the mix that constraint updates on rather ' +
        `than a write nothing reads — the readings are unchanged either way. ⚠️ NAMED ABSENCE — \`sequence\`: ` +
        `no rig spec reaches a sequence timeline, and the nearest spelling ${sequenceSaid}`,
      (count) => `${count} reading(s) of a shared non-bone target are not the rule:`,
    ),
    'issue #644 item 4: `A40` enumerates four timelines that ignore the flag and the tree posed none of them — the ' +
      'refusal stood on the runtime\'s `Timeline.additive` rather than on a pose anybody took. What a face author ' +
      'needs is not that it is refused but WHAT happens, because the answer decides which dial to key the property ' +
      'from: the last one in the array wins the whole property, so a second dial on a slot colour silently owns it. ' +
      'The swapped order is the control that makes that a measurement rather than a reading of the source — "the ' +
      'first wins" and "the animation named first wins" both predict the same answer twice, and this gets two',
  );

  const addRows: string[] = [];
  const addSays: string[] = [];
  for (const kind of SLIDER_SUPPORTS_ADD) {
    const floor = kindFloatFloor(kind);
    const { data, report } = compileKindRig(kind, [0, 1]);
    let worst = 0;
    let worstSaid = '';
    for (const at of kindGridRows) {
      const shares = kindShares(at);
      const got = kind.read(skeletonPosedAt(data, SLIDER_KIND_DIALS, at));
      const want = kind.setup.map((base, i) => base + (kind.alone(0, shares[0])[i] - base) + (kind.alone(1, shares[1])[i] - base));
      const apart = maxApart(got, want);
      if (apart > worst) {
        worst = apart;
        worstSaid =
          `${SLIDER_KIND_DIALS.map((dial, i) => `${dial.name} ${at[i].toFixed(3)}°`).join(' x ')}: ${kind.kind} holds ` +
          `${kind.describe(got)} and the sum requires ${kind.describe(want)}`;
      }
    }
    if (worst > floor) addRows.push(`${kind.kind} — ${worstSaid} (off by ${worst.toExponential(3)}, floor ${floor.toExponential(3)})`);
    if (report.failures.length > 0) {
      addRows.push(`${kind.kind}: two additive sliders on it do not gate green — ${report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`);
    }
    // The plant, on the same fixture: the later slider at the format default.
    // Its own closed form is the later slider alone, and it has to differ from
    // the sum somewhere or this kind distinguishes nothing.
    const plant = compileKindRig(kind, [0, 1], [{}, { additive: false }]);
    let plantWorst = 0;
    let plantApart = 0;
    for (const at of kindGridRows) {
      const shares = kindShares(at);
      const got = kind.read(skeletonPosedAt(plant.data, SLIDER_KIND_DIALS, at));
      const alone = kind.alone(1, shares[1]);
      const sum = kind.setup.map((base, i) => kind.alone(0, shares[0])[i] + kind.alone(1, shares[1])[i] - base);
      plantWorst = Math.max(plantWorst, maxApart(got, alone));
      plantApart = Math.max(plantApart, maxApart(alone, sum));
    }
    if (plantWorst > floor) {
      addRows.push(`${kind.kind}: with the later slider at the format default the target is not that slider alone either — off by ${plantWorst.toExponential(3)}`);
    }
    if (plantApart <= floor) {
      addRows.push(`${kind.kind}: "the later slider alone" and "the sum" are the same numbers on this fixture, so the plant distinguishes nothing`);
    }
    addSays.push(
      `${kind.kind} worst ${worst.toExponential(3)} (floor ${floor.toExponential(3)}), and at the format default it collapses to the later slider alone, ` +
        `which is ${plantApart.toExponential(3)} away from the sum`,
    );
  }
  const addHeld = addRows.length === 0;
  say(
    'PS136_A_SHARED_TARGET_THAT_SUPPORTS_ADD_IS_THE_SAME_CLOSED_FORM_SUM_OVER_ITS_OWN_SETUP_VALUE',
    addHeld,
    probeDetail(
      addHeld,
      addRows,
      `${SLIDER_SUPPORTS_ADD.length} kinds of shared target that support \`add\` — a mesh deform, a physics wind and a ` +
        `transform constraint's rotate mix — under two additive sliders at ${kindGridRows.length} cells each: ` +
        `${addSays.join('; ')}. Every one of them gates green, which is the other half of A40's own claim — and since #665 that ` +
        'includes A42: the physics and transform constraints are declared AFTER the two dials, so the value the pair composes ' +
        'is the value the constraint runs on. The arithmetic is the same in the order these fixtures used to sit in, which is ' +
        'exactly why nothing caught it',
      (count) => `${count} reading(s) of a shared additive target are not the sum:`,
    ),
    'the same card item, from the side where an arithmetic exists. `A40` names four kinds it refuses and passes ' +
      'everything else, and "everything else" had been posed nowhere: a deform, a constraint mix and a physics value ' +
      'under two dials are the three the card names. They are the same sum as a bone transform, over each target\'s ' +
      'own setup value — which is what makes a breath dial and a yaw dial able to share a mesh. The plant is the ' +
      'flag, and it is required to land on the OTHER closed form rather than merely to move',
  );

  // =========================================================================
  // 5. `loop: true` (#644 item 5)
  // =========================================================================
  //
  // 🚨 `Slider.update` has two branches and `PS128`'s grid is on one of them.
  // `loop: false` is `Math.max(0, time)` — a floor, and the last frame is held
  // above the duration. `loop: true` is `duration + (time % duration)`, which
  // `Animation.apply` then takes `% duration` of, so the pair is a POSITIVE
  // MODULO: nothing is ever held, a negative time wraps up rather than clamping
  // to zero, and ⭐ the frame at `duration` is unreachable — a dial at the top
  // of its own range shows the animation's FIRST frame, not its last.
  const SLIDER_LOOP: ComposedDial[] = [
    { name: 'yaw', bone: 'yaw-dial', property: 'rotate', dial: GRID_YAW, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 24, loop: true },
    { name: 'pitch', bone: 'pitch-dial', property: 'rotate', dial: GRID_PITCH, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10 },
  ];
  /**
   * The looping axis, derived from the dial's own mapping: one duration below
   * the bottom of the range to two above the top, so the sweep crosses the wrap
   * three times and lands on it exactly four.
   */
  const loopSpan = dialTop(SLIDER_LOOP[0].dial) - SLIDER_LOOP[0].dial.from;
  const loopAxis = Array.from(
    { length: SLIDER_LOOP[0].steps + 1 },
    (_, i) => SLIDER_LOOP[0].dial.from - loopSpan + (4 * loopSpan * i) / SLIDER_LOOP[0].steps,
  );
  const loopRows = composedRows(SLIDER_LOOP, [loopAxis, dialSamples(SLIDER_LOOP[1].dial, SLIDER_LOOP[1].steps)]);
  const loopFloor = dialFloatFloor(SLIDER_LOOP);
  const loopGate = gateDials(SLIDER_LOOP);
  const loopData = buildDialRig(SLIDER_LOOP);
  const loopCells = composedSweep(loopData, SLIDER_LOOP, loopRows);
  const loopOff = loopCells.filter((cell) => composedError(cell) > loopFloor);
  // The other branch, as a model and as a rig: `loop: false` on the same
  // mapping is `Math.max(0, time)` and a held last frame.
  const heldDials = SLIDER_LOOP.map((dial) => ({ ...dial, loop: false }));
  const asHeld = composedSweep(loopData, heldDials, loopRows);
  const heldApart = asHeld.filter((cell) => composedError(cell) > loopFloor);
  const plantCells = composedSweep(buildDialRig(heldDials), heldDials, loopRows);
  const plantOff = plantCells.filter((cell) => composedError(cell) > loopFloor);
  // The wrap itself: the readings whose time is a whole number of durations.
  const onTheWrap = loopRows.filter((at) => Number.isInteger(mappedDialTime(at[0], SLIDER_LOOP[0].dial)));
  const wrapWrong = onTheWrap.filter((at) => dialShare(at[0], SLIDER_LOOP[0]) !== 0);
  const loopSaid: string[] = [
    ...(loopGate.failures.length === 0 && loopGate.passed.includes('A37_SLIDER_CONSTRAINT_EFFECTIVE')
      ? []
      : [`the looping fixture does not gate green: ${loopGate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ') || 'A37 did not run on it'}`]),
    ...loopOff.slice(0, 3).map((cell) => composedSays(SLIDER_LOOP, cell)),
    ...(heldApart.length > 0
      ? []
      : ['the held model and the wrapping model agree on every cell of this sweep, so nothing here is on the `loop` branch at all']),
    ...(plantOff.length === 0
      ? []
      : [`with \`"loop": true\` removed from the rig spec the same sweep is not the held arithmetic either — ${plantOff.length} of ${plantCells.length} cells: ${composedSays(heldDials, worstComposedCell(plantCells))}`]),
    ...(onTheWrap.length > 0
      ? []
      : ['no reading of this sweep lands exactly on a whole duration, so the clause below about the unreachable last frame is about no cell']),
    ...(wrapWrong.length === 0
      ? []
      : [`${wrapWrong.length} reading(s) whose time is a whole number of durations do not wrap to the animation's first frame`]),
  ];
  const loopHeld = loopSaid.length === 0;
  say(
    'PS137_A_LOOPING_SLIDER_IS_A_POSITIVE_MODULO_OF_ITS_OWN_TIME_AND_NEVER_REACHES_ITS_LAST_FRAME',
    loopHeld,
    probeDetail(
      loopHeld,
      loopSaid,
      `${loopAxis.length} x ${dialSamples(SLIDER_LOOP[1].dial, SLIDER_LOOP[1].steps).length} = ${loopCells.length} readings, the looping dial ` +
        `swept from ${loopAxis[0].toFixed(3)}° to ${loopAxis[loopAxis.length - 1].toFixed(3)}° — one duration below its own range and two ` +
        `above it — against \`((time % duration) + duration) % duration\`: worst ${composedError(worstComposedCell(loopCells)).toExponential(3)} ` +
        `against a float64 floor of ${loopFloor.toExponential(3)}. The branch is load-bearing on ${heldApart.length} of ` +
        `${loopCells.length} cells, where \`Math.max(0, time)\` and a held last frame would give something else (worst ` +
        `${composedError(worstComposedCell(asHeld)).toExponential(3)}), and removing \`"loop": true\` from the rig spec lands the same sweep ` +
        `on that held arithmetic exactly. ⭐ ${onTheWrap.length} reading(s) put the time on a whole number of durations — the top of ` +
        "the dial among them — and every one of them poses the animation's FIRST frame",
      (count) => `${count} reading(s) of the looping sweep are not the wrap:`,
    ),
    'issue #644 item 5: `Slider.update`\'s `duration + (time % duration)` is on no cell of `PS128`\'s grid, and it is ' +
      'not a corner case — it is the branch a face axis takes if anybody writes `"loop": true`, and what it does to ' +
      'the TOP of the dial is the opposite of what the other branch does. The held model is measured beside it rather ' +
      'than described, so the control cannot pass on a sweep that never leaves the duration, and the plant is the ' +
      'flag itself: with it removed the same readings land on the held arithmetic, which is the other half of the ' +
      'refusal `PS42` already states for the circle',
  );

  // --- the residual #644 left, item by item (#652) --------------------------
  //
  // ⭐ #644 closed on five branches and counted what it had NOT reached: four
  // `local: false` reader configurations, 21 of the motion vocabulary's 30
  // timeline spellings, and three branches of the slider format no card had
  // touched. The controls below are that list, and the arithmetic is still the
  // one `PS128` states — what changes is the reading, the target, or how many
  // dials there are.
  //
  // 🔒 Two shapes are refused here exactly as they are above: a prediction taken
  // by applying the same animation through spine-core, and a tolerance wide
  // enough to make one unnecessary. Where a reading is inexact the bound is
  // derived from the runtime's own published constants and the LOCAL twin of the
  // same rig has to come in at the float64 floor, which is what makes it a bound
  // rather than slack.

  /** Where the flag's sibling sits, stated ONCE so a bone kind's setup and the rig spec cannot disagree. */
  const VANE_PLACE = { x: 24, y: 0 };
  /**
   * The bones every control below shares.
   *
   * 🚨 `turn-a` and `turn-b` are TURNED, and that is the whole reason they
   * exist: a world `scaleX` reading is `sqrt(a² + c²)`, and on a bone at
   * rotation 0 that is `|scaleX|` EXACTLY — the root's own shear enters `a`
   * multiplied by the bone's own sine, which is zero there. A residue that is
   * not measurable on the fixture is a bound nobody can check.
   */
  const RESIDUAL_BONES = [
    ...SLIDER_KIND_BONES,
    { name: 'turn-a', parent: 'root', x: 10, y: 0, rotation: 40 },
    { name: 'turn-b', parent: 'root', x: 30, y: 0, rotation: 25 },
    { name: 'breath-dial', parent: 'root', x: -60, y: 0 },
    { name: 'vane', parent: 'root', x: VANE_PLACE.x, y: VANE_PLACE.y, length: 16 },
    { name: 'rider', parent: 'root', x: 0, y: 0, length: 20 },
  ];
  /** `buildDialRig` and `gateDials` one bone list over, for the controls that need a turned dial or a fourth one. */
  const residualBuild = (
    dials: ComposedDial[],
    patches: Array<Record<string, unknown>> = [],
    eased?: string,
  ): SkeletonData =>
    timelinePosable(
      writeProbeRig({ bones: RESIDUAL_BONES, constraints: dials.map((dial, i) => dialConstraint(dial, patches[i] ?? {})) }),
      dialMotion(dials, eased),
    ).data;
  const residualGate = (dials: ComposedDial[]): ReturnType<typeof validate> =>
    gateProbe(
      writeProbeRig({ bones: RESIDUAL_BONES, constraints: dials.map((dial) => dialConstraint(dial)) }),
      dialMotion(dials),
    );

  // =========================================================================
  // 1. the four `local: false` readers #644 did not reach (#652 item 1)
  // =========================================================================
  //
  // 🚨 `PS133` posed world `rotate` and world `x`. The other four are the ones
  // whose mapping the guide calls non-affine — `sqrt` for the two scales, a
  // difference of two `atan2` calls for `shearY` — and the question the card
  // asks is what that does to the BOUND.
  //
  // ⭐ Measured, it does nothing to the bound and everything to the DOMAIN. A
  // `sqrt` is not a curve in the reading: `sqrt(a² + c²)` with the driven field
  // in both terms is `|value|`, so the negative half of a world scale axis is
  // not a second half — it is the positive half again, which is the circle's own
  // shape one reader over. `shearY` folds the same way at 360°, at a seam that
  // moves with the bone's orientation. So each residue below is still ONE
  // float32-π term, derived from the runtime's published constants:
  //
  //   * `y` — `worldY = parent.c × X + parent.d × Y + parent.worldY`, and the
  //     root's `c` is `sinDeg(0)`, which is 0 exactly, while its `d` is
  //     `sinDeg(90)`, which is short of 1 by that constant's own residue;
  //   * `scaleX` / `scaleY` — the root's `b` enters through the bone's own sine
  //     and cosine, each at most 1, so one root-shear per unit of scale;
  //   * `shearY` — TWO `atan2` readings, each perturbed by at most the root's
  //     shear in radians, so two of that term in degrees.
  const WORLD_RESIDUE: Record<'y' | 'scaleX' | 'scaleY' | 'shearY', (span: number) => number> = {
    y: (span) => span * Math.abs(1 - MathUtils.sinDeg(90)),
    scaleX: (span) => span * SLIDER_ROOT_SHEAR,
    scaleY: (span) => span * SLIDER_ROOT_SHEAR,
    shearY: () => 2 * MathUtils.radDeg * SLIDER_ROOT_SHEAR,
  };
  type WorldResidualProperty = keyof typeof WORLD_RESIDUE;
  interface WorldResidualDial extends ComposedDial {
    property: WorldResidualProperty;
  }
  /** The largest magnitude this dial's own range asks the reader for — from the mapping, not from a sweep. */
  const readerSpan = (dial: ComposedDial): number => Math.max(Math.abs(dial.dial.from), Math.abs(dialTop(dial.dial)));
  /** The reading residue carried through each dial's mapping and ramp, per property, summed — `PS133`'s shape with this card's four readers in it. */
  const residualWorldBound = (dials: WorldResidualDial[]): number =>
    Math.max(
      ...(['rotate', 'x'] as const).map((field) =>
        dials.reduce(
          (sum, dial) =>
            sum + (WORLD_RESIDUE[dial.property](readerSpan(dial)) * Math.abs(dial.dial.scale) * Math.abs(dial[field])) / GRID_DURATION,
          0,
        ),
      ),
    ) + dialFloatFloor(dials);

  /**
   * One pair, the axis whose reader folds, and the axis that has to prove the
   * fold is the reader's.
   *
   * `move` is the displacement applied to one axis of the grid and `back` is
   * what the reader returns for the displaced value. Applied to the FOLDING
   * axis, the cells have to stay inside the bound; applied to the other axis of
   * the same pair, the same pair of functions has to be far outside it — without
   * that half, "it aliases" is a sentence about a rig where the dial does
   * nothing.
   */
  interface WorldFold {
    what: string;
    folds: number;
    control: number;
    move: (value: number) => number;
    back: (value: number) => number;
    /** True when the displaced reading crosses the reader's `atan2` branch, which costs ONE more float32-π term than an in-range cell does. */
    wraps: boolean;
  }
  /** The in-range bound plus that branch term, carried through the folding dial's own mapping — derived, not widened. */
  const residualFoldBound = (dials: WorldResidualDial[], fold: WorldFold): number =>
    residualWorldBound(dials) +
    (fold.wraps
      ? Math.max(
          ...(['rotate', 'x'] as const).map(
            (field) => (SLIDER_WRAP_RESIDUE * Math.abs(dials[fold.folds].dial.scale) * Math.abs(dials[fold.folds][field])) / GRID_DURATION,
          ),
        )
      : 0);
  const WORLD_RESIDUAL_PAIRS: Array<{ dials: [WorldResidualDial, WorldResidualDial]; fold: WorldFold }> = [
    {
      dials: [
        { name: 'yaw', bone: 'yaw-dial', property: 'y', dial: { from: 0, to: 0, scale: 0.02 }, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 8, local: false },
        { name: 'pitch', bone: 'turn-b', property: 'scaleX', dial: { from: 1, to: 0, scale: 0.5 }, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10, local: false },
      ],
      fold: {
        what: 'a world scale reading is `sqrt(a² + c²)`, so the dial negated reads its own magnitude',
        folds: 1,
        control: 0,
        move: (value) => -value,
        back: (value) => Math.abs(value),
        wraps: false,
      },
    },
    {
      dials: [
        { name: 'yaw', bone: 'turn-a', property: 'scaleY', dial: { from: 1, to: 0, scale: 0.25 }, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 8, local: false },
        { name: 'pitch', bone: 'turn-b', property: 'shearY', dial: { from: 0, to: 0, scale: 0.02 }, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10, local: false },
      ],
      fold: {
        what: 'a world `shearY` reading is a difference of two `atan2` calls, so a whole turn below the range reads as the range',
        folds: 1,
        control: 0,
        move: (value) => value - 360,
        back: (value) => value + 360,
        wraps: true,
      },
    },
  ];

  const residualReaderRows: string[] = [];
  const residualReaderSays: string[] = [];
  for (const { dials: pair, fold } of WORLD_RESIDUAL_PAIRS) {
    const dials: WorldResidualDial[] = [...pair];
    const rows = composedRows(dials);
    const floor = dialFloatFloor(dials);
    const bound = residualWorldBound(dials);
    const gate = residualGate(dials);
    const data = residualBuild(dials);
    const cells = composedSweep(data, dials, rows);
    const worst = composedError(worstComposedCell(cells));
    const label = `${pair[0].property} x ${pair[1].property}`;
    // The same two mappings and amplitudes read locally: the lower half of the bound.
    const twin = dials.map((dial) => ({ ...dial, local: true }));
    const twinWorst = composedError(worstComposedCell(composedSweep(residualBuild(twin), twin, rows)));
    // The fold, and the axis that has to refuse the same prediction.
    const displaced = (index: number): number[][] => rows.map((at) => at.map((value, i) => (i === index ? fold.move(value) : value)));
    const readBack = (index: number) => (at: number[]): number[] => at.map((value, i) => (i === index ? fold.back(value) : value));
    const foldedCells = composedSweep(data, dials, displaced(fold.folds), undefined, readBack(fold.folds));
    const controlCells = composedSweep(data, dials, displaced(fold.control), undefined, readBack(fold.control));
    const foldedWorst = composedError(worstComposedCell(foldedCells));
    const controlWorst = composedError(worstComposedCell(controlCells));
    // The plant, data: the later slider left at the format default, which has its
    // own closed form — the same sum with the first dial's weight set to 0.
    const plantData = residualBuild(dials, [{}, { additive: false }]);
    const plantAsErasing = composedSweep(plantData, dials, rows, [0, 1]);
    const plantAsSum = composedSweep(plantData, dials, rows);
    if (gate.failures.length > 0 || !gate.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET')) {
      residualReaderRows.push(
        `${label}: the fixture does not gate green, so every cell of it reads a rig the validator refuses: ` +
          `${gate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ') || 'A40 did not run on it'}`,
      );
    }
    for (const cell of cells.filter((one) => composedError(one) > bound).slice(0, 3)) {
      residualReaderRows.push(`${label} — ${composedSays(dials, cell)}, past the ${bound.toExponential(3)} the readers can account for`);
    }
    if (worst <= floor) {
      residualReaderRows.push(
        `${label}: the world readers cost this grid ${worst.toExponential(3)}, at or under the float64 floor of ` +
          `${floor.toExponential(3)} — the bound above is then satisfied by a fixture that never tests it`,
      );
    }
    if (twinWorst > floor) {
      residualReaderRows.push(
        `${label}: the same two mappings read \`local: true\` are off by ${twinWorst.toExponential(3)}, past the float64 floor ` +
          `of ${floor.toExponential(3)} — so the gap above is not the world reader's`,
      );
    }
    const folded = residualFoldBound(dials, fold);
    if (foldedWorst > folded) {
      residualReaderRows.push(
        `${label}: ${fold.what} — but predicted from what the reader returns the displaced cells are off by ` +
          `${foldedWorst.toExponential(3)}, past the ${folded.toExponential(3)} bound`,
      );
    }
    if (controlWorst <= folded) {
      residualReaderRows.push(
        `${label}: the SAME displacement on the \`${pair[fold.control].property}\` axis is off by only ` +
          `${controlWorst.toExponential(3)}, inside the bound — so this pair's fold is not a property of its reader and the clause above names nothing`,
      );
    }
    if (plantAsErasing.filter((cell) => composedError(cell) > bound).length > 0) {
      residualReaderRows.push(
        `${label}: with the later slider at the format default the grid is not the erasing arithmetic either — ` +
          `${composedSays(dials, worstComposedCell(plantAsErasing))}`,
      );
    }
    if (plantAsSum.filter((cell) => composedError(cell) > bound).length === 0) {
      residualReaderRows.push(`${label}: the later slider left at the format default moved no cell, so this comparison is one that plant is blind to`);
    }
    residualReaderSays.push(
      `${label} worst ${worst.toExponential(3)} over ${cells.length} cells against a derived reader bound of ${bound.toExponential(3)} ` +
        `(float64 floor ${floor.toExponential(3)}, the same two mappings read \`local: true\` ${twinWorst.toExponential(3)}); ` +
        `${displaced(fold.folds).length} displaced cell(s) of the \`${pair[fold.folds].property}\` axis read back at ` +
        `${foldedWorst.toExponential(3)} while the same displacement on \`${pair[fold.control].property}\` is ${controlWorst.toExponential(3)} away; ` +
        `the format default on the later slider moves ${plantAsSum.filter((cell) => composedError(cell) > bound).length} of ${plantAsSum.length} cells onto the erasing arithmetic`,
    );
  }
  const residualReadersHeld = residualReaderRows.length === 0;
  say(
    'PS138_THE_FOUR_WORLD_READERS_LEFT_COMPOSE_BY_THE_SAME_SUM_AND_THEIR_NON_AFFINE_HALF_IS_A_FOLD_RATHER_THAN_A_CURVE',
    residualReadersHeld,
    probeDetail(
      residualReadersHeld,
      residualReaderRows,
      `${WORLD_RESIDUAL_PAIRS.length} pairs of \`local: false\` dials — the four readers #644 did not reach, two per pair — ` +
        `each swept at ${composedRows([...WORLD_RESIDUAL_PAIRS[0].dials]).length} cells of its own two mappings: ${residualReaderSays.join('; ')}. ` +
        '⇒ the composition is the same closed-form sum, the residue is ONE float32-π term per reader derived from ' +
        '`sinDeg(90)` and `cosDeg(90)`, and what `sqrt` and the `atan2` window do is FOLD the axis rather than bend it — ' +
        'the displaced half is not unreachable, it poses as the half it aliases onto',
      (count) => `${count} clause(s) of the world-reading measurement did not hold:`,
    ),
    'issue #652 item 1: `PS133` posed two of the twelve `property` x `local` configurations under two dials and #644\'s ' +
      'own §10 named the four it left — the ones whose world mapping is not affine, which is the reason to expect ' +
      'something there. What was unmeasured is two things of opposite kind: whether the composition is still the sum ' +
      '(it is), and what the non-affinity costs. The second is the finding: it costs nothing in the bound and it ' +
      'takes away half the domain, so a squash axis authored through negative scale gets the mirror of the dial ' +
      'without a word from anything. Each pair carries its own negative control — the same displacement on the OTHER ' +
      'axis, which must not read back — because "it aliases" is unfalsifiable on a dial that moves nothing',
  );

  // =========================================================================
  // 2. a dial that moves another dial's authority (#652 item 2)
  // =========================================================================
  //
  // 🚨 A slider's own `mix` is a timeline, and `SliderMixTimeline.additive` is
  // TRUE — so one slider's animation can key another slider's authority, and
  // nothing in this tree had ever posed it. What it decides is whether
  // authority itself composes, which is a sentence `docs/FACE.md` §8 was not
  // allowed to write until there was a measurement under it.
  //
  // ⭐ It composes, and it composes as a PRODUCT rather than a sum — the driven
  // dial's whole contribution is scaled by the driving dial's reading:
  //
  //     posed = setup + share_driver x amp_driver              the driver's own ramp
  //                   + share_driver x share_driven x amp_driven
  //
  // ⚠️ And it only composes DOWNWARD through the `constraints` array. A slider
  // reads its own `appliedPose.mix` when its turn comes, and the array is the
  // update order, so a dial that keys the mix of a slider EARLIER than itself
  // writes a value that slider has already stopped reading: the pose is reset
  // from the constraint's own pose on the next frame and the second axis is
  // dead at every cell, with a green gate over it. That is the same rule
  // `PS135` measured for a target that ignores `add`, arrived at for a
  // completely different reason — there it is who writes last, here it is who
  // READS last.
  //
  // 🔒 A40 does not compare such a pair at all: a slider whose `mix` is keyed
  // leaves its `authoritative` set by construction. The verdict is printed
  // rather than asserted, because a version of A40 that did reach this case
  // would be an improvement and a clause requiring today's SKIP would go red on
  // it.
  const AUTHORITY_TOP = 1;
  /** `gridRamp` with extra tracks on the same animation — the driver keys the flag AND the other slider's mix. */
  const rampCarrying = (rotate: number, x: number, extra: Array<Record<string, unknown>>): Record<string, unknown> => ({
    duration: GRID_DURATION,
    loop: false,
    tracks: [
      { bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [rotate] }] },
      { bone: 'flag', property: 'translate', keys: [{ t: 0, v: [0, 0] }, { t: GRID_DURATION, v: [x, 0] }] },
      ...extra,
    ],
  });
  const AUTHORITY_DRIVER: ComposedDial = {
    name: 'yaw', bone: 'yaw-dial', property: 'rotate', dial: GRID_YAW, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 8,
  };
  const AUTHORITY_DRIVEN: ComposedDial = {
    name: 'pitch', bone: 'pitch-dial', property: 'rotate', dial: GRID_PITCH, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10,
  };
  const authorityMotion = (): Record<string, unknown> => ({
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {
      [`${AUTHORITY_DRIVER.name}-pose`]: rampCarrying(AUTHORITY_DRIVER.rotate, AUTHORITY_DRIVER.x, [
        { slider: AUTHORITY_DRIVEN.name, property: 'mix', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [AUTHORITY_TOP] }] },
      ]),
      [`${AUTHORITY_DRIVEN.name}-pose`]: rampCarrying(AUTHORITY_DRIVEN.rotate, AUTHORITY_DRIVEN.x, []),
    },
  });
  /** The pair in one array order, with whatever the case patches over the driven slider. */
  const authorityRun = (
    order: ComposedDial[],
    drivenPatch: Record<string, unknown>,
  ): { data: SkeletonData; report: ReturnType<typeof validate> } => {
    const dirs = writeProbeRig({
      bones: RESIDUAL_BONES,
      constraints: order.map((dial) => dialConstraint(dial, dial === AUTHORITY_DRIVEN ? drivenPatch : {})),
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(authorityMotion(), null, 2)}\n`);
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    return {
      data: posableFromText(built.skeletonText, built.atlasText, dirs.outDir).data,
      report: validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: dirs.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      }),
    };
  };
  const AUTHORITY_DIALS = [AUTHORITY_DRIVER, AUTHORITY_DRIVEN];
  const authorityRows = composedRows(AUTHORITY_DIALS);
  const authorityFloor = dialFloatFloor(AUTHORITY_DIALS);
  /**
   * The closed form, with one weight per dial: the driver at 1, the driven at
   * whatever authority it was handed. A plant states its own weights and the
   * comparison is then the arithmetic rather than "something moved".
   */
  const authorityCells = (
    data: SkeletonData,
    drivenWeight: (at: number[]) => number,
  ): Array<{ at: number[]; rotate: number; x: number; wantRotate: number; wantX: number; mix: number }> => {
    const setup = data.findBone('flag')!.setupPose;
    return authorityRows.map((at) => {
      const skeleton = skeletonPosedAt(data, AUTHORITY_DIALS, at);
      const flag = skeleton.bones.find((bone) => bone.data.name === 'flag')!.appliedPose;
      const driver = dialShare(at[0], AUTHORITY_DRIVER);
      const driven = dialShare(at[1], AUTHORITY_DRIVEN) * drivenWeight(at);
      return {
        at,
        rotate: flag.rotation,
        x: flag.x,
        wantRotate: setup.rotation + driver * AUTHORITY_DRIVER.rotate + driven * AUTHORITY_DRIVEN.rotate,
        wantX: setup.x + driver * AUTHORITY_DRIVER.x + driven * AUTHORITY_DRIVEN.x,
        mix: skeleton.findConstraint(AUTHORITY_DRIVEN.name, Slider)!.appliedPose.mix,
      };
    });
  };
  const authorityOff = (
    cells: ReturnType<typeof authorityCells>,
  ): Array<{ at: number[]; rotate: number; x: number; wantRotate: number; wantX: number; mix: number }> =>
    cells.filter((cell) => Math.max(Math.abs(cell.rotate - cell.wantRotate), Math.abs(cell.x - cell.wantX)) > authorityFloor);
  const authoritySays = (cell: ReturnType<typeof authorityCells>[number]): string =>
    `${AUTHORITY_DIALS.map((dial, i) => `${dial.name} ${cell.at[i].toFixed(3)}°`).join(' x ')}: flag rotate posed ` +
    `${cell.rotate.toFixed(6)}° and the arithmetic requires ${cell.wantRotate.toFixed(6)}°; flag x posed ` +
    `${cell.x.toFixed(6)} and requires ${cell.wantX.toFixed(6)} (driven mix ${cell.mix.toFixed(6)})`;

  const declared = authorityRun([AUTHORITY_DRIVER, AUTHORITY_DRIVEN], { mix: 0 });
  const authorityDeclared = authorityCells(declared.data, (at) => dialShare(at[0], AUTHORITY_DRIVER));
  // The array order swapped: the driven slider reads its mix BEFORE the driver
  // writes it, so its own closed form is the driver's contribution alone.
  const swapped = authorityRun([AUTHORITY_DRIVEN, AUTHORITY_DRIVER], { mix: 0 });
  const authoritySwapped = authorityCells(swapped.data, () => 0);
  // The plant, data: the driven slider's own `mix` left at the format default.
  // Its authority is then `1 + share_driver`, which is not the product.
  const authorityPlant = authorityRun([AUTHORITY_DRIVER, AUTHORITY_DRIVEN], {});
  const authorityPlanted = authorityCells(authorityPlant.data, (at) => 1 + dialShare(at[0], AUTHORITY_DRIVER));
  const authorityAsPlain = authorityCells(declared.data, () => 1);
  const authorityMixOff = authorityDeclared.filter(
    (cell) => Math.abs(cell.mix - dialShare(cell.at[0], AUTHORITY_DRIVER) * AUTHORITY_TOP) > authorityFloor,
  );
  const authorityProbes: string[] = [
    ...(declared.report.failures.length === 0
      ? []
      : [`the fixture does not gate green: ${declared.report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
    ...authorityOff(authorityDeclared).slice(0, 3).map(authoritySays),
    ...(authorityMixOff.length === 0
      ? []
      : [`${authorityMixOff.length} of ${authorityDeclared.length} cells put the driven slider's own \`mix\` somewhere other than the driving dial's reading`]),
    ...(authorityOff(authorityAsPlain).length > 0
      ? []
      : ['the product and the plain sum agree on every cell of this grid, so nothing here distinguishes composed authority from two ordinary dials']),
    ...(authorityOff(authoritySwapped).length === 0
      ? []
      : [`with the array order swapped the grid is not the driver alone either — ${authoritySays(authorityOff(authoritySwapped)[0])}`]),
    ...(authorityOff(authorityPlanted).length === 0
      ? []
      : [`with the driven slider's \`mix\` left at the format default the grid is not \`1 + share\` authority either — ${authoritySays(authorityOff(authorityPlanted)[0])}`]),
    ...(authorityOff(authorityCells(authorityPlant.data, (at) => dialShare(at[0], AUTHORITY_DRIVER))).length > 0
      ? []
      : ['the format default on the driven slider moved no cell, so this comparison is one that plant is blind to']),
  ];
  const authorityHeld = authorityProbes.length === 0;
  const authoritySkip = declared.report.skipped.find((one) => one.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET');
  say(
    'PS139_A_SLIDER_THAT_KEYS_ANOTHER_SLIDERS_MIX_MULTIPLIES_IT_AND_ONLY_DOWNWARD_THROUGH_THE_CONSTRAINTS_ARRAY',
    authorityHeld,
    probeDetail(
      authorityHeld,
      authorityProbes,
      `${authorityDeclared.length} cells of two dials where the first keys the second's own \`mix\` from 0 to ` +
        `${AUTHORITY_TOP}: the pose is \`setup + share_driver x amp_driver + share_driver x share_driven x amp_driven\` at ` +
        `every one of them, worst ${Math.max(...authorityDeclared.map((cell) => Math.max(Math.abs(cell.rotate - cell.wantRotate), Math.abs(cell.x - cell.wantX)))).toExponential(3)} ` +
        `against a float64 floor of ${authorityFloor.toExponential(3)}, and the driven slider's own \`mix\` reads back as the ` +
        `driving dial's own reading at every cell. Two dials with no such key would be the plain sum, which differs on ` +
        `${authorityOff(authorityAsPlain).length} of ${authorityAsPlain.length} cells. ⚠️ With the \`constraints\` array order SWAPPED the ` +
        `driven dial is dead — the pose is the driver's contribution alone at every cell — and with the driven slider's ` +
        `\`mix\` left at the format default its authority is \`1 + share\` instead of \`share\`. A40 ${authoritySkip ? `SKIPS this rig: ${authoritySkip.reason}` : 'did not skip this rig'}`,
      (count) => `${count} reading(s) of composed authority are not the arithmetic:`,
    ),
    'issue #652 item 2: the card asks whether authority itself composes, and says nothing in FACE §8 may claim it does ' +
      'until this is posed. It does, as a product — which is a different shape from every other composition in this ' +
      'file, where two dials ADD. The order clause is the one a face author cannot guess: a dial that moves the ' +
      'authority of a slider earlier in the array writes a number that slider has already read past, so the second ' +
      'axis is silently dead. Nothing gates that, because a slider whose `mix` is keyed leaves A40\'s population by ' +
      'construction — which is measured here as the SKIP it prints rather than asserted, so a stronger A40 would not ' +
      'turn this control red',
  );

  // =========================================================================
  // 3. the time-driven slider (#652 item 3), and the spelling that refutes A40's message
  // =========================================================================
  //
  // 🚨 `slider.<name>.time` is the OTHER shape of the constraint — no bone, and
  // the time is the slider's own pose value. Two things about it were
  // unmeasured and one of them contradicts a sentence this repository ships.
  //
  // ⭐ **`SliderTimeline.additive` is false and its `apply` honours `add`
  // anyway.** Most non-additive timelines either hardcode `false` in the call
  // (`PathConstraintSpacingTimeline`), zero `add` first
  // (`PhysicsConstraintTimeline`) or never read it at all
  // (`IkConstraintTimeline`, `RGBATimeline`); this one passes the argument
  // straight through to `getAbsoluteValue`. So two additive sliders keying one
  // slider's `time` SUM — measured below — while `A40` read
  // `Timeline.additive`, refused the rig, and said in so many words that
  // `"additive": true` *would NOT compose these*. The refusal was a false
  // positive and the sentence was false; issue #655 replaced the flag with a
  // posed probe, and the verdict this control PRINTS is what changed with it.
  // ⚠️ **It is not the only one, and this comment claimed it was until the
  // census measured otherwise.** `PathConstraintMixTimeline` honours `add` the
  // same way (`PS143`), so the count belongs to a run rather than to a sentence
  // here — which is why the figure below is the census's and this paragraph
  // states no number.
  // ⚠️ The refusal is REPORTED here and not asserted: a repaired A40 must not
  // turn this control red. What is asserted is the arithmetic.
  //
  // ⭐ And the bone-less branch takes neither of `Slider.update`'s two time
  // repairs: `Math.max(0, time)` and the loop wrap are both inside
  // `if (bone !== null)`. A driven time below zero is therefore applied as
  // itself, where `Animation.apply` leaves the pose untouched — which is NOT
  // the same as frame 0 whenever the animation's first key differs from the
  // setup pose, and that is the second fixture.
  const TIME_DRIVEN_TO = [0.4, 0.25];
  const TIME_DRIVEN_ROTATE = 60;
  const TIME_DRIVEN_X = -16;
  const TIME_DRIVEN_DIALS: ComposedDial[] = [
    { name: 'yaw', bone: 'yaw-dial', property: 'rotate', dial: GRID_YAW, rotate: 0, x: 0, steps: 8 },
    { name: 'pitch', bone: 'pitch-dial', property: 'rotate', dial: GRID_PITCH, rotate: 0, x: 0, steps: 10 },
  ];
  /** The carried slider: bone-less, so its time is a pose value and nothing else. */
  const carriedSlider = { name: 'carried', type: 'slider', animation: 'carried-pose', additive: true, time: 0 };
  const timeDrivenRun = (
    place: 'after' | 'before',
    to: number[],
    first: number,
  ): { data: SkeletonData; report: ReturnType<typeof validate> } => {
    const sliders = TIME_DRIVEN_DIALS.map((dial) => dialConstraint(dial));
    const constraints = place === 'after' ? [...sliders, carriedSlider] : [carriedSlider, ...sliders];
    const dirs = writeProbeRig({ bones: RESIDUAL_BONES, constraints });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          archetype: 'static_probe',
          cut: 'static_probe',
          easings: {},
          animations: {
            ...Object.fromEntries(
              TIME_DRIVEN_DIALS.map((dial, i) => [
                `${dial.name}-pose`,
                {
                  duration: GRID_DURATION,
                  loop: false,
                  tracks: [{ slider: 'carried', property: 'time', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [to[i]] }] }],
                },
              ]),
            ),
            'carried-pose': {
              duration: GRID_DURATION,
              loop: false,
              tracks: [
                { bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [first] }, { t: GRID_DURATION, v: [TIME_DRIVEN_ROTATE] }] },
                { bone: 'flag', property: 'translate', keys: [{ t: 0, v: [0, 0] }, { t: GRID_DURATION, v: [TIME_DRIVEN_X, 0] }] },
              ],
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    return {
      data: posableFromText(built.skeletonText, built.atlasText, dirs.outDir).data,
      report: validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: dirs.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      }),
    };
  };
  const timeDrivenRows = composedRows(TIME_DRIVEN_DIALS);
  /**
   * 🚨 The float64 floor is not the floor here, and the reason is one the rest
   * of this file has never had to name: `Timeline.frames` is a **Float32Array**
   * (`Utils.newFloatArray`), so a driven time a motion spec states at six
   * decimals is read back at float32 precision. `Math.fround` is exactly that
   * rounding, so the cost is derived from the fixture's own keyed values rather
   * than measured — and the ramp then multiplies it by its own rate.
   */
  const timeDrivenFloor = (to: number[], first: number): number =>
    (Math.abs(TIME_DRIVEN_ROTATE) + Math.abs(TIME_DRIVEN_X)) * Number.EPSILON * GRID_FLOAT_OPS +
    (to.reduce((sum, one) => sum + Math.abs(Math.fround(one) - one), 0) *
      Math.max(Math.abs(TIME_DRIVEN_ROTATE - first), Math.abs(TIME_DRIVEN_X))) /
      GRID_DURATION;
  /** What the carried animation puts on the flag at a driven time — the format's own 2-key ramp, held past its end and absent before its start. */
  const carriedPose = (time: number, first: number): { rotate: number; x: number } | null => {
    if (time < 0) return null;
    const t = Math.min(1, time / GRID_DURATION);
    return { rotate: first + (TIME_DRIVEN_ROTATE - first) * t, x: TIME_DRIVEN_X * t };
  };
  const timeDrivenSweep = (
    data: SkeletonData,
    weights: number[],
    to: number[],
    first: number,
  ): Array<{ at: number[]; time: number; rotate: number; x: number; wantRotate: number; wantX: number }> => {
    const setup = data.findBone('flag')!.setupPose;
    return timeDrivenRows.map((at) => {
      const skeleton = skeletonPosedAt(data, TIME_DRIVEN_DIALS, at);
      const flag = skeleton.bones.find((bone) => bone.data.name === 'flag')!.appliedPose;
      const time = TIME_DRIVEN_DIALS.reduce((sum, dial, i) => sum + weights[i] * dialShare(at[i], dial) * to[i], 0);
      const applied = carriedPose(time, first);
      return {
        at,
        time: skeleton.findConstraint('carried', Slider)!.appliedPose.time,
        rotate: flag.rotation,
        x: flag.x,
        wantRotate: setup.rotation + (applied === null ? 0 : applied.rotate),
        wantX: setup.x + (applied === null ? 0 : applied.x),
      };
    });
  };
  const timeDrivenOff = (cells: ReturnType<typeof timeDrivenSweep>, floor: number): ReturnType<typeof timeDrivenSweep> =>
    cells.filter((cell) => Math.max(Math.abs(cell.rotate - cell.wantRotate), Math.abs(cell.x - cell.wantX)) > floor);
  const timeDrivenSays = (cell: ReturnType<typeof timeDrivenSweep>[number]): string =>
    `${TIME_DRIVEN_DIALS.map((dial, i) => `${dial.name} ${cell.at[i].toFixed(3)}°`).join(' x ')}: the carried slider holds time ` +
    `${cell.time.toFixed(6)}, flag rotate posed ${cell.rotate.toFixed(6)}° and the arithmetic requires ` +
    `${cell.wantRotate.toFixed(6)}°; flag x posed ${cell.x.toFixed(6)} and requires ${cell.wantX.toFixed(6)}`;

  const SUM_FLOOR = timeDrivenFloor(TIME_DRIVEN_TO, 0);
  const timeAfter = timeDrivenRun('after', TIME_DRIVEN_TO, 0);
  const timeAsSum = timeDrivenSweep(timeAfter.data, [1, 1], TIME_DRIVEN_TO, 0);
  const timeAsLater = timeDrivenSweep(timeAfter.data, [0, 1], TIME_DRIVEN_TO, 0);
  const timeBefore = timeDrivenRun('before', TIME_DRIVEN_TO, 0);
  const timeAsDead = timeDrivenSweep(timeBefore.data, [0, 0], TIME_DRIVEN_TO, 0);
  const timeDrivenPlant = timeDrivenRun('after', [TIME_DRIVEN_TO[1], TIME_DRIVEN_TO[1]], 0);
  // The unclamped branch: a driven time that goes negative, over an animation
  // whose FIRST key is not the setup pose, so "held at frame 0" and "not applied
  // at all" are two different numbers rather than one.
  const UNCLAMPED_FIRST = 10;
  const UNCLAMPED_TO = [-0.5, 1.5];
  const unclamped = timeDrivenRun('after', UNCLAMPED_TO, UNCLAMPED_FIRST);
  const unclampedCells = timeDrivenSweep(unclamped.data, [1, 1], UNCLAMPED_TO, UNCLAMPED_FIRST);
  const unclampedNegative = unclampedCells.filter((cell) => cell.time < 0);
  const unclampedFloor = timeDrivenFloor(UNCLAMPED_TO, UNCLAMPED_FIRST);
  const unclampedAsClamped = unclampedCells.map((cell) => {
    const held = carriedPose(Math.max(0, cell.time), UNCLAMPED_FIRST)!;
    return Math.abs(cell.rotate - (unclamped.data.findBone('flag')!.setupPose.rotation + held.rotate));
  });
  const timeDrivenProbes: string[] = [
    ...timeDrivenOff(timeAsSum, SUM_FLOOR).slice(0, 3).map(timeDrivenSays),
    ...(timeDrivenOff(timeAsLater, SUM_FLOOR).length > 0
      ? []
      : ['"the later slider alone" and the sum agree on every cell of this grid, so the measurement refutes nothing']),
    ...(timeDrivenOff(timeAsDead, SUM_FLOOR).length === 0
      ? []
      : [`with the carried slider FIRST in the array the grid is not the setup pose either — ${timeDrivenSays(timeDrivenOff(timeAsDead, SUM_FLOOR)[0])}`]),
    ...(timeDrivenSweep(timeBefore.data, [1, 1], TIME_DRIVEN_TO, 0).filter(
      (cell) => Math.max(Math.abs(cell.rotate - cell.wantRotate), Math.abs(cell.x - cell.wantX)) > SUM_FLOOR,
    ).length > 0
      ? []
      : ['the array order moved no cell, so the order clause is about nothing']),
    ...(timeDrivenOff(timeDrivenSweep(timeDrivenPlant.data, [1, 1], TIME_DRIVEN_TO, 0), SUM_FLOOR).length > 0
      ? []
      : ['the two driven times made equal moved no cell, so this comparison cannot see which slider wrote what']),
    ...(unclampedNegative.length > 0
      ? []
      : ['no cell of the unclamped fixture drives the carried time below zero, so the clause about that branch is about no cell']),
    ...timeDrivenOff(unclampedCells, unclampedFloor).slice(0, 2).map(timeDrivenSays),
    ...(Math.max(...unclampedAsClamped) > unclampedFloor
      ? []
      : ['a carried time clamped at zero would pose the same as one that is not, so this fixture cannot see the missing clamp']),
  ];
  const timeDrivenHeld = timeDrivenProbes.length === 0;
  const timeDrivenRefusal = timeAfter.report.failures.find((one) => one.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET');
  say(
    'PS140_A_BONE_LESS_SLIDERS_TIME_IS_THE_SUM_OF_EVERY_DIAL_KEYING_IT_AND_TAKES_NEITHER_OF_THE_BONE_BRANCHS_REPAIRS',
    timeDrivenHeld,
    probeDetail(
      timeDrivenHeld,
      timeDrivenProbes,
      `${timeAsSum.length} cells of two additive dials whose animations both key one bone-less slider's \`time\`: the ` +
        `carried time is the SUM of what each dial reaches (${TIME_DRIVEN_TO.map((one) => one.toFixed(2)).join(' and ')}) and the flag is that ` +
        `animation posed at it, worst ${Math.max(...timeAsSum.map((cell) => Math.max(Math.abs(cell.rotate - cell.wantRotate), Math.abs(cell.x - cell.wantX)))).toExponential(3)} ` +
        `against a float32-frame floor of ${SUM_FLOOR.toExponential(3)}. "The later slider alone" — which is what A40 ` +
        `predicts — differs on ${timeDrivenOff(timeAsLater, SUM_FLOOR).length} of ${timeAsLater.length} cells. ⚠️ A40 ` +
        `${
          timeDrivenRefusal
            ? 'REFUSES this rig anyway, reading `Timeline.additive`, which is false for `SliderTimeline` although its `apply` passes `add` through to `getAbsoluteValue`'
            : 'ACCEPTS this rig, having posed what the `apply` does with `add` instead of reading `Timeline.additive`, which is false for `SliderTimeline` although its `apply` passes the argument through to `getAbsoluteValue`'
        } — reported and not gated, so a ` +
        `repair cannot turn this red. With the carried slider FIRST in the array every cell is the setup pose while its ` +
        `stored time still shows the sum. ⭐ ${unclampedNegative.length} cell(s) of a second fixture drive the time BELOW zero, where ` +
        `the bone-less branch has no \`Math.max(0, time)\`: the animation is not applied at all, which is ` +
        `${Math.max(...unclampedAsClamped).toExponential(3)} away from the frame a clamp would hold`,
      (count) => `${count} reading(s) of a driven slider time are not the arithmetic:`,
    ),
    'issue #652 item 3: the bone-less slider is a branch of the format no card had posed, and it turned out to carry ' +
      'one of the two measured contradictions in this card. The guide\'s closed list of what supports additive ' +
      'application, and A40\'s message about it, both came from `Timeline.additive`; `SliderTimeline` is one of the ' +
      'classes where that flag and the `apply` disagree (`PS143` counts them), so a correct rig was refused with a ' +
      'sentence about the runtime that the runtime does not do — until #655 replaced the flag with a pose (`PS145`). ' +
      'The verdict above is printed rather than asserted, which is what let that repair land without touching this ' +
      'control. The clause that matters for an author is the other one: on this branch there is no clamp and no wrap, ' +
      'so a driven time below zero leaves the pose exactly as it found it',
  );

  // =========================================================================
  // 4. `skinRequired` sliders under a skin switch — A40's second exclusion (#652 item 3)
  // =========================================================================
  //
  // 🚨 `A40` has three shapes it deliberately stays silent about, and one of
  // them is a pair of `skinRequired` sliders no skin activates together. That
  // silence was reasoned rather than posed: nothing here had ever switched a
  // skin and read the bone back. What the card asks is what the excluded case
  // actually DOES.
  //
  // ⭐ It does three different things, and the third is the one nobody names.
  // `Skeleton.updateCache` leaves a `skinRequired` constraint inactive unless
  // the current skin lists it, so under a skin that lists one, the pose is that
  // slider ALONE at its own closed form — however the other one is flagged —
  // and under a skin that lists NEITHER, every dial on the rig is dead and the
  // bone sits at its setup pose with both dials turned to their tops.
  //
  // 🔒 The plant is the exclusion itself: the same two sliders listed in ONE
  // skin overlap, and `A40` has to refuse them by name. Without that half this
  // would be a control over a rig where the flags happen not to matter.
  const SKIN_DIALS: ComposedDial[] = [
    { name: 'yaw', bone: 'yaw-dial', property: 'rotate', dial: GRID_YAW, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 8 },
    { name: 'pitch', bone: 'pitch-dial', property: 'rotate', dial: GRID_PITCH, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 10 },
  ];
  /** The two named skins and what each one switches on — the whole of what this control varies. */
  const skinRun = (members: Record<string, string[]>): { data: SkeletonData; report: ReturnType<typeof validate> } => {
    const skins: Record<string, unknown> = { default: PROBE_BLOCK_ONLY_SKIN };
    for (const [name, sliders] of Object.entries(members)) {
      skins[name] = {
        attachments: { marker: { marker: { image: 'marker.png' } } },
        ...(sliders.length > 0 ? { slider: sliders } : {}),
      };
    }
    const dirs = writeProbeRig({
      bones: RESIDUAL_BONES,
      skins,
      // The later slider is left at the format default deliberately: if these two
      // ever met, A40 would have something to say, and it says nothing.
      constraints: [dialConstraint(SKIN_DIALS[0], { skin: true }), dialConstraint(SKIN_DIALS[1], { skin: true, additive: false })],
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(dialMotion(SKIN_DIALS), null, 2)}\n`);
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    return {
      data: posableFromText(built.skeletonText, built.atlasText, dirs.outDir).data,
      report: validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: dirs.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      }),
    };
  };
  const skinRows = composedRows(SKIN_DIALS);
  const skinFloor = dialFloatFloor(SKIN_DIALS);
  /** The same sweep `composedSweep` takes, with a skin chosen first and one weight per dial. */
  const skinSweep = (data: SkeletonData, skin: string, weights: number[]): ComposedCell[] => {
    const setup = data.findBone('flag')!.setupPose;
    return skinRows.map((at) => {
      const skeleton = new Skeleton(data);
      skeleton.setSkin(skin);
      skeleton.setupPose();
      for (const [i, dial] of SKIN_DIALS.entries()) poseDialProperty(skeleton, dial.bone, dial.property, at[i]);
      skeleton.update(0);
      skeleton.updateWorldTransform(Physics.update);
      const flag = skeleton.bones.find((bone) => bone.data.name === 'flag')!.appliedPose;
      const share = SKIN_DIALS.map((dial, i) => weights[i] * dialShare(at[i], dial));
      return {
        at,
        rotate: flag.rotation,
        x: flag.x,
        wantRotate: setup.rotation + SKIN_DIALS.reduce((sum, dial, i) => sum + share[i] * dial.rotate, 0),
        wantX: setup.x + SKIN_DIALS.reduce((sum, dial, i) => sum + share[i] * dial.x, 0),
      };
    });
  };
  const apart = skinRun({ calm: ['yaw'], tense: ['pitch'] });
  const together = skinRun({ calm: ['yaw', 'pitch'], tense: [] });
  const SKIN_EXPECTED: Array<[string, number[]]> = [
    ['calm', [1, 0]],
    ['tense', [0, 1]],
    ['default', [0, 0]],
  ];
  const skinProbes: string[] = [
    ...(apart.report.failures.length === 0
      ? []
      : [`two sliders no skin activates together do not gate green: ${apart.report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
    ...(apart.report.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET')
      ? []
      : ['A40 did not RUN on the disjoint rig, so its silence there is an absence rather than a comparison']),
    ...SKIN_EXPECTED.flatMap(([skin, weights]) => {
      const cells = skinSweep(apart.data, skin, weights);
      const off = cells.filter((cell) => composedError(cell) > skinFloor);
      return off.length === 0 ? [] : [`skin "${skin}" — ${off.length} of ${cells.length} cells: ${composedSays(SKIN_DIALS, worstComposedCell(cells))}`];
    }),
    // The vacuity clause: two dials that posed the same would make every reading
    // above true whichever slider the skin switched on.
    ...(skinSweep(apart.data, 'calm', [0, 1]).filter((cell) => composedError(cell) > skinFloor).length > 0
      ? []
      : ['the two dials pose identically on this grid, so "the skin decides which one runs" is a sentence about nothing']),
    ...(together.report.failures.some((one) => one.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET')
      ? []
      : [
          'the same two sliders listed in ONE skin are not refused by A40, so the exclusion above is not what is keeping it quiet — it said ' +
            `[${together.report.failures.map((f) => f.assertion).join(', ') || 'nothing'}]`,
        ]),
    ...(skinSweep(together.data, 'calm', [0, 1]).filter((cell) => composedError(cell) > skinFloor).length === 0
      ? []
      : ['under the skin that lists both, the pose is not the later slider alone either, so the refusal and the pose disagree']),
  ];
  const skinHeld = skinProbes.length === 0;
  say(
    'PS141_TWO_SKIN_REQUIRED_SLIDERS_NO_SKIN_ACTIVATES_TOGETHER_POSE_ONE_DIAL_EACH_AND_NONE_AT_ALL_UNDER_A_THIRD_SKIN',
    skinHeld,
    probeDetail(
      skinHeld,
      skinProbes,
      `two \`skinRequired\` sliders, the later one at the format default, over ${skinRows.length} cells of both dials under ` +
        `each of ${SKIN_EXPECTED.length} skins: under "calm" the pose is the first dial's own closed form, under "tense" the second's, ` +
        'and under the default skin — which lists neither — both dials are dead and the bone holds its setup pose with ' +
        'both of them turned to the top of their ranges. A40 RAN on that rig and refused nothing, which is its second ' +
        'exclusion working; the same two sliders listed in ONE skin are refused by name, and there the pose is the ' +
        'later slider alone because that is what the format default does',
      (count) => `${count} reading(s) of a skin-switched pair are not the rule:`,
    ),
    'issue #652 item 3: A40 states three shapes it must stay silent about and this is the only one nothing had posed — ' +
      'the silence stood on reading `Skeleton.updateCache` rather than on a bone anybody read back. What a face author ' +
      'needs from it is not the silence but the third state: a skin that switches on NEITHER dial leaves the whole ' +
      'axis dead with a green gate over it, which looks exactly like a rig whose sliders do not work. The plant is the ' +
      'exclusion itself, so the control cannot pass on a validator that had simply stopped refusing anything',
  );

  // =========================================================================
  // 5. four dials (#652 item 3)
  // =========================================================================
  //
  // 📐 **The density, and why.** `PS134` argues three axes at 5 x 6 x 7; a
  // fourth axis keeps every one of that argument's three reasons and adds
  // nothing to them, so the only question is whether the sum survives one more
  // term. Each axis runs from the bottom of its own mapping to the top with its
  // two endpoints and three or more points strictly inside, the four lengths
  // are pairwise different over different spans so no cell's quadruple of times
  // repeats another's, and the total is larger than the cube's — a fourth dial
  // is not measured more thinly than the third was.
  //
  // ⭐ What four states and three cannot is the same middle plant one term
  // longer: a non-additive slider at index 1 erases the dial before it and is
  // then added to by BOTH dials after it, so the surviving arithmetic names
  // which dials are dead rather than merely differing from the sum.
  const QUAD_BREATH_ROTATE = 9;
  const QUAD_BREATH_X = -5;
  const QUAD_DIALS: ComposedDial[] = [
    { name: 'yaw', bone: 'yaw-dial', property: 'rotate', dial: GRID_YAW, rotate: GRID_YAW_ROTATE, x: GRID_YAW_X, steps: 4 },
    { name: 'pitch', bone: 'pitch-dial', property: 'rotate', dial: GRID_PITCH, rotate: GRID_PITCH_ROTATE, x: GRID_PITCH_X, steps: 5 },
    { name: 'roll', bone: 'roll-dial', property: 'rotate', dial: { from: 10, to: 0, scale: 0.005 }, rotate: SLIDER_ROLL_ROTATE, x: SLIDER_ROLL_X, steps: 6 },
    { name: 'breath', bone: 'breath-dial', property: 'rotate', dial: { from: -8, to: 0, scale: 0.04 }, rotate: QUAD_BREATH_ROTATE, x: QUAD_BREATH_X, steps: 7 },
  ];
  const quadFloor = dialFloatFloor(QUAD_DIALS);
  const quadRows = composedRows(QUAD_DIALS);
  const quadAxes = QUAD_DIALS.map((dial) => dialSamples(dial.dial, dial.steps));
  const quadCorner = (cell: ComposedCell): boolean =>
    cell.at.every((value, i) => value === quadAxes[i][0] || value === quadAxes[i][quadAxes[i].length - 1]);
  const quadGate = residualGate(QUAD_DIALS);
  const quadCells = composedSweep(residualBuild(QUAD_DIALS), QUAD_DIALS, quadRows);
  const quadOff = quadCells.filter((cell) => composedError(cell) > quadFloor);
  const quadMiddleData = residualBuild(QUAD_DIALS, [{}, { additive: false }, {}, {}]);
  const quadAsErasing = composedSweep(quadMiddleData, QUAD_DIALS, quadRows, [0, 1, 1, 1]);
  const quadAsSum = composedSweep(quadMiddleData, QUAD_DIALS, quadRows);
  const quadEased = composedSweep(residualBuild(QUAD_DIALS, [], 'roll'), QUAD_DIALS, quadRows);
  const quadEasedMoved = quadEased.filter((cell) => composedError(cell) > quadFloor);
  const quadCorners = quadRows.filter((at) => at.every((value, i) => value === quadAxes[i][0] || value === quadAxes[i][quadAxes[i].length - 1]));
  const quadProbes: string[] = [
    ...(quadGate.failures.length === 0 && quadGate.passed.includes('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET')
      ? []
      : [`the four-dial fixture does not gate green: ${quadGate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ') || 'A40 did not run on it'}`]),
    ...quadOff.slice(0, 3).map((cell) => composedSays(QUAD_DIALS, cell)),
    ...(quadAsErasing.filter((cell) => composedError(cell) > quadFloor).length === 0
      ? []
      : [
          `with the slider at index 1 at the format default the grid is not the erasing arithmetic either — ` +
            `${quadAsErasing.filter((cell) => composedError(cell) > quadFloor).length} of ${quadAsErasing.length} cells: ${composedSays(QUAD_DIALS, worstComposedCell(quadAsErasing))}`,
        ]),
    ...(quadAsSum.filter((cell) => composedError(cell) > quadFloor).length > 0
      ? []
      : ['the slider at index 1 left at the format default moved no cell, so this comparison is one that plant is blind to']),
    ...(quadEasedMoved.length > 0
      ? []
      : ['an easing on the third dial\'s own animation moved no cell, so the interior of this grid is measuring nothing a corner does not']),
    ...(quadEasedMoved.filter(quadCorner).length === 0
      ? []
      : [`the easing plant moved ${quadEasedMoved.filter(quadCorner).length} of the grid's ${quadCorners.length} corners, and the whole reason it is here is that a bezier meets its chord at both ends`]),
  ];
  const quadHeld = quadProbes.length === 0;
  say(
    'PS142_FOUR_ADDITIVE_SLIDERS_ARE_THE_SAME_SUM_AND_A_NON_ADDITIVE_ONE_AMONG_THEM_STILL_NAMES_WHICH_DIALS_ARE_DEAD',
    quadHeld,
    probeDetail(
      quadHeld,
      quadProbes,
      `${quadAxes.map((axis) => axis.length).join(' x ')} = ${quadCells.length} readings of four dials, each from the bottom of ` +
        `its own mapping to the top: flag rotate and flag x are the closed-form sum at every one of them, worst ` +
        `${composedError(worstComposedCell(quadCells)).toExponential(3)} against a float64 floor of ${quadFloor.toExponential(3)} and a ` +
        `float32 emit bound of ${dialEmitBound(QUAD_DIALS).toExponential(3)}. The two plants: the slider at index 1 at the format ` +
        `default moves ${quadAsSum.filter((cell) => composedError(cell) > quadFloor).length} of ${quadAsSum.length} cells away from the sum and lands on the ` +
        `erasing arithmetic — the first dial dead, the third and fourth still adding — to ` +
        `${composedError(worstComposedCell(quadAsErasing)).toExponential(3)}; an \`"ease": "${GRID_EASE}"\` on the third dial's animation moves ` +
        `${quadEasedMoved.length} of ${quadEased.length} cells and ${quadEasedMoved.filter(quadCorner).length} of the grid's ${quadCorners.length} corners`,
      (count) => `${count} reading(s) of the four-dial grid are not the arithmetic:`,
    ),
    'issue #652 item 3: #644 stopped at three and named "more than three dials" as untouched, which is a real gap only ' +
      'if a fourth term can behave differently from a third. It cannot, and saying so needs the measurement rather ' +
      'than the induction — a parameter face is where a consumer will actually put four, and the arithmetic that ' +
      'holds for three holding for four is the whole of what lets them. The erasing plant is what keeps this from ' +
      'being an assertion about a rig where every flag is already right',
  );

  /** The update-order rule, named once: four controls below and the census read it. */
  const DRIVEN_RULE = 'A42_DRIVEN_CONSTRAINTS_UPDATE_AFTER_THEIR_DRIVER';

  // =========================================================================
  // 6. every spelling of the vocabulary, posed (#652 item 4)
  // =========================================================================
  //
  // ⭐ #644 posed nine of the motion vocabulary's spellings under two sliders
  // and #652 asks for the other 21 "as a table rather than an estimate". A
  // table of what each timeline's `Timeline.additive` says would be a reading of
  // the runtime's source; this poses all thirty instead and reads the rule off
  // the skeleton, so the column beside the flag is a measurement and the two can
  // be compared.
  //
  // 🚨 They do not agree, and the disagreement is the finding. `A40` decided by
  // `Timeline.additive`, and a class whose `apply` passes `add` through while
  // that flag is false composes anyway — so the rig was refused with a sentence
  // about the runtime that the runtime does not do (repaired by #655, which
  // poses the `apply` instead; `PS145` holds that probe to this census's own
  // answers, and the verdict column below is what moved). ⭐ The first draft of this
  // comment named ONE such class; the run named two, which is the whole reason
  // the column is measured rather than transcribed. The count is PRINTED and
  // not gated, so a repaired `A40` cannot turn this control red; `PS140` holds
  // the arithmetic for one of them.
  //
  // 🔒 What IS gated, and is safe either way: every spelling whose timeline
  // declares itself additive poses as the sum, no observable spelling poses as
  // something that is neither closed form, the two keyed values differ on every
  // one of them so the two forms are distinguishable, and with the later slider
  // left at the format default every observable spelling collapses to that
  // slider alone.
  type VaneField = 'rotation' | 'x' | 'y' | 'scaleX' | 'scaleY' | 'shearX' | 'shearY';
  interface SpellingCase extends SharedTargetKind {
    /** The spelling as a motion spec writes it. */
    spelling: string;
    /** False when a slider-applied timeline leaves nothing a pose can read back. */
    observable: boolean;
    /** Animations beside the two the dials apply. */
    extra?: Record<string, unknown>;
    /** Every number this fixture writes into a key, where the ends of the ramp are not the values `alone` reports. */
    keyed?: number[];
  }
  /**
   * 🚨 The floor for a census row is NOT the float64 one, and the reason is
   * structural rather than about any one spelling: `Timeline.frames` is a
   * **Float32Array** (`Utils.newFloatArray`), so every number a motion spec
   * keys is stored at float32 precision and read back from there. `0.85` comes
   * back 2.4e-8 away from itself, which is six orders above float64 noise and
   * has nothing to do with the composition. `Math.fround` IS that rounding, so
   * the cost is derived from each fixture's own keyed values — two frames per
   * dial, each able to carry one rounding.
   */
  const keyedNumbers = (kind: SpellingCase): number[] => kind.keyed ?? [...kind.setup, ...kind.alone(0, 1), ...kind.alone(1, 1)];
  const spellingFloor = (kind: SpellingCase): number =>
    kindFloatFloor(kind) +
    2 * SLIDER_KIND_DIALS.length * Math.max(0, ...keyedNumbers(kind).map((one) => Math.abs(Math.fround(one) - one)));
  const vaneRead = (fields: VaneField[]) => (skeleton: Skeleton): number[] => {
    const pose = skeleton.bones.find((bone) => bone.data.name === 'vane')!.appliedPose;
    return fields.map((field) => pose[field]);
  };
  /**
   * One bone spelling.
   *
   * `identity` is the value a key states for "no change" — 0 for the relative
   * families and 1 for the scales — and it is what makes ONE `alone` cover both:
   * a bone timeline's keyed value is an offset from the setup either way, so the
   * closed form is `setup + share x (keyed - identity)` for all ten.
   */
  const boneCase = (spelling: string, property: string, identity: number[], setup: number[], to: number[][], fields: VaneField[]): SpellingCase => ({
    spelling,
    observable: true,
    kind: `bone "vane" ${property}`,
    rig: { bones: RESIDUAL_BONES },
    after: [],
    animation: (which) => ({
      duration: GRID_DURATION,
      loop: false,
      tracks: [{ bone: 'vane', property, keys: [{ t: 0, v: identity }, { t: GRID_DURATION, v: to[which] }] }],
    }),
    setup,
    alone: (which, share) => setup.map((base, i) => base + share * (to[which][i] - identity[i])),
    describe: (values) => `${property} [${values.map((one) => one.toFixed(6)).join(', ')}]`,
    read: vaneRead(fields),
    keyed: [...identity, ...to[0], ...to[1]],
  });
  /** One constraint spelling whose key states an absolute value: the closed form is `setup + share x (keyed - setup)`, and an ADDITIVE one needs a setup of 0 for the two readings to be the same arithmetic. */
  const constraintCase = (
    spelling: string,
    kindName: string,
    property: string,
    target: 'physics' | 'path' | 'slider',
    name: string,
    setup: number[],
    to: number[][],
    read: (skeleton: Skeleton) => number[],
    extra: Partial<SpellingCase> = {},
  ): SpellingCase => ({
    spelling,
    observable: true,
    kind: kindName,
    rig: { bones: RESIDUAL_BONES },
    after: [],
    animation: (which) => ({
      duration: GRID_DURATION,
      loop: false,
      tracks: [{ [target]: name, property, keys: [{ t: 0, v: setup }, { t: GRID_DURATION, v: to[which] }] }],
    }),
    setup,
    alone: (which, share) => setup.map((base, i) => base + share * (to[which][i] - base)),
    describe: (values) => `${property} [${values.map((one) => one.toFixed(6)).join(', ')}]`,
    read,
    keyed: [...setup, ...to[0], ...to[1]],
    ...extra,
  });
  const JIGGLE = { name: 'jiggle', type: 'physics', bone: 'tip', x: 1, y: 1, inertia: 0.5, strength: 100, damping: 0.85, mass: 1, wind: 0, gravity: 0, mix: 1 };
  const physicsCase = (spelling: string, property: string, setup: number[], to: number[][], read: (pose: PhysicsConstraintPose) => number[]): SpellingCase => ({
    ...constraintCase(spelling, `constraint "jiggle" physics ${property}`, property, 'physics', 'jiggle', setup, to, (skeleton) =>
      read(skeleton.findConstraint('jiggle', PhysicsConstraint)!.appliedPose),
    ),
    after: [JIGGLE],
  });
  const PATH_SPINE = { type: 'path', vertexCount: 9, vertices: [-30, 0, 0, 0, 30, 0, 60, 0, 90, 0, 120, 0, 150, 0, 180, 0, 210, 0] };
  const RIDE = {
    name: 'ride', type: 'path', bones: ['rider'], slot: 'track',
    positionMode: 'percent', spacingMode: 'percent', rotateMode: 'tangent',
    position: 0, spacing: 0, mixRotate: 0, mixX: 0, mixY: 0,
  };
  const pathPoseOf = (skeleton: Skeleton): PathConstraint['appliedPose'] => skeleton.findConstraint('ride', PathConstraint)!.appliedPose;
  const pathCase = (spelling: string, property: string, setup: number[], to: number[][], read: (pose: ReturnType<typeof pathPoseOf>) => number[]): SpellingCase => ({
    ...constraintCase(spelling, `constraint "ride" path ${property}`, property, 'path', 'ride', setup, to, (skeleton) => read(pathPoseOf(skeleton))),
    rig: {
      bones: RESIDUAL_BONES,
      slots: [
        { name: 'block', bone: 'block', attachment: 'block' },
        { name: 'marker', bone: 'block', attachment: 'marker' },
        { name: 'track', bone: 'root', attachment: 'track' },
      ],
      skins: { default: { ...PROBE_DEFAULT_SKIN, track: { track: PATH_SPINE } } },
    },
    after: [RIDE],
  });
  /** The third slider a driven-slider spelling writes into — and it sits AFTER the dials, which is the only order in which it reads what they wrote (`PS139`, `PS140`). */
  const carriedFor = (patch: Record<string, unknown>): Array<Record<string, unknown>> => [
    { name: 'carried', type: 'slider', animation: 'carried-pose', additive: true, time: 0, ...patch },
  ];
  const CARRIED_POSE = {
    duration: GRID_DURATION,
    loop: false,
    tracks: [{ bone: 'vane', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [12] }] }],
  };

  const SPELLING_CENSUS: SpellingCase[] = [
    boneCase('bone rotate', 'rotate', [0], [0], [[30], [75]], ['rotation']),
    boneCase('bone translate', 'translate', [0, 0], [VANE_PLACE.x, VANE_PLACE.y], [[12, 3], [-20, 5]], ['x', 'y']),
    boneCase('bone translatex', 'translatex', [0], [VANE_PLACE.x], [[12], [-20]], ['x']),
    boneCase('bone translatey', 'translatey', [0], [VANE_PLACE.y], [[7], [-3]], ['y']),
    boneCase('bone scale', 'scale', [1, 1], [1, 1], [[1.4, 0.8], [0.6, 1.5]], ['scaleX', 'scaleY']),
    boneCase('bone scalex', 'scalex', [1], [1], [[1.4], [0.6]], ['scaleX']),
    boneCase('bone scaley', 'scaley', [1], [1], [[0.8], [1.5]], ['scaleY']),
    boneCase('bone shear', 'shear', [0, 0], [0, 0], [[10, 6], [-4, 8]], ['shearX', 'shearY']),
    boneCase('bone shearx', 'shearx', [0], [0], [[10], [-4]], ['shearX']),
    boneCase('bone sheary', 'sheary', [0], [0], [[6], [9]], ['shearY']),
    {
      // The bone spelling whose key is a NAME rather than an offset (issue
      // #733), so it cannot be a `boneCase`: `InheritTimeline` sets the mode at
      // the key and holds it, which is the stepped rule the attachment row
      // below is written in — and the reading is the enum the pose holds.
      spelling: 'bone inherit',
      observable: true,
      kind: 'bone "vane" inherit',
      rig: { bones: RESIDUAL_BONES },
      after: [],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [
          {
            bone: 'vane',
            property: 'inherit',
            keys: steppedKeys(which).map(([t, moved]) => ({ t, v: moved === 1 ? 'noScale' : 'normal' })),
          },
        ],
      }),
      setup: [Inherit.Normal],
      alone: (which, share) => [steppedValueAt(steppedKeys(which), share * GRID_DURATION) === 1 ? Inherit.NoScale : Inherit.Normal],
      describe: (values) => `inherit ${Inherit[values[0]] ?? String(values[0])}`,
      read: (skeleton) => [skeleton.bones.find((bone) => bone.data.name === 'vane')!.appliedPose.inherit],
    },
    { spelling: 'slot rgba', observable: true, ...SLIDER_IGNORES_ADD[0] },
    // The two-colour tint (issue #690). It is a census row rather than a fourth
    // `SLIDER_IGNORES_ADD` entry because `A40`'s refusal names a target by its
    // first PROPERTY id, and `RGBA2Timeline` declares `rgb`, `alpha` AND `rgb2`
    // — so its refusal reads `slot "marker" rgb`, the same words the `rgba` row
    // above already claims. What this row is for is the question `PS144` asks:
    // every spelling the compiler admits is posed and its add behaviour
    // measured, and `SLOT_TRACKS` grew by one. It also brings `rgb2` inside the
    // census's own family set, which is the derivation `PS144` reads.
    {
      spelling: 'slot rgba2',
      observable: true,
      kind: 'slot "marker" rgb2',
      rig: {
        slots: [
          { name: 'block', bone: 'block', attachment: 'block' },
          // `333333` is 0.2 in each channel exactly — 51/255 — so the setup the
          // closed form starts from is a number the file can hold.
          { name: 'marker', bone: 'block', attachment: 'marker', dark: '333333' },
        ],
      },
      after: [],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [
          {
            slot: 'marker',
            property: 'rgba2',
            keys: [
              { t: 0, v: SLIDER_RGBA2_SETUP },
              { t: GRID_DURATION, v: SLIDER_RGBA2_TO[which] },
            ],
          },
        ],
      }),
      setup: SLIDER_RGBA2_SETUP,
      alone: (which, share) => SLIDER_RGBA2_SETUP.map((at, i) => at + (SLIDER_RGBA2_TO[which][i] - at) * share),
      describe: (values) => `light ${values.slice(0, 4).map((v) => v.toFixed(4)).join('/')} dark ${values.slice(4).map((v) => v.toFixed(4)).join('/')}`,
      read: (skeleton) => {
        const pose = skeleton.slots.find((slot) => slot.data.name === 'marker')!.appliedPose;
        const light = pose.color;
        const dark = pose.darkColor;
        return dark === null
          ? [light.r, light.g, light.b, light.a, Number.NaN, Number.NaN, Number.NaN]
          : [light.r, light.g, light.b, light.a, dark.r, dark.g, dark.b];
      },
    },
    // The three separable colour timelines (issue #730), for `PS144`'s reason:
    // `SLOT_TRACKS` grew by three, and every spelling the compiler admits is
    // posed here and its add behaviour measured. Each reads only the channels
    // its timeline writes, so a composition is judged on what the spelling
    // moves and not on a channel it leaves at setup. The colour values reuse the
    // `rgba2` row's own, cut to the channels each one keys; the alpha gets two
    // of its own, because that row keys the light alpha to 1 on both dials and
    // a spelling whose two animations agree cannot tell its two rules apart.
    ...(
      [
        ['rgb', [0, 1, 2], null, {}],
        ['alpha', [3], [[0.4], [0.8]], {}],
        ['rgb2', [0, 1, 2, 4, 5, 6], null, { dark: '333333' }],
      ] as const
    ).map(([property, channels, keyedTo, dark]): SpellingCase => {
      const setup = channels.map((c) => SLIDER_RGBA2_SETUP[c]);
      const to: number[][] = keyedTo === null ? [0, 1].map((which) => channels.map((c) => SLIDER_RGBA2_TO[which][c])) : keyedTo.map((row) => [...row]);
      return {
        spelling: `slot ${property}`,
        observable: true,
        kind: `slot "marker" ${property}`,
        rig: {
          slots: [
            { name: 'block', bone: 'block', attachment: 'block' },
            { name: 'marker', bone: 'block', attachment: 'marker', ...dark },
          ],
        },
        after: [],
        animation: (which) => ({
          duration: GRID_DURATION,
          loop: false,
          tracks: [{ slot: 'marker', property, keys: [{ t: 0, v: setup }, { t: GRID_DURATION, v: to[which] }] }],
        }),
        setup,
        alone: (which, share) => setup.map((at, i) => at + (to[which][i] - at) * share),
        describe: (values) => `${property} ${values.map((v) => v.toFixed(4)).join('/')}`,
        read: (skeleton) => {
          const pose = skeleton.slots.find((slot) => slot.data.name === 'marker')!.appliedPose;
          const all = [pose.color.r, pose.color.g, pose.color.b, pose.color.a, ...(pose.darkColor ? [pose.darkColor.r, pose.darkColor.g, pose.darkColor.b] : [Number.NaN, Number.NaN, Number.NaN])];
          return channels.map((c) => all[c]);
        },
      };
    }),
    { spelling: 'slot attachment', observable: true, ...SLIDER_IGNORES_ADD[1] },
    { spelling: 'drawOrder', observable: true, ...SLIDER_IGNORES_ADD[2] },
    { spelling: 'ik', observable: true, ...SLIDER_IGNORES_ADD[3] },
    { spelling: 'deform', observable: true, ...SLIDER_SUPPORTS_ADD[0] },
    { spelling: 'physics wind', observable: true, ...SLIDER_SUPPORTS_ADD[1] },
    { spelling: 'transform', observable: true, ...SLIDER_SUPPORTS_ADD[2] },
    {
      // 🚨 A slider applies its animation with `firedEvents` NULL, so an events
      // timeline a slider carries fires nothing at all — there is no value for a
      // pose to read and no composition for two sliders to have. A40 refuses the
      // pair anyway, which is a refusal over a property no pose can tell apart.
      spelling: 'events',
      observable: false,
      kind: "the skeleton's events",
      rig: { bones: RESIDUAL_BONES, events: { ping: {}, pong: {} } },
      after: [],
      animation: (which) => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [],
        events: [{ t: 0, name: which === 0 ? 'ping' : 'pong' }, { t: GRID_DURATION, name: which === 0 ? 'ping' : 'pong' }],
      }),
      setup: [],
      alone: () => [],
      describe: () => 'nothing a pose can read',
      read: () => [],
    },
    physicsCase('physics inertia', 'inertia', [0.5], [[0.9], [0.2]], (pose) => [pose.inertia]),
    physicsCase('physics strength', 'strength', [100], [[140], [60]], (pose) => [pose.strength]),
    physicsCase('physics damping', 'damping', [0.85], [[0.4], [0.6]], (pose) => [pose.damping]),
    // ⚠️ `mass` is the one whose keyed value is not what the pose stores —
    // `PhysicsConstraintMassTimeline.set` writes `1 / value` — so the reading is
    // inverted back here rather than compared against a second table.
    physicsCase('physics mass', 'mass', [1], [[2], [4]], (pose) => [1 / pose.massInverse]),
    physicsCase('physics gravity', 'gravity', [0], [[-9], [4]], (pose) => [pose.gravity]),
    physicsCase('physics mix', 'mix', [1], [[0.5], [0.25]], (pose) => [pose.mix]),
    {
      // `reset` is an event with no value: its `apply` calls `constraint.reset`
      // and writes nothing a pose holds.
      spelling: 'physics reset',
      observable: false,
      kind: 'constraint "jiggle" physics reset',
      rig: { bones: RESIDUAL_BONES },
      after: [JIGGLE],
      animation: () => ({
        duration: GRID_DURATION,
        loop: false,
        tracks: [{ physics: 'jiggle', property: 'reset', keys: [{ t: 0, v: null }, { t: GRID_DURATION, v: null }] }],
      }),
      setup: [],
      alone: () => [],
      describe: () => 'nothing a pose can read',
      read: () => [],
    },
    pathCase('path position', 'position', [0], [[0.4], [0.25]], (pose) => [pose.position]),
    pathCase('path spacing', 'spacing', [0], [[0.4], [0.25]], (pose) => [pose.spacing]),
    pathCase('path mix', 'mix', [0, 0, 0], [[0.5, 0.25, 0.75], [0.2, 0.6, 0.3]], (pose) => [pose.mixRotate, pose.mixX, pose.mixY]),
    {
      ...constraintCase('slider time', 'constraint "carried" slider time', 'time', 'slider', 'carried', [0], [[0.4], [0.25]], (skeleton) => [
        skeleton.findConstraint('carried', Slider)!.appliedPose.time,
      ]),
      after: carriedFor({}),
      extra: { 'carried-pose': CARRIED_POSE },
    },
    {
      ...constraintCase('slider mix', 'constraint "carried" slider mix', 'mix', 'slider', 'carried', [0], [[0.6], [0.3]], (skeleton) => [
        skeleton.findConstraint('carried', Slider)!.appliedPose.mix,
      ]),
      after: carriedFor({ mix: 0 }),
      extra: { 'carried-pose': CARRIED_POSE },
    },
  ];

  /** `compileKindRig` with one more seat: constraints that have to sit after the dials. */
  const spellingRun = (
    kind: SpellingCase,
    patches: Array<Record<string, unknown>> = [],
  ): { data: SkeletonData; report: ReturnType<typeof validate> } => {
    const dirs = writeProbeRig({
      bones: SLIDER_KIND_BONES,
      ...kind.rig,
      constraints: [
        ...SLIDER_KIND_DIALS.map((dial, seat) => dialConstraint(dial, patches[seat] ?? {})),
        ...kind.after,
      ],
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          archetype: 'static_probe',
          cut: 'static_probe',
          easings: {},
          animations: {
            ...Object.fromEntries(SLIDER_KIND_DIALS.map((dial, which) => [`${dial.name}-pose`, kind.animation(which)])),
            ...(kind.extra ?? {}),
          },
        },
        null,
        2,
      )}\n`,
    );
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    return {
      data: posableFromText(built.skeletonText, built.atlasText, dirs.outDir).data,
      report: validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: dirs.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      }),
    };
  };
  /** Which of the two closed forms a fixture landed on, or neither. */
  const ruleOf = (kind: SpellingCase, data: SkeletonData): { rule: string; worst: number; apart: number } => {
    const floor = spellingFloor(kind);
    let sum = 0;
    let later = 0;
    let apart = 0;
    for (const at of kindGridRows) {
      const shares = kindShares(at);
      const got = kind.read(skeletonPosedAt(data, SLIDER_KIND_DIALS, at));
      const asSum = kind.setup.map((base, i) => base + (kind.alone(0, shares[0])[i] - base) + (kind.alone(1, shares[1])[i] - base));
      const asLater = kind.alone(1, shares[1]);
      sum = Math.max(sum, maxApart(got, asSum));
      later = Math.max(later, maxApart(got, asLater));
      apart = Math.max(apart, maxApart(asSum, asLater));
    }
    if (sum <= floor) return { rule: 'the sum', worst: sum, apart };
    if (later <= floor) return { rule: 'the later slider alone', worst: later, apart };
    return { rule: 'NEITHER closed form', worst: Math.min(sum, later), apart };
  };

  const censusRows: string[] = [];
  const censusTable: string[] = [];
  const censusFamilies = new Set<string>();
  let censusDisagree = 0;
  for (const kind of SPELLING_CENSUS) {
    const { data, report } = spellingRun(kind);
    const animation = data.animations.find((one) => one.name === `${SLIDER_KIND_DIALS[1].name}-pose`);
    const timelines = animation === undefined ? [] : animation.timelines;
    if (timelines.length !== 1) {
      censusRows.push(`${kind.spelling}: the second dial's animation carries ${timelines.length} timeline(s), so there is no one flag to read`);
      continue;
    }
    const timeline = timelines[0];
    const declares = timeline.additive;
    for (const id of timeline.propertyIds) censusFamilies.add(String(Property[Number(id.split('|')[0])] ?? id));
    if (!kind.observable) {
      censusTable.push(`${kind.spelling} (${timeline.constructor.name}, additive ${String(declares)}) — nothing a pose can read`);
      continue;
    }
    if (report.failures.some((one) => one.assertion === DRIVEN_RULE)) {
      censusRows.push(
        `${kind.spelling}: this fixture's own constraint is declared where the dials have already run, so what it measures is a ` +
          `write nothing reads — ${report.failures.find((one) => one.assertion === DRIVEN_RULE)!.detail}`,
      );
    }
    const measured = ruleOf(kind, data);
    if (measured.rule === 'NEITHER closed form') {
      censusRows.push(`${kind.spelling}: two additive sliders put it ${measured.worst.toExponential(3)} from the nearer of the two closed forms`);
    }
    if (measured.apart <= spellingFloor(kind)) {
      censusRows.push(`${kind.spelling}: the sum and the later slider alone are the same numbers on this fixture, so its rule cannot be read off a pose`);
    }
    if (declares && measured.rule !== 'the sum') {
      censusRows.push(`${kind.spelling}: \`${timeline.constructor.name}.additive\` is true and two additive sliders give ${measured.rule}`);
    }
    if (!declares && measured.rule === 'the sum') censusDisagree++;
    // The plant, data: the later slider at the format default. Every observable
    // spelling has to collapse to that slider's own closed form.
    const planted = ruleOf(kind, spellingRun(kind, [{}, { additive: false }]).data);
    if (planted.rule !== 'the later slider alone') {
      censusRows.push(`${kind.spelling}: with the later slider at the format default the target is ${planted.rule} rather than that slider alone`);
    }
    censusTable.push(
      `${kind.spelling} (${timeline.constructor.name}, additive ${String(declares)}) — ${measured.rule} to ${measured.worst.toExponential(3)}` +
        `${declares === (measured.rule === 'the sum') ? '' : ' ⚠️ CONTRADICTS the flag'}; A40 ${report.failures.some((one) => one.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET') ? 'refuses' : 'accepts'}`,
    );
  }
  const censusHeld = censusRows.length === 0;
  say(
    'PS143_EVERY_SPELLING_OF_THE_MOTION_VOCABULARY_POSED_UNDER_TWO_ADDITIVE_SLIDERS_LANDS_ON_ONE_OF_TWO_CLOSED_FORMS',
    censusHeld,
    probeDetail(
      censusHeld,
      censusRows,
      `${SPELLING_CENSUS.length} spellings, each compiled under two additive sliders keying it to two different values and read at ` +
        `${kindGridRows.length} cells of the two dials — and every constraint one of them declares is declared AFTER the dials, which ` +
        `is the only order in which that constraint READS what they wrote (#665: ` +
        `${SPELLING_CENSUS.filter((one) => one.after.length > 0).length} rows declare a constraint of their own, and the ` +
        `${SPELLING_CENSUS.filter((one) => one.after.some((entry) => String(entry.type) !== 'slider')).length} whose constraint is not ` +
        `the driven slider sat the other way round until then, measuring these same numbers over a value nothing read): ` +
        `${censusTable.join('; ')}. ⇒ every observable one is exactly the sum or exactly ` +
        `the later slider in the array, never something between; every spelling whose timeline declares itself additive is the sum; ` +
        `${censusDisagree} spelling(s) that declare themselves NON-additive are the sum anyway, which is what A40 cannot see; and with ` +
        'the later slider left at the format default every observable one collapses to that slider alone',
      (count) => `${count} spelling(s) of the vocabulary are not one of the two rules:`,
    ),
    'issue #652 item 4: the card asks for the 21 unposed spellings "as a table rather than an estimate", and a table of ' +
      '`Timeline.additive` would be a transcription of the runtime rather than a measurement of it. All thirty are posed ' +
      'here instead, so the flag and the behaviour sit in the same row and can disagree — which one pair does. The ' +
      'gated half is chosen to survive a repair: an additive timeline must add, no spelling may land between the two ' +
      'forms, and the plant has to collapse every one of them, while the count of flag-versus-behaviour disagreements ' +
      'is printed so that fixing A40 improves the output instead of reddening it',
  );

  // =========================================================================
  // 7. what a rig spec cannot reach at all (#652 item 4)
  // =========================================================================
  //
  // ⭐ `PS135` published `sequence` as a named absence because no rig spec
  // reaches one. That was one spelling, asserted. The population is derivable:
  // the runtime's own `Property` enum is every timeline family Spine 4.3 has,
  // the census above is every family a motion spec can key, and the difference
  // is the set a rig spec cannot reach — each of which is then offered to the
  // compiler on every target a track can name and has to be refused by all of
  // them.
  //
  // 🔸 **What this does NOT derive, named rather than implied.** The families
  // are derivable; not every SPELLING is, and the reason is in the refusals
  // themselves. A bone, slot, physics, path or slider track that names a
  // property the compiler does not know is refused with the list it does know —
  // so those twenty-five spellings can be read off the tool, and they are,
  // against the census both ways. ⭐ The bone family was the exception until
  // issue #656 and is the reason this comment used to stop at fifteen: it was
  // refused as *"bone X cannot take slot property Y"*, which named the wrong
  // family for a spelling that belongs to none and enumerated nothing, so its
  // ten had to be stated here with nothing to check them against. What is still
  // stated is the five animation-level families: they are in the unknown-key
  // message beside `duration`, `loop`, `note` and `tracks`, which no rule here
  // separates — a list of the keys an animation OBJECT may carry is not a list
  // of timeline families, and splitting it into two would put the timeline half
  // in a second table nothing dispatches on.
  const TRACK_TARGETS: Array<[string, Record<string, unknown>]> = [
    ['bone', { bone: 'vane' }],
    ['slot', { slot: 'marker' }],
    ['physics', { physics: 'jiggle' }],
    ['path', { path: 'ride' }],
    ['slider', { slider: 'carried' }],
  ];
  const unreachedDirs = writeProbeRig({
    bones: RESIDUAL_BONES,
    slots: [
      { name: 'block', bone: 'block', attachment: 'block' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
      { name: 'track', bone: 'root', attachment: 'track' },
    ],
    skins: { default: { ...PROBE_DEFAULT_SKIN, track: { track: PATH_SPINE } } },
    constraints: [RIDE, JIGGLE, ...carriedFor({})],
  });
  /** Offer one spelling on one target and hand back the refusal, or null when it compiled. */
  const offerSpelling = (target: Record<string, unknown>, property: string): string | null => {
    const motionPath = join(unreachedDirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          archetype: 'static_probe',
          cut: 'static_probe',
          easings: {},
          animations: {
            'carried-pose': CARRIED_POSE,
            probe: { duration: GRID_DURATION, loop: false, tracks: [{ ...target, property, keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [1] }] }] },
          },
        },
        null,
        2,
      )}\n`,
    );
    try {
      compile({ rigPath: unreachedDirs.rigPath, motionPath, outDir: unreachedDirs.outDir, imagesDir: unreachedDirs.dir });
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };
  /** The list a refusal prints of what it DOES know — the only place four of the five families state their own vocabulary. */
  const knownFrom = (refusal: string | null): string[] => {
    const match = refusal === null ? null : /\(it has: ([^)]+)\)/.exec(refusal);
    return match === null ? [] : match[1].split(', ');
  };
  const runtimeFamilies: string[] = [];
  for (let i = 0; ; i++) {
    const name = Property[i];
    if (typeof name !== 'string') break;
    runtimeFamilies.push(name);
  }
  const unreachedFamilies = runtimeFamilies.filter((name) => !censusFamilies.has(name));
  /** The spellings the census keys under one target family, read off the census rather than restated. */
  const censusSpellings = (family: string): string[] =>
    SPELLING_CENSUS.filter((one) => one.spelling.startsWith(`${family} `)).map((one) => one.spelling.slice(family.length + 1));
  // ⭐ `bone` joined this list in issue #656, and that is the whole of the
  // derivation the census gained: the ten bone spellings it poses are now read
  // back off the compiler's own refusal and compared against it both ways,
  // instead of being a list this file keeps privately. What it does NOT do is
  // BUILD the census from that list — the fixtures carry keyed values no
  // refusal can state, and a census generated from the compiler would agree
  // with the compiler whatever it said, which is the comparison below written
  // as a tautology.
  const ENUMERATING = ['bone', 'slot', 'physics', 'path', 'slider'];
  const unreachedRows: string[] = [];
  const unreachedSays: string[] = [];
  const quoted: string[] = [];
  for (const family of unreachedFamilies) {
    const accepted = TRACK_TARGETS.filter(([, target]) => offerSpelling(target, family) === null).map(([label]) => label);
    if (accepted.length > 0) {
      unreachedRows.push(`"${family}" is not in the census and yet compiles as a ${accepted.join(' / ')} track, so the census is missing a spelling rather than the format being out of reach`);
    }
    if (quoted.length === 0) {
      const refusal = offerSpelling(TRACK_TARGETS[1][1], family);
      if (refusal !== null) quoted.push(`${family} offered as a slot track: ${refusal.split(': ').slice(1).join(': ')}`);
    }
    unreachedSays.push(family);
  }
  if (unreachedFamilies.length === 0) {
    unreachedRows.push('the census reaches every family the runtime declares, so there is nothing here this control can measure and its plant would be about nothing');
  }
  // The four families whose own refusal states their vocabulary, both ways.
  for (const label of ENUMERATING) {
    const expected = censusSpellings(label);
    const target = TRACK_TARGETS.find(([name]) => name === label);
    const known = knownFrom(target === undefined ? null : offerSpelling(target[1], 'wobble'));
    const missing = expected.filter((one) => !known.includes(one));
    const extraSpellings = known.filter((one) => !expected.includes(one));
    if (known.length === 0) {
      unreachedRows.push(`a ${label} track spelled wrongly is no longer refused with the list of what this compiler knows, so the ${label} vocabulary is no longer readable off the tool`);
      continue;
    }
    if (missing.length > 0 || extraSpellings.length > 0) {
      unreachedRows.push(
        `the ${label} vocabulary the compiler prints is [${known.join(', ')}] and the census keys [${expected.join(', ')}]` +
          `${missing.length > 0 ? ` — ${missing.join(', ')} is not in the compiler's list` : ''}` +
          `${extraSpellings.length > 0 ? ` — ${extraSpellings.join(', ')} is in it and not in the census` : ''}`,
      );
    }
  }
  // The plant, in memory: a family dropped from the census has to appear here.
  const plantedFamilies = new Set(censusFamilies);
  const droppedFamily = [...censusFamilies].sort()[0];
  plantedFamilies.delete(droppedFamily);
  if (runtimeFamilies.filter((name) => !plantedFamilies.has(name)).length !== unreachedFamilies.length + 1) {
    unreachedRows.push('a family removed from the census does not come back as unreached, so this derivation cannot see one going missing');
  }
  const unreachedHeld = unreachedRows.length === 0;
  say(
    'PS144_THE_TIMELINE_FAMILIES_A_RIG_SPEC_CANNOT_REACH_ARE_A_DERIVED_POPULATION_AND_EVERY_ONE_IS_REFUSED_BY_NAME',
    unreachedHeld,
    probeDetail(
      unreachedHeld,
      unreachedRows,
      `the runtime declares ${runtimeFamilies.length} timeline families and the census above keys ${censusFamilies.size} of them, so ` +
        `${unreachedFamilies.length} are out of a rig spec's reach: ${unreachedSays.join(', ')}. Each was offered to the compiler on all ` +
        `${TRACK_TARGETS.length} targets a track can name and refused by every one — ${quoted[0] ?? 'no refusal was printed'}. ` +
        `And the vocabulary itself is read off the refusals where it can be: a wrongly spelled bone, slot, physics, path or ` +
        `slider track is refused with the list of timelines that target does have, which covers ` +
        `${ENUMERATING.reduce((count, family) => count + censusSpellings(family).length, 0)} of the ${SPELLING_CENSUS.length} spellings and is ` +
        `compared against the census both ways (${ENUMERATING.map((family) => `${family} ${censusSpellings(family).length}`).join(', ')}). ` +
        'The bone family is in that list since issue #656 and its ten used to be stated here, because the refusal it had named ' +
        'the SLOT family and enumerated nothing. What is still stated is the five animation-level families, which share one ' +
        'unknown-key message with `duration`, `loop`, `note` and `tracks` that no rule here separates',
      (count) => `${count} clause(s) of the reachability derivation did not hold:`,
    ),
    'issue #652 item 4 asks which spellings a rig spec cannot reach and for the output of one. `PS135` answered that for ' +
      '`sequence` by asserting it; this derives the whole set instead, from the runtime\'s own enum against what the ' +
      'census actually keyed, and then makes each member answer for itself on every target rather than trusting the ' +
      'subtraction. The clause that keeps the subtraction honest is the reverse one — a family that is missing from the ' +
      'census because nobody wrote its spelling would show up here as unreached AND compile, which is a different fault ' +
      'from a family the format has and rigc does not emit',
  );

  // =========================================================================
  // 8. what `apply` does with `add`, and A40 reading that instead (#655)
  // =========================================================================
  //
  // ⭐ `PS143` above measures the RULE two additive sliders land on and prints
  // the flag beside it, which is how the two disagreeing classes were found.
  // This measures the INSTRUMENT the repaired `A40` replaced the flag with:
  // `timelineAddBehaviour` poses each timeline twice with `add` set and reports
  // `accumulates` / `overwrites` / `inert`, and every one of those has to be the
  // same answer the census's own pose gives — `accumulates` where the pair is
  // the sum, `overwrites` where it is the later slider alone, `inert` exactly
  // where nothing a pose can read moved.
  //
  // 🔒 The third state is what retires the events clause, and it is measured
  // rather than excepted. A slider applies its animation with `firedEvents`
  // null, so an events timeline under one fires nothing and neither slider has
  // anything on that property for the other to erase; the same holds for a
  // physics `reset`, whose window is empty when `lastTime === time`. Neither is
  // named anywhere — they fall out of "this timeline moved no pose at all",
  // which is the same clause that would catch a third one nobody has thought of.
  //
  // 🚨 The plant is the one shape that keeps `inert` from becoming an amnesty:
  // with the later slider at the format default EVERY spelling that is not inert
  // has to be refused by name, and every inert one still must not be — so a
  // probe stuck at `inert` reddens this, and so does one stuck at `accumulates`.
  const probedRows: string[] = [];
  const probedTable: string[] = [];
  const probedFlagApart: string[] = [];
  const RULE_BEHAVIOUR: Record<string, string> = { 'the sum': 'accumulates', 'the later slider alone': 'overwrites' };
  for (const kind of SPELLING_CENSUS) {
    const { data, report } = spellingRun(kind);
    const animation = data.animations.find((one) => one.name === `${SLIDER_KIND_DIALS[1].name}-pose`);
    const timelines = animation === undefined ? [] : animation.timelines;
    if (timelines.length !== 1) {
      probedRows.push(`${kind.spelling}: the second dial's animation carries ${timelines.length} timeline(s), so there is no one class to probe`);
      continue;
    }
    const timeline = timelines[0];
    const probed = timelineAddBehaviour(data, timeline);
    const posed = kind.observable ? (RULE_BEHAVIOUR[ruleOf(kind, data).rule] ?? 'NEITHER closed form') : 'inert';
    if (probed !== posed) {
      probedRows.push(`${kind.spelling}: the probe says \`${probed}\` and the pose says \`${posed}\` — the instrument and the skeleton disagree`);
    }
    const refused = report.failures.some((one) => one.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET');
    if (refused !== (probed === 'overwrites')) {
      probedRows.push(
        `${kind.spelling}: two ADDITIVE sliders on it are ${refused ? 'refused' : 'accepted'} by A40 while the probe says ` +
          `\`${probed}\`, so the refusal is not the one the probe decides`,
      );
    }
    // The plant, data: the later slider left at the format's own default.
    const planted = spellingRun(kind, [{}, { additive: false }]).report;
    const plantedRefused = planted.failures.some((one) => one.assertion === 'A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET');
    if (plantedRefused !== (probed !== 'inert')) {
      probedRows.push(
        `${kind.spelling}: with the later slider at the format default A40 ${plantedRefused ? 'refuses' : 'accepts'} it, and ` +
          `the probe says \`${probed}\` — a non-inert spelling must be named there and an inert one must not`,
      );
    }
    if (timeline.additive !== (probed === 'accumulates')) {
      probedFlagApart.push(`${timeline.constructor.name} declares additive ${String(timeline.additive)} and probes \`${probed}\``);
    }
    probedTable.push(`${kind.spelling} (${timeline.constructor.name}) — ${probed}`);
  }
  const probedHeld = probedRows.length === 0;
  say(
    'PS145_WHAT_APPLY_DOES_WITH_ADD_IS_POSED_PER_CLASS_AND_IS_THE_SAME_ANSWER_THE_SKELETON_GIVES',
    probedHeld,
    probeDetail(
      probedHeld,
      probedRows,
      `${SPELLING_CENSUS.length} spellings, each probed by applying its own timeline twice with \`add\` set and compared ` +
        `against the rule the same fixture poses: ${probedTable.join('; ')}. ⇒ every spelling the census poses as the sum ` +
        'probes `accumulates`, every one it poses as the later slider alone probes `overwrites`, and the ones with nothing ' +
        'a pose can read probe `inert`; A40 refuses exactly the `overwrites` ones with both sliders additive, and with the ' +
        `later slider at the format default it refuses exactly the ones that are not inert. ${probedFlagApart.length} class(es) ` +
        `disagree with their own \`Timeline.additive\`${probedFlagApart.length === 0 ? '' : `: ${probedFlagApart.join('; ')}`}`,
      (count) => `${count} clause(s) of the probe-against-pose comparison did not hold:`,
    ),
    'issue #655: `A40` decided this by reading `Timeline.additive`, which two classes declare falsely about themselves, so ' +
      'two correct rigs were refused with a sentence about the runtime the runtime does not perform. The repair could have ' +
      'been a table of those two written into the validator — the hand-kept list this repository has a judgment about, and ' +
      'one that would have been right until the third class. It poses each class instead, and this is where that instrument ' +
      'answers to something other than itself: the verdict it produces has to be the verdict the census\'s own skeleton ' +
      'gives, on all thirty spellings, in both directions. The disagreement count is PRINTED rather than gated, because a ' +
      'runtime that repaired its own flags would otherwise turn this red for improving',
  );

  // =========================================================================
  // the world `scale` readers fold below 0, and the range that walks into it
  // =========================================================================
  //
  // ⭐ `PS138` measured that `sqrt(a² + c²)` with the driven field in both terms
  // is `|value|`, and #652's landing wrote that onto §3.5.2.1 — and then nothing
  // refused the range. A `rotate` dial leaving its circle is refused at both
  // ends; a `scaleX` dial dipping below 0 compiled, gated green and posed its
  // lower half as its upper half in reverse.
  //
  // 🚨 The two failures are not the same failure, which is why the rule below is
  // a second clause rather than the circle with another property name in it: a
  // reading the range cannot reach pins one frame, a reading it reaches TWICE
  // poses two dial positions the same. So the fold is posed here on a dial the
  // rule still ACCEPTS — the reader folds whatever range is written over it, and
  // the refusal is about the range — which is also what keeps this measurement
  // alive after the rule landed.
  const SCALE_DIAL = { from: 0, to: 0.5, scale: 0.25 };
  const SCALE_SWEEP_STEPS = 8;
  /** One `local: false` world-scale dial over `yaw-pose` (0s..1s); `to` places the window and `scale` sizes it. */
  const worldScaleDial = (patch: Record<string, unknown> = {}): Array<Record<string, unknown>> => [
    pairSlider('squash', 'yaw-pose', 'yaw-dial', { property: 'scaleX', local: false, ...SCALE_DIAL, ...patch }),
  ];
  /** A sweep of the dial bone's own scale — what a consumer turns, in the units the slider reads. */
  const scaleSweep = (a: number, b: number): Record<string, unknown> => ({
    duration: 1,
    loop: false,
    tracks: [{ bone: 'yaw-dial', property: 'scalex', keys: [{ t: 0, v: [a] }, { t: 1, v: [b] }] }],
  });
  /** The slider's applied time and the pose behind it, at one cell of that sweep. */
  const scaleCell = (data: SkeletonData, sample: number): { time: number; flag: number } => {
    const skeleton = poseAtSample(data, 'swing', SCALE_SWEEP_STEPS, sample);
    return { time: skeleton.findConstraint('squash', Slider)!.appliedPose.time, flag: boneOf(skeleton, 'flag').rotation };
  };
  const scaleCells = (constraints: Array<Record<string, unknown>>, a: number, b: number): Array<{ time: number; flag: number }> => {
    const data = timelinePosable(sliderPairDirs(constraints), sliderPairMotion({ swing: scaleSweep(a, b) })).data;
    return Array.from({ length: SCALE_SWEEP_STEPS + 1 }, (_, i) => scaleCell(data, i));
  };
  /** The value the sweep parks the dial bone at, at cell `i` of `a`..`b`. */
  const drivenAt = (i: number, a: number, b: number): number => a + ((b - a) * i) / SCALE_SWEEP_STEPS;
  /**
   * float64 noise on these times, and nothing else.
   *
   * ⭐ The fold is not a near-miss to be tolerated: `sqrt(a² + c²)` squares the
   * driven field, so `±v` reach the reader as the same float64, and the two
   * halves land on the same time to the bit. The floor is here so a run can say
   * how far from that it actually was rather than assert an exact equality it
   * would not be able to report on.
   */
  const SCALE_FOLD_FLOOR = 16 * Number.EPSILON;

  // The dial whose bottom is exactly 0 — legal, and still folded by its reader
  // wherever a consumer turns the bone below 0.
  const foldCells = scaleCells(worldScaleDial({ to: 0 }), -2, 2);
  const foldTwin = scaleCells(worldScaleDial({ to: 0, local: true }), -2, 2);
  const foldRows: string[] = [];
  let foldWorst = 0;
  let foldTwinGap = Infinity;
  for (let i = 0; i < SCALE_SWEEP_STEPS / 2; i++) {
    const mirror = SCALE_SWEEP_STEPS - i;
    const driven = drivenAt(i, -2, 2);
    const gap = Math.abs(foldCells[i].time - foldCells[mirror].time);
    const posed = Math.abs(foldCells[i].flag - foldCells[mirror].flag);
    foldWorst = Math.max(foldWorst, gap, posed);
    if (gap > SCALE_FOLD_FLOOR || posed > SCALE_FOLD_FLOOR) {
      foldRows.push(
        `the world dial at ${driven.toFixed(3)} applies ${foldCells[i].time.toFixed(6)}s and poses ${foldCells[i].flag.toFixed(4)}°, ` +
          `while at ${(-driven).toFixed(3)} it applies ${foldCells[mirror].time.toFixed(6)}s and poses ${foldCells[mirror].flag.toFixed(4)}° — ` +
          `${Math.max(gap, posed).toExponential(3)} apart, so this pair is not the mirror the refusal names`,
      );
    }
    // The negative control, and it is a closed form rather than "they differ":
    // read `local: true` the same dial takes the driven value SIGNED, so every
    // position below 0 maps to a time below the animation and `Math.max(0, …)`
    // pins it to 0.000s while the half above 0 ramps.
    for (const cell of [i, mirror]) {
      const at = drivenAt(cell, -2, 2);
      const want = Math.max(0, 0 + (at - SCALE_DIAL.from) * SCALE_DIAL.scale);
      if (Math.abs(foldTwin[cell].time - want) > SCALE_FOLD_FLOOR) {
        foldRows.push(
          `the same dial read \`local: true\` at ${at.toFixed(3)} applies ${foldTwin[cell].time.toFixed(6)}s, and its own ` +
            `mapping asks for ${want.toFixed(6)}s — so the equality above is this fixture's rather than the reader's`,
        );
      }
    }
    foldTwinGap = Math.min(foldTwinGap, Math.abs(foldTwin[i].time - foldTwin[mirror].time));
    // 🚨 …and the dial has to MOVE, or every clause above is satisfied by a
    // fixture where nothing does: two halves of a dead sweep are equal, and so
    // are two halves of one clamped flat to 0.000s. The step is required
    // strictly, walking the lower half in toward the neutral.
    if (!(foldCells[i].time > foldCells[i + 1].time)) {
      foldRows.push(
        `the world dial applies ${foldCells[i].time.toFixed(6)}s at ${driven.toFixed(3)} and ${foldCells[i + 1].time.toFixed(6)}s at ` +
          `${drivenAt(i + 1, -2, 2).toFixed(3)} — it does not move between them, so the mirror above compares two cells of a dead dial`,
      );
    }
  }
  const foldHeld = foldRows.length === 0;
  say(
    'PS151_A_WORLD_SCALE_READING_IS_A_MAGNITUDE_SO_THE_DIAL_BELOW_0_POSES_AS_THE_DIAL_ABOVE_IT',
    foldHeld,
    probeDetail(
      foldHeld,
      foldRows,
      `${SCALE_SWEEP_STEPS / 2} mirror pair(s) of a dial swept -2..+2, worst ${foldWorst.toExponential(3)} against a float64 ` +
        `floor of ${SCALE_FOLD_FLOOR.toExponential(3)}: the times are ` +
        `${foldCells.map((cell) => cell.time.toFixed(3)).join(' ')} and the posed flag ` +
        `${foldCells.map((cell) => cell.flag.toFixed(2)).join(' ')}°. ⇒ the lower half of the sweep is the upper half in ` +
        `reverse, to the bit. The SAME dial read \`local: true\` is on its own signed mapping at every cell, its closest ` +
        `mirror pair ${foldTwinGap.toExponential(3)} apart — so what folds is the reader and not the fixture`,
      (count) => `${count} clause(s) of the world-scale fold did not hold:`,
    ),
    'issue #657: the refusal below is a sentence about what a consumer will see, and this is where it is read off a ' +
      'skeleton rather than off `FromScaleX.value`. It is deliberately posed on a dial whose window starts at 0 — a ' +
      'shape the rule still accepts — for two reasons: the fold belongs to the READER and not to the range, so a ' +
      'control that needed a refused rig could not exist after the rule; and it is the answer to "why not just ' +
      'document it", since this dial is documented, legal and still poses two positions the same',
  );

  const foldRefusal = (patch: Record<string, unknown> = {}): string | null =>
    refusal(sliderPairDirs(worldScaleDial(patch)), sliderPairMotion());
  const foldedX = foldRefusal();
  const foldedY = foldRefusal({ property: 'scaleY' });
  say(
    'PS152_A_WORLD_SCALE_RANGE_THAT_DIPS_BELOW_0_IS_REFUSED_WITH_THE_MIRROR_IT_WOULD_POSE',
    foldedX !== null &&
      foldedY !== null &&
      foldedX.includes('run from -2.000 to 2.000') &&
      foldedX.includes('`FromScaleX.value` as `Math.sqrt(a² + c²)`') &&
      foldedY.includes('`FromScaleY.value` as `Math.sqrt(b² + d²)`') &&
      foldedX.includes('the bone at -2.000 is read as 2.000 and maps to time 1.000s — the time the bone at 2.000 maps to') &&
      foldedX.includes('Positions below 0 read as the mirror of positions above it') &&
      // …and the consequence, computed off the same window: the 2.000 below 0
      // mirrors onto 0.000..2.000, which is the second half of the animation.
      foldedX.includes('2.000 of the range below 0 repeats 0.000..2.000, which is 0.500s..1.000s of the animation, in reverse.') &&
      foldedX.includes('"local": true') &&
      foldedX.includes('does not dip below 0') &&
      // The circle's two refusals and this one are three, and none of them says
      // another's thing — the same check `PS37` makes of the pair, extended to
      // the reader that arrived after it.
      !foldedX.includes('below 0°') &&
      !foldedX.includes('is dead') &&
      !foldedX.includes('does not cross 0°') &&
      wrapped !== null &&
      !wrapped.includes('the mirror of positions above it') &&
      !wrapped.includes('does not dip below 0'),
    foldedX === null || foldedY === null
      ? `the compile went through: scaleX ${foldedX === null ? 'compiled' : 'refused'}, scaleY ${foldedY === null ? 'compiled' : 'refused'}`
      : `refused with: ${foldedX} — and the scaleY dial with: ${foldedY}`,
    'the reader is `Math.sqrt(a² + c²)` with the driven field in both terms, so the range below 0 is not wrong by a ' +
      'little, it is a second copy of the range above it: the author sets -2 and the runtime reads +2. The message has ' +
      'to carry the mirror rather than a dead arc, because "dead" is what the circle means and it would send an author ' +
      'looking for the frame their lower half pins to — there is no such frame, it is playing the upper half backwards. ' +
      'Each property names its OWN reader and its own two matrix terms, since `scaleY` is `sqrt(b² + d²)` and a message ' +
      'that named `a² + c²` on both would be a copy that drifted the moment it was written',
  );

  // The two shapes that must keep building, and the line between them. A window
  // whose bottom is exactly 0 is legal because the floor is REACHED — a bone
  // whose own scale or whose parent's is 0 reads exactly 0 — and `local: true`
  // is the repair the message names, which is only worth naming if it works.
  const bottomAtZero = pairGate(worldScaleDial({ to: 0 }), { swing: scaleSweep(-2, 2) });
  const readLocally = pairGate(worldScaleDial({ local: true }), { swing: scaleSweep(-2, 2) });
  const signedDialCells = scaleCells(worldScaleDial({ local: true }), -2, 2);
  const signedDialWanted = signedDialCells.map((_, i) => SCALE_DIAL.to + (drivenAt(i, -2, 2) - SCALE_DIAL.from) * SCALE_DIAL.scale);
  const signedDialWorst = Math.max(...signedDialCells.map((cell, i) => Math.abs(cell.time - signedDialWanted[i])));
  // A thousandth of a unit below the floor, which is a thousand times the slack
  // the boundary carries and still the smallest edit that crosses the line.
  const justBelow = foldRefusal({ to: SCALE_DIAL.scale / 1000 });
  say(
    'PS153_A_WINDOW_WHOSE_BOTTOM_IS_EXACTLY_0_IS_LEFT_ALONE_AND_THE_REPAIR_THE_MESSAGE_NAMES_DRIVES_THE_NEGATIVE_HALF_TOO',
    bottomAtZero.failures.length === 0 &&
      readLocally.failures.length === 0 &&
      bottomAtZero.passed.includes('A37_SLIDER_CONSTRAINT_EFFECTIVE') &&
      signedDialWorst <= SCALE_FOLD_FLOOR &&
      justBelow !== null &&
      justBelow.includes('run from -0.001 to 3.999'),
    `the 0.000..4.000 window gates green (${bottomAtZero.passed.length} assertions ran) and the same mapping read ` +
      `\`local: true\` gates green and applies ${signedDialCells.map((cell) => cell.time.toFixed(3)).join(' ')}s across -2..+2, ` +
      `its own signed mapping to ${signedDialWorst.toExponential(3)}; a window 0.001 lower is ` +
      `${justBelow === null ? 'still accepted' : `refused: ${justBelow.slice(0, 160)}…`}`,
    'a refusal is only worth having if the forms it points at build, and this pair is the whole of what the rule leaves ' +
      'standing: the floor is reached rather than approached, so a squash axis written 0..4 is correct and untouched, ' +
      'and `local: true` reads `source.scaleX` signed — the negative half arrives as itself and maps to the first half ' +
      'of the animation instead of onto the second. The third case is the line: the boundary carries 1e-6 of outward ' +
      'slack for the division that places it, so what has to be shown is that a window a THOUSANDTH below 0 is still ' +
      'refused — a slack that swallowed a real range would be a rule that quietly stopped being one',
  );

  // The other branch, and the arithmetic it is easy to get wrong.
  const underTheFloor = foldRefusal({ to: 1.5 });
  // Posed: a dial whose window the reader's output never enters holds ONE frame.
  // The window here is 2.000..6.000 — legal — and the sweep stays inside ±3, so
  // every cell whose magnitude is under 2 maps to a time below the animation.
  const outsideCells = scaleCells(worldScaleDial({ from: 4 }), -3, 3);
  const outsideWanted = outsideCells.map((_, i) =>
    Math.max(0, SCALE_DIAL.to + (Math.abs(drivenAt(i, -3, 3)) - 4) * SCALE_DIAL.scale),
  );
  const outsideWorst = Math.max(...outsideCells.map((cell, i) => Math.abs(cell.time - outsideWanted[i])));
  const outsideHeld = outsideCells.filter((cell) => cell.time === 0).length;
  say(
    'PS154_A_WINDOW_LYING_WHOLLY_BELOW_0_IS_TOLD_ITS_OWN_WIDTH_AND_THE_ONE_FRAME_IT_HOLDS',
    underTheFloor !== null &&
      underTheFloor.includes('run from -6.000 to -2.000') &&
      underTheFloor.includes('the bone at -6.000 is read as 6.000 and maps to time 3.000s') &&
      underTheFloor.includes('the whole 4.000 of this range is below 0') &&
      underTheFloor.includes("reaches none of the animation's 1s") &&
      underTheFloor.includes('holds the frame at 1.000s') &&
      // the width is the part of the range under the floor, not the reach to its
      // far end — `-lowest` here is 6.000, which is the READING and already in
      // the sentence twice
      !underTheFloor.includes('6.000 of this range') &&
      // …and it does not also print the straddling sentence, which would be two
      // consequences for one range
      !underTheFloor.includes('repeats') &&
      foldedX !== null &&
      !foldedX.includes('reaches none') &&
      outsideWorst <= SCALE_FOLD_FLOOR &&
      outsideHeld > 0,
    underTheFloor === null
      ? 'a window lying wholly below 0 compiled'
      : `refused with: ${underTheFloor} — and posed, a legal 2.000..6.000 window swept -3..+3 applies ` +
        `${outsideCells.map((cell) => cell.time.toFixed(4)).join(' ')}s, its own folded-and-clamped mapping to ` +
        `${outsideWorst.toExponential(3)} with ${outsideHeld} of ${outsideCells.length} cell(s) held on frame 0.000s`,
    'issue #434 paid for this arithmetic one reader over: the distance from the boundary to the FAR end equals the ' +
      'width below it only while the range straddles the boundary, and a range lying wholly outside was told a width ' +
      'wider than itself. The same trap is here and it is worse disguised — `-lowest` is 6.000, a number the sentence ' +
      'already prints as the READING, so a wrong width would look like a figure that had been checked. The posed half ' +
      'is what makes the branch a measurement rather than a claim: a dial whose window the reader never enters is not ' +
      'merely mapped oddly, it holds one frame at every position a consumer can turn it to, and that is the state this ' +
      'range would ship in',
  );

  // =========================================================================
  // the reader this rule deliberately does NOT reach (#657's second question)
  // =========================================================================
  //
  // 🚨 `shearY` is the other world reader §3.5.2.1 calls bounded, and the card
  // asks whether it wants the same treatment. Measured, it does not, and the
  // reason is in the reading rather than in the range: `FromShearY.value` is
  // `(atan2(d, b) - atan2(c, a)) · radDeg - 90`, a DIFFERENCE of two angles, so
  // it keeps its sign and wraps — where a magnitude folds. And the seam it wraps
  // at is `90 - θx`, the bone's own world x-axis angle, which is not a fact the
  // compiler holds: a consumer may turn that bone with any animation. A range
  // rule of the circle's shape would therefore have to name a seam it cannot
  // know, so the three orientations below are what a rule is NOT written on.
  const SHEAR_DIAL = { from: 0, to: 0.5, scale: 0.001 };
  const shearRun = (rotation: number, from: number, to: number, steps: number): { reading: number[]; refused: string | null } => {
    const dirs = writeProbeRig({
      bones: [...SLIDER_PAIR_BONES, { name: 'shear-dial', parent: 'root', x: 0, y: 80, rotation }],
      constraints: [pairSlider('shear', 'yaw-pose', 'shear-dial', { property: 'shearY', local: false, ...SHEAR_DIAL })],
    });
    const motion = sliderPairMotion({
      swing: { duration: 1, loop: false, tracks: [{ bone: 'shear-dial', property: 'sheary', keys: [{ t: 0, v: [from] }, { t: 1, v: [to] }] }] },
    });
    const refused = refusal(dirs, motion);
    if (refused !== null) return { reading: [], refused };
    const data = timelinePosable(dirs, motion).data;
    // The applied time run back through the slider's own mapping IS the reading,
    // and the window is 1000 units wide, so both sides of the seam sit inside
    // the animation and neither is clamped.
    const reading = Array.from({ length: steps + 1 }, (_, i) => {
      const time = poseAtSample(data, 'swing', steps, i).findConstraint('shear', Slider)!.appliedPose.time;
      return (time - SHEAR_DIAL.to) / SHEAR_DIAL.scale + SHEAR_DIAL.from;
    });
    return { reading, refused: null };
  };
  /**
   * How close a reading has to sit to one of the two branches to be called that
   * branch.
   *
   * ⚠️ It is a separation threshold and NOT a floor anything attains, so it is
   * not derived and must not be read as a bound: the two branches are a whole
   * turn apart, and what the run prints is how far the worst cell actually sat
   * from the branch it was assigned — the float32-π residue of the two `atan2`
   * readings and the angles feeding them, which is five orders under this.
   */
  const SHEAR_READ_FLOOR = 1e-3;
  const SHEAR_STEPS = 12;
  const shearRows: string[] = [];
  const shearSays: string[] = [];
  let shearVerdicts = 0;
  for (const rotation of [0, 45, -60]) {
    const seam = 90 - rotation;
    const run = shearRun(rotation, seam - 6, seam + 6, SHEAR_STEPS);
    if (run.refused !== null) {
      shearVerdicts++;
      shearSays.push(`a dial on a bone at ${rotation}° is refused: ${run.refused.slice(0, 120)}…`);
      continue;
    }
    let worst = 0;
    let drop = 0;
    for (let i = 0; i <= SHEAR_STEPS; i++) {
      const driven = seam - 6 + (12 * i) / SHEAR_STEPS;
      // Below the seam the reading is the driven value; at it and above, one
      // whole turn down. The sample AT the seam is left out of the comparison —
      // `atan2` returns ±180 there and which one is a rounding — but it is still
      // required to be on one of the two branches.
      const asIs = Math.abs(run.reading[i] - driven);
      const wrappedDown = Math.abs(run.reading[i] - (driven - 360));
      if (driven < seam - SHEAR_READ_FLOOR) {
        worst = Math.max(worst, asIs);
        if (asIs > SHEAR_READ_FLOOR) {
          shearRows.push(`bone at ${rotation}°, driven ${driven.toFixed(3)}: read as ${run.reading[i].toFixed(4)}, which is not the driven value`);
        }
      } else if (driven > seam + SHEAR_READ_FLOOR) {
        worst = Math.max(worst, wrappedDown);
        drop = Math.max(drop, asIs);
        if (wrappedDown > SHEAR_READ_FLOOR) {
          shearRows.push(
            `bone at ${rotation}°, driven ${driven.toFixed(3)}: read as ${run.reading[i].toFixed(4)}, which is neither the driven ` +
              'value nor one turn below it — the seam is somewhere else',
          );
        }
      } else if (Math.min(asIs, wrappedDown) > SHEAR_READ_FLOOR) {
        shearRows.push(`bone at ${rotation}°, driven ${driven.toFixed(3)} sits on the seam and read as ${run.reading[i].toFixed(4)}, on neither branch`);
      }
    }
    if (Math.abs(drop - 360) > SHEAR_READ_FLOOR) {
      shearRows.push(`bone at ${rotation}°: the readings above the seam are ${drop.toFixed(4)} below the driven value, and a turn is 360`);
    }
    shearSays.push(`bone at ${rotation}° wraps at ${seam.toFixed(3)}°, by ${drop.toFixed(3)}, both branches to ${worst.toExponential(3)}`);
  }
  // The refutation the scale rule needs: this reader is SIGNED, so the fold's own
  // prediction is wrong here by the whole span. ±60 with the bone unrotated sits
  // well inside the window on both sides of 0.
  const signed = shearRun(0, -60, 60, 2);
  const signedFolded = signed.refused === null && Math.abs(signed.reading[0] - Math.abs(-60)) <= SHEAR_READ_FLOOR;
  if (signed.refused === null && Math.abs(signed.reading[0] + 60) > SHEAR_READ_FLOOR) {
    shearRows.push(`the bone at -60° shear reads ${signed.reading[0].toFixed(4)}, which is neither its own value nor its magnitude`);
  }
  if (signedFolded) {
    shearRows.push('the bone at -60° shear reads +60, so this reader folds after all and the scale rule above is written one property short');
  }
  const shearHeld = shearRows.length === 0;
  say(
    'PS155_THE_WORLD_SHEARY_READER_WRAPS_AT_A_SEAM_THAT_MOVES_WITH_THE_BONE_RATHER_THAN_FOLDING_AT_A_FIXED_VALUE',
    shearHeld,
    probeDetail(
      shearHeld,
      shearRows,
      `${shearSays.length} orientation(s) swept ±6° across their own seam at ${SHEAR_STEPS} cells each: ${shearSays.join('; ')}. ` +
        `⇒ the reading is the driven value below the seam and one whole turn below it above, the seam sits at 90° - the ` +
        `bone's own rotation, and the same reader hands back ${signed.refused === null ? signed.reading[0].toFixed(3) : 'nothing'} ` +
        `for a bone sheared -60 — its own value, signed, where a scale reader would return +60. ` +
        `${shearVerdicts} of the ${shearSays.length} orientation(s) are refused by the compiler today`,
      (count) => `${count} clause(s) of the shearY reading did not hold:`,
    ),
    'issue #657 asks whether `shearY` wants the scale rule, and this is the measurement that says no — twice over. It ' +
      'does not FOLD: the reader is a difference of two `atan2` calls, so it keeps its sign and a bone sheared -60 reads ' +
      '-60, where a scale reader returns +60. And what it does instead cannot be refused from a rig spec: the wrap is at ' +
      '`90° - θx`, the bone\'s own world x-axis angle, which any animation a consumer writes may move — so a range rule ' +
      'would have to name a seam the compiler does not hold, and would pass the hazardous case (a range wholly inside ' +
      'the union window, on a bone that turns) while refusing safe ones. ⛔ The compiler\'s verdict is PRINTED rather ' +
      'than asserted, because a later rule on this reader would be an improvement and a clause requiring today\'s ' +
      'silence would go red on it',
  );

  // =========================================================================
  // 6. the array is the UPDATE order too, and now something says so (#658)
  // =========================================================================
  //
  // 🚨 `PS139` and `PS140` above measured a dead axis under a green gate: with
  // the two `constraints` entries swapped, a dial that drives another slider's
  // `mix` or `time` writes into a pose whose only reader has already run, and
  // the driven axis does not move at any reading of either dial. Nothing
  // refused it, and `A40` could not — a slider whose `mix` is keyed leaves its
  // population by construction, which is why the hole is exactly the shape of
  // that exclusion. `A42` is the refusal and this holds it to those two grids.
  //
  // ⭐ **The plant is the data.** The refused rig and the accepted one are the
  // same two sliders, the same animations, the same keys, in the other array
  // order — so a rule reading anything but the two constraint indices could not
  // turn with them, and neither could one that read the flags, the mapping or
  // the animation names.
  //
  // 🔒 The three states are all asserted, because the failure mode here is a
  // rule that reports green where it has nothing to compare: the downward pair
  // is a measured PASS, the upward pair a FAIL by name, and a pair with no
  // driving key at all a SKIP that names the absence.
  const drivenRefusal = (report: ReturnType<typeof validate>): string | null =>
    report.failures.find((one) => one.assertion === DRIVEN_RULE)?.detail ?? null;
  /** How far the DRIVEN dial moves the shared bone, per reading of the driving dial — the axis the card calls dead. */
  const drivenTravel = (cells: ReturnType<typeof authorityCells>): number[] => {
    const byDriver = new Map<number, number[]>();
    for (const cell of cells) byDriver.set(cell.at[0], [...(byDriver.get(cell.at[0]) ?? []), cell.rotate]);
    return [...byDriver.values()].map((row) => Math.max(...row) - Math.min(...row));
  };
  const declaredTravel = drivenTravel(authorityDeclared);
  const swappedTravel = drivenTravel(authoritySwapped);
  const unkeyedPair = gateDials(AUTHORITY_DIALS);
  const unkeyedSkip = unkeyedPair.skipped.find((one) => one.assertion === DRIVEN_RULE);
  const timeStored = Math.max(...timeAsDead.map((cell) => Math.abs(cell.time)));
  const orderProbes: string[] = [
    ...(drivenRefusal(swapped.report) === null
      ? [`with the \`mix\` pair swapped A42 did not refuse this rig by that name — it said: ${swapped.report.failures.map((one) => one.assertion).join(', ') || 'nothing at all'}`]
      : []),
    ...[AUTHORITY_DRIVER.name, AUTHORITY_DRIVEN.name, '`mix`', 'constraints[0]', 'constraints[1]'].flatMap((term) =>
      (drivenRefusal(swapped.report) ?? '').includes(term) ? [] : [`the \`mix\` refusal does not name ${term}`],
    ),
    ...(declared.report.failures.length === 0 ? [] : [`the declared order does not gate green: ${declared.report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
    ...(declared.report.passed.includes(DRIVEN_RULE) ? [] : ['A42 did not MEASURE the declared order — a rule that only ever refuses or skips has no positive control here']),
    ...(Math.max(...swappedTravel) > authorityFloor
      ? [`with the array swapped the driven dial still moves the bone by ${Math.max(...swappedTravel).toExponential(3)}, so "dead" is not what this fixture poses`]
      : []),
    ...(Math.max(...declaredTravel) > authorityFloor
      ? []
      : ['the driven dial moves the bone on NEITHER order, so the travel comparison cannot see which one the refusal is about']),
    ...(drivenRefusal(timeBefore.report) === null
      ? ['with the carried slider FIRST in the array A42 did not refuse the `time` rig by that name']
      : []),
    ...[...(drivenRefusal(timeBefore.report) === null ? [] : ['carried', '`time`'])].flatMap((term) =>
      (drivenRefusal(timeBefore.report) ?? '').includes(term) ? [] : [`the \`time\` refusal does not name ${term}`],
    ),
    ...(drivenRefusal(timeAfter.report) === null ? [] : ['A42 refuses the `time` pair in the order that WORKS, which PS140 poses as the sum']),
    ...(timeStored > 0
      ? []
      : ['the carried slider holds time 0 at every cell of the dead order, so this fixture cannot tell a value written and unread from one never written']),
    ...(unkeyedSkip === undefined
      ? [`two dials that key no slider at all left A42 ${unkeyedPair.passed.includes(DRIVEN_RULE) ? 'PASSING over nothing' : 'with no row of its own'}`]
      : []),
    ...(unkeyedSkip !== undefined && !unkeyedSkip.reason.includes('drives a constraint') ? [`the empty-population skip does not say what is absent: ${unkeyedSkip.reason}`] : []),
  ];
  const orderHeld = orderProbes.length === 0;
  say(
    'PS156_A_DIAL_THAT_DRIVES_A_SLIDER_THE_ARRAY_HAS_ALREADY_RUN_IS_REFUSED_BY_NAME_AND_THE_SAME_PAIR_REORDERED_IS_NOT',
    orderHeld,
    probeDetail(
      orderHeld,
      orderProbes,
      `the two dials of PS139, in both array orders and with nothing else changed: declared, A42 MEASURES the pair and ` +
        `passes, and the driven dial moves the shared bone by up to ${Math.max(...declaredTravel).toFixed(6)}° across the ` +
        `${declaredTravel.length} readings of the driver; swapped, A42 refuses by name and that same travel is ` +
        `${Math.max(...swappedTravel).toExponential(3)} against a float64 floor of ${authorityFloor.toExponential(3)} — dead at ` +
        `every one of the ${authorityRows.length} cells. The \`time\` pair of PS140 answers the same way round: refused with the ` +
        `carried slider first, accepted with it last, and in the refused order its pose still holds up to ` +
        `${timeStored.toFixed(6)} of driven time that nothing reads. A pair whose animations key no slider at all is a SKIP ` +
        `naming the absence, never a pass: "${unkeyedSkip?.reason ?? 'no skip'}"`,
      (count) => `${count} clause(s) of the update-order rule did not hold:`,
    ),
    'issue #658. The refusal had to be keyed on the two constraint INDICES and on nothing else, which is why both halves ' +
      'are the same rig: the fixture the rule refuses and the fixture it accepts differ only in the order of two array ' +
      'entries, so a rule reading the flags, the mapping, the animation names or the arithmetic would be green on both or ' +
      'red on both. The travel clause is two-sided for the reason the doctrine gives: "the axis is dead" is only a ' +
      'measurement if the same grid shows it alive in the other order, and the stored-time clause is what separates a ' +
      'value written and never read from one that was never written — the pose holds the number either way, and only the ' +
      'bone says which',
  );

  // =========================================================================
  // 7. the same rule with the two indices equal — a slider driving itself
  // =========================================================================
  //
  // 🚨 `Slider.update` reads `appliedPose.mix` as the alpha it hands
  // `animation.apply`, and `appliedPose.time` as the time it applies at, BEFORE
  // that animation runs. So a slider keying its own `mix` or `time` is the
  // upward case with the indices equal, and the mix shape is the one `A37`
  // cannot see: it asks whether ANY animation keys the slider's `mix` above 0
  // (`sliderSwitchedOn`, which replaced `keyedBy` in #752 and kept this blind
  // spot), and the slider's own animation is one of them — so a slider muted at setup
  // that keys its own `mix` up reports green and never runs at all.
  //
  // ⚠️ What A37 says about the self-keying rig is PRINTED and not asserted. A
  // repaired A37 that saw through that reading would refuse it too, and a clause
  // requiring today's silence would go red on that improvement. What IS
  // asserted is A37's own case — the same rig with no such key anywhere — which
  // this change does not touch.
  const selfRun = (
    order: ComposedDial[],
    motion: Record<string, unknown>,
    patch: Record<string, unknown>,
    patched: ComposedDial,
  ): { data: SkeletonData; report: ReturnType<typeof validate> } => {
    const dirs = writeProbeRig({
      bones: RESIDUAL_BONES,
      constraints: order.map((dial) => dialConstraint(dial, dial === patched ? patch : {})),
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    return {
      data: posableFromText(built.skeletonText, built.atlasText, dirs.outDir).data,
      report: validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: dirs.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      }),
    };
  };
  /** The same pair, with the `mix` key moved onto the muted slider's OWN animation. */
  const selfKeyMotion = (extra: Array<Record<string, unknown>>): Record<string, unknown> => ({
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {
      [`${AUTHORITY_DRIVER.name}-pose`]: rampCarrying(AUTHORITY_DRIVER.rotate, AUTHORITY_DRIVER.x, []),
      [`${AUTHORITY_DRIVEN.name}-pose`]: rampCarrying(AUTHORITY_DRIVEN.rotate, AUTHORITY_DRIVEN.x, extra),
    },
  });
  const selfKeyed = selfRun(
    AUTHORITY_DIALS,
    selfKeyMotion([{ slider: AUTHORITY_DRIVEN.name, property: 'mix', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [AUTHORITY_TOP] }] }]),
    { mix: 0 },
    AUTHORITY_DRIVEN,
  );
  // A37's own case: the same rig with that key nowhere at all.
  const noKeyAtAll = selfRun(AUTHORITY_DIALS, selfKeyMotion([]), { mix: 0 }, AUTHORITY_DRIVEN);
  const selfTravel = drivenTravel(authorityCells(selfKeyed.data, () => 0));
  const selfMix = Math.max(...authorityCells(selfKeyed.data, () => 0).map((cell) => cell.mix));
  const a37On = (report: ReturnType<typeof validate>): string | null =>
    report.failures.find((one) => one.assertion === 'A37_SLIDER_CONSTRAINT_EFFECTIVE')?.detail ?? null;
  // The bone-less half: a carried slider whose own animation keys its own `time`.
  const selfTime = (() => {
    const dirs = writeProbeRig({ bones: RESIDUAL_BONES, constraints: [carriedSlider] });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          archetype: 'static_probe',
          cut: 'static_probe',
          easings: {},
          animations: {
            'carried-pose': {
              duration: GRID_DURATION,
              loop: false,
              tracks: [
                { bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [TIME_DRIVEN_ROTATE] }] },
                { slider: 'carried', property: 'time', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [TIME_DRIVEN_TO[0]] }] },
              ],
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    return validate({
      skeletonText: built.skeletonText,
      atlasText: built.atlasText,
      atlasDir: dirs.outDir,
      declaredDurations: built.declaredDurations,
      modelText: threadedModel(built, built.atlasText),
      rig: built.rig,
      profile: 'spine',
    });
  })();
  const selfProbes: string[] = [
    ...(drivenRefusal(selfKeyed.report) === null
      ? [`a slider keying its OWN \`mix\` was not refused by name — A42 reported ${selfKeyed.report.passed.includes(DRIVEN_RULE) ? 'PASS' : 'nothing'}`]
      : []),
    ...['its own', AUTHORITY_DRIVEN.name, '`mix`'].flatMap((term) =>
      (drivenRefusal(selfKeyed.report) ?? '').includes(term) ? [] : [`the self-drive refusal does not name ${term}`],
    ),
    ...(Math.max(...selfTravel) > authorityFloor
      ? [`the self-keyed slider still moves the bone by ${Math.max(...selfTravel).toExponential(3)}, so the rig it refuses is not dead`]
      : []),
    ...(selfMix > authorityFloor
      ? [`the self-keyed slider's own \`mix\` reaches ${selfMix.toExponential(3)}, so the key it writes is being read after all`]
      : []),
    ...(a37On(noKeyAtAll.report) === null
      ? ['A37 no longer refuses a slider muted at setup with nothing keying its mix — its own case has moved, and this change did not touch it']
      : []),
    ...(drivenRefusal(noKeyAtAll.report) === null ? [] : ['A42 fires on a rig where no slider keys a slider at all, so it is not reading the key it says it is']),
    ...(drivenRefusal(selfTime) === null ? ['a bone-less slider keying its OWN `time` was not refused by name'] : []),
    ...(declared.report.passed.includes(DRIVEN_RULE) && declared.report.failures.length === 0
      ? []
      : ['the repair the message names — key it from a slider earlier in the array — is not green on the same two dials, so the refusal names an advice this file cannot show works']),
    ...(Math.max(...declaredTravel) > authorityFloor
      ? []
      : ['and the repaired rig poses no travel either, so nothing here distinguishes the repair from the defect']),
  ];
  const selfHeld = selfProbes.length === 0;
  say(
    'PS157_A_SLIDER_THAT_KEYS_ITS_OWN_MIX_OR_TIME_IS_THE_SAME_REFUSAL_WITH_THE_TWO_INDICES_EQUAL',
    selfHeld,
    probeDetail(
      selfHeld,
      selfProbes,
      `a slider muted at setup whose OWN animation keys its \`mix\` from 0 to ${AUTHORITY_TOP}: A42 refuses it by name, and ` +
        `the rig it refuses poses ${Math.max(...selfTravel).toExponential(3)} of travel on that axis over ` +
        `${authorityRows.length} cells while the slider's own \`mix\` never leaves ${selfMix.toExponential(3)} — \`update\` ` +
        `returns on mix 0 before the animation that would raise it is applied. The bone-less \`time\` spelling is refused the ` +
        `same way. ⚠️ A37 says ${a37On(selfKeyed.report) === null ? 'NOTHING about that rig' : `"${a37On(selfKeyed.report)}"`} — ` +
        `reported and not gated, because it asks whether any animation keys the mix above 0 and the slider's own is one ` +
        `of them; its own case is unmoved, and the same rig with no such key anywhere is still refused: "` +
        `${a37On(noKeyAtAll.report)}". The repair the message names is the pair of PS139 in declared order, which passes here ` +
        `with up to ${Math.max(...declaredTravel).toFixed(6)}° of travel on the axis the refused rig leaves dead`,
      (count) => `${count} clause(s) of the self-drive rule did not hold:`,
    ),
    'issue #658 asks what A37 says about a slider keying its own `mix`, and the answer is the reason this shape is A42\'s ' +
      'and not A37\'s: A37 would have to ask WHICH animation carries the key, and the clause it has asks only whether one ' +
      'exists — so the rig reports green and the slider never runs. Putting it here keeps one rule for one mechanism (a ' +
      'write the update order puts after its only read) rather than splitting it across two assertions by whether the two ' +
      'indices happen to be equal, and it leaves A37 exactly as it was, which the unkeyed half asserts. The travel and the ' +
      "slider's own `mix` are both required, because a dead axis with a live `mix` would mean the key IS read and this " +
      'refusal is wrong',
  );

  // =========================================================================
  // 8. every OTHER constraint a dial can key, in both array orders (#665)
  // =========================================================================
  //
  // 🚨 #658 named the slider→slider shape and its own landing measured that the
  // same dead write reaches ANY earlier constraint. The `constraints` array is
  // the update order for every kind — `Skeleton.updateCache` walks it and each
  // constraint's `sort` pushes itself as it is reached, while `sortBone` pushes
  // bones and never a constraint — and every kind opens its `update` by reading
  // its own applied pose. So a dial keying an ik mix, a path `position`, a
  // physics `wind` or another slider's `mix` is read only when the constraint
  // comes LATER in the array.
  //
  // ⭐ What made that a card rather than a paragraph is that the constraint's
  // own pose holds the composed number EITHER way: the census above sat in the
  // dead order and measured the right arithmetic over a value nothing read.
  // Both halves are required below — the pose identical in both orders, and
  // what the constraint drives dead in one of them.
  //
  // 🔒 The plant is the data, as `PS156`'s is: the refused rig and the accepted
  // one are the same constraint, the same dial, the same animation and the same
  // keys, in the other array order. A rule reading the kind, the flags, the
  // animation names or the arithmetic would be green on both or red on both.
  const DRIVEN_TOP = 1;
  const DRIVEN_WIND = 400;
  const DRIVEN_PATH_TO = 0.9;
  const DRIVEN_DIAL: ComposedDial = { name: 'dial', bone: 'yaw-dial', property: 'rotate', dial: GRID_YAW, rotate: 0, x: 0, steps: 5 };
  const drivenReadings = dialSamples(DRIVEN_DIAL.dial, DRIVEN_DIAL.steps);
  /** One constraint a dial's animation can key, and the two readings that tell the orders apart. */
  interface DrivenKind {
    /** The word `A42`'s message uses for the kind, and the runtime class it names. */
    word: string;
    runtime: string;
    /** The property as the motion spec spells it — which the message has to carry. */
    property: string;
    constraint: Record<string, unknown>;
    /** Rig blocks this constraint needs beside the bones. */
    rig?: Record<string, unknown>;
    /** The animation the dial applies. */
    animation: Record<string, unknown>;
    /** The constraint's own pose value: written in BOTH orders, which is the clause that separates a dead write from an absent one. */
    pose: (skeleton: Skeleton) => number;
    /** What the constraint drives — the only reading the array order changes. */
    drives: (skeleton: Skeleton) => number;
    /** Frames of simulation before a reading. Physics is the one kind with state of its own, and 30 frames is what lets it show. */
    frames: number;
  }
  const worldAngleOf = (skeleton: Skeleton, bone: string): number => {
    const pose = skeleton.bones.find((one) => one.data.name === bone)!.appliedPose;
    return (Math.atan2(pose.c, pose.a) * 180) / Math.PI;
  };
  const worldXOf = (skeleton: Skeleton, bone: string): number => skeleton.bones.find((one) => one.data.name === bone)!.appliedPose.worldX;
  const DRIVEN_KINDS: DrivenKind[] = [
    {
      word: 'ik',
      runtime: 'IkConstraint',
      property: 'ik',
      constraint: { name: 'leg-ik', type: 'ik', bones: ['thigh', 'shin'], target: 'foot-target', mix: 0 },
      animation: {
        duration: GRID_DURATION,
        loop: false,
        tracks: [],
        ik: [{ constraint: 'leg-ik', keys: [{ t: 0, mix: 0 }, { t: GRID_DURATION, mix: DRIVEN_TOP }] }],
      },
      pose: (skeleton) => skeleton.findConstraint('leg-ik', IkConstraint)!.appliedPose.mix,
      drives: (skeleton) => skeleton.bones.find((one) => one.data.name === 'shin')!.appliedPose.worldY,
      frames: 1,
    },
    {
      word: 'transform',
      runtime: 'TransformConstraint',
      property: 'transform',
      constraint: { name: 'aim-shin', type: 'transform', bones: ['shin'], source: 'aim', properties: { rotate: { to: { rotate: {} } } }, mixRotate: 0 },
      animation: {
        duration: GRID_DURATION,
        loop: false,
        tracks: [],
        transform: [{ constraint: 'aim-shin', keys: [{ t: 0, mixRotate: 0 }, { t: GRID_DURATION, mixRotate: DRIVEN_TOP }] }],
      },
      pose: (skeleton) => skeleton.findConstraint('aim-shin', TransformConstraint)!.appliedPose.mixRotate,
      drives: (skeleton) => worldAngleOf(skeleton, 'shin'),
      frames: 1,
    },
    {
      word: 'path',
      runtime: 'PathConstraint',
      property: 'position',
      constraint: RIDE,
      rig: {
        slots: [
          { name: 'block', bone: 'block', attachment: 'block' },
          { name: 'marker', bone: 'block', attachment: 'marker' },
          { name: 'track', bone: 'root', attachment: 'track' },
        ],
        skins: { default: { ...PROBE_DEFAULT_SKIN, track: { track: PATH_SPINE } } },
      },
      animation: {
        duration: GRID_DURATION,
        loop: false,
        tracks: [
          { path: 'ride', property: 'position', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [DRIVEN_PATH_TO] }] },
          { path: 'ride', property: 'mix', keys: [{ t: 0, v: [0, 0, 0] }, { t: GRID_DURATION, v: [DRIVEN_TOP, DRIVEN_TOP, DRIVEN_TOP] }] },
        ],
      },
      pose: (skeleton) => skeleton.findConstraint('ride', PathConstraint)!.appliedPose.position,
      drives: (skeleton) => worldXOf(skeleton, 'rider'),
      frames: 1,
    },
    {
      word: 'physics',
      runtime: 'PhysicsConstraint',
      property: 'wind',
      constraint: JIGGLE,
      animation: {
        duration: GRID_DURATION,
        loop: false,
        tracks: [{ physics: 'jiggle', property: 'wind', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [DRIVEN_WIND] }] }],
      },
      pose: (skeleton) => skeleton.findConstraint('jiggle', PhysicsConstraint)!.appliedPose.wind,
      drives: (skeleton) => worldXOf(skeleton, 'tip'),
      frames: 30,
    },
  ];
  /** The two array orders, by the only thing that differs between them. */
  const drivenRun = (
    kind: DrivenKind,
    constraintFirst: boolean,
    constraintPatch: Record<string, unknown> = {},
  ): { data: SkeletonData; report: ReturnType<typeof validate> } => {
    const constraint = { ...kind.constraint, ...constraintPatch };
    const dirs = writeProbeRig({
      bones: RESIDUAL_BONES,
      ...(kind.rig ?? {}),
      constraints: constraintFirst ? [constraint, dialConstraint(DRIVEN_DIAL)] : [dialConstraint(DRIVEN_DIAL), constraint],
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        { spec: 'rigc-motion/1', archetype: 'static_probe', cut: 'static_probe', easings: {}, animations: { [`${DRIVEN_DIAL.name}-pose`]: kind.animation } },
        null,
        2,
      )}\n`,
    );
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    return {
      data: posableFromText(built.skeletonText, built.atlasText, dirs.outDir).data,
      report: validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: dirs.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      }),
    };
  };
  const drivenSweep = (kind: DrivenKind, data: SkeletonData): Array<{ at: number; pose: number; drives: number }> =>
    drivenReadings.map((at) => {
      const skeleton = new Skeleton(data);
      skeleton.setupPose();
      poseDialProperty(skeleton, DRIVEN_DIAL.bone, DRIVEN_DIAL.property, at);
      for (let frame = 0; frame < kind.frames; frame++) {
        skeleton.update(1 / 60);
        skeleton.updateWorldTransform(Physics.update);
      }
      return { at, pose: kind.pose(skeleton), drives: kind.drives(skeleton) };
    });
  const drivenSpan = (values: number[]): number => Math.max(...values) - Math.min(...values);
  /** `kindFloatFloor`'s own derivation, taken off the readings a sweep produced rather than off a dial's amplitudes. */
  const drivenFloorOf = (values: number[]): number => Math.max(1, ...values.map((one) => Math.abs(one))) * Number.EPSILON * GRID_FLOAT_OPS;
  const drivenRows: string[] = [];
  const drivenSays: string[] = [];
  for (const kind of DRIVEN_KINDS) {
    const name = String(kind.constraint.name);
    const dead = drivenRun(kind, true);
    const live = drivenRun(kind, false);
    const deadCells = drivenSweep(kind, dead.data);
    const liveCells = drivenSweep(kind, live.data);
    const deadDrives = deadCells.map((cell) => cell.drives);
    const liveDrives = liveCells.map((cell) => cell.drives);
    const floor = drivenFloorOf([...deadDrives, ...liveDrives]);
    const poseFloor = drivenFloorOf(deadCells.map((cell) => cell.pose));
    const refusal = drivenRefusal(dead.report);
    const poseApart = Math.max(...deadCells.map((cell, i) => Math.abs(cell.pose - liveCells[i].pose)));
    drivenRows.push(
      ...(refusal === null
        ? [`${kind.word} constraint "${name}" declared BEFORE the dial is not refused by A42 — the gate said: ${dead.report.failures.map((one) => one.assertion).join(', ') || 'nothing at all'}`]
        : [`constraints[0]`, `constraints[1]`, name, DRIVEN_DIAL.name, `\`${kind.property}\``, `${kind.word} constraint`, `\`${kind.runtime}.update\``].flatMap((term) =>
            refusal.includes(term) ? [] : [`the ${kind.word} refusal does not name ${term}`],
          )),
      ...(live.report.failures.length === 0 ? [] : [`${kind.word} constraint "${name}" declared AFTER the dial does not gate green: ${live.report.failures.map((one) => `${one.assertion}: ${one.detail}`).join('; ')}`]),
      ...(live.report.passed.includes(DRIVEN_RULE) ? [] : [`A42 did not MEASURE the ${kind.word} pair in the order that works — a rule that only ever refuses or skips has no positive control on this kind`]),
      ...(drivenSpan(deadDrives) > floor
        ? [`with the ${kind.word} constraint first the dial still moves what it drives by ${drivenSpan(deadDrives).toExponential(3)}, so "dead" is not what this fixture poses`]
        : []),
      ...(drivenSpan(liveDrives) > floor
        ? []
        : [`with the ${kind.word} constraint last the dial moves what it drives by nothing either, so the comparison cannot see which order the refusal is about`]),
      ...(poseApart > poseFloor
        ? [`the ${kind.word} constraint's own pose is not the same in both orders (${poseApart.toExponential(3)} apart), so the refused rig fails to write rather than failing to be read`]
        : []),
      ...(drivenSpan(deadCells.map((cell) => cell.pose)) > poseFloor
        ? []
        : [`the ${kind.word} constraint's own pose never moves in the refused order, so this fixture cannot tell a value written and unread from one never written`]),
    );
    drivenSays.push(
      `${kind.word} "${name}" — \`${kind.property}\` posed ${deadCells[0].pose.toFixed(6)}..${deadCells[deadCells.length - 1].pose.toFixed(6)} in BOTH orders ` +
        `(${poseApart.toExponential(3)} apart), what it drives ${drivenSpan(deadDrives).toExponential(3)} with the constraint first against ` +
        `${drivenSpan(liveDrives).toExponential(3)} with it last`,
    );
  }
  const drivenHeld = drivenRows.length === 0;
  say(
    'PS158_A_DIAL_THAT_DRIVES_AN_IK_TRANSFORM_PATH_OR_PHYSICS_CONSTRAINT_THE_ARRAY_HAS_ALREADY_RUN_IS_REFUSED_TOO',
    drivenHeld,
    probeDetail(
      drivenHeld,
      drivenRows,
      `${DRIVEN_KINDS.length} kinds of constraint a dial's animation can key, each compiled twice — once declared before the ` +
        `dial and once after it, with nothing else changed — and read at ${drivenReadings.length} positions of the dial: ` +
        `${drivenSays.join('; ')}. ⇒ the constraint's own pose holds the same ramp whichever way round the array is written, ` +
        `and what the constraint DRIVES is dead in one of them: A42 refuses every upward pair by name, naming both array ` +
        `indices, the property, the kind and the runtime class whose \`update\` does the reading, and MEASURES every ` +
        `downward one, which gates green. The float64 floor is derived per kind from the readings themselves`,
      (count) => `${count} clause(s) of the update-order rule did not hold on a constraint that is not a slider:`,
    ),
    'issue #665: #658 stated the rule for a slider driving a slider and its own landing measured that the hole is the ' +
      'whole `constraints` array — an ik mix, a path `position`, a physics `wind` keyed from a dial that updates after ' +
      'them is a write nothing reads, and the tree\'s own census fixtures sat in exactly that order. The two-sided pose ' +
      'is what makes the refusal a measurement rather than a reading of the runtime\'s source: the same rig, the same ' +
      'keys, the two array orders, and one of them poses a dead axis. The pose clause is the other half — the value IS ' +
      'written in both orders, so a rule that fired on "the key did nothing" would be describing a different defect',
  );

  // =========================================================================
  // 9. the one spelling the card asked for that a reorder does not repair
  // =========================================================================
  //
  // 🚨 `physics` `reset` is in the card's population and is refuted here.
  // `PhysicsConstraintResetTimeline` writes no pose at all — `constraint.reset()`
  // sets fields on the constraint object, which `resetConstrained` never touches
  // — and it fires only when a frame time is CROSSED. A slider applies its
  // animation with its own `p.time` as both `lastTime` and `time`, so nothing is
  // ever crossed and the key does nothing in EITHER array order. Refusing it
  // with A42's sentence would name a reorder that repairs nothing, so the rule
  // leaves it out and the SKIP says what it found instead.
  //
  // 🔒 The measurement is the pose and not a counter: the fixture lags a physics
  // constraint behind a bone the same animation turns, which is exactly what a
  // reset destroys — and posing the same skeleton under `Physics.reset` shows
  // that reading go to zero, so a reset that HAD fired would be visible here.
  // ⚠️ What A42 says about the rig is printed rather than gated, because a later
  // rule that refuses this spelling for what it really is would be an
  // improvement and a clause requiring today's silence would go red on it.
  const RESET_FRAMES = 3;
  const RESET_TURN = 60;
  const resetAnimation = (keyed: boolean): Record<string, unknown> => ({
    duration: GRID_DURATION,
    loop: false,
    tracks: [
      { bone: 'block', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [RESET_TURN] }] },
      ...(keyed ? [{ physics: 'jiggle', property: 'reset', keys: [{ t: 0, v: null }, { t: GRID_DURATION, v: null }] }] : []),
    ],
  });
  const resetRun = (keyed: boolean, constraintFirst: boolean): { data: SkeletonData; report: ReturnType<typeof validate> } => {
    const dirs = writeProbeRig({
      bones: RESIDUAL_BONES,
      constraints: constraintFirst ? [JIGGLE, dialConstraint(DRIVEN_DIAL)] : [dialConstraint(DRIVEN_DIAL), JIGGLE],
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        { spec: 'rigc-motion/1', archetype: 'static_probe', cut: 'static_probe', easings: {}, animations: { [`${DRIVEN_DIAL.name}-pose`]: resetAnimation(keyed) } },
        null,
        2,
      )}\n`,
    );
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    return {
      data: posableFromText(built.skeletonText, built.atlasText, dirs.outDir).data,
      report: validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: dirs.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      }),
    };
  };
  /**
   * How far the physics constraint has pulled the bone away from where the same
   * frames put it with no physics at all.
   *
   * 🔒 The dial is TURNED across the frames rather than held at a reading:
   * physics reacts to movement, so a held pose settles and lags by nothing —
   * and a fixture that lags by nothing is one a reset could not be seen in.
   */
  const resetLag = (data: SkeletonData, at: number, physics: Physics): number => {
    const tipAt = (mode: Physics): { x: number; y: number } => {
      const skeleton = new Skeleton(data);
      skeleton.setupPose();
      for (let frame = 0; frame < RESET_FRAMES; frame++) {
        poseDialProperty(skeleton, DRIVEN_DIAL.bone, DRIVEN_DIAL.property, (at * (frame + 1)) / RESET_FRAMES);
        skeleton.update(1 / 60);
        skeleton.updateWorldTransform(mode);
      }
      const tip = skeleton.bones.find((one) => one.data.name === 'tip')!.appliedPose;
      return { x: tip.worldX, y: tip.worldY };
    };
    const held = tipAt(physics);
    const free = tipAt(Physics.none);
    return Math.hypot(held.x - free.x, held.y - free.y);
  };
  const resetKeyedFirst = resetRun(true, true);
  const resetKeyedLast = resetRun(true, false);
  const resetPlainFirst = resetRun(false, true);
  const resetPlainLast = resetRun(false, false);
  const resetLags = (data: SkeletonData, physics: Physics = Physics.update): number[] => drivenReadings.map((at) => resetLag(data, at, physics));
  const resetPlain = resetLags(resetPlainLast.data);
  const resetFirstLags = resetLags(resetKeyedFirst.data);
  const resetLastLags = resetLags(resetKeyedLast.data);
  const resetPlainFirstLags = resetLags(resetPlainFirst.data);
  const resetForced = resetLags(resetKeyedLast.data, Physics.reset);
  const resetFloor = drivenFloorOf([...resetPlain, ...resetFirstLags, ...resetLastLags]);
  const resetApart = (a: number[], b: number[]): number => Math.max(...a.map((one, i) => Math.abs(one - b[i])));
  const resetSkip = (report: ReturnType<typeof validate>): string | null =>
    report.skipped.find((one) => one.assertion === DRIVEN_RULE)?.reason ?? null;
  const resetProbes: string[] = [
    ...(Math.max(...resetPlain) > resetFloor
      ? []
      : ['the physics constraint lags the bone by nothing at all on this fixture, so a reset would have nothing to destroy and this control measures nothing']),
    ...(resetApart(resetFirstLags, resetPlainFirstLags) > resetFloor
      ? [`with the constraint FIRST the reset key changes the pose by ${resetApart(resetFirstLags, resetPlainFirstLags).toExponential(3)}, so it is not the dead key this rule leaves out`]
      : []),
    ...(resetApart(resetLastLags, resetPlain) > resetFloor
      ? [`with the constraint LAST the reset key changes the pose by ${resetApart(resetLastLags, resetPlain).toExponential(3)}, so the reorder A42 would advise IS the repair after all and the spelling belongs in the rule`]
      : []),
    ...(Math.max(...resetForced) > resetFloor
      ? [`posing the same skeleton under Physics.reset still lags by ${Math.max(...resetForced).toExponential(3)}, so this reading cannot see a reset that did happen`]
      : []),
    ...(resetSkip(resetKeyedFirst.report) !== null && !resetSkip(resetKeyedFirst.report)!.includes('reset')
      ? [`A42 skips the reset rig without naming the key it found: ${resetSkip(resetKeyedFirst.report)}`]
      : []),
    // ⭐ What is gated about the rule's own behaviour is the REPAIR it names,
    // not its silence. A later assertion that refuses this spelling for what it
    // is would be an improvement and must be able to land; one that refuses it
    // with A42's own sentence would be telling an author to reorder an array
    // this control has just measured a reorder to do nothing to.
    ...((drivenRefusal(resetKeyedFirst.report) ?? '').includes('Move ') || (drivenRefusal(resetKeyedLast.report) ?? '').includes('Move ')
      ? [`A42 tells an author to move the array entries for a reset key, and this control has just measured both orders to pose the same thing: ${drivenRefusal(resetKeyedFirst.report) ?? drivenRefusal(resetKeyedLast.report)}`]
      : []),
    ...(resetKeyedFirst.report.failures.length === 0
      ? []
      : [`the reset rig does not gate green: ${resetKeyedFirst.report.failures.map((one) => `${one.assertion}: ${one.detail}`).join('; ')}`]),
  ];
  const resetHeld = resetProbes.length === 0;
  say(
    'PS159_A_PHYSICS_RESET_KEYED_FROM_A_DIAL_FIRES_IN_NEITHER_ARRAY_ORDER_SO_THE_UPDATE_ORDER_RULE_LEAVES_IT_OUT',
    resetHeld,
    probeDetail(
      resetHeld,
      resetProbes,
      `a physics constraint lagging a bone the dial's own animation turns ${RESET_TURN}°, read at ${drivenReadings.length} positions of ` +
        `the dial turned over ${RESET_FRAMES} frames each: with the constraint declared AFTER the dial the lag reaches ` +
        `${Math.max(...resetPlain).toFixed(6)} without a reset key on the animation, and adding one moves it by ` +
        `${resetApart(resetLastLags, resetPlain).toExponential(3)}; with the constraint declared BEFORE the dial the same key moves it by ` +
        `${resetApart(resetFirstLags, resetPlainFirstLags).toExponential(3)} — against a floor of ${resetFloor.toExponential(3)}. ` +
        `⭐ That earlier order lags by ${Math.max(...resetPlainFirstLags).toExponential(3)} to begin with, reset key or not: the ` +
        `constraint runs before the slider poses the bone it watches, so it never sees the bone move at all. ` +
        `Posing the same skeleton under \`Physics.reset\` puts that lag at ${Math.max(...resetForced).toExponential(3)}, which is what a ` +
        `reset that HAD fired would read as. ⇒ the key is dead in BOTH orders, so the reorder A42 advises would repair nothing and ` +
        `the spelling is out of its population. A42 says: ${
          drivenRefusal(resetKeyedFirst.report) === null
            ? `${resetSkip(resetKeyedFirst.report) === null ? 'nothing at all' : `SKIP — "${resetSkip(resetKeyedFirst.report)}"`}`
            : `FAIL — "${drivenRefusal(resetKeyedFirst.report)}"`
        }`,
      (count) => `${count} clause(s) of the reset exclusion did not hold:`,
    ),
    'issue #665 asks for "every constraint a slider\'s animation keys" and this is the one spelling that refutes: ' +
      '`PhysicsConstraintResetTimeline` fires on a CROSSED frame time and a slider applies its animation at one instant ' +
      '(`p.time` as both ends), so the key never fires at all — reordering the array repairs nothing, and a refusal ' +
      'whose remedy is the reorder would be wrong about what to do. The measurement is a pose rather than a call ' +
      'counter, and the `Physics.reset` reading is what makes it two-sided: it shows the same number this control ' +
      'requires to be unmoved going to zero when a reset really does happen. What A42 says is printed, not gated, so a ' +
      'later rule that names this spelling for what it is can land without reddening this control',
  );

  // =========================================================================
  // 10. the physics timeline that names no constraint (#665)
  // =========================================================================
  //
  // ⚠️ `SkeletonJson` reads a physics timeline whose animation names the empty
  // string as `constraintIndex -1`, and `PhysicsConstraintTimeline.apply` writes
  // that value into EVERY active physics constraint whose own data declares the
  // property global. No rig spec reaches it — the compiler refuses a track that
  // names a physics constraint the rig does not declare, the empty name among
  // them — but `rigc validate` gates files rigc did not write, and this is the
  // one shape where the rule has to look past the timeline's own index.
  //
  // 🔒 The negative control is the flag rather than the order: the same forged
  // file with `windGlobal` absent reaches no constraint at all, and A42 has to
  // stay quiet about it. Without that half the rule could be reading the index
  // alone and would refuse a foreign file whose timeline writes nothing.
  const globalForge = (windGlobal: boolean, constraintFirst: boolean): { report: ReturnType<typeof validate>; forged: string } => {
    const jiggle = { ...JIGGLE, ...(windGlobal ? { windGlobal: true } : {}) };
    const dirs = writeProbeRig({
      bones: RESIDUAL_BONES,
      constraints: constraintFirst ? [jiggle, dialConstraint(DRIVEN_DIAL)] : [dialConstraint(DRIVEN_DIAL), jiggle],
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          archetype: 'static_probe',
          cut: 'static_probe',
          easings: {},
          animations: {
            [`${DRIVEN_DIAL.name}-pose`]: {
              duration: GRID_DURATION,
              loop: false,
              tracks: [{ physics: 'jiggle', property: 'wind', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [DRIVEN_WIND] }] }],
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    // The forge, structural: the animation's physics table is re-keyed from the
    // constraint's name to the empty one, which is the spelling the parser reads
    // as -1. Nothing else in the file moves.
    const parsed = JSON.parse(built.skeletonText) as { animations: Record<string, { physics?: Record<string, unknown> }> };
    const table = parsed.animations[`${DRIVEN_DIAL.name}-pose`].physics!;
    table[''] = table[String(JIGGLE.name)];
    delete table[String(JIGGLE.name)];
    const forged = `${JSON.stringify(parsed, null, 2)}\n`;
    return {
      report: validate({
        skeletonText: forged,
        atlasText: built.atlasText,
        atlasDir: dirs.outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile: 'spine',
      },
      // The same re-keying in the document (issue #1025), whose name for the timeline naming no
      // constraint is `*`; declared only beside the breaks that fire, as a twin beside a call
      // that fails nothing is a fault of its own (`VF03`) — the first one A42 refuses, and since
      // cut 4c-5 the unflagged one, which A34 refuses: its timeline reaches no constraint, and a
      // document can state that.
      (windGlobal && constraintFirst) || !windGlobal
        ? {
            forge: (doc) => {
              for (const entry of docAnimationConstraints(doc, `${DRIVEN_DIAL.name}-pose`).physics as Array<{ name: string }>) if (entry.name === String(JIGGLE.name)) entry.name = '*';
            },
          }
        : undefined),
      forged,
    };
  };
  const globalFirst = globalForge(true, true);
  const globalLast = globalForge(true, false);
  const globalUnflagged = globalForge(false, true);
  const globalRefusal = drivenRefusal(globalFirst.report);
  const globalProbes: string[] = [
    ...(globalRefusal === null
      ? [`a global physics timeline keyed from a dial the array has already run is not refused — the gate said: ${globalFirst.report.failures.map((one) => one.assertion).join(', ') || 'nothing at all'}`]
      : [String(JIGGLE.name), 'constraints[0]', 'constraints[1]', '`wind`', 'names no constraint'].flatMap((term) =>
          globalRefusal.includes(term) ? [] : [`the global refusal does not name ${term}`],
        )),
    ...(drivenRefusal(globalLast.report) === null ? [] : ['A42 refuses the global timeline in the order that works, where every physics constraint it reaches updates after the dial']),
    ...(globalLast.report.passed.includes(DRIVEN_RULE) ? [] : ['A42 did not MEASURE the global timeline in the order that works']),
    ...(drivenRefusal(globalUnflagged.report) === null
      ? []
      : [`A42 refuses the same forged file with \`windGlobal\` absent, where the timeline reaches no constraint at all: ${drivenRefusal(globalUnflagged.report)}`]),
  ];
  const globalHeld = globalProbes.length === 0;
  const globalSpelling = (() => {
    try {
      drivenRun(DRIVEN_KINDS[3], true, { name: 'jiggle' });
      const dirs = writeProbeRig({ bones: RESIDUAL_BONES, constraints: [JIGGLE, dialConstraint(DRIVEN_DIAL)] });
      const motionPath = join(dirs.dir, 'probe.motion.json');
      writeFileSync(
        motionPath,
        `${JSON.stringify(
          {
            spec: 'rigc-motion/1',
            archetype: 'static_probe',
            cut: 'static_probe',
            easings: {},
            animations: {
              [`${DRIVEN_DIAL.name}-pose`]: {
                duration: GRID_DURATION,
                loop: false,
                tracks: [{ physics: '', property: 'wind', keys: [{ t: 0, v: [0] }, { t: GRID_DURATION, v: [DRIVEN_WIND] }] }],
              },
            },
          },
          null,
          2,
        )}\n`,
      );
      compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
      return 'compiled, so a rig spec DOES reach the global spelling';
    } catch (error) {
      return `refused at compile: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`;
    }
  })();
  say(
    'PS160_A_PHYSICS_TIMELINE_NAMING_NO_CONSTRAINT_IS_EVERY_GLOBAL_ONE_AND_THE_SAME_RULE_REACHES_THE_ONES_ALREADY_RUN',
    globalHeld,
    probeDetail(
      globalHeld,
      globalProbes,
      `a file rigc did not write: the emitted skeleton's own \`wind\` timeline re-keyed from "${JIGGLE.name}" to the empty name, which ` +
        `\`SkeletonJson\` reads as \`constraintIndex -1\` and \`PhysicsConstraintTimeline.apply\` writes into every active physics ` +
        `constraint declaring that property global. With the constraint declared before the dial A42 refuses it by name and names ` +
        `the constraint the timeline reaches; with it declared after, A42 MEASURES the same forged file and passes; and with ` +
        `\`windGlobal\` absent from the rig spec — so the timeline reaches nothing — A42 is ${
          drivenRefusal(globalUnflagged.report) === null ? 'silent' : 'NOT silent'
        }. ⚠️ No rig spec reaches this spelling: a motion track naming the empty physics constraint is ${globalSpelling}. The forged ` +
        `file is not otherwise green and is not meant to be — the rest of the gate says ${
          globalFirst.report.failures.filter((one) => one.assertion !== DRIVEN_RULE).map((one) => one.assertion).join(', ') || 'nothing'
        } about a constraint timeline naming nothing`,
      (count) => `${count} clause(s) of the global-timeline rule did not hold:`,
    ),
    'issue #665: the rule is keyed on two array indices, and this is the one timeline shape that has no index of its ' +
      'own — the population it drives is a property of the SKELETON rather than of the timeline. Leaving it out would ' +
      'have been a silent hole on exactly the input `rigc validate` exists for, a file somebody else emitted. The ' +
      '`windGlobal` half is the control that keeps the rule honest: it reads the flag the runtime reads, so a foreign ' +
      'file whose global timeline writes into nothing at all is not refused for an order that cannot hurt it',
  );

  // --- PS161–PS164: one bone, two skins (issue #725) ------------------------
  //
  // `PS08` above poses the per-skin switch with the bone in exactly one skin,
  // which is all the rig spec used to allow. These four are the shape a
  // production rig has and the rig spec refused: two mutually exclusive variants
  // of one region, both activating the bone they share. The claims are posed
  // rather than asserted — `bone.active` and the constrained world rotation read
  // off spine-core after `setSkin` + `updateWorldTransform` — because "the file
  // loads" and "the bone is switched on" are different facts and only the second
  // one is what an author was promised.
  {
    /** `pauldron` and its IK under two skins instead of one, plus a skin that lists nothing. */
    const sharedSkins = {
      default: PATH_RIG.skins.default,
      armoured: { bones: ['pauldron'], ik: ['pauldron-ik'] },
      plated: { bones: ['pauldron'], ik: ['pauldron-ik'] },
      bare: {},
    };
    /** The same rig with the second variant listing nothing: the reference the diff below is taken against. */
    const loneSkins = { ...sharedSkins, plated: {} };
    /**
     * One build of `PATH_RIG` under other skins, as both the emitted text and
     * something posable.
     *
     * ⚠️ A refusal comes back as a value rather than out of the suite. Every rig
     * in this block was refused on the branch point, so an exception here would
     * make a red-first window print where the run STOPPED instead of which cases
     * went red — and the cases after it, in this suite and in every suite below,
     * would print nothing at all.
     */
    const skinnedBuild = (
      skins: Record<string, unknown>,
    ): { dirs: ProbeDirs; text: string; data: SkeletonData | null; refusal: string | null } => {
      const at = writeProbeRig({ ...PATH_RIG, skins });
      const motionPath = join(at.dir, 'probe.motion.json');
      writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
      try {
        const built = compile({ rigPath: at.rigPath, motionPath, outDir: at.outDir, imagesDir: at.dir });
        return { dirs: at, text: built.skeletonText, data: posableFromText(built.skeletonText, built.atlasText, at.outDir).data, refusal: null };
      } catch (err) {
        return { dirs: at, text: '{"skins":[]}', data: null, refusal: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}` };
      }
    };
    /** Every refusal among the builds a case needs, as probe rows. */
    const refusedRows = (...builds: Array<{ refusal: string | null }>): string[] =>
      builds.flatMap((b) => (b.refusal === null ? [] : [`a rig this case needs did not compile: ${b.refusal}`]));
    const sharedBuilt = skinnedBuild(sharedSkins);
    const loneBuilt = skinnedBuild(loneSkins);
    const sharedGate = sharedBuilt.refusal === null ? gateProbe(sharedBuilt.dirs, motion) : null;
    /** `skinName -> "bones=[…] ik=[…]"` off an emitted skeleton. */
    const listsOf = (text: string): Record<string, string> => {
      const skeleton = JSON.parse(text) as { skins: Array<{ name: string; bones?: string[]; ik?: string[] }> };
      return Object.fromEntries(
        skeleton.skins.map((s) => [s.name, `bones=[${(s.bones ?? []).join(', ')}] ik=[${(s.ik ?? []).join(', ')}]`]),
      );
    };
    const sharedLists = listsOf(sharedBuilt.text);
    const listProbes = [
      ...refusedRows(sharedBuilt),
      ...(sharedLists.armoured === 'bones=[pauldron] ik=[pauldron-ik]'
        ? []
        : [`skin "armoured" emitted ${sharedLists.armoured ?? '(absent)'}`]),
      ...(sharedLists.plated === 'bones=[pauldron] ik=[pauldron-ik]' ? [] : [`skin "plated" emitted ${sharedLists.plated ?? '(absent)'}`]),
      ...(sharedLists.bare === 'bones=[] ik=[]' ? [] : [`the skin that lists nothing emitted ${sharedLists.bare ?? '(absent)'}`]),
      ...(sharedGate === null || sharedGate.failures.length === 0
        ? []
        : [`the gate failed: ${sharedGate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
      ...(sharedGate !== null && sharedGate.passed.includes('A38_SKIN_MEMBERS_ARE_SKIN_REQUIRED')
        ? []
        : ['A38_SKIN_MEMBERS_ARE_SKIN_REQUIRED did not run on the shared rig, so nothing gated the member lists']),
    ];
    const listHeld = listProbes.length === 0;
    say(
      'PS161_A_BONE_AND_A_CONSTRAINT_TWO_SKINS_SHARE_ARE_EMITTED_IN_BOTH_AND_THE_GATE_IS_GREEN',
      listHeld,
      probeDetail(
        listHeld,
        listProbes,
        `"armoured" ${JSON.stringify(sharedLists.armoured)}, "plated" ${JSON.stringify(sharedLists.plated)}, and the ` +
          `third skin ${JSON.stringify(sharedLists.bare)}; ${sharedGate?.passed.length ?? 0} assertion(s) passed and none failed`,
        (count) => `${count} thing(s) the shared build did not do:`,
      ),
      'the emitted lists rather than the exit code: a compiler that accepted the spec and wrote the bone under the ' +
        'first skin only would leave the second variant with a bone that never switches on, and every assertion ' +
        'here would still be green. A38 is named because it is the one rule that reads these lists',
    );

    /** `bone.active`, its constraint's, and what the bone poses to, under one worn skin. */
    const activationOf = (data: SkeletonData | null, skin: string | null): { active: boolean; ik: boolean; rotation: number } => {
      if (data === null) return { active: false, ik: false, rotation: 0 };
      const skeleton = new Skeleton(data);
      if (skin) skeleton.setSkin(skin);
      skeleton.setupPose();
      skeleton.update(0);
      skeleton.updateWorldTransform(Physics.reset);
      const bone = skeleton.bones.find((b) => b.data.name === 'pauldron')!;
      return {
        active: bone.active,
        ik: skeleton.findConstraint('pauldron-ik', IkConstraint)!.active,
        rotation: bone.appliedPose.getWorldRotationX(),
      };
    };
    const underA = activationOf(sharedBuilt.data, 'armoured');
    const underB = activationOf(sharedBuilt.data, 'plated');
    const underBare = activationOf(sharedBuilt.data, 'bare');
    const underNone = activationOf(sharedBuilt.data, null);
    const poseProbes = [
      ...refusedRows(sharedBuilt),
      ...(underA.active && underA.ik && near(underA.rotation, 90) ? [] : [`under "armoured": ${JSON.stringify(underA)}`]),
      ...(underB.active && underB.ik && near(underB.rotation, 90) ? [] : [`under "plated": ${JSON.stringify(underB)}`]),
      ...(!underBare.active && !underBare.ik && near(underBare.rotation, 0) ? [] : [`under the skin that lists nothing: ${JSON.stringify(underBare)}`]),
      ...(!underNone.active && !underNone.ik && near(underNone.rotation, 0) ? [] : [`with no skin set: ${JSON.stringify(underNone)}`]),
    ];
    const poseHeld = poseProbes.length === 0;
    say(
      'PS162_THE_SHARED_BONE_POSES_UNDER_EITHER_SKIN_AND_UNDER_NEITHER_OF_THE_OTHER_TWO',
      poseHeld,
      probeDetail(
        poseHeld,
        poseProbes,
        `pauldron active under "armoured" ${String(underA.active)} (${underA.rotation.toFixed(2)}°), under "plated" ` +
          `${String(underB.active)} (${underB.rotation.toFixed(2)}°), under the skin that lists nothing ` +
          `${String(underBare.active)} (${underBare.rotation.toFixed(2)}°), with no skin ${String(underNone.active)} ` +
          `(${underNone.rotation.toFixed(2)}°); its IK ${String(underA.ik)}/${String(underB.ik)}/${String(underBare.ik)}/${String(underNone.ik)}`,
        (count) => `${count} skin(s) the shared bone answered wrongly under:`,
      ),
      'the whole reason the rig spec\'s one-skin rule went: `Skeleton.updateCache` walks the WORN skin\'s bones and ' +
        'turns each one on, so a name in two lists is a bone active under either — which is what two mutually ' +
        'exclusive variants of one region mean. The rotation is read beside the flag because an active bone that ' +
        'its constraint no longer reaches would report `active` and pose at 0°',
    );

    const confined = differingJsonPaths(JSON.parse(loneBuilt.text), JSON.parse(sharedBuilt.text));
    const platedAt = (JSON.parse(sharedBuilt.text) as { skins: Array<{ name: string }> }).skins.findIndex(
      (s) => s.name === 'plated',
    );
    const wantedPaths = [`skins[${platedAt}].bones`, `skins[${platedAt}].ik`];
    const confinedProbes = [
      ...refusedRows(sharedBuilt, loneBuilt),
      ...(platedAt < 0 ? ['the emitted file has no skin called "plated", so there is nothing to confine the diff to'] : []),
      ...confined.filter((p) => !wantedPaths.some((w) => p.startsWith(`${w}:`))).map((p) => `a difference outside the shared skin's own lists: ${p}`),
      ...(wantedPaths.every((w) => confined.some((p) => p.startsWith(`${w}:`)))
        ? []
        : [`the two builds do not differ at ${wantedPaths.join(' and ')}, so the plant changed nothing`]),
      ...(loneBuilt.text === sharedBuilt.text ? ['the two builds are byte-identical, so the sharing is not in the file at all'] : []),
    ];
    const confinedHeld = confinedProbes.length === 0;
    say(
      'PS163_SHARING_A_NAME_CHANGES_THE_SECOND_SKINS_TWO_LISTS_AND_NOTHING_ELSE_IN_THE_FILE',
      confinedHeld,
      probeDetail(
        confinedHeld,
        confinedProbes,
        `${confined.length} differing field path(s) between the same rig with and without the second skin naming ` +
          `the bone, and both of them are the second skin's own lists: ${confined.join('; ')}`,
        (count) => `${count} thing(s) wrong with where the change landed:`,
      ),
      'a removal that widened what a member list means could have moved a byte anywhere in the emitted file — the ' +
        'skin order, the bone array, another skin\'s entry — and no case above would notice, because all of them ' +
        'read the shared skin. The reference is a build of the SAME rig in this run rather than a stored file, so ' +
        'it cannot go stale: the only authored difference between the two is the one list',
    );

    // ⚠️ The card asked whether a bone can be "active under both a skin and the
    // default skin". It cannot, and not because rigc forbids it: `updateCache`
    // reads `this.skin` and nothing else, so the default skin's own member lists
    // are consulted only while the default skin is the one being WORN. The
    // attachment fallback through `SkeletonData.defaultSkin` is `getAttachment`'s
    // and covers art alone. Measured here because it is now reachable — the pair
    // below was refused on the branch point — and because "list it in default so
    // it is always on" is the reading the sentence in §3.4.8 has to close.
    const defaultLong = { attachments: PATH_RIG.skins.default.attachments, bones: ['pauldron'], ik: ['pauldron-ik'] };
    const alsoDefault = skinnedBuild({
      default: defaultLong,
      armoured: { bones: ['pauldron'], ik: ['pauldron-ik'] },
      bare: {},
    });
    const onlyDefault = skinnedBuild({ default: defaultLong, armoured: {}, bare: {} });
    const bothDefault = activationOf(alsoDefault.data, 'default');
    const bothArmoured = activationOf(alsoDefault.data, 'armoured');
    const bothBare = activationOf(alsoDefault.data, 'bare');
    const onlyOnDefault = activationOf(onlyDefault.data, 'default');
    const onlyOnArmoured = activationOf(onlyDefault.data, 'armoured');
    const onlyOnNone = activationOf(onlyDefault.data, null);
    const unionProbes = [
      ...refusedRows(alsoDefault, onlyDefault),
      ...(bothDefault.active && bothArmoured.active ? [] : [`listed by both, the bone is ${String(bothDefault.active)}/${String(bothArmoured.active)} under "default"/"armoured"`]),
      ...(bothBare.active ? ['listed by both, the bone is still active under a third skin that lists nothing'] : []),
      ...(onlyOnDefault.active ? [] : ['listed only by "default", the bone is not active under "default" either']),
      ...(onlyOnArmoured.active ? ['listed only by "default", the bone stays active under "armoured" — the default skin IS a union'] : []),
      ...(onlyOnNone.active ? ['listed only by "default", the bone is active with no skin set at all'] : []),
    ];
    const unionHeld = unionProbes.length === 0;
    say(
      'PS164_THE_DEFAULT_SKINS_OWN_MEMBER_LISTS_APPLY_ONLY_WHILE_IT_IS_THE_SKIN_BEING_WORN',
      unionHeld,
      probeDetail(
        unionHeld,
        unionProbes,
        `listed by "default" AND "armoured": active ${String(bothDefault.active)}/${String(bothArmoured.active)}/` +
          `${String(bothBare.active)} under default/armoured/the skin that lists nothing. Listed by "default" alone: ` +
          `active ${String(onlyOnDefault.active)} under "default", ${String(onlyOnArmoured.active)} under "armoured" ` +
          `and ${String(onlyOnNone.active)} with no skin — so wearing another skin switches it OFF`,
        (count) => `${count} clause(s) of the worn-skin rule did not hold:`,
      ),
      'the question the card asked, answered by the runtime instead of by a guess: there is no union, so a bone the ' +
        '`default` skin lists is dead under every other skin, and the pair in one file is the only way to see it — ' +
        'the second half alone reads as an ordinary skin-owned bone. Both halves are needed because a union WOULD ' +
        'reproduce the first half exactly',
    );
  }

  // --- the editor's own name order, off five stored round trips (issue #728) --
  //
  // 🔒 The oracle is `fixtures/editor-order/probe{1..5}.{in,out}.json`: five name
  // lists handed to a licensed 4.3.26 editor as JSON and read back as JSON, each
  // carried as `skins` AND as `animations`. **No order below is typed.** Every
  // expectation is a position in the editor's own output, and a probe whose files
  // cannot be read is a fault rather than a case that quietly measures nothing.
  //
  // ⚠️ `Object.keys` hoists an integer-like key and probe 5 declares one (`1`),
  // so the animation lists are read off the FILE's key order rather than off the
  // parsed object. File order is the whole of what a tie resolves to, so reading
  // it through a JavaScript object would be reading the wrong thing.
  interface ProbeList {
    which: 'skins' | 'animations';
    given: string[];
    editor: string[];
  }
  interface OrderProbe {
    at: string;
    spine: string;
    lists: ProbeList[];
  }
  const fileKeyOrder = (text: string, block: string): string[] => {
    const at = text.indexOf(`"${block}"`);
    if (at < 0) return [];
    const body = text.slice(text.indexOf('{', at) + 1);
    return [...body.matchAll(/"((?:[^"\\]|\\.)*)"\s*:\s*\{\s*\}/g)].map((hit) => JSON.parse(`"${hit[1]}"`) as string);
  };
  const roundTrips: OrderProbe[] = [];
  const probeFileFaults: string[] = [];
  for (const which of [1, 2, 3, 4, 5]) {
    const at = `fixtures/editor-order/probe${which}`;
    try {
      const halves = (['in', 'out'] as const).map((half) => {
        const text = readFileSync(join(ROOT, `${at}.${half}.json`), 'utf8');
        const parsed = JSON.parse(text) as {
          skeleton: { spine: string };
          skins: Array<{ name: string }>;
          animations: Record<string, unknown>;
        };
        const animations = fileKeyOrder(text, 'animations');
        if (animations.length !== Object.keys(parsed.animations).length) {
          probeFileFaults.push(
            `${at}.${half}.json: the file's key order gave ${animations.length} animation name(s) and the parsed ` +
              `object has ${Object.keys(parsed.animations).length} — the reader missed some`,
          );
        }
        return { spine: parsed.skeleton.spine, skins: parsed.skins.map((skin) => skin.name), animations };
      });
      roundTrips.push({
        at,
        spine: halves[1].spine,
        lists: [
          { which: 'skins', given: halves[0].skins, editor: halves[1].skins },
          { which: 'animations', given: halves[0].animations, editor: halves[1].animations },
        ],
      });
    } catch (err) {
      probeFileFaults.push(`${at}: ${(err as Error).message}`);
    }
  }
  /** rigc's own emit for a list of names — `default` pinned the way the emitter pins it. */
  const emittedNameOrder = (names: string[], which: 'skins' | 'animations'): string[] =>
    which === 'skins'
      ? ['default', ...editorNamesInOrder(names.filter((name) => name !== 'default'), which)]
      : editorNamesInOrder(names, which);
  const listsOf = (probe: OrderProbe): ProbeList[] => probe.lists;

  const reproduction = roundTrips.flatMap((probe) =>
    listsOf(probe).map((list) => {
      try {
        const sorted = emittedNameOrder(list.given, list.which);
        const again = emittedNameOrder(list.editor, list.which);
        return {
          at: `${probe.at} ${list.which}`,
          moved: JSON.stringify(list.given) !== JSON.stringify(list.editor),
          faults: [
            JSON.stringify(sorted) === JSON.stringify(list.editor)
              ? null
              : `is emitted [${sorted.join(', ')}] and the editor returned [${list.editor.join(', ')}]`,
            JSON.stringify(again) === JSON.stringify(list.editor)
              ? null
              : `is not a fixed point — re-sorting the editor's own output gives [${again.join(', ')}]`,
          ].filter((one): one is string => one !== null),
        };
      } catch (err) {
        return {
          at: `${probe.at} ${list.which}`,
          moved: false,
          faults: [`was REFUSED: ${err instanceof CompileError ? err.message.slice(0, 200) : String(err)}`],
        };
      }
    }),
  );
  /** The probes that carried ONE name list as both collections — the one-comparator evidence. */
  const bothCollections = roundTrips.filter(
    (probe) =>
      JSON.stringify(listsOf(probe)[0].given.filter((name) => name !== 'default')) ===
      JSON.stringify(listsOf(probe)[1].given),
  );
  const sameBothWays = bothCollections.filter(
    (probe) =>
      JSON.stringify(listsOf(probe)[0].editor.filter((name) => name !== 'default')) ===
      JSON.stringify(listsOf(probe)[1].editor),
  );
  const reproductionProbes = [
    ...probeFileFaults,
    ...reproduction.filter((one) => one.faults.length > 0).map((one) => `${one.at} ${one.faults.join('; ')}`),
    ...(roundTrips.length > 0 ? [] : ['no probe file was read at all, so nothing below measures anything']),
    ...(reproduction.some((one) => one.moved)
      ? []
      : ['every probe was already given in the order the editor returned, so the sort is doing nothing']),
    ...(bothCollections.length === sameBothWays.length && bothCollections.length > 0
      ? []
      : [
          `${bothCollections.length} probe(s) carried one name list as both collections and ${sameBothWays.length} ` +
            'of them came back in one order, so "one comparator" is not what these files say',
        ]),
  ];
  const reproductionHeld = reproductionProbes.length === 0;
  say(
    'PS165_EVERY_STORED_ROUND_TRIP_IS_REPRODUCED_NAME_FOR_NAME_AND_IS_A_FIXED_POINT_OF_THE_EDITORS_SORT',
    reproductionHeld,
    probeDetail(
      reproductionHeld,
      reproductionProbes,
      `${reproduction.length} list(s) over ${roundTrips.length} round trip(s) at data version ` +
        `${[...new Set(roundTrips.map((probe) => probe.spine))].join(', ')}: each is emitted exactly as the ` +
        `editor returned it, each survives a second sort unchanged, ${
          reproduction.filter((one) => one.moved).length
        } of them were given in another order, and ${sameBothWays.length} probe(s) carried one name list as both ` +
        'collections and got one order back',
      (count) => `${count} stored list(s) the emitted order does not reproduce:`,
    ),
    'this is the positive control the other seven clauses are cut out of, and the fixed-point half is why it is ' +
      "stated twice: a slider's animation and a linked mesh's skin are ORDINALS (#535, #541), so what has to hold " +
      'is not that the emit is sorted but that the editor re-sorting it moves nothing. ⚠️ The third probe clause ' +
      'is the anti-vacuity floor — a probe already given in the returned order would pass with the emitter ' +
      'doing nothing at all',
  );

  // 🌱 The plants. Each is the measured rule with ONE clause swapped, and the
  // fault it raises is the EDITOR'S OWN OUTPUT contradicting it — so a clause
  // nothing in the files discriminates cannot be stated here at all. None of
  // these is rigc's comparator and none is ever used as an expectation: the
  // expectation is always a position in a stored `.out.json`.
  const foldedUp = (name: string): string =>
    [...name].map((char) => ([...char.toUpperCase()].length === 1 ? char.toUpperCase() : char)).join('');
  const byCodePoint = (a: string, b: string): number => {
    const x = [...a];
    const y = [...b];
    for (let at = 0; at < Math.min(x.length, y.length); at++) {
      if (x[at] !== y[at]) return (x[at].codePointAt(0) ?? 0) < (y[at].codePointAt(0) ?? 0) ? -1 : 1;
    }
    return x.length === y.length ? 0 : x.length < y.length ? -1 : 1;
  };
  interface RivalClauses {
    numbers: boolean;
    skipSpaces: boolean;
    zerosFirst: boolean;
    /** Settle two runs that are one number at the run, rather than at the end. */
    decideAtRun?: boolean;
  }
  const rivalLeaf =
    (clauses: RivalClauses) =>
    (a: string, b: string): number => {
      const read = (name: string): string[] =>
        [...foldedUp(name)].filter((char) => !(clauses.skipSpaces && char === ' '));
      const x = read(a);
      const y = read(b);
      const deferred: number[] = [];
      let i = 0;
      let j = 0;
      while (i < x.length && j < y.length) {
        if (clauses.numbers && /[0-9]/.test(x[i]) && /[0-9]/.test(y[j])) {
          let ei = i;
          while (ei < x.length && /[0-9]/.test(x[ei])) ei++;
          let ej = j;
          while (ej < y.length && /[0-9]/.test(y[ej])) ej++;
          const rx = x.slice(i, ei).join('');
          const ry = y.slice(j, ej).join('');
          if (BigInt(rx) !== BigInt(ry)) return BigInt(rx) < BigInt(ry) ? -1 : 1;
          if (rx.length !== ry.length) {
            if (clauses.decideAtRun === true) return rx.length < ry.length ? -1 : 1;
            deferred.push(rx.length < ry.length ? -1 : 1);
          }
          i = ei;
          j = ej;
          continue;
        }
        if (x[i] !== y[j]) return (x[i].codePointAt(0) ?? 0) < (y[j].codePointAt(0) ?? 0) ? -1 : 1;
        i++;
        j++;
      }
      if (i < x.length) return 1;
      if (j < y.length) return -1;
      const spaces = [...a].filter((char) => char === ' ').length - [...b].filter((char) => char === ' ').length;
      const zeros = deferred.length > 0 ? deferred[0] : 0;
      const bySpaces = spaces === 0 ? 0 : spaces < 0 ? -1 : 1;
      return clauses.zerosFirst ? zeros || bySpaces : bySpaces || zeros;
    };
  const rivalPath =
    (leavesLeadAtRoot: boolean, foldersLeadInside: boolean) =>
    (a: string, b: string): number => {
      const pa = a.split('/');
      const pb = b.split('/');
      const depth = Math.min(pa.length, pb.length);
      let at = 0;
      while (at < depth && pa[at] === pb[at]) at++;
      const leavesLead = at === 0 ? leavesLeadAtRoot : !foldersLeadInside;
      if (at === depth) {
        if (pa.length === pb.length) return 0;
        return (pa.length < pb.length) === leavesLead ? -1 : 1;
      }
      const aLeaf = at === pa.length - 1;
      const bLeaf = at === pb.length - 1;
      if (aLeaf !== bLeaf) return aLeaf === leavesLead ? -1 : 1;
      return rivalLeaf({ numbers: true, skipSpaces: true, zerosFirst: true })(pa[at], pb[at]);
    };

  /** One pair a clause rests on, and the rule that gets that pair wrong. */
  interface ClausePair {
    probe: number;
    which: 'skins' | 'animations';
    a: string;
    b: string;
    rival: (a: string, b: string) => number;
  }
  const clause = (name: string, pairs: ClausePair[], why: string): void => {
    const probes: string[] = [...probeFileFaults];
    const notes: string[] = [];
    for (const pair of pairs) {
      const probe = roundTrips.find((one) => one.at.endsWith(`probe${pair.probe}`));
      const list = probe === undefined ? undefined : listsOf(probe).find((one) => one.which === pair.which);
      if (list === undefined || !list.editor.includes(pair.a) || !list.editor.includes(pair.b)) {
        probes.push(`probe${pair.probe} ${pair.which} does not carry both "${pair.a}" and "${pair.b}"`);
        continue;
      }
      const editorSays = Math.sign(list.editor.indexOf(pair.a) - list.editor.indexOf(pair.b));
      const emitted = emittedNameOrder(list.given, pair.which);
      const rigcSays = Math.sign(emitted.indexOf(pair.a) - emitted.indexOf(pair.b));
      const rivalSays = Math.sign(pair.rival(pair.a, pair.b));
      const lead = editorSays < 0 ? pair.a : pair.b;
      const after = editorSays < 0 ? pair.b : pair.a;
      if (editorSays === 0) probes.push(`probe${pair.probe} puts "${pair.a}" and "${pair.b}" at one index`);
      else if (rigcSays !== editorSays) {
        probes.push(`the emit puts "${after}" before "${lead}", where probe${pair.probe} returned "${lead}" first`);
      } else if (rivalSays === editorSays) {
        probes.push(`the planted rule orders "${pair.a}" / "${pair.b}" exactly as the editor did, so it plants nothing`);
      } else notes.push(`probe${pair.probe} returned "${lead}" before "${after}" and its plant reverses them`);
    }
    const held = probes.length === 0;
    say(
      name,
      held,
      probeDetail(held, probes, `${pairs.length} pair(s) read off the stored round trips — ${notes.join(' · ')}`),
      why,
    );
  };

  const foldDownward = (a: string, b: string): number => byCodePoint(a.toLowerCase(), b.toLowerCase());
  const wholeStringUpper = (a: string, b: string): number => byCodePoint(a.toUpperCase(), b.toUpperCase());
  clause(
    'PS166_CASE_IS_FOLDED_UPWARD_PER_CHARACTER_AND_ONLY_WHERE_THE_CHARACTER_HAS_A_SINGLE_UPPER_CASE',
    [
      { probe: 5, which: 'animations', a: 'z', b: '_x', rival: foldDownward },
      { probe: 5, which: 'skins', a: 'z', b: '_x', rival: foldDownward },
      { probe: 5, which: 'animations', a: 'z', b: 'ß', rival: wholeStringUpper },
      { probe: 5, which: 'skins', a: 'z', b: 'ß', rival: wholeStringUpper },
    ],
    '`_` is 0x5F — above `Z` and below `a` — so the DIRECTION of the fold is the whole of what orders the first ' +
      "pair, and folding down returns it the other way round. The second pair is the fold's shape: " +
      "`'ß'.toUpperCase()` is `'SS'`, which would sort it among the `S`s and ahead of `z`, and it came back at " +
      '0xDF instead — after `z`, after `é`. So the fold is per character and leaves a character with no ' +
      'single-character upper case where it is, which a whole-string fold would break in silence on any German name',
  );
  clause(
    'PS167_A_RUN_OF_DIGITS_COMPARES_AS_A_NUMBER_AT_ANY_POSITION_AND_AFTER_ANY_SCRIPT',
    (
      [
        { probe: 5, which: 'animations', a: 'x2', b: 'x10' },
        { probe: 5, which: 'animations', a: '中2', b: '中10' },
        { probe: 1, which: 'skins', a: '2', b: '10' },
      ] as Array<Omit<ClausePair, 'rival'>>
    ).map((pair) => ({ ...pair, rival: rivalLeaf({ numbers: false, skipSpaces: true, zerosFirst: true }) })),
    'the third pair is the whole name and the second sits behind a character no ASCII rule reaches, so between ' +
      'them they say the digit rule is neither a suffix rule nor an ASCII one. A comparator reading the runs as ' +
      'text puts `x10` before `x2`, which is the defect #543 was filed about, one collection over',
  );
  clause(
    'PS168_AT_THE_ROOT_A_LEAF_LEADS_A_FOLDER_WHATEVER_THE_TWO_ARE_CALLED',
    (
      [
        { probe: 3, which: 'skins', a: 'h', b: 'f/sub1/deep/q' },
        { probe: 2, which: 'animations', a: 'c', b: 'b/one' },
      ] as Array<Omit<ClausePair, 'rival'>>
    ).map((pair) => ({ ...pair, rival: rivalPath(false, true) })),
    '`h` came back ahead of everything under `f`, and `c` ahead of everything under `b` — in both cases the leaf ' +
      'sorts LATER than the folder by name, so the rule cannot be read off the names. A rule that led with ' +
      'folders at the root reverses both, and so does a rule with no folders in it at all, which is what rigc had',
  );
  clause(
    'PS169_INSIDE_A_FOLDER_THE_SIDE_THAT_LEADS_IS_THE_OTHER_ONE',
    (
      [
        { probe: 3, which: 'skins', a: 'f/sub1/x', b: 'f/leafA' },
        { probe: 2, which: 'skins', a: 'apple/y/B', b: 'apple/a' },
      ] as Array<Omit<ClausePair, 'rival'>>
    ).map((pair) => ({ ...pair, rival: rivalPath(true, false) })),
    'the two folder clauses point OPPOSITE WAYS, which is the whole reason both are stated: one rule for both ' +
      'levels reproduces one of these pairs and reverses the other, whichever way it is written. The plant here ' +
      "is `PS168`'s own rule applied one level down",
  );
  clause(
    'PS170_A_SPACE_IS_SKIPPED_THE_SHORTER_NAME_WINS_THAT_TIE_AND_A_LEADING_ZERO_IS_SETTLED_BEFORE_IT',
    [
      {
        probe: 5,
        which: 'animations',
        a: 'bc',
        b: 'b c',
        rival: rivalLeaf({ numbers: true, skipSpaces: false, zerosFirst: true }),
      },
      {
        probe: 5,
        which: 'animations',
        a: 'b c',
        b: 'b  c',
        rival: rivalLeaf({ numbers: true, skipSpaces: false, zerosFirst: true }),
      },
      {
        probe: 4,
        which: 'animations',
        a: 'a 1',
        b: 'a01',
        rival: rivalLeaf({ numbers: true, skipSpaces: true, zerosFirst: false }),
      },
      {
        probe: 4,
        which: 'animations',
        a: 'a01',
        b: 'a1b',
        rival: rivalLeaf({ numbers: true, skipSpaces: true, zerosFirst: true, decideAtRun: true }),
      },
    ],
    'a space is 0x20, below every letter, so a comparator that COUNTED it would put `b c` ahead of `bc`; the ' +
      'editor put `bc` first and the two-space spelling last. ⭐ The last two pairs carry what nothing else does. ' +
      '`a 1` before `a01` says the leading-zero tie-break runs BEFORE the space one — run the other way round it ' +
      'puts `a01` first. And `a01` before `a1b` says the comparison walked PAST the equal runs rather than ' +
      'deciding there, because deciding at `01` against `1` would have put `a1b` ahead',
  );

  // --- a tie is file order, which makes such a pair KNOWN rather than open ----
  //
  // 🎯 The card this landed from proposed "upper case first" off probes 1 and 2,
  // where `Beta` before `beta` and `Mango` before `mango` are BOTH readings —
  // those names were given in that order too. Probe 4 separates them.
  const tieGroup = ['turn', 'Turn', 'TURN'];
  const tieProbe = roundTrips.find((one) => one.at.endsWith('probe4'));
  const tieList = tieProbe === undefined ? undefined : listsOf(tieProbe).find((one) => one.which === 'animations');
  const positionsIn = (list: string[]): number[] => tieGroup.map((name) => list.indexOf(name));
  const rising = (values: number[]): boolean =>
    values.every((value, at) => value >= 0 && (at === 0 || value > values[at - 1]));
  const upperFirst = [...tieGroup].sort((a, b) => (foldedUp(a) === foldedUp(b) ? byCodePoint(a, b) : 0));
  const reversedBack = tieList === undefined ? [] : editorNamesInOrder([...tieGroup].reverse(), 'animations');
  const skinTieCase = skinEmit({ default: { ...PROBE_BLOCK_ONLY_SKIN }, Zulu: markerSkin(1), mike: markerSkin(2) });
  const skinTieDigits = skinEmit({ default: { ...PROBE_BLOCK_ONLY_SKIN }, mike10: markerSkin(1), mike2: markerSkin(2) });
  const tieProbes = [
    ...probeFileFaults,
    ...(tieList === undefined ? ['probe4 carries no animation list, so nothing below reads an order'] : []),
    ...(tieList !== undefined && rising(positionsIn(tieList.given)) && rising(positionsIn(tieList.editor))
      ? []
      : [`probe4 gave [${tieGroup.join(', ')}] at ${JSON.stringify(tieList === undefined ? [] : positionsIn(tieList.given))} and returned them at ${JSON.stringify(tieList === undefined ? [] : positionsIn(tieList.editor))}, which is not one order kept`]),
    ...(JSON.stringify(upperFirst) === JSON.stringify(tieGroup)
      ? ['"upper case first" reproduces the file order here, so this probe separates nothing']
      : []),
    ...(JSON.stringify(reversedBack) === JSON.stringify([...tieGroup].reverse())
      ? []
      : [`handed the same three names reversed the emit returns [${reversedBack.join(', ')}], so the tie is a preference rather than the order it was given`]),
    ...(typeof skinTieCase === 'string' ? [`"Zulu"/"mike" is still refused as a skin pair: ${skinTieCase.slice(0, 160)}`] : []),
    ...(typeof skinTieDigits === 'string' ? [`"mike10"/"mike2" is still refused as a skin pair: ${skinTieDigits.slice(0, 160)}`] : []),
    ...(typeof skinTieCase === 'string' ||
    JSON.stringify(skinOrderOf(skinTieCase).slice(1)) === JSON.stringify(emittedOrderOf(['Zulu', 'mike']) ?? [])
      ? []
      : ['"Zulu"/"mike" builds as a skin pair and as an animation pair in DIFFERENT orders']),
    ...(typeof skinTieDigits === 'string' ||
    JSON.stringify(skinOrderOf(skinTieDigits).slice(1)) === JSON.stringify(emittedOrderOf(['mike10', 'mike2']) ?? [])
      ? []
      : ['"mike10"/"mike2" builds as a skin pair and as an animation pair in DIFFERENT orders']),
  ];
  const tieHeld = tieProbes.length === 0;
  say(
    'PS171_A_TIE_IS_THE_ORDER_THE_SPEC_DECLARED_SO_A_PAIR_THE_COMPARATOR_CANNOT_SEPARATE_IS_KNOWN',
    tieHeld,
    probeDetail(
      tieHeld,
      tieProbes,
      `probe4 gave [${tieGroup.join(', ')}] and returned them in that order, which "upper case first" would write ` +
        `[${upperFirst.join(', ')}]; handed them reversed the emit returns [${reversedBack.join(', ')}]. The two ` +
        'pairs #541 refused as SKIN names build, in the same order they build as animation names: ' +
        `[${typeof skinTieCase === 'string' ? '(refused)' : skinOrderOf(skinTieCase).slice(1).join(', ')}] and ` +
        `[${typeof skinTieDigits === 'string' ? '(refused)' : skinOrderOf(skinTieDigits).slice(1).join(', ')}]`,
      (count) => `${count} clause(s) of the tie rule did not hold:`,
    ),
    '⭐ this is what retires a refusal rather than narrowing one. A pair the comparator cannot separate used to be ' +
      'ambiguous; a tie kept in file order makes it KNOWN — the emitted order is the order the spec declared and ' +
      'the editor keeps it, so no ordinal moves and there is nothing left to refuse. The reversed half is the ' +
      'clause that says so: a rule with a preference in it would return one order whichever way it was handed them',
  );

  // --- `default` is pinned, on names a comparator would put ahead of it -------
  const pinnedProbes = [
    ...probeFileFaults,
    ...roundTrips.flatMap((probe) => {
      const skins = listsOf(probe).find((one) => one.which === 'skins');
      if (skins === undefined || !skins.editor.includes('default')) return [];
      const sortedWithIt = editorNamesInOrder(skins.given, 'skins');
      const ahead = sortedWithIt.slice(0, sortedWithIt.indexOf('default'));
      if (ahead.length === 0) return [];
      return [
        ...(skins.editor[0] === 'default'
          ? []
          : [`${probe.at} returned "${skins.editor[0]}" at index 0 rather than "default"`]),
        ...(emittedNameOrder(skins.given, 'skins')[0] === 'default'
          ? []
          : [`${probe.at} is emitted with "${emittedNameOrder(skins.given, 'skins')[0]}" at index 0`]),
      ];
    }),
    ...(roundTrips.some((probe) => {
      const skins = listsOf(probe).find((one) => one.which === 'skins');
      if (skins === undefined) return false;
      const sortedWithIt = editorNamesInOrder(skins.given, 'skins');
      return sortedWithIt.indexOf('default') > 0;
    })
      ? []
      : ['no probe declares a skin the comparator puts ahead of "default", so the pinning is unobservable here']),
  ];
  const pinnedHeld = pinnedProbes.length === 0;
  const pinnedWitness = roundTrips
    .map((probe) => {
      const skins = listsOf(probe).find((one) => one.which === 'skins');
      if (skins === undefined) return null;
      const sortedWithIt = editorNamesInOrder(skins.given, 'skins');
      const ahead = sortedWithIt.slice(0, sortedWithIt.indexOf('default'));
      return ahead.length === 0 ? null : `${probe.at}: [${ahead.join(', ')}]`;
    })
    .filter((one): one is string => one !== null);
  say(
    'PS172_DEFAULT_LEADS_THE_SKINS_ARRAY_OVER_NAMES_THE_SAME_COMPARATOR_PUTS_AHEAD_OF_IT',
    pinnedHeld,
    probeDetail(
      pinnedHeld,
      pinnedProbes,
      `sorted WITH "default" in the list these skins come out ahead of it — ${pinnedWitness.join(' · ')} — and ` +
        'every one of those round trips returned "default" at index 0 anyway',
      (count) => `${count} clause(s) of the pinning did not hold:`,
    ),
    '#541 measured this on `alpha`, one letter of one name. The stored probes say it on a digit and on a capital, ' +
      'which is a different part of the comparator reaching the same answer — and the last probe clause is what ' +
      'stops the case being vacuous, because a probe whose skins all sort after "default" would pass it with the ' +
      'pinning deleted',
  );

  // --- PS173–PS178: an attachment's `name` is the spec's, never composed (#796) ---
  //
  // 🚨 **Measured on the branch point, through spine-core 4.3.13.** A rig spec
  // had no field for an attachment's own name, so a transcribed `name` was
  // respelled as `path` and the runtime answered to the placeholder instead; and
  // a placeholder several skins fill was renamed `<skin>/<placeholder>` in every
  // skin, which is a value the file never stated. Both were `slot.attachment.name`
  // moving under a green gate — the pose oracle saw it on two production rigs and
  // nothing in this tree did. The field now exists on every attachment type the
  // parser reads it for, `compile` writes it exactly when it is stated, and the
  // composition is gone.
  //
  // ⚠️ The premise the composition was built on is the third case here, measured
  // rather than argued: a linked mesh resolves its source by skin, slot and KEY
  // (`SkeletonJson.js:433`), so two skins' same-named meshes are never ambiguous
  // to the runtime.
  interface NamedBuild {
    skeletonText: string;
    atlasText: string;
    gate: ReturnType<typeof validate> | null;
    refused: string | null;
  }
  /** Compile a probe and gate it — or the message the compiler refused it with. */
  const namedBuild = (dirs: ProbeDirs, motionPath?: string): NamedBuild => {
    const motion = motionPath ?? join(dirs.dir, 'probe.motion.json');
    if (motionPath === undefined) writeFileSync(motion, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const opts: Options = { rigPath: dirs.rigPath, motionPath: motion, outDir: dirs.outDir, imagesDir: dirs.dir };
    try {
      const built = compile(opts);
      return {
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        gate: validate({
          skeletonText: built.skeletonText,
          atlasText: built.atlasText,
          atlasDir: opts.outDir,
          declaredDurations: built.declaredDurations,
          modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
          rig: built.rig,
          profile: 'spine',
        }),
        refused: null,
      };
    } catch (err) {
      return {
        skeletonText: '',
        atlasText: '',
        gate: null,
        refused: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`,
      };
    }
  };
  /** `skin/slot/placeholder -> the emitted entry`, off the file as written. */
  const emittedEntries = (text: string): Map<string, Record<string, unknown>> => {
    const out = new Map<string, Record<string, unknown>>();
    if (text === '') return out;
    const file = JSON.parse(text) as { skins: Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }> };
    for (const skin of file.skins) {
      for (const [slot, table] of Object.entries(skin.attachments)) {
        for (const [placeholder, att] of Object.entries(table)) out.set(`${skin.name}/${slot}/${placeholder}`, att);
      }
    }
    return out;
  };
  /** A build's own refusal or red gate, as probe rows — every case below starts from a green build. */
  const buildRows = (build: NamedBuild, what: string): string[] => [
    ...(build.refused === null ? [] : [`${what} was refused: ${build.refused}`]),
    ...(build.gate === null ? [] : build.gate.failures.map((f) => `${what}: ${f.assertion}: ${f.detail}`)),
  ];
  const namedQuad = (image: string, x: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    type: 'mesh',
    image,
    uvs: [0, 0, 1, 0, 1, 1, 0, 1],
    triangles: [0, 1, 2, 0, 2, 3],
    vertices: [x, 0, x + 6, 0, x + 6, 6, x, 6],
    hull: 4,
    ...extra,
  });

  // -- PS173: a stated name, on every type that carries one -----------------
  /** What each entry of skin `dress` states as its name — the fixture's own table, read by the case. */
  const STATED_NAMES: Record<string, string> = {
    block: 'block-art',
    marker: 'badge',
    echo: 'echo-link',
    hull: 'hit-box',
    mask: 'window',
    rail: 'track',
  };
  const namedDirs = writeProbeRig({
    slots: Object.keys(STATED_NAMES).map((slot) => ({ name: slot, bone: 'block', attachment: slot })),
    skins: {
      default: {},
      dress: {
        // A region whose image is NOT named after its name: `path` is derived
        // from the image as always, so it is written.
        block: { block: { name: STATED_NAMES.block, image: 'block.png' } },
        // A mesh whose image IS named after its name: `path` defaults to the
        // name, so none is written and the region is still found.
        marker: { marker: namedQuad('badge.png', 0, { name: STATED_NAMES.marker }) },
        echo: { echo: { type: 'linkedmesh', name: STATED_NAMES.echo, image: 'marker.png', source: 'marker', slot: 'marker', skin: 'dress' } },
        hull: { hull: { type: 'boundingbox', name: STATED_NAMES.hull, vertexCount: 3, vertices: [0, 0, 8, 0, 8, 8] } },
        mask: { mask: { type: 'clipping', name: STATED_NAMES.mask, vertexCount: 3, vertices: [0, 0, 20, 0, 0, 20] } },
        rail: { rail: { type: 'path', name: STATED_NAMES.rail, vertexCount: 6, vertices: [0, 0, 4, 0, 8, 0, 12, 4, 16, 4, 20, 4] } },
      },
    },
  });
  writeOverlayProbePng(join(namedDirs.dir, 'badge.png'), 6, 6, [60, 160, 90, 255]);
  const statedRig = namedBuild(namedDirs);
  const namedEntries = emittedEntries(statedRig.skeletonText);
  const namedLoaded = statedRig.refused === null ? loadedAttachments(statedRig.skeletonText, statedRig.atlasText) : 'not built';
  const namedProbes = [
    ...buildRows(statedRig, 'the six-type rig'),
    ...(typeof namedLoaded === 'string' ? [`the runtime did not load it: ${namedLoaded}`] : []),
    ...Object.entries(STATED_NAMES).flatMap(([slot, name]) => {
      const at = `dress/${slot}/${slot}`;
      const entry = namedEntries.get(at);
      const loaded = typeof namedLoaded === 'string' ? undefined : namedLoaded.get(at);
      return [
        ...(entry === undefined ? [`${at} was not emitted`] : []),
        ...(entry !== undefined && entry.name !== name ? [`${at} is emitted with name ${JSON.stringify(entry.name ?? null)}, and the spec states ${JSON.stringify(name)}`] : []),
        ...(entry !== undefined && Object.keys(entry)[0] !== 'name' ? [`${at} writes its keys [${Object.keys(entry).join(', ')}], and \`name\` is the first key the editor writes`] : []),
        ...(loaded !== undefined && loaded.name !== name ? [`${at} loads named ${JSON.stringify(loaded.name)}, and the spec states ${JSON.stringify(name)}`] : []),
      ];
    }),
    ...(namedEntries.get('dress/block/block')?.path === 'block' ? [] : [`the region's image is "block.png" under name "${STATED_NAMES.block}", so its \`path\` is "block" — it was emitted ${JSON.stringify(namedEntries.get('dress/block/block')?.path ?? null)}`]),
    ...(namedEntries.get('dress/marker/marker')?.path === undefined ? [] : [`the mesh's image is named after its name, so no \`path\` is owed — it was emitted ${JSON.stringify(namedEntries.get('dress/marker/marker')?.path)}`]),
    ...(typeof namedLoaded === 'string' || namedLoaded.get('dress/marker/marker')?.region === STATED_NAMES.marker
      ? []
      : [`the mesh resolves region ${JSON.stringify(namedLoaded.get('dress/marker/marker')?.region ?? null)}, and a stated name with no \`path\` resolves the region the name spells`]),
    ...(typeof namedLoaded === 'string' || namedLoaded.get('dress/echo/echo')?.source === 'dress/marker/marker'
      ? []
      : [`the link binds ${JSON.stringify(namedLoaded.get('dress/echo/echo')?.source ?? null)}, and it names skin "dress" slot "marker" key "marker"`]),
  ];
  const namedHeld = namedProbes.length === 0;
  say(
    'PS173_A_STATED_NAME_IS_EMITTED_VERBATIM_FIRST_ON_EVERY_TYPE_AND_IS_THE_NAME_THE_RUNTIME_GIVES',
    namedHeld,
    probeDetail(
      namedHeld,
      namedProbes,
      `${Object.keys(STATED_NAMES).length} attachments — region, mesh, linked mesh, bounding box, clipping, path — ` +
        `each state a name and each loads under it: [${Object.values(STATED_NAMES).join(', ')}]; the region derives ` +
        '`path` "block" from its image, the mesh writes none and resolves region "badge", the link binds its own ' +
        `skin's mesh, and ${statedRig.gate?.passed.length ?? 0} assertion(s) are green`,
      (count) => `${count} thing(s) the stated names did not survive:`,
    ),
    '`name` is the one field of an attachment every branch of `readAttachment` reads, so it is stated on all six ' +
      'types the compiler emits rather than on the two that draw. The region/mesh pair is the half that matters to ' +
      'the art: `path` defaults to the NAME, so an image named after the name owes no `path` and one named ' +
      'otherwise owes one — the same rule `attachmentPath` applied against the placeholder before there was a name',
  );

  // -- PS174: several skins, one placeholder, no name -----------------------
  const fourBuild = namedBuild(writeProbeRig({ skins: FOUR_SKINS }));
  const fourEntries = emittedEntries(fourBuild.skeletonText);
  const fourLoaded = fourBuild.refused === null ? loadedAttachments(fourBuild.skeletonText, fourBuild.atlasText) : 'not built';
  const fourMarkers = [...fourEntries].filter(([at]) => at.endsWith('/marker/marker'));
  const fourXs = typeof fourLoaded === 'string' ? [] : fourMarkers.map(([at]) => fourLoaded.get(at)?.x ?? null);
  const fourProbes = [
    ...buildRows(fourBuild, 'the four-skin rig'),
    ...(typeof fourLoaded === 'string' ? [`the runtime did not load it: ${fourLoaded}`] : []),
    ...(fourMarkers.length === markerFillers ? [] : [`${fourMarkers.length} entr(ies) fill "marker" and the fixture has ${markerFillers} filler(s)`]),
    ...[...fourEntries].filter(([, att]) => 'name' in att).map(([at, att]) => `${at} is emitted with name ${JSON.stringify(att.name)}, which no spec stated`),
    ...(typeof fourLoaded === 'string'
      ? []
      : fourMarkers.filter(([at]) => fourLoaded.get(at)?.name !== 'marker').map(([at]) => `${at} loads named ${JSON.stringify(fourLoaded.get(at)?.name ?? null)}, not by its placeholder`)),
    ...(new Set(fourXs).size === fourMarkers.length ? [] : [`the ${fourMarkers.length} fillers load at x [${fourXs.join(', ')}], so they are not ${fourMarkers.length} attachments`]),
  ];
  const fourHeld = fourProbes.length === 0;
  say(
    'PS174_SEVERAL_SKINS_FILLING_ONE_PLACEHOLDER_WITH_NO_NAME_ARE_EMITTED_WITH_NONE_AND_ALL_ANSWER_TO_IT',
    fourHeld,
    probeDetail(
      fourHeld,
      fourProbes,
      `${fourMarkers.length} skin(s) fill slot "marker" under one placeholder, no entry anywhere carries a \`name\`, ` +
        `each loads named "marker", and they are ${new Set(fourXs).size} distinct attachments (x ${fourXs.join(', ')})`,
      (count) => `${count} thing(s) the emit invented or lost:`,
    ),
    'the #796 reading: an editor export states no `name` on a placeholder two named skins fill, the runtime names ' +
      'every one of them by the placeholder, and the rebuild used to rename them `<skin>/<placeholder>` — a value ' +
      'the file never stated, which `slot.attachment.name` shows a consumer. The last clause is what keeps "no ' +
      'name" from meaning "one attachment": the three still load as three',
  );

  // -- PS175: a linked mesh finds its source by skin, slot and key ----------
  const linkDirs = writeProbeRig({
    slots: [
      { name: 'block', bone: 'block', attachment: 'block' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
      { name: 'echo', bone: 'block', attachment: 'echo' },
    ],
    skins: {
      default: { ...PROBE_BLOCK_ONLY_SKIN },
      base: {
        marker: { marker: namedQuad('marker.png', 0) },
        echo: { echo: { type: 'linkedmesh', image: 'marker.png', source: 'marker', slot: 'marker', skin: 'base' } },
      },
      alt: {
        marker: { marker: namedQuad('marker.png', 20) },
        echo: { echo: { type: 'linkedmesh', image: 'marker.png', source: 'marker', slot: 'marker', skin: 'alt' } },
      },
    },
  });
  const linkBuild = namedBuild(linkDirs);
  const linkLoaded = linkBuild.refused === null ? loadedAttachments(linkBuild.skeletonText, linkBuild.atlasText) : 'not built';
  // The same rig with one source given a NAME of its own and the link pointed at
  // that name: refused by the compiler, because the runtime would not find it.
  const byNameDirs = writeProbeRig({
    slots: [
      { name: 'block', bone: 'block', attachment: 'block' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
      { name: 'echo', bone: 'block', attachment: 'echo' },
    ],
    skins: {
      default: { ...PROBE_BLOCK_ONLY_SKIN },
      alt: {
        marker: { marker: namedQuad('marker.png', 20, { name: 'alt-marker', path: 'marker' }) },
        echo: { echo: { type: 'linkedmesh', image: 'marker.png', source: 'alt-marker', slot: 'marker', skin: 'alt' } },
      },
    },
  });
  const byName = namedBuild(byNameDirs);
  const linkProbes = [
    ...buildRows(linkBuild, 'the two-skin link rig'),
    ...(typeof linkLoaded === 'string' ? [`the runtime did not load it: ${linkLoaded}`] : []),
    ...(typeof linkLoaded === 'string'
      ? []
      : (['base', 'alt'] as const).flatMap((skin) => {
          const link = linkLoaded.get(`${skin}/echo/echo`);
          const own = linkLoaded.get(`${skin}/marker/marker`);
          return [
            ...(link?.source === `${skin}/marker/marker` ? [] : [`skin "${skin}"'s link binds ${JSON.stringify(link?.source ?? null)}, not its own skin's "marker"`]),
            ...(own?.name === 'marker' ? [] : [`skin "${skin}"'s mesh loads named ${JSON.stringify(own?.name ?? null)}`]),
          ];
        })),
    ...(typeof linkLoaded !== 'string' && linkLoaded.get('base/marker/marker')?.vertices === linkLoaded.get('alt/marker/marker')?.vertices
      ? ['the two skins\' meshes load with the same vertices, so this rig cannot tell which one a link bound']
      : []),
    ...(byName.refused !== null && byName.refused.includes('"source" is "alt-marker"') && byName.refused.includes("not by the attachment's `name`")
      ? []
      : [`a link whose \`source\` spells its source's stated name was not refused by name: ${byName.refused ?? 'it compiled'}`]),
  ];
  const linkHeld = linkProbes.length === 0;
  say(
    'PS175_A_LINKED_MESH_BINDS_ITS_OWN_SKINS_SOURCE_BY_KEY_WHEN_TWO_SKINS_SHARE_THE_NAME',
    linkHeld,
    probeDetail(
      linkHeld,
      linkProbes,
      'skins "base" and "alt" each fill "marker" with a mesh of its own and no `name` — both load named "marker" — ' +
        'and each skin\'s link binds its own skin\'s mesh; a link pointed at a source\'s stated name instead of its ' +
        'key is refused with the key rule quoted',
      (count) => `${count} thing(s) the key-resolution reading did not survive:`,
    ),
    '#541 composed `<skin>/<placeholder>` on the reading that "a linked mesh resolves its parent by name", so two ' +
      'same-named meshes would be ambiguous to it. The runtime says otherwise: `skin.getAttachment(slotIndex, ' +
      'source)` (`SkeletonJson.js:433`) looks the source up by skin, slot and KEY, and a name plays no part — which ' +
      'is also why the compiler refuses a `source` that spells one',
  );

  // -- PS176: #567's remedy builds green as stated --------------------------
  const remedy = buildSkinTexts(threeSkinDirs(false));
  const namedDefaultDirs = writeProbeRig({
    skins: {
      default: { ...PROBE_BLOCK_ONLY_SKIN, marker: { marker: { image: 'marker.png', name: 'default-marker', path: 'marker' } } },
      zulu: { marker: { marker: { image: 'marker.png', x: 1 } } },
    },
  });
  const namedDefault = namedBuild(namedDefaultDirs);
  const remedyProbes = [
    ...(remedy.refused === null ? [] : [`the three fillers in named skins were refused: ${remedy.refused}`]),
    ...(remedy.gate === null ? [] : remedy.gate.failures.map((f) => `the remedy: ${f.assertion}: ${f.detail}`)),
    ...([['base', 'art_a'], ['zulu', 'art_b'], ['mike', 'art_c']] as const).flatMap(([skin, path]) => {
      const att = markerOf(remedy, skin);
      return att?.name === undefined && att?.path === path
        ? []
        : [`skin "${skin}" holds name=${JSON.stringify(att?.name ?? null)} path=${JSON.stringify(att?.path ?? null)}, and it has to hold no name over path "${path}"`];
    }),
    ...(markerOf(remedy, 'default') === undefined ? [] : ['the default skin holds an attachment under "marker"']),
    ...(namedDefault.refused !== null && namedDefault.refused.includes('filled by the "default" skin AND by skin "zulu"')
      ? []
      : [`a default-skin entry that STATES a name still shares the placeholder, and it was not refused: ${namedDefault.refused ?? 'it compiled'}`]),
  ];
  const remedyHeld = remedyProbes.length === 0;
  say(
    'PS176_THE_DEFAULT_CONTESTS_REMEDY_BUILDS_GREEN_WITH_NO_NAME_AND_A_STATED_NAME_DOES_NOT_LIFT_THE_REFUSAL',
    remedyHeld,
    probeDetail(
      remedyHeld,
      remedyProbes,
      `three named skins fill "marker" with no \`name\` over paths [${['base', 'zulu', 'mike'].map((skin) => markerOf(remedy, skin)?.path).join(', ')}] ` +
        `and ${remedy.gate?.passed.length ?? 0} assertion(s) are green; the default skin sharing the placeholder is ` +
        'still refused when its entry states a name',
      (count) => `${count} thing(s) the remedy or the refusal did not do:`,
    ),
    'a refusal whose remedy does not build is a dead end, so PS70 and this are one pair — and the second clause is ' +
      'the half #796 had to keep: round trip 7 measured a NAMED default-skin entry re-keyed by the editor, so the ' +
      'field that now lets a spec state a name must not become a way past the one shape the editor cannot hold',
  );

  // -- PS177: a name that is not a string -----------------------------------
  const numericName = skinEmit({ default: { ...PROBE_BLOCK_ONLY_SKIN }, dress: { marker: { marker: { image: 'marker.png', name: 7 } } } });
  const stringName = skinEmit({ default: { ...PROBE_BLOCK_ONLY_SKIN }, dress: { marker: { marker: { image: 'marker.png', name: '7' } } } });
  const stringNamed = typeof stringName === 'string' ? undefined : stringName.find((skin) => skin.name === 'dress')?.attachments.marker?.marker;
  say(
    'PS177_A_NAME_THAT_IS_NOT_A_STRING_IS_REFUSED_BY_THE_FIELD_AND_THE_VALUE',
    typeof numericName === 'string' &&
      // Since issue #890 the type walk names it, before the attachment reader reads it.
      numericName.includes('skin "dress" slot "marker" attachment "marker" name is a number 7; a string is required') &&
      stringNamed?.name === '7' &&
      stringNamed.path === 'marker',
    typeof numericName !== 'string'
      ? 'a numeric `name` compiled'
      : `refused with: ${numericName}; the same entry naming "7" ${stringNamed === undefined ? `was ALSO refused: ${String(stringName)}` : `emits name ${JSON.stringify(stringNamed.name)} path ${JSON.stringify(stringNamed.path ?? null)}`}`,
    'the field is written verbatim, so its type is the one thing the compiler has to hold: the parser would take a ' +
      'number as the name and then as the region `path` defaults to, and the miss would surface as a region nobody ' +
      'spelled. The string twin is the control — the same value quoted builds, and derives `path` from its image',
  );

  // -- PS178: a sequence with no `path` steps its stated name ---------------
  const namedSeries = writeSeriesProbe({ path: undefined, name: 'glint_' });
  const seriesBuild = namedBuild(namedSeries.dirs, namedSeries.motionPath);
  const seriesEntry = emittedEntries(seriesBuild.skeletonText).get('default/glint/glint');
  const seriesLoaded = seriesBuild.refused === null ? loadedAttachments(seriesBuild.skeletonText, seriesBuild.atlasText) : 'not built';
  const bareSeries = writeSeriesProbe({ path: undefined });
  const bareBuild = namedBuild(bareSeries.dirs, bareSeries.motionPath);
  const seriesProbes = [
    ...buildRows(seriesBuild, 'the named series'),
    ...(seriesEntry?.name === 'glint_' && seriesEntry.path === undefined
      ? []
      : [`the series is emitted name=${JSON.stringify(seriesEntry?.name ?? null)} path=${JSON.stringify(seriesEntry?.path ?? null)}`]),
    ...(typeof seriesLoaded !== 'string' && seriesLoaded.get('default/glint/glint')?.region === seriesFrame(0)
      ? []
      : [`frame 0 resolves ${JSON.stringify(typeof seriesLoaded === 'string' ? seriesLoaded : seriesLoaded.get('default/glint/glint')?.region ?? null)}, not "${seriesFrame(0)}"`]),
    ...(bareBuild.refused !== null && bareBuild.refused.includes('"glint0001"')
      ? []
      : [`the same series with neither \`path\` nor \`name\` steps the placeholder and must miss "glint0001": ${bareBuild.refused ?? 'it compiled'}`]),
  ];
  const seriesHeld = seriesProbes.length === 0;
  say(
    'PS178_A_SEQUENCE_WITH_NO_PATH_STEPS_ITS_STATED_NAME_AND_NOT_ITS_PLACEHOLDER',
    seriesHeld,
    probeDetail(
      seriesHeld,
      seriesProbes,
      `a ${SERIES_COUNT}-frame series stating name "glint_" and no \`path\` builds green and loads frame 0 as ` +
        `"${seriesFrame(0)}"; the same series stating neither steps "glint" and is refused naming "glint0001"`,
      (count) => `${count} thing(s) the series stem did not follow:`,
    ),
    'the frames are `path + number`, and `path` defaults to the NAME — so a stated name is the stem wherever no ' +
      '`path` is, and a compiler that still read the placeholder there would go looking for frames the atlas does ' +
      'not have. The bare twin is what shows the stem moved rather than happening to agree',
  );

  // --- PS179–PS184: a `default` skin exactly when the spec has one (issue #801) --
  //
  // 🔬 **Measured on the branch point.** An editor export of a rig whose art is
  // all in named skins declares NO `default` skin — 4.3.26 took `skins: [default,
  // alt, base]` with `default` empty and gave back `[alt, base]` — and `compile`
  // wrote one unconditionally, so `ingest → build` of such an export read
  // `attachments.skins 1/2` against it. spine-core takes both spellings alike:
  // `SkeletonData.defaultSkin` is null or an empty skin, and neither fills a
  // slot. So the rule is the spec's: `default` is emitted when `skins` carries the
  // key or a manifest part files its states under it, and never otherwise.
  /** The emitted `skins` array's names, off the file — `[]` for a refused build. */
  const emittedSkinNames = (build: NamedBuild): string[] =>
    build.skeletonText === '' ? [] : (JSON.parse(build.skeletonText) as { skins: Array<{ name: string }> }).skins.map((s) => s.name);
  /** The attachment each slot shows with no skin set and under `skin`, off the runtime — or why it would not pose. */
  const posedUnder = (build: NamedBuild, skin: string): { defaultSkin: string | null; bare: Record<string, string | null>; worn: Record<string, string | null> } | string => {
    try {
      const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(build.atlasText))).readSkeletonData(JSON.parse(build.skeletonText));
      const read = (worn: string | null): Record<string, string | null> => {
        const skeleton = new Skeleton(data);
        if (worn !== null) skeleton.setSkin(worn);
        skeleton.setupPose();
        skeleton.updateWorldTransform(Physics.update);
        return Object.fromEntries(skeleton.slots.map((slot) => [slot.data.name, slot.pose.attachment?.name ?? null]));
      };
      return { defaultSkin: data.defaultSkin === null ? null : data.defaultSkin.name, bare: read(null), worn: read(skin) };
    } catch (err) {
      return `it did not pose: ${(err as Error).message}`;
    }
  };
  /** The probe's two slots filled by two NAMED skins and nothing else — `extra` merged over the skins. */
  const namedOnlySkins = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    base: { ...PROBE_BLOCK_ONLY_SKIN, marker: { marker: { image: 'marker.png' } } },
    alt: { marker: { marker: { image: 'marker.png', x: 2 } } },
    ...extra,
  });

  // -- PS179: no `default` in the spec, none in the file --------------------
  const noDefault = namedBuild(writeProbeRig({ skins: namedOnlySkins() }));
  const noDefaultPose = noDefault.refused === null ? posedUnder(noDefault, 'base') : 'not built';
  const noDefaultProbes = [
    ...buildRows(noDefault, 'the named-skins-only rig'),
    ...(emittedSkinNames(noDefault).includes('default') ? [`the file declares skins [${emittedSkinNames(noDefault).join(', ')}], and the spec states no "default"`] : []),
    ...(typeof noDefaultPose === 'string'
      ? [noDefaultPose]
      : [
          ...(noDefaultPose.defaultSkin === null ? [] : [`SkeletonData.defaultSkin is "${noDefaultPose.defaultSkin}", not null`]),
          ...(noDefaultPose.bare.block === null ? [] : [`with no skin set slot "block" shows ${JSON.stringify(noDefaultPose.bare.block)}, and no skin a slot can read fills it`]),
          ...(noDefaultPose.worn.block === 'block' ? [] : [`under skin "base" slot "block" shows ${JSON.stringify(noDefaultPose.worn.block)}, not "block"`]),
        ]),
  ];
  const noDefaultHeld = noDefaultProbes.length === 0;
  say(
    'PS179_A_RIG_WITH_NO_DEFAULT_SKIN_BUILDS_GREEN_AND_ITS_FILE_DECLARES_NONE',
    noDefaultHeld,
    probeDetail(
      noDefaultHeld,
      noDefaultProbes,
      `two named skins and no "default": ${noDefault.gate?.passed.length ?? 0} assertion(s) green, the file declares ` +
        `skins [${emittedSkinNames(noDefault).join(', ')}], spine-core loads defaultSkin null, and the setup pose ` +
        `shows nothing with no skin set and "block" under "base"`,
      (count) => `${count} thing(s) the default skin was not absent from:`,
    ),
    'the shape an editor export of a multi-skin character has, and the one a rebuild of it has to reproduce. The ' +
      'branch point wrote an empty `default` into this file on its own — a value no spec stated — so every rebuild ' +
      'of such an export differed from it by one skin',
  );

  // -- PS180: an empty `default` the spec states is emitted, empty ----------
  const emptyDefault = namedBuild(writeProbeRig({ skins: { default: {}, ...namedOnlySkins() } }));
  const emptyEntry =
    emptyDefault.skeletonText === ''
      ? undefined
      : (JSON.parse(emptyDefault.skeletonText) as { skins: Array<{ name: string; attachments: Record<string, unknown> }> }).skins[0];
  const emptyProbes = [
    ...buildRows(emptyDefault, 'the rig stating an empty default'),
    ...(emptyEntry?.name === 'default' && Object.keys(emptyEntry.attachments).length === 0
      ? []
      : [`the file's first skin is ${JSON.stringify(emptyEntry?.name ?? null)} with ${Object.keys(emptyEntry?.attachments ?? {}).length} slot(s), and the spec states an empty "default"`]),
  ];
  const emptyHeld = emptyProbes.length === 0;
  say(
    'PS180_AN_EMPTY_DEFAULT_SKIN_THE_SPEC_STATES_IS_EMITTED_FIRST_AND_EMPTY',
    emptyHeld,
    probeDetail(
      emptyHeld,
      emptyProbes,
      `\`"default": {}\` beside the same two named skins emits skins [${emittedSkinNames(emptyDefault).join(', ')}], the default first and filling no slot`,
      (count) => `${count} thing(s) the stated empty default did not keep:`,
    ),
    'the twin of PS179, and the reason the rule is "when the spec has one" rather than "when it holds art": a file ' +
      'that states an empty default — the JSON can — ingests to a spec that states one, and its rebuild must write it back',
  );

  // -- PS181: attachments filed under `default` emit it — spec or manifest --
  const filledDefault = namedBuild(writeProbeRig());
  const filledEntry =
    filledDefault.skeletonText === ''
      ? undefined
      : (JSON.parse(filledDefault.skeletonText) as { skins: Array<{ name: string; attachments: Record<string, unknown> }> }).skins[0];
  const manifestOnly = JSON.parse(compile(optsForFixture(ARTICULATED)).skeletonText) as { skins: Array<{ name: string; attachments: Record<string, unknown> }> };
  const manifestSpec = JSON.parse(readFileSync(ARTICULATED.rigPath, 'utf8')) as { skins?: unknown };
  const filledProbes = [
    ...buildRows(filledDefault, 'the probe rig'),
    ...(filledEntry?.name === 'default' && Object.keys(filledEntry.attachments).length === 2
      ? []
      : [`the probe's first skin is ${JSON.stringify(filledEntry?.name ?? null)} over ${Object.keys(filledEntry?.attachments ?? {}).length} slot(s), and its spec files both slots under "default"`]),
    ...(manifestSpec.skins === undefined ? [] : [`${ARTICULATED.rig}'s rig spec states \`skins\`, so it no longer measures the manifest-only path`]),
    ...(manifestOnly.skins[0]?.name === 'default' && Object.keys(manifestOnly.skins[0].attachments).length > 0
      ? []
      : [`${ARTICULATED.rig} files its parts under no skin the spec names, and its first skin is ${JSON.stringify(manifestOnly.skins[0]?.name ?? null)}`]),
  ];
  const filledHeld = filledProbes.length === 0;
  say(
    'PS181_ATTACHMENTS_FILED_UNDER_DEFAULT_BY_THE_SPEC_OR_BY_A_MANIFEST_PART_EMIT_IT',
    filledHeld,
    probeDetail(
      filledHeld,
      filledProbes,
      `the probe's spec files 2 slot(s) under "default" and the file's first skin is that; ${ARTICULATED.rig} states no ` +
        `\`skins\` at all and its manifest parts emit "default" over ${Object.keys(manifestOnly.skins[0]?.attachments ?? {}).length} slot(s)`,
      (count) => `${count} thing(s) the filled default skin lost:`,
    ),
    'the positive control: a rule that dropped the default skin whenever the spec map lacked the key would pass PS179 ' +
      'and empty every manifest rig — whose parts are filed under "default" by the compiler, not by a skins map',
  );

  // -- PS182: a setup attachment only a named skin fills still gates --------
  const setupNamed = namedBuild(writeProbeRig({ skins: namedOnlySkins() }));
  const ghostDirs = writeProbeRig({
    slots: [
      { name: 'block', bone: 'block', attachment: 'ghost' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
    ],
    skins: namedOnlySkins(),
  });
  const ghost = namedBuild(ghostDirs);
  const setupProbes = [
    ...buildRows(setupNamed, 'the rig whose "marker" setup pose only skin "alt" and "base" fill'),
    ...(ghost.refused !== null && ghost.refused.includes('setup attachment "ghost" for slot "block" is not one of [block]')
      ? []
      : [`a setup pose naming "ghost", which no skin fills, was not refused by name: ${ghost.refused ?? 'it compiled'}`]),
  ];
  const setupHeld = setupProbes.length === 0;
  say(
    'PS182_A_SETUP_ATTACHMENT_ONLY_A_NAMED_SKIN_FILLS_STILL_GATES_WITH_NO_DEFAULT_SKIN',
    setupHeld,
    probeDetail(
      setupHeld,
      setupProbes,
      `slot "block" shows "block" in the setup pose, which only skin "base" fills, and the rig builds green with ` +
        `${setupNamed.gate?.passed.length ?? 0} assertion(s); naming "ghost" instead is refused by the compiler: ${ghost.refused ?? ''}`,
      (count) => `${count} thing(s) the setup pose check lost with the default skin:`,
    ),
    'the card\'s second open question, answered on the compiler side: a slot\'s setup attachment is checked against ' +
      'the union of every skin\'s placeholders for it (`names` in `compile`), never against the default skin, so a rig ' +
      'with none keeps the check — the runtime resolves it through the worn skin first (`Skeleton.js:335-346`)',
  );

  // -- PS183: a link that states no skin, with and without a default -------
  // RF65 holds the rig with no default skin; this is its twin with an EMPTY one
  // stated, which is the branch point's emit for every rig and the branch the
  // other sentence belongs to — so the two refusals are told apart on one link.
  const linkRig = (skin: string | undefined, emptyDefault: boolean): ProbeDirs =>
    writeProbeRig({
      slots: [
        { name: 'block', bone: 'block', attachment: 'block' },
        { name: 'marker', bone: 'block', attachment: 'marker' },
        { name: 'echo', bone: 'block', attachment: 'echo' },
      ],
      skins: {
        ...(emptyDefault ? { default: {} } : {}),
        base: {
          ...PROBE_BLOCK_ONLY_SKIN,
          marker: { marker: namedQuad('marker.png', 0) },
          echo: { echo: { type: 'linkedmesh', image: 'marker.png', source: 'marker', slot: 'marker', ...(skin === undefined ? {} : { skin }) } },
        },
      },
    });
  const intoNoDefault = namedBuild(linkRig(undefined, false));
  const intoEmptyDefault = namedBuild(linkRig(undefined, true));
  const statedLink = namedBuild(linkRig('base', false));
  const noDefaultRefusal = 'no "skin" is stated, so the parser looks for the source "marker" in the default skin — and this rig declares no default skin';
  const emptyDefaultRefusal = 'skin "default" (the default skin, because no "skin" was stated';
  const unstatedProbes = [
    ...(intoNoDefault.refused !== null && intoNoDefault.refused.includes(noDefaultRefusal) && intoNoDefault.refused.includes('"base"')
      ? []
      : [`with no default skin, the unstated link was not refused for the missing default: ${intoNoDefault.refused ?? 'it compiled'}`]),
    ...(intoEmptyDefault.refused !== null && intoEmptyDefault.refused.includes(emptyDefaultRefusal) && intoEmptyDefault.refused.includes('holds no attachment at all')
      ? []
      : [`with an empty default stated, the unstated link was not refused at its source: ${intoEmptyDefault.refused ?? 'it compiled'}`]),
    ...buildRows(statedLink, 'the same link stating skin "base"'),
  ];
  const unstatedHeld = unstatedProbes.length === 0;
  say(
    'PS183_A_LINK_STATING_NO_SKIN_IS_REFUSED_FOR_THE_DEFAULT_SKIN_IT_LACKS_OR_THE_SOURCE_THAT_SKIN_LACKS',
    unstatedHeld,
    probeDetail(
      unstatedHeld,
      unstatedProbes,
      `no default skin: ${intoNoDefault.refused ?? ''} — an empty default stated: ${intoEmptyDefault.refused ?? ''} — ` +
        `stating "skin": "base" builds green with ${statedLink.gate?.passed.length ?? 0} assertion(s)`,
      (count) => `${count} thing(s) the unstated link was not refused for:`,
    ),
    'the parser resolves a link with no `skin` through `skeletonData.defaultSkin` (`SkeletonJson.js:429`): null in ' +
      'a file with no default skin, where the runtime reads `getAttachment` off it with a TypeError naming nothing, ' +
      'and an empty skin in a file that states one, where the miss is the source. Two files, two sentences, and ' +
      'each has to be the one its file earns',
  );

  // -- PS184: `explain` on a skeleton with no default skin ------------------
  const explainDirs = writeProbeRig({ skins: namedOnlySkins() });
  writeFileSync(join(explainDirs.dir, 'probe.motion.json'), `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
  const explained = runCli(['explain', '--rig', explainDirs.rigPath, '--motion', join(explainDirs.dir, 'probe.motion.json'), '--out', explainDirs.outDir, '--images', explainDirs.dir]);
  const defaultDirs = writeProbeRig();
  writeFileSync(join(defaultDirs.dir, 'probe.motion.json'), `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
  const explainedDefault = runCli(['explain', '--rig', defaultDirs.rigPath, '--motion', join(defaultDirs.dir, 'probe.motion.json'), '--out', defaultDirs.outDir, '--images', defaultDirs.dir]);
  const noDefaultLine = 'this skeleton declares no default skin, so the attachments column lists none; its placeholders are in the named skin(s) "alt", "base"';
  const explainProbes = [
    ...(explained.status === 0 ? [] : [`explain exited ${String(explained.status)}: ${explained.stderr.trim().split('\n').pop() ?? ''}`]),
    ...(explained.stdout.includes(noDefaultLine) ? [] : ['explain did not say the skeleton declares no default skin, so its empty attachments column reads as a rig with no art']),
    ...(explainedDefault.status === 0 && !explainedDefault.stdout.includes('declares no default skin') ? [] : ['explain said "no default skin" about the probe rig, whose default skin fills both slots']),
  ];
  const explainHeld = explainProbes.length === 0;
  say(
    'PS184_EXPLAIN_NAMES_THE_MISSING_DEFAULT_SKIN_RATHER_THAN_LISTING_EMPTY_SLOTS',
    explainHeld,
    probeDetail(
      explainHeld,
      explainProbes,
      `explain exits 0 on the named-skins-only rig and prints "${noDefaultLine}"; on the probe rig it prints no such line`,
      (count) => `${count} thing(s) explain did not say about the default skin:`,
    ),
    'the one reader in the tree that looks the default skin up by name (`cmdExplain`, since #541 retired its ' +
      '`skins[0]`) — it tolerated the absence already, and the case is what makes it say so instead of printing ' +
      '`attachments=[]` on every slot of a rig whose art is all in named skins',
  );

  // --- PS185–PS190: a stated `lengths` is carried; an omitted one is measured on the runtime's geometry (#804) ---
  //
  // 🚨 **Measured on the branch point, through spine-core 4.3.13.** A path's
  // `lengths` was always re-measured and an authored one refused, and the
  // re-measure was wrong in two ways the unweighted fixtures above cannot see:
  // it blended weighted vertices through setup matrices that ignored bone scale,
  // shear and `inherit` — 0.752× `PathConstraint.curves` on the 50/50 probe
  // below — and it wrote `vertexCount / 3 - 1` entries on an open path where the
  // parser allocates, and the editor writes, `vertexCount / 3`. A third reading
  // is not a defect rigc can repair without posing, and `PS190` states it: the
  // runtime measures the pose its update order hands the path constraint, so a
  // constraint ordered before it moves the number, and rigc measures the
  // unconstrained setup pose.
  //
  // 🌱 Red-first on the branch point by DATA — the stated array was refused
  // (`PS185`, `PS188`, `PS189`), the weighted probe measured 0.752× (`PS186`),
  // and the open path carried one entry short of the parser (`PS187`).
  /** Two influences per vertex, 50/50: one plain bone, and one of a scaled, sheared bone or its `noRotationOrReflection` child. */
  const LENGTHS_BONES = [
    { name: 'root' },
    { name: 'near', parent: 'root', x: 30, y: -20, rotation: 15 },
    { name: 'far', parent: 'root', x: -40, y: 60, rotation: 40, scaleX: 2, scaleY: 1.5, shearX: 10 },
    { name: 'tip', parent: 'far', x: 20, y: 10, rotation: -25, scaleY: 0.5, inherit: 'noRotationOrReflection' },
    { name: 'rider', parent: 'root', length: 20 },
  ];
  /** The weighted probe path over `LENGTHS_BONES`, on the two shapes `PS67`/`PS68` already use. */
  const weightedTrack = (closed: boolean, extra: Record<string, unknown> = {}): Record<string, unknown> => {
    const flat = closed ? PATH_LENGTH_CLOSED_VERTICES : PATH_LENGTH_OPEN_VERTICES;
    return {
      type: 'path',
      ...(closed ? { closed: true } : {}),
      vertexCount: flat.length / 2,
      weights: Array.from({ length: flat.length / 2 }, (_, i) => [
        { bone: 'near', x: flat[2 * i] * 0.5, y: flat[2 * i + 1] * 0.5, weight: 0.5 },
        { bone: i % 2 === 0 ? 'far' : 'tip', x: flat[2 * i] * 0.25 + 10, y: flat[2 * i + 1] * 0.25 - 5, weight: 0.5 },
      ]),
      ...extra,
    };
  };
  const lengthsRig = (
    track: Record<string, unknown>,
    bones: Array<Record<string, unknown>> = LENGTHS_BONES,
    slotBone = 'root',
    constraints: Array<Record<string, unknown>> = [PATH_RIDE_CONSTRAINT],
  ): ProbeDirs =>
    writeProbeRig({
      bones,
      slots: [{ name: 'track', bone: slotBone, attachment: 'track' }],
      skins: { default: { track: { track } } },
      constraints,
    });
  /** What the file states for the one path, off the emitted text. */
  const emittedLengths = (build: NamedBuild): number[] | null => {
    const entry = emittedEntries(build.skeletonText).get('default/track/track');
    return Array.isArray(entry?.lengths) ? (entry.lengths as number[]) : null;
  };
  interface LengthsOracle {
    /** `PathConstraint.curves` off the posed build, `constantSpeed` forced on. */
    curves: number[];
    /** The same forward difference over the CLOSED chain of the posed world vertices — the editor's `vertexCount / 3` entries. */
    wrap: number[];
    /** `PathAttachment.lengths` as the parser loaded it. */
    loaded: number[];
  }
  /** Pose a build and read the path's measurement off the runtime — optionally with every constraint but `ride` removed first. */
  const lengthsOracle = (build: NamedBuild, onlyRide: boolean): LengthsOracle | string => {
    if (build.refused !== null) return `refused: ${build.refused}`;
    const data = skeletonDataFromText(build.skeletonText, build.atlasText);
    if (onlyRide) data.constraints = data.constraints.filter((c) => c.name === 'ride');
    let loaded: number[] = [];
    for (const skin of data.skins) {
      for (const entry of skin.getAttachments()) {
        if (!(entry.attachment instanceof PathAttachment)) continue;
        loaded = Array.from(entry.attachment.lengths);
        entry.attachment.constantSpeed = true;
      }
    }
    const posed = new Skeleton(data);
    posed.setupPose();
    posed.update(0);
    posed.updateWorldTransform(Physics.reset);
    const ride = posed.findConstraint('ride', PathConstraint);
    if (!ride) return 'the build carries no constraint "ride"';
    const path = ride.slot.appliedPose.attachment as PathAttachment;
    const world = new Array<number>(path.worldVerticesLength).fill(0);
    path.computeWorldVertices(posed, ride.slot, 0, path.worldVerticesLength, world, 0, 2);
    return { curves: Array.from(ride.curves), wrap: runtimeCurveLengths(pathChainOf(world, true)), loaded };
  };
  const LENGTHS_TOLERANCE = 1e-4;

  // -- PS185: a stated array is emitted as stated ----------------------------
  // Numbers a float32 holds exactly, and none the geometry measures, so the
  // only way to emit them is to carry them.
  const STATED_LENGTHS = [100.5, 250.25, 400.125, 612.0625];
  const statedBuild = namedBuild(lengthsRig(weightedTrack(false, { lengths: STATED_LENGTHS })));
  const statedTwice = namedBuild(lengthsRig(weightedTrack(false, { lengths: STATED_LENGTHS })));
  const unstatedBuild = namedBuild(lengthsRig(weightedTrack(false)));
  const statedOracle = lengthsOracle(statedBuild, false);
  const statedEmitted = emittedLengths(statedBuild);
  const unstatedEmitted = emittedLengths(unstatedBuild);
  const statedProbes = [
    ...buildRows(statedBuild, 'the stated weighted path'),
    ...(JSON.stringify(statedEmitted) === JSON.stringify(STATED_LENGTHS)
      ? []
      : [`the spec states lengths ${JSON.stringify(STATED_LENGTHS)} and the file carries ${JSON.stringify(statedEmitted)}`]),
    ...(statedBuild.skeletonText === statedTwice.skeletonText ? [] : ['two compiles of the same stated spec emit different files']),
    ...(typeof statedOracle === 'string'
      ? [`the runtime did not load it: ${statedOracle}`]
      : JSON.stringify(statedOracle.loaded) === JSON.stringify(STATED_LENGTHS)
        ? []
        : [`the parser loads lengths ${JSON.stringify(statedOracle.loaded)}, not the stated ${JSON.stringify(STATED_LENGTHS)}`]),
    ...(unstatedEmitted !== null && unstatedEmitted.every((n, i) => n !== STATED_LENGTHS[i])
      ? []
      : [`the same path with no lengths stated emits ${JSON.stringify(unstatedEmitted)}, which shares an entry with the stated array — the fixture cannot tell a carry from a measurement`]),
  ];
  const statedHeld = statedProbes.length === 0;
  say(
    'PS185_A_STATED_LENGTHS_IS_EMITTED_AS_STATED_AND_LOADED_AS_STATED_ON_A_WEIGHTED_OPEN_PATH',
    statedHeld,
    probeDetail(
      statedHeld,
      statedProbes,
      `a weighted open path stating lengths ${JSON.stringify(STATED_LENGTHS)} builds green, the file carries exactly ` +
        'that array twice over, and the parser loads it — where the same path stating none measures ' +
        `${JSON.stringify(unstatedEmitted)}`,
      (count) => `${count} thing(s) the stated array did not survive:`,
    ),
    'the file is the record of what was measured, and an export\'s `lengths` is the editor\'s measurement of a pose ' +
      'rigc cannot reproduce without posing (`PS190`). Re-deriving it moved the bones a `constantSpeed: false` path ' +
      'drives on both production rigs #804 was filed on; carrying it moved none',
  );

  // -- PS186: an omitted array on a weighted path is the runtime's own -------
  const weightedProbes: string[] = [];
  const weightedSaid: string[] = [];
  for (const closed of [false, true]) {
    const what = closed ? 'closed' : 'open';
    const build = closed ? namedBuild(lengthsRig(weightedTrack(true))) : unstatedBuild;
    const emitted = emittedLengths(build);
    const oracle = lengthsOracle(build, false);
    weightedProbes.push(...buildRows(build, `the ${what} weighted path`));
    if (typeof oracle === 'string' || emitted === null) {
      weightedProbes.push(`the ${what} weighted path: ${typeof oracle === 'string' ? oracle : 'no lengths emitted'}`);
      continue;
    }
    const entries = (closed ? PATH_LENGTH_CLOSED_VERTICES : PATH_LENGTH_OPEN_VERTICES).length / 6;
    if (emitted.length !== entries) weightedProbes.push(`the ${what} weighted path emits ${emitted.length} entry(ies) where the parser sizes ${entries}`);
    for (let i = 0; i < Math.min(emitted.length, oracle.wrap.length); i++) {
      const want = i < oracle.curves.length ? oracle.curves[i] : oracle.wrap[i];
      if (Math.abs(emitted[i] - want) > LENGTHS_TOLERANCE) {
        weightedProbes.push(
          `the ${what} weighted path's lengths[${i}] is ${emitted[i]} where ${i < oracle.curves.length ? 'PathConstraint.curves' : 'the closed chain over the posed world vertices'} ` +
            `measures ${want.toFixed(6)} — ${(emitted[i] / want).toFixed(4)}×`,
        );
      }
    }
    weightedSaid.push(`${what}: [${emitted.join(', ')}] against the runtime's [${oracle.wrap.map((n) => n.toFixed(4)).join(', ')}]`);
  }
  // The fixture has to be one the old matrices got wrong, or it proves nothing.
  const departsFromPlain = LENGTHS_BONES.filter(
    (b) => ('scaleX' in b && b.scaleX !== 1) || ('shearX' in b && b.shearX !== 0) || ('inherit' in b && b.inherit !== 'normal'),
  ).map((b) => b.name);
  if (departsFromPlain.length === 0) weightedProbes.push('no weight bone carries a scale, a shear or an inherit mode, so the fixture cannot see the defect');
  const weightedHeld = weightedProbes.length === 0;
  say(
    'PS186_AN_OMITTED_LENGTHS_ON_A_WEIGHTED_PATH_IS_THE_RUNTIMES_OWN_CURVES_THROUGH_SCALED_AND_INHERITING_BONES',
    weightedHeld,
    probeDetail(
      weightedHeld,
      weightedProbes,
      `every entry within ${LENGTHS_TOLERANCE} of PathConstraint.curves off the posed build (and the open path's last, ` +
        `of the closed chain over the same posed vertices), through [${departsFromPlain.join(', ')}] — ${weightedSaid.join('; ')}`,
      (count) => `${count} entr(ies) measured on a geometry the runtime does not build:`,
    ),
    '`PS67`/`PS68` extended to weights. The unweighted fixtures hang their path off the root, so the compiler\'s ' +
      'matrices never enter them; here every vertex is blended through a bone whose scale, shear or inheritance the ' +
      'setup transforms ignored until #804, which is how a production rig\'s weighted path came out 2.35× the runtime',
  );

  // -- PS187: `vertexCount / 3` entries on both shapes -----------------------
  const countProbes: string[] = [];
  const countSaid: string[] = [];
  for (const closed of [false, true]) {
    const what = closed ? 'closed path' : 'open path';
    const read = readPathLengths(closed);
    // `PathConstraint.computeWorldPositions:203-206`: the highest index the
    // constraint reads is `verticesLength / 6 - (closed ? 1 : 2)`, and one entry
    // short of it divides a traversal by a length the parser filled with 0.
    const highestRead = read.worldVerticesLength / 6 - (closed ? 1 : 2);
    const allocated = read.vertexCount / 3;
    if (read.emitted.length !== allocated) {
      countProbes.push(`${what}: rigc emitted ${read.emitted.length} entry(ies) where the parser allocates vertexCount / 3 = ${allocated}`);
    }
    if (read.emitted.length < highestRead + 1) {
      countProbes.push(`${what}: rigc emitted ${read.emitted.length} entry(ies) and PathConstraint reads lengths[${highestRead}]`);
    }
    const wrap = runtimeCurveLengths(pathChainOf(read.vertices, true));
    const last = read.emitted.length - 1;
    if (!closed && pathFloat(read.emitted[last]) !== pathFloat(wrap[wrap.length - 1])) {
      countProbes.push(
        `${what}: the trailing entry is ${read.emitted[last]} where the closed chain's cumulative is ` +
          `${wrap[wrap.length - 1]} (float ${pathFloat(wrap[wrap.length - 1])}) — the editor's own last entry`,
      );
    }
    countSaid.push(`${what}: ${read.emitted.length} = vertexCount / 3, reads up to lengths[${highestRead}]`);
  }
  const countHeld = countProbes.length === 0;
  say(
    'PS187_A_PATHS_LENGTHS_HAS_VERTEXCOUNT_OVER_3_ENTRIES_OPEN_OR_CLOSED_AND_THE_OPEN_TAIL_IS_THE_WRAP_AROUND_CURVE',
    countHeld,
    probeDetail(countHeld, countProbes, `${countSaid.join('; ')}; the open path's last entry is the closed chain's cumulative`),
    'the parser sizes the array `vertexCount / 3` on both shapes and the editor fills it, computing the wrap-around ' +
      'curve even for an open path (`gallery/ride` exported `2136.228` there). rigc wrote one entry fewer on an open ' +
      'path until #804 — read by nothing, and still not the file the editor writes. ⚠️ The clause that matters goes ' +
      'the other way: one entry short of what the constraint reads, and the traversal divides by the 0 the parser ' +
      'filled in',
  );

  // -- PS188: a stated array of the wrong count ------------------------------
  const countMotion = pathMotion(PATH_MOVE);
  const shortStated = refusal(pathAttachment({ lengths: [90, 180] }), countMotion);
  const longStated = refusal(pathAttachment({ lengths: [90, 180, 360, 400] }), countMotion);
  const rightStated = refusal(pathAttachment({ lengths: [90, 180, 360] }), countMotion);
  const wrongCountProbes = [
    ...(shortStated !== null && shortStated.includes('"lengths" has 2 entry(ies) where the parser sizes 3') && shortStated.includes('"track"')
      ? []
      : [`two entries on a nine-vertex open path: ${shortStated ?? 'the compile went through'}`]),
    ...(longStated !== null && longStated.includes('"lengths" has 4 entry(ies) where the parser sizes 3')
      ? []
      : [`four entries on a nine-vertex open path: ${longStated ?? 'the compile went through'}`]),
    ...(rightStated === null ? [] : [`three entries on a nine-vertex open path were refused: ${rightStated}`]),
  ];
  const wrongCountHeld = wrongCountProbes.length === 0;
  say(
    'PS188_A_STATED_LENGTHS_OF_THE_WRONG_COUNT_IS_REFUSED_WITH_BOTH_COUNTS',
    wrongCountHeld,
    probeDetail(wrongCountHeld, wrongCountProbes, `short: ${shortStated}; long: ${longStated}; three entries build`),
    'the parser copies whatever the file gives into an array it sized itself, so a short one leaves zeros the ' +
      'constraint reads as a curve\'s end and a long one grows the array past the geometry — both in silence. ' +
      'Trimming or padding would be a value the spec did not state, so the refusal names both counts',
  );

  // -- PS189: an entry that is not a finite cumulative length ----------------
  const decreasing = refusal(pathAttachment({ lengths: [90, 45, 360] }), countMotion);
  const negative = refusal(pathAttachment({ lengths: [-1, 180, 360] }), countMotion);
  const spelt = refusal(pathAttachment({ lengths: [90, '180', 360] }), countMotion);
  const entryProbes = [
    ...(decreasing !== null && decreasing.includes('"lengths"[1] is 45, below the 90 before it') ? [] : [`[90, 45, 360]: ${decreasing ?? 'the compile went through'}`]),
    ...(negative !== null && negative.includes('"lengths"[0] is -1, below 0') ? [] : [`[-1, 180, 360]: ${negative ?? 'the compile went through'}`]),
    // Since issue #890 the type walk names the spelt entry, before the path reader reads it.
    ...(spelt !== null && spelt.includes('lengths[1] is a string "180"; a number is required') ? [] : [`[90, "180", 360]: ${spelt ?? 'the compile went through'}`]),
  ];
  const entryHeld = entryProbes.length === 0;
  say(
    'PS189_A_STATED_LENGTHS_ENTRY_BELOW_ITS_PREDECESSOR_OR_NOT_A_FINITE_NUMBER_IS_REFUSED_BY_INDEX',
    entryHeld,
    probeDetail(entryHeld, entryProbes, `${decreasing}; ${negative}; ${spelt}`),
    'the array is cumulative, so an entry below the one before it is not a length on any pose, and a string the ' +
      'parser multiplies by the scale is NaN. Equal neighbours are left to `A33`, which refuses a zero-length curve ' +
      'where the runtime reads it',
  );

  // -- PS190: what rigc does NOT measure — the constrained pose --------------
  const constrainedBones = [
    { name: 'root' },
    { name: 'carrier', parent: 'root' },
    { name: 'target', parent: 'root', x: 10, rotation: 30, scaleX: 1.5, scaleY: 0.5 },
    { name: 'rider', parent: 'root', length: 20 },
  ];
  const follow = {
    name: 'follow',
    type: 'transform',
    bones: ['carrier'],
    source: 'target',
    properties: { rotate: { to: { rotate: {} } }, x: { to: { x: {} } }, scaleX: { to: { scaleX: {} } } },
  };
  const constrainedBuild = namedBuild(
    lengthsRig({ type: 'path', vertexCount: 12, vertices: PATH_LENGTH_OPEN_VERTICES }, constrainedBones, 'carrier', [follow, PATH_RIDE_CONSTRAINT]),
  );
  const constrainedEmitted = emittedLengths(constrainedBuild);
  const asPosed = lengthsOracle(constrainedBuild, false);
  const unconstrained = lengthsOracle(constrainedBuild, true);
  const constrainedProbes = [
    ...buildRows(constrainedBuild, 'the constrained path'),
    ...(typeof asPosed === 'string' ? [`posed: ${asPosed}`] : []),
    ...(typeof unconstrained === 'string' ? [`unconstrained: ${unconstrained}`] : []),
  ];
  if (typeof asPosed !== 'string' && typeof unconstrained !== 'string' && constrainedEmitted !== null) {
    unconstrained.curves.forEach((want, i) => {
      if (Math.abs(constrainedEmitted[i] - want) > LENGTHS_TOLERANCE) {
        constrainedProbes.push(`lengths[${i}] is ${constrainedEmitted[i]} and the unconstrained setup pose measures ${want.toFixed(6)}`);
      }
    });
    const moved = asPosed.curves.some((n, i) => Math.abs(n - unconstrained.curves[i]) > 1);
    if (!moved) constrainedProbes.push('the transform constraint does not move the measured curves, so the fixture cannot tell the two poses apart');
  }
  const constrainedHeld = constrainedProbes.length === 0;
  say(
    'PS190_AN_OMITTED_LENGTHS_UNDER_A_CONSTRAINT_IS_THE_UNCONSTRAINED_SETUP_FIGURE_NOT_THE_POSE_THE_RUNTIME_MEASURES',
    constrainedHeld,
    probeDetail(
      constrainedHeld,
      constrainedProbes,
      `the path's slot bone under a transform constraint ordered before the path constraint: rigc emits ` +
        `${JSON.stringify(constrainedEmitted)}, the unconstrained setup pose measures ` +
        `[${typeof unconstrained === 'string' ? unconstrained : unconstrained.curves.map((n) => n.toFixed(4)).join(', ')}] and ` +
        `the runtime, constraints applied, [${typeof asPosed === 'string' ? asPosed : asPosed.curves.map((n) => n.toFixed(4)).join(', ')}]`,
      (count) => `${count} thing(s) the stated limit did not match:`,
    ),
    'a limit stated as a control, so the prose that states it cannot drift from it. The runtime measures the pose ' +
      'its update order gives the path constraint, and the editor writes that number; reproducing it is solving ' +
      'every constraint type in order, which is posing, and `src/compile.ts` does not link the runtime. So an ' +
      'omitted `lengths` is the unconstrained figure, and a stated one is how the constrained one is carried. The ' +
      'day this goes red the limit has moved, and the guide\'s paragraph with it',
  );

  // -- PS191–PS192: a slider an editor import would repoint (issue #1040) ----
  // Measured on Spine 4.3.26 (AUTHORING R10's dated record): the editor re-sorts the `animations` object into its
  // comparator's order and keeps a slider's animation by index, and the file lists every array-index name first.
  // So `5, -a` (the file) comes back `-a, 5`, and a slider on "5" comes back on "-a". The pair below is that case and
  // the one beside it the rule must NOT refuse: an array-index name in the list whose slider's animation keeps its index.
  const dialPose = (pathMotion(PATH_MOVE).animations as Record<string, unknown>)['dial-pose'];
  const withAnimations = (animations: Record<string, unknown>): Record<string, unknown> => ({ ...pathMotion(PATH_MOVE), animations });
  const onFive = refusal(
    writeProbeRig({
      ...PATH_RIG,
      constraints: [PATH_RIG.constraints[0], { ...PATH_RIG.constraints[1], animation: '5' }, PATH_RIG.constraints[2]],
    }),
    withAnimations({ '5': dialPose, '-a': PATH_MOVE }),
  );
  say(
    'PS191_A_SLIDER_WHOSE_ANIMATION_AN_EDITOR_IMPORT_WOULD_MOVE_INDEX_IS_REFUSED_NAMING_THE_ANIMATION_IT_WOULD_BECOME',
    onFive !== null &&
      onFive.includes('rig constraint "dial"') &&
      onFive.includes('applies animation "5"') &&
      onFive.includes('index 0 of its animations') &&
      onFive.includes('sorts to index 1') &&
      onFive.includes('repoints this slider to "-a"'),
    onFive === null ? 'the compile went through' : `refused with: ${onFive}`,
    'the file keys `5, -a` and the editor writes `-a, 5` back holding the slider at index 0, so the export applies ' +
      'another animation in a file that parses and gates green — the silence #535 found, reached by a name the object ' +
      'lists first',
  );

  const keptDirs = writeProbeRig(PATH_RIG);
  const keptMotion = withAnimations({ 'dial-pose': dialPose, '5': PATH_MOVE, '-a': PATH_MOVE });
  const keptProbes: string[] = [];
  let keptKeys: string[] = [];
  try {
    const keptGate = gateProbe(keptDirs, keptMotion);
    for (const f of keptGate.failures) keptProbes.push(`${f.assertion}: ${f.detail}`);
    const keptText = compile({ rigPath: keptDirs.rigPath, motionPath: join(keptDirs.dir, 'probe.motion.json'), outDir: keptDirs.outDir, imagesDir: keptDirs.dir }).skeletonText;
    const kept = JSON.parse(keptText) as { animations: Record<string, unknown>; constraints?: Array<{ name: string; animation?: string }> };
    keptKeys = Object.keys(kept.animations);
    const sorted = editorNamesInOrder(keptKeys, 'animations');
    if (keptKeys.indexOf('dial-pose') !== sorted.indexOf('dial-pose')) keptProbes.push(`"dial-pose" stands at ${keptKeys.indexOf('dial-pose')} in the file and ${sorted.indexOf('dial-pose')} in the editor's order`);
    if (keptKeys.join(',') === sorted.join(',')) keptProbes.push(`the file's order ${keptKeys.join(', ')} is the editor's, so the case carries no array-index name out of place`);
    const dial = (kept.constraints ?? []).find((c) => c.name === 'dial');
    if (dial?.animation !== 'dial-pose') keptProbes.push(`the slider "dial" is emitted naming ${JSON.stringify(dial?.animation)}`);
  } catch (err) {
    keptProbes.push(`refused: ${(err as Error).message.slice(0, 300)}`);
  }
  say(
    'PS192_AN_ARRAY_INDEX_ANIMATION_NAME_THAT_MOVES_NO_SLIDER_BUILDS_GREEN',
    keptProbes.length === 0,
    probeDetail(
      keptProbes.length === 0,
      keptProbes,
      `animations keyed ${keptKeys.join(', ')}, the editor's order ${keptKeys.length ? editorNamesInOrder(keptKeys, 'animations').join(', ') : '(none)'}; ` +
        'the slider "dial" applies "dial-pose", at index 2 in both, and the gate is green',
      (count) => `${count} thing(s) the case did not hold:`,
    ),
    'the refusal is the measured mechanism, not "any integer-like name": a name the object lists first moves only the ' +
      'animations it overtakes, and a slider on none of those comes back intact',
  );

  return bad;
}

export { runPathAndSliderSuite };
