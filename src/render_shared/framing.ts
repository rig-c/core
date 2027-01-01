import { unionBounds } from './bounds.ts';
import { GeometryError } from './geometry.ts';
import type { Frame } from './pose.ts';
import type { PoseSource, SkinRoster } from './poser.ts';
import { isPoser, skinRosterOf } from './spine.ts';

/** The rate the framing box is measured at, whatever `--fps` writes frames at. */
export const FRAMING_FPS = 60;

/**
 * A pose that drew vertices and cannot be framed, because every one of them sits
 * at one point (issue #997) — refused by the slots that drew, the bone each hangs
 * from and, where those bones are unposed, the skins that would pose them.
 *
 * A `GeometryError`, because it is the same family as the non-finite pose of
 * #873: a picture that has no size is as unwritable as a vertex at Infinity. It
 * is a class of its own because the reader's next step is different — there the
 * rig posed a number no picture can hold, here the invocation posed the rig under
 * a skin that leaves every drawn bone without a world transform, and `--skin` is
 * usually the whole fix — so `cli.ts` exits 2 on it, as it does on the other
 * framing refusal, *nothing to draw*.
 *
 * Before it the framing answered a viewport over the one point: `maxSide / 0` is
 * Infinity, `0 · Infinity` is NaN, and `render` wrote a 0×0 frame set with exit
 * 0, its summary saying `NaNxNaNpx` and `frames.json` a viewport of width 0 and
 * scale `null`.
 */
export class UnframeablePoseError extends GeometryError {}

/** The roster behind a pose source: its own when it is Spine data, else the one the caller passed. */
export function rosterBehind(source: PoseSource, roster: SkinRoster | undefined): SkinRoster | undefined {
  return isPoser(source) ? roster : skinRosterOf(source);
}

/**
 * ⭐ **The one derivation of "a drawn slot on an unposed bone"** (issues #997,
 * #1000): the names of the slots of `slots` whose bone `roster` says `skin`
 * leaves unposed — inactive itself, or below an inactive bone. Both posers draw
 * such a slot through the zero matrix, so it draws no pixel and every vertex of
 * it sits at the origin. `framingViewport` takes these slots off the box
 * (#1000) and `unframeableSentence` refuses a pose that drew nothing else
 * (#997), from this one set.
 *
 * Empty without a roster: a bare `Poser` carries no skin structure, and what
 * cannot be read is not guessed — every slot then counts, as it did before.
 */
export function slotsOnUnposedBones(
  slots: ReadonlyArray<{ name: string; bone: string }>,
  skin: string | undefined,
  roster: SkinRoster | undefined,
): Set<string> {
  if (roster === undefined) return new Set();
  const unposed = roster.unposedUnder(skin);
  return new Set(slots.filter((slot) => unposed.has(slot.bone)).map((slot) => slot.name));
}

/** How many drawn slots a refusal names before it says how many more there are. */
const UNFRAMEABLE_NAMED = 3;

/**
 * ⭐ **The one derivation of the unframeable sentence** (issue #997): `null`
 * when the vertices of `frameSets` span a box with extent, and otherwise the
 * sentence `UnframeablePoseError` carries. `framingViewport` and `check` both
 * reach it, so `render`, `render --geometry`, `check` and a library caller
 * refuse one rig in the same words.
 *
 * Two sentences, told apart by what the reader must change:
 *
 * - **every drawn slot hangs from a bone the skin leaves unposed** — inactive
 *   itself or below an inactive bone (`unposedBones`). Both posers draw such a
 *   slot through the zero matrix, so every vertex lands on the origin. Each
 *   bone is named with the skins that pose it, read off the runtime's own
 *   `active` flag under each skin rather than restating Spine's rule here.
 * - otherwise **every drawn vertex sits at one point** — the bones posed, and
 *   collapsed their attachments (a world scale of 0 does).
 *
 * `roster` is the skin structure of the Spine file the poser poses
 * (`skinRosterOf`), which is what says whether a bone is unposed
 * (`slotsOnUnposedBones`, the set the framing box leaves out) and which skins
 * pose it. Without it the first sentence cannot be told from the second, and
 * the second is what is said.
 *
 * Distinct from *nothing to draw*: that is a skeleton that posed no vertex at
 * all, and its fix is art; this one posed vertices, and they have no place.
 */
export function unframeableSentence(
  frameSets: ReadonlyArray<readonly Frame[]>,
  slots: ReadonlyArray<{ name: string; bone: string }>,
  skin: string | undefined,
  roster: SkinRoster | undefined,
): string | null {
  const box = unionBounds(frameSets.map((frames) => [...frames]));
  if (![box.minX, box.minY, box.maxX, box.maxY].every(Number.isFinite)) return null;
  if (box.maxX - box.minX !== 0 || box.maxY - box.minY !== 0) return null;
  const drew = new Set<string>();
  for (const frames of frameSets) {
    for (const frame of frames) for (const piece of frame.pieces) if (piece.world.length > 0) drew.add(piece.slot);
  }
  // Declaration order, so the sentence does not depend on which frame drew first.
  const drawn = slots.filter((slot) => drew.has(slot.name));
  const under = skin === undefined ? 'under no skin' : `under skin ${JSON.stringify(skin)}`;
  const counted = `${drawn.length} drawn slot${drawn.length === 1 ? '' : 's'}`;
  const more = drawn.length > UNFRAMEABLE_NAMED ? `; and ${drawn.length - UNFRAMEABLE_NAMED} more` : '';
  const named = (describe: (slot: { name: string; bone: string }) => string): string =>
    drawn.slice(0, UNFRAMEABLE_NAMED).map(describe).join('; ') + more;
  if (roster !== undefined) {
    const offBox = slotsOnUnposedBones(slots, skin, roster);
    if (drawn.length > 0 && drawn.every((slot) => offBox.has(slot.name))) {
      const bySkin = roster.skins.map((name) => ({ name, unposed: roster.unposedUnder(name) }));
      const posers = (bone: string): string => {
        const names = bySkin.filter((k) => !k.unposed.has(bone)).map((k) => JSON.stringify(k.name));
        if (names.length === 0) return 'which no skin poses';
        return `which skin${names.length === 1 ? '' : 's'} ${names.join(', ')} pose${names.length === 1 ? 's' : ''}`;
      };
      return (
        `${under}, every drawn slot hangs from a bone that skin leaves unposed — ${counted}: ` +
        named((slot) => `slot ${JSON.stringify(slot.name)} on bone ${JSON.stringify(slot.bone)}, ${posers(slot.bone)}`) +
        ' — so no drawn vertex has a world transform and the frame would be 0x0: pose it under a skin that poses ' +
        'those bones (`--skin`), or name the bones in the skin it is posed under'
      );
    }
  }
  return (
    `${under}, every drawn vertex sits at the one point (${box.minX}, ${box.minY}) — ${counted}: ` +
    named((slot) => `slot ${JSON.stringify(slot.name)} on bone ${JSON.stringify(slot.bone)}`) +
    ' — so the posed box has no extent and the frame would be 0x0: the bones those slots hang from collapse ' +
    'every vertex onto it (a world scale of 0 does)'
  );
}

/** A box being widened over vertices: `minX`…`maxY`, empty at ±Infinity. */
export interface FramingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** `box` widened over the `[x, y, …]` pairs of `world` — `unionBounds`'s arithmetic, in its order of reading. */
export function extendBox(box: FramingBox, world: ArrayLike<number>): void {
  for (let i = 0; i < world.length; i += 2) {
    box.minX = Math.min(box.minX, world[i]);
    box.maxX = Math.max(box.maxX, world[i]);
    box.minY = Math.min(box.minY, world[i + 1]);
    box.maxY = Math.max(box.maxY, world[i + 1]);
  }
}

/**
 * How `framingViewport` is handed its frame sets: `sample` called for each of
 * `animations` (`null` the setup pose of a skeleton with none), the sets
 * yielded in that order. The framing reads each set whole before it asks for
 * the next.
 */
export type FramingSets = (sample: (animation: string | null) => Frame[], animations: ReadonlyArray<string | null>) => Iterable<Frame[]>;

/** Each set sampled only when the framing asks for it, so the one before it is no longer held (issue #1180). */
export const ONE_SET_AT_A_TIME: FramingSets = function* (sample, animations) {
  for (const animation of animations) yield sample(animation);
};
