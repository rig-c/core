import { CompileError } from '../errors.ts';
import { f32 } from '../core/float32.ts';
import type { ModelPathAttachment, ModelVertices } from '../model.ts';
import type { RigPathAttachment } from '../rig.ts';
import type { AttachmentContext } from './attachment-context.ts';
import { setupWorldVertices } from './deform-geometry.ts';
import { pathChain, pathCurveLengths, statedPathLengths } from './vertex-attachments.ts';

/**
 * `type: "path"` — the curve a path constraint slides bones along.
 *
 * Three things happen here that the parser will not do:
 *
 *   1. **`vertexCount` is checked against the group-of-three structure.** A count
 *      that is not a multiple of 3 does not throw anywhere:
 *      `Utils.newArray(vertexCount / 3, 0)` takes a fractional size happily, the
 *      groups of six then straddle the knots, and bones slide along a curve
 *      nobody drew. Too few points is the same failure with fewer symptoms — an
 *      open path needs 6 for one curve, a closed one 3.
 *   2. **A stated `lengths` is carried as stated** (issue #804), and checked for
 *      the one shape the parser cannot hold: `vertexCount / 3` entries, each
 *      finite and none below the one before it. The file is the record of what
 *      was measured, and the number an editor export states is the editor's
 *      measurement of a pose rigc cannot reproduce without posing (see
 *      `pathCurveLengths`) — so re-deriving it moved a production rig's bones by
 *      up to 0.0054 in issue #804's pose comparison, where carrying it moved none.
 *   3. **An omitted one is measured**, `vertexCount / 3` entries over the closed
 *      chain (`pathChain`), on the unconstrained setup pose.
 */
export function buildRigPath(att: RigPathAttachment, vertices: ModelVertices, where: string, ctx: AttachmentContext): ModelPathAttachment {
  const count = att.vertexCount;
  const closed = att.closed === true;
  if (count % 3 !== 0) {
    throw new CompileError(
      `${where}: vertexCount is ${count}, which is not a multiple of 3. A path's vertices are knots AND their ` +
        'Bezier handles, read in groups of three; the parser sizes its lengths array with `vertexCount / 3` and ' +
        'accepts a fractional size without a word, so the curves would straddle the knots.', 'CE_COMPILE_PATH_VERTEX_COUNT_MULTIPLE',
    );
  }
  const minimum = closed ? 3 : 6;
  if (count < minimum) {
    throw new CompileError(
      `${where}: vertexCount is ${count} and ${closed ? 'a closed' : 'an open'} path needs at least ${minimum} — ` +
        `${closed ? 'a closed path of K curves carries 3K points' : 'an open one carries 3(K + 1), the first and last being the end knots\' outer handles'}`, 'CE_COMPILE_PATH_VERTEX_COUNT_MINIMUM',
    );
  }
  const entries = count / 3;
  let lengths: number[];
  if (att.lengths !== undefined) {
    lengths = statedPathLengths(att.lengths, entries, closed, where);
  } else {
    const anchor = ctx.transforms.get(ctx.anchorBone);
    if (!anchor) throw new CompileError(`${where}: slot bone "${ctx.anchorBone}" has no setup transform`, 'CE_COMPILE_SLOT_SETUP_TRANSFORM_MISSING');
    const points = setupWorldVertices(vertices, anchor, ctx.transforms, where);
    lengths = pathCurveLengths(pathChain(points, true));
    // The total the runtime reads is the last CURVE's entry, `lengths[vertexCount
    // / 3 - (closed ? 1 : 2)]` (`PathConstraint.js:204-206`) — on an open path
    // the one before the trailing wrap-around entry, which nothing reads.
    const total = lengths[closed ? entries - 1 : entries - 2];
    if (lengths.length !== entries || !lengths.every((n) => Number.isFinite(n)) || !(total > 0)) {
      throw new CompileError(
        `${where}: the geometry measures ${lengths.length} entry(ies) where the parser sizes ${entries}, of total ` +
          `length ${String(total)}; a path of zero length divides by zero the first time a bone is placed on it`, 'CE_COMPILE_PATH_GEOMETRY_LENGTH_INVALID',
      );
    }
  }
  // Each optional key is present exactly when the spec declared it — the rule
  // the whole rig spec follows, so Spine's own defaults stand for the rest. The
  // field order (the parser's reading order, `:606-623`) is `emitPath`'s.
  return {
    kind: 'path',
    ...(att.closed !== undefined ? { closed: att.closed } : {}),
    ...(att.constantSpeed !== undefined ? { constantSpeed: att.constantSpeed } : {}),
    vertexCount: count,
    vertices,
    lengths: lengths.map(f32),
    ...(att.color !== undefined ? { editorColor: att.color } : {}),
  };
}
