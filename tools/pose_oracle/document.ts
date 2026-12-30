export const ORACLE_SPEC = 'pose-oracle/4';

/**
 * The raw document's spec (issue #966): `pose-oracle/N`'s shape, field for
 * field, with every number the double as computed (`rawNumber`) instead of on
 * the grid — derived from `ORACLE_SPEC`, so a field added there moves both.
 * A reader of the rounded spec refuses it by name rather than comparing full
 * doubles on the grid, and `compare` compares two raw documents in ulps at
 * tolerance 0 and refuses a raw document against a rounded one.
 */
export const ORACLE_RAW_SPEC = ORACLE_SPEC.replace('pose-oracle/', 'pose-oracle-raw/');

export const ORACLE_DUMPER = 'spine-core 4.3.13';
export const ORACLE_PHASES = ['grid', 'off', 'irr', 'dense'] as const;
export type OraclePhase = (typeof ORACLE_PHASES)[number];
export const ORACLE_PHYSICS = ['none', 'step'] as const;
export type OraclePhysics = (typeof ORACLE_PHYSICS)[number];

/** The rounding grid: six decimals. */
export const ORACLE_GRID = 1e6;
/** The ill-conditioned bound on `|det|`, the prototype's `EPS_DET`. */
export const ORACLE_EPS_DET = 1e-6;
export const ORACLE_DEFAULT_SAMPLES = 9;
export const ORACLE_DEFAULT_DT = '1/60';
export const ORACLE_DEFAULT_TOL = 1e-6;

/** A refusal about an input — the command exits 2 on it. */
export class OracleInputError extends Error {}

export type Num = number | null;
export type BoneRow = [string, Num, Num, Num, Num, Num, Num, 0 | 1, string | null];
export type SlotRow = [string, string | null, Num, Num, Num, Num, [Num, Num, Num] | null, string | null, string | null];
export type AttachmentRow = [string, string, 'region' | 'mesh', Num[]];
export type ClipRow = [string, string, string | null, Num[]];
export type ClippedRow = [string, string, 0 | 1, Num[], Num[], number[]];
/** One row of `uvs` (issue #967): `[slot, attachment, page, uvs]`. */
export type UvRow = [string, string, string, Num[]];
export type EventRow = [string, Num, number, Num, string | null];

export interface OraclePose {
  bones: BoneRow[];
  slots: SlotRow[];
  drawOrder: string[];
  attachments: AttachmentRow[];
  clips: ClipRow[];
  clipped: ClippedRow[];
  uvs: UvRow[];
}

export interface OracleSample extends OraclePose {
  t: Num;
  events: EventRow[];
}

export interface OracleAnimation {
  name: string;
  duration: Num;
  samples: OracleSample[];
}

/** A sample in which a block may be absent (`null` in every sample, and named in `absent`). */
export interface OracleDocumentSample {
  t: Num;
  events: EventRow[] | null;
  bones: BoneRow[] | null;
  slots: SlotRow[] | null;
  drawOrder: string[] | null;
  attachments: AttachmentRow[] | null;
  clips: ClipRow[] | null;
  clipped: ClippedRow[] | null;
  uvs: UvRow[] | null;
}

export interface OracleDocumentAnimation {
  name: string;
  duration: Num;
  samples: OracleDocumentSample[];
}

export interface OracleOptions {
  phase: OraclePhase;
  samples: number;
  skin: string;
  physics: OraclePhysics;
  dt: number | null;
  /** `dump --raw` (issue #966): every number unrounded and the spec `ORACLE_RAW_SPEC`. Not written into the document's `options`: the spec says it. */
  raw?: boolean;
  /** The `unposed` command's in-memory reading (issue #979): every number the double as computed with its sign of zero kept (`signedNumber`). Never written: JSON spells `-0` as `0`. */
  signed?: boolean;
  /** The `unposed` command's second runtime reading (issue #979): under `--physics none`, every sample posed on a skeleton of its own rather than on the one before it. Never written. */
  fresh?: boolean;
}

export interface OraclePhysicsRow {
  name: string;
  bone: string;
  x: Num;
  y: Num;
  rotate: Num;
  scaleX: Num;
  shearX: Num;
  limit: Num;
  step: Num;
  inertia: Num;
  strength: Num;
  damping: Num;
  massInverse: Num;
  wind: Num;
  gravity: Num;
  mix: Num;
  inertiaGlobal: boolean;
  strengthGlobal: boolean;
  dampingGlobal: boolean;
  massGlobal: boolean;
  windGlobal: boolean;
  gravityGlobal: boolean;
  mixGlobal: boolean;
  skinRequired: boolean;
  scaleYMode: string;
}

export interface OraclePathRow {
  name: string;
  slot: string;
  bones: string[];
  positionMode: string;
  spacingMode: string;
  rotateMode: string;
  offsetRotation: Num;
  position: Num;
  spacing: Num;
  mixRotate: Num;
  mixX: Num;
  mixY: Num;
}

export interface OraclePathAttachmentRow {
  skin: string;
  slot: string;
  placeholder: string;
  closed: boolean;
  constantSpeed: boolean;
  lengths: Num[];
}

export interface OracleDump {
  spec: string;
  dumper: string;
  source: { spine: string | null; hash: string | null };
  options: OracleOptions;
  bones: string[];
  slots: Array<[string, string]>;
  skins: string[];
  constraints: Array<[string, string]>;
  physics: OraclePhysicsRow[];
  paths: OraclePathRow[];
  pathAttachments: OraclePathAttachmentRow[];
  setup: OraclePose;
  animations: OracleAnimation[];
}

/**
 * Every block a document may leave absent (`null`), by the name `compare` and
 * a SKIP line use: the top-level lists, then the setup pose's own, then
 * `animations` — the document's key order.
 */
export const ORACLE_BLOCKS = [
  'bones', 'slots', 'skins', 'constraints', 'physics', 'paths', 'pathAttachments',
  'setup.bones', 'setup.slots', 'setup.drawOrder', 'setup.attachments', 'setup.clips', 'setup.clipped', 'setup.uvs', 'animations',
  'animations.bones', 'animations.slots', 'animations.drawOrder', 'animations.attachments', 'animations.clips', 'animations.clipped', 'animations.uvs', 'animations.events',
] as const;
export type OracleBlock = (typeof ORACLE_BLOCKS)[number];

/** The blocks a sample carries, by their block names: absent from a document means `null` in every one of its samples. */
export const SAMPLE_BLOCKS = ['animations.bones', 'animations.slots', 'animations.drawOrder', 'animations.attachments', 'animations.clips', 'animations.clipped', 'animations.uvs', 'animations.events'] as const;
export type SampleBlock = (typeof SAMPLE_BLOCKS)[number];
export const sampleField = (block: SampleBlock): 'bones' | 'slots' | 'drawOrder' | 'attachments' | 'clips' | 'clipped' | 'uvs' | 'events' =>
  block.slice('animations.'.length) as 'bones' | 'slots' | 'drawOrder' | 'attachments' | 'clips' | 'clipped' | 'uvs' | 'events';

/** A setup pose in which a block may be absent. */
export interface OracleDocumentPose {
  bones: BoneRow[] | null;
  slots: SlotRow[] | null;
  drawOrder: string[] | null;
  attachments: AttachmentRow[] | null;
  clips: ClipRow[] | null;
  clipped: ClippedRow[] | null;
  uvs: UvRow[] | null;
}

/**
 * A `pose-oracle/4` document from either dumper: an `OracleDump` is one with
 * nothing absent. `absent` names every `null` block with the construct its
 * dumper has not admitted; a spine-core dump carries none and writes no
 * `absent` key.
 */
export interface OracleDocument {
  spec: string;
  dumper: string;
  source: { spine: string | null; hash: string | null };
  options: OracleOptions;
  absent?: Array<[string, string]>;
  bones: string[] | null;
  slots: Array<[string, string]> | null;
  skins: string[] | null;
  constraints: Array<[string, string]> | null;
  physics: OraclePhysicsRow[] | null;
  paths: OraclePathRow[] | null;
  pathAttachments: OraclePathAttachmentRow[] | null;
  setup: OracleDocumentPose;
  animations: OracleDocumentAnimation[] | null;
}

/** The document's bytes: one line and a newline, keys in the order the dumper built the objects in. */
export function dumpText(dump: OracleDocument): string {
  return `${JSON.stringify(dump)}\n`;
}

/**
 * A block of a document, or `null` when the document leaves it absent. A
 * sample block is every sample's field, in order, or `null` when the document
 * names it absent or carries no animations.
 */
export function blockOf(doc: OracleDocument, block: OracleBlock): unknown[] | null {
  if ((SAMPLE_BLOCKS as readonly string[]).includes(block)) {
    if (doc.animations === null || doc.absent?.some((x) => x[0] === block)) return null;
    const field = sampleField(block as SampleBlock);
    return doc.animations.flatMap((a) => a.samples.map((x) => x[field]));
  }
  switch (block) {
    case 'setup.bones':
      return doc.setup.bones;
    case 'setup.slots':
      return doc.setup.slots;
    case 'setup.drawOrder':
      return doc.setup.drawOrder;
    case 'setup.attachments':
      return doc.setup.attachments;
    case 'setup.clips':
      return doc.setup.clips;
    case 'setup.clipped':
      return doc.setup.clipped;
    case 'setup.uvs':
      return doc.setup.uvs;
    default:
      return doc[block as 'bones' | 'slots' | 'skins' | 'constraints' | 'physics' | 'paths' | 'pathAttachments' | 'animations'];
  }
}
