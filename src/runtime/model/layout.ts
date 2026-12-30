import { RUNTIME_PI } from '../../core/world.ts';

// A bone's local values, seven per bone.
export const L_X = 0;
export const L_Y = 1;
export const L_ROTATION = 2;
export const L_SCALE_X = 3;
export const L_SCALE_Y = 4;
export const L_SHEAR_X = 5;
export const L_SHEAR_Y = 6;
export const LOCALS = 7;
/** The local fields by the name a `ModelBone` gives them, in `L_*` order. */
export const LOCAL_FIELD_NAMES = ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY'] as const;

// A bone's world transform, six per bone: the matrix `[a b; c d]` and the origin.
export const W_A = 0;
export const W_B = 1;
export const W_C = 2;
export const W_D = 3;
export const W_X = 4;
export const W_Y = 5;
export const WORLDS = 6;

// The five inherit modes.
export const MODE_NORMAL = 0;
export const MODE_ONLY_TRANSLATION = 1;
export const MODE_NO_ROTATION_OR_REFLECTION = 2;
export const MODE_NO_SCALE = 3;
export const MODE_NO_SCALE_OR_REFLECTION = 4;

// How an attachment draws.
export const DRAW_NONE = 0;
export const DRAW_REGION = 1;
export const DRAW_MESH = 2;
export const DRAW_WEIGHTED = 3;

// An ik constraint's scaleY mode.
export const SCALE_Y_NONE = 0;
export const SCALE_Y_UNIFORM = 1;
export const SCALE_Y_VOLUME = 2;

// An ik constraint's three flags, packed.
export const IK_BEND_POSITIVE = 1;
export const IK_COMPRESS = 2;
export const IK_STRETCH = 4;

// A path constraint's position, spacing and rotate modes.
export const PATH_POSITION_FIXED = 0;
export const PATH_POSITION_PERCENT = 1;
export const PATH_SPACING_LENGTH = 0;
export const PATH_SPACING_FIXED = 1;
export const PATH_SPACING_PERCENT = 2;
export const PATH_SPACING_PROPORTIONAL = 3;
export const PATH_ROTATE_TANGENT = 0;
export const PATH_ROTATE_CHAIN = 1;
export const PATH_ROTATE_CHAIN_SCALE = 2;

/** Degrees to radians, with the runtime's pi (`src/core/world.ts`). */
export const RAD = RUNTIME_PI / 180;

export function ikFlags(bendPositive: boolean, compress: boolean, stretch: boolean): number {
  return (bendPositive ? IK_BEND_POSITIVE : 0) | (compress ? IK_COMPRESS : 0) | (stretch ? IK_STRETCH : 0);
}
