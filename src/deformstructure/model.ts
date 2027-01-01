import { fileAnimationOrder, fileSkinOrder, skinsInFileOrder } from '../compile.ts';
import { CoreInputError } from '../core/index/schema.ts';
import type { DialBoneField } from '../core/hooks.ts';
import type { CompiledDocument } from '../core/index.ts';
import { CompileError } from '../errors.ts';
import { animationOf } from './animations.ts';
import { modelRecords } from './records.ts';
import { modelDeformTimeline } from './timeline.ts';
import type { SurveySkin, SurveySlider, SurveyStructure } from './types.ts';

/** The bone field each rig-spec property reads. */
const PROPERTY_FIELD: Record<string, DialBoneField> = { rotate: 'rotation', x: 'x', y: 'y', scaleX: 'scaleX', scaleY: 'scaleY', shearY: 'shearY' };

/** The model document's reading of the survey's structure (the header). */
export function modelStructure(doc: CompiledDocument): SurveyStructure {
  const slotIndex = new Map(doc.slots.map((s, i) => [s.name, i] as const));
  const skinHandles = new Map<string, SurveySkin>();
  const skinOf = (name: string): SurveySkin | null => {
    if (!doc.skins.some((k) => k.name === name)) return null;
    let handle = skinHandles.get(name);
    if (handle === undefined) {
      handle = { name };
      skinHandles.set(name, handle);
    }
    return handle;
  };
  const records = modelRecords(doc, slotIndex);
  // The order the Spine file lists the animations in (`fileAnimationOrder`,
  // issue #1034): stated by a `rigc-compiled/3` document (`editorOrder`, issue
  // #1026), and derived for a `/2` or `/1` one, which does not state it, by the
  // emitter's own rule — integer-like names first, as the file keys them.
  let order: readonly string[];
  try {
    order = fileAnimationOrder(doc);
  } catch (err) {
    if (!(err instanceof CompileError)) throw err;
    throw new CoreInputError(`the animations' order in the Spine file is not settled by the model's names — ${err.message}`);
  }
  const animations = order.map((name) => {
    const a = doc.animations.find((x) => x.name === name);
    if (a === undefined) throw new CoreInputError(`the editor's order named animation "${name}", which is not in the model document`);
    return animationOf(a, slotIndex, (timeline, keys) => modelDeformTimeline(timeline, keys, slotIndex, records, skinOf));
  });
  const sliders: SurveySlider[] = [];
  for (const c of doc.constraints) {
    const r = c.record;
    if (c.kind !== 'slider' || r?.kind !== 'slider') continue;
    sliders.push({
      name: r.name,
      mix: r.mix,
      animation: r.animation,
      duration: r.timelines.duration,
      bone: r.bone,
      local: r.local,
      stated: PROPERTY_FIELD[r.property] ?? null,
      reader: r.property,
      from: r.from,
      to: r.to,
      scale: r.scale,
      loop: r.loop,
    });
  }
  // The skins in the order the Spine file lists them (`fileSkinOrder`, issue #1034), as the runtime's structure lists its skins:
  // stated by a `/3` document, derived for a `/2` or `/1` one by the emitter's rule, which a comparator-moved name set shows.
  let skins: CompiledDocument['skins'];
  try {
    skins = skinsInFileOrder(doc.skins, fileSkinOrder(doc)).map((walk) => walk.skin);
  } catch (err) {
    if (!(err instanceof CompileError)) throw err;
    throw new CoreInputError(`the skins' order in the Spine file is not settled by the model's names — ${err.message}`);
  }
  return {
    skins: skins.flatMap((k) => {
      const handle = skinOf(k.name);
      return handle === null || skins.find((x) => x.name === k.name) !== k ? [] : [handle];
    }),
    animations,
    sliders,
    slotName: (index) => doc.slots[index]?.name ?? `#${index}`,
    skinsNamed: (name) => doc.skins.filter((k) => k.name === name).length,
  };
}
