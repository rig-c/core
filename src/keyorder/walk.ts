export type Rec = Record<string, unknown>;

function isRecord(value: unknown): value is Rec {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function records(value: unknown): Rec[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

/** The animation groups that hold `<target>.<timeline> = keys[]`, and the word a key's kind is named by. */
const TIMELINE_FAMILIES: ReadonlyArray<readonly [group: string, family: string]> = [
  ['bones', 'bone'],
  ['slots', 'slot'],
  ['path', 'path'],
  ['physics', 'physics'],
  ['slider', 'slider'],
];

/** The groups where the constraint IS the timeline: `<group>.<constraint> = keys[]`. */
const CONSTRAINT_KEY_GROUPS: readonly string[] = ['ik', 'transform'];

/**
 * Visit every object of a Spine 4.3 skeleton file whose keys are FIELDS, with
 * the kind it is and where it sits — parents before their children.
 *
 * The kind is read off the object's position in the format, plus `type` where
 * the format branches on it (a constraint, an attachment). Name-keyed maps are
 * walked through and not visited: they are not a field order (see the field-order table).
 */
export function forEachKindedObject(skeleton: unknown, visit: (kind: string, object: Rec, path: string) => void): void {
  if (!isRecord(skeleton)) return;
  visit('top level', skeleton, '');
  if (isRecord(skeleton.skeleton)) visit('header', skeleton.skeleton, '.skeleton');
  records(skeleton.bones).forEach((bone, i) => visit('bone', bone, `.bones[${i}]`));
  records(skeleton.slots).forEach((slot, i) => visit('slot', slot, `.slots[${i}]`));
  records(skeleton.constraints).forEach((constraint, i) =>
    visit(`${String(constraint.type)} constraint`, constraint, `.constraints[${i}]`),
  );
  records(skeleton.skins).forEach((skin, i) => {
    const at = `.skins[${i}]`;
    visit('skin', skin, at);
    if (!isRecord(skin.attachments)) return;
    for (const [slot, placeholders] of Object.entries(skin.attachments)) {
      if (!isRecord(placeholders)) continue;
      for (const [placeholder, attachment] of Object.entries(placeholders)) {
        if (!isRecord(attachment)) continue;
        const where = `${at}.attachments.${slot}.${placeholder}`;
        visit(`${typeof attachment.type === 'string' ? attachment.type : 'region'} attachment`, attachment, where);
        if (isRecord(attachment.sequence)) visit('sequence', attachment.sequence, `${where}.sequence`);
      }
    }
  });
  if (isRecord(skeleton.events)) {
    for (const [name, event] of Object.entries(skeleton.events)) if (isRecord(event)) visit('event', event, `.events.${name}`);
  }
  if (!isRecord(skeleton.animations)) return;
  for (const [name, animation] of Object.entries(skeleton.animations)) {
    if (!isRecord(animation)) continue;
    const at = `.animations.${name}`;
    visit('animation', animation, at);
    const timelines = (family: string, byTimeline: unknown, where: string): void => {
      if (!isRecord(byTimeline)) return;
      for (const [timeline, keys] of Object.entries(byTimeline)) {
        records(keys).forEach((key, i) => visit(`${family} ${timeline} key`, key, `${where}.${timeline}[${i}]`));
      }
    };
    for (const [group, family] of TIMELINE_FAMILIES) {
      const byTarget = animation[group];
      if (!isRecord(byTarget)) continue;
      for (const [target, byTimeline] of Object.entries(byTarget)) timelines(family, byTimeline, `${at}.${group}.${target}`);
    }
    for (const group of CONSTRAINT_KEY_GROUPS) {
      const byConstraint = animation[group];
      if (!isRecord(byConstraint)) continue;
      for (const [constraint, keys] of Object.entries(byConstraint)) {
        records(keys).forEach((key, i) => visit(`${group} key`, key, `${at}.${group}.${constraint}[${i}]`));
      }
    }
    if (isRecord(animation.attachments)) {
      for (const [skin, bySlot] of Object.entries(animation.attachments)) {
        if (!isRecord(bySlot)) continue;
        for (const [slot, byAttachment] of Object.entries(bySlot)) {
          if (!isRecord(byAttachment)) continue;
          for (const [attachment, byTimeline] of Object.entries(byAttachment)) {
            timelines('attachment', byTimeline, `${at}.attachments.${skin}.${slot}.${attachment}`);
          }
        }
      }
    }
    records(animation.drawOrder).forEach((key, i) => {
      visit('drawOrder key', key, `${at}.drawOrder[${i}]`);
      records(key.offsets).forEach((offset, j) => visit('drawOrder offset', offset, `${at}.drawOrder[${i}].offsets[${j}]`));
    });
    records(animation.events).forEach((key, i) => visit('event key', key, `${at}.events[${i}]`));
  }
}
