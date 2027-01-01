import { CompileError } from '../../errors.ts';
import { constraintAt } from '../../rig.ts';
import { type ModelKey } from '../../model.ts';
import { type MotionAnimation, type MotionIkTrack, type MotionSpec, type MotionTransformTrack } from '../../types.ts';
import { compileConstraintTrack } from '../motion-tracks.ts';
import type { buildConstraintTable } from '../constraint-table.ts';

export function buildConstraintTimelines(
  animName: string,
  anim: MotionAnimation,
  motion: MotionSpec,
  { constraintDeclared, constraintKinds, constraintNamesOfKind, ikFlagsInEffect }: Pick<ReturnType<typeof buildConstraintTable>,
    'constraintDeclared' | 'constraintKinds' | 'constraintNamesOfKind' | 'ikFlagsInEffect'>,
  refuseKeyOrder: Parameters<typeof compileConstraintTrack>[0],
  includeKeyTimes: (keys: readonly ModelKey[]) => void,
): Record<'ik' | 'transform', Map<string, ModelKey[]>> {
  // -- constraint timelines: one unnamed timeline per constraint ---------
  //
  // `ik` and `transform` sit beside `tracks` rather than in it because their
  // keys carry named fields instead of one `v` — see `MotionAnimation.ik`.
  // The target is resolved by name AND by type: `findConstraint(name,
  // IkConstraintData)` misses a transform constraint of the same name and the
  // parser throws in the consumer's process, so the mismatch is named here.
  const constraintTimelines: Record<'ik' | 'transform', Map<string, ModelKey[]>> = {
    ik: new Map(),
    transform: new Map(),
  };
  for (const group of ['ik', 'transform'] as const) {
    // The array, the entries and their `constraint` names are shapes, so
    // they are `parseMotionSpec`'s; what is left here needs the rig's
    // constraint table.
    const tracks: Array<MotionIkTrack | MotionTransformTrack> = anim[group] ?? [];
    for (const track of tracks) {
      const name = track.constraint;
      if (!constraintDeclared.has(constraintAt(group, name))) {
        const kinds = constraintKinds.get(name) ?? [];
        if (kinds.length > 0) {
          throw new CompileError(
            `animation "${animName}" keys "${name}" as ${group === 'ik' ? 'an' : 'a'} ${group} constraint, but the rig declares it as a ` +
              `"${kinds.join('"/"')}" constraint — the parser looks a timeline's target up by name AND type, misses, and throws`, 'CE_COMPILE_CONSTRAINT_TIMELINE_TYPE_MISMATCH',
          );
        }
        const known = constraintNamesOfKind.get(group) ?? [];
        throw new CompileError(
          `animation "${animName}" keys unknown ${group} constraint "${name}"; ` +
            (known.length
              ? `the rig declares ${group} constraint(s): ${known.join(', ')}`
              : `the rig declares no ${group} constraint at all`), 'CE_COMPILE_CONSTRAINT_TIMELINE_TARGET_UNKNOWN',
        );
      }
      if (constraintTimelines[group].has(name)) {
        throw new CompileError(
          `animation "${animName}" has two ${group} timelines on constraint "${name}"; ` +
            'the group holds one timeline per constraint, so merge them into one', 'CE_COMPILE_CONSTRAINT_TIMELINE_DUPLICATE',
        );
      }
      const keys = compileConstraintTrack(
        refuseKeyOrder,
        group,
        track,
        motion,
        animName,
        anim.duration,
        // The ik table, asked only by the ik group: `leg` may also be a
        // transform constraint, and a transform key set carries no flag for
        // the rig's booleans to be stamped onto (issue #692).
        group === 'ik' ? (ikFlagsInEffect.get(name) ?? {}) : {},
      );
      includeKeyTimes(keys);
      constraintTimelines[group].set(name, keys);
    }
  }
  return constraintTimelines;
}
