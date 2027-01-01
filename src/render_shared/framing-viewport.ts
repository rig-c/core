import {
  extendBox, type FramingBox, FRAMING_FPS, type FramingSets, ONE_SET_AT_A_TIME, rosterBehind,
  slotsOnUnposedBones, UnframeablePoseError, unframeableSentence,
} from './framing.ts';
import { nonFinitePoseOf } from './geometry-export.ts';
import { GeometryError } from './geometry.ts';
import type { Frame, PoseOptions, Viewport } from './pose.ts';
import type { PoseSource, SkinRoster } from './poser.ts';
import { sampleAnimation, sampleSetupPose } from './sampling.ts';
import { poserOf } from './spine.ts';
import { PAD, viewportFor } from './viewport.ts';

/**
 * The viewport a skeleton is framed to: its union box at `FRAMING_FPS`, padded,
 * scaled so the long side is `maxSide` pixels.
 *
 * Measuring the box densely and once makes the framing a property of the SHOT,
 * so every rate of one skeleton lands on the same pixels.
 *
 * `null` means the skeleton posed no vertex at all — nothing to draw. A pose
 * holding a vertex at Infinity or NaN is refused by a `GeometryError` naming the
 * bone or vertex and its value (issue #873), never answered `null`. A pose whose
 * every vertex sits at one point is refused by an `UnframeablePoseError`
 * (`unframeableSentence`, issue #997), never framed at a scale of Infinity.
 *
 * The box is over the slots that POSE (issue #1000): a drawn slot whose bone
 * the skin leaves unposed (`slotsOnUnposedBones`) draws no pixel — both posers
 * put it through the zero matrix — so its vertices at the origin are not part
 * of the shot, and counting them framed every frame of a rig that carries one
 * to a point nothing is drawn at (256x94 where the posed slot alone gives
 * 256x55). When every drawn slot is such a slot there is no posed box at all,
 * and that is #997's refusal, never an empty or invented one.
 *
 * `roster` is the skin roster behind a `Poser` source (`skinRosterOf`) — what
 * says which bones the skin leaves unposed, and lets the refusal name the skins
 * that pose one. Spine data as the source is its own. A bare `Poser` with no
 * roster cannot tell an unposed bone from a posed one, so every drawn slot
 * counts there; every CLI caller passes the roster, so both posers frame alike.
 *
 * ⭐ One animation's frames at a time (issue #1180). The box is a minimum and
 * a maximum per axis, which no order of reading changes, so each animation's
 * frames are read into a box per slot and released before the next animation
 * is sampled; the box over the slots that pose is the union of theirs. Held
 * all at once — every animation at 60 fps — they were the largest single
 * holder of a render's heap: on the production rig whose core-poser render
 * peaked highest, 961 MiB retained at the framing's high-water under the core
 * poser and 293 MiB under spine-core's. `RC42` reads that no animation's
 * frames are read once the next one is sampled; `sets` is a plant's way in.
 */
export function framingViewport(
  source: PoseSource,
  maxSide: number,
  opts?: PoseOptions,
  rosterGiven?: SkinRoster,
  sets: FramingSets = ONE_SET_AT_A_TIME,
): Viewport | null {
  const poser = poserOf(source);
  // The skin belongs here as much as in the frames: the union box is over the
  // attachments that POSE, and two skins fill a slot with art of different sizes
  // in different places. Framing one skin's shot with another skin's box would
  // put the difference between two skins into every measurement taken in it.
  //
  // ⭐ A slot subset is the opposite case, and is taken off (issue #835): what
  // `--slot`/`--hide` leave out still counts toward the box, so a frame with a
  // part hidden lands on the pixel grid of the frame with it and the two overlay.
  // A subset framed to its own extent would move every pixel it kept.
  //
  // A clip is taken off for the same reason (issue #844): what it removes still
  // counts toward the box, so adding or keying a mask moves no pixel it leaves
  // drawn — see `PoseOptions.unclipped`.
  // Neither the bone snapshots nor the geometry export frame anything, and
  // both would be taken at `FRAMING_FPS` for every animation only to be dropped.
  const { slots: _drawn, hidden: _hidden, bones: _bones, geometry: _geometry, ...whole } = opts ?? {};
  const framed: PoseOptions = { ...whole, unclipped: true };
  const sample = (animation: string | null): Frame[] =>
    animation === null ? sampleSetupPose(poser, framed) : sampleAnimation(poser, animation, FRAMING_FPS, framed);
  const animations: Array<string | null> = poser.animations.length === 0 ? [null] : poser.animations.map((a) => a.name);
  // Per slot, in the order a slot first drew: the box over its vertices and whether it drew one. Min and max select, so the
  // union over any grouping of the same vertices is the same four numbers — NaN and the sign of a zero included.
  const bySlot = new Map<string, { box: FramingBox; drew: boolean }>();
  for (const frames of sets(sample, animations)) {
    for (const frame of frames) {
      for (const piece of frame.pieces) {
        let slot = bySlot.get(piece.slot);
        if (slot === undefined) {
          slot = { box: { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }, drew: false };
          bySlot.set(piece.slot, slot);
        }
        if (piece.world.length > 0) slot.drew = true;
        extendBox(slot.box, piece.world);
      }
    }
  }
  // ⚠️ Two different reasons a box is not finite, told apart here and nowhere
  // else (issue #873). A skeleton that posed no vertex at all has nothing to
  // draw, and that is `null`. One that posed a vertex at Infinity or NaN has a
  // drawable attachment in a place no box can hold — so it is refused by the
  // bone or vertex and its value, in the geometry export's own sentence. Before
  // this, the first case's `null` covered both, and a single overflowing bone
  // among finite ones reached neither: its box was finite on one side, and
  // `render` wrote a NaN-by-NaN frame set with exit 0.
  if (![...bySlot.values()].some((slot) => slot.drew)) return null;
  // ⭐ The box is over the slots that pose (issue #1000). A drawn slot on a bone
  // the skin leaves unposed is taken off — it draws no pixel — unless nothing
  // else drew, in which case every slot is kept so the pose reaches #997's
  // refusal below exactly as it did before this: the same inputs, the same
  // sentence, never an empty box framed to something.
  const roster = rosterBehind(source, rosterGiven);
  const offBox = slotsOnUnposedBones(poser.slots, framed.skin, roster);
  const posed = [...bySlot].filter(([name]) => !offBox.has(name));
  const posedOnly = posed.some(([, slot]) => slot.drew);
  const box: FramingBox = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [, slot] of posedOnly ? posed : [...bySlot]) {
    box.minX = Math.min(box.minX, slot.box.minX);
    box.maxX = Math.max(box.maxX, slot.box.maxX);
    box.minY = Math.min(box.minY, slot.box.minY);
    box.maxY = Math.max(box.maxY, slot.box.maxY);
  }
  if (![box.minX, box.minY, box.maxX, box.maxY].every(Number.isFinite)) {
    const found = nonFinitePoseOf(
      poser,
      framed.skin,
      poser.animations.length === 0
        ? [{ animation: null, fps: FRAMING_FPS }]
        : poser.animations.map((a) => ({ animation: a.name, fps: FRAMING_FPS })),
    );
    // Reaching here with nothing found would mean the pieces and the whole
    // attachments disagree about one pose — a defect here, said as one.
    if (found === null) {
      throw new Error(
        `the framing box is not finite (${box.minX}, ${box.minY}, ${box.maxX}, ${box.maxY}) and no bone or ` +
          'vertex of the pose is — the drawn pieces and the attachments were posed differently',
      );
    }
    throw new GeometryError(found);
  }
  // A finite box over one point (issue #997): every drawn slot on a bone the
  // skin leaves unposed, or every vertex collapsed. Framed, it is a scale of
  // Infinity and a frame of NaN by NaN pixels, written as 0x0 with exit 0.
  // Only a box with no extent can be refused, and only then are the frames
  // sampled again to be read whole — by the sentence's one derivation.
  if (box.maxX - box.minX === 0 && box.maxY - box.minY === 0) {
    const whole = animations.map(sample);
    const boxed = posedOnly ? whole.map((frames) => frames.map((frame) => ({ ...frame, pieces: frame.pieces.filter((piece) => !offBox.has(piece.slot)) }))) : whole;
    const unframeable = unframeableSentence(boxed, poser.slots, framed.skin, roster);
    if (unframeable !== null) throw new UnframeablePoseError(unframeable);
  }
  const pad = Math.max(box.maxX - box.minX, box.maxY - box.minY) * PAD;
  return viewportFor(box.minX - pad, box.minY - pad, box.maxX + pad, box.maxY + pad, maxSide);
}
