import { curveLengthTable } from '../../core/constraints_path.ts';
import { CompileError } from '../../errors.ts';

/**
 * The knot-and-handle chain a path attachment's vertices actually form, in the
 * runtime's own order (`PathConstraint.computeWorldPositions`).
 *
 * ⭐ This is the part of the format a reader guesses wrong. The vertices are NOT
 * `3K + 1` Bezier points: the parser hands them to `readVertices` untouched, and
 * the constraint then **drops the first and last** on an open path (it computes
 * world vertices from offset 2 for `verticesLength - 4` numbers) because those
 * two are the outer control handles of the end knots, which no curve uses. A
 * closed path instead rotates by one and repeats the first knot at the end.
 * Either way what comes out is a `3K + 1` chain: knot, handle, handle, knot, …
 *
 * ⭐ **`lengths` is measured over the CLOSED chain whether the path is closed or
 * not** (issue #804), because that is the array the format holds: the parser
 * sizes it `vertexCount / 3` on both (`SkeletonJson.js:601`), which on an open
 * path is one more than its curves, and the editor fills that last entry with
 * the wrap-around curve's cumulative — measured on a 4.3 production export, all
 * four of whose entries the closed chain over the runtime's own posed vertices
 * reproduces to the digit it prints. The open chain is the closed chain's
 * prefix, so the entries the runtime reads are the same numbers either way; the
 * trailing one is read by nothing, and is written so a rebuild is the file the
 * editor writes rather than one entry short of it.
 *
 * Exported, with `pathCurveLengths`, for the selftest alone: `MV07` measures a
 * decode of the emitted run through the two and compares.
 */
export function pathChain(points: Array<[number, number]>, closed: boolean): Array<[number, number]> {
  if (!closed) return points.slice(1, points.length - 1);
  return [...points.slice(1), points[0], points[1]];
}

/**
 * Cumulative length at the end of each curve of the chain, in world units —
 * **the core's curve table** (`curveLengthTable` in
 * [`src/core/constraints_path.ts`](../../core/constraints_path.ts), issue #1015), the
 * one the core's path constraint walks at constant speed. This function only
 * flattens the chain and counts its curves.
 *
 * One entry per curve, which is what `lengths[curve]` indexes: the parser walks
 * curves with `if (p > lengths[curve]) continue`, and reads `lengths[curveCount]`
 * — where `curveCount` is the LAST curve's index — as the total path length.
 *
 * ⭐ **What this is not: an approximation of the arc length.** `lengths` is not a
 * fact about the Bezier, it is the number the consumer of the field computes for
 * itself when it is not given one. `PathConstraint.computeWorldPositions`
 * (`PathConstraint.js:289-324` in `@esotericsoftware/spine-core` 4.3.13) measures
 * a `constantSpeed` path for itself, and the Spine editor's exported `lengths`
 * are the same number. What that number is was measured, not read: the core's
 * table — four forward-difference steps per curve at `t = 1/4` (`0.1875`,
 * `0.09375`, `0.75`, `0.16666667`), four `Math.sqrt` terms accumulated into a
 * running total carried across curves — is the rule its header states with the
 * readings that missed beside it, and `PS67`, `PS68` and `PS186` in
 * `selftest.ts` hold this function to `PathConstraint`'s own `curves` array read
 * off a posed skeleton, **bit for bit**. Since issue #1015 the core suite also
 * holds the swap: 100,000 seeded chains through this function and through the
 * arithmetic it replaced, 0 differing.
 *
 * 🚨 **What that computation is fed decides the number, and this comment once
 * claimed more than was measured** (issue #804). It said the loop matched the
 * editor to every digit it printed — true on the two exports it was measured on,
 * one open and one closed path on unweighted, unscaled, unconstrained rigs, and
 * false in production on two counts:
 *
 *   - **Geometry.** The editor measures the world positions of the posed
 *     vertices. rigc blends weighted vertices through its own setup transforms,
 *     which until #804 ignored bone scale, shear and `inherit` — 2.35× the
 *     runtime's own `curves` on a production rig's weighted path, 0.752× on a
 *     50/50 probe over a bone at scale 2. `computeWorldTransforms` honours all
 *     three now, and the gap is gone on both.
 *   - **Constraints.** The runtime measures the pose its update order hands the
 *     path constraint at the first `updateWorldTransform`: a transform
 *     constraint on the path's slot bone ordered BEFORE the path constraint
 *     moves the curves (416.14 → 551.59 on a probe), one ordered after does
 *     not. A production 4.2 export's four numbers are the constrained pose's to
 *     the digit, and its unconstrained setup measures 76.08 against 76.65 on the
 *     first curve. Reproducing that means solving every constraint type in
 *     update order, which is posing — and `src/compile.ts` does not pose. ⇒
 *     **An omitted `lengths` is measured on the unconstrained setup pose**, and
 *     a path whose bones a constraint moves at rest gets that figure. What
 *     closes the gap for an editor export is not measuring at all: a stated
 *     `lengths` is carried (`buildRigPath`).
 *
 * ⚠️ rigc measured this with a 64-chord sum until issue #560, and the comment
 * that stood here argued the difference was inside anything's tolerance. It was
 * not: 0.70 % high, uniformly, worth **4.96 px mean MAE** on the round trip of a
 * rig whose path constraint reads the field. A 4-chord sum is *also* not the
 * repair — it agrees with the forward difference only to about nine significant
 * digits, which is below what float32 can hold, so no editor export can tell the
 * two apart and since issue #716 rigc's own file can only where the two land on
 * either side of a float's boundary. Under the six-decimal rounding that stood
 * until then it could: on both measured rigs the two spellings differed on the
 * LAST curve, where the accumulated difference is largest.
 *
 * 🔒 The spelling is load-bearing: `Math.sqrt(dx * dx + dy * dy)` rather than
 * `Math.hypot`, `0.16666667` rather than `1 / 6`, and the running total carried
 * across curves rather than restarted. Each of those is a place where a more
 * accurate line would emit a different file.
 */
export function pathCurveLengths(chain: Array<[number, number]>): number[] {
  const flat: number[] = [];
  for (const [x, y] of chain) flat.push(x, y);
  return curveLengthTable(flat, Math.max(0, Math.floor((chain.length - 1) / 3)));
}

/**
 * A stated `lengths`, checked for the shape the parser needs and returned as
 * stated (issue #804).
 *
 * 🔒 **The count is the parser's, not the constraint's.** `SkeletonJson.js:601`
 * allocates `vertexCount / 3` entries on an open path and a closed one alike and
 * copies what the file gives: a SHORT array leaves zeros the constraint then
 * reads as a curve's end (a position divided by 0, in silence), and a LONG one
 * grows the array past what the attachment's own geometry has. Both are refused
 * with the two counts rather than trimmed or padded, because either repair is a
 * value the spec did not state.
 *
 * ⚠️ Equal neighbours are accepted here and refused by `A33` where the runtime
 * reads them — a zero-length curve is a fact about the pose, which the gate
 * measures; a DECREASING entry is not a cumulative length at all, on any pose.
 */
export function statedPathLengths(stated: unknown, entries: number, closed: boolean, where: string): number[] {
  if (!Array.isArray(stated)) {
    throw new CompileError(`${where}: "lengths" is ${JSON.stringify(stated)}; it is an array of ${entries} number(s)`, 'CE_COMPILE_PATH_LENGTHS_NOT_ARRAY');
  }
  if (stated.length !== entries) {
    throw new CompileError(
      `${where}: "lengths" has ${stated.length} entry(ies) where the parser sizes ${entries} — vertexCount / 3 on ` +
        `${closed ? 'a closed' : 'an open'} path${closed ? '' : ', one more than its curves: the editor writes the wrap-around curve\'s cumulative last and nothing reads it'}. ` +
        'Give the array the source states, or leave the field out and rigc measures it', 'CE_COMPILE_PATH_LENGTHS_COUNT',
    );
  }
  let previous = 0;
  for (let i = 0; i < stated.length; i++) {
    const value: unknown = Object.hasOwn(stated, i) ? stated[i] : undefined;
    if (typeof value !== 'number' || !Number.isFinite(Math.fround(value))) {
      const found = typeof value === 'number' ? String(value) : JSON.stringify(value);
      throw new CompileError(`${where}: "lengths"[${i}] is ${found}; every entry is a cumulative length finite at float32 precision`, 'CE_COMPILE_PATH_LENGTH_NONFINITE');
    }
    if (value < previous) {
      throw new CompileError(
        `${where}: "lengths"[${i}] is ${value}, below ${i === 0 ? '0' : `the ${previous} before it`}. The array is CUMULATIVE — the length at ` +
          'the end of each curve — so no entry is below its predecessor', 'CE_COMPILE_PATH_LENGTHS_DESCENDING',
      );
    }
    previous = value;
  }
  return stated as number[];
}
