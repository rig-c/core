import { activeBones, CORE_INHERIT_MODES, foldInheritMode, readBlend, readModel, shownAttachment, shownRow } from '../../src/core/index.ts';
import { sampleTime } from '../../src/core/animation.ts';
import { type OracleOptions } from '../pose_oracle.ts';
import { GATE_OPTIONS } from './options.ts';
import {
  CENSUS_FIELDS,
  type CensusRow,
  SLOT_CENSUS_FIELDS,
  type SlotCensusRow,
  ATTACHMENT_CENSUS_FIELDS,
  type AttachmentCensusRow,
  ANIMATION_CENSUS_FIELDS,
  type AnimationCensusField,
  type AnimationCensusRow,
} from './schema.ts';

/** The census of one model document, with reflection read off the spine-core setup pose. */
export function censusOf(modelText: string, reflecting: ReadonlySet<string>): CensusRow {
  const doc = readModel(modelText);
  const modes = Object.fromEntries(CORE_INHERIT_MODES.map((m) => [m, 0])) as CensusRow['modes'];
  const fields = Object.fromEntries(CENSUS_FIELDS.map((f) => [f, 0])) as CensusRow['fields'];
  for (const bone of doc.bones) {
    const mode = bone.inheritMode === undefined ? 'normal' : foldInheritMode(bone.inheritMode);
    if (mode !== null) modes[mode]++;
    for (const f of ['length', 'scaleX', 'scaleY', 'shearX', 'shearY'] as const) if (bone[f] !== undefined) fields[f]++;
    if (bone.skinRequired !== undefined) fields.skinRequired++;
    if ((bone.scaleX ?? 1) < 0 || (bone.scaleY ?? 1) < 0) fields.negativeScale++;
    if (Math.abs(bone.rotation ?? 0) >= 360) fields.rotation360++;
    if (bone.parent !== undefined && reflecting.has(bone.parent)) fields.reflectingParent++;
  }
  return { bones: doc.bones.length, modes, fields };
}

/**
 * The slots' census of one model document — the header's fields, each a count
 * of slots (of skins, for `secondSkin`: the skins after the first). What a
 * slot shows is resolved by the core's own rule (`shownAttachment`), so a
 * field counts what the block the core poses actually carries.
 */
export function slotCensusOf(modelText: string): SlotCensusRow {
  const doc = readModel(modelText);
  const out = { slots: doc.slots.length, ...Object.fromEntries(SLOT_CENSUS_FIELDS.map((f) => [f, 0])) } as SlotCensusRow;
  out.secondSkin = Math.max(0, doc.skins.length - 1);
  const active = activeBones(doc);
  for (const slot of doc.slots) {
    if (slot.setup === null) out.nullSetup++;
    else {
      const filling = doc.skins.filter((k) => k.attachments[slot.name]?.[slot.setup as string] !== undefined).length;
      if (filling === 0) out.unfilled++;
      if (filling > 1) out.multiFilled++;
    }
    if (slot.color !== undefined) out.colour++;
    if (slot.color !== undefined && slot.color.length === 6) out.colour6++;
    if (slot.dark !== undefined) out.dark++;
    if (slot.dark !== undefined && slot.dark.length === 8) out.dark8++;
    if (slot.blend !== undefined) out[`blend${readBlend(slot)}`]++;
    if (!active.has(slot.bone)) out.inactiveBone++;
    const shown = shownAttachment(doc, slot);
    if (shown === null) continue;
    if ('conflict' in shown) {
      out.conflicting++;
      continue;
    }
    const row = shownRow(shown);
    if (row.name !== shown.placeholder) out.nameDiffers++;
    if (shown.record.path !== undefined && shown.record.path !== row.name) out.pathDiffers++;
    out[shown.record.kind]++;
  }
  out.sliderKeysSlot = doc.constraints.filter((c) => c.kind === 'slider' && (doc.animations.find((a) => a.name === c.animation)?.slots.length ?? 0) > 0).length;
  return out;
}

/**
 * The animations' census of one model document — the fields of
 * `ANIMATION_CENSUS_FIELDS`, each a count over every animation; the
 * before/after counts over the gate's sample times (`options`).
 */
export function animationCensusOf(modelText: string, options: OracleOptions = GATE_OPTIONS): AnimationCensusRow {
  const doc = readModel(modelText);
  const out = { animations: doc.animations.length, ...Object.fromEntries(ANIMATION_CENSUS_FIELDS.map((f) => [f, 0])) } as AnimationCensusRow;
  const channelsOf: Record<string, string[]> = {
    translate: ['x', 'y'], translatex: ['x'], translatey: ['y'], scale: ['sx', 'sy'], scalex: ['sx'], scaley: ['sy'],
    shear: ['hx', 'hy'], shearx: ['hx'], sheary: ['hy'], rotate: ['r'], inherit: ['mode'],
  };
  for (const anim of doc.animations) {
    const tl = anim.timelines;
    const times = Array.from({ length: options.samples }, (_v, i) => sampleTime(options.phase, tl.duration, i, options.samples));
    const each = (group: 'bone' | 'slot', kind: string, keys: ReadonlyArray<{ time: number; curve: unknown }>): void => {
      out[`${group}.${kind}` as AnimationCensusField]++;
      keys.forEach((k, i) => {
        if (i === keys.length - 1 || kind === 'attachment' || kind === 'inherit') return;
        out[`${group}.${k.curve === 'linear' ? 'linear' : k.curve === 'stepped' ? 'stepped' : 'bezier'}` as AnimationCensusField]++;
      });
      out.beforeFirstKey += times.filter((t) => t < keys[0].time).length;
      out.afterLastKey += times.filter((t) => t > keys[keys.length - 1].time).length;
    };
    for (const b of tl.bones) {
      for (const x of b.timelines) each('bone', x.kind, x.keys);
      const channels = b.timelines.flatMap((x) => channelsOf[x.kind] ?? []);
      if (new Set(channels).size < channels.length) out.overlappingBoneChannels++;
    }
    for (const sl of tl.slots) for (const x of sl.timelines) each('slot', x.kind, x.keys);
    // Construct 4's remainder (issue #955): each deform and sequence timeline by what it keys, the draw order and the events.
    const sliding = doc.constraints.some((c) => c.kind === 'slider' && c.animation === anim.name);
    for (const a of tl.attachments) {
      const record = doc.skins.find((k) => k.name === a.skin)?.attachments[a.slot]?.[a.attachment];
      const g = record?.geometry;
      const keys = a.deform;
      if (keys !== null) {
        out.deform++;
        const vertices = g !== undefined && g.kind !== 'region' && g.kind !== 'linkedmesh' ? g.vertices : null;
        if (vertices?.weighted === true) out.deformWeighted++;
        if (g?.kind === 'path') out.deformPath++;
        if (g?.kind === 'clipping') out.deformClipping++;
        if (doc.skins.some((k) => Object.values(k.attachments).some((t) => Object.values(t).some((r) => r.geometry?.kind === 'linkedmesh' && r.timelines === true && r.geometry.skin === a.skin && r.geometry.slot === a.slot && r.geometry.source === a.attachment)))) out.deformLinked++;
        const length = vertices === null ? 0 : vertices.weighted ? 2 * vertices.bindings.reduce((n, b) => n + b.length, 0) : vertices.xy.length;
        keys.forEach((k, i) => {
          if (i < keys.length - 1 && Array.isArray(k.curve)) out.deformBezier++;
          if (i < keys.length - 1 && k.curve === 'stepped') out.deformStepped++;
          if (k.vertices.length === 0) out.deformEmptyKey++;
          else if (k.offset > 0 || k.vertices.length < length) out.deformPartialRun++;
        });
        if (sliding) out.deformSlider++;
      }
      if (a.sequence !== null) {
        out.sequence++;
        if (g?.kind === 'region') out.sequenceRegion++;
        if (sliding) out.sequenceSlider++;
      }
    }
    if (tl.drawOrder.length > 0) {
      out.drawOrder++;
      out.drawOrderEmpty += tl.drawOrder.filter((k) => k.moves.length === 0).length;
      if (sliding) out.drawOrderSlider++;
    }
    if (tl.events.length > 0) out.events++;
  }
  // An event key or definition stating a payload the row carries: the int, float or string a fired row reads.
  const raw = JSON.parse(modelText) as { events?: Array<Record<string, unknown>>; animations?: Array<{ events?: Array<Record<string, unknown>> }> };
  const payload = (e: Record<string, unknown>): boolean => e.int !== undefined || e.float !== undefined || e.string !== undefined;
  out.eventPayload = (raw.events ?? []).filter(payload).length + (raw.animations ?? []).reduce((n, a) => n + (a.events ?? []).filter(payload).length, 0);
  return out;
}

/**
 * The attachments' census of one model document (issue #931) — the header's
 * fields, each a count of slots whose setup attachment (resolved by the core's
 * own `shownAttachment`) has it. `reflecting` and `sheared` are the bones
 * whose setup world matrix reflects (determinant below 0) or shears (columns
 * not at right angles), read off the spine-core dump.
 */
export function attachmentCensusOf(modelText: string, reflecting: ReadonlySet<string>, sheared: ReadonlySet<string>): AttachmentCensusRow {
  const doc = readModel(modelText);
  const out = Object.fromEntries(ATTACHMENT_CENSUS_FIELDS.map((f) => [f, 0])) as AttachmentCensusRow;
  const skewed = (bone: string): boolean => reflecting.has(bone) || sheared.has(bone);
  for (const slot of doc.slots) {
    const shown = shownAttachment(doc, slot);
    if (shown === null || 'conflict' in shown) continue;
    const g = shown.record.geometry;
    if (g === undefined) continue;
    if (g.kind === 'boundingbox' || g.kind === 'path') out[g.kind]++;
    if (g.kind === 'region') {
      const r = g.region;
      if (r.atlas === null) out.nullAtlas++;
      else if (r.atlas.offsetX !== 0 || r.atlas.offsetY !== 0 || r.atlas.width !== r.atlas.originalWidth || r.atlas.height !== r.atlas.originalHeight) out.trimmedRegion++;
      if ((r.scaleX ?? 1) !== 1 || (r.scaleY ?? 1) !== 1 || (r.rotation ?? 0) !== 0) out.scaledOrTurnedRegion++;
      if ((r.scaleX ?? 1) < 0 || (r.scaleY ?? 1) < 0 || reflecting.has(slot.bone)) out.mirroredRegion++;
      if (isSequence(modelText, shown.skin, slot.name, shown.placeholder)) out.sequenceRegion++;
    }
    let vertices = g.kind === 'mesh' || g.kind === 'clipping' ? g.vertices : null;
    if (g.kind === 'linkedmesh') {
      out.linkedMesh++;
      const source = doc.skins.find((k) => k.name === g.skin)?.attachments[g.slot]?.[g.source]?.geometry;
      vertices = source?.kind === 'mesh' ? source.vertices : null;
    }
    if (g.kind === 'clipping') {
      out.clipping++;
      if (g.end !== null) out.clipEnd++;
    }
    if (vertices === null || g.kind === 'clipping') continue;
    const bones = vertices.weighted ? [...new Set(vertices.bindings.flatMap((v) => v.map((b) => b.bone)))] : [slot.bone];
    if (vertices.weighted) out.weightedMesh++;
    if (bones.length > 1) out.multiBoneMesh++;
    if (bones.some(skewed)) out.skewedBinding++;
  }
  return out;
}

/** Whether the record at skin/slot/placeholder states a `sequence` — read off the text, since the core keeps only the setup frame's rectangle. */
function isSequence(modelText: string, skin: string, slot: string, placeholder: string): boolean {
  const doc = JSON.parse(modelText) as { skins: Array<{ name: string; attachments: Record<string, Record<string, { sequence?: unknown }>> }> };
  return doc.skins.find((k) => k.name === skin)?.attachments[slot]?.[placeholder]?.sequence !== undefined;
}
