import { basename, dirname } from 'node:path';
import type { RGBA } from '../../tools/plate.ts';
import { BACKGROUND, FRAMES_SIDECAR, PROTOCOL_FPS, type FrameSet } from '../render_shared.ts';
import { BACKGROUND_TOLERANCE } from '../framing.ts';
import { CheckError } from './error.ts';
import { checkGrid, selectedSets } from './inputs.ts';
import type { CheckOptions } from './options.ts';
import { edgeLevelOf, TRANSLUCENT_NAMED, type TranslucentFrame, referenceContentBoxes } from './prepare.ts';
import { locateFrames, framesOnDisk, readPlateFrom } from './reference.ts';
import type { Framing, PreparedSet } from './types.ts';

export function wholeFrames(options: CheckOptions) {
  const located = locateFrames(options.framesDir);
  // A frame set `render --slot`/`--hide` wrote is a picture of PART of a rig
  // (issue #835), and it is refused before anything is posed. The clause is the
  // skin mismatch's below, one step stronger: there two skins are two pictures
  // of one rig, here the reference is not a picture of a whole rig at all, so a
  // whole candidate compared against it would print a real figure about art the
  // reference leaves out. No flag makes that comparable — a warning would still
  // print the figure — so there is no remedy here but the reference's own.
  const subsetKey = located.sidecar?.slots !== undefined ? 'slots' : located.sidecar?.hidden !== undefined ? 'hidden' : null;
  if (subsetKey !== null) {
    const recorded = located.sidecar?.[subsetKey];
    throw new CheckError(
      `--frames ${options.framesDir} records a slot subset (${subsetKey}: ${
        Array.isArray(recorded) ? recorded.join(', ') : JSON.stringify(recorded)
      }) in ${FRAMES_SIDECAR}; a partial render is not a reference set — render the reference without --slot/--hide`,
    );
  }
  return located;
}

export function readFrames(
  options: CheckOptions,
  located: ReturnType<typeof locateFrames>,
  hasAnimations: boolean,
  notes: string[],
) {
  let background: RGBA;
  let sets: FrameSet[];
  let pixelWidth: number;
  let pixelHeight: number;
  let referenceViewport: Framing | null = null;

  if (located.sidecar) {
    const s = located.sidecar;
    sets = selectedSets(s.sets, located.only);
    checkGrid(s);
    background = s.background;
    pixelWidth = s.viewport.pixelWidth;
    pixelHeight = s.viewport.pixelHeight;
    referenceViewport = { ...s.viewport };
    if (options.fps !== undefined && sets.some((set) => set.fps !== options.fps)) {
      throw new CheckError(
        `--fps ${options.fps} disagrees with ${FRAMES_SIDECAR}, which records ` +
          `${[...new Set(sets.map((set) => set.fps))].join(', ')} fps. The frames' own rate is the one they were ` +
          'rendered at; drop --fps, or point --frames at the set you meant',
      );
    }
  } else {
    // No sidecar: the pixel grid comes from the frames themselves, the rate from
    // --fps, and the background from this build's default — and the report says
    // so rather than letting a default look like a measurement.
    const dir = basename(located.root);
    const parent = dirname(located.root);
    const disk = framesOnDisk(parent, dir);
    if (disk.length === 0) throw new CheckError(`no f####.png frames in ${located.root}`);
    const first = readPlateFrom(located.root, disk[0].file);
    pixelWidth = first.width;
    pixelHeight = first.height;
    background = BACKGROUND;
    const fps = options.fps ?? PROTOCOL_FPS;
    const animation = dir.replace(/@\d+(\.\d+)?fps$/, '');
    sets = [
      {
        dir,
        animation: hasAnimations ? animation : null,
        fps,
        sampled: disk[disk.length - 1].index + 1,
        written: disk.length,
        stride: 1,
        duration: disk[disk.length - 1].index / fps,
      },
    ];
    // Two sources write a set like this, and they need opposite advice (issue
    // #842): a rigc render older than the sidecar is fixed by rendering it again,
    // while a foreign player's frames predate nothing and no rigc tool renders
    // their source — what they need is the three things the sidecar would have
    // said, supplied by whoever made them.
    notes.push(
      `no ${FRAMES_SIDECAR} at ${located.root} or beside it. The rate is ` +
        `--fps ${fps}${options.fps === undefined ? ' (the protocol default, not a measurement of these frames)' : ''} ` +
        `and the background is this build's default, ${BACKGROUND.join(', ')}; neither is read from the frames. ` +
        'A set with no sidecar is one of two things. A rigc render older than the sidecar: re-render it with ' +
        '`rigc render` (bench/render_reference.ts for an editor export) and both become facts about the frames. ' +
        `A foreign source — a Live2D, Unity or video player: render it onto an opaque background of ` +
        `${BACKGROUND.join(', ')}, pass --fps at the rate it was rendered, and name the directory after the ` +
        'candidate animation it shows, or pass --as <that animation>.',
    );
    // The set root is the animation directory itself here, so reads resolve
    // against its parent the way a sidecar layout does.
    located = { root: parent, sidecar: null, only: [dir] };
  }

  if (sets.length === 0) throw new CheckError(`no frame set to compare in ${options.framesDir}`);

  // --- the skin the frames were rendered under, against the one asked for ----
  //
  // ⭐ The asymmetry is the honest part (issue #571). A sidecar that RECORDS a
  // skin is a claim, and a claim that disagrees is refused by name; a sidecar
  // that records none is making no claim at all — it either set no skin or was
  // written before the field existed, and those are the same bytes — so the run
  // proceeds and says out loud that nothing checked it. Inventing a refusal out
  // of an absent field would refuse every frame set in this repository.
  const referenceSkin = located.sidecar?.skin ?? null;
  if (referenceSkin !== null && referenceSkin !== options.skin) {
    throw new CheckError(
      `${FRAMES_SIDECAR} records that these frames were rendered under skin ${JSON.stringify(referenceSkin)}, and ` +
        `this run poses the candidate ${
          options.skin === undefined
            ? 'under no skin at all (the default skin alone)'
            : `under skin ${JSON.stringify(options.skin)}`
        }. Two skins are two different pictures of one rig, so the comparison would be a number about the ` +
        `difference between them. Pass --skin ${JSON.stringify(referenceSkin)}, or render the reference frames ` +
        `${options.skin === undefined ? 'with no --skin' : `with --skin ${JSON.stringify(options.skin)}`}.`,
    );
  }
  // A frame set drawn under `render --environment` (issue #1416) is a picture of the rig in a world `check` does not
  // pose: it poses the candidate under the runtime's own wind and gravity, so the score would be a number about the
  // difference between two worlds. Refused by name, as a subset is, rather than scored.
  const referenceEnvironment = located.sidecar?.environment;
  if (referenceEnvironment !== undefined) {
    throw new CheckError(
      `${FRAMES_SIDECAR} records that these frames were rendered under an environment schedule (\`rigc render ` +
        `--environment\`, ${Array.isArray(referenceEnvironment) ? referenceEnvironment.length : 0} step(s)), and check poses the candidate ` +
        "under none — the runtime's own wind [1, 0] and gravity [0, 1] — so the comparison would be a number about the " +
        'difference between two worlds. Render the reference frames without --environment.',
    );
  }
  if (located.sidecar?.physicsMode === 'off') {
    throw new CheckError('frames.json records physicsMode off, while check poses the candidate with physics on. Render the reference with --physics on.');
  }
  // A frame set drawn after a pre-roll (`render --preroll`, issue #1684) shows the physics warm; check poses the
  // candidate from rest, so the score would be a number about the difference between a warm loop and a cold one.
  const searchedPreroll = sets.find((set) => set.preroll !== undefined);
  if (searchedPreroll !== undefined) {
    throw new CheckError(`${FRAMES_SIDECAR} records that ${JSON.stringify(searchedPreroll.dir)} was rendered after ${searchedPreroll.preroll} warm-up loop(s) selected by --loop-seam-bar. Render the reference from rest.`);
  }
  const referencePreroll = located.sidecar?.preroll;
  if (referencePreroll !== undefined) {
    throw new CheckError(
      `${FRAMES_SIDECAR} records that these frames were rendered after a pre-roll (\`rigc render --preroll ${String(referencePreroll)}\`: ` +
        'that many loops walked on a looping track before the loop recorded, the physics carried), and check poses the candidate ' +
        'from rest — so the comparison would be a number about the difference between a warm loop and a cold one. ' +
        'Render the reference frames without --preroll.',
    );
  }
  if (referenceSkin === null && options.skin !== undefined) {
    notes.push(
      `the candidate is posed under skin ${JSON.stringify(options.skin)} and the reference frames record no skin ` +
        `at all, so nothing here could check that they are the same picture. A frame set rendered by \`rigc ` +
        `render --skin\` since #571 carries the name in ${FRAMES_SIDECAR} and this run would have compared it.`,
    );
  }
  return { root: located.root, sidecar: located.sidecar !== null, sets, background, pixelWidth, pixelHeight, referenceViewport, referenceSkin };
}

export type ReferenceFrames = ReturnType<typeof readFrames>;

export function measureFrames(
  options: CheckOptions,
  { root, sidecar, background, pixelWidth, pixelHeight }: ReferenceFrames,
  prepared: PreparedSet[],
  notes: string[],
) {
  const pairs = prepared.flatMap((p) => p.pairs);
  if (pairs.length === 0) {
    notes.push('no reference frame has a candidate frame at the same index — nothing below was measured');
  }

  // One edge level for both sides, read off the reference frames — see
  // `EDGE_FRACTION`. A handful of frames is enough: the level is a property of the
  // palette, not of a pose, and reading every frame twice to learn it is waste.
  const level = pairs.length === 0 ? BACKGROUND_TOLERANCE : edgeLevelOf(root, pairs, background);
  // Without a sidecar the background is an assumption, and it is an assumption
  // about a COLOUR: the box and the union alpha are found against it with alpha
  // unread. So a reference that is not opaque is refused rather than scored
  // (issue #842). Measured on gallery/look's `turn` with its background made
  // transparent and the candidate pinned by --viewport to the box the frames were
  // drawn in — where the same set over the assumed grey reads MAE 0.00 exactly —
  // it read 32.90 on every one of the 24 frames, which is the transparent area's
  // share of the frame times its distance from the grey: a figure about the
  // background, not the rig, and no framing moves it. A frame set WITH a sidecar
  // is `render`'s, which composites onto the colour it records, so it is not asked.
  const translucent: TranslucentFrame[] | null = sidecar ? null : [];
  const referenceBoxes =
    pairs.length === 0
      ? []
      : referenceContentBoxes(root, pairs, background, level, pixelWidth, pixelHeight, translucent);
  if (translucent !== null && translucent.length > 0) {
    const first = translucent[0];
    const shown = translucent.slice(0, TRANSLUCENT_NAMED).map((t) => basename(t.file));
    throw new CheckError(
      `--frames ${options.framesDir} has no ${FRAMES_SIDECAR}, and ${translucent.length} of its ${pairs.length} ` +
        `compared reference frame(s) are not opaque (${shown.join(', ')}${
          translucent.length > shown.length ? `, and ${translucent.length - shown.length} more` : ''
        }): ${basename(first.file)} has alpha ${first.alpha} at (${first.x}, ${first.y}), where every pixel must ` +
        `be 255. Without a sidecar the frames are read against the background colour ${BACKGROUND.join(', ')} ` +
        'with alpha unread, so a pixel that is not opaque counts by its colour bytes alone: a transparent ' +
        'background counts as drawn and puts the figure over the whole frame, a number about the transparent ' +
        'area and not the rig, which --viewport does not change. Render the frames onto an opaque background of ' +
        `${BACKGROUND.join(', ')}.`,
    );
  }
  return { level, referenceBoxes };
}
