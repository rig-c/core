import { surveySpineDeformCombinations } from '../deformmeasure.ts';
import { LEGACY_BONE_INHERIT_KEY, spineGeneration, TOPLEVEL_CONSTRAINT_ARRAYS, type SpineGeneration } from '../generation.ts';
import { walkTimelines } from '../timelines.ts';
import type { RigInfo } from '../types.ts';
import { ASSERTION_KIND, kindRunsUnder, resolveProfile, type AssertionProfile } from '../assertions/kinds.ts';
import { verdictHarness, type Failure } from '../assertions/harness.ts';
import { isObj, type Json } from '../assertions/values.ts';
import { deformArrayLength } from './attachments.ts';
import { rawSkeletonRoster, rawSlotTimelines, rawBoneTimelines, rawEventKeys, spineAnimatedBones } from './raw-facts.ts';
import type { SkinEntryFacts } from '../assertions/facts/skin_entries.ts';
import type { SlotColourFacts } from '../assertions/facts/slot_colour.ts';
import { a03RegionWidthHeightFinite } from '../assertions/bodies/a03.ts';
import { a17AtlasPageFilesExist } from '../assertions/bodies/a17.ts';
import { a18DeterministicEmit } from '../assertions/bodies/a18.ts';
import { a45SeparableColorTimelinesOwnTheirChannelsAndPoseAsWritten } from '../assertions/bodies/a45.ts';
import type { RegionJoinFacts } from '../assertions/facts/region_joins.ts';
import type { StageFacts } from '../assertions/facts/stage.ts';
import type { AtlasRegionFacts } from '../assertions/facts/atlas_regions.ts';
import { a08RegionNamesMatchAttachments } from '../assertions/bodies/a08.ts';
import { a13MeshBudget } from '../assertions/bodies/a13.ts';
import { a14NoFullFrameMesh } from '../assertions/bodies/a14.ts';
import { a15IdleNoMeshBoneKeys } from '../assertions/bodies/a15.ts';
import { a22MeshUvsInUnitRange } from '../assertions/bodies/a22.ts';
import { a38SkinMembersAreSkinRequired } from '../assertions/bodies/a38.ts';
import { a06AtlasPageSizeMatchesPng } from '../assertions/bodies/a06.ts';
import { a19OverlayPngsHaveAlpha } from '../assertions/bodies/a19.ts';
import { a49PackedFootprintsDoNotOverlap } from '../assertions/bodies/a49.ts';
import { a50StageBoxIsTheStage } from '../assertions/bodies/a50.ts';
import { a51BonesLieAlongTheirDeclaredAxis } from '../assertions/bodies/a51.ts';
import type { SetupWorldFacts } from '../assertions/facts/setup_world.ts';
import type { StageBoxFacts } from '../assertions/facts/stage_box.ts';
import type { MeshFacts } from '../assertions/facts/mesh_attachments.ts';
import type { PolygonFacts } from '../assertions/facts/vertex_polygons.ts';
import type { LinkFacts } from '../assertions/facts/linked_meshes.ts';
import type { ConstraintFacts } from '../assertions/facts/constraints.ts';
import { a04MeshTrianglesAndEncoding } from '../assertions/bodies/a04.ts';
import { a20MeshWeightsCoherent } from '../assertions/bodies/a20.ts';
import { a21MeshRimPinned } from '../assertions/bodies/a21.ts';
import { a23PhysicsConstraintEffective } from '../assertions/bodies/a23.ts';
import { a28RibbonRowsShareWeights } from '../assertions/bodies/a28.ts';
import { a33VertexAttachmentGeometry } from '../assertions/bodies/a33.ts';
import { a36PathConstraintEffective } from '../assertions/bodies/a36.ts';
import { a37SliderConstraintEffective } from '../assertions/bodies/a37.ts';
import { a42DrivenConstraintsUpdateAfterTheirDriver } from '../assertions/bodies/a42.ts';
import { a44LinkedMeshStatesNoGeometryOfItsOwn } from '../assertions/bodies/a44.ts';
import { a47IkConstraintNotMutedThroughout } from '../assertions/bodies/a47.ts';
import { a48TransformConstraintNotMutedThroughout } from '../assertions/bodies/a48.ts';
import { a12NoDarkColor } from '../assertions/bodies/a12.ts';
import { a24AxisSpaceStroke } from '../assertions/bodies/a24.ts';
import { a25DetachedBoneParentage } from '../assertions/bodies/a25.ts';
import { a26SlotDrawOrder } from '../assertions/bodies/a26.ts';
import { a29StrokeWithinContactDepth } from '../assertions/bodies/a29.ts';
import { a30StrokeWithinCapContainment } from '../assertions/bodies/a30.ts';
import { a32EventKeysResolve } from '../assertions/bodies/a32.ts';
import { SKIP_NO_ATLAS_PAGE, SKIP_NO_SKELETON, SKIP_NO_TIMELINE } from '../assertions/reasons.ts';
import type { DeformSurveyFacts } from '../assertions/facts/deform_survey.ts';
import type { AnimationDurationFacts } from '../assertions/facts/animation_durations.ts';
import type { TwoColourFacts } from '../assertions/facts/two_colour.ts';
import type { SequenceFacts } from '../assertions/facts/sequences.ts';
import { a39DeformKeepsTriangleWinding } from '../assertions/bodies/a39.ts';
import { a53DeclaredSliderCombinationsKeepWinding } from '../assertions/bodies/a53.ts';
import { a09AnimationDurationMatchesSpec } from '../assertions/bodies/a09.ts';
import { a43TwoColorTintLoadsAndPosesAsWritten } from '../assertions/bodies/a43.ts';
import { a46SequenceAttachmentsShowTheFrameTheFileStates } from '../assertions/bodies/a46.ts';
import type { SliderCompositionFacts } from '../assertions/facts/slider_composition.ts';
import type { ConstraintTargetFacts } from '../assertions/facts/constraint_targets.ts';
import { a34ConstraintTimelineTargets } from '../assertions/bodies/a34.ts';
import { a40SlidersComposeOnASharedTarget } from '../assertions/bodies/a40.ts';
import { a10NoNanAfterStepping } from '../assertions/bodies/a10.ts';
import { a52WeightedVerticesShareOneBoneOrder } from '../assertions/bodies/a52.ts';
import type { SteppedPoseFacts } from '../assertions/facts/stepped_poses.ts';

import { atlasShapeFindings } from './atlas-shape.ts';
import { checkDrawOrder, checkDeformKeys, checkCurveKeys } from './timeline-checks.ts';
import type { LoadedData } from './loaded-types.ts';

export interface ValidateInput {
  skeletonText: string;
  atlasText: string;
  /** Directory the atlas lives in; page names resolve against it. */
  atlasDir: string;
  /** Declared durations from the motion spec. */
  declaredDurations?: Record<string, number>;
  /**
   * The compiled model's document (`modelDocument`, `rigc-compiled/1`) — the
   * third file `build` writes. Required whenever `reEmit` is given, since `A18`
   * compares it with the second compile's (issue #922).
   */
  modelText?: string;
  /** Re-emitted artifacts, for the determinism check: a second, independent compile's three texts. */
  reEmit?: { skeletonText: string; atlasText: string; modelText: string };
  /**
   * Structural expectations the artifact cannot state about itself: which mesh is
   * a ribbon, which bone carries the axis, which parentage is forbidden, what the
   * canonical draw order is. Absent when `validate <dir>` is pointed at a bare
   * directory, and the assertions that need it then SKIP rather than guess — the
   * stats line says `rig=absent` so a green run cannot be mistaken for a full one.
   */
  rig?: RigInfo;
  /**
   * Which body of rules to apply. Required, and deliberately so — there is no
   * default to fall into. See ValidateProfile.
   */
  profile: AssertionProfile;
}

export interface ValidateReport {
  failures: Failure[];
  /** Assertions that ran and passed, in order. */
  passed: string[];
  /**
   * Assertions that had no data to run against, with the reason.
   *
   * ⚠️ Not cosmetic. An assertion whose subject is a per-cut MEASUREMENT (a
   * contact depth, a containment ceiling) is vacuous on a cut that never measured
   * one, and reporting that as PASS is this project's favourite false green: a
   * gate that says it checked something it never looked at. So the report says
   * SKIP and why, and `passed` does not count it.
   */
  skipped: Array<{ assertion: string; reason: string }>;
  /** Which body of rules ran. */
  profile: AssertionProfile;
  /**
   * Assertions this profile does not apply, with their kind.
   *
   * Kept separate from `skipped` on purpose: a SKIP means "there was nothing to
   * look at", a profile skip means "this rule was deliberately out of scope".
   * Reading a `--profile spine` green as though the renderer policy had passed
   * is exactly the misreading the two lists exist to prevent.
   */
  profileSkipped: Array<{ assertion: string; kind: 'renderer' | 'archetype' }>;
  stats: Record<string, number | string>;
}

/**
 * The generation `A16` demands, which is the whole of what that assertion is
 * about: the MAJOR.MINOR pair.
 *
 * ⭐ **The reading itself moved to [`generation.ts`](../generation.ts)** with issue
 * #706 — one reader of `skeleton.spine` for the whole repository, because
 * `ingest` has to ask the same question of a file somebody else wrote and two
 * regexes would answer it two ways. What did NOT move is the accepted set:
 * `4.3`, `4.3.<patch>` and `4.3.<patch>-<suffix>`, the last of which is what the
 * editor writes for a pre-release (`"4.3.75-beta"` in all twelve official
 * example exports, and the string the original `/^4\.3(\.\d+)?$/` rejected —
 * blocker B2). `GN05` holds that set against the old regex, which survives in
 * `selftest.ts` and nowhere else, for exactly that comparison.
 */
const SPINE_4_3: SpineGeneration = '4.3';

interface Suppliers {
  parse(input: ValidateInput): { atlas: NonNullable<AtlasRegionFacts['atlas']>; data: LoadedData };
  meshCount(data: LoadedData): number;
  spineSkinEntries(data: LoadedData): SkinEntryFacts;
  spineSlotColourFacts(raw: Json | null, data: LoadedData): SlotColourFacts;
  spineTwoColourFacts(raw: Json | null, data: LoadedData): TwoColourFacts;
  spineSequenceFacts(raw: Json | null, data: LoadedData): SequenceFacts;
  spineSteppedPoses(raw: Json | null, data: LoadedData): SteppedPoseFacts;
  spineDeformSurvey(data: LoadedData): DeformSurveyFacts;
  spineAnimationDurations(data: LoadedData): AnimationDurationFacts;
  spineStage(data: LoadedData | null, modelText?: string): StageFacts;
  spineStageBox(data: LoadedData, modelText?: string): StageBoxFacts;
  spineSetupWorld(data: LoadedData): SetupWorldFacts;
  spineRegionJoins(atlasText: string, raw: Json | null): RegionJoinFacts;
  spineMeshFacts(data: LoadedData, raw: Json | null): MeshFacts;
  spineLinkFacts(data: LoadedData, raw: Json | null): LinkFacts;
  spinePolygonFacts(data: LoadedData, raw: Json | null): PolygonFacts;
  spineConstraintFacts(data: LoadedData): ConstraintFacts;
  rawConstraintTargets(raw: Json): ConstraintTargetFacts;
  spineSliderComposition(data: LoadedData): SliderCompositionFacts;
}

/** A fact supply computed on first use and kept: a supplier that throws throws inside the `check` that asked, as the body it feeds always did. */
function once<T>(supply: () => T): () => T {
  let held: { value: T } | null = null;
  return () => {
    held ??= { value: supply() };
    return held.value;
  };
}

export function runChecks(input: ValidateInput, suppliers: Suppliers, assertionNames: readonly string[]): ValidateReport {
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
    rawConstraintTargets,
    spineSliderComposition,
  } = suppliers;
  // Refuse unknown and removed profiles before choosing policy or writing a report (issue #1668).
  const profile = resolveProfile(input.profile, 'validate');
  /** True when this profile's rulebook includes the policy layer. */
  const policy = profile === 'rig-play';
  // The harness — `check`, `fail`, `skip` and the lists they fill — is
  // `../assertions/harness.ts`'s since issue #1025, and the rule is the one it
  // always was: the model side runs the bodies that moved there in the same
  // harness, so a verdict cannot be decided two ways.
  const { failures, passed, skipped, profileSkipped, stats, fail, skip, check, verdicts } = verdictHarness(profile, ASSERTION_KIND, 'validate');

  // -------------------------------------------------------------------------
  // Raw text / raw JSON assertions (they must run even if the parser is happy)
  // -------------------------------------------------------------------------

  let raw: Json | null = null;
  try {
    raw = JSON.parse(input.skeletonText) as Json;
  } catch (err) {
    fail('A00_ROUNDTRIP_PARSE', `skeleton JSON is not parseable: ${(err as Error).message}`);
  }

  // --- A07: atlas text shape ------------------------------------------------
  const atlasLines = input.atlasText.replace(/\n$/, '').split('\n');
  const atlasPageLines = atlasLines.filter((line) => line.trim().length > 0).length;
  check('A07_ATLAS_TEXT_SHAPE', () => {
    if (atlasPageLines === 0) {
      // One of the exported reason constants, not a sentence of its own: the
      // static-rig suite's arithmetic (S50, #580) counts a rule as skipped
      // for want of a SUBJECT only when its reason is one of those constants.
      return skip('A07_ATLAS_TEXT_SHAPE', SKIP_NO_ATLAS_PAGE);
    }
    for (const detail of atlasShapeFindings(atlasLines)) fail('A07_ATLAS_TEXT_SHAPE', detail);
  });

  // --- A08: every attachment path resolves to a region the atlas has -------
  /**
   * Every attachment path A08 refused because the atlas holds no region of that
   * name — which is exactly the set `AtlasAttachmentLoader.findRegion` throws
   * on. A00 reads it so that its own row can point at A08 rather than restate
   * the miss in the loader's poorer words.
   */
  const pathsWithNoRegion = new Set<string>();
  check('A08_REGION_NAMES_MATCH_ATTACHMENTS', () => a08RegionNamesMatchAttachments(verdicts, spineRegionJoins(input.atlasText, raw), pathsWithNoRegion));

  // --- A31: every draw-order offset lands on a real place -------------------
  let drawOrderIsUnparseable: string | null = null;
  check('A31_DRAW_ORDER_OFFSETS_RESOLVE', () => {
    if (!raw) return skip('A31_DRAW_ORDER_OFFSETS_RESOLVE', 'the skeleton JSON did not parse (A00 owns that failure)');
    if (!Array.isArray(raw.slots) || !isObj(raw.animations)) {
      return skip('A31_DRAW_ORDER_OFFSETS_RESOLVE', 'the skeleton declares no slots or no animations');
    }
    const slotIndex = new Map<string, number>();
    (raw.slots as unknown[]).forEach((slot, i) => {
      if (isObj(slot) && typeof slot.name === 'string') slotIndex.set(slot.name, i);
    });
    const slotCount = (raw.slots as unknown[]).length;
    let sawATimeline = false;
    for (const [animName, anim] of Object.entries(raw.animations as Json)) {
      if (!isObj(anim) || !Array.isArray(anim.drawOrder)) continue;
      sawATimeline = true;
      const unsafe = checkDrawOrder(fail, animName, anim.drawOrder, slotIndex, slotCount);
      drawOrderIsUnparseable ??= unsafe;
    }
    if (!sawATimeline) return skip('A31_DRAW_ORDER_OFFSETS_RESOLVE', 'no animation carries a drawOrder timeline');
  });

  // --- A32: every event key fires a declared event, in order ----------------
  check('A32_EVENT_KEYS_RESOLVE', () => a32EventKeysResolve(verdicts, rawEventKeys(raw)));

  // --- A34: a constraint timeline aims at a constraint of that type ---------
  check('A34_CONSTRAINT_TIMELINE_TARGETS', () =>
    raw ? a34ConstraintTimelineTargets(verdicts, rawConstraintTargets(raw)) : skip('A34_CONSTRAINT_TIMELINE_TARGETS', 'the skeleton JSON did not parse (A00 owns that failure)'),
  );

  // --- A35: a deform key's run lands inside the attachment it edits ---------
  check('A35_DEFORM_KEYS_FIT_THE_ATTACHMENT', () => {
    if (!raw) return skip('A35_DEFORM_KEYS_FIT_THE_ATTACHMENT', 'the skeleton JSON did not parse (A00 owns that failure)');
    if (!isObj(raw.animations)) return skip('A35_DEFORM_KEYS_FIT_THE_ATTACHMENT', 'the skeleton declares no animations');
    /** skin name -> slot -> attachment, straight off the raw JSON. */
    const skins = new Map<string, Json>();
    for (const skin of Array.isArray(raw.skins) ? (raw.skins as unknown[]) : []) {
      if (isObj(skin) && typeof skin.name === 'string' && isObj(skin.attachments)) {
        skins.set(skin.name, skin.attachments as Json);
      }
    }
    let sawATimeline = false;
    let measured = 0;
    for (const [animName, anim] of Object.entries(raw.animations as Json)) {
      if (!isObj(anim) || !isObj(anim.attachments)) continue;
      for (const [skinName, slotMap] of Object.entries(anim.attachments as Json)) {
        if (!isObj(slotMap)) continue;
        for (const [slotName, attMap] of Object.entries(slotMap)) {
          if (!isObj(attMap)) continue;
          for (const [attName, timelines] of Object.entries(attMap)) {
            if (!isObj(timelines) || !Array.isArray(timelines.deform)) continue;
            sawATimeline = true;
            const at = `animation "${animName}" deform ${skinName}/${slotName}/${attName}`;
            const attachment = isObj(skins.get(skinName)?.[slotName])
              ? ((skins.get(skinName)![slotName] as Json)[attName] as unknown)
              : undefined;
            if (!isObj(attachment)) {
              fail(
                'A35_DEFORM_KEYS_FIT_THE_ATTACHMENT',
                `${at}: skin "${skinName}" has no attachment "${attName}" on slot "${slotName}"; the parser throws ` +
                  '`Timeline attachment not found`',
              );
              continue;
            }
            const length = deformArrayLength(attachment);
            if (length === null) {
              // A linked mesh takes its geometry from another attachment, so the
              // raw file cannot state this one's length. Saying nothing beats
              // inventing a bound: an assertion with a default is how "nothing to
              // measure" becomes a measurement of the wrong thing.
              continue;
            }
            measured++;
            checkDeformKeys(fail, at, timelines.deform, length);
          }
        }
      }
    }
    if (!sawATimeline) return skip('A35_DEFORM_KEYS_FIT_THE_ATTACHMENT', 'no animation carries a deform timeline');
    if (measured === 0) {
      return skip(
        'A35_DEFORM_KEYS_FIT_THE_ATTACHMENT',
        'every deform timeline here keys an attachment whose vertex count the raw file does not state (a linked mesh)',
      );
    }
  });

  // A52 (issue #1407) reads the raw text as A31 and A35 do: the order a weighted
  // run lists its bones in is a fact of the file the Spine editor refuses and
  // spine-core loads, so it runs whether or not the round trip does.
  check('A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER', () => a52WeightedVerticesShareOneBoneOrder(verdicts, raw));

  // --- A: the round trip ----------------------------------------------------
  const roundTrip = check('A00_ROUNDTRIP_PARSE', () => {
    if (drawOrderIsUnparseable !== null) {
      throw new Error(`not attempted — the loader would not return: ${drawOrderIsUnparseable}`);
    }
    try {
      return suppliers.parse(input);
    } catch (err) {
      const wanted = /^Region not found in atlas: (.*) \(attachment: .+\)$/.exec((err as Error).message);
      if (wanted !== null && pathsWithNoRegion.has(wanted[1])) {
        throw new Error(
          'the loader refused the file at the first attachment path this atlas has no region for — ' +
            'A08_REGION_NAMES_MATCH_ATTACHMENTS names it, with the skin, the slot and the placeholder that wanted it',
        );
      }
      throw err;
    }
  });
  const atlas = roundTrip?.atlas ?? null;
  const skeletonData = roundTrip?.data ?? null;

  if (atlas) {
    stats.pages = atlas.pages.length;
    stats.regions = atlas.regions.length;
  }
  if (skeletonData) {
    stats.bones = skeletonData.bones.length;
    stats.slots = skeletonData.slots.length;
    stats.animations = skeletonData.animations.length;
    stats.version = skeletonData.version ?? '(none)';
  }

  // --- A16: version label ---------------------------------------------------
  check('A16_SKELETON_VERSION_4_3', () => {
    const declared = isObj(raw?.skeleton) ? (raw.skeleton as Json).spine : undefined;
    if (typeof declared !== 'string' || spineGeneration(declared) !== SPINE_4_3) {
      fail(
        'A16_SKELETON_VERSION_4_3',
        `skeleton.spine is ${JSON.stringify(declared)}, expected 4.3, 4.3.<patch> or 4.3.<patch>-<suffix>`,
      );
    }
  });

  // --- A01: no legacy top-level constraint arrays ---------------------------
  check('A01_NO_LEGACY_TOPLEVEL_CONSTRAINT_ARRAYS', () => {
    for (const key of TOPLEVEL_CONSTRAINT_ARRAYS) {
      if (raw && key in raw) {
        fail(
          'A01_NO_LEGACY_TOPLEVEL_CONSTRAINT_ARRAYS',
          `top-level "${key}" array present; 4.3 wants it inside "constraints" with type:"${key}"`,
        );
      }
    }
  });

  // --- A02: no bone.transform key ------------------------------------------
  // 4.2 renamed it to `inherit`, and 4.3 kept that spelling; the old key loads
  // and silently falls back to Normal inheritance (case 6b). The key itself is `generation.ts`'s, for
  // A01's reason.
  check('A02_NO_BONE_TRANSFORM_KEY', () => {
    const bones = Array.isArray(raw?.bones) ? (raw.bones as unknown[]) : [];
    for (const bone of bones) {
      if (isObj(bone) && LEGACY_BONE_INHERIT_KEY in bone) {
        fail('A02_NO_BONE_TRANSFORM_KEY', `bone "${String(bone.name)}" uses "transform", the key 4.0 and 4.1 spelled; 4.2 and 4.3 spell it "inherit"`);
      }
    }
  });

  // --- A12: no dark / two-colour tint --------------------------------------
  // Parsed, then ignored by rig-play's DOM mode.
  check('A12_NO_DARK_COLOR', () => a12NoDarkColor(verdicts, rawSkeletonRoster(raw), rawSlotTimelines(raw)));

  // --- A05: curve arrays are 4 numbers per value channel --------------------
  check('A05_CURVE_ARRAY_LENGTH', () => {
    let timelines = 0;
    walkTimelines(raw, (path, kind, name, keys) => {
      timelines++;
      checkCurveKeys(fail, path, kind, name, keys);
    });
    if (timelines === 0) return skip('A05_CURVE_ARRAY_LENGTH', SKIP_NO_TIMELINE);
  });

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
    // `../assertions/bodies/a33.ts` (issue #1025, cut 4c-2).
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
    // The body is `../assertions/bodies/a09.ts` since issue #1025 (cut 4c-3);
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
  // states. The argument and both readings are `../assertions/bodies/a50.ts`.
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
  // The body is `../assertions/bodies/a18.ts` (issue #1060): the model document's clause, which the model side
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

  // --- every assertion leaves a row ----------------------------------------
  const reported = new Set<string>([
    ...passed,
    ...failures.map((f) => f.assertion),
    ...skipped.map((s) => s.assertion),
    ...profileSkipped.map((p) => p.assertion),
  ]);
  for (const name of assertionNames) {
    if (reported.has(name)) continue;
    const kind = ASSERTION_KIND[name];
    if (kind !== 'validity' && !kindRunsUnder(kind, profile)) profileSkipped.push({ assertion: name, kind });
    else if (!roundTrip) skip(name, SKIP_NO_SKELETON);
    else {
      fail(
        name,
        'the assertion left no row: its body was never reached, and the round trip that would explain that ' +
          'succeeded. A guard above returned before the call — find it and make it a SKIP naming what was absent',
      );
    }
  }

  return { failures, passed, skipped, profileSkipped, profile, stats };
}
