import { CompileError } from '../../errors.ts';
import type { ModelSlot } from '../../model.ts';
import type { RigSlot } from '../../rig.ts';
import type { DroppedState, MotionSpec } from '../../types.ts';
import { rgbaHex } from '../keys-colour.ts';

/**
 * What a dropped state says was consulted and came up empty.
 *
 * ⭐ One renderer, because two printers and a refusal all say this same fact and
 * they used to be three separate expressions. The `--atlas-in` half is the
 * reason it matters: a build that resolved parts against a pack opened no PNG,
 * so "no PNG at parts/x.png" would be a false statement about it and would send
 * the reader to a directory instead of to the pack that is short a region.
 */
export function droppedStateReason(dropped: DroppedState): string {
  return dropped.why ?? `no PNG at ${dropped.path}`;
}

/** Resolve a slot's setup state against the attachment names gathered for it. */
export function resolveSlotSetup(
  rigSlot: RigSlot,
  motionSetup: MotionSpec['setup'],
  names: readonly string[],
  droppedStates: readonly DroppedState[],
  usesAtlas: boolean,
): ModelSlot {
  const empty = names.length === 0;
  const setup = motionSetup && Object.hasOwn(motionSetup, rigSlot.name) ? motionSetup[rigSlot.name] : undefined;
  // ⚠️ The entry's SHAPE is `parseMotionSpec`'s now (issue #307), and it had to
  // move: the slot loop used to `continue` past a slot with no attachments before
  // reaching here, so the #293 shapes — `"lid_l": null` and, far worse,
  // `"lid_l": "plate"`, which reads `.attachment` off a string as `undefined`
  // and hides the slot in silence — stayed GREEN for exactly the slots a
  // reader is most likely to be halfway through wiring up. Everything from
  // here down is the half that needs the rig in front of it.
  if (setup !== undefined && rigSlot.attachment !== undefined) {
    throw new CompileError(
      `slot "${rigSlot.name}" has a setup attachment in the rig spec AND in the motion spec; the setup pose has one author`, 'CE_COMPILE_SETUP_ATTACHMENT_AUTHORS_CONFLICT',
    );
  }
  let setupAttachment: string | null;
  if (setup !== undefined) setupAttachment = setup.attachment ?? null;
  else if (rigSlot.attachment !== undefined) setupAttachment = rigSlot.attachment;
  // Nothing fills the slot, so there is nothing to choose between and nothing
  // to guess: the setup pose of an empty slot is "show nothing", which is the
  // one value the format can express for it. The refusal below stays exactly
  // where it was for a slot that HAS attachments and states no setup pose.
  else if (empty) setupAttachment = null;
  else {
    throw new CompileError(
      `no setup pose for slot "${rigSlot.name}": give the motion spec a \`setup\` entry or the rig slot an \`attachment\` — the compiler will not guess one`, 'CE_COMPILE_SETUP_ATTACHMENT_MISSING',
    );
  }
  if (setupAttachment !== null && !names.includes(setupAttachment)) {
    // 🚨 The slot can be empty for two different reasons and the sentence
    // below used to state only one of them (issue #671). "no skin and no
    // manifest part fills it" is FALSE when a manifest part does fill it and
    // its art was not found: every art-bearing state of that part was
    // dropped, which is why `names` came back empty, and the drop record is
    // the only place the path lives. An author handed the old sentence
    // applied its remedy — setup pose `null` — and shipped a rig with the
    // part missing, green, because the compiler had described the wrong
    // object. `empty` with no drops keeps that sentence: there the claim is
    // true.
    const dropped = droppedStates.filter((d) => d.slot === rigSlot.name);
    let message: string;
    if (!empty) {
      message = `setup attachment "${setupAttachment}" for slot "${rigSlot.name}" is not one of [${names.join(', ')}]`;
    } else if (dropped.length === 0) {
      message =
        `the setup pose shows attachment "${setupAttachment}" on slot "${rigSlot.name}", which no skin and no ` +
        'manifest part fills — the slot is emitted empty, so there is no such attachment to show. Give the ' +
        'slot an attachment, or state the setup pose as null';
    } else {
      // Every state listed here has no art AND the slot is empty, which is
      // not a coincidence: a state whose art WAS found puts a region in
      // `names`, so a slot reaching this branch has had all of them dropped.
      // That is what lets the sentence quantify rather than hedge.
      const many = dropped.length > 1;
      const found = dropped.map((d) => `"${d.state}" (${droppedStateReason(d)})`).join(', ');
      // ⚠️ The remedy is read off the DELIVERY, not off the shape of the
      // message: an `--atlas-in` build opened no file, so "restore the file"
      // would be advice about a directory nobody consulted — the same wrong
      // subject one step further on. The atlas source also decided the `why` above.
      const supply =
        !usesAtlas
          ? many
            ? 'restore the files'
            : 'restore the file'
          : many
            ? 'add the regions to the pack'
            : 'add the region to the pack';
      message =
        `the setup pose shows attachment "${setupAttachment}" on slot "${rigSlot.name}", and the slot is emitted ` +
        `empty because ${many ? `all ${dropped.length} manifest states that fill it have` : 'the one manifest state that fills it has'} ` +
        `no art: ${found} — ${supply}, ${many ? 'fix the paths' : 'fix the path'} in the manifest, or state the ` +
        'setup pose as null';
    }
    throw new CompileError(message, 'CE_COMPILE_SETUP_ATTACHMENT_UNAVAILABLE');
  }
  if (setup?.color && rigSlot.color !== undefined) {
    throw new CompileError(`slot "${rigSlot.name}" has a setup colour in the rig spec AND in the motion spec`, 'CE_COMPILE_SETUP_COLOUR_AUTHORS_CONFLICT');
  }
  // The setup attachment is held as the value it is, `null` included; leaving
  // the key out for `null` is the emitter's (`emitSlots`).
  const slot: ModelSlot = { name: rigSlot.name, bone: rigSlot.bone, setup: setupAttachment };
  if (setup?.color) slot.color = rgbaHex(setup.color);
  else if (rigSlot.color !== undefined) slot.color = rigSlot.color;
  if (rigSlot.dark !== undefined) slot.dark = rigSlot.dark;
  // As stated: `parseRigSpec` refused every spelling the runtime would read as no mode (issue #946).
  if (rigSlot.blend !== undefined) slot.blend = rigSlot.blend;
  return slot;
}
