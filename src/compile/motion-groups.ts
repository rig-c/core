import {
  type MotionTrack,
  type MotionSpec,
  type MotionMemberValues,
  type CompileResult,
  type MotionValueTrack,
  type MotionValueKey,
} from '../types.ts';
import {
  CONSTRAINT_TRACK_TARGETS,
  constraintFamilyOf,
  CONSTRAINT_TRACK_FAMILIES,
  BONE_TRACKS,
  SLOT_TRACKS,
  PHYSICS_TRACKS,
  keyTime,
  onModelGrid,
} from './keys-colour.ts';
import { CompileError } from '../errors.ts';
import { type ModelBone } from '../model.ts';
import { TRACK_DERIVE_PROJECTIONS, type TrackDeriveMember, evaluateTrackDerive } from '../trackgen.ts';

export function resolveTargets(track: MotionTrack, motion: MotionSpec, animName: string): string[] {
  const targetFields = ['slot', 'group', 'bone', ...CONSTRAINT_TRACK_TARGETS] as const;
  const named = targetFields.filter((field) => track[field] !== undefined);
  if (named.length > 1) {
    throw new CompileError(
      `animation "${animName}": a track names more than one target (${named.join(', ')}); the list is ` +
        `${targetFields.join('/')} and a track names exactly one`, 'CE_COMPILE_TRACK_TARGETS_MULTIPLE',
    );
  }
  const family = constraintFamilyOf(track);
  if (family) {
    const { tracks, label } = CONSTRAINT_TRACK_FAMILIES[family];
    const direct = track[family];
    const who = direct === undefined ? `group "${String(track.group)}"` : `${label} "${direct}"`;
    if (!(track.property in tracks)) {
      throw new CompileError(
        `animation "${animName}": ${who} has no timeline "${track.property}" (it has: ${Object.keys(tracks).join(', ')})`, 'CE_COMPILE_CONSTRAINT_TRACK_PROPERTY_UNKNOWN',
      );
    }
    if (direct !== undefined) return [direct];
    const members = motion.groups?.[String(track.group)];
    if (!members) throw new CompileError(`animation "${animName}": unknown group "${String(track.group)}"`, 'CE_COMPILE_ANIMATION_GROUP_UNKNOWN');
    return members;
  }
  // A constraint timeline with no constraint named. Worth its own refusal: the
  // property names a family, so the message can say which field would carry it
  // rather than leaving the track to be read as a slot track and refused for
  // targeting a slot nobody declared.
  const owning = CONSTRAINT_TRACK_TARGETS.filter((f) => track.property in CONSTRAINT_TRACK_FAMILIES[f].tracks);
  if (owning.length) {
    throw new CompileError(
      `animation "${animName}": "${track.property}" is a ${owning.map((f) => CONSTRAINT_TRACK_FAMILIES[f].label).join(' / ')} ` +
        `timeline, and this track names no constraint — put the name in "${owning.join('" or "')}"`, 'CE_COMPILE_CONSTRAINT_TRACK_TARGET_MISSING',
    );
  }
  const isBoneTrack = track.property in BONE_TRACKS;
  if (isBoneTrack && !track.bone && !track.group) {
    throw new CompileError(`animation "${animName}": "${track.property}" is a bone track but no bone is named`, 'CE_COMPILE_BONE_TRACK_TARGET_MISSING');
  }
  if (!isBoneTrack && track.bone) {
    // The bone family's sibling of `compileTrack`'s slot refusal, raised here for
    // the same reason it is raised there: before any key is shaped, and printed
    // from the dispatch table itself. What it replaces named the SLOT family for
    // a property that is usually in no family at all, and enumerated nothing
    // (issue #656). The tail clause is the one case where the old sentence was
    // true — `rgba` and `attachment` really are slot timelines — so the redirect
    // survives as a clause instead of as the whole message, and it is read off
    // `SLOT_TRACKS` rather than spelled again. A constraint property never
    // reaches here: `owning` above refuses it with the field that carries it.
    throw new CompileError(
      `animation "${animName}" bone "${track.bone}" has no timeline "${track.property}" ` +
        `(it has: ${Object.keys(BONE_TRACKS).join(', ')})` +
        (track.property in SLOT_TRACKS ? `. "${track.property}" is a slot timeline — put the name in "slot"` : ''), 'CE_COMPILE_BONE_TRACK_PROPERTY_UNKNOWN',
    );
  }
  if (track.bone) return [track.bone];
  if (track.slot) return [track.slot];
  if (track.group) {
    // A group's members are bones, slots or physics constraints depending on the
    // property, which is what lets `stagger` express a lag across them: four
    // members, one track, a few frames apart — the difference between a ring
    // following the part and two objects moving together, which reads as a
    // composite.
    const members = motion.groups?.[track.group];
    if (!members) throw new CompileError(`animation "${animName}": unknown group "${track.group}"`, 'CE_COMPILE_ANIMATION_GROUP_UNKNOWN');
    // 🚨 The group is the one target shape whose FAMILY is decided by the
    // property, and three tables decide it: `constraintFamilyOf` asks
    // `property in PHYSICS_TRACKS`, this function asks `property in BONE_TRACKS`,
    // and what neither claims falls through to the slot branch. So a property in
    // no table left the dispatch with no family at all and the track was read as
    // a slot track — the first member was then refused for not being a slot
    // (`animation "A" targets unknown slot "rim_grip_a"` on a group of bones and
    // a misspelled bone property), or, when the members really were slots, with
    // the slot table alone on a family nothing had determined (issue #661).
    //
    // Raised AFTER the group's own existence check, because "group G has no
    // timeline P" would otherwise assert a group the file does not declare, and
    // BEFORE the members are resolved against the rig or any key is shaped: the
    // property is what the dispatch reads first, so it is what the refusal is
    // about. All three lists come from the objects the dispatch reads, so none
    // of them can drift from the emitter that owns it. A property that IS in
    // `PHYSICS_TRACKS` never reaches this line — `constraintFamilyOf` returns
    // `physics` for a group track that names one, and the family branch above
    // has already returned — and a path or slider property is refused further up
    // with the field its constraint's name goes in.
    if (!(track.property in BONE_TRACKS) && !(track.property in SLOT_TRACKS)) {
      throw new CompileError(
        `animation "${animName}" group "${track.group}" has no timeline "${track.property}" ` +
          `(a bone group has: ${Object.keys(BONE_TRACKS).join(', ')}; ` +
          `a slot group has: ${Object.keys(SLOT_TRACKS).join(', ')}; ` +
          `a ${CONSTRAINT_TRACK_FAMILIES.physics.label} group has: ${Object.keys(PHYSICS_TRACKS).join(', ')})`, 'CE_COMPILE_GROUP_TRACK_PROPERTY_UNKNOWN',
      );
    }
    return members;
  }
  throw new CompileError(`animation "${animName}": a track targets neither slot nor group`, 'CE_COMPILE_TRACK_TARGET_MISSING');
}

/**
 * The `groups` table itself, checked once before any animation reads it.
 *
 * ⭐ **A member named twice is refused here and nowhere else.** JSON collapses a
 * repeated object key silently, so a repeat inside a `v` map or a `depth` map is
 * unreachable by the time `JSON.parse` is done with it — the group declaration
 * is the one place a repeated member survives into the data, and it is also the
 * place that decides `stagger`'s member order. A duplicate there used to reach
 * the per-target loop and come back as *"animation X has two tracks on
 * eye_l.translatex; merge them"* — true of nothing the author wrote, and it
 * names the wrong file.
 *
 * An **empty** group is refused for the reason a vacuous assertion is: a track
 * naming one compiles no timeline at all, reports nothing, and gates green.
 */
export function checkMotionGroups(motion: MotionSpec): void {
  for (const [name, members] of Object.entries(motion.groups ?? {})) {
    if (!Array.isArray(members)) {
      throw new CompileError(`group "${name}" is ${JSON.stringify(members)}; it is an array of member names`, 'CE_COMPILE_GROUP_MEMBERS_NOT_ARRAY');
    }
    if (members.length === 0) {
      throw new CompileError(
        `group "${name}" declares no members, so every track naming it would compile no timeline and gate green`, 'CE_COMPILE_GROUP_MEMBERS_EMPTY',
      );
    }
    const seen = new Set<string>();
    members.forEach((member, i) => {
      if (typeof member !== 'string' || member.length === 0) {
        throw new CompileError(`group "${name}" member ${i} is ${JSON.stringify(member)}; it is a bone or slot name`, 'CE_COMPILE_GROUP_MEMBER_NOT_NAME');
      }
      if (seen.has(member)) {
        throw new CompileError(
          `group "${name}" names member "${member}" twice (at index ${members.indexOf(member)} and ${i}). ` +
            'Member order is what `stagger` counts and what a per-member value map is read against, so a repeat is ' +
            'two different delays and two different values for one bone.', 'CE_COMPILE_GROUP_MEMBER_DUPLICATE',
        );
      }
      seen.add(member);
    });
  }
}

/** Is this `v` the per-member map rather than one value? */
function isMemberValues(v: unknown): v is MotionMemberValues {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Resolve a track's values **per target**: a plain `v` unchanged, a stated `v`
 * map split up, or a `derive` model evaluated — plus the report `explain` prints
 * (issue #295).
 *
 * Every track goes through here, and a track with no per-member value in it
 * comes out holding exactly the keys it went in with. That is deliberate: it
 * makes "`v` means one thing below this line" a property of the type
 * (`MotionValueTrack`) rather than of a branch somebody has to remember.
 *
 * ## Why the whole track is resolved at once
 *
 * Because a model is **one statement about all the members**, and the report has
 * to be able to print them side by side. Evaluating per target would run the
 * closed form once per member, produce N reports of one row each, and lose the
 * only arrangement in which a wrong sign is visible.
 */
export function resolveMemberTrack(
  track: MotionTrack,
  animName: string,
  targets: readonly string[],
  bones: readonly ModelBone[],
  derivations: CompileResult['trackDerivations'],
): Map<string, MotionValueTrack> {
  const carriesMap = track.keys.some((key) => isMemberValues(key.v));
  const carriesModel = track.keys.some((key) => key.derive !== undefined);

  const targetKind: 'group' | 'bone' = track.group === undefined ? 'bone' : 'group';
  const target = track.group ?? track.bone ?? String(targets[0]);
  const at = `animation "${animName}" ${targetKind} "${target}" ${track.property}`;
  if ((carriesMap || carriesModel) && track.group === undefined && track.bone === undefined) {
    throw new CompileError(
      `${at}: per-member values need a target whose members are named — put them on a track that names a "group", or ` +
        'a "bone" for the one-member case', 'CE_COMPILE_MEMBER_VALUES_TARGET_UNNAMED',
    );
  }
  if (carriesMap && targetKind === 'bone') {
    throw new CompileError(
      `${at}: a per-member "v" map names members, and a bone track has one target rather than members. Write the ` +
        'value directly, or move the track onto a group.', 'CE_COMPILE_BONE_MEMBER_VALUE_MAP',
    );
  }

  // The setup coordinate a `derive` kind reads, and the parent it is measured in.
  // Resolved here rather than in `src/trackgen.ts` because the rig is the
  // compiler's to read: the model gets numbers that already mean one thing.
  const boneOf = new Map(bones.map((b) => [b.name, b]));
  const perTarget = new Map<string, MotionValueKey[]>();
  for (const name of targets) perTarget.set(name, []);

  for (const key of track.keys) {
    const where = `${at} (t=${key.t})`;
    if (key.derive !== undefined && isMemberValues(key.v)) {
      throw new CompileError(
        `${where}: this key carries both a "derive" model and a per-member "v" map — two answers to one question. ` +
          'The model states the arithmetic and the depths that produced the numbers; the map states the numbers. ' +
          'Pick one.', 'CE_COMPILE_MEMBER_DERIVE_AND_VALUE_MAP',
      );
    }
    if (key.derive === undefined) {
      // Either a plain value (every member gets it, as today) or a stated map.
      if (!isMemberValues(key.v)) {
        for (const name of targets) perTarget.get(name)!.push({ ...key, v: key.v as number[] | string | null });
        continue;
      }
      const table = key.v;
      const known = new Set(targets);
      for (const named of Object.keys(table)) {
        if (!known.has(named)) {
          throw new CompileError(
            `${where}: the value map names "${named}", which group "${target}" does not declare ` +
              `(its members are: ${targets.join(', ')})`, 'CE_COMPILE_MEMBER_VALUE_NAME_UNKNOWN',
          );
        }
      }
      const row: Array<{ member: string; value: number[] | string | null }> = [];
      for (const name of targets) {
        if (!(name in table)) {
          throw new CompileError(
            `${where}: the value map states no value for member "${name}" ` +
              `(it states: ${Object.keys(table).join(', ') || 'nothing'}). ` +
              'A member is refused rather than defaulted: an absent value is exactly the thing a map of six is ' +
              'written to make visible, and defaulting it to the identity would key that one bone with a different ' +
              'motion in silence.', 'CE_COMPILE_MEMBER_VALUE_MISSING',
          );
        }
        const value = table[name];
        perTarget.get(name)!.push({ ...key, v: value });
        row.push({ member: name, value });
      }
      derivations.push({
        animation: animName,
        target,
        targetKind,
        property: track.property,
        time: keyTime(key.t + (track.lag ?? 0)),
        authoredTime: key.t,
        model: null,
        members: row,
      });
      continue;
    }

    // A stated model. The members' setup coordinates come off the rig, and the
    // one thing that makes them comparable is that they are measured in the SAME
    // space — see the refusal below.
    const kind = (key.derive as { kind?: unknown }).kind;
    const coordinate =
      typeof kind === 'string' && kind in TRACK_DERIVE_PROJECTIONS
        ? TRACK_DERIVE_PROJECTIONS[kind as keyof typeof TRACK_DERIVE_PROJECTIONS].coordinate
        : 'x';
    const members: TrackDeriveMember[] = [];
    const parents = new Set<string>();
    for (const name of targets) {
      const bone = boneOf.get(name);
      if (!bone) {
        throw new CompileError(
          `${where}: derive reads member "${name}"'s setup position, and this rig declares no such bone. ` +
            'A model over a group of slots or constraints has no coordinate to be evaluated at — state the values ' +
            'as a "v" map.', 'CE_COMPILE_MEMBER_DERIVE_TARGET_NOT_BONE',
        );
      }
      parents.add(bone.parent ?? '(root)');
      members.push({ name, at: coordinate === 'x' ? (bone.x ?? 0) : (bone.y ?? 0) });
    }
    if (parents.size > 1) {
      throw new CompileError(
        `${where}: derive measures every member's "${coordinate}" from its parent's origin and "about" says where the ` +
          `axis crosses it, so one space is what makes the members comparable. These members sit under ` +
          `${parents.size} different parents (${[...parents].join(', ')}), and their coordinates are therefore ` +
          'measured from different origins. Split the track by parent, or state the values as a "v" map.', 'CE_COMPILE_MEMBER_DERIVE_PARENTS_DIFFER',
      );
    }
    const report = evaluateTrackDerive(key.derive, track.property, members, onModelGrid, where);
    const row: Array<{ member: string; value: number[] | string | null }> = [];
    report.members.forEach((m, i) => {
      perTarget.get(members[i].name)!.push({ ...key, v: [m.value] });
      row.push({ member: m.member, value: [m.value] });
    });
    derivations.push({
      animation: animName,
      target,
      targetKind,
      property: track.property,
      time: keyTime(key.t + (track.lag ?? 0)),
      authoredTime: key.t,
      model: report,
      members: row,
    });
  }

  const out = new Map<string, MotionValueTrack>();
  for (const name of targets) out.set(name, { ...track, keys: perTarget.get(name)! });
  return out;
}
