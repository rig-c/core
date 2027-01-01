// Motion spec (spec: "rigc-motion/1").
export type {
  EasingHandles, MotionMemberValues, MotionKey, BoneProperty, PhysicsProperty,
  PathProperty, SliderProperty, MotionTrack, MotionValueKey, MotionValueTrack,
} from './motion/value-tracks.ts';
export type {
  MotionPhysics, MotionIkKey, MotionIkTrack, MotionTransformKey, MotionTransformTrack,
} from './motion/constraints.ts';
export type {
  MotionDeformKey, MotionDeformTrack, MotionSequenceKey, MotionSequenceTrack,
} from './motion/attachment-tracks.ts';
export type {
  MotionDrawOrderOffset, MotionDrawOrderKey, MotionEventKey, MotionAnimation, MotionSetupSlot, MotionSpec, MotionMix,
} from './motion/spec.ts';
