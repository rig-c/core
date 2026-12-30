import type { ModelBone, ModelSlot, ModelVertices } from '../../model.ts';
import type { CoreEventRow } from '../events.ts';
import { type CompiledDocument, type CoreShown, type StatedColour, WHITE, activeBones, shownAttachment, viewColours } from '../index.ts';
import type { TracksPlant } from './contract.ts';
import { slotTimelinesApply } from '../skins.ts';

/** A slot's setup dark colour where it states none: never read, since such a slot carries no dark channel and a two-colour timeline returns before it (`applyColour`). */
export const NO_DARK: readonly number[] = [0, 0, 0];

// ---------------------------------------------------------------------------
// one step's skeleton — the pose the entries are applied to
// ---------------------------------------------------------------------------

/** `Slot.attachmentState` against the apply's `unkeyedState`: untouched, shown for a deform only, or kept. */
const ATTACH_NONE = 0;

export const ATTACH_SETUP = 1;

export const ATTACH_RETAIN = 2;

interface SlotState {
  placeholder: string | null;
  light: number[];
  dark: number[] | null;
  deform: number[] | null;
  seen: string[];
  attachmentState: number;
}

/** What a slot's placeholder resolves to, as the state compares attachments: the record's own key, whether it is a vertex attachment, and the record its deform timelines are keyed as (`VertexAttachment.timelineAttachment`). */
interface Resolved {
  key: string | null;
  vertex: boolean;
  timeline: string | null;
  vertices: ModelVertices | null;
}

export class Pose {
  readonly bones: ModelBone[];
  readonly slots: SlotState[];
  readonly events: CoreEventRow[] = [];
  private readonly active: ReadonlySet<string>;
  private readonly live: boolean[];
  private readonly resolved = new Map<string, Resolved>();
  /** The view's stated colours (`viewColours`). */
  readonly stated: (hex: string) => StatedColour;

  constructor(
    private readonly doc: CompiledDocument,
    private readonly plant: TracksPlant,
  ) {
    this.bones = [...doc.bones];
    this.active = activeBones(doc);
    // The view's stated colours, read once (`viewColours`) and copied into the step's own channels; a planted reader of the light colour is called as it always was.
    const stated = viewColours(doc);
    this.stated = stated;
    const colour = plant.colour ?? stated;
    const gate = plant.slotTimelines ?? slotTimelinesApply;
    this.live = doc.slots.map((s) => gate(doc, s, this.active));
    this.slots = doc.slots.map((slot): SlotState => {
      const setupDark = slot.dark === undefined ? null : stated(slot.dark);
      const setupLight = slot.color === undefined ? WHITE : colour(slot.color);
      return { placeholder: slot.setup, light: [setupLight[0], setupLight[1], setupLight[2], setupLight[3]], dark: setupDark === null ? null : [setupDark[0], setupDark[1], setupDark[2]], deform: null, seen: [], attachmentState: ATTACH_NONE };
    });
  }

  /** Bone `i`'s locals to write: the setup bone copied on its first write, as `posedBones` copies a keyed one. */
  bone(i: number): ModelBone | null {
    const b = this.bones[i];
    if (!this.active.has(b.name)) return null;
    if (b === this.doc.bones[i]) this.bones[i] = { ...b };
    return this.bones[i];
  }

  slotLive(i: number): boolean {
    return this.live[i];
  }

  /** What `placeholder` shows in slot `i` (`Resolved`). */
  resolve(i: number, placeholder: string | null): Resolved {
    if (placeholder === null) return { key: null, vertex: false, timeline: null, vertices: null };
    const slot = this.doc.slots[i];
    const memo = `${i}\u0000${placeholder}`;
    const known = this.resolved.get(memo);
    if (known !== undefined) return known;
    const s = (this.plant.shown ?? shownAttachment)(this.doc, { ...slot, setup: placeholder });
    let out: Resolved;
    if (s === null) out = { key: null, vertex: false, timeline: null, vertices: null };
    else if ('conflict' in s) out = { key: `conflict\u0000${placeholder}`, vertex: false, timeline: null, vertices: null };
    else out = resolvedOf(this.doc, slot, s);
    this.resolved.set(memo, out);
    return out;
  }

  /** `SlotPose.setAttachment`: a different attachment clears the deform unless both play the same record's timelines. */
  setAttachment(i: number, placeholder: string | null): void {
    const s = this.slots[i];
    const was = this.resolve(i, s.placeholder);
    const now = this.resolve(i, placeholder);
    s.placeholder = placeholder;
    if (was.key === now.key) return;
    if (!now.vertex || !was.vertex || now.timeline !== was.timeline) s.deform = null;
  }
}

/** A shown record as the state compares it (`Resolved`): a vertex attachment plays its own record's timelines, a linked mesh that plays its source's those. */
function resolvedOf(doc: CompiledDocument, slot: ModelSlot, s: CoreShown): Resolved {
  const g = s.record.geometry;
  const key = `${s.skin}\u0000${s.placeholder}`;
  if (g === undefined || g.kind === 'region') return { key, vertex: false, timeline: null, vertices: null };
  if (g.kind === 'linkedmesh') {
    const source = doc.skins.find((k) => k.name === g.skin)?.attachments[g.slot]?.[g.source]?.geometry;
    const vertices = source !== undefined && source.kind !== 'region' && source.kind !== 'linkedmesh' ? source.vertices : null;
    return { key, vertex: true, timeline: s.record.timelines === true ? `${g.skin}/${g.slot}/${g.source}` : `${s.skin}/${slot.name}/${s.placeholder}`, vertices };
  }
  return { key, vertex: true, timeline: `${s.skin}/${slot.name}/${s.placeholder}`, vertices: g.vertices };
}
