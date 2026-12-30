import { type CoreAnimationTimelines, type CoreTarget, type BoneTimelineKind, SLOT_COLOUR_TIMELINES } from './timelines.ts';
import { type CompiledDocument, CoreInputError, type CoreSlotRow, viewColours, WHITE, shownAttachment, readBlend, gridRound, activeBones, shownRow } from '../index.ts';
import { type TimelinePlant, keyAt, valuesAt } from './curves.ts';
import type { ModelBone, ModelSlot } from '../../model.ts';
import { type SliderApplication, applySliderSlots } from '../constraints_slider.ts';
import { slotTimelinesApply } from '../skins.ts';

/** Each animation's bone timelines by bone name, kept with the timelines they index (`posedBones`). */
const boneTimelinesByName = new WeakMap<CoreAnimationTimelines, ReadonlyMap<string, CoreTarget<BoneTimelineKind>>>();

/** The animation's bone timelines by bone name, built once per timelines object (issue #1134: a walk built it again on every step); timelines read are never written. */
function boneTimelinesOf(timelines: CoreAnimationTimelines): ReadonlyMap<string, CoreTarget<BoneTimelineKind>> {
  let byName = boneTimelinesByName.get(timelines);
  if (byName === undefined) {
    byName = new Map(timelines.bones.map((b) => [b.name, b]));
    boneTimelinesByName.set(timelines, byName);
  }
  return byName;
}

/** The bones posed by the animation's bone timelines at `t`: copies of the setup bones with the posed fields — the header's rules. */
export function posedBones(doc: CompiledDocument, timelines: CoreAnimationTimelines, t: number, plant: TimelinePlant = {}): ModelBone[] {
  const byName = boneTimelinesOf(timelines);
  return doc.bones.map((setup) => {
    const target = byName.get(setup.name);
    if (target === undefined) return setup;
    const bone: ModelBone = { ...setup };
    for (const tl of target.timelines) {
      if (tl.kind === 'inherit') {
        const key = keyAt(tl.keys, t, plant);
        if (key === null) {
          if (setup.inheritMode === undefined) delete bone.inheritMode;
          else bone.inheritMode = setup.inheritMode;
        } else bone.inheritMode = key.mode;
        continue;
      }
      const v = valuesAt(tl.keys, t, plant);
      const add = (field: 'x' | 'y' | 'rotation' | 'shearX' | 'shearY', i: number): void => {
        bone[field] = (setup[field] ?? 0) + (v === null ? 0 : v[i]);
      };
      const times = (field: 'scaleX' | 'scaleY', i: number): void => {
        bone[field] = (setup[field] ?? 1) * (v === null ? 1 : v[i]);
      };
      switch (tl.kind) {
        case 'rotate': add('rotation', 0); break;
        case 'translate': add('x', 0); add('y', 1); break;
        case 'translatex': add('x', 0); break;
        case 'translatey': add('y', 0); break;
        case 'shear': add('shearX', 0); add('shearY', 1); break;
        case 'shearx': add('shearX', 0); break;
        case 'sheary': add('shearY', 0); break;
        case 'scale': times('scaleX', 0); times('scaleY', 1); break;
        case 'scalex': times('scaleX', 0); break;
        case 'scaley': times('scaleY', 0); break;
      }
    }
    return bone;
  });
}

/**
 * A player's bone-local adjustment (issue #1336): a function the live track
 * (`openTrack`'s `adjust`, `../track.ts`) calls once per pose, after the
 * animation's timelines have posed the bone locals at the step's time and
 * before the world transforms, the constraints and the physics step — so a
 * write is what the rest of the step reads: the bone's children, the
 * attachments drawn through it, every constraint and the physics constraint
 * stepped on top of it. It is spine-core's "application code" writing
 * `Bone.pose` between `AnimationState.apply` and `updateWorldTransform`
 * (`CO50` holds the two equal at tolerance 0).
 *
 * - **The view is the step's locals, posed from the setup pose.** Every pose
 *   of a walk is posed from the setup pose at its time (`../raw.ts`,
 *   `TrackState`), so a write lives for the pose it was written in and the
 *   next step's hook reads the timelines' value again, not the write. A
 *   channel no timeline keys reads its setup value on every step.
 * - **A bone the hook does not write is untouched**: the timelines' bone
 *   object as it was, the setup bone itself where nothing keys it. A written
 *   bone is copied before the write, so the document is never written.
 * - **A write that is not a finite number is refused by name**, the bone, the
 *   channel and the value — where the core refuses a non-finite value, by
 *   name, rather than posing a picture with it (`finite` in `../raw.ts`).
 */
export interface BoneLocals {
  rotation: number;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  shearX: number;
  shearY: number;
}

/** The locals of a step's bones, by name (`BoneLocals`). */
export interface AdjustableLocals {
  /** The document's bones, in its order. */
  readonly names: readonly string[];
  /** One bone's locals, read and written in place; a name the document has no bone for is refused by name. */
  bone(name: string): BoneLocals;
}

/** The pose being adjusted (issue #1540), independent of the physics clock. */
export interface LocalAdjustContext {
  /** Current track-0 entry's unwrapped seconds, starting at 0; null without that entry. */
  readonly trackTime: number | null;
  /** That same entry's animation name; null without it or for an explicit empty entry. */
  readonly animation: string | null;
  /** Running sum of this walk's steps, in seconds; never the physics clock. */
  readonly globalTime: number;
}

/** Called once per evaluated pose, after track composition and before world transforms and physics. Unary callbacks remain assignable. */
export type LocalAdjust = (locals: AdjustableLocals, ctx: LocalAdjustContext) => void;

/** The seven channels a `BoneLocals` reads and writes, each with the value an unstated one reads as (`worldTransforms`' defaults). */
const LOCAL_CHANNELS = { rotation: 0, x: 0, y: 0, scaleX: 1, scaleY: 1, shearX: 0, shearY: 0 } as const;
type LocalChannel = keyof typeof LOCAL_CHANNELS;

/** One bone of a step's `bones`, read through and written through, copied on its first write (`BoneLocals`' second rule). */
class StepLocals implements BoneLocals {
  constructor(
    private readonly bones: ModelBone[],
    private readonly index: number,
    private readonly setup: ModelBone,
  ) {}

  private read(channel: LocalChannel): number {
    return this.bones[this.index][channel] ?? LOCAL_CHANNELS[channel];
  }

  private write(channel: LocalChannel, value: number): void {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new CoreInputError(`the adjustment wrote bone "${this.setup.name}" ${channel} = ${String(value)}, not a finite number`);
    if (this.bones[this.index] === this.setup) this.bones[this.index] = { ...this.setup };
    this.bones[this.index][channel] = value;
  }

  get rotation(): number { return this.read('rotation'); }
  set rotation(v: number) { this.write('rotation', v); }
  get x(): number { return this.read('x'); }
  set x(v: number) { this.write('x', v); }
  get y(): number { return this.read('y'); }
  set y(v: number) { this.write('y', v); }
  get scaleX(): number { return this.read('scaleX'); }
  set scaleX(v: number) { this.write('scaleX', v); }
  get scaleY(): number { return this.read('scaleY'); }
  set scaleY(v: number) { this.write('scaleY', v); }
  get shearX(): number { return this.read('shearX'); }
  set shearX(v: number) { this.write('shearX', v); }
  get shearY(): number { return this.read('shearY'); }
  set shearY(v: number) { this.write('shearY', v); }
}

/** The adjustment run over a step's `bones` (`posedBones`' array, in the document's order), which it may replace bone by bone (`BoneLocals`). */
export function adjustLocals(doc: CompiledDocument, bones: ModelBone[], adjust: LocalAdjust, context: LocalAdjustContext): void {
  const views = new Map<string, StepLocals>();
  const names = doc.bones.map((b) => b.name);
  adjust({
    names,
    bone(name: string): BoneLocals {
      let view = views.get(name);
      if (view === undefined) {
        const index = names.indexOf(name);
        if (index < 0) throw new CoreInputError(`the adjustment asked for bone ${JSON.stringify(name)}, which is not one of this document's bones`);
        // A copy the timelines made is this step's own; the setup bone is the document's, copied on its first write.
        view = new StepLocals(bones, index, doc.bones[index]);
        views.set(name, view);
      }
      return view;
    },
  }, context);
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * The slot rows at `t`, in the oracle's shape and rounding, or the conflicts
 * that leave them out: a slot showing a placeholder several skins fill
 * differently (the setup slots' ⚠️, `shownAttachment`).
 */
export function posedSlots(
  doc: CompiledDocument,
  timelines: CoreAnimationTimelines,
  t: number,
  plant: TimelinePlant = {},
  sliders: readonly SliderApplication[] = [],
  /** Filled with each slot's placeholder once the sample's own timelines have moved it, before the sliders — what the attachments are posed from (`attachmentStates`). */
  placeholders?: Map<string, string | null>,
): { rows: CoreSlotRow[]; conflicts: string[] } {
  // The view's stated colours, read once (`viewColours`); a planted reader of the light colour is called as it always was.
  const stated = viewColours(doc);
  const colour = plant.colour ?? stated;
  const byName = new Map(timelines.slots.map((s) => [s.name, s]));
  return slotRowsFrom(doc, plant, sliders, placeholders, (slot, live) => {
    let placeholder = slot.setup;
    const setupLight = slot.color === undefined ? WHITE : colour(slot.color);
    const light = [setupLight[0], setupLight[1], setupLight[2], setupLight[3]];
    const setupDark = slot.dark === undefined ? null : stated(slot.dark);
    const dark = setupDark === null ? null : [setupDark[0], setupDark[1], setupDark[2]];
    for (const tl of live ? (byName.get(slot.name)?.timelines ?? []) : []) {
      if (tl.kind === 'attachment') {
        const key = keyAt(tl.keys, t, plant);
        placeholder = key === null ? slot.setup : (key.name ?? null);
        continue;
      }
      const v = valuesAt(tl.keys, t, plant);
      const channels = SLOT_COLOUR_TIMELINES[tl.kind].channels;
      channels.forEach((name, i) => {
        const at = { r: 0, g: 1, b: 2, a: 3, r2: 4, g2: 5, b2: 6 }[name];
        if (at < 4) light[at] = v === null ? setupLight[at] : clamp01(v[i]);
        else if (dark !== null && setupDark !== null) dark[at - 4] = v === null ? setupDark[at - 4] : clamp01(v[i]);
      });
    }
    return { placeholder, light, dark };
  });
}

/**
 * What a slot holds once the timelines have posed it and before the sliders:
 * the placeholder it shows, its light colour and its dark one (`null` where
 * the slot states none). `posedSlots` reads it off one animation at `t`; the
 * live tracks off their mixed entries (`../tracks.ts`, issue #1336).
 */
export interface SlotBase {
  placeholder: string | null;
  light: number[];
  dark: number[] | null;
}

/**
 * The slot rows from each slot's `SlotBase` — `baseOf`, called once per slot
 * in the document's order with whether the slot is animated at all — then the
 * sliders, the resolution and the oracle's row: `posedSlots`' body past the
 * timelines, which the live tracks share (`../tracks.ts`).
 */
export function slotRowsFrom(
  doc: CompiledDocument,
  plant: TimelinePlant,
  sliders: readonly SliderApplication[],
  placeholders: Map<string, string | null> | undefined,
  baseOf: (slot: ModelSlot, live: boolean) => SlotBase,
): { rows: CoreSlotRow[]; conflicts: string[] } {
  const resolve = plant.shown ?? shownAttachment;
  const blend = plant.blend ?? readBlend;
  const round = plant.round ?? gridRound;
  const rows: CoreSlotRow[] = [];
  const conflicts: string[] = [];
  const active = activeBones(doc);
  const gate = plant.slotTimelines ?? slotTimelinesApply;
  for (const slot of doc.slots) {
    // A slot on a bone the skin leaves inactive is not animated — not by the sample's timelines, not by a slider (`../skins.ts`).
    const live = gate(doc, slot, active);
    const base = baseOf(slot, live);
    let placeholder = base.placeholder;
    const { light, dark } = base;
    // The sliders, after the animation, in constraint order (`../constraints_slider.ts`).
    // What the slot shows after the sample's own timelines: the attachments' deform and sequence timelines are matched against it (`../deform.ts`, *A switch*).
    placeholders?.set(slot.name, placeholder);
    const pose = { placeholder, light, dark };
    if (live) applySliderSlots(slot.name, pose, sliders);
    placeholder = pose.placeholder;
    const shown = placeholder === null ? null : resolve(doc, { ...slot, setup: placeholder });
    if (shown !== null && 'conflict' in shown) {
      conflicts.push(`slot "${slot.name}" shows placeholder "${placeholder}", filled by skins ${shown.conflict.map((c) => `"${c.skin}" (shows ${JSON.stringify(c.shown)})`).join(', ')}`);
      continue;
    }
    const row = shown === null ? null : shownRow(shown);
    rows.push([
      slot.name,
      row === null ? null : row.name,
      round(light[0]), round(light[1]), round(light[2]), round(light[3]),
      dark === null ? null : [round(dark[0]), round(dark[1]), round(dark[2])],
      row === null ? null : row.path,
      // The slot's data, not its pose: no timeline moves it (the index header's blend rule).
      blend(slot),
    ]);
  }
  return { rows, conflicts };
}
