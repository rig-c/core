import { type ModelVertices, type SkinTableEntry, isModelVertexAttachment } from '../model.ts';
import { type BoneTransform, toWorld } from '../transform.ts';
import { CompileError } from '../errors.ts';
import { type DeformSoftMask } from '../deformgen.ts';

/**
 * Setup-pose world position of every vertex of a model vertex attachment.
 *
 * The two encodings again, and the same split `readVertices` makes: an unweighted
 * attachment is one `x, y` in the SLOT BONE's space; a weighted one binds each
 * vertex to its bones by name, and the vertex is the weighted sum of each
 * influence's bind point taken to world through its own bone. This is
 * `VertexAttachment.computeWorldVertices` at setup, restated in the compiler
 * because the compiler must not link the runtime.
 */
export function setupWorldVertices(
  vertices: ModelVertices,
  anchor: BoneTransform,
  transforms: Map<string, BoneTransform>,
  where: string,
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  if (!vertices.weighted) {
    for (let i = 0; i < vertices.xy.length; i += 2) out.push(toWorld(anchor, vertices.xy[i], vertices.xy[i + 1]));
    return out;
  }
  for (const vertex of vertices.bindings) {
    let x = 0;
    let y = 0;
    for (const binding of vertex) {
      const m = transforms.get(binding.bone);
      if (!m) throw new CompileError(`${where}: vertex ${out.length} binds bone "${binding.bone}", which has no setup transform`, 'CE_COMPILE_VERTEX_BIND_TRANSFORM_MISSING');
      const [wx, wy] = toWorld(m, binding.x, binding.y);
      x += wx * binding.weight;
      y += wy * binding.weight;
    }
    out.push([x, y]);
  }
  return out;
}

/**
 * What a deform key is editing: the array the parser builds for one attachment.
 *
 * The two encodings are the reason this is derived rather than assumed, and they
 * are the same split `readVertices` makes when it decides whether a `vertices`
 * array is coordinates or a weight run:
 *
 *   unweighted — `deformLength = vertices.length`, one `x, y` pair per vertex;
 *   weighted   — `deformLength = vertices.length / 3 * 2`, one pair per bone
 *                INFLUENCE, because the loaded `vertices` is `x, y, weight` per
 *                influence.
 *
 * Same shape, two meanings, and picking the wrong one writes a run that silently
 * lands on the wrong vertices.
 */
export interface DeformGeometry {
  weighted: boolean;
  /** How long the array the key edits is. */
  deformLength: number;
  vertexCount: number;
  /** Bone influences per vertex, in vertex order. Null on an unweighted attachment. */
  boneCounts: number[] | null;
  /**
   * Setup `x, y` per vertex, for a `transform` key to evaluate a model over
   * (issue #294).
   *
   * ⚠️ **Two spaces, and `influenceBones` is which.** Where every vertex of
   * the attachment occupies exactly one pair of one bone's bind space — an
   * unweighted run, or a weighted one whose every vertex is a single influence
   * of a single bone — this is that space, the model's output IS the deform
   * array, and `influenceBones` is null. Where it is not, this is the
   * vertex's setup **world** position, `Σ wᵢ · Mᵢ · bindᵢ`, which is defined for
   * any weighting; the model's output is then a world displacement that the
   * caller pushes into each influence through `influenceBones`.
   *
   * That seam is deliberate and it is the reason the field is documented rather
   * than named: keeping the first case in its own space is what makes the
   * change to the second byte-for-byte invisible to every rig that already
   * compiles (issue #389's own gate). It does mean a `radius` or an `about` is
   * read in world units the moment a second bone touches any vertex, so the
   * report says which space it evaluated in whenever it is not the first one.
   *
   * Null only in the one case that has no identity behind it: weights that do
   * not close at 1. `setupWhy` then says so.
   */
  setup: number[] | null;
  /**
   * The setup world transform of the bone behind each influence, in the deform
   * array's **own order** — one entry per pair — or null when `setup` is
   * already the space the array is in.
   *
   * Non-null is the multi-influence path: a vertex's world displacement `D`
   * becomes `Mᵢ⁻¹ · D` in every one of its influences (`toBoneLocalVector`), so
   * the runtime's `Σ wᵢ · Mᵢ · Mᵢ⁻¹ · D` collapses to `D · Σ wᵢ = D` at setup,
   * and to the same blend that carries the vertex once a bone moves.
   */
  influenceBones: BoneTransform[] | null;
  /** Why `setup` is null, phrased for the refusal. Null when it is not. */
  setupWhy: string | null;
  /**
   * Per-vertex `z`, when this attachment or its generator named a depth map.
   *
   * Not measured from the attachment like everything else here — there
   * is nowhere in the format to measure it FROM, which is the whole reason the
   * sampler keeps it beside the skeleton instead of in it. Filled in by the
   * caller, which is where the skin, slot and attachment names live.
   */
  depth: readonly number[] | null;
  /**
   * The attachment's `soft` mask and its level per vertex, when its generator
   * named one — what a deform envelope's `mask` reads (issue #1413). Filled in
   * by the caller, as `depth` is, and for the same reason.
   */
  soft: DeformSoftMask | null;
}

/**
 * Measure one attachment's deform array, off its model record (issue #917): the
 * bindings name their bones, so each influence's setup transform is looked up by
 * name and no index into any bone array is read.
 *
 * A region attachment is refused rather than measured: it has no `vertices` at
 * all, so `attachment.vertices.length` throws inside the parser — one of the very
 * few places this format fails loudly, and it fails in the consumer's process.
 * A linked mesh is refused the same way, by its type.
 *
 * Exported for the selftest alone: `MV06` holds it to the decoder of the emitted
 * run it replaced, to the bit.
 */
export function deformGeometryOf(
  att: SkinTableEntry,
  where: string,
  /** Every bone's setup world transform, by name. */
  transforms: Map<string, BoneTransform>,
  /** Force the world-offset path for an authored depth turn, including rigid meshes. */
  depthAnchor?: BoneTransform,
): DeformGeometry {
  const type = att.kind;
  let worldVerticesLength: number;
  if (!isModelVertexAttachment(att)) {
    throw new CompileError(
      `${where}: a deform timeline keys the vertices of an attachment, and this one is a "${type}" — ` +
        'it has no vertex array to deform. Deformable types: mesh, boundingbox, clipping, path.', 'CE_COMPILE_DEFORM_ATTACHMENT_TYPE_INVALID',
    );
  }
  if (att.kind === 'mesh') {
    worldVerticesLength = att.uvs.length;
  } else {
    // ⭐ A `path` reaches this line as of issue #696, and it is the SAME line the
    // other two vertex-and-no-triangles types take: the array the parser sizes
    // is `vertexCount * 2`, the two encodings below are the mesh's own, and a
    // path's vertices are its control points.
    //
    // ⚠️ What stood here was a `NotImplementedError` — *a path attachment does
    // have a vertex array, and rigc does not key it yet* — whose stated reason
    // was that a deformed path invalidates the `lengths` the attachment carries.
    // The reason is measured and it does not belong to rigc:
    //
    //   - `lengths` is a field of the ATTACHMENT. The format has nowhere to put
    //     a per-key length, so no export of any tool carries a re-measured one;
    //     the editor's own is the setup measurement, which a stated array
    //     carries and `pathCurveLengths` measures when none is stated.
    //   - `PathConstraint.computeWorldPositions` reads that field only under
    //     `constantSpeed: false` (`PathConstraint.js:205`). Under the parser's
    //     default, `true`, it re-measures the curve from the posed world
    //     vertices every frame — and those come through
    //     `VertexAttachment.computeWorldVertices`, which uses
    //     `slot.appliedPose.deform` when the array is non-empty
    //     (`attachments/Attachment.js:97-115`). So the constraint follows the
    //     DEFORMED spline, and the stale field is not read at all.
    //
    // ⇒ refusing it was refusing correct data for behaviour the format has and
    // every runtime shares — the shape issues #44 and #262 already cost this
    // file twice. `docs/AUTHORING.md` §4.11 states the `constantSpeed: false`
    // reading instead, which is the honest home for it: a fact about the format
    // the author is choosing, not a fault rigc can measure.
    worldVerticesLength = att.vertexCount * 2;
  }
  const vertices = att.vertices;
  const weighted = vertices.weighted;
  if (!vertices.weighted) {
    if (depthAnchor !== undefined) {
      return {
        weighted, deformLength: worldVerticesLength, vertexCount: worldVerticesLength / 2,
        boneCounts: Array(worldVerticesLength / 2).fill(1),
        setup: setupWorldVertices(vertices, depthAnchor, transforms, where).flat(),
        influenceBones: Array(worldVerticesLength / 2).fill(depthAnchor),
        setupWhy: null, depth: null, soft: null,
      };
    }
    return {
      weighted,
      deformLength: worldVerticesLength,
      vertexCount: worldVerticesLength / 2,
      boneCounts: null,
      // An unweighted attachment IS its own space: the array is one `x, y` per
      // vertex in the slot bone's space, which is the space the offsets are in.
      setup: vertices.xy.slice(),
      influenceBones: null,
      setupWhy: null,
      // Filled in by the caller; `deformGeometryOf` reads the attachment's
      // record, and the depth is deliberately not in it — nor the soft mask.
      depth: null,
      soft: null,
    };
  }
  // Walk the bindings for the per-vertex influence counts. Their shape is
  // already assured by the attachment builders and by A33/A04; this only counts,
  // and a vertex with no binding stops rather than producing a plausible number
  // — at the index its count would hold in the emitted run, as it was worded
  // when this walked the run.
  const boneCounts: number[] = [];
  const bindSpace: number[] = [];
  const bones = new Set<string>();
  for (let v = 0, at = 0; v < vertices.bindings.length; v++) {
    const vertex = vertices.bindings[v];
    const n = vertex.length;
    if (n < 1) {
      throw new CompileError(`${where}: the attachment's weighted vertex run has a bone count of ${String(n)} at index ${at}`, 'CE_COMPILE_DEFORM_WEIGHT_BONE_COUNT_INVALID');
    }
    if (n === 1) {
      bones.add(vertex[0].bone);
      bindSpace.push(vertex[0].x, vertex[0].y);
    }
    boneCounts.push(n);
    at += 1 + n * 4;
  }
  // ⚠️ The influence count is the SUM of the per-vertex counts, not a division
  // of the emitted JSON array's length. The emitted array is `boneCount` followed by
  // `boneIndex, x, y, weight` per influence — five numbers for a single-bone
  // vertex, not three — so `vertices.length / 3` overstated the deform array by
  // two thirds on a one-bone-per-vertex mesh (`gallery/flex`'s 77-vertex leaf
  // measured 256.667 against its true 154) and made A35's own overrun bar too
  // wide by that much. `readVertices` stores three numbers per influence in the
  // LOADED attachment, which is where the `/3*2` in the parser comes from.
  let influences = 0;
  for (const n of boneCounts) influences += n;
  const common = { weighted, deformLength: influences * 2, vertexCount: boneCounts.length, boneCounts, depth: null, soft: null };
  // -- one bind space, unchanged -------------------------------------------
  //
  // Every vertex a single influence of a single bone: the run IS that bone's
  // bind space, a model evaluated over it lands straight in the deform array,
  // and not one byte of this path moved for issue #389. Keeping it separate is
  // what makes that provable — the alternative, folding it into the world path
  // below, would re-evaluate every existing `transform` key at world
  // coordinates and emit a different file for a spec nobody edited.
  //
  // 🔸 Issue #1021: this reads the runtime's frame, not the exact one. The
  // offsets are added by the runtime to exactly these numbers, so the model is
  // evaluated on what the file holds; a compiler-bound vertex therefore carries
  // the runtime's last bits (`b = −2.3e-8` on an unrotated bone) into its
  // offset, about 1e-6 on gallery/look's hair locks. Evaluating on the authored
  // positions instead would need them carried here from the binder.
  if (depthAnchor === undefined && boneCounts.every((n) => n === 1) && bones.size === 1) {
    return { ...common, setup: bindSpace, influenceBones: null, setupWhy: null };
  }
  // -- several influences, evaluated in world (issue #389) -------------------
  //
  // The refusal that used to stand here was right about the ARRAY and wrong
  // about the MODEL. There is no single space the array lives in, true; but the
  // vertex has one setup world position whatever its weighting —
  // `Σ wᵢ · Mᵢ · bindᵢ` — and a world displacement `D` written into influence
  // `i` as `Mᵢ⁻¹ · D` moves it by `D · Σ wᵢ`. So the model is evaluated once, in
  // world, and pushed into each bind space rather than guessed at in one of
  // them.
  //
  // ⭐ The one case with no identity behind it is a vertex whose weights do not
  // close at 1, because that is the `Σ wᵢ` the arithmetic cancels against.
  // `A20_MESH_WEIGHTS_COHERENT` is the assertion that requires it and 1e-3 is
  // the tolerance it uses, quoted here rather than chosen again.
  const setupWorld: number[] = [];
  const influenceBones: BoneTransform[] = [];
  let openWeights: string | null = null;
  for (let v = 0; v < boneCounts.length; v++) {
    let wx = 0;
    let wy = 0;
    let sum = 0;
    for (const binding of vertices.bindings[v]) {
      const m = transforms.get(binding.bone);
      if (!m) throw new CompileError(`${where}: vertex ${v} binds bone "${binding.bone}", which has no setup transform`, 'CE_COMPILE_VERTEX_BIND_TRANSFORM_MISSING');
      const weight = binding.weight;
      const [x, y] = toWorld(m, binding.x, binding.y);
      wx += x * weight;
      wy += y * weight;
      sum += weight;
      influenceBones.push(m);
    }
    setupWorld.push(wx, wy);
    if (openWeights === null && Math.abs(sum - 1) > 1e-3) {
      openWeights =
        `vertex ${v}'s ${boneCounts[v]} weights sum to ${sum.toFixed(4)} rather than 1. A stated model becomes a deform ` +
        'run by writing each vertex\'s world displacement D into every influence as Mᵢ⁻¹·D, which moves the vertex by ' +
        'D·Σwᵢ — so a sum that is not 1 has no displacement that lands it where the model says. ' +
        'A20_MESH_WEIGHTS_COHERENT is the assertion that requires that sum, at the same 1e-3';
    }
  }
  return {
    ...common,
    setup: openWeights === null ? setupWorld : null,
    influenceBones: openWeights === null ? influenceBones : null,
    setupWhy: openWeights,
  };
}
