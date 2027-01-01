import { LEGACY_BONE_INHERIT_KEY, spineGeneration, TOPLEVEL_CONSTRAINT_ARRAYS, type SpineGeneration } from '../../generation.ts';
import { walkTimelines } from '../../timelines.ts';
import { isObj, type Json } from '../../assertions/values.ts';
import { deformArrayLength } from '../attachments.ts';
import { rawSkeletonRoster, rawSlotTimelines, rawEventKeys } from '../raw-facts.ts';
import { a08RegionNamesMatchAttachments } from '../../assertions/bodies/a08.ts';
import { a12NoDarkColor } from '../../assertions/bodies/a12.ts';
import { a32EventKeysResolve } from '../../assertions/bodies/a32.ts';
import { SKIP_NO_ATLAS_PAGE, SKIP_NO_TIMELINE } from '../../assertions/reasons.ts';
import { a34ConstraintTimelineTargets } from '../../assertions/bodies/a34.ts';
import { a52WeightedVerticesShareOneBoneOrder } from '../../assertions/bodies/a52.ts';
import { atlasShapeFindings } from '../atlas-shape.ts';
import { checkDrawOrder, checkDeformKeys, checkCurveKeys } from '../timeline-checks.ts';
import type { VerdictHarness } from '../../assertions/harness.ts';
import type { Suppliers, ValidateInput } from './contracts.ts';

/**
 * The generation `A16` demands, which is the whole of what that assertion is
 * about: the MAJOR.MINOR pair.
 *
 * ⭐ **The reading itself moved to [`generation.ts`](../../generation.ts)** with issue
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

export function runRawChecks(input: ValidateInput, suppliers: Suppliers, harness: VerdictHarness) {
  const { spineRegionJoins, rawConstraintTargets } = suppliers;
  const { fail, skip, check, verdicts, stats } = harness;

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
            const slots = skins.get(skinName);
            const entries = slots && Object.hasOwn(slots, slotName) ? slots[slotName] : undefined;
            const attachment = isObj(entries) && Object.hasOwn(entries, attName) ? entries[attName] : undefined;
            if (!isObj(attachment)) {
              measured++; // A missing target is a finding, never a linked-mesh SKIP.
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

  return { raw, roundTrip };
}
