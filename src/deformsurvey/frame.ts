import type { SurveyMesh } from '../deformstructure.ts';
import { areaBand, stretchSingularValues, triangleAreas } from '../areaband.ts';
import { CoreInputError } from '../core/index.ts';
import { hypot2 } from '../numeric.ts';
import type { DeformExtreme, DeformReversal, DeformKeyDraw, DeformReach, DeformDial, DeformFrameMeasure, SurveyPose } from './types.ts';

/** One posed time, measured — and the two world arrays it was measured from. */
export interface PosedFrame {
  time: number;
  posed: SurveyPose;
  /** The mesh as the runtime deformed it there. */
  deformed: Float32Array;
  /** The same bones with the deform cleared. The denominator, by construction 1.000. */
  plain: Float32Array;
  /** `triangleAreas(plain)`, kept so the span scan does not take it a second time. */
  plainAreas: number[];
  measure: DeformFrameMeasure;
}

// A finite key can overflow when the poser stores world coordinates in
// Float32. An infinite band would count every triangle as degenerate.
// areaBand already visits every coordinate, so locate the bad one only on failure.
export function refuseNonfiniteBand(
  mesh: SurveyMesh, time: number, band: number, plain: Float32Array,
  deformed: Float32Array, other?: Float32Array,
): never {
  const where = `mesh "${mesh.name}" at ${time}s`;
  for (const [kind, world] of [['plain', plain], ['deformed', deformed], ['span end', other]] as const) {
    if (!world) continue;
    const i = world.findIndex(value => !Number.isFinite(value));
    if (i >= 0) throw new CoreInputError(`${where} has non-finite ${kind} coordinate ${i}: ${world[i]}`);
  }
  throw new CoreInputError(`${where} has non-finite area band ${band}`);
}

/**
 * Everything this file says about one attachment at whatever time a skeleton is
 * already posed at.
 *
 * ⚠️ It **clears the slot's deform array** to take the plain side, so the
 * skeleton it is handed is spent for any purpose that wanted the runtime's own
 * deform back. The span scan in `spans.ts` relies on that: it writes its own arrays into
 * the emptied slot to evaluate the two keys' geometry at one pose.
 */
export function measurePosed(
  posed: SurveyPose,
  time: number,
  slotIndex: number,
  attachment: SurveyMesh,
  triangles: ArrayLike<number>,
  reach: DeformReach,
  dial: DeformDial | null,
): PosedFrame {
  const count = attachment.worldVerticesLength;
  // Read BEFORE the deform is cleared below, and off the same posed skeleton:
  // what the slot shows here and at what alpha is the other half of what this
  // frame does (issue #401).
  const draw = drawOfKey(posed, slotIndex, attachment);
  const deformed = posed.deformed(slotIndex, attachment);
  // The same bones, with the deform taken away. `computeWorldVertices` reads the
  // array off the slot, so emptying it is the whole control.
  const plain = posed.plain(slotIndex, attachment);

  const before = triangleAreas(plain, triangles);
  const after = triangleAreas(deformed, triangles);
  const band = areaBand(before, plain, deformed);
  // DM02 and DM12 deliberately record the runtime's NaNs when the slot shows
  // a different, smaller mesh. Only reachable keys showing this mesh enter A39.
  if (!Number.isFinite(band) && draw.blank === null && draw.showsThisMesh && !dial?.unreachable) {
    refuseNonfiniteBand(attachment, time, band, plain, deformed);
  }

  let moved = 0;
  let maxDisplacement = 0;
  let maxDisplacementVertex = -1;
  for (let v = 0; v * 2 + 1 < count; v++) {
    const dx = deformed[v * 2] - plain[v * 2];
    const dy = deformed[v * 2 + 1] - plain[v * 2 + 1];
    if (dx === 0 && dy === 0) continue;
    moved++;
    const distance = hypot2(dx, dy);
    if (distance > maxDisplacement) {
      maxDisplacement = distance;
      maxDisplacementVertex = v;
    }
  }

  const reversed: DeformReversal[] = [];
  let collapsed = 0;
  let degenerate = 0;
  let areaRatioMin: DeformExtreme | null = null;
  let areaRatioMax: DeformExtreme | null = null;
  let stretchMax: DeformExtreme | null = null;
  let stretchMin: DeformExtreme | null = null;
  for (let t = 0; t < before.length; t++) {
    // A triangle with no area at the cleared pose has no winding to keep and no
    // map to take singular values of.
    if (Math.abs(before[t]) <= band) {
      degenerate++;
      continue;
    }
    const ratio = after[t] / before[t];
    if (areaRatioMin === null || ratio < areaRatioMin.value) areaRatioMin = { triangle: t, value: ratio };
    if (areaRatioMax === null || ratio > areaRatioMax.value) areaRatioMax = { triangle: t, value: ratio };
    const stretch = stretchSingularValues(plain, deformed, triangles, t);
    if (stretch !== null) {
      if (stretchMax === null || stretch.max > stretchMax.value) stretchMax = { triangle: t, value: stretch.max };
      if (stretchMin === null || stretch.min < stretchMin.value) stretchMin = { triangle: t, value: stretch.min };
    }
    // A triangle the key collapses ONTO zero has been pinched rather than turned
    // over — a real idiom, counted and never a bar. Its ratio and its stretch are
    // kept above, because a triangle crushed to nothing IS the worst compression
    // on that key and hiding it would flatter the report.
    if (Math.abs(after[t]) <= band) {
      collapsed++;
      continue;
    }
    if (Math.sign(before[t]) !== Math.sign(after[t])) {
      reversed.push({
        triangle: t,
        ids: [triangles[t * 3], triangles[t * 3 + 1], triangles[t * 3 + 2]],
        before: before[t],
        after: after[t],
      });
    }
  }
  return {
    time,
    posed,
    deformed,
    plain,
    plainAreas: before,
    measure: {
      vertices: count / 2,
      moved,
      maxDisplacement,
      maxDisplacementVertex,
      triangles: before.length,
      reversed,
      collapsed,
      degenerate,
      areaRatioMin,
      areaRatioMax,
      stretchMax,
      stretchMin,
      band,
      draw,
      reach,
      dial,
    },
  };
}

/**
 * Whether this key's mesh draws any pixels at this key's own time, and if not,
 * the sentence that says why (issue #401).
 *
 * ## The two ways a key draws nothing, and the one bar
 *
 * - **The slot shows something else** — or nothing. The runtime then applies no
 *   deform to the slot at all, so the mesh is neither on screen nor deformed.
 * - **The slot's alpha is exactly 0.** Every blend mode the format has multiplies
 *   the source by that alpha, so no channel of the destination moves.
 *
 * 🚨 **Exactly 0.** Not "small", not "below a floor". At 0.5 a reversed triangle
 * is visible at half strength and A39 goes on refusing it, with the alpha in the
 * message.
 *
 * ⚠️ **A deform reaches more than its own slot.** `Attachment.timelineSlots` (4.3)
 * lists the other slots a deform timeline is applied to, and spine-core applies
 * it to every one of them. So a mesh the timeline's own slot has swapped away may
 * still be drawn — and folded — in another slot, and the exemption is refused
 * unless NONE of the slots the deform reaches draws it. rigc emits no
 * `timelineSlots` of its own, so on a rigc-compiled skeleton the list is empty
 * and this loop runs zero times; it is here because a foreign skeleton reaching
 * `explain` is exactly where a silent false green would be unnoticeable.
 *
 * 🚨 **Every sentence here is about ONE skin — the one the skeleton is wearing**
 * (issue #583), which `under` names off `Skeleton.skin` rather than off whatever
 * the caller believes it set. That matters most in the loop below: a slot the
 * deform reaches through `timelineSlots` carries a LINKED mesh, a separate
 * attachment object that lives in a skin of its own, and `setSkin` dresses the
 * whole skeleton at once — so a linked copy whose skin is not the one worn here
 * resolves to nothing and `shownAt` reports alpha 0 for it, exactly as the
 * runtime would with that same skin on.
 *
 * ⛔ Not a reason to pose the key again under each of those other skins. Which
 * skin is worn is the consumer's, and a measurement taken under a skin the
 * timeline is not keyed on would be rigc composing a scene to make its own gate
 * green. What it must not do is leave the reader guessing which dress the
 * verdict was taken in, so the skin is in the sentence.
 */
function drawOfKey(posed: SurveyPose, slotIndex: number, attachment: SurveyMesh): DeformKeyDraw {
  const own = posed.shownAt(slotIndex, attachment);
  const under = posed.under();
  const draw = { shown: own.shown, showsThisMesh: own.showsThisMesh, alpha: own.alpha, under };
  // 🔒 On the "shows something else" branch ONLY, because that is the one branch
  // the skin decides: what a slot shows is resolved through the worn skin and
  // then `defaultSkin`, while an alpha is read off the pose and has no skin in
  // it. Before #583 the pose wore no skin at all, so a mesh in a named skin was
  // reported as a slot showing nothing — a true sentence about a pose nobody
  // would ever play, read as a claim about the rig. A clause on every branch
  // would be noise on the branch it cannot explain.
  const dress = under === null ? ', with no skin worn' : `, with skin "${under}" worn`;
  for (const other of attachment.timelineSlots) {
    if (other === slotIndex) continue;
    const there = posed.shownAt(other, attachment);
    if (there.alpha > 0) {
      // Drawn somewhere the deform reaches, so there is nothing to exempt — and
      // the geometry above was measured on a slot that is not the one drawing
      // it, which the report says out loud rather than passing over.
      return { ...draw, blank: null };
    }
  }
  if (!own.showsThisMesh) {
    const instead = own.shown === null ? 'no attachment at all' : `attachment "${own.shown}"`;
    return {
      ...draw,
      blank:
        `the slot shows ${instead} at this time${dress}, not this mesh, so the runtime applies no deform to it ` +
        'here and draws none of it',
    };
  }
  if (own.alpha === 0) {
    return {
      ...draw,
      blank:
        `the slot's alpha is exactly 0 at this time (slot ${own.slotAlpha.toFixed(4)} x attachment ` +
        `${own.attachmentAlpha.toFixed(4)}), so this key draws no pixels`,
    };
  }
  return { ...draw, blank: null };
}
