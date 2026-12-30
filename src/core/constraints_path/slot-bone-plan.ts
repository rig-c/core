import type { ModelBone } from '../../model.ts';
import type { CoreConstraintRecord } from '../constraints/records.ts';

// ---------------------------------------------------------------------------
// which slot bone the offset's sign reads
// ---------------------------------------------------------------------------

/**
 * When the runtime last set a path constraint's slot bone's world before the
 * constraint runs (the facade's *Which slot bone*): during the ordering of
 * constraint `at` — brought up to date from its parent just `before` that
 * constraint runs, or moved by it and so as it left the bone, `after` it.
 */
export interface SlotBoneEvent {
  at: number;
  when: 'before' | 'after';
}

/**
 * For each path constraint, by its index in `records`, the last event that
 * set its slot bone's world before it runs — `null` when nothing has in this
 * pass, and the bone holds the previous pass's world. The runtime orders its
 * update before it poses: each constraint in turn brings the bones it reads
 * and moves up to date (a bone, its parents first, once until something
 * below which it hangs moves), and every bone left over follows at the end.
 * `skipped` names the constraints the runtime does not apply, which it does
 * not order either. The caller supplies the document's validated bone
 * hierarchy and references.
 */
export function slotBonePlan(bones: readonly ModelBone[], active: ReadonlySet<string>, records: readonly CoreConstraintRecord[], skipped: ReadonlySet<number>): Map<number, SlotBoneEvent | null> {
  const parent = new Map(bones.map((b) => [b.name, b.parent]));
  const children = new Map<string, string[]>();
  for (const b of bones) if (b.parent !== undefined) children.set(b.parent, [...(children.get(b.parent) ?? []), b.name]);
  const ordered = new Map(bones.map((b) => [b.name, !active.has(b.name)]));
  const last = new Map<string, SlotBoneEvent>();
  const orderBone = (name: string, m: number): void => {
    if (ordered.get(name)) return;
    const p = parent.get(name);
    if (p !== undefined) orderBone(p, m);
    ordered.set(name, true);
    last.set(name, { at: m, when: 'before' });
  };
  const unorder = (names: readonly string[]): void => {
    for (const n of names) {
      if (!active.has(n)) continue;
      if (ordered.get(n)) unorder(children.get(n) ?? []);
      ordered.set(n, false);
    }
  };
  const plan = new Map<number, SlotBoneEvent | null>();
  records.forEach((c, m) => {
    if (skipped.has(m)) return;
    let moved: readonly string[];
    // A slider sets no bone in the order; it resets each bone its animation keys, and what hangs below it (the facade's *Which slot bone*).
    if (c.kind === 'slider') {
      unorder(c.timelines.bones.map((t) => t.name));
      return;
    }
    if (c.kind === 'ik') {
      moved = c.bones;
      orderBone(c.target, m);
      orderBone(c.bones[0], m);
      if (c.bones.length > 1) orderBone(c.bones[c.bones.length - 1], m);
      unorder(children.get(c.bones[0]) ?? []);
      if (c.bones.length > 1) ordered.set(c.bones[c.bones.length - 1], true);
    } else {
      // A physics constraint orders its one bone as a one-bone constraint does (the facade's *Which slot bone*).
      moved = c.kind === 'physics' ? [c.bone] : c.bones;
      if (c.kind === 'transform') orderBone(c.source, m);
      else if (c.kind === 'path') for (const d of c.slotDeps) orderBone(d, m);
      for (const b of moved) orderBone(b, m);
      if (c.kind === 'path') plan.set(m, last.get(c.slotBone) ?? null);
      for (const b of moved) unorder(children.get(b) ?? []);
      for (const b of moved) ordered.set(b, true);
    }
    for (const b of moved) last.set(b, { at: m, when: 'after' });
  });
  return plan;
}
