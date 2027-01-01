import type { ModelBone } from '../../model.ts';
import { keyIndexAt } from '../animation/curves.ts';
import { SLOT_COLOUR_TIMELINES, type BoneTimelineKind } from '../animation/timelines.ts';
import { readColour } from '../index/readout.ts';
import { foldInheritMode } from '../index/schema.ts';
import { shownAttachmentOf, shownRow } from '../index/view-cache.ts';
import { CORE_ALL_SKINS, lookupSkins, slotTimelinesApply } from '../skins.ts';
import type { AdditiveTimeline } from './catalogue.ts';
import { addField, blendMoves, channelsAt, type CellProbe } from './samples.ts';

type BoneField = 'x' | 'y' | 'rotation' | 'scaleX' | 'scaleY' | 'shearX' | 'shearY';

const BONE_FIELDS: Readonly<Record<Exclude<BoneTimelineKind, 'inherit'>, readonly BoneField[]>> = {
  rotate: ['rotation'],
  translate: ['x', 'y'],
  translatex: ['x'],
  translatey: ['y'],
  scale: ['scaleX', 'scaleY'],
  scalex: ['scaleX'],
  scaley: ['scaleY'],
  shear: ['shearX', 'shearY'],
  shearx: ['shearX'],
  sheary: ['shearY'],
};

/** The setup value of a bone field. */
function boneSetup(bone: ModelBone, field: BoneField): number {
  return bone[field] ?? (field === 'scaleX' || field === 'scaleY' ? 1 : 0);
}

export function probeBone(probe: CellProbe, t: Extract<AdditiveTimeline, { group: 'bone' }>): void {
  const bone = probe.doc.bones.find((candidate) => candidate.name === t.bone);
  if (bone === undefined || !probe.active.has(bone.name)) return;
  if (t.word === 'inherit') {
    // The displaced pose holds the mode's number plus 0.375, which no mode is.
    const setup = foldInheritMode(bone.inheritMode ?? 'normal') ?? 'normal';
    for (const time of probe.times) {
      const i = keyIndexAt(t.keys, time);
      if (i >= 0 && (probe.state === 'displaced' || t.keys[i].mode !== setup)) probe.wrote = true;
    }
    return;
  }
  const fields = BONE_FIELDS[t.word];
  for (const time of probe.times) {
    const values = channelsAt(t.keys, time);
    fields.forEach((field, channel) => {
      const setup = boneSetup(bone, field);
      const value = values[channel];
      if (probe.mode === 'adds') {
        const delta = field === 'scaleX' || field === 'scaleY' ? value * setup - setup : value;
        addField(probe, `bone:${bone.name}.${field}`, time, setup + probe.shift, delta);
      } else if (blendMoves(setup + probe.shift, value)) probe.wrote = true;
    });
  }
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export function probeSlot(probe: CellProbe, t: Extract<AdditiveTimeline, { group: 'slot' }>): void {
  const { doc } = probe;
  const slot = doc.slots.find((candidate) => candidate.name === t.slot);
  if (slot === undefined || !slotTimelinesApply(doc, slot, probe.active)) return;
  if (t.word === 'attachment') {
    const nameShown = (placeholder: string | null): string | null => {
      const shown = shownAttachmentOf(doc, slot, placeholder, CORE_ALL_SKINS, lookupSkins);
      return shown === null || 'conflict' in shown ? null : shownRow(shown).name;
    };
    // The setup pose shows the setup attachment; the displaced pose shows nothing.
    const current = probe.state === 'setup' ? nameShown(slot.setup) : null;
    for (const time of probe.times) {
      const i = keyIndexAt(t.keys, time);
      if (i >= 0 && nameShown(t.keys[i].name ?? null) !== current) probe.wrote = true;
    }
    return;
  }
  const shape = SLOT_COLOUR_TIMELINES[t.word];
  const light = readColour(slot.color ?? 'ffffffff');
  const dark = slot.dark === undefined ? null : readColour(slot.dark);
  for (const time of probe.times) {
    const values = channelsAt(t.keys, time);
    shape.channels.forEach((channel: string, i: number) => {
      const second = channel.endsWith('2');
      const at = ['r', 'g', 'b', 'a'].indexOf(second ? channel.slice(0, 1) : channel);
      const setup = second ? (dark === null ? Number.NaN : dark[at]) : light[at];
      if (String(clamp01(values[i])) !== String(setup + probe.shift)) probe.wrote = true;
    });
  }
}
