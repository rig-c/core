import { type MeshGeometry } from '../../../src/mesh.ts';
import { type DeformGeometry } from '../../../src/compile.ts';
import { toWorld, type BoneTransform } from '../../../src/transform.ts';

// ---------------------------------------------------------------------------
// the compiled model's vertex attachments: the weighted run by name (issue #917)
// ---------------------------------------------------------------------------

/**
 * The weighted-mesh encoder `src/mesh.ts` carried until issue #917, transcribed
 * line for line: per vertex its binding count, then `index, bindX, bindY,
 * weight` with the index read off the ref. `MV01` holds the by-name binder and
 * the emitter to it; nothing else calls it.
 */
export function priorEncodeWeightedVertices(
  geometry: MeshGeometry,
  toWorldPoint: (x: number, y: number) => [number, number],
  bones: {
    anchor: { index: number; toBind: (x: number, y: number) => [number, number] };
    controls: Array<{ index: number; toBind: (x: number, y: number) => [number, number] }>;
  },
): number[] {
  const r6 = (n: number): number => {
    const v = Math.round(n * 1e6) / 1e6;
    return v === 0 ? 0 : v;
  };
  const out: number[] = [];
  geometry.points.forEach(([px, py], i) => {
    const [wx, wy] = toWorldPoint(px, py);
    const vw = geometry.weights[i];
    out.push(vw.length);
    for (const { bone, control, weight } of vw) {
      const ref = bone === 'anchor' ? bones.anchor : bones.controls[control ?? 0];
      const [bx, by] = ref.toBind(wx, wy);
      out.push(ref.index, bx, by, r6(weight));
    }
  });
  return out;
}

/**
 * `deformGeometryOf` as it read the EMITTED attachment before issue #917 — the
 * run decoded against the emitted bone array by index — transcribed from the
 * removed code, `depth` aside. `MV06` holds the model-record reader to it.
 */
export function priorDeformGeometry(
  att: Record<string, unknown>,
  bones: ReadonlyArray<{ name: string }>,
  transforms: Map<string, BoneTransform>,
): Omit<DeformGeometry, 'depth' | 'soft'> {
  const type = typeof att.type === 'string' ? att.type : 'region';
  const worldVerticesLength = type === 'mesh' ? (att.uvs as number[]).length : (att.vertexCount as number) * 2;
  const vertices = (att.vertices as number[] | undefined) ?? [];
  const weighted = vertices.length !== worldVerticesLength;
  if (!weighted) {
    return { weighted, deformLength: worldVerticesLength, vertexCount: worldVerticesLength / 2, boneCounts: null, setup: vertices.slice(), influenceBones: null, setupWhy: null };
  }
  const boneCounts: number[] = [];
  const bindSpace: number[] = [];
  const single = new Set<number>();
  const influenceRun: number[] = [];
  for (let i = 0; i < vertices.length; ) {
    const n = vertices[i++];
    if (n === 1) {
      single.add(vertices[i]);
      bindSpace.push(vertices[i + 1], vertices[i + 2]);
    }
    const from = i;
    i += n * 4;
    for (let k = from; k < i; k++) influenceRun.push(vertices[k]);
    boneCounts.push(n);
  }
  let influences = 0;
  for (const n of boneCounts) influences += n;
  const common = { weighted, deformLength: influences * 2, vertexCount: boneCounts.length, boneCounts };
  if (boneCounts.every((n) => n === 1) && single.size === 1) return { ...common, setup: bindSpace, influenceBones: null, setupWhy: null };
  const setupWorld: number[] = [];
  const influenceBones: BoneTransform[] = [];
  let open: string | null = null;
  for (let v = 0, k = 0; v < boneCounts.length; v++) {
    let wx = 0;
    let wy = 0;
    let sum = 0;
    for (let n = 0; n < boneCounts[v]; n++, k++) {
      const bone = bones[influenceRun[4 * k]];
      const m = bone === undefined ? undefined : transforms.get(bone.name);
      if (!m) throw new Error(`vertex ${v} binds bone index ${influenceRun[4 * k]}, which is not in the bone list`);
      const weight = influenceRun[4 * k + 3];
      const [x, y] = toWorld(m, influenceRun[4 * k + 1], influenceRun[4 * k + 2]);
      wx += x * weight;
      wy += y * weight;
      sum += weight;
      influenceBones.push(m);
    }
    setupWorld.push(wx, wy);
    if (open === null && Math.abs(sum - 1) > 1e-3) open = `vertex ${v}'s weights sum to ${sum.toFixed(4)}`;
  }
  return { ...common, setup: open === null ? setupWorld : null, influenceBones: open === null ? influenceBones : null, setupWhy: open };
}

/** `setupWorldVertices` as it decoded the EMITTED run before issue #917, for `MV07`. */
export function priorSetupWorldVertices(
  vertices: number[],
  vertexCount: number,
  anchor: BoneTransform,
  bones: ReadonlyArray<{ name: string }>,
  transforms: Map<string, BoneTransform>,
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  if (vertices.length === vertexCount * 2) {
    for (let i = 0; i < vertices.length; i += 2) out.push(toWorld(anchor, vertices[i], vertices[i + 1]));
    return out;
  }
  for (let i = 0; i < vertices.length; ) {
    const count = vertices[i++];
    let x = 0;
    let y = 0;
    for (let n = 0; n < count; n++, i += 4) {
      const bone = bones[vertices[i]];
      const m = bone === undefined ? undefined : transforms.get(bone.name);
      if (!m) throw new Error(`vertex ${out.length} binds bone index ${vertices[i]}, which is not in the bone list`);
      const [wx, wy] = toWorld(m, vertices[i + 1], vertices[i + 2]);
      x += wx * vertices[i + 3];
      y += wy * vertices[i + 3];
    }
    out.push([x, y]);
  }
  return out;
}

/** The first index at which two number arrays are not `Object.is`-equal, or null. */
export function firstNumberDifference(a: readonly number[], b: readonly number[]): string | null {
  if (a.length !== b.length) return `length ${a.length} against ${b.length}`;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return `[${i}] ${a[i]} against ${b[i]}`;
  return null;
}

/** Where a model-record deform geometry and the prior decoder's reading of the file disagree, or null. */
export function deformGeometryDifference(now: DeformGeometry, prior: Omit<DeformGeometry, 'depth' | 'soft'>): string | null {
  if (now.weighted !== prior.weighted) return `weighted ${now.weighted} against ${prior.weighted}`;
  if (now.deformLength !== prior.deformLength) return `deformLength ${now.deformLength} against ${prior.deformLength}`;
  if (now.vertexCount !== prior.vertexCount) return `vertexCount ${now.vertexCount} against ${prior.vertexCount}`;
  if (JSON.stringify(now.boneCounts) !== JSON.stringify(prior.boneCounts)) return 'boneCounts differ';
  if ((now.setup === null) !== (prior.setup === null)) return `setup null on one side only (${now.setupWhy ?? prior.setupWhy})`;
  if (now.setup !== null && prior.setup !== null) {
    const d = firstNumberDifference(now.setup, prior.setup);
    if (d !== null) return `setup ${d}`;
  }
  if ((now.influenceBones === null) !== (prior.influenceBones === null)) return 'influenceBones null on one side only';
  if (now.influenceBones !== null && prior.influenceBones !== null) {
    if (now.influenceBones.length !== prior.influenceBones.length) return `influenceBones ${now.influenceBones.length} against ${prior.influenceBones.length}`;
    for (let i = 0; i < now.influenceBones.length; i++) {
      for (const field of ['a', 'b', 'c', 'd', 'worldX', 'worldY', 'worldRotation'] as const) {
        if (!Object.is(now.influenceBones[i][field], prior.influenceBones[i][field])) return `influenceBones[${i}].${field} differs`;
      }
    }
  }
  if (now.setupWhy !== prior.setupWhy && (now.setupWhy === null || prior.setupWhy === null)) return 'setupWhy set on one side only';
  return null;
}
