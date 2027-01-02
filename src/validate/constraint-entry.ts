/**
 * Structural constraint-entry conversion for `src/validate.ts`.
 *
 * Links nothing from `@esotericsoftware/spine-core` (`CUR07`).
 */
import type { ConstraintEntry } from '../assertions/facts/constraints.ts';
import type { LoadedData } from './loaded-types.ts';

type LoadedConstraint = LoadedData['constraints'][number];
type TransformMixField = 'mixRotate' | 'mixX' | 'mixY' | 'mixScaleX' | 'mixScaleY' | 'mixShearY';

interface PhysicsConstraintLike {
  readonly name: string;
  readonly bone: { readonly name: string; readonly length: number };
  readonly x: number;
  readonly y: number;
  readonly rotate: number;
  readonly scaleX: number;
  readonly shearX: number;
  readonly setupPose: { readonly mix: number; readonly massInverse: number; readonly strength: number; readonly damping: number };
  readonly step: number;
}

interface PathConstraintLike {
  readonly name: string;
  readonly bones: readonly { readonly name: string }[];
  readonly slot: { readonly name: string };
  readonly setupPose: { readonly mixRotate: number; readonly mixX: number; readonly mixY: number };
}

interface SliderConstraintLike {
  readonly name: string;
  readonly animation: { readonly name: string; readonly timelines: readonly unknown[]; readonly duration: number } | null;
  readonly bone: { readonly name: string } | null;
  readonly loop: boolean;
  readonly scale: number;
  readonly setupPose: { readonly mix: number };
}

interface IkConstraintLike {
  readonly name: string;
  readonly bones: readonly { readonly name: string; readonly parent: { readonly name: string; readonly parent: unknown } | null }[];
  readonly target: { readonly name: string };
  readonly setupPose: { readonly mix: number };
}

interface TransformConstraintLike {
  readonly name: string;
  readonly bones: readonly { readonly name: string }[];
  readonly setupPose: Record<TransformMixField, number>;
  readonly properties: readonly { readonly to: readonly object[] }[];
}

export interface ConstraintEntryPredicates {
  asPhysics(c: LoadedConstraint): PhysicsConstraintLike | null;
  asPath(c: LoadedConstraint): PathConstraintLike | null;
  asSlider(c: LoadedConstraint): SliderConstraintLike | null;
  asIk(c: LoadedConstraint): IkConstraintLike | null;
  asTransform(c: LoadedConstraint): TransformConstraintLike | null;
  hasTransformMix(to: object, field: TransformMixField): boolean;
}

const TRANSFORM_MIX_FIELDS: readonly TransformMixField[] = ['mixRotate', 'mixX', 'mixY', 'mixScaleX', 'mixScaleY', 'mixShearY'];

/** Convert one loaded constraint into its assertion-facing `ConstraintEntry`. */
export function loadedConstraintEntry(c: LoadedConstraint, predicates: ConstraintEntryPredicates): ConstraintEntry {
  // Taken structurally rather than through `ConstraintData<T, P>`, whose two
  // type arguments the runtime itself fills with `any` — which `src/` may not write.
  const runtimeClass = (c as { constructor: { name: string } }).constructor.name.replace(/Data$/, '');
  const physics = predicates.asPhysics(c);
  if (physics !== null) {
    const pose = physics.setupPose;
    return {
      kind: 'physics',
      name: physics.name,
      runtimeClass,
      physics: {
        bone: physics.bone.name,
        boneLength: physics.bone.length,
        components: { x: physics.x, y: physics.y, rotate: physics.rotate, scaleX: physics.scaleX, shearX: physics.shearX },
        setup: { mix: pose.mix, massInverse: pose.massInverse, strength: pose.strength, damping: pose.damping },
        step: physics.step,
      },
    };
  }
  const path = predicates.asPath(c);
  if (path !== null) {
    const pose = path.setupPose;
    return { kind: 'path', name: path.name, runtimeClass, path: { bones: path.bones.map((b) => b.name), slot: path.slot.name, setup: { mixRotate: pose.mixRotate, mixX: pose.mixX, mixY: pose.mixY } } };
  }
  const slider = predicates.asSlider(c);
  if (slider !== null) {
    const animation = slider.animation;
    return {
      kind: 'slider',
      name: slider.name,
      runtimeClass,
      slider: {
        animation: animation ? { name: animation.name, timelines: animation.timelines.length, duration: animation.duration } : null,
        bone: slider.bone ? slider.bone.name : null,
        loop: slider.loop,
        scale: slider.scale,
        mix: slider.setupPose.mix,
      },
    };
  }
  const ik = predicates.asIk(c);
  if (ik !== null) {
    const secondAncestors: string[] = [];
    if (ik.bones.length === 2) {
      let at = ik.bones[1].parent;
      while (at !== null) {
        secondAncestors.push(at.name);
        at = at.parent as typeof at;
      }
    }
    return { kind: 'ik', name: ik.name, runtimeClass, ik: { bones: ik.bones.map((b) => b.name), target: ik.target.name, mix: ik.setupPose.mix, secondAncestors } };
  }
  const transform = predicates.asTransform(c);
  if (transform !== null) {
    const pose = transform.setupPose;
    return {
      kind: 'transform',
      name: transform.name,
      runtimeClass,
      transform: {
        bones: transform.bones.map((b) => b.name),
        mixes: TRANSFORM_MIX_FIELDS.map((field) =>
          transform.properties.some((from) => from.to.some((to) => predicates.hasTransformMix(to, field)))
            ? { field, setup: pose[field] }
            : null,
        ),
      },
    };
  }
  throw new Error(`a constraint of class ${runtimeClass} is none of the five kinds`);
}
