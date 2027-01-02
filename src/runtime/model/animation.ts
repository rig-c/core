import type { CoreKey } from '../../core/animation.ts';
import type { CompiledDocument, CoreAnimation } from '../../core/index.ts';
import { TRANSFORM_PROPERTIES } from '../../core/constraints.ts';
import { heldArray } from '../../core/deform.ts';
import { compileCurve, compileDeformCurve } from '../curves.ts';
import { checkedCurve, nonfiniteKeyNumber } from './key-numbers.ts';
import { ikFlags, L_ROTATION, L_SCALE_X, L_SCALE_Y, L_SHEAR_X, L_SHEAR_Y, L_X, L_Y } from './layout.ts';
import { RuntimeInputError, type Refusals } from './refusals.ts';
import type {
  RuntimeAnimation, RuntimeBoneTimeline, RuntimeConstraint, RuntimeConstraintTimeline,
  RuntimeDeformTimeline, RuntimeDrawOrderTimeline, RuntimePathTimeline, RuntimePhysics,
  RuntimePhysicsTimeline, RuntimeSliderTimeline, RuntimeSlot, RuntimeSlotTimeline,
} from './types.ts';

/** The ten bone timeline kinds that key numbers: per channel, the local field and whether it multiplies (`src/core/animation.ts`, *The bone timelines*). */
const BONE_KINDS: Record<string, ReadonlyArray<readonly [number, 0 | 1]>> = {
  rotate: [[L_ROTATION, 0]],
  translate: [[L_X, 0], [L_Y, 0]],
  translatex: [[L_X, 0]],
  translatey: [[L_Y, 0]],
  scale: [[L_SCALE_X, 1], [L_SCALE_Y, 1]],
  scalex: [[L_SCALE_X, 1]],
  scaley: [[L_SCALE_Y, 1]],
  shear: [[L_SHEAR_X, 0], [L_SHEAR_Y, 0]],
  shearx: [[L_SHEAR_X, 0]],
  sheary: [[L_SHEAR_Y, 0]],
};

const BONE_KIND_ARRAYS: ReadonlyMap<string, { fields: Int32Array; multiply: Uint8Array }> = new Map(
  Object.entries(BONE_KINDS).map(([kind, spec]) => [
    kind,
    { fields: Int32Array.from(spec, (s) => s[0]), multiply: Uint8Array.from(spec, (s) => s[1]) },
  ]),
);

/** The light (`0 .. 3`) and dark (`4 .. 6`) colour channels each colour timeline sets, in its curve's channel order (`COLOUR_CHANNELS` in `src/core/animation.ts` and `src/core/constraints_slider.ts`). */
const COLOUR_CHANNELS: Record<string, readonly number[]> = { rgba: [0, 1, 2, 3], rgb: [0, 1, 2], alpha: [3], rgba2: [0, 1, 2, 3, 4, 5, 6], rgb2: [0, 1, 2, 4, 5, 6] };

const COLOUR_CHANNEL_ARRAYS: ReadonlyMap<string, Int32Array> = new Map(
  Object.entries(COLOUR_CHANNELS).map(([kind, channels]) => [kind, Int32Array.from(channels)]),
);

/**
 * One animation compiled, its constructs not yet posed noted against it. The
 * oracle's lookups are kept: a bone or slot keyed by two targets takes the
 * LAST target (`posedBones`, `posedSlots` build a map of them), a constraint
 * keyed by two timelines the FIRST (`posedRecords` finds it).
 * A slider composes every bone and slot target in authored order within each target name.
 */
export function compileAnimation(
  anim: CoreAnimation,
  refusals: Refusals,
  ignoreEvents: boolean,
  boneIndex: ReadonlyMap<string, number>,
  slotIndex: ReadonlyMap<string, number>,
  slots: readonly RuntimeSlot[],
  constraints: readonly RuntimeConstraint[],
  doc: CompiledDocument,
  resolve: (slot: number, placeholder: string | null) => number,
): { track: RuntimeAnimation; slider: RuntimeAnimation | null } {
  const tl = anim.timelines;
  const name = anim.name;
  const label = `animation "${name}"`;
  const keyedCurve = (keys: readonly CoreKey[], channels: number, where: string) =>
    checkedCurve(compileCurve(keys, channels), keys, `${label} ${where}`);
  let cursors = 0;
  const deform = tl.attachments.filter((a) => a.deform !== null);
  const sequence = tl.attachments.filter((a) => a.sequence !== null);

  if (sequence.length > 0) refusals.note('sequence-timeline', `${sequence.length} sequence timeline(s): ${sequence.slice(0, 3).map((a) => `${a.skin}/${a.slot}/${a.attachment}`).join(', ')}${sequence.length > 3 ? ', …' : ''}`, name);

  let drawOrder: RuntimeDrawOrderTimeline | null = null;
  if (tl.drawOrder.length > 0) {
    const curve = checkedCurve(compileCurve(tl.drawOrder, 0), tl.drawOrder, `${label} draw order`);
    const ns = slots.length;
    const orders = new Int32Array(tl.drawOrder.length * ns).fill(-1);
    const moved = new Uint8Array(ns);
    for (let i = 0; i < tl.drawOrder.length; i++) {
      const base = i * ns;
      moved.fill(0);
      for (const m of tl.drawOrder[i].moves) {
        orders[base + m.slot + m.offset] = m.slot;
        moved[m.slot] = 1;
      }
      for (let s = 0, d = 0; s < ns; s++) {
        if (moved[s] !== 0) continue;
        while (orders[base + d] !== -1) d++;
        orders[base + d] = s;
        d++;
      }
    }
    drawOrder = { curve, cursor: cursors++, orders };
  }

  const lastBy = <T extends { name: string }>(targets: readonly T[]): Map<string, T> => new Map(targets.map((t) => [t.name, t]));
  const bones: RuntimeBoneTimeline[] = [];
  type BoneTarget = (typeof tl.bones)[number];
  const byTarget = new Map<BoneTarget, RuntimeBoneTimeline[]>();
  const compileBones = (target: BoneTarget, forSlider: boolean): RuntimeBoneTimeline[] => {
    const cached = byTarget.get(target);
    if (cached !== undefined) return cached;
    const keyed: RuntimeBoneTimeline[] = [];
    byTarget.set(target, keyed);
    const bone = boneIndex.get(target.name);
    if (bone === undefined) return keyed;
    for (const t of target.timelines) {
      if (t.kind === 'inherit') {
        if (!forSlider) refusals.note('inherit-timeline', `bone "${target.name}" keys its inherit mode`, name);
        else for (const c of constraints) if (c.kind === 'slider' && c.setup.animation === name) {
          refusals.note('inherit-timeline', `slider "${c.name}" applies animation "${name}" whose bone "${target.name}" keys its inherit mode`);
        }
        continue;
      }
      const spec = BONE_KIND_ARRAYS.get(t.kind)!;
      keyed.push({ bone, curve: keyedCurve(t.keys, spec.fields.length, `bone "${target.name}" ${t.kind}`), cursor: cursors++, fields: spec.fields, multiply: spec.multiply });
    }
    return keyed;
  };
  // Keep the track's last-target Map order and reuse those exact curves/cursors.
  for (const target of lastBy(tl.bones).values()) bones.push(...compileBones(target, false));
  const usedBySlider = constraints.some(c => c.kind === 'slider' && c.setup.animation === name);
  const sliderBones = usedBySlider ? tl.bones.flatMap(target => compileBones(target, true)) : [];
  type SlotTarget = (typeof tl.slots)[number];
  const slotsByTarget = new Map<SlotTarget, RuntimeSlotTimeline[]>();
  const compileSlotTargets = (targets: readonly SlotTarget[]): RuntimeSlotTimeline[] => {
    const keyedSlots = targets.flatMap((target) => {
      const si = slotIndex.get(target.name);
      return si === undefined ? [] : [{ si, target }];
    }).sort((a, b) => a.si - b.si);
    const compiled: RuntimeSlotTimeline[] = [];
    for (const { si, target } of keyedSlots) {
      // A slot on an inactive bone is not animated: its timelines are read and posed by nothing.
      if (!slots[si].live) continue;
      let keyed = slotsByTarget.get(target);
      if (keyed === undefined) {
        keyed = target.timelines.map((t): RuntimeSlotTimeline => {
          const where = `slot "${target.name}" ${t.kind}`;
          if (t.kind === 'attachment') {
            const curve = keyedCurve(t.keys, 0, where);
            const ids = Int32Array.from(t.keys.map((k) => resolve(si, k.name ?? null)));
            return { slot: si, curve, cursor: cursors++, attachments: ids, channels: null };
          }
          const channels = COLOUR_CHANNEL_ARRAYS.get(t.kind)!;
          return { slot: si, curve: keyedCurve(t.keys, channels.length, where), cursor: cursors++, attachments: null, channels };
        });
        slotsByTarget.set(target, keyed);
      }
      compiled.push(...keyed);
    }
    return compiled;
  };
  const lastSlotTargets = lastBy(tl.slots);
  const slotTimelines = compileSlotTargets([...lastSlotTargets.values()]);
  const constraintTimelines: Array<RuntimeConstraintTimeline | null> = constraints.map(() => null);
  for (const c of constraints) {
    if (c.kind === 'ik') {
      const keyed = anim.constraints.ik.find((x) => x.name === c.name);
      if (keyed === undefined) continue;
      constraintTimelines[c.index] = { constraint: c.index, curve: keyedCurve(keyed.keys, 2, `ik constraint "${c.name}"`), cursor: cursors++, flags: Uint8Array.from(keyed.keys.map((k) => ikFlags(k.flags.bendPositive, k.flags.compress, k.flags.stretch))) };
    } else if (c.kind === 'transform') {
      const keyed = anim.constraints.transform.find((x) => x.name === c.name);
      if (keyed === undefined) continue;
      constraintTimelines[c.index] = { constraint: c.index, curve: keyedCurve(keyed.keys, TRANSFORM_PROPERTIES.length, `transform constraint "${c.name}"`), cursor: cursors++, flags: null };
    }
  }
  const sliders = constraints.map((c): RuntimeSliderTimeline | null => {
    if (c.kind !== 'slider') return null;
    const keyed = anim.constraints.slider.find(t => t.name === c.name);
    if (keyed === undefined) return null;
    return { time: keyed.time === null ? null : keyedCurve(keyed.time, 1, `slider "${c.name}" time`), mix: keyed.mix === null ? null : keyedCurve(keyed.mix, 1, `slider "${c.name}" mix`), timeCursor: cursors++, mixCursor: cursors++ };
  });
  const paths = constraints.map((c): RuntimePathTimeline | null => {
    if (c.kind !== 'path') return null;
    const keyed = anim.constraints.path.find((t) => t.name === c.name);
    if (keyed === undefined) return null;
    return {
      position: keyed.position === undefined ? null : keyedCurve(keyed.position, 1, `path constraint "${c.name}" position`),
      spacing: keyed.spacing === undefined ? null : keyedCurve(keyed.spacing, 1, `path constraint "${c.name}" spacing`),
      mix: keyed.mix === undefined ? null : keyedCurve(keyed.mix, 3, `path constraint "${c.name}" mix`),
      positionCursor: cursors++,
      spacingCursor: cursors++,
      mixCursor: cursors++,
    };
  });
  const physics: RuntimePhysicsTimeline[] = (anim.constraints.physicsKeyed ?? []).map(t => ({
    kind: t.kind, cursor: cursors++, curve: keyedCurve(t.keys, t.kind === 'reset' ? 0 : 1, `physics target "${t.name}" ${t.kind}`),
    targets: Int32Array.from(constraints.filter((c): c is RuntimePhysics => c.kind === 'physics' && c.applied && (t.name === '*' ? t.kind === 'reset' || c.setup.global[t.kind] : c.name === t.name)).map(c => c.index)),
  }));
  const deforms: RuntimeDeformTimeline[] = deform.map(a => {
    const skin = doc.skins.find((s) => s.name === a.skin);
    const bySlot = skin !== undefined && Object.hasOwn(skin.attachments, a.slot) ? skin.attachments[a.slot] : undefined;
    const record = bySlot !== undefined && Object.hasOwn(bySlot, a.attachment) ? bySlot[a.attachment] : undefined;
    const g = record?.geometry;
    if (g === undefined || g.kind === 'region' || g.kind === 'linkedmesh') throw new RuntimeInputError(`deform "${a.skin}/${a.slot}/${a.attachment}" has no vertex geometry (readModel refuses it first)`);
    const keys = a.deform!;
    const identity = `${a.skin}/${a.slot}/${a.attachment}`;
    const where = `${label} deform "${identity}"`;
    const curve = checkedCurve(compileDeformCurve(keys), keys, where);
    const arrays = keys.map((key, i) => {
      const held = heldArray(g.vertices, key);
      const cell = held.findIndex(value => !Number.isFinite(value));
      if (cell !== -1) nonfiniteKeyNumber(`${where} key ${i + 1} coordinate ${cell + 1}`, held[cell]);
      return held;
    });
    return { identity, cursor: cursors++, curve, count: arrays[0].length, held: Float64Array.from(arrays.flat()) };
  });
  // Keep existing cursors for the track and append only the slider's additional targets.
  const sliderSlots = usedBySlider && lastSlotTargets.size < tl.slots.length ? compileSlotTargets(tl.slots) : null;
  tl.events.forEach((key, i) => {
    if (!Number.isFinite(key.time)) nonfiniteKeyNumber(`${label} event "${key.name}" key ${i + 1} time`, key.time);
  });
  // Even an unplayed timeline's key times contribute to the duration.
  if (!Number.isFinite(tl.duration)) nonfiniteKeyNumber(`${label} duration`, tl.duration);
  const track: RuntimeAnimation = { name, duration: tl.duration, physics, sliders, paths, deforms, bones, sliderBones, slots: slotTimelines, drawOrder, constraints: constraintTimelines, cursors, events: tl.events.length, eventKeys: Object.freeze(ignoreEvents ? [] : tl.events.map(key => Object.freeze({ name: key.name, time: key.time, int: key.int, float: key.float, string: key.string, volume: key.volume ?? 0, balance: key.balance ?? 0 }))) };
  return { track, slider: sliderSlots === null ? null : { ...track, slots: sliderSlots } };
}
