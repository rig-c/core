/**
 * A **depth map** as a mesh input: a greyscale sheet, in the part's own pixel
 * grid, that says how far in front of the turn axis each pixel sits.
 *
 * ## Why this is an input and not a measurement
 *
 * `yaw` and `pitch` (`src/deformgen.ts`) turn a part by treating it as painted
 * on a cylinder: a vertex at `u` off the axis gets `z = √(radius² − u²)`, and
 * the key is that rotation projected back to the screen. One radius per
 * attachment is a whole model of a shape, and it is the right model for a
 * fringe or a plate that really does bend like a barrel.
 *
 * It is the wrong model for a face. A nose is not on the skull's cylinder, an
 * ear is behind it, and no single radius puts both where they are — the
 * cylinder answers "how far off the axis is this column" when the question is
 * "how far forward is this pixel". A depth map answers the second question
 * directly, per vertex, and the arithmetic downstream does not otherwise
 * change: the same closed form runs, with `z` read instead of derived.
 *
 * ⚠️ **The map is relative and rigc does not make it absolute.** 8 bits of
 * level say nothing about world units, so `zScale` — how far apart level 0 and
 * level 255 are — is an authored number, exactly like `radius` was. rigc
 * refuses to guess it, records the map's digest so a claim can name which sheet
 * produced it, and reports the range it actually sampled. What it will not do
 * is measure a plate and invent a depth from it.
 *
 * ## The tone curve, and why it lives here
 *
 * A consumer that renders the same sheet in a shader applies a tone curve
 * before displacing anything — gamma, contrast, bias. If rigc sampled the raw
 * level and the shader sampled a curved one, the mesh and the shader would be
 * two different surfaces and the cross-check between them (#382's positive
 * control) would compare nothing. So the curve is stated in the spec, applied
 * here, and written into the report in the form the consumer can compare
 * against.
 *
 * Order of operations, fixed and stated because every one of them is a place
 * two implementations can silently disagree:
 *
 *   1. **bilinear sample of the RAW level**, at pixel centres — this is what a
 *      GPU's linear filter does, and doing it after the curve would filter a
 *      different function;
 *   2. **`near`**, which turns a level into a nearness in 0..1;
 *   3. **the tone curve**, clamped back into 0..1;
 *   4. **`zScale`**, which is the only step carrying units.
 */
import { validateZScale } from './depth/inputs.ts';
import { validateTone, type DepthTone } from './depth/sampling.ts';

export { DepthError } from './depth/inputs.ts';
export {
  DEPTH_TONE_IDENTITY, depthDigest, sampleDepth, sampleLevel, toneLevel,
  type DepthMap, type DepthNear, type DepthTone,
} from './depth/sampling.ts';
export { compareTurnFields, turnDisplacement, type FieldAgreement } from './depth/fields.ts';
export { depthStepLevels, foldPrecedes, type FoldLimit } from './depth/fold.ts';
export { turnCeiling, type TurnCeiling } from './depth/ceiling.ts';

// The compiler relays these messages. Keep direct calls here so the guide
// census can follow both validators from the compiler's catch site.
export function checkTone(tone: DepthTone, where: string): void {
  validateTone(tone, where);
}

export function checkZScale(zScale: number, where: string): void {
  validateZScale(zScale, where);
}
