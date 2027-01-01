/**
 * A23 judges the physics facts both suppliers read: what a constraint drives,
 * its setup pose, and the values its keys and curves pose.
 */
import type { Verdicts } from '../harness.ts';
import type { ConstraintFacts } from '../facts/constraints.ts';
import type { MeshFacts } from '../facts/mesh_attachments.ts';
import { SKIP_NO_PHYSICS_CONSTRAINT } from '../reasons.ts';
import { checkPhysicsSetup } from './a23/setup.ts';
import { checkPhysicsKeys } from './a23/keys.ts';
import { checkAnimatedPhysicsStability } from './a23/stability.ts';
import { checkHeldPhysicsStrength } from './a23/strength.ts';

const CODE = 'A23_PHYSICS_CONSTRAINT_EFFECTIVE';

export function a23PhysicsConstraintEffective({ fail, skip, stats }: Verdicts, facts: ConstraintFacts, meshFacts: MeshFacts): void {
  stats.physicsConstraints = facts.constraints.filter((c) => c.physics !== undefined).length;
  if (stats.physicsConstraints === 0) return skip(CODE, SKIP_NO_PHYSICS_CONSTRAINT);

  const refuse = (detail: string): void => fail(CODE, detail);
  const { setupCombos, mutedUntilKeyed } = checkPhysicsSetup(facts, meshFacts, refuse);
  // The count only appears when an animation needs to switch on muted physics.
  if (mutedUntilKeyed) stats.physicsMutedUntilKeyed = mutedUntilKeyed;
  stats.physicsTimelineKeys = checkPhysicsKeys(facts, refuse);
  checkAnimatedPhysicsStability(facts, setupCombos, refuse);
  checkHeldPhysicsStrength(facts, refuse);
}
