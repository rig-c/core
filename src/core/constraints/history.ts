import { type CompiledDocument, type CoreConstraintKind, activeBones } from '../index.ts';
import { RUNTIME_SOLVER_RULES, type SolverRules, type SolverState } from './frames.ts';
import { frameUpdatedBefore, inactiveWhy } from './activity.ts';
import { type CorePathRecord, slotBonePlan } from '../constraints_path.ts';
import { fillingSkins } from '../skins.ts';
import { ADMITTED_CONSTRAINT_KINDS, type CoreConstraintRecord } from './records.ts';
import { sliderBonesWhy } from '../constraints_slider.ts';

/**
 * The slot bones a path constraint's offset reads from the PREVIOUS pass —
 * those the runtime has not brought up to date in this one by the time the
 * constraint runs (`../constraints_path.ts`, *Which slot bone*) — named with
 * their constraint. Only a constraint with an offset reads its slot bone.
 */
export function previousPassSlotBones(doc: CompiledDocument, active: ReadonlySet<string>): Array<{ constraint: string; bone: string }> {
  const records = doc.constraints.flatMap((c) => (c.record === undefined ? [] : [c.record]));
  if (!records.some((r) => r.kind === 'path')) return [];
  const state: SolverState = { bones: [...doc.bones], index: new Map(doc.bones.map((b, i) => [b.name, i])), world: new Map(), active, rules: RUNTIME_SOLVER_RULES };
  const skipped = new Set<number>();
  records.forEach((c, i) => {
    if (inactiveWhy(state, c) !== null) skipped.add(i);
  });
  const out: Array<{ constraint: string; bone: string }> = [];
  for (const [k, e] of slotBonePlan(doc.bones, active, records, skipped)) {
    const r = records[k] as CorePathRecord;
    if (e === null && r.offsetRotation !== 0) out.push({ constraint: r.name, bone: r.slotBone });
  }
  return out;
}

/**
 * Why an animation's bones cannot be posed by this cut though the setup's
 * can, or null: a path constraint's slot whose attachment an animation keys
 * — the curve would not be the one the setup reads, and a switch of the
 * walked curve is not measured — or a path attachment an animation deforms
 * whose placeholder several skins fill, so which record `--skin all` shows,
 * and whether the deform moves it, is the Spine file's skin order (under a
 * named skin one record resolves, `../skins.ts`). A deform
 * of a walked path is otherwise posed (`../deform.ts`, issue #955).
 */
export function pathAnimationsWhy(doc: CompiledDocument): string | null {
  const found: string[] = [];
  const paths = doc.constraints.flatMap((c) => (c.record?.kind === 'path' ? [c.record] : []));
  for (const a of doc.animations) {
    for (const r of paths) {
      if (a.timelines.slots.some((s) => s.name === r.slot && s.timelines.some((t) => t.kind === 'attachment'))) found.push(`animation "${a.name}" keys the attachment of slot "${r.slot}", which path constraint "${r.name}" walks — a switch of the walked curve is not measured`);
    }
    for (const d of a.deforms) {
      const [skin, slot, att] = d.split('/');
      const g = doc.skins.find((k) => k.name === skin)?.attachments[slot]?.[att]?.geometry;
      const fillers = fillingSkins(doc, slot, att).map((k) => `"${k}"`);
      if (g?.kind === 'path' && fillers.length > 1) found.push(`animation "${a.name}" deforms path attachment "${att}" (skin "${skin}", slot "${slot}"), a placeholder skins ${fillers.join(', ')} fill — which of them --skin all walks, and so whether the deform moves it, is the Spine file's skin order, not the model's`);
    }
  }
  return found.length === 0 ? null : found.join('; ');
}

/**
 * Why a document's bones cannot be posed by this cut, or null when they can:
 * a path constraint walks a slot whose setup placeholder skins fill with
 * different curves (`CorePathRecord.unresolved`), it declares a constraint
 * of a kind not admitted (`ADMITTED_CONSTRAINT_KINDS` — since the path cut,
 * none is left), named with the counts of every kind it declares, or a
 * slider whose animation keys a constraint timeline (`sliderBonesWhy`).
 */
export function constraintsAbsentWhy(doc: CompiledDocument, rules: Readonly<SolverRules> = RUNTIME_SOLVER_RULES): string | null {
  const unresolved = doc.constraints.flatMap((c) => (c.record?.kind === 'path' && c.record.unresolved !== null ? [c.record.unresolved] : []));
  if (unresolved.length > 0) return unresolved.join('; ');
  const later = doc.constraints.filter((c) => !ADMITTED_CONSTRAINT_KINDS.includes(c.kind));
  if (later.length === 0) return sliderBonesWhy(doc) ?? (rules.refuseHistoryLeak ? unposedLeakWhy(doc) : null);
  const kinds = [...new Set(doc.constraints.map((c) => c.kind))];
  const laterKinds = [...new Set(later.map((c) => c.kind))];
  return `the document declares ${kinds.map((k) => `${k} ×${doc.constraints.filter((c) => c.kind === k).length}`).join(', ')}, and ${laterKinds.join(', ')} constraints are not admitted (item 5; ${ADMITTED_CONSTRAINT_KINDS.join(', ')} are): the oracle applies them`;
}

/**
 * Why the core refuses a pose because a posed bone would read a value the
 * runtime makes depend on its previous pass, or null (issue #979, the
 * header's ⚠️ under *Unposed bones and collapsed frames*). A constraint that
 * writes into an inactive constrained bone — an ik reading a frame the pass
 * has not brought up to date (`frameUpdatedBefore`), a transform or a path —
 * taints that bone (and, for a world write or a two-bone ik's child, the
 * bones below it): the runtime's value there differs between a skeleton
 * posed sample after sample and a fresh one. A later constraint reading a
 * tainted bone — an ik's target, a transform's or a slider's source, a
 * path's slot bone or the bones weighting its curve — taints what it moves
 * when that is unposed too, and is refused by name when it moves a posed
 * bone: that is where the history would reach the picture. The rendered
 * value of an unposed bone is the seam's zero snapshot, so nothing else of
 * this class reaches a frame.
 */
export function unposedLeakWhy(doc: CompiledDocument): string | null {
  return historyTaint(doc).refusal;
}

/** A constraint writing into an inactive constrained bone — what a history-dependent value started from. */
export interface HistoryWriter {
  kind: CoreConstraintKind;
  name: string;
  inactive: string;
}

/**
 * The walk `unposedLeakWhy` reads: every bone a writer into an inactive bone
 * reaches, world or local, with its writer (the first, in constraint order),
 * and the refusal where a posed bone would read one — the walk stops there.
 * `tools/pose_oracle.ts unposed` classes a stepped bone-sample by it (no fresh
 * reading is taken under the step).
 */
export function historyTaint(doc: CompiledDocument): { refusal: string | null; tainted: Map<string, HistoryWriter> } {
  const records = doc.constraints.flatMap((c) => (c.record === undefined ? [] : [c.record]));
  const active = activeBones(doc);
  if (doc.bones.every((b) => active.has(b.name))) return { refusal: null, tainted: new Map() };
  const parent = new Map(doc.bones.map((b) => [b.name, b.parent]));
  const unposed = new Set<string>();
  for (const b of doc.bones) if (!active.has(b.name) || (b.parent !== undefined && unposed.has(b.parent))) unposed.add(b.name);
  const below = (root: string): string[] => doc.bones.filter((b) => {
    for (let at: string | undefined = b.name; at !== undefined; at = parent.get(at)) if (at === root) return true;
    return false;
  }).map((b) => b.name);
  const state: SolverState = { bones: [...doc.bones], index: new Map(doc.bones.map((b, i) => [b.name, i])), world: new Map(), active, rules: RUNTIME_SOLVER_RULES };
  const skipped = new Set<number>();
  records.forEach((c, i) => {
    if (inactiveWhy(state, c) !== null) skipped.add(i);
  });
  const updated = frameUpdatedBefore(doc.bones, active, records, skipped);
  // What of a bone the previous pass reaches: its world (read by a world-space source, an ik's target, a path's slot) or its local values (read by a local source).
  const world = new Map<string, HistoryWriter>();
  const local = new Map<string, HistoryWriter>();
  const spell = (w: HistoryWriter): string => `${w.kind} constraint "${w.name}" writes into inactive bone "${w.inactive}"`;
  const union = (): Map<string, HistoryWriter> => {
    const out = new Map(world);
    for (const [k, v] of local) if (!out.has(k)) out.set(k, v);
    return out;
  };
  const taint = (into: Map<string, HistoryWriter>, names: readonly string[], origin: HistoryWriter): void => {
    for (const n of names) if (!into.has(n)) into.set(n, origin);
  };
  const label = (c: CoreConstraintRecord): string => `${c.kind} constraint "${c.name}"`;
  for (let i = 0; i < records.length; i++) {
    if (skipped.has(i)) continue;
    const c = records[i];
    const moved = c.kind === 'physics' ? [c.bone] : c.kind === 'slider' ? c.timelines.bones.map((t) => t.name) : c.bones;
    const readsLocal = (c.kind === 'transform' && c.localSource) || (c.kind === 'slider' && c.local);
    const operands = c.kind === 'ik' ? [c.target] : c.kind === 'transform' ? [c.source] : c.kind === 'path' ? [c.slotBone, ...c.slotDeps] : c.kind === 'slider' ? (c.bone === null ? [] : [c.bone]) : [];
    const from = readsLocal ? local : world;
    const read = operands.find((o) => from.has(o));
    if (read !== undefined) {
      const posed = moved.find((b) => !unposed.has(b));
      const origin = from.get(read) as HistoryWriter;
      if (posed !== undefined) return { refusal: `${label(c)} moves posed bone "${posed}" and reads ${readsLocal ? 'the local values' : 'the world transform'} of bone "${read}", a bone whose value depends on the runtime's previous pass (${spell(origin)}) — the runtime's own sample-after-sample and fresh-skeleton readings disagree there, so there is no one value to pose`, tainted: union() };
      taint(world, moved.flatMap(below), origin);
      taint(local, moved, origin);
    }
    const inactive = moved.find((b) => !active.has(b));
    if (inactive === undefined || c.kind === 'physics' || c.kind === 'slider') continue;
    const origin: HistoryWriter = { kind: c.kind, name: c.name, inactive };
    if (c.kind === 'ik') {
      // Its local values move; for a two-bone ik the child's, and with them the world of the child and the bones below it.
      if (updated.get(i) !== false) continue;
      taint(local, c.bones, origin);
      if (c.bones.length > 1) taint(world, below(c.bones[1]), origin);
    } else if (c.kind === 'transform' && c.localTarget) taint(local, moved, origin);
    else {
      // A world write: the bones moved and every bone below them, in world; their own local values read back from it.
      taint(world, moved.flatMap(below), origin);
      taint(local, moved, origin);
    }
  }
  return { refusal: null, tainted: union() };
}
