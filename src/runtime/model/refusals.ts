/** The stage of issue #1591 this poser implements. */
export const RUNTIME_STAGE = 9;

/** Every construct the runtime poser can refuse, by the name its refusals carry. */
export const RUNTIME_FEATURES = [
  'inactive-constrained-bone',
  'null-atlas-region',
  'skin-conflict',
  'oracle-absent',
  'inherit-timeline',
  'sequence-timeline',
] as const;
export type RuntimeFeature = (typeof RUNTIME_FEATURES)[number];

/** One construct not posed: what, on which object, and the animation it was found in (`null` for the model's own). */
export interface RuntimeMissing {
  readonly feature: RuntimeFeature;
  readonly detail: string;
  readonly animation: string | null;
}

/** Spelled once, so a refusal and a report say the same words. */
export function missingText(m: RuntimeMissing): string {
  return `${m.feature}: ${m.detail}${m.animation === null ? '' : ` (animation "${m.animation}")`}`;
}

/** What the runtime poser does not pose, named — the model's, or one animation's. */
export class RuntimeRefusal extends Error {
  readonly missing: readonly RuntimeMissing[];
  constructor(missing: readonly RuntimeMissing[]) {
    super(`not posed by the runtime poser (stage ${RUNTIME_STAGE}), ${missing.length} construct(s) missing: ${missing.map(missingText).join('; ')}`);
    this.missing = missing;
  }
}

/** A call the runtime poser cannot answer: a name the model does not have, a time that is not finite. */
export class RuntimeInputError extends Error {}

/** Where refusals are gathered while a model compiles. */
export class Refusals {
  readonly model: RuntimeMissing[] = [];
  readonly byAnimation = new Map<string, RuntimeMissing[]>();
  constructor(private readonly admitted: ReadonlySet<RuntimeFeature>) {}

  /** Records the construct unless a plant admits it. The caller poses the construct as absent either way. */
  note(feature: RuntimeFeature, detail: string, animation: string | null = null): void {
    if (this.admitted.has(feature)) return;
    const m: RuntimeMissing = { feature, detail, animation };
    if (animation === null) this.model.push(m);
    else {
      const list = this.byAnimation.get(animation) ?? [];
      list.push(m);
      this.byAnimation.set(animation, list);
    }
  }
}
