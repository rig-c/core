/** The fold file's name inside an animation's frame directory, and its format tag. */
export const FOLDS_FILE = 'folds.json';
export const FOLDS_SPEC = 'rigc-folds/1';

/**
 * A triangle is degenerate when its height over its longest edge is at most
 * this share of the largest coordinate magnitude its attachment holds at that
 * pose (world units, or UV units for the UV triangle).
 *
 * 2⁻³⁰ ≈ 9.3e-10, chosen between two bounds that are both stated rather than
 * tuned:
 *
 * - **above the rounding**: a posed coordinate is a chain of bone transforms in
 *   doubles, each step rounding by half an ulp (2⁻⁵³) of numbers no larger than
 *   a few times the coordinate. 2⁻³⁰ is 2²³ ulps — eight million steps of
 *   headroom — so a sign this flags is never one a different rounding could
 *   have given the other way;
 * - **below anything drawn**: on a rig 10⁴ world units across it is 1e-5 world
 *   units, a hundred-thousandth of a pixel at one pixel per unit, so no triangle
 *   a picture can show is called degenerate.
 *
 * Relative to the attachment's own magnitude because the rounding is: a mesh at
 * 3,200 units from its origin carries 3,200 times the absolute noise of one at 1.
 */
export const DEGENERATE_SHARE = 2 ** -30;
