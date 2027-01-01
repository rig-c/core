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
import { basename, join, resolve } from 'node:path';
import { Plate, readPlate } from '../tools/plate.ts';
import {
  AMBIGUITY_ABSOLUTE, AMBIGUITY_RELATIVE, estimatePose, levelOf, materialPlate, type PoseReport, readBackground, roundTo,
} from './pose.ts';
import type { SpineBone, SpineRegionAttachment, SpineSkeletonJson } from './types.ts';
import { type Anchors, chooseAnchors, validateAnchorReport } from './chainfit/anchors.ts';
import { reportCaveats } from './chainfit/caveats.ts';
import {
  AMBIGUITY_HINGE_DEG, CHAINFIT_SPEC, ChainFitError, type ChainFitOptions, type ChainFitPlacement, type ChainFitReport,
  DEFAULT_HINGE_MAX, DEFAULT_HINGE_MIN,
} from './chainfit/contract.ts';
import { finishPart } from './chainfit/finish.ts';
import type { AttachmentGeometry, DrawnSlot, Rig } from './chainfit/geometry.ts';
import { seedWalk } from './chainfit/inward.ts';
import { formatLines } from './chainfit/lines.ts';
import type { Sweep } from './chainfit/objective.ts';
import { searchSettings } from './chainfit/options.ts';
import { fitChains } from './chainfit/outward.ts';
import { initialPart, type PartState, withPartImage } from './chainfit/parts.ts';
import { INWARD_MIN_DETERMINANTS } from './chainfit/similarity.ts';
import { OCCLUDER_ALPHA } from './chainfit/visibility.ts';
import {
  HINGE_STEP, type HingeCandidate, hingeLadder as ladder, hingeLadderStep, hingeMinima, hingeWalkPhrase,
  searchHingeClause, STRETCH_STEPS, stretchLadder,
} from './chainfit/search.ts';

export * from './chainfit/contract.ts';
export { INWARD_MIN_DETERMINANTS, OCCLUDER_ALPHA, HINGE_STEP, STRETCH_STEPS, hingeLadderStep, hingeWalkPhrase, searchHingeClause };

/** The public ladder and the fit accept the same windows, including a single pinned angle. */
export function hingeLadder(minDeg: number, maxDeg: number): number[] {
  const span = maxDeg - minDeg;
  if (!Number.isFinite(minDeg) || !Number.isFinite(maxDeg) || span < 0 || span > 360) {
    throw new ChainFitError(
      `hinge window [${minDeg}, ${maxDeg}]: expected finite endpoints with 0 <= max - min <= 360 degrees`,
    );
  }
  // A positive interval below the ladder's step-count tolerance still has two endpoints.
  if (span > 0 && span / HINGE_STEP <= 1e-9) return [minDeg, maxDeg];
  return ladder(minDeg, maxDeg);
}

/** Basins each stretch rung sends to the polish, and how many survive to it in all. */
const MINIMA_PER_RUNG = 6;
const POLISH_CANDIDATES = 12;

// search.ts reads the public report type from this entry. Keep that dependency
// here, and give the fitter a sweep over the exact rungs the report describes.
function hingeSweep(min: number, max: number, hinges: number[]): Sweep {
  const wraps = max - min >= 360 - 1e-9;
  return {
    min, max, wraps, stepCeiling: HINGE_STEP,
    seeds(bounds, score) {
      const seeds: HingeCandidate[] = [];
      for (const stretch of stretchLadder(bounds)) {
        const rung = hinges.map((hingeDeg) => ({ hingeDeg, stretch, residual: score(hingeDeg, stretch) }));
        seeds.push(...hingeMinima(rung, wraps).slice(0, MINIMA_PER_RUNG));
      }
      return seeds.sort((a, b) => a.residual - b.residual).slice(0, POLISH_CANDIDATES);
    },
  };
}

// ---------------------------------------------------------------------------
// the candidate, as much of it as a chain fit needs
// ---------------------------------------------------------------------------

/** A directory or a `skeleton.json` path, the way every other command takes a candidate. */
function resolveSkeletonPath(target: string): string {
  const abs = resolve(target);
  if (!existsSync(abs)) throw new ChainFitError(`nothing at ${abs}`);
  if (statSync(abs).isDirectory()) return join(abs, 'skeleton.json');
  if (!abs.endsWith('.json')) throw new ChainFitError(`${abs} is neither a directory nor a .json skeleton`);
  return abs;
}

// JSON.parse accepts exponents such as 1e999. Only an omitted field can take a setup default.
function requireFiniteFields<T extends object>(where: string, source: T, fields: readonly (keyof T)[]): void {
  for (const field of fields) {
    const value = source[field];
    if (value !== undefined && !Number.isFinite(value)) {
      throw new ChainFitError(`${where}.${String(field)} is ${String(value)}; expected a finite number`);
    }
  }
}

function requireFinitePlacement(where: string, placement: ChainFitPlacement): void {
  for (const [field, value] of Object.entries(placement)) {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new ChainFitError(`${where}.${field} is ${value}; expected a finite number`);
    }
  }
  requireFiniteFields(`${where}.bbox`, placement.bbox, ['x', 'y', 'width', 'height']);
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
  const skel = parsed as SpineSkeletonJson;
  if (!Array.isArray(skel?.bones) || !Array.isArray(skel?.slots) || !Array.isArray(skel?.skins)) {
    throw new ChainFitError(
      `${path} is not Spine skeleton data — a chain fit needs its bones, its slots in draw order and its skins`,
    );
  }
  for (const [i, bone] of skel.bones.entries()) {
    if (bone === null) throw new ChainFitError(`${path} bones[${i}] is null; expected a bone object`);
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
    const raw = attachments[attachment];
    // A region attachment is the one member of the union with no `type`, which is
    // also how the parser reads it, so this is the format's own discriminator
    // rather than a convention chosen here.
    const kind: string = 'type' in raw ? raw.type : 'region';
    if (kind !== 'region') {
      return {
        unsupported: `attachment "${attachment}" is a ${kind}, and only a region attachment has a rigid placement`,
      };
    }
    const region = raw as SpineRegionAttachment;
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
  for (const animation of Object.values(skel.animations ?? {})) {
    for (const [bone, timelines] of Object.entries(animation.bones ?? {})) {
      const set = out.get(bone) ?? new Set<string>();
      for (const name of Object.keys(timelines)) set.add(name);
      out.set(bone, set);
    }
  }
  return out;
}

/** A part PNG, or the reason it is not one. */
function loadPart(path: string, cache: Map<string, Plate | null>): Plate | string {
  if (cache.has(path)) {
    const held = cache.get(path) ?? null;
    return held === null ? `cannot read ${path}` : held;
  }
  if (!existsSync(path)) {
    cache.set(path, null);
    return `${path} is not there — --images must hold one PNG per attachment image name the candidate uses`;
  }
  try {
    const plate = readPlate(path);
    cache.set(path, plate);
    return plate;
  } catch (err) {
    cache.set(path, null);
    return `cannot decode ${path}: ${(err as Error).message}`;
  }
}

function loadParts(drawn: DrawnSlot[], imagesDir: string, rig: Rig): PartState[] {
  const plateCache = new Map<string, Plate | null>();
  return drawn.map((slot) => {
    const path = join(imagesDir, `${slot.image}.png`);
    const state = initialPart(slot, path, rig);
    // Unsupported slots never read or populate the image cache.
    return state.blocked === null ? withPartImage(state, loadPart(path, plateCache)) : state;
  });
}

function readAnchorFile(path: string): PoseReport {
  if (!existsSync(path)) throw new ChainFitError(`no anchor report at ${path}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new ChainFitError(`cannot parse the anchor report ${path} as JSON: ${(err as Error).message}`);
  }
  return validateAnchorReport(path, parsed);
}

function selectAnchors(
  states: PartState[], options: ChainFitOptions, imagesDir: string, framePath: string,
  criterion: { maxResidual: number; maxUnexplained: number },
): Anchors {
  const anchorSource: 'pose' | 'file' = options.anchorPath === undefined ? 'pose' : 'file';
  const partPaths = [...new Set(states.filter((s) => s.plate !== null).map((s) => s.path))].sort();
  const anchorReport =
    options.anchorPath === undefined
      ? // ⭐ The internal anchor pass IS `pose`, over exactly the parts this
        // candidate draws — not a second estimator with the same job. `--anchor`
        // is the same call made earlier and saved.
        estimatePose({ imagesDir, framePath, parts: partPaths, scale: options.scale, rotation: options.rotation })
      : readAnchorFile(options.anchorPath);
  return chooseAnchors(states, anchorSource, anchorReport, criterion);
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

  // --- the report ----------------------------------------------------------
  const determined = boneOrder.filter((name) => walk.inwardBones.has(name));
  const report: ChainFitReport = {
    spec: CHAINFIT_SPEC,
    space:
      'frame pixels, y down, origin top-left. (x, y) is where the part image\'s own centre lands; rotationDeg is ' +
      'screen degrees, positive clockwise; scale is frame pixels per part pixel. Reconstruct a part pixel p as ' +
      'centre + scale * R(rotationDeg) * (p - (width/2, height/2)) — the same contract a rigc-pose report ' +
      'carries. hingeDeg and localRotationDeg are SPINE degrees (CCW, y up) instead, because they are timeline ' +
      'values: what a rotate key would carry. src/transform.ts converts between the two (screenToSpineDegrees, ' +
      'cropToSpineY).',
    candidate: {
      skeleton: skeletonPath,
      skins: skel.skins.map((s) => s.name),
      bones: skel.bones.length,
      slots: skel.slots.length,
      drawn: drawn.length,
      drawOrder: drawn.map((d) => d.slot),
    },
    images: imagesDir,
    frame: { path: framePath, width: frame.width, height: frame.height, background },
    anchor: {
      source: anchors.anchorSource,
      path: options.anchorPath === undefined ? null : resolve(options.anchorPath),
      criterion: { ...criterion, requireUnambiguous: true },
      anchored: [...anchors.anchorForBone.values()].map((a) => basename(a.state.path)).sort(),
    },
    inward: {
      determined,
      criterion: {
        minDeterminants: INWARD_MIN_DETERMINANTS,
        minLeverPx,
        determinantsMustBeAnchored: true,
      },
    },
    search: {
      hinge: { minDeg: hingeMin, maxDeg: hingeMax, stepDeg: hingeStep, steps: hinges.length },
      stretch: {
        ratio: stretchRatio,
        steps: STRETCH_STEPS,
        freeFrom: stretchEverywhere
          ? 'every bone, because --stretch was named'
          : "the candidate's own bone `scale` timelines",
      },
      minVisible,
      maxResidual,
      ambiguity: { absolute: AMBIGUITY_ABSOLUTE, relative: AMBIGUITY_RELATIVE, hingeDeg: AMBIGUITY_HINGE_DEG },
      passes,
      occluderAlpha: OCCLUDER_ALPHA,
    },
    caveats: reportCaveats({
      undrawn, blockedSlots, states, determined,
      hasDrawOrder: Object.values(skel.animations ?? {}).some((a) => Array.isArray(a.drawOrder) && a.drawOrder.length > 0),
      constraints: skel.constraints ?? [],
    }),
    parts: [],
  };

  const ctx = {
    ...rig, ...walk, ...anchors, shareAtFit, level, material: material.plate,
    hinge: report.search.hinge, walkPhrase: hingeWalkPhrase(hingeStep),
    stretchRatio, minVisible, maxResidual,
  };
  for (const state of states) {
    const part = finishPart(state, ctx);
    const where = `slot "${part.slot}"`;
    if (part.placement !== null) requireFinitePlacement(`${where} placement`, part.placement);
    for (const [i, alternate] of part.alternates.entries()) {
      requireFinitePlacement(`${where} alternates[${i}]`, alternate);
    }
    report.parts.push(part);
  }
  return report;
}

export function chainFitLines(report: ChainFitReport): string[] {
  return formatLines(report, searchHingeClause(report.search.hinge));
}
