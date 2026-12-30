import { PHYSICS_COMPONENTS } from '../compile.ts';
import { physicsDrives } from '../core/constraints_physics.ts';
import { arr, obj, type JsonObject } from './json.ts';

/**
 * The physics constraints that drive nothing, by name, each with the component
 * fields it DOES state — every one of them at most 0 (issue #731).
 *
 * 🔑 The question is the core's `physicsDrives` (`src/core/constraints_physics.ts`,
 * issue #1015): a component above 0 drives its part of the step and nothing
 * else does, so a constraint with none of `PHYSICS_COMPONENTS` above 0 moves no
 * bone — `PhysicsConstraint.update` applies a part only on that test
 * (`PhysicsConstraint.js:112`). An unstated component is the parser's 0. `build`
 * refuses exactly that shape by name — `A23_PHYSICS_CONSTRAINT_EFFECTIVE` at the
 * gate — so carrying one through made the decompiled spec of a file an editor
 * exports unbuildable as a whole, over a constraint that did nothing in it.
 *
 * ⚠️ A component that is present and NOT a number is not inert: the parser takes
 * it as written and `"0.5" > 0` is true in the runtime's comparison, so such a
 * constraint is carried and rigc's own parser says what is wrong with it.
 */
export function inertPhysics(root: JsonObject): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const raw of arr(root.constraints)) {
    const constraint = obj(raw);
    if (constraint.type !== 'physics' || typeof constraint.name !== 'string') continue;
    const stated = PHYSICS_COMPONENTS.filter((field) => constraint[field] !== undefined);
    if (!stated.every((field) => typeof constraint[field] === 'number')) continue;
    const value = (field: (typeof PHYSICS_COMPONENTS)[number]): number => (constraint[field] === undefined ? 0 : (constraint[field] as number));
    const drives = physicsDrives({ x: value('x'), y: value('y'), rotate: value('rotate'), shearX: value('shearX'), scaleX: value('scaleX') });
    if (drives.x || drives.y || drives.rotateOrShearX || drives.scaleX) continue;
    out.set(
      constraint.name,
      stated.map((field) => `${field} ${String(constraint[field])}`),
    );
  }
  return out;
}

/** The two kinds that A47 and A48 check for muted mixes. */
type MixedConstraintKind = 'ik' | 'transform';

/**
 * The ik and transform constraints this file rests muted and never switches on
 * — the shape `A47` / `A48` refuse — with the mixes each one reads (issue #784).
 *
 * 🔑 **Read the way the gate reads it, from the raw JSON.** This module does not
 * link the runtime, so the defaults are the parser's own, spelled here: an ik
 * `mix` is 1 when absent, on the constraint and on every key; a transform mix
 * is 1 when absent except `mixY`, which is the same object's `mixX`, and
 * `mixScaleY`, which is its `mixScaleX` (`SkeletonJson.js`, every
 * `getValue(…, 1)`). A transform reads only the mixes of the `to` properties it
 * declares, and one that declares none is `A48`'s other sentence, which no
 * declaration answers — so it is not a candidate. Live is `!== 0`, the
 * runtime's test. A key lifts a mix when the value it states is live, or when
 * its Bezier handles for that channel are — the curve the runtime interpolates
 * through (`curveChannelValues` in `validate.ts`), which is how a 0 → 0 pair
 * with raised handles moves the bones.
 *
 * ⚠️ A disagreement with the gate is loud either way, never silent: an entry on
 * a constraint the gate reads as live is refused by name (declared but already
 * switched on), and a muted one this misses is `A47` / `A48` refusing it.
 */
export function consumerDrivenCandidates(root: JsonObject): Array<{ type: MixedConstraintKind; name: string; reads: string[] }> {
  const TO_MIX: Record<string, string> = {
    rotate: 'mixRotate',
    x: 'mixX',
    y: 'mixY',
    scaleX: 'mixScaleX',
    scaleY: 'mixScaleY',
    shearY: 'mixShearY',
  };
  /** Frame order of a transform timeline's six curve channels. */
  const TRANSFORM_ORDER = ['mixRotate', 'mixX', 'mixY', 'mixScaleX', 'mixScaleY', 'mixShearY'];
  const num = (value: unknown, fallback: number): number => (typeof value === 'number' ? value : fallback);
  const transformMixes = (m: JsonObject): Record<string, number> => {
    const mixX = num(m.mixX, 1);
    const mixScaleX = num(m.mixScaleX, 1);
    return {
      mixRotate: num(m.mixRotate, 1),
      mixX,
      mixY: num(m.mixY, mixX),
      mixScaleX,
      mixScaleY: num(m.mixScaleY, mixScaleX),
      mixShearY: num(m.mixShearY, 1),
    };
  };
  /** The Bezier handle values of channel `c` on a key's `curve`; none when it is linear or stepped. */
  const handles = (key: JsonObject, c: number): number[] =>
    Array.isArray(key.curve) ? [key.curve[4 * c + 1], key.curve[4 * c + 3]].filter((v): v is number => typeof v === 'number') : [];
  const keysOf = (kind: MixedConstraintKind, name: string): JsonObject[] =>
    Object.values(obj(root.animations)).flatMap((animation) => arr(obj(obj(animation)[kind])[name]).map(obj));
  const out: Array<{ type: MixedConstraintKind; name: string; reads: string[] }> = [];
  for (const raw of arr(root.constraints)) {
    const constraint = obj(raw);
    if (typeof constraint.name !== 'string') continue;
    if (constraint.type === 'ik') {
      if (num(constraint.mix, 1) !== 0) continue;
      const lifted = keysOf('ik', constraint.name).some((key) => num(key.mix, 1) !== 0 || handles(key, 0).some((v) => v !== 0));
      if (!lifted) out.push({ type: 'ik', name: constraint.name, reads: ['mix'] });
    } else if (constraint.type === 'transform') {
      const reads = [
        ...new Set(
          Object.values(obj(constraint.properties)).flatMap((from) => Object.keys(obj(obj(from).to)).map((to) => TO_MIX[to])),
        ),
      ]
        .filter((mix): mix is string => mix !== undefined)
        .sort((a, b) => TRANSFORM_ORDER.indexOf(a) - TRANSFORM_ORDER.indexOf(b));
      if (reads.length === 0) continue;
      const setup = transformMixes(constraint);
      if (reads.some((mix) => setup[mix] !== 0)) continue;
      const lifted = keysOf('transform', constraint.name).some((key) => {
        const values = transformMixes(key);
        return reads.some((mix) => values[mix] !== 0 || handles(key, TRANSFORM_ORDER.indexOf(mix)).some((v) => v !== 0));
      });
      if (!lifted) out.push({ type: 'transform', name: constraint.name, reads });
    }
  }
  return out;
}
