import type { ModelAtlasRect, ModelBinding, ModelVertices } from '../../model.ts';
import type { CoreGeometry } from './geometry.ts';
import { compiledWeightedOf, type WeightedVertices } from './weighted.ts';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const RECT_FIELDS = ['width', 'height', 'offsetX', 'offsetY', 'originalWidth', 'originalHeight'] as const;

function readRect(value: unknown, where: string, problems: string[]): ModelAtlasRect | undefined {
  if (!isRecord(value)) {
    problems.push(`${where} is ${JSON.stringify(value)}, not an atlas rectangle`);
    return undefined;
  }
  const before = problems.length;
  for (const key of Object.keys(value)) if (!(RECT_FIELDS as readonly string[]).includes(key)) problems.push(`${where}: field "${key}" is not one this reader knows; it reads [${RECT_FIELDS.join(', ')}]`);
  for (const key of RECT_FIELDS) if (!finite(value[key])) problems.push(`${where}: ${key} is ${JSON.stringify(value[key]) ?? 'absent'}, not a finite number`);
  return problems.length === before ? (value as unknown as ModelAtlasRect) : undefined;
}

/** A `ModelVertices`, checked: pairs of coordinates, or per vertex a non-empty list of named bindings. Stored numbers must stay finite as float32. */
function readVertices(value: unknown, where: string, bones: ReadonlySet<string>, problems: string[]): ModelVertices | undefined {
  if (!isRecord(value) || typeof value.weighted !== 'boolean') {
    problems.push(`${where} is not { weighted: false, xy } or { weighted: true, bindings }`);
    return undefined;
  }
  const before = problems.length;
  if (!value.weighted) {
    const xy = value.xy;
    if (!Array.isArray(xy) || xy.length % 2 !== 0 || !xy.every(finite)) problems.push(`${where}.xy is not an even-length list of finite numbers`);
    else xy.forEach((coord: number, i) => {
      const rounded = Math.fround(coord);
      if (!finite(rounded)) problems.push(`${where}.xy[${i}]: ${coord} rounds to ${rounded}, expected a finite float32 coordinate`);
    });
    return problems.length === before ? { weighted: false, xy: xy as number[] } : undefined;
  }
  const bindings = value.bindings;
  if (!Array.isArray(bindings)) {
    problems.push(`${where}.bindings is not a list`);
    return undefined;
  }
  bindings.forEach((influences, i) => {
    if (!Array.isArray(influences) || influences.length === 0) {
      problems.push(`${where}.bindings[${i}] is not a non-empty list of bindings`);
      return;
    }
    influences.forEach((b: unknown, j) => {
      const at = `${where}.bindings[${i}][${j}]`;
      if (!isRecord(b)) {
        problems.push(`${at} is not an object`);
        return;
      }
      if (typeof b.bone !== 'string' || !bones.has(b.bone)) problems.push(`${at}: bone ${JSON.stringify(b.bone)} is not a bone of this document`);
      for (const key of ['x', 'y', 'weight'] as const) {
        const value = b[key];
        if (!finite(value)) problems.push(`${at}: ${key} is ${JSON.stringify(value) ?? 'absent'}, not a finite number`);
        else {
          const rounded = Math.fround(value);
          if (!finite(rounded)) problems.push(`${at}: ${key} ${value} rounds to ${rounded}, expected a finite float32 ${key === 'weight' ? 'weight' : 'coordinate'}`);
        }
      }
    });
  });
  if (problems.length !== before) return undefined;
  const weighted: WeightedVertices = { weighted: true, bindings: bindings as ModelBinding[][] };
  compiledWeightedOf(weighted);
  return weighted;
}

/**
 * The geometry of one attachment record, read and checked field by field —
 * called by `readModel` for every record of every skin. Returns `undefined`
 * when something was refused (the problem is pushed, naming the path). What is
 * refused mirrors the writer (`attachmentOf` in `src/model.ts`): a region
 * carrying neither a rectangle nor a sequence, or both; a sequence whose
 * `atlas` is not one rectangle per frame, or whose setup frame is not one of
 * them; and a binding, a linked mesh's link or a clip's `end` naming nothing.
 * A linked mesh's source is resolved later, once every skin is read.
 */
export function readGeometry(raw: Record<string, unknown>, kind: CoreGeometry['kind'], where: string, bones: ReadonlySet<string>, slots: ReadonlySet<string>, problems: string[]): CoreGeometry | undefined {
  const before = problems.length;
  switch (kind) {
    case 'region': {
      for (const key of ['x', 'y', 'rotation', 'scaleX', 'scaleY'] as const) if (raw[key] !== undefined && !finite(raw[key])) problems.push(`${where}: ${key} is ${JSON.stringify(raw[key])}, not a finite number`);
      for (const key of ['width', 'height'] as const) if (!finite(raw[key])) problems.push(`${where}: ${key} is ${JSON.stringify(raw[key]) ?? 'absent'}, not a finite number`);
      const hasRect = raw.atlas !== undefined;
      const hasSequence = raw.sequence !== undefined;
      let atlas: ModelAtlasRect | null | undefined;
      let frames: ModelAtlasRect[] | undefined;
      if (hasRect === hasSequence) {
        problems.push(`${where}: the region carries ${hasRect ? 'both an atlas rectangle and a sequence' : 'neither an atlas rectangle nor a sequence'}; the writer states exactly one of the two, and a sequence holds a rectangle per frame (issue #935)`);
      } else if (hasRect) {
        // The model reader checks the fields. Each poser checks the divisors where it uses them.
        atlas = raw.atlas === null ? null : isRecord(raw.atlas) ? (raw.atlas as unknown as ModelAtlasRect) : undefined;
      } else {
        const seq = raw.sequence;
        if (!isRecord(seq)) problems.push(`${where}.sequence is not an object`);
        else {
          const count = seq.count;
          const setup = seq.setup ?? 0;
          if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) problems.push(`${where}.sequence: count is ${JSON.stringify(count)}, not a whole number of at least 1`);
          else if (typeof setup !== 'number' || !Number.isInteger(setup) || setup < 0 || setup >= count) problems.push(`${where}.sequence: setup is ${JSON.stringify(seq.setup)}, not a frame of the ${count}`);
          if (!Array.isArray(seq.atlas) || seq.atlas.length !== count) problems.push(`${where}.sequence: atlas is not a list of ${JSON.stringify(count)} rectangle(s), one per frame`);
          else {
            const rects = seq.atlas.map((r, i) => readRect(r, `${where}.sequence.atlas[${i}]`, problems));
            if (typeof setup === 'number' && Number.isInteger(setup) && setup >= 0 && setup < rects.length) atlas = rects[setup];
            if (rects.every((r) => r !== undefined)) frames = rects as ModelAtlasRect[];
          }
        }
      }
      if (problems.length !== before || atlas === undefined) return undefined;
      const pick = (key: 'x' | 'y' | 'rotation' | 'scaleX' | 'scaleY'): { [k: string]: number } => (raw[key] === undefined ? {} : { [key]: raw[key] as number });
      return {
        kind: 'region',
        region: { ...pick('x'), ...pick('y'), ...pick('rotation'), ...pick('scaleX'), ...pick('scaleY'), width: raw.width as number, height: raw.height as number, atlas, ...(frames === undefined ? {} : { frames }) },
      };
    }
    case 'linkedmesh': {
      for (const key of ['skin', 'slot', 'source'] as const) if (typeof raw[key] !== 'string' || raw[key] === '') problems.push(`${where}: ${key} is ${JSON.stringify(raw[key]) ?? 'absent'}, not a non-empty string`);
      if (typeof raw.slot === 'string' && !slots.has(raw.slot)) problems.push(`${where}: slot "${raw.slot}" is not a slot of this document`);
      if (problems.length !== before) return undefined;
      return { kind: 'linkedmesh', skin: raw.skin as string, slot: raw.slot as string, source: raw.source as string };
    }
    case 'mesh':
    case 'clipping':
    case 'boundingbox':
    case 'path': {
      const vertices = readVertices(raw.vertices, `${where}.vertices`, bones, problems);
      if (kind === 'clipping' && raw.end !== undefined && (typeof raw.end !== 'string' || !slots.has(raw.end))) problems.push(`${where}: end is ${JSON.stringify(raw.end)}, not a slot of this document`);
      if (kind === 'clipping') for (const key of ['inverse', 'convex'] as const) if (raw[key] !== undefined && typeof raw[key] !== 'boolean') problems.push(`${where}: ${key} is ${JSON.stringify(raw[key])}, not a boolean`);
      const mesh = kind === 'mesh' && vertices !== undefined ? readMeshTriangles(raw, vertices, where, problems) : undefined;
      if (vertices === undefined || problems.length !== before) return undefined;
      if (kind === 'mesh') return mesh === undefined ? undefined : { kind, vertices, ...mesh };
      if (kind === 'clipping') return { kind, end: typeof raw.end === 'string' ? raw.end : null, vertices, inverse: raw.inverse === true, convex: raw.convex === true };
      if (kind === 'boundingbox') return { kind, vertices };
      return readPathGeometry(raw, vertices, where, problems);
    }
  }
}

/**
 * A mesh's `uvs` and `triangles`, what the clipper reads besides its vertices
 * (issue #964, `../clipping.ts`): one finite pair per vertex, and whole
 * indices into the vertices in threes — as the writer writes them.
 */
function readMeshTriangles(raw: Record<string, unknown>, vertices: ModelVertices, where: string, problems: string[]): { uvs: number[]; triangles: number[]; hull?: number } | undefined {
  const before = problems.length;
  const count = vertices.weighted ? vertices.bindings.length : vertices.xy.length / 2;
  const uvs = raw.uvs;
  const triangles = raw.triangles;
  if (!Array.isArray(uvs) || !uvs.every(finite) || uvs.length !== 2 * count) problems.push(`${where}.uvs is not ${2 * count} finite numbers, one pair per vertex`);
  if (!Array.isArray(triangles) || triangles.length % 3 !== 0 || !triangles.every((i) => Number.isInteger(i) && i >= 0 && i < count)) problems.push(`${where}.triangles is not a list of whole indices below ${count}, in threes`);
  // The hull's vertex count (issue #966, retained for the raw entry): a whole number no larger than the vertices.
  const hull = raw.hull;
  if (hull !== undefined && !(typeof hull === 'number' && Number.isInteger(hull) && hull >= 0 && hull <= count)) problems.push(`${where}.hull is ${JSON.stringify(hull)}, not a whole number of vertices from 0 to ${count}`);
  return problems.length === before ? { uvs: uvs as number[], triangles: triangles as number[], ...(hull === undefined ? {} : { hull: hull as number }) } : undefined;
}

/**
 * A path attachment's own fields past its vertices (construct 5's second cut,
 * `../constraints_path.ts`): `closed` and `constantSpeed` as the writer states
 * them — absent reads the parser's `false` and `true` (the `pathAttachments`
 * block of a dump of a record stating neither) — and `lengths`, one finite
 * entry per three points, as the writer always writes it (`buildRigPath` in
 * `src/compile.ts`). `vertexCount` must be the vertices' own count and a
 * multiple of 3: the writer refuses any other, and the curve walk reads
 * groups of three.
 */
function readPathGeometry(raw: Record<string, unknown>, vertices: ModelVertices, where: string, problems: string[]): CoreGeometry | undefined {
  const before = problems.length;
  for (const key of ['closed', 'constantSpeed'] as const) if (raw[key] !== undefined && typeof raw[key] !== 'boolean') problems.push(`${where}: ${key} is ${JSON.stringify(raw[key])}, not a boolean`);
  const count = vertices.weighted ? vertices.bindings.length : vertices.xy.length / 2;
  if (raw.vertexCount !== count) problems.push(`${where}: vertexCount is ${JSON.stringify(raw.vertexCount) ?? 'absent'}, and the vertices hold ${count} point(s)`);
  else if (count % 3 !== 0 || count < (raw.closed === true ? 3 : 6)) problems.push(`${where}: vertexCount is ${count}, not a multiple of 3 of at least ${raw.closed === true ? 3 : 6} — the curve walk reads knots and handles in threes`);
  const lengths = raw.lengths;
  if (!Array.isArray(lengths) || !lengths.every(finite)) problems.push(`${where}: lengths is not a list of finite numbers`);
  else if (lengths.length !== count / 3) problems.push(`${where}: lengths has ${lengths.length} entry(ies) where the vertices make ${count / 3}`);
  if (problems.length !== before) return undefined;
  return { kind: 'path', vertices, closed: raw.closed === true, constantSpeed: raw.constantSpeed !== false, lengths: lengths as number[] };
}
