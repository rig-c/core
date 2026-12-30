/**
 * The 4.3 animation timeline catalogue, as data plus one walker.
 *
 * This lives on its own because two very different consumers need the same
 * enumeration and neither may drift from the other: `validate.ts` walks it to
 * check curve arrays (A05) and two-colour timelines (A12), and `diff.ts` walks
 * it to count what a rig actually keys. When it was inlined in the validator,
 * "which groups exist" was stated in one place and the comparison tool would
 * have had to restate it — and a second copy of a catalogue is a second copy
 * that goes stale silently.
 *
 * `PHYSICS_POSE_RULES` is here for that reason and no other: the
 * compiler refuses an out-of-range physics value a spec states, `A23` names one
 * in a file rigc did not write, and the two have to be the same criterion rather
 * than two readings of one (issue #610).
 *
 * Pure JSON reading. No spine-core, no filesystem. The line numbers cited are
 * into `SkeletonJson.ts` on branch 4.3; the field-by-field survey is in
 * `docs/SPEC_COVERAGE.md` part 1-8.
 */

export { CHANNELS_BY_KIND, SLOT_COLOR_CHANNELS, type SlotColorChannel, type TimelineKind } from './timelines/channels.ts';
export { float32Step } from './timelines/key-time.ts';
export { walkTimelines } from './timelines/walk.ts';
export {
  physicsBasisFor,
  physicsBasisSays,
  physicsKeyRefusal,
  physicsOutsideSays,
  type PhysicsBasisWitness,
  type PhysicsBoundBasis,
  type PhysicsJudgedPose,
  type PhysicsOutsideArm,
  type PhysicsPoseRule,
} from './timelines/physics-bounds.ts';
export { PHYSICS_POSE_RULES, physicsRuleFor } from './timelines/physics-rules.ts';
export { physicsStepStability, type PhysicsStepStability } from './timelines/physics-stability.ts';

/**
 * The seven modes a `sequence` key may state, in the runtime's own enum order
 * (`SequenceMode` in `attachments/Sequence.js`: `hold` 0 … `pingpongReverse` 6).
 *
 * 🚨 **The parser does not refuse a mode it does not know.** `readAnimation`
 * reads `SequenceMode[getValue(keyMap, "mode", "hold")]`, which is `undefined`
 * for a spelling outside the seven (and for a NUMBER, because the enum's reverse
 * mapping turns `3` into the string `"pingpong"`), and `setFrame` then stores
 * `undefined | (index << 4)` — mode bits 0, which is `hold`. Measured: a key
 * spelled `"pingPong"` loads without a word and shows its `index` frame for
 * the whole key. So every reader of a mode refuses anything outside this list,
 * by this list.
 *
 * It lives here for `SLOT_COLOR_CHANNELS`' reason: the motion parser refuses an
 * unknown mode in a spec, `A46` names one in a file rigc did not write, `ingest`
 * carries one, and the four have to be one list. The compiler links no runtime,
 * so a selftest control asks the linked one for its enum and holds this to it.
 */
export const SEQUENCE_MODES = ['hold', 'once', 'loop', 'pingpong', 'onceReverse', 'loopReverse', 'pingpongReverse'] as const;

/** One of `SEQUENCE_MODES`. */
export type SequenceModeName = (typeof SEQUENCE_MODES)[number];
