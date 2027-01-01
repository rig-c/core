import { dirname, resolve } from 'node:path';
import { f32 } from '../core/float32.ts';
import { type SkeletonHeader } from '../emit_spine.ts';
import { CompileError, NotImplementedError } from '../errors.ts';
import { UNSTATED_REFERENCE_SCALE } from '../keyorder.ts';
import {
  type CarriedFromCompileResult,
  type CompiledModel,
  type ModelBone,
  type ModelConstraint,
  type ModelEditorOrder,
  type ModelEvent,
  type ModelSkin,
  type ModelStage,
} from '../model.ts';
import { RIG_SKIN_CONSTRAINT_KEYS, type RigSpec } from '../rig.ts';
import {
  computeExactFrameTransforms,
  computeWorldTransforms,
  screenToSpineDegrees,
  TransformError,
  type BoneTransform,
} from '../transform.ts';
import { type CompileResult, type DroppedState, type FaceManifest, type FaceManifestPart, type MotionSpec } from '../types.ts';
import { buildAnimations } from './animations.ts';
import { skeletonImagesPath } from './atlas-source.ts';
import { buildBone } from './bones.ts';
import { buildConstraintTable } from './constraint-table.ts';
import { constraintBuilders, type ConstraintContext, type RigConstraintInput } from './constraints.ts';
import { editorOrderOver, sliderAnimationTheEditorRepoints } from './editor-name-order.ts';
import { gatherImages } from './image-inventory.ts';
import { meshControlBones, checkAxisSelfConsistency } from './manifest-attachments.ts';
import { buildRigAttachment } from './rig-attachments.ts';
import { buildRigInfo } from './rig-info.ts';
import { compileRigSlotTrack, refuseKeyOrder } from './slot-track-compiler.ts';
import { buildSlots } from './slots.ts';
import { checkInputs } from './spec-inputs.ts';
import { oneBoneOrderPerAttachment } from './vertex-attachments.ts';

/** The spine-core line the validator round-trips through. */
export const SPINE_VERSION = '4.3.13';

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

interface BuildInputs {
  rig: RigSpec;
  rigPath: string;
  motion: MotionSpec;
  motionPath: string;
  manifest: FaceManifest | null;
  manifestPath: string | null;
  manifestDir: string | null;
  outDir: string;
}

export function buildModel(input: BuildInputs, opts: CompileOptions, droppedStates: DroppedState[]): CompiledBuild {
  const { rig, rigPath, motion, motionPath, manifest, manifestPath, manifestDir, outDir } = input;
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
  const partBySlot = new Map<string, FaceManifestPart>();
  for (const part of parts) {
    const previous = partBySlot.get(part.slot);
    if (previous !== undefined) {
      throw new CompileError(
        `${manifestPath}: parts at draw_order ${previous.draw_order} and ${part.draw_order} both bind rig slot ${JSON.stringify(part.slot)}; give each present part its own rig slot`,
        'CE_COMPILE_MANIFEST_SLOT_DUPLICATE',
      );
    }
    partBySlot.set(part.slot, part);
  }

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
    rig, motion, bones, boneNames, transforms, slotData, constraintData, withMotionSource, refuseKeyOrder, compileRigSlotTrack,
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
