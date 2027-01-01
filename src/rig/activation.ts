import { CompileError } from '../errors.ts';
import type { RigSpec } from './spec-types.ts';
import { isObj } from './object.ts';
import { constraintAt, type ConstraintIndex } from './constraints.ts';
import { RIG_SKIN_KEYS, RIG_SKIN_CONSTRAINT_KEYS, splitRigSkin } from './skin.ts';

export function checkActivation(spec: RigSpec, where: string, seen: ReadonlySet<string>, slotNames: ReadonlySet<string>, index: ConstraintIndex): void {
  const { constraintsDeclared, constraintFacts, constraintKinds } = index;
  // --- skins: the attachment table, and what the skin ACTIVATES --------------
  //
  // The lists resolve by name like everything else in this format, and the
  // parser is loud about a miss (`Couldn't find bone X for skin Y`) — but in the
  // consumer's process, so they are refused here where the message can name the
  // rig spec. What the parser does NOT check is the pairing with `skin: true`,
  // and that half is silent in both directions (see `RigSkinEntry`).
  //
  // ⭐ **Sets rather than "which skin owns this", because a name may be in
  // several lists.** Until issue #725 these were `name -> the skin that claimed
  // it first`, and a second skin naming the same bone or constraint was refused
  // with *"a bone belongs to one skin"*. The rule was never the parser's and the
  // comment above it said so; what it rested on was that "which skin am I for"
  // has no answer for a name in two lists. It has one, and the runtime gives it:
  // `Skeleton.updateCache` activates the bones of the skin being WORN, so a bone
  // two mutually exclusive variants both list is active under either — measured
  // on a hand-forged file the refusal used to prevent, `bone.active` true under
  // each of the two skins, false under a third that lists nothing and false with
  // no skin set. `Skin.addSkin` deduplicates by object identity, so even a
  // consumer combining both variants gets the bone once. The format is a
  // per-skin SET and rigc now says the same thing.
  //
  // ⚠️ **The worn skin, and only the worn skin.** `updateCache` reads
  // `this.skin` and never `SkeletonData.defaultSkin` — the default-skin fallback
  // is `getAttachment`'s and covers art alone — so a `skin: true` bone that only
  // the `default` skin lists is measured INACTIVE under every other skin and
  // with no skin set. That is why nothing here is a union, and it is the one
  // shape an author is most likely to write expecting "always on".
  //
  // What the rule was really guarding — a second list that was meant to name a
  // different bone — is not derivable from the file, so it is not refused. Every
  // refusal that IS derivable stays: a name the rig does not declare, a name
  // declared under another constraint kind, and both halves of the `skin: true`
  // switch, each of which the rig suite now measures on a shared member.
  const skinBoneUse = new Set<string>();
  const skinConstraintUse = new Set<string>();
  if (spec.skins !== undefined) {
    if (!isObj(spec.skins)) throw new CompileError(`${where}: "skins" is an object keyed by skin name`, 'CE_RIG_SKINS_TABLE');
    const collision = RIG_SKIN_KEYS.find((key) => slotNames.has(key));
    if (collision !== undefined) {
      // The long form is recognised by these keys, so a slot of one of those
      // names is genuinely ambiguous in the short form. Guessing either way
      // loses an attachment table or a member list in silence.
      throw new CompileError(
        `${where}: a slot is called "${collision}", which is one of the keys that tell a skin's long form ` +
          '(`{ "attachments": {…}, "bones": [...] }`) from its short one (`slotName -> placeholder -> attachment`): ' +
          `${RIG_SKIN_KEYS.join(', ')}. Rename the slot.`, 'CE_RIG_SLOT_SKIN_KEY_COLLISION',
      );
    }
    for (const [skinName, skin] of Object.entries(spec.skins)) {
      const at = `${where}: skin "${skinName}"`;
      const parts = splitRigSkin(skin, at);
      for (const bone of parts.bones) {
        if (!seen.has(bone)) {
          throw new CompileError(`${at} activates bone "${bone}", which this rig does not declare`, 'CE_RIG_SKIN_BONE_UNKNOWN');
        }
        skinBoneUse.add(bone);
        const declared = spec.bones.find((b) => b.name === bone);
        if (declared?.skin !== true) {
          throw new CompileError(
            `${at} activates bone "${bone}", but that bone does not declare \`"skin": true\`. ` +
              'Skeleton.updateCache starts a bone active unless it is skinRequired, so this list changes nothing — ' +
              'the bone poses under every skin.', 'CE_RIG_SKIN_BONE_NOT_REQUIRED',
          );
        }
      }
      for (const type of RIG_SKIN_CONSTRAINT_KEYS) {
        for (const name of parts.constraints[type]) {
          const facts = constraintFacts.get(constraintAt(type, name));
          if (facts === undefined) {
            // The lookup is by name AND type here for the same reason the parser's
            // is, so "no constraint of this kind" and "no constraint at all" are
            // two different misses and say so.
            const kinds = constraintKinds.get(name) ?? [];
            if (kinds.length === 0) {
              throw new CompileError(`${at} activates ${type} constraint "${name}", which this rig does not declare`, 'CE_RIG_SKIN_CONSTRAINT_UNKNOWN');
            }
            // `findConstraint(name, IkConstraintData)` resolves by name AND type,
            // and the parser throws on the miss.
            throw new CompileError(
              `${at} lists "${name}" under "${type}", but the rig declares it as a "${kinds.join('", "')}" constraint — ` +
                'a skin looks its constraints up by name AND type, so this one is a miss and the loader throws', 'CE_RIG_SKIN_CONSTRAINT_KIND',
            );
          }
          skinConstraintUse.add(constraintAt(type, name));
          if (!facts.skinRequired) {
            throw new CompileError(
              `${at} activates ${type} constraint "${name}", but that constraint does not declare \`"skin": true\`. ` +
                'A constraint is active unless it is skinRequired, so this list changes nothing.', 'CE_RIG_SKIN_CONSTRAINT_NOT_REQUIRED',
            );
          }
        }
      }
    }
  }
  // The other direction, and the silent one that costs a pose: an object that
  // declared `skin: true` and appears in no list is switched off under every skin
  // there is. Outside the block above on purpose — a rig with no `skins` at all
  // is the strongest case of it. A listed bone activates its ancestors too
  // (`Skeleton.ts:198-205`), so a parent reachable only that way is not dead.
  const activated = new Set(skinBoneUse);
  const parentOf = new Map(spec.bones.map((b) => [b.name, b.parent]));
  for (const bone of [...activated]) {
    for (let cursor = parentOf.get(bone); cursor; cursor = parentOf.get(cursor)) activated.add(cursor);
  }
  for (const bone of spec.bones) {
    if (bone.skin === true && !activated.has(bone.name)) {
      throw new CompileError(
        `${where}: bone "${bone.name}" declares \`"skin": true\` but no skin activates it, so it is never active — ` +
          'list it in the skin it belongs to, or drop the flag', 'CE_RIG_BONE_SKIN_NEVER_ACTIVE',
      );
    }
  }
  for (const { type, name, skinRequired } of constraintsDeclared) {
    if (skinRequired && !skinConstraintUse.has(constraintAt(type, name))) {
      throw new CompileError(
        `${where}: ${type} constraint "${name}" declares \`"skin": true\` but no skin activates it, so it never runs — ` +
          `list it in that skin's "${type}" array, or drop the flag`, 'CE_RIG_CONSTRAINT_SKIN_NEVER_ACTIVE',
      );
    }
  }
}
