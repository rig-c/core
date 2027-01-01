import { channelAt, keyIndexAt } from '../animation/curves.ts';
import type { SolverRules } from '../constraints/frames.ts';
import type { CoreConstraintRecord } from '../constraints/records.ts';
import { physicsActive, type CorePhysicsRecord } from '../constraints_physics/records.ts';
import { physicsState, resetPhysicsState, type PhysicsStepContext } from '../constraints_physics/state.ts';
import { EVERY_GLOBAL_PHYSICS, unnamedPhysicsTargets } from '../constraints_physics/timelines.ts';
import type { CoreSliderRecord } from './types.ts';

/** The physics records a stepped pass carries, by name — what a slider's physics timelines write and a later physics constraint steps with (issue #1049, the header's *Its physics timelines*). */
export interface SliderPhysicsTarget {
  records: Map<string, CorePhysicsRecord>;
  /** Each record's setup values, before the step's own animation — what a planted blend from the setup reads. */
  setup: ReadonlyMap<string, CorePhysicsRecord>;
  active: (r: CorePhysicsRecord) => boolean;
  rules: Readonly<SolverRules>;
  ctx: PhysicsStepContext;
  /** What the sliders wrote this pass, by constraint and field — kept only under the planted reading that a write outlasts its pass. */
  written: Map<string, Partial<Record<PhysicsField, number>>>;
}

/** The fields of a physics record a timeline writes. */
type PhysicsField = 'inertia' | 'strength' | 'damping' | 'massInverse' | 'wind' | 'gravity' | 'mix';

/**
 * The physics records of one stepped pass, ready for the sliders to write
 * (issue #1049): every physics record as the step's own animation posed it.
 * Under the planted reading that a slider's write outlasts its pass, what
 * the sliders wrote on the step before stands wherever the step's own
 * animation does not key it (`PhysicsStepContext.keyedNow`).
 */
export function sliderPhysicsTarget(records: readonly CoreConstraintRecord[], active: ReadonlySet<string>, ctx: PhysicsStepContext, rules: Readonly<SolverRules>): SliderPhysicsTarget {
  const posed = new Map(records.flatMap((r): Array<[string, CorePhysicsRecord]> => (r.kind === 'physics' ? [[r.name, r]] : [])));
  const out = new Map(posed);
  const written = new Map<string, Partial<Record<PhysicsField, number>>>();
  if (!rules.sliderPhysicsLastsOnePass) {
    for (const [name, fields] of ctx.carried ?? new Map<string, Partial<Record<PhysicsField, number>>>()) {
      const r = out.get(name);
      if (r === undefined) continue;
      const next = { ...r };
      const kept: Partial<Record<PhysicsField, number>> = {};
      for (const [f, v] of Object.entries(fields) as Array<[PhysicsField, number]>) {
        if (ctx.keyedNow?.has(`${name}/${f}`)) continue;
        next[f] = v;
        kept[f] = v;
      }
      out.set(name, next);
      written.set(name, kept);
    }
    ctx.carried = written;
  }
  return { records: out, setup: ctx.setupRecords ?? posed, active: (r) => physicsActive(r, active), rules, ctx, written };
}

/** The value kinds a slider's physics timeline adds under `additive` (`../additive.ts`'s table); the rest write. */
const PHYSICS_ADDS: ReadonlySet<string> = new Set(['wind', 'gravity']);

/** A slider's physics timelines applied at `at` with alpha `alpha` onto the pass's physics records (the header's *Its physics timelines*). */
export function applySliderPhysics(r: CoreSliderRecord, at: number, alpha: number, target: SliderPhysicsTarget): void {
  const rules = target.rules;
  for (const tl of r.physics) {
    const named = target.records.get(tl.name);
    const targets = tl.name === EVERY_GLOBAL_PHYSICS ? unnamedPhysicsTargets([...target.records.values()], tl.kind, target.active) : named !== undefined && target.active(named) ? [named] : [];
    if (tl.kind === 'reset') {
      // A slider applies its animation at one time, from that time: no key is crossed, so a reset key fires nothing (PS159).
      if (!rules.sliderPhysicsResetIsDead && tl.keys.some((k) => k.time <= at)) for (const p of targets) resetPhysicsState(physicsState(target.ctx, p.name), target.ctx.time);
      continue;
    }
    const i = keyIndexAt(tl.keys, at);
    if (i < 0) continue;
    const v = channelAt(tl.keys, i, 0, at);
    const adds = r.additive && (PHYSICS_ADDS.has(tl.kind) || !rules.sliderPhysicsAddsWindGravityOnly);
    for (const p of targets) {
      const from = rules.sliderPhysicsFromCurrent ? p : (target.setup.get(p.name) as CorePhysicsRecord);
      const next = { ...p };
      let field: PhysicsField;
      if (tl.kind === 'mass') {
        field = 'massInverse';
        if (rules.sliderPhysicsBlendsMass) {
          const m = 1 / from.massInverse;
          next.massInverse = 1 / (adds ? 1 / p.massInverse + v * alpha : m + (v - m) * alpha);
        } else next.massInverse = adds ? p.massInverse + (1 / v) * alpha : from.massInverse + (1 / v - from.massInverse) * alpha;
      } else {
        field = tl.kind;
        next[field] = adds ? p[field] + v * alpha : from[field] + (v - from[field]) * alpha;
      }
      target.records.set(p.name, next);
      if (!rules.sliderPhysicsLastsOnePass) target.written.set(p.name, { ...target.written.get(p.name), [field]: next[field] });
    }
  }
}
