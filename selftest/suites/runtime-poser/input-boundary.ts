import { readModel, underNoSkin } from '../../../src/core/index.ts';
import { RuntimeClipBuffer, RuntimeClipper } from '../../../src/runtime/clipping.ts';
import { compileCurve, keyAt } from '../../../src/runtime/curves.ts';
import { compileRuntime, RuntimeInputError, RuntimePose, type RuntimePoseOptions, W_X } from '../../../src/runtime/index.ts';
import { probeModel } from '../../../tools/runtime_poser_cases.ts';

type Say = (name: string, problems: string[], detail: string) => void;

function expectRefusal(faults: string[], run: () => unknown, message: string): void {
  try {
    run();
    faults.push(`accepted input expected to refuse with ${message}`);
  } catch (error) {
    if (!(error instanceof RuntimeInputError) || !error.message.includes(message)) faults.push(`expected ${message}, got ${String(error)}`);
  }
}

export function runtimePoseInputCases(say: Say): void {
  const model = compileRuntime(underNoSkin(readModel(probeModel({
    bones: [{ name: 'root', x: 2 }],
    animations: [
      { name: '__proto__', bones: [{ name: 'root', timelines: [{ name: 'translatex', keys: [{ time: 0, value: 3 }, { time: 1, value: 4 }] }] }] },
      { name: 'constructor' },
    ],
  }))));
  const pose = new RuntimePose(model);
  pose.restore('__proto__', 0.5, 0.5);
  pose.apply(0.5, 'update', 1);
  const phaseFaults: string[] = [];
  const badPhase = 'constructor' as unknown as Parameters<RuntimePose['apply']>[1];
  const badTarget = '__proto__' as unknown as Parameters<RuntimePose['resetPhysics']>[0];
  expectRefusal(phaseFaults, () => pose.apply(0, badPhase, 2), 'apply: physics phase constructor');
  expectRefusal(phaseFaults, () => pose.setupPose(badPhase), 'setupPose: physics phase constructor');
  expectRefusal(phaseFaults, () => pose.resetPhysics(badTarget), 'resetPhysics: target __proto__');
  if (pose.trackTime !== 0.5 || pose.time !== 0.5 || pose.physicsTime !== 1 || pose.world[W_X] !== 5.5) {
    phaseFaults.push('a refused phase or reset target changed the active pose');
  }
  try {
    pose.step(0);
    if (pose.world[W_X] !== 5.5) phaseFaults.push('a refused setup changed the selected animation');
  } catch (error) {
    phaseFaults.push(`the selected animation would not step after refusal: ${String(error)}`);
  }
  pose.setupPose('none');
  expectRefusal(phaseFaults, () => pose.resetPhysics(), 'apply: no animation is set (setAnimation first)');
  if (pose.physicsTime !== 1) phaseFaults.push('a refused animation reset cleared the physics clock');
  pose.setAnimation('constructor');
  pose.apply(-1);
  if (pose.world[W_X] !== 2 || pose.time !== -1) phaseFaults.push('a valid constructor animation name or negative seek was lost');
  say('RP73_RUNTIME_REFUSES_UNKNOWN_PHYSICS_PHASE_OR_RESET_TARGET', phaseFaults,
    'unknown phases and reset targets are named before changing the pose; actual animations named __proto__ and constructor remain playable');

  const clockFaults: string[] = [];
  const max = Number.MAX_VALUE;
  pose.setAnimation('constructor'); // No keys and duration zero, so wrapping would hide an infinite track clock.
  pose.restore('constructor', max, 0);
  expectRefusal(clockFaults, () => pose.step(max), 'step: track time');
  if (pose.trackTime !== max || pose.time !== 0 || pose.physicsTime !== 0) clockFaults.push('a refused step changed the zero-duration pose clocks');
  pose.step(0);
  pose.apply(0, 'update', max);
  expectRefusal(clockFaults, () => pose.apply(1, 'update', max), 'apply: physics time');
  if (pose.physicsTime !== max || pose.time !== 0) clockFaults.push('a refused apply advanced a clock');
  const custom = new RuntimePose(model, { clock: () => max });
  custom.setAnimation('__proto__');
  custom.apply(0, 'update', max);
  expectRefusal(clockFaults, () => custom.step(0.5), 'step: physics time');
  if (custom.trackTime !== 0 || custom.physicsTime !== max || custom.time !== 0) clockFaults.push('a refused physics step advanced a clock');
  expectRefusal(clockFaults, () => new RuntimePose(model, { clock: 3 as unknown as (dt: number) => number }), 'RuntimePose: clock must be a function');
  for (const options of [null, 1, []]) {
    expectRefusal(clockFaults, () => new RuntimePose(model, options as unknown as RuntimePoseOptions), 'RuntimePose: options must be an object');
  }
  say('RP74_RUNTIME_REFUSES_NONFINITE_ACCUMULATED_CLOCKS', clockFaults,
    'finite operands can overflow either running clock; direct apply, zero-duration track step and a custom physics clock each report the source');

  const envFaults: string[] = [];
  type Environment = Parameters<RuntimePose['setEnvironment']>[0];
  const envError = 'setEnvironment: wind and gravity must be finite';
  for (const malformed of [null, { wind: [1, 0] }, { wind: [, 0], gravity: [0, 1] }, { wind: [NaN, 0], gravity: [0, 1] }]) {
    expectRefusal(envFaults, () => pose.setEnvironment(malformed as unknown as Environment), envError);
  }
  let reads = 0;
  const wind: readonly [number, number] = [0, 0];
  const getter = { get wind() { return ++reads === 1 ? wind : [Infinity, Infinity] as const; }, gravity: [0, 1] as const };
  try {
    pose.setEnvironment(getter);
  } catch (error) {
    envFaults.push(`refused the first finite environment snapshot: ${String(error)}`);
  }
  if (reads !== 1) envFaults.push(`validated one wind vector but read it ${reads} times`);
  say('RP75_RUNTIME_VALIDATES_THE_ENVIRONMENT_IT_STORES', envFaults,
    'missing and sparse vectors and NaN are named; a vector getter is read once so validation and storage use the same values');

  const springs = compileRuntime(underNoSkin(readModel(probeModel({
    bones: [{ name: 'root' }, { name: 'left', parent: 'root' }, { name: 'right', parent: 'root', x: 2 }],
    constraints: [
      { kind: 'physics', name: '__proto__', bone: 'left', x: 1, y: 1, fps: 60 },
      { kind: 'physics', name: 'constructor', bone: 'right', x: 1, y: 1, fps: 60 },
    ],
    animations: [{ name: 'hold' }],
  }))));
  const moving = new RuntimePose(springs), witness = new RuntimePose(springs);
  for (const p of [moving, witness]) {
    p.setAnimation('hold');
    p.step(0);
  }
  moving.physicsTranslate(max, 0, ['constructor', 'constructor']);
  witness.physicsTranslate(max, 0, ['constructor']);
  const movementFaults: string[] = [];
  expectRefusal(movementFaults, () => moving.physicsTranslate(max, 0), 'physicsTranslate: constraint "constructor" would have non-finite origins');
  expectRefusal(movementFaults, () => moving.physicsRotate(max, max, 180, ['__proto__']), 'physicsRotate: constraint "__proto__" would have non-finite origins');
  for (const p of [moving, witness]) {
    p.physicsRotate(0, 0, 0);
    p.step(0.025);
  }
  if (!moving.world.every((value, i) => Number.isFinite(value) && Object.is(value, witness.world[i]))) {
    movementFaults.push('a refused movement changed a spring or made its next frame non-finite');
  }
  say('RP76_RUNTIME_REFUSES_PHYSICS_ORIGIN_OVERFLOW_ATOMICALLY', movementFaults,
    'finite movement operands overflow a later translated origin and a scoped rotated origin; both springs match a witness after refusal and a zero rotation');

  const coldModel = compileRuntime(underNoSkin(readModel(probeModel({
    bones: [{ name: 'root', x: 7 }],
    constraints: [{ kind: 'physics', name: 'spring', bone: 'root', x: 1, fps: 60 }],
    events: [{ name: 'zero' }],
    animations: [{
      name: 'walk', duration: 1, events: [{ time: 0, name: 'zero' }],
      bones: [{ name: 'root', timelines: [{ name: 'translatex', keys: [{ time: 0, value: 3 }, { time: 1, value: 8 }] }] }],
    }],
  }))));
  let reject = true;
  const cold = new RuntimePose(coldModel, { clock: dt => reject ? NaN : dt });
  const clean = new RuntimePose(coldModel);
  for (const p of [cold, clean]) {
    p.setupPose();
    p.setAnimation('walk');
  }
  const coldFaults: string[] = [];
  expectRefusal(coldFaults, () => cold.step(0.125), 'step: physics clock moved by NaN');
  if (cold.trackTime !== 0 || cold.time !== 0 || cold.physicsTime !== 0 ||
      cold.events.length !== 0 || !cold.world.every((value, i) => Object.is(value, clean.world[i]))) {
    coldFaults.push('a refused first step exposed the initial animation frame or delivered its time-zero event');
  }
  reject = false;
  cold.step(0.125);
  clean.step(0.125);
  if (cold.trackTime !== clean.trackTime || cold.time !== clean.time || cold.physicsTime !== clean.physicsTime ||
      !cold.world.every((value, i) => Object.is(value, clean.world[i])) ||
      clean.events.length !== 1 || cold.events.length !== 1 || cold.events[0] !== clean.events[0]) {
    coldFaults.push('retry after a refused first step differed from a clean first step');
  }
  say('RP77_RUNTIME_REFUSES_A_COLD_STEP_BEFORE_EXPOSING_ITS_RESET_FRAME', coldFaults,
    'a NaN clock result leaves setup world, all three clocks and the event list intact; the valid retry matches a clean first step and delivers the zero-time event once');

  const boundaryFaults: string[] = [];
  const clipper = new RuntimeClipper(4);
  clipper.prepare(new Float64Array([0, 0, 10, 0, 10, 10, 0, 10]), 0, 8, true, false);
  const clipOut = new RuntimeClipBuffer(4, 1);
  clipper.clip(new Float64Array([0, 0, 2, 0, 0, 2]), 0, new Int32Array(0), new Float64Array([0, 0, 1, 0, 0, 1]), clipOut);
  if (clipOut.clipped !== false || clipOut.triangleCount !== 0) {
    boundaryFaults.push(`empty inverse clip reported clipped=${clipOut.clipped}, triangles=${clipOut.triangleCount}`);
  }
  clipper.clip(new Float64Array([0, 0, 2, 0, 0, 2]), 0, new Int32Array([0, 1]), new Float64Array([0, 0, 1, 0, 0, 1]), clipOut);
  if (clipOut.triangleCount !== 0 || clipOut.clipped !== false) {
    boundaryFaults.push(`partial triangle index array produced triangles=${clipOut.triangleCount}, clipped=${clipOut.clipped}`);
  }
  const curve = compileCurve([
    { time: 0, values: [1], curve: 'linear', stated: { time: 0, values: [1] } },
    { time: 1, values: [2], curve: 'linear', stated: { time: 1, values: [2] } },
  ], 1);
  const cursors = new Int32Array([-5]);
  const key = keyAt(curve, cursors, 0, 0.5);
  if (key !== 0 || cursors[0] !== 0) {
    boundaryFaults.push(`keyAt with corrupted cursor -5 returned key=${key}, cursor=${cursors[0]}`);
  }
  say('RP78_RUNTIME_CLIPPING_PARITY_AND_CURSOR_LOWER_CLAMP', boundaryFaults,
    'empty inverse clip matches oracle clipped=false, incomplete triangle tuples are skipped, and keyAt recovers from cursor < -1');
}
