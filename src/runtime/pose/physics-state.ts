import type { CorePhysicsRecord } from '../../core/constraints_physics.ts';
import { channelValue, keyAt } from '../curves.ts';
import { RAD, RuntimeInputError, type RuntimeConstraint, type RuntimePhysicsTimeline } from '../model.ts';
import { resetPhysicsState, type PhysicsState } from '../physics.ts';

export function checkPhysicsPhase(call: 'apply' | 'setupPose', phase: unknown): void {
  if (phase !== 'none' && phase !== 'reset' && phase !== 'update') {
    throw new RuntimeInputError(`${call}: physics phase ${String(phase)} must be "none", "reset", or "update"`);
  }
}

export function advancedPhysicsTime(call: 'apply' | 'step', time: number, delta: number): number {
  const next = time + delta;
  if (!Number.isFinite(next)) {
    throw new RuntimeInputError(`${call}: physics time ${time} plus delta ${delta} is not finite`);
  }
  return next;
}

export function checkPhysicsScope(
  constraints: readonly RuntimeConstraint[], selected: Uint8Array, ignoreScope: boolean, scope: readonly string[] | undefined,
): Uint8Array | null {
  if (scope === undefined) return null;
  if (!Array.isArray(scope)) throw new RuntimeInputError(`physics movement scope is ${String(scope)}, not an array of physics constraint names`);
  selected.fill(0);
  const cs = constraints;
  for (let i = 0; i < scope.length; i++) {
    const name = scope[i];
    if (typeof name !== 'string') throw new RuntimeInputError(`physics movement scope name ${String(name)} is not a string`);
    let found: RuntimeConstraint | undefined;
    for (let k = 0; k < cs.length; k++) {
      if (cs[k].kind === 'physics' && cs[k].name === name) {
        found = cs[k];
        break;
      }
    }
    if (found === undefined) {
      for (let k = 0; k < cs.length; k++) {
        if (cs[k].name === name) {
          found = cs[k];
          break;
        }
      }
    }
    if (found === undefined) throw new RuntimeInputError(`physics movement scope: no constraint "${name}"; this document declares [${cs.map((c) => c.name).join(', ')}]`);
    if (found.kind !== 'physics') throw new RuntimeInputError(`physics movement scope: constraint "${name}" is ${found.kind}, not physics`);
    selected[found.index] = 1;
  }
  return ignoreScope ? null : selected;
}

export function translatePhysics(
  states: PhysicsState[], constraints: readonly RuntimeConstraint[], staged: Float64Array,
  x: number, y: number, selected: Uint8Array | null,
): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RuntimeInputError('physicsTranslate: x and y must be finite');
  movePhysics('physicsTranslate', states, constraints, staged, x, y, selected, 0, 0);
}

export function rotatePhysics(
  states: PhysicsState[], constraints: readonly RuntimeConstraint[], staged: Float64Array,
  x: number, y: number, degrees: number, selected: Uint8Array | null,
): void {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(degrees)) throw new RuntimeInputError('physicsRotate: x, y and degrees must be finite');
  const r = degrees * RAD;
  movePhysics('physicsRotate', states, constraints, staged, x, y, selected, Math.cos(r), Math.sin(r));
}

/** Stage every moved physics origin so an overflowing constraint cannot leave earlier ones moved. */
function movePhysics(
  call: 'physicsTranslate' | 'physicsRotate', states: PhysicsState[], constraints: readonly RuntimeConstraint[],
  staged: Float64Array, x: number, y: number, selected: Uint8Array | null, cos: number, sin: number,
): void {
  for (let k = 0; k < states.length; k++) {
    const c = constraints[k];
    if (c.kind !== 'physics' || !c.applied) continue;
    if (selected !== null && selected[k] === 0) continue;
    const s = states[k];
    let tx = x, ty = y;
    if (call === 'physicsRotate') {
      const dx = s.cx - x, dy = s.cy - y;
      tx = dx * cos - dy * sin - dx;
      ty = dx * sin + dy * cos - dy;
    }
    const ux = s.ux - tx, uy = s.uy - ty, cx = s.cx - tx, cy = s.cy - ty;
    if (!Number.isFinite(ux) || !Number.isFinite(uy) || !Number.isFinite(cx) || !Number.isFinite(cy)) {
      throw new RuntimeInputError(`${call}: constraint "${c.name}" would have non-finite origins (${ux}, ${uy}) and (${cx}, ${cy})`);
    }
    const i = k * 4;
    staged[i] = ux;
    staged[i + 1] = uy;
    staged[i + 2] = cx;
    staged[i + 3] = cy;
  }
  for (let k = 0; k < states.length; k++) {
    const c = constraints[k];
    if (c.kind !== 'physics' || !c.applied) continue;
    if (selected !== null && selected[k] === 0) continue;
    const s = states[k], i = k * 4;
    s.ux = staged[i];
    s.uy = staged[i + 1];
    s.cx = staged[i + 2];
    s.cy = staged[i + 3];
  }
}

export function setPhysicsEnvironment(
  target: Float64Array, env: { readonly wind: readonly [number, number]; readonly gravity: readonly [number, number] },
): void {
  const wind = env?.wind, gravity = env?.gravity;
  const windX = wind?.[0], windY = wind?.[1], gravityX = gravity?.[0], gravityY = gravity?.[1];
  if (!Number.isFinite(windX) || !Number.isFinite(windY) || !Number.isFinite(gravityX) || !Number.isFinite(gravityY)) {
    throw new RuntimeInputError('setEnvironment: wind and gravity must be finite');
  }
  target[0] = windX;
  target[1] = windY;
  target[2] = gravityX;
  target[3] = gravityY;
}

/** The per-pass values start at setup, before any slider writes. */
export function resetPhysicsValues(cs: readonly RuntimeConstraint[], records: (CorePhysicsRecord | null)[]): void {
  for (let k = 0; k < cs.length; k++) {
    const c = cs[k];
    if (c.kind !== 'physics') continue;
    const r = records[k]!;
    r.inertia = c.setup.inertia; r.strength = c.setup.strength; r.damping = c.setup.damping;
    r.massInverse = c.setup.massInverse; r.wind = c.setup.wind; r.gravity = c.setup.gravity; r.mix = c.setup.mix;
  }
}

export function physicsTimelines(
  timelines: readonly RuntimePhysicsTimeline[], cs: readonly RuntimeConstraint[], records: (CorePhysicsRecord | null)[],
  states: PhysicsState[], cursors: Int32Array, t: number, alpha: number, additive: boolean, setup: boolean,
  resetFrom: number | undefined, physicsTime: number,
): void {
  for (let q = 0; q < timelines.length; q++) {
    const tl = timelines[q];
    if (tl.kind === 'reset') {
      if (resetFrom === undefined) continue; // a slider applies at one value; no key is crossed
      let crossed = false;
      const last = resetFrom;
      for (let i = 0; i < tl.curve.keys; i++) {
        const time = tl.curve.times[i];
        if (t < last ? time > last || time <= t : time > last && time <= t) crossed = true;
      }
      if (crossed) for (let j = 0; j < tl.targets.length; j++) resetPhysicsState(states[tl.targets[j]], physicsTime);
      continue;
    }
    const i = keyAt(tl.curve, cursors, tl.cursor, t);
    if (i < 0) {
      // A track's before-first key restores setup even if an earlier global
      // timeline wrote this parameter. A slider's before-first key writes nothing.
      if (setup) for (let j = 0; j < tl.targets.length; j++) {
        const k = tl.targets[j], r = records[k]!;
        const original = (cs[k] as { setup: CorePhysicsRecord }).setup;
        if (tl.kind === 'mass') r.massInverse = original.massInverse;
        else r[tl.kind] = original[tl.kind];
      }
      continue;
    }
    const v = channelValue(tl.curve, i, 0, t);
    for (let j = 0; j < tl.targets.length; j++) {
      const k = tl.targets[j], r = records[k]!;
      const from = setup ? (cs[k] as { setup: CorePhysicsRecord }).setup : r;
      if (tl.kind === 'mass') {
        const mass = 1 / from.massInverse;
        r.massInverse = 1 / (mass + (v - mass) * alpha);
      } else {
        r[tl.kind] = additive && (tl.kind === 'wind' || tl.kind === 'gravity') ? r[tl.kind] + v * alpha : from[tl.kind] + (v - from[tl.kind]) * alpha;
      }
    }
  }
}
