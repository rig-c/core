import { CompileError } from '../../errors.ts';
import type { ModelKey } from '../../model.ts';
import { refuseNumbersTheFileCannotCarry } from '../../keys.ts';
import type { CompileResult, MotionDeformTrack, MotionSpec } from '../../types.ts';
import { evaluateDeformTransform } from '../../deformgen.ts';
import type { DeformGeometry } from '../deform-geometry.ts';
import { checkKeyTime, onModelGrid } from '../keys-colour.ts';
import { trackFloat, trackTime, type RefuseKeyOrder } from './key.ts';
import { deformStart, expandDeformToInfluences } from './deform-run.ts';
import { easingHandles, namedCurve, rawCurve } from './curves.ts';

/**
 * One attachment's geometry keyed over time —
 * `animations.<a>.attachments.<skin>.<slot>.<attachment>.deform`.
 *
 * ⭐ Every refusal below is a silent failure of the parser's own deform branch,
 * and the first is the one that matters most:
 *
 *   1. **A run that does not fit.** The parser copies with
 *      `Utils.arrayCopy(vertices, 0, deform, start, vertices.length)` into a
 *      `Float32Array` sized from the attachment. Writing past the end of a typed
 *      array is a **no-op in JavaScript** — no throw, no warning — so a run one
 *      pair too long, or aimed at the wrong attachment, loses its tail and
 *      deforms part of the mesh correctly. That is the worst possible failure
 *      shape: it looks almost right.
 *   2. **`fromVertex` where a vertex is not one pair.** See below.
 *   3. **A key that carries both a run and no room for one**, or a non-finite
 *      offset — a NaN in the deform array propagates into world vertices.
 *
 * ⛔ What is **not** refused, and was until issue #576: an odd `offset` or an odd
 * run length. Both are raw copies at raw indices in both readers, both are what a
 * trimmed editor delta looks like, and neither has a second spelling — see the
 * clause in the loop below and the one in `deformStart`.
 *
 * `fromVertex` is rigc's own field and the reason it exists is issue #89's
 * observation: a deform key is the only key in the format whose meaning depends
 * on the attachment it is attached to, and an author reasons in vertices while
 * the array is indexed in influences. On an **unweighted** attachment the two
 * coincide, so the translation is exact. On a **weighted** one it is exact only
 * where each vertex the run covers has exactly ONE bone on it; with two bones a
 * vertex occupies two pairs and "move vertex 3 by (dx, dy)" is not a statement
 * the array can hold — the world offset would be
 * `Σ weightᵦ · Mᵦ · (dx, dy)`, which equals `(dx, dy)` only if every influencing
 * bone happens to share one world matrix. So that case is refused by name and
 * `offset` stays available for an author who really is writing bind-space
 * offsets per influence.
 *
 * ⭐ **A `transform` key is not in that bind, and since issue #389 it is not
 * refused for it.** The difference is where the numbers come from: `fromVertex`
 * hands rigc a pair the AUTHOR wrote, in a space only the author knows, and
 * rigc will not guess which. A model states a displacement rigc evaluates
 * itself, so it can put that displacement in world and push it into each
 * influence through that bone's own inverse — `Σ wᵢ · Mᵢ · Mᵢ⁻¹ · D = D`, with
 * nothing guessed. What survives is the one case the identity does not cover: a
 * vertex whose weights do not close at 1.
 */
export function compileDeformTrack(
  refuseKeyOrder: RefuseKeyOrder,
  track: MotionDeformTrack,
  motion: MotionSpec,
  animName: string,
  duration: number,
  geometry: DeformGeometry,
  generated: CompileResult['deformTransforms'],
  depthWorld: DeformGeometry | null = null,
): ModelKey[] {
  const skin = track.skin ?? 'default';
  const where = `animation "${animName}" deform ${skin}/${track.slot}/${track.attachment}`;
  const keys = track.keys;
  // An array by the time this runs (`parseMotionSpec`); an EMPTY one is a
  // format rule rather than a shape — the parser reads key 0, finds nothing and
  // skips the timeline, which is assertion A34's silent case.
  if (keys.length === 0) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');

  const out: ModelKey[] = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const time = trackTime(where, key.t);
    if (i > 0 && time <= (out[i - 1].time as number)) refuseKeyOrder(where, keys, i, time, out[i - 1].time as number);
    checkKeyTime(where, time, key.t, duration);
    // -- a key that states a MODEL rather than a run (issue #294) ------------
    //
    // Handled before everything below, because a transform key carries no
    // `vertices` and would otherwise be read as the format's "back to the setup
    // pose". The three refusals are the bounds the issue drew: a key states one
    // or the other, never both; a model covers every vertex, so a start index
    // has nothing to mean; and a model has to land each vertex somewhere
    // definite, which the arithmetic does for any weighting that closes at 1 and
    // for no weighting that does not (issue #389).
    if (key.transform !== undefined) {
      const evaluated = ('depth' in key.transform && key.transform.depth === true ? depthWorld : null) ?? geometry;
      if (key.vertices !== undefined && key.vertices !== null) {
        throw new CompileError(
          `${where} (t=${key.t}): the key carries both a "transform" and a "vertices" run, and they are two answers to ` +
            'one question. Authored offsets and a stated model do not combine, for the same reason a mesh cannot carry ' +
            'both a "generator" and authored geometry — drop one.', 'CE_COMPILE_DEFORM_TRANSFORM_AND_VERTICES',
        );
      }
      if (key.offset !== undefined || key.fromVertex !== undefined) {
        throw new CompileError(
          `${where} (t=${key.t}): the key states a "transform" and a start index. A transform is a model of the whole ` +
            `attachment and is evaluated over all ${evaluated.vertexCount} of its vertices, so it always starts at deform ` +
            'index 0. A model applied to part of a run leaves a step at the run\'s edge — write the partial run by hand ' +
            'if that is what you mean.', 'CE_COMPILE_DEFORM_TRANSFORM_START_INDEX',
        );
      }
      if (evaluated.setup === null) {
        throw new CompileError(
          `${where} (t=${key.t}): a "transform" states where every vertex of this attachment goes, and this one has a ` +
            `vertex the arithmetic cannot place — ${evaluated.setupWhy}. Fix the weights, or write the bind-space pairs ` +
            'yourself and start the run with "offset".', 'CE_COMPILE_DEFORM_TRANSFORM_SETUP_UNRESOLVED',
        );
      }
      const report = evaluateDeformTransform(
        key.transform,
        evaluated.setup,
        onModelGrid,
        `${where} (t=${key.t})`,
        evaluated.depth,
        evaluated.soft,
      );
      if (report.offsets.length !== evaluated.vertexCount * 2) {
        // Unreachable while `setup` is one pair per vertex, which is the whole
        // reason both are derived from the same walk. Stated rather than
        // assumed: a silent mismatch here is the overrun A35 exists for.
        throw new CompileError(
          `${where} (t=${key.t}): the transform produced ${report.offsets.length} numbers for ` +
            `${evaluated.vertexCount} vertices`, 'CE_COMPILE_DEFORM_TRANSFORM_OFFSET_COUNT',
        );
      }
      // -- one displacement per vertex -> one pair per influence (issue #389) -
      //
      // On a single-space attachment the two are the same array and this is a
      // no-op by construction. On a multi-influence one the model's output is a
      // WORLD displacement, and it reaches the deform array through each
      // influencing bone's own inverse: `Σ wᵢ · Mᵢ · Mᵢ⁻¹ · D = D`. The
      // displacement it expands is the ROUNDED one the report prints, so a
      // reader can reproduce every emitted pair from the audit rather than from
      // a second evaluation.
      const run = expandDeformToInfluences(report.offsets, evaluated);
      if (run.length !== evaluated.deformLength) {
        throw new CompileError(
          `${where} (t=${key.t}): the transform expanded to ${run.length} numbers and this attachment's deform ` +
            `array is ${evaluated.deformLength} long`, 'CE_COMPILE_DEFORM_TRANSFORM_RUN_LENGTH',
        );
      }
      if (run.some((n) => !Number.isFinite(n))) {
        refuseNumbersTheFileCannotCarry(run, where, ([j]) => `vertices[${j}] at t=${key.t}`);
      }
      generated.push({
        animation: animName,
        skin,
        slot: track.slot,
        attachment: track.attachment,
        time,
        ...report,
        // ⚠️ Which space the model was read in is not a detail: `radius`,
        // `about`, `from` and `to` all mean something different in world
        // coordinates, and a reader comparing two keys on two attachments has no
        // other way to know they were not evaluated alike. Said only on the path
        // where it is not the attachment's own space, so every existing report
        // prints exactly the lines it printed before.
        ...(evaluated.influenceBones === null
          ? {}
          : {
              expanded: run,
              derived: [
                ...report.derived,
                `evaluated at setup WORLD positions, because ${evaluated.vertexCount} vertices carry ` +
                  `${evaluated.deformLength / 2} influences; each displacement D is written into every influence as ` +
                  'Mᵢ⁻¹·D, so the runtime composes Σwᵢ·Mᵢ·Mᵢ⁻¹·D = D',
              ],
            }),
      });
      out.push({ time, vertices: run });
      continue;
    }
    if (key.offset !== undefined && key.fromVertex !== undefined) {
      throw new CompileError(
        `${where} (t=${key.t}): a key gives its start as "offset" (an index into the deform array) or as ` +
          '"fromVertex" (a vertex index rigc translates), never both', 'CE_COMPILE_DEFORM_START_SOURCES_CONFLICT',
      );
    }
    const run = key.vertices ?? null;
    if (run === null) {
      // The parser's own encoding for "no edit": with no `vertices` the deform is
      // the setup pose. `offset`/`fromVertex` would be pointing into nothing, and
      // two spellings of one key must not emit two different files.
      if (key.offset !== undefined || key.fromVertex !== undefined) {
        throw new CompileError(
          `${where} (t=${key.t}): the key has no "vertices", which is the format's way of saying "back to the ` +
            'setup pose" — so there is nothing for a start index to point at. Drop the offset, or give it a run.', 'CE_COMPILE_DEFORM_SETUP_KEY_START_INDEX',
        );
      }
      out.push({ time });
      continue;
    }
    if (!Array.isArray(run) || run.length === 0) {
      throw new CompileError(
        `${where} (t=${key.t}): "vertices" is ${JSON.stringify(key.vertices)}; give an array of x, y offsets, ` +
          'or omit it entirely for "back to the setup pose"', 'CE_COMPILE_DEFORM_VERTICES_NOT_ARRAY',
      );
    }
    // ⛔ No parity clause here, and its absence is the rule (issue #576).
    //
    // A run is copied, not decoded. `SkeletonJson`'s deform branch does
    // `Utils.arrayCopy(verticesValue, 0, deform, start, verticesValue.length)`
    // with `start` the key's own `offset`, and `SkeletonBinary` reads a count and
    // a start and fills `for (let v = start; v < end; v++) deform[v] = ...`.
    // Neither has any pair arithmetic to be misaligned against, so an ODD run is
    // legal, deterministic data: it writes the x and y of one vertex and the x of
    // the next, and that next y stays at its setup value.
    //
    // 🔒 The reason this cannot be "refused in THIS spec anyway" is that there is
    // no other spelling of it. Padding a `0` to make the run even is a different
    // animation wherever the setup y it lands on is non-zero, so a spec that
    // refuses an odd run is a spec no transcription of such a file can be written
    // in — and one is in this repository's own example corpus (`spineboy-pro`,
    // `hoverboard` / `hoverboard-board`: `offset: 1` and 147 numbers into a
    // 148-long array, the whole delta minus the leading zero the editor trimmed).
    //
    // What replaces it is the bound the runtime really has, below: the run has to
    // FIT. That one is the quiet defect — a copy past the end of a `Float32Array`
    // is a no-op in JavaScript — and it is unaffected by where a run starts or
    // how long it is. `A35_DEFORM_KEYS_FIT_THE_ATTACHMENT` measures the same
    // bound on the emitted file and has had no parity clause since issue #262;
    // until this was removed the two halves of rigc disagreed about what the
    // format holds, and the half that refused was the authoring half.
    for (const n of run) {
      if (typeof n !== 'number' || !Number.isFinite(n)) {
        throw new CompileError(`${where} (t=${key.t}): "vertices" holds a non-finite value ${JSON.stringify(n)}`, 'CE_COMPILE_DEFORM_VERTEX_VALUE_NONFINITE');
      }
    }
    const start = deformStart(key, run.length, geometry, where);
    if (start + run.length > geometry.deformLength) {
      throw new CompileError(
        `${where} (t=${key.t}): the run starts at deform index ${start} and is ${run.length} long, which ends at ` +
          `${start + run.length}; this attachment's deform array is ${geometry.deformLength} long ` +
          `(${geometry.weighted ? `${geometry.deformLength / 2} bone influences` : `${geometry.vertexCount} vertices`}). ` +
          'The parser copies into a Float32Array, so everything past the end is dropped without a word.', 'CE_COMPILE_DEFORM_RUN_OUTSIDE_ATTACHMENT',
      );
    }
    const entry: ModelKey = { time };
    // `offset` defaults to 0 in the parser and the editor omits it there, so an
    // authored 0, an authored `fromVertex: 0` and an absent start all emit the
    // same bytes — one meaning, one file.
    if (start !== 0) entry.offset = start;
    entry.vertices = run.map((n) => trackFloat(where, 'vertices', n));
    out.push(entry);
  }
  // Curves go on in a second pass because a key's curve depends on the NEXT key's
  // emitted geometry — a named easing over a hold is `stepped` — and that
  // geometry is only known once the next key has been through the checks above.
  for (let i = 0; i < out.length; i++) deformKeyCurve(out[i], keys[i], keys, i, motion, where, out[i + 1]);
  return out;
}

/**
 * A deform key's curve.
 *
 * One channel, and it is not any value in `vertices`: `readCurve(curve, timeline,
 * bezier, frame, 0, time, time2, 0, 1, 1)` builds the cubic between **0 and 1**,
 * the fraction of the way from this key's geometry to the next one's. So a named
 * easing here is the same shape it would be anywhere, applied to the blend rather
 * than to a coordinate, and a raw curve is four numbers whose value axis is 0..1.
 */
function deformKeyCurve(
  entry: ModelKey,
  key: MotionDeformTrack['keys'][number],
  keys: MotionDeformTrack['keys'],
  index: number,
  motion: MotionSpec,
  where: string,
  /** The next key AS EMITTED, or undefined on the last key. */
  next: ModelKey | undefined,
): ModelKey {
  if (key.ease !== undefined && key.curve !== undefined) {
    throw new CompileError(`${where}: a key carries both a named easing and a raw curve; pick one`, 'CE_COMPILE_KEY_EASING_AND_CURVE');
  }
  if (key.curve !== undefined) {
    if (next === undefined) throw new CompileError(`${where}: last key carries a curve but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_CURVE');
    entry.curve = rawCurve(key.curve, 1, where, String(key.t));
    return entry;
  }
  if (key.ease === undefined) return entry;
  if (next === undefined) throw new CompileError(`${where}: last key carries an easing but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_EASING');
  if (key.ease === 'stepped') {
    entry.curve = 'stepped';
    return entry;
  }
  const handles = easingHandles(motion, key.ease, where);
  // The one channel runs 0 -> 1; the VALUE being held is the geometry, so the
  // hold test compares the two keys' runs rather than those two constants.
  entry.curve = namedCurve(where, handles, entry.time as number, trackTime(where, keys[index + 1].t), [0], [1], sameDeform(entry, next));
  return entry;
}

/**
 * True when two deform keys, AS EMITTED, describe one geometry.
 *
 * A deform key's value is its run — `vertices` starting at `offset` — and the
 * parser reads everything outside the run, and a key with no `vertices` at all,
 * as zero offset from the setup pose. So a run of zeros, a shorter run and no run
 * are three spellings of one geometry, and the comparison expands both keys onto
 * the same index range before reading them. The runs are already `f32`'d.
 */
function sameDeform(a: ModelKey, b: ModelKey): boolean {
  const runOf = (k: ModelKey): { start: number; run: number[] } => ({
    start: typeof k.offset === 'number' ? k.offset : 0,
    run: Array.isArray(k.vertices) ? (k.vertices as number[]) : [],
  });
  const at = (r: { start: number; run: number[] }, i: number): number =>
    i >= r.start && i < r.start + r.run.length ? r.run[i - r.start] : 0;
  const ra = runOf(a);
  const rb = runOf(b);
  const end = Math.max(ra.start + ra.run.length, rb.start + rb.run.length);
  for (let i = 0; i < end; i++) if (at(ra, i) !== at(rb, i)) return false;
  return true;
}
