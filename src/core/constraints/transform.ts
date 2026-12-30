import { DEG, RAD, type SolverRules, type SolverState, bone } from './frames.ts';
import type { CoreTransformRecord, TransformProperty } from './records.ts';
import { type CoreWorld, RUNTIME_PI } from '../world.ts';
import type { ModelBone } from '../../model.ts';

/** The source's value of `property` (the header's *transform*); a slider reads its dial through it with no offset. */
export function sourceValue(state: SolverState, c: Pick<CoreTransformRecord, 'source' | 'localSource' | 'offsets'>, property: TransformProperty): number {
  const s = bone(state, c.source);
  const o = c.offsets;
  if (c.localSource) {
    switch (property) {
      case 'rotate': return (s.rotation ?? 0) + o.rotate;
      case 'x': return (s.x ?? 0) + o.x;
      case 'y': return (s.y ?? 0) + o.y;
      case 'scaleX': return (s.scaleX ?? 1) + o.scaleX;
      case 'scaleY': return (s.scaleY ?? 1) + o.scaleY;
      case 'shearY': return (s.shearY ?? 0) + o.shearY;
    }
  }
  const w = state.world.get(c.source) as CoreWorld;
  switch (property) {
    case 'rotate': {
      // The offset is negated unless the determinant is above 0 — a collapsed source (determinant 0, issue #979) negates it too.
      const det = w.a * w.d - w.b * w.c;
      let r = Math.atan2(w.c, w.a) * DEG + ((state.rules.offsetNegatedAtZeroDet ? det > 0 : det >= 0) ? o.rotate : -o.rotate);
      if (r < 0) r += 360;
      return r;
    }
    case 'x': return w.a * o.x + w.b * o.y + w.worldX;
    case 'y': return w.c * o.x + w.d * o.y + w.worldY;
    case 'scaleX': return Math.sqrt(w.a * w.a + w.c * w.c) + o.scaleX;
    case 'scaleY': return Math.sqrt(w.b * w.b + w.d * w.d) + o.scaleY;
    case 'shearY': return (Math.atan2(w.d, w.b) - Math.atan2(w.c, w.a)) * DEG - 90 + o.shearY;
  }
}

function applyWorld(w: CoreWorld, property: TransformProperty, v: number, mix: number, additive: boolean, rules: Readonly<SolverRules>): void {
  switch (property) {
    case 'rotate': {
      // In radians, the change wrapped at the runtime's pi (issue #966): the degree form `wrap180(v − atan2·DEG)·mix·RAD` agrees on the grid and reads 1–2 ulp off on the corpus's `spineboy-pro` (202 findings of a raw compare, 113 of them bones, against 96 with this reading, the rest the two-bone ik below); this reading is exact on the row once those are fixed too.
      let r = additive ? v * RAD : v * RAD - Math.atan2(w.c, w.a);
      if (r > RUNTIME_PI) r -= 2 * RUNTIME_PI;
      else if (r < -RUNTIME_PI) r += 2 * RUNTIME_PI;
      r *= mix;
      const cos = Math.cos(r);
      const sin = Math.sin(r);
      const [a, b] = [w.a, w.b];
      w.a = cos * a - sin * w.c;
      w.b = cos * b - sin * w.d;
      w.c = sin * a + cos * w.c;
      w.d = sin * b + cos * w.d;
      return;
    }
    case 'x':
      w.worldX = additive ? w.worldX + v * mix : w.worldX + (v - w.worldX) * mix;
      return;
    case 'y':
      w.worldY = additive ? w.worldY + v * mix : w.worldY + (v - w.worldY) * mix;
      return;
    case 'scaleX':
    case 'scaleY': {
      const [p, q] = property === 'scaleX' ? (['a', 'c'] as const) : (['b', 'd'] as const);
      const s = Math.sqrt(w[p] * w[p] + w[q] * w[q]);
      if (s === 0) return;
      const k = additive ? 1 + (v - 1) * mix : 1 + ((v - s) * mix) / s;
      w[p] *= k;
      w[q] *= k;
      return;
    }
    case 'shearY': {
      const yAngle = Math.atan2(w.d, w.b);
      const xAngle = Math.atan2(w.c, w.a);
      // Additive (issue #966): the value is turned into radians with the right angle on, and the right angle taken off after — `(v + 90)·RAD − 90·RAD`, unwrapped — as the absolute form takes the columns' angle off the same sum; `v·RAD` read 35 of 132 of the transform population's additive world-shear probes last-bit off, and 123 of 300 single-mapping probes (CW04).
      let r = additive && !rules.additiveShearRightAngle ? v * RAD : (v + 90) * RAD - (additive ? 90 * RAD : yAngle - xAngle);
      if (!additive) r = r > RUNTIME_PI ? r - 2 * RUNTIME_PI : r < -RUNTIME_PI ? r + 2 * RUNTIME_PI : r;
      const angle = yAngle + r * mix;
      const s = Math.sqrt(w.b * w.b + w.d * w.d);
      w.b = Math.cos(angle) * s;
      w.d = Math.sin(angle) * s;
      return;
    }
  }
}

const LOCAL_FIELD: Record<TransformProperty, 'rotation' | 'x' | 'y' | 'scaleX' | 'scaleY' | 'shearY'> = { rotate: 'rotation', x: 'x', y: 'y', scaleX: 'scaleX', scaleY: 'scaleY', shearY: 'shearY' };

function applyLocal(b: ModelBone, property: TransformProperty, v: number, mix: number, additive: boolean): void {
  const field = LOCAL_FIELD[property];
  const scale = property === 'scaleX' || property === 'scaleY';
  const current = b[field] ?? (scale ? 1 : 0);
  if (!additive) b[field] = current + (v - current) * mix;
  else b[field] = scale ? current * (1 + (v - 1) * mix) : current + v * mix;
}

/** A transform constraint (the header's *transform*): returns the bones it changed, and those it changed in world space. */
export function solveTransform(state: SolverState, c: CoreTransformRecord): { changed: string[]; inWorld: string[] } {
  const changed: string[] = [];
  const inWorld: string[] = [];
  for (const name of c.bones) {
    const b = bone(state, name);
    const w = { ...(state.world.get(name) as CoreWorld) };
    let applied = false;
    for (const from of c.properties) {
      const value = sourceValue(state, c, from.property) - from.offset;
      for (const to of from.to) {
        const mix = c.mixes[to.property];
        if (mix === 0) continue;
        let v = value * to.scale + to.offset;
        if (c.clamp) {
          const lo = Math.min(to.offset, to.max);
          const hi = Math.max(to.offset, to.max);
          v = v < lo ? lo : v > hi ? hi : v;
        }
        applied = true;
        if (c.localTarget) applyLocal(b, to.property, v, mix, c.additive);
        else applyWorld(w, to.property, v, mix, c.additive, state.rules);
      }
    }
    if (!applied) continue;
    changed.push(name);
    if (!c.localTarget) {
      state.world.set(name, w);
      inWorld.push(name);
    }
  }
  return { changed, inWorld };
}
