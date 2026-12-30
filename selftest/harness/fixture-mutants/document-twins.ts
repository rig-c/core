import { type SingleTwin, type ModelTwin } from '../../support/supplier-journal.ts';
import { type DocRecord } from '../../support/document-skin-probes.ts';
import { type DocTimeline } from '../../support/document-timeline-probes.ts';

/** A Spine animation's `bones` group as the document lists it: `{ bone: { timeline: keys } }` → `[{ name, timelines: [{ name, keys }] }]`, in the group's order. */
function docBoneTimelines(group: Record<string, Record<string, unknown[]>>): Array<{ name: string; timelines: Array<{ name: string; keys: unknown[] }> }> {
  return Object.entries(group).map(([name, timelines]) => ({ name, timelines: Object.entries(timelines).map(([timeline, keys]) => ({ name: timeline, keys })) }));
}

/** A twin that replaces what `idle` keys on bones with `group`, a Spine `bones` group — the document's spelling of the same keys. */
function idleBonesTwin(group: Record<string, Record<string, unknown[]>>): ModelTwin {
  return {
    forge: (doc) => {
      const idle = (doc.animations as Array<{ name: string; bones: unknown[] }>).find((a) => a.name === 'idle');
      if (idle === undefined) throw new Error('the document has no "idle" animation');
      idle.bones = docBoneTimelines(group);
    },
  };
}



/** The first constraint of `kind` the document declares. */
function docConstraint(doc: Record<string, unknown>, kind: string): DocRecord {
  const found = (doc.constraints as DocRecord[]).find((c) => c.kind === kind);
  if (found === undefined) throw new Error(`the document declares no ${kind} constraint`);
  return found;
}


/**
 * A twin's way into a document's bone timelines (issue #1025, cut 4c-4): one
 * animation's timelines on one bone, as the document lists them (`[{ name,
 * keys }]`, in order). `add` puts an entry for the bone at the end of the
 * animation's list where it keys none, which is where a Spine break that
 * assigns `animations.<a>.bones.<bone>` puts the key in the file's object.
 */
function docBoneTimelineList(doc: Record<string, unknown>, animation: string, bone: string, add = false): DocTimeline[] {
  const found = (doc.animations as Array<{ name: string; bones: Array<{ name: string; timelines: DocTimeline[] }> }>).find((a) => a.name === animation);
  if (found === undefined) throw new Error(`the document has no animation "${animation}"`);
  let entry = found.bones.find((b) => b.name === bone);
  if (entry === undefined) {
    if (!add) throw new Error(`the document's animation "${animation}" keys no bone "${bone}"`);
    entry = { name: bone, timelines: [] };
    found.bones.push(entry);
  }
  return entry.timelines;
}

/** One timeline of `docBoneTimelineList` replaced by `keys`, or added after the others where the bone keys no such timeline — what a Spine break assigning `…bones.<bone>.<timeline>` does to the file's object. */
function docSetTimeline(timelines: DocTimeline[], name: string, keys: Array<Record<string, unknown>>): void {
  const found = timelines.find((t) => t.name === name);
  if (found !== undefined) found.keys = keys;
  else timelines.push({ name, keys });
}

/**
 * A slot renamed everywhere the document names it as a slot (issue #1025, cut
 * 4c-4): the slot record, each skin's table key, the editor order's slot
 * lists, and each animation's slot entries — the twin of a Spine break that
 * renames the slot and its skin table (`M35`). The rig section is the build's
 * declaration and is left alone, as the break leaves the rig info alone.
 */
function docRenameSlot(doc: Record<string, unknown>, from: string, to: string): void {
  const slot = (doc.slots as Array<{ name: string }>).find((s) => s.name === from);
  if (slot === undefined) throw new Error(`the document has no slot "${from}"`);
  slot.name = to;
  for (const skin of doc.skins as Array<{ attachments: Record<string, unknown> }>) {
    if (!(from in skin.attachments)) continue;
    skin.attachments = Object.fromEntries(Object.entries(skin.attachments).map(([k, v]) => [k === from ? to : k, v]));
  }
  const order = doc.editorOrder as { skins: Array<{ slots: string[] }> } | undefined;
  for (const skin of order?.skins ?? []) skin.slots = skin.slots.map((s) => (s === from ? to : s));
  for (const animation of doc.animations as Array<{ slots: Array<{ name: string }> }>) for (const entry of animation.slots) if (entry.name === from) entry.name = to;
}


/**
 * The twin of a Spine break that declares `events` as `{ <name>: {} }` and
 * keys the file's FIRST animation with `keys` (`M45b`–`M45d`, issue #1025,
 * cut 4c-4): the document's `events` section declaring the same names, and
 * the same keys on the animation the file lists first — read off the broken
 * skeleton, since the file's order is the emitter's (`editorAnimationOrder`)
 * and not the document's.
 */
function docEventsTwin(declared: string[], keys: Array<Record<string, unknown>>): ModelTwin {
  return {
    forge: (doc, call) => {
      const first = Object.keys((JSON.parse(call.skeletonText) as { animations: Record<string, unknown> }).animations)[0];
      const animation = (doc.animations as Array<{ name: string; events: unknown[] }>).find((a) => a.name === first);
      if (animation === undefined) throw new Error(`the document has no animation "${first}"`);
      doc.events = declared.map((name) => ({ name }));
      animation.events = keys.map((key) => ({ ...key }));
    },
  };
}




/** The setup numbers a bone states in the Spine file, under the document's field names — `inherit` is the document's `inheritMode`. */
const BREAK_BONE_FIELDS: ReadonlyArray<readonly [string, string]> = [['x', 'x'], ['y', 'y'], ['rotation', 'rotation'], ['scaleX', 'scaleX'], ['scaleY', 'scaleY'], ['shearX', 'shearX'], ['shearY', 'shearY'], ['inherit', 'inheritMode']];

/**
 * The twin of a break that edits the SETUP pose (issue #1025, cut 4c-5a): every
 * bone's setup number and every slot's colour as the broken Spine file states
 * it, where it differs from the document's, written into the document — read
 * off the break itself rather than restated beside it. A value JSON cannot
 * carry (`rotation: 1e309`, read back as Infinity) goes into the document as
 * the writer would write it, `null`, and the reader refuses it by the bone's
 * name; a finite one the reader admits (a scale chain past the largest double
 * in its product) is posed by the core, whose walk returns the non-finite
 * value in place.
 */
const SETUP_FROM_THE_BREAK: SingleTwin = {
  forge: (doc, call) => {
    const broken = JSON.parse(call.skeletonText) as { bones?: Array<Record<string, unknown>>; slots?: Array<Record<string, unknown>> };
    for (const bone of broken.bones ?? []) {
      const target = (doc.bones as Array<Record<string, unknown>>).find((b) => b.name === bone.name);
      if (target === undefined) continue;
      for (const [spineField, docField] of BREAK_BONE_FIELDS) if (bone[spineField] !== undefined && bone[spineField] !== target[docField]) target[docField] = bone[spineField];
    }
    for (const slot of broken.slots ?? []) {
      const target = (doc.slots as Array<Record<string, unknown>>).find((x) => x.name === slot.name);
      if (target !== undefined && slot.color !== undefined && slot.color !== target.color) target.color = slot.color;
    }
  },
};

/**
 * The twin of a break that sets one bone timeline of the Spine file's first
 * animation (issue #1025, cut 4c-5a: `M70`'s `inherit`, `M95`'s `rotate`): that
 * timeline's keys as the broken file states them, set on the same bone of the
 * same animation in the document, whose bone keys are spelled as the file's.
 */
function boneTimelineFromTheBreak(timeline: string): ModelTwin {
  return {
    forge: (doc, call) => {
      const animations = (JSON.parse(call.skeletonText) as { animations: Record<string, { bones?: Record<string, Record<string, Array<Record<string, unknown>>>> }> }).animations;
      const animation = Object.keys(animations)[0];
      const keyed = Object.entries(animations[animation].bones ?? {}).find(([, tls]) => tls[timeline] !== undefined);
      if (keyed === undefined) throw new Error(`the break keys no "${timeline}" in animation "${animation}"`);
      docSetTimeline(docBoneTimelineList(doc, animation, keyed[0], true), timeline, keyed[1][timeline].map((key) => ({ ...key })));
    },
  };
}

export {
  idleBonesTwin,
  docConstraint,
  docBoneTimelineList,
  docSetTimeline,
  docRenameSlot,
  docEventsTwin,
  SETUP_FROM_THE_BREAK,
  boneTimelineFromTheBreak,
};
