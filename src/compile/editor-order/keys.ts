/**
 * The skin the editor keeps at index 0 whatever its name sorts as — and the one
 * skin that may not share a placeholder with a named skin
 * (`refuseDefaultSkinContest`).
 *
 * Not part of the public API since #796: `ingest` read it to know which contested entries got
 * no composed name, and nothing is composed any more.
 */
export const DEFAULT_SKIN = 'default';

/** What separates a folder from what it holds, in a skin or an animation name. */
export const NAME_FOLDER = '/';

/**
 * The order an object filled with `names`, in that order, lists its keys in —
 * the order a JSON object keyed by them is spelled in, and the order
 * spine-core reads it in: every array-index name (`5`, `10`; not `01`, `-a`,
 * `2b`) first, ascending, then the rest as filled (issue #1034).
 *
 * ⭐ It is the rule for EVERY object the Spine file keys by a name, not only
 * `animations`: the emitter fills each such object in the model's order — an
 * animation's `slots`, `bones`, `ik`, `transform`, `path`, `physics` and
 * `slider` groups and its `attachments` at all three levels (skin, slot,
 * attachment) — so a reader walking one of them in the file's order walks
 * this over the model's order (`src/deformstructure.ts`'s deform timelines,
 * `src/assertions/model/constraints.ts`'s constraint timelines). Measured on a
 * build whose `ik` group keys `leg_f_ik` then `5`: the file and spine-core list
 * `5, leg_f_ik`.
 */
export function keyedOrder(names: readonly string[]): string[] {
  return Object.keys(Object.fromEntries(names.map((name) => [name, true])));
}
