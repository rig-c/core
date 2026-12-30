import { emittedBoneKeys } from '../../support/emitted-bone-keys.ts';
import { type reportCase, probeDetail } from '../../support/report.ts';
import { type CompileResult } from '../../../src/types.ts';
import { MEMBER_R, MEMBER_BONES, MEMBER_GROUP, memberMotion, memberShift, memberForeshorten, emittedMemberValues } from './fixture.ts';

export function checkProjection(DEG: number, build: (motion: Record<string, unknown>) => CompileResult, round6: (n: number) => number, say: (...args: Parameters<typeof reportCase>) => void): number[] {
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

  return gotShift;
}
