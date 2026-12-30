import {
  ORACLE_PHASES, ORACLE_PHYSICS, OracleInputError,
  type OracleDocument, type OracleDocumentPose, type OraclePhysicsRow, type OraclePathRow, type OraclePathAttachmentRow,
} from './document.ts';

// The block reader establishes presence first. Check the contents before the
// comparator indexes a row, coerces a value to a number or keys a map by name.
type Check = (value: unknown) => boolean;

const text: Check = (x) => typeof x === 'string';
const flag: Check = (x) => x === 0 || x === 1;
const bool: Check = (x) => typeof x === 'boolean';
const nullableText: Check = (x) => x === null || text(x);
const num: Check = (x) => x === null || Number.isFinite(x);
const vector = (cell: Check, stride = 1): Check => (x) => {
  if (!Array.isArray(x) || x.length % stride !== 0) return false;
  for (const value of x) if (!cell(value)) return false;
  return true;
};
const tuple = (...cells: Check[]): Check => (x) =>
  Array.isArray(x) && x.length === cells.length && cells.every((check, i) => check(x[i]));
const pair = tuple(text, text);
const coordinates = vector(num, 2);
const dark = tuple(num, num, num);
const bone = tuple(text, num, num, num, num, num, num, flag, nullableText);
const slot = tuple(text, nullableText, num, num, num, num, (x) => x === null || dark(x), nullableText, nullableText);
const attachment = tuple(text, text, (x) => x === 'region' || x === 'mesh', coordinates);
const clip = tuple(text, text, nullableText, coordinates);
const clipped = tuple(text, text, flag, coordinates, coordinates, vector(Number.isInteger, 3));
const uv = tuple(text, text, text, coordinates);
const event = tuple(text, num, Number.isFinite, num, nullableText);

function record(fields: Record<string, Check>): Check {
  const entries = Object.entries(fields);
  return (x) => typeof x === 'object' && x !== null && !Array.isArray(x)
    && entries.every(([key, check]) => check((x as Record<string, unknown>)[key]));
}

const physics = record({
  name: text, bone: text, x: num, y: num, rotate: num, scaleX: num, shearX: num, limit: num, step: num,
  inertia: num, strength: num, damping: num, massInverse: num, wind: num, gravity: num, mix: num,
  inertiaGlobal: bool, strengthGlobal: bool, dampingGlobal: bool, massGlobal: bool, windGlobal: bool,
  gravityGlobal: bool, mixGlobal: bool, skinRequired: bool, scaleYMode: text,
} satisfies Record<keyof OraclePhysicsRow, Check>);
const path = record({
  name: text, slot: text, bones: vector(text), positionMode: text, spacingMode: text, rotateMode: text,
  offsetRotation: num, position: num, spacing: num, mixRotate: num, mixX: num, mixY: num,
} satisfies Record<keyof OraclePathRow, Check>);
const pathAttachment = record({
  skin: text, slot: text, placeholder: text, closed: bool, constantSpeed: bool, lengths: vector(num),
} satisfies Record<keyof OraclePathAttachmentRow, Check>);

function rows<T>(where: string, values: T[] | null, check: Check, key?: (value: T) => string): void {
  if (values === null) return;
  const seen = new Set<string>();
  for (const [i, value] of values.entries()) {
    if (!check(value)) throw new OracleInputError(`${where}[${i}]: malformed row`);
    if (key === undefined) continue;
    const name = key(value);
    if (seen.has(name)) throw new OracleInputError(`${where}[${i}]: duplicate ${JSON.stringify(name)}`);
    seen.add(name);
  }
}

function poseRows(where: string, pose: OracleDocumentPose): void {
  rows(`${where}.bones`, pose.bones, bone, (x) => x[0]);
  rows(`${where}.slots`, pose.slots, slot, (x) => x[0]);
  rows(`${where}.drawOrder`, pose.drawOrder, text, (x) => x);
  rows(`${where}.attachments`, pose.attachments, attachment, (x) => x[0]);
  rows(`${where}.clips`, pose.clips, clip, (x) => x[0]);
  rows(`${where}.clipped`, pose.clipped, (x) => clipped(x) && Array.isArray(x) && x[3].length === x[4].length, (x) => x[0]);
  rows(`${where}.uvs`, pose.uvs, uv, (x) => x[0]);
}

export function checkRows(doc: OracleDocument, where: string): void {
  if (!text(doc.dumper)) throw new OracleInputError(`${where}: dumper is not a string`);
  if (!nullableText(doc.source.spine) || !nullableText(doc.source.hash)) throw new OracleInputError(`${where}: malformed source`);
  const { phase, samples, physics: mode, skin, dt } = doc.options;
  if (!ORACLE_PHASES.includes(phase) || !Number.isSafeInteger(samples) || samples < 1 || !text(skin)
      || !ORACLE_PHYSICS.includes(mode) || (mode === 'none' ? dt !== null : dt === null || !Number.isFinite(dt) || dt <= 0)) {
    throw new OracleInputError(`${where}: malformed options ${JSON.stringify(doc.options)}`);
  }
  rows(`${where}: bones`, doc.bones, text, (x) => x);
  rows(`${where}: slots`, doc.slots, pair, (x) => x[0]);
  rows(`${where}: skins`, doc.skins, text, (x) => x);
  rows(`${where}: constraints`, doc.constraints, pair);
  rows(`${where}: physics`, doc.physics, physics, (x) => x.name);
  rows(`${where}: paths`, doc.paths, path, (x) => x.name);
  rows(`${where}: pathAttachments`, doc.pathAttachments, pathAttachment, (x) => JSON.stringify([x.skin, x.slot, x.placeholder]));
  poseRows(`${where}: setup`, doc.setup);
  const names = new Set<string>();
  for (const [i, anim] of (doc.animations ?? []).entries()) {
    const at = `${where}: animations[${i}]`;
    if (!text(anim?.name) || !num(anim.duration) || !Array.isArray(anim.samples)) throw new OracleInputError(`${at}: malformed animation`);
    if (names.has(anim.name)) throw new OracleInputError(`${at}: duplicate animation ${JSON.stringify(anim.name)}`);
    names.add(anim.name);
    if (anim.samples.length !== samples) throw new OracleInputError(`${at}: ${anim.samples.length} samples, options specify ${samples}`);
    for (const [j, sample] of anim.samples.entries()) {
      const point = `${at}.samples[${j}]`;
      if (!num(sample?.t)) throw new OracleInputError(`${point}: malformed sample time`);
      rows(`${point}.events`, sample.events, event);
      poseRows(point, sample);
    }
  }
}
