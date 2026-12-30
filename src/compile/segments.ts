import { CompileError } from '../errors.ts';
import { f32 } from '../core/float32.ts';
import { type CompileResult, type CompiledImage } from '../types.ts';
import { type RigMeshAttachment, type RigSegmentsFalloff, RIG_INFLUENCE_SHAPES } from '../rig.ts';
import {
  bindWeightedVertices,
  measureAuthoredMeshFit,
  MeshError,
  buildSegmentsLattice,
  segmentShares,
  influenceShares,
  type MeshBoneRef,
  type EntrySegment,
  type SegmentsInfluence,
  type SegmentsFalloff,
  type MeshGeometry,
  type MeshVertexWeight,
} from '../mesh.ts';
import type { Plate } from '../../tools/plate.ts';
import { cropToSpineY, toWorld, type BoneTransform } from '../transform.ts';
import { plateAlpha } from './atlas-source.ts';
import { type AttachmentContext } from './attachment-context.ts';

type SegmentsGenerator = Extract<NonNullable<RigMeshAttachment['generator']>, { kind: 'segments' }>;

/**
 * Defaults for the `segments` generator's optional parameters, stated once.
 *
 * `power`, `maxBones` and `minWeight` are the constants the algorithm was
 * ported with, and `alpha` is `contour`'s own. `cell` and `falloff.radius` have
 * none: both are lengths on this part's art, and a length rigc chose would be a
 * judgement about a drawing it has not been told anything about.
 */
const SEGMENTS_DEFAULTS = { power: 2, maxBones: 4, minWeight: 0.03, alpha: 1 } as const;

/** The smallest share a `minWeight` may keep: one step of the 6-decimal grid weights are written on. */
const SEGMENTS_WEIGHT_STEP = 0.000001;

/** `[x, y]` as two finite numbers, or null. */
function finitePair(v: unknown): [number, number] | null {
  return Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n))
    ? [v[0] as number, v[1] as number]
    : null;
}

/** The `falloff` block's four numbers, each refused by name when it cannot be one. */
function segmentsFalloffOf(f: RigSegmentsFalloff, where: string): SegmentsFalloff {
  if (typeof f.radius !== 'number' || !Number.isFinite(f.radius) || !(f.radius > 0)) {
    throw new CompileError(
      `${where}: "falloff.radius" is ${JSON.stringify(f.radius)}; it is added to every distance before the power is ` +
        "taken, a positive number of the part's pixels — at 0 a vertex on a segment would carry an infinite pull", 'CE_COMPILE_SEGMENTS_FALLOFF_RADIUS_INVALID',
    );
  }
  const power = f.power ?? SEGMENTS_DEFAULTS.power;
  if (typeof power !== 'number' || !Number.isFinite(power) || !(power > 0)) {
    throw new CompileError(
      `${where}: "falloff.power" is ${JSON.stringify(power)}; it is the exponent a pull falls off with distance by, ` +
        'a positive number — at 0 or below the far segment pulls as hard as the near one, or harder', 'CE_COMPILE_SEGMENTS_FALLOFF_POWER_INVALID',
    );
  }
  const maxBones = f.maxBones ?? SEGMENTS_DEFAULTS.maxBones;
  if (typeof maxBones !== 'number' || !Number.isInteger(maxBones) || maxBones < 1) {
    throw new CompileError(
      `${where}: "falloff.maxBones" is ${JSON.stringify(maxBones)}; it is how many bones may pull one vertex, a ` +
        'whole number of at least 1', 'CE_COMPILE_SEGMENTS_FALLOFF_MAX_BONES_INVALID',
    );
  }
  const minWeight = f.minWeight ?? SEGMENTS_DEFAULTS.minWeight;
  if (typeof minWeight !== 'number' || !Number.isFinite(minWeight) || minWeight < SEGMENTS_WEIGHT_STEP || minWeight >= 1) {
    throw new CompileError(
      `${where}: "falloff.minWeight" is ${JSON.stringify(minWeight)}; it is the share under which a bone's pull ` +
        `is dropped, so it lies in ${SEGMENTS_WEIGHT_STEP}..1 with 1 excluded — at 1 or above every share is dropped, ` +
        `and under ${SEGMENTS_WEIGHT_STEP}, one step of the 6-decimal grid weights are written on, a kept binding ` +
        'could be written as 0', 'CE_COMPILE_SEGMENTS_FALLOFF_MIN_WEIGHT_INVALID',
    );
  }
  return { power, radius: f.radius, maxBones, minWeight };
}

/**
 * The `influence` block's four fields (issue #1415), each refused by name: none
 * has a default, because the reach and the cap are judgements about this
 * cloth and the shape decides how a link enters a vertex's blend. Stated
 * beside `falloff` it is refused too — the two are two models of one share.
 */
function segmentsInfluenceOf(
  generator: SegmentsGenerator,
  where: string,
): SegmentsInfluence {
  const spec: unknown = generator.influence;
  if (generator.falloff !== undefined) {
    throw new CompileError(
      `${where}: the "segments" generator states both "falloff" and "influence". Both turn a distance into a ` +
        'share — "falloff" as 1 / (d + radius)^power over every segment, "influence" as a pull that reaches zero at ' +
        'its "radius" — and a mesh is weighted by one of them: remove the other', 'CE_COMPILE_SEGMENTS_WEIGHT_MODE_CONFLICT',
    );
  }
  if (typeof spec !== 'object' || spec === null || Array.isArray(spec)) {
    throw new CompileError(
      `${where}: "influence" is ${JSON.stringify(spec)}; it is { "radius", "across", "max", "shape" }, every one required`, 'CE_COMPILE_SEGMENTS_INFLUENCE_INVALID',
    );
  }
  const i = spec as Partial<Record<keyof SegmentsInfluence, unknown>>;
  if (typeof i.radius !== 'number' || !Number.isFinite(i.radius) || !(i.radius > 0)) {
    throw new CompileError(
      `${where}: "influence.radius" is ${JSON.stringify(i.radius) ?? 'absent'}; it is how far a link reaches, in ` +
        "the part's pixels, a positive number with no default — a length on this art: a link whose segment is that " +
        'far from a vertex or farther never pulls it', 'CE_COMPILE_SEGMENTS_INFLUENCE_RADIUS_INVALID',
    );
  }
  if (typeof i.across !== 'boolean') {
    throw new CompileError(
      `${where}: "influence.across" is ${JSON.stringify(i.across) ?? 'absent'}; it is true (every link within ` +
        '"radius" pulls, across the entries of "bones") or false (only the links of the entry nearest the vertex), ' +
        "with no default — whether a chain may pull its neighbour's cloth is the decision this field is", 'CE_COMPILE_SEGMENTS_INFLUENCE_ACROSS_INVALID',
    );
  }
  if (typeof i.max !== 'number' || !Number.isInteger(i.max) || i.max < 1) {
    throw new CompileError(
      `${where}: "influence.max" is ${JSON.stringify(i.max) ?? 'absent'}; it is how many links may pull one vertex, ` +
        'the strongest kept, a whole number of at least 1 with no default', 'CE_COMPILE_SEGMENTS_INFLUENCE_MAX_INVALID',
    );
  }
  const shape = RIG_INFLUENCE_SHAPES.find((name) => name === i.shape);
  if (shape === undefined) {
    throw new CompileError(
      `${where}: "influence.shape" is ${JSON.stringify(i.shape) ?? 'absent'}; one of ` +
        `${RIG_INFLUENCE_SHAPES.map((name) => JSON.stringify(name)).join(', ')} — how a pull falls from 1 on a link ` +
        'to 0 at "radius", with no default: "linear" is 1 - d/radius, "smooth" arrives at both ends with zero slope', 'CE_COMPILE_SEGMENTS_INFLUENCE_SHAPE_INVALID',
    );
  }
  return { radius: i.radius, across: i.across, max: i.max, shape };
}

/** Validate the weighting policy before the entry opens the part's plate. */
export function segmentsOptions(generator: SegmentsGenerator, where: string) {
  // -- the influence (issue #1415), or else the falloff ----------------------
  const influence = generator.influence === undefined ? null : segmentsInfluenceOf(generator, where);
  const falloffSpec: unknown = generator.falloff;
  if (influence === null && (typeof falloffSpec !== 'object' || falloffSpec === null || Array.isArray(falloffSpec))) {
    throw new CompileError(
      `${where}: the "segments" generator states no "falloff" block. Its "radius" — added to every distance, in ` +
        "the part's pixels — has no default, because it is a length on this art: " +
        '"falloff": { "radius": <pixels> } is the least it takes (or an "influence" block, whose pull reaches zero ' +
        'at its own "radius")', 'CE_COMPILE_SEGMENTS_WEIGHT_MODE_MISSING',
    );
  }
  const falloff = influence === null ? segmentsFalloffOf(generator.falloff!, where) : null;
  const threshold = generator.alpha ?? SEGMENTS_DEFAULTS.alpha;
  return { influence, falloff, threshold };
}

interface SegmentsInput {
  att: RigMeshAttachment;
  generator: SegmentsGenerator;
  placeholder: string;
  where: string;
  ctx: Pick<AttachmentContext, 'bones' | 'anchorBone' | 'transforms' | 'exactFrames' | 'slotName'>;
  img: CompiledImage;
  plate: Plate;
  options: ReturnType<typeof segmentsOptions>;
  boneRef: (name: string) => MeshBoneRef;
}

export function segmentsGeometry(input: SegmentsInput) {
  const { att, generator, placeholder, where, ctx, img, plate, options, boneRef } = input;
  const { influence, falloff, threshold } = options;
  let lattice;
  try {
    lattice = buildSegmentsLattice({
      mask: { width: plate.width, height: plate.height, alpha: plateAlpha(plate) },
      threshold,
      cell: generator.cell,
    });
  } catch (err) {
    if (err instanceof MeshError) throw new CompileError(`${where}: ${err.message}`, 'CE_COMPILE_SEGMENTS_LATTICE_INVALID');
    throw err;
  }
  const w = img.width;
  const h = img.height;
  if (att.width !== undefined && att.width !== w) {
    throw new CompileError(`${where}: the spec says width ${att.width} and "${att.image}" measures ${w}`, 'CE_COMPILE_GENERATED_IMAGE_WIDTH_MISMATCH');
  }
  if (att.height !== undefined && att.height !== h) {
    throw new CompileError(`${where}: the spec says height ${att.height} and "${att.image}" measures ${h}`, 'CE_COMPILE_GENERATED_IMAGE_HEIGHT_MISMATCH');
  }

  // -- the placement ---------------------------------------------------------
  const slotBone = ctx.transforms.get(ctx.anchorBone);
  // The exact frame (issue #1021) is what the segments and the vertices are
  // MEASURED in — distances, falloff, `minWeight`, the shared-origin refusal —
  // and the runtime's is what the vertices are BOUND through (`place`).
  const exactSlotBone = ctx.exactFrames.get(ctx.anchorBone);
  if (!slotBone || !exactSlotBone) throw new CompileError(`${where}: slot bone "${ctx.anchorBone}" has no setup transform`, 'CE_COMPILE_SLOT_SETUP_TRANSFORM_MISSING');
  let anchorAt: [number, number] = [w / 2, h / 2];
  if (generator.anchor !== undefined) {
    const stated = finitePair(generator.anchor);
    if (stated === null) {
      throw new CompileError(
        `${where}: "anchor" is ${JSON.stringify(generator.anchor)}; it is where the slot bone sits in the part's ` +
          'pixels, y down, as [x, y] — two finite numbers', 'CE_COMPILE_SEGMENTS_ANCHOR_INVALID',
      );
    }
    anchorAt = stated;
  }
  const [ax, ay] = anchorAt;
  const placeIn = (bone: BoneTransform) => (px: number, py: number): [number, number] => [
    bone.worldX + (px - ax),
    bone.worldY + (cropToSpineY(py, h) - cropToSpineY(ay, h)),
  ];
  const place = placeIn(slotBone);
  const measuredAt = placeIn(exactSlotBone);

  // -- the segments ----------------------------------------------------------
  if (!Array.isArray(generator.bones) || generator.bones.length === 0) {
    throw new CompileError(
      `${where}: the "segments" generator names no bones. "bones" is the one decision this generator takes — which ` +
        'segments may pull the part — so it lists at least one: a bone name, a chain as a list of bone names, or ' +
        '{ "bone", "from", "to" }', 'CE_COMPILE_SEGMENTS_BONES_EMPTY',
    );
  }
  const parentOf = new Map(ctx.bones.map((b) => [b.name, b.parent ?? null]));
  const named: string[] = [];
  const refs: MeshBoneRef[] = [];
  const segments: EntrySegment[] = [];
  const boneOf = (name: unknown, at: string): { index: number; transform: BoneTransform } => {
    if (typeof name !== 'string' || !parentOf.has(name)) {
      throw new CompileError(`${where}: ${at} names mesh bone ${JSON.stringify(name)}, which is not in the rig's bone list`, 'CE_COMPILE_SEGMENTS_BONE_UNKNOWN');
    }
    let index = named.indexOf(name);
    if (index < 0) {
      index = named.length;
      named.push(name);
      refs.push(boneRef(name));
    }
    return { index, transform: ctx.exactFrames.get(name)! };
  };
  const tipOf = (name: string, transform: BoneTransform, at: string, chained: boolean): [number, number] => {
    const length = ctx.bones.find((b) => b.name === name)?.length ?? 0;
    if (!(length > 0)) {
      throw new CompileError(
        `${where}: ${at} names bone "${name}", which has no "length"${chained ? ' and is the last link of its chain' : ''}, ` +
          'so it has an origin and no segment. Give the bone a "length" (its segment runs from its origin to that ' +
          'tip, along its setup rotation), ' +
          (chained ? 'end the chain on a bone that has one, ' : 'name it inside a chain whose next link says where it ends, ') +
          'or state the segment outright as { "bone", "from", "to" }', 'CE_COMPILE_SEGMENTS_BONE_LENGTH_MISSING',
      );
    }
    return toWorld(transform, length, 0);
  };
  generator.bones.forEach((entry: unknown, i: number) => {
    const at = `"bones"[${i}]`;
    if (typeof entry === 'string') {
      const { index, transform } = boneOf(entry, at);
      segments.push({ bone: index, entry: i, a: [transform.worldX, transform.worldY], b: tipOf(entry, transform, at, false) });
      return;
    }
    if (Array.isArray(entry)) {
      if (entry.length === 0) {
        throw new CompileError(`${where}: ${at} is an empty chain; a chain lists its bones root first, at least one`, 'CE_COMPILE_SEGMENTS_CHAIN_EMPTY');
      }
      const links = entry.map((name: unknown, k: number) => ({ name, ...boneOf(name, `${at}[${k}]`) }));
      links.forEach((link, k) => {
        const name = link.name as string;
        const origin: [number, number] = [link.transform.worldX, link.transform.worldY];
        if (k === links.length - 1) {
          segments.push({ bone: link.index, entry: i, a: origin, b: tipOf(name, link.transform, `${at}[${k}]`, true) });
          return;
        }
        const next = links[k + 1];
        const nextName = next.name as string;
        let cursor = parentOf.get(nextName) ?? null;
        while (cursor !== null && cursor !== name) cursor = parentOf.get(cursor) ?? null;
        if (cursor === null) {
          throw new CompileError(
            `${where}: ${at} chains "${name}" to "${nextName}", and "${nextName}" is not under "${name}" in the bone ` +
              `tree — a chain runs down the skeleton, each link a descendant of the one before it. List the chain ` +
              'root first, or name the two bones as separate entries', 'CE_COMPILE_SEGMENTS_CHAIN_ORDER_INVALID',
          );
        }
        const b: [number, number] = [next.transform.worldX, next.transform.worldY];
        if (b[0] === origin[0] && b[1] === origin[1]) {
          throw new CompileError(
            `${where}: ${at} chains "${name}" to "${nextName}", and the two bones share their setup origin ` +
              `(${origin[0]}, ${origin[1]}), so the link has no length and no direction to weight along. Give ` +
              `"${nextName}" its own position, or name "${name}" alone with a "length"`, 'CE_COMPILE_SEGMENTS_CHAIN_ZERO_LENGTH',
          );
        }
        segments.push({ bone: link.index, entry: i, a: origin, b });
      });
      return;
    }
    if (typeof entry === 'object' && entry !== null) {
      const span = entry as { bone?: unknown; from?: unknown; to?: unknown };
      const { index } = boneOf(span.bone, `${at}.bone`);
      const from = finitePair(span.from);
      const to = finitePair(span.to);
      if (from === null || to === null) {
        throw new CompileError(
          `${where}: ${at} states a segment whose ${from === null ? '"from"' : '"to"'} is ` +
            `${JSON.stringify(from === null ? span.from : span.to)}; both ends are [x, y] in the part's pixels, y down`, 'CE_COMPILE_SEGMENTS_ENDPOINT_INVALID',
        );
      }
      segments.push({ bone: index, entry: i, a: measuredAt(from[0], from[1]), b: measuredAt(to[0], to[1]) });
      return;
    }
    throw new CompileError(
      `${where}: ${at} is ${JSON.stringify(entry)}; an entry is a bone name, a chain as a list of bone names, or ` +
        '{ "bone", "from", "to" }', 'CE_COMPILE_SEGMENTS_ENTRY_INVALID',
    );
  });

  // -- the weights -----------------------------------------------------------
  let capped = 0;
  let widest = 0;
  const weights: MeshVertexWeight[][] = lattice.points.map(([px, py], v) => {
    if (influence !== null) {
      const reached = influenceShares(measuredAt(px, py), segments, influence);
      if ('weights' in reached) {
        if (reached.inReach > influence.max) capped++;
        widest = Math.max(widest, reached.inReach);
        return reached.weights;
      }
      throw new CompileError(
        `${where}: vertex ${v}, at (${px}, ${py}) in the part's pixels, is reached by no link — the nearest is ` +
          `"${named[reached.nearest.bone]}" at ${reached.nearest.distance.toFixed(4)}, and "influence.radius" is ` +
          `${influence.radius}${influence.across ? '' : ' (with "across": false, the nearest entry\'s links only)'}. ` +
          'A vertex needs a link, and rigc will not hand it one the reach does not: raise "radius" over that distance, ' +
          'or name a segment nearer this part of the art', 'CE_COMPILE_SEGMENTS_VERTEX_UNREACHED',
      );
    }
    const got = segmentShares(measuredAt(px, py), segments, falloff!);
    if ('weights' in got) return got.weights;
    const { maxBones, minWeight } = falloff!;
    throw new CompileError(
      `${where}: vertex ${v}, at (${px}, ${py}) in the part's pixels, keeps no bone — the ${got.dropped.length} ` +
        `strongest pull(s) share it as ${got.dropped.map((d) => `"${named[d.bone]}" ${d.share.toFixed(4)}`).join(', ')}, ` +
        `and every one is under "minWeight" ${minWeight}. A vertex needs a bone, and rigc will not pick one the ` +
        `falloff dropped: lower "minWeight" to ${(1 / maxBones).toFixed(4)} or under (1 / "maxBones", which the ` +
        'strongest share can never fall below), or name a segment nearer this part of the art', 'CE_COMPILE_SEGMENTS_VERTEX_WEIGHTS_DROPPED',
    );
  });
  const geometry: MeshGeometry = {
    kind: 'segments',
    points: lattice.points,
    uvs: lattice.uvs,
    triangles: lattice.triangles,
    weights,
    hullVertices: lattice.hullVertices,
  };
  const vertices = bindWeightedVertices(geometry, place, {
    anchor: boneRef(ctx.anchorBone),
    controls: refs,
  });

  // -- the report ------------------------------------------------------------
  let maxInfluence = 0;
  let totalInfluence = 0;
  let singleBone = 0;
  const bound = new Set<number>();
  for (const vertex of weights) {
    maxInfluence = Math.max(maxInfluence, vertex.length);
    totalInfluence += vertex.length;
    if (vertex.length === 1) singleBone++;
    for (const e of vertex) bound.add(e.control ?? 0);
  }
  const fit = measureAuthoredMeshFit(
    { width: plate.width, height: plate.height, alpha: plateAlpha(plate) },
    threshold,
    lattice.points,
    lattice.triangles,
  );
  const report: CompileResult['meshes'][number] = {
    slot: ctx.slotName,
    kind: 'segments',
    attachments: [placeholder],
    vertices: lattice.points.length,
    triangles: lattice.triangles.length / 3,
    bones: [...named],
    coverage: f32(fit.coverage),
    overshoot: fit.overshoot,
    influence: {
      maxBones: maxInfluence,
      meanBones: f32(totalInfluence / weights.length),
      singleBone,
      bound: named.filter((_, k) => bound.has(k)),
      cell: generator.cell,
      cols: lattice.report.cols,
      rows: lattice.report.rows,
      artCells: lattice.report.artCells,
      keptCells: lattice.report.keptCells,
      islands: lattice.report.islands,
      ...(influence === null ? {} : { reach: { ...influence, capped, widest } }),
    },
  };
  const boundBones = [...bound].sort((a, b) => a - b).map((k) => named[k]);
  return { geometry, vertices, report, boundBones, w, h };
}
