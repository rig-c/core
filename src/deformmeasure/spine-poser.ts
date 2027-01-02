/**
 * Spine-core pose recipes and dial adapter for `src/deformmeasure.ts`.
 *
 * Runtime constructors and enums are injected by the caller so this module
 * links nothing from `@esotericsoftware/spine-core` (`CUR07`).
 */
import type { SurveyMesh, SurveySkin } from '../deformstructure.ts';
import type { CombinedSurveyPoser, DialField } from '../deformsurvey.ts';
import type { Posable } from '../render.ts';
import { spinePose } from './mesh-pose.ts';

type SkeletonData = Posable['data'];
type Skin = SkeletonData['skins'][number];
type MeshConstructor = Parameters<typeof spinePose>[2];
type MeshPoseReading = ReturnType<Parameters<typeof spinePose>[1]['mesh']>;

interface BonePoseLike {
  rotation: number;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  shearY: number;
  validateLocalTransform(skeleton: SkeletonLike): void;
}

interface BoneLike {
  active: boolean;
  pose: Record<DialField, number>;
  appliedPose: BonePoseLike;
}

interface SliderDataLike {
  readonly name: string;
  readonly local: boolean;
  readonly loop: boolean;
  readonly animation: { readonly duration: number };
  readonly property: {
    value(skeleton: SkeletonLike, pose: BonePoseLike, local: boolean, offsets: number[]): number;
  };
}

interface SliderInstanceLike {
  readonly data: SliderDataLike;
  readonly active: boolean;
  readonly bone: BoneLike | null;
  readonly pose: { time: number };
  readonly appliedPose: { readonly mix: number; readonly time: number };
}

interface SkeletonLike {
  readonly skin: { readonly name: string } | null;
  readonly constraints: readonly object[];
  readonly slots: Parameters<typeof spinePose>[0]['slots'];
  setSkin(skin: Skin): void;
  setupPose(): void;
  update(delta: number): void;
  updateWorldTransform(physics: number): void;
}

interface AnimationStateLike {
  setAnimation(trackIndex: number, animationName: string, loop: boolean): void;
  update(delta: number): void;
  apply(skeleton: SkeletonLike): void;
}

export interface PoserDeps<SliderDataT extends SliderDataLike, SliderInstanceT extends SliderInstanceLike> {
  createSkeleton(data: SkeletonData): SkeletonLike;
  createState(data: SkeletonData): AnimationStateLike;
  isSlider(constraint: object): constraint is SliderInstanceT;
  meshConstructor: MeshConstructor;
  physicsReset: number;
  physicsUpdate: number;
  _sliderDataBrand?: SliderDataT;
}

/**
 * The `offsets` argument every `FromProperty.value` takes.
 *
 * `Slider.offsets` is a private all-zero array — a slider has no per-property
 * offset the way a transform constraint does — so this is that constant, spelled
 * out because it cannot be imported.
 */
const DIAL_ZERO_OFFSETS = [0, 0, 0, 0, 0, 0];

/**
 * A fresh skeleton with `skin` worn, which is what every pose below starts from.
 * Takes the `Skin` object by identity rather than by name so duplicate skin
 * names cannot round-trip to the wrong skin.
 */
function skeletonUnderSkin(
  createSkeleton: PoserDeps<SliderDataLike, SliderInstanceLike>['createSkeleton'],
  data: SkeletonData,
  skin: Skin | null,
): SkeletonLike {
  const skeleton = createSkeleton(data);
  if (skin !== null) skeleton.setSkin(skin);
  return skeleton;
}

/** The `Slider` on `skeleton` that `data` describes, or `null`. */
function sliderOn<SliderDataT extends SliderDataLike, SliderInstanceT extends SliderInstanceLike>(
  skeleton: SkeletonLike,
  data: SliderDataT,
  isSlider: (constraint: object) => constraint is SliderInstanceT,
): SliderInstanceT | null {
  for (const constraint of skeleton.constraints) {
    if (isSlider(constraint) && constraint.data === data) return constraint;
  }
  return null;
}

/**
 * The skeleton of `data`, posed by `animation` at `time`, with a fresh state
 * every call so a probe between two keys lands exactly on `time`.
 */
function poseAt<SliderDataT extends SliderDataLike, SliderInstanceT extends SliderInstanceLike>(
  deps: PoserDeps<SliderDataT, SliderInstanceT>,
  data: SkeletonData,
  skin: Skin | null,
  animation: string,
  time: number,
): SkeletonLike {
  const posed = skeletonUnderSkin(deps.createSkeleton, data, skin);
  const state = deps.createState(data);
  state.setAnimation(0, animation, false);
  posed.setupPose();
  posed.update(0);
  posed.updateWorldTransform(deps.physicsReset);
  state.update(time);
  state.apply(posed);
  posed.update(time);
  posed.updateWorldTransform(deps.physicsUpdate);
  return posed;
}

/** The survey's poses through spine-core — the recipes the survey has always taken (`poseAt`; the dial below). */
export function buildSpinePoser<
  MeshT extends MeshPoseReading,
  SliderDataT extends SliderDataLike,
  SliderInstanceT extends SliderInstanceLike,
>(
  data: SkeletonData,
  links: {
    skin(handle: SurveySkin | null): Skin | null;
    mesh(handle: SurveyMesh): MeshT;
    slider(handle: { readonly name: string }): SliderDataT;
  },
  deps: PoserDeps<SliderDataT, SliderInstanceT>,
): CombinedSurveyPoser {
  const toPoseSkeleton = (skeleton: SkeletonLike): Parameters<typeof spinePose>[0] =>
    skeleton as unknown as Parameters<typeof spinePose>[0];
  return {
    track: (skin, animation, time) =>
      spinePose(toPoseSkeleton(poseAt(deps, data, links.skin(skin), animation, time)), links, deps.meshConstructor),
    combination: (skin, inputs) => {
      const skeleton = skeletonUnderSkin(deps.createSkeleton, data, links.skin(skin));
      skeleton.setupPose();
      skeleton.update(0);
      for (const { slider, field, value } of inputs) {
        const instance = sliderOn(skeleton, links.slider(slider), deps.isSlider);
        if (instance === null) throw new Error(`the skeleton has no slider "${slider.name}" to pose`);
        if (field === null) instance.pose.time = value;
        else {
          if (instance.bone === null) throw new Error(`slider "${slider.name}" has no driving bone`);
          instance.bone.pose[field] = value;
        }
      }
      skeleton.updateWorldTransform(deps.physicsReset);
      const applied = new Map<string, number>();
      for (const instance of skeleton.constraints) {
        if (!deps.isSlider(instance) || !instance.active || instance.bone?.active === false || instance.appliedPose.mix === 0) continue;
        const { animation, loop, name } = instance.data;
        const { time } = instance.appliedPose;
        // A bone-driven, zero-duration loop has all its keys at zero. The
        // runtime reaches those keys even when Slider.update produced NaN.
        const sample = loop && animation.duration === 0 && instance.bone !== null ? 0 : time;
        applied.set(name, loop && animation.duration !== 0 ? sample % animation.duration : sample);
      }
      return { pose: spinePose(toPoseSkeleton(skeleton), links, deps.meshConstructor), applied };
    },
    dial: (skin, handle) => {
      const slider = links.slider(handle);
      const skeleton = skeletonUnderSkin(deps.createSkeleton, data, links.skin(skin));
      const instance = sliderOn(skeleton, slider, deps.isSlider);
      if (instance === null) return null;
      const bone = instance.bone;
      return {
        hasBone: bone !== null,
        base: (field) => {
          skeleton.setupPose();
          return (bone as BoneLike).pose[field];
        },
        // `Slider.update`'s own reading, at its own point in the update: the
        // setup pose, `update(0)`, the field (or the time) written, `Physics.reset`.
        at: (field, candidate) => {
          skeleton.setupPose();
          skeleton.update(0);
          if (field !== null && bone !== null) bone.pose[field] = candidate;
          else instance.pose.time = candidate;
          skeleton.updateWorldTransform(deps.physicsReset);
          if (field === null || bone === null) return { read: candidate, applied: instance.appliedPose.time };
          if (slider.local) bone.appliedPose.validateLocalTransform(skeleton);
          return { read: slider.property.value(skeleton, bone.appliedPose, slider.local, DIAL_ZERO_OFFSETS), applied: instance.appliedPose.time };
        },
        pose: () => spinePose(toPoseSkeleton(skeleton), links, deps.meshConstructor),
      };
    },
  };
}
