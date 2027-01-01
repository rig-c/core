import { readModel, underNoSkin } from '../../src/core/index.ts';
import { openTrack } from '../../src/core/track.ts';
import { compileRuntime, RuntimeInputError, RuntimePose } from '../../src/runtime/index.ts';
import { probeModel } from '../runtime_poser_cases.ts';
import { mismatch } from './pose-diff.ts';
import { key, steps, type Say } from './shared.ts';

function scopedPhysicsProbe(): string {
  return probeModel({
    bones: [
      { name: 'root', rotation: 5 },
      { name: 'a', parent: 'root', x: 10, y: 2, length: 18 },
      { name: 'b', parent: 'root', x: -12, y: 4, length: 22 },
      { name: 'c', parent: 'root', x: 0, y: 15, length: 16 },
      { name: 'target', parent: 'root', x: 14, y: 18 },
    ],
    constraints: [
      { kind: 'ik', name: 'onlyIk', bones: ['c'], target: 'target', mix: 0.25 },
      { kind: 'ik', name: 'shared', bones: ['c'], target: 'target', mix: 0.15 },
      { kind: 'physics', name: 'pa', bone: 'a', x: 0.8, y: 0.7, rotate: 0.6, scaleX: 0.4, shearX: 0.3, fps: 60, mass: 1.8, wind: 0.2, gravity: 0.8, mix: 1 },
      { kind: 'physics', name: 'pb', bone: 'b', x: 0.75, y: 0.65, rotate: 0.55, scaleX: 0.35, shearX: 0.25, fps: 60, mass: 2.1, wind: -0.3, gravity: 1.1, mix: 0.9 },
      { kind: 'physics', name: 'shared', bone: 'c', x: 0.6, y: 0.5, rotate: 0.7, scaleX: 0.3, shearX: 0.2, fps: 60, mass: 1.4, wind: 0.1, gravity: 0.5, mix: 0.85 },
    ],
    animations: [
      {
        name: 'sway',
        duration: 1,
        bones: [{ name: 'root', timelines: [{ name: 'rotate', keys: key(0, 20) }] }],
      },
    ],
  });
}

  // --- RP32: physicsTranslate and physicsRotate scope match the oracle, plant turns RED, and invalid scopes fail atomically ---
export function scopedPhysicsCases(say: Say): void {
  const problems: string[] = [];
  const text = scopedPhysicsProbe();
  const doc = underNoSkin(readModel(text));
  const pose = new RuntimePose(compileRuntime(doc));
  const planted = new RuntimePose(compileRuntime(doc, {}, { ignorePhysicsScope: true }));
  pose.setAnimation('sway');
  pose.resetPhysics('animation');
  planted.setAnimation('sway');
  planted.resetPhysics('animation');
  const track = openTrack(doc, 'sway', { loop: true, reset: 'animation' });
  let diff = mismatch(pose, track.first);
  if (diff) problems.push(`first: ${diff}`);

  // Empty scope is a strict no-op; duplicate names in scope apply once, not twice, and leave unselected constraints untouched.
  const emptyPose = new RuntimePose(compileRuntime(doc));
  const singlePose = new RuntimePose(compileRuntime(doc));
  const dupPose = new RuntimePose(compileRuntime(doc));
  for (const p of [emptyPose, singlePose, dupPose]) {
    p.setAnimation('sway');
    p.resetPhysics('animation');
  }
  const baseB = [...singlePose.world.slice(2 * 6, 3 * 6)];
  emptyPose.physicsTranslate(99, -99, []);
  emptyPose.physicsRotate(15, -25, 45, []);
  emptyPose.step(steps[0]);
  const refPose = new RuntimePose(compileRuntime(doc));
  refPose.setAnimation('sway');
  refPose.resetPhysics('animation');
  refPose.step(steps[0]);
  if (emptyPose.world.some((v, idx) => !Object.is(v, refPose.world[idx]))) problems.push('empty scope mutated physics state');

  singlePose.physicsTranslate(4.5, -3.25, ['pa']);
  dupPose.physicsTranslate(4.5, -3.25, ['pa', 'pa']);
  singlePose.physicsRotate(2, 3, 18, ['pa']);
  dupPose.physicsRotate(2, 3, 18, ['pa', 'pa']);
  singlePose.step(steps[0]);
  dupPose.step(steps[0]);
  if (singlePose.world.some((v, idx) => !Object.is(v, dupPose.world[idx]))) problems.push('duplicate name in scope applied more than once');
  if (singlePose.world.slice(2 * 6, 3 * 6).some((v, idx) => !Object.is(v, refPose.world[2 * 6 + idx])) || baseB.length !== 6) {
    problems.push('scoped physicsTranslate/Rotate mutated unselected constraint pb');
  }

  // Negative control: ignorePhysicsScope moves unselected constraint pb when scope is ['pa'], turning bone b RED while bone a stays GREEN.
  const cleanScoped = new RuntimePose(compileRuntime(doc));
  cleanScoped.setAnimation('sway');
  cleanScoped.resetPhysics('animation');
  planted.physicsTranslate(4.5, -3.25, ['pa']);
  planted.physicsRotate(2, 3, 18, ['pa']);
  cleanScoped.physicsTranslate(4.5, -3.25, ['pa']);
  cleanScoped.physicsRotate(2, 3, 18, ['pa']);
  const plantTrack = openTrack(doc, 'sway', { loop: true, reset: 'animation' });
  plantTrack.physicsTranslate(4.5, -3.25, ['pa']);
  plantTrack.physicsRotate(2, 3, 18, ['pa']);
  planted.step(steps[0]);
  cleanScoped.step(steps[0]);
  const plantRaw = plantTrack.step(steps[0]);
  if (mismatch(cleanScoped, plantRaw) !== null) problems.push(`unplanted ['pa'] scope differed: ${mismatch(cleanScoped, plantRaw)}`);
  const plantDiff = mismatch(planted, plantRaw);
  if (plantDiff === null || !plantDiff.includes('bone b')) problems.push(`ignorePhysicsScope plant read ${plantDiff ?? 'IDENTICAL'} (expected bone b)`);

  let comparedCells = 0;
  const scopes: Array<readonly string[] | undefined> = [undefined, [], ['pa'], ['pb'], ['pa', 'pa'], ['shared'], ['pa', 'shared']];
  for (let i = 0; i < 120; i++) {
    const sc = scopes[i % scopes.length];
    if (i % 3 === 0) {
      pose.physicsTranslate(0.45 * ((i % 5) - 2), -0.35 * ((i % 3) - 1), sc);
      track.physicsTranslate(0.45 * ((i % 5) - 2), -0.35 * ((i % 3) - 1), sc);
    }
    if (i % 5 === 0) {
      pose.physicsRotate(2.5, -4.5, 11.25 * ((i % 4) - 1.5), sc);
      track.physicsRotate(2.5, -4.5, 11.25 * ((i % 4) - 1.5), sc);
    }
    const dt = steps[i];
    pose.step(dt);
    const raw = track.step(dt);
    diff = mismatch(pose, raw);
    comparedCells += raw.bones.length * 6;
    if (diff && problems.length < 5) problems.push(`step ${i} (scope=${JSON.stringify(sc)}): ${diff}`);
  }

  // Atomicity on invalid inputs: even when the first scope entry is valid ('pa') and the second is invalid, 'pa' is untouched.
  const invalidCalls: Array<[string, (p: RuntimePose) => void, string]> = [
    ['non-finite x', (p) => p.physicsTranslate(Number.NaN, 1, ['pa']), 'physicsTranslate: x and y must be finite'],
    ['non-finite degrees', (p) => p.physicsRotate(1, 2, Number.POSITIVE_INFINITY, ['pa']), 'physicsRotate: x, y and degrees must be finite'],
    ['non-array scope', (p) => p.physicsTranslate(1, 2, 'pa' as unknown as readonly string[]), 'not an array of physics constraint names'],
    ['non-string scope item', (p) => p.physicsRotate(1, 2, 15, ['pa', 7 as unknown as string]), 'scope name 7 is not a string'],
    ['unknown constraint after valid', (p) => p.physicsTranslate(5, 6, ['pa', 'nosuch']), 'no constraint "nosuch"'],
    ['non-physics constraint after valid', (p) => p.physicsRotate(5, 6, 20, ['pa', 'onlyIk']), 'constraint "onlyIk" is ik, not physics'],
  ];
  for (const [label, fn, expected] of invalidCalls) {
    try {
      fn(pose);
      problems.push(`${label}: did not throw`);
    } catch (err) {
      if (!(err instanceof RuntimeInputError) || !err.message.includes(expected)) problems.push(`${label}: threw ${String(err)}`);
    }
  }
  // Step both pose (after all 6 rejected calls) and track by one more frame: if any rejected call partially mutated 'pa', bone 'a' diverges now.
  pose.step(steps[0]);
  const afterInvalidRaw = track.step(steps[0]);
  const afterInvalidDiff = mismatch(pose, afterInvalidRaw);
  if (afterInvalidDiff !== null) problems.push(`rejected calls partially mutated state: ${afterInvalidDiff}`);
  say(
    'RP32_PHYSICS_TRANSLATE_AND_ROTATE_SCOPE_MATCH_ORACLE_AND_REFUSE_INVALID_SCOPES_ATOMICALLY',
    problems,
    `${comparedCells} bone cells by Object.is over 120 steps with interleaved undefined, [], ['pa'], ['pb'], duplicate ['pa','pa'], and homonymous ['shared'] (ik + physics) scopes; ignorePhysicsScope plant caught on bone b; ${invalidCalls.length} invalid calls refused atomically with 0 state mutations`,
  );
}
