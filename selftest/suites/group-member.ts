import { emittedBoneKeys } from '../support/emitted-bone-keys.ts';
import { floorProbes } from '../support/floor-probes.ts';
import { gateTextsOf } from '../support/model-probes.ts';
import { refusal, type ProbeDirs } from '../support/probe-refusal.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase, probeDetail, firstFew } from '../support/report.ts';
import { inheritChainRig, inheritChainMotion, INHERIT_CHAIN } from '../support/rig-fixture-variants.ts';
import { runCli } from '../support/run-cli.ts';
import { validate } from '../support/supplier-journal.ts';
import { compile, f32 } from '../../src/compile.ts';
import { modelDocument } from '../../src/model.ts';
import { resolveBoneInherit, RIG_BONE_INHERIT } from '../../src/rig.ts';
import type { CompileResult } from '../../src/types.ts';
import {
  SkeletonJson,
  AtlasAttachmentLoader,
  TextureAtlas,
  Skeleton,
  AnimationState,
  AnimationStateData,
  Physics,
  Inherit,
} from '@esotericsoftware/spine-core';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The face-shaped probe: six sibling bones under one parent, plus one part
 * hanging off the grandparent and one bone under a different parent.
 *
 * ⭐ Every coordinate here is chosen so that **this file can derive every
 * expected value from docs/FACE.md's own closed forms**, which is the only
 * honest control on a generator: a fixture with the compiler's numbers baked in
 * would prove that the compiler agrees with itself. `far`/`near` are the eye
 * pair (∓62, the worked example's own), `axis_a`/`axis_b` sit ON the axis so
 * their values must come out equal from the arithmetic rather than from a group
 * entry, and `stray` is under `root` so the different-parent refusal has
 * something to fire on.
 */
const MEMBER_R = 170;

const MEMBER_BONES: Array<{ name: string; x: number; y: number; depth: number }> = [
  { name: 'far', x: -62, y: -15, depth: 150 },
  { name: 'near', x: 62, y: -15, depth: 150 },
  { name: 'high', x: -62, y: 36, depth: 158 },
  { name: 'axis_a', x: 0, y: -64, depth: 192 },
  { name: 'axis_b', x: 0, y: -106, depth: 166 },
];

const MEMBER_GROUP = MEMBER_BONES.map((b) => b.name);

const MEMBER_RIG = {
  bones: [
    { name: 'root' },
    { name: 'head', parent: 'root', x: 0, y: 140 },
    { name: 'shift', parent: 'head', x: 0, y: 0 },
    ...MEMBER_BONES.map((b) => ({ name: b.name, parent: 'shift', x: b.x, y: b.y })),
    // Under `root` rather than `shift`: a member whose coordinate is measured
    // from a different origin, which is the case a model may not average over.
    { name: 'stray', parent: 'root', x: 40, y: 0 },
  ],
  slots: [{ name: 'block', bone: 'head', attachment: 'block' }],
  skins: { default: { block: { block: { image: 'block.png' } } } },
};

/** docs/FACE.md §3: the displacement, with whatever depth the parent carries. */
function memberShift(x: number, depth: number, degrees: number, carried: number): number {
  const t = (degrees * Math.PI) / 180;
  return x * (Math.cos(t) - 1) - (depth - carried) * Math.sin(t);
}

/** docs/FACE.md §5: the foreshortening of a rigid part on a turning surface. */
function memberForeshorten(x: number, depth: number, degrees: number): number {
  const t = (degrees * Math.PI) / 180;
  const alpha = Math.atan2(x, depth);
  return Math.cos(alpha - t) / Math.cos(alpha);
}

/** A motion spec over `MEMBER_RIG`, with whatever tracks are handed in. */
function memberMotion(
  tracks: Array<Record<string, unknown>>,
  groups?: Record<string, string[]>,
  duration = 1,
): Record<string, unknown> {
  return {
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: { swell: [0.42, 0, 0.58, 1] },
    groups: groups ?? { features: MEMBER_GROUP },
    animations: { turn: { duration, loop: false, tracks } },
  };
}

/** Every member's emitted value at one key index, in member order. */
function emittedMemberValues(result: CompileResult, timeline: string, key: number, members: string[] = MEMBER_GROUP): number[] {
  return members.map((name) => Number(emittedBoneKeys(result, 'turn', name, timeline)[key]?.value));
}

/** The child's posed mode, in the table's spelling, and its world matrix at one time of `swap` — through spine-core. */
function poseInheritChild(skeletonText: string, atlasText: string, time: number): { mode: string; m: [number, number, number, number] } {
  const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(skeletonText);
  const skeleton = new Skeleton(data);
  const state = new AnimationState(new AnimationStateData(data));
  state.setAnimation(0, 'swap', false);
  skeleton.setupPose();
  skeleton.update(0);
  skeleton.updateWorldTransform(Physics.reset);
  state.update(time);
  state.apply(skeleton);
  skeleton.update(time);
  skeleton.updateWorldTransform(Physics.update);
  const pose = skeleton.findBone('lower')!.appliedPose;
  const named = Inherit[pose.inherit] as string | undefined;
  return { mode: (named === undefined ? undefined : resolveBoneInherit(named)) ?? String(pose.inherit), m: [pose.a, pose.b, pose.c, pose.d] };
}

/**
 * A group track's per-member values, and the six rules that keep the construct
 * honest (#295).
 *
 * ⭐ The control the suite rests on is GM00, and it is a **three-way** one:
 * six separate bone tracks, one group track carrying a `v` map, and one group
 * track carrying a `derive` model all have to emit the **same skeleton bytes**.
 * The first two spellings are a pure relocation of numbers this file derived
 * from docs/FACE.md §3 and §5, so byte agreement with the third is the claim
 * that the compiler's closed form is the document's closed form — a generator
 * compared against its own output proves nothing.
 *
 * The rest are refusals, and each one is a silent wrong answer if it does not
 * fire: a member the group names twice is two delays and two values for one
 * bone; a member the map omits would be keyed with a different motion in
 * silence; a model over members under different parents averages coordinates
 * measured from different origins; and a foreshortening behind the axis is a
 * different model wearing the same name.
 */
function runGroupMemberSuite(): number {
  const dirs = writeProbeRig(MEMBER_RIG);
  let bad = 0;
  console.log('\n── a group track\'s per-member values (#295) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const DEG = 12;
  const build = (motion: Record<string, unknown>): CompileResult => {
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
    return compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
  };
  const round6 = (n: number): number => {
    const v = Math.round(n * 1e6) / 1e6;
    return v === 0 ? 0 : v;
  };

  // --- GM00: the control — three spellings, one skeleton -------------------
  const wantShift = MEMBER_BONES.map((b) => round6(memberShift(b.x, b.depth, DEG, MEMBER_R)));
  const separate = build(
    memberMotion(
      MEMBER_BONES.map((b) => ({
        bone: b.name,
        property: 'translatex',
        keys: [
          { t: 0, v: [0], ease: 'swell' },
          { t: 0.5, v: [round6(memberShift(b.x, b.depth, DEG, MEMBER_R))], ease: 'swell' },
          { t: 1, v: [0] },
        ],
      })),
    ),
  );
  const mapped = build(
    memberMotion([
      {
        group: 'features',
        property: 'translatex',
        keys: [
          { t: 0, v: [0], ease: 'swell' },
          {
            t: 0.5,
            v: Object.fromEntries(MEMBER_BONES.map((b) => [b.name, [round6(memberShift(b.x, b.depth, DEG, MEMBER_R))]])),
            ease: 'swell',
          },
          { t: 1, v: [0] },
        ],
      },
    ]),
  );
  const derived = build(
    memberMotion([
      {
        group: 'features',
        property: 'translatex',
        keys: [
          { t: 0, v: [0], ease: 'swell' },
          {
            t: 0.5,
            derive: {
              kind: 'yaw',
              degrees: DEG,
              carried: MEMBER_R,
              depth: Object.fromEntries(MEMBER_BONES.map((b) => [b.name, b.depth])),
            },
            ease: 'swell',
          },
          { t: 1, v: [0] },
        ],
      },
    ]),
  );
  const gotShift = emittedMemberValues(derived, 'translatex', 1);
  const sameAsSeparate = separate.skeletonText === derived.skeletonText;
  const sameAsMapped = mapped.skeletonText === derived.skeletonText;
  say(
    'GM00_CONTROL_SEPARATE_TRACKS_A_STATED_MAP_AND_A_DERIVED_MODEL_EMIT_ONE_SKELETON',
    sameAsSeparate && sameAsMapped && gotShift.every((v, i) => v === wantShift[i]),
    sameAsSeparate && sameAsMapped
      ? `${MEMBER_GROUP.length} members at ${DEG}° with the parent carrying ${MEMBER_R}: ` +
          `[${gotShift.join(', ')}], and this file's own FACE §3 arithmetic gives [${wantShift.join(', ')}] — ` +
          'five separate tracks, one `v` map and one `derive` all emit identical skeletons'
      : `separate vs derived ${sameAsSeparate ? 'match' : 'DIFFER'}; stated map vs derived ${sameAsMapped ? 'match' : 'DIFFER'}`,
    'issue #295 asked for the map and the map alone would have moved 16 transcriptions into 2 tracks; the model is the ' +
      'claim that they were never judgements, and byte agreement with an independently derived table is the only way ' +
      'to check it',
  );

  // --- GM01: the other projection, and the coincidence that stops mattering -
  //
  // `axis_a` and `axis_b` both sit at x=0, so `cos(α − t)/cos α` is `cos t` for
  // both and they come out EQUAL. In the worked example that coincidence was the
  // reason a `groups` entry existed at all (`axis`: [nose, mouth]); here it falls
  // out of one line of arithmetic, which is the difference between an authoring
  // concept and a property of the geometry.
  const wantScale = MEMBER_BONES.map((b) => round6(memberForeshorten(b.x, b.depth, DEG)));
  const scaled = build(
    memberMotion([
      {
        group: 'features',
        property: 'scalex',
        keys: [
          { t: 0, v: [1], ease: 'swell' },
          { t: 0.5, derive: { kind: 'yaw', degrees: DEG, depth: Object.fromEntries(MEMBER_BONES.map((b) => [b.name, b.depth])) }, ease: 'swell' },
          { t: 1, v: [1] },
        ],
      },
    ]),
  );
  const gotScale = emittedMemberValues(scaled, 'scalex', 1);
  const cosDeg = round6(Math.cos((DEG * Math.PI) / 180));
  // ⚠️ "the two members at x=0" and "both come out" were literals, and the
  // indices under them — `gotScale[3]`, `gotScale[4]` — were literals too. The
  // members on the axis are a property of `MEMBER_BONES`, so they are read off
  // it: planted with `axis_b` moved to x=30 the old sentence printed *"the two
  // members at x=0 both come out 0.978148"* beside its own list ending
  // `…, 0.978148, 1.015722`, over a fixture that then had one member on the
  // axis and not two (issue #519).
  const onAxis = MEMBER_BONES.map((b, i) => ({ ...b, i })).filter((b) => b.x === 0);
  const onAxisValues = onAxis.map((b) => gotScale[b.i]);
  const gm01Probes = [
    ...gotScale.flatMap((v, i) =>
      v === wantScale[i]
        ? []
        : [`member ${MEMBER_BONES[i]?.name ?? i} emits scaleX ${v} where this file's own arithmetic gives ${wantScale[i]}`],
    ),
    ...(onAxis.length > 1
      ? []
      : [`${onAxis.length} member(s) sit at x=0, and a value shared by the members on the axis needs at least two of them`]),
    ...(onAxis.length > 1 && !onAxisValues.every((v) => v === cosDeg)
      ? [
          `the ${onAxis.length} member(s) at x=0 — ${onAxis.map((b, k) => `${b.name} ${onAxisValues[k]}`).join(', ')} — ` +
            `do not all come out cos ${DEG}° = ${cosDeg}, which is what the closed form gives at α=0`,
        ]
      : []),
  ];
  const gm01Held = gm01Probes.length === 0;
  say(
    'GM01_THE_FORESHORTENING_IS_THE_SAME_CLOSED_FORM_AND_A_SHARED_VALUE_FALLS_OUT_OF_IT',
    gm01Held,
    probeDetail(
      gm01Held,
      gm01Probes,
      `scaleX = cos(α − t)/cos α at ${DEG}°: [${gotScale.join(', ')}] against this file's [${wantScale.join(', ')}]; ` +
        `the ${onAxis.length} members at x=0 (${onAxis.map((b) => b.name).join(', ')}) all come out ` +
        `${onAxisValues.join(' and ')}, which is cos ${DEG}° = ${cosDeg}`,
    ),
    'the worked example spent a `groups` entry on the one pair that shared a value, and a construct that still needed ' +
      'that entry would have bought nothing',
  );

  // --- GM02: `stagger` is the other axis, and it stays the other axis -------
  //
  // MOTION §3.7 is a table of per-member TIMING and `stagger` implements it. The
  // construct is per-member VALUE. If they were entangled — if a member's value
  // were read at its shifted time, or its shift computed from its value — then a
  // model would silently be doing timing too, and there would be two places to
  // look for one lag. So: the same derive with `stagger` must move every key
  // time in member order and leave every value exactly where it was.
  const staggered = build(
    memberMotion(
      [
        {
          group: 'features',
          property: 'translatex',
          stagger: 0.02,
          keys: [
            { t: 0, v: [0], ease: 'swell' },
            { t: 0.5, derive: { kind: 'yaw', degrees: DEG, carried: MEMBER_R, depth: Object.fromEntries(MEMBER_BONES.map((b) => [b.name, b.depth])) }, ease: 'swell' },
            { t: 1, v: [0] },
          ],
        },
      ],
      undefined,
      // 1.08 rather than 1: the last member's keys land 0.02 s x 4 later, and R7
      // checks the declared duration against the LAST EMITTED key. That the
      // duration has to move at all is itself the evidence `stagger` does timing.
      1.08,
    ),
  );
  const staggeredValues = emittedMemberValues(staggered, 'translatex', 1);
  const staggeredTimes = MEMBER_GROUP.map((name) => Number(emittedBoneKeys(staggered, 'turn', name, 'translatex')[1]?.time));
  const wantTimes = MEMBER_GROUP.map((_, i) => round6(0.5 + 0.02 * i));
  say(
    'GM02_STAGGER_MOVES_THE_TIMES_AND_NOT_THE_VALUES',
    staggeredValues.every((v, i) => v === gotShift[i]) && staggeredTimes.every((t, i) => Math.abs(t - wantTimes[i]) < 1e-9),
    `stagger 0.02 s over ${MEMBER_GROUP.length} members: times [${staggeredTimes.join(', ')}] against ` +
      `[${wantTimes.join(', ')}], values [${staggeredValues.join(', ')}] ` +
      // ⚠️ `— identical to the unstaggered build` was appended whatever the
      // values were (issue #638): the run where stagger DID move them printed
      // them and then said they had not moved.
      (staggeredValues.every((v, i) => v === gotShift[i])
        ? '— identical to the unstaggered build'
        : `— NOT identical to the unstaggered build's [${gotShift.join(', ')}]`),
    'a second phase mechanism inside the model would mean two places to look for one lag, so the construct takes no ' +
      'phase, index or delay and this is what says so',
  );

  // --- GM03: `pitch`, the same model on the other coordinate ---------------
  const wantPitch = MEMBER_BONES.map((b) => round6(memberShift(b.y, b.depth, DEG, 0)));
  const pitched = build(
    memberMotion([
      {
        group: 'features',
        property: 'translatey',
        keys: [
          { t: 0, v: [0], ease: 'swell' },
          { t: 0.5, derive: { kind: 'pitch', degrees: DEG, depth: Object.fromEntries(MEMBER_BONES.map((b) => [b.name, b.depth])) }, ease: 'swell' },
          { t: 1, v: [0] },
        ],
      },
    ]),
  );
  const gotPitch = emittedMemberValues(pitched, 'translatey', 1);
  say(
    'GM03_PITCH_READS_THE_OTHER_SETUP_COORDINATE',
    // Compared as floats (issue #716): the file carries each value as its
    // float32's shortest name, so -30.858968 on the model's grid is emitted as
    // -30.858969, the name of the same float.
    gotPitch.every((v, i) => Math.fround(v) === Math.fround(wantPitch[i])) && gotPitch.some((v, i) => v !== gotShift[i]),
    `a nod of ${DEG}° reads each member's setup y [${MEMBER_BONES.map((b) => b.y).join(', ')}] and gives ` +
      `[${gotPitch.join(', ')}] against this file's [${wantPitch.join(', ')}]`,
    'a kind that read the same coordinate under both names would pass every check that only ever turned a face ' +
      'sideways, which is every check the worked example has',
  );

  // --- GM04: the membership refusals --------------------------------------
  const twice = refusal(
    dirs,
    memberMotion(
      [{ group: 'twins', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, v: { far: [1], near: [2] } }] }],
      { twins: ['far', 'near', 'far'] },
    ),
  );
  const stranger = refusal(
    dirs,
    memberMotion([
      { group: 'features', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, v: { ...Object.fromEntries(MEMBER_GROUP.map((n) => [n, [1]])), stray: [1] } }] },
    ]),
  );
  const omitted = refusal(
    dirs,
    memberMotion([
      { group: 'features', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, v: Object.fromEntries(MEMBER_GROUP.slice(0, 4).map((n) => [n, [1]])) } ] },
    ]),
  );
  const depthOmitted = refusal(
    dirs,
    memberMotion([
      {
        group: 'features',
        property: 'translatex',
        keys: [{ t: 0, v: [0] }, { t: 0.5, derive: { kind: 'yaw', degrees: DEG, depth: Object.fromEntries(MEMBER_BONES.slice(0, 4).map((b) => [b.name, b.depth])) } }],
      },
    ]),
  );
  const depthStranger = refusal(
    dirs,
    memberMotion([
      {
        group: 'features',
        property: 'translatex',
        keys: [{ t: 0, v: [0] }, { t: 0.5, derive: { kind: 'yaw', degrees: DEG, depth: { ...Object.fromEntries(MEMBER_BONES.map((b) => [b.name, b.depth])), stray: 10 } } }],
      },
    ]),
  );
  const empty = refusal(dirs, memberMotion([{ bone: 'far', property: 'translatex', keys: [{ t: 0, v: [0] }] }], { nobody: [] }));
  say(
    'GM04_A_MEMBER_NAMED_TWICE_A_STRANGER_AND_AN_OMISSION_ARE_EACH_REFUSED_BY_NAME',
    twice !== null &&
      /names member "far" twice/.test(twice) &&
      stranger !== null &&
      /names "stray", which group "features" does not declare/.test(stranger) &&
      omitted !== null &&
      /states no value for member "axis_b"/.test(omitted) &&
      depthOmitted !== null &&
      /states no depth for member "axis_b"/.test(depthOmitted) &&
      depthStranger !== null &&
      /states a depth for "stray", which this track does not key/.test(depthStranger) &&
      empty !== null &&
      /declares no members/.test(empty),
    `twice in the group: ${JSON.stringify(twice)} | a stranger in the map: ${JSON.stringify(stranger)} | ` +
      `a member the map omits: ${JSON.stringify(omitted)} | a member the depth table omits: ${JSON.stringify(depthOmitted)} | ` +
      `a depth for a stranger: ${JSON.stringify(depthStranger)} | an empty group: ${JSON.stringify(empty)}`,
    'a repeat is two delays and two values for one bone, and a default for an absent member would key that one bone ' +
      'with a different motion in silence — which is exactly the error a column of six exists to make visible',
  );

  // --- GM05: the shape refusals — two answers, and the wrong arity ---------
  const both = refusal(
    dirs,
    memberMotion([
      {
        group: 'features',
        property: 'translatex',
        keys: [
          { t: 0, v: [0] },
          { t: 0.5, v: Object.fromEntries(MEMBER_GROUP.map((n) => [n, [1]])), derive: { kind: 'yaw', degrees: DEG, depth: Object.fromEntries(MEMBER_BONES.map((b) => [b.name, b.depth])) } },
        ],
      },
    ]),
  );
  const mapOnBone = refusal(dirs, memberMotion([{ bone: 'far', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, v: { far: [1] } }] }]));
  const oneDepthManyMembers = refusal(
    dirs,
    memberMotion([{ group: 'features', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, derive: { kind: 'yaw', degrees: DEG, depth: 150 } }] }]),
  );
  const unknownKind = refusal(
    dirs,
    memberMotion([{ group: 'features', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, derive: { kind: 'roll', degrees: DEG, depth: 150 } }] }]),
  );
  const noDegrees = refusal(
    dirs,
    memberMotion([{ group: 'features', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, derive: { kind: 'yaw', depth: Object.fromEntries(MEMBER_BONES.map((b) => [b.name, b.depth])) } }] }]),
  );
  say(
    'GM05_A_MODEL_AND_A_MAP_ARE_TWO_ANSWERS_TO_ONE_QUESTION',
    both !== null &&
      /both a "derive" model and a per-member "v" map/.test(both) &&
      mapOnBone !== null &&
      /a bone track has one target rather than members/.test(mapOnBone) &&
      oneDepthManyMembers !== null &&
      /One number for every member is the shared value/.test(oneDepthManyMembers) &&
      unknownKind !== null &&
      /this spec evaluates/.test(unknownKind) &&
      noDegrees !== null &&
      /"degrees" is undefined/.test(noDegrees),
    `both on one key: ${JSON.stringify(both)} | a map on a bone track: ${JSON.stringify(mapOnBone)} | ` +
      `one depth for five members: ${JSON.stringify(oneDepthManyMembers)} | an unknown kind: ${JSON.stringify(unknownKind)} | ` +
      `a field the spec did not state: ${JSON.stringify(noDegrees)}`,
    'the same refusal a `deform` key\'s `transform` has against a `vertices` run (DT03) — with two spellings of one ' +
      'key on the page nobody can say which one the artifact came from',
  );

  // --- GM06: the geometry refusals ----------------------------------------
  //
  // Each of these is a WRONG ANSWER rather than a failure: a projection onto a
  // property the kind does not drive, coordinates measured from two origins, a
  // foreshortening of a part with no front surface, a `carried` the closed form
  // never reads, and a turn past the member's own edge.
  const wrongProperty = refusal(
    dirs,
    memberMotion([{ group: 'features', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.5, derive: { kind: 'yaw', degrees: DEG, depth: Object.fromEntries(MEMBER_BONES.map((b) => [b.name, b.depth])) } }] }]),
  );
  const twoParents = refusal(
    dirs,
    memberMotion(
      [{ group: 'mixed', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, derive: { kind: 'yaw', degrees: DEG, depth: { far: 150, stray: 150 } } }] }],
      { mixed: ['far', 'stray'] },
    ),
  );
  const behindTheAxis = refusal(
    dirs,
    memberMotion(
      [{ group: 'behind', property: 'scalex', keys: [{ t: 0, v: [1] }, { t: 0.5, derive: { kind: 'yaw', degrees: DEG, depth: { far: 150, near: -55 } } }] }],
      { behind: ['far', 'near'] },
    ),
  );
  const carriedOnScale = refusal(
    dirs,
    memberMotion([{ group: 'features', property: 'scalex', keys: [{ t: 0, v: [1] }, { t: 0.5, derive: { kind: 'yaw', degrees: DEG, carried: MEMBER_R, depth: Object.fromEntries(MEMBER_BONES.map((b) => [b.name, b.depth])) } }] }]),
  );
  // `far` is at x = −62 with depth 8, so α = atan2(−62, 8) = −82.6°; a 12° turn
  // takes it past −90° and `cos(α − t)` goes negative. Edge-on, and the scale
  // would mirror the drawing rather than narrow it.
  const pastTheEdge = refusal(
    dirs,
    memberMotion(
      [{ group: 'thin', property: 'scalex', keys: [{ t: 0, v: [1] }, { t: 0.5, derive: { kind: 'yaw', degrees: DEG, depth: { far: 8 } } }] }],
      { thin: ['far'] },
    ),
  );
  say(
    'GM06_A_PARAMETER_THAT_WOULD_EVALUATE_A_DIFFERENT_MODEL_IS_REFUSED_BY_NAME',
    wrongProperty !== null &&
      /has no projection onto "rotate"/.test(wrongProperty) &&
      twoParents !== null &&
      /measured from different origins/.test(twoParents) &&
      behindTheAxis !== null &&
      /no front surface to narrow/.test(behindTheAxis) &&
      carriedOnScale !== null &&
      /the foreshortening reads no depth difference/.test(carriedOnScale) &&
      pastTheEdge !== null &&
      /past its own edge/.test(pastTheEdge),
    `a projection the kind has not got: ${JSON.stringify(wrongProperty)} | two parents: ${JSON.stringify(twoParents)} | ` +
      `a depth behind the axis on a scale track: ${JSON.stringify(behindTheAxis)} | a "carried" nothing reads: ` +
      `${JSON.stringify(carriedOnScale)} | a member turned edge-on: ${JSON.stringify(pastTheEdge)}`,
    'FACE §2 says the depths are the thing nothing complains about, so every way of stating one that the closed form ' +
      'would read as a DIFFERENT model has to complain here',
  );

  // --- GM07: the report, read as an author reads it ------------------------
  //
  // Through a real `bun cli.ts explain` subprocess, for DR00's reason: the block
  // IS the deliverable, and a control that read `result.trackDerivations` would
  // pass on a block that printed the wrong field. The claim under test is that
  // the printed numbers are the EMITTED ones, so they are compared against the
  // skeleton and not against a second evaluation.
  const reportMotion = memberMotion([
    {
      group: 'features',
      property: 'translatex',
      keys: [
        { t: 0, v: [0], ease: 'swell' },
        { t: 0.5, derive: { kind: 'yaw', degrees: DEG, carried: MEMBER_R, depth: Object.fromEntries(MEMBER_BONES.map((b) => [b.name, b.depth])) }, ease: 'swell' },
        { t: 1, v: [0] },
      ],
    },
  ]);
  const reportPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(reportPath, `${JSON.stringify(reportMotion, null, 2)}\n`);
  const run = runCli(['explain', '--rig', dirs.rigPath, '--motion', reportPath, '--out', dirs.outDir, '--images', dirs.dir]);
  const lines = run.stdout.split('\n');
  const start = lines.findIndex((line) => line.startsWith('group members'));
  const after = lines.findIndex((line, i) => i > start && /^\S/.test(line));
  const block = start < 0 ? [] : lines.slice(start, after < 0 ? undefined : after).filter((line) => line.trim().length > 0);
  const memberLine = (name: string): string | undefined => block.find((line) => new RegExp(`^\\s+${name}\\s`).test(line));
  const printed = MEMBER_BONES.map((b) => {
    const line = memberLine(b.name);
    const m = line?.match(/(-?\d+(?:\.\d+)?)\s+<-\s+(-?\d+(?:\.\d+)?) at depth (-?\d+(?:\.\d+)?)/);
    return m ? { value: Number(m[1]), at: Number(m[2]), depth: Number(m[3]) } : null;
  });
  const namesTheModel = block.some((line) => line.includes('derive yaw') && line.includes(`degrees=${DEG}`) && line.includes(`carried=${MEMBER_R}`));
  const namesTheFormula = block.some((line) => line.includes('(cos t − 1)') && line.includes('(depth − carried)'));
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). The selector read
  // the subprocess's exit status, so the branch it picked on a zero exit said
  // "the block names the model and its formula" — a claim about two terms of
  // the verdict, printed by the FAIL that either of them failing raised. The
  // member rows are the one term that was already honest: both sides of the
  // comparison are interpolated, so a row that disagreed was visible. It keeps
  // its figures and gains a row that says which row moved and by what.
  const reportProbes = [
    ...(run.status === 0 ? [] : [`explain exited ${run.status}: ${run.stderr}`]),
    ...firstFew(
      printed.flatMap((p, i) =>
        p === null
          ? [`${MEMBER_BONES[i].name} has no member row in the block at all`]
          : p.value === gotShift[i] && p.at === MEMBER_BONES[i].x && p.depth === MEMBER_BONES[i].depth
            ? []
            : [
                `${MEMBER_BONES[i].name} is printed as ${p.value} <- ${p.at} at depth ${p.depth} where the emitted ` +
                  `artifact has ${gotShift[i]} <- ${MEMBER_BONES[i].x} at depth ${MEMBER_BONES[i].depth}`,
              ],
      ),
      'member row(s)',
    ),
    ...(namesTheModel
      ? []
      : [`no line of the block names the model as \`derive yaw\` with degrees=${DEG} and carried=${MEMBER_R}`]),
    ...(namesTheFormula ? [] : ['no line of the block names the formula, which is the two parenthesised factors']),
  ];
  const reportHeld = reportProbes.length === 0;
  say(
    'GM07_EXPLAIN_PRINTS_THE_MEMBERS_SIDE_BY_SIDE_AND_QUOTES_THE_ARTIFACT',
    reportHeld,
    probeDetail(
      reportHeld,
      reportProbes,
      `${block.length} line(s): the block names the model and its formula, and its ${printed.length} member rows read ` +
        `[${printed.map((p, i) => (p === null ? `${MEMBER_BONES[i].name} MISSING` : `${MEMBER_BONES[i].name} ${p.value} <- ${p.at} at depth ${p.depth}`)).join(', ')}] ` +
        `against the emitted [${gotShift.join(', ')}]`,
    ),
    'FACE §3: a residual is 1–6 units where a total is 30–40, so the audit is the column of six — and a report that ' +
      're-evaluated the model instead of quoting the file could agree with itself while the artifact said otherwise',
  );

  // --- GM08–GM11: the bone `inherit` track (issue #733) ---------------------
  //
  // The one bone track whose key is a NAME, over a two-bone chain whose parent
  // is turned and unevenly scaled (`INHERIT_CHAIN`). Everything is posed through
  // spine-core on the compiled file: what is claimed is what the runtime does
  // with what `build` wrote, not what the compiler meant.
  {
    const chainDirs = writeProbeRig(inheritChainRig());
    /** Compile the chain with these `inherit` keys; the refusal as text when there is one. */
    const buildChain = (keys: unknown[] | null, dirs: ProbeDirs = chainDirs): { result: CompileResult | null; refusal: string } => {
      const motionPath = join(dirs.dir, 'probe.motion.json');
      writeFileSync(motionPath, `${JSON.stringify(inheritChainMotion(keys), null, 2)}\n`);
      try {
        return { result: compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir }), refusal: '' };
      } catch (err) {
        return { result: null, refusal: (err as Error).message };
      }
    };
    /** The mode the FORMAT says is live at `time`: the last key at or before it, and the setup mode before the first. */
    const liveMode = (keys: Array<{ t: number; v: string }>, setup: string, time: number): string => {
      let held = setup;
      for (const key of keys) if (time >= key.t) held = key.v;
      return held;
    };
    const SAMPLES = [0.25, 0.5, 0.75, 1, 1.25];

    // GM08 — stepped: between two keys the earlier key's mode, before the first
    // the setup's. The two keys are neither the setup mode nor each other.
    const steppedKeys = [
      { t: 0.5, v: 'noScale' },
      { t: 1, v: 'onlyTranslation' },
    ];
    const stepped = buildChain(steppedKeys);
    const steppedResult = stepped.result;
    const steppedRows =
      steppedResult === null
        ? []
        : SAMPLES.map((t) => ({
            t,
            want: liveMode(steppedKeys, 'normal', t),
            got: poseInheritChild(steppedResult.skeletonText, steppedResult.atlasText, t).mode,
          }));
    const steppedProbes = [
      ...(steppedResult === null ? [`the chain with two inherit keys did not compile: ${stepped.refusal}`] : []),
      ...steppedRows
        .filter((row) => row.got !== row.want)
        .map((row) => `at t=${row.t} the child poses ${row.got}; the last key at or before it says ${row.want}`),
      ...floorProbes(
        [[steppedRows.filter((row) => !steppedKeys.some((key) => key.t === row.t)).length, 2, 'sample(s) fell between keys or before the first']],
        'a sample on every key would pass a timeline that interpolated',
      ),
    ];
    const steppedHeld = steppedProbes.length === 0;
    say(
      'GM08_AN_INHERIT_KEY_HOLDS_ITS_MODE_UNTIL_THE_NEXT_KEY_AND_THE_SETUP_MODE_RULES_BEFORE_THE_FIRST',
      steppedHeld,
      probeDetail(
        steppedHeld,
        steppedProbes,
        `keys ${steppedKeys.map((key) => `${key.v}@${key.t}`).join(', ')}, posed through spine-core: ` +
          steppedRows.map((row) => `t=${row.t} ${row.got}`).join(', '),
        (count) => `${count} sample(s) off the stepped rule:`,
      ),
      'issue #733: a bone\'s transform-inheritance mode could not be keyed at all, so `ingest` blocked on the one ' +
        'rig of the exam that keyed it. The format\'s rule is `InheritTimeline.apply` — the frame at or before the ' +
        'time, and the SETUP mode before the first frame — so the samples between keys are the ones that would ' +
        'expose a compiler that wrote an interpolated or an off-by-one timeline',
    );

    // GM09 — what each mode does to the world transform, measured against the
    // setup (normal) pose and against the mode's own closed form over the
    // chain's numbers: the parent's world P = R(parent)·S(parent), the child's
    // local L = R(child), and each mode is the part of P it keeps.
    type M2 = [number, number, number, number];
    const normal = buildChain(null);
    const normalM = normal.result === null ? null : poseInheritChild(normal.result.skeletonText, normal.result.atlasText, 0.5).m;
    const rot = (deg: number): M2 => {
      const r = (deg * Math.PI) / 180;
      return [Math.cos(r), -Math.sin(r), Math.sin(r), Math.cos(r)];
    };
    const mul = (x: M2, y: M2): M2 => [x[0] * y[0] + x[1] * y[2], x[0] * y[1] + x[1] * y[3], x[2] * y[0] + x[3] * y[2], x[2] * y[1] + x[3] * y[3]];
    const parentWorld = mul(rot(INHERIT_CHAIN.parentRotation), [INHERIT_CHAIN.parentScaleX, 0, 0, INHERIT_CHAIN.parentScaleY]);
    const childLocal = rot(INHERIT_CHAIN.childRotation);
    const carried = mul(parentWorld, [childLocal[0], 0, childLocal[2], 0]);
    const closedForm: Record<string, { m: M2; says: string }> = {
      normal: { m: mul(parentWorld, childLocal), says: 'P·L — all of the parent' },
      onlyTranslation: { m: childLocal, says: 'L — none of it but the position' },
      noRotationOrReflection: {
        m: mul(parentWorld, rot(INHERIT_CHAIN.childRotation - INHERIT_CHAIN.parentRotation)),
        says: "P·R(child − parent) — the parent's scale, its rotation taken back off",
      },
      noScale: { m: rot((Math.atan2(carried[2], carried[0]) * 180) / Math.PI), says: "a unit rotation along P·(own x axis) — the parent's rotation, no scale" },
      noScaleOrReflection: { m: rot((Math.atan2(carried[2], carried[0]) * 180) / Math.PI), says: "the same as noScale here: the parent reflects nothing" },
    };
    const EPS = 1e-6;
    const same = (x: readonly number[], y: readonly number[]): boolean => x.every((v, i) => Math.abs(v - y[i]) <= EPS);
    const modeRows = RIG_BONE_INHERIT.map((mode) => {
      const built = buildChain([{ t: 0, v: mode }]);
      return {
        mode,
        refusal: built.refusal,
        m: built.result === null ? null : poseInheritChild(built.result.skeletonText, built.result.atlasText, 0.5).m,
      };
    });
    const show = (m: readonly number[] | null): string => (m === null ? '(none)' : `[${m.map((v) => v.toFixed(4)).join(', ')}]`);
    const modeProbes = [
      ...(normalM === null ? [`the chain with no inherit track did not compile: ${normal.refusal}`] : []),
      ...modeRows.flatMap((row) => {
        if (row.m === null) return [`mode ${row.mode} did not compile: ${row.refusal}`];
        const out: string[] = [];
        if (normalM !== null && (row.mode === 'normal') !== same(row.m, normalM)) {
          out.push(`${row.mode} poses ${show(row.m)} and the setup-mode pose is ${show(normalM)} — only normal may equal it`);
        }
        const form = closedForm[row.mode];
        if (form === undefined) out.push(`mode ${row.mode} has no closed form here to be measured against`);
        else if (!same(row.m, form.m)) out.push(`${row.mode} poses ${show(row.m)}; ${form.says} is ${show(form.m)}`);
        return out;
      }),
    ];
    const modeHeld = modeProbes.length === 0;
    say(
      'GM09_EACH_KEYED_MODE_CHANGES_THE_WORLD_TRANSFORM_THE_WAY_THE_MODE_SAYS',
      modeHeld,
      probeDetail(
        modeHeld,
        modeProbes,
        `the child at t=0.5 under each keyed mode, parent at ${INHERIT_CHAIN.parentRotation}° scaled ` +
          `${INHERIT_CHAIN.parentScaleX}x${INHERIT_CHAIN.parentScaleY}: ` +
          modeRows.map((row) => `${row.mode} ${show(row.m)} = ${closedForm[row.mode]?.says ?? '?'}`).join('; ') +
          ` — setup-mode pose ${show(normalM)}`,
        (count) => `${count} mode(s) that did not pose what they say:`,
      ),
      'the card asked for the world transform to change "the way the mode says, measured through ' +
        '`updateWorldTransform`, not asserted" — so each mode is compared with the setup-mode pose AND with a ' +
        'closed form over the chain\'s own numbers: only `normal` may equal the setup pose, and each mode is the ' +
        'part of the parent\'s world it keeps. The parent is scaled UNEVENLY on purpose — a first draft of this ' +
        'control expected `noRotationOrReflection` to point where the child does, and the runtime measured 14.73° ' +
        'rather than 10°, because a non-uniform scale kept turns the axis it scales',
    );

    // GM10 — no key, no change: the setup mode is the child's for the whole
    // animation and the file carries no `inherit` timeline at all; and a keyed
    // child rests in its OWN setup mode before the first key, not in normal.
    const restingDirs = writeProbeRig(inheritChainRig('noRotationOrReflection'));
    const unkeyed = buildChain(null, restingDirs);
    const keyedLater = buildChain([{ t: 0.5, v: 'noScale' }], restingDirs);
    const inheritTimelinesIn = (text: string): number =>
      Object.values((JSON.parse(text) as { animations?: Record<string, { bones?: Record<string, Record<string, unknown>> }> }).animations ?? {})
        .flatMap((anim) => Object.values(anim.bones ?? {}))
        .filter((timelines) => 'inherit' in timelines).length;
    const unkeyedResult = unkeyed.result;
    const unkeyedModes = unkeyedResult === null ? [] : SAMPLES.map((t) => poseInheritChild(unkeyedResult.skeletonText, unkeyedResult.atlasText, t).mode);
    const unkeyedTimelines = unkeyedResult === null ? null : inheritTimelinesIn(unkeyedResult.skeletonText);
    const before = keyedLater.result === null ? null : poseInheritChild(keyedLater.result.skeletonText, keyedLater.result.atlasText, 0.25).mode;
    const after = keyedLater.result === null ? null : poseInheritChild(keyedLater.result.skeletonText, keyedLater.result.atlasText, 0.75).mode;
    const restingProbes = [
      ...(unkeyedResult === null ? [`the resting chain did not compile: ${unkeyed.refusal}`] : []),
      ...(keyedLater.result === null ? [`the resting chain with one key did not compile: ${keyedLater.refusal}`] : []),
      ...(unkeyedTimelines === null || unkeyedTimelines === 0 ? [] : [`the file with no inherit track carries ${unkeyedTimelines} inherit timeline(s)`]),
      ...unkeyedModes.flatMap((mode, i) =>
        mode === 'noRotationOrReflection' ? [] : [`with no key the child poses ${mode} at t=${SAMPLES[i]}, not its setup noRotationOrReflection`],
      ),
      ...(before === null || before === 'noRotationOrReflection' ? [] : [`before its first key the keyed child poses ${before}, not its setup noRotationOrReflection`]),
      ...(after === null || after === 'noScale' ? [] : [`after its key the keyed child poses ${after}, not noScale`]),
    ];
    const restingHeld = restingProbes.length === 0;
    say(
      'GM10_WITH_NO_KEY_THE_SETUP_MODE_HOLDS_AND_BEFORE_THE_FIRST_KEY_IT_IS_THE_SETUP_MODE_AND_NOT_NORMAL',
      restingHeld,
      probeDetail(
        restingHeld,
        restingProbes,
        `a child resting in noRotationOrReflection: with no inherit track the file carries ${unkeyedTimelines ?? '-'} ` +
          `inherit timeline(s) and poses [${unkeyedModes.join(', ')}] over t=${SAMPLES.join('/')}; keyed noScale at 0.5 ` +
          `it poses ${before} at 0.25 and ${after} at 0.75`,
        (count) => `${count} thing(s) the setup mode did not do:`,
      ),
      'the compiler never invents a value: no key must mean no timeline, and the runtime\'s "before the first ' +
        'frame" branch restores `bone.data.setupPose.inherit` — so a child resting in a non-normal mode is the ' +
        'case that separates the setup mode from the parser\'s default, which a normal-resting fixture cannot',
    );

    // GM11 — the key is written in the table's spelling and the format's shape,
    // and the gate passes it with A10 measured rather than skipped.
    const capital = buildChain([{ t: 0.5, v: 'NoScale' }]);
    const capitalResult = capital.result;
    const capitalKeys = capitalResult === null ? [] : emittedBoneKeys(capitalResult, 'swap', 'lower', 'inherit');
    const capitalGate =
      capitalResult === null
        ? null
        : validate({
            skeletonText: capitalResult.skeletonText,
            atlasText: capitalResult.atlasText,
            atlasDir: chainDirs.outDir,
            declaredDurations: capitalResult.declaredDurations,
            modelText: modelDocument(capitalResult.model, capitalResult.skeletonText, capitalResult.atlasText),
            reEmit: gateTextsOf(capitalResult),
            rig: capitalResult.rig,
            profile: 'spine',
          });
    const spellingProbes = [
      ...(capitalResult === null ? [`a key spelled NoScale did not compile: ${capital.refusal}`] : []),
      ...(JSON.stringify(capitalKeys) === JSON.stringify([{ time: 0.5, inherit: 'noScale' }])
        ? []
        : [`the emitted timeline is ${JSON.stringify(capitalKeys)}, not one { time, inherit: "noScale" } key`]),
      ...(capitalGate === null ? [] : capitalGate.failures.map((f) => `the gate refused it: ${f.assertion}: ${f.detail}`)),
      ...(capitalGate === null || capitalGate.passed.includes('A10_NO_NAN_AFTER_STEPPING') ? [] : ['A10 is not among the rules that ran and held']),
    ];
    const spellingHeld = spellingProbes.length === 0;
    say(
      'GM11_A_KEY_IS_WRITTEN_IN_THE_TABLES_SPELLING_AND_THE_FORMATS_SHAPE_AND_GATES_GREEN',
      spellingHeld,
      probeDetail(
        spellingHeld,
        spellingProbes,
        `a key spelled NoScale emits ${JSON.stringify(capitalKeys)}; the gate reports ${capitalGate?.failures.length ?? '-'} ` +
          `failure(s), A10 among the ${capitalGate?.passed.length ?? '-'} rule(s) that held`,
        (count) => `${count} thing(s) the emitted key did not do:`,
      ),
      'the runtime also reads `NoScale`, so refusing it would refuse a spelling that works; writing it verbatim ' +
        'would make the file depend on the one letter the lookup folds. The resolver\'s spelling is the editor\'s, ' +
        'which is also what keeps `ingest` → `build` byte-identical on an export (`IG63`)',
    );
  }

  // --- GM12: `"narrowing": false` on `derive` (`yaw` and `pitch`, issue #1584) ---
  {
    const rad = (DEG * Math.PI) / 180;
    const wantYawNoNarrow = MEMBER_BONES.map((b) => f32(round6(-(b.depth - MEMBER_R) * Math.sin(rad))));
    const wantPitchNoNarrow = MEMBER_BONES.map((b) => f32(round6(-b.depth * Math.sin(rad))));
    const depthMap = Object.fromEntries(MEMBER_BONES.map((b) => [b.name, b.depth]));
    const yawNoNarrow = build(
      memberMotion([
        {
          group: 'features',
          property: 'translatex',
          keys: [
            { t: 0, v: [0] },
            { t: 0.5, derive: { kind: 'yaw', degrees: DEG, carried: MEMBER_R, narrowing: false, depth: depthMap } },
            { t: 1, v: [0] },
          ],
        },
      ]),
    );
    const pitchNoNarrow = build(
      memberMotion([
        {
          group: 'features',
          property: 'translatey',
          keys: [
            { t: 0, v: [0] },
            { t: 0.5, derive: { kind: 'pitch', degrees: DEG, narrowing: false, depth: depthMap } },
            { t: 1, v: [0] },
          ],
        },
      ]),
    );
    const yawMeta = yawNoNarrow.trackDerivations[0]?.model;
    const pitchMeta = pitchNoNarrow.trackDerivations[0]?.model;
    const yawModelValues = yawMeta?.members.map((m) => m.value) ?? [];
    const pitchModelValues = pitchMeta?.members.map((m) => m.value) ?? [];
    // Planted mutant: keeping `u·(cos t − 1)` while claiming `"narrowing": false` (`gotShift` vs `yawModelValues`).
    const mutantMemberDiffs = MEMBER_BONES.filter((b) => b.x !== 0).map((b) => Math.abs((gotShift[MEMBER_BONES.indexOf(b)] ?? NaN) - (yawModelValues[MEMBER_BONES.indexOf(b)] ?? NaN)));
    const minMutantDiff = Math.min(...mutantMemberDiffs);
    const narrowingOnScaleX = refusal(
      dirs,
      memberMotion([{ group: 'features', property: 'scalex', keys: [{ t: 0, v: [1] }, { t: 0.5, derive: { kind: 'yaw', degrees: DEG, narrowing: false, depth: depthMap } }] }]),
    );
    const narrowingOnScaleY = refusal(
      dirs,
      memberMotion([{ group: 'features', property: 'scaley', keys: [{ t: 0, v: [1] }, { t: 0.5, derive: { kind: 'pitch', degrees: DEG, narrowing: false, depth: depthMap } }] }]),
    );
    const narrowingNonBool = refusal(
      dirs,
      memberMotion([{ group: 'features', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, derive: { kind: 'yaw', degrees: DEG, narrowing: 'no', depth: depthMap } }] }]),
    );
    const gm12Probes: string[] = [
      ...(JSON.stringify(yawModelValues) === JSON.stringify(wantYawNoNarrow)
        ? []
        : [`yaw narrowing=false derived ${JSON.stringify(yawModelValues)}, wanted ${JSON.stringify(wantYawNoNarrow)}`]),
      ...(JSON.stringify(pitchModelValues) === JSON.stringify(wantPitchNoNarrow)
        ? []
        : [`pitch narrowing=false derived ${JSON.stringify(pitchModelValues)}, wanted ${JSON.stringify(wantPitchNoNarrow)}`]),
      ...(yawMeta?.formula === 'dx = −(depth − carried)·sin t' && yawMeta.stated.includes('narrowing=false')
        ? []
        : [`trackDerivations[0] reported formula=${yawMeta?.formula} stated=${yawMeta?.stated}`]),
      ...(minMutantDiff > 0.1
        ? []
        : [`planted mutant keeping x·(cos t − 1) differed by at least ${minMutantDiff} across off-axis members`]),
      ...(narrowingOnScaleX !== null && /IS the foreshortening — its whole output/.test(narrowingOnScaleX)
        ? []
        : [`narrowing on scalex refusal was ${JSON.stringify(narrowingOnScaleX)}`]),
      ...(narrowingOnScaleY !== null && /IS the foreshortening — its whole output/.test(narrowingOnScaleY)
        ? []
        : [`narrowing on scaley refusal was ${JSON.stringify(narrowingOnScaleY)}`]),
      ...(narrowingNonBool !== null && /narrowing.*a boolean \(true or false\)/.test(narrowingNonBool)
        ? []
        : [`non-boolean narrowing refusal was ${JSON.stringify(narrowingNonBool)}`]),
    ];
    const gm12Held = gm12Probes.length === 0;
    say(
      'GM12_NARROWING_FALSE_DERIVES_PURE_DEPTH_PARALLAX_AND_REFUSES_FORESHORTEN_PROPERTIES',
      gm12Held,
      probeDetail(
        gm12Held,
        gm12Probes,
        `yaw narrowing=false derives [${yawModelValues.join(', ')}] (diff 0 from −(depth − carried)·sin t, formula "${yawMeta?.formula}"); ` +
          `pitch narrowing=false derives [${pitchModelValues.join(', ')}] (diff 0); the mutant keeping u·(cos t − 1) differs by >= ${minMutantDiff.toFixed(6)}; ` +
          `scalex, scaley and non-boolean narrowing refused`,
      ),
      'issue #1584: a bone track\'s `"derive"` with `"narrowing": false` drops `u·(cos t − 1)` on `translatex`/`translatey`, ' +
        'and refuses `"narrowing"` on `scalex`/`scaley` because foreshortening IS the narrowing term',
    );
  }

  return bad;
}

export { runGroupMemberSuite };
