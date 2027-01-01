import type { LoadedData, Timeline } from './loaded-types.ts';
import { notAValue, pushValue, type SkeletonValue } from './value-walk.ts';

/**
 * Every value a skeleton file carries, as the **parser** understands it.
 *
 * ## Why this is here and not in `diff.ts`
 *
 * `diff` compares structure over raw JSON and says so in its own header:
 * *"Pure JSON reading — no spine-core, no filesystem."* Comparing the values
 * inside that structure needs the format's per-field defaults — `time` absent
 * is 0, `scaleX` absent is 1, a physics key's `value` absent is 0 but its `mix`
 * is 1 — and a second spelling of those inside the gate is exactly what this
 * repository refuses (CLAUDE.md, *The compiler never invents a value*). So the
 * defaults are taken from the one reader that owns them, which means the
 * runtime through the facade: `CLAUDE.md`'s *Conventions* names the three
 * modules allowed to link spine-core and `src/validate.ts` is the one that
 * "owns the round trip". `src/bonedist.ts` is the precedent for the other half
 * — an instrument that needs the runtime and reaches it through `render.ts`
 * rather than linking it itself. `diff.ts` compares what this returns.
 *
 * ## What it covers
 *
 * Everything on `SkeletonData` that is not on the skip list above: the header
 * and stage, every bone's setup pose and `length`, every slot's colours, blend
 * and setup attachment, every attachment in every skin (a region's offsets,
 * rotation, scale and size; a mesh's vertices, weights, `regionUVs`,
 * triangles, hull and edges; a bounding box's, path's and clipping shape's
 * vertices), every constraint's pose, flags and modes — a transform's offsets
 * and its property map, each entry by its class, and a slider's property by its
 * class (issue #1084) — every event's payload, and for
 * every timeline every frame — time and values, from the runtime's own
 * `getFrameEntries()` — its curve type and Bezier samples, and its deform
 * vertices, attachment names, draw orders and event payloads.
 *
 * ## What it does not
 *
 * - **`version` and `hash`.** The rig spec has no field for either; `ingest`
 *   reports them as `HEADER_REDERIVED` and `HEADER_BOOKKEEPING` findings, and
 *   a rebuild restating the runtime rigc links is the whole reason the corpus
 *   gate is `diff` at 1.000 rather than a byte comparison (`docs/INGEST.md`
 *   §2.3). They are named here so that skipping them is a decision a reader
 *   can see rather than an omission.
 * - **Anything below one float32 step.** `spine-core` stores frames, curves and
 *   vertices in `Float32Array`, so two values that round to the same float32
 *   are equal to this walk whatever the file says. The comparison's tolerance
 *   states that bound rather than hiding it.
 * - **A Bezier's control points as such.** The parser samples them into
 *   `curves` (`setBezier`), so what is compared is the sampled curve; a moved
 *   handle moves the samples, but by a different amount than it moved the
 *   handle.
 */
export function loadedValues(data: LoadedData, timelineKey: (timeline: Timeline, data: LoadedData) => string): SkeletonValue[] {
  const out: SkeletonValue[] = [];
  const header = data as unknown as Record<string, unknown>;
  for (const field of ['x', 'y', 'width', 'height', 'referenceScale', 'fps', 'imagesPath', 'audioPath', 'name']) {
    pushValue(header[field], `skeleton/${field}`, out, 1);
  }
  for (const bone of data.bones) {
    const at = `bones/${bone.name}`;
    const rec = bone as unknown as Record<string, unknown>;
    for (const key of Object.keys(rec).sort()) {
      if (notAValue('BoneData', key) || key === 'name') continue;
      pushValue(rec[key], `${at}/${key === 'setupPose' ? 'setup' : key}`, out, 1);
    }
  }
  for (const slot of data.slots) {
    const at = `slots/${slot.name}`;
    const rec = slot as unknown as Record<string, unknown>;
    for (const key of Object.keys(rec).sort()) {
      if (notAValue('SlotData', key) || key === 'name') continue;
      pushValue(rec[key], `${at}/${key === 'setupPose' ? 'setup' : key}`, out, 1);
    }
  }
  for (const skin of data.skins) {
    const at = `skins/${skin.name}`;
    pushValue(skin.color, `${at}/color`, out, 1);
    pushValue(skin.bones, `${at}/bones`, out, 1);
    pushValue(skin.constraints, `${at}/constraints`, out, 1);
    for (const [slotIndex, held] of skin.attachments.entries()) {
      if (held === undefined || held === null) continue;
      const slot = data.slots[slotIndex]?.name ?? `#${slotIndex}`;
      const byName = held as unknown as Record<string, unknown>;
      for (const placeholder of Object.keys(byName).sort()) {
        const attachment = byName[placeholder] as Record<string, unknown>;
        const where = `${at}/${slot}/${placeholder}`;
        // The attachment's TYPE, which is the one thing reflection cannot see:
        // a region and a mesh differ in their fields, and a walk that only read
        // the fields would call a swap a pile of unpaired paths rather than a
        // kind that changed.
        pushValue(attachment.constructor?.name ?? '(unknown)', `${where}/kind`, out, 1);
        pushValue(attachment, where, out, 0);
      }
    }
  }
  for (const constraint of data.constraints) {
    const at = `constraints/${constraint.constructor?.name ?? '(unknown)'}:${constraint.name}`;
    pushValue(constraint.constructor?.name ?? '(unknown)', `${at}/kind`, out, 1);
    pushValue(constraint, at, out, 0);
  }
  for (const event of data.events) pushValue(event, `events/${event.name}`, out, 0);
  for (const animation of data.animations) {
    const at = `animations/${animation.name}`;
    pushValue(animation.duration, `${at}/duration`, out, 1);
    // Timelines are grouped by their key and numbered within the group, so that
    // two timelines a runtime distinguishes by object identity — one deform per
    // skin over the same slot and attachment — still pair up in file order
    // rather than colliding on one path.
    const grouped = new Map<string, Timeline[]>();
    for (const timeline of animation.timelines) {
      const key = timelineKey(timeline, data);
      const held = grouped.get(key);
      if (held === undefined) grouped.set(key, [timeline]);
      else held.push(timeline);
    }
    for (const key of [...grouped.keys()].sort()) {
      const group = grouped.get(key) ?? [];
      for (const [n, timeline] of group.entries()) {
        const where = `${at}/${key}${group.length > 1 ? `#${n}` : ''}`;
        // The frames, split into time and values by the runtime's own count of
        // entries per frame rather than by a table of what each timeline kind
        // keys. Entry 0 is the time for every timeline spine-core defines.
        const entries = timeline.getFrameEntries();
        for (let i = 0; i < timeline.frames.length; i++) {
          const slot = i % entries;
          pushValue(timeline.frames[i], `${where}/key/${Math.floor(i / entries)}/${slot === 0 ? 'time' : `v${slot}`}`, out, 1);
        }
        const rec = timeline as unknown as Record<string, unknown>;
        for (const field of Object.keys(rec).sort()) {
          if (notAValue(timeline.constructor?.name ?? '', field) || field === 'frames') continue;
          // The owner is in the path already; comparing the index as well would
          // report one reordering twice, in a measure that is not about order.
          if (field === 'boneIndex' || field === 'slotIndex' || field === 'constraintIndex') continue;
          pushValue(rec[field], `${where}/${field}`, out, 1);
        }
      }
    }
  }
  return out;
}
