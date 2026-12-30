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
import { basename, dirname, join, relative, resolve } from 'node:path';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import {
  DEPTH_TONE_IDENTITY,
  DepthError,
  checkTone,
  checkZScale,
  depthDigest,
  sampleLevel,
  toneLevel,
  turnCeiling,
  type DepthMap,
  type DepthNear,
  type DepthTone,
} from './depth.ts';
import { CompileError, NotImplementedError } from './errors.ts';
import { f32 } from './core/float32.ts';
import { parseJsonWithPosition } from './json-position.ts';
// The "did you mean" list on a missing atlas region, from the one implementation
// of it — the same search serves `refuseUnknownKeys`, and a second copy here with
// a threshold edited is how such a pair drifts apart.
import { dottedPath, nearMisses, refuseNumbersTheFileCannotCarry, refuseValuesOfTheWrongType, refuseValuesOutsideTheirSet, type ShapeVisit } from './keys.ts';
import {
  MANIFEST_ENUMS,
  MANIFEST_TYPES,
  type CompileResult,
  type CompiledImage,
  type DroppedState,
  type FaceManifest,
  type MotionDeformTrack,
  type MotionDrawOrderKey,
  type MotionEventKey,
  type MotionIkTrack,
  type MotionSequenceTrack,
  type MotionSpec,
  type MotionTransformTrack,
  type MotionValueTrack,
  type RigInfo,
} from './types.ts';
import { EVERY_GLOBAL_PHYSICS, parseMotionSpec } from './motion.ts';
import {
  constraintAt,
  declaresNoStage,
  deformSliderCombinationProblem,
  parseRigSpec,
  RIG_FROM_PROPERTIES,
  RIG_PATH_POSITION_MODES,
  RIG_PATH_ROTATE_MODES,
  RIG_PATH_SPACING_MODES,
  RIG_SCALE_Y_MODES,
  RIG_SKIN_CONSTRAINT_KEYS,
  splitRigSkin,
  type RigAttachment,
  type RigBoundingBoxAttachment,
  type RigClippingAttachment,
  type RigEvent,
  type RigLinkedMeshAttachment,
  type RigMeshAttachment,
  type RigSegmentsFalloff,
  RIG_INFLUENCE_SHAPES,
  type RigPathAttachment,
  type RigRegionAttachment,
  type RigSequence,
  type RigSpec,
  type RigVertexGeometry,
  type RigDepthMap,
  type RigSoftRegion,
} from './rig.ts';
import {
  buildContourMesh,
  buildGridMesh,
  buildRibbonMesh,
  buildRingMesh,
  bindWeightedVertices,
  measureAuthoredMeshFit,
  MeshError,
  ringControlAngles,
  buildSegmentsLattice,
  segmentShares,
  influenceShares,
  type MeshBoneRef,
  type EntrySegment,
  type SegmentsInfluence,
  type SegmentsFalloff,
  type MeshGeometry,
  type MeshVertexWeight,
} from './mesh.ts';
import { Plate, readPlate } from '../tools/plate.ts';
import { canonicalAtlasShape, rewritePageNames } from './atlas.ts';
import {
  float32Step,
  physicsKeyRefusal,
  SLOT_COLOR_CHANNELS,
} from './timelines.ts';
import { evaluateDeformTransform, type DeformSoftMask } from './deformgen.ts';
import {
  computeExactFrameTransforms,
  computeWorldTransforms,
  cropToSpineY,
  screenToSpineDegrees,
  toBoneLocal,
  toBoneLocalVector,
  toWorld,
  TransformError,
  type BoneTransform,
} from './transform.ts';
import { emitSkeleton, type SkeletonHeader } from './emit_spine.ts';
import { PHYSICS_PARAMS, UNSTATED_REFERENCE_SCALE } from './keyorder.ts';
import { setupBounds, type CoreBounds } from './core/raw.ts';
import { CoreInputError, readModel } from './core/index.ts';
import {
  modelDocument,
  type CarriedFromCompileResult,
  type CompiledAnimation,
  type CompiledModel,
  type ModelAttachmentTimelines,
  type ModelBinding,
  type ModelBone,
  type ModelBoundingBoxAttachment,
  type ModelClippingAttachment,
  type ModelConstraint,
  type ModelConstraintKind,
  type ModelEditorOrder,
  type ModelEvent,
  type ModelKey,
  type ModelMeshAttachment,
  type ModelPathAttachment,
  type ModelSkin,
  type ModelSlot,
  type ModelStage,
  type ModelTimelines,
  type ModelVertices,
  type SkinTable,
  type SkinTableEntry,
} from './model.ts';

import { createEditorOrders, DEFAULT_SKIN, NAME_FOLDER } from './compile/editor-order.ts';
export { keyedOrder, skinsInFileOrder, type OrderedDocument } from './compile/editor-order.ts';
import {
  onModelGrid,
  headerBoxNumber,
  keyTime,
  checkKeyTime,
  rgbaHex,
  COLOUR_KEYS,
  colourKey,
  CHANNEL_WORDS,
  type ValueTrackShape,
  BONE_TRACKS,
  slotTrackShape,
  CONSTRAINT_TRACK_FAMILIES,
  type ConstraintTrackFamily,
  constraintFamilyOf,
  type ConstraintChannel,
  type ConstraintTimelineShape,
  CONSTRAINT_TIMELINES,
  PHYSICS_COMPONENTS,
  easingCurve,
} from './compile/keys-colour.ts';
export { headerBoxNumber, SLOT_TRACKS, PHYSICS_COMPONENTS, bezierForChannel } from './compile/keys-colour.ts';
import {
  skeletonImagesPath,
  buildAtlasText,
  fromLoosePng,
  readAtlasIn,
  resolveFromAtlas,
  partPlate,
  plateAlpha,
} from './compile/atlas-source.ts';
export { relativeImagesPath, buildAtlasText } from './compile/atlas-source.ts';

import {
  sequenceFrameRegion,
  resolveLinkedMeshes,
  buildRigLinkedMesh,
  buildRigRegion,
  attachmentPath,
  atlasedImage,
  sequenceFrameSize,
  sequenceFrames,
  buildSequence,
} from './compile/texture-attachments.ts';
import { rigSlotOf, isBasePlate, meshControlBones, checkAxisSelfConsistency, buildMesh, placeRegion } from './compile/manifest-attachments.ts';
import { partWindow, buildBone } from './compile/bones.ts';
import { refuseDefaultSkinContests, withStatedName } from './compile/skin-names.ts';
import { type PendingLink, type PendingAlphaClip, type AttachmentContext } from './compile/attachment-context.ts';
import {
  resolveStageBox,
  resolveAlphaClips,
  oneBoneOrderPerAttachment,
  bindNamedWeights,
  statedPathLengths,
  pathCurveLengths,
  pathChain,
  bindingsOnF32,
} from './compile/vertex-attachments.ts';
import { type DeformGeometry, deformGeometryOf, setupWorldVertices } from './compile/deform-geometry.ts';
import { checkMotionGroups, resolveTargets, resolveMemberTrack } from './compile/motion-groups.ts';
import { authoredHullAndEdges, measureAuthoredFit, drawingOvershoot, generatedHullAndEdges } from './compile/mesh-geometry.ts';
export { pathChain, pathCurveLengths } from './compile/vertex-attachments.ts';
export { sequenceFrameRegion } from './compile/texture-attachments.ts';
export { deformGeometryOf, type DeformGeometry } from './compile/deform-geometry.ts';

export { CompileError, NotImplementedError, f32 };

/** The spine-core line the validator round-trips through. */
export const SPINE_VERSION = '4.3.13';

const FRAME = 1 / 60;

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
 * What a dropped state says was consulted and came up empty.
 *
 * ⭐ One renderer, because two printers and a refusal all say this same fact and
 * they used to be three separate expressions. The `--atlas-in` half is the
 * reason it matters: a build that resolved parts against a pack opened no PNG,
 * so "no PNG at parts/x.png" would be a false statement about it and would send
 * the reader to a directory instead of to the pack that is short a region.
 */
export function droppedStateReason(dropped: DroppedState): string {
  return dropped.why ?? `no PNG at ${dropped.path}`;
}

/**
 * Every node of a cut manifest that `MANIFEST_TYPES` has a row for, in document
 * order, named by its dotted path (`parts[2].mesh.center[1]`). A node that is
 * not an object is skipped: whether it should have been one is the reader's
 * refusal, and the rows below it have nothing to type.
 */
function manifestShapeVisits(manifest: unknown): ShapeVisit[] {
  const visits: ShapeVisit[] = [];
  const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const at = (node: unknown, shape: keyof typeof MANIFEST_TYPES, path: Array<string | number>): void => {
    if (isRecord(node)) visits.push({ node, shape, name: (tail) => dottedPath([...path, ...tail]) });
  };
  if (!isRecord(manifest)) return visits;
  at(manifest, 'FaceManifest', []);
  for (const field of ['crop', 'axis', 'stroke', 'roi'] as const) at(manifest[field], `FaceManifest.${field}`, [field]);
  for (const [i, part] of (Array.isArray(manifest.parts) ? manifest.parts : []).entries()) {
    at(part, 'FaceManifestPart', ['parts', i]);
    if (!isRecord(part)) continue;
    at(part.mesh, 'FaceManifestMesh', ['parts', i, 'mesh']);
    if (isRecord(part.mesh)) at(part.mesh.bias, 'FaceManifestMesh.bias', ['parts', i, 'mesh', 'bias']);
  }
  return visits;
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
 * The box the Spine header carries (issue #907): the setup-pose bounding box
 * — what the format says `skeleton.x`, `y`, `width`, `height` are — computed
 * by rigc's own core over the model (`setupBounds` in `src/core/raw.ts`,
 * whose header states each measured rule), each of the four on the model's
 * 1e-6 grid at float32 (`headerBoxNumber`).
 *
 * ⭐ **The stage is not this value and does not move.** `model.stage` — the
 * rig spec's `skeleton.width`/`height` or the manifest's crop, the working
 * area the coordinate transform reads (`src/transform.ts`) — stays the
 * model's and the document's; until issue #907 the emitter copied it into the
 * header, which is the defect the issue names: a reader who takes the header
 * for what the format says it is got the crop.
 *
 * `null` — no box in the header — in two cases, each a statement rather than
 * a number nobody measured:
 *
 *   - the rig declares no stage (`"width": null, "height": null`, issue
 *     #578): the header carried no box before, and the input that asked for
 *     none keeps getting none;
 *   - nothing is drawn at the setup pose: a box around no vertex does not
 *     exist (`getBounds` returns an infinite offset and a negative-infinite
 *     size for it);
 *   - a region the build has no atlas rectangle for (`atlas: null`,
 *     `ModelRegionAttachment.atlas`): its corners read the trim and original
 *     size, which nobody measured, and the build is refused by name anyway —
 *     the emitted atlas has no such region, and
 *     `A08_REGION_NAMES_MATCH_ATTACHMENTS` names it. Refusing the compile
 *     here instead would replace that named failure with a different one;
 *   - a setup pose rigc's core leaves out (`CoreInputError` — measured on the
 *     tree: a slider whose animation keys an ik constraint's timelines, which
 *     the core's constraint cut does not pose). The entry without spine-core
 *     has no other poser, and both entries must write the same bytes, so the
 *     box is absent on both rather than present on one; refusing the compile
 *     would refuse a rig the gate passes. `tools/core_gate.ts` reports such a
 *     row SKIP naming the reason, never IDENTICAL.
 *
 * Every case but the first comes back with `why`, the sentence `build` prints
 * beside its output (`printHeaderBox` in `src/cli/shared.ts`), so an absent
 * box is never silent.
 *
 * The core poses the model through its document — the text `build` writes
 * beside the pair, read back by `readModel` — so the box is of the document a
 * reader holds, not of an object only this process saw. The document's
 * `spine.sha256` names the skeleton written beside it, which does not exist
 * yet; the digest of an empty text stands in for it here, and nothing the box
 * depends on reads it.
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
  // The manifest is the record of what was measured, and its numbers become
  // bone positions and the stage: a `crop.h` of 1e309 built as `"height": null`
  // before issue #881. The rig spec's walk is `parseRigSpec`'s; this is the
  // same rule over the other file whose numbers reach the skeleton.
  // Its values of the wrong type first (issue #890): `crop.h: "806"` built
  // green, the string coerced by whatever arithmetic read it.
  if (manifest !== null && manifestPath !== null) {
    const visits = manifestShapeVisits(manifest);
    refuseValuesOfTheWrongType(visits, MANIFEST_TYPES, manifestPath);
    // Then a name outside a stated set (issue #900): `mesh.kind: "foo"` was
    // read as a ribbon by one reader and a ring by two others.
    refuseValuesOutsideTheirSet(visits, MANIFEST_TYPES, MANIFEST_ENUMS, manifestPath);
  }
  if (manifest !== null && manifestPath !== null) refuseNumbersTheFileCannotCarry(manifest, manifestPath, dottedPath);

  // The rig spec names its own path in every message `parseRigSpec` throws (its
  // `where` argument, above). The motion spec gets no such treatment below —
  // every "animation … bone … property" refusal is built from data alone — so a
  // reader with two input files and one error has no way to tell which one is at
  // fault. This wraps the motion-only regions (the version/archetype check right
  // below, the physics table and the animation loop further down) and prefixes
  // the motion path onto any `CompileError` that escapes them, unless the
  // message already names it.
  const withMotionSource = <T>(fn: () => T): T => {
    try {
      return fn();
    } catch (err) {
      if (err instanceof CompileError && !err.message.includes(motionPath)) {
        throw new CompileError(`${motionPath}: ${err.message}`, err.code);
      }
      throw err;
    }
  };

  withMotionSource(() => {
    // The version tag is `parseMotionSpec`'s, and so is every shape under it.
    // What is left in this block is the one question the motion file cannot
    // answer on its own.
    // The motion spec was authored against one formation. Pairing it with another
    // rig would aim its keys at bones whose names happen to match and whose meaning
    // does not — the class of wrongness that loads, plays and lies.
    if (motion.archetype !== rig.name) {
      throw new CompileError(
        `motion spec names archetype "${motion.archetype}" but the rig spec at ${rigPath} is called "${rig.name}"`, 'CE_COMPILE_MOTION_ARCHETYPE_MISMATCH',
      );
    }
  });

  // The stage. The rig may state it outright (a foreign skeleton has no crop);
  // otherwise the manifest's crop is it. With neither there is nothing to
  // measure a full-frame mesh against, so the compile stops rather than guess.
  //
  // ⭐ The third state is the rig saying there is no stage at all — `width` and
  // `height` stated `null` (issue #578). That is a claim rather than a silence,
  // so it beats the manifest's crop the way a stated number already does, and
  // the header below emits none of the four fields. Omitting them is still the
  // refusal underneath: a transcriber who has no stage to copy can now say so,
  // and one who simply has not looked still cannot.
  const noStage = declaresNoStage(rig.skeleton);
  const stageWidth = noStage ? undefined : (rig.skeleton?.width ?? manifest?.crop.w);
  const stageHeight = noStage ? undefined : (rig.skeleton?.height ?? manifest?.crop.h);
  if (!noStage && (stageWidth === undefined || stageHeight === undefined)) {
    throw new CompileError(
      'no stage size: give the rig spec a `skeleton.width`/`skeleton.height`, or compile against a cut manifest whose `crop` states them, ' +
        'or state `"width": null, "height": null` for a skeleton that declares no stage', 'CE_COMPILE_STAGE_SIZE_MISSING',
    );
  }
  /**
   * Crop height, for the y-down -> y-up flip. Only manifest data uses it, and
   * `cropPointOf` refuses every bone that asks for manifest data when there is
   * no manifest — so the two states that can be read here both have one, or a
   * stage.
   *
   * ⚠️ `NaN` for the third, unreachable state (no manifest and a rig that
   * declares no stage) rather than 0. A plausible number is the failure this
   * compiler exists to refuse; if the guard above it ever moved, a NaN
   * coordinate is a named failure and an origin-flipped bone is not.
   */
  const cropH = manifest?.crop.h ?? stageHeight ?? Number.NaN;
  const imagesDir = opts.imagesDir !== undefined ? resolve(opts.imagesDir) : resolve(dirname(rigPath), rig.images ?? '.');

  // -- 1. gather images ------------------------------------------------------
  // Region name = attachment name = PNG basename.
  const images: CompiledImage[] = [];
  // `droppedStates` is the caller's array rather than a local one, so a refusal
  // raised further down still leaves the drops somewhere `compile` can read.
  const seenRegions = new Set<string>();
  /**
   * Region name -> the absolute path of the file whose pixels that region holds.
   *
   * ⭐ A region is named by its PNG's **basename**, so two files in two
   * directories can want one name, and the loser draws the winner's art with
   * nothing said (issue #555). `seenRegions` answers "is this name taken"; this
   * answers "by what", which is the half a refusal has to name — and it is the
   * same record that lets one PNG legitimately serve two skins.
   */
  const regionSource = new Map<string, string>();
  /**
   * Every directory the spec names a part PNG in — `skeletonImagesPath` reads it.
   * Recorded from the spec's own path whether or not the pixels came from there:
   * `--atlas-in` changes the pixel source, not where the rig says its parts are,
   * and the skeleton has to stay byte-identical between the two (PK11).
   */
  const partDirs = new Set<string>();

  /** The pre-packed atlas `--atlas-in` named, parsed once, or null. */
  const atlasIn = opts.atlasInPath === undefined ? null : readAtlasIn(resolve(opts.atlasInPath));

  const addImage = (
    relPath: string,
    baseDir: string,
    isBase: boolean,
    region: string = basename(relPath, '.png'),
    /**
     * The directory this part counts as named in, for `skeletonImagesPath`, or
     * `null` for none. Default: the file's own directory, as it always was.
     */
    partDir: string | null = dirname(resolve(baseDir, relPath)),
  ): CompiledImage => {
    if (seenRegions.has(region)) {
      throw new CompileError(`duplicate region name "${region}" (${relPath})`, 'CE_COMPILE_REGION_NAME_DUPLICATE');
    }
    const loosePath = resolve(baseDir, relPath);
    const img =
      atlasIn === null
        ? fromLoosePng(relPath, loosePath, region, isBase, outDir)
        : resolveFromAtlas(relPath, region, isBase, outDir, atlasIn);
    seenRegions.add(region);
    regionSource.set(region, loosePath);
    if (partDir !== null) partDirs.add(partDir);
    images.push(img);
    return img;
  };

  /**
   * Measure and atlas the art ONE skin attachment names — once per file, not
   * once per placeholder (issue #555).
   *
   * 🚨 The defect this replaces. The gather loop below deduplicated the slot's
   * attachment NAMES, and the call to `addImage` stood behind that `continue`,
   * so a placeholder two skins fill reached the atlas with the FIRST skin's art
   * and every later skin's PNG was never opened. Measured on a two-skin rig
   * before the repair: without stated sizes the compile refused with *a region
   * needs width and height — give them, or give an "image" and rigc will measure
   * the PNG*, which is the message telling the author to give the image they
   * gave; with sizes stated it built and `A00_ROUNDTRIP_PARSE` refused the
   * skeleton with *Region not found in atlas: patch_b*. Neither names the cause,
   * and both are the doctrine's own second bullet inverted — a miss refused
   * under somebody else's name.
   *
   * ⚠️ Two skins may legitimately share one PNG, which is why this is not simply
   * `addImage` unguarded: `addImage` refuses any repeat of a region name, and a
   * placeholder both skins point at the SAME file is one region on purpose. The
   * distinction is the FILE, so that is what is compared — and two different
   * files whose basenames collide are refused here by name rather than aliased,
   * because the loser silently draws the winner's pixels at the winner's size
   * and the whole gate stays green (measured: 15 assertions passed on exactly
   * that rig).
   */
  const addSkinImage = (relPath: string, where: string): void => {
    const region = basename(relPath, '.png');
    const already = regionSource.get(region);
    if (already === undefined) {
      addImage(relPath, imagesDir, false);
      return;
    }
    const wanted = resolve(imagesDir, relPath);
    if (already === wanted) return; // one file, two attachments: one region, deliberately
    throw new CompileError(
      `${where}: "${relPath}" and the art already atlased as region "${region}" are two different files — ` +
        `${wanted} and ${already}. An atlas region is named by its PNG's basename, so only one of the two can ` +
        'hold that name and this attachment would draw the other file\'s pixels. Rename one of the PNGs.', 'CE_COMPILE_REGION_FILE_CONFLICT',
    );
  };

  /**
   * Measure and atlas every frame of one attachment's `sequence` — by NAME, the
   * way the loader will ask for them (issue #729).
   *
   * Frame `i` is the region `sequenceFrameRegion(stem, …, i)`; on the loose
   * route its pixels are the PNG of that name under the images directory, and
   * under `--atlas-in` they are the pack's region of that name. A frame that is
   * not there is refused with its number and the name looked for: the loader's
   * own miss is `Region not found in atlas: <name> (attachment: <name>)`, which
   * says neither that the region was frame 3 of a series nor which series.
   *
   * ⚠️ The region is the frame's FULL name, not a basename — an editor names a
   * series in an images subfolder `fx/flame_0001`, and that string is what the
   * loader looks up. A frame another attachment already atlased from the same
   * file is the same region on purpose, as `addSkinImage` allows for one PNG.
   */
  const addSequenceFrames = (stem: string, seq: RigSequence, where: string): void => {
    for (let i = 0; i < seq.count; i++) {
      const region = sequenceFrameRegion(stem, seq, i);
      const relPath = `${region}.png`;
      const wanted = resolve(imagesDir, relPath);
      const frame = `frame ${i} of ${seq.count} (number ${(seq.start ?? 1) + i})`;
      if (atlasIn === null && !existsSync(wanted)) {
        throw new CompileError(
          `${where}: sequence ${frame} is the region "${region}", and there is no PNG for it at ${wanted}. A ` +
            `sequence's frames are the regions "<stem><start + i>", zero-padded to "digits" — here stem ` +
            `${JSON.stringify(stem)}, start ${seq.start ?? 1}, digits ${seq.digits ?? 0} — and the compiler draws ` +
            'no frame in place of another. Add the file, or state the "count" the series really has.', 'CE_COMPILE_SEQUENCE_FRAME_PNG_MISSING',
        );
      }
      if (atlasIn !== null && !atlasIn.byName.has(region)) {
        const near = nearMisses(region, atlasIn.byName.keys());
        throw new CompileError(
          `${where}: sequence ${frame} is the region "${region}", which the atlas at ${atlasIn.path} does not have. ` +
            (near.length ? `Did you mean ${near.map((n) => JSON.stringify(n)).join(', ')}? ` : '') +
            `A sequence's frames are the regions "<stem><start + i>", zero-padded to "digits" — here stem ` +
            `${JSON.stringify(stem)}, start ${seq.start ?? 1}, digits ${seq.digits ?? 0} — and the compiler draws ` +
            'no frame in place of another.', 'CE_COMPILE_SEQUENCE_FRAME_REGION_MISSING',
        );
      }
      const already = regionSource.get(region);
      if (already === wanted) continue;
      if (already !== undefined) {
        throw new CompileError(
          `${where}: sequence ${frame} is the region "${region}", and the art already atlased under that name is ` +
            `${already}, not ${wanted}. One region name is one set of pixels, so this frame would draw the other ` +
            "file's. Rename one of them.", 'CE_COMPILE_SEQUENCE_FRAME_FILE_CONFLICT',
        );
      }
      // The directory the frame NAMES are relative to — the images root, not
      // the frame's own subfolder, because the region name carries the folder —
      // and only on the loose route: under `--atlas-in` the spec names no file
      // for a frame, where an `image` is still a file the spec names.
      addImage(relPath, imagesDir, false, region, atlasIn === null ? imagesDir : null);
    }
  };

  // A manifest may name a part the cut does not carry. A formation can declare
  // more slots than any one cut fills, and a cut that shares a sprite with the
  // scene around it has no plate of its own to point at — the manifest then
  // records the part as `image: null` with no window at all. That entry is a
  // documented ABSENCE, not a part — and it used to crash the compiler on its
  // missing `offset` rather than being tolerated, so "the optional slots are
  // optional" needed this line to actually be true.
  const absentParts: CompileResult['absentParts'] = [];
  const declaredParts = (manifest?.parts ?? []).filter((part) => {
    if (part.image === null && !part.states) {
      absentParts.push({ slot: rigSlotOf(part), why: 'manifest declares `image: null` and no states' });
      return false;
    }
    return true;
  });
  // ⚠️ `rig_slot` is the join key, not `slot`. A cut manifest that doubles as the
  // art pipeline's record carries slot names of its own and that pipeline's
  // scripts select on them; the rig's slot table is what the runtime, the tooling
  // and the viewer join on. So the mapping is manifest data, and the rig's table
  // stays single-valued — one name per slot, which is the only way A26 and a
  // "hide this slot" probe can mean the same thing on every cut.
  const parts = declaredParts
    .map((part) => (part.rig_slot && part.rig_slot !== part.slot ? { ...part, slot: part.rig_slot } : part))
    .sort((a, b) => a.draw_order - b.draw_order);

  const rigSlotIndex = new Map(rig.slots.map((slot, i) => [slot.name, i]));
  for (const part of parts) {
    if (!rigSlotIndex.has(part.slot)) {
      throw new CompileError(
        `the manifest binds a part to slot "${part.slot}" (via rig_slot), which the rig "${rig.name}" does not declare — add the slot to the rig rather than inventing one here`, 'CE_COMPILE_MANIFEST_SLOT_UNKNOWN',
      );
    }
  }
  // 🔑 Two files now state a draw order — the manifest's `draw_order` numbers and
  // the rig's slot array — and two sources for one fact is how they come to
  // disagree. The rig's array wins (it IS the emitted order, which is Spine's own
  // semantics), and a manifest that orders its parts differently is refused here
  // rather than silently overruled.
  let orderCursor = -1;
  for (const part of parts) {
    const at = rigSlotIndex.get(part.slot)!;
    if (at < orderCursor) {
      throw new CompileError(
        `the manifest draws "${part.slot}" (draw_order ${part.draw_order}) out of the rig's slot order; the rig's slots array IS the draw order`, 'CE_COMPILE_MANIFEST_DRAW_ORDER_MISMATCH',
      );
    }
    orderCursor = at;
  }

  /** slot -> [attachment names], in the order the manifest lists the states. */
  const slotAttachments = new Map<string, string[]>();

  // Mesh parts, checked against the rig's budget before any geometry runs.
  const meshBudget = rig.invariants?.meshSlots ?? 0;
  const meshParts = parts.filter((part) => part.mesh);
  if (meshParts.length > meshBudget) {
    throw new CompileError(
      `${meshParts.length} mesh slot(s) declared but the rig "${rig.name}" allows ${meshBudget}` +
        ' — raise `invariants.meshSlots` in the rig spec if that budget is the thing being changed', 'CE_COMPILE_MANIFEST_MESH_SLOT_BUDGET',
    );
  }
  for (const part of meshParts) {
    if (isBasePlate(part, manifest!)) {
      // A base plate mesh is a full-frame canvas every frame.
      throw new CompileError(`slot "${part.slot}" is the base plate; it must never be a mesh`, 'CE_COMPILE_BASE_PLATE_MESH');
    }
    const spec = part.mesh!;
    const kind = spec.kind ?? 'ring';
    if (kind === 'ring') {
      if (!part.polygon?.length) {
        throw new CompileError(`slot "${part.slot}" declares a ring mesh but has no polygon to use as its rim`, 'CE_COMPILE_RING_POLYGON_MISSING');
      }
      if (spec.hull !== 'polygon') {
        throw new CompileError(`slot "${part.slot}": mesh.hull must be "polygon", got ${JSON.stringify(spec.hull)}`, 'CE_COMPILE_RING_HULL_INVALID');
      }
      if (!spec.center || spec.inner === undefined) {
        throw new CompileError(`slot "${part.slot}": a ring mesh needs mesh.center and mesh.inner`, 'CE_COMPILE_RING_PARAMETERS_MISSING');
      }
    } else {
      if (!spec.rows || !spec.chain?.length) {
        throw new CompileError(`slot "${part.slot}": a ribbon mesh needs mesh.rows and a mesh.chain`, 'CE_COMPILE_RIBBON_PARAMETERS_MISSING');
      }
    }
    if (!meshControlBones(part).length) {
      throw new CompileError(`slot "${part.slot}": a mesh with no control bone deforms nothing`, 'CE_COMPILE_MESH_CONTROL_BONE_MISSING');
    }
  }

  /**
   * How to name the thing whose size disagreed with the spec.
   *
   * ⭐ The message has to say which of the two it MEASURED, because the remedy is
   * different: a loose PNG is re-exported, an atlas region is repacked or the
   * spec is wrong about which region it wanted. Reading "torso.png is 40x80 but
   * the window is 40x81" while no torso.png was ever opened is the sort of
   * message that sends an author to the wrong file.
   */
  const measuredFrom = (img: CompiledImage, relPath: string): string =>
    img.atlas === undefined
      ? relPath
      : `region "${img.region}" of ${opts.atlasInPath!} (declared ${img.atlas.originalWidth}x${img.atlas.originalHeight} ` +
        `by its offsets${img.atlasScale === undefined ? '' : `, at scale: ${img.atlasScale}`})`;

  for (const part of parts) {
    const win = partWindow(part, manifest!);
    if (part.image) {
      // One unconditional attachment: the base plate, and every joint part.
      const img = addImage(part.image, manifestDir!, isBasePlate(part, manifest!));
      if (img.width !== win.w || img.height !== win.h) {
        throw new CompileError(
          `${measuredFrom(img, part.image)} is ${img.width}x${img.height} but the manifest window for "${part.slot}" is ${win.w}x${win.h}`, 'CE_COMPILE_MANIFEST_WINDOW_SIZE_MISMATCH',
        );
      }
      slotAttachments.set(part.slot, [img.region]);
      continue;
    }
    const names: string[] = [];
    for (const [state, relPath] of Object.entries(part.states ?? {})) {
      if (relPath === null) continue; // base pixels show through; nothing to emit
      // A manifest can outlive a state whose art was dropped. It still lists
      // it, so the compiler reports the gap rather than pretending either way —
      // and under `--atlas-in` the same question is asked of the atlas, because
      // there the pack IS where the art either is or is not. An OPTIONAL state
      // absent from the pack is that same documented gap; the unconditional
      // `part.image` above is the one that refuses by name (`resolveFromAtlas`).
      const absPath = resolve(manifestDir!, relPath);
      const present = atlasIn === null ? existsSync(absPath) : atlasIn.byName.has(basename(relPath, '.png'));
      if (!present) {
        droppedStates.push({
          slot: part.slot,
          state,
          path: relPath,
          // The DROP line has to name what was CONSULTED. "no PNG at
          // parts/iris_open.png" is a lie about an `--atlas-in` build, which
          // opened no such file, and it sends the reader to a directory instead
          // of to the pack that is missing the region.
          ...(atlasIn === null
            ? {}
            : { why: `no region "${basename(relPath, '.png')}" in ${atlasIn.path}` }),
        });
        continue;
      }
      const img = addImage(relPath, manifestDir!, false);
      if (img.width !== win.w || img.height !== win.h) {
        throw new CompileError(
          `${measuredFrom(img, relPath)} is ${img.width}x${img.height} but slot "${part.slot}" declares ${win.w}x${win.h}`, 'CE_COMPILE_SLOT_IMAGE_SIZE_MISMATCH',
        );
      }
      names.push(img.region);
    }
    slotAttachments.set(part.slot, names);
  }

  // Attachments the RIG declares. A cut with a manifest leaves `skins` empty and
  // gets its attachments from the parts above; a foreign skeleton has no manifest
  // and states them here. A slot filled from both is a compile error, because the
  // two would then be two records of one thing.
  const skinNames = Object.keys(rig.skins ?? {});
  // The two spellings of a skin entry, normalised once — every reader below takes
  // its attachments and its member lists from here rather than re-deciding which
  // form the spec used.
  const skinParts = new Map(
    skinNames.map((skinName) => [skinName, splitRigSkin(rig.skins![skinName], `rig skin "${skinName}"`)] as const),
  );
  const rigAttachmentNames = new Map<string, string[]>();
  for (const skinName of skinNames) {
    for (const [slotName, placeholders] of Object.entries(skinParts.get(skinName)!.attachments)) {
      if (!rigSlotIndex.has(slotName)) {
        throw new CompileError(`rig skin "${skinName}" gives attachments to slot "${slotName}", which the rig does not declare`, 'CE_COMPILE_SKIN_SLOT_UNKNOWN');
      }
      if (slotAttachments.has(slotName)) {
        throw new CompileError(
          `slot "${slotName}" is filled by a manifest part AND by rig skin "${skinName}"; one slot, one source of attachments`, 'CE_COMPILE_SLOT_ATTACHMENT_SOURCES_CONFLICT',
        );
      }
      const names = rigAttachmentNames.get(slotName) ?? [];
      for (const [placeholder, att] of Object.entries(placeholders)) {
        // Two concerns, two conditions. The list is the slot's PLACEHOLDER list
        // and a placeholder several skins fill belongs in it once; the art is
        // per ATTACHMENT, and there are as many of those as there are skins
        // filling it. Standing behind one `continue`, the second was the first's
        // arithmetic (issue #555).
        if (!names.includes(placeholder)) names.push(placeholder);
        const image = (att as RigRegionAttachment).image;
        if (typeof image === 'string') {
          addSkinImage(image, `skin "${skinName}" slot "${slotName}" attachment "${placeholder}"`);
        }
        // `parseRigSpec` has refused a sequence on any kind but these three and
        // proved its shape, so what is left is whether its frames exist. The stem
        // is the region `path` the attachment resolves through, which with no
        // `path` stated is the attachment's NAME — its stated `name`, else the
        // placeholder (`path = getValue(map, "path", name)`, issue #796).
        const sequence = (att as RigRegionAttachment).sequence;
        if (sequence !== undefined) {
          addSequenceFrames(
            (att as RigRegionAttachment).path ?? (att as RigRegionAttachment).name ?? placeholder,
            sequence,
            `skin "${skinName}" slot "${slotName}" attachment "${placeholder}"`,
          );
        }
      }
      rigAttachmentNames.set(slotName, names);
    }
  }
  // The one contested shape the editor cannot hold — a placeholder the default
  // skin shares with a named skin — refused here, off the normalised skin
  // table, before anything is built. Every other contested placeholder is
  // emitted exactly as the spec states it (issue #796).
  refuseDefaultSkinContests(skinNames, skinParts);

  // -- 2. atlas --------------------------------------------------------------
  //
  // Two shapes. The default builds one page per part out of what was measured.
  // `--atlas-in` emits the imported atlas itself, verbatim except for its page
  // NAMES, which are paths and have to be re-anchored to `outDir`. Re-serialising
  // it from the parse would silently drop every field this compiler has no reader
  // for — `scale:` most expensively — so the text passes through by line and only
  // the name lines are replaced (`rewritePageNames`).
  //
  // 🔸 Its BLANK lines are the one thing put into rigc's shape
  // (`canonicalAtlasShape`, issue #803): none before the first entry, one between
  // blocks, one trailing newline. The runtime reads any run of blank lines as
  // one, and a 3.8-era packer opens every file with one, which `A07` read at
  // `line 1` and refused — the gate refusing a whitespace choice of a packer
  // rigc re-anchored, on a pack every 4.x runtime loads. Non-blank lines are
  // untouched, so a pack already in that shape is emitted byte for byte as before.
  //
  // ⚠️ Regions the rig does not use stay in the emitted atlas. They are not a
  // defect: a real pack is shared between cuts, an unused region costs a consumer
  // nothing, and dropping them would make `--out` disagree with the pack it was
  // built from — which is the one thing an importer must not do.
  const atlasText =
    atlasIn === null
      ? buildAtlasText(images)
      : canonicalAtlasShape(
          rewritePageNames(atlasIn.parsed, (name) => relative(outDir, resolve(atlasIn.dir, name)).split('\\').join('/')),
        );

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

  // -- 4. slots + skins ------------------------------------------------------
  // Draw order IS the slots array order. No separate field,
  // and the rig's array is that order.
  const slots: ModelSlot[] = [];
  // Every attachment is a model record (`SkinTableEntry`); the emitter turns the
  // tables into Spine's at assembly, and `CompiledModel.skins` holds them.
  const skinTables = new Map<string, SkinTable>();
  const tableFor = (skinName: string): SkinTable => {
    let table = skinTables.get(skinName);
    if (!table) {
      table = {};
      skinTables.set(skinName, table);
    }
    return table;
  };
  /** Linked meshes to resolve once every skin exists — see `resolveLinkedMeshes`. */
  const pendingLinks: PendingLink[] = [];
  // 🔑 **A `default` skin is emitted exactly when the spec has one** (issue #801):
  // the rig spec's `skins` carries the key — empty or not — or a manifest part
  // files its states under it (the loop below). Otherwise there is none, which is
  // the shape the editor's own export has: a rig whose art all lives in named
  // skins came back from 4.3.26 with `skins` 3 → 2, the empty `default` gone,
  // and `SkeletonBinary.readSkin` returns null for a default skin with no slots,
  // so the binary half cannot even hold one. The runtime treats the two
  // spellings alike — `SkeletonData.defaultSkin` is null or an empty skin, and
  // `Skeleton.getAttachment` finds nothing in either (`Skeleton.js:335-346`).
  // This line used to create it unconditionally, "even when it is empty", which
  // made every rebuild of such an export differ from it by one skin — a value
  // the spec never stated.
  //
  // Created HERE, before the slot loop, rather than lazily by the first part
  // that fills it, so `skinTables` keeps `default` first whichever of the two
  // put it there, and every refusal that lists the emitted skins lists them in
  // the order it did before.
  const partsFillDefault = rig.slots.some(
    (rigSlot) =>
      partBySlot.has(rigSlot.name) &&
      (slotAttachments.get(rigSlot.name) ?? rigAttachmentNames.get(rigSlot.name) ?? []).length > 0,
  );
  // The stage box (issue #1168): resolved before the slots, so every refusal
  // names the field before any slot is built — and a `default` skin is one it
  // files the box under, so it is created here with the others.
  const stageBox = resolveStageBox(rig, { stageWidth, stageHeight, bones, partBySlot, slotAttachments, rigAttachmentNames });
  if (skinNames.includes(DEFAULT_SKIN) || partsFillDefault || stageBox !== null) tableFor(DEFAULT_SKIN);
  // ...and every skin the rig declares: a skin can carry `bones`/constraint lists
  // with no attachments at all, and a skin that only switches bones on would
  // otherwise never reach the emitted array.
  for (const skinName of skinNames) tableFor(skinName);
  const meshBones = new Set<string>();
  const meshes: CompileResult['meshes'] = [];
  // `skin/slot/attachment` -> per-vertex z, for the attachments that named a
  // depth map. Read at deform-key time; never emitted. See `AttachmentContext`.
  const attachmentDepths = new Map<string, number[] | { z: number[]; geometry: DeformGeometry }>();
  const pendingAlphaClips: PendingAlphaClip[] = [];
  // The same for a `soft` mask's per-vertex level, which a deform envelope's
  // `mask` reads (issue #1413). Never emitted either.
  const attachmentSoftMasks = new Map<string, DeformSoftMask>();
  // `skin/slot/attachment` -> per-axis narrowing mode when a deform turn key on
  // that attachment declares `narrowing: false` (issue #1584), so `sampleMeshDepth`
  // evaluates `turnCeiling` with the `asin(|A₀ / A_axis|)` closed form that
  // matches `A39` on the keyed turn.
  const attachmentTurnNarrowing = new Map<string, { yaw?: boolean; pitch?: boolean }>();
  const attachmentTurnNarrowingBy = new Map<string, { yaw?: { mode: boolean; anim: string }; pitch?: { mode: boolean; anim: string } }>();
  withMotionSource(() => {
    for (const [turnAnimName, turnAnim] of Object.entries(motion.animations ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      for (const turnTrack of turnAnim.deform ?? []) {
        const turnDeformSkin = turnTrack.skin ?? DEFAULT_SKIN;
        const turnTriple = `${turnDeformSkin}/${turnTrack.slot}/${turnTrack.attachment}`;
        for (const turnKey of turnTrack.keys ?? []) {
          const turnSpec = turnKey.transform as { kind?: unknown; narrowing?: unknown } | undefined;
          if (turnSpec && (turnSpec.kind === 'yaw' || turnSpec.kind === 'pitch')) {
            const turnAxis = turnSpec.kind;
            const turnNarrowMode = turnSpec.narrowing !== false;
            const turnPrev = attachmentTurnNarrowingBy.get(turnTriple)?.[turnAxis];
            if (turnPrev !== undefined && turnPrev.mode !== turnNarrowMode) {
              const turnFalseAnim = turnNarrowMode ? turnPrev.anim : turnAnimName;
              const turnTrueAnim = turnNarrowMode ? turnAnimName : turnPrev.anim;
              throw new CompileError(
                `deform ${turnTriple} keys "${turnAxis}" with narrowing=false in animation "${turnFalseAnim}" and with narrowing=true in animation "${turnTrueAnim}". ` +
                  'An attachment\'s turn ceiling on one axis is either asin(|A₀ / A_axis|) (without narrowing) or atan(|A₀ / A_axis|) (with narrowing) — ' +
                  `mixing both on one attachment and axis would report one ceiling where two apply. Use one "narrowing" setting across every "${turnAxis}" key on ${turnTriple}.`,
                'CE_COMPILE_DEFORM_TURN_NARROWING_MIXED',
              );
            }
            const curBy = attachmentTurnNarrowingBy.get(turnTriple) ?? {};
            if (curBy[turnAxis] === undefined) curBy[turnAxis] = { mode: turnNarrowMode, anim: turnAnimName };
            attachmentTurnNarrowingBy.set(turnTriple, curBy);
            if (!turnNarrowMode) {
              const cur = attachmentTurnNarrowing.get(turnTriple) ?? {};
              cur[turnAxis] = false;
              attachmentTurnNarrowing.set(turnTriple, cur);
            }
          }
        }
      }
    }
  });

  for (const rigSlot of rig.slots) {
    const part = partBySlot.get(rigSlot.name);
    const boxHere = stageBox !== null && stageBox.slot === rigSlot.name;
    const names = boxHere ? [stageBox.attachment] : (slotAttachments.get(rigSlot.name) ?? rigAttachmentNames.get(rigSlot.name) ?? []);
    // 🔑 A slot nothing fills is EMITTED, empty — it is not dropped (issue #575).
    // A `continue` stood here instead, and what it bought was the format's own
    // silence: the emitted array came back a slot short with no line saying
    // which, and every slot after it moved down one. That index is what a
    // `drawOrder` key's offsets are counted against and what an index-keyed
    // consumer splits on, so the drop is not a smaller file, it is a different
    // rig. Two production exports declaring 53 and 61 slots built green at 51
    // and 57 and read 0.962 / 0.934 against the file they were transcribed from.
    //
    // The shape emitted here is the editor's own: `SkeletonJson`'s slot reader
    // takes `attachment` with a `null` default, so a slot with no `attachment`
    // key is a slot that shows nothing — 34 of the 52 slots in the official
    // `spineboy-pro` export omit the key.
    const empty = names.length === 0;

    const setup = motion.setup?.[rigSlot.name];
    // ⚠️ The entry's SHAPE is `parseMotionSpec`'s now (issue #307), and it had to
    // move: this loop used to `continue` past a slot with no attachments before
    // reaching here, so the #293 shapes — `"lid_l": null` and, far worse,
    // `"lid_l": "plate"`, which reads `.attachment` off a string as `undefined`
    // and hides the slot in silence — stayed GREEN for exactly the slots a
    // reader is most likely to be halfway through wiring up. Everything from
    // here down is the half that needs the rig in front of it.
    if (setup !== undefined && rigSlot.attachment !== undefined) {
      throw new CompileError(
        `slot "${rigSlot.name}" has a setup attachment in the rig spec AND in the motion spec; the setup pose has one author`, 'CE_COMPILE_SETUP_ATTACHMENT_AUTHORS_CONFLICT',
      );
    }
    let setupAttachment: string | null;
    if (setup !== undefined) setupAttachment = setup.attachment ?? null;
    else if (rigSlot.attachment !== undefined) setupAttachment = rigSlot.attachment;
    // Nothing fills the slot, so there is nothing to choose between and nothing
    // to guess: the setup pose of an empty slot is "show nothing", which is the
    // one value the format can express for it. The refusal below stays exactly
    // where it was for a slot that HAS attachments and states no setup pose.
    else if (empty) setupAttachment = null;
    else {
      throw new CompileError(
        `no setup pose for slot "${rigSlot.name}": give the motion spec a \`setup\` entry or the rig slot an \`attachment\` — the compiler will not guess one`, 'CE_COMPILE_SETUP_ATTACHMENT_MISSING',
      );
    }
    if (setupAttachment !== null && !names.includes(setupAttachment)) {
      // 🚨 The slot can be empty for two different reasons and the sentence
      // below used to state only one of them (issue #671). "no skin and no
      // manifest part fills it" is FALSE when a manifest part does fill it and
      // its art was not found: every art-bearing state of that part was
      // dropped, which is why `names` came back empty, and the drop record is
      // the only place the path lives. An author handed the old sentence
      // applied its remedy — setup pose `null` — and shipped a rig with the
      // part missing, green, because the compiler had described the wrong
      // object. `empty` with no drops keeps that sentence: there the claim is
      // true.
      const dropped = droppedStates.filter((d) => d.slot === rigSlot.name);
      let message: string;
      if (!empty) {
        message = `setup attachment "${setupAttachment}" for slot "${rigSlot.name}" is not one of [${names.join(', ')}]`;
      } else if (dropped.length === 0) {
        message =
          `the setup pose shows attachment "${setupAttachment}" on slot "${rigSlot.name}", which no skin and no ` +
          'manifest part fills — the slot is emitted empty, so there is no such attachment to show. Give the ' +
          'slot an attachment, or state the setup pose as null';
      } else {
        // Every state listed here has no art AND the slot is empty, which is
        // not a coincidence: a state whose art WAS found puts a region in
        // `names`, so a slot reaching this branch has had all of them dropped.
        // That is what lets the sentence quantify rather than hedge.
        const many = dropped.length > 1;
        const found = dropped.map((d) => `"${d.state}" (${droppedStateReason(d)})`).join(', ');
        // ⚠️ The remedy is read off the DELIVERY, not off the shape of the
        // message: an `--atlas-in` build opened no file, so "restore the file"
        // would be advice about a directory nobody consulted — the same wrong
        // subject one step further on. It is `atlasIn` that decides, because
        // `atlasIn` is also what decided the `why` above.
        const supply =
          atlasIn === null
            ? many
              ? 'restore the files'
              : 'restore the file'
            : many
              ? 'add the regions to the pack'
              : 'add the region to the pack';
        message =
          `the setup pose shows attachment "${setupAttachment}" on slot "${rigSlot.name}", and the slot is emitted ` +
          `empty because ${many ? `all ${dropped.length} manifest states that fill it have` : 'the one manifest state that fills it has'} ` +
          `no art: ${found} — ${supply}, ${many ? 'fix the paths' : 'fix the path'} in the manifest, or state the ` +
          'setup pose as null';
      }
      throw new CompileError(message, 'CE_COMPILE_SETUP_ATTACHMENT_UNAVAILABLE');
    }
    if (setup?.color && rigSlot.color !== undefined) {
      throw new CompileError(`slot "${rigSlot.name}" has a setup colour in the rig spec AND in the motion spec`, 'CE_COMPILE_SETUP_COLOUR_AUTHORS_CONFLICT');
    }
    // The setup attachment is held as the value it is, `null` included; leaving
    // the key out for `null` is the emitter's (`emitSlots`).
    const slot: ModelSlot = { name: rigSlot.name, bone: rigSlot.bone, setup: setupAttachment };
    if (setup?.color) slot.color = rgbaHex(setup.color);
    else if (rigSlot.color !== undefined) slot.color = rigSlot.color;
    if (rigSlot.dark !== undefined) slot.dark = rigSlot.dark;
    // As stated: `parseRigSpec` refused every spelling the runtime would read as no mode (issue #946).
    if (rigSlot.blend !== undefined) slot.blend = rigSlot.blend;
    slots.push(slot);
    // The stage box is the slot's one attachment, in the `default` skin (issue #1168).
    if (boxHere) {
      tableFor(DEFAULT_SKIN)[rigSlot.name] = { [stageBox.attachment]: stageBox.record };
      continue;
    }
    // ...and nothing below this line has anything to build. An empty entry in a
    // skin's attachment table would be rigc writing a key the editor does not,
    // so the skins array is left exactly as it was before #575 for every slot
    // that IS filled, and gains nothing for one that is not.
    if (empty) continue;

    if (part) {
      const perSlot: Record<string, SkinTableEntry> = {};
      const mesh = part.mesh ? buildMesh(part, manifest!, bones, transforms, exactFrames, rigSlot.bone) : null;
      for (const name of names) {
        const img = images.find((im) => im.region === name);
        if (!img) throw new CompileError(`internal: no image for attachment ${name}`, 'CE_COMPILE_INTERNAL_ATTACHMENT_IMAGE_MISSING');
        if (mesh) {
          // Every state of a mesh slot gets the SAME geometry. That is what makes
          // an attachment swap mid-deform safe: the control bone's pose means the
          // same thing under all of them, so the swap and the deform do not fight.
          perSlot[name] = { ...mesh.attachment };
          continue;
        }
        perSlot[name] = placeRegion(part, manifest!, transforms.get(rigSlot.bone)!, img);
      }
      if (mesh) {
        const controls = meshControlBones(part);
        meshBones.add(rigSlot.bone);
        for (const name of controls) meshBones.add(name);
        meshes.push({
          slot: rigSlot.name,
          kind: mesh.kind,
          attachments: names,
          vertices: mesh.attachment.uvs.length / 2,
          triangles: mesh.attachment.triangles.length / 3,
          bones: [rigSlot.bone, ...controls],
        });
      }
      tableFor('default')[rigSlot.name] = perSlot;
      continue;
    }

    for (const skinName of skinNames) {
      const placeholders = skinParts.get(skinName)!.attachments[rigSlot.name];
      if (!placeholders) continue;
      const perSlot: Record<string, SkinTableEntry> = {};
      for (const [placeholder, att] of Object.entries(placeholders)) {
        const where = `skin "${skinName}" slot "${rigSlot.name}" attachment "${placeholder}"`;
        const built = buildRigAttachment(att, placeholder, where, {
          images,
          pendingAlphaClips,
          bones,
          transforms,
          exactFrames,
          meshBones,
          meshes,
          slotName: rigSlot.name,
          anchorBone: rigSlot.bone,
          skinName,
          imagesDir,
          depths: attachmentDepths,
          softMasks: attachmentSoftMasks,
          turnNarrowing: attachmentTurnNarrowing.get(`${skinName}/${rigSlot.name}/${placeholder}`),
          slotNames: new Set(rig.slots.map((s) => s.name)),
          atlasRegions: atlasIn === null ? null : atlasIn.byName,
          links: pendingLinks,
        });
        // The name is put on AFTER the builder rather than inside it: six
        // builders write six shapes, the rule is one rule, and a rule that has
        // to be remembered in six places is a rule that will be kept in five.
        // It is the spec's own `name`, or nothing (issue #796).
        perSlot[placeholder] = withStatedName(built, att);
      }
      tableFor(skinName)[rigSlot.name] = perSlot;
    }
  }
  // Every skin is built, so every `source` can now be looked up — and until this
  // line a linked mesh is the one construct in a rig spec whose name has not been
  // resolved yet.
  resolveLinkedMeshes(pendingLinks, skinTables);
  const alphaClips = resolveAlphaClips(pendingAlphaClips, skinTables, rig, motion);
  // 📐 The implicit budget of 0 is a statement about rigc's own GENERATORS:
  // geometry rigc built is geometry rigc will not ship unmeasured, and
  // `A13_MESH_BUDGET` has nothing to measure a generated mesh against until the
  // rig states a budget out loud. It is not a statement about geometry somebody
  // else drew — `RigInvariants.meshTriangles` says the same thing in words:
  // a number baked in here would be one project's frame time masquerading as a
  // property of the format. So authored meshes count against a budget the rig
  // states out loud, and against nothing when it states none: rigc did not draw
  // them, so leaving them unmeasured is the author's call (issue #44's rule).
  // #277's coverage report splits the same way and lands on the other side of it:
  // both kinds are MEASURED, and only rigc's own output gets a wall.
  //
  // ⚠️ The message has to name the field, because the three doc places a reader
  // checks all read as "you do not need this" and one of them is §3.4's own
  // worked example (issue #274).
  const budgeted = rig.invariants?.meshSlots === undefined ? meshes.filter((m) => m.kind !== 'authored') : meshes;
  if (budgeted.length > meshBudget) {
    throw new CompileError(
      `${budgeted.length} mesh slot(s) emitted but the rig "${rig.name}" allows ${meshBudget}` +
        (rig.invariants?.meshSlots === undefined
          ? ' — a mesh rigc GENERATED counts against `invariants.meshSlots`, and this rig declares none, which is a ' +
            'budget of 0. Add `"invariants": { "meshSlots": ' +
            `${budgeted.length}, "meshTriangles": <triangles one mesh may carry> }\` to the rig spec: geometry rigc ` +
            'built is geometry it will not ship unmeasured, and `A13_MESH_BUDGET` has nothing to measure against ' +
            'until that budget is stated. (Authored geometry is exempt — rigc did not draw it.)'
          : ' — raise `invariants.meshSlots` in the rig spec if that budget is the thing being changed'), 'CE_COMPILE_GENERATED_MESH_SLOT_BUDGET',
    );
  }

  // -- 4b. constraints -------------------------------------------------------
  // One top-level `constraints` array, `type` per entry. Rig-declared first
  // (structure), then the motion spec's physics table (tuning). A name in both is
  // refused: `mix` timelines resolve by name, and two constraints answering to
  // one name is a timeline driving something nobody chose.
  const constraints: ModelConstraint[] = [];
  const physicsReport: CompileResult['physics'] = [];
  // Deform keys that stated a model instead of a run (issue #294). Declared here
  // rather than inside the animation loop because `explain` reports it across
  // every animation, and appended in emit order so the report reads in the order
  // the file does.
  const deformTransforms: CompileResult['deformTransforms'] = [];
  /** Group-track keys whose per-member values were stated or derived (issue #295). */
  const trackDerivations: CompileResult['trackDerivations'] = [];
  // `ik` and `transform` timelines resolve their target by name AND by type —
  // `findConstraint(name, IkConstraintData)` returns null for a transform
  // constraint of the same name and the parser then throws. So the table this
  // compiler resolves against is keyed by BOTH (issue #692): a name alone is not
  // a constraint in this format, and a rig may declare `leg` once per kind.
  /** `<kind> constraint "<name>"` -> declared. The key is the format's namespace. */
  const constraintDeclared = new Set<string>();
  /** name -> the kinds that declare it, for the refusal that has to say which. */
  const constraintKinds = new Map<string, string[]>();
  /** kind -> the names it declares, for the "the rig declares: …" half of one. */
  const constraintNamesOfKind = new Map<string, string[]>();
  const declareConstraint = (name: string, type: string): void => {
    // Reserved, because a track's `"physics": "*"` is the timeline that names no
    // constraint (issue #726): a physics constraint of that name is one no track
    // could key by name without meaning every global one instead.
    if (type === 'physics' && name === EVERY_GLOBAL_PHYSICS) {
      throw new CompileError(
        `physics constraint "${EVERY_GLOBAL_PHYSICS}": the name is reserved — a motion spec's \`"physics": ` +
          `"${EVERY_GLOBAL_PHYSICS}"\` is the timeline that names no constraint and drives every physics constraint ` +
          'declaring the keyed property global, so a constraint called that could not be keyed by name. Rename it', 'CE_COMPILE_PHYSICS_NAME_RESERVED',
      );
    }
    constraintDeclared.add(constraintAt(type, name));
    constraintKinds.set(name, [...(constraintKinds.get(name) ?? []), type]);
    constraintNamesOfKind.set(type, [...(constraintNamesOfKind.get(type) ?? []), name]);
  };
  /**
   * ik constraint -> its three booleans IN EFFECT: the value it declares, or
   * the parser's default where it declares none. Issue #273.
   *
   * 🚨 `SkeletonJson` reads `bendPositive`, `compress` and `stretch` in TWO
   * places with the same defaults: once on the constraint (`:155`) and once on
   * **every timeline key** (`:912`). A key that omits one does not inherit the
   * constraint's value — it asserts the parser's default. So a rig that declares
   * `bendPositive: false` and an `ik` timeline that keys only `mix` produce a
   * constraint that bends the other way for the whole animation, with the field
   * still in the file and inert: four builds differing only in these flags posed
   * one pose. So a key that states no flag takes the constraint's from this
   * map, and the model's ik key holds all three flags in effect (`ModelKey`).
   * Which of them the file carries is the Spine emitter's: only those that
   * differ from the per-key default (`emitAnimations`, issue #921), which is
   * what this map held before — a rig that says nothing and a key that says
   * nothing already agree, so nothing is written for them.
   */
  const ikFlagsInEffect = new Map<string, Record<string, boolean>>();
  // Which slots can actually show a path, for the path constraint's own check.
  // Read off the skin tables — the model records the file is emitted from —
  // rather than the spec, so it answers the question the runtime asks: is
  // there an attachment of that kind on that slot? (By `kind` since issue #919.)
  const pathSlots = new Map<string, string[]>();
  for (const [skinName, table] of skinTables) {
    for (const [slotName, perSlot] of Object.entries(table)) {
      for (const att of Object.values(perSlot)) {
        if (att.kind !== 'path') continue;
        pathSlots.set(slotName, [...(pathSlots.get(slotName) ?? []), skinName]);
        break;
      }
    }
  }
  const constraintCtx: ConstraintContext = {
    boneNames,
    slotNames: new Set(rig.slots.map((s) => s.name)),
    pathSlots,
    animationNames: new Set(Object.keys(motion.animations ?? {})),
    animationDurations: new Map(Object.entries(motion.animations ?? {}).map(([name, anim]) => [name, anim.duration])),
  };
  // Read as the raw records they are on disk: `buildRigConstraint` checks every
  // field itself, because a spec that came off a file has whatever the author
  // wrote in it and the union above is a claim about a correct one.
  for (const spec of (rig.constraints ?? []) as unknown as RigConstraintInput[]) {
    constraints.push(buildRigConstraint(spec, constraintCtx));
    declareConstraint(spec.name, spec.type);
    if (spec.type === 'ik') {
      // `flag.dflt` is the per-key default, and the constraint's own parser
      // default is the same value for each of the three
      // (`PARSER_DEFAULTS['ik constraint']` and `['ik key']` in keyorder.ts).
      const inEffect: Record<string, boolean> = {};
      for (const flag of CONSTRAINT_TIMELINES.ik.flags) {
        const declared = spec[flag.field];
        inEffect[flag.field] = typeof declared === 'boolean' ? declared : flag.dflt;
      }
      ikFlagsInEffect.set(spec.name, inEffect);
    }
  }
  withMotionSource(() => {
    for (const [name, spec] of Object.entries(motion.physics ?? {})) {
      // Per kind, like everything else about a constraint name: a rig-declared
      // `ik` and a tuned `physics` constraint of one name are two objects, and
      // two PHYSICS constraints of one name are the pair no timeline can tell
      // apart.
      if (constraintDeclared.has(constraintAt('physics', name))) {
        throw new CompileError(
          `physics constraint "${name}" is declared in both the rig spec and the motion spec's physics table`, 'CE_COMPILE_PHYSICS_DECLARATION_DUPLICATE',
        );
      }
      declareConstraint(name, 'physics');
      if (!boneNames.has(spec.bone)) {
        throw new CompileError(`physics constraint "${name}" targets unknown bone "${spec.bone}"`, 'CE_COMPILE_PHYSICS_BONE_UNKNOWN');
      }
      // A stop's copy and clamps sit right after the rig constraint that swings
      // each link (`src/stop.ts`); this table is emitted after every rig
      // constraint, so a swing here would run after the clamp meant to hold it.
      const stop = (rig.stops ?? []).find((s) => s.links.includes(spec.bone));
      if (stop !== undefined) {
        throw new CompileError(
          `physics constraint "${name}" drives "${spec.bone}", a link stop "${stop.chain}" holds, from the physics table — ` +
            "the table is emitted after every rig constraint, past the stop's copy and clamp, which would read the link " +
            'before this swings it; declare the constraint in the rig spec\'s "constraints"', 'CE_COMPILE_PHYSICS_STOP_ORDER_INVALID',
        );
      }
      // Every component and parameter the table states is held, 0 and the
      // parser's default included; which of them Spine leaves out is the
      // emitter's (`emitConstraint`). `components` is the report's list of the
      // ones that DRIVE, as it always was.
      const entry: ModelConstraint = { kind: 'physics', name, declaredIn: 'motion', bone: spec.bone };
      const components: string[] = [];
      for (const comp of PHYSICS_COMPONENTS) {
        const v = spec[comp];
        if (v === undefined) continue;
        entry[comp] = f32(v);
        if (v !== 0) components.push(comp);
      }
      if (!components.length) {
        // The parser is happy with this and the constraint does nothing at all.
        // A23 catches it too; refusing here means it never reaches the gate.
        throw new CompileError(
          `physics constraint "${name}" drives no component — set at least one of ${PHYSICS_COMPONENTS.join('/')}`, 'CE_COMPILE_PHYSICS_COMPONENTS_EMPTY',
        );
      }
      for (const [param] of PHYSICS_PARAMS) {
        const v = spec[param as keyof typeof spec] as number | undefined;
        if (v === undefined) continue;
        entry[param] = f32(v);
      }
      constraints.push(entry);
      physicsReport.push({
        name,
        bone: spec.bone,
        components,
        mix: spec.mix ?? 1,
        drivesMesh: meshBones.has(spec.bone),
      });
    }
  });

  const combinationProblem = deformSliderCombinationProblem(
    rig.invariants?.deformSliderCombinations,
    'invariants.deformSliderCombinations',
    (name) => constraintKinds.get(name) ?? [],
  );
  if (combinationProblem !== undefined) throw new CompileError(`${rigPath}: ${combinationProblem}`, 'CE_RIG_DEFORM_SLIDER_COMBINATIONS');

  // -- 5. animations ---------------------------------------------------------
  //
  // 🔑 What an attachment key is allowed to name, per slot: the UNION of every
  // emitted skin's placeholders for it. An attachment timeline is not keyed on a
  // skin — the format gives it a slot and a name, and `Skeleton.getAttachment`
  // resolves that name through the skin the skeleton is WEARING and then through
  // `defaultSkin` (spine-core 4.3.13 `Skeleton.js:335-346`). So the set a key can
  // legally draw from is every skin's, and which of them is showing is the
  // consumer's to decide by dressing the skeleton.
  //
  // ⚠️ A name some skins hold and others do not is therefore ACCEPTED, and that
  // is the format's own semantics rather than a gap in the check: under a skin
  // that lacks it the slot shows nothing, which is the same thing a `null` key
  // says and a thing a rig may well mean.
  //
  // Derived from `skinTables` rather than re-read off the rig spec, because what
  // a key can resolve to at runtime is what was EMITTED — a manifest state whose
  // art was dropped is in the spec and in no skin, and a key naming it has to
  // stay refused (issue #695).
  const attachmentsBySlot = new Map<string, Set<string>>();
  for (const table of skinTables.values()) {
    for (const [slotName, perSlot] of Object.entries(table)) {
      let known = attachmentsBySlot.get(slotName);
      if (!known) attachmentsBySlot.set(slotName, (known = new Set<string>()));
      for (const placeholder of Object.keys(perSlot)) known.add(placeholder);
    }
  }
  // `default` first, then the rig's own order — `skinTables`' insertion order,
  // which is the order the tables were made in (`:1990` and `:1994`). It is what
  // the refusal below reports as the skins it looked in, so it is read from the
  // map rather than restated.
  const attachmentIndex: SlotAttachmentIndex = { bySlot: attachmentsBySlot, searched: [...skinTables.keys()] };
  // The model's animations, in the motion spec's order; `emitAnimations` keys
  // them in the editor's at assembly.
  const animations = new Map<string, CompiledAnimation>();
  const declaredDurations: Record<string, number> = {};
  const slotNames = new Set(slots.map((s) => s.name));
  // Which slots an `rgba2` timeline may be keyed on: the model slots with a
  // `dark` — the slots the file is emitted from, which `emitSlots` writes each
  // `dark` of (issue #919) — for the same reason `attachmentIndex` is built off
  // the skin tables: what the runtime does with a timeline depends on the file,
  // not on the spec that produced it. A slot whose `dark` never reached the
  // artifact is a slot the runtime allocates no dark colour for (issue #690).
  const darkSlots = new Set(slots.filter((s) => s.dark !== undefined).map((s) => s.name));

  withMotionSource(() => {
    checkMotionGroups(motion);
    for (const [animName, anim] of Object.entries(motion.animations)) {
      declaredDurations[animName] = anim.duration;
      const slotTimelines = new Map<string, ModelTimelines>();
      const boneTimelines = new Map<string, ModelTimelines>();
      /**
       * One table per constraint family, target -> timelines. The physics
       * timeline that names no constraint is filed under its own target,
       * `EVERY_GLOBAL_PHYSICS`, in the position its track holds among the
       * named ones (`CompiledAnimation`).
       */
      const familyTimelines: Record<ConstraintTrackFamily, Map<string, ModelTimelines>> = {
        physics: new Map(),
        path: new Map(),
        slider: new Map(),
      };
      /** `targets.get(target)`, made on first use — the map keeps the order targets are first keyed in. */
      const timelinesOf = (targets: Map<string, ModelTimelines>, target: string): ModelTimelines => {
        let timelines = targets.get(target);
        if (timelines === undefined) targets.set(target, (timelines = new Map()));
        return timelines;
      };
      const claimed = new Set<string>();
      let compiledDuration = 0;

      for (const track of anim.tracks) {
        const family = constraintFamilyOf(track);
        const isBoneTrack = family === null && track.property in BONE_TRACKS;
        const targets = resolveTargets(track, motion, animName);
        // Per-member values are one statement about every member, so they are
        // resolved for the whole track before any target is compiled — and the
        // resolved keys are what everything below sees, which is why `v` means
        // one thing from here down (`MotionValueTrack`).
        const perMember = resolveMemberTrack(track, animName, targets, bones, trackDerivations);
        targets.forEach((target, index) => {
          const resolved = perMember.get(target)!;
          // The timeline that names no constraint (issue #726). Resolved against
          // the constraints' own `…Global` flags rather than a name, and refused
          // when it reaches none — the runtime would walk every physics
          // constraint, skip each one, and the file would parse and do nothing.
          const everyGlobal = family === 'physics' && target === EVERY_GLOBAL_PHYSICS;
          if (everyGlobal && track.physics === undefined) {
            throw new CompileError(
              `animation "${animName}": group "${String(track.group)}" lists "${EVERY_GLOBAL_PHYSICS}", which is not a ` +
                `constraint but the target that names none — write it as the track's \`"physics": "${EVERY_GLOBAL_PHYSICS}"\``, 'CE_COMPILE_PHYSICS_GLOBAL_GROUP_MEMBER',
            );
          }
          if (everyGlobal) {
            const physics = constraints.filter((one) => one.kind === 'physics');
            const flag = `${track.property}Global`;
            const reached =
              track.property === 'reset'
                ? physics
                : physics.filter((one) => one[flag] === true);
            if (reached.length === 0) {
              throw new CompileError(
                `animation "${animName}" keys physics "${EVERY_GLOBAL_PHYSICS}" ${track.property}, the timeline that ` +
                  `names no constraint and drives every physics constraint ` +
                  (track.property === 'reset' ? 'the rig has' : `declaring "${flag}": true`) +
                  ', and ' +
                  (physics.length === 0
                    ? 'the rig declares no physics constraint'
                    : `none of ${physics.map((one) => `"${one.name}"`).join(', ')} does`) +
                  ' — it would parse and move nothing. ' +
                  (track.property === 'reset'
                    ? 'Declare a physics constraint, or remove the track'
                    : `Set "${flag}": true on the constraints it is for, or key one by name`), 'CE_COMPILE_PHYSICS_GLOBAL_TRACK_INERT',
              );
            }
          } else if (family !== null) {
            const label = CONSTRAINT_TRACK_FAMILIES[family].label;
            // Resolved by name AND by type in the parser
            // (`findConstraint(name, PathConstraintData)`), which returns null on
            // a type mismatch and makes `readAnimation` throw in the consumer's
            // process. Named here instead, where the motion file can be named too
            // — and looked up the same way, so a rig that declares `leg` under two
            // kinds sends each track to its own constraint.
            if (!constraintDeclared.has(constraintAt(family, target))) {
              const kinds = constraintKinds.get(target) ?? [];
              if (kinds.length > 0) {
                throw new CompileError(
                  `animation "${animName}" keys "${target}" as a ${label}, but the rig declares it as a "${kinds.join('"/"')}" ` +
                    'constraint — a timeline group resolves its target by name AND type, misses, and the loader throws', 'CE_COMPILE_CONSTRAINT_TRACK_TYPE_MISMATCH',
                );
              }
              const known = constraintNamesOfKind.get(family) ?? [];
              throw new CompileError(
                `animation "${animName}" keys unknown ${label} "${target}"` +
                  (known.length ? ` (the rig declares: ${known.join(', ')})` : `, and the rig declares no ${family} constraint at all`), 'CE_COMPILE_CONSTRAINT_TRACK_TARGET_UNKNOWN',
              );
            }
          } else if (isBoneTrack) {
            if (!boneNames.has(target)) {
              throw new CompileError(`animation "${animName}" keys unknown bone "${target}"`, 'CE_COMPILE_ANIMATION_BONE_UNKNOWN');
            }
          } else if (!slotNames.has(target)) {
            throw new CompileError(`animation "${animName}" targets unknown slot "${target}"`, 'CE_COMPILE_ANIMATION_SLOT_UNKNOWN');
          }
          // A timeline is a kind, a name and a property — `physics.leg.mix` and
          // `path.leg.mix` are two timelines on two constraints, so the claim
          // carries the family the target was resolved in (issue #692). The
          // sentence still names the pair the author wrote.
          const claim = `${family ?? (isBoneTrack ? 'bone' : 'slot')} ${target}.${track.property}`;
          if (claimed.has(claim)) {
            throw new CompileError(
              `animation "${animName}" has two tracks on ${target}.${track.property}; merge them into one track`, 'CE_COMPILE_ANIMATION_TRACK_DUPLICATE',
            );
          }
          claimed.add(claim);
          // Two colour timelines of one slot that pose a shared channel are not
          // two layers of it: each poses its channels at every time, the setup
          // value before its first key included, so the one the file states
          // later overwrites the other everywhere (`SLOT_COLOR_CHANNELS`). The
          // claim above cannot see it — `rgba` and `alpha` are two properties —
          // and before issue #730 nothing could reach it, because `rgba` and
          // `rgba2` were the only two and a slot keying both was already a
          // slot keying its light colour twice. Raised before any key is shaped:
          // the fault is the pair, not a key.
          if (family === null && !isBoneTrack) {
            const mine = SLOT_COLOR_CHANNELS[track.property] ?? [];
            for (const other of slotTimelines.get(target)?.keys() ?? []) {
              const shared = (SLOT_COLOR_CHANNELS[other] ?? []).filter((channel) => mine.includes(channel));
              if (shared.length === 0) continue;
              throw new CompileError(
                `animation "${animName}" slot "${target}": tracks "${other}" and "${track.property}" both key the slot's ` +
                  `${shared.map((channel) => CHANNEL_WORDS[channel]).join(' and ')} — a colour timeline poses its ` +
                  'channels at every time, its setup value before its first key included, so the one the file states ' +
                  'later overwrites the other everywhere and the first one\'s keys there are read by nothing. Key each ' +
                  'channel once: "rgb" and "alpha" move the light colour\'s two halves on their own key times, "rgba" ' +
                  'moves them together, and "rgb2" / "rgba2" add the dark colour', 'CE_COMPILE_COLOUR_TRACK_CHANNEL_OVERLAP',
              );
            }
          }

          const shift = (track.lag ?? 0) + (track.stagger ?? 0) * index;
          const keys =
            family !== null
              ? compileValueTrack(
                  resolved,
                  motion,
                  animName,
                  anim.duration,
                  target,
                  shift,
                  CONSTRAINT_TRACK_FAMILIES[family].tracks,
                  CONSTRAINT_TRACK_FAMILIES[family].label,
                )
              : isBoneTrack
                ? compileValueTrack(resolved, motion, animName, anim.duration, target, shift, BONE_TRACKS, 'bone')
                : compileTrack(resolved, motion, animName, anim.duration, target, shift, attachmentIndex, darkSlots);
          for (const key of keys) compiledDuration = Math.max(compiledDuration, key.time);
          // The every-global physics timeline under its own target, `*`
          // (`everyGlobal`); the empty name is the Spine emitter's spelling.
          if (family !== null) timelinesOf(familyTimelines[family], target).set(track.property, keys);
          else if (isBoneTrack) timelinesOf(boneTimelines, target).set(track.property, keys);
          else timelinesOf(slotTimelines, target).set(track.property, keys);
        });
      }

      // -- constraint timelines: one unnamed timeline per constraint ---------
      //
      // `ik` and `transform` sit beside `tracks` rather than in it because their
      // keys carry named fields instead of one `v` — see `MotionAnimation.ik`.
      // The target is resolved by name AND by type: `findConstraint(name,
      // IkConstraintData)` misses a transform constraint of the same name and the
      // parser throws in the consumer's process, so the mismatch is named here.
      const constraintTimelines: Record<'ik' | 'transform', Map<string, ModelKey[]>> = {
        ik: new Map(),
        transform: new Map(),
      };
      for (const group of ['ik', 'transform'] as const) {
        // The array, the entries and their `constraint` names are shapes, so
        // they are `parseMotionSpec`'s; what is left here needs the rig's
        // constraint table.
        const tracks: Array<MotionIkTrack | MotionTransformTrack> = anim[group] ?? [];
        for (const track of tracks) {
          const name = track.constraint;
          if (!constraintDeclared.has(constraintAt(group, name))) {
            const kinds = constraintKinds.get(name) ?? [];
            if (kinds.length > 0) {
              throw new CompileError(
                `animation "${animName}" keys "${name}" as ${group === 'ik' ? 'an' : 'a'} ${group} constraint, but the rig declares it as a ` +
                  `"${kinds.join('"/"')}" constraint — the parser looks a timeline's target up by name AND type, misses, and throws`, 'CE_COMPILE_CONSTRAINT_TIMELINE_TYPE_MISMATCH',
              );
            }
            const known = constraintNamesOfKind.get(group) ?? [];
            throw new CompileError(
              `animation "${animName}" keys unknown ${group} constraint "${name}"; ` +
                (known.length
                  ? `the rig declares ${group} constraint(s): ${known.join(', ')}`
                  : `the rig declares no ${group} constraint at all`), 'CE_COMPILE_CONSTRAINT_TIMELINE_TARGET_UNKNOWN',
            );
          }
          if (constraintTimelines[group].has(name)) {
            throw new CompileError(
              `animation "${animName}" has two ${group} timelines on constraint "${name}"; ` +
                'the group holds one timeline per constraint, so merge them into one', 'CE_COMPILE_CONSTRAINT_TIMELINE_DUPLICATE',
            );
          }
          const keys = compileConstraintTrack(
            group,
            track,
            motion,
            animName,
            anim.duration,
            // The ik table, asked only by the ik group: `leg` may also be a
            // transform constraint, and a transform key set carries no flag for
            // the rig's booleans to be stamped onto (issue #692).
            group === 'ik' ? (ikFlagsInEffect.get(name) ?? {}) : {},
          );
          for (const key of keys) compiledDuration = Math.max(compiledDuration, key.time);
          constraintTimelines[group].set(name, keys);
        }
      }

      // -- deform timelines: keyed on a skin/slot/attachment triple ----------
      // skin -> slot -> attachment -> its `deform` and `sequence` keys: the two
      // timelines an attachment can carry, which is why the last level exists.
      const deformTimelines = new Map<string, Map<string, Map<string, ModelAttachmentTimelines>>>();
      /** The triple's entry, made on first use in the order triples are first keyed. */
      const attachmentTimelinesOf = (skin: string, slot: string): Map<string, ModelAttachmentTimelines> => {
        let bySlot = deformTimelines.get(skin);
        if (bySlot === undefined) deformTimelines.set(skin, (bySlot = new Map()));
        let byAttachment = bySlot.get(slot);
        if (byAttachment === undefined) bySlot.set(slot, (byAttachment = new Map()));
        return byAttachment;
      };
      const deformTracks: MotionDeformTrack[] = anim.deform ?? [];
      for (const track of deformTracks) {
        const skinName = track.skin ?? 'default';
        const at = `animation "${animName}" deform ${skinName}/${String(track.slot)}/${String(track.attachment)}`;
        const table = skinTables.get(skinName);
        if (!table) {
          throw new CompileError(
            `${at}: this rig emits no skin called "${skinName}" (it emits: ${[...skinTables.keys()].join(', ')})`, 'CE_COMPILE_ATTACHMENT_TIMELINE_SKIN_UNKNOWN',
          );
        }
        const perSlot = table[track.slot];
        if (!perSlot) {
          throw new CompileError(
            `${at}: skin "${skinName}" gives slot "${String(track.slot)}" no attachments` +
              (slotNames.has(track.slot) ? '' : ', and this rig does not declare that slot at all'), 'CE_COMPILE_ATTACHMENT_TIMELINE_SLOT_EMPTY',
          );
        }
        const attachment = perSlot[track.attachment];
        if (!attachment) {
          throw new CompileError(
            `${at}: slot "${track.slot}" in skin "${skinName}" has no attachment "${String(track.attachment)}" ` +
              `(it has: ${Object.keys(perSlot).join(', ')})`, 'CE_COMPILE_ATTACHMENT_TIMELINE_ATTACHMENT_UNKNOWN',
          );
        }
        if (deformTimelines.get(skinName)?.get(track.slot)?.has(track.attachment)) {
          throw new CompileError(`${at}: two deform timelines on one attachment; merge them into one`, 'CE_COMPILE_DEFORM_TIMELINE_DUPLICATE');
        }
        const sampledDepth = attachmentDepths.get(`${skinName}/${track.slot}/${track.attachment}`);
        const keys = compileDeformTrack(
          track,
          motion,
          animName,
          anim.duration,
          {
            ...deformGeometryOf(attachment, at, transforms),
            depth: (Array.isArray(sampledDepth) ? sampledDepth : sampledDepth?.z) ?? null,
            soft: attachmentSoftMasks.get(`${skinName}/${track.slot}/${track.attachment}`) ?? null,
          },
          deformTransforms,
          sampledDepth !== undefined && !Array.isArray(sampledDepth) ? sampledDepth.geometry : null,
        );
        for (const key of keys) compiledDuration = Math.max(compiledDuration, key.time);
        attachmentTimelinesOf(skinName, track.slot).set(track.attachment, { deform: keys });
      }

      // -- sequence timelines: the other attachment timeline (issue #729) -----
      // Same triple, same table: `readAnimation` reads both names out of one
      // attachment map, and one attachment may carry both. `deform` is written
      // first where both exist, which is the order the parser tests them in.
      const sequenceTracks: MotionSequenceTrack[] = anim.sequence ?? [];
      for (const track of sequenceTracks) {
        const skinName = track.skin ?? 'default';
        const at = `animation "${animName}" sequence ${skinName}/${String(track.slot)}/${String(track.attachment)}`;
        const table = skinTables.get(skinName);
        if (!table) {
          throw new CompileError(
            `${at}: this rig emits no skin called "${skinName}" (it emits: ${[...skinTables.keys()].join(', ')})`, 'CE_COMPILE_ATTACHMENT_TIMELINE_SKIN_UNKNOWN',
          );
        }
        const perSlot = table[track.slot];
        if (!perSlot) {
          throw new CompileError(
            `${at}: skin "${skinName}" gives slot "${String(track.slot)}" no attachments` +
              (slotNames.has(track.slot) ? '' : ', and this rig does not declare that slot at all'), 'CE_COMPILE_ATTACHMENT_TIMELINE_SLOT_EMPTY',
          );
        }
        const attachment = perSlot[track.attachment];
        if (!attachment) {
          throw new CompileError(
            `${at}: slot "${track.slot}" in skin "${skinName}" has no attachment "${String(track.attachment)}" ` +
              `(it has: ${Object.keys(perSlot).join(', ')})`, 'CE_COMPILE_ATTACHMENT_TIMELINE_ATTACHMENT_UNKNOWN',
          );
        }
        const keys = compileSequenceTrack(track, anim.duration, attachment, at);
        for (const key of keys) compiledDuration = Math.max(compiledDuration, key.time);
        const slot = attachmentTimelinesOf(skinName, track.slot);
        if (slot.get(track.attachment)?.sequence) {
          throw new CompileError(`${at}: two sequence timelines on one attachment; merge them into one`, 'CE_COMPILE_SEQUENCE_TIMELINE_DUPLICATE');
        }
        slot.set(track.attachment, { ...(slot.get(track.attachment) ?? {}), sequence: keys });
      }

      const drawOrder = anim.drawOrder ? compileDrawOrder(anim.drawOrder, animName, anim.duration, slots) : [];
      for (const key of drawOrder) compiledDuration = Math.max(compiledDuration, key.time);

      const eventKeys = anim.events ? compileEvents(anim.events, animName, anim.duration, rig.events ?? {}) : [];
      // An event timeline counts towards the animation's length the same as any
      // other: `readAnimation` takes the duration from the longest timeline it
      // built, and `EventTimeline.getDuration()` is its last frame like the rest.
      for (const key of eventKeys) compiledDuration = Math.max(compiledDuration, key.time);

      // Rule 4: the declared duration is verified, because skeleton JSON does not
      // carry one — the loader takes the max key time.
      //
      // This arm is about the DECLARED DURATION being wrong, so it compares one
      // number per animation and tolerates a frame of it. The other arm —
      // `checkKeyTime`, above, per key — is about a key landing past the end, and
      // a frame is 16,667 times too coarse to see one. Both are needed: this one
      // catches an animation that stops a second early, and only that one catches
      // a key on a track whose neighbour already sits on the declared duration.
      if (Math.abs(compiledDuration - anim.duration) > FRAME) {
        throw new CompileError(
          `animation "${animName}" declares duration ${anim.duration}s but its last key is at ${compiledDuration}s`, 'CE_COMPILE_ANIMATION_DURATION_MISMATCH',
        );
      }
      // The model's record of the animation. Which groups the file carries, in
      // what order and under what spelling is the Spine emitter's
      // (`emitAnimation`: `readAnimation`'s reading order, each group only when
      // non-empty).
      animations.set(animName, {
        duration: anim.duration,
        bones: boneTimelines,
        slots: slotTimelines,
        constraints: {
          ik: constraintTimelines.ik,
          transform: constraintTimelines.transform,
          path: familyTimelines.path,
          physics: familyTimelines.physics,
          slider: familyTimelines.slider,
        },
        attachments: deformTimelines,
        drawOrder,
        events: eventKeys,
      });
    }
  });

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
    rig: buildRigInfo(rig, bones, meshes, manifest, images),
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
  if (type === 'path') return buildRigPath(att as RigPathAttachment, where, ctx);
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
 * `type: "path"` — the curve a path constraint slides bones along.
 *
 * Three things happen here that the parser will not do:
 *
 *   1. **`vertexCount` is checked against the group-of-three structure.** A count
 *      that is not a multiple of 3 does not throw anywhere:
 *      `Utils.newArray(vertexCount / 3, 0)` takes a fractional size happily, the
 *      groups of six then straddle the knots, and bones slide along a curve
 *      nobody drew. Too few points is the same failure with fewer symptoms — an
 *      open path needs 6 for one curve, a closed one 3.
 *   2. **A stated `lengths` is carried as stated** (issue #804), and checked for
 *      the one shape the parser cannot hold: `vertexCount / 3` entries, each
 *      finite and none below the one before it. The file is the record of what
 *      was measured, and the number an editor export states is the editor's
 *      measurement of a pose rigc cannot reproduce without posing (see
 *      `pathCurveLengths`) — so re-deriving it moved a production rig's bones by
 *      up to 0.0054 in issue #804's pose comparison, where carrying it moved none.
 *   3. **An omitted one is measured**, `vertexCount / 3` entries over the closed
 *      chain (`pathChain`), on the unconstrained setup pose.
 */
function buildRigPath(att: RigPathAttachment, where: string, ctx: AttachmentContext): ModelPathAttachment {
  const vertices = buildVertexGeometry(att, where, ctx);
  const count = att.vertexCount;
  const closed = att.closed === true;
  if (count % 3 !== 0) {
    throw new CompileError(
      `${where}: vertexCount is ${count}, which is not a multiple of 3. A path's vertices are knots AND their ` +
        'Bezier handles, read in groups of three; the parser sizes its lengths array with `vertexCount / 3` and ' +
        'accepts a fractional size without a word, so the curves would straddle the knots.', 'CE_COMPILE_PATH_VERTEX_COUNT_MULTIPLE',
    );
  }
  const minimum = closed ? 3 : 6;
  if (count < minimum) {
    throw new CompileError(
      `${where}: vertexCount is ${count} and ${closed ? 'a closed' : 'an open'} path needs at least ${minimum} — ` +
        `${closed ? 'a closed path of K curves carries 3K points' : 'an open one carries 3(K + 1), the first and last being the end knots\' outer handles'}`, 'CE_COMPILE_PATH_VERTEX_COUNT_MINIMUM',
    );
  }
  const entries = count / 3;
  let lengths: number[];
  if (att.lengths !== undefined) {
    lengths = statedPathLengths(att.lengths, entries, closed, where);
  } else {
    const anchor = ctx.transforms.get(ctx.anchorBone);
    if (!anchor) throw new CompileError(`${where}: slot bone "${ctx.anchorBone}" has no setup transform`, 'CE_COMPILE_SLOT_SETUP_TRANSFORM_MISSING');
    const points = setupWorldVertices(vertices, anchor, ctx.transforms, where);
    lengths = pathCurveLengths(pathChain(points, true));
    // The total the runtime reads is the last CURVE's entry, `lengths[vertexCount
    // / 3 - (closed ? 1 : 2)]` (`PathConstraint.js:204-206`) — on an open path
    // the one before the trailing wrap-around entry, which nothing reads.
    const total = lengths[closed ? entries - 1 : entries - 2];
    if (lengths.length !== entries || !lengths.every((n) => Number.isFinite(n)) || !(total > 0)) {
      throw new CompileError(
        `${where}: the geometry measures ${lengths.length} entry(ies) where the parser sizes ${entries}, of total ` +
          `length ${String(total)}; a path of zero length divides by zero the first time a bone is placed on it`, 'CE_COMPILE_PATH_GEOMETRY_LENGTH_INVALID',
      );
    }
  }
  // Each optional key is present exactly when the spec declared it — the rule
  // the whole rig spec follows, so Spine's own defaults stand for the rest. The
  // field order (the parser's reading order, `:606-623`) is `emitPath`'s.
  return {
    kind: 'path',
    ...(att.closed !== undefined ? { closed: att.closed } : {}),
    ...(att.constantSpeed !== undefined ? { constantSpeed: att.constantSpeed } : {}),
    vertexCount: count,
    vertices,
    lengths: lengths.map(f32),
    ...(att.color !== undefined ? { editorColor: att.color } : {}),
  };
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
    depth = sampleMeshDepth(att.depth, 'authored', points, att.triangles,
      (px, py) => [anchor.worldX + px * toArt - img.width / 2, anchor.worldY + img.height / 2 - py * toArt],
      img.pageGrid === undefined ? plateAlpha(plate) : { unlocated: img.pageGrid.said },
      sheetGridOf(img, plate), where, ctx,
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
  if (generator.kind === 'contour') return buildContourAttachment(att, generator, placeholder, where, ctx);
  if (generator.kind === 'grid') return buildGridAttachment(att, generator, placeholder, where, ctx);
  if (generator.kind === 'segments') return buildSegmentsAttachment(att, generator, placeholder, where, ctx);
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

/**
 * Read a depth map, check it against the part it claims to describe, and put a
 * `z` on every vertex.
 *
 * ## The three refusals, and why each one is a refusal
 *
 * **A size that is not the part's.** The map is sampled in part-local pixels,
 * so a sheet of a different size is a different coordinate system; sampling it
 * anyway would read the right shape from the wrong place and produce a turn
 * that is subtly, plausibly wrong everywhere.
 *
 * **A colour image.** A depth map is one channel. Silently taking red from an
 * RGB file works right up until somebody hands over a normal map or a tinted
 * preview, and then the part turns by whatever the red channel happened to say.
 *
 * **A vertex the map does not cover.** This is the one that is easy to miss and
 * ruins the result. A `contour` mesh's vertices are ALL on the silhouette, and
 * the outline is pushed `margin` pixels OUTSIDE it — while a depth sheet is
 * usually cut to the art's own alpha. Sample naively and every vertex reads the
 * sheet's transparent background, the whole rim takes the background depth, and
 * the silhouette folds away from the turn. Nothing about that is detectable
 * downstream: the arithmetic is correct and the numbers are plausible. So a
 * sheet that carries an alpha channel is held to it, and the fix — dilate the
 * sheet past the mesh margin — is named in the message.
 *
 * ## The count beside the third refusal, and why it is a count (issue #449)
 *
 * A sheet with no transparent texel anywhere covers its whole grid by
 * construction, so the third refusal has nothing to hold it to and skips. That
 * is the encoding a monocular depth estimator produces — a full-frame opaque
 * render with the background in it — and it is a legitimate statement, so
 * skipping the refusal is right. What was wrong is that nothing took its place:
 * measured on one cell and one depth field, the same 54 %-background mesh is a
 * named refusal when the sheet's alpha is cut to the art and a green build when
 * it is 255 everywhere.
 *
 * ⚠️ **`range` is not where that shows up**, and this header said it was until
 * #449 measured it. On the build above `range` reads `[0, 223.97]` of a stated
 * 224 — full, healthy — because the background is a legitimate depth value and
 * a map that is half background has exactly as full a range as one that is all
 * subject. "Covers its whole grid" is true and about the wrong grid: the
 * question was never coverage of the *sheet*, it was whether the mesh is
 * sampling **art**.
 *
 * ⇒ what shows it is `undrawn`: how many of the mesh's vertices take their
 * depth from a texel **the part image does not draw**, over the same four
 * bilinear taps the refusal walks. That is a measurement, not a guess, so it is
 * reported and never refused — a full-frame sheet is a statement rigc has no
 * authority to guess away.
 *
 * 🔸 It is a raw count with no reach subtracted from it, which is why a
 * `contour` mesh reports most or all of its vertices: its outline is pushed
 * `margin` pixels outside the silhouette by design, and out there the part
 * draws nothing. That is the true reading of that geometry rather than a defect
 * in the count — the rim's depth really did come from off the art, which is
 * benign on a sheet dilated past the margin and is the whole failure on a
 * full-frame estimate. Discounting the margin would be borrowing a number
 * authored for the trace to mean "close enough" for the sheet, and rigc does
 * not invent tolerances.
 */
function sampleMeshDepth(
  spec: RigDepthMap,
  kind: 'contour' | 'grid' | 'authored',
  points: ReadonlyArray<readonly [number, number]>,
  /** The mesh's own triangle list, for the turn ceiling. */
  triangles: ReadonlyArray<number>,
  /**
   * A part-local pixel to the BIND space this mesh's vertices are emitted in —
   * the same composition `bindWeightedVertices` applies, handed in rather than
   * rebuilt so the two cannot diverge — taken in the slot bone's exact frame
   * (`computeExactFrameTransforms`) rather than the runtime's. The two differ
   * in the last bits only, and those bits are the runtime's π rather than the
   * mesh: an unrotated bone reads `b = −2.3e-8` there, which turns the exact
   * zero this ceiling reads as "this axis cannot fold" into a fold at
   * 89.99997° (issue #1021; `TC03` and `TC06` are that claim).
   *
   * 🚨 The ceiling has to be taken in bind space and in no other. A deform
   * offset is authored there, so a rotated slot bone MIXES the two axes: a
   * ceiling measured in part-aligned pixels would report the yaw limit of a
   * turn nobody is taking. It is also scale-sensitive — a ratio of an area to
   * an area with a depth substituted into it — so part pixels have to reach the
   * units `z` is already in before it is taken.
   */
  toBind: (px: number, py: number) => readonly [number, number],
  /**
   * The PART's own alpha channel, in the same grid the sheet is sampled in —
   * what the drawing actually covers, as against what the sheet covers.
   *
   * The two are different questions and the header says why. This one has no
   * refusal behind it: it is counted, reported, and left to the author.
   *
   * `unlocated` in its place when the part's texels cannot be located — a
   * region lifted off a page whose file is not its declared size (issue #750),
   * carrying `pageGridSaid`'s clause — and the count is then `null` with that
   * clause beside it: withheld, rather than taken off another part of the page.
   */
  partAlpha: Uint8Array | { unlocated: string },
  /** The plate's grid the points and `partAlpha` are in, and on a `scale:` page the drawing's the sheet is in. */
  grid: SheetGrid,
  where: string,
  ctx: AttachmentContext,
  /** Authored setup-world vertices, already in the depth turn's evaluation space. */
  turnPoints?: ReadonlyArray<readonly [number, number]>,
): {
  z: number[];
  /** The tone-curved 0..1 nearness per vertex, which `bind` thresholds. */
  nearness: number[];
  summary: NonNullable<CompileResult['meshes'][number]['depth']>;
} {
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

  const { map, cover, opaqueEverywhere } = readGreySheet(spec.image, 'depth', grid, where, ctx);
  const { partWidth, partHeight } = grid;
  // Where each vertex lands on the sheet: its own position, or on a `scale:`
  // page the same point of the drawing (issue #762). `[1, 1]` everywhere else,
  // and a product with 1 is the operand, so those routes read what they read.
  const [toSheetX, toSheetY] = sheetRatio(grid);

  // Every texel a bilinear tap touches has to be covered, not just the nearest
  // one: a vertex half a pixel outside the sheet blends real depth with the
  // background and lands somewhere neither states.
  //
  // 🔒 One walk, one footprint, two readings. `cover` is the SHEET's alpha and
  // decides a refusal; `partAlpha` is the PART's and decides a count. They are
  // deliberately the same four taps and the same clamp — the second is the
  // first's instinct applied to the other input (issue #449), and writing it as
  // a second loop is how the two would come to disagree about which texels a
  // vertex reads. On a `scale:` page the two inputs are on two grids (#762),
  // so the one footprint is placed on each: the sheet's at the vertex's
  // drawing position, the part's at its texel position — the same point of
  // the picture. Everywhere else the two placements are one.
  const sheetWidth = map.width;
  const sheetHeight = map.height;
  const clampTo = (n: number) => (i: number): number => (i < 0 ? 0 : i > n - 1 ? n - 1 : i);
  const cx = clampTo(partWidth);
  const cy = clampTo(partHeight);
  const sx = clampTo(sheetWidth);
  const sy = clampTo(sheetHeight);
  const uncovered: number[] = [];
  let undrawn = 0;
  for (let v = 0; v < points.length; v++) {
    const x0 = Math.floor(points[v][0] - 0.5);
    const y0 = Math.floor(points[v][1] - 0.5);
    const sx0 = Math.floor(points[v][0] * toSheetX - 0.5);
    const sy0 = Math.floor(points[v][1] * toSheetY - 0.5);
    let covered = true;
    let drawn = true;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const at = cy(y0 + dy) * partWidth + cx(x0 + dx);
      if (cover[sy(sy0 + dy) * sheetWidth + sx(sx0 + dx)] !== 255) covered = false;
      // Zero, not a threshold: "the part image draws nothing here" is a fact
      // about the file, and any other cut-off would be rigc deciding how faint
      // a texel has to be before it stops counting as art.
      if (partAlpha instanceof Uint8Array && partAlpha[at] === 0) drawn = false;
    }
    if (!opaqueEverywhere && !covered) uncovered.push(v);
    if (!drawn) undrawn++;
  }
  if (uncovered.length > 0) {
    const first = uncovered[0];
    // The two topologies run out of sheet for different reasons, and a message
    // that explains the wrong one sends the author to the wrong fix.
    const why =
      kind === 'contour'
        ? 'A contour mesh puts every vertex ON the silhouette and pushes it out by the margin, so a sheet cut to ' +
          'the art stops short of every one of them. Dilate the sheet past the mesh margin, or lower the margin.'
        : kind === 'authored'
          ? 'The authored setup vertices reach outside the sheet coverage. Extend the sheet to cover their bilinear taps, or correct the setup geometry.'
          : 'A grid spans the whole part window, corners included, while a sheet is usually cut to the art — so the ' +
          'lattice reaches past it wherever the art does not fill the window. Dilate the sheet to the window, or ' +
          'state "us"/"vs" that keep the lattice inside the art.';
    throw new CompileError(
      `${where}: the depth map "${spec.image}" does not cover ${uncovered.length} of the mesh's ${points.length} ` +
        `vertices — the first is vertex ${first} at (${points[first][0]}, ${points[first][1]})` +
        // On a `scale:` page that position is in the page's texels and the sheet
        // is the drawing's (issue #762), so the pixel of the sheet is named too.
        (grid.scaled === undefined
          ? ''
          : ` in the page's texels, pixel (${f32(points[first][0] * toSheetX)}, ${f32(points[first][1] * toSheetY)}) of ` +
            'the drawing-sized sheet') +
        `. ${why} ` +
        'Sampling anyway would give those vertices the sheet\'s background depth and fold them away from the turn.', 'CE_COMPILE_DEPTH_COVERAGE_INCOMPLETE',
    );
  }

  const z: number[] = [];
  const nearness: number[] = [];
  let lo = Infinity;
  let hi = -Infinity;
  for (const [x, y] of points) {
    const n = toneLevel(sampleLevel(map, x * toSheetX, y * toSheetY), spec.near as DepthNear, tone);
    const d = n * spec.zScale;
    nearness.push(n);
    z.push(d);
    if (d < lo) lo = d;
    if (d > hi) hi = d;
  }
  return {
    z,
    nearness,
    summary: {
      image: spec.image,
      digest: depthDigest(map),
      near: spec.near,
      zScale: spec.zScale,
      tone,
      range: [f32(lo), f32(hi)],
      ...(partAlpha instanceof Uint8Array ? { undrawn } : { undrawn: null, unlocated: partAlpha.unlocated }),
      ceiling: turnCeiling(
        turnPoints ?? points.map(([px, py]) => toBind(px, py)),
        z,
        triangles,
        ctx.turnNarrowing === undefined ? undefined : { narrowing: ctx.turnNarrowing },
      ),
    },
  };
}

/** One bone of the rig as `bindWeightedVertices` wants it: by name, with its setup inverse. */
function meshBoneRef(name: string, where: string, ctx: AttachmentContext): MeshBoneRef {
  const transform = ctx.transforms.get(name);
  if (!transform) throw new CompileError(`${where}: bone "${name}" has no setup transform`, 'CE_COMPILE_MESH_BONE_SETUP_TRANSFORM_MISSING');
  if (!ctx.bones.some((b) => b.name === name)) throw new CompileError(`${where}: bone "${name}" is not in the rig's bone list`, 'CE_COMPILE_MESH_BONE_NOT_DECLARED');
  return { name, toBind: (wx, wy) => toBoneLocal(transform, wx, wy) };
}

/**
 * The grid a mesh's vertices are in, and the grid a sheet made for its part is in.
 *
 * The vertices are in the PLATE's grid — the texels the part's alpha is read
 * off (`partPlate`). A sheet is made beside the art, at the drawing's size,
 * which is what `CompiledImage.width/height` are on every route. The two are
 * one grid on a loose part and on a page at scale 1; on a page that declares a
 * `scale:` other than 1 the plate is the drawing times that scale, and `scaled`
 * carries the drawing's size and the stated scale (issue #762).
 */
interface SheetGrid {
  /** The plate's size, in the grid the vertices are in. */
  partWidth: number;
  partHeight: number;
  /** The drawing's size and the page's stated `scale:`, when that is not 1. */
  scaled?: { width: number; height: number; scale: number };
}

/** The grid a sheet for this part is read in: the plate's, and the drawing's beside it on a `scale:` page. */
function sheetGridOf(img: CompiledImage, plate: Plate): SheetGrid {
  return img.atlasScale === undefined
    ? { partWidth: plate.width, partHeight: plate.height }
    : { partWidth: plate.width, partHeight: plate.height, scaled: { width: img.width, height: img.height, scale: img.atlasScale } };
}

/**
 * Where a vertex at a plate position lands on a sheet read in `grid` — the
 * position itself, or on a `scale:` page the same point of the drawing: the
 * texel position times the ratio of the drawing to the plate, which is the
 * atlas's stated scale undone. Two numbers the compiler was handed, divided;
 * nothing resampled, nothing chosen.
 */
function sheetRatio(grid: SheetGrid): readonly [number, number] {
  return grid.scaled === undefined
    ? [1, 1]
    : [grid.scaled.width / grid.partWidth, grid.scaled.height / grid.partHeight];
}

/**
 * Read a one-channel sheet in a part's own pixel grid.
 *
 * Two callers want the same three refusals — the depth map and the soft-region
 * mask — and both are a greyscale image that has to line up with the art. What
 * they do with the levels differs; that a colour file or a mismatched size is a
 * refusal by name does not.
 *
 * `purpose` only spells the messages. It is not a mode: the checks are the same
 * either way, and a reader has to be told which of their inputs is at fault.
 *
 * 📐 **The part's own pixel grid is the drawing's** (issue #762). On a page
 * that declares a `scale:` it used to be the page's texels, so a sheet made at
 * the art's size — the size this attachment's loose `image` is, and the one
 * `docs/AUTHORING.md` asks for — was refused on the restatement `A06` itself
 * prints (`is 96x64 and the part is 48x32`), and the same rig spec stopped
 * resolving against a pack of the same parts. The sheet is now compared to the
 * drawing and read at each vertex's drawing position (`sheetRatio`), so one
 * sheet serves every route. A drawing whose descaled size is not whole — the
 * pack's rounding — has no sheet of its size, and the refusal says both sizes.
 */
function readGreySheet(
  image: string,
  purpose: 'depth' | 'soft',
  grid: SheetGrid,
  where: string,
  ctx: AttachmentContext,
): { map: DepthMap; cover: Uint8Array; opaqueEverywhere: boolean } {
  const { scaled } = grid;
  const sheetWidth = scaled === undefined ? grid.partWidth : scaled.width;
  const sheetHeight = scaled === undefined ? grid.partHeight : scaled.height;
  const noun = purpose === 'depth' ? 'depth map' : 'soft mask';
  if (typeof image !== 'string' || image.length === 0) {
    throw new CompileError(`${where}: the "${purpose}" block has no image to read`, 'CE_COMPILE_GREY_SHEET_IMAGE_MISSING');
  }
  const path = join(ctx.imagesDir, image);
  if (!existsSync(path)) {
    throw new CompileError(`${where}: the ${noun} "${image}" is not at ${relative(process.cwd(), path)}`, 'CE_COMPILE_GREY_SHEET_IMAGE_NOT_FOUND');
  }
  const sheet = readPlate(path);
  if (sheet.width !== sheetWidth || sheet.height !== sheetHeight) {
    throw new CompileError(
      scaled === undefined
        ? `${where}: the ${noun} "${image}" is ${sheet.width}x${sheet.height} and the part is ` +
            `${grid.partWidth}x${grid.partHeight}. It is sampled in the part's own pixel grid, so the two are the same size — ` +
            'resample the sheet, or point at the one that was made for this part.'
        : `${where}: the ${noun} "${image}" is ${sheet.width}x${sheet.height} and the part is a ` +
            `${scaled.width}x${scaled.height} drawing — ${grid.partWidth}x${grid.partHeight} texels on a page that ` +
            `declares scale: ${scaled.scale}, which makes a texel ${f32(1 / scaled.scale)}px of the drawing. It is ` +
            "sampled in the part's own pixel grid, which is the drawing's, at each vertex's texel position over " +
            `that scale — so the sheet is ${scaled.width}x${scaled.height}, the size of the loose art, whatever the ` +
            'page holds. Resample the sheet, or point at the one that was made for this part.', 'CE_COMPILE_GREY_SHEET_SIZE_MISMATCH',
    );
  }
  // One channel, proved rather than assumed.
  const level = new Uint8Array(sheet.width * sheet.height);
  const cover = new Uint8Array(sheet.width * sheet.height);
  let opaqueEverywhere = true;
  for (let i = 0; i < level.length; i++) {
    const r = sheet.data[i * 4];
    const g = sheet.data[i * 4 + 1];
    const b = sheet.data[i * 4 + 2];
    if (r !== g || g !== b) {
      throw new CompileError(
        `${where}: the ${noun} "${image}" is not greyscale — pixel (${i % sheet.width}, ${Math.floor(i / sheet.width)}) ` +
          `is rgb(${r}, ${g}, ${b}). It is one channel; reading red out of a colour file would use whatever that ` +
          'channel happened to hold.', 'CE_COMPILE_GREY_SHEET_NOT_GREYSCALE',
      );
    }
    level[i] = r;
    const a = sheet.data[i * 4 + 3];
    cover[i] = a;
    if (a !== 255) opaqueEverywhere = false;
  }
  return { map: { width: sheet.width, height: sheet.height, level }, cover, opaqueEverywhere };
}

/**
 * Read a soft-region mask and turn it into mesh weights on a second bone.
 *
 * ⭐ The level IS the weight — black still, white carried — sampled at each
 * vertex with the same bilinear the depth map uses, so a painted falloff
 * reaches the mesh as a painted falloff. The remainder always stays on the slot
 * bone, so every vertex closes at 1 by construction rather than by A20 catching
 * it later.
 *
 * 🚨 This was a DEPTH THRESHOLD for one day and that was wrong: softness and
 * prominence are different properties, the most prominent thing on a face is
 * the nose, and a nose does not wobble. See `RigSoftRegion` for the whole of
 * that correction.
 */
function softRegionWeights(
  spec: RigSoftRegion,
  points: ReadonlyArray<readonly [number, number]>,
  grid: SheetGrid,
  where: string,
  ctx: AttachmentContext,
): { weights: MeshVertexWeight[][]; levels: number[]; bone: string; mask: string; digest: string; carried: number; ramped: number } {
  const { bone } = spec;
  if (typeof bone !== 'string' || bone.length === 0) {
    throw new CompileError(`${where}: the "soft" block has no "bone"; it is the bone the soft region is carried by`, 'CE_COMPILE_SOFT_BONE_MISSING');
  }
  if (!ctx.bones.some((b) => b.name === bone)) {
    throw new CompileError(
      `${where}: "soft" names bone "${bone}", which this rig does not declare. rigc binds a region to a bone that ` +
        'already exists rather than creating one — a bone a physics constraint has to target is part of the ' +
        'skeleton, not a side effect of a mesh.', 'CE_COMPILE_SOFT_BONE_UNKNOWN',
    );
  }
  if (bone === ctx.anchorBone) {
    throw new CompileError(
      `${where}: "soft" names "${bone}", which is this slot's own bone. Carrying the region with the bone the rest ` +
        'of the mesh is already pinned to moves nothing — a soft region needs a bone that can move independently, ' +
        'which is what a physics constraint is put on.', 'CE_COMPILE_SOFT_BONE_IS_ANCHOR',
    );
  }
  const { map: sheet } = readGreySheet(spec.mask, 'soft', grid, where, ctx);
  // Read at the drawing's position on a `scale:` page, as the depth map is (issue #762).
  const [toSheetX, toSheetY] = sheetRatio(grid);
  let carried = 0;
  let ramped = 0;
  const levels: number[] = [];
  const weights = points.map(([x, y]) => {
    const w = sampleLevel(sheet, x * toSheetX, y * toSheetY) / 255;
    levels.push(w);
    if (w >= 1) carried++;
    else if (w > 0) ramped++;
    if (w <= 0) return [{ bone: 'anchor', weight: 1 }] as MeshVertexWeight[];
    if (w >= 1) return [{ bone: 'control', control: 0, weight: 1 }] as MeshVertexWeight[];
    return [
      { bone: 'anchor', weight: 1 - w },
      { bone: 'control', control: 0, weight: w },
    ] as MeshVertexWeight[];
  });
  if (carried === 0 && ramped === 0) {
    throw new CompileError(
      `${where}: the soft mask "${spec.mask}" carries no vertex of this mesh — every one of its ${points.length} ` +
        'vertices samples black. A region that moves nothing is a physics constraint with nothing on the end of it; ' +
        'check that the mask is painted where the mesh actually is, and that it is white where the art is soft.', 'CE_COMPILE_SOFT_MASK_INERT',
    );
  }
  return { weights, levels, bone, mask: spec.mask, digest: depthDigest(sheet), carried, ramped };
}

/**
 * Build a `grid` mesh: a lattice over the part window, at stated positions.
 *
 * It shares `contour`'s placement and weighting exactly — the window is the
 * PNG's own size, the mesh is centred on its slot bone, and every vertex is
 * pinned to that bone at weight 1 — and differs only in where the vertices go.
 * The two are kept as separate functions rather than one with a branch because
 * what they measure is different: a contour asks the art where its edge is and
 * reports how well it covered it, and a grid asks nothing of the art at all.
 *
 * ⭐ Why this exists at all: the lattice was being written BY HAND. The worked
 * portrait shipped 25 vertex pairs, 32 triangles and a perimeter numbered in
 * the one order the loader accepts — all of it a person's arithmetic, on the
 * one topology whose correctness is least visible. A hand-numbered hull that
 * lists an interior vertex first loads, draws and deforms wrong.
 */
function buildGridAttachment(
  att: RigMeshAttachment,
  generator: Extract<NonNullable<RigMeshAttachment['generator']>, { kind: 'grid' }>,
  placeholder: string,
  where: string,
  ctx: AttachmentContext,
): ModelMeshAttachment {
  if (att.image === undefined) {
    throw new CompileError(
      `${where}: a "grid" generator lays its lattice over the part's own window, so the attachment needs an ` +
        '"image" — there is nothing else here that says how big that window is', 'CE_COMPILE_GRID_IMAGE_MISSING',
    );
  }
  const stated = generator.us !== undefined || generator.vs !== undefined;
  const even = generator.cols !== undefined || generator.rows !== undefined;
  if (stated && even) {
    throw new CompileError(
      `${where}: the "grid" generator states both positions ("us"/"vs") and a count ("cols"/"rows"). They are two ` +
        'answers to where the columns go, and a spec carrying both leaves a reader unable to say which one built ' +
        'the mesh. Drop one — positions are the more precise of the two.', 'CE_COMPILE_GRID_POSITIONS_AND_COUNT',
    );
  }
  if (!stated && !even) {
    throw new CompileError(
      `${where}: the "grid" generator says neither where its columns go ("us"/"vs", fractions of the window) nor ` +
        'how many there are ("cols"/"rows"). A lattice is not a default.', 'CE_COMPILE_GRID_POSITION_AND_COUNT_MISSING',
    );
  }
  const spread = (n: unknown, name: string): number[] => {
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 2) {
      throw new CompileError(`${where}: "${name}" is ${JSON.stringify(n)}; it is a whole number of at least 2`, 'CE_COMPILE_GRID_COUNT_INVALID');
    }
    // An even division spans the whole window. A lattice that should sit inside
    // it states its own positions — which is what `us`/`vs` are for.
    return Array.from({ length: n }, (_, i) => i / (n - 1));
  };
  const us = stated ? generator.us : spread(generator.cols, 'cols');
  const vs = stated ? generator.vs : spread(generator.rows, 'rows');
  if (us === undefined || vs === undefined) {
    throw new CompileError(
      `${where}: the "grid" generator states ${us === undefined ? '"vs"' : '"us"'} and not ` +
        `${us === undefined ? '"us"' : '"vs"'}; a lattice needs both axes`, 'CE_COMPILE_GRID_AXIS_MISSING',
    );
  }

  const img = atlasedImage(att.image, where, ctx);
  const plate = partPlate(img);

  let geometry;
  try {
    geometry = buildGridMesh({ size: [plate.width, plate.height], us, vs });
  } catch (err) {
    if (err instanceof MeshError) throw new CompileError(`${where}: ${err.message}`, 'CE_COMPILE_GRID_GENERATOR_INVALID');
    throw err;
  }

  const w = img.width;
  const h = img.height;
  const toArt = w / plate.width;
  if (att.width !== undefined && att.width !== w) {
    throw new CompileError(`${where}: the spec says width ${att.width} and "${att.image}" measures ${w}`, 'CE_COMPILE_GENERATED_IMAGE_WIDTH_MISMATCH');
  }
  if (att.height !== undefined && att.height !== h) {
    throw new CompileError(`${where}: the spec says height ${att.height} and "${att.image}" measures ${h}`, 'CE_COMPILE_GENERATED_IMAGE_HEIGHT_MISMATCH');
  }
  const anchor = ctx.transforms.get(ctx.anchorBone);
  const frame = ctx.exactFrames.get(ctx.anchorBone);
  if (!anchor || !frame) throw new CompileError(`${where}: slot bone "${ctx.anchorBone}" has no setup transform`, 'CE_COMPILE_SLOT_SETUP_TRANSFORM_MISSING');
  if (!ctx.bones.some((b) => b.name === ctx.anchorBone)) {
    throw new CompileError(`${where}: slot bone "${ctx.anchorBone}" is not in the rig's bone list`, 'CE_COMPILE_SLOT_BONE_NOT_DECLARED');
  }
  // Sampled BEFORE the encode, because `bind` rewrites the weights the encode
  // then writes out.
  const depth =
    generator.depth === undefined
      ? undefined
      :
        sampleMeshDepth(
          generator.depth,
          'grid',
          geometry.points,
          geometry.triangles,
          (px, py) => toBoneLocal(frame, frame.worldX + px * toArt - w / 2, frame.worldY + h / 2 - py * toArt),
          // The lattice's geometry takes nothing off the texels — its window is
          // the plate's size, which is the atlas's own `offsets` — so a page
          // whose file is not its declared size costs a grid only this one
          // count, and the count is what is withheld (issue #750).
          img.pageGrid === undefined ? plateAlpha(plate) : { unlocated: img.pageGrid.said },
          sheetGridOf(img, plate),
          where,
          ctx,
        );
  const bound =
    generator.soft === undefined
      ? undefined
      : softRegionWeights(generator.soft, geometry.points, sheetGridOf(img, plate), where, ctx);
  if (bound) geometry = { ...geometry, weights: bound.weights };
  const vertices = bindWeightedVertices(
    geometry,
    (px, py) => [anchor.worldX + px * toArt - w / 2, anchor.worldY + h / 2 - py * toArt],
    {
      anchor: { name: ctx.anchorBone, toBind: (wx, wy) => toBoneLocal(anchor, wx, wy) },
      controls: bound ? [meshBoneRef(bound.bone, where, ctx)] : [],
    },
  );
  ctx.meshBones.add(ctx.anchorBone);
  if (bound) ctx.meshBones.add(bound.bone);
  if (depth !== undefined) ctx.depths.set(`${ctx.skinName}/${ctx.slotName}/${placeholder}`, depth.z);
  if (bound) ctx.softMasks.set(`${ctx.skinName}/${ctx.slotName}/${placeholder}`, { mask: bound.mask, levels: bound.levels });
  ctx.meshes.push({
    slot: ctx.slotName,
    kind: 'grid',
    attachments: [placeholder],
    vertices: geometry.uvs.length / 2,
    triangles: geometry.triangles.length / 3,
    bones: bound ? [ctx.anchorBone, bound.bone] : [ctx.anchorBone],
    depth: depth?.summary,
    soft:
      bound === undefined
        ? undefined
        : { mask: bound.mask, digest: bound.digest, bone: bound.bone, carried: bound.carried, ramped: bound.ramped },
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
  generator: Extract<NonNullable<RigMeshAttachment['generator']>, { kind: 'segments' }>,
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

/**
 * Build a `segments` mesh: a lattice over the part's alpha, weighted by distance
 * to the bone segments `bones` names.
 *
 * ⭐ `bones` is the one decision the author makes, and everything else is read
 * off something already in front of the compiler: the lattice off the image's
 * alpha, each segment off the skeleton's setup pose (a bone's origin, the next
 * chain link's origin, a bone's `length` tip) or off the two points a span
 * states, and every weight off the distance between a vertex and those
 * segments. No segment is invented — a bone with no `length` and no next link
 * has an origin and no segment, and is refused by name.
 *
 * The placement is the one every generator on this route uses — the slot bone
 * at the window's centre — unless `anchor` says where in the part's pixels the
 * slot bone sits, which is what a part drawn somewhere other than centred on
 * its bone needs, because unlike a pinned generator this one's weights depend
 * on where the art is relative to the bones.
 */
function buildSegmentsAttachment(
  att: RigMeshAttachment,
  generator: Extract<NonNullable<RigMeshAttachment['generator']>, { kind: 'segments' }>,
  placeholder: string,
  where: string,
  ctx: AttachmentContext,
): ModelMeshAttachment {
  if (att.image === undefined) {
    throw new CompileError(
      `${where}: a "segments" generator lays its lattice over the part's own alpha, so the attachment needs an ` +
        '"image" — there is nothing else here that says which pixels are art', 'CE_COMPILE_SEGMENTS_IMAGE_MISSING',
    );
  }
  const img = atlasedImage(att.image, where, ctx);
  if (img.pageGrid !== undefined) {
    throw new CompileError(
      `${where}: a "segments" generator lays its lattice over the part's own alpha, and "${att.image}" is lifted ` +
        'off a packed page at the coordinates the atlas states, which on this file are not where its texels are — ' +
        `so there is no art here to cover, only another part of the page. ${img.pageGrid.sentence}`, 'CE_COMPILE_SEGMENTS_ATLAS_GRID_UNSUPPORTED',
    );
  }
  if (img.atlasScale !== undefined) {
    throw new CompileError(
      `${where}: a "segments" generator measures its "cell" and its falloff "radius" in the part's pixels, and ` +
        `"${att.image}" sits on a page that declares scale: ${img.atlasScale}, where a pixel of the drawing is not a ` +
        'texel of the page. This generator does not convert between the two; build it from the loose part, or ' +
        'from a pack at scale 1', 'CE_COMPILE_SEGMENTS_ATLAS_SCALE_UNSUPPORTED',
    );
  }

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

  // -- the lattice -----------------------------------------------------------
  const plate = partPlate(img);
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
      refs.push(meshBoneRef(name, where, ctx));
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
    anchor: meshBoneRef(ctx.anchorBone, where, ctx),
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
  ctx.meshBones.add(ctx.anchorBone);
  for (const k of [...bound].sort((a, b) => a - b)) ctx.meshBones.add(named[k]);
  ctx.meshes.push({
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
  });
  return {
    kind: 'mesh',
    ...meshTextureKeys(att, placeholder),
    uvs: geometry.uvs.map(f32),
    triangles: geometry.triangles,
    vertices: bindingsOnF32(vertices),
    ...generatedHullAndEdges(geometry, where),
    width: f32(w),
    height: f32(h),
  };
}

/** Defaults for the `contour` generator's optional parameters, stated once. */
const CONTOUR_DEFAULTS = { margin: 1, maxVertices: 64, alpha: 1 } as const;

/**
 * Build a `contour` mesh: measure the attachment's own PNG, trace it, mesh it.
 *
 * ## Why this branch does not share the one above
 *
 * A `ring` or a `ribbon` takes its window size from the spec and its authority
 * from control bones. A contour takes both from the art: the size is the PNG's
 * own (so there is no number to disagree with the pixels), and there are no
 * control bones at all, because every vertex is pinned to the slot bone —
 * `buildContourMesh`'s header says why that is the whole weighting model.
 *
 * ⚠️ It reads PIXELS, which nothing else in this compiler does. `src/png.ts`
 * deliberately stops at the header, so the decode comes from
 * [`tools/plate.ts`](../tools/plate.ts) — the same codec `render` and `check`
 * already sample pages with, so "what alpha does this file have" has one answer
 * in this repository rather than two.
 *
 * The placement is the one the generator path documents: no manifest means no
 * crop to flip against, so the part window is centred on its own slot bone —
 * which is also what puts an undeformed contour mesh exactly where the plain
 * region attachment would have drawn it.
 */
function buildContourAttachment(
  att: RigMeshAttachment,
  generator: Extract<NonNullable<RigMeshAttachment['generator']>, { kind: 'contour' }>,
  placeholder: string,
  where: string,
  ctx: AttachmentContext,
): ModelMeshAttachment {
  if (att.image === undefined) {
    throw new CompileError(
      `${where}: a "contour" generator traces the part's own alpha, so the attachment needs an "image" — ` +
        'there is nothing else here that says which pixels to measure', 'CE_COMPILE_CONTOUR_IMAGE_MISSING',
    );
  }
  const img = atlasedImage(att.image, where, ctx);
  // 🔒 **A trace needs the part's texels, and on a page that is not its
  // declared size the lift does not have them** (issue #750). `extractRegion`
  // addresses the page at the coordinates the atlas states; on a file of any
  // other size those are a different part of the picture — measured on a
  // half-resolution pack, the lift came back with no pixel above alpha 0 and
  // the build refused with "there is no silhouette to trace", a true sentence
  // about the wrong texels. Unlike an authored mesh's fit, which is a
  // measurement and is withheld, this outline IS the geometry: there is no mesh
  // to build without it, and the compiler invents none. So it is refused, with
  // `A06`'s own sentence, which names the ratio and the repair — on `build`
  // this refusal arrives before the gate, where `A06` would have said it.
  if (img.pageGrid !== undefined) {
    throw new CompileError(
      `${where}: a "contour" generator traces the part's own alpha, and "${att.image}" is lifted off a packed ` +
        'page at the coordinates the atlas states, which on this file are not where its texels are — so there is ' +
        `no silhouette here to trace, only another part of the page. ${img.pageGrid.sentence}`, 'CE_COMPILE_CONTOUR_ATLAS_GRID_UNSUPPORTED',
    );
  }
  // ⚠️ Nothing here reads the PNG's colour type. `hasAlpha` answers "where does
  // this file keep its alpha", not "is any pixel of it transparent" — a tRNS
  // chunk is real transparency (issue #215) and an all-255 alpha channel is
  // none — so "this part has no silhouette to trace" is a question about pixels,
  // and `buildContourMesh` refuses it by counting them.
  const plate = partPlate(img);
  const alpha = plateAlpha(plate);

  const margin = generator.margin ?? CONTOUR_DEFAULTS.margin;
  const maxVertices = generator.maxVertices ?? CONTOUR_DEFAULTS.maxVertices;
  const threshold = generator.alpha ?? CONTOUR_DEFAULTS.alpha;
  let geometry;
  try {
    geometry = buildContourMesh({
      mask: { width: plate.width, height: plate.height, alpha },
      threshold,
      tolerance: generator.tolerance,
      margin,
      maxVertices,
      // The spec's two distances are the drawing's pixels; on a `scale:` page
      // the trace runs on texels, and the STATED scale is what converts them
      // (issue #779). Off one, `atlasScale` is absent and nothing is multiplied.
      ...(img.atlasScale === undefined ? {} : { pageScale: img.atlasScale }),
    });
  } catch (err) {
    if (err instanceof MeshError) throw new CompileError(`${where}: ${err.message}`, 'CE_COMPILE_CONTOUR_GENERATOR_INVALID');
    throw err;
  }

  // Two grids, and they are the same one except on an imported page that
  // declares a `scale:`. The trace happens on the pixels that exist — the
  // plate's — and the mapping into world units below is the DRAWING's, which is
  // what `img.width/height` are (`resolveFromAtlas`). Keeping them apart is what
  // stops a contour mesh and a plain region attachment of the same imported art
  // from landing in different units (#267); on the loose path and on any pack at
  // `scale: 1` the two are equal and `toArt` is 1, so nothing moves.
  const w = img.width;
  const h = img.height;
  const toArt = w / plate.width;
  if (att.width !== undefined && att.width !== w) {
    throw new CompileError(`${where}: the spec says width ${att.width} and "${att.image}" measures ${w}`, 'CE_COMPILE_GENERATED_IMAGE_WIDTH_MISMATCH');
  }
  if (att.height !== undefined && att.height !== h) {
    throw new CompileError(`${where}: the spec says height ${att.height} and "${att.image}" measures ${h}`, 'CE_COMPILE_GENERATED_IMAGE_HEIGHT_MISMATCH');
  }
  const anchor = ctx.transforms.get(ctx.anchorBone);
  const frame = ctx.exactFrames.get(ctx.anchorBone);
  if (!anchor || !frame) throw new CompileError(`${where}: slot bone "${ctx.anchorBone}" has no setup transform`, 'CE_COMPILE_SLOT_SETUP_TRANSFORM_MISSING');
  if (!ctx.bones.some((b) => b.name === ctx.anchorBone)) {
    throw new CompileError(`${where}: slot bone "${ctx.anchorBone}" is not in the rig's bone list`, 'CE_COMPILE_SLOT_BONE_NOT_DECLARED');
  }
  const vertices = bindWeightedVertices(
    geometry,
    (px, py) => [anchor.worldX + px * toArt - w / 2, anchor.worldY + h / 2 - py * toArt],
    { anchor: { name: ctx.anchorBone, toBind: (wx, wy) => toBoneLocal(anchor, wx, wy) }, controls: [] },
  );
  ctx.meshBones.add(ctx.anchorBone);
  // The vertices are on the TRACED grid — the plate's — and the depth map is
  // read at the same point of the drawing, which on a `scale:` page is that
  // position over the stated scale (`sheetRatio`, issue #762). `toArt` scales
  // positions into world units afterwards and does not touch `z`, which
  // carries its own stated scale.
  const depth =
    generator.depth === undefined
      ? undefined
      :
        sampleMeshDepth(
          generator.depth,
          'contour',
          geometry.points,
          geometry.triangles,
          (px, py) => toBoneLocal(frame, frame.worldX + px * toArt - w / 2, frame.worldY + h / 2 - py * toArt),
          alpha,
          sheetGridOf(img, plate),
          where,
          ctx,
        );
  if (depth !== undefined) ctx.depths.set(`${ctx.skinName}/${ctx.slotName}/${placeholder}`, depth.z);
  ctx.meshes.push({
    slot: ctx.slotName,
    kind: 'contour',
    attachments: [placeholder],
    vertices: geometry.uvs.length / 2,
    triangles: geometry.triangles.length / 3,
    bones: [ctx.anchorBone],
    coverage: geometry.contour?.coverage,
    // In the drawing's pixels, like the authored fit's (issue #762). The trace
    // runs on the plate's grid with the spec's margin and tolerance converted
    // onto it by the stated scale (issue #779), and its refusals state both.
    ...(geometry.contour === undefined ? {} : drawingOvershoot(geometry.contour.overshoot, img.atlasScale)),
    holePixels: geometry.contour?.holePixels,
    depth: depth?.summary,
  });
  // Same rule a region attachment follows: the atlas region is the PNG's
  // basename, so a placeholder named anything else needs `path` written down or
  // the loader resolves nothing. Stated once in `attachmentPath` since #577 —
  // this comment used to be the rule's only statement, beside four emit sites
  // that disagreed with it — and spread right after `type` by
  // `meshTextureKeys` since #791.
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

// ---------------------------------------------------------------------------
// rig-declared constraints
// ---------------------------------------------------------------------------

/** The rig-constraint shape as this file consumes it: a name, a type, and fields. */
type RigConstraintInput = { name: string; type: string } & Record<string, unknown>;

/** The six property names a transform constraint may map between (`:241`, `:521`). */
const TRANSFORM_PROPERTIES = ['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearY'];

/**
 * How far past a boundary an end of a `rotate` slider's driving range may sit
 * before the refusal below fires, in degrees.
 *
 * ⭐ **Outward at both ends**, which is the whole reason it is named: 0° and 360°
 * are the two values an author of a face axis or a full-circle dial actually aims
 * at, and `from − to / scale` is three authored numbers and a division, so an
 * intended 0° can arrive as `-1e-13` and an intended 360° as `360.0000000001`.
 * The slack exists so arithmetic noise around either aim is not a refusal.
 *
 * Nothing is tuned. The failure it separates from is gross: a wrapped reading
 * moves the applied time by `360 · scale`.
 */
const SLIDER_WRAP_SLACK = 1e-6;

/** What a constraint's names resolve against. */
interface ConstraintContext {
  boneNames: Set<string>;
  slotNames: Set<string>;
  /** slot -> the skins whose table gives that slot a path attachment. */
  pathSlots: Map<string, string[]>;
  /** Animations the motion spec declares — a slider names one of them. */
  animationNames: Set<string>;
  /**
   * The duration each of those declares, which is what turns a slider's
   * `from`/`to`/`scale` into the range of driving values that can reach a frame.
   * Only the slider's 360° refusal reads it.
   */
  animationDurations: Map<string, number>;
}

/**
 * 4.3 puts every constraint in one array and branches on `type`. An entry whose
 * type matches no case is dropped with no error and no `default:` branch, so an
 * unimplemented type is refused here by name rather than emitted and lost.
 */
function buildRigConstraint(spec: RigConstraintInput, ctx: ConstraintContext): ModelConstraint {
  const where = `rig constraint "${spec.name}"`;
  const boneNames = ctx.boneNames;
  const needBone = (name: unknown, field: string): string => {
    if (typeof name !== 'string' || !boneNames.has(name)) {
      throw new CompileError(`${where}: ${field} names ${JSON.stringify(name)}, which the rig does not declare as a bone`, 'CE_COMPILE_CONSTRAINT_BONE_UNKNOWN');
    }
    return name;
  };
  /**
   * One of the enum names the parser's `Utils.enumValue` can resolve.
   *
   * The rule is exactly `enumValue`'s own: only the first letter's case is free,
   * because that is the single character it normalises. Anything else resolves to
   * `undefined` and is assigned without a word, and the constraint then runs a
   * mode nobody chose — see `RIG_PATH_POSITION_MODES`.
   */
  const needEnum = (value: unknown, field: string, allowed: readonly string[]): string => {
    if (typeof value !== 'string' || !allowed.includes(value.charAt(0).toUpperCase() + value.slice(1))) {
      throw new CompileError(
        `${where}: ${field} is ${JSON.stringify(value)}; known: ${allowed.join(', ')} (only the first letter's case is ` +
          "free — the parser's enumValue uppercases that one character and nothing else, and an unresolved name " +
          'becomes undefined without an error)', 'CE_COMPILE_CONSTRAINT_ENUM_UNKNOWN',
      );
    }
    return value;
  };
  const needNumber = (value: unknown, field: string): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new CompileError(`${where}: ${field} is ${JSON.stringify(value)}, which is not a finite number`, 'CE_COMPILE_CONSTRAINT_NUMBER_NONFINITE');
    }
    return value;
  };
  // The constraint's fields under their spec names; `made` puts the kind the
  // branch has established and the name on them. `name, type` first and each
  // kind's field order are the emitter's (`emitConstraint`).
  const out: Record<string, unknown> = {};
  const made = (kind: ModelConstraintKind): ModelConstraint => ({ kind, name: spec.name, declaredIn: 'rig', ...out });
  const copy = (fields: readonly string[]) => {
    for (const field of fields) {
      const v = spec[field];
      if (v !== undefined) out[field] = typeof v === 'number' ? f32(v) : v;
    }
  };
  const boneList = (): string[] => {
    const list = spec.bones;
    if (!Array.isArray(list) || list.length === 0) {
      throw new CompileError(`${where}: a ${spec.type} constraint needs a non-empty "bones" array`, 'CE_COMPILE_CONSTRAINT_BONES_EMPTY');
    }
    return list.map((name, i) => needBone(name, `bones[${i}]`));
  };

  if (spec.type === 'ik') {
    out.bones = boneList();
    out.target = needBone(spec.target, 'target');
    // `scaleY` is the `ScaleYMode` enum, not a number or a flag: the parser runs
    // it through `Utils.enumValue` (`:150`), which resolves an unknown name to
    // `undefined` and assigns it without a word. Out of `copy` for that reason —
    // see `RIG_SCALE_Y_MODES`.
    if (spec.scaleY !== undefined) out.scaleY = needEnum(spec.scaleY, 'scaleY', RIG_SCALE_Y_MODES);
    copy(['mix', 'softness', 'bendPositive', 'compress', 'stretch', 'skin']);
    return made('ik');
  }
  if (spec.type === 'transform') {
    out.bones = boneList();
    out.source = needBone(spec.source, 'source');
    const properties = spec.properties as Record<string, { to?: Record<string, unknown> }> | undefined;
    for (const [from, entry] of Object.entries(properties ?? {})) {
      // The parser THROWS on a name outside the six, which is one of the few
      // places in this format that does not fail silently — but it throws at load
      // time, in the consumer's process, and that is late.
      if (!TRANSFORM_PROPERTIES.includes(from)) {
        throw new CompileError(`${where}: properties has "${from}"; known: ${TRANSFORM_PROPERTIES.join(', ')}`, 'CE_COMPILE_TRANSFORM_PROPERTY_UNKNOWN');
      }
      for (const to of Object.keys(entry?.to ?? {})) {
        if (!TRANSFORM_PROPERTIES.includes(to)) {
          throw new CompileError(`${where}: properties.${from}.to has "${to}"; known: ${TRANSFORM_PROPERTIES.join(', ')}`, 'CE_COMPILE_TRANSFORM_TO_PROPERTY_UNKNOWN');
        }
      }
    }
    if (properties !== undefined) out.properties = properties;
    copy([
      'localSource',
      'localTarget',
      'additive',
      'clamp',
      'rotation',
      'x',
      'y',
      'scaleX',
      'scaleY',
      'shearY',
      'mixRotate',
      'mixX',
      'mixY',
      'mixScaleX',
      'mixScaleY',
      'mixShearY',
      'skin',
    ]);
    return made('transform');
  }
  if (spec.type === 'path') {
    out.bones = boneList();
    // The parser throws `Couldn't find slot X for path constraint Y` on a miss —
    // loud, but in the consumer's process. The silent half is the one below it.
    const slot = spec.slot;
    if (typeof slot !== 'string' || !ctx.slotNames.has(slot)) {
      throw new CompileError(`${where}: slot names ${JSON.stringify(slot)}, which the rig does not declare as a slot`, 'CE_COMPILE_CONSTRAINT_SLOT_UNKNOWN');
    }
    if (!ctx.pathSlots.has(slot)) {
      // `PathConstraint.update` opens with
      // `if (!(attachment instanceof PathAttachment)) return`, so a constraint
      // aimed at a slot that never shows a path does nothing whatsoever — no
      // error, no warning, and every mix in the file still says it is on.
      throw new CompileError(
        `${where}: slot "${slot}" has no path attachment in any skin, so the constraint has no curve to follow — ` +
          'PathConstraint.update returns immediately unless the slot\'s attachment is a path, which means this ' +
          'constraint would load, report every mix it was given, and move nothing. ' +
          'Give that slot an attachment with "type": "path".', 'CE_COMPILE_PATH_CONSTRAINT_SLOT_NO_PATH',
      );
    }
    out.slot = slot;
    for (const [field, allowed] of [
      ['positionMode', RIG_PATH_POSITION_MODES],
      ['spacingMode', RIG_PATH_SPACING_MODES],
      ['rotateMode', RIG_PATH_ROTATE_MODES],
    ] as const) {
      if (spec[field] !== undefined) out[field] = needEnum(spec[field], field, allowed);
    }
    for (const field of ['rotation', 'position', 'spacing', 'mixRotate', 'mixX', 'mixY'] as const) {
      if (spec[field] !== undefined) out[field] = f32(needNumber(spec[field], field));
    }
    copy(['skin']);
    return made('path');
  }
  if (spec.type === 'slider') {
    // ⭐ The one field in a rig spec that points at the MOTION spec. It is
    // resolved in a second pass over the constraints array once the animations
    // are read (`:495-507`) and a miss throws `Slider animation not found`, so
    // the refusal here is what turns that into a message naming both files.
    const animation = spec.animation;
    if (typeof animation !== 'string' || animation.length === 0) {
      throw new CompileError(
        `${where}: a slider needs an "animation" — the animation it applies. Without one the parser's second pass ` +
          'over the constraints array throws `Slider animation not found`.', 'CE_COMPILE_SLIDER_ANIMATION_MISSING',
      );
    }
    if (!ctx.animationNames.has(animation)) {
      const known = [...ctx.animationNames];
      throw new CompileError(
        `${where}: applies animation "${animation}", which the motion spec does not declare` +
          (known.length ? ` (it declares: ${known.join(', ')})` : ' (it declares none at all)'), 'CE_COMPILE_SLIDER_ANIMATION_UNKNOWN',
      );
    }
    // 🔁 The editor keeps a slider's animation by index and re-sorts the object
    // the file lists array-index names first in (issue #1040, measured).
    const repointed = sliderAnimationTheEditorRepoints(animation, [...ctx.animationNames]);
    if (repointed !== null) {
      const spelled = repointed.indexNames.map((name) => `"${name}"`).join(', ');
      throw new CompileError(
        `${where}: applies animation "${animation}", which the Spine file lists at index ${repointed.fileIndex} of ` +
          `its animations and the Spine editor sorts to index ${repointed.editorIndex} — so an editor import ` +
          `repoints this slider to "${repointed.becomes}", in a file that still parses and gates green. A JSON object ` +
          `lists every array-index key (${spelled} here) before the rest, the editor re-sorts the animations into its ` +
          'own order on import, and a slider holds its animation by index (measured on Spine 4.3.26; AUTHORING R10). ' +
          `Rename ${spelled} so no animation name is a plain non-negative integer — a prefix or a leading zero ` +
          `("a${repointed.indexNames[0]}", "0${repointed.indexNames[0]}") puts the file's order and the editor's in step.`, 'CE_COMPILE_SLIDER_ANIMATION_EDITOR_ORDER',
      );
    }
    out.animation = animation;
    for (const field of ['additive', 'loop'] as const) {
      if (spec[field] !== undefined) out[field] = spec[field];
    }
    if (spec.mix !== undefined) out.mix = f32(needNumber(spec.mix, 'mix'));
    // `bone` is the switch between the two models, so the fields of the model
    // that was NOT chosen are refused rather than emitted: the parser reads
    // `time` only in the `else` branch and the property fields only in the `if`,
    // so the losing half is data no runtime will ever look at.
    const timeSide = ['time'] as const;
    const boneSide = ['property', 'from', 'to', 'scale', 'max', 'local'] as const;
    if (spec.bone !== undefined) {
      out.bone = needBone(spec.bone, 'bone');
      const property = spec.property;
      if (typeof property !== 'string' || !RIG_FROM_PROPERTIES.includes(property as (typeof RIG_FROM_PROPERTIES)[number])) {
        throw new CompileError(
          `${where}: drives off bone "${String(spec.bone)}" but its property is ${JSON.stringify(property)}; ` +
            `known: ${RIG_FROM_PROPERTIES.join(', ')} (the parser throws on anything else)`, 'CE_COMPILE_SLIDER_BONE_PROPERTY_UNKNOWN',
        );
      }
      out.property = property;
      for (const field of ['from', 'to', 'scale', 'max'] as const) {
        if (spec[field] !== undefined) out[field] = f32(needNumber(spec[field], field));
      }
      if (spec.local !== undefined) out.local = spec.local;
      if (spec.scale !== undefined && spec.scale === 0) {
        // time = to + (value - from) * 0, so the slider holds one frame forever.
        throw new CompileError(`${where}: scale is 0, so the bone's property cannot move the slider's time at all`, 'CE_COMPILE_SLIDER_SCALE_ZERO');
      }
      // The window of driving values that can reach a frame at all, and the two
      // functions every figure in the two reader clauses below comes off.
      //
      // ⭐ **One copy, read by both readers** (issue #657). The circle owned
      // this arithmetic while it was the only reader with a bound; the world
      // `scale` readers have a floor at 0 and the same mapping carries them
      // there, so the second clause reads these numbers instead of computing its
      // own. That is the rule this clause has already paid for twice — #417
      // tested one end because its fixture only left the circle at that end, and
      // #431 wrapped by one subtraction because every fixture sat within a turn
      // — and a second copy with a sign edited is exactly the shape both took.
      const fromValue = spec.from === undefined ? 0 : needNumber(spec.from, 'from');
      const toTime = spec.to === undefined ? 0 : needNumber(spec.to, 'to');
      const perUnit = spec.scale === undefined ? 1 : needNumber(spec.scale, 'scale');
      const duration = ctx.animationDurations.get(animation) ?? 0;
      /** The driving value that maps to the animation's first frame, and to its last. */
      const atStart = fromValue - toTime / perUnit;
      const atEnd = fromValue + (duration - toTime) / perUnit;
      const lowest = Math.min(atStart, atEnd);
      const highest = Math.max(atStart, atEnd);
      /**
       * The time this mapping puts a driving value at, before the runtime
       * touches it — the one arithmetic every figure below comes off.
       *
       * ⚠️ **Computed, not asserted** (issue #423). The circle's clause used to
       * end *"— outside the animation's Ds. With `loop`: false that is
       * `Math.max(0, time)` holding the last frame; with `loop`: true it wraps
       * to some other frame"*, which states a consequence rather than measuring
       * one — and is flatly false for a range spanning a full turn, where the
       * wrapped reading lands INSIDE the animation. It also printed both loop
       * modes and left the reader to pick. A message that hedges is a message
       * that has not measured.
       */
      const timeAt = (value: number): number => toTime + (value - fromValue) * perUnit;
      /** That time clamped into the animation — the frame a pose actually holds. */
      const intoFrame = (time: number): number => Math.min(Math.max(time, 0), duration);
      // ⚠️ `local: false` reads the bone's WORLD rotation, and `FromRotate.value`
      // (`TransformConstraintData.js`) ends
      //
      //   let value = Math.atan2(source.c / sy, source.a / sx) * radDeg + …;
      //   if (value < 0) value += 360;
      //
      // `Math.atan2` returns `(-180, 180]` and the `offsets` a slider hands that
      // reader are `Slider.offsets`, a private all-zero array — so **`[0, 360)`
      // is the whole of what it can ever produce**. A driving value outside that
      // is one the runtime never returns: it arrives 360° away, and
      // `time = to + (value - from) * scale` then lands far outside the
      // animation. A yaw axis with its neutral at 0° — the natural way to author
      // a face — therefore has its entire negative half pinned to one frame, and
      // nothing anywhere says so (issue #402).
      //
      // ⭐ Refused here rather than documented, and rather than left to the gate,
      // for three reasons. The failure is invisible AND total, so a note in a
      // guide is read after the loss rather than before it. The fix is one field
      // in the rig spec, which is the file this message can name — an artifact
      // -side assertion would have to name the emitted `local`/`offset` fields the
      // author never typed. And the arithmetic that proves it needs the
      // animation's declared DURATION, which is a motion-spec fact the compiler
      // has in front of it: the range of driving values that can reach a frame is
      // exactly `[to, to + duration]` mapped back through `scale`.
      //
      // ⚠️ **Both ends, out of one piece of arithmetic** (issue #417). As #405
      // landed it, `highest` was computed and never tested, so a range running
      // PAST 360° — `"from": 300, "scale": 0.005` over a 1 s animation asks for
      // 300°..500° — compiled clean with everything above 360° just as dead: turn
      // the bone to 500° and its world rotation is 140°, read as 140°, mapped to
      // a time nowhere near the one the author meant. A copy-pasted second branch
      // with a sign edited is how such a pair drifts apart, so the two ends share
      // `dead` below and every number in the message comes off it.
      //
      // ⭐ **And the line is PAST 360°, not at it** — measured before it was
      // written, because the two are one degree of arc apart and only one of them
      // costs an author anything. A range ending exactly on 360° misses exactly
      // one value, its own supremum, and that value is not a dial position: a
      // bone at 360° IS a bone at 0°, reads within 5.3e-6° of it and poses the
      // skeleton identically. Swept through spine-core over 0°..360° at 0.1°, a
      // `from: 0, scale: 0.0025` dial on a 0.9 s animation lands every reading
      // within **1.7e-8 s** of the time the mapping asks for, and on `loop: true`
      // the endpoint is not even distinct — the circle closes on 0.900000 s
      // exactly. Above 360° the dead set has width instead: 300°..500° reaches
      // only 0.000 s..0.2995 s of its own 1 s animation, and the dial positions
      // an author would set for the top 140° of it are read as something else and
      // land on a wrong frame. That silent wrong answer is the hazard, and it
      // starts strictly above 360.
      //
      // The refusal is deliberately narrow: `rotate` only, because `FromRotate` is
      // the one property whose reader wraps, and only when the range actually
      // runs outside `[0, 360]`, because a dial inside that circle — 20°..340°,
      // or the whole turn 0°..360° — is how you write this axis under
      // `local: false` and it works.
      if (property === 'rotate' && spec.local !== true) {
        // Which end of the circle the range leaves. One record, so the end, its
        // reading, the time it lands on and the two clauses that name the side
        // are derived once rather than twice.
        //
        // The two tests ARE each other's mirror, and that is deliberate: each
        // gives its own boundary — 0° and 360°, the two values an author aims at
        // — the same outward slack, so only a range that genuinely leaves the
        // closed circle `[0, 360]` is refused.
        const dead =
          lowest < -SLIDER_WRAP_SLACK
            ? {
                end: lowest,
                side: 'below 0°',
                repair: 'move the range so it does not cross 0°',
              }
            : highest > 360 + SLIDER_WRAP_SLACK
              ? {
                  end: highest,
                  side: 'past 360°',
                  repair: 'move the range so it does not run past 360°',
                }
              : null;
        if (dead !== null) {
          /**
           * What `FromRotate.value` actually returns for a bone at that end: a
           * MODULO, not one subtraction (issue #431).
           *
           * 🚨 `lowest + 360` / `highest - 360` is right only while the range
           * stays within one turn of the circle, which every fixture in this
           * tree happened to be. Further out it printed a number the reader
           * cannot return, inside a refusal whose entire subject is which
           * readings the reader CAN return: `from: -500, scale: 0.005` over a
           * 1 s animation said *"the bone at -500.000° is read as -140.000° and
           * maps to time 1.800s"*, and -140° is not in `[0, 360)` at all. Both
           * figures in that sentence were wrong. Measured through spine-core,
           * a bone parked at -500° drives `Slider.appliedPose.time` to
           * 3.600000s — the same six decimals a bone parked at 220° drives it
           * to — so the reading is 220° and the time is 3.600s.
           *
           * ⭐ Derived off `dead.end` rather than inside the two branches, so
           * the wrap is written ONCE. That is what #424 collapsed the two ends
           * into one record for, and a second copy of `% 360` with a sign
           * edited is how the pair drifts apart again.
           *
           * ⚠️ The consequence clause below does NOT go through here and does
           * not need to: `reachLo`/`reachHi` intersect the driving window with
           * `[0, 360)` directly, which is the same set however many turns out
           * the window sits. Swept through spine-core at 0.1° over the whole
           * circle on both a beyond-a-turn low range (-500°..-300°) and a
           * beyond-`+720°` high one (100°..900°), the held fraction and the
           * frame the held arc pins to are the ones this clause names — 100.0%
           * at 1.000s and 27.8% at 0.000s — and the runtime's own applied time
           * tracks the closed form to 3.3e-8s.
           */
          const readAs = ((dead.end % 360) + 360) % 360;
          const lands = timeAt(readAs);
          // `[0, 360)` is the whole of what `FromRotate.value` returns (issue
          // #417), so the readings that reach the animation at all are that
          // circle met with the driving window `lowest`..`highest` the range
          // clause above already prints. A second derivation beside these two
          // numbers is exactly how a pair drifts, which is why #417 collapsed
          // the two ends into one `dead` record in the first place.
          const reachLo = Math.max(0, lowest);
          const reachHi = Math.min(360, highest);
          const reaches = reachLo <= reachHi;
          const reachA = intoFrame(timeAt(reachLo));
          const reachB = intoFrame(timeAt(reachHi));
          const span = `${Math.min(reachA, reachB).toFixed(3)}s..${Math.max(reachA, reachB).toFixed(3)}s`;
          // ⭐ Exactly ONE arc of the circle is ever left over, and that is what
          // lets the message name one bound and one frame instead of a set: the
          // refusal means `[lowest, highest]` already runs off one end of
          // `[0, 360)`, so the part of the circle outside it is a single run.
          // (Both ends outside means the whole circle reaches — `dead` is 0° wide
          // — and neither end outside is not a refusal at all.)
          const dark = reaches ? 360 - (reachHi - reachLo) : 360;
          const heldAt = intoFrame(timeAt(reachLo > 0 ? 0 : 360));
          const arc = !reaches
            ? 'every reading'
            : reachLo > 0
              ? `every reading below ${reachLo.toFixed(3)}°`
              : `every reading above ${reachHi.toFixed(3)}°`;
          /**
           * How much of the range is a bone position no reader ever returns:
           * the WIDTH of `[lowest, highest]` lying outside `[0, 360]` (issue
           * #434).
           *
           * 🚨 `-lowest` / `highest - 360` is the distance from the boundary to
           * the FAR end, and that equals the dead width only while the range
           * STRADDLES the boundary. A range lying wholly outside had the gap
           * between the boundary and its NEAR end counted too: `400°..500°` —
           * inside one turn and reachable today — was told `140.000°` of it is
           * dead, wider than the 100° range itself, and `-500°..-300°` was told
           * `500.000°` against a true 200°. Clamping the near end to the
           * boundary is the whole of the fix, and it moves ONLY the ranges that
           * lie wholly outside: measured, a range straddling either boundary, a
           * range ending exactly on one, and a range hanging off both at once
           * all print what they printed before. `PS45` is the two that move and
           * `PS46` is the four that must not.
           *
           * ⭐ **Third instance of one shape in this clause.** #417 tested one
           * end of the range because its fixture only ever left the circle at
           * that end; #431 wrapped by a single subtraction because every
           * fixture sat within one turn; this measured to the far end because
           * `PS42` — the only control that reads this string — straddles 360°,
           * where the two arithmetics agree to the bit. Every time, a
           * computation right about the case its fixture happened to be and
           * silent about the case beside it, with no second fixture standing
           * anywhere else to say so.
           *
           * ⭐ Why it read as a measurement rather than as a bug: the wrong
           * figure is always a number ALREADY IN THE SENTENCE. Past 360°,
           * `highest - 360` reproduces `readAs` — `400°..500°` printed the same
           * `140.000°` twice, once as the reading and once as a width. Below 0°,
           * `-lowest` reproduces `dead.end` with its sign dropped.
           *
           * ⚠️ Each term stays BEHIND the test that says its side is the one
           * that crossed, and those guards are load-bearing rather than tidy —
           * measured, not argued. Drop `lowest < 0` and the low term on
           * `400°..500°` is `Math.min(0, 500) - 400 = -400`, a negative
           * contribution to a width: the refusal prints `-300.000°`, and
           * `300°..500°` and `100°..900°` move to `-160.000°` and `440.000°`.
           * Drop `highest > 360` and `-340°..-305°` prints `-630.000°`. Neither
           * is a width, and a width is what the sentence says it is.
           */
          const outside =
            (lowest < 0 ? Math.min(0, highest) - lowest : 0) + (highest > 360 ? highest - Math.max(360, lowest) : 0);
          // ⚠️ WHICH consequence the runtime produces is the slider's own `loop`,
          // read rather than guessed: `Slider.js:63-66` is
          // `p.time = duration + (p.time % duration)` when it is true and
          // `Math.max(0, p.time)` when it is false, so a reading held on one
          // frame under the second is replayed from elsewhere under the first and
          // nothing is dead in time at all. Swept through spine-core at 0.1° over
          // the whole circle before this was written, both ways.
          const consequence =
            spec.loop === true
              ? `Nothing is held: "loop": true wraps the time as \`duration + (time % duration)\`, so the ` +
                `${outside.toFixed(3)}° of the range ${dead.side} selects nothing a reading inside the circle does ` +
                'not already select.'
              : !reaches
                ? `This dial reaches none of the animation's ${duration}s — the whole circle is held on the frame at ` +
                  `${heldAt.toFixed(3)}s.`
                : dark === 0
                  ? `This dial reaches only ${span} of the animation's ${duration}s, and no reading of the circle ` +
                    'reaches the rest of it.'
                  : `This dial reaches only ${span} of the animation's ${duration}s, and ` +
                    `${((dark / 360) * 100).toFixed(1)}% of the circle — ${arc} — is held on the frame at ` +
                    `${heldAt.toFixed(3)}s.`;
          throw new CompileError(
            `${where}: drives off bone "${String(spec.bone)}" rotate with "local": false, and the driving values ` +
              `that reach animation "${animation}" (0s..${duration}s) run from ${lowest.toFixed(3)}° to ${highest.toFixed(3)}°. ` +
              'A world rotation is read through `FromRotate.value`, which ends `if (value < 0) value += 360`, so the bone ' +
              `at ${dead.end.toFixed(3)}° is read as ${readAs.toFixed(3)}° and maps to time ${lands.toFixed(3)}s. ` +
              `${consequence} The whole part of the range ${dead.side} is dead and ` +
              'nothing at runtime reports it. Add `"local": true` to read the bone\'s own rotation signed and unwrapped — ' +
              `that is the form a face axis wants — or ${dead.repair}.`, 'CE_COMPILE_SLIDER_WORLD_ROTATION_DEAD_RANGE',
          );
        }
      }
      // ⚠️ `local: false` reads the bone's WORLD scale, and `FromScaleX.value`
      // / `FromScaleY.value` (`TransformConstraintData.js`) are
      //
      //   const a = source.a / skeleton.scaleX, c = source.c / skeleton.scaleY;
      //   return Math.sqrt(a * a + c * c) + offsets[TransformConstraintData.SCALEX];
      //
      // — a MAGNITUDE. The driven field is in both terms, so the reading is
      // `|value|` and `[0, ∞)` is the whole of what that reader can return. The
      // floor is REACHED rather than approached (a bone whose own scale, or
      // whose parent's, is 0 reads exactly 0), which is why a range whose bottom
      // is exactly 0 stays legal and only one that dips below it is refused.
      //
      // 🚨 **Below the floor the axis does not go dead, it FOLDS** (issue #657),
      // and that is why this is a second clause rather than the circle with
      // another property name in it. A reading the range cannot reach is one
      // frame pinned; a reading it reaches TWICE is two dial positions posing
      // the same face, so the message has to name the mirror rather than a dead
      // arc. Measured through spine-core on `from: 0, to: 0.5, scale: 0.25` over
      // a 1 s animation — driving window −2..+2 — the applied time at −2.000,
      // −1.500, −1.000 and −0.500 is 1.000000s, 0.875000s, 0.750000s and
      // 0.625000s: the same six decimals the dial at +2.000, +1.500, +1.000 and
      // +0.500 applies, with the posed bone matching to the digit. The same rig
      // read `local: true` sweeps −2 → +2 monotonically from 0.000000s, which is
      // what makes that repair worth naming.
      //
      // ⭐ **No loop branch, and that is measured rather than economised.** The
      // circle's consequence turns on `Slider.loop` because a held frame is held
      // only under `Math.max(0, time)`; a fold is not a clamp, so `loop: true`
      // cannot undo it — the same ±1.500 pair applies 1.875000s either way.
      if ((property === 'scaleX' || property === 'scaleY') && spec.local !== true && lowest < -SLIDER_WRAP_SLACK) {
        /** What the reader returns for a bone parked at the bottom of the range: the magnitude. */
        const readAs = Math.abs(lowest);
        const lands = timeAt(readAs);
        // The readings that reach the animation are `[0, ∞)` met with the
        // driving window — the circle's `reachLo`/`reachHi` with the ceiling
        // taken out, off the same two numbers the message has already printed.
        const reaches = highest >= 0;
        /**
         * How much of the range lies below the floor: the WIDTH of
         * `[lowest, highest]` under 0, not the distance to its far end.
         *
         * 🚨 `-lowest` is that distance, and the two are equal only while the
         * range STRADDLES the floor — the same trap issue #434 paid for one
         * reader over, where a range lying wholly outside was told a width wider
         * than itself. A `-6..-2` window is 4.000 below the floor and `-lowest`
         * would print 6.000, which is `readAs` again with a different name on it.
         */
        const below = Math.min(0, highest) - lowest;
        // The arc an author writes twice: the part of the range above 0 that the
        // part below 0 mirrors onto. Both ends are inside `[lowest, highest]` —
        // 0 because the range straddles it and this is the `reaches` branch, the
        // top because it is `highest` or less — so both map INTO the animation
        // and neither needs clamping.
        const mirrorTop = Math.min(highest, -lowest);
        const mirrorA = timeAt(0);
        const mirrorB = timeAt(mirrorTop);
        const consequence = reaches
          ? `${below.toFixed(3)} of the range below 0 repeats 0.000..${mirrorTop.toFixed(3)}, which is ` +
            `${Math.min(mirrorA, mirrorB).toFixed(3)}s..${Math.max(mirrorA, mirrorB).toFixed(3)}s of the animation, in reverse.`
          : `the whole ${below.toFixed(3)} of this range is below 0, so it reaches none of the animation's ${duration}s — ` +
            `every value the reader can return maps past it and the pose holds the frame at ${intoFrame(timeAt(0)).toFixed(3)}s.`;
        throw new CompileError(
          `${where}: drives off bone "${String(spec.bone)}" ${property} with "local": false, and the driving values ` +
            `that reach animation "${animation}" (0s..${duration}s) run from ${lowest.toFixed(3)} to ${highest.toFixed(3)}. ` +
            `A world scale is read through \`From${property === 'scaleX' ? 'ScaleX' : 'ScaleY'}.value\` as ` +
            `\`Math.sqrt(${property === 'scaleX' ? 'a² + c²' : 'b² + d²'})\`, a magnitude, so the bone at ` +
            `${lowest.toFixed(3)} is read as ${readAs.toFixed(3)} and maps to time ${lands.toFixed(3)}s — the time the ` +
            `bone at ${readAs.toFixed(3)} maps to. Positions below 0 read as the mirror of positions above it: ` +
            `${consequence} Nothing at runtime reports it. Add \`"local": true\` to read the bone's own scale signed and ` +
            'unfolded — that is the form a squash axis wants — or move the range so it does not dip below 0.', 'CE_COMPILE_SLIDER_WORLD_SCALE_FOLDED',
        );
      }
      for (const field of timeSide) {
        if (spec[field] !== undefined) {
          throw new CompileError(
            `${where}: declares both a "bone" and "${field}". A slider with a bone takes its time from that bone's ` +
              `property; "${field}" is read only by the bone-less form (\`:361\`), so it would be dropped in silence.`, 'CE_COMPILE_SLIDER_BONELESS_FIELD_WITH_BONE',
          );
        }
      }
    } else {
      if (spec.time !== undefined) out.time = f32(needNumber(spec.time, 'time'));
      for (const field of boneSide) {
        if (spec[field] !== undefined) {
          throw new CompileError(
            `${where}: declares "${field}" but no "bone". Every one of ${boneSide.join('/')} is read only inside the ` +
              "parser's `if (boneName)` branch (`:350-360`), so it would be dropped in silence. Name the driving bone, " +
              'or key `slider.<name>.time` in the motion spec instead.', 'CE_COMPILE_SLIDER_BONE_FIELD_WITHOUT_BONE',
          );
        }
      }
    }
    copy(['skin']);
    return made('slider');
  }
  if (spec.type === 'physics') {
    out.bone = needBone(spec.bone, 'bone');
    // The same `ScaleYMode` enum an ik constraint carries, under the same key
    // and through the same silent `Utils.enumValue` (`:301`).
    if (spec.scaleY !== undefined) out.scaleY = needEnum(spec.scaleY, 'scaleY', RIG_SCALE_Y_MODES);
    copy([
      'x',
      'y',
      'rotate',
      'scaleX',
      'shearX',
      'limit',
      'fps',
      'inertia',
      'strength',
      'damping',
      'mass',
      'wind',
      'gravity',
      'mix',
      'inertiaGlobal',
      'strengthGlobal',
      'dampingGlobal',
      'massGlobal',
      'windGlobal',
      'gravityGlobal',
      'mixGlobal',
      'skin',
    ]);
    return made('physics');
  }
  // Every type 4.3 has is implemented, so this is now only reachable from a typo
  // — and a typo is exactly what the parser drops in silence (no `default:`
  // branch, `:148-367`), which is why the refusal stays.
  throw new NotImplementedError(
    `${where}: constraint type ${JSON.stringify(spec.type)} is not one Spine 4.3 knows. ` +
      'The five are: ik, transform, path, physics, slider. An unrecognised type matches no case in the parser and ' +
      'the constraint is dropped without a word.', 'CE_COMPILE_CONSTRAINT_TYPE_UNKNOWN',
  );
}

/**
 * Collect what the artifact cannot say about itself.
 *
 * Nothing in skeleton JSON records that a mesh is a ribbon, that a bone's
 * subtree is authored in axis space, or that one parentage is forbidden. Those
 * are rig facts, so the compiler hands them to the validator instead of letting
 * it guess — and a mutant stays honest because it edits the artifact while this
 * block keeps saying what the rig was supposed to be.
 */
function buildRigInfo(
  rig: RigSpec,
  bones: ModelBone[],
  meshes: CompileResult['meshes'],
  manifest: FaceManifest | null,
  images: CompiledImage[],
): RigInfo {
  const combinations = rig.invariants?.deformSliderCombinations;
  const axisBone = rig.invariants?.axisBone ?? null;
  if (axisBone !== null && !bones.some((b) => b.name === axisBone)) {
    throw new CompileError(`rig "${rig.name}" names "${axisBone}" as its axis bone, which it does not declare`, 'CE_COMPILE_AXIS_BONE_UNKNOWN');
  }
  const axisSubtree: string[] = [];
  if (axisBone) {
    const parentOf = new Map(bones.map((b) => [b.name, b.parent ?? null]));
    for (const bone of bones) {
      for (let cursor: string | null = bone.name; cursor; cursor = parentOf.get(cursor) ?? null) {
        if (cursor !== axisBone) continue;
        axisSubtree.push(bone.name);
        break;
      }
    }
  }
  const meshKinds: RigInfo['meshKinds'] = {};
  for (const mesh of meshes) meshKinds[mesh.slot] = mesh.kind;
  const meshDeclaredBones: RigInfo['meshDeclaredBones'] = {};
  for (const mesh of meshes) meshDeclaredBones[mesh.slot] = mesh.bones;
  const meshSoftBones: RigInfo['meshSoftBones'] = {};
  for (const mesh of meshes) if (mesh.soft !== undefined) meshSoftBones[mesh.slot] = mesh.soft.bone;
  // A fold exemption on a slot that carries no mesh cannot exempt anything —
  // A39 reads triangles, and only a mesh has them. `parseRigSpec` already
  // refused a name that is not a SLOT; this is the second half, and it needs
  // the compiled meshes so it lives here rather than there.
  const deformMayFold = (rig.invariants?.deformMayFold ?? []).map((e) => e.slot);
  for (const slot of deformMayFold) {
    if (meshKinds[slot] === undefined) {
      throw new CompileError(
        `rig "${rig.name}" exempts slot "${slot}" from A39_DEFORM_KEEPS_TRIANGLE_WINDING, but that slot carries no ` +
          'mesh — winding is a property of triangles, so there is nothing there to exempt', 'CE_COMPILE_WINDING_EXEMPTION_NOT_MESH',
      );
    }
  }
  // Inward, in Spine world. Off-axis keys (the mass bone usually hangs outside
  // the axis subtree) have to be projected onto it before they can be compared
  // with travel along the axis.
  const spineDeg = manifest?.axis ? screenToSpineDegrees(manifest.axis.deg) : null;
  const inwardUnit: [number, number] | null =
    // Not quantised: a direction the checks below project onto, never emitted.
    spineDeg === null ? null : [Math.cos((spineDeg * Math.PI) / 180), Math.sin((spineDeg * Math.PI) / 180)];
  const contactDepth = manifest?.stroke?.contact_depth ?? null;
  if (contactDepth !== null && !(contactDepth > 0)) {
    throw new CompileError(`manifest stroke.contact_depth is ${contactDepth}; it must be a positive number of axis pixels`, 'CE_COMPILE_CONTACT_DEPTH_INVALID');
  }
  const capCeiling = manifest?.stroke?.cap_containment_ceiling ?? null;
  if (capCeiling !== null && !(capCeiling > 0)) {
    throw new CompileError(
      `manifest stroke.cap_containment_ceiling is ${capCeiling}; it must be a positive number of axis pixels (use null for "not measurable on this cut")`, 'CE_COMPILE_CONTAINMENT_CEILING_INVALID',
    );
  }
  return {
    archetype: rig.name,
    axisBone,
    axisSubtree,
    detached: (rig.invariants?.detached ?? []).map((d) => [d.bone, d.notUnder] as [string, string]),
    slotOrder: rig.slots.length ? rig.slots.map((s) => s.name) : null,
    meshKinds,
    meshDeclaredBones,
    meshSoftBones,
    deformMayFold,
    // Model JSON has one spelling for zero.
    ...(combinations?.length ? {
      deformSliderCombinations: combinations.map(({ inputs }) => ({
        inputs: inputs.map(({ slider, value }) => ({ slider, value: value === 0 ? 0 : value })),
      })),
    } : {}),
    // `parseRigSpec` resolved every entry against the rig's own constraints.
    consumerDrivenMix: (rig.invariants?.consumerDrivenMix ?? []).map((e) => ({ type: e.type, constraint: e.constraint, why: e.why })),
    // `parseRigSpec` refused every shape but a non-blank `why`.
    idleDrivesMeshes: rig.invariants?.idleDrivesMeshes?.why ?? null,
    // `parseRigSpec` resolved every name and refused every shape (issue #1351).
    axes: (rig.invariants?.axes ?? []).map((e) => ({ name: e.name, through: [e.through[0], e.through[1]] as [string, string], bones: [...e.bones], tolerance: e.tolerance })),
    // `isBase` is set on the manifest route only; every other image says false.
    basePlates: images.filter((img) => img.isBase).map((img) => img.region),
    meshSlotBudget: rig.invariants?.meshSlots ?? null,
    meshTriangleBudget: rig.invariants?.meshTriangles ?? null,
    contactDepth,
    capContainmentCeiling: capCeiling,
    massBone: rig.invariants?.massBone ?? null,
    inwardUnit,
  };
}

/**
 * The raw-curve escape hatch: absolute (time, value) control points, verbatim.
 *
 * ⭐ Named easings stay the recommended path: a handle set with
 * a name is reusable, reviewable and retargetable, and it is what makes a motion
 * spec readable as intent rather than as numbers. But a named easing can only say
 * "the same shape, everywhere", and an editor export says a different shape per
 * key per channel — rung 3 of the benchmark ladder carries 54 bezier keys and no
 * two of them share handles. Refusing to express that would not make rigc's
 * output better; it would make rigc unable to state what Spine's format holds,
 * which is the same blocker as the bone tree being code, one layer down.
 *
 * So this is the escape hatch, and it is shaped like one: the numbers are the
 * file's own, checked for length and finiteness and passed through. What it is
 * NOT is a second way to write an easing — a key may carry `ease` or `curve`,
 * never both.
 *
 * ⚠️ These are ABSOLUTE (time, value) points, not the normalised graph-view
 * handles an editor shows. Writing the handles here would load without error and
 * produce a different curve, which is exactly the
 * trap `bezierForChannel` exists to keep authors out of.
 */
function rawCurve(curve: number[] | 'stepped', channels: number, where: string, at: string): number[] | 'stepped' {
  if (curve === 'stepped') return 'stepped';
  if (!Array.isArray(curve)) throw new CompileError(`${where} (t=${at}): curve must be an array or "stepped"`, 'CE_COMPILE_CURVE_NOT_ARRAY');
  if (curve.length !== channels * 4) {
    // A short array multiplies `undefined` into the cubic and yields NaN with no
    // error at all — case 6g, and the reason A05 exists.
    throw new CompileError(
      `${where} (t=${at}): raw curve has ${curve.length} numbers, this timeline needs ${channels} channel(s) x 4 = ${channels * 4}`, 'CE_COMPILE_CURVE_CHANNEL_COUNT',
    );
  }
  for (const n of curve) {
    if (typeof n !== 'number' || !Number.isFinite(n)) {
      throw new CompileError(`${where} (t=${at}): raw curve holds a non-finite value ${JSON.stringify(n)}`, 'CE_COMPILE_CURVE_VALUE_NONFINITE');
    }
  }
  return curve.map(f32);
}

/**
 * Bone timelines. Same curve rule as the slot tracks — four numbers per value
 * channel, in field order — but the identity value differs per property, so a
 * key that matches setup is still emitted explicitly rather than omitted. An
 * omitted field is not "no change"; it is "the setup value", which is the same
 * thing only by accident.
 */
function compileValueTrack(
  track: MotionValueTrack,
  motion: MotionSpec,
  animName: string,
  duration: number,
  target: string,
  shift: number,
  shapes: Record<string, ValueTrackShape>,
  kind: string,
): ModelKey[] {
  const shape = shapes[track.property];
  if (!shape) throw new CompileError(`animation "${animName}": ${kind} "${target}" has no property "${track.property}"`, 'CE_COMPILE_VALUE_TIMELINE_PROPERTY_UNKNOWN');
  const where = `animation "${animName}" ${kind} "${target}" ${track.property}`;
  if (!track.keys.length) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');

  const out: ModelKey[] = [];
  for (let i = 0; i < track.keys.length; i++) {
    const key = track.keys[i];
    const next = track.keys[i + 1];
    const time = keyTime(key.t + shift);
    if (i > 0 && time <= (out[i - 1].time as number)) refuseKeyOrder(where, track.keys, i, time, out[i - 1].time as number);
    checkKeyTime(where, time, key.t, duration);
    // A named-value timeline (`inherit`): the key's `v` is one name, stepped by
    // the format. The name is resolved rather than copied, and what is WRITTEN
    // is the resolver's spelling — so `NoScale`, which the runtime also reads,
    // emits as the `noScale` an editor writes, and a spelling the runtime
    // cannot resolve never reaches the file at all.
    if (shape.named !== undefined) {
      if (key.ease !== undefined || key.curve !== undefined) {
        throw new CompileError(
          `${where} key at t=${key.t} carries ${key.ease !== undefined ? `an easing ("${key.ease}")` : 'a curve'}, and ` +
            `this timeline is stepped by the format — its reader builds no curve, so the mode changes AT the key and ` +
            'holds until the next one. Remove it', 'CE_COMPILE_STEPPED_TIMELINE_EASING',
        );
      }
      const mode = shape.named.resolve(key.v);
      if (mode === undefined) {
        throw new CompileError(`${where} key at t=${key.t} names mode ${JSON.stringify(key.v)}; ${shape.named.known}`, 'CE_COMPILE_TIMELINE_MODE_UNKNOWN');
      }
      out.push({ time, [shape.named.field]: mode });
      continue;
    }
    // A no-field timeline (`reset`) is an event: the key IS the value, so it
    // carries none. Anything else must match the field count exactly.
    if (shape.fields.length === 0) {
      if (key.v !== null) throw new CompileError(`${where}: this timeline takes no value; use null`, 'CE_COMPILE_VALUELESS_TIMELINE_VALUE');
      if (key.ease) throw new CompileError(`${where}: an event timeline cannot carry an easing`, 'CE_COMPILE_EVENT_TIMELINE_EASING');
      out.push({ time });
      continue;
    }
    if (!Array.isArray(key.v) || key.v.length !== shape.fields.length) {
      throw new CompileError(`${where}: key value must be an array of ${shape.fields.length} number(s)`, 'CE_COMPILE_TIMELINE_VALUE_CHANNEL_COUNT');
    }
    const entry: ModelKey = { time };
    shape.fields.forEach((field, c) => {
      const v = key.v as number[];
      if (!Number.isFinite(v[c])) throw new CompileError(`${where}: non-finite value ${String(v[c])}`, 'CE_COMPILE_TIMELINE_VALUE_NONFINITE');
      // The bound, where the runtime has one. Refused here rather than left to
      // `A23` because this is a spec somebody wrote and the key is the thing to
      // change — the same division `compileConstraintTrack`'s `range` makes for
      // an ik mix, and the same criterion `A23` applies to a file rigc did not
      // write (issue #610). Note the value is judged BEFORE `f32`: a number
      // rounding onto a bound would be refused for the rounding rather than for
      // what the author wrote.
      const bound = shape.bounds?.[c];
      if (bound) {
        const refusal = physicsKeyRefusal(bound, v[c]);
        // `where` already ends in the property, so the JSON field is named only
        // on a shape that has more than one of them — otherwise the message
        // reads "… mass: value is 0", which says the property twice and the
        // second time under the wrong name.
        const at = shape.fields.length > 1 ? `${field} at t=${key.t}` : `key at t=${key.t}`;
        if (refusal !== null) throw new CompileError(`${where} ${at} is ${refusal}`, 'CE_COMPILE_PHYSICS_KEY_RANGE_INVALID');
      }
      entry[field] = f32(v[c]);
    });
    if (key.ease !== undefined && key.curve !== undefined) {
      throw new CompileError(`${where}: a key carries both a named easing and a raw curve; pick one`, 'CE_COMPILE_KEY_EASING_AND_CURVE');
    }
    if (key.curve !== undefined) {
      if (!next) throw new CompileError(`${where}: last key carries a curve but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_CURVE');
      entry.curve = rawCurve(key.curve, shape.fields.length, where, String(key.t));
    } else if (key.ease && next) {
      if (key.ease === 'stepped') {
        entry.curve = 'stepped';
      } else {
        const handles = motion.easings?.[key.ease];
        if (!handles) throw new CompileError(`${where}: unknown easing "${key.ease}"`, 'CE_COMPILE_KEY_EASING_UNKNOWN');
        if (!Array.isArray(next.v)) throw new CompileError(`${where}: next key value must be an array`, 'CE_COMPILE_NEXT_KEY_VALUE_NOT_ARRAY');
        const t2 = keyTime(next.t + shift);
        entry.curve = easingCurve(handles, time, t2, key.v as number[], next.v as number[]);
      }
    } else if (key.ease && !next) {
      throw new CompileError(`${where}: last key carries an easing but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_EASING');
    }
    out.push(entry);
  }
  return out;
}

/**
 * The whole-animation draw-order timeline (`animations.<a>.drawOrder`).
 *
 * ⭐ Four refusals here, and three of them exist because `readDrawOrder`
 * (SkeletonJson.ts:1336-1374) rebuilds the permutation with a **forward-only**
 * cursor over the setup order:
 *
 * ```
 * while (originalIndex !== index) unchanged[unchangedIndex++] = originalIndex++;
 * drawOrder[originalIndex + offsetMap.offset] = originalIndex++;
 * ```
 *
 *   1. **Offsets are emitted in slot order.** An entry whose slot sits EARLIER
 *      than the previous entry's can never make `originalIndex` equal `index`
 *      again, so that loop runs away — an artifact that hangs the loader rather
 *      than loading wrong. The author states a set of moves; the array order in
 *      the file is the parser's requirement and not a decision, so rigc sorts
 *      rather than making every caller remember. Deterministic: the key is the
 *      emitted slot index. The model holds the moves as stated and the Spine
 *      emitter sorts them (`emitDrawOrderKey`, issue #921).
 *   2. **One slot per key.** Two entries for the same slot means two writes at
 *      one cursor position; the second silently wins and the first slot's place
 *      is left to the unchanged-fill.
 *   3. **The destination must be inside the array.** `originalIndex + offset`
 *      out of range writes past the end (or at −1), leaves a −1 hole behind, and
 *      the fill loop then reads `unchanged[-1]` = `undefined`. Nothing throws:
 *      the animation simply draws a slot that is not a slot.
 *   4. A slot the skeleton does not have IS caught by the parser (`Draw order
 *      slot not found`) — but in the consumer's process, which is late, so it is
 *      refused here too.
 *
 * `A31_DRAW_ORDER_OFFSETS_RESOLVE` checks the same four properties from the
 * other side, on the emitted file, because a hand-written or foreign skeleton
 * never passed through this function.
 */
function compileDrawOrder(
  keys: MotionDrawOrderKey[],
  animName: string,
  duration: number,
  slots: readonly ModelSlot[],
): ModelKey[] {
  const where = `animation "${animName}" drawOrder`;
  if (!keys.length) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');
  const indexOf = new Map(slots.map((s, i) => [s.name, i]));

  const out: ModelKey[] = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const time = keyTime(key.t);
    if (i > 0 && time <= (out[i - 1].time as number)) refuseKeyOrder(where, keys, i, time, out[i - 1].time as number);
    checkKeyTime(where, time, key.t, duration);
    // No offsets = "back to the setup draw order", which is the parser's own
    // encoding for it. An empty array means the same thing and is written the
    // same way, so that two spellings cannot emit two different files.
    if (!key.offsets?.length) {
      out.push({ time });
      continue;
    }
    const seen = new Set<string>();
    const entries: Array<{ slot: string; offset: number }> = [];
    for (const off of key.offsets) {
      const index = indexOf.get(off.slot);
      if (index === undefined) {
        throw new CompileError(`${where} at t=${key.t}: slot "${off.slot}" is not one this rig emits`, 'CE_COMPILE_DRAW_ORDER_SLOT_UNKNOWN');
      }
      if (seen.has(off.slot)) {
        throw new CompileError(`${where} at t=${key.t}: slot "${off.slot}" is offset twice in one key`, 'CE_COMPILE_DRAW_ORDER_SLOT_DUPLICATE');
      }
      if (!Number.isInteger(off.offset)) {
        throw new CompileError(`${where} at t=${key.t}: slot "${off.slot}" offset ${off.offset} is not a whole number`, 'CE_COMPILE_DRAW_ORDER_OFFSET_NONINTEGER');
      }
      const landing = index + off.offset;
      if (landing < 0 || landing >= slots.length) {
        throw new CompileError(
          `${where} at t=${key.t}: slot "${off.slot}" is at index ${index} and offset ${off.offset} puts it at ` +
            `${landing}, outside the ${slots.length} emitted slots`, 'CE_COMPILE_DRAW_ORDER_OFFSET_OUTSIDE_SLOTS',
        );
      }
      seen.add(off.slot);
      entries.push({ slot: off.slot, offset: off.offset });
    }
    // In the order the spec states the moves: the setup-order sort the parser
    // needs is the Spine emitter's (`emitDrawOrderKey`, issue #921).
    out.push({ time, offsets: entries });
  }
  return out;
}

/**
 * The whole-animation event timeline (`animations.<a>.events`).
 *
 * Four refusals, and the reason each one is here is a different failure mode of
 * `readAnimation`'s event branch (SkeletonJson.ts:1238-1261):
 *
 *   1. **The name must be declared.** `skeletonData.findEvent` returns null and
 *      the parser throws `Event not found` — one of the format's few loud
 *      failures, but it throws in the CONSUMER's process, which is late. Refused
 *      here so the message can name the rig spec's `events` block instead.
 *   2. **Key times must not go backwards.** The loop writes frame `i` from key
 *      `i` in ARRAY order and never sorts, so a time that decreases produces an
 *      `EventTimeline` whose frames are out of order. Nothing throws; the
 *      timeline's search simply stops finding the firings behind the fold. Equal
 *      times are legal and deliberate — two different events on the same frame is
 *      an ordinary thing to want — so this is non-decreasing, not the strictly
 *      increasing rule a value track lives under (a value track has one value per
 *      time and two keys at one time is a contradiction; two firings are not).
 *   3. **`volume`/`balance` need the event to carry `audio`.** `:1254-1257` reads
 *      them only inside `if (event.data.audioPath)`, so on a silent event they
 *      are dropped without a word.
 *   4. **A key past the declared duration.** The same `checkKeyTime` every other
 *      timeline goes through: a firing after the end never fires (issue #54 was
 *      exactly this shape on an attachment reveal).
 */
function compileEvents(
  keys: MotionEventKey[],
  animName: string,
  duration: number,
  events: Record<string, RigEvent>,
): ModelKey[] {
  const where = `animation "${animName}" events`;
  if (!keys.length) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');

  const out: ModelKey[] = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key.name !== 'string' || key.name.length === 0) {
      throw new CompileError(`${where}: key ${i} has no "name"; an event key fires an event by name`, 'CE_COMPILE_EVENT_KEY_NAME_MISSING');
    }
    const declared = events[key.name];
    if (declared === undefined) {
      const known = Object.keys(events);
      throw new CompileError(
        `${where} at t=${key.t}: event "${key.name}" is not declared in the rig spec's "events" block; ` +
          (known.length ? `declared: ${known.join(', ')}` : 'that block is empty or absent'), 'CE_COMPILE_EVENT_KEY_EVENT_UNKNOWN',
      );
    }
    const time = keyTime(key.t);
    if (i > 0 && time < (out[i - 1].time as number)) {
      throw new CompileError(
        `${where}: key times must not go backwards (at t=${key.t}, after t=${String(out[i - 1].time)}) — ` +
          'the parser writes frames in array order and never sorts them', 'CE_COMPILE_EVENT_KEY_TIMES_BACKWARDS',
      );
    }
    checkKeyTime(where, time, key.t, duration);

    const entry: ModelKey = { time, name: key.name };
    if (key.int !== undefined) {
      if (!Number.isInteger(key.int)) {
        throw new CompileError(`${where} at t=${key.t}: int ${String(key.int)} is not an integer`, 'CE_COMPILE_EVENT_KEY_INT_INVALID');
      }
      entry.int = key.int;
    }
    if (key.float !== undefined) {
      if (!Number.isFinite(key.float)) {
        throw new CompileError(`${where} at t=${key.t}: float ${String(key.float)} is not finite`, 'CE_COMPILE_EVENT_KEY_FLOAT_NONFINITE');
      }
      entry.float = f32(key.float);
    }
    if (key.string !== undefined) {
      if (typeof key.string !== 'string') {
        throw new CompileError(`${where} at t=${key.t}: string ${JSON.stringify(key.string)} is not a string`, 'CE_COMPILE_EVENT_KEY_STRING_INVALID');
      }
      entry.string = key.string;
    }
    for (const field of ['volume', 'balance'] as const) {
      const v = key[field];
      if (v === undefined) continue;
      if (declared.audio === undefined) {
        throw new CompileError(
          `${where} at t=${key.t}: ${field} is set but event "${key.name}" declares no "audio"; ` +
            `the parser reads ${field} only for an event with an audio path, so it would be dropped in silence`, 'CE_COMPILE_EVENT_AUDIO_OVERRIDE_NO_AUDIO',
        );
      }
      if (!Number.isFinite(v)) throw new CompileError(`${where} at t=${key.t}: ${field} ${String(v)} is not finite`, 'CE_COMPILE_EVENT_AUDIO_NUMBER_NONFINITE');
      entry[field] = f32(v);
    }
    out.push(entry);
  }
  return out;
}

/**
 * An IK or transform constraint keyed over time — `animations.<a>.<group>.<name>`.
 *
 * One function for both because the two differ only in their field table: the
 * group is one unnamed timeline per constraint, every field is optional with a
 * per-key default, and the curve concatenates four numbers per channel in field
 * order. `CONSTRAINT_TIMELINES` holds what differs.
 *
 * 🚨 The refusal that is not obvious is the **uniform field set**. In this format
 * a key does not inherit anything from the key before it: `getValue(keyMap,
 * "softness", 0)` is read fresh per key, so a track written as
 *
 * ```
 * { "t": 0, "mix": 1, "softness": 20 },  { "t": 1, "mix": 0 }
 * ```
 *
 * does not hold softness at 20 and fade the mix out — it snaps softness to 0 at
 * t=1 and interpolates from 20 down to 0 on the way, which is a thing the author
 * did not write and cannot see. It loads, it plays, and it is wrong. So every key
 * of a track has to name the same fields; stating the default explicitly is the
 * way to opt in.
 *
 * ⚠️ The values a curve is built between are the **effective** ones — the
 * author's number where there is one, the parser's default where there is not.
 * That is reading the format, not inventing a value: it is exactly what the
 * runtime will interpolate, and a bezier built against anything else would
 * describe a curve the player does not play.
 *
 * 🚨 `rigFlags` is the same reading applied one level up, for the three ik
 * booleans (issue #273). The parser reads them per KEY as well as on the
 * constraint, with the same defaults in both places, so an ik timeline whose keys
 * omit `bendPositive` does not inherit the rig's — it asserts `true`, and a rig
 * that declared `false` bends the other way for the whole animation with the
 * field still sitting in the file. Every key therefore carries the EFFECTIVE
 * direction: the motion's where the motion states one, and the rig's where it
 * does not.
 *
 * **A motion key may still override.** The format keys these per key on purpose
 * — they are stepped by nature, and a bend that flips partway through an
 * animation is a real thing to write — so a track that states a flag on every key
 * is honoured as written, whatever the rig says. That is also what the editor's
 * own export does: spineboy-pro declares `bendPositive: false` on both leg chains
 * and restates it on every key of all six ik timelines that touch them. What
 * changes here is only the silent case.
 */
function compileConstraintTrack(
  group: 'ik' | 'transform',
  track: MotionIkTrack | MotionTransformTrack,
  motion: MotionSpec,
  animName: string,
  duration: number,
  /** The ik constraint's three booleans in effect, by field. Empty for `transform`. */
  rigFlags: Record<string, boolean>,
): ModelKey[] {
  const shape = CONSTRAINT_TIMELINES[group];
  const article = group === 'ik' ? 'an' : 'a';
  const where = `animation "${animName}" ${group} constraint "${track.constraint}"`;
  const keys = track.keys;
  // An array by the time this runs (`parseMotionSpec`); an EMPTY one is a
  // format rule rather than a shape — the parser reads key 0, finds nothing and
  // skips the timeline, which is assertion A34's silent case.
  if (keys.length === 0) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');

  const read = (key: MotionIkTrack['keys'][number] | MotionTransformTrack['keys'][number], field: string): unknown =>
    (key as unknown as Record<string, unknown>)[field];
  const named = (key: MotionIkTrack['keys'][number] | MotionTransformTrack['keys'][number]): string[] =>
    [...shape.channels, ...shape.flags].map((c) => c.field).filter((field) => read(key, field) !== undefined);

  // The uniform-field-set rule, checked against key 0 so the message can name the
  // key that differs rather than "some key".
  const first = named(keys[0]);
  const firstSet = new Set(first);
  keys.forEach((key, i) => {
    if (i === 0) return;
    const here = named(key);
    for (const field of here) {
      if (firstSet.has(field)) continue;
      throw new CompileError(
        `${where}: key ${i} (t=${key.t}) names "${field}" and key 0 does not. Every key of ${article} ${group} timeline ` +
          'is read with its own default, so a field stated on some keys and not others snaps to the default on ' +
          'the rest — state it on every key or on none.', 'CE_COMPILE_CONSTRAINT_KEY_FIELD_ADDED',
      );
    }
    for (const field of first) {
      if (here.includes(field)) continue;
      throw new CompileError(
        `${where}: key 0 names "${field}" and key ${i} (t=${key.t}) does not. Every key of ${article} ${group} timeline ` +
          `is read with its own default, so "${field}" would snap to ` +
          `${JSON.stringify(defaultOf(shape, field))} at t=${key.t} — state it on every key or on none.`, 'CE_COMPILE_CONSTRAINT_KEY_FIELD_OMITTED',
      );
    }
  });

  /** The value the runtime will see for `field` on this key: authored, or default. */
  const effective = (key: MotionIkTrack['keys'][number] | MotionTransformTrack['keys'][number], channel: ConstraintChannel): number => {
    const v = read(key, channel.field);
    if (v !== undefined) return v as number;
    if (channel.inheritsFrom === undefined) return channel.dflt;
    const inherited = read(key, channel.inheritsFrom);
    return inherited === undefined ? channel.dflt : (inherited as number);
  };

  const out: ModelKey[] = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const next = keys[i + 1];
    const time = keyTime(key.t);
    if (i > 0 && time <= (out[i - 1].time as number)) refuseKeyOrder(where, keys, i, time, out[i - 1].time as number);
    checkKeyTime(where, time, key.t, duration);

    const entry: ModelKey = { time };
    for (const channel of shape.channels) {
      const v = read(key, channel.field);
      if (v === undefined) continue;
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        throw new CompileError(`${where} (t=${key.t}): ${channel.field} is ${JSON.stringify(v)}, not a finite number`, 'CE_COMPILE_CONSTRAINT_KEY_NUMBER_NONFINITE');
      }
      const bounds = shape.range[channel.field];
      if (bounds && (v < bounds[0] || v > bounds[1])) {
        throw new CompileError(
          `${where} (t=${key.t}): ${channel.field} is ${v}, outside ${bounds[0]}..${
            bounds[1] === Infinity ? '∞' : bounds[1]
          } — the runtime documents it as ${channel.field === 'mix' ? 'a percentage 0-1' : 'a distance'}`, 'CE_COMPILE_CONSTRAINT_KEY_RANGE_INVALID',
        );
      }
      entry[channel.field] = f32(v);
    }
    for (const flag of shape.flags) {
      const v = read(key, flag.field);
      if (v === undefined) {
        // The constraint's flag in effect, held on this key because the parser
        // reads the flag per key and does not inherit it. The model key holds
        // every flag in effect; the Spine emitter writes one only where it
        // differs from the per-key default (`emitAnimations`, issue #921).
        const carried = rigFlags[flag.field];
        if (carried !== undefined) entry[flag.field] = carried;
        continue;
      }
      if (typeof v !== 'boolean') {
        throw new CompileError(`${where} (t=${key.t}): ${flag.field} is ${JSON.stringify(v)}, not true or false`, 'CE_COMPILE_CONSTRAINT_KEY_FLAG_NOT_BOOLEAN');
      }
      entry[flag.field] = v;
    }

    if (key.ease !== undefined && key.curve !== undefined) {
      throw new CompileError(`${where}: a key carries both a named easing and a raw curve; pick one`, 'CE_COMPILE_KEY_EASING_AND_CURVE');
    }
    if (key.curve !== undefined) {
      if (!next) throw new CompileError(`${where}: last key carries a curve but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_CURVE');
      entry.curve = rawCurve(key.curve, shape.channels.length, where, String(key.t));
    } else if (key.ease !== undefined && next) {
      if (key.ease === 'stepped') {
        entry.curve = 'stepped';
      } else {
        const handles = motion.easings?.[key.ease];
        if (!handles) throw new CompileError(`${where}: unknown easing "${key.ease}"`, 'CE_COMPILE_KEY_EASING_UNKNOWN');
        const t2 = keyTime(next.t);
        entry.curve = easingCurve(
          handles,
          time,
          t2,
          shape.channels.map((channel) => effective(key, channel)),
          shape.channels.map((channel) => effective(next, channel)),
        );
      }
    } else if (key.ease !== undefined && !next) {
      throw new CompileError(`${where}: last key carries an easing but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_EASING');
    }
    out.push(entry);
  }
  return out;
}

/** The parser default for one field of a constraint timeline, for a message. */
function defaultOf(shape: ConstraintTimelineShape, field: string): number | boolean {
  const channel = shape.channels.find((c) => c.field === field);
  if (channel) return channel.dflt;
  return shape.flags.find((f) => f.field === field)?.dflt ?? 0;
}

/**
 * One attachment's geometry keyed over time —
 * `animations.<a>.attachments.<skin>.<slot>.<attachment>.deform`.
 *
 * ⭐ Every refusal below is a silent failure of the parser's own deform branch,
 * and the first is the one that matters most:
 *
 *   1. **A run that does not fit.** The parser copies with
 *      `Utils.arrayCopy(vertices, 0, deform, start, vertices.length)` into a
 *      `Float32Array` sized from the attachment. Writing past the end of a typed
 *      array is a **no-op in JavaScript** — no throw, no warning — so a run one
 *      pair too long, or aimed at the wrong attachment, loses its tail and
 *      deforms part of the mesh correctly. That is the worst possible failure
 *      shape: it looks almost right.
 *   2. **`fromVertex` where a vertex is not one pair.** See below.
 *   3. **A key that carries both a run and no room for one**, or a non-finite
 *      offset — a NaN in the deform array propagates into world vertices.
 *
 * ⛔ What is **not** refused, and was until issue #576: an odd `offset` or an odd
 * run length. Both are raw copies at raw indices in both readers, both are what a
 * trimmed editor delta looks like, and neither has a second spelling — see the
 * clause in the loop below and the one in `deformStart`.
 *
 * `fromVertex` is rigc's own field and the reason it exists is issue #89's
 * observation: a deform key is the only key in the format whose meaning depends
 * on the attachment it is attached to, and an author reasons in vertices while
 * the array is indexed in influences. On an **unweighted** attachment the two
 * coincide, so the translation is exact. On a **weighted** one it is exact only
 * where each vertex the run covers has exactly ONE bone on it; with two bones a
 * vertex occupies two pairs and "move vertex 3 by (dx, dy)" is not a statement
 * the array can hold — the world offset would be
 * `Σ weightᵦ · Mᵦ · (dx, dy)`, which equals `(dx, dy)` only if every influencing
 * bone happens to share one world matrix. So that case is refused by name and
 * `offset` stays available for an author who really is writing bind-space
 * offsets per influence.
 *
 * ⭐ **A `transform` key is not in that bind, and since issue #389 it is not
 * refused for it.** The difference is where the numbers come from: `fromVertex`
 * hands rigc a pair the AUTHOR wrote, in a space only the author knows, and
 * rigc will not guess which. A model states a displacement rigc evaluates
 * itself, so it can put that displacement in world and push it into each
 * influence through that bone's own inverse — `Σ wᵢ · Mᵢ · Mᵢ⁻¹ · D = D`, with
 * nothing guessed. What survives is the one case the identity does not cover: a
 * vertex whose weights do not close at 1.
 */
/**
 * One sequence timeline — `animations.<a>.attachments.<skin>.<slot>.<attachment>.sequence`
 * — keyed on an attachment that carries a numbered series (issue #729).
 *
 * The key's own shape (`mode` among the seven, a whole `index`, a delay the
 * parser will not divide by zero) is `parseMotionSpec`'s; what is refused here
 * needs the emitted attachment:
 *
 *   - an attachment with no `sequence` block. The parser gives every region and
 *     mesh a one-region series (`readSequence(null)` is `new Sequence(1,
 *     false)`), so the timeline loads and every mode shows that one region —
 *     measured: a `loop` key on a plain region showed it at every time.
 *   - an `index` at or past the series' `count`. `Sequence.resolveIndex` clamps
 *     it to the last frame (measured: `hold` at index 5 of 4 showed frame 4).
 *   - a linked mesh that plays its source's timelines (`timelines` absent or
 *     true). Its `timelineAttachment` is the SOURCE (`SkeletonJson.js:437-448`),
 *     and `SequenceTimeline.applyToSlot` returns unless the slot's attachment's
 *     `timelineAttachment` is the one the timeline was built for — so a key
 *     aimed at the link itself is applied to nothing.
 *
 * Fields are emitted exactly as stated: an omitted `mode` is the parser's
 * `"hold"`, an omitted `index` its 0, an omitted `delay` the previous key's —
 * none of which the compiler writes for the spec.
 */
function compileSequenceTrack(
  track: MotionSequenceTrack,
  duration: number,
  attachment: SkinTableEntry,
  where: string,
): ModelKey[] {
  const series =
    attachment.kind === 'region' || attachment.kind === 'mesh' || attachment.kind === 'linkedmesh' ? attachment.sequence : undefined;
  if (series === undefined) {
    throw new CompileError(
      `${where}: attachment "${track.attachment}" carries no "sequence" block, so there is no series to step. The ` +
        'parser gives every region and mesh a series of ONE region (`readSequence(null)` is `new Sequence(1, ' +
        'false)`), so this timeline would load and show that region under every mode at every time. Give the ' +
        'attachment a "sequence" in the rig spec, or remove the track.', 'CE_COMPILE_SEQUENCE_ATTACHMENT_NO_SERIES',
    );
  }
  if (attachment.kind === 'linkedmesh' && attachment.timelines) {
    const source = attachment.source;
    throw new CompileError(
      `${where}: attachment "${track.attachment}" is a linked mesh that plays its source's timelines ("timelines" ` +
        `is not false), so its \`timelineAttachment\` is "${source}" (\`SkeletonJson.js:437-448\`) and ` +
        '`SequenceTimeline` applies only where the slot\'s attachment\'s `timelineAttachment` is the one it was ' +
        `built for — a key aimed at the link is applied to nothing. Key "${source}" instead (the link steps its own ` +
        'series by it), or set "timelines": false on the link.', 'CE_COMPILE_SEQUENCE_LINK_TIMELINE_INERT',
    );
  }
  if (track.keys.length === 0) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');
  const out: ModelKey[] = [];
  for (let i = 0; i < track.keys.length; i++) {
    const key = track.keys[i];
    const time = keyTime(key.t);
    if (i > 0 && time <= (out[i - 1].time as number)) refuseKeyOrder(where, track.keys, i, time, out[i - 1].time as number);
    checkKeyTime(where, time, key.t, duration);
    if (key.index !== undefined && key.index >= series.count) {
      throw new CompileError(
        `${where} (t=${key.t}): index ${key.index} is past the end of a ${series.count}-frame series (frames 0 to ` +
          `${series.count - 1}). \`Sequence.resolveIndex\` clamps it to the last frame, so the key would start on a ` +
          'frame it does not name. `index` is 0-based.', 'CE_COMPILE_SEQUENCE_KEY_INDEX_OUTSIDE_SERIES',
      );
    }
    const entry: ModelKey = { time };
    if (key.mode !== undefined) entry.mode = key.mode;
    if (key.index !== undefined) entry.index = key.index;
    if (key.delay !== undefined) entry.delay = f32(key.delay);
    out.push(entry);
  }
  return out;
}

function compileDeformTrack(
  track: MotionDeformTrack,
  motion: MotionSpec,
  animName: string,
  duration: number,
  geometry: DeformGeometry,
  generated: CompileResult['deformTransforms'],
  depthWorld: DeformGeometry | null = null,
): ModelKey[] {
  const skin = track.skin ?? 'default';
  const where = `animation "${animName}" deform ${skin}/${track.slot}/${track.attachment}`;
  const keys = track.keys;
  // An array by the time this runs (`parseMotionSpec`); an EMPTY one is a
  // format rule rather than a shape — the parser reads key 0, finds nothing and
  // skips the timeline, which is assertion A34's silent case.
  if (keys.length === 0) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');

  const out: ModelKey[] = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const time = keyTime(key.t);
    if (i > 0 && time <= (out[i - 1].time as number)) refuseKeyOrder(where, keys, i, time, out[i - 1].time as number);
    checkKeyTime(where, time, key.t, duration);
    // -- a key that states a MODEL rather than a run (issue #294) ------------
    //
    // Handled before everything below, because a transform key carries no
    // `vertices` and would otherwise be read as the format's "back to the setup
    // pose". The three refusals are the bounds the issue drew: a key states one
    // or the other, never both; a model covers every vertex, so a start index
    // has nothing to mean; and a model has to land each vertex somewhere
    // definite, which the arithmetic does for any weighting that closes at 1 and
    // for no weighting that does not (issue #389).
    if (key.transform !== undefined) {
      const evaluated = ('depth' in key.transform && key.transform.depth === true ? depthWorld : null) ?? geometry;
      if (key.vertices !== undefined && key.vertices !== null) {
        throw new CompileError(
          `${where} (t=${key.t}): the key carries both a "transform" and a "vertices" run, and they are two answers to ` +
            'one question. Authored offsets and a stated model do not combine, for the same reason a mesh cannot carry ' +
            'both a "generator" and authored geometry — drop one.', 'CE_COMPILE_DEFORM_TRANSFORM_AND_VERTICES',
        );
      }
      if (key.offset !== undefined || key.fromVertex !== undefined) {
        throw new CompileError(
          `${where} (t=${key.t}): the key states a "transform" and a start index. A transform is a model of the whole ` +
            `attachment and is evaluated over all ${evaluated.vertexCount} of its vertices, so it always starts at deform ` +
            'index 0. A model applied to part of a run leaves a step at the run\'s edge — write the partial run by hand ' +
            'if that is what you mean.', 'CE_COMPILE_DEFORM_TRANSFORM_START_INDEX',
        );
      }
      if (evaluated.setup === null) {
        throw new CompileError(
          `${where} (t=${key.t}): a "transform" states where every vertex of this attachment goes, and this one has a ` +
            `vertex the arithmetic cannot place — ${evaluated.setupWhy}. Fix the weights, or write the bind-space pairs ` +
            'yourself and start the run with "offset".', 'CE_COMPILE_DEFORM_TRANSFORM_SETUP_UNRESOLVED',
        );
      }
      const report = evaluateDeformTransform(
        key.transform,
        evaluated.setup,
        onModelGrid,
        `${where} (t=${key.t})`,
        evaluated.depth,
        evaluated.soft,
      );
      if (report.offsets.length !== evaluated.vertexCount * 2) {
        // Unreachable while `setup` is one pair per vertex, which is the whole
        // reason both are derived from the same walk. Stated rather than
        // assumed: a silent mismatch here is the overrun A35 exists for.
        throw new CompileError(
          `${where} (t=${key.t}): the transform produced ${report.offsets.length} numbers for ` +
            `${evaluated.vertexCount} vertices`, 'CE_COMPILE_DEFORM_TRANSFORM_OFFSET_COUNT',
        );
      }
      // -- one displacement per vertex -> one pair per influence (issue #389) -
      //
      // On a single-space attachment the two are the same array and this is a
      // no-op by construction. On a multi-influence one the model's output is a
      // WORLD displacement, and it reaches the deform array through each
      // influencing bone's own inverse: `Σ wᵢ · Mᵢ · Mᵢ⁻¹ · D = D`. The
      // displacement it expands is the ROUNDED one the report prints, so a
      // reader can reproduce every emitted pair from the audit rather than from
      // a second evaluation.
      const run = expandDeformToInfluences(report.offsets, evaluated);
      if (run.length !== evaluated.deformLength) {
        throw new CompileError(
          `${where} (t=${key.t}): the transform expanded to ${run.length} numbers and this attachment's deform ` +
            `array is ${evaluated.deformLength} long`, 'CE_COMPILE_DEFORM_TRANSFORM_RUN_LENGTH',
        );
      }
      generated.push({
        animation: animName,
        skin,
        slot: track.slot,
        attachment: track.attachment,
        time,
        ...report,
        // ⚠️ Which space the model was read in is not a detail: `radius`,
        // `about`, `from` and `to` all mean something different in world
        // coordinates, and a reader comparing two keys on two attachments has no
        // other way to know they were not evaluated alike. Said only on the path
        // where it is not the attachment's own space, so every existing report
        // prints exactly the lines it printed before.
        ...(evaluated.influenceBones === null
          ? {}
          : {
              expanded: run,
              derived: [
                ...report.derived,
                `evaluated at setup WORLD positions, because ${evaluated.vertexCount} vertices carry ` +
                  `${evaluated.deformLength / 2} influences; each displacement D is written into every influence as ` +
                  'Mᵢ⁻¹·D, so the runtime composes Σwᵢ·Mᵢ·Mᵢ⁻¹·D = D',
              ],
            }),
      });
      out.push({ time, vertices: run });
      continue;
    }
    if (key.offset !== undefined && key.fromVertex !== undefined) {
      throw new CompileError(
        `${where} (t=${key.t}): a key gives its start as "offset" (an index into the deform array) or as ` +
          '"fromVertex" (a vertex index rigc translates), never both', 'CE_COMPILE_DEFORM_START_SOURCES_CONFLICT',
      );
    }
    const run = key.vertices ?? null;
    if (run === null) {
      // The parser's own encoding for "no edit": with no `vertices` the deform is
      // the setup pose. `offset`/`fromVertex` would be pointing into nothing, and
      // two spellings of one key must not emit two different files.
      if (key.offset !== undefined || key.fromVertex !== undefined) {
        throw new CompileError(
          `${where} (t=${key.t}): the key has no "vertices", which is the format's way of saying "back to the ` +
            'setup pose" — so there is nothing for a start index to point at. Drop the offset, or give it a run.', 'CE_COMPILE_DEFORM_SETUP_KEY_START_INDEX',
        );
      }
      out.push({ time });
      continue;
    }
    if (!Array.isArray(run) || run.length === 0) {
      throw new CompileError(
        `${where} (t=${key.t}): "vertices" is ${JSON.stringify(key.vertices)}; give an array of x, y offsets, ` +
          'or omit it entirely for "back to the setup pose"', 'CE_COMPILE_DEFORM_VERTICES_NOT_ARRAY',
      );
    }
    // ⛔ No parity clause here, and its absence is the rule (issue #576).
    //
    // A run is copied, not decoded. `SkeletonJson`'s deform branch does
    // `Utils.arrayCopy(verticesValue, 0, deform, start, verticesValue.length)`
    // with `start` the key's own `offset`, and `SkeletonBinary` reads a count and
    // a start and fills `for (let v = start; v < end; v++) deform[v] = ...`.
    // Neither has any pair arithmetic to be misaligned against, so an ODD run is
    // legal, deterministic data: it writes the x and y of one vertex and the x of
    // the next, and that next y stays at its setup value.
    //
    // 🔒 The reason this cannot be "refused in THIS spec anyway" is that there is
    // no other spelling of it. Padding a `0` to make the run even is a different
    // animation wherever the setup y it lands on is non-zero, so a spec that
    // refuses an odd run is a spec no transcription of such a file can be written
    // in — and one is in this repository's own example corpus (`spineboy-pro`,
    // `hoverboard` / `hoverboard-board`: `offset: 1` and 147 numbers into a
    // 148-long array, the whole delta minus the leading zero the editor trimmed).
    //
    // What replaces it is the bound the runtime really has, below: the run has to
    // FIT. That one is the quiet defect — a copy past the end of a `Float32Array`
    // is a no-op in JavaScript — and it is unaffected by where a run starts or
    // how long it is. `A35_DEFORM_KEYS_FIT_THE_ATTACHMENT` measures the same
    // bound on the emitted file and has had no parity clause since issue #262;
    // until this was removed the two halves of rigc disagreed about what the
    // format holds, and the half that refused was the authoring half.
    for (const n of run) {
      if (typeof n !== 'number' || !Number.isFinite(n)) {
        throw new CompileError(`${where} (t=${key.t}): "vertices" holds a non-finite value ${JSON.stringify(n)}`, 'CE_COMPILE_DEFORM_VERTEX_VALUE_NONFINITE');
      }
    }
    const start = deformStart(key, run.length, geometry, where);
    if (start + run.length > geometry.deformLength) {
      throw new CompileError(
        `${where} (t=${key.t}): the run starts at deform index ${start} and is ${run.length} long, which ends at ` +
          `${start + run.length}; this attachment's deform array is ${geometry.deformLength} long ` +
          `(${geometry.weighted ? `${geometry.deformLength / 2} bone influences` : `${geometry.vertexCount} vertices`}). ` +
          'The parser copies into a Float32Array, so everything past the end is dropped without a word.', 'CE_COMPILE_DEFORM_RUN_OUTSIDE_ATTACHMENT',
      );
    }
    const entry: ModelKey = { time };
    // `offset` defaults to 0 in the parser and the editor omits it there, so an
    // authored 0, an authored `fromVertex: 0` and an absent start all emit the
    // same bytes — one meaning, one file.
    if (start !== 0) entry.offset = start;
    entry.vertices = run.map(f32);
    out.push(entry);
  }
  // Curves go on in a second pass because a key's curve depends on the NEXT key's
  // emitted geometry — a named easing over a hold is `stepped` — and that
  // geometry is only known once the next key has been through the checks above.
  for (let i = 0; i < out.length; i++) deformKeyCurve(out[i], keys[i], keys, i, motion, where, out[i + 1]);
  return out;
}

/**
 * A stated model's per-vertex displacement, as the deform array holds it.
 *
 * Two encodings once more, and the caller does not choose between them —
 * `influenceBones` does, because it is null exactly when `setup` was already the
 * array's own space:
 *
 *   one space  — the displacements ARE the array, returned untouched. This is
 *                every `transform` key that compiled before issue #389, and
 *                returning the same array object is what makes that visibly
 *                true rather than arithmetically true.
 *   several    — `D` is in world, and influence `i` of a vertex gets
 *                `Mᵢ⁻¹ · D` (rotation and scale, no translation), which the
 *                runtime sums back to `D · Σ wᵢ = D`.
 *
 * ⚠️ `toBoneLocalVector` and not `toBoneLocal`: a displacement has no origin to
 * subtract, and subtracting one would move the vertex by the bone's own
 * position. The coordinate contract lives in `src/transform.ts` and this reads
 * it rather than restating it.
 */
function expandDeformToInfluences(displacements: number[], geometry: DeformGeometry): number[] {
  const perInfluence = geometry.influenceBones;
  if (perInfluence === null) return displacements;
  const counts = geometry.boneCounts ?? [];
  const out: number[] = [];
  for (let v = 0, k = 0; v < counts.length; v++) {
    const dx = displacements[2 * v];
    const dy = displacements[2 * v + 1];
    for (let n = 0; n < counts[v]; n++, k++) {
      const [bx, by] = toBoneLocalVector(perInfluence[k], dx, dy);
      out.push(f32(bx), f32(by));
    }
  }
  return out;
}

/**
 * Where in the deform array this key's run begins.
 *
 * `offset` is that index outright — any index the array holds, odd ones included
 * (issue #576). `fromVertex` is a vertex index, and turning one into the other is
 * exact only where a vertex occupies exactly one pair — which is every vertex of
 * an unweighted attachment and only the single-bone vertices of a weighted one.
 */
function deformStart(
  key: MotionDeformTrack['keys'][number],
  runLength: number,
  geometry: DeformGeometry,
  where: string,
): number {
  if (key.offset !== undefined) {
    if (!Number.isInteger(key.offset) || key.offset < 0) {
      throw new CompileError(
        `${where} (t=${key.t}): offset is ${JSON.stringify(key.offset)}; it is an index into the deform array, so a whole number ≥ 0`, 'CE_COMPILE_DEFORM_OFFSET_INVALID',
      );
    }
    // ⛔ An odd `offset` is not refused either, and it went the same way as the
    // run's own length (issue #576). The refusal that stood here read an odd
    // start as a `fromVertex` typed into the wrong field — a real mistake, but
    // this caught exactly the half of it whose index happens to be odd:
    // `offset: 4` meant as vertex 4 is the same mistake, lands on vertex 2, and
    // was always accepted. What it did refuse was every faithful transcription of
    // a trimmed editor run, one of which ships in `examples/` — `spineboy-pro`'s
    // `hoverboard-board` starts at 1. A rule that filters one parity of a
    // confusion it cannot see, at the price of a construct the format holds, is
    // the wrong instrument; `A35` dropped the same clause in issue #262.
    return key.offset;
  }
  if (key.fromVertex === undefined) return 0;
  const from = key.fromVertex;
  if (!Number.isInteger(from) || from < 0) {
    throw new CompileError(`${where} (t=${key.t}): fromVertex is ${JSON.stringify(from)}; it is a vertex index, so a whole number ≥ 0`, 'CE_COMPILE_DEFORM_FROM_VERTEX_INVALID');
  }
  // ⌈⌉ rather than ÷, because an odd run REACHES a last vertex without covering
  // it: its final number is that vertex's x and the y beside it stays at setup
  // (issue #576). The bound below is about which vertices the run reaches, so the
  // half-reached one counts — and on a weighted attachment its influence count is
  // checked with the rest.
  const covered = Math.ceil(runLength / 2);
  if (from + covered > geometry.vertexCount) {
    throw new CompileError(
      `${where} (t=${key.t}): fromVertex ${from} plus ${covered} vertex offset(s) runs to vertex ${from + covered}, ` +
        `and the attachment has ${geometry.vertexCount}`, 'CE_COMPILE_DEFORM_FROM_VERTEX_OUTSIDE_ATTACHMENT',
    );
  }
  if (!geometry.weighted) return from * 2;
  const counts = geometry.boneCounts!;
  for (let v = from; v < from + covered; v++) {
    if (counts[v] === 1) continue;
    throw new CompileError(
      `${where} (t=${key.t}): "fromVertex" counts VERTICES, and this attachment is weighted — its deform array ` +
        `holds one x, y pair per bone INFLUENCE, and vertex ${v} has ${counts[v]} of them. One offset per vertex ` +
        'is not a thing that array can hold: the world offset of a multi-bone vertex is the weighted sum of a ' +
        'per-bone offset in each bone\'s own bind space, so rigc will not guess one for you. Either key the ' +
        'control bone instead, or write the bind-space pairs yourself and start the run with "offset" ' +
        `(vertex ${from} starts at deform index ${2 * counts.slice(0, from).reduce((a, b) => a + b, 0)}).`, 'CE_COMPILE_DEFORM_WEIGHTED_FROM_VERTEX_AMBIGUOUS',
    );
  }
  let start = 0;
  for (let v = 0; v < from; v++) start += counts[v];
  return start * 2;
}

/**
 * A deform key's curve.
 *
 * One channel, and it is not any value in `vertices`: `readCurve(curve, timeline,
 * bezier, frame, 0, time, time2, 0, 1, 1)` builds the cubic between **0 and 1**,
 * the fraction of the way from this key's geometry to the next one's. So a named
 * easing here is the same shape it would be anywhere, applied to the blend rather
 * than to a coordinate, and a raw curve is four numbers whose value axis is 0..1.
 */
function deformKeyCurve(
  entry: ModelKey,
  key: MotionDeformTrack['keys'][number],
  keys: MotionDeformTrack['keys'],
  index: number,
  motion: MotionSpec,
  where: string,
  /** The next key AS EMITTED, or undefined on the last key. */
  next: ModelKey | undefined,
): ModelKey {
  if (key.ease !== undefined && key.curve !== undefined) {
    throw new CompileError(`${where}: a key carries both a named easing and a raw curve; pick one`, 'CE_COMPILE_KEY_EASING_AND_CURVE');
  }
  if (key.curve !== undefined) {
    if (next === undefined) throw new CompileError(`${where}: last key carries a curve but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_CURVE');
    entry.curve = rawCurve(key.curve, 1, where, String(key.t));
    return entry;
  }
  if (key.ease === undefined) return entry;
  if (next === undefined) throw new CompileError(`${where}: last key carries an easing but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_EASING');
  if (key.ease === 'stepped') {
    entry.curve = 'stepped';
    return entry;
  }
  const handles = motion.easings?.[key.ease];
  if (!handles) throw new CompileError(`${where}: unknown easing "${key.ease}"`, 'CE_COMPILE_KEY_EASING_UNKNOWN');
  // The one channel runs 0 -> 1; the VALUE being held is the geometry, so the
  // hold test compares the two keys' runs rather than those two constants.
  entry.curve = easingCurve(handles, entry.time as number, keyTime(keys[index + 1].t), [0], [1], sameDeform(entry, next));
  return entry;
}

/**
 * True when two deform keys, AS EMITTED, describe one geometry.
 *
 * A deform key's value is its run — `vertices` starting at `offset` — and the
 * parser reads everything outside the run, and a key with no `vertices` at all,
 * as zero offset from the setup pose. So a run of zeros, a shorter run and no run
 * are three spellings of one geometry, and the comparison expands both keys onto
 * the same index range before reading them. The runs are already `f32`'d.
 */
function sameDeform(a: ModelKey, b: ModelKey): boolean {
  const runOf = (k: ModelKey): { start: number; run: number[] } => ({
    start: typeof k.offset === 'number' ? k.offset : 0,
    run: Array.isArray(k.vertices) ? (k.vertices as number[]) : [],
  });
  const at = (r: { start: number; run: number[] }, i: number): number =>
    i >= r.start && i < r.start + r.run.length ? r.run[i - r.start] : 0;
  const ra = runOf(a);
  const rb = runOf(b);
  const end = Math.max(ra.start + ra.run.length, rb.start + rb.run.length);
  for (let i = 0; i < end; i++) if (at(ra, i) !== at(rb, i)) return false;
  return true;
}

/**
 * What an attachment key may name, per slot, and where the compiler looked.
 *
 * An attachment timeline names a slot and a placeholder and no skin — the skin
 * is the consumer's, applied at run time — so the names a key may draw from are
 * every emitted skin's placeholders for that slot, `default` included. Built in
 * `compileInto` off `skinTables`, under the `-- 5. animations` banner; see the
 * comment there for why it is the emitted tables rather than the spec that decides.
 */
interface SlotAttachmentIndex {
  /** slot -> every placeholder any emitted skin fills it with. */
  bySlot: Map<string, Set<string>>;
  /** The skins consulted, in emit order (`default` first), for the refusal to name. */
  searched: string[];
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
  // 🚨 Raised here, with the target and before the keys, for the same reason as
  // the refusal above: the fault is in the pairing of timeline and slot, not in
  // any key. A two-colour timeline poses `SlotPose.darkColor`, and the runtime
  // creates that object only for a slot whose setup pose HAS one — `Slot`'s
  // constructor reads `if (data.setupPose.darkColor != null)` before allocating
  // it. Measured on the emitted file with the refusal removed: `SkeletonJson`
  // loads it in silence, `SlotData.setupPose.darkColor` is `null`, and the first
  // `state.apply` throws `TypeError: null is not an object (evaluating 'dark.r =
  // …')` inside `RGBA2Timeline.apply1`. That is a crash in the consumer's
  // process, from a file every parser accepts — the exact silence this compiler
  // exists to convert into a name (issue #690).
  //
  // `rgb2` is the same pairing and was measured the same way before it joined
  // this refusal (issue #730): the forged file loads, `setupPose.darkColor` is
  // `null`, and `state.apply` throws `TypeError: null is not an object
  // (evaluating 'dark.r = …')` inside `RGB2Timeline.apply1`. The way out it
  // names is its own light-only sibling, which for `rgb2` is `rgb`.
  if ((shape === 'rgba2' || shape === 'rgb2') && !darkSlots.has(target)) {
    throw new CompileError(
      `${where}: slot "${target}" declares no setup "dark", and an "${shape}" timeline poses a slot's dark colour — ` +
        'the runtime allocates one only for a slot whose setup pose has it, so applying this animation throws ' +
        `instead of tinting. Give slot "${target}" a \`dark\` in the rig spec (the colour it holds at rest), or ` +
        `key "${shape === 'rgba2' ? 'rgba' : 'rgb'}" if only the light colour moves`, 'CE_COMPILE_DARK_TIMELINE_SETUP_DARK_MISSING',
    );
  }
  if (!track.keys.length) throw new CompileError(`${where}: no keys`, 'CE_COMPILE_TIMELINE_KEYS_EMPTY');

  const out: ModelKey[] = [];
  for (let i = 0; i < track.keys.length; i++) {
    const key = track.keys[i];
    const next = track.keys[i + 1];
    const time = keyTime(key.t + shift);
    if (i > 0 && time <= (out[i - 1].time as number)) refuseKeyOrder(where, track.keys, i, time, out[i - 1].time as number);
    checkKeyTime(where, time, key.t, duration);

    if (shape === 'attachment') {
      if (key.v !== null && typeof key.v !== 'string') {
        throw new CompileError(`${where}: attachment key value must be a string or null`, 'CE_COMPILE_ATTACHMENT_KEY_VALUE_INVALID');
      }
      // Resolved against every skin, not just `default` — see `SlotAttachmentIndex`.
      const known = attachments.bySlot.get(target);
      if (key.v !== null && !(known?.has(key.v) === true)) {
        // Both halves are the message's work. "searched" answers *where did you
        // look*, which is the question a four-skin rig's author actually has and
        // the one a bare "is not in slot" left them guessing at; the list of
        // placeholders is the value REQUIRED, which the doctrine asks of every
        // failure detail and which the deform refusal above already prints.
        throw new CompileError(
          `${where}: attachment "${key.v}" is not in slot "${target}" under any skin ` +
            `(searched: ${attachments.searched.join(', ')}) — ` +
            (known === undefined || known.size === 0
              ? 'the slot has no attachments at all'
              : `the slot has: ${[...known].join(', ')}`), 'CE_COMPILE_ATTACHMENT_KEY_UNKNOWN',
        );
      }
      if (key.ease) throw new CompileError(`${where}: attachment keys cannot carry an easing`, 'CE_COMPILE_ATTACHMENT_KEY_EASING');
      // Attachment timelines are inherently stepped — exactly what lip-sync wants.
      out.push({ time, name: key.v });
      continue;
    }

    // The five colour shapes `SLOT_TRACKS` names, and between them the only ways
    // left to reach here: `attachment` returned above and a property the table
    // does not carry was refused before any key was shaped.
    //
    // ⚠️ The five differ in three places and nowhere else, so they are read out
    // of `COLOUR_KEYS` rather than forked into five loops: how many channels a
    // `v` carries, which FIELDS the emitted key spells them as (`color`,
    // `value`, or `light` + `dark`), and therefore how long a raw curve array
    // is. Everything else — the ease/curve exclusivity, the stepped case, the
    // hold test, the last-key refusals — is one rule, and a second copy of it is
    // a second thing to keep in step.
    const { spelling, channels } = COLOUR_KEYS[shape];
    const colourOf = (v: number[]): Record<string, string | number> => colourKey(shape, v);
    if (!Array.isArray(key.v)) throw new CompileError(`${where}: ${shape} key value must be ${spelling}`, 'CE_COMPILE_SLOT_KEY_VALUE_SHAPE');
    if (shape === 'alpha' && key.v.length === 1 && !(Number.isFinite(key.v[0]) && key.v[0] >= 0 && key.v[0] <= 1)) {
      // The one colour shape written as a number rather than a byte, so the one
      // that is not clamped onto 0..1 by `channelHex` on the way out. The
      // runtime clamps the POSED alpha (`AlphaTimeline.apply`: `color.a = a < 0
      // ? 0 : a > 1 ? 1 : a`) but interpolates the stored value first, so a key
      // of 1.5 reaches 1 at a different time from a key of 1 — a curve nobody
      // keyed, from a value no pose ever holds. Refused rather than clamped:
      // clamping is choosing the value.
      throw new CompileError(
        `${where}: key at t=${key.t} is ${String(key.v[0])}; an alpha is a number from 0 to 1 — the runtime clamps ` +
          'the posed alpha to that range after interpolating, so a value outside it is one no pose ever holds', 'CE_COMPILE_ALPHA_KEY_RANGE_INVALID',
      );
    }
    const entry: ModelKey = { time, ...colourOf(key.v) };
    if (key.ease !== undefined && key.curve !== undefined) {
      throw new CompileError(`${where}: a key carries both a named easing and a raw curve; pick one`, 'CE_COMPILE_KEY_EASING_AND_CURVE');
    }
    if (key.curve !== undefined) {
      if (!next) throw new CompileError(`${where}: last key carries a curve but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_CURVE');
      entry.curve = rawCurve(key.curve, channels, where, String(key.t));
      out.push(entry);
      continue;
    }
    if (key.ease && next) {
      if (key.ease === 'stepped') {
        entry.curve = 'stepped';
      } else {
        const handles = motion.easings?.[key.ease];
        if (!handles) throw new CompileError(`${where}: unknown easing "${key.ease}"`, 'CE_COMPILE_KEY_EASING_UNKNOWN');
        if (!Array.isArray(next.v)) {
          throw new CompileError(`${where}: ${shape} key value must be ${spelling}`, 'CE_COMPILE_SLOT_KEY_VALUE_SHAPE');
        }
        const t2 = keyTime(next.t + shift);
        // 4 numbers per channel, in the format's own channel order — 16 for
        // `rgba` (r g b a), 12 for `rgb`, 4 for `alpha`, 28 for `rgba2` (light r
        // g b a, then dark r g b, which is the order `readCurve` indexes them in)
        // and 24 for `rgb2`. Short arrays become NaN
        // curves with no error. The hold test reads the emitted hex rather than
        // the authored floats: two colours that quantise to one byte are one
        // colour in the file, and for `rgba2` that has to be true of BOTH — a key
        // whose light holds while its dark moves is not a hold.
        const held = JSON.stringify(colourOf(key.v)) === JSON.stringify(colourOf(next.v));
        entry.curve = easingCurve(handles, time, t2, key.v, next.v, held);
      }
    } else if (key.ease && !next) {
      throw new CompileError(`${where}: last key carries an easing but has nothing to ease to`, 'CE_COMPILE_LAST_KEY_EASING');
    }
    out.push(entry);
  }
  return out;
}
