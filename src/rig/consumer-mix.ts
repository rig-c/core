import { CompileError } from '../errors.ts';
import { constraintAt, type ConstraintIndex } from './constraints.ts';
import { isObj } from './object.ts';
import type { RigSpec } from './spec-types.ts';

export function checkConsumerMix(spec: RigSpec, where: string, { constraintFacts, constraintKinds }: ConstraintIndex): void {
  // `invariants.consumerDrivenMix` — the second field in `invariants` that TURNS
  // A CHECK OFF, so it is held to `deformMayFold`'s standard above: every way an
  // entry could exempt nothing while reading like it worked is refused by name
  // (issue #784). It resolves against `constraintFacts` because a constraint's
  // namespace is its kind — the entry says which kind, and the lookup is that key.
  const consumerDriven = spec.invariants?.consumerDrivenMix;
  if (consumerDriven !== undefined) {
    const shape = 'an array of { "constraint": …, "type": "ik" | "transform", "why": … }';
    if (!Array.isArray(consumerDriven)) {
      throw new CompileError(`${where}: invariants.consumerDrivenMix is ${JSON.stringify(consumerDriven)}, expected ${shape}`, 'CE_RIG_CONSUMER_MIX_EXEMPTIONS_SHAPE');
    }
    const named = new Set<string>();
    for (const entry of consumerDriven) {
      if (!isObj(entry) || typeof entry.constraint !== 'string' || entry.constraint.length === 0) {
        throw new CompileError(`${where}: every invariants.consumerDrivenMix entry needs a "constraint" — ${shape}`, 'CE_RIG_CONSUMER_MIX_CONSTRAINT_REQUIRED');
      }
      if (entry.type !== 'ik' && entry.type !== 'transform') {
        const declaredAs = constraintKinds.get(entry.constraint) ?? [];
        throw new CompileError(
          `${where}: invariants.consumerDrivenMix entry for "${entry.constraint}" has type ${JSON.stringify(entry.type)}; ` +
            'only "ik" and "transform" read this declaration (A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT, ' +
            'A48_TRANSFORM_CONSTRAINT_NOT_MUTED_THROUGHOUT). A path, physics or slider constraint resting muted is ' +
            'A36, A23 or A37, which read no declaration, so the entry would exempt nothing' +
            (declaredAs.length ? ` — the rig declares "${entry.constraint}" as ${declaredAs.map((t) => `${t === 'ik' ? 'an' : 'a'} ${t}`).join(' and ')} constraint` : ''), 'CE_RIG_CONSUMER_MIX_KIND',
        );
      }
      const key = constraintAt(entry.type, entry.constraint);
      if (!constraintFacts.has(key)) {
        const declaredAs = constraintKinds.get(entry.constraint) ?? [];
        throw new CompileError(
          `${where}: invariants.consumerDrivenMix names ${key}, which this rig does not declare` +
            (declaredAs.length
              ? ` — "${entry.constraint}" is declared as ${declaredAs.map((t) => `${t === 'ik' ? 'an' : 'a'} ${t}`).join(' and ')} constraint, and a constraint resolves by name AND type`
              : '') +
            '. A name that resolves to nothing exempts nothing, and reads like the exemption worked', 'CE_RIG_CONSUMER_MIX_CONSTRAINT_UNKNOWN',
        );
      }
      if (named.has(key)) throw new CompileError(`${where}: invariants.consumerDrivenMix names ${key} twice`, 'CE_RIG_CONSUMER_MIX_CONSTRAINT_DUPLICATE');
      named.add(key);
      if (typeof entry.why !== 'string' || entry.why.trim().length === 0) {
        throw new CompileError(
          `${where}: invariants.consumerDrivenMix entry for ${key} needs a "why" — this field switches ` +
            `${entry.type === 'ik' ? 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT' : 'A48_TRANSFORM_CONSTRAINT_NOT_MUTED_THROUGHOUT'} ` +
            'off for that constraint, and an exemption nobody can date or justify is how a defect ships as a decision', 'CE_RIG_CONSUMER_MIX_REASON_REQUIRED',
        );
      }
    }
  }
}
