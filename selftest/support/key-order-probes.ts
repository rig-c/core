import {
  VertexAttachment,
  Sequence,
  type SkeletonData,
  SkeletonJson,
  AtlasAttachmentLoader,
  TextureAtlas,
} from '@esotericsoftware/spine-core';
import type { OmissionBuild } from './omission-builds.ts';
import {
  type KeyOrderTable,
  forEachKindedObject,
  type ParserReadingSite,
  type ParserDefaultTable,
  parserReading,
} from '../../src/keyorder.ts';
import { float32Step } from '../../src/timelines.ts';

/**
 * What `table` says about one skeleton's objects: every object of a kind with a
 * row whose keys are not in that row's order, and how many objects of each kind
 * were read. `ordered` counts the objects carrying two or more keys their row
 * orders — an object with one listed key cannot be out of order, so a reading
 * over only those would be vacuous and says so through the caller's floor.
 */
function keyOrderReading(
  skeleton: unknown,
  table: KeyOrderTable,
): { faults: string[]; named: Map<string, number>; ordered: number; orderedByKind: Map<string, number> } {
  const faults: string[] = [];
  const named = new Map<string, number>();
  const orderedByKind = new Map<string, number>();
  let ordered = 0;
  forEachKindedObject(skeleton, (kind, object, path) => {
    const row = table[kind];
    if (row === undefined) return;
    named.set(kind, (named.get(kind) ?? 0) + 1);
    const listed = Object.keys(object).filter((key) => row.includes(key));
    if (listed.length < 2) return;
    ordered++;
    orderedByKind.set(kind, (orderedByKind.get(kind) ?? 0) + 1);
    const want = row.filter((key) => listed.includes(key));
    if (listed.join('\u0000') !== want.join('\u0000')) faults.push(`${path}: ${kind} keys ${listed.join(', ')} — its row orders them ${want.join(', ')}`);
  });
  return { faults, named, ordered, orderedByKind };
}

/**
 * Everything `SkeletonJson` loads from a skeleton, as one text: every own
 * field of the `SkeletonData` it returns, recursively and sorted by name, with
 * an object met a second time written as the path it was first met at.
 *
 * ⭐ **Whole, and that is the point of it.** `skeletonValues` is the value walk
 * `diff` gates on, and it is built for pairing two files, so it skips what a
 * pairing cannot use — a field named `local` (for "derived by the runtime"),
 * which is also a slider's own setting, and every value under a named object.
 * Measured while this was written: deleting a fixture slot's `color:
 * "ffffff00"` and a slider's `local: true` left it unchanged, so a reading of
 * defaults through it would have called both defaults. This reads everything.
 *
 * ⚠️ The two process-wide counters — `VertexAttachment.nextID` and
 * `Sequence._nextID` — are started at 0 for the parse and put back after it, so
 * one text always loads as one form (two parses of a build otherwise differ in
 * 13 fields, all of them ids). The loaded data is thrown away, so no id it took
 * can meet a live one.
 */
function loadedSkeletonForm(skeletonText: string, atlasText: string): string {
  const vertices = VertexAttachment as unknown as { nextID: number };
  const series = Sequence as unknown as { _nextID: number };
  const saved = [vertices.nextID, series._nextID];
  vertices.nextID = 0;
  series._nextID = 0;
  let data: SkeletonData;
  try {
    data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(JSON.parse(skeletonText));
  } catch (err) {
    return `(the parser threw: ${(err as Error).message})`;
  } finally {
    [vertices.nextID, series._nextID] = saved;
  }
  const seen = new Map<object, string>();
  const lines: string[] = [];
  const walk = (value: unknown, path: string): void => {
    if (typeof value === 'function') return;
    if (value === null || typeof value !== 'object') {
      lines.push(`${path}=${typeof value === 'number' ? (Object.is(value, -0) ? '-0' : String(value)) : String(JSON.stringify(value))}`);
      return;
    }
    const at = seen.get(value);
    if (at !== undefined) {
      lines.push(`${path}->${at}`);
      return;
    }
    seen.set(value, path);
    if (ArrayBuffer.isView(value) || Array.isArray(value)) {
      const list = value as unknown as ArrayLike<unknown>;
      lines.push(`${path}#${list.length}`);
      for (let i = 0; i < list.length; i++) walk(list[i], `${path}[${i}]`);
      return;
    }
    if (value instanceof Map) {
      for (const [key, entry] of value) walk(entry, `${path}{${String(key)}}`);
      return;
    }
    lines.push(`${path}:${value.constructor?.name ?? 'Object'}`);
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record).sort()) walk(record[key], `${path}.${key}`);
  };
  walk(data, '');
  return lines.join('\n');
}

/** The object of `skeleton` at a kinded `path`, as `forEachKindedObject` names it; null where there is none. */
function kindedObjectAt(skeleton: unknown, path: string): Record<string, unknown> | null {
  let found: Record<string, unknown> | null = null;
  forEachKindedObject(skeleton, (_kind, object, at) => {
    if (found === null && at === path) found = object;
  });
  return found;
}

/** The parser-reading site of the object at `path`: it, and the timeline's key before it. */
function readingSiteAt(skeleton: unknown, path: string, object: Record<string, unknown>): ParserReadingSite {
  return {
    object,
    previous: () => {
      const m = /\[(\d+)\]$/.exec(path);
      if (m === null || m[1] === '0') return null;
      const at = `${path.slice(0, m.index)}[${Number(m[1]) - 1}]`;
      const before = kindedObjectAt(skeleton, at);
      return before === null ? null : readingSiteAt(skeleton, at, before);
    },
  };
}

/** A value one step off `value`: the next float32 up, the other boolean, another string, a name for a null. */
function offByOneStep(value: unknown): unknown {
  if (typeof value === 'number') return value === 0 ? 2 ** -149 : value + float32Step(value);
  if (typeof value === 'boolean') return !value;
  if (typeof value === 'string') return /^[0-9a-f]{8}$/.test(value) ? `${value.slice(0, 7)}${value[7] === 'f' ? 'e' : 'f'}` : `${value}x`;
  return 'x';
}

/**
 * Each row field of `table`, held to the parser on the builds: on the first
 * object of its kind that READS the field — some other value loads differently
 * from absent — the row's value must load exactly as absent. A row no object
 * reads is unreached here, which is not a pass; `names` narrows the rows asked.
 */
function parserDefaultRowsHeld(
  builds: readonly OmissionBuild[],
  table: ParserDefaultTable,
  names?: readonly string[],
): { verified: Map<string, string>; contradicted: string[]; unreached: string[]; total: number } {
  const verified = new Map<string, string>();
  const contradicted: string[] = [];
  const unreached: string[] = [];
  const rows = Object.entries(table)
    .flatMap(([kind, row]) => Object.keys(row).map((field) => `${kind}\u0000${field}`))
    .filter((name) => names === undefined || names.includes(name));
  const pathsOf = new Map<OmissionBuild, Map<string, string[]>>();
  const kindPaths = (build: OmissionBuild): Map<string, string[]> => {
    let held = pathsOf.get(build);
    if (held === undefined) {
      held = new Map();
      const into = held;
      forEachKindedObject(JSON.parse(build.skeletonText), (kind, _object, path) => into.set(kind, [...(into.get(kind) ?? []), path]));
      pathsOf.set(build, held);
    }
    return held;
  };
  /** The build with the object at `path` edited, loaded. */
  const loadedWith = (build: OmissionBuild, path: string, edit: (object: Record<string, unknown>, skeleton: unknown) => void): string => {
    const skeleton = JSON.parse(build.skeletonText) as Record<string, unknown>;
    const object = kindedObjectAt(skeleton, path);
    if (object !== null) edit(object, skeleton);
    return loadedSkeletonForm(JSON.stringify(skeleton), build.atlasText);
  };
  /** Every value a field of a kind takes in the builds — the other spellings a read test can try. */
  const observed = new Map<string, unknown[]>();
  for (const build of builds) {
    forEachKindedObject(JSON.parse(build.skeletonText), (kind, object) => {
      for (const [field, value] of Object.entries(object)) {
        if (value !== null && typeof value === 'object') continue;
        const seen = observed.get(`${kind}\u0000${field}`) ?? [];
        if (!seen.some((v) => Object.is(v, value))) seen.push(value);
        observed.set(`${kind}\u0000${field}`, seen);
      }
    });
  }
  for (const name of rows) {
    const [kind, field] = name.split('\u0000');
    const row = table[kind];
    let decided = false;
    for (const build of builds) {
      for (const path of kindPaths(build).get(kind) ?? []) {
        let value: unknown;
        const absent = loadedWith(build, path, (object, skeleton) => {
          delete object[field];
          value = parserReading(row, readingSiteAt(skeleton, path, object), field);
        });
        if (value === undefined) continue;
        // Whether this object READS the field: some other value has to load
        // differently from the key left out. One float32 step first; a whole
        // step where the parser truncates (an index, a count); then every
        // other value the field takes in these files, which is how an enum —
        // where an unknown spelling reads as the default — is told apart.
        const others = [
          offByOneStep(value),
          ...(typeof value === 'number' ? [value + 1] : []),
          ...(observed.get(name) ?? []).filter((v) => !Object.is(v, value)),
        ];
        const reads = others.some((other) => loadedWith(build, path, (object) => (object[field] = other)) !== absent);
        if (!reads) continue;
        const stated = loadedWith(build, path, (object) => (object[field] = value));
        if (stated === absent) verified.set(name, `${build.label}${path}`);
        else {
          contradicted.push(
            `${kind}.${field}: the row reads an absent key as ${JSON.stringify(value)}, and ${build.label}${path} ` +
              'loads differently with that value written than with the key left out',
          );
        }
        decided = true;
        break;
      }
      if (decided) break;
    }
    if (!decided) unreached.push(`${kind}.${field}`);
  }
  return { verified, contradicted, unreached, total: rows.length };
}

export { keyOrderReading, loadedSkeletonForm, readingSiteAt, offByOneStep, parserDefaultRowsHeld };
