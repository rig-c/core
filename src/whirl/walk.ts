import { activeBones, type CompiledDocument, CoreInputError } from '../core/index.ts';

/** The walk's rate: steps per second. The runtime's own physics default, and the rate a player steps a skeleton at. */
export const WHIRL_HZ = 60;

/** The physics constraints of a document, in declaration order: name, bone, and whether the view steps it. */
export function physicsBones(doc: CompiledDocument): Array<{ name: string; bone: string; steps: boolean }> {
  return physicsSubjects(doc).map(({ name, bone, why }) => ({ name, bone, steps: why === null }));
}

/** Both readings use the core's active-bone and skin rules for the supplied view. */
export function physicsSubjects(doc: CompiledDocument): Array<{ name: string; bone: string; why: string | null }> {
  const active = activeBones(doc);
  const out: Array<{ name: string; bone: string; why: string | null }> = [];
  for (const c of doc.constraints) {
    const r = c.record;
    if (r?.kind !== 'physics') continue;
    const why = r.skin && !r.listedBySkin
      ? 'skin-required, and a skeleton with no skin set does not step it'
      : !active.has(r.bone)
        ? 'its bone is inactive with no skin set, so the constraint does not step'
        : null;
    out.push({ name: r.name, bone: r.bone, why });
  }
  return out;
}

/** How many steps of `1 / WHIRL_HZ` an animation of `duration` seconds is walked for: to the duration, at least one. */
export function whirlSteps(duration: number): number {
  return Math.max(1, Math.ceil(duration * WHIRL_HZ));
}

/** Check the count before the raw walk's step array is allocated. */
export function checkedWhirlSteps(duration: number): number {
  if (!Number.isFinite(duration) || duration < 0) {
    throw new CoreInputError(`the walk's duration is ${duration} seconds, expected a finite duration at or above 0`);
  }
  const steps = whirlSteps(duration);
  if (steps > 0xffffffff) {
    throw new CoreInputError(`the walk's duration of ${duration} seconds requires ${steps} steps at ${WHIRL_HZ} Hz, more than a step array can hold`);
  }
  return steps;
}

/** A slider's animation is a table posed at a value the consumer holds (A39), so it has no step to read. */
export function sliderTableWhy(doc: CompiledDocument, animation: string): string | null {
  const sliders = doc.constraints.filter((c) => c.kind === 'slider' && c.animation === animation).map((c) => `"${c.name}"`);
  return sliders.length === 0
    ? null
    : `slider ${sliders.join(', ')} applies it at a value, not in time, so there is no step to read — the animation that moves the slider's value is walked instead`;
}
