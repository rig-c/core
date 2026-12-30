import { RUNTIME_SOLVER_RULES, type SolverRules, type SolverState } from './frames.ts';
import type { CoreConstraintRecord, CoreIkRecord } from './records.ts';
import type { ModelBone } from '../../model.ts';
import type { CoreWorld } from '../world.ts';

/** Why a constraint is not applied under the skin view posed (the header's measured rule), or null when it is. */
export function inactiveWhy(state: SolverState, c: CoreConstraintRecord): string | null {
  return constraintInactiveWhy(c, state.active, state.rules);
}

/**
 * Why a constraint is not applied under a skin view whose active bones are
 * `active` (the header's measured rule), or null when it is — `inactiveWhy`'s
 * reading, exported so the additive probe (`../additive.ts`, issue #1025) asks
 * the rule the solver applies rather than a copy of it.
 */
export function constraintInactiveWhy(c: CoreConstraintRecord, active: ReadonlySet<string>, rules: Readonly<SolverRules> = RUNTIME_SOLVER_RULES): string | null {
  // A skin-required constraint of any kind is applied when an applied skin's list for its kind names it (issue #932, card #961; physics first by issue #956).
  if (c.skin && !c.listedBySkin) return 'skin';
  // A path constraint is active when its slot's bone is (`../constraints_path.ts`, *Which constraints run*); every other kind when every bone it names is.
  // A transform constraint is applied when its source is, to every bone it names, inactive ones included (issue #979: an inactive bone among them did not stop it moving the others, and it wrote into the inactive one). An ik naming an inactive bone is left unapplied: the runtime applies it from ancestors it has not brought up to date (the header's *Unposed bones*).
  const named = c.kind === 'path' ? [c.slotBone] : c.kind === 'ik' ? (rules.ikOverInactiveFresh ? [c.target] : [...c.bones, c.target]) : c.kind === 'transform' ? (rules.transformIgnoresBoneActivity ? [c.source] : [...c.bones, c.source]) : c.kind === 'slider' ? (c.bone === null ? [] : [c.bone]) : [c.bone];
  return named.every((n) => active.has(n)) ? null : 'inactive bone';
}

/**
 * For each ik naming an inactive bone, by its index in `records`: whether the
 * pass has brought the bone above its first bone up to date by the time the
 * ik runs (the header's *Unposed bones and collapsed frames*). The runtime
 * orders its update before it poses, each constraint bringing up to date the
 * bones it reads, parents first; an inactive bone counts as already ordered,
 * so ordering one does not reach its parent. A bone ordered once in the pass
 * holds a world from this pass; one never ordered holds what the skeleton
 * held before, which on a fresh skeleton is zeros. The same walk as
 * `slotBonePlan` in `../constraints_path.ts`.
 */
export function frameUpdatedBefore(bones: readonly ModelBone[], active: ReadonlySet<string>, records: readonly CoreConstraintRecord[], skipped: ReadonlySet<number>): Map<number, boolean> {
  const parent = new Map(bones.map((b) => [b.name, b.parent]));
  const children = new Map<string, string[]>();
  for (const b of bones) if (b.parent !== undefined) children.set(b.parent, [...(children.get(b.parent) ?? []), b.name]);
  const ordered = new Map(bones.map((b) => [b.name, !active.has(b.name)]));
  const ever = new Set<string>();
  const orderBone = (name: string): void => {
    if (ordered.get(name)) return;
    const p = parent.get(name);
    if (p !== undefined) orderBone(p);
    ordered.set(name, true);
    ever.add(name);
  };
  const unorder = (names: readonly string[]): void => {
    for (const n of names) {
      if (!active.has(n)) continue;
      if (ordered.get(n)) unorder(children.get(n) ?? []);
      ordered.set(n, false);
    }
  };
  const out = new Map<number, boolean>();
  records.forEach((c, m) => {
    if (skipped.has(m)) return;
    if (c.kind === 'slider') {
      unorder(c.timelines.bones.map((t) => t.name));
      return;
    }
    if (c.kind === 'ik') {
      orderBone(c.target);
      orderBone(c.bones[0]);
      if (c.bones.length > 1) orderBone(c.bones[c.bones.length - 1]);
      if (c.bones.some((b) => !active.has(b))) {
        const f = parent.get(c.bones[0]);
        out.set(m, f === undefined || ever.has(f));
      }
      unorder(children.get(c.bones[0]) ?? []);
      if (c.bones.length > 1) ordered.set(c.bones[c.bones.length - 1], true);
      return;
    }
    const moved = c.kind === 'physics' ? [c.bone] : c.bones;
    if (c.kind === 'transform') orderBone(c.source);
    else if (c.kind === 'path') for (const d of c.slotDeps) orderBone(d);
    for (const b of moved) orderBone(b);
    for (const b of moved) unorder(children.get(b) ?? []);
    for (const b of moved) ordered.set(b, true);
  });
  return out;
}

/** The frame an ik over an inactive bone reads (`frameUpdatedBefore`): zeros when the pass has not brought it up to date, null (the current one) otherwise. */
export function inactiveIkFrame(state: SolverState, _c: CoreIkRecord, i: number, updated: ReadonlyMap<number, boolean>): CoreWorld | null {
  if (!state.rules.ikOverInactiveFresh || updated.get(i) !== false) return null;
  return { a: 0, b: 0, c: 0, d: 0, worldX: 0, worldY: 0 };
}
