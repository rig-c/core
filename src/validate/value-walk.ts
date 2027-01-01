/**
 * One value the parser read out of a skeleton file, at a path that names it.
 *
 * `bones/hip/setup/rotation`, `skins/default/head/head/regionUVs/12`,
 * `animations/walk/RotateTimeline/bone:hip/key/3/v1`. Numbers stay numbers so
 * that a comparison can state a tolerance; everything else — a blend mode the
 * runtime holds as an enum, an attachment name, a boolean, an absent object —
 * is a string, and is compared exactly.
 */
export interface SkeletonValue {
  /** Stable, name-keyed, and never an index into an emitted array (issue #45). */
  path: string;
  value: number | string;
}

/**
 * Keys the walk below does not read, each with the reason it is not a value the
 * file carries. It is a SKIP list rather than an include list on purpose: the
 * field names come from the parser, so a field spine-core starts reading is
 * compared the day it starts reading it, and the only hand-kept part is the
 * short list of things that are demonstrably not in the file.
 *
 * ⚠️ `id` is the sharp one. `VertexAttachment.id` is a process-wide counter, so
 * two parses in one process disagree about it by construction — and it reaches
 * `DeformTimeline.getPropertyIds()`, which is why the timeline key below is
 * built from the resolved owner rather than from the property ids.
 */
const NOT_A_VALUE_IN_THE_FILE: Record<string, string> = {
  a: 'the derived world matrix',
  b: 'the derived world matrix',
  c: 'the derived world matrix',
  d: 'the derived world matrix',
  world: 'derived by the runtime',
  local: 'derived by the runtime',
  worldX: 'derived by the runtime',
  worldY: 'derived by the runtime',
  region: 'the atlas, which is not the skeleton',
  regions: 'the atlas, which is not the skeleton',
  uvs: 'computed from the region',
  offsets: 'computed from the region',
  tempColor: 'runtime scratch',
  deform: 'runtime scratch on the setup pose',
  id: 'a process-wide counter, not a value in the file',
  index: 'the array position this walk already iterates by name',
  timelineIds: 'derived from the timelines',
  timelineSlots: 'derived from the skin',
  propertyIds: 'carries an attachment id, which is a counter (see above)',
};

/**
 * The keys above that ARE a value the file carries on these owners, by the
 * owner's class name (issue #1084).
 *
 * The skip list is keyed by field name alone, and four of its names are also
 * the name of a field the parser reads off the file on a different class. Each
 * owner below was found by walking the parsed form of the twelve editor exports
 * and the seven gallery builds for every class carrying a key the list names,
 * and each field was planted and posed before it was let back in:
 *
 * - `a`, `b` — a `Color`'s alpha and blue channels, which share their names with
 *   two entries of a bone's world matrix. Every slot colour, dark colour, bone
 *   colour and attachment colour lost half its channels to that: a slot's alpha
 *   `ff` → `80` moved no value at all, and posed, it changes every slot row.
 * - `local` — a slider's `local` flag, which shares its name with a bone pose's
 *   derived `local`. Flipped on `gallery/look`'s `yaw`, it moves the posed bones.
 * - `offsets` — a transform constraint's six offsets (`rotation`, `x`, `y`,
 *   `scaleX`, `scaleY`, `shearY` in the file), which share their name with a
 *   sequence's region offsets. A `y` offset moved on `6-arcs-pro`'s `tail`
 *   moved no value and moves the posed bones.
 *
 * A fifth entry, `properties` (*derived from the constraint*), is gone rather
 * than excepted: the one class measured carrying it is the transform constraint,
 * where it is the file's from/to map, so the reason was not true of anything.
 *
 * ⚠️ An exception rather than a rewrite of the list: the list's design — a
 * field the parser starts reading is compared the day it starts — is right,
 * and what was wrong was that a name stood for every class carrying it.
 */
const VALUE_ON_THESE_OWNERS: Record<string, readonly string[]> = {
  a: ['Color'],
  b: ['Color'],
  local: ['SliderData'],
  offsets: ['TransformConstraintData'],
};

/** Whether the walk leaves `key` out on an object of class `owner`. */
export function notAValue(owner: string, key: string): boolean {
  return Object.hasOwn(NOT_A_VALUE_IN_THE_FILE, key) && !(VALUE_ON_THESE_OWNERS[key] ?? []).includes(owner);
}

/**
 * The class an object was parsed into when that class is one of several sharing
 * a shape — it extends another class — or `null`.
 *
 * Reflection reads fields, and two classes with the same fields are the same
 * object to it: a slider reading `rotate` holds a `FromRotate` and one reading
 * `x` a `FromX`, both `{ offset, to }`, so moving a slider to another property
 * moved no value (issue #1084). Measured over the parsed corpus, the only
 * unnamed objects the walk expands whose class extends another are the
 * transform and slider property classes (`From*`, `To*`); a pose, a colour and a
 * sequence are classes of their own, so this adds nothing under them.
 */
function sharedShapeKind(obj: object): string | null {
  const proto = Object.getPrototypeOf(obj) as object | null;
  if (proto === null || proto === Object.prototype) return null;
  const parent = Object.getPrototypeOf(proto) as object | null;
  if (parent === null || parent === Object.prototype) return null;
  return (obj.constructor as { name?: string } | undefined)?.name ?? null;
}

/** How deep a chain of unnamed objects may go before the walk says so and stops. */
const VALUE_WALK_DEPTH = 10;

/**
 * Reflection over the parsed form: numbers and strings as they are, arrays by
 * index, objects by their own keys in **sorted** order, and any nested object
 * that carries a `name` by that name rather than by expansion — which is what
 * makes a cross-reference (`parent`, `boneData`, `endSlot`, a constraint's
 * `bones`) a name and terminates every cycle the runtime's back-references
 * would otherwise walk forever.
 *
 * Sorted rather than insertion-ordered because `A18_DETERMINISTIC_EMIT`'s rule
 * applies here too: nothing whose order is the runtime's business may decide
 * what this function emits.
 */
export function pushValue(value: unknown, path: string, out: SkeletonValue[], depth: number): void {
  if (value === null || value === undefined) {
    out.push({ path, value: '(none)' });
    return;
  }
  if (typeof value === 'number' || typeof value === 'string') {
    out.push({ path, value });
    return;
  }
  if (typeof value === 'boolean') {
    out.push({ path, value: value ? 'true' : 'false' });
    return;
  }
  if (typeof value === 'function') return;
  if (ArrayBuffer.isView(value) || Array.isArray(value)) {
    const list = value as ArrayLike<unknown>;
    // A list whose every entry is an unnamed object of its own shared-shape
    // class — a transform's `properties` and each one's `to` — is keyed by those
    // classes rather than by position: the file writes them as an object keyed
    // by property name, any writer may key it in its own order, and the
    // parser's list follows that order. By position, the same map written
    // backwards would read as every property moved (issue #1084).
    const kinds: string[] = [];
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      const kind =
        typeof entry === 'object' && entry !== null && typeof (entry as Record<string, unknown>).name !== 'string'
          ? sharedShapeKind(entry)
          : null;
      if (kind === null || kinds.includes(kind)) break;
      kinds.push(kind);
    }
    const byKind = list.length > 0 && kinds.length === list.length;
    for (let i = 0; i < list.length; i++) pushValue(list[i], `${path}/${byKind ? kinds[i] : i}`, out, depth + 1);
    return;
  }
  if (typeof value !== 'object') return;
  const obj = value as Record<string, unknown>;
  if (depth > 0 && typeof obj.name === 'string') {
    out.push({ path, value: obj.name });
    return;
  }
  if (depth > VALUE_WALK_DEPTH) {
    out.push({ path, value: '(deeper than the walk goes)' });
    return;
  }
  const owner = (obj.constructor as { name?: string } | undefined)?.name ?? '';
  // The class, where it is the one thing the fields cannot say — see `sharedShapeKind`.
  const kind = depth > 0 ? sharedShapeKind(obj) : null;
  if (kind !== null) out.push({ path: `${path}/kind`, value: kind });
  for (const key of Object.keys(obj).sort()) {
    if (notAValue(owner, key)) continue;
    pushValue(obj[key], `${path}/${key}`, out, depth + 1);
  }
}
