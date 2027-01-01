import { refusal, type ProbeDirs } from '../../support/probe-refusal.ts';
import { type reportCase } from '../../support/report.ts';
import { onModelGrid } from '../../../src/compile/keys-colour/number-grid.ts';
import { CompileError } from '../../../src/errors.ts';
import { evaluateTrackDerive } from '../../../src/trackgen.ts';
import { MEMBER_R, MEMBER_BONES, MEMBER_GROUP, memberMotion } from './fixture.ts';

export function checkMemberRefusals(dirs: ProbeDirs, DEG: number, say: (...args: Parameters<typeof reportCase>) => void): void {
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

  const scaleAtAxis = (degrees: number) => memberMotion([{
    bone: 'axis_a',
    property: 'scalex',
    keys: [{ t: 0, v: [1] }, { t: 1, derive: { kind: 'yaw', degrees, depth: 10 } }],
  }]);
  const collapsed = [90, 89.99999].map((degrees) => refusal(dirs, scaleAtAxis(degrees)));
  const positive = refusal(dirs, scaleAtAxis(89.99995));
  say(
    'GM13_DERIVED_FORESHORTENING_MUST_STAY_POSITIVE_ON_THE_EMITTED_GRID',
    collapsed.every((message) => message?.includes('gives member "axis_a" a positive scale') && message.includes('that rounds to 0')) && positive === null,
    `edge and near edge: ${JSON.stringify(collapsed)} | first positive grid step: ${JSON.stringify(positive)}`,
    'a positive double can still become a zero scale on the emitted grid, collapsing the member',
  );

  const prototypeDepth: Record<string, number> = Object.create({ constructor: 10 });
  Object.defineProperty(prototypeDepth, '__proto__', { value: 20, enumerable: true });
  const members = [{ name: 'constructor', at: 0 }, { name: '__proto__', at: 0 }];
  const evaluateDepths = (depth: Record<string, number>) =>
    evaluateTrackDerive({ kind: 'yaw', degrees: 30, depth }, 'translatex', members, onModelGrid, 'depth probe');
  let inherited: string | null = null;
  try {
    evaluateDepths(prototypeDepth);
  } catch (error) {
    if (!(error instanceof CompileError)) throw error;
    inherited = `${error.code}: ${error.message}`;
  }
  const own = evaluateDepths({ constructor: 10, ['__proto__']: 20 }).members;
  say(
    'GM14_DERIVED_DEPTHS_REQUIRE_OWN_KEYS_AND_KEEP_PROTOTYPE_NAMES',
    inherited?.startsWith('CE_TRACK_DEPTH_MEMBER_REQUIRED: depth probe: derive yaw states no depth for member "constructor" (it states: __proto__)') === true &&
      JSON.stringify(own.map(({ member, value }) => [member, value])) === '[["constructor",-5],["__proto__",-10]]',
    `inherited: ${JSON.stringify(inherited)} | own: ${JSON.stringify(own)}`,
    'every keyed member needs an authored depth, including members whose names also exist on ordinary objects',
  );
}
