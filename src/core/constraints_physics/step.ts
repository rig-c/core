import { CoreInputError } from '../index/schema.ts';
import { RUNTIME_PI, type CoreWorld } from '../world.ts';
import type { CorePhysicsRecord } from './records.ts';
import { DEFAULT_PHYSICS_ENVIRONMENT, physicsState, resetPhysicsState, type PhysicsStepContext } from './state.ts';

const PI2 = RUNTIME_PI * 2;
const INV_PI2 = 1 / PI2;

/** What a physics constraint's step moves, by its five component fields. */
export interface PhysicsDrives {
  x: boolean;
  y: boolean;
  /** `rotate` or `shearX` above 0: the two share the angular part of the step. */
  rotateOrShearX: boolean;
  scaleX: boolean;
}

/**
 * Which parts of the step a constraint drives: a component above 0 drives its
 * part and nothing else does — the test `stepPhysics` takes before each part
 * of the facade's *The step*, posed against the runtime with the rest of it. Exported
 * because `src/ingest.ts` asks the same question of a raw file (a
 * constraint that drives none of the four moves no bone, issue #731) and
 * answers it through this function (issue #1015).
 */
export function physicsDrives(r: { x: number; y: number; rotate: number; shearX: number; scaleX: number }): PhysicsDrives {
  return { x: r.x > 0, y: r.y > 0, rotateOrShearX: r.rotate > 0 || r.shearX > 0, scaleX: r.scaleX > 0 };
}

/** Even a positive step can round away at the magnitude of the remaining time. */
function consumeStep(remaining: number, step: number, name: string): number {
  const next = remaining - step;
  if (!(next < remaining)) throw new CoreInputError(`physics constraint "${name}": subtracting step ${step} from remaining time ${remaining} gave ${next}, expected a strictly smaller remainder`);
  return next;
}

/**
 * One physics constraint updated on its bone's world transform `w`
 * (mutated), `length` the bone's length — the facade's *The step*, every
 * expression in the order measured. Refuses a step that cannot advance time.
 * With valid settings and `mix` 0, returns false without reading its clock
 * or re-posing the bone.
 */
export function stepPhysics(r: CorePhysicsRecord, w: CoreWorld, length: number, ctx: PhysicsStepContext): boolean {
  if (!Number.isFinite(r.step) || r.step <= 0) {
    throw new CoreInputError(`physics constraint "${r.name}": step is ${r.step}, expected a finite number greater than 0 (step = 1 / fps)`);
  }
  // CO25 compares the non-finite offsets of a zero mass key with the oracle.
  // A23 diagnoses invalid mass. Only a broken clock can trap this walk.
  const mix = r.mix;
  if (mix === 0) return false;
  const s = physicsState(ctx, r.name);
  const { x, y, rotateOrShearX, scaleX } = physicsDrives(r);
  const l = length;
  if (ctx.phase === 'reset') resetPhysicsState(s, ctx.time);
  const delta = Math.max(ctx.time - s.lastTime, 0);
  // The interpolation weight of the previous update, before this one's time is added: the rotate and the scale-only inertia read the pose as it was shown.
  const shown = Math.max(0, 1 - s.remaining / r.step);
  s.remaining += delta;
  s.lastTime = ctx.time;
  const bx = w.worldX;
  const by = w.worldY;
  const env = ctx.env ?? DEFAULT_PHYSICS_ENVIRONMENT;
  let z = 0;
  if (s.pending) {
    s.pending = false;
    s.ux = bx;
    s.uy = by;
  } else {
    let a = s.remaining;
    const i = r.inertia;
    const t = r.step;
    const f = r.referenceScale;
    let d = -1;
    const qx = r.limit * delta;
    const qy = qx;
    if (x || y) {
      if (x) {
        const u = (s.ux - bx) * i;
        s.xOffset += u > qx ? qx : u < -qx ? -qx : u;
        s.ux = bx;
      }
      if (y) {
        const u = (s.uy - by) * i;
        s.yOffset += u > qy ? qy : u < -qy ? -qy : u;
        s.uy = by;
      }
      if (a >= t) {
        d = Math.pow(r.damping, 60 * t);
        const m = r.massInverse * t;
        const e = r.strength;
        const wind = r.wind * f;
        const g = r.gravity * f;
        // The environment's directions (issue #1416), as the runtime weighs them; the skeleton's scale is 1 here, so its factor is left out.
        const ax = wind * env.wind[0] + g * env.gravity[0];
        const ay = wind * env.wind[1] + g * env.gravity[1];
        const xs = s.xOffset;
        const ys = s.yOffset;
        do {
          if (x) {
            s.xVelocity += (ax - s.xOffset * e) * m;
            s.xOffset += s.xVelocity * t;
            s.xVelocity *= d;
          }
          if (y) {
            s.yVelocity -= (ay + s.yOffset * e) * m;
            s.yOffset += s.yVelocity * t;
            s.yVelocity *= d;
          }
          a = consumeStep(a, t, r.name);
        } while (a >= t);
        s.xLag = s.xOffset - xs;
        s.yLag = s.yOffset - ys;
      }
      z = Math.max(0, 1 - a / t);
      if (x) w.worldX += (s.xOffset - s.xLag * z) * mix * r.x;
      if (y) w.worldY += (s.yOffset - s.yLag * z) * mix * r.y;
    }
    if (rotateOrShearX || scaleX) {
      const ca = Math.atan2(w.c, w.a);
      let c = 0;
      let sn = 0;
      let mr = 0;
      let dx = s.cx - w.worldX;
      let dy = s.cy - w.worldY;
      if (dx > qx) dx = qx;
      else if (dx < -qx) dx = -qx;
      if (dy > qy) dy = qy;
      else if (dy < -qy) dy = -qy;
      if (rotateOrShearX) {
        mr = (r.rotate + r.shearX) * mix;
        const lagged = s.rotateLag * shown;
        let rr = Math.atan2(dy + s.ty, dx + s.tx) - ca - (s.rotateOffset - lagged) * mr;
        s.rotateOffset += (rr - Math.ceil(rr * INV_PI2 - 0.5) * PI2) * i;
        rr = (s.rotateOffset - lagged) * mr + ca;
        c = Math.cos(rr);
        sn = Math.sin(rr);
        if (scaleX) {
          rr = l * Math.sqrt(w.a * w.a + w.c * w.c);
          if (rr > 0) s.scaleOffset += ((dx * c + dy * sn) * i) / rr;
        }
      } else {
        c = Math.cos(ca);
        sn = Math.sin(ca);
        const rr = l * Math.sqrt(w.a * w.a + w.c * w.c) - s.scaleLag * shown;
        if (rr > 0) s.scaleOffset += ((dx * c + dy * sn) * i) / rr;
      }
      a = s.remaining;
      if (a >= t) {
        if (d === -1) d = Math.pow(r.damping, 60 * t);
        const m = r.massInverse * t;
        const e = r.strength;
        const ax = r.wind * env.wind[0] + r.gravity * env.gravity[0];
        const ay = r.wind * env.wind[1] + r.gravity * env.gravity[1];
        const h = l / f;
        const rs = s.rotateOffset;
        const ss = s.scaleOffset;
        for (;;) {
          a = consumeStep(a, t, r.name);
          if (scaleX) {
            s.scaleVelocity += (ax * c - ay * sn - s.scaleOffset * e) * m;
            s.scaleOffset += s.scaleVelocity * t;
            s.scaleVelocity *= d;
          }
          if (rotateOrShearX) {
            s.rotateVelocity -= ((ax * sn + ay * c) * h + s.rotateOffset * e) * m;
            s.rotateOffset += s.rotateVelocity * t;
            s.rotateVelocity *= d;
            if (a < t) break;
            const rr = s.rotateOffset * mr + ca;
            c = Math.cos(rr);
            sn = Math.sin(rr);
          } else if (a < t) break;
        }
        s.rotateLag = s.rotateOffset - rs;
        s.scaleLag = s.scaleOffset - ss;
      }
      z = Math.max(0, 1 - a / t);
    }
    s.remaining = a;
  }
  s.cx = w.worldX;
  s.cy = w.worldY;
  if (rotateOrShearX) {
    let o = (s.rotateOffset - s.rotateLag * z) * mix;
    let sn = 0;
    let c = 0;
    let a = 0;
    if (r.shearX > 0) {
      let rr = 0;
      if (r.rotate > 0) {
        // The rotation's share turns the y column here, and the x column with the shear below.
        rr = o * r.rotate;
        sn = Math.sin(rr);
        c = Math.cos(rr);
        a = w.b;
        w.b = c * a - sn * w.d;
        w.d = sn * a + c * w.d;
      }
      rr += o * r.shearX;
      sn = Math.sin(rr);
      c = Math.cos(rr);
      a = w.a;
      w.a = c * a - sn * w.c;
      w.c = sn * a + c * w.c;
    } else {
      o *= r.rotate;
      sn = Math.sin(o);
      c = Math.cos(o);
      a = w.a;
      w.a = c * a - sn * w.c;
      w.c = sn * a + c * w.c;
      a = w.b;
      w.b = c * a - sn * w.d;
      w.d = sn * a + c * w.d;
    }
  }
  if (scaleX) {
    const k = 1 + (s.scaleOffset - s.scaleLag * z) * mix * r.scaleX;
    w.a *= k;
    w.c *= k;
    // The transverse column follows the authored mode (issue #1453), after
    // the X column: the native Volume branch bounds reciprocal compression
    // below 0.7; it is not an area-preservation promise on that branch.
    if (r.scaleYMode === 'Uniform') {
      w.b *= k;
      w.d *= k;
    } else if (r.scaleYMode === 'Volume') {
      const magnitude = Math.abs(k);
      const transverse = magnitude >= 0.7 ? 1 / magnitude : 4 - 3.67347 * magnitude;
      w.b *= transverse;
      w.d *= transverse;
    }
  }
  s.tx = l * w.a;
  s.ty = l * w.c;
  return true;
}
