import { type CompiledDocument, type CorePlant, CoreInputError, activeBones, underNoSkin, underSkin, shownAttachment, rawNumber, type CoreSlotRow, poseSetup } from '../index.ts';
import type { RawPose, ScanPose } from './types.ts';
import { RAW_MODE, rawDrawn, rawBones, numbersOf, type WalkMode, drawOrderOf, type ScanPlant, scanDrawn, scanBones, roundPlant } from './geometry.ts';
import { type DialOverride, poseDial, type CoreDialPose, sliderRecordOf, dialValueTolerance, planDialDrive, driveDial } from '../hooks.ts';
import { constraintInactiveWhy } from '../constraints.ts';
import type { CoreSliderRecord } from '../constraints_slider.ts';
import { fillingSkins } from '../skins.ts';
import { worldVertices, type ShownGeometry } from '../vertices.ts';
import type { CoreWorld } from '../world.ts';
import { freshStepContext } from '../constraints_physics.ts';

/**
 * The setup pose as the renderer poses a skeleton with no animation — the
 * setup pose, every physics state reset — in full doubles. Refused by name
 * where the core leaves a block of it out.
 */
export function poseRawSetup(doc: CompiledDocument, plant: CorePlant = {}): RawPose {
  return setupPoseIn(doc, plant, RAW_MODE);
}

/** A value-driven reset pose, using the same dial override as the independent deform survey. */
export function poseRawDial(doc: CompiledDocument, override: DialOverride, slider: string, plant: CorePlant = {}): { pose: RawPose; read: number | null; applied: number } {
  const result = poseDial(doc, override, slider);
  return { read: result.read, applied: result.applied, pose: rawDialGeometry(result, plant) };
}

function rawDialGeometry(result: CoreDialPose, plant: CorePlant): RawPose {
  const { world, shown } = result;
  const drawOrder = [...result.drawOrder];
  const drawn = rawDrawn(result.doc, shown, world, drawOrder, plant);
  return {
    trackTime: 0, animationTime: 0, bones: rawBones(result.doc, world), slots: [...result.slots], drawOrder,
    ...drawn, events: [], shown: [...shown],
  };
}

/** Pose one slider input from setup, with a fresh physics reset and no track. */
export function poseSlider(doc: CompiledDocument, slider: string, value: number): { pose: RawPose; appliedTime: number } {
  const where = `slider ${JSON.stringify(slider)}`;
  const record = sliderRecordOf(doc, slider);
  if (!Number.isFinite(value)) throw new CoreInputError(`${where}: input ${value} is not finite`);
  const inactive = constraintInactiveWhy(record, activeBones(doc));
  if (inactive !== null) {
    if (inactive !== 'skin') throw new CoreInputError(`${where}: inactive under driver bone ${JSON.stringify(record.bone)}`);
    const listing = doc.skins.filter((skin) => skin.constraints.slider.includes(slider)).map((skin) => JSON.stringify(skin.name));
    const hint = listing.length === 0 ? '' : `; choose a skin that lists it: ${listing.join(', ')}`;
    throw new CoreInputError(`${where}: inactive under skin ${JSON.stringify(doc.skin)}${hint}`);
  }
  if (record.mix === 0) throw new CoreInputError(`${where}: mix is zero`);
  try {
    const result = record.bone === null
      ? poseDial(doc, { slider, time: value }, slider)
      : dialAtValue(doc, record, record.bone, value);
    const sample = result.application;
    if (sample === null) throw new Error(`${where}: an active slider with nonzero mix left no application`);
    if (!Number.isFinite(sample.at)) throw new CoreInputError(`sample time ${sample.at} is not finite`);
    return { pose: rawDialGeometry(result, {}), appliedTime: sample.at };
  } catch (error) {
    if (!(error instanceof CoreInputError)) throw error;
    throw new CoreInputError(`${where}: ${error.message}`, { cause: error });
  }
}

function dialAtValue(doc: CompiledDocument, record: CoreSliderRecord, boneName: string, value: number): CoreDialPose {
  const tolerance = dialValueTolerance(value);
  let closest = NaN;
  const probe = (override: DialOverride) => {
    const pose = poseDial(doc, override, record.name);
    const input = pose.application?.input ?? NaN;
    if (Number.isFinite(input) && (!Number.isFinite(closest) || Math.abs(input - value) < Math.abs(closest - value))) closest = input;
    return { pose, input, read: record.local ? input : pose.read };
  };
  if (record.local) {
    const field = record.property === 'rotate' ? 'rotation' : record.property;
    const direct = probe({ bone: boneName, field, value });
    if (Math.abs(direct.input - value) <= tolerance) return direct.pose;
  }
  const plan = planDialDrive(doc, record, probe);
  if (plan.responsive) {
    const { result, reason } = driveDial(plan, value);
    if (reason === null && result !== undefined && Math.abs(result.input - value) <= tolerance) return result.pose;
  }
  throw new CoreInputError(`bone ${JSON.stringify(boneName)} ${record.local ? 'local' : 'world'} ${record.property} did not reach ${value} (closest achieved ${Number.isFinite(closest) ? closest : 'none'})`);
}

/** A table key to read, with an optional skin-view override; omitted skin keeps the supplied view. */
export interface SetupMeshTarget {
  readonly slot: string;
  readonly attachment: string;
  /** A named skin (with default fallback), `all`, or `null` for no skin set. */
  readonly skin?: string | null;
}

/** A detached named mesh in setup world units, y up; hull counts vertices, not coordinates. */
export interface SetupMesh {
  slot: string;
  /** The requested attachment table key, even when the record states another display name. */
  attachment: string;
  /** The skin whose table supplied the requested record, including a fallback. */
  skin: string;
  vertices: number[];
  triangles: number[];
  hull: number | null;
}

/** Model definitions by value: object key order is irrelevant, array positions and signed zero are not. */
function sameSetupMeshDefinition(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) =>
    Object.prototype.hasOwnProperty.call(right, key) && sameSetupMeshDefinition(left[key], right[key]));
}

/**
 * Read a named mesh without changing the setup selection or playing anything
 * (issue #1538). Setup constraints and reset physics use the raw poser's own
 * path. A selected mesh includes its setup-slider deform; an unselected mesh
 * reads its stored geometry through those same matrices, with no hypothetical
 * attachment switch or deform. Linked meshes use their source topology and
 * bindings, and the queried slot's bone for unweighted vertices; `timelines`
 * affects only a selected mesh's setup-slider deform, as in `poseRawSetup`.
 *
 * Skin resolution is the supplied view's unless explicitly overridden. Under
 * `all`, differing definitions of the requested mesh are refused: the model
 * does not carry the file order that would choose one. Object property order
 * does not distinguish definitions; array positions and Object.is leaf values
 * do. Identical definitions keep the resolver's first supplying skin. All arrays are fresh.
 */
export function readSetupMesh(doc: CompiledDocument, target: SetupMeshTarget): SetupMesh {
  const view = target.skin === undefined ? doc : target.skin === null ? underNoSkin(doc) : underSkin(doc, target.skin);
  const where = `setup mesh slot ${JSON.stringify(target.slot)} attachment ${JSON.stringify(target.attachment)} under skin ${JSON.stringify(view.skin)}`;
  const slot = view.slots.find((s) => s.name === target.slot);
  if (slot === undefined) throw new CoreInputError(`${where}: no such slot`);
  const resolved = shownAttachment(view, slot, target.attachment);
  if (resolved === null) throw new CoreInputError(`${where}: no such attachment`);
  const fills = fillingSkins(view, slot.name, target.attachment);
  const definitions = fills.map((name) => view.skins.find((k) => k.name === name)?.attachments[slot.name]?.[target.attachment]);
  if ('conflict' in resolved || definitions.some((r) => !sameSetupMeshDefinition(r, definitions[0]))) {
    throw new CoreInputError(`${where}: skins [${fills.join(', ')}] fill this attachment differently; choose a named skin`);
  }
  const geometry = resolved.record.geometry;
  const mesh = geometry?.kind === 'linkedmesh'
    ? view.skins.find((s) => s.name === geometry.skin)?.attachments[geometry.slot]?.[geometry.source]?.geometry
    : geometry;
  if (mesh?.kind !== 'mesh') throw new CoreInputError(`${where}: ${resolved.record.kind} is not a mesh`);
  const { world, shown, drawOrder } = setupPosed(view, {}, RAW_MODE);
  const selected = shown.find((s) => s.slot === slot.name && s.placeholder === target.attachment && s.skin === resolved.skin);
  const bone = world.get(slot.bone);
  if (bone === undefined) throw new CoreInputError(`${where}: no setup transform for bone ${JSON.stringify(slot.bone)}`);
  const vertices = selected === undefined
    ? numbersOf(worldVertices(mesh.vertices, bone, world).map(rawNumber), `${where} vertex`, RAW_MODE)
    : rawDrawn(view, [selected], world, drawOrder, {}).drawn[0].vertices;
  return { slot: slot.name, attachment: target.attachment, skin: resolved.skin, vertices: [...vertices], triangles: [...mesh.triangles], hull: mesh.hull ?? null };
}

/** `poseRawSetup` in `mode` — under `keep`, a value that is not finite stays in the pose (`../walk.ts`). */
export function setupPoseIn(doc: CompiledDocument, plant: CorePlant, mode: WalkMode): RawPose {
  const { world, shown, slots, drawOrder } = setupPosed(doc, plant, mode);
  const drawn = rawDrawn(doc, shown, world, drawOrder, plant, mode);
  return { trackTime: 0, animationTime: 0, bones: rawBones(doc, world), slots, drawOrder, ...drawn, events: [], shown: drawOrderOf(shown, drawOrder) };
}

/** `setupPoseIn` as the scan reads it (`ScanPose`): the same setup pose, the same refusals in the same order, assembled into the scan's pose. */
export function scanSetupIn(doc: CompiledDocument, plant: CorePlant, mode: WalkMode, scanPlant: ScanPlant = {}): ScanPose {
  const { world, shown, slots, drawOrder } = setupPosed(doc, plant, mode);
  const drawn = scanDrawn(doc, shown, world, drawOrder, plant, mode, scanPlant);
  return { animationTime: 0, bones: scanBones(doc, world), slots, drawn };
}

/** The setup pose `setupPoseIn` and `scanSetupIn` assemble, refused by name where the core leaves a block of it out. */
function setupPosed(doc: CompiledDocument, plant: CorePlant, mode: WalkMode): { world: Map<string, CoreWorld>; shown: ShownGeometry[]; slots: CoreSlotRow[]; drawOrder: string[] } {
  const posed = poseSetup(doc, { ...plant, ...roundPlant(mode) }, freshStepContext(plant.physicsStep));
  // `setup.clipped` is the oracle's block, left out under a concave or inverse clip whose triangle list is the runtime's own; what the core draws there is `rawDrawn`'s to refuse or pose (issue #964).
  const absent = posed.absent.filter(([block]) => block !== 'setup.clipped');
  if (absent.length > 0) throw new CoreInputError(`the raw setup pose leaves ${absent.map(([b, why]) => `${b} out (${why})`).join('; ')}`);
  const { setup, world, shown } = posed;
  if (world === null || shown === null || setup.slots === null || setup.drawOrder === null) throw new CoreInputError('the raw setup pose was not posed');
  return { world, shown, slots: setup.slots, drawOrder: setup.drawOrder };
}
