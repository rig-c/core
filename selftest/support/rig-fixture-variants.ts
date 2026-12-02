/** A motion spec for the timeline rig, with whatever animation body is handed in. */
function timelineMotion(animation: Record<string, unknown>): Record<string, unknown> {
  return {
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    // Deliberately asymmetric: a symmetric ease is 0.5 at the midpoint whether the
    // bezier was written or not, so it cannot tell a curve from a straight line.
    easings: { lateBloom: [0.9, 0, 1, 0.35] },
    animations: { move: animation },
  };
}

/**
 * A physics constraint on a bone of its own, added to the two-slot probe rig.
 *
 * It drives `x` and `y` and sits on `tip` rather than on `block`, so the art
 * bone is not moved by two things at once.
 * Every tuning field is stated at the parser's own constraint default, which is
 * what makes the timelines below measurable: a property that came back at its
 * default would have come back at that number whether the timeline was read or
 * not, so the keys move each one AWAY from it.
 */
const PHYSICS_TIMELINE_RIG = {
  bones: [
    { name: 'root' },
    { name: 'block', parent: 'root', x: 0, y: 0, length: 12 },
    { name: 'tip', parent: 'block', x: 12, y: 0 },
  ],
  constraints: [
    {
      name: 'jiggle',
      type: 'physics',
      bone: 'tip',
      x: 1,
      y: 1,
      inertia: 0.5,
      strength: 100,
      damping: 0.85,
      mass: 1,
      wind: 0,
      gravity: 0,
      mix: 1,
    },
  ],
};

/**
 * The seven physics value timelines and the two values each one keys.
 *
 * ⚠️ Every `to` differs from both the constraint's setup value and the parser's
 * per-key default (0, or 1 for `mix`), so no control below can pass on a number
 * that was already there. `wind` and `gravity` start at 0 because that IS their
 * setup value and their end is what carries the claim.
 */
const PHYSICS_TRACK_KEYS: Array<[property: string, from: number, to: number]> = [
  ['inertia', 0.5, 0.15],
  ['strength', 100, 35],
  ['damping', 0.85, 0.45],
  ['mass', 1, 3],
  ['wind', 0, 24],
  ['gravity', 0, -40],
  ['mix', 1, 0.3],
];

/**
 * `PHYSICS_TIMELINE_RIG`'s constraint three times over, on three bones, with
 * `strengthGlobal: true` on the ones named in `globalOn` — the shape the
 * timeline that names no constraint is about (issue #726): it drives the
 * constraints declaring the keyed property global and must leave the rest
 * alone, so a fixture needs both kinds side by side.
 */
const THREE_TIPS = ['jiggle', 'jiggle_b', 'jiggle_c'] as const;

function threeTipsRig(globalOn: readonly string[]): Record<string, unknown> {
  return {
    bones: [
      ...PHYSICS_TIMELINE_RIG.bones,
      { name: 'tip_b', parent: 'block', x: 6, y: 0 },
      { name: 'tip_c', parent: 'block', x: 3, y: 0 },
    ],
    constraints: THREE_TIPS.map((name, i) => ({
      ...PHYSICS_TIMELINE_RIG.constraints[0],
      name,
      bone: ['tip', 'tip_b', 'tip_c'][i],
      ...(globalOn.includes(name) ? { strengthGlobal: true } : {}),
    })),
  };
}

/**
 * One animation keying `strength` from its setup value to `PHYSICS_TRACK_KEYS`'
 * `to` on the physics target `target`, plus `extra` tracks.
 */
function threeTipsMotion(target: string, extra: unknown[] = []): Record<string, unknown> {
  const [, from, to] = PHYSICS_TRACK_KEYS.find(([property]) => property === 'strength')!;
  return {
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {
      jig: {
        duration: 1,
        loop: false,
        tracks: [{ physics: target, property: 'strength', keys: [{ t: 0, v: [from] }, { t: 1, v: [to] }] }, ...extra],
      },
    },
  };
}

// ---------------------------------------------------------------------------
// path constraints, sliders, and per-skin member lists
// ---------------------------------------------------------------------------
//
// ⭐ The last three expressiveness gaps in the rig spec (issues #2 and #7), and
// all three are checked the same way: by reading a NUMBER back off a posed
// skeleton. "It parses" is the failure mode this suite is designed against,
// because every one of these features has a way to load perfectly and do
// nothing:
//
//   * a path constraint whose slot shows no path attachment — `update()` returns
//     on the first line and the mixes in the file are a lie;
//   * a `lengths` array that disagrees with the vertices — invisible until
//     `constantSpeed` is false, and then it rescales the whole traversal;
//   * a slider whose animation is never applied, or applied at NaN;
//   * a per-skin `bones`/constraint list without `skin: true` on the member,
//     which changes nothing at all.
//
// So the geometry here is chosen to make the arithmetic exact rather than
// approximate. The path is a straight line whose Bezier handles are evenly
// spaced, which makes the curve parameter equal the arc-length parameter: the
// knots sit at x = 0, 90, 180, the path is 180 long, and a bone at position p
// (Percent) must land at exactly `180 * p`. A tolerance would hide a systematic
// error of a few percent; an exact number cannot.
/**
 * The straight, 180-long track `PATH_RIG` rides — named rather than inlined so a
 * second rig can carry the SAME curve (issue #696's mixed-target control), and
 * so the two cannot drift into two curves with one set of figures.
 */
const PATH_TRACK = {
  type: 'path',
  vertexCount: 9,
  // Nine points: the first and last are the end knots' outer handles
  // and no curve uses them, which is why an open path of K curves
  // carries 3(K + 1) of them rather than 3K + 1.
  vertices: [-30, 0, 0, 0, 30, 0, 60, 0, 90, 0, 120, 0, 150, 0, 180, 0, 210, 0],
};

/** The path constraint that rides it, and the bone name it expects (`rider`). */
const PATH_RIDE_CONSTRAINT = {
  name: 'ride',
  type: 'path',
  bones: ['rider'],
  slot: 'track',
  positionMode: 'percent',
  spacingMode: 'percent',
  rotateMode: 'tangent',
  position: 0.25,
};

const PATH_RIG = {
  bones: [
    { name: 'root' },
    { name: 'rider', parent: 'root', x: 0, y: 0, length: 20 },
    // The slider's dial and the bone its animation moves. Both hang off the root
    // so that neither is touched by the path constraint.
    { name: 'knob', parent: 'root', x: 0, y: 60 },
    { name: 'flag', parent: 'root', x: 40, y: 60, length: 20 },
    // The per-skin pair: a bone that only exists under one skin, and the IK
    // constraint that poses it there.
    { name: 'pauldron', parent: 'root', x: -40, y: 0, length: 10, skin: true },
    { name: 'pauldron-target', parent: 'root', x: -40, y: 20 },
  ],
  slots: [
    { name: 'track', bone: 'root', attachment: 'track' },
    { name: 'block', bone: 'rider', attachment: 'block' },
  ],
  skins: {
    default: {
      attachments: {
        track: { track: PATH_TRACK },
        block: { block: { image: 'block.png' } },
      },
    },
    // A skin with no attachments at all: everything it does, it does by
    // activating members. Emitting it is what makes the lists reachable.
    armoured: { bones: ['pauldron'], ik: ['pauldron-ik'] },
  },
  constraints: [
    PATH_RIDE_CONSTRAINT,
    // 1/90 per degree, so 90° of dial is one second of animation.
    { name: 'dial', type: 'slider', animation: 'dial-pose', bone: 'knob', property: 'rotate', scale: 0.011111 },
    { name: 'pauldron-ik', type: 'ik', bones: ['pauldron'], target: 'pauldron-target', mix: 1, skin: true },
  ],
};

/** The animation the slider applies, plus whatever `move` is handed. */
function pathMotion(move: Record<string, unknown>): Record<string, unknown> {
  return {
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {
      'dial-pose': {
        duration: 1,
        loop: false,
        tracks: [{ bone: 'flag', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [90] }] }],
      },
      move,
    },
  };
}

/** The `move` animation the round-trip cases below all read. */
const PATH_MOVE = {
  duration: 1,
  loop: false,
  tracks: [
    // The physics shape: a target, a property, one key list (issue #2's comment).
    { path: 'ride', property: 'position', keys: [{ t: 0, v: [0] }, { t: 1, v: [0.5] }] },
    { bone: 'knob', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [90] }] },
  ],
};

/** An open path of three curves, in the 3(K + 1) point encoding. */
const PATH_LENGTH_OPEN_VERTICES = [
  -80, 0, 0, 0, 80, 160, 240, 160, 320, 0, 400, -160,
  560, -160, 640, 0, 720, 160, 880, 160, 960, 0, 1040, 0,
];

/**
 * A two-bone chain for the bone `inherit` track (issue #733): the parent turned
 * and scaled unevenly, so the five modes pose the child five different ways
 * rather than agreeing by accident. The numbers are chosen, not measured — the
 * controls derive what each mode must give from these and nothing else.
 */
const INHERIT_CHAIN = { parentRotation: 30, parentScaleX: 2, parentScaleY: 1.5, childX: 20, childRotation: 10 } as const;

const INHERIT_CHAIN_DURATION = 1.25;

/** The chain as a rig spec, the child resting in `childInherit` when one is given. */
function inheritChainRig(childInherit?: string): Record<string, unknown> {
  return {
    bones: [
      { name: 'root' },
      {
        name: 'upper',
        parent: 'root',
        rotation: INHERIT_CHAIN.parentRotation,
        scaleX: INHERIT_CHAIN.parentScaleX,
        scaleY: INHERIT_CHAIN.parentScaleY,
        length: 20,
      },
      {
        name: 'lower',
        parent: 'upper',
        x: INHERIT_CHAIN.childX,
        rotation: INHERIT_CHAIN.childRotation,
        length: 10,
        ...(childInherit === undefined ? {} : { inherit: childInherit }),
      },
    ],
    slots: [{ name: 'block', bone: 'lower', attachment: 'block' }],
    skins: { default: { block: { block: { image: 'block.png' } } } },
  };
}

/** One animation over the chain: a held rotate on the parent, and the child's `inherit` keys when there are any. */
function inheritChainMotion(keys: unknown[] | null): Record<string, unknown> {
  return {
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: { soft: [0.42, 0, 0.58, 1] },
    animations: {
      swap: {
        duration: INHERIT_CHAIN_DURATION,
        loop: false,
        tracks: [
          { bone: 'upper', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: INHERIT_CHAIN_DURATION, v: [0] }] },
          ...(keys === null ? [] : [{ bone: 'lower', property: 'inherit', keys }]),
        ],
      },
    },
  };
}

export { timelineMotion, PHYSICS_TIMELINE_RIG, PHYSICS_TRACK_KEYS, THREE_TIPS, threeTipsRig, threeTipsMotion, PATH_TRACK, PATH_RIDE_CONSTRAINT, PATH_RIG, pathMotion, PATH_MOVE, PATH_LENGTH_OPEN_VERTICES, INHERIT_CHAIN, inheritChainRig, inheritChainMotion };
