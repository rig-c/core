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
import { CompileError } from './errors.ts';
import { parseJsonWithPosition } from './json-position.ts';
import { type CompileResult, type DroppedState, type FaceManifest } from './types.ts';
import { parseMotionSpec } from './motion.ts';
import { parseRigSpec } from './rig.ts';
import { emitSkeleton } from './emit_spine.ts';
import { setupBounds, type CoreBounds } from './core/raw.ts';
import { CoreInputError, readModel } from './core/index.ts';
import { modelDocument, type CarriedFromCompileResult, type CompiledModel, type ModelStage } from './model.ts';
import { buildModel, type CompileOptions, type CompiledBuild } from './compile/build-model.ts';
import { EDITOR_ORDERS } from './compile/editor-name-order.ts';
import { headerBoxNumber } from './compile/keys-colour.ts';

export { CompileError, NotImplementedError } from './errors.ts';
export { f32 } from './core/float32.ts';
export { SPINE_VERSION, type CompileOptions, type CompiledBuild } from './compile/build-model.ts';
export {
  EDITOR_NAME_FOLD, editorAnimationOrder, editorNamesInOrder, editorSkinOrder, editorSlotKeyOrder,
  editorOrderOver, fileAnimationOrder, fileSkinOrder,
} from './compile/editor-name-order.ts';
export { keyedOrder, skinsInFileOrder, type OrderedDocument } from './compile/editor-order.ts';
export { headerBoxNumber, SLOT_TRACKS, PHYSICS_COMPONENTS, bezierForChannel } from './compile/keys-colour.ts';
export { relativeImagesPath, buildAtlasText } from './compile/atlas-source.ts';
export { pathChain, pathCurveLengths } from './compile/vertex-attachments.ts';
export { sequenceFrameRegion } from './compile/texture-attachments.ts';
export { deformGeometryOf, type DeformGeometry } from './compile/deform-geometry.ts';
export { droppedStateReason } from './compile/slots.ts';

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
  const manifest = manifestPath === null ? null : readManifest(manifestPath);

  return buildModel({ rig, rigPath, motion, motionPath, manifest, manifestPath, manifestDir, outDir }, opts, droppedStates);
}

function readManifest(path: string): FaceManifest {
  const raw: unknown = readJson(path, MANIFEST_INPUT);
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new CompileError(
      `${path}: the cut manifest is ${JSON.stringify(raw)}; --manifest requires a JSON object`,
      'CE_COMPILE_MANIFEST_OBJECT_REQUIRED',
    );
  }
  return raw as FaceManifest;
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
