import { keyIndexAt } from '../animation/curves.ts';
import type { SolverState } from '../constraints/frames.ts';
import type { TransformProperty } from '../constraints/records.ts';
import { sourceValue } from '../constraints/transform.ts';
import type { CompiledDocument } from '../index.ts';
import { applySliderPhysics, type SliderPhysicsTarget } from './physics.ts';
import { valuesAt } from './timelines.ts';
import type { CoreSliderRecord, SliderApplication } from './types.ts';

/** The time a slider applies its animation at (the header's rule), before the animation's own loop wrap. */
function sliderTime(r: CoreSliderRecord, value: number): number {
  if (r.bone === null) return value;
  const time = r.to + (value - r.from) * r.scale;
  const d = r.timelines.duration;
  // Looping over a duration of 0 is NaN in the runtime, and it applied the keys: every key of such an animation sits at 0.
  if (r.loop && d === 0) return 0;
  return r.loop ? d + (time % d) : Math.max(0, time);
}

const ZERO_OFFSETS: Record<TransformProperty, number> = { rotate: 0, x: 0, y: 0, scaleX: 0, scaleY: 0, shearY: 0 };

/**
 * Apply one slider to the solver's bones (the header's composition rules):
 * its local values move, and the bones written are returned for the update
 * loop to pose again with everything below them. The application is pushed
 * onto `applied` for the slots.
 */
export function applySlider(state: SolverState, r: CoreSliderRecord, applied?: SliderApplication[], physics?: SliderPhysicsTarget): string[] {
  if (r.mix === 0) return [];
  const input = r.bone === null ? r.time : sourceValue(state, { source: r.bone, localSource: r.local, offsets: ZERO_OFFSETS }, r.property);
  const time = sliderTime(r, input);
  const d = r.timelines.duration;
  const at = r.loop && d !== 0 ? time % d : time;
  applied?.push({ name: r.name, input, timelines: r.timelines, at, alpha: r.mix, additive: r.additive, time });
  const alpha = r.mix;
  if (physics !== undefined && state.rules.sliderWritesPhysics) applySliderPhysics(r, at, alpha, physics);
  const changed: string[] = [];
  for (const target of r.timelines.bones) {
    const index = state.index.get(target.name);
    const setup = r.setup.get(target.name);
    if (index === undefined || setup === undefined) continue;
    const b = state.bones[index];
    let wrote = false;
    for (const tl of target.timelines) {
      if (tl.kind === 'inherit') {
        const i = keyIndexAt(tl.keys, at);
        if (i < 0) continue;
        b.inheritMode = tl.keys[i].mode;
        wrote = true;
        continue;
      }
      const v = valuesAt(tl.keys, at);
      if (v === null) continue;
      wrote = true;
      const add = (field: 'x' | 'y' | 'rotation' | 'shearX' | 'shearY', i: number): void => {
        const current = b[field] ?? 0;
        b[field] = r.additive ? current + v[i] * alpha : current + ((setup[field] ?? 0) + v[i] - current) * alpha;
      };
      const times = (field: 'scaleX' | 'scaleY', i: number): void => {
        const current = b[field] ?? 1;
        const s = setup[field] ?? 1;
        if (r.additive) {
          // #989: the key's product with the setup less the setup, then the mix — `(v − 1)·setup·mix` reads last-bit off (CZ02).
          b[field] = state.rules.sliderAdditiveScaleProduct ? current + (v[i] * s - s) * alpha : current + (v[i] - 1) * s * alpha;
          return;
        }
        const target = s * v[i];
        // #989: at mix exactly 1 the target itself — `from + (target − from)·1` reads last-bit off (CZ02).
        if (alpha === 1 && state.rules.sliderScaleMixOneIsTarget) {
          b[field] = target;
          return;
        }
        const from = Math.abs(current) * Math.sign(target);
        b[field] = from + (target - from) * alpha;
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
    // #989: a bone the animation keys is posed again whether or not a timeline wrote it (the header's update order).
    if (wrote || (state.rules.sliderReposesKeyedBones && target.timelines.length > 0)) changed.push(target.name);
  }
  return changed;
}

/**
 * Why the document's bones cannot be posed because of a slider, or null: a
 * slider whose animation keys a constraint timeline other than physics, or
 * deforms a curve a path constraint walks (the header's *What is left out*),
 * named with the animation and the kinds or the attachments.
 */
export function sliderBonesWhy(doc: CompiledDocument): string | null {
  const found: string[] = [];
  for (const c of doc.constraints) {
    if (c.kind !== 'slider') continue;
    const anim = doc.animations.find((a) => a.name === c.animation);
    if (anim === undefined) continue;
    const k = anim.constraints;
    const sliderTimelines = k.slider.reduce((n, s) => n + (s.time === null ? 0 : 1) + (s.mix === null ? 0 : 1), 0);
    const paths = k.path.reduce((n, p) => n + [p.position, p.spacing, p.mix].filter((x) => x !== undefined).length, 0);
    const kinds = [k.ik.length > 0 ? 'ik' : null, k.transform.length > 0 ? 'transform' : null, paths > 0 ? 'path' : null, sliderTimelines > 0 ? 'slider' : null].filter((x): x is string => x !== null);
    if (kinds.length > 0) found.push(`slider "${c.name}" applies animation "${c.animation}", which keys ${kinds.join(', ')} constraint timelines — a slider writing a later constraint's pose is not posed by this cut`);
    // A path constraint walks its slot's curve as the constraints before it left it; a slider's deform of that curve is not measured (issue #955).
    const walked = doc.constraints.flatMap((p) => (p.record?.kind === 'path' ? [p.record.slot] : []));
    const deformsPath = anim.timelines.attachments.filter((a) => a.deform !== null && walked.includes(a.slot) && doc.skins.find((s) => s.name === a.skin)?.attachments[a.slot]?.[a.attachment]?.geometry?.kind === 'path');
    if (deformsPath.length > 0) found.push(`slider "${c.name}" applies animation "${c.animation}", which deforms walked path attachment(s) ${deformsPath.map((a) => `"${a.skin}/${a.slot}/${a.attachment}"`).join(', ')} — a slider's deform of a curve a path constraint walks is not posed by this cut`);
  }
  return found.length === 0 ? null : found.join('; ');
}
