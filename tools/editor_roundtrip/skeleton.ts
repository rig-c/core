import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arrayAt, FieldError, isRecord, jsonKind, recordAt, stringAt } from './fields.ts';

/** The skins a skeleton file declares, in the order the file lists them. */
export function skinsDeclaredBy(path: string): string[] {
  return skinDeclarations(readSkeletonForSummary(path), path).map(({ name }) => name);
}

export function skinDeclarations(skeleton: Record<string, unknown>, path: string) {
  const seen = new Set<string>();
  return (skeleton.skins === undefined ? [] : arrayAt(skeleton.skins, `${path}: skins`)).map((raw, index) => {
    const at = `${path}: skins[${index}]`;
    const skin = recordAt(raw, at);
    const name = typeof skin.name === 'string' && skin.name !== '' ? skin.name : '(unnamed)';
    if (seen.has(name)) throw new FieldError(`${at}.name repeats skin ${JSON.stringify(name)}`);
    seen.add(name);
    return { skin, name, at };
  });
}

/** The shape of a skeleton file, for the field-by-field comparison. */
export interface Shape {
  spine: string;
  bones: number;
  slots: number;
  attachments: number;
  constraints: Record<string, number>;
  animations: string[];
  timelineKinds: string[];
  images: string | null;
}

/** How many constraints of each `type`, read out of 4.3's single array. */
function constraintsByType(list: readonly unknown[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const c of list) {
    const type = isRecord(c) && typeof c.type === 'string' && c.type !== '' ? c.type : '(no type)';
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  return Object.fromEntries(counts);
}

export function shapeOf(path: string): Shape {
  return skeletonFacts(readSkeletonForSummary(path), path).shape;
}

export function skeletonFacts(d: Record<string, unknown>, path: string): { shape: Shape; skins: string[] } {
  const head = d.skeleton === undefined ? {} : recordAt(d.skeleton, `${path}: skeleton`);
  const animations = d.animations === undefined ? {} : recordAt(d.animations, `${path}: animations`);
  const kinds = new Set<string>();
  for (const [name, anim] of Object.entries(animations)) {
    for (const kind of Object.keys(recordAt(anim, `${path}: animations[${JSON.stringify(name)}]`))) kinds.add(kind);
  }
  const skins = skinDeclarations(d, path);
  let attachments = 0;
  for (const { skin, at } of skins) {
    if (skin.attachments === undefined) continue;
    for (const [slot, entries] of Object.entries(recordAt(skin.attachments, `${at}.attachments`))) {
      attachments += Object.keys(recordAt(entries, `${at}.attachments[${JSON.stringify(slot)}]`)).length;
    }
  }
  return {
    skins: skins.map(({ name }) => name),
    shape: {
      spine: head.spine == null ? '(none)' : stringAt(head.spine, `${path}: skeleton.spine`),
      bones: d.bones === undefined ? 0 : arrayAt(d.bones, `${path}: bones`).length,
      slots: d.slots === undefined ? 0 : arrayAt(d.slots, `${path}: slots`).length,
      attachments,
      constraints: constraintsByType(d.constraints === undefined ? [] : arrayAt(d.constraints, `${path}: constraints`)),
      animations: Object.keys(animations).sort(),
      timelineKinds: [...kinds].sort(),
      images: head.images == null ? null : stringAt(head.images, `${path}: skeleton.images`),
    },
  };
}

/** The rows where the two shapes disagree — what the editor rewrote. */
export function shapeDiff(before: Shape, after: Shape): string[] {
  const rows: string[] = [];
  const cmp = (field: string, a: unknown, b: unknown): void => {
    const x = JSON.stringify(a);
    const y = JSON.stringify(b);
    if (x !== y) rows.push(`${field}: build ${x} -> export ${y}`);
  };
  cmp('skeleton.spine', before.spine, after.spine);
  cmp('skeleton.images', before.images, after.images);
  cmp('bones', before.bones, after.bones);
  cmp('slots', before.slots, after.slots);
  cmp('attachments', before.attachments, after.attachments);
  for (const k of [...new Set([...Object.keys(before.constraints), ...Object.keys(after.constraints)])].sort()) {
    const a = Object.hasOwn(before.constraints, k) ? before.constraints[k] : 0;
    const b = Object.hasOwn(after.constraints, k) ? after.constraints[k] : 0;
    cmp(`${k} constraints`, a, b);
  }
  cmp('animations', before.animations, after.animations);
  cmp('timeline kinds', before.timelineKinds, after.timelineKinds);
  return rows;
}

/** The build's `skeleton.json`, read and parsed once, or the refusal sentence (issue #1090). */
export function readBuildSkeleton(source: string): { skeleton: Record<string, unknown> } | { refusal: string } {
  return readSkeletonObject(
    source,
    "the build's skeleton.json",
    'The round trip imports that file into the editor, so it has to be one skeleton JSON object — `skeleton`, ' +
      '`bones`, `slots`, … — which is what `rigc build` writes there.',
  );
}

/** One skeleton file read and parsed with its raw bytes, or a refusal sentence (issue #1107). */
export function readSkeletonObject(
  path: string,
  what: string,
  required: string,
): { skeleton: Record<string, unknown>; bytes: Buffer } | { refusal: string } {
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EISDIR') return { refusal: `${what} at ${path} is a directory, not a file. ${required}` };
    return { refusal: `${what} at ${path} could not be read (${code ?? String(err)}). ${required}` };
  }
  const text = bytes.toString('utf8');
  if (text.trim() === '') {
    return { refusal: `${what} at ${path} is empty (${text.length} byte(s), no JSON value in them). ${required}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const said = err instanceof Error ? err.message : String(err);
    return { refusal: `${what} at ${path} is not JSON — the parser stopped with "${said}". ${required}` };
  }
  if (!isRecord(parsed)) {
    return { refusal: `${what} at ${path} is JSON, but it holds ${jsonKind(parsed)} rather than an object. ${required}` };
  }
  return { skeleton: parsed, bytes };
}

export function readSkeletonForSummary(path: string): Record<string, unknown> {
  const read = readSkeletonObject(path, 'the skeleton file', 'The summary needs one skeleton JSON object.');
  if ('refusal' in read) throw new FieldError(read.refusal);
  return read.skeleton;
}

/** The build's atlas files, read once before step 1 in deterministic sorted order (issue #1107). */
export function readBuildAtlas(build: string): { pageNames: string[] } | { refusal: string } {
  const atlases = readdirSync(build).filter((f) => f.endsWith('.atlas')).sort();
  if (atlases.length === 0) return { refusal: `no .atlas in the build directory ${build}` };
  const required =
    'Step 3 copies the build\'s atlas and pages beside the export so the export can be loaded and measured, so ' +
    'every `.atlas` there has to be a file — the one `rigc build` writes.';
  let first: string | null = null;
  for (const name of atlases) {
    const path = join(build, name);
    try {
      const text = readFileSync(path, 'utf8');
      if (first === null) first = text;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EISDIR') return { refusal: `the build's atlas at ${path} is a directory, not a file. ${required}` };
      return { refusal: `the build's atlas at ${path} could not be read (${code ?? String(err)}). ${required}` };
    }
  }
  const pageNames = (first ?? '')
    .split('\n')
    .filter((line) => /\.(png|jpg|jpeg)\s*$/i.test(line.trim()) && !line.startsWith(' ') && !line.startsWith('\t'))
    .map((line) => line.trim());
  return { pageNames };
}

/** Validate the skeleton fields the `skeleton.images` probe dereferences (issue #1090). */
export function imagesProbeFault(skeleton: Record<string, unknown>): string | null {
  const head = skeleton.skeleton;
  if (!isRecord(head)) return null;
  const images = head.images;
  if (images === undefined) return null;
  if (typeof images !== 'string') return `\`skeleton.images\` holds ${jsonKind(images)}, not a path string`;
  if (images === '') return null;
  const skins = skeleton.skins;
  if (skins === undefined) return null;
  if (!Array.isArray(skins)) return `\`skins\` holds ${jsonKind(skins)}, not an array`;
  for (let i = 0; i < skins.length; i++) {
    const skin: unknown = skins[i];
    if (!isRecord(skin)) return `\`skins[${i}]\` holds ${jsonKind(skin)}, not an object`;
    const attachments = skin.attachments;
    if (attachments === undefined) continue;
    if (!isRecord(attachments)) return `\`skins[${i}].attachments\` holds ${jsonKind(attachments)}, not an object`;
    for (const [slot, entries] of Object.entries(attachments)) {
      if (!isRecord(entries)) return `\`skins[${i}].attachments.${slot}\` holds ${jsonKind(entries)}, not an object`;
      for (const [placeholder, att] of Object.entries(entries)) {
        if (!isRecord(att)) {
          return `\`skins[${i}].attachments.${slot}.${placeholder}\` holds ${jsonKind(att)}, not an object`;
        }
      }
    }
  }
  return null;
}
