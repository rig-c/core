import type { ModelSlot, ModelVertices } from '../../model.ts';
import { keyIndexAt } from '../animation/curves.ts';
import type { CoreAnimationTimelines } from '../animation/timelines.ts';
import type { activeBones, CompiledDocument, CoreShown, shownAttachment, shownRow, ShownResolution } from '../index.ts';
import { CoreInputError } from '../index/schema.ts';
import { fillingSkins, slotTimelinesApply, type SlotTimelineGate } from '../skins.ts';
import type { ShownGeometry } from '../vertices.ts';
import { blendDeform, type DeformBlender } from './arrays.ts';
import { deformAt, type DeformEvaluator } from './interpolate.ts';
import { sequenceFrameAt, type SequenceEvaluator } from './sequence.ts';
import type { CoreAttachmentTimeline } from './timelines.ts';

/** The applications this module reads off a slider (`SliderApplication` in `../constraints_slider.ts`). */
export interface AttachmentApplication {
  name: string;
  timelines: { attachments: readonly CoreAttachmentTimeline[]; slots: ReadonlyArray<{ name: string; timelines: ReadonlyArray<{ kind: string; keys?: ReadonlyArray<{ time: number; name?: string | null }> }> }> };
  at: number;
  alpha: number;
  additive: boolean;
}

/** The skin, slot and placeholder a slot's shown record plays timelines as — the header's *which slot* — or null when none can key it. */
export function timelineIdentity(slot: string, shown: CoreShown): string | null {
  const g = shown.record.geometry;
  if (g?.kind === 'linkedmesh') return shown.record.timelines === true ? `${g.skin}/${g.slot}/${g.source}` : null;
  return `${shown.skin}/${slot}/${shown.placeholder}`;
}

const nameOf = (a: CoreAttachmentTimeline): string => `${a.skin}/${a.slot}/${a.attachment}`;

/** The part of an attachment state that depends only on the document view and placeholder. */
interface AttachmentIdentity {
  readonly entry: ShownGeometry;
  readonly identity: string | null;
  readonly vertices: ModelVertices | null;
  readonly count: number | undefined;
  readonly fillers: readonly string[];
}

/** Like shownAttachment's cache, scoped to the view; a new skin view resolves its own records. */
const identitiesOfView = new WeakMap<CompiledDocument, Map<string, Map<string, AttachmentIdentity | null>>>();

function readIdentity(shownRow: AttachmentReaders['shownRow'], doc: CompiledDocument, resolve: (doc: CompiledDocument, slot: ModelSlot) => ShownResolution, slot: ModelSlot, placeholder: string): AttachmentIdentity | null {
  const s = resolve(doc, { ...slot, setup: placeholder });
  if (s === null || 'conflict' in s || s.record.geometry === undefined) return null;
  const g = s.record.geometry;
  const source = g.kind === 'linkedmesh' ? doc.skins.find((k) => k.name === g.skin)?.attachments[g.slot]?.[g.source] : s.record;
  const sg = source?.geometry;
  return Object.freeze({
    entry: Object.freeze({ slot: slot.name, bone: slot.bone, name: shownRow(s).name, placeholder: s.placeholder, skin: s.skin, geometry: g }),
    identity: timelineIdentity(slot.name, s),
    vertices: sg !== undefined && sg.kind !== 'region' && sg.kind !== 'linkedmesh' ? sg.vertices : null,
    count: source?.sequenceCount,
    fillers: Object.freeze(fillingSkins(doc, slot.name, s.placeholder).map((k) => `"${k}"`)),
  });
}

function identityOf(readers: AttachmentReaders, doc: CompiledDocument, resolve: (doc: CompiledDocument, slot: ModelSlot) => ShownResolution, slot: ModelSlot, placeholder: string | null): AttachmentIdentity | null {
  if (placeholder === null) return null;
  // A planted resolver may read changing state outside the document. Only the document's own reader is immutable.
  if (resolve !== readers.shownAttachment) return readIdentity(readers.shownRow, doc, resolve, slot, placeholder);
  let slots = identitiesOfView.get(doc);
  if (slots === undefined) identitiesOfView.set(doc, slots = new Map());
  let placeholders = slots.get(slot.name);
  if (placeholders === undefined) slots.set(slot.name, placeholders = new Map());
  if (placeholders.has(placeholder)) return placeholders.get(placeholder) as AttachmentIdentity | null;
  const identity = readIdentity(readers.shownRow, doc, resolve, slot, placeholder);
  placeholders.set(placeholder, identity);
  return identity;
}

/** Index only immutable timeline identity. Times, mixes and the values they compute are never cached. */
const attachmentsByIdentity = new WeakMap<readonly CoreAttachmentTimeline[], ReadonlyMap<string, readonly CoreAttachmentTimeline[]>>();
type AttachmentSlots = AttachmentApplication['timelines']['slots'];
type AttachmentSwitch = NonNullable<AttachmentSlots[number]['timelines'][number]['keys']>;
const switchesBySlot = new WeakMap<AttachmentSlots, ReadonlyMap<string, readonly AttachmentSwitch[]>>();

function matchingAttachments(timelines: readonly CoreAttachmentTimeline[], identity: string): readonly CoreAttachmentTimeline[] | undefined {
  let index = attachmentsByIdentity.get(timelines);
  if (index === undefined) {
    const rows = new Map<string, CoreAttachmentTimeline[]>();
    for (const a of timelines) {
      const name = nameOf(a);
      const found = rows.get(name);
      if (found === undefined) rows.set(name, [a]);
      else found.push(a);
    }
    attachmentsByIdentity.set(timelines, index = rows);
  }
  return index.get(identity);
}

function slotSwitches(slots: AttachmentSlots, slot: string): readonly AttachmentSwitch[] | undefined {
  let index = switchesBySlot.get(slots);
  if (index === undefined) {
    const rows = new Map<string, AttachmentSwitch[]>();
    for (const target of slots) {
      for (const tl of target.timelines) {
        if (tl.kind !== 'attachment' || tl.keys === undefined) continue;
        const found = rows.get(target.name);
        if (found === undefined) rows.set(target.name, [tl.keys]);
        else found.push(tl.keys);
      }
    }
    switchesBySlot.set(slots, index = rows);
  }
  return index.get(slot);
}

/** Allocated only when a matching timeline or a mixed deform actually has per-pose state. */
interface AttachmentValues {
  deform: number[] | null;
  frame: number | null;
  seen: string[];
}

function applyAttachment(now: AttachmentIdentity | null, values: AttachmentValues | null, timelines: readonly CoreAttachmentTimeline[], t: number, blend: AttachmentApplication | null, evalDeform: DeformEvaluator, blendOf: DeformBlender, evalFrame: SequenceEvaluator): AttachmentValues | null {
  if (now === null || now.identity === null) return values;
  const matching = matchingAttachments(timelines, now.identity);
  if (matching === undefined) return values;
  values ??= { deform: null, frame: null, seen: [] };
  if (!values.seen.includes(now.identity)) values.seen.push(now.identity);
  for (const a of matching) {
    if (a.deform !== null && now.vertices !== null) {
      const target = evalDeform(now.vertices, a.deform, t);
      if (target !== null) values.deform = blend === null ? target : blendOf(now.vertices, values.deform, target, blend.alpha, blend.additive);
    }
    if (a.sequence !== null && now.count !== undefined) {
      const f = evalFrame(a.sequence, now.count, t);
      if (f !== null) values.frame = f;
    }
  }
  return values;
}

interface AttachmentReaders {
  activeBones: typeof activeBones;
  shownAttachment: typeof shownAttachment;
  shownRow: typeof shownRow;
}

export function makeAttachmentStates(readers: AttachmentReaders) {
  /**
   * Every slot's shown geometry at one pose — the setup's (`sample` null) or a
   * sample's — with the deform array and the series' frame its attachment
   * timelines set, stage by stage as the header's *A switch* states: from what
   * the slot shows after the sample's own timelines (`placeholders`; the setup
   * placeholder at setup), the sample's deform and sequence timelines at `t`;
   * then each slider in order — its attachment key (a switch to another record
   * clears the deform and the frame), then its deform and sequence timelines at
   * the time and mix it was applied with. Slots in the model's order, showing a
   * record that carries geometry; a slot whose placeholder skins fill
   * differently is left to the slots' own absence. `why` names what the core
   * does not pose: a timeline moving a record whose placeholder several skins
   * fill (the header's ⚠️).
   *
   * Identity is kept per document view, slot and placeholder, and timelines
   * indexed by their record identity. A slot with no per-pose values reuses its
   * frozen entry; deform arrays and sequence frames are evaluated afresh.
   * Sliders select identities in application order, never a cached posed value.
   */
  return function attachmentStates(
    doc: CompiledDocument,
    resolve: (doc: CompiledDocument, slot: ModelSlot) => ShownResolution,
    placeholders: ReadonlyMap<string, string | null>,
    sample: { timelines: CoreAnimationTimelines; t: number } | null,
    sliders: readonly AttachmentApplication[],
    plant: { deform?: DeformEvaluator; deformBlend?: DeformBlender; sequence?: SequenceEvaluator; slotTimelines?: SlotTimelineGate } = {},
    /**
     * The live tracks' deforms (`../tracks.ts`, issue #1336), in place of a
     * sample's: each slot's deform array as the mixed entries left it (`null`
     * none) and the records their deform timelines keyed on it — what the
     * sample's own timelines would have set and seen. Absent on every other
     * caller.
     */
    mixed?: ReadonlyMap<string, { deform: number[] | null; seen: readonly string[] }>,
  ): { shown: ShownGeometry[]; why: string[] } {
    const evalDeform = plant.deform ?? deformAt;
    const blendOf = plant.deformBlend ?? blendDeform;
    const evalFrame = plant.sequence ?? sequenceFrameAt;
    const shown: ShownGeometry[] = [];
    const why: string[] = [];
    const active = readers.activeBones(doc);
    const gate = plant.slotTimelines ?? slotTimelinesApply;
    for (const slot of doc.slots) {
      // A slot on a bone the skin leaves inactive is not animated: no deform, no frame, no slider switch (`../skins.ts`).
      const live = gate(doc, slot, active);
      let placeholder = placeholders.get(slot.name) ?? null;
      const base = live ? mixed?.get(slot.name) : undefined;
      let values: AttachmentValues | null = base === undefined || (base.deform === null && base.seen.length === 0) ? null : { deform: base.deform, frame: null, seen: [...base.seen] };
      let now = identityOf(readers, doc, resolve, slot, placeholder);
      if (sample !== null && live) values = applyAttachment(now, values, sample.timelines.attachments, sample.t, null, evalDeform, blendOf, evalFrame);
      if (live) for (const app of sliders) {
        // Each slider switches first, clearing only the per-pose values; then its attachment timelines apply to the new identity.
        const switches = slotSwitches(app.timelines.slots, slot.name);
        if (Number.isNaN(app.at) && (switches !== undefined ||
          (now?.identity != null && matchingAttachments(app.timelines.attachments, now.identity) !== undefined))) {
          throw new CoreInputError(`slider "${app.name}" at slot "${slot.name}": application time is NaN, expected a time at which to evaluate its attachment timelines`);
        }
        if (switches !== undefined) for (const keys of switches) {
          const i = keyIndexAt(keys, app.at);
          if (i < 0) continue;
          const next = keys[i].name ?? null;
          if (next !== placeholder) {
            if (values !== null) {
              values.deform = null;
              values.frame = null;
            }
            placeholder = next;
            now = identityOf(readers, doc, resolve, slot, placeholder);
          }
        }
        values = applyAttachment(now, values, app.timelines.attachments, app.at, app, evalDeform, blendOf, evalFrame);
      }
      if (now === null) continue;
      // The cached entry is frozen. A pose with a deform/frame owns its wrapper and values; later poses cannot write into it.
      const entry = values === null || (values.deform === null && values.frame === null) ? now.entry : { ...now.entry };
      shown.push(entry);
      if (values !== null && values.seen.length > 0 && now.fillers.length > 1) {
        why.push(`slot "${slot.name}" shows placeholder "${now.entry.placeholder}", which skins ${now.fillers.join(', ')} fill, and ${values.seen.map((x) => `"${x}"`).join(', ')} key(s) it — which record --skin all shows, and so whether the timeline moves it, is the Spine file's skin order, not the model's`);
        continue;
      }
      if (values !== null) {
        if (values.deform !== null) entry.deform = values.deform;
        if (values.frame !== null) entry.frame = values.frame;
      }
    }
    return { shown, why };
  };
}
