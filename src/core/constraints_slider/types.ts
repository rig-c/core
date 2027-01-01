import type { ModelBone } from '../../model.ts';
import type { CoreAnimationTimelines, CoreKey } from '../animation/timelines.ts';
import type { TransformProperty } from '../constraints/records.ts';
import type { CorePhysicsTimeline } from '../constraints_physics/timelines.ts';

/** A slider, read: its animation's timelines and every setup value of the bones they key, so it can be applied with no other part of the document. */
export interface CoreSliderRecord {
  kind: 'slider';
  name: string;
  animation: string;
  timelines: CoreAnimationTimelines;
  /** Its animation's physics timelines, in the animation's order (issue #1049) — set by `readModel` once the animations' constraint timelines are read, which is after the records. */
  physics: readonly CorePhysicsTimeline[];
  /** The setup bones its animation keys, by name — what a non-additive key's value is added to. */
  setup: ReadonlyMap<string, ModelBone>;
  additive: boolean;
  loop: boolean;
  mix: number;
  time: number;
  /** The dial, or `null` for the bone-less form. */
  bone: string | null;
  property: TransformProperty;
  from: number;
  to: number;
  scale: number;
  local: boolean;
  skin: boolean;
  /** An applied skin's `slider` list names it — what applies a skin-required one (`../constraints.ts`'s header); set per skin view by `underSkin` in `../index.ts`. */
  listedBySkin: boolean;
}

/** One slider's timelines in one animation: the `time` and `mix` keys, `null` where not keyed. */
export interface CoreSliderTimeline {
  name: string;
  time: CoreKey[] | null;
  mix: CoreKey[] | null;
}

/** A slider as it was applied: its animation, at which time, with which alpha — what the slots are posed from after the bones. */
export interface SliderApplication {
  name: string;
  /** The property or setup time read at this slider's point in constraint order. */
  input: number;
  timelines: CoreAnimationTimelines;
  at: number;
  alpha: number;
  /** The slider's `additive` — how its deform timelines blend (`../deform.ts`). */
  additive: boolean;
  /** #969: the time it stored — `sliderTime`, before the animation's loop wrap — what the runtime's `SliderPose.time` reads (`../hooks.ts`). */
  time: number;
}
