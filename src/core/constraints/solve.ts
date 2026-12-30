import type { CoreConstraintRecord } from './records.ts';
import type { ModelBone } from '../../model.ts';
import type { CoreWorld } from '../world.ts';
import { type SliderApplication, applySlider, sliderPhysicsTarget } from '../constraints_slider.ts';
import { type PhysicsStepContext, stepPhysics } from '../constraints_physics.ts';
import { RUNTIME_SOLVER_RULES, type SolverRules, type SolverState, bone } from './frames.ts';
import { boneIndex, frameUpdates, keptPlan, repose, slotBonePlans } from './plans.ts';
import { frameUpdatedBefore, inactiveIkFrame, inactiveWhy } from './activity.ts';
import { type CorePathRecord, type SlotBoneEvent, slotBonePlan, solvePath } from '../constraints_path.ts';
import { solveOne, solveTwo } from './ik.ts';
import { solveTransform } from './transform.ts';

/** A plant a control passes in place of the solving: the records as posed, rewritten (a mix scaled, a bend flipped, two swapped). */
export type ConstraintPlant = (records: CoreConstraintRecord[]) => CoreConstraintRecord[];

/**
 * Every admitted constraint applied, in the document's order, to the bones'
 * local values (copied, never the caller's) and their world transforms as
 * `worldTransforms` posed them — the header's update order — and the world
 * transforms returned. With `physics`, the stepped phase's context, each
 * physics constraint is stepped on its bone (`stepPhysics` in
 * `../constraints_physics.ts`); without it, it applies nothing.
 */
export function applyConstraints(bones: readonly ModelBone[], world: ReadonlyMap<string, CoreWorld>, active: ReadonlySet<string>, records: readonly CoreConstraintRecord[], previous: ReadonlyMap<string, CoreWorld> | null = null, applied?: SliderApplication[], physics?: PhysicsStepContext, settled?: (state: SolverState) => void, rules: Readonly<SolverRules> = RUNTIME_SOLVER_RULES): Map<string, CoreWorld> {
  // No record: nothing to solve, so the world as given, copied (issue #1134) — and what `sliderPhysicsTarget` leaves on the step's context with no record, an empty carry, under the plant that carries one.
  if (records.length === 0 && settled === undefined) {
    if (physics !== undefined && !rules.sliderPhysicsLastsOnePass) physics.carried = new Map();
    return new Map(world);
  }
  const state: SolverState = { bones: bones.map((b) => ({ ...b })), index: boneIndex(bones, active), world: new Map(world), active, rules };
  const skipped = new Set<number>();
  records.forEach((c, i) => {
    if (inactiveWhy(state, c) !== null) skipped.add(i);
  });
  // A path constraint's offset reads its slot bone's world as the runtime last brought it up to date (`../constraints_path.ts`, *Which slot bone*).
  const plan = records.some((c) => c.kind === 'path') ? keptPlan(slotBonePlans, state, records, skipped, () => slotBonePlan(bones, active, records, skipped)) : new Map<number, SlotBoneEvent | null>();
  // An ik over an inactive bone reads the frame above it as the pass left it (issue #979).
  const updated = records.some((c) => c.kind === 'ik' && c.bones.some((b) => !active.has(b))) ? keptPlan(frameUpdates, state, records, skipped, () => frameUpdatedBefore(bones, active, records, skipped)) : new Map<number, boolean>();
  const snapshots = new Map<number, CoreWorld>();
  // Issue #1049: under the step a slider's physics timelines write the pass's physics records, which a later physics constraint steps with.
  const physicsPose = physics === undefined ? undefined : sliderPhysicsTarget(records, active, physics, rules);
  const snap = (i: number, when: 'before' | 'after'): void => {
    for (const [k, e] of plan) if (e !== null && e.at === i && e.when === when && !(k === i && when === 'before')) snapshots.set(k, { ...(state.world.get((records[k] as CorePathRecord).slotBone) as CoreWorld) });
  };
  for (let i = 0; i < records.length; i++) {
    const c = records[i];
    snap(i, 'before');
    if (skipped.has(i)) continue;
    let changed: string[] = [];
    let inWorld: string[] = [];
    if (c.kind === 'physics') {
      // Under Physics.none a physics constraint applies nothing; stepped, it moves its bone in world space (`../constraints_physics.ts`).
      if (physics !== undefined) {
        const w = { ...(state.world.get(c.bone) as CoreWorld) };
        const authored = physicsPose?.records.get(c.name) ?? c;
        const posed = physics.parameters?.apply(authored) ?? authored;
        if ((physics.step ?? stepPhysics)(posed, w, bone(state, c.bone).length ?? 0, physics)) {
          state.world.set(c.bone, w);
          changed = [c.bone];
          inWorld = [c.bone];
        }
      }
    } else if (c.kind === 'slider') {
      changed = applySlider(state, c, applied, physicsPose);
    } else if (c.kind === 'ik') {
      if (c.mix !== 0) {
        const frame = inactiveIkFrame(state, c, i, updated);
        changed = c.bones.length === 1 ? solveOne(state, c, frame) : solveTwo(state, c, frame);
      }
    } else if (c.kind === 'path') {
      const e = plan.get(i) ?? null;
      const stale = previous === null ? { a: 0, b: 0, c: 0, d: 0, worldX: 0, worldY: 0 } : (previous.get(c.slotBone) as CoreWorld);
      const slotWorld = (e !== null && e.at === i) ? (state.world.get(c.slotBone) as CoreWorld) : e !== null ? (snapshots.get(i) as CoreWorld) : stale;
      ({ changed, inWorld } = solvePath(state, c, slotWorld));
    } else {
      ({ changed, inWorld } = solveTransform(state, c));
    }
    if (changed.length > 0) repose(state, changed, inWorld);
    snap(i, 'after');
  }
  // #969: the solver's last state — every bone's local values as the constraints left them — for a caller reading a dial off it (`../hooks.ts`).
  settled?.(state);
  return state.world;
}
