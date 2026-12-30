import { CompileError } from '../errors.ts';
import {
  dottedPath,
  refuseNumbersTheFileCannotCarry,
  refuseValuesOfTheWrongType,
  refuseValuesOutsideTheirSet,
  type ShapeVisit,
} from '../keys.ts';
import { MANIFEST_ENUMS, MANIFEST_TYPES, type FaceManifest, type MotionSpec } from '../types.ts';
import { declaresNoStage, type RigSpec } from '../rig.ts';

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

/** Check the paired inputs before image discovery. Preserve the source of each refusal. */
export function checkInputs(rig: RigSpec, rigPath: string, motion: MotionSpec, motionPath: string, manifest: FaceManifest | null, manifestPath: string | null) {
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
  return { stageWidth, stageHeight, cropH, withMotionSource };
}
