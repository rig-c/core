import { f32 } from '../core/float32.ts';
import { CompileError } from '../errors.ts';
import {
  type ModelBinding,
  type ModelBone,
  type ModelBoundingBoxAttachment,
  type ModelClippingAttachment,
  type ModelVertices,
} from '../model.ts';
import { type RigBoundingBoxAttachment, type RigClippingAttachment, type RigVertexGeometry } from '../rig.ts';
import { type AttachmentContext } from './attachment-context.ts';
import { bindNamedWeights } from './vertex-attachments.ts';

/**
 * The polygon a bounding box, a clipping attachment or a path carries, as the
 * model's `ModelVertices`.
 *
 * 🚨 `vertexCount` is required, and everything else here is a cross-check of it.
 * The parser reads `map.vertexCount << 1` and hands that to `readVertices` as the
 * length to expect (`:552`, `:632`) — so with the field absent it expects 0,
 * takes the weighted branch, decodes the coordinate list as
 * `boneCount, (index, x, y, weight) × n`, and returns an attachment holding
 * whatever that garbage produced. It loads. It draws nothing (a bounding box
 * never did) and clips nothing, or clips the wrong shape, in complete silence.
 *
 * The two encodings are the mesh's — `bindNamedWeights` is the same function —
 * because they are the same field with the same trap: `readVertices` decides
 * weighted vs unweighted by a length comparison alone, and a coincidental match
 * reads weight data as coordinates. The model says which one it is outright.
 */
export function buildVertexGeometry(att: RigVertexGeometry, where: string, ctx: AttachmentContext): ModelVertices {
  const count = att.vertexCount;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 3) {
    throw new CompileError(
      `${where}: vertexCount is ${JSON.stringify(count)}; a polygon needs at least 3 vertices, stated outright — ` +
        'the field has no parser default, and an absent one reads as 0 and takes the polygon with it', 'CE_COMPILE_POLYGON_VERTEX_COUNT_INVALID',
    );
  }
  if (att.vertices && att.weights) {
    throw new CompileError(
      `${where}: geometry comes as "vertices" or as "weights", never both — "weights" is the by-name form of the same data`, 'CE_COMPILE_VERTEX_GEOMETRY_SOURCES_CONFLICT',
    );
  }
  if (att.weights) {
    if (att.boneIndexing === 'raw') {
      throw new CompileError(`${where}: "boneIndexing": "raw" describes a "vertices" run; "weights" always binds by name`, 'CE_COMPILE_NAMED_WEIGHTS_RAW_INDEXING');
    }
    if (att.weights.length !== count) {
      throw new CompileError(`${where}: weights cover ${att.weights.length} vertices but vertexCount is ${count}`, 'CE_COMPILE_POLYGON_WEIGHT_VERTEX_COUNT');
    }
    return { weighted: true, bindings: bindNamedWeights(att.weights, where, ctx) };
  }
  const raw = att.vertices;
  if (!raw || raw.length === 0) {
    throw new CompileError(`${where}: needs geometry — "vertices" (x, y per vertex) or "weights" (bound by name)`, 'CE_COMPILE_POLYGON_GEOMETRY_MISSING');
  }
  const unweighted = raw.length === count * 2;
  if (!unweighted) {
    if (att.boneIndexing !== 'raw') {
      throw new CompileError(
        `${where}: vertexCount ${count} wants ${count * 2} unweighted numbers and "vertices" holds ${raw.length}. ` +
          'The parser reads that as a WEIGHTED run, whose bone INDEXES point into the emitted bone array — a list ' +
          'the spec never writes, so inserting a bone rebinds every vertex in silence. ' +
          'Give the bindings by name as "weights": [[{ "bone": …, "x": …, "y": …, "weight": … }, …], …], ' +
          'fix vertexCount, or say "boneIndexing": "raw" on this attachment to keep the index form deliberately.', 'CE_COMPILE_POLYGON_WEIGHTED_RUN_IMPLICIT',
      );
    }
    // A raw run still has to decode to exactly `vertexCount` vertices, or the
    // count and the polygon disagree and the parser believes the count.
    checkRawRunShape(raw, count, `vertexCount is ${count}`, where);
  }
  for (const n of raw) {
    if (!Number.isFinite(n)) throw new CompileError(`${where}: the vertex array holds a non-finite value ${String(n)}`, 'CE_COMPILE_VERTEX_VALUE_NONFINITE');
  }
  if (unweighted) return { weighted: false, xy: raw.map(f32) };
  const bindings = bindRawRun(raw, ctx.bones, where);
  // Register the bones it binds so the mesh-bone reports stay complete.
  for (const vertex of bindings) for (const binding of vertex) ctx.meshBones.add(binding.bone);
  return { weighted: true, bindings };
}

/**
 * Refuse a raw weighted run whose shape is not `vertices` vertices of
 * `boneCount, (boneIndex, x, y, weight) × boneCount` each. `countSays` is the
 * clause naming where the expected count came from.
 */
export function checkRawRunShape(raw: readonly number[], vertices: number, countSays: string, where: string): void {
  let decoded = 0;
  for (let i = 0; i < raw.length; decoded++) {
    const bones = raw[i++];
    if (!Number.isInteger(bones) || bones < 1) {
      throw new CompileError(`${where}: the raw weighted run has a bone count of ${String(bones)} at index ${i - 1}`, 'CE_COMPILE_RAW_WEIGHT_BONE_COUNT_INVALID');
    }
    i += bones * 4;
    if (i > raw.length) {
      throw new CompileError(
        `${where}: the raw weighted run is truncated — vertex ${decoded} claims ${bones} bone(s) and the array ends first`, 'CE_COMPILE_RAW_WEIGHT_RUN_TRUNCATED',
      );
    }
  }
  if (decoded !== vertices) {
    throw new CompileError(`${where}: the raw weighted run decodes to ${decoded} vertices but ${countSays}`, 'CE_COMPILE_RAW_WEIGHT_VERTEX_COUNT_MISMATCH');
  }
}

/**
 * Decode an authored raw run (`"boneIndexing": "raw"`) to bindings by name, ONCE,
 * at intake, against the model's bone order — the order the emitter writes the
 * indexes back in, so the emitted run is the run the spec stated.
 *
 * The shape is already checked (`checkRawRunShape`). An index that names no bone
 * — past the end of the list, negative, fractional — is refused here with the
 * sentence the path-length measurement used to raise for it; before issue #917
 * every other reader of the run skipped it at compile time and left it to the
 * gate (`A20` on a mesh, `A33` on the other three).
 */
export function bindRawRun(run: readonly number[], bones: readonly ModelBone[], where: string): ModelBinding[][] {
  const out: ModelBinding[][] = [];
  for (let i = 0; i < run.length; ) {
    const count = run[i++];
    const vertex: ModelBinding[] = [];
    for (let k = 0; k < count; k++, i += 4) {
      // Resolve the authored index before rounding the continuous binding fields.
      const index = run[i];
      const bone = Number.isInteger(index) && index >= 0 && index < bones.length ? bones[index] : undefined;
      if (bone === undefined) {
        throw new CompileError(`${where}: vertex ${out.length} binds bone index ${index}, which is not in the bone list`, 'CE_COMPILE_RAW_WEIGHT_BONE_INDEX_UNKNOWN');
      }
      vertex.push({ bone: bone.name, x: f32(run[i + 1]), y: f32(run[i + 2]), weight: f32(run[i + 3]) });
    }
    out.push(vertex);
  }
  return out;
}

export function buildRigBoundingBox(
  att: RigBoundingBoxAttachment,
  where: string,
  ctx: AttachmentContext,
): ModelBoundingBoxAttachment {
  const out: ModelBoundingBoxAttachment = {
    kind: 'boundingbox',
    vertexCount: att.vertexCount,
    vertices: buildVertexGeometry(att, where, ctx),
  };
  if (att.color !== undefined) out.editorColor = att.color;
  return out;
}

export function buildRigClipping(
  att: RigClippingAttachment,
  where: string,
  ctx: AttachmentContext,
): ModelClippingAttachment {
  if (att.end !== undefined) {
    // `skeletonData.findSlot` returns null on a miss and the parser assigns that
    // null (`:626-627`), so a typo does not fail — the clip simply never ends and
    // takes every slot below it out of the frame.
    if (typeof att.end !== 'string' || !ctx.slotNames.has(att.end)) {
      throw new CompileError(
        `${where}: end names slot ${JSON.stringify(att.end)}, which this rig does not declare; ` +
          'a miss loads as null and the clip then runs to the bottom of the draw order', 'CE_COMPILE_CLIPPING_END_SLOT_UNKNOWN',
      );
    }
  }
  // Field order is the emitter's (`emitClipping`); a present key here is one the
  // spec declared.
  const out: ModelClippingAttachment = {
    kind: 'clipping',
    ...(att.end !== undefined ? { end: att.end } : {}),
    ...(att.convex !== undefined ? { convex: att.convex } : {}),
    ...(att.inverse !== undefined ? { inverse: att.inverse } : {}),
    vertexCount: att.vertexCount ?? 0,
    vertices: att.alphaClip === undefined ? buildVertexGeometry({ ...att, vertexCount: att.vertexCount! }, where, ctx) : { weighted: false, xy: [] },
  };
  if (att.alphaClip !== undefined) {
    const fields = ['vertexCount', 'vertices', 'weights', 'boneIndexing'] as const;
    const present = fields.filter((key) => att[key] !== undefined);
    if (present.length || att.convex === true || att.inverse === true) throw new CompileError(`${where}: alphaClip conflicts with [${present.join(', ')}], convex=${att.convex}, inverse=${att.inverse}; required ordinary inside clipping with generated geometry only. Remove authored geometry/flags.`, 'CE_COMPILE_ALPHA_CLIP_CONFLICT');
    ctx.pendingAlphaClips.push({ spec: att.alphaClip, out, where, ctx });
  }
  if (att.color !== undefined) out.editorColor = att.color;
  return out;
}
