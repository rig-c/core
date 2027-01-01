/** Plan a deform animation's slider frames, pose them, and explain unreachable keys. */
export { type DialPlan, planDial, reachesOf } from './dials/plan.ts';
export { DIAL_TIME_EPSILON, type PoseOfFrame, poseDial } from './dials/pose.ts';
export { unreachableWhy } from './dials/diagnostics.ts';
