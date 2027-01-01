import { CompileError } from '../errors.ts';
import { isObj } from './object.ts';
import type { RigSpec } from './spec-types.ts';
import { ikShapeFault } from '../assertions/bodies/a47.ts';

/**
 * A constraint's identity in this format: its KIND and its name, never the name
 * alone (issue #692).
 *
 * `SkeletonData.findConstraint(name, type)` tests `constraint instanceof type`
 * before it compares the name, so `ik` `leg` and `transform` `leg` are two
 * objects and every resolution in the format — a timeline group, a skin's member
 * list, a slider's animation pass — reaches exactly one of them. It doubles as
 * the phrase a refusal uses, so the key a lookup misses on and the words the
 * message says it missed on cannot drift apart.
 *
 * @internal
 */
export function constraintAt(type: string, name: string): string {
  return `${type} constraint "${name}"`;
}

export function checkConstraints(spec: RigSpec, where: string, seen: ReadonlySet<string>) {
  // A constraint's namespace is its KIND, not the array (issue #692).
  // `SkeletonData.findConstraint(name, type)` tests `constraint instanceof type`
  // BEFORE it compares the name, and every resolution in the format goes through
  // it: a timeline group, a skin's member list, a slider's own second pass. So an
  // ik constraint and a transform constraint called `leg` are two objects nothing
  // can confuse, and the rig spec refusing them was stricter than the file it
  // emits — a shape four skeletons of a production corpus have, where the chain
  // and the transform constraint that follows it carry the chain's name.
  /** Every constraint, in declaration order, so the refusals below read in file order. */
  const constraintsDeclared: Array<{ type: string; name: string; skinRequired: boolean }> = [];
  /** `<kind> constraint "<name>"` -> that constraint. The key IS the namespace. */
  const constraintFacts = new Map<string, { type: string; name: string; skinRequired: boolean }>();
  /** name -> the kinds that declare it, for the message that has to say which. */
  const constraintKinds = new Map<string, string[]>();
  for (const constraint of spec.constraints ?? []) {
    if (!isObj(constraint) || typeof constraint.name !== 'string' || constraint.name.length === 0) {
      throw new CompileError(`${where}: every constraint needs a "name"`, 'CE_RIG_CONSTRAINT_NAME_REQUIRED');
    }
    const declared = { type: String(constraint.type), name: constraint.name, skinRequired: constraint.skin === true };
    if (constraintFacts.has(constraintAt(declared.type, declared.name))) {
      throw new CompileError(
        `${where}: two ${declared.type} constraints are called "${declared.name}" — a constraint resolves by name ` +
          'AND type (`SkeletonData.findConstraint`), so names are unique PER KIND: an ik and a transform constraint ' +
          'may share one, two of a kind may not', 'CE_RIG_CONSTRAINT_NAME_DUPLICATE',
      );
    }
    constraintsDeclared.push(declared);
    constraintFacts.set(constraintAt(declared.type, declared.name), declared);
    constraintKinds.set(declared.name, [...(constraintKinds.get(declared.name) ?? []), declared.type]);
    // An ik's `bones` as a shape (issue #1205): more than two, or a pair that is
    // not a parent and its child, both load and build green and the solver then
    // moves nothing or solves a triangle nobody drew — `ikShapeFault` says which.
    // Read only once every name resolves to a declared bone, so a misspelling is
    // still the compiler's refusal by name rather than a shape it does not have.
    const ikBones = constraint.type === 'ik' ? constraint.bones : undefined;
    if (Array.isArray(ikBones) && ikBones.every((b): b is string => typeof b === 'string' && seen.has(b))) {
      const secondAncestors: string[] = [];
      if (ikBones.length === 2) {
        for (let at = spec.bones.find((b) => b.name === ikBones[1])?.parent; at !== undefined; at = spec.bones.find((b) => b.name === at)?.parent) secondAncestors.push(at);
      }
      const fault = ikShapeFault(constraint.name, ikBones, secondAncestors);
      if (fault !== null) throw new CompileError(`${where}: ${fault}`, 'CE_RIG_IK_BONES_SHAPE');
    }
  }
  return { constraintsDeclared, constraintFacts, constraintKinds };
}

export type ConstraintIndex = ReturnType<typeof checkConstraints>;
