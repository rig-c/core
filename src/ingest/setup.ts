import { constraintAt } from '../rig.ts';
import { consumerDrivenCandidates } from './constraint-analysis.ts';
import type { Reports } from './contract.ts';
import { BONE_FIELDS, CONSTRAINT_FIELDS, SLOT_FIELDS } from './fields.ts';
import { arr, nameOf, obj, objEntries, type JsonObject } from './json.ts';

export function ingestBones(root: JsonObject, report: Reports): JsonObject[] {
  // Inverts `buildBone`, which copies every declared field and omits the rest.
  return arr(root.bones).map((raw) => {
    const bone = obj(raw);
    const out: JsonObject = { name: bone.name };
    for (const field of BONE_FIELDS) if (bone[field] !== undefined) out[field] = bone[field];
    for (const key of Object.keys(bone)) {
      if (key === 'name' || BONE_FIELDS.includes(key)) continue;
      report.boneField(`bone "${nameOf(bone)}"`, `field "${key}" has no rig-spec field, so it is dropped`);
    }
    return out;
  });
}

export function ingestSlots(root: JsonObject, report: Reports): JsonObject[] {
  // A slot some skin fills but that shows nothing in the setup pose carries NO
  // `attachment` field, and `build` refuses a filled slot with no setup pose
  // ("the compiler will not guess one"). The skeleton does state it: an absent
  // `attachment` on a filled slot means "show nothing", which the rig spec
  // spells `null`. Transcribing an absence is not inventing a value.
  const filled = new Set<string>();
  for (const skin of arr(root.skins)) {
    for (const [slot, placeholders] of objEntries(obj(skin).attachments)) {
      if (Object.keys(placeholders).length) filled.add(slot);
    }
  }
  return arr(root.slots).map((raw) => {
    const slot = obj(raw);
    const out: JsonObject = { name: slot.name };
    for (const field of SLOT_FIELDS) if (slot[field] !== undefined) out[field] = slot[field];
    if (out.attachment === undefined && filled.has(nameOf(slot))) out.attachment = null;
    for (const key of Object.keys(slot)) {
      if (key === 'name' || SLOT_FIELDS.includes(key)) continue;
      report.slotField(`slot "${nameOf(slot)}"`, `field "${key}" has no rig-spec field, so it is dropped`);
    }
    return out;
  });
}

export function ingestConstraints(root: JsonObject, inert: ReadonlyMap<string, unknown>, report: Reports): JsonObject[] {
  // Inverts `buildRigConstraint`. 4.3 puts every type in ONE array and branches
  // on `type`, so an unknown `type` is refused here for the same reason the
  // parser's silence about it is assertion A01: it would simply vanish.
  const constraints: JsonObject[] = [];
  for (const raw of arr(root.constraints)) {
    const constraint = obj(raw);
    const type = typeof constraint.type === 'string' ? constraint.type : '';
    const fields = Object.hasOwn(CONSTRAINT_FIELDS, type) ? CONSTRAINT_FIELDS[type] : undefined;
    const who = `constraint "${nameOf(constraint)}"`;
    if (fields === undefined) {
      report.constraintType(who, `type ${JSON.stringify(constraint.type)} is not one of ${Object.keys(CONSTRAINT_FIELDS).join(', ')}`);
      continue;
    }
    const out: JsonObject = { name: constraint.name, type };
    for (const field of fields) if (constraint[field] !== undefined) out[field] = constraint[field];
    for (const key of Object.keys(constraint)) {
      if (key === 'name' || key === 'type' || fields.includes(key)) continue;
      report.constraintField(`${who} (${type})`, `field "${key}" has no rig-spec field, so it is dropped`);
    }
    // Even an inert declaration may contain a misspelled component. Report
    // fields first, then omit the constraint with its timelines and skin lists.
    if (type === 'physics' && typeof constraint.name === 'string' && inert.has(constraint.name)) continue;
    constraints.push(out);
  }
  return constraints;
}

export function consumerMixes(root: JsonObject, constraints: JsonObject[], report: Reports): JsonObject[] {
  // A constraint resting muted that no animation switches on is exactly what
  // `A47` / `A48` refuse, and the export cannot say whether it is a leftover or
  // a dial a game turns from code: the two are the same bytes. The rebuild
  // reads it as the consumer's — the reading under which the file is correct —
  // and says so twice: in the rig spec, as the declaration the gate reads, and
  // as a finding naming the constraint, so the author sees what the rebuild is
  // claiming. It is a `judgement` for `DURATION`'s reason: a statement the
  // skeleton does not carry, made and printed rather than hidden, with nothing
  // lost — the rebuilt skeleton is the same bytes either way.
  const carried = new Set(constraints.map((c) => constraintAt(String(c.type), String(c.name))));
  const consumerDrivenMix: JsonObject[] = [];
  const animationCount = Object.keys(obj(root.animations)).length;
  for (const { type, name, reads } of consumerDrivenCandidates(root)) {
    if (!carried.has(constraintAt(type, name))) continue;
    const assertion = type === 'ik' ? 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT' : 'A48_TRANSFORM_CONSTRAINT_NOT_MUTED_THROUGHOUT';
    consumerDrivenMix.push({
      constraint: name,
      type,
      why:
        'the source skeleton rests it muted and no animation keys its mix above 0; `rigc ingest` reads it as a mix ' +
        'the consumer sets, which an export cannot state. Delete this entry if it is a leftover',
    });
    report.consumerDrivenMix(
      `constraint "${name}" (${type})`,
      `rests at ${reads.map((mix) => `${mix} 0`).join(', ')} and none of the ${animationCount} ` +
        `animation${animationCount === 1 ? '' : 's'} keys its mix above 0, so nothing in this file ever switches it ` +
        'on — and the file cannot say whether that is a leftover or a mix a game sets from code. `build` refuses the ' +
        `shape by name (${assertion}) unless the rig spec says which, so the rig spec now says the consumer drives ` +
        'it, in invariants.consumerDrivenMix, and the gate SKIPs it by name rather than measuring it. If it is a ' +
        `leftover, delete the entry and rest ${type === 'ik' ? 'its mix' : 'a mix it reads'} above 0 or remove the ` +
        'constraint, and the gate measures it again',
    );
  }
  return consumerDrivenMix;
}
