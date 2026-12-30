import { CompileError } from '../../errors.ts';
import { f32 } from '../../core/float32.ts';
import { toBoneLocalVector } from '../../transform.ts';
import type { MotionDeformTrack } from '../../types.ts';
import type { DeformGeometry } from '../deform-geometry.ts';

/**
 * A stated model's per-vertex displacement, as the deform array holds it.
 *
 * Two encodings once more, and the caller does not choose between them —
 * `influenceBones` does, because it is null exactly when `setup` was already the
 * array's own space:
 *
 *   one space  — the displacements ARE the array, returned untouched. This is
 *                every `transform` key that compiled before issue #389, and
 *                returning the same array object is what makes that visibly
 *                true rather than arithmetically true.
 *   several    — `D` is in world, and influence `i` of a vertex gets
 *                `Mᵢ⁻¹ · D` (rotation and scale, no translation), which the
 *                runtime sums back to `D · Σ wᵢ = D`.
 *
 * ⚠️ `toBoneLocalVector` and not `toBoneLocal`: a displacement has no origin to
 * subtract, and subtracting one would move the vertex by the bone's own
 * position. The coordinate contract lives in `src/transform.ts` and this reads
 * it rather than restating it.
 */
export function expandDeformToInfluences(displacements: number[], geometry: DeformGeometry): number[] {
  const perInfluence = geometry.influenceBones;
  if (perInfluence === null) return displacements;
  const counts = geometry.boneCounts ?? [];
  const out: number[] = [];
  for (let v = 0, k = 0; v < counts.length; v++) {
    const dx = displacements[2 * v];
    const dy = displacements[2 * v + 1];
    for (let n = 0; n < counts[v]; n++, k++) {
      const [bx, by] = toBoneLocalVector(perInfluence[k], dx, dy);
      out.push(f32(bx), f32(by));
    }
  }
  return out;
}

/**
 * Where in the deform array this key's run begins.
 *
 * `offset` is that index outright — any index the array holds, odd ones included
 * (issue #576). `fromVertex` is a vertex index, and turning one into the other is
 * exact only where a vertex occupies exactly one pair — which is every vertex of
 * an unweighted attachment and only the single-bone vertices of a weighted one.
 */
export function deformStart(
  key: MotionDeformTrack['keys'][number],
  runLength: number,
  geometry: DeformGeometry,
  where: string,
): number {
  if (key.offset !== undefined) {
    if (!Number.isInteger(key.offset) || key.offset < 0) {
      throw new CompileError(
        `${where} (t=${key.t}): offset is ${JSON.stringify(key.offset)}; it is an index into the deform array, so a whole number ≥ 0`, 'CE_COMPILE_DEFORM_OFFSET_INVALID',
      );
    }
    // ⛔ An odd `offset` is not refused either, and it went the same way as the
    // run's own length (issue #576). The refusal that stood here read an odd
    // start as a `fromVertex` typed into the wrong field — a real mistake, but
    // this caught exactly the half of it whose index happens to be odd:
    // `offset: 4` meant as vertex 4 is the same mistake, lands on vertex 2, and
    // was always accepted. What it did refuse was every faithful transcription of
    // a trimmed editor run, one of which ships in `examples/` — `spineboy-pro`'s
    // `hoverboard-board` starts at 1. A rule that filters one parity of a
    // confusion it cannot see, at the price of a construct the format holds, is
    // the wrong instrument; `A35` dropped the same clause in issue #262.
    return key.offset;
  }
  if (key.fromVertex === undefined) return 0;
  const from = key.fromVertex;
  if (!Number.isInteger(from) || from < 0) {
    throw new CompileError(`${where} (t=${key.t}): fromVertex is ${JSON.stringify(from)}; it is a vertex index, so a whole number ≥ 0`, 'CE_COMPILE_DEFORM_FROM_VERTEX_INVALID');
  }
  // ⌈⌉ rather than ÷, because an odd run REACHES a last vertex without covering
  // it: its final number is that vertex's x and the y beside it stays at setup
  // (issue #576). The bound below is about which vertices the run reaches, so the
  // half-reached one counts — and on a weighted attachment its influence count is
  // checked with the rest.
  const covered = Math.ceil(runLength / 2);
  if (from + covered > geometry.vertexCount) {
    throw new CompileError(
      `${where} (t=${key.t}): fromVertex ${from} plus ${covered} vertex offset(s) runs to vertex ${from + covered}, ` +
        `and the attachment has ${geometry.vertexCount}`, 'CE_COMPILE_DEFORM_FROM_VERTEX_OUTSIDE_ATTACHMENT',
    );
  }
  if (!geometry.weighted) return from * 2;
  const counts = geometry.boneCounts!;
  for (let v = from; v < from + covered; v++) {
    if (counts[v] === 1) continue;
    throw new CompileError(
      `${where} (t=${key.t}): "fromVertex" counts VERTICES, and this attachment is weighted — its deform array ` +
        `holds one x, y pair per bone INFLUENCE, and vertex ${v} has ${counts[v]} of them. One offset per vertex ` +
        'is not a thing that array can hold: the world offset of a multi-bone vertex is the weighted sum of a ' +
        'per-bone offset in each bone\'s own bind space, so rigc will not guess one for you. Either key the ' +
        'control bone instead, or write the bind-space pairs yourself and start the run with "offset" ' +
        `(vertex ${from} starts at deform index ${2 * counts.slice(0, from).reduce((a, b) => a + b, 0)}).`, 'CE_COMPILE_DEFORM_WEIGHTED_FROM_VERTEX_AMBIGUOUS',
    );
  }
  let start = 0;
  for (let v = 0; v < from; v++) start += counts[v];
  return start * 2;
}
