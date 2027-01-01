import { surveySpineDeformCombinations } from '../../deformmeasure.ts';
import type { AssertionProfile } from '../../assertions/kinds.ts';
import type { Json } from '../../assertions/values.ts';
import { rawSkeletonRoster, rawBoneTimelines, spineAnimatedBones } from '../raw-facts.ts';
import type { SkinEntryFacts } from '../../assertions/facts/skin_entries.ts';
import { a03RegionWidthHeightFinite } from '../../assertions/bodies/a03.ts';
import { a17AtlasPageFilesExist } from '../../assertions/bodies/a17.ts';
import { a18DeterministicEmit } from '../../assertions/bodies/a18.ts';
import { a45SeparableColorTimelinesOwnTheirChannelsAndPoseAsWritten } from '../../assertions/bodies/a45.ts';
import { a13MeshBudget } from '../../assertions/bodies/a13.ts';
import { a14NoFullFrameMesh } from '../../assertions/bodies/a14.ts';
import { a15IdleNoMeshBoneKeys } from '../../assertions/bodies/a15.ts';
import { a22MeshUvsInUnitRange } from '../../assertions/bodies/a22.ts';
import { a38SkinMembersAreSkinRequired } from '../../assertions/bodies/a38.ts';
import { a06AtlasPageSizeMatchesPng } from '../../assertions/bodies/a06.ts';
import { a19OverlayPngsHaveAlpha } from '../../assertions/bodies/a19.ts';
import { a49PackedFootprintsDoNotOverlap } from '../../assertions/bodies/a49.ts';
import { a50StageBoxIsTheStage } from '../../assertions/bodies/a50.ts';
import { a51BonesLieAlongTheirDeclaredAxis } from '../../assertions/bodies/a51.ts';
import { a04MeshTrianglesAndEncoding } from '../../assertions/bodies/a04.ts';
import { a20MeshWeightsCoherent } from '../../assertions/bodies/a20.ts';
import { a21MeshRimPinned } from '../../assertions/bodies/a21.ts';
import { a23PhysicsConstraintEffective } from '../../assertions/bodies/a23.ts';
import { a28RibbonRowsShareWeights } from '../../assertions/bodies/a28.ts';
import { a33VertexAttachmentGeometry } from '../../assertions/bodies/a33.ts';
import { a36PathConstraintEffective } from '../../assertions/bodies/a36.ts';
import { a37SliderConstraintEffective } from '../../assertions/bodies/a37.ts';
import { a42DrivenConstraintsUpdateAfterTheirDriver } from '../../assertions/bodies/a42.ts';
import { a44LinkedMeshStatesNoGeometryOfItsOwn } from '../../assertions/bodies/a44.ts';
import { a47IkConstraintNotMutedThroughout } from '../../assertions/bodies/a47.ts';
import { a48TransformConstraintNotMutedThroughout } from '../../assertions/bodies/a48.ts';
import { a24AxisSpaceStroke } from '../../assertions/bodies/a24.ts';
import { a25DetachedBoneParentage } from '../../assertions/bodies/a25.ts';
import { a26SlotDrawOrder } from '../../assertions/bodies/a26.ts';
import { a29StrokeWithinContactDepth } from '../../assertions/bodies/a29.ts';
import { a30StrokeWithinCapContainment } from '../../assertions/bodies/a30.ts';
import { SKIP_NO_SKELETON } from '../../assertions/reasons.ts';
import { a39DeformKeepsTriangleWinding } from '../../assertions/bodies/a39.ts';
import { a53DeclaredSliderCombinationsKeepWinding } from '../../assertions/bodies/a53.ts';
import { a09AnimationDurationMatchesSpec } from '../../assertions/bodies/a09.ts';
import { a43TwoColorTintLoadsAndPosesAsWritten } from '../../assertions/bodies/a43.ts';
import { a46SequenceAttachmentsShowTheFrameTheFileStates } from '../../assertions/bodies/a46.ts';
import { a40SlidersComposeOnASharedTarget } from '../../assertions/bodies/a40.ts';
import { a10NoNanAfterStepping } from '../../assertions/bodies/a10.ts';
import type { VerdictHarness } from '../../assertions/harness.ts';
import type { Suppliers, ValidateInput } from './contracts.ts';

/** A fact supply computed on first use and kept: a supplier that throws throws inside the `check` that asked, as the body it feeds always did. */
function once<T>(supply: () => T): () => T {
  let held: { value: T } | null = null;
  return () => {
    held ??= { value: supply() };
    return held.value;
  };
}

export function runLoadedChecks(
  input: ValidateInput,
  suppliers: Suppliers,
  harness: VerdictHarness,
  profile: AssertionProfile,
  raw: Json | null,
  roundTrip: ReturnType<Suppliers['parse']> | undefined,
): void {
  const { check, skip, verdicts, stats } = harness;
  const policy = profile === 'rig-play';
  const atlas = roundTrip?.atlas ?? null;
  const skeletonData = roundTrip?.data ?? null;
  const {
    spineSkinEntries,
    spineSlotColourFacts,
    spineTwoColourFacts,
    spineSequenceFacts,
    spineSteppedPoses,
    spineDeformSurvey,
    spineAnimationDurations,
    spineStage,
    spineStageBox,
    spineSetupWorld,
    spineRegionJoins,
    spineMeshFacts,
    spineLinkFacts,
    spinePolygonFacts,
    spineConstraintFacts,
    spineSliderComposition,
  } = suppliers;

  // -------------------------------------------------------------------------
  // Loaded-data assertions
  // -------------------------------------------------------------------------

  let regionAttachments: SkinEntryFacts['regionAttachments'] = [];
  /**
   * What cut 4c-2's bodies read (issue #1025), each supplied off the loaded
   * skeleton the first time a body asks for it — so a supplier that throws
   * throws inside the `check` that asked, as the body it feeds always did.
   * Every mesh's link is read off the raw JSON and joined by (skin, slot,
   * placeholder) rather than asked of the loaded object, because
   * `MeshAttachment.sourceMesh` is **private with no accessor**
   * (`MeshAttachment.d.ts:50`). The join is the parser's own (`spineMeshFacts`, `spineLinkFacts`).
   */
  const loadedMeshFacts = once(() => spineMeshFacts(skeletonData!, raw));

  if (skeletonData) {
    const data = skeletonData;
    const skinEntries = spineSkinEntries(data);
    regionAttachments = skinEntries.regionAttachments;
    const polygonFacts = once(() => spinePolygonFacts(data, raw));
    const linkFacts = once(() => spineLinkFacts(data, raw));
    const constraintFacts = once(() => spineConstraintFacts(data));
    stats.regionAttachments = regionAttachments.length;
    stats.meshAttachments = suppliers.meshCount(data);

    // --- A03: every region has finite width/height (case 6c) ---------------
    check('A03_REGION_WIDTH_HEIGHT_FINITE', () => a03RegionWidthHeightFinite(verdicts, skinEntries));

    // --- A04: mesh triangles + encoding coherence (case 6f) ----------------
    check('A04_MESH_TRIANGLES_AND_ENCODING', () => a04MeshTrianglesAndEncoding(verdicts, loadedMeshFacts()));

    // --- A33: bounding boxes and clipping polygons hold a real polygon -------
    // The body, its three silent failures and the clauses that stayed here
    // (the vertex run's decode, `polygonRunFindings`) are
    // `../../assertions/bodies/a33.ts` (issue #1025, cut 4c-2).
    check('A33_VERTEX_ATTACHMENT_GEOMETRY', () => a33VertexAttachmentGeometry(verdicts, polygonFacts()));

    // --- A13 / A14: canvas budgets ----
    check('A13_MESH_BUDGET', () => a13MeshBudget(verdicts, loadedMeshFacts(), input));
    check('A14_NO_FULL_FRAME_MESH', () => a14NoFullFrameMesh(verdicts, loadedMeshFacts(), spineStage(data, input.modelText)));

    // --- A15: idle must not key a mesh-driving bone (dirty-skip lever) -----
    check('A15_IDLE_NO_MESH_BONE_KEYS', () => a15IdleNoMeshBoneKeys(verdicts, loadedMeshFacts(), spineAnimatedBones(raw), input));

    // --- A20/A21/A22: the mesh checks the parser will never make ------------
    check('A20_MESH_WEIGHTS_COHERENT', () => a20MeshWeightsCoherent(verdicts, loadedMeshFacts(), policy, input.rig));

    check('A21_MESH_RIM_PINNED', () => a21MeshRimPinned(verdicts, loadedMeshFacts(), input.rig));

    check('A22_MESH_UVS_IN_UNIT_RANGE', () => a22MeshUvsInUnitRange(verdicts, loadedMeshFacts()));

    // --- A39: a deform key that turns a triangle inside out ------------------
    check('A39_DEFORM_KEEPS_TRIANGLE_WINDING', () => a39DeformKeepsTriangleWinding(verdicts, spineDeformSurvey(data), input.rig));
    check('A53_DECLARED_SLIDER_COMBINATIONS_KEEP_WINDING', () => a53DeclaredSliderCombinationsKeepWinding(verdicts, (combinations, exempt) => surveySpineDeformCombinations(data, combinations, exempt), input.rig));

    // --- A23, A36, A37, A47, A48: a constraint that does nothing, quietly -
    check('A23_PHYSICS_CONSTRAINT_EFFECTIVE', () => a23PhysicsConstraintEffective(verdicts, constraintFacts(), loadedMeshFacts()));

    check('A36_PATH_CONSTRAINT_EFFECTIVE', () => a36PathConstraintEffective(verdicts, constraintFacts()));

    check('A37_SLIDER_CONSTRAINT_EFFECTIVE', () => a37SliderConstraintEffective(verdicts, constraintFacts()));

    // --- A47 / A48: an ik or a transform constraint muted for good ----------
    check('A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT', () => a47IkConstraintNotMutedThroughout(verdicts, constraintFacts(), input.rig));

    check('A48_TRANSFORM_CONSTRAINT_NOT_MUTED_THROUGHOUT', () => a48TransformConstraintNotMutedThroughout(verdicts, constraintFacts(), input.rig));

    // --- A40: two sliders on one property, and the later one erases the other -
    check('A40_SLIDERS_COMPOSE_ON_A_SHARED_TARGET', () => a40SlidersComposeOnASharedTarget(verdicts, spineSliderComposition(data), constraintFacts()));

    // --- A42: a dial that drives a constraint the array already ran ---------
    check('A42_DRIVEN_CONSTRAINTS_UPDATE_AFTER_THEIR_DRIVER', () => a42DrivenConstraintsUpdateAfterTheirDriver(verdicts, constraintFacts()));

    // --- A38: a per-skin member list and its `skin: true` flag agree --------
    check('A38_SKIN_MEMBERS_ARE_SKIN_REQUIRED', () => a38SkinMembersAreSkinRequired(verdicts, data));

    // --- A09: compiled duration == declared duration (rule 4) --------------
    //
    // The body is `../../assertions/bodies/a09.ts` since issue #1025 (cut 4c-3);
    // what it reads off the loaded skeleton is `spineAnimationDurations`.
    check('A09_ANIMATION_DURATION_MATCHES_SPEC', () => a09AnimationDurationMatchesSpec(verdicts, spineAnimationDurations(data), input.declaredDurations));

    // --- A10: step every animation and look for NaN ------------------------
    check('A10_NO_NAN_AFTER_STEPPING', () => a10NoNanAfterStepping(verdicts, rawBoneTimelines(raw), spineSteppedPoses(raw, data)));

    // --- A43: the two-colour tint, read back off the runtime ----------------
    check('A43_TWO_COLOR_TINT_LOADS_AND_POSES_AS_WRITTEN', () => a43TwoColorTintLoadsAndPosesAsWritten(verdicts, spineTwoColourFacts(raw, data)));

    // --- A45: the separable colour timelines own their channels ------------
    check('A45_SEPARABLE_COLOR_TIMELINES_OWN_THEIR_CHANNELS_AND_POSE_AS_WRITTEN', () => a45SeparableColorTimelinesOwnTheirChannelsAndPoseAsWritten(verdicts, spineSlotColourFacts(raw, data)));

    // --- A44: a linked mesh states no geometry of its own ------------------
    check('A44_LINKED_MESH_STATES_NO_GEOMETRY_OF_ITS_OWN', () => a44LinkedMeshStatesNoGeometryOfItsOwn(verdicts, linkFacts()));

    // --- A46: a numbered series shows the frame the file states ------------
    check('A46_SEQUENCE_ATTACHMENTS_SHOW_THE_FRAME_THE_FILE_STATES', () => a46SequenceAttachmentsShowTheFrameTheFileStates(verdicts, spineSequenceFacts(raw, data)));
  }

  // --- A06 / A17 / A19: the atlas against the PNGs on disk ------------------
  check('A17_ATLAS_PAGE_FILES_EXIST', () => a17AtlasPageFilesExist(verdicts, { atlas }, input));
  check('A06_ATLAS_PAGE_SIZE_MATCHES_PNG', () => a06AtlasPageSizeMatchesPng(verdicts, { atlas }, input, policy));
  check('A19_OVERLAY_PNGS_HAVE_ALPHA', () => a19OverlayPngsHaveAlpha(verdicts, { atlas }, spineStage(skeletonData, input.modelText), { regionAttachments }, input));
  check('A49_PACKED_FOOTPRINTS_DO_NOT_OVERLAP', () => a49PackedFootprintsDoNotOverlap(verdicts, { atlas }, spineRegionJoins(input.atlasText, raw), skeletonData === null ? null : loadedMeshFacts()));
  // The stage box a rig asked for (issue #1168): the slot's bounding box,
  // loaded and posed at setup by spine-core, against the stage the document
  // states. The argument and both readings are `../../assertions/bodies/a50.ts`.
  check('A50_STAGE_BOX_IS_THE_STAGE', () => (skeletonData === null ? skip('A50_STAGE_BOX_IS_THE_STAGE', SKIP_NO_SKELETON) : a50StageBoxIsTheStage(verdicts, spineStageBox(skeletonData, input.modelText))));

  // -------------------------------------------------------------------------
  stats.rig = input.rig ? input.rig.archetype : 'absent';
  stats.profile = profile;

  // --- A24: motion under the axis bone stays in AXIS space -----------------
  check('A24_AXIS_SPACE_STROKE', () => a24AxisSpaceStroke(verdicts, rawBoneTimelines(raw), input));

  // --- A25: parentage that must never happen -------------------------------
  check('A25_DETACHED_BONE_PARENTAGE', () => a25DetachedBoneParentage(verdicts, rawSkeletonRoster(raw), input));

  // --- A26: the slots array IS the rig's slot table ------------------------
  check('A26_SLOT_DRAW_ORDER', () => a26SlotDrawOrder(verdicts, rawSkeletonRoster(raw), input));

  // --- A28: a ribbon's rows share their weights ----------------------------
  check('A28_RIBBON_ROWS_SHARE_WEIGHTS', () => a28RibbonRowsShareWeights(verdicts, skeletonData === null ? null : loadedMeshFacts(), input.rig));

  // --- A29: inward travel stops where the two masses meet ------------------
  check('A29_STROKE_WITHIN_CONTACT_DEPTH', () => a29StrokeWithinContactDepth(verdicts, rawBoneTimelines(raw), input));

  // --- A30: inward travel stops where the drawn cover runs out -------------
  check('A30_STROKE_WITHIN_CAP_CONTAINMENT', () => a30StrokeWithinCapContainment(verdicts, rawBoneTimelines(raw), input));

  // --- A51: the bones a rig declares to share an axis lie along it ---------
  check('A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS', () =>
    skeletonData === null ? skip('A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS', SKIP_NO_SKELETON) : a51BonesLieAlongTheirDeclaredAxis(verdicts, spineSetupWorld(skeletonData), input),
  );

  // --- A18: determinism ----------------------------------------------------
  // The body is `../../assertions/bodies/a18.ts` (issue #1060): the model document's clause, which the model side
  // runs too, and the Spine pair's two clauses handed to it as this side's encoding findings, in their order.
  // Same vacuous-pass trap as A09: re-gating artifacts already on disk hands this assertion no second compile.
  check('A18_DETERMINISTIC_EMIT', () => {
    const again = input.reEmit;
    const encoding =
      again === undefined
        ? []
        : [
            ...(again.skeletonText !== input.skeletonText ? ['recompiling produced a different skeleton.json'] : []),
            ...(again.atlasText !== input.atlasText ? ['recompiling produced a different skeleton.atlas'] : []),
          ];
    a18DeterministicEmit(verdicts, { again: again !== undefined, encoding, first: input.modelText, second: again?.modelText ?? '' });
  });
}
