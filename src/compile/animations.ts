import { CompileError } from '../errors.ts';
import {
  type CompileResult,
  type MotionSpec,
  type MotionDeformTrack,
  type MotionIkTrack,
  type MotionSequenceTrack,
  type MotionTransformTrack,
  type MotionValueTrack,
} from '../types.ts';
import { EVERY_GLOBAL_PHYSICS } from '../motion.ts';
import { constraintAt, type RigSpec } from '../rig.ts';
import { SLOT_COLOR_CHANNELS } from '../timelines.ts';
import { type BoneTransform } from '../transform.ts';
import {
  type CompiledAnimation,
  type ModelAttachmentTimelines,
  type ModelBone,
  type ModelKey,
  type ModelTimelines,
} from '../model.ts';
import {
  CHANNEL_WORDS,
  BONE_TRACKS,
  CONSTRAINT_TRACK_FAMILIES,
  type ConstraintTrackFamily,
  constraintFamilyOf,
} from './keys-colour.ts';
import { deformGeometryOf } from './deform-geometry.ts';
import { checkMotionGroups, resolveTargets, resolveMemberTrack } from './motion-groups.ts';
import {
  compileConstraintTrack,
  compileDeformTrack,
  compileDrawOrder,
  compileEvents,
  compileSequenceTrack,
  compileValueTrack,
} from './motion-tracks.ts';
import { indexSlotAttachments, type SlotAttachmentIndex } from './slot-track.ts';
import type { buildSlots } from './slots.ts';
import type { buildConstraintTable } from './constraint-table.ts';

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
  compileTrack: (track: MotionValueTrack, motion: MotionSpec, animName: string, duration: number,
    target: string, shift: number, attachments: SlotAttachmentIndex, darkSlots: ReadonlySet<string>) => ModelKey[],
) {
  const { slots, skinTables, attachmentDepths, attachmentSoftMasks } = slotData;
  const { constraints, constraintDeclared, constraintKinds, constraintNamesOfKind, ikFlagsInEffect } = constraintData;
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
      const slotTimelines = new Map<string, ModelTimelines>();
      const boneTimelines = new Map<string, ModelTimelines>();
      /**
       * One table per constraint family, target -> timelines. The physics
       * timeline that names no constraint is filed under its own target,
       * `EVERY_GLOBAL_PHYSICS`, in the position its track holds among the
       * named ones (`CompiledAnimation`).
       */
      const familyTimelines: Record<ConstraintTrackFamily, Map<string, ModelTimelines>> = {
        physics: new Map(),
        path: new Map(),
        slider: new Map(),
      };
      /** `targets.get(target)`, made on first use — the map keeps the order targets are first keyed in. */
      const timelinesOf = (targets: Map<string, ModelTimelines>, target: string): ModelTimelines => {
        let timelines = targets.get(target);
        if (timelines === undefined) targets.set(target, (timelines = new Map()));
        return timelines;
      };
      const claimed = new Set<string>();
      let compiledDuration = 0;

      for (const track of anim.tracks) {
        const family = constraintFamilyOf(track);
        const isBoneTrack = family === null && track.property in BONE_TRACKS;
        const targets = resolveTargets(track, motion, animName);
        // Per-member values are one statement about every member, so they are
        // resolved for the whole track before any target is compiled — and the
        // resolved keys are what everything below sees, which is why `v` means
        // one thing from here down (`MotionValueTrack`).
        const perMember = resolveMemberTrack(track, animName, targets, bones, trackDerivations);
        targets.forEach((target, index) => {
          const resolved = perMember.get(target)!;
          // The timeline that names no constraint (issue #726). Resolved against
          // the constraints' own `…Global` flags rather than a name, and refused
          // when it reaches none — the runtime would walk every physics
          // constraint, skip each one, and the file would parse and do nothing.
          const everyGlobal = family === 'physics' && target === EVERY_GLOBAL_PHYSICS;
          if (everyGlobal && track.physics === undefined) {
            throw new CompileError(
              `animation "${animName}": group "${String(track.group)}" lists "${EVERY_GLOBAL_PHYSICS}", which is not a ` +
                `constraint but the target that names none — write it as the track's \`"physics": "${EVERY_GLOBAL_PHYSICS}"\``, 'CE_COMPILE_PHYSICS_GLOBAL_GROUP_MEMBER',
            );
          }
          if (everyGlobal) {
            const physics = constraints.filter((one) => one.kind === 'physics');
            const flag = `${track.property}Global`;
            const reached =
              track.property === 'reset'
                ? physics
                : physics.filter((one) => one[flag] === true);
            if (reached.length === 0) {
              throw new CompileError(
                `animation "${animName}" keys physics "${EVERY_GLOBAL_PHYSICS}" ${track.property}, the timeline that ` +
                  `names no constraint and drives every physics constraint ` +
                  (track.property === 'reset' ? 'the rig has' : `declaring "${flag}": true`) +
                  ', and ' +
                  (physics.length === 0
                    ? 'the rig declares no physics constraint'
                    : `none of ${physics.map((one) => `"${one.name}"`).join(', ')} does`) +
                  ' — it would parse and move nothing. ' +
                  (track.property === 'reset'
                    ? 'Declare a physics constraint, or remove the track'
                    : `Set "${flag}": true on the constraints it is for, or key one by name`), 'CE_COMPILE_PHYSICS_GLOBAL_TRACK_INERT',
              );
            }
          } else if (family !== null) {
            const label = CONSTRAINT_TRACK_FAMILIES[family].label;
            // Resolved by name AND by type in the parser
            // (`findConstraint(name, PathConstraintData)`), which returns null on
            // a type mismatch and makes `readAnimation` throw in the consumer's
            // process. Named here instead, where the motion file can be named too
            // — and looked up the same way, so a rig that declares `leg` under two
            // kinds sends each track to its own constraint.
            if (!constraintDeclared.has(constraintAt(family, target))) {
              const kinds = constraintKinds.get(target) ?? [];
              if (kinds.length > 0) {
                throw new CompileError(
                  `animation "${animName}" keys "${target}" as a ${label}, but the rig declares it as a "${kinds.join('"/"')}" ` +
                    'constraint — a timeline group resolves its target by name AND type, misses, and the loader throws', 'CE_COMPILE_CONSTRAINT_TRACK_TYPE_MISMATCH',
                );
              }
              const known = constraintNamesOfKind.get(family) ?? [];
              throw new CompileError(
                `animation "${animName}" keys unknown ${label} "${target}"` +
                  (known.length ? ` (the rig declares: ${known.join(', ')})` : `, and the rig declares no ${family} constraint at all`), 'CE_COMPILE_CONSTRAINT_TRACK_TARGET_UNKNOWN',
              );
            }
          } else if (isBoneTrack) {
            if (!boneNames.has(target)) {
              throw new CompileError(`animation "${animName}" keys unknown bone "${target}"`, 'CE_COMPILE_ANIMATION_BONE_UNKNOWN');
            }
          } else if (!slotNames.has(target)) {
            throw new CompileError(`animation "${animName}" targets unknown slot "${target}"`, 'CE_COMPILE_ANIMATION_SLOT_UNKNOWN');
          }
          // A timeline is a kind, a name and a property — `physics.leg.mix` and
          // `path.leg.mix` are two timelines on two constraints, so the claim
          // carries the family the target was resolved in (issue #692). The
          // sentence still names the pair the author wrote.
          const claim = `${family ?? (isBoneTrack ? 'bone' : 'slot')} ${target}.${track.property}`;
          if (claimed.has(claim)) {
            throw new CompileError(
              `animation "${animName}" has two tracks on ${target}.${track.property}; merge them into one track`, 'CE_COMPILE_ANIMATION_TRACK_DUPLICATE',
            );
          }
          claimed.add(claim);
          // Two colour timelines of one slot that pose a shared channel are not
          // two layers of it: each poses its channels at every time, the setup
          // value before its first key included, so the one the file states
          // later overwrites the other everywhere (`SLOT_COLOR_CHANNELS`). The
          // claim above cannot see it — `rgba` and `alpha` are two properties —
          // and before issue #730 nothing could reach it, because `rgba` and
          // `rgba2` were the only two and a slot keying both was already a
          // slot keying its light colour twice. Raised before any key is shaped:
          // the fault is the pair, not a key.
          if (family === null && !isBoneTrack) {
            const mine = SLOT_COLOR_CHANNELS[track.property] ?? [];
            for (const other of slotTimelines.get(target)?.keys() ?? []) {
              const shared = (SLOT_COLOR_CHANNELS[other] ?? []).filter((channel) => mine.includes(channel));
              if (shared.length === 0) continue;
              throw new CompileError(
                `animation "${animName}" slot "${target}": tracks "${other}" and "${track.property}" both key the slot's ` +
                  `${shared.map((channel) => CHANNEL_WORDS[channel]).join(' and ')} — a colour timeline poses its ` +
                  'channels at every time, its setup value before its first key included, so the one the file states ' +
                  'later overwrites the other everywhere and the first one\'s keys there are read by nothing. Key each ' +
                  'channel once: "rgb" and "alpha" move the light colour\'s two halves on their own key times, "rgba" ' +
                  'moves them together, and "rgb2" / "rgba2" add the dark colour', 'CE_COMPILE_COLOUR_TRACK_CHANNEL_OVERLAP',
              );
            }
          }

          const shift = (track.lag ?? 0) + (track.stagger ?? 0) * index;
          const keys =
            family !== null
              ? compileValueTrack(
                  refuseKeyOrder,
                  resolved,
                  motion,
                  animName,
                  anim.duration,
                  target,
                  shift,
                  CONSTRAINT_TRACK_FAMILIES[family].tracks,
                  CONSTRAINT_TRACK_FAMILIES[family].label,
                )
              : isBoneTrack
                ? compileValueTrack(refuseKeyOrder, resolved, motion, animName, anim.duration, target, shift, BONE_TRACKS, 'bone')
                : compileTrack(resolved, motion, animName, anim.duration, target, shift, attachmentIndex, darkSlots);
          for (const key of keys) compiledDuration = Math.max(compiledDuration, key.time);
          // The every-global physics timeline under its own target, `*`
          // (`everyGlobal`); the empty name is the Spine emitter's spelling.
          if (family !== null) timelinesOf(familyTimelines[family], target).set(track.property, keys);
          else if (isBoneTrack) timelinesOf(boneTimelines, target).set(track.property, keys);
          else timelinesOf(slotTimelines, target).set(track.property, keys);
        });
      }

      // -- constraint timelines: one unnamed timeline per constraint ---------
      //
      // `ik` and `transform` sit beside `tracks` rather than in it because their
      // keys carry named fields instead of one `v` — see `MotionAnimation.ik`.
      // The target is resolved by name AND by type: `findConstraint(name,
      // IkConstraintData)` misses a transform constraint of the same name and the
      // parser throws in the consumer's process, so the mismatch is named here.
      const constraintTimelines: Record<'ik' | 'transform', Map<string, ModelKey[]>> = {
        ik: new Map(),
        transform: new Map(),
      };
      for (const group of ['ik', 'transform'] as const) {
        // The array, the entries and their `constraint` names are shapes, so
        // they are `parseMotionSpec`'s; what is left here needs the rig's
        // constraint table.
        const tracks: Array<MotionIkTrack | MotionTransformTrack> = anim[group] ?? [];
        for (const track of tracks) {
          const name = track.constraint;
          if (!constraintDeclared.has(constraintAt(group, name))) {
            const kinds = constraintKinds.get(name) ?? [];
            if (kinds.length > 0) {
              throw new CompileError(
                `animation "${animName}" keys "${name}" as ${group === 'ik' ? 'an' : 'a'} ${group} constraint, but the rig declares it as a ` +
                  `"${kinds.join('"/"')}" constraint — the parser looks a timeline's target up by name AND type, misses, and throws`, 'CE_COMPILE_CONSTRAINT_TIMELINE_TYPE_MISMATCH',
              );
            }
            const known = constraintNamesOfKind.get(group) ?? [];
            throw new CompileError(
              `animation "${animName}" keys unknown ${group} constraint "${name}"; ` +
                (known.length
                  ? `the rig declares ${group} constraint(s): ${known.join(', ')}`
                  : `the rig declares no ${group} constraint at all`), 'CE_COMPILE_CONSTRAINT_TIMELINE_TARGET_UNKNOWN',
            );
          }
          if (constraintTimelines[group].has(name)) {
            throw new CompileError(
              `animation "${animName}" has two ${group} timelines on constraint "${name}"; ` +
                'the group holds one timeline per constraint, so merge them into one', 'CE_COMPILE_CONSTRAINT_TIMELINE_DUPLICATE',
            );
          }
          const keys = compileConstraintTrack(
            refuseKeyOrder,
            group,
            track,
            motion,
            animName,
            anim.duration,
            // The ik table, asked only by the ik group: `leg` may also be a
            // transform constraint, and a transform key set carries no flag for
            // the rig's booleans to be stamped onto (issue #692).
            group === 'ik' ? (ikFlagsInEffect.get(name) ?? {}) : {},
          );
          for (const key of keys) compiledDuration = Math.max(compiledDuration, key.time);
          constraintTimelines[group].set(name, keys);
        }
      }

      // -- deform timelines: keyed on a skin/slot/attachment triple ----------
      // skin -> slot -> attachment -> its `deform` and `sequence` keys: the two
      // timelines an attachment can carry, which is why the last level exists.
      const deformTimelines = new Map<string, Map<string, Map<string, ModelAttachmentTimelines>>>();
      /** The triple's entry, made on first use in the order triples are first keyed. */
      const attachmentTimelinesOf = (skin: string, slot: string): Map<string, ModelAttachmentTimelines> => {
        let bySlot = deformTimelines.get(skin);
        if (bySlot === undefined) deformTimelines.set(skin, (bySlot = new Map()));
        let byAttachment = bySlot.get(slot);
        if (byAttachment === undefined) bySlot.set(slot, (byAttachment = new Map()));
        return byAttachment;
      };
      const deformTracks: MotionDeformTrack[] = anim.deform ?? [];
      for (const track of deformTracks) {
        const skinName = track.skin ?? 'default';
        const at = `animation "${animName}" deform ${skinName}/${String(track.slot)}/${String(track.attachment)}`;
        const table = skinTables.get(skinName);
        if (!table) {
          throw new CompileError(
            `${at}: this rig emits no skin called "${skinName}" (it emits: ${[...skinTables.keys()].join(', ')})`, 'CE_COMPILE_ATTACHMENT_TIMELINE_SKIN_UNKNOWN',
          );
        }
        const perSlot = table[track.slot];
        if (!perSlot) {
          throw new CompileError(
            `${at}: skin "${skinName}" gives slot "${String(track.slot)}" no attachments` +
              (slotNames.has(track.slot) ? '' : ', and this rig does not declare that slot at all'), 'CE_COMPILE_ATTACHMENT_TIMELINE_SLOT_EMPTY',
          );
        }
        const attachment = perSlot[track.attachment];
        if (!attachment) {
          throw new CompileError(
            `${at}: slot "${track.slot}" in skin "${skinName}" has no attachment "${String(track.attachment)}" ` +
              `(it has: ${Object.keys(perSlot).join(', ')})`, 'CE_COMPILE_ATTACHMENT_TIMELINE_ATTACHMENT_UNKNOWN',
          );
        }
        if (deformTimelines.get(skinName)?.get(track.slot)?.has(track.attachment)) {
          throw new CompileError(`${at}: two deform timelines on one attachment; merge them into one`, 'CE_COMPILE_DEFORM_TIMELINE_DUPLICATE');
        }
        const sampledDepth = attachmentDepths.get(`${skinName}/${track.slot}/${track.attachment}`);
        const keys = compileDeformTrack(
          refuseKeyOrder,
          track,
          motion,
          animName,
          anim.duration,
          {
            ...deformGeometryOf(attachment, at, transforms),
            depth: (Array.isArray(sampledDepth) ? sampledDepth : sampledDepth?.z) ?? null,
            soft: attachmentSoftMasks.get(`${skinName}/${track.slot}/${track.attachment}`) ?? null,
          },
          deformTransforms,
          sampledDepth !== undefined && !Array.isArray(sampledDepth) ? sampledDepth.geometry : null,
        );
        for (const key of keys) compiledDuration = Math.max(compiledDuration, key.time);
        attachmentTimelinesOf(skinName, track.slot).set(track.attachment, { deform: keys });
      }

      // -- sequence timelines: the other attachment timeline (issue #729) -----
      // Same triple, same table: `readAnimation` reads both names out of one
      // attachment map, and one attachment may carry both. `deform` is written
      // first where both exist, which is the order the parser tests them in.
      const sequenceTracks: MotionSequenceTrack[] = anim.sequence ?? [];
      for (const track of sequenceTracks) {
        const skinName = track.skin ?? 'default';
        const at = `animation "${animName}" sequence ${skinName}/${String(track.slot)}/${String(track.attachment)}`;
        const table = skinTables.get(skinName);
        if (!table) {
          throw new CompileError(
            `${at}: this rig emits no skin called "${skinName}" (it emits: ${[...skinTables.keys()].join(', ')})`, 'CE_COMPILE_ATTACHMENT_TIMELINE_SKIN_UNKNOWN',
          );
        }
        const perSlot = table[track.slot];
        if (!perSlot) {
          throw new CompileError(
            `${at}: skin "${skinName}" gives slot "${String(track.slot)}" no attachments` +
              (slotNames.has(track.slot) ? '' : ', and this rig does not declare that slot at all'), 'CE_COMPILE_ATTACHMENT_TIMELINE_SLOT_EMPTY',
          );
        }
        const attachment = perSlot[track.attachment];
        if (!attachment) {
          throw new CompileError(
            `${at}: slot "${track.slot}" in skin "${skinName}" has no attachment "${String(track.attachment)}" ` +
              `(it has: ${Object.keys(perSlot).join(', ')})`, 'CE_COMPILE_ATTACHMENT_TIMELINE_ATTACHMENT_UNKNOWN',
          );
        }
        const keys = compileSequenceTrack(refuseKeyOrder, track, anim.duration, attachment, at);
        for (const key of keys) compiledDuration = Math.max(compiledDuration, key.time);
        const slot = attachmentTimelinesOf(skinName, track.slot);
        if (slot.get(track.attachment)?.sequence) {
          throw new CompileError(`${at}: two sequence timelines on one attachment; merge them into one`, 'CE_COMPILE_SEQUENCE_TIMELINE_DUPLICATE');
        }
        slot.set(track.attachment, { ...(slot.get(track.attachment) ?? {}), sequence: keys });
      }

      const drawOrder = anim.drawOrder ? compileDrawOrder(refuseKeyOrder, anim.drawOrder, animName, anim.duration, slots) : [];
      for (const key of drawOrder) compiledDuration = Math.max(compiledDuration, key.time);

      const eventKeys = anim.events ? compileEvents(anim.events, animName, anim.duration, rig.events ?? {}) : [];
      // An event timeline counts towards the animation's length the same as any
      // other: `readAnimation` takes the duration from the longest timeline it
      // built, and `EventTimeline.getDuration()` is its last frame like the rest.
      for (const key of eventKeys) compiledDuration = Math.max(compiledDuration, key.time);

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
