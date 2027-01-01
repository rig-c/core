import { CompileError } from '../../errors.ts';
import { type CompileResult, type MotionSpec } from '../../types.ts';
import { type RigSpec } from '../../rig.ts';
import { type BoneTransform } from '../../transform.ts';
import { type CompiledAnimation, type ModelBone, type ModelKey } from '../../model.ts';
import { checkMotionGroups } from '../motion-groups.ts';
import { compileDrawOrder, compileEvents, type compileValueTrack } from '../motion-tracks.ts';
import { indexSlotAttachments } from '../slot-track.ts';
import type { buildSlots } from '../slots.ts';
import type { buildConstraintTable } from '../constraint-table.ts';
import { buildValueTimelines, type CompileSlotKeys } from './value-tracks.ts';
import { buildConstraintTimelines } from './constraint-timelines.ts';
import { buildAttachmentTimelines } from './attachment-timelines.ts';

const FRAME = 1 / 60;

export function buildAnimations(
  rig: RigSpec,
  motion: MotionSpec,
  bones: ModelBone[],
  boneNames: Set<string>,
  transforms: Map<string, BoneTransform>,
  slotData: ReturnType<typeof buildSlots>,
  constraintData: ReturnType<typeof buildConstraintTable>,
  withMotionSource: <T>(fn: () => T) => T,
  refuseKeyOrder: Parameters<typeof compileValueTrack>[0],
  compileTrack: CompileSlotKeys,
) {
  const { slots, skinTables } = slotData;
  // Deform keys that stated a model instead of a run (issue #294). Declared here
  // rather than inside the animation loop because `explain` reports it across
  // every animation, and appended in emit order so the report reads in the order
  // the file does.
  const deformTransforms: CompileResult['deformTransforms'] = [];
  /** Group-track keys whose per-member values were stated or derived (issue #295). */
  const trackDerivations: CompileResult['trackDerivations'] = [];
  // -- 5. animations ---------------------------------------------------------
  const attachmentIndex = indexSlotAttachments(skinTables);
  // The model's animations, in the motion spec's order; `emitAnimations` keys
  // them in the editor's at assembly.
  const animations = new Map<string, CompiledAnimation>();
  const durations = new Map<string, number>();
  const slotNames = new Set(slots.map((s) => s.name));
  // Which slots an `rgba2` timeline may be keyed on: the model slots with a
  // `dark` — the slots the file is emitted from, which `emitSlots` writes each
  // `dark` of (issue #919) — for the same reason `attachmentIndex` is built off
  // the skin tables: what the runtime does with a timeline depends on the file,
  // not on the spec that produced it. A slot whose `dark` never reached the
  // artifact is a slot the runtime allocates no dark colour for (issue #690).
  const darkSlots = new Set(slots.filter((s) => s.dark !== undefined).map((s) => s.name));

  withMotionSource(() => {
    checkMotionGroups(motion);
    for (const [animName, anim] of Object.entries(motion.animations)) {
      durations.set(animName, anim.duration);
      let compiledDuration = 0;
      const includeKeyTimes = (keys: readonly ModelKey[]): void => {
        for (const key of keys) compiledDuration = Math.max(compiledDuration, key.time);
      };
      const { slotTimelines, boneTimelines, familyTimelines } = buildValueTimelines(
        animName, anim, motion, bones, boneNames, slotNames, attachmentIndex, darkSlots, constraintData,
        trackDerivations, refuseKeyOrder, compileTrack, includeKeyTimes,
      );
      const constraintTimelines = buildConstraintTimelines(
        animName, anim, motion, constraintData, refuseKeyOrder, includeKeyTimes,
      );
      const deformTimelines = buildAttachmentTimelines(
        animName, anim, motion, transforms, slotNames, slotData, deformTransforms, refuseKeyOrder, includeKeyTimes,
      );

      const drawOrder = anim.drawOrder ? compileDrawOrder(refuseKeyOrder, anim.drawOrder, animName, anim.duration, slots) : [];
      includeKeyTimes(drawOrder);

      const eventKeys = anim.events ? compileEvents(anim.events, animName, anim.duration, rig.events ?? {}) : [];
      // An event timeline counts towards the animation's length the same as any
      // other: `readAnimation` takes the duration from the longest timeline it
      // built, and `EventTimeline.getDuration()` is its last frame like the rest.
      includeKeyTimes(eventKeys);

      // Rule 4: the declared duration is verified, because skeleton JSON does not
      // carry one — the loader takes the max key time.
      //
      // This arm is about the DECLARED DURATION being wrong, so it compares one
      // number per animation and tolerates a frame of it. The other arm —
      // `checkKeyTime`, above, per key — is about a key landing past the end, and
      // a frame is 16,667 times too coarse to see one. Both are needed: this one
      // catches an animation that stops a second early, and only that one catches
      // a key on a track whose neighbour already sits on the declared duration.
      if (Math.abs(compiledDuration - anim.duration) > FRAME) {
        throw new CompileError(
          `animation "${animName}" declares duration ${anim.duration}s but its last key is at ${compiledDuration}s`, 'CE_COMPILE_ANIMATION_DURATION_MISMATCH',
        );
      }
      // The model's record of the animation. Which groups the file carries, in
      // what order and under what spelling is the Spine emitter's
      // (`emitAnimation`: `readAnimation`'s reading order, each group only when
      // non-empty).
      animations.set(animName, {
        duration: anim.duration,
        bones: boneTimelines,
        slots: slotTimelines,
        constraints: {
          ik: constraintTimelines.ik,
          transform: constraintTimelines.transform,
          path: familyTimelines.path,
          physics: familyTimelines.physics,
          slider: familyTimelines.slider,
        },
        attachments: deformTimelines,
        drawOrder,
        events: eventKeys,
      });
    }
  });

  return { animations, declaredDurations: Object.fromEntries(durations), deformTransforms, trackDerivations };
}
