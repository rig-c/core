import { CompileError } from '../../errors.ts';
import { type CompileResult, type MotionAnimation, type MotionSpec, type MotionValueTrack } from '../../types.ts';
import { EVERY_GLOBAL_PHYSICS } from '../../motion.ts';
import { constraintAt } from '../../rig.ts';
import { SLOT_COLOR_CHANNELS } from '../../timelines.ts';
import { type ModelBone, type ModelKey, type ModelTimelines } from '../../model.ts';
import { BONE_TRACKS, CHANNEL_WORDS, CONSTRAINT_TRACK_FAMILIES, type ConstraintTrackFamily, constraintFamilyOf } from '../keys-colour.ts';
import { resolveTargets, resolveMemberTrack } from '../motion-groups.ts';
import { compileValueTrack } from '../motion-tracks.ts';
import type { SlotAttachmentIndex } from '../slot-track.ts';
import type { buildConstraintTable } from '../constraint-table.ts';

export type CompileSlotKeys = (track: MotionValueTrack, motion: MotionSpec, animName: string, duration: number,
  target: string, shift: number, attachments: SlotAttachmentIndex, darkSlots: ReadonlySet<string>) => ModelKey[];

export function buildValueTimelines(
  animName: string,
  anim: MotionAnimation,
  motion: MotionSpec,
  bones: ModelBone[],
  boneNames: ReadonlySet<string>,
  slotNames: ReadonlySet<string>,
  attachmentIndex: SlotAttachmentIndex,
  darkSlots: ReadonlySet<string>,
  { constraints, constraintDeclared, constraintKinds, constraintNamesOfKind }: Pick<ReturnType<typeof buildConstraintTable>,
    'constraints' | 'constraintDeclared' | 'constraintKinds' | 'constraintNamesOfKind'>,
  trackDerivations: CompileResult['trackDerivations'],
  refuseKeyOrder: Parameters<typeof compileValueTrack>[0],
  compileTrack: CompileSlotKeys,
  includeKeyTimes: (keys: readonly ModelKey[]) => void,
) {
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
      includeKeyTimes(keys);
      // The every-global physics timeline under its own target, `*`
      // (`everyGlobal`); the empty name is the Spine emitter's spelling.
      if (family !== null) timelinesOf(familyTimelines[family], target).set(track.property, keys);
      else if (isBoneTrack) timelinesOf(boneTimelines, target).set(track.property, keys);
      else timelinesOf(slotTimelines, target).set(track.property, keys);
    });
  }
  return { slotTimelines, boneTimelines, familyTimelines };
}
