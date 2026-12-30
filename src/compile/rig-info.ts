import { CompileError } from '../errors.ts';
import { type CompileResult, type CompiledImage, type FaceManifest, type RigInfo } from '../types.ts';
import { type RigSpec } from '../rig.ts';
import { screenToSpineDegrees } from '../transform.ts';
import { type ModelBone } from '../model.ts';

/**
 * Collect what the artifact cannot say about itself.
 *
 * Nothing in skeleton JSON records that a mesh is a ribbon, that a bone's
 * subtree is authored in axis space, or that one parentage is forbidden. Those
 * are rig facts, so the compiler hands them to the validator instead of letting
 * it guess — and a mutant stays honest because it edits the artifact while this
 * block keeps saying what the rig was supposed to be.
 */
export function buildRigInfo(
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
