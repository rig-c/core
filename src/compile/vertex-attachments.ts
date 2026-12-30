import {
  type ModelBinding,
  type ModelBone,
  type ModelSkin,
  type CompiledAnimation,
  type ModelVertexAttachment,
  isModelVertexAttachment,
  type ModelVertices,
  type ModelBoundingBoxAttachment,
  type SkinTable,
  type SkinTableEntry,
} from '../model.ts';
import { type CompileResult, type MotionSpec, type MotionDeformTrack } from '../types.ts';
import { f32 } from '../core/float32.ts';
import { type RigSpec, type RigMeshBinding } from '../rig.ts';
import { CompileError } from '../errors.ts';
import { type PendingAlphaClip, type AttachmentContext } from './attachment-context.ts';
import { partPlate, plateAlpha } from './atlas-source.ts';
import { alphaClipOutline, clipCarriers, refuseClipDegeneracy, refuseClipCrossing } from '../alpha_clip.ts';
import { regionCorners } from '../core/vertices.ts';
import { toBoneLocal, toWorld } from '../transform.ts';
import { setupWorldVertices, type DeformGeometry, deformGeometryOf } from './deform-geometry.ts';
import { hypot2 } from '../numeric.ts';
import { curveLengthTable } from '../core/constraints_path.ts';

/**
 * Whether one bone order fits every vertex of a weighted attachment: no vertex
 * lists a bone twice, and no two vertices — directly or through a chain of
 * others — list two bones in opposite orders. Read off the bindings by name;
 * `A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER` re-derives the same question
 * from the emitted indices, on purpose with its own code.
 */
function bindingsShareOneBoneOrder(bindings: readonly ModelBinding[][]): boolean {
  const after = new Map<string, Set<string>>();
  for (const vertex of bindings) {
    if (new Set(vertex.map((b) => b.bone)).size !== vertex.length) return false;
    for (let i = 1; i < vertex.length; i++) {
      const from = vertex[i - 1].bone;
      if (!after.has(from)) after.set(from, new Set());
      after.get(from)!.add(vertex[i].bone);
    }
  }
  const state = new Map<string, 'open' | 'done'>();
  const acyclicFrom = (bone: string): boolean => {
    state.set(bone, 'open');
    for (const next of after.get(bone) ?? []) {
      const seen = state.get(next);
      if (seen === 'open') return false;
      if (seen === undefined && !acyclicFrom(next)) return false;
    }
    state.set(bone, 'done');
    return true;
  };
  for (const bone of after.keys()) if (!state.has(bone) && !acyclicFrom(bone)) return false;
  return true;
}

/**
 * Write every weighted attachment whose vertices admit no single bone order
 * with each vertex's influences in ascending bone order (issue #1407) — the
 * one rewrite of a spec's binding order the compiler makes, and the reason it
 * makes it.
 *
 * ⭐ **What the Spine editor refuses is a cycle, not a descending pair.**
 * Measured with Spine 4.3.26 Professional through `tools/editor_roundtrip.ts`:
 * an attachment where one vertex lists bones `a, b` and another `b, a` — or
 * three vertices `a, b` · `b, c` · `c, a`, or one vertex `a, a` — is refused
 * on import (`Error reading attachment: <name>` · `Index -2 out of bounds`),
 * on a mesh, a bounding box, a clipping polygon and a path alike; the same
 * rig with every vertex in DESCENDING order imports, exports and checks, and
 * four of the twelve editor exports in this tree's example corpus list bones
 * out of ascending order, every one of them in a single order per attachment.
 * So an attachment that already has one order keeps the spec's, and its bytes
 * do not move; one that has none takes ascending order, which every vertex
 * shares by construction.
 *
 * 🔒 **On the model, not in the emitter.** The document, rigc's poser and the
 * Spine file must read one order: a weighted vertex is `Σ wᵢ·Mᵢ·bindᵢ`, and
 * summed in two orders its last bits differ — sorting in the emitter alone
 * was measured to put the two posers 1–2 ulp apart on a parts-built rig.
 *
 * 🔸 A deform key on such an attachment is one `x, y` per INFLUENCE, in the
 * influences' order, so each key's run is moved with them: spread over the
 * deform array, permuted pair by pair, and cut back to the first and last
 * index it covers, an index it does not cover written as the 0 the runtime
 * reads there. The report of a generated run (`expanded`) is moved the same
 * way, so it still carries what was emitted.
 */
export function oneBoneOrderPerAttachment(
  bones: readonly ModelBone[],
  skins: readonly ModelSkin[],
  animations: ReadonlyMap<string, CompiledAnimation>,
  deformTransforms: CompileResult['deformTransforms'],
): void {
  const position = new Map(bones.map((bone, i) => [bone.name, i] as const));
  /** Per reordered attachment record: where each influence went, old influence index -> new. */
  const moved = new Map<ModelVertexAttachment, number[]>();
  for (const skin of skins) {
    for (const perSlot of Object.values(skin.attachments)) {
      for (const record of Object.values(perSlot)) {
        if (!isModelVertexAttachment(record) || !record.vertices.weighted || moved.has(record)) continue;
        if (bindingsShareOneBoneOrder(record.vertices.bindings)) continue;
        const to: number[] = [];
        let at = 0;
        const bindings = record.vertices.bindings.map((vertex) => {
          const order = vertex.map((_, i) => i).sort((p, q) => position.get(vertex[p].bone)! - position.get(vertex[q].bone)! || p - q);
          const rank = new Array<number>(vertex.length);
          order.forEach((from, k) => (rank[from] = k));
          for (let i = 0; i < vertex.length; i++) to.push(at + rank[i]);
          at += vertex.length;
          return order.map((i) => vertex[i]);
        });
        record.vertices = { weighted: true, bindings };
        moved.set(record, to);
      }
    }
  }
  if (moved.size === 0) return;
  /** A run moved with its influences: `start` and `run` over a deform array of `to.length` pairs. */
  const movedRun = (start: number, run: readonly number[], to: readonly number[]): { start: number; run: number[] } => {
    const spread = new Map<number, number>();
    run.forEach((value, i) => {
      const index = start + i;
      spread.set(to[index >> 1] * 2 + (index & 1), value);
    });
    const indices = [...spread.keys()];
    const first = Math.min(...indices);
    const last = Math.max(...indices);
    const out: number[] = [];
    for (let i = first; i <= last; i++) out.push(spread.get(i) ?? 0);
    return { start: first, run: out };
  };
  const recordOf = (skin: string, slot: string, placeholder: string): ModelVertexAttachment | undefined => {
    const record = skins.find((s) => s.name === skin)?.attachments[slot]?.[placeholder];
    return record !== undefined && isModelVertexAttachment(record) && moved.has(record) ? record : undefined;
  };
  for (const animation of animations.values()) {
    for (const [skin, bySlot] of animation.attachments) {
      for (const [slot, byPlaceholder] of bySlot) {
        for (const [placeholder, timelines] of byPlaceholder) {
          const record = recordOf(skin, slot, placeholder);
          if (record === undefined || timelines.deform === undefined) continue;
          const to = moved.get(record)!;
          timelines.deform = timelines.deform.map((key) => {
            if (!Array.isArray(key.vertices) || key.vertices.length === 0) return key;
            const { start, run } = movedRun(typeof key.offset === 'number' ? key.offset : 0, key.vertices as number[], to);
            // The key's fields in the order `compileDeformTrack` inserts them: `time`, `offset`, `vertices`, then the curve.
            const rest = Object.fromEntries(Object.entries(key).filter(([field]) => field !== 'time' && field !== 'offset' && field !== 'vertices'));
            return { time: key.time, ...(start !== 0 ? { offset: start } : {}), vertices: run, ...rest };
          });
        }
      }
    }
  }
  for (const report of deformTransforms) {
    const record = recordOf(report.skin, report.slot, report.attachment);
    if (record === undefined || report.expanded === undefined) continue;
    report.expanded = movedRun(0, report.expanded, moved.get(record)!).run;
  }
}

/** Every number of a weighted binding list on the float32 grid — what `.map(f32)` did to the run. */
export function bindingsOnF32(vertices: Extract<ModelVertices, { weighted: true }>): Extract<ModelVertices, { weighted: true }> {
  return {
    weighted: true,
    bindings: vertices.bindings.map((vertex) => vertex.map((b) => ({ bone: b.bone, x: f32(b.x), y: f32(b.y), weight: f32(b.weight) }))),
  };
}

/**
 * The stage box a rig asked for (`skeleton.stageBox`, issue #1168), resolved:
 * its slot and attachment name, and the bounding box `compile` files under
 * them — or `null` for a rig that did not ask.
 *
 * ⭐ **Its numbers are the stage's and nobody else's.** The four vertices are
 * the stage's corners in Spine world — `(x, y)`, `(x + w, y)`, `(x + w, y + h)`,
 * `(x, y + h)`, the bottom-left first and counter-clockwise — the same four
 * fields `ModelStage` holds and the coordinate transform reads, each written on
 * the float32 grid every other emitted vertex is on. Nothing in the rig spec
 * states them, so nothing can disagree with the stage.
 *
 * 🔒 **The box hangs on the root, and the root states no setup transform —
 * or the box is refused.** Two readings were weighed. Computing local vertices
 * through the inverse of any bone's setup transform would admit every bone,
 * and the posed box would land on the stage only to within the float32
 * rounding of those local numbers, a tolerance of the gate's own. Requiring an
 * unmoved root makes the stored vertices the stage's numbers exactly —
 * readable straight off the attachment by a consumer that poses nothing — and
 * the posed box is those numbers through the runtime's frame of an unrotated
 * root, whose `b` is cos 90° at the runtime's pi (−2.3e-8, measured: the
 * compiler's own world transform of `gallery/nod`'s root, and the `-0.000016`
 * of that build's header `x`), which `A50_STAGE_BOX_IS_THE_STAGE` holds on the
 * header's grid with no new tolerance. A bone below the root is refused even
 * when it states nothing, because that residue is taken once per level. A
 * constraint that moves the root at setup is not seen here — the compiler
 * poses no constraint — and is A50's to name, through the runtime.
 *
 * Refused by name: a slot `slots` does not declare; a slot something else
 * fills (a skin entry, a manifest part); a slot on a bone below the root, or
 * on a root that states a setup transform; a rig with no stage, which `parseRigSpec` already refuses
 * for a stated absence and which cannot reach here otherwise.
 */
export function resolveStageBox(
  rig: RigSpec,
  ctx: {
    stageWidth: number | undefined;
    stageHeight: number | undefined;
    bones: readonly ModelBone[];
    partBySlot: ReadonlyMap<string, unknown>;
    slotAttachments: ReadonlyMap<string, readonly string[]>;
    rigAttachmentNames: ReadonlyMap<string, readonly string[]>;
  },
): { slot: string; attachment: string; record: ModelBoundingBoxAttachment } | null {
  const asked = rig.skeleton?.stageBox;
  if (asked === undefined) return null;
  const field = `skeleton.stageBox (slot "${asked.slot}", attachment "${asked.attachment}")`;
  if (ctx.stageWidth === undefined || ctx.stageHeight === undefined) {
    throw new CompileError(`${field}: the rig declares no stage, so there is no box to write — state skeleton.width and skeleton.height`, 'CE_COMPILE_STAGE_BOX_STAGE_MISSING');
  }
  const rigSlot = rig.slots.find((s) => s.name === asked.slot);
  if (rigSlot === undefined) {
    throw new CompileError(
      `${field}: slot "${asked.slot}" is not one the rig declares. Declare it in "slots" — where it stands in the ` +
        `array is its place in the draw order, and its "bone" is the box's bone — e.g. { "name": "${asked.slot}", "bone": "root", "attachment": "${asked.attachment}" }`, 'CE_COMPILE_STAGE_BOX_SLOT_UNKNOWN',
    );
  }
  const filledBy = [
    ...(ctx.partBySlot.has(asked.slot) ? ['a cut manifest part'] : []),
    ...((ctx.slotAttachments.get(asked.slot) ?? ctx.rigAttachmentNames.get(asked.slot) ?? []).length > 0
      ? [`the attachment(s) [${(ctx.slotAttachments.get(asked.slot) ?? ctx.rigAttachmentNames.get(asked.slot) ?? []).join(', ')}]`]
      : []),
  ];
  if (filledBy.length > 0) {
    throw new CompileError(
      `${field}: slot "${asked.slot}" is also filled by ${filledBy.join(' and ')}. The stage box is its slot's one ` +
        'attachment, so a reader of that slot finds the stage and nothing else: give the box a slot of its own', 'CE_COMPILE_STAGE_BOX_SLOT_CONFLICT',
    );
  }
  // The box's bone: the root, stating no setup transform — as built, so a root placed `from` the manifest is read as placed.
  const bone = ctx.bones.find((b) => b.name === rigSlot.bone);
  if (bone === undefined) {
    throw new CompileError(`${field}: slot "${asked.slot}" names bone "${rigSlot.bone}", which the rig does not declare`, 'CE_COMPILE_STAGE_BOX_BONE_UNKNOWN');
  }
  if (bone.parent !== undefined) {
    throw new CompileError(
      `${field}: slot "${asked.slot}" hangs on bone "${rigSlot.bone}", which is not the root. The box's vertices are ` +
        "the stage's corners in world space, written as they are, and the gate holds them on the header's grid " +
        "through the runtime's own frame of an unrotated root; every bone below it adds that frame's residue once " +
        "more (the runtime spells an unrotated b as cos 90° at its pi, -2.3e-8 per level). Put the slot on the root " +
        `("${ctx.bones[0]?.name ?? 'root'}")`, 'CE_COMPILE_STAGE_BOX_BONE_NOT_ROOT',
    );
  }
  const stated = [
    ...(['x', 'y', 'rotation', 'shearX', 'shearY'] as const).filter((key) => (bone[key] ?? 0) !== 0).map((key) => `${key} ${bone[key]}`),
    ...(['scaleX', 'scaleY'] as const).filter((key) => (bone[key] ?? 1) !== 1).map((key) => `${key} ${bone[key]}`),
  ];
  if (stated.length > 0) {
    throw new CompileError(
      `${field}: slot "${asked.slot}" hangs on the root "${bone.name}", which states a setup transform (${stated.join(', ')}). ` +
        "The box's vertices are the stage's corners in world space, written as they are, so the root must not move, " +
        'turn, scale or shear at setup — move what the root carries onto a bone below it, or drop stageBox', 'CE_COMPILE_STAGE_BOX_ROOT_TRANSFORMED',
    );
  }
  const x = rig.skeleton?.x ?? 0;
  const y = rig.skeleton?.y ?? 0;
  const right = x + ctx.stageWidth;
  const top = y + ctx.stageHeight;
  const record: ModelBoundingBoxAttachment = {
    kind: 'boundingbox',
    vertexCount: 4,
    vertices: { weighted: false, xy: [x, y, right, y, right, top, x, top].map(f32) },
  };
  return { slot: asked.slot, attachment: asked.attachment, record };
}

/** Resolve after all sources/links exist: draw order cannot decide whether a source can be measured. */
export function resolveAlphaClips(
  pending: PendingAlphaClip[],
  tables: Map<string, SkinTable>,
  rig: RigSpec,
  motion: MotionSpec,
): NonNullable<CompileResult['alphaClips']> {
  const reports: NonNullable<CompileResult['alphaClips']> = [];
  for (const { spec, out, where, ctx } of pending) {
    const targetTable = tables.get(ctx.skinName)?.[ctx.slotName];
    const target = Object.entries(targetTable ?? {}).find(([, value]) => value === out)?.[0];
    // withStatedName can return a fresh object when name was declared.
    const targetKey = target ?? Object.entries(targetTable ?? {}).find(([, value]) => value.kind === 'clipping' && value.vertices === out.vertices)?.[0];
    if (targetKey === undefined) {
      throw new CompileError(
        `${where}: generated clipping target was not filed in its skin; required a resolved attachment.`,
        'CE_COMPILE_ALPHA_CLIP_SOURCE',
      );
    }
    for (const key of ['slot', 'skin', 'attachment'] as const) {
      if (typeof spec[key] !== 'string' || spec[key].length === 0) {
        throw new CompileError(
          `${where}: alphaClip.${key} is ${JSON.stringify(spec[key])}; required an explicit nonempty source name.`,
          'CE_COMPILE_ALPHA_CLIP_SOURCE',
        );
      }
    }
    const sourceWhere = `${spec.skin}/${spec.slot}/${spec.attachment}`;
    const label = `${where} alphaClip from "${sourceWhere}"`;
    const source = tables.get(spec.skin)?.[spec.slot]?.[spec.attachment];
    const sourceSlot = rig.slots.find((slot) => slot.name === spec.slot);
    if (!source || !sourceSlot) {
      throw new CompileError(
        `${label}: source attachment is absent; required a declared slot/skin/attachment.`,
        'CE_COMPILE_ALPHA_CLIP_SOURCE',
      );
    }
    if (source.kind !== 'region' && source.kind !== 'mesh' && source.kind !== 'linkedmesh') {
      throw new CompileError(
        `${label}: source kind is ${source.kind}; required a region or resolved mesh with pixels.`,
        'CE_COMPILE_ALPHA_CLIP_SOURCE',
      );
    }
    let geometry: SkinTableEntry = source;
    let depthKey = sourceWhere;
    if (geometry.kind === 'linkedmesh') {
      depthKey = `${geometry.skin}/${geometry.slot}/${geometry.source}`;
      const base = tables.get(geometry.skin)?.[geometry.slot]?.[geometry.source];
      if (!base || base.kind !== 'mesh') {
        throw new CompileError(
          `${label}: linked source resolves to ${base?.kind ?? 'nothing'}; required a resolved mesh.`,
          'CE_COMPILE_ALPHA_CLIP_SOURCE',
        );
      }
      geometry = base;
    }
    if (geometry.kind !== 'region' && geometry.kind !== 'mesh') {
      throw new CompileError(
        `${label}: source is ${(geometry as SkinTableEntry).kind}; required region or mesh geometry with a plate (a clipping source would be a dependency cycle).`,
        'CE_COMPILE_ALPHA_CLIP_SOURCE',
      );
    }
    if (source.sequence !== undefined) {
      throw new CompileError(
        `${label}: source has a ${source.sequence.count}-frame sequence; required one immutable source plate. Select a separate named attachment for the measured frame.`,
        'CE_COMPILE_ALPHA_CLIP_SOURCE',
      );
    }
    const region = source.path ?? source.name ?? spec.attachment;
    const img = ctx.images.find((image) => image.region === region);
    if (!img) {
      throw new CompileError(
        `${label}: region "${region}" has no source plate; required image/atlas pixels.`,
        'CE_COMPILE_ALPHA_CLIP_SOURCE',
      );
    }
    if (img.pageGrid !== undefined) {
      throw new CompileError(
        `${label}: source plate grid cannot be located. ${img.pageGrid.sentence}`,
        'CE_COMPILE_ALPHA_CLIP_SOURCE',
      );
    }
    const plate = partPlate(img);
    const mask = { width: plate.width, height: plate.height, alpha: plateAlpha(plate) };
    const traced = alphaClipOutline(mask, spec, label, img.atlasScale ?? 1);
    const ring = traced.points.map(([x, y]): [number, number] => [x / plate.width, y / plate.height]);
    const anchor = ctx.transforms.get(sourceSlot.bone)!;
    let sourceBindings: ModelBinding[][];
    let uvs: number[];
    let triangles: number[];
    if (geometry.kind === 'region') {
      // Full restored plate, not trimmed page rectangle: source crop pixels remain the coordinates.
      const corners = regionCorners({ ...geometry, atlas: { width: img.width, height: img.height, originalWidth: img.width, originalHeight: img.height, offsetX: 0, offsetY: 0 } }, anchor);
      uvs = [0, 1, 0, 0, 1, 0, 1, 1];
      triangles = [0, 1, 2, 2, 3, 0];
      sourceBindings = Array.from({ length: 4 }, (_, i) => {
        const [x, y] = toBoneLocal(anchor, corners[2 * i], corners[2 * i + 1]);
        return [{ bone: sourceSlot.bone, x, y, weight: 1 }];
      });
    } else {
      uvs = geometry.uvs;
      triangles = geometry.triangles;
      const vertices = geometry.vertices;
      sourceBindings = vertices.weighted ? vertices.bindings :
        Array.from({ length: vertices.xy.length / 2 }, (_, i) => [{
          bone: sourceSlot.bone, x: vertices.xy[2 * i], y: vertices.xy[2 * i + 1], weight: 1,
        }]);
    }
    const carried = clipCarriers(ring, uvs, triangles, label);
    if (carried.points.length > spec.maxVertices) {
      throw new CompileError(
        `${label}: polygonoverdeclaredvertexbudget: ${carried.points.length} vertices after source carrier crossings (${traced.points.length} simplified), required <=${spec.maxVertices}. Raise the declared budget or simplify the source/outline.`,
        'CE_COMPILE_ALPHA_CLIP_VERTEX_BUDGET',
      );
    }
    // Per-bone first moments preserve Σβ Σw M(bind) for every bone matrix; no solver or new pose model.
    const bindings: ModelBinding[][] = carried.carriers.map((carrier) => {
      const moments = new Map<string, { weight: number; x: number; y: number }>();
      carrier.corners.forEach((index, corner) => {
        for (const binding of sourceBindings[index]) {
          const share = carrier.bary[corner] * binding.weight;
          const row = moments.get(binding.bone) ?? { weight: 0, x: 0, y: 0 };
          row.weight += share;
          row.x += share * binding.x;
          row.y += share * binding.y;
          moments.set(binding.bone, row);
        }
      });
      const result: ModelBinding[] = [];
      for (const [bone, row] of moments) {
        if (row.weight > 0) {
          result.push({ bone, weight: f32(row.weight), x: f32(row.x / row.weight), y: f32(row.y / row.weight) });
        }
      }
      return result;
    });
    out.vertices = { weighted: true, bindings };
    out.vertexCount = bindings.length;
    const mappedWorld = setupWorldVertices(out.vertices, anchor, ctx.transforms, label)
      .map(([x, y]): [number, number] => [Math.fround(x), Math.fround(y)]);
    refuseClipDegeneracy(mappedWorld, `${label} final float32 world coordinates`);
    refuseClipCrossing(mappedWorld, label);
    const sourceWorld = sourceBindings.map((vertex): [number, number] => {
      let x = 0;
      let y = 0;
      for (const binding of vertex) {
        const [wx, wy] = toWorld(ctx.transforms.get(binding.bone)!, binding.x, binding.y);
        x += binding.weight * wx;
        y += binding.weight * wy;
      }
      return [x, y];
    });
    let maxBindingDeviationWorld = 0;
    carried.carriers.forEach((carrier, index) => {
      let x = 0;
      let y = 0;
      carrier.corners.forEach((corner, k) => {
        x += carrier.bary[k] * sourceWorld[corner][0];
        y += carrier.bary[k] * sourceWorld[corner][1];
      });
      maxBindingDeviationWorld = Math.max(
        maxBindingDeviationWorld,
        hypot2(mappedWorld[index][0] - x, mappedWorld[index][1] - y),
      );
    });
    const filed = targetTable![targetKey];
    if (filed.kind === 'clipping') {
      filed.vertices = out.vertices;
      filed.vertexCount = out.vertexCount;
    }
    // Authored depth turns use setup-world geometry, even for a rigid source.
    // Preserve that frame on the clip's own vertex/influence roster, not the source's.
    const sourceDepth = ctx.depths.get(depthKey);
    const z = sourceDepth === undefined || Array.isArray(sourceDepth) ? sourceDepth : sourceDepth.z;
    let clipDepthGeometry: DeformGeometry | undefined;
    if (z !== undefined) {
      const depths = carried.carriers.map((carrier) =>
        carrier.corners.reduce((sum, vertex, i) => sum + carrier.bary[i] * z[vertex], 0));
      if (sourceDepth !== undefined && !Array.isArray(sourceDepth)) {
        clipDepthGeometry = {
          ...deformGeometryOf(out, label, ctx.transforms, ctx.transforms.get(ctx.anchorBone)!),
          depth: depths,
        };
      }
      ctx.depths.set(`${ctx.skinName}/${ctx.slotName}/${targetKey}`,
        clipDepthGeometry === undefined ? depths : { z: depths, geometry: clipDepthGeometry });
    }
    // The helper, not the number of distinct bone names, defines the frame.
    // Duplicate influences on one bone also take the world-space path.
    const frameOf = (attachment: ModelVertexAttachment, unweightedBone: string, depthGeometry: DeformGeometry | undefined,
      key: MotionDeformTrack['keys'][number] | undefined): {
      name: string; geometry: DeformGeometry;
    } => {
      // Match compileDeformTrack's per-key choice, including authored depth:true.
      const geometry = (key?.transform !== undefined && 'depth' in key.transform && key.transform.depth === true
        ? depthGeometry : undefined) ?? deformGeometryOf(attachment, label, ctx.transforms);
      const vertices = attachment.vertices;
      const bone = vertices.weighted ? vertices.bindings[0]?.[0]?.bone : unweightedBone;
      return { name: geometry.influenceBones === null ? `bone:${bone}` : 'world', geometry };
    };
    for (const [animationName, animation] of Object.entries(motion.animations ?? {})) {
      const sourceIdentity = source.kind === 'linkedmesh' && source.timelines ? depthKey : sourceWhere;
      const targetIdentity = `${ctx.skinName}/${ctx.slotName}/${targetKey}`;
      const sourceTrack = animation.deform?.find((track) =>
        `${track.skin ?? 'default'}/${track.slot}/${track.attachment}` === sourceIdentity);
      const clipTrack = animation.deform?.find((track) =>
        `${track.skin ?? 'default'}/${track.slot}/${track.attachment}` === targetIdentity);
      if (!sourceTrack && !clipTrack) continue;
      const sourceDepthGeometry = sourceDepth !== undefined && !Array.isArray(sourceDepth) ? sourceDepth.geometry : undefined;
      const frames = (sourceTrack?.keys.length ? sourceTrack.keys : [undefined]).map((key, index) => ({
        source: geometry.kind === 'mesh' ? frameOf(geometry, sourceSlot.bone, sourceDepthGeometry, key) : null,
        clip: frameOf(out, ctx.anchorBone, clipDepthGeometry, clipTrack?.keys[index]),
      }));
      const compatible = frames.every(({ source, clip }) => source !== null && source.geometry.setup !== null &&
        clip.geometry.setup !== null && source.name === clip.name);
      const { source: sourceFrame, clip: clipFrame } = frames.find(({ source, clip }) =>
        source === null || source.geometry.setup === null || clip.geometry.setup === null || source.name !== clip.name) ?? frames[0];
      // With a world-space deform, varying per-vertex influence shares would
      // correlate the deform with moving bone matrices. Constant shares commute
      // with the affine/depth projection; no new deformation transfer is implied.
      const sharesOf = (vertex: ModelBinding[]): string => {
        const shares = new Map<string, number>();
        for (const binding of vertex) {
          shares.set(binding.bone, (shares.get(binding.bone) ?? 0) + binding.weight);
        }
        return JSON.stringify([...shares].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
      };
      const constantWorldShares = !frames.some(({ source }) => source?.name === 'world') ||
        sourceBindings.every((vertex) => sharesOf(vertex) === sharesOf(sourceBindings[0]));
      const shared = sourceTrack !== undefined && clipTrack !== undefined &&
        JSON.stringify(sourceTrack.keys) === JSON.stringify(clipTrack.keys);
      const linear = sourceTrack?.keys.every((key) => {
        const transform = key.transform;
        return transform !== undefined && transform.envelope === undefined &&
          (transform.kind === 'affine' || ((transform.kind === 'yaw' || transform.kind === 'pitch') &&
            transform.depth === true && z !== undefined));
      });
      if (!shared || !linear || !compatible || !constantWorldShares) {
        throw new CompileError(
          `${label}: animation "${animationName}" has ${sourceTrack?.keys.length ?? 0} source and ` +
            `${clipTrack?.keys.length ?? 0} clip keys; source frame=${sourceFrame?.name ?? 'no vertex geometry'}, ` +
            `clip frame=${clipFrame.name}, constant world influence shares=${constantWorldShares}. ` +
            'Required matching explicit affine/depth-yaw/pitch transforms in compatible DeformGeometry frames, ' +
            'with constant shares for world-space transfer. Fix the named frame/keys or author corresponding clip motion.',
          'CE_COMPILE_ALPHA_CLIP_DEFORM',
        );
      }
    }
    reports.push({
      target: `${ctx.skinName}/${ctx.slotName}/${targetKey}`,
      source: sourceWhere,
      ...traced.report,
      vertices: out.vertexCount,
      uvs: carried.points,
      maxBindingDeviationWorld,
    });
  }
  return reports;
}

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
 * [`src/core/constraints_path.ts`](core/constraints_path.ts), issue #1015), the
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
    const value: unknown = stated[i];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new CompileError(`${where}: "lengths"[${i}] is ${JSON.stringify(value)}; every entry is a finite cumulative length`, 'CE_COMPILE_PATH_LENGTH_NONFINITE');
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

/**
 * Resolve an authored attachment's by-name weights into the model's bindings.
 *
 * 🚨 This is the whole point of the `weights` form. Spine's run is
 * `boneCount, (boneIndex, bindX, bindY, weight) x n` per vertex and those
 * indices are positions in the emitted bone array — a thing the rig spec never
 * writes. Keeping the NAME here, and letting the emitter write the index from
 * the model's bone order (`emitVertices`), is what makes "insert a bone" a
 * renumbering rather than a rebinding: the names still point at the same bones,
 * so the emitted indices move and the mesh does not.
 *
 * An unknown name is a `CompileError`, the same as a bone's `parent`, a slot's
 * `bone` or a constraint's `target`. The alternative — the raw form — cannot
 * refuse a rebind, because an index has no name to be wrong.
 */
export function bindNamedWeights(weights: RigMeshBinding[][], where: string, ctx: AttachmentContext): ModelBinding[][] {
  return weights.map((vertex, i) => {
    if (!Array.isArray(vertex) || vertex.length === 0) {
      throw new CompileError(`${where}: vertex ${i} has no bone bindings; a weighted vertex names at least one bone`, 'CE_COMPILE_VERTEX_BINDINGS_EMPTY');
    }
    return vertex.map((binding) => {
      if (!ctx.bones.some((b) => b.name === binding.bone)) {
        throw new CompileError(
          `${where}: vertex ${i} binds bone ${JSON.stringify(binding.bone)}, which the rig does not declare as a bone`, 'CE_COMPILE_VERTEX_BIND_BONE_UNKNOWN',
        );
      }
      return { bone: binding.bone, x: f32(binding.x), y: f32(binding.y), weight: f32(binding.weight) };
    });
  });
}
