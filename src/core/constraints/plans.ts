import type { CoreConstraintRecord } from './records.ts';
import type { SlotBoneEvent } from '../constraints_path.ts';
import { type SolverState, bone, localFromWorld, parentWorld, poseBone } from './frames.ts';
import type { ModelBone } from '../../model.ts';
import type { CoreWorld } from '../world.ts';

/**
 * What `slotBonePlan` (`../constraints_path.ts`) and `frameUpdatedBefore` read
 * of a record: its kind and the names it orders — a name by value, a list by
 * identity. Every pass of a walk poses its records afresh (`posedRecords`,
 * `pathDeformed`, `stepPhysicsRecords` spread each one), and a spread carries
 * these lists over as the same arrays.
 */
function planShape(c: CoreConstraintRecord): readonly unknown[] {
  switch (c.kind) {
    case 'slider':
      return [c.kind, c.timelines.bones];
    case 'ik':
      return [c.kind, c.target, c.bones];
    case 'physics':
      return [c.kind, c.bone];
    case 'transform':
      return [c.kind, c.source, c.bones];
    case 'path':
      return [c.kind, c.bones, c.slotDeps, c.slotBone];
  }
}

/** A plan kept per solver index, with the record shapes (`planShape`) and the skipped records it was built over. */
interface KeptPlan<T> {
  shapes: ReadonlyArray<readonly unknown[]>;
  skipped: readonly number[];
  plan: T;
}

export const slotBonePlans = new WeakMap<ReadonlyMap<string, number>, KeptPlan<Map<number, SlotBoneEvent | null>>>();

export const frameUpdates = new WeakMap<ReadonlyMap<string, number>, KeptPlan<Map<number, boolean>>>();

/**
 * A pass's ordering plan — `slotBonePlan` or `frameUpdatedBefore` — reused
 * from the pass before when nothing it reads has changed (issue #1179): the
 * bones' names and parents and the active set (one solver index stands for
 * those, `boneIndex`), each record's shape, and which records are skipped.
 * Otherwise built again. Both read names and nothing else, so a reused plan is
 * the plan the pass would have built; neither is written once built.
 */
export function keptPlan<T>(kept: WeakMap<ReadonlyMap<string, number>, KeptPlan<T>>, state: SolverState, records: readonly CoreConstraintRecord[], skipped: ReadonlySet<number>, build: () => T): T {
  const shapes = records.map(planShape);
  const skips = [...skipped];
  const last = kept.get(state.index);
  if (
    last !== undefined &&
    last.shapes.length === shapes.length &&
    shapes.every((sh, i) => sh.length === last.shapes[i].length && sh.every((v, j) => v === last.shapes[i][j])) &&
    last.skipped.length === skips.length &&
    skips.every((k, i) => k === last.skipped[i])
  ) {
    return last.plan;
  }
  const plan = build();
  kept.set(state.index, { shapes, skipped: skips, plan });
  return plan;
}

/** The last bone index each view's active set was asked for, with the names and parents it was built over (`boneIndex`). */
const indexOfView = new WeakMap<ReadonlySet<string>, { names: string[]; parents: Array<string | undefined>; index: Map<string, number> }>();

/**
 * Each bone's position in `bones`, by name — the solver's index. Every pose of
 * a view lists the same bones in the same order (issue #1134: a walk built it
 * anew on each of its passes), so the index last built under the view's
 * active set (`activeBones`, one object per view) is reused when the names
 * and the parents agree position by position, and built again otherwise —
 * the parents because `repose` keeps each bone's subtree beside the index
 * (`subtreesOf`), and a subtree is a reading of them. Read, never written.
 */
export function boneIndex(bones: readonly ModelBone[], active: ReadonlySet<string>): Map<string, number> {
  const kept = indexOfView.get(active);
  if (kept !== undefined && kept.names.length === bones.length && bones.every((b, i) => b.name === kept.names[i] && b.parent === kept.parents[i])) return kept.index;
  const index = new Map(bones.map((b, i) => [b.name, i]));
  indexOfView.set(active, { names: bones.map((b) => b.name), parents: bones.map((b) => b.parent), index });
  return index;
}

/** Each bone's subtree as `subtreesOf` built it, kept per solver index (one object per view's bones, `boneIndex`). */
const subtreesOfIndex = new WeakMap<ReadonlyMap<string, number>, ReadonlyArray<readonly number[]>>();

/**
 * For the bone at each position of `state.bones`, the positions of the bone
 * and of every bone below it, ascending (issue #1179). Bones are parents
 * first, so each position is appended to its own list and its ancestors' in
 * ascending order. Built from the bones' parents once per solver index —
 * `boneIndex` hands back one index only while the names and the parents are
 * the ones it was built over, and the other two solver states (`previousPassSlotBones`,
 * `historyTaint`) build an index of their own.
 */
function subtreesOf(state: SolverState): ReadonlyArray<readonly number[]> {
  const kept = subtreesOfIndex.get(state.index);
  if (kept !== undefined) return kept;
  const lists: number[][] = state.bones.map(() => []);
  for (let k = 0; k < state.bones.length; k++) {
    let at: number | undefined = k;
    while (at !== undefined) {
      lists[at].push(k);
      const parent: string | undefined = state.bones[at].parent;
      at = parent === undefined ? undefined : state.index.get(parent);
    }
  }
  subtreesOfIndex.set(state.index, lists);
  return lists;
}

function markVisit(words: Uint32Array, positions: readonly number[]): void {
  for (const index of positions) words[index >>> 5] |= 1 << (index & 31);
}

function reposeAt(state: SolverState, k: number, below: Set<string>, changed: readonly string[], inWorld: readonly string[]): void {
  const b = state.bones[k];
  // Inactive parents propagate only when the constraint moved them (issue #979).
  if (b.parent !== undefined && below.has(b.parent) && (!state.rules.inactiveHoldsItsWorld || state.active.has(b.parent) || changed.includes(b.parent))) below.add(b.name);
  if (below.has(b.name) && !inWorld.includes(b.name)) poseBone(state, b);
}

/** After a constraint, read back its world targets, then pose the affected bones in solver order. */
export function repose(state: SolverState, changed: readonly string[], inWorld: readonly string[]): void {
  for (const name of inWorld) {
    const b = bone(state, name);
    localFromWorld(b, parentWorld(state, b), state.world.get(name) as CoreWorld, state.rules);
  }
  if (changed.length === 0) return;

  const subtrees = subtreesOf(state);
  let first: readonly number[] | undefined;
  let words: Uint32Array | undefined;
  let firstWord = 0;
  let lastWord = 0;
  for (const name of changed) {
    const at = state.index.get(name);
    if (at === undefined) continue;
    const positions = subtrees[at];
    if (first === undefined) {
      first = positions;
      continue;
    }
    if (positions === first) continue;
    if (words === undefined) {
      words = new Uint32Array(Math.ceil(state.bones.length / 32));
      markVisit(words, first);
      firstWord = first[0] >>> 5;
      lastWord = first[first.length - 1] >>> 5;
    }
    markVisit(words, positions);
    firstWord = Math.min(firstWord, positions[0] >>> 5);
    lastWord = Math.max(lastWord, positions[positions.length - 1] >>> 5);
  }

  if (first === undefined) return;
  const below = new Set(changed);
  if (words === undefined) {
    // One subtree needs neither a bitset nor a scan through unrelated bones.
    for (const k of first) reposeAt(state, k, below, changed, inWorld);
    return;
  }

  // Visit each union member once, in ascending index order, including bit 31.
  for (let word = firstWord; word <= lastWord; word++) {
    let bits = words[word];
    while (bits !== 0) {
      const bit = bits & -bits;
      reposeAt(state, word * 32 + 31 - Math.clz32(bit), below, changed, inWorld);
      bits ^= bit;
    }
  }
}
