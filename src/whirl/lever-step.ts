import { stepPhysics, type PhysicsStepper } from '../core/constraints_physics.ts';

/** What the reading's hook saw of one constraint on one pose. */
export interface LeverSeen {
  /** The least divisor a lever divided by on the pose, with the world x-axis length it read there; `null` when none divided. */
  divided: { divisor: number; world: number } | null;
  /** `length · |world x axis|` as the pose's first step was handed it — the setup pose's is the reference. */
  handed: number;
  /** The world x-axis length the pose's first step was handed. */
  world: number;
  /** The scale offset after the pose's last step. */
  offset: number;
  /** `mix · scaleX` as posed: what one unit of offset moves the applied factor by. */
  weight: number;
}

/** Read each divisor from the state about to use it, then run the core's step unchanged. */
export function observeLever(seen: Map<string, LeverSeen>, worldLengthOnly: boolean, parentScale?: (bone: string) => number): PhysicsStepper {
  return (r, w, length, ctx) => {
    const s = ctx.states.get(r.name);
    const world = Math.sqrt(w.a * w.a + w.c * w.c);
    const product = length * world;
    const lagged = r.rotate > 0 || r.shearX > 0 || worldLengthOnly || s === undefined ? 0 : s.scaleLag * Math.max(0, 1 - s.remaining / r.step);
    const divides = ctx.phase !== 'reset' && s !== undefined && !s.pending && r.mix !== 0 && r.inertia !== 0;
    const handed = parentScale === undefined ? product : length * parentScale(r.bone);
    const divisor = parentScale === undefined ? product - lagged : handed;
    const moved = stepPhysics(r, w, length, ctx);
    const before = seen.get(r.name);
    const earlier = before?.divided ?? null;
    const divided = !divides || !(divisor > 0) ? earlier : earlier === null || divisor < earlier.divisor ? { divisor, world } : earlier;
    seen.set(r.name, { divided, handed: before?.handed ?? handed, world: before?.world ?? world, offset: ctx.states.get(r.name)?.scaleOffset ?? 0, weight: r.mix * r.scaleX });
    return moved;
  };
}
