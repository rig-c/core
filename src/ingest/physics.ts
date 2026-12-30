import { PHYSICS_COMPONENTS } from '../compile.ts';
import { inertPhysics } from './constraint-analysis.ts';
import type { Reports } from './contract.ts';
import { arr, obj, type JsonObject } from './json.ts';

/** What omitting one inert physics constraint took with it, for its finding. */
export interface PhysicsOmission {
  /** `animation "<a>" <timeline>`, in file order. */
  timelines: string[];
  /** The skins whose `physics` member list named it. */
  skins: string[];
  /** Per animation, the latest key time on an omitted timeline of this constraint. */
  lastKeys: Map<string, number>;
}

/**
 * Omission is by name, so it is safe only for a unique physics declaration.
 * Keep both namesakes for parseRigSpec to diagnose, in either source order.
 * A non-finite number must reach that same parser even if it drives nothing.
 */
export function physicsOmissions(root: JsonObject) {
  const inert = inertPhysics(root);
  const seen = new Set<string>();
  for (const raw of arr(root.constraints)) {
    const constraint = obj(raw);
    if (constraint.type !== 'physics' || typeof constraint.name !== 'string') continue;
    const name = constraint.name;
    if (!name || seen.has(name) || Object.values(constraint).some(v => typeof v === 'number' && !Number.isFinite(Math.fround(v)))) {
      inert.delete(name);
    }
    seen.add(name);
  }
  const omissions = new Map<string, PhysicsOmission>();
  const omission = (name: string): PhysicsOmission => {
    const found = omissions.get(name);
    if (found !== undefined) return found;
    const made: PhysicsOmission = { timelines: [], skins: [], lastKeys: new Map() };
    omissions.set(name, made);
    return made;
  };
  return { inert, omission };
}

export function reportOmissions(
  { inert, omission }: ReturnType<typeof physicsOmissions>,
  animations: JsonObject,
  report: Reports,
): void {
  // One finding per inert constraint, in the file's own order, naming what went
  // with it. ⚠️ An animation's duration is the largest key time it has LEFT, so
  // an omitted timeline that held the last key shortens the rebuilt animation —
  // the one place this omission is not a no-op, and the detail says so there.
  for (const [name, stated] of inert) {
    const gone = omission(name);
    const shortened = [...gone.lastKeys]
      .map(([animName, lastKey]) => [animName, lastKey, Number(obj(animations[animName]).duration)] as const)
      .filter(([, lastKey, duration]) => lastKey > duration)
      .map(
        ([animName, lastKey, duration]) =>
          `animation "${animName}" had its last key at ${lastKey}s on one of them, so the rebuilt animation ends at ${duration}s`,
      );
    report.physicsDrivesNothing(
      `constraint "${name}" (physics)`,
      `drives no component: ${PHYSICS_COMPONENTS.join(', ')} are ` +
        (stated.length ? `absent or at most 0 (it states ${stated.join(', ')})` : 'all absent') +
        ', and `PhysicsConstraint.update` applies one only above 0, so it moves no bone and `build` would refuse it ' +
        'by name (A23_PHYSICS_CONSTRAINT_EFFECTIVE). The rig spec omits it' +
        (gone.timelines.length
          ? `, and with it the ${gone.timelines.length} timeline(s) keyed to it, which would name a constraint the ` +
            `rebuild does not have: ${gone.timelines.join('; ')}`
          : '; no timeline keys it') +
        (gone.skins.length ? `; it is taken off the physics list of skin(s) ${gone.skins.map((skin) => `"${skin}"`).join(', ')}` : '') +
        (shortened.length
          ? `. One thing does move, because a duration is the last key an animation has left: ${shortened.join('; ')}`
          : '. The rebuild differs from the source by exactly these no-ops'),
    );
  }
}
