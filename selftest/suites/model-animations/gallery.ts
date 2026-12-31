import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { compile, editorAnimationOrder } from '../../../src/compile.ts';
import { withoutParserDefaults } from '../../../src/keyorder.ts';
import { emitAnimation, emitAnimations } from '../../../src/emit_spine.ts';
import { type CompiledAnimation, type ModelKey, type ModelTimelines } from '../../../src/model.ts';
import { EVERY_GLOBAL_PHYSICS } from '../../../src/motion.ts';
import { type CompileResult, type SpineAnimation, type SpineSkeletonJson } from '../../../src/types.ts';
import { ROOT } from '../../support/root.ts';
import { modelKey, animationsAsFileText, IK_FLAGS_AT_DEFAULT, type AnimationProbe } from './probe.ts';

/**
 * The model's animations as one text — every `Map` spelled as its entry list,
 * so an order the model holds is part of the text — to see whether anything
 * reached into them.
 */
function modelAnimationsText(animations: ReadonlyMap<string, CompiledAnimation>): string {
  return JSON.stringify(animations, (_key, value: unknown) => (value instanceof Map ? [...value.entries()] : value));
}

/** Every key of one model animation beside the key the emitter wrote for it, with the group it sits in. */
function pairedKeys(model: CompiledAnimation, emitted: SpineAnimation): Array<{ group: string; model: ModelKey; emitted: Record<string, unknown> | undefined }> {
  const out: Array<{ group: string; model: ModelKey; emitted: Record<string, unknown> | undefined }> = [];
  const pair = (group: string, keys: readonly ModelKey[], written: unknown): void => {
    keys.forEach((key, i) => out.push({ group, model: key, emitted: Array.isArray(written) ? (written[i] as Record<string, unknown>) : undefined }));
  };
  const byName = (group: 'bones' | 'slots' | 'path' | 'physics' | 'slider', targets: ReadonlyMap<string, ModelTimelines>): void => {
    const written = (emitted[group] ?? {}) as Record<string, Record<string, unknown>>;
    for (const [target, timelines] of targets) {
      for (const [name, keys] of timelines) pair(group, keys, written[target === EVERY_GLOBAL_PHYSICS && group === 'physics' ? '' : target]?.[name]);
    }
  };
  byName('bones', model.bones);
  byName('slots', model.slots);
  byName('path', model.constraints.path);
  byName('physics', model.constraints.physics);
  byName('slider', model.constraints.slider);
  for (const group of ['ik', 'transform'] as const) {
    const written = (emitted[group] ?? {}) as Record<string, unknown>;
    for (const [name, keys] of model.constraints[group]) pair(group, keys, written[name]);
  }
  const attachments = (emitted.attachments ?? {}) as Record<string, Record<string, Record<string, Record<string, unknown>>>>;
  for (const [skin, bySlot] of model.attachments) {
    for (const [slot, byAttachment] of bySlot) {
      for (const [attachment, timelines] of byAttachment) {
        if (timelines.deform) pair('deform', timelines.deform, attachments[skin]?.[slot]?.[attachment]?.deform);
        if (timelines.sequence) pair('sequence', timelines.sequence, attachments[skin]?.[slot]?.[attachment]?.sequence);
      }
    }
  }
  pair('drawOrder', model.drawOrder, emitted.drawOrder);
  pair('events', model.events, emitted.events);
  return out;
}

export function checkGallery(say: (name: string, ok: boolean, detail: string, why: string) => void, probe: AnimationProbe, work: string): void {
  const { everyCompiled } = probe;
  // --- MA07: every key a fresh copy in the model key's own order -------------
  const gallery = existsSync(resolve(ROOT, 'gallery'))
    ? readdirSync(resolve(ROOT, 'gallery')).sort().filter((name) => existsSync(resolve(ROOT, 'gallery', name, 'rig.json')) && existsSync(resolve(ROOT, 'gallery', name, 'motion.json')))
    : [];
  const compiled: Array<{ label: string; result: CompileResult }> = [];
  if (everyCompiled.result !== null) compiled.push({ label: 'the every-group probe', result: everyCompiled.result });
  const galleryFaults: string[] = [];
  for (const [i, name] of gallery.entries()) {
    try {
      compiled.push({ label: `gallery/${name}`, result: compile({ rigPath: resolve(ROOT, 'gallery', name, 'rig.json'), motionPath: resolve(ROOT, 'gallery', name, 'motion.json'), outDir: join(work, `animations${i}`) }) });
    } catch (err) {
      galleryFaults.push(`gallery/${name} did not compile: ${(err as Error).message}`);
    }
  }
  {
    const probes: string[] = [...galleryFaults];
    let keys = 0;
    let atZero = 0;
    for (const { label, result } of compiled) {
      const slotIndex = new Map(result.model.slots.map((slot, i) => [slot.name, i] as const));
      for (const [name, animation] of result.model.animations) {
        const emitted = emitAnimation(animation, slotIndex);
        for (const { group, model, emitted: key } of pairedKeys(animation, emitted)) {
          keys++;
          if (key === undefined) {
            probes.push(`${label} "${name}" ${group}: a model key has no emitted key beside it`);
            continue;
          }
          if (key === model) probes.push(`${label} "${name}" ${group}: the emitted key IS the model's object`);
          const want: Record<string, unknown> = {};
          for (const [field, value] of Object.entries(model)) {
            if (group === 'ik' && field in IK_FLAGS_AT_DEFAULT && value === IK_FLAGS_AT_DEFAULT[field]) continue;
            want[field] = value;
          }
          if (group === 'drawOrder' && Array.isArray(key.offsets) && Array.isArray(model.offsets)) {
            if ((key.offsets as unknown[]).some((move) => (model.offsets as unknown[]).includes(move))) probes.push(`${label} "${name}": a draw-order move IS the model's object`);
            want.offsets = key.offsets;
          }
          if (JSON.stringify(key) !== JSON.stringify(want)) probes.push(`${label} "${name}" ${group}: the model key ${JSON.stringify(model)} is emitted ${JSON.stringify(key)}`);
        }
      }
      // The passes ran on the file's keys: a key at 0 still holds `time: 0` in the model.
      const file = JSON.parse(result.skeletonText) as SpineSkeletonJson;
      for (const [name, animation] of result.model.animations) {
        for (const { model, emitted: key } of pairedKeys(animation, file.animations[name] ?? {})) {
          if (model.time === 0 && key !== undefined && !('time' in key)) atZero++;
        }
      }
    }
    if (atZero === 0) probes.push('no model key at t=0 was found beside a file key that leaves `time` out, so nothing here shows the passes stayed off the model');
    // What handing a key over by reference would do: the pass deletes `time: 0` from it.
    const shared = modelKey(0, { value: 1 });
    withoutParserDefaults({ animations: { x: { bones: { b: { rotate: [shared] } } } } });
    if ('time' in shared) probes.push('the parser-default pass left `time: 0` on a key it was handed, so this control cannot tell a shared key from a copy');
    const held = probes.length === 0;
    say(
      'MA07_EVERY_KEY_IS_WRITTEN_AS_A_FRESH_COPY_OF_THE_MODELS_IN_ITS_OWN_ORDER',
      held,
      probeDetail(held, probes, `${compiled.length} compiled rig(s), ${keys} model key(s): each is written as a new object whose fields are the model key's in the model key's order (an ik flag at its default and the draw-order sort aside); ${atZero} model key(s) at t=0 still hold \`time: 0\` where the file leaves it out; a key handed to the parser-default pass by reference loses its \`time\``),
      'issue #921: the brief asked for the model\'s keys by identity, and identity is what would let the in-place passes delete a first key\'s `time: 0` and re-key an ik key inside the model — so the emitter copies, and a spread copy keeps the key\'s insertion order, which is the byte the brief wanted identity to guard',
    );
  }

  // --- MA08: the compiled animations are the model through the emitter -----
  {
    const probes: string[] = [...galleryFaults];
    for (const { label, result } of compiled) {
      const before = modelAnimationsText(result.model.animations);
      const file = JSON.parse(result.skeletonText) as SpineSkeletonJson;
      const emitted = animationsAsFileText(emitAnimations(result.model.animations, result.model.slots, editorAnimationOrder));
      if (emitted !== JSON.stringify(file.animations)) probes.push(`${label}: the model's animations through the emitter and the two passes are not the file's`);
      if (modelAnimationsText(result.model.animations) !== before) probes.push(`${label}: emitting and the passes changed the model`);
      const declared = [...result.model.animations.keys()];
      if (JSON.stringify(declared) !== JSON.stringify(Object.keys(result.declaredDurations))) probes.push(`${label}: the model holds [${declared.join(', ')}] and the spec declares [${Object.keys(result.declaredDurations).join(', ')}]`);
      for (const [name, animation] of result.model.animations) {
        if (animation.duration !== result.declaredDurations[name]) probes.push(`${label} "${name}": the model's duration ${animation.duration} is not the declared ${result.declaredDurations[name]}`);
      }
    }
    const held = probes.length === 0;
    say(
      'MA08_COMPILED_ANIMATIONS_ARE_THE_MODEL_THROUGH_THE_EMITTER_AND_THE_MODEL_IS_UNTOUCHED',
      held,
      probeDetail(held, probes, `${compiled.length} rig(s) — the every-group probe and every gallery rig: the model's animations through \`emitAnimations\` and the two passes are the file's \`animations\` text, the model reads the same after, and each animation holds the declared duration in the spec's order`),
      'issue #921\'s shape: the model holds values and the emitter owns the bytes — the group order, the omissions, the name order and the spellings',
    );
  }
}
