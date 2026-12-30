/**
 * rigc compile — rig spec + motion spec (+ an optional cut manifest) -> Spine 4.3
 * skeleton JSON and a one-part-per-page atlas. Pure data assembly: no spine-core
 * here (that is the validator's job), no clock, no randomness.
 *
 * Three inputs, one domain each — [`src/rig.ts`](rig.ts) states the split in
 * full. In one line: the **manifest** owns measured art, the **rig spec** owns
 * skeleton structure, the **motion spec** owns time.
 *
 * ⭐ The rig spec is what this file used to hard-code. Until it existed the bone
 * tree and the slot table were three tables in `src/archetype.ts`, a slot outside
 * them was a compile error, and no skeleton anybody else owns could be stated at
 * all (blocker B1). The two things that were genuinely code and stayed code are
 * the **mesh generators** (`src/mesh.ts` — they encode a deformation model, not a
 * table of numbers) and the **coordinate contract** (`src/transform.ts`).
 *
 * Determinism is a contract, not a habit: `validate` re-runs this and compares
 * the two emits byte for byte (assertion A18).
 */
import { dirname, join, resolve } from 'node:path';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { DEPTH_TONE_IDENTITY, DepthError, checkTone, checkZScale, type DepthTone } from './depth.ts';
import { CompileError, NotImplementedError } from './errors.ts';
import { f32 } from './core/float32.ts';
import { parseJsonWithPosition } from './json-position.ts';
// The "did you mean" list on a missing atlas region, from the one implementation
// of it — the same search serves `refuseUnknownKeys`, and a second copy here with
// a threshold edited is how such a pair drifts apart.
import { nearMisses } from './keys.ts';
import {
  type CompileResult,
  type DroppedState,
  type FaceManifest,
  type MotionSpec,
  type MotionValueTrack,
} from './types.ts';
import { parseMotionSpec } from './motion.ts';
import {
  parseRigSpec,
  RIG_SKIN_CONSTRAINT_KEYS,
  RIG_INFLUENCE_SHAPES,
  type RigDepthMap,
  type RigAttachment,
  type RigBoundingBoxAttachment,
  type RigClippingAttachment,
  type RigLinkedMeshAttachment,
  type RigMeshAttachment,
  type RigPathAttachment,
  type RigRegionAttachment,
  type RigVertexGeometry,
} from './rig.ts';
import {
  buildRibbonMesh,
  buildRingMesh,
  bindWeightedVertices,
  MeshError,
  ringControlAngles,
  type MeshBoneRef,
  type SegmentsInfluence,
} from './mesh.ts';
import { float32Step } from './timelines.ts';
import {
  computeExactFrameTransforms,
  computeWorldTransforms,
  screenToSpineDegrees,
  toBoneLocal,
  TransformError,
  type BoneTransform,
} from './transform.ts';
import { emitSkeleton, type SkeletonHeader } from './emit_spine.ts';
import { UNSTATED_REFERENCE_SCALE } from './keyorder.ts';
import { setupBounds, type CoreBounds } from './core/raw.ts';
import { CoreInputError, readModel } from './core/index.ts';
import {
  modelDocument,
  type CarriedFromCompileResult,
  type CompiledModel,
  type ModelBinding,
  type ModelBone,
  type ModelBoundingBoxAttachment,
  type ModelClippingAttachment,
  type ModelConstraint,
  type ModelEditorOrder,
  type ModelEvent,
  type ModelKey,
  type ModelMeshAttachment,
  type ModelSkin,
  type ModelStage,
  type ModelVertices,
  type SkinTableEntry,
} from './model.ts';

import { createEditorOrders, NAME_FOLDER } from './compile/editor-order.ts';
export { keyedOrder, skinsInFileOrder, type OrderedDocument } from './compile/editor-order.ts';
import { headerBoxNumber, keyTime, checkKeyTime, slotTrackShape } from './compile/keys-colour.ts';
export { headerBoxNumber, SLOT_TRACKS, PHYSICS_COMPONENTS, bezierForChannel } from './compile/keys-colour.ts';
import { skeletonImagesPath, partPlate, plateAlpha } from './compile/atlas-source.ts';
export { relativeImagesPath, buildAtlasText } from './compile/atlas-source.ts';

import {
  buildRigLinkedMesh,
  buildRigRegion,
  attachmentPath,
  atlasedImage,
  sequenceFrameSize,
  sequenceFrames,
  buildSequence,
} from './compile/texture-attachments.ts';
import { meshControlBones, checkAxisSelfConsistency } from './compile/manifest-attachments.ts';
import { buildBone } from './compile/bones.ts';
import { type AttachmentContext } from './compile/attachment-context.ts';
import { oneBoneOrderPerAttachment, bindNamedWeights, bindingsOnF32 } from './compile/vertex-attachments.ts';
import { deformGeometryOf } from './compile/deform-geometry.ts';
import { authoredHullAndEdges, measureAuthoredFit, drawingOvershoot, generatedHullAndEdges } from './compile/mesh-geometry.ts';
import { buildRigPath } from './compile/path-attachment.ts';
import { constraintBuilders, type ConstraintContext, type RigConstraintInput } from './compile/constraints.ts';
import { gatherImages } from './compile/image-inventory.ts';
import { buildRigInfo } from './compile/rig-info.ts';
import { sampleDepthSheet, sheetGridOf, type DepthInputs } from './compile/mesh-sheets.ts';
import { buildContourAttachment, buildGridAttachment, buildSegmentsAttachment, type InfluenceInput } from './compile/plate-meshes.ts';
import { compileSlotTrack, type SlotAttachmentIndex } from './compile/slot-track.ts';

export { pathChain, pathCurveLengths } from './compile/vertex-attachments.ts';
export { sequenceFrameRegion } from './compile/texture-attachments.ts';
export { deformGeometryOf, type DeformGeometry } from './compile/deform-geometry.ts';
import { checkInputs } from './compile/spec-inputs.ts';
import { buildSlots } from './compile/slots.ts';
import { buildConstraintTable } from './compile/constraint-table.ts';
import { buildAnimations } from './compile/animations.ts';
export { droppedStateReason } from './compile/slots.ts';

export { CompileError, NotImplementedError, f32 };

/** The spine-core line the validator round-trips through. */
export const SPINE_VERSION = '4.3.13';

/** An ASCII digit — the characters a run of which the editor reads as a number. */
const DIGIT = /[0-9]/;

/** The one whitespace character the round trips measured the editor skipping. */
const MEASURED_SPACE = / /;

/** The reading the round trips leave standing beside it: skip every whitespace. */
const WIDER_SPACE = /\s/;

/** What made a pair's order a matter of opinion, and what the author has to do. */
interface Ambiguity {
  kind: 'number' | 'separator' | 'folder';
  because: string;
  repair: string;
}

/**
 * One name folded the way the round trips returned it, as code points.
 *
 * ⚠️ Per character and UP, and only where the character has a single-character
 * upper case. `'ß'.toUpperCase()` is `'SS'`, and the editor returned `ß` at its
 * own code point rather than among the `S`s — so whole-string `toUpperCase` is
 * refuted and this leaves such a character alone.
 */
function foldUp(name: string): string[] {
  const out: string[] = [];
  for (const char of name) {
    const up = char.toUpperCase();
    out.push([...up].length === 1 ? up : char);
  }
  return out;
}

/** What one reading of the comparison skipped, and what it had left to compare. */
interface ReadName {
  chars: string[];
  skipped: number;
}

/**
 * The characters the editor folds before it compares two names, as
 * `[first, last, to]` code point ranges: each of `first`…`last` is read as
 * `to` plus its offset from `first` (issue #791).
 *
 * 🔬 **Measured on a production set, not on the probes or `examples/`.** One
 * skin's `attachments` map of 95 slot keys, 7 of them carrying U+3000
 * IDEOGRAPHIC SPACE or a full-width digit (U+FF12, U+FF14), came back in an
 * order this comparator reproduces **95 of 95** once U+3000 is read as U+0020
 * and U+FF10–U+FF19 as `0`–`9` — an order neither a plain codepoint sort nor a
 * case-insensitive sort without the fold reproduces. No name in the five probes, the
 * twelve exports or any spec in this tree carries either character, so the set
 * is the only measurement of them there is.
 *
 * ⚠️ **Exactly those two classes, and not `normalize('NFKC')`, although NFKC
 * folds both the same way.** Three readings reproduce the measurement and
 * disagree past it: NFKC (which also turns `ﬁ` into `fi`, `²` and `①` into
 * digits, U+00A0 and U+2000–U+200A into a space, and composes `e` + U+0301
 * into `é`); a classifier that reads every Unicode decimal digit as a digit and
 * every space separator as a space (which also reads `٣` as 3, and does none
 * of NFKC's other folds); and a width fold alone (which also reads `Ａ` as `A`,
 * and folds no other space). What all three agree on is exactly U+3000 and the
 * ten full-width digits — the ten are one class under every reading, so the
 * eight the set did not carry are folded with the two it did — and that
 * intersection is what is applied. Every other character is compared at its own
 * code point as before, and a whitespace character that is not a space is still
 * `leafOrder`'s `separator`.
 *
 * One comparator (#728), so the fold reaches `skins` and `animations` too: an
 * animation name with a full-width digit was compared at the digit's code point,
 * the order the only measurement of such a name contradicts, and a pair that
 * U+3000 decided was refused as `separator` and is now ordered.
 */
export const EDITOR_NAME_FOLD: ReadonlyArray<readonly [number, number, number]> = [
  [0x3000, 0x3000, 0x0020],
  [0xff10, 0xff19, 0x0030],
];

/** `name` with every character `EDITOR_NAME_FOLD` covers read as the character it folds to. */
function foldBeforeComparing(name: string): string {
  let out = '';
  for (const char of name) {
    const code = char.codePointAt(0) ?? 0;
    const range = EDITOR_NAME_FOLD.find(([first, last]) => code >= first && code <= last);
    out += range === undefined ? char : String.fromCodePoint(range[2] + code - range[0]);
  }
  return out;
}

function readName(name: string, skip: RegExp): ReadName {
  const chars: string[] = [];
  let skipped = 0;
  for (const char of foldUp(foldBeforeComparing(name))) {
    if (skip.test(char)) skipped++;
    else chars.push(char);
  }
  return { chars, skipped };
}

/**
 * The editor's order for two names that hold no folder separator, under ONE
 * reading of which characters the comparison skips.
 *
 * `'deferred'` is the one thing this cannot answer: two names whose only
 * difference is several digit runs that are each the same number written two
 * ways, pointing opposite ways. The round trips measured the deferral (`a01`
 * before `a1b`) and the direction (`a1` before `a01`) over ONE such run, and a
 * comparator that keeps the first deferred difference and one that keeps the
 * last are both consistent with that.
 */
function compareLeaf(a: string, b: string, skip: RegExp): number | 'deferred' {
  const ra = readName(a, skip);
  const rb = readName(b, skip);
  const deferred: number[] = [];
  let i = 0;
  let j = 0;
  while (i < ra.chars.length && j < rb.chars.length) {
    const x = ra.chars[i];
    const y = rb.chars[j];
    if (DIGIT.test(x) && DIGIT.test(y)) {
      let ei = i;
      while (ei < ra.chars.length && DIGIT.test(ra.chars[ei])) ei++;
      let ej = j;
      while (ej < rb.chars.length && DIGIT.test(rb.chars[ej])) ej++;
      const runA = ra.chars.slice(i, ei).join('');
      const runB = rb.chars.slice(j, ej).join('');
      const na = BigInt(runA);
      const nb = BigInt(runB);
      if (na !== nb) return na < nb ? -1 : 1;
      // One number written two ways. The editor walked PAST it — `a01` came back
      // before `a1b`, which deciding here would reverse — and settled it at the
      // end, leading zeros later.
      if (runA.length !== runB.length) deferred.push(runA.length < runB.length ? -1 : 1);
      i = ei;
      j = ej;
      continue;
    }
    if (x !== y) return (x.codePointAt(0) ?? 0) < (y.codePointAt(0) ?? 0) ? -1 : 1;
    i++;
    j++;
  }
  if (i < ra.chars.length) return 1;
  if (j < rb.chars.length) return -1;
  // The two tie-breaks, in the order the round trips put them: `a 1` came back
  // before `a01`, which the skipped-character count alone would reverse.
  if (deferred.length > 0) {
    if (deferred.some((one) => one !== deferred[0])) return 'deferred';
    return deferred[0];
  }
  if (ra.skipped !== rb.skipped) return ra.skipped < rb.skipped ? -1 : 1;
  return 0;
}

/**
 * How the editor orders two names that sit in one folder — or what is still open
 * about the pair, and what the author has to do about it.
 *
 * Two readings are compared rather than one chosen, which is the one thing #543's
 * shape got right and is kept: the probes measured the space and nothing else
 * about whitespace, so a pair a tab or a no-break space decides is a pair two
 * readings of the same measurement order differently.
 */
function leafOrder(a: string, b: string): number | Ambiguity {
  const measured = compareLeaf(a, b, MEASURED_SPACE);
  const wider = compareLeaf(a, b, WIDER_SPACE);
  if (measured === 'deferred' || wider === 'deferred') {
    return {
      kind: 'number',
      because:
        `"${a}" and "${b}" hold more than one digit run that is the same number written two ways, and those runs ` +
        'point opposite ways — the round trips measured the editor deferring one such run and never two',
      repair: 'write each number one way — rename so no digit run in either name has a second spelling',
    };
  }
  if (measured !== wider) {
    return {
      kind: 'separator',
      because:
        `the order of "${a}" and "${b}" turns on a whitespace character that is not a space, and the round trips ` +
        'measured the editor skipping the space alone',
      repair: 'rename so the only whitespace in either name is a space',
    };
  }
  return measured;
}

/**
 * How the editor orders two skin or animation names, folders and all — or what
 * the five round trips leave open about the pair.
 *
 * ## It is a certificate, not a hazard list
 *
 * Issue #539 proposed checking for "two names differing only in case, or sharing
 * a prefix followed by digit runs of unequal length". **That list misses the rig
 * that produced the measurement**: `Turn` and `sweep` differ in much more than
 * case and carry no digits, and they are the pair the editor reordered. A list of
 * hazards is open-ended — one was missing the day it was written — so what is
 * implemented is the other direction: an order is returned where the round trips
 * settle the pair, and everything else stops the build.
 *
 * ## The two things they do not settle, and why each is genuinely open
 *
 * - **number** — several digit runs that are each one number written two ways,
 *   disagreeing. `compareLeaf` says why.
 * - **separator** — a whitespace character that is not a space. `leafOrder` says
 *   why.
 * - **folder** — two sibling FOLDERS whose names the comparator cannot separate.
 *   A tie between two leaves is settled (file order), but a tie between two
 *   folders is not the same fact: the editor holds folders as objects and keeps
 *   each one's entries together, and a pairwise verdict of "file order" cannot
 *   express that. No round trip carried two folders one fold apart.
 *
 * ⚠️ What is deliberately NOT refused is a character no probe carried. The
 * alternative would be an allowlist of characters kept by hand — the shape this
 * file already rejects — and the competing reading it would be defending against,
 * a collator that treats punctuation as ignorable, is refuted three times over by
 * probe 4: `a-1`, `a.1` and `a_1` came back placed by `-`, `.` and `_` at their
 * own code points, on either side of the digits.
 */
function editorNameOrder(a: string, b: string): number | Ambiguity {
  const pa = a.split(NAME_FOLDER);
  const pb = b.split(NAME_FOLDER);
  const depth = Math.min(pa.length, pb.length);
  let level = 0;
  while (level < depth && pa[level] === pb[level]) level++;
  if (level === depth) {
    // One name's whole path is the start of the other's: at that level one is a
    // LEAF and the other is the FOLDER of the same name. `x` against `x/y`.
    if (pa.length === pb.length) return 0;
    const shorterLeads = depth === 1;
    return (pa.length < pb.length) === shorterLeads ? -1 : 1;
  }
  // Both sit in the same parent. Which side of the parent they sit on comes
  // first, and only then their names: at the root leaves lead, inside a folder
  // sub-folders do.
  const aIsLeaf = level === pa.length - 1;
  const bIsLeaf = level === pb.length - 1;
  const leavesLead = level === 0;
  if (aIsLeaf !== bIsLeaf) return aIsLeaf === leavesLead ? -1 : 1;
  const verdict = leafOrder(pa[level], pb[level]);
  if (typeof verdict !== 'number' || verdict !== 0) return verdict;
  if (aIsLeaf) return 0;
  return {
    kind: 'folder',
    because:
      `"${a}" and "${b}" sit in the sibling folders "${pa[level]}" and "${pb[level]}", which the comparator ` +
      'leaves in one place — and a tie is kept in file order, which orders two entries but does not say the ' +
      "editor keeps either folder's entries together",
    repair: 'rename one of the two folders so they differ by more than letter case, spacing or a leading zero',
  };
}

const {
  EDITOR_ORDERS, sliderAnimationTheEditorRepoints,
  editorAnimationOrder, editorNamesInOrder, editorSkinOrder, editorSlotKeyOrder,
  editorOrderOver, fileAnimationOrder, fileSkinOrder,
} = createEditorOrders(editorNameOrder);

export {
  editorAnimationOrder, editorNamesInOrder, editorSkinOrder, editorSlotKeyOrder,
  editorOrderOver, fileAnimationOrder, fileSkinOrder,
};

/**
 * The one refusal for a key that does not come after the key before it, for
 * every timeline kind (issue #1506) — six call sites used to spell it six times.
 *
 * It names both keys by index and authored time, because the time alone does
 * not say which pair to look at: a generated phrase of four one-second cycles,
 * each written t = 0…1, collides at every cycle boundary, and `(at t=1)` read
 * the same as an ordinary slip. When the two keys share a time AND the keys
 * after the pair repeat the spacing of the keys before it, the period is read
 * off the keys themselves — the second key's time less the first key's — and
 * the message says that the closing key of one cycle is the opening key of the
 * next. Nothing else is inferred: a duplicate with no keys after it, or with
 * keys that do not repeat, carries the pair alone, and the declared `loop` is
 * not consulted because it is a player hint (§4.1) and the boundary is the same
 * either way. The fix is phrased from the runtime rather than from taste:
 * `Animation.apply` wraps a looping time as `time % duration` and the last
 * frame of every curve timeline is stepped, so a track that stops short of its
 * period holds its last key until the wrap rather than easing into t = 0.
 *
 * ⚠️ The repetition is compared in authored seconds within one float32 step of
 * the later key (`float32Step`) — `lag`/`stagger` shift every key of a track by
 * the same amount, so the spacing is the same before and after them.
 *
 * 🔒 **Every key after the pair is held to its periodic position, not a window
 * of them** (issue #1525). The cycle is the `i` keys before the opening key —
 * key 0 through the closing key `i − 1` — and the key `j` places after the
 * opening one must sit at `keys[j mod i].t + period × (1 + floor(j / i))`. A
 * window of `min(i − 1, keys.length − 1 − i)` keys read a phrase of two keys,
 * a duplicate, then one key on the spacing and one off it — the shape
 * `0, a, a, 2a, 2a + b` with `b` not `a` — as a cycle, because the key off the
 * spacing sat past the window. The exam's shape — four cycles of five keys,
 * each written from its start to its end, so the boundary key repeats at keys
 * 4/5, 9/10 and 14/15 — still reads as one: the duplicates further on are the
 * same rule at `j mod i = 0`.
 *
 * 🔒 **The cycle sentence needs the two keys to share an AUTHORED time** (issue
 * #1525), not a stored one: `keyTime` puts a key on the largest float32 not
 * above its time, so two times the author wrote apart can be stored as the
 * same float, or the later one below the earlier. That pair is not a boundary
 * the author repeated, so it gets the clause that says what did happen — the
 * two authored values, the stored ones, and the float32 step there — and never
 * the cycle sentence. "Within two steps" rather than one is measured, not
 * rounded: a time that names its own float (`0.2`) is stored at that float,
 * which can sit up to half a step above it, so a later time up to one and a
 * half steps after it is stored at the same float.
 */
function refuseKeyOrder(
  where: string,
  keys: ReadonlyArray<{ t: number }>,
  i: number,
  stored: number,
  storedBefore: number,
): never {
  const at = keys[i].t;
  const before = keys[i - 1].t;
  const period = at - keys[0].t;
  let repeats = at === before && period > 0 && i + 1 < keys.length;
  for (let j = 1; repeats && i + j < keys.length; j++) {
    const expected = keys[j % i].t + period * (1 + Math.floor(j / i));
    if (Math.abs(keys[i + j].t - expected) > float32Step(keys[i + j].t)) repeats = false;
  }
  const boundary = repeats
    ? `. The keys from t=${keys[0].t} repeat every ${period}s, so key ${i - 1} closes one cycle and key ${i} opens ` +
      `the next at the same time: a phrase that repeats every ${period}s ends one key before its period. Generate ` +
      'each cycle without its closing key and keep that key on the last cycle only — a looping player wraps from ' +
      'it to t=0, and a track that stops short holds its last key until the wrap'
    : '';
  const step = float32Step(stored);
  const quantised =
    at > before
      ? `. The two were written ${at - before}s apart, within two float32 steps of each other (one step at ` +
        `t=${stored} is ${step}s), and a key's time is stored as a float32 — the float a written value already names when it is that float's shortest decimal (which can sit above it, as 0.1's does), otherwise the float just below the time written: ` +
        (stored === storedBefore ? `both are stored at t=${stored}` : `key ${i} is stored at t=${stored}, before key ${i - 1} at t=${storedBefore}`) +
        `. Separate them by at least ${2 * step}s`
      : '';
  throw new CompileError(
    `${where}: key times must strictly increase — key ${i} at t=${at} does not come after key ${i - 1} at ` +
      `t=${before} (keys counted from 0)${boundary}${quantised}`,
    'CE_COMPILE_KEY_TIMES_NOT_INCREASING',
  );
}

// ---------------------------------------------------------------------------
// inputs
// ---------------------------------------------------------------------------

/**
 * Which input a JSON path was given as, for the refusal a directory gets: the
 * flag that named it, the file it wants, and whether a file's contents read as
 * one (`null` where no parser exists here — the manifest is cast, not parsed).
 */
interface JsonInputRole {
  flag: '--rig' | '--motion' | '--manifest';
  wants: string;
  reads: ((raw: unknown, where: string) => unknown) | null;
}

const RIG_INPUT: JsonInputRole = { flag: '--rig', wants: 'the rig spec file', reads: parseRigSpec };
const MOTION_INPUT: JsonInputRole = { flag: '--motion', wants: 'the motion spec file', reads: parseMotionSpec };
const MANIFEST_INPUT: JsonInputRole = { flag: '--manifest', wants: 'the cut manifest file', reads: null };

/** The most `.json` names a directory refusal lists before it says how many there are. */
const LISTED_JSON_NAMES = 8;

/**
 * The refusal for an input flag that names a directory (issue #1466): what the
 * flag wants, and what the directory holds — the one file there that reads as
 * that input, named by its path, or every `.json` there when that is not
 * exactly one. Nothing is accepted on the strength of it: the caller is told
 * the path, and the compile still reads only what it was given. The names are
 * sorted, so the sentence is the same on every machine.
 */
function directoryInputRefusal(dir: string, role: JsonInputRole): string {
  const head = `${role.flag} names a directory; it wants ${role.wants} —`;
  const names = readdirSync(dir)
    .filter((name) => name.endsWith('.json') && statSync(join(dir, name)).isFile())
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (names.length === 0) return `${head} ${dir} holds no .json file`;
  const reading = names.filter((name) => {
    if (role.reads === null) return true;
    const file = join(dir, name);
    try {
      role.reads(parseJsonWithPosition(readFileSync(file, 'utf8')), file);
      return true;
    } catch {
      return false;
    }
  });
  if (reading.length === 1) return `${head} ${join(dir, reading[0])} exists there`;
  const listed = (list: string[]): string =>
    list.slice(0, LISTED_JSON_NAMES).join(', ') + (list.length > LISTED_JSON_NAMES ? `, … ${list.length} in all` : '');
  if (reading.length === 0) {
    return `${head} ${dir} holds ${names.length} .json file(s) and none reads as one: ${listed(names)}`;
  }
  return `${head} ${reading.length} .json files in ${dir} read as one, so name it: ${listed(reading)}`;
}

function readJson<T>(path: string, role: JsonInputRole): T {
  let text: string;
  if (existsSync(path) && statSync(path).isDirectory()) {
    throw new CompileError(directoryInputRefusal(path, role), 'CE_COMPILE_JSON_READ_FAILED');
  }
  try {
    text = readFileSync(path, 'utf8');
  } catch (err) {
    throw new CompileError(`cannot read ${path}: ${(err as Error).message}`, 'CE_COMPILE_JSON_READ_FAILED');
  }
  try {
    // A parse failure gets a line/column appended to the runtime's own
    // message — see `parseJsonWithPosition` for why `JSON.parse` alone
    // cannot say where.
    return parseJsonWithPosition(text) as T;
  } catch (err) {
    throw new CompileError(`cannot read ${path}: ${(err as Error).message}`, 'CE_COMPILE_JSON_READ_FAILED');
  }
}

// ---------------------------------------------------------------------------
// compile
// ---------------------------------------------------------------------------

export interface CompileOptions {
  /** The rig spec. Required: it is the skeleton's structure. */
  rigPath: string;
  motionPath: string;
  /** Directory the atlas + skeleton will be written to (page names are relative to it). */
  outDir: string;
  /** The cut manifest. Absent for a skeleton with no measured art behind it. */
  manifestPath?: string;
  /** Overrides the rig spec's own `images` directory (CLI `--images <dir>`). */
  imagesDir?: string;
  /**
   * A pre-packed atlas to resolve `image` entries against, instead of loose PNGs
   * (CLI `--atlas-in <file>`). Every region a part names is looked up in this
   * file and its geometry read from it; the emitted atlas is this one, re-anchored
   * to `outDir`. See `resolveFromAtlas`.
   */
  atlasInPath?: string;
  /**
   * `build --copy-images` is copying every page PNG into `outDir` (`src/emit.ts`),
   * so the header's `images` path names `outDir` itself — the parts will sit
   * beside the skeleton file, wherever the rig's own images directory is. The copy
   * itself stays in `cli.ts`; this only tells `skeletonImagesPath` where the parts
   * will be.
   */
  copyImages?: boolean;
}


/**
 * Compile a rig spec and a motion spec into Spine 4.3 skeleton data.
 *
 * `compileModel` followed by the emission (issue #1026): the model and what
 * goes beside it come from the one entry that does not call the Spine
 * emitter, and this function hands that model to `emitSkeleton` once. Its
 * result is the shape it always had. Both run under `withDroppedStates`, so a
 * refusal raised after a dropped state was recorded names the missing file
 * (issue #671).
 */
export function compile(opts: CompileOptions): CompileResult {
  return withDroppedStates((droppedStates) => {
    const { model, header, atlasText, declaredDurations, alphaClips } = compileInto(opts, droppedStates);
    // The skeleton: the Spine emitter's one entry (issue #922), which writes
    // every section from the model, in the order and under the spellings the
    // file has, and runs the parser-default and key-order passes on the
    // finished object. What it is handed besides the model is what the model
    // does not hold — the rest of the header — and the editor's orders, the
    // same functions `compileModel` stated the model's `editorOrder` with: the
    // sorts are applied at emission, so the model's `skins` and `animations`
    // keep the spec's own order. The header's box is the setup-pose bounding
    // box rigc's core computes over the model (issue #907, `headerBoundsOf`),
    // never the stage.
    const skeleton = emitSkeleton(model, { ...header, bounds: headerBoundsOf(model, atlasText).box }, EDITOR_ORDERS);
    return {
      skeleton,
      skeletonText: `${JSON.stringify(skeleton, null, 2)}\n`,
      atlasText,
      declaredDurations,
      ...carriedOf(model),
      ...(alphaClips?.length ? { alphaClips } : {}),
      model,
    };
  });
}

/**
 * Measure the setup pose on the same model document and float32 grid on both
 * entries (#907). The stage is the authored working area, independent of this
 * box. Its absence is explicit. Missing geometry, atlas data or poser support
 * leave a reason for the CLI and never substitute the stage for the bounds.
 * The skeleton digest is a placeholder here because emission needs this box.
 */
export function headerBoundsOf(model: CompiledModel, atlasText: string): { box: ModelStage | null; why: string | null } {
  if (model.stage === null) return { box: null, why: null };
  const unplaced = model.skins.flatMap((skin) =>
    Object.entries(skin.attachments).flatMap(([slot, table]) =>
      Object.entries(table).flatMap(([placeholder, entry]) => (entry.kind === 'region' && entry.atlas === null ? [`skin "${skin.name}" slot "${slot}" region "${placeholder}"`] : [])),
    ),
  );
  if (unplaced.length > 0) return { box: null, why: `${unplaced[0]} has no atlas rectangle, so its corners are not known — A08_REGION_NAMES_MATCH_ATTACHMENTS names it` };
  let box: CoreBounds | null;
  try {
    box = setupBounds(readModel(modelDocument(model, '', atlasText), 'the compiled model'));
  } catch (err) {
    if (err instanceof CoreInputError) return { box: null, why: `rigc's core does not pose this setup pose — ${err.message}` };
    throw err;
  }
  if (box === null) return { box: null, why: 'the setup pose draws nothing, and a box around no vertex does not exist' };
  return { box: { x: headerBoxNumber(box.x), y: headerBoxNumber(box.y), width: headerBoxNumber(box.width), height: headerBoxNumber(box.height) }, why: null };
}

/**
 * What `compileModel` returns: the compiled model, and what a caller needs
 * beside it to gate it, write its document and — if it asks — emit it.
 */
export interface CompiledBuild {
  alphaClips?: CompileResult['alphaClips'];
  /** The compiled model (`src/model.ts`), `stage` and `editorOrder` included (issue #1026). */
  model: CompiledModel;
  /** The rest of the Spine header the model does not hold (`SkeletonHeader`): what `compile` hands the emitter beside the model. */
  header: Omit<SkeletonHeader, 'bounds'>;
  /** The atlas text the compile measured its art against — `CompileResult.atlasText`. */
  atlasText: string;
  /** Declared durations, carried into the validator (rule 4) — `CompileResult.declaredDurations`. */
  declaredDurations: Record<string, number>;
}

/**
 * Compile a rig spec and a motion spec into the compiled model WITHOUT calling
 * the Spine emitter (issue #1026, step 4a of #380): everything `compile` does
 * up to the one `emitSkeleton` call, and nothing after it. `compile` is this
 * entry followed by the emission, so the model a caller gets here is the model
 * `compile` emits from — the same refusals, in the same order, raised from the
 * same place (the editor's orders included: `editorOrder` is computed here, by
 * the functions the emitter is then handed).
 *
 * What it does not return is what only the emission makes: the Spine skeleton
 * and its text, and with them the digest a model document records of the
 * skeleton written beside it (`spine.sha256`). A command that writes a build
 * with no Spine pair is not this entry's: `build` still emits (issue #1026).
 */
export function compileModel(opts: CompileOptions): CompiledBuild {
  return withDroppedStates((droppedStates) => compileInto(opts, droppedStates));
}

/**
 * Run a compile, annotating whatever it throws with the states a manifest
 * listed and the art was missing for (`CompileError.droppedStates`): the
 * whole of issue #671's second half — those states are reported from the
 * compile RESULT, which a throw never returns, so the run whose refusal was
 * caused by a missing file was the one run that never named the file.
 * Annotating rather than re-wrapping keeps a `NotImplementedError` its class.
 * A refusal the emission raises after the drop was recorded is annotated too.
 */
function withDroppedStates<T>(run: (droppedStates: DroppedState[]) => T): T {
  const droppedStates: DroppedState[] = [];
  try {
    return run(droppedStates);
  } catch (err) {
    if (err instanceof CompileError && droppedStates.length > 0) err.droppedStates = [...droppedStates];
    throw err;
  }
}

function compileInto(opts: CompileOptions, droppedStates: DroppedState[]): CompiledBuild {
  const rigPath = resolve(opts.rigPath);
  const motionPath = resolve(opts.motionPath);
  const outDir = resolve(opts.outDir);
  const manifestPath = opts.manifestPath === undefined ? null : resolve(opts.manifestPath);
  const manifestDir = manifestPath === null ? null : dirname(manifestPath);

  const rig = parseRigSpec(readJson<unknown>(rigPath, RIG_INPUT), rigPath);
  // Parsed, not cast, since issue #307 — `src/motion.ts` states what it proves
  // and which refusals it deliberately leaves in this file.
  const motion = parseMotionSpec(readJson<unknown>(motionPath, MOTION_INPUT), motionPath);
  const manifest = manifestPath === null ? null : readJson<FaceManifest>(manifestPath, MANIFEST_INPUT);
  const { stageWidth, stageHeight, cropH, withMotionSource } = checkInputs(rig, rigPath, motion, motionPath, manifest, manifestPath);
  const imagesDir = opts.imagesDir !== undefined ? resolve(opts.imagesDir) : resolve(dirname(rigPath), rig.images ?? '.');

  // -- 1–2. gather images and build the atlas
  const inventory = gatherImages(rig, manifest, manifestDir, imagesDir, outDir, opts, droppedStates, (part) => {
    const spec = part.mesh!;
    if (!part.polygon?.length) {
      throw new CompileError(`slot "${part.slot}" declares a ring mesh but has no polygon to use as its rim`, 'CE_COMPILE_RING_POLYGON_MISSING');
    }
    if (spec.hull !== 'polygon') {
      throw new CompileError(`slot "${part.slot}": mesh.hull must be "polygon", got ${JSON.stringify(spec.hull)}`, 'CE_COMPILE_RING_HULL_INVALID');
    }
    if (!spec.center || spec.inner === undefined) {
      throw new CompileError(`slot "${part.slot}": a ring mesh needs mesh.center and mesh.inner`, 'CE_COMPILE_RING_PARAMETERS_MISSING');
    }
  });

  const { images, atlasIn, atlasText, partDirs, parts, absentParts, skinParts } = inventory;

  // -- 3. bones --------------------------------------------------------------
  //
  // One path for every rig, because the two the archetype tables used to have
  // (an explicit tree placed by manifest anchors, and one bone per slot at the
  // part window's centre) are the same operation over a different crop point.
  // What the rig spec chooses is WHERE the point comes from; the flip into Spine
  // world and the inverse into the parent's local space are the same either way.
  if (manifest) checkAxisSelfConsistency(manifest);
  const axisSpineDeg = manifest?.axis ? screenToSpineDegrees(manifest.axis.deg) : null;
  const partBySlot = new Map(parts.map((part) => [part.slot, part]));

  const bones: ModelBone[] = [];
  for (const spec of rig.bones) {
    bones.push(buildBone(spec, bones, { rig, manifest, cropH, axisSpineDeg, partBySlot }));
  }
  const boneNames = new Set(bones.map((b) => b.name));
  let transforms: Map<string, BoneTransform>;
  // The frames a depth turn ceiling is measured in — the same bones without the
  // runtime's last bits (`computeExactFrameTransforms`, issue #1021). Nothing is
  // bound through them.
  let exactFrames: Map<string, BoneTransform>;
  try {
    transforms = computeWorldTransforms(bones);
    exactFrames = computeExactFrameTransforms(bones);
  } catch (err) {
    if (err instanceof TransformError) throw new CompileError(err.message, 'CE_COMPILE_SETUP_TRANSFORM_INVALID');
    throw err;
  }

  for (const part of parts) {
    for (const name of meshControlBones(part)) {
      if (!boneNames.has(name)) {
        throw new CompileError(
          `slot "${part.slot}" drives control bone "${name}", which the rig "${rig.name}" does not declare`, 'CE_COMPILE_CONTROL_BONE_UNKNOWN',
        );
      }
    }
  }

  const slotData = buildSlots({
    rig, motion, manifest, imagesDir, droppedStates, stageWidth, stageHeight, inventory, partBySlot,
    bones, transforms, exactFrames, withMotionSource, buildRigAttachment,
  });
  const { slots, skinTables, meshBones, meshes, stageBox, alphaClips } = slotData;
  const constraintData = buildConstraintTable(
    rig, rigPath, motion, boneNames, skinTables, meshBones, withMotionSource, sliderAnimationTheEditorRepoints, buildRigConstraint,
  );
  const { constraints, physicsReport } = constraintData;
  const { animations, declaredDurations, deformTransforms, trackDerivations } = buildAnimations(
    rig, motion, bones, boneNames, transforms, slotData, constraintData, withMotionSource, refuseKeyOrder, compileTrack,
  );

  // -- 6. assemble -----------------------------------------------------------
  //
  // The stage is four fields or none of them — `x`/`y` are the origin of the
  // box `width`/`height` give an extent to, so a header carrying an origin for
  // a box it does not declare would be a shape no export has (issue #578). The
  // model holds it since issue #1026 (`ModelStage`), and the emitter writes the
  // model's value into the header, as it writes `referenceScale`.
  const stage: ModelStage | null =
    stageWidth !== undefined && stageHeight !== undefined
      ? { x: rig.skeleton?.x ?? 0, y: rig.skeleton?.y ?? 0, width: stageWidth, height: stageHeight, ...(stageBox === null ? {} : { box: { slot: stageBox.slot, attachment: stageBox.attachment } }) }
      : null;
  // What the skeleton carries that the model does not hold: the rest of the header.
  const header: Omit<SkeletonHeader, 'bounds'> = {
    spine: SPINE_VERSION,
    fps: rig.skeleton?.fps,
    images: skeletonImagesPath(rig.skeleton?.images, opts, outDir, partDirs),
    audio: rig.skeleton?.audio,
  };

  // Event definitions, in the order the rig spec declares them — the map's
  // insertion order is the spec's, not a set's, so A18 stays a contract.
  const events = new Map<string, ModelEvent>();
  for (const [name, def] of Object.entries(rig.events ?? {})) {
    const entry: ModelEvent = {};
    if (def.int !== undefined) entry.int = def.int;
    if (def.float !== undefined) entry.float = f32(def.float);
    if (def.string !== undefined) entry.string = def.string;
    if (def.audio !== undefined) entry.audio = def.audio;
    if (def.volume !== undefined) entry.volume = f32(def.volume);
    if (def.balance !== undefined) entry.balance = f32(def.balance);
    events.set(name, entry);
  }
  // Every skin with what it activates and its table, in the spec's order: the
  // model's record of it. `splitRigSkin`'s lists, or none for a skin the spec
  // does not declare (a manifest's `default`).
  const skins: ModelSkin[] = [...skinTables].map(([name, attachments]) => {
    const parts = skinParts.get(name);
    return {
      name,
      bones: parts?.bones ?? [],
      constraints: Object.fromEntries(RIG_SKIN_CONSTRAINT_KEYS.map((key) => [key, parts?.constraints[key] ?? []])) as ModelSkin['constraints'],
      attachments,
    };
  });

  // The skeleton's reference scale, which wind and gravity act over (issue
  // #958): the rig's stated number as it is, or the value the parser reads a
  // header stating none as. The model holds it; the emitter writes it into the
  // header, where the parser-default pass drops it at 100 as before.
  const referenceScale = rig.skeleton?.referenceScale ?? UNSTATED_REFERENCE_SCALE;
  // The editor's orders (issue #1026, `ModelEditorOrder`): the three functions
  // `compile` hands the Spine emitter (`EDITOR_ORDERS`), run here over the same
  // model, so the order the document states and the order `skeleton.json` keys
  // are one computation. Skins first and animations second, as the emitter
  // applies them, so a name pair the editor could key two ways is refused here
  // in the order it was refused at emission before this entry existed.
  //
  // ⚠️ A name list the file KEYS is the keys of an object filled in that
  // order: an object lists an integer-like key ("2", "10") before every other
  // key. Since issue #1034 that is `editorAnimationOrder`'s own result rather
  // than a step applied here, so a reader deriving the order of a `/2` document
  // (`fileAnimationOrder`) is handed the same list this states.
  const editorOrder: ModelEditorOrder = editorOrderOver(skins, [...animations.keys()]);

  for (const slot of slots) {
    if (!boneNames.has(slot.bone)) throw new CompileError(`slot "${slot.name}" has no bone`, 'CE_COMPILE_SLOT_BONE_MISSING');
  }

  // One bone order per weighted attachment (issue #1407), on the finished
  // model, so the document, both posers and the Spine file read one order.
  oneBoneOrderPerAttachment(bones, skins, animations, deformTransforms);

  // The fields the model carries as `CompileResult` carries them, by reference:
  // one object, so the result and its model cannot say two different things.
  const carried: CarriedFromCompileResult = {
    images,
    pageGrids: atlasIn === null ? [] : [...atlasIn.grids].map(([page, grid]) => ({ page, said: grid.said })),
    droppedStates,
    absentParts,
    meshBones: [...meshBones],
    meshes,
    physics: physicsReport,
    deformTransforms,
    trackDerivations,
    rig: buildRigInfo(rig, bones, meshes, manifest, images, {
      axisBone: rig.invariants?.axisBone ?? null,
      massBone: rig.invariants?.massBone ?? null,
      detached: (rig.invariants?.detached ?? []).map((d) => [d.bone, d.notUnder]),
    }),
  };
  return {
    model: { referenceScale, stage, bones, setupWorld: transforms, slots, skins, constraints, events, animations, editorOrder, ...carried },
    header,
    atlasText,
    declaredDurations,
    ...(alphaClips.length ? { alphaClips } : {}),
  };
}

/**
 * The fields `CompileResult` carries from the model, in the order it has
 * always carried them (`CarriedFromCompileResult`), by reference.
 */
function carriedOf(model: CompiledModel): CarriedFromCompileResult {
  return {
    images: model.images,
    pageGrids: model.pageGrids,
    droppedStates: model.droppedStates,
    absentParts: model.absentParts,
    meshBones: model.meshBones,
    meshes: model.meshes,
    physics: model.physics,
    deformTransforms: model.deformTransforms,
    trackDerivations: model.trackDerivations,
    rig: model.rig,
  };
}

// ---------------------------------------------------------------------------
// rig-declared attachments
// ---------------------------------------------------------------------------

/**
 * The seven `type` values `readAttachment` has a branch for (`:540-651`), and
 * the six rigc emits.
 *
 * ⚠️ The lists are separate because the refusals are separate. A `point` is a
 * name the format HAS and rigc has not built; `sequence` is not a type at all —
 * it is a key on a region or a mesh (SPEC_COVERAGE part 1-6) — and telling an
 * author that it "is in the Spine 4.3 format and rigc does not emit it yet"
 * promises work that will never be done, on a spelling that is simply wrong.
 * One message said exactly that about every string it did not recognise.
 */
const SPINE_ATTACHMENT_TYPES = ['region', 'mesh', 'linkedmesh', 'boundingbox', 'path', 'point', 'clipping'] as const;
const EMITTED_ATTACHMENT_TYPES = ['region', 'mesh', 'linkedmesh', 'boundingbox', 'clipping', 'path'] as const;

/**
 * What each deferred type is and what it would carry — `docs/SPEC_COVERAGE.md`
 * part 1-6's row, restated where the refusal can print it.
 *
 * ⭐ The construct, not just its name. "attachment type X is in the Spine 4.3
 * format and rigc does not emit it yet" tells an author who already knows what a
 * point is that rigc will not do it, and tells an author who does not know
 * nothing at all — and the second is the reader this repository writes for.
 *
 * ⚠️ `linkedmesh` was the other entry until issue #691 emitted it. The sentence
 * below no longer says *"neither a point nor a linked mesh appears anywhere in
 * the benchmark corpus"*, because half of that is now a statement about a type
 * rigc writes, and a refusal that argues from a construct it has since built is
 * a refusal nobody can act on.
 */
const DEFERRED_ATTACHMENTS: Record<string, string> = {
  point:
    'a position and an angle with no geometry at all — "x", "y", "rotation" and "color", posed by its bone and ' +
    'drawn by nothing; what reads it is game code asking where a muzzle or a hand is',
};

/**
 * Build one attachment a rig spec authored, as opposed to one a manifest part
 * produced.
 *
 * The types this refuses are refused BY NAME. The parser's own behaviour on an
 * attachment type it does not know is to return null and drop it
 * (`SkeletonJson.ts:653`), so passing an unimplemented type through would produce
 * a skeleton missing an attachment nobody was told about.
 *
 * 🚨 **`?? 'region'` is not the parser's default, and that gap was the one real
 * fall-through here** (issue #577). `getValue(map, "type", "region")` returns the
 * default only when the key is **missing** (`SkeletonJson.ts:527`, `getValue` at
 * `:1390`), so `"type": null` is a type the parser HAS and matches no case: the
 * switch falls off the end, `readAttachment` returns null, and the attachment
 * disappears. `att.type ?? 'region'` read that same map as a region and compiled
 * one, which is the compiler inventing a value the spec did not state. Measured
 * before the repair: `{"type": null, "image": "marker.png"}` compiled and gated
 * green; `{"type": null}` was refused as *a region needs width and height*, which
 * is the message the card for this issue quoted and the reason it read as a
 * `linkedmesh` fault. `"type": "linkedmesh"` itself was always refused by name.
 */
function buildRigAttachment(
  att: RigAttachment,
  placeholder: string,
  where: string,
  ctx: AttachmentContext,
): SkinTableEntry {
  const stated = (att as { type?: unknown }).type;
  if (stated !== undefined && typeof stated !== 'string') {
    throw new CompileError(
      `${where}: "type" is ${JSON.stringify(stated) ?? String(stated)}, which is not a name. An attachment's type ` +
        `is one of ${SPINE_ATTACHMENT_TYPES.join(', ')}, or the key is absent and reads as "region". ` +
        'PRESENT-and-null is not absent: `getValue(map, "type", "region")` takes the default only when the key is ' +
        'missing (`SkeletonJson.ts:527`), so this map matches no case, `readAttachment` returns null (`:653`), and ' +
        'the attachment is dropped from the skeleton without a word. Remove the key, or name a type.', 'CE_COMPILE_ATTACHMENT_TYPE_NOT_NAME',
    );
  }
  const type = stated ?? 'region';
  // `name` is the runtime's `Attachment.name` and, on a type that draws, what
  // `path` defaults to — so it is written verbatim and has to be a string the
  // parser can hold as one (issue #796). An empty string is a string: it names
  // the attachment "" and, with no `path`, asks the atlas for region "", which
  // `A08` names by region like any other miss.
  const statedName = (att as { name?: unknown }).name;
  if (statedName !== undefined && typeof statedName !== 'string') {
    throw new CompileError(
      `${where}: "name" is ${JSON.stringify(statedName) ?? String(statedName)}, which is not a string. An ` +
        "attachment's name is the runtime's `Attachment.name` — `getValue(map, \"name\", placeholder)`, " +
        '`SkeletonJson.js:526` — and on a region, mesh or linked mesh it is also what `path` defaults to. Write it ' +
        'as a string, or leave the key out and the attachment is named by its placeholder.', 'CE_COMPILE_ATTACHMENT_NAME_NOT_STRING',
    );
  }
  // A linked mesh in the format's OTHER spelling. `type: "mesh"` and `type:
  // "linkedmesh"` share one branch and the `source` key is what decides between
  // them (`:568-569`, `:582`; SPEC_COVERAGE part 1-6) — so a mesh carrying
  // `source` is a linked mesh whatever its `type` says, and refusing it as "two
  // keys this compiler does not read: source, skin" sent the author to delete
  // the one key that made it linked. Both spellings reach one builder for the
  // same reason they reach one parser branch.
  if (type === 'linkedmesh' || (type === 'mesh' && (att as { source?: unknown }).source !== undefined)) {
    return buildRigLinkedMesh(att as RigLinkedMeshAttachment, placeholder, where, ctx);
  }
  if (type === 'region') return buildRigRegion(att as RigRegionAttachment, placeholder, where, ctx);
  if (type === 'mesh') return buildRigMesh(att as RigMeshAttachment, placeholder, where, ctx);
  if (type === 'boundingbox') return buildRigBoundingBox(att as RigBoundingBoxAttachment, where, ctx);
  if (type === 'clipping') return buildRigClipping(att as RigClippingAttachment, where, ctx);
  if (type === 'path') {
    const path = att as RigPathAttachment;
    return buildRigPath(path, buildVertexGeometry(path, where, ctx), where, ctx);
  }
  if (DEFERRED_ATTACHMENTS[type] !== undefined) throw new NotImplementedError(deferredAttachmentRefusal(type, where, ''), 'CE_COMPILE_ATTACHMENT_TYPE_DEFERRED');
  const near = nearMisses(type, SPINE_ATTACHMENT_TYPES);
  throw new CompileError(
    `${where}: attachment type "${type}" is not one of the ${SPINE_ATTACHMENT_TYPES.length} the Spine 4.3 format ` +
      `defines (${SPINE_ATTACHMENT_TYPES.join(', ')}). ` +
      (near.length ? `Did you mean ${near.map((n) => JSON.stringify(n)).join(' or ')}? ` : '') +
      'The parser matches no case for it, `readAttachment` returns null (`SkeletonJson.ts:653`), and the ' +
      'attachment is dropped from the skeleton without a word.' +
      // The one near-miss worth naming outright, because it is a real word in
      // this format standing one level up from where it was written.
      (type === 'sequence'
        ? ' "sequence" is a KEY on a region or a mesh rather than a type of its own (docs/SPEC_COVERAGE.md part 1-6).'
        : ''), 'CE_COMPILE_ATTACHMENT_TYPE_UNKNOWN',
  );
}

/** The refusal for a type the format has and rigc has not built. */
function deferredAttachmentRefusal(type: string, where: string, how: string): string {
  return (
    `${where}: this attachment is a "${type}"${how} — ${DEFERRED_ATTACHMENTS[type]}. ` +
    `rigc does not emit it yet, deliberately: it emits ${EMITTED_ATTACHMENT_TYPES.join(', ')}, and a point ` +
    'appears nowhere in the benchmark corpus, so it is not on the ' +
    "ladder's critical path. docs/SPEC_COVERAGE.md part 1-6 is the row this sentence reads " +
    'from, and it is what an implementation would have to carry.'
  );
}

/**
 * The polygon a bounding box, a clipping attachment or a path carries, as the
 * model's `ModelVertices`.
 *
 * 🚨 `vertexCount` is required, and everything else here is a cross-check of it.
 * The parser reads `map.vertexCount << 1` and hands that to `readVertices` as the
 * length to expect (`:552`, `:632`) — so with the field absent it expects 0,
 * takes the weighted branch, decodes the coordinate list as
 * `boneCount, (index, x, y, weight) × n`, and returns an attachment holding
 * whatever that garbage produced. It loads. It draws nothing (a bounding box
 * never did) and clips nothing, or clips the wrong shape, in complete silence.
 *
 * The two encodings are the mesh's — `bindNamedWeights` is the same function —
 * because they are the same field with the same trap: `readVertices` decides
 * weighted vs unweighted by a length comparison alone, and a coincidental match
 * reads weight data as coordinates. The model says which one it is outright.
 */
function buildVertexGeometry(att: RigVertexGeometry, where: string, ctx: AttachmentContext): ModelVertices {
  const count = att.vertexCount;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 3) {
    throw new CompileError(
      `${where}: vertexCount is ${JSON.stringify(count)}; a polygon needs at least 3 vertices, stated outright — ` +
        'the field has no parser default, and an absent one reads as 0 and takes the polygon with it', 'CE_COMPILE_POLYGON_VERTEX_COUNT_INVALID',
    );
  }
  if (att.vertices && att.weights) {
    throw new CompileError(
      `${where}: geometry comes as "vertices" or as "weights", never both — "weights" is the by-name form of the same data`, 'CE_COMPILE_VERTEX_GEOMETRY_SOURCES_CONFLICT',
    );
  }
  if (att.weights) {
    if (att.boneIndexing === 'raw') {
      throw new CompileError(`${where}: "boneIndexing": "raw" describes a "vertices" run; "weights" always binds by name`, 'CE_COMPILE_NAMED_WEIGHTS_RAW_INDEXING');
    }
    if (att.weights.length !== count) {
      throw new CompileError(`${where}: weights cover ${att.weights.length} vertices but vertexCount is ${count}`, 'CE_COMPILE_POLYGON_WEIGHT_VERTEX_COUNT');
    }
    return { weighted: true, bindings: bindNamedWeights(att.weights, where, ctx) };
  }
  const raw = att.vertices;
  if (!raw || raw.length === 0) {
    throw new CompileError(`${where}: needs geometry — "vertices" (x, y per vertex) or "weights" (bound by name)`, 'CE_COMPILE_POLYGON_GEOMETRY_MISSING');
  }
  const unweighted = raw.length === count * 2;
  if (!unweighted) {
    if (att.boneIndexing !== 'raw') {
      throw new CompileError(
        `${where}: vertexCount ${count} wants ${count * 2} unweighted numbers and "vertices" holds ${raw.length}. ` +
          'The parser reads that as a WEIGHTED run, whose bone INDEXES point into the emitted bone array — a list ' +
          'the spec never writes, so inserting a bone rebinds every vertex in silence. ' +
          'Give the bindings by name as "weights": [[{ "bone": …, "x": …, "y": …, "weight": … }, …], …], ' +
          'fix vertexCount, or say "boneIndexing": "raw" on this attachment to keep the index form deliberately.', 'CE_COMPILE_POLYGON_WEIGHTED_RUN_IMPLICIT',
      );
    }
    // A raw run still has to decode to exactly `vertexCount` vertices, or the
    // count and the polygon disagree and the parser believes the count.
    checkRawRunShape(raw, count, `vertexCount is ${count}`, where);
  }
  for (const n of raw) {
    if (!Number.isFinite(n)) throw new CompileError(`${where}: the vertex array holds a non-finite value ${String(n)}`, 'CE_COMPILE_VERTEX_VALUE_NONFINITE');
  }
  if (unweighted) return { weighted: false, xy: raw.map(f32) };
  const bindings = bindRawRun(raw.map(f32), ctx.bones, where);
  // Register the bones it binds so the mesh-bone reports stay complete.
  for (const vertex of bindings) for (const binding of vertex) ctx.meshBones.add(binding.bone);
  return { weighted: true, bindings };
}

/**
 * Refuse a raw weighted run whose shape is not `vertices` vertices of
 * `boneCount, (boneIndex, x, y, weight) × boneCount` each. `countSays` is the
 * clause naming where the expected count came from.
 */
function checkRawRunShape(raw: readonly number[], vertices: number, countSays: string, where: string): void {
  let decoded = 0;
  for (let i = 0; i < raw.length; decoded++) {
    const bones = raw[i++];
    if (!Number.isInteger(bones) || bones < 1) {
      throw new CompileError(`${where}: the raw weighted run has a bone count of ${String(bones)} at index ${i - 1}`, 'CE_COMPILE_RAW_WEIGHT_BONE_COUNT_INVALID');
    }
    i += bones * 4;
    if (i > raw.length) {
      throw new CompileError(
        `${where}: the raw weighted run is truncated — vertex ${decoded} claims ${bones} bone(s) and the array ends first`, 'CE_COMPILE_RAW_WEIGHT_RUN_TRUNCATED',
      );
    }
  }
  if (decoded !== vertices) {
    throw new CompileError(`${where}: the raw weighted run decodes to ${decoded} vertices but ${countSays}`, 'CE_COMPILE_RAW_WEIGHT_VERTEX_COUNT_MISMATCH');
  }
}

/**
 * Decode an authored raw run (`"boneIndexing": "raw"`) to bindings by name, ONCE,
 * at intake, against the model's bone order — the order the emitter writes the
 * indexes back in, so the emitted run is the run the spec stated.
 *
 * The shape is already checked (`checkRawRunShape`). An index that names no bone
 * — past the end of the list, negative, fractional — is refused here with the
 * sentence the path-length measurement used to raise for it; before issue #917
 * every other reader of the run skipped it at compile time and left it to the
 * gate (`A20` on a mesh, `A33` on the other three).
 */
function bindRawRun(run: readonly number[], bones: readonly ModelBone[], where: string): ModelBinding[][] {
  const out: ModelBinding[][] = [];
  for (let i = 0; i < run.length; ) {
    const count = run[i++];
    const vertex: ModelBinding[] = [];
    for (let k = 0; k < count; k++, i += 4) {
      const bone = bones[run[i]];
      if (bone === undefined) {
        throw new CompileError(`${where}: vertex ${out.length} binds bone index ${run[i]}, which is not in the bone list`, 'CE_COMPILE_RAW_WEIGHT_BONE_INDEX_UNKNOWN');
      }
      vertex.push({ bone: bone.name, x: run[i + 1], y: run[i + 2], weight: run[i + 3] });
    }
    out.push(vertex);
  }
  return out;
}

function buildRigBoundingBox(
  att: RigBoundingBoxAttachment,
  where: string,
  ctx: AttachmentContext,
): ModelBoundingBoxAttachment {
  const out: ModelBoundingBoxAttachment = {
    kind: 'boundingbox',
    vertexCount: att.vertexCount,
    vertices: buildVertexGeometry(att, where, ctx),
  };
  if (att.color !== undefined) out.editorColor = att.color;
  return out;
}

function buildRigClipping(
  att: RigClippingAttachment,
  where: string,
  ctx: AttachmentContext,
): ModelClippingAttachment {
  if (att.end !== undefined) {
    // `skeletonData.findSlot` returns null on a miss and the parser assigns that
    // null (`:626-627`), so a typo does not fail — the clip simply never ends and
    // takes every slot below it out of the frame.
    if (typeof att.end !== 'string' || !ctx.slotNames.has(att.end)) {
      throw new CompileError(
        `${where}: end names slot ${JSON.stringify(att.end)}, which this rig does not declare; ` +
          'a miss loads as null and the clip then runs to the bottom of the draw order', 'CE_COMPILE_CLIPPING_END_SLOT_UNKNOWN',
      );
    }
  }
  // Field order is the emitter's (`emitClipping`); a present key here is one the
  // spec declared.
  const out: ModelClippingAttachment = {
    kind: 'clipping',
    ...(att.end !== undefined ? { end: att.end } : {}),
    ...(att.convex !== undefined ? { convex: att.convex } : {}),
    ...(att.inverse !== undefined ? { inverse: att.inverse } : {}),
    vertexCount: att.vertexCount ?? 0,
    vertices: att.alphaClip === undefined ? buildVertexGeometry({ ...att, vertexCount: att.vertexCount! }, where, ctx) : { weighted: false, xy: [] },
  };
  if (att.alphaClip !== undefined) {
    const fields = ['vertexCount', 'vertices', 'weights', 'boneIndexing'] as const;
    const present = fields.filter((key) => att[key] !== undefined);
    if (present.length || att.convex === true || att.inverse === true) throw new CompileError(`${where}: alphaClip conflicts with [${present.join(', ')}], convex=${att.convex}, inverse=${att.inverse}; required ordinary inside clipping with generated geometry only. Remove authored geometry/flags.`, 'CE_COMPILE_ALPHA_CLIP_CONFLICT');
    ctx.pendingAlphaClips.push({ spec: att.alphaClip, out, where, ctx });
  }
  if (att.color !== undefined) out.editorColor = att.color;
  return out;
}

/**
 * A mesh attachment's `path` and `color` — the two values every mesh builder
 * spreads into its record, and which `emitMesh` (`src/emit_spine.ts`) writes
 * right after `type` (issue #791; the position moved to the emitter with #917).
 *
 * 🔬 The editor writes a mesh `type, path, color, uvs, …`: right after `type`,
 * `path` before `color` — measured on a production set (#791), not on
 * `examples/`. There 18 meshes whose `path` differs from their name wrote it
 * second and 1 mesh with a `color` wrote that second; no object carried both, so
 * `path` before `color` is the order the two measured positions leave, not a
 * third measurement. The twelve exports carry neither key on a mesh, which is
 * why `EDITOR_KEY_ORDER`'s `mesh attachment` row does not list them: an unlisted
 * key keeps its constructor's index, so the position is stated in the one
 * constructor that writes the bytes, `emitMesh`, and the row stays what the
 * public exports derive.
 *
 * ⚠️ Not a linked mesh's, and not a region's. Neither was in the measured set —
 * a region's `path` stays where `buildRigRegion` puts it, a linked mesh's
 * keys where `buildRigLinkedMesh` does — because the analogy to a mesh is
 * obvious and it is not a measurement.
 */
function meshTextureKeys(att: { name?: string; path?: string; image?: string; color?: string }, placeholder: string): Pick<ModelMeshAttachment, 'path' | 'color'> {
  const out: Pick<ModelMeshAttachment, 'path' | 'color'> = {};
  const path = attachmentPath(att, placeholder);
  if (path !== undefined) out.path = path;
  if (att.color !== undefined) out.color = att.color;
  return out;
}

function buildRigMesh(
  att: RigMeshAttachment,
  placeholder: string,
  where: string,
  ctx: AttachmentContext,
): ModelMeshAttachment {
  const authored =
    att.uvs !== undefined || att.triangles !== undefined || att.vertices !== undefined || att.weights !== undefined;
  if (authored && att.generator) {
    throw new CompileError(`${where}: a mesh is either authored geometry or a generator, never both`, 'CE_COMPILE_MESH_AUTHORED_AND_GENERATED');
  }
  if (att.generator) {
    if (att.depth !== undefined) {
      throw new CompileError(`${where}: attachment "depth" describes authored geometry; a generated mesh states its depth on the contour or grid generator instead`, 'CE_COMPILE_DEPTH_AUTHORED_REQUIRED');
    }
    return buildGeneratedMesh(att, att.generator, placeholder, where, ctx);
  }
  if (att.vertices && att.weights) {
    throw new CompileError(
      `${where}: a mesh gives geometry as "vertices" or as "weights", never both — "weights" is the by-name form of the same data`, 'CE_COMPILE_MESH_GEOMETRY_SOURCES_CONFLICT',
    );
  }
  if (!att.uvs || !att.triangles || !(att.vertices || att.weights)) {
    throw new CompileError(`${where}: an authored mesh needs uvs, triangles and vertices or weights (or a "generator")`, 'CE_COMPILE_MESH_GEOMETRY_MISSING');
  }
  const uvCount = att.uvs.length;
  let vertices: ModelVertices;
  let boundBones: string[] = [];
  if (att.weights) {
    if (att.boneIndexing === 'raw') {
      throw new CompileError(`${where}: "boneIndexing": "raw" describes a "vertices" run; "weights" always binds by name`, 'CE_COMPILE_NAMED_WEIGHTS_RAW_INDEXING');
    }
    if (att.weights.length !== uvCount / 2) {
      throw new CompileError(
        `${where}: weights cover ${att.weights.length} vertices but there are ${uvCount / 2} uv pairs`, 'CE_COMPILE_MESH_WEIGHT_UV_COUNT',
      );
    }
    vertices = { weighted: true, bindings: bindNamedWeights(att.weights, where, ctx) };
    boundBones = [...new Set(att.weights.flat().map((b) => b.bone))];
  } else {
    const raw = att.vertices!;
    // An unweighted mesh is one x,y per uv pair. It names no bone, so there is
    // nothing here to rebind and nothing to opt into.
    const weighted = raw.length !== uvCount;
    if (weighted && att.boneIndexing !== 'raw') {
      throw new CompileError(
        `${where}: this mesh's "vertices" is a weighted run, whose bone INDEXES point into the emitted bone array — ` +
          'a list the spec never writes, so inserting a bone rebinds every vertex in silence. ' +
          'Give the bindings by name as "weights": [[{ "bone": …, "x": …, "y": …, "weight": … }, …], …], ' +
          'or say "boneIndexing": "raw" on this attachment to keep the index form deliberately.', 'CE_COMPILE_MESH_WEIGHTED_RUN_IMPLICIT',
      );
    }
    if (weighted) {
      // Decoded to names once, here, against the model's bone order — which is
      // the order the emitter writes the indexes back in, so the emitted run is
      // the run the spec stated. A run the model cannot hold is refused by name
      // rather than left to `A20` at the gate (issue #917).
      checkRawRunShape(raw, uvCount / 2, `there are ${uvCount / 2} uv pairs`, where);
      const bindings = bindRawRun(raw.map(f32), ctx.bones, where);
      vertices = { weighted: true, bindings };
      boundBones = [...new Set(bindings.flat().map((b) => b.bone))];
    } else {
      vertices = { weighted: false, xy: raw.map(f32) };
    }
  }
  const { hull, edges } = authoredHullAndEdges(att, uvCount / 2, att.triangles, where, { skin: ctx.skinName, slot: ctx.slotName, placeholder });
  // `width`/`height` are the size of the image the mesh is drawn on. Stated
  // wins; otherwise the PNG the attachment names, already measured for the
  // atlas — the same `CompiledImage.width` a region reads, so a page with a
  // `scale:` yields the drawing's size and not its texels. With neither stated
  // nor measurable it is a refusal, as it is for a region: 0 is not a size the
  // spec stated, and the editor shows whatever is written here as the image's
  // dimensions (it showed 32x32, its missing-image placeholder, for a 0x0 mesh).
  const img = att.image === undefined ? undefined : atlasedImage(att.image, where, ctx);
  const seqSize = att.sequence === undefined ? null : sequenceFrameSize(sequenceFrames(att, placeholder, where, ctx), att, where);
  const width = seqSize !== null ? seqSize.width : (att.width ?? img?.width);
  const height = seqSize !== null ? seqSize.height : (att.height ?? img?.height);
  if (width === undefined || height === undefined) {
    throw new CompileError(
      `${where}: a mesh needs width and height — give them, or give an "image" and rigc will measure the PNG`, 'CE_COMPILE_MESH_SIZE_MISSING',
    );
  }
  const out: ModelMeshAttachment = {
    kind: 'mesh',
    ...meshTextureKeys(att, placeholder),
    uvs: att.uvs.map(f32),
    triangles: att.triangles,
    vertices,
    hull,
    edges,
    width: f32(width),
    height: f32(height),
  };
  if (att.sequence !== undefined) out.sequence = buildSequence(att.sequence);
  let depth: ReturnType<typeof sampleMeshDepth> | undefined;
  if (att.depth !== undefined) {
    if (img === undefined) {
      throw new CompileError(`${where}: an authored mesh with "depth" needs an "image" to locate the part's pixel grid`, 'CE_COMPILE_DEPTH_IMAGE_REQUIRED');
    }
    const anchor = ctx.transforms.get(ctx.anchorBone);
    if (!anchor) throw new CompileError(`${where}: slot bone "${ctx.anchorBone}" has no setup transform`, 'CE_COMPILE_SLOT_SETUP_TRANSFORM_MISSING');
    const geometry = deformGeometryOf(out, where, ctx.transforms, anchor);
    if (geometry.setup === null) {
      throw new CompileError(`${where}: depth needs resolved setup positions — ${geometry.setupWhy}`, 'CE_COMPILE_DEFORM_TRANSFORM_SETUP_UNRESOLVED');
    }
    const world = geometry.setup;
    const plate = partPlate(img);
    const toArt = img.width / plate.width;
    // The generator's window is centred on the slot bone's setup WORLD origin.
    // UVs describe texture placement, not a vertex's position in that window.
    const points: Array<[number, number]> = [];
    for (let v = 0; v < world.length; v += 2) {
      points.push([(world[v] - anchor.worldX + img.width / 2) / toArt,
        (img.height / 2 - (world[v + 1] - anchor.worldY)) / toArt]);
    }
    depth = sampleMeshDepth(att.depth, where, 'authored', points, att.triangles,
      (px, py) => [anchor.worldX + px * toArt - img.width / 2, anchor.worldY + img.height / 2 - py * toArt],
      img.pageGrid === undefined ? plateAlpha(plate) : { unlocated: img.pageGrid.said },
      sheetGridOf(img, plate), ctx,
      Array.from({ length: world.length / 2 }, (_, v) => [world[2 * v], world[2 * v + 1]]));
    geometry.depth = depth.z;
    ctx.depths.set(`${ctx.skinName}/${ctx.slotName}/${placeholder}`, { z: depth.z, geometry });
  }
  // Register it as `authored`: geometry rigc did not build and whose topology it
  // therefore gets to assume nothing about. The generator-topology assertions
  // read this and skip rather than measuring a ring that was never a ring.
  ctx.meshBones.add(ctx.anchorBone);
  for (const name of boundBones) ctx.meshBones.add(name);
  const measured = measureAuthoredFit(att, ctx);
  const fit = measured === null || 'withheld' in measured ? null : measured;
  ctx.meshes.push({
    slot: ctx.slotName,
    kind: 'authored',
    ...(depth === undefined ? {} : { depth: depth.summary }),
    attachments: [ctx.slotName],
    vertices: uvCount / 2,
    triangles: att.triangles.length / 3,
    bones: boundBones.length ? boundBones : [ctx.anchorBone],
    coverage: fit === null ? undefined : f32(fit.coverage),
    ...(fit === null ? {} : drawingOvershoot(fit.overshoot, fit.pageScale)),
    ...(measured !== null && 'withheld' in measured ? { fitWithheld: measured.withheld } : {}),
  });
  return out;
}

/**
 * Invoke a `src/mesh.ts` builder from rig-spec data.
 *
 * ⚠️ This is the path a skeleton with NO cut manifest takes. A cut that has one
 * invokes the same builders through the manifest's `mesh` block instead, because
 * everything the builders need — the mask contour, the aperture centre, the part
 * window — is measured art, and measured art has exactly one home.
 */
function buildGeneratedMesh(
  att: RigMeshAttachment,
  generator: NonNullable<RigMeshAttachment['generator']>,
  placeholder: string,
  where: string,
  ctx: AttachmentContext,
): ModelMeshAttachment {
  if (generator.kind === 'contour') return buildContourAttachment(meshPolicy, att, generator, placeholder, where, ctx);
  if (generator.kind === 'grid') return buildGridAttachment(meshPolicy, att, generator, placeholder, where, ctx);
  if (generator.kind === 'segments') return buildSegmentsAttachment(meshPolicy, att, generator, placeholder, where, ctx);
  const controls = generator.kind === 'ring' ? generator.controls : generator.chain;
  // Resolving the bone and its setup transform is one step with two named
  // refusals, because the ring's control angles need the transform and the bind
  // needs the bone — and the two must refuse a bone the rig lacks in the same
  // words whichever of them asks for it first.
  // Two readings of one bone (issue #1021): the runtime's matrices to bind
  // through, and the exact frame to measure the control angles in.
  const resolve = (name: string, frames: Map<string, BoneTransform> = ctx.transforms): BoneTransform => {
    if (!ctx.bones.some((b) => b.name === name)) throw new CompileError(`${where}: mesh bone "${name}" is not in the rig's bone list`, 'CE_COMPILE_MESH_BONE_UNKNOWN');
    const transform = frames.get(name);
    if (!transform) throw new CompileError(`${where}: no setup transform for mesh bone "${name}"`, 'CE_COMPILE_MESH_BONE_TRANSFORM_MISSING');
    return transform;
  };
  const refFor = (name: string): MeshBoneRef => {
    const transform = resolve(name);
    return { name, toBind: (wx, wy) => toBoneLocal(transform, wx, wy) };
  };
  // The generator works in part-local pixels, y down. Without a manifest there is
  // no crop to flip against, so the part window is centred on its own slot bone.
  // `place` is that placement and `toPartLocal` is its inverse — which is the
  // conversion a control bone's own position has to come back through before its
  // angle about the aperture means anything (issue #684).
  const [w, h] = generator.size;
  const anchor = ctx.transforms.get(ctx.anchorBone);
  if (!anchor) throw new CompileError(`${where}: slot bone "${ctx.anchorBone}" has no setup transform`, 'CE_COMPILE_SLOT_SETUP_TRANSFORM_MISSING');
  const place = (px: number, py: number): [number, number] => [anchor.worldX + px - w / 2, anchor.worldY + h / 2 - py];
  // The inverse a control angle is measured through, in the exact frame: the
  // anchor's and the control's positions as the spec put them, not as the
  // runtime's last bits put them (issue #1021).
  const exactAnchor = resolve(ctx.anchorBone, ctx.exactFrames);
  const toPartLocal = (wx: number, wy: number): [number, number] => [wx - exactAnchor.worldX + w / 2, exactAnchor.worldY + h / 2 - wy];
  let geometry;
  try {
    geometry =
      generator.kind === 'ribbon'
        ? buildRibbonMesh({ size: generator.size, rows: generator.rows, chainCount: generator.chain.length })
        : buildRingMesh({
            hull: generator.hull,
            center: generator.center,
            inner: generator.inner,
            size: generator.size,
            bias: generator.bias,
            controlAngles: ringControlAngles(controls, generator.center, (name) => {
              const transform = resolve(name, ctx.exactFrames);
              return toPartLocal(transform.worldX, transform.worldY);
            }),
          });
  } catch (err) {
    if (err instanceof MeshError) throw new CompileError(`${where}: ${err.message}`, 'CE_COMPILE_RING_RIBBON_GENERATOR_INVALID');
    throw err;
  }
  const vertices = bindWeightedVertices(
    geometry,
    // The world point is an INTERMEDIATE — `toBind` makes it local and the
    // result is what is emitted, through `f32` below — so it carries the double.
    // Quantising it here rounded a point near 300 world units to its float, 4
    // float steps of the LOCAL coordinate emitted from it (issue #716).
    (px, py) => place(px, py),
    { anchor: refFor(ctx.anchorBone), controls: controls.map(refFor) },
  );
  ctx.meshBones.add(ctx.anchorBone);
  for (const name of controls) ctx.meshBones.add(name);
  ctx.meshes.push({
    slot: ctx.slotName,
    kind: geometry.kind,
    attachments: [ctx.slotName],
    vertices: geometry.uvs.length / 2,
    triangles: geometry.triangles.length / 3,
    bones: [ctx.anchorBone, ...controls],
  });
  const out: ModelMeshAttachment = {
    kind: 'mesh',
    ...meshTextureKeys(att, placeholder),
    uvs: geometry.uvs.map(f32),
    triangles: geometry.triangles,
    vertices: bindingsOnF32(vertices),
    ...generatedHullAndEdges(geometry, where),
    width: f32(w),
    height: f32(h),
  };
  return out;
}

function sampleMeshDepth(spec: RigDepthMap, where: string, ...inputs: DepthInputs) {
  if (typeof spec.image !== 'string' || spec.image.length === 0) {
    throw new CompileError(`${where}: the depth block has no "image"; it is the sheet to sample, relative to the rig's images directory`, 'CE_COMPILE_DEPTH_IMAGE_MISSING');
  }
  if (spec.near !== 'white' && spec.near !== 'black') {
    throw new CompileError(
      `${where}: the depth block says "near": ${JSON.stringify(spec.near)}; it is "white" or "black". Both ` +
        'conventions are in use, and a sheet read with the wrong one turns the part inside out with every gate green.', 'CE_COMPILE_DEPTH_NEAR_INVALID',
    );
  }
  const tone: DepthTone = {
    gamma: spec.gamma ?? DEPTH_TONE_IDENTITY.gamma,
    contrast: spec.contrast ?? DEPTH_TONE_IDENTITY.contrast,
    bias: spec.bias ?? DEPTH_TONE_IDENTITY.bias,
  };
  try {
    checkTone(tone, where);
    checkZScale(spec.zScale, where);
  } catch (err) {
    if (err instanceof DepthError) throw new CompileError(err.message, 'CE_COMPILE_DEPTH_TONE_SCALE_INVALID');
    throw err;
  }
  return sampleDepthSheet(spec, where, tone, ...inputs);
}

/** Defaults for the `contour` generator's optional parameters, stated once. */
const CONTOUR_DEFAULTS = { margin: 1, maxVertices: 64, alpha: 1 } as const;

function segmentsInfluenceOf(i: InfluenceInput, where: string): SegmentsInfluence {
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

const meshPolicy = { segmentsInfluenceOf, meshTextureKeys, sampleMeshDepth, contourDefaults: CONTOUR_DEFAULTS };

/**
 * 4.3 puts every constraint in one array and branches on `type`. An entry whose
 * type matches no case is dropped with no error and no `default:` branch, so an
 * unimplemented type is refused here by name rather than emitted and lost.
 */
function buildRigConstraint(spec: RigConstraintInput, ctx: ConstraintContext): ModelConstraint {
  const where = `rig constraint "${spec.name}"`;
  const build = constraintBuilders(spec, ctx, where);
  if (spec.type === 'ik') return build.ik(spec.scaleY);
  if (spec.type === 'transform') return build.transform();
  if (spec.type === 'path') return build.path({
    positionMode: spec.positionMode,
    spacingMode: spec.spacingMode,
    rotateMode: spec.rotateMode,
  });
  if (spec.type === 'slider') return build.slider(spec.property);
  if (spec.type === 'physics') return build.physics(spec.scaleY);
  // Every type 4.3 has is implemented, so this is now only reachable from a typo
  // — and a typo is exactly what the parser drops in silence (no `default:`
  // branch, `:148-367`), which is why the refusal stays.
  throw new NotImplementedError(
    `${where}: constraint type ${JSON.stringify(spec.type)} is not one Spine 4.3 knows. ` +
      'The five are: ik, transform, path, physics, slider. An unrecognised type matches no case in the parser and ' +
      'the constraint is dropped without a word.', 'CE_COMPILE_CONSTRAINT_TYPE_UNKNOWN',
  );
}

/** Check the stored time before compiling a slot key's value. */
function slotKeyTime(where: string, track: MotionValueTrack, i: number, shift: number, duration: number, out: ModelKey[]): number {
  const key = track.keys[i];
  const time = keyTime(key.t + shift);
  if (i > 0 && time <= (out[i - 1].time as number)) refuseKeyOrder(where, track.keys, i, time, out[i - 1].time as number);
  checkKeyTime(where, time, key.t, duration);
  return time;
}

function compileTrack(
  track: MotionValueTrack,
  motion: MotionSpec,
  animName: string,
  duration: number,
  target: string,
  shift: number,
  attachments: SlotAttachmentIndex,
  darkSlots: ReadonlySet<string>,
): ModelKey[] {
  const where = `animation "${animName}" slot "${target}" ${track.property}`;
  const shape = slotTrackShape(track.property, animName, target);
  return compileSlotTrack(slotKeyTime, track, motion, where, shape, duration, target, shift, attachments, darkSlots);
}
