import { CompileError } from '../../errors.ts';
import { refuseNumbersTheFileCannotCarry } from '../../keys.ts';
import { f32 } from '../../core/float32.ts';
import { type ModelConstraint, type ModelConstraintKind } from '../../model.ts';
import type { createEditorOrders } from '../editor-order.ts';

/** The rig-constraint shape as the builders consume it: a name, a type, and fields. */
export type RigConstraintInput = { name: string; type: string } & Record<string, unknown>;

/** What a constraint's names resolve against. */
export interface ConstraintContext {
  sliderAnimationTheEditorRepoints: ReturnType<typeof createEditorOrders>['sliderAnimationTheEditorRepoints'];
  boneNames: Set<string>;
  slotNames: Set<string>;
  /** slot -> the skins whose table gives that slot a path attachment. */
  pathSlots: Map<string, string[]>;
  /** Animations the motion spec declares — a slider names one of them. */
  animationNames: Set<string>;
  /**
   * The duration each of those declares, which is what turns a slider's
   * `from`/`to`/`scale` into the range of driving values that can reach a frame.
   * Both world rotation and world scale use that range.
   */
  animationDurations: Map<string, number>;
}

/** Shared name resolution, field checks and ordered output for one constraint. */
export function constraintFields(spec: RigConstraintInput, ctx: ConstraintContext, where: string) {
  const boneNames = ctx.boneNames;
  const needBone = (name: unknown, key: string): string => {
    if (typeof name !== 'string' || !boneNames.has(name)) {
      throw new CompileError(`${where}: ${key} names ${JSON.stringify(name)}, which the rig does not declare as a bone`, 'CE_COMPILE_CONSTRAINT_BONE_UNKNOWN');
    }
    return name;
  };
  /**
   * One of the enum names the parser's `Utils.enumValue` can resolve.
   *
   * The rule is exactly `enumValue`'s own: only the first letter's case is free,
   * because that is the single character it normalises. Anything else resolves to
   * `undefined` and is assigned without a word, and the constraint then runs a
   * mode nobody chose — see `RIG_PATH_POSITION_MODES`.
   */
  const needEnum = (value: unknown, key: string, allowed: readonly string[]): string => {
    if (typeof value !== 'string' || !allowed.includes(value.charAt(0).toUpperCase() + value.slice(1))) {
      throw new CompileError(
        `${where}: ${key} is ${JSON.stringify(value)}; known: ${allowed.join(', ')} (only the first letter's case is ` +
          "free — the parser's enumValue uppercases that one character and nothing else, and an unresolved name " +
          'becomes undefined without an error)', 'CE_COMPILE_CONSTRAINT_ENUM_UNKNOWN',
      );
    }
    return value;
  };
  const needNumber = (value: unknown, key: string): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new CompileError(`${where}: ${key} is ${JSON.stringify(value)}, which is not a finite number`, 'CE_COMPILE_CONSTRAINT_NUMBER_NONFINITE');
    }
    // The rig reader already checks file inputs. Keep direct calls from
    // rounding a finite double to Infinity and serializing it as null.
    if (!Number.isFinite(Math.fround(value))) refuseNumbersTheFileCannotCarry(value, where, () => key);
    return value;
  };
  // The constraint's fields under their spec names; `made` puts the kind the
  // branch has established and the name on them. `name, type` first and each
  // kind's field order are the emitter's (`emitConstraint`).
  const out: Record<string, unknown> = {};
  const made = (kind: ModelConstraintKind): ModelConstraint => ({ kind, name: spec.name, declaredIn: 'rig', ...out });
  const copy = (fields: readonly string[]) => {
    for (const field of fields) {
      const v = spec[field];
      if (v !== undefined) out[field] = typeof v === 'number' ? f32(needNumber(v, field)) : v;
    }
  };
  const boneList = (): string[] => {
    const list = spec.bones;
    if (!Array.isArray(list) || list.length === 0) {
      throw new CompileError(`${where}: a ${spec.type} constraint needs a non-empty "bones" array`, 'CE_COMPILE_CONSTRAINT_BONES_EMPTY');
    }
    // map skips holes, leaving an unnamed bone in the emitted array.
    return Array.from(list, (name, i) => needBone(Object.hasOwn(list, i) ? name : undefined, `bones[${i}]`));
  };
  return { needBone, needEnum, needNumber, out, made, copy, boneList };
}
