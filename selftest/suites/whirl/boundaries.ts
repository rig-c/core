import { readModel, type CompiledDocument } from '../../../src/core/index.ts';
import { axisTurn, leverLines, leverReading, physicsBones, whirlLines, whirlReading } from '../../../src/whirl.ts';
import { probeDetail, reportCase } from '../../support/report.ts';

/** A model-only probe with no art, using names that shadow object prototype keys. */
function documentOf(animations: unknown[], skinRequired = false): CompiledDocument {
  return readModel(JSON.stringify({
    spec: 'rigc-compiled/1',
    referenceScale: 100,
    bones: [{ name: '__proto__', length: 50, skinRequired }],
    constraints: [{ kind: 'physics', name: 'constructor', bone: '__proto__', declaredIn: 'rig', scaleX: 1 }],
    animations,
    slots: [], skins: [], events: [], images: [], pageGrids: [], droppedStates: [], absentParts: [],
    meshBones: [], meshes: [], physics: [], deformTransforms: [], trackDerivations: [], rig: {},
    spine: { sha256: '0'.repeat(64) },
  }), 'the whirl boundary probe');
}

function animation(name: string, kind: string, keys: unknown[]) {
  return {
    name, duration: 0,
    bones: [{ name: '__proto__', timelines: [{ name: kind, keys }] }],
    slots: [],
    constraints: { ik: [], transform: [], path: [], physics: [], slider: [] },
    attachments: [],
    drawOrder: [],
    events: [],
  };
}

export function runWhirlBoundaries(): number {
  let bad = 0;
  {
    const probes: string[] = [];
    const collapsed = documentOf([animation('collapsed', 'scale', [{ time: 0, x: 0, y: 1 }])]);
    const lines = whirlLines(whirlReading(collapsed));
    const expected = `"collapsed": physics "constructor" (bone "__proto__") not read — its bone's world direction is not a number from step 1 (t=0.0167s)`;
    if (lines.length !== 1 || lines[0] !== expected) probes.push(`a zero x axis reads ${JSON.stringify(lines)}, expected ${JSON.stringify(expected)}`);
    for (const value of [NaN, Infinity, -Infinity]) {
      const turn = axisTurn({ a: value, c: 1 }, { a: 1, c: 1 });
      if (!Number.isNaN(turn)) probes.push(`axis x=${value} reads ${turn}°, expected undefined direction`);
    }
    for (const size of [1, 1e300, 1e-300]) {
      const turn = axisTurn({ a: size, c: size }, { a: size, c: -size });
      if (turn !== -90) probes.push(`axis scale ${size} reads ${turn}°, expected −90°`);
    }
    const ok = probes.length === 0;
    bad += reportCase(
      'WH05_A_WORLD_X_AXIS_WITHOUT_A_DIRECTION_PRINTS_NO_TURN_FIGURE',
      ok,
      probeDetail(ok, probes, 'a collapsed axis is unread from step 1, three non-finite axes give no angle, and the same perpendicular turn reads −90° at ordinary and extreme magnitudes'),
      'atan2 can give a finite angle for zero or infinite products even when an axis has no direction',
    );
  }
  {
    const probes: string[] = [];
    const finiteHuge = 100_000_000;
    const doc = documentOf([
      animation('overflow', 'rotate', [{ time: 4e38, value: 15 }]),
      animation('long', 'rotate', [{ time: finiteHuge, value: 15 }]),
      animation('constructor', 'rotate', [{ time: 0, value: 45 }]),
    ]);
    const expected = [
      "the walk's duration is Infinity seconds, expected a finite duration at or above 0",
      `the walk's duration of ${finiteHuge} seconds requires 6000000000 steps at 60 Hz, more than a step array can hold`,
    ];
    for (const [label, read] of [
      ['turn', () => whirlReading(doc)],
      ['lever', () => leverReading(doc, 0.5).animations],
    ] as const) {
      try {
        const rows = read();
        expected.forEach((why, i) => {
          const row = rows[i];
          if (row?.refused !== why || row.steps !== 0) probes.push(`${label} ${doc.animations[i].name}: read ${JSON.stringify(row)}, expected a zero-step refusal with ${JSON.stringify(why)}`);
        });
        if (rows.length !== 3 || rows[2].refused !== null || rows[2].steps !== 1) probes.push(`${label}: the final zero-duration animation did not take its required one step`);
      } catch (err) {
        probes.push(`${label} threw ${String(err)} before reporting the walks`);
      }
    }
    const ok = probes.length === 0;
    bad += reportCase(
      'WH06_AN_UNWALKABLE_DURATION_IS_NAMED_WITHOUT_STOPPING_THE_REPORT',
      ok,
      probeDetail(ok, probes, 'turn and lever each name a float32-overflowed duration and a finite duration needing six billion steps, then read the following animation in one step'),
      'an invalid raw step-array length used to throw out of both readings',
    );
  }
  {
    const probes: string[] = [];
    const animations = [animation('constructor', 'rotate', [{ time: 0, value: 45 }])];
    const inactive = documentOf(animations, true);
    const active = documentOf(animations);
    const why = 'its bone is inactive with no skin set, so the constraint does not step';
    const expected = `"constructor": physics "constructor" (bone "__proto__") not read — ${why}`;
    const turn = whirlLines(whirlReading(inactive));
    const lever = leverLines(leverReading(inactive, 0.5));
    if (turn.length !== 1 || turn[0] !== expected) probes.push(`inactive turn reads ${JSON.stringify(turn)}`);
    if (lever.length !== 1 || lever[0] !== expected) probes.push(`inactive lever reads ${JSON.stringify(lever)}`);
    const activeTurn = whirlReading(active)[0]?.turns[0];
    if (physicsBones(inactive)[0]?.steps !== false || physicsBones(active)[0]?.steps !== true || activeTurn?.degrees?.toFixed(2) !== '45.00' || activeTurn.step !== 1) {
      probes.push(`activation or the active 45° control disagrees: ${JSON.stringify({ inactive: physicsBones(inactive), active: physicsBones(active), activeTurn })}`);
    }
    const ok = probes.length === 0;
    bad += reportCase(
      'WH07_A_CONSTRAINT_ON_AN_INACTIVE_BONE_IS_UNREAD_BY_BOTH_WALKS',
      ok,
      probeDetail(ok, probes, 'both readings name the inactive bone; the same active bone turns 45°'),
      'a constraint can be eligible for the skin while its bone is inactive, in which case it does not step',
    );
  }
  return bad;
}
