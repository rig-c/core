import type { RuntimeModel } from '../model.ts';
import { localFromWorld, poseBone } from './world.ts';

/**
 * After a constraint (`repose`): the `nInWorld` bones it moved in world space
 * (the first of `inWorld`) read back into local values, then every bone below
 * one of the `nChanged` it changed (`changed`) posed again, in bone order —
 * but not through an inactive bone it did not move itself, and not a bone it
 * moved in world space.
 */
export function repose(
  m: RuntimeModel, W: Float64Array, L: Float64Array, changed: Int32Array, inWorld: Int32Array,
  changedMark: Uint8Array, inWorldMark: Uint8Array, below: Uint8Array, visit: Uint8Array,
  allActive: boolean, nChanged: number, nInWorld: number,
): void {
  // With no inactive barriers, the subtree is exactly the set to visit.
  // Multiple changes still need the ordered union and its duplicate marks.
  if (nChanged === 1 && allActive &&
      (nInWorld === 0 || (nInWorld === 1 && inWorld[0] === changed[0]))) {
    const b = changed[0];
    const starts = m.subtreeStart;
    const list = m.subtrees;
    if (nInWorld === 1) localFromWorld(m, W, L, b);
    // The subtree starts with b. A world-space edit keeps b's world.
    for (let q = starts[b] + nInWorld, end = starts[b + 1]; q < end; q++) {
      poseBone(m, W, L, list[q], false);
    }
    return;
  }
  for (let k = 0; k < nInWorld; k++) {
    localFromWorld(m, W, L, inWorld[k]);
    inWorldMark[inWorld[k]] = 1;
  }
  for (let k = 0; k < nChanged; k++) {
    changedMark[changed[k]] = 1;
    below[changed[k]] = 1;
  }
  const starts = m.subtreeStart;
  const list = m.subtrees;
  const parents = m.parents;
  const active = m.active;
  if (nChanged === 1) {
    const e = starts[changed[0] + 1];
    for (let q = starts[changed[0]]; q < e; q++) reposeOne(m, W, L, below, changedMark, inWorldMark, list[q], parents, active);
    for (let q = starts[changed[0]]; q < e; q++) below[list[q]] = 0;
  } else {
    // The union of the changed bones' subtrees, in bone order.
    let first = parents.length;
    for (let k = 0; k < nChanged; k++) {
      const b = changed[k];
      if (b < first) first = b;
      const e = starts[b + 1];
      for (let q = starts[b]; q < e; q++) visit[list[q]] = 1;
    }
    for (let b = first; b < parents.length; b++) if (visit[b] === 1) reposeOne(m, W, L, below, changedMark, inWorldMark, b, parents, active);
    for (let b = first; b < parents.length; b++) {
      visit[b] = 0;
      below[b] = 0;
    }
  }
  for (let k = 0; k < nChanged; k++) changedMark[changed[k]] = 0;
  for (let k = 0; k < nInWorld; k++) inWorldMark[inWorld[k]] = 0;
}

function reposeOne(
  model: RuntimeModel, world: Float64Array, locals: Float64Array, below: Uint8Array, changedMark: Uint8Array,
  inWorldMark: Uint8Array, b: number, parents: Int32Array, active: Uint8Array,
): void {
  const p = parents[b];
  if (p >= 0 && below[p] === 1 && (active[p] === 1 || changedMark[p] === 1)) below[b] = 1;
  if (below[b] === 1 && inWorldMark[b] === 0) poseBone(model, world, locals, b, false);
}
