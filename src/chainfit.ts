/**
 * chainfit — where the parts `pose` cannot see sit, read through the candidate rig.
 *
 * ⭐ This is `pose`'s sibling, not its replacement, and the difference is one
 * input. `pose` is handed a picture and a pile of loose PNGs and nothing else, so
 * it searches each part's full rigid family — two translations, a rotation and a
 * scale — and it is honest about what that costs on a dense figure: a part drawn
 * behind another has the occluder's pixels where its own should be, so its
 * residual rises **at the correct placement**. On a biped in a stance that is the
 * far arm, both thighs, the feet, the fists and whatever the hands hold.
 *
 * chainfit is handed the **candidate rig as well**. That buys two things `pose`
 * structurally cannot have:
 *
 * 1. **Draw order**, so occlusion becomes measurable rather than a caveat. The
 *    parts drawn after a part are exactly what covers it, and the pixels they
 *    cover are EXCLUDED from that part's objective instead of charged to it. A
 *    residual here is over the part's VISIBLE pixels, and `visibleShare` says how
 *    much of the part that was — so a 12%-visible answer carries its uncertainty
 *    in the report rather than in the reader's head.
 * 2. **Hierarchy and attachment geometry**, so the search collapses. A child bone
 *    whose parent is already placed does not have four degrees of freedom: its
 *    pivot is fixed by the rig's own joint offset, so all that is left is the
 *    hinge — one rotation about that pivot — plus a stretch, and only where the
 *    candidate's own timelines say the rig leaves scale free. One degree of
 *    freedom instead of four also kills the duplication `pose` has to report as
 *    ambiguous: two identical limbs are no longer two equal answers when each of
 *    them hangs off a different placed shoulder.
 *
 * 🚫 **Usage phase, so nothing here is a score and no pass bar attaches.** Same
 * framing as `pose`, and for the same reason: this reads a **given condition** —
 * the pose the user handed over — into spec coordinates an agent then states by
 * construction. The residual and `visibleShare` exist so a caller knows how far
 * to trust a placement and where two answers are equally good. The only
 * thresholds in this file are the ones that decide whether to print an answer at
 * all, and every one of them is reported and movable.
 *
 * 🔍 The objective is `src/pose.ts`'s, borrowed rather than rewritten — see the
 * ⭐ note at the head of that file. What this adds is the mask, and the one place
 * a mask can go wrong is worth stating before the code: **the visible set is
 * frozen in the part's own space before the search runs**, at the placement the
 * rig itself predicts. A mask recomputed per candidate placement makes the
 * denominator a free variable, and the cheapest move is then to slide the part
 * until the occluder covers nearly all of it and a handful of agreeing pixels are
 * all that is scored. Frozen, the denominator is a constant and a move can only
 * be paid for by agreeing with the frame.
 *
 * ⬇️ **The walk goes outward from an anchor, which means downward only.** An
 * anchored part fixes its own bone completely — four numbers read off the picture
 * for the four a similarity has — and every descendant then follows from the rig.
 * A bone ABOVE an anchor does not: recovering it would need to know what the link
 * between them did, which is precisely the unknown the anchor does not carry. So a
 * limb with no trusted part on it or above it is refused rather than guessed at
 * from a cousin.
 *
 * ⬆️ **The one exception is the INWARD step, and it is exactly one shape: a bone
 * with two or more anchored descendants.** One anchored descendant carries no
 * information about the link above it, which is the sentence above. TWO of them on
 * different sub-chains carry something else entirely — not the links, but the
 * bone's own placement. A bone's world transform has four numbers; a descendant's
 * PIVOT depends on that bone and on the rig's own offsets and NOT on the
 * descendant's own hinge, so each anchored descendant contributes two equations.
 * Two of them make four, and four equations fix four numbers. That is the whole
 * geometry, and `solveFromDescendants` is the whole solver.
 *
 * ⚠️ Which means the inward step reaches exactly one kind of bone: **one that
 * branches.** A bone with a single child sub-chain can never be determined however
 * good the anchor below it is — that is `no-bracket`, refused by name. Measured on
 * the 2026-09-03 spineboy candidate, `torso` is the only bone in the rig that
 * branches, and it is the bone the run recorded 30 `no-anchor` frames for.
 *
 * 🚫 And a determination is NOT a measurement of the bone it places. Its evidence
 * lives on the anchors, so the numbers that price it are `disagreementPx`,
 * `redundancy` and `leverPx` — not the bone's own `residual`. The visibility floor
 * still refuses an inward placement nothing in the frame can confirm, for the same
 * reason it refuses an anchor: the floor is about what the picture can check, not
 * about how the number was arrived at.
 *
 * Coordinates are the frame's own — **frame pixels, y down, origin top-left** —
 * exactly as in a `pose` report, so the two are readable side by side. The one
 * addition is `hingeDeg` and `localRotationDeg`, which are **Spine** degrees
 * (CCW, y up) because they are timeline values: what a `rotate` key would carry.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { Plate, readPlate } from '../tools/plate.ts';
import { levelOf, materialPlate, readBackground, roundTo } from './pose.ts';
import type { SpineBone, SpineRegionAttachment, SpineSkeletonJson } from './types.ts';
import {
  ChainFitError, type ChainFitOptions, type ChainFitReport, DEFAULT_HINGE_MAX, DEFAULT_HINGE_MIN,
} from './chainfit/contract.ts';
import { requireFiniteFields } from './chainfit/finite.ts';
import type { AttachmentGeometry, DrawnSlot, Rig } from './chainfit/geometry.ts';
import { loadParts, resolveSkeletonPath, selectAnchors } from './chainfit/inputs.ts';
import { seedWalk } from './chainfit/inward.ts';
import { formatLines } from './chainfit/lines.ts';
import { searchSettings } from './chainfit/options.ts';
import { fitChains } from './chainfit/outward.ts';
import { assembleChainFitReport } from './chainfit/report.ts';
import { INWARD_MIN_DETERMINANTS } from './chainfit/similarity.ts';
import { hingeLadder, hingeSweep } from './chainfit/sweep.ts';
import { OCCLUDER_ALPHA } from './chainfit/visibility.ts';
import {
  HINGE_STEP, hingeLadderStep, hingeWalkPhrase, searchHingeClause, STRETCH_STEPS,
} from './chainfit/search.ts';

export * from './chainfit/contract.ts';
export {
  hingeLadder, HINGE_STEP, hingeLadderStep, hingeWalkPhrase, INWARD_MIN_DETERMINANTS, OCCLUDER_ALPHA,
  searchHingeClause, STRETCH_STEPS,
};

// ---------------------------------------------------------------------------
// the candidate, as much of it as a chain fit needs
// ---------------------------------------------------------------------------

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Read the skeleton file, or refuse by name. */
function readSkeleton(path: string): SpineSkeletonJson {
  if (!existsSync(path)) throw new ChainFitError(`no skeleton at ${path}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new ChainFitError(`cannot parse ${path} as JSON: ${(err as Error).message}`);
  }
  if (!isPlainObject(parsed)) {
    throw new ChainFitError(`${path} is not Spine skeleton data — expected a JSON object`);
  }
  const skel = parsed as unknown as SpineSkeletonJson;
  if (!Array.isArray(skel.bones) || !Array.isArray(skel.slots) || !Array.isArray(skel.skins)) {
    throw new ChainFitError(
      `${path} is not Spine skeleton data — a chain fit needs its bones, its slots in draw order and its skins`,
    );
  }
  const seenBones = new Map<string, number>();
  for (const [i, bone] of skel.bones.entries()) {
    if (bone === null) throw new ChainFitError(`${path} bones[${i}] is null; expected a bone object`);
    if (!isPlainObject(bone)) {
      throw new ChainFitError(
        `${path} bones[${i}] is ${Array.isArray(bone) ? 'array' : typeof bone}; expected a bone object`,
      );
    }
    if (typeof bone.name !== 'string' || bone.name.length === 0) {
      throw new ChainFitError(`${path} bones[${i}].name is ${JSON.stringify(bone.name)}; expected a bone name`);
    }
    const prior = seenBones.get(bone.name);
    if (prior !== undefined) {
      throw new ChainFitError(
        `${path} bones[${i}].name "${bone.name}" duplicates bones[${prior}]; expected unique bone names`,
      );
    }
    seenBones.set(bone.name, i);
  }
  for (const [i, slot] of skel.slots.entries()) {
    if (!isPlainObject(slot)) {
      throw new ChainFitError(`${path} slots[${i}] is ${slot === null ? 'null' : typeof slot}; expected a slot object`);
    }
    if (typeof slot.name !== 'string' || typeof slot.bone !== 'string') {
      throw new ChainFitError(`${path} slots[${i}] must carry string name and bone fields`);
    }
  }
  for (const [i, skin] of skel.skins.entries()) {
    if (!isPlainObject(skin)) {
      throw new ChainFitError(`${path} skins[${i}] is ${skin === null ? 'null' : typeof skin}; expected a skin object`);
    }
    if (typeof skin.name !== 'string') {
      throw new ChainFitError(`${path} skins[${i}].name is ${JSON.stringify(skin.name)}; expected a skin name`);
    }
  }
  if (skel.constraints !== undefined && !Array.isArray(skel.constraints)) {
    throw new ChainFitError(`${path} constraints is not an array; expected an array when present`);
  }
  if (skel.animations !== undefined && !isPlainObject(skel.animations)) {
    throw new ChainFitError(`${path} animations is not an object; expected an animation map when present`);
  }
  return skel;
}

/**
 * The bones a chain fit cannot compose through, by name and reason.
 *
 * ⚠️ Refused rather than approximated, and propagated down the tree: shear, a
 * non-uniform scale and every `inherit` mode but `normal` all make the world
 * transform something other than the similarity every placement in this file is.
 * Approximating one would put a plausible number on a part whose geometry this
 * instrument does not model — the same failure as searching a window that does not
 * contain the truth, which does not refuse either, it just answers wrongly.
 */
function unsupportedBones(bones: SpineBone[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const bone of bones) {
    requireFiniteFields(`bone "${bone.name}"`, bone, ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY']);
    const inherited = bone.parent === undefined ? undefined : out.get(bone.parent);
    if (inherited !== undefined) {
      out.set(bone.name, `its parent "${bone.parent}" is unsupported (${inherited})`);
      continue;
    }
    const sx = bone.scaleX ?? 1;
    const sy = bone.scaleY ?? 1;
    const shearX = bone.shearX ?? 0;
    const shearY = bone.shearY ?? 0;
    if (shearX !== 0 || shearY !== 0) {
      out.set(bone.name, `it shears (shearX ${shearX}, shearY ${shearY}), which is not a similarity`);
    } else if (sx !== sy) {
      out.set(bone.name, `its setup scale is non-uniform (scaleX ${sx}, scaleY ${sy}), which is not a similarity`);
    } else if (sx <= 0) {
      out.set(bone.name, `its setup scale is ${sx}; a mirrored or zero-scale bone has no rigid placement`);
    } else if (bone.inherit !== undefined && bone.inherit !== 'normal') {
      out.set(bone.name, `it inherits "${bone.inherit}" rather than "normal", so its world transform is not the chain's`);
    }
  }
  return out;
}

/** The region attachment for one slot's setup attachment, and the image it names. */
function resolveAttachment(
  skel: SpineSkeletonJson,
  slot: string,
  attachment: string,
): { geometry: AttachmentGeometry; image: string } | { unsupported: string } | null {
  for (const skin of skel.skins) {
    const slots = skin.attachments;
    if (slots == null || !Object.hasOwn(slots, slot)) continue;
    const attachments = slots[slot];
    if (attachments == null || !Object.hasOwn(attachments, attachment)) continue;
    const raw: unknown = attachments[attachment];
    if (!isPlainObject(raw)) {
      throw new ChainFitError(
        `slot "${slot}" attachment "${attachment}" is ${raw === null ? 'null' : typeof raw}; expected an attachment object`,
      );
    }
    // A region attachment is the one member of the union with no `type`, which is
    // also how the parser reads it, so this is the format's own discriminator
    // rather than a convention chosen here.
    const kind: string = typeof raw.type === 'string' ? raw.type : 'region';
    if (kind !== 'region') {
      return {
        unsupported: `attachment "${attachment}" is a ${kind}, and only a region attachment has a rigid placement`,
      };
    }
    const region = raw as unknown as SpineRegionAttachment;
    requireFiniteFields(`slot "${slot}" attachment "${attachment}"`, region, [
      'x', 'y', 'rotation', 'scaleX', 'scaleY', 'width', 'height',
    ]);
    const scaleX = region.scaleX ?? 1;
    const scaleY = region.scaleY ?? 1;
    if (scaleX !== scaleY) {
      return { unsupported: `attachment "${attachment}" scales non-uniformly (scaleX ${scaleX}, scaleY ${scaleY})` };
    }
    if (scaleX <= 0) {
      return { unsupported: `attachment "${attachment}" has scaleX ${scaleX}; a mirrored region has no rigid placement` };
    }
    const width = region.width ?? 0;
    const height = region.height ?? 0;
    if (width <= 0 || height <= 0) {
      return { unsupported: `attachment "${attachment}" declares width ${width} and height ${height}` };
    }
    return {
      geometry: {
        x: region.x ?? 0,
        y: region.y ?? 0,
        rotation: region.rotation ?? 0,
        scaleX,
        scaleY,
        width,
        height,
      },
      image: typeof region.path === 'string' && region.path.length > 0 ? region.path : attachment,
    };
  }
  return null;
}

/** Which local properties the candidate's own animations key, per bone. */
function keyedProperties(skel: SpineSkeletonJson): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const [animName, animation] of Object.entries(skel.animations ?? {})) {
    if (!isPlainObject(animation)) {
      throw new ChainFitError(`animation "${animName}" is not an object; expected an animation object`);
    }
    const bones = animation.bones;
    if (bones === undefined) continue;
    if (!isPlainObject(bones)) {
      throw new ChainFitError(`animation "${animName}".bones is not an object; expected a bone timeline map`);
    }
    for (const [bone, timelines] of Object.entries(bones)) {
      if (!isPlainObject(timelines)) {
        throw new ChainFitError(
          `animation "${animName}".bones["${bone}"] is not an object; expected a timeline map`,
        );
      }
      const set = out.get(bone) ?? new Set<string>();
      for (const name of Object.keys(timelines)) set.add(name);
      out.set(bone, set);
    }
  }
  return out;
}

export function estimateChainFit(options: ChainFitOptions): ChainFitReport {
  const skeletonPath = resolveSkeletonPath(options.candidatePath);
  const framePath = resolve(options.framePath);
  const imagesDir = resolve(options.imagesDir);
  if (!existsSync(framePath)) throw new ChainFitError(`no pose frame at ${framePath}`);
  if (!existsSync(imagesDir) || !statSync(imagesDir).isDirectory()) {
    throw new ChainFitError(`${imagesDir} is not a directory — --images takes the directory the part PNGs are in`);
  }
  if (options.anchorPath !== undefined && (options.scale !== undefined || options.rotation !== undefined)) {
    throw new ChainFitError(
      '--scale and --rotation size the internal anchor pass, and --anchor means there is no internal pass; ' +
        'give those two to `rigc pose` when you make the report instead',
    );
  }
  let frame: Plate;
  try {
    frame = readPlate(framePath);
  } catch (err) {
    throw new ChainFitError(`cannot read the pose frame ${framePath}: ${(err as Error).message}`);
  }

  const skel = readSkeleton(skeletonPath);
  const bones = new Map<string, SpineBone>(skel.bones.map((b) => [b.name, b]));
  const boneOrder = skel.bones.map((b) => b.name);
  const unsupported = unsupportedBones(skel.bones);
  const keyed = keyedProperties(skel);

  const rig: Rig = { bones, boneOrder, unsupported, keyed };
  const settings = searchSettings(options);
  const { stretchRatio, stretchEverywhere, minVisible, maxResidual, passes, minLeverPx, criterion } = settings;
  const { minDeg: hingeMin, maxDeg: hingeMax } = options.hinge ?? {
    minDeg: DEFAULT_HINGE_MIN, maxDeg: DEFAULT_HINGE_MAX,
  };
  const hinges = hingeLadder(hingeMin, hingeMax);
  // One derivation of the step, read off the ladder the run walks: the report's
  // `search.hinge`, every part's `window` and every part's note all take it
  // from here, and none of them from `HINGE_STEP`, which only caps it.
  const hingeStep = hingeLadderStep(hinges);

  // --- what the candidate draws, in its own order --------------------------
  const drawn: DrawnSlot[] = [];
  const undrawn: string[] = [];
  const blockedSlots: { slot: string; why: string }[] = [];
  for (const slot of skel.slots) {
    if (slot.attachment === undefined) {
      undrawn.push(slot.name);
      continue;
    }
    const resolved = resolveAttachment(skel, slot.name, slot.attachment);
    if (resolved === null) {
      undrawn.push(slot.name);
      continue;
    }
    if ('unsupported' in resolved) {
      blockedSlots.push({ slot: slot.name, why: resolved.unsupported });
      continue;
    }
    drawn.push({
      slot: slot.name,
      bone: slot.bone,
      attachment: slot.attachment,
      image: resolved.image,
      geometry: resolved.geometry,
    });
  }
  if (drawn.length === 0) {
    throw new ChainFitError(
      `${skeletonPath} poses no region attachment in its setup pose — a chain fit places region attachments, and ` +
        'this candidate has none to place',
    );
  }

  const states = loadParts(drawn, imagesDir, rig);

  // --- the frame, as the objective reads it --------------------------------
  const background = readBackground(frame);
  const material = materialPlate(frame, background);
  background.materialShare = roundTo(material.share, 4);
  const level = levelOf(material.plate, 1);

  const anchors = selectAnchors(states, options, imagesDir, framePath, criterion);
  const walk = seedWalk(rig, states, anchors, stretchEverywhere, minLeverPx);
  const sweep = hingeSweep(hingeMin, hingeMax, hinges);
  const shareAtFit = fitChains(rig, states, anchors, walk, frame, level, material.plate, sweep, settings);

  return assembleChainFitReport({
    skeletonPath,
    skinNames: skel.skins.map((s) => s.name),
    boneCount: skel.bones.length,
    slotCount: skel.slots.length,
    drawOrder: drawn.map((d) => d.slot),
    undrawn,
    blockedSlots,
    hasDrawOrder: Object.values(skel.animations ?? {}).some((a) => Array.isArray(a.drawOrder) && a.drawOrder.length > 0),
    constraints: skel.constraints ?? [],
    imagesDir,
    framePath,
    frame,
    background,
    options,
    rig,
    states,
    anchors,
    walk,
    shareAtFit,
    level,
    material: material.plate,
    hinge: { minDeg: hingeMin, maxDeg: hingeMax, stepDeg: hingeStep, steps: hinges.length },
    stretchRatio,
    stretchEverywhere,
    minVisible,
    maxResidual,
    passes,
    minLeverPx,
    criterion,
  });
}

export function chainFitLines(report: ChainFitReport): string[] {
  return formatLines(report, searchHingeClause(report.search.hinge));
}
