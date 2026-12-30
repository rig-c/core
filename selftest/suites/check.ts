import { checkExtremes } from '../support/check-extremes.ts';
import { stageFieldsOf, withoutStageBox } from '../support/skeleton-probes.ts';
import { buildRootFor } from '../support/build-roots.ts';
import { floorProbes } from '../support/floor-probes.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { ROOT } from '../support/root.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { threadedModel, validate } from '../support/supplier-journal.ts';
import { galleryExampleNames } from '../support/omission-builds.ts';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { TextureAtlas } from '@esotericsoftware/spine-core';
import {
  assertFrameReadable,
  checkAgainstFrames,
  CheckError,
  checkLines,
  CheckPlates,
  COMPARISON_FIELD,
  driftBound,
  EXTENT_SPREAD_REACH,
  framesToList,
  OVERDRAW_RATIO,
  sheetGeometry,
  SUBPIXEL_CLAMP,
  type AnimationCheck,
  type ChainCheck,
  type CheckReport,
  type FrameCheck,
  type FramingHow,
  type FramingSource,
  type SlotTrack,
} from '../../src/check.ts';
import { paneLabels, pictureLayout, slotRows, writeCheckPictures } from '../../src/checkpics.ts';
import { compile } from '../../src/compile.ts';
import {
  BACKGROUND,
  fill,
  FRAMES_SIDECAR,
  posableFromText,
  PROTOCOL_FPS,
  renderFrame,
  sampleAnimation,
  SHEET_COLUMNS,
  SHEET_FILE,
  SHEET_GAP,
  substituteTexture,
  textureSubstitutionFromText,
  viewportOfSize,
  type FramesSidecar,
} from '../../src/render.ts';
import { Plate, readPlate, type RGBA } from '../../tools/plate.ts';
import { IDENTITY_EXAMPLE, IDENTITY_FPS, buildIdentityExample, renderOwnFrames } from '../support/check-identity-probes.ts';
import { type ClipProbe, writeClipProbe } from '../support/clip-preview-probes.ts';

// ---------------------------------------------------------------------------
// `rigc check` — the instrument for the thing the gate cannot see
// ---------------------------------------------------------------------------
//
// The validator has no opinion about whether an animation is the RIGHT
// animation: three honest ladder runs produced zero FAILs between them, and one
// of them shipped a build with every easing reversed and came back green. `check`
// is what closes that, so it needs the same discipline as every other measure
// here — a positive control that says "right rig, nothing to report", and a
// negative control that makes it fire.
//
// The pair below is deliberately the same rig twice. `bench/transcriptions/` is a
// mechanical transcription of rung 3's export, so it scores 1.000 structurally;
// reversing its key times leaves the structure untouched — same timelines, same
// key count, same duration — and changes only what the shot LOOKS like. A tool
// that can tell those two apart is measuring motion and not structure, and that
// is the whole claim.
//
// ⚠️ The faithful control is not zero, and the reason is worth knowing before
// reading its threshold. The reference frames were rendered from the example's
// own packed atlas page, which ships at `scale: 0.5` — half resolution — while a
// rigc rig is compiled from the loose full-size PNGs beside it. Identical
// skeleton data, different pixels. The geometry agreement is exact to well under
// a pixel, which is what the drift threshold asserts; the residual colour
// difference is the resampling and nothing else.

/** Transparent columns C03 adds to each side of every plate. */
const FRAMING_PAD = 20;
/** How far C03 lets a number move before the framing is calling it a difference. */
const FRAMING_TOLERANCE = 0.1;
/** The whole-rig scale C04 asks the framing report to name. */
const FRAMING_SCALE = 1.02;
/** How far C05 lets the automatic framing differ from pinning the same box by hand. */
const DECLARED_MAE_TOLERANCE = 0.01;
/** The whole-rig translation C06 asks `check` to refuse the declared box for. */
const FRAMING_MOVE = 300;
/**
 * The ONE-shot translation C07 offsets `light` by, in the rig's own units (~71 px).
 *
 * ⚠️ Its job is to be **big enough that a shared framing cannot absorb it**, and
 * that bar moved when the declared box gained its extent-spread tolerance (issue
 * #194): at the old 300 units the pooled probe now asks for a 9.64 px correction
 * against an 11.74 px reach and takes `frames.json`'s own box, which is the right
 * answer — 65 of the 86 pooled frames land there — and leaves the untouched shot
 * reading its own baseline under BOTH scopes, so the control could no longer tell
 * a report that does not move from one that cannot. At 600 the pooled correction
 * is 21.71 px, past the reach, the shared framing is a fit again, and the
 * untouched shot reads 133.45 there against 6.42 on its own box.
 */
const SHOT_OFFSET = 600;
/** How far C07 lets the untouched shot's MAE move when another shot is offset. */
const SCOPE_TOLERANCE = 0.01;
/** How far C07 needs a SHARED framing to move it, for the per-shot claim to mean anything. */
const SCOPE_MOVE = 10;
/** How far past its own art C08 scales the one sprite it bloats. */
const OVERDRAW_SCALE = 8;
/** How faint C08 leaves that sprite — the defect's shape is large AND mostly transparent. */
const OVERDRAW_ALPHA = 0.1;
/** How far C09 lets a faithful transcription's two MAE figures differ. */
const DENOMINATOR_TOLERANCE = 0.05;
/** How far C10 moves ONE of the fixture's two chains, in the rig's own units (~25 px). */
const CHAIN_OFFSET = 150;
/** How many times the offset chain's own per-pixel error must beat the untouched one's, in C10. */
const CHAIN_BLAME_RATIO = 5;
/** How far apart C10 lets the same two chains sit when NOTHING is offset. */
const CHAIN_AGREE_RATIO = 1.5;
/** How far the offset chain's worst drift must travel for C10 to call it named. */
const CHAIN_OFFSET_DRIFT = 10;
/** The drift every chain of a faithful transcription must stay under, in frame pixels (C10, C11). */
const CHAIN_FLOOR_DRIFT = 1;
/** How far above its set's own reference-denominator MAE C11 lets any one chain sit. */
const CHAIN_FLOOR_RATIO = 1.25;
/** The share C11 lets a faithful build leave unattributed to any chain. */
const CHAIN_UNATTRIBUTED_TOLERANCE = 0.01;
/**
 * How far C12 displaces ONE part of the fixture, in the rig's own units (~1 px).
 *
 * Small on purpose. What C12 needs is a silhouette that DIFFERS — which is what
 * pulls the best fit of two extents away from the best alignment of two pictures
 * — and not a candidate that is grossly wrong: a monster fixture would make the
 * pass fire for reasons that have nothing to do with the floor being measured.
 */
const REFINE_PART_OFFSET = 20;
/** How far C13 pins the box off the frames' own, in frame pixels. */
const REFINE_PIN_PIXELS = 2;
/**
 * How far C16 displaces ONE part, in the rig's own units (~7 px).
 *
 * Chosen to land in the **extent-spread** regime and measured there: at the
 * declared box this fixture's fit asks for 6.79 / 5.48 px against reaches of
 * 11.74 / 6.20, and leaves 1.43 / 2.12 px rms that no similarity can absorb. Its
 * negatives are C04 (a rig at 2 % different units: 0.20–0.27 px rms, refused) and
 * C06 (a rig 300 units away: past the reach, refused) — see `EXTENT_SPREAD_REACH`.
 */
const SPREAD_PART_OFFSET = 60;
/** How far C16 lets the extent-spread box differ from pinning the same box by hand. */
const SPREAD_MAE_TOLERANCE = 0.01;
/** Transparent border C17's repacked atlas trims off each part before rotating it. */
const REPACK_GAP = 4;
/**
 * How far C17 lets a rotated, trimmed REPACK of the same texels move the picture.
 *
 * A whole MAE point, against a measured 0.46 on the long thin part and 0.08 on the
 * square one — which is bilinear resampling of a turned texel grid and nothing
 * else. Read it beside `REPACK_GEOMETRY_MOVE`: the same atlas down the old path
 * moves the same figures by 234, so the two legs of this control are three orders
 * of magnitude apart and the threshold between them is not delicate.
 */
const REPACK_FLOOR = 1;
/** How far C17 needs the old `--atlas` path to move it, for the claim to mean anything. */
const REPACK_GEOMETRY_MOVE = 10;
/** How exactly C18's decomposition has to obey its own triangle bound, in MAE points. */
const FLOOR_BOUND_TOLERANCE = 1e-9;
/** How much of the ladder's MAE C18 needs the `scale: 0.5` pack to account for. */
const FLOOR_SHARE = 0.5;
/** How exactly re-measuring at the refined box must reproduce the search's figure. */
const REFINE_REPORT_TOLERANCE = 0.01;
/** Which rung-3 set C14 and C15 rebuild as a stills-plus-sheet frame set. */
const SHEET_SET = 'heavy';
/** The long side of one tile in that fixture's sheet, in pixels. */
const SHEET_FIXTURE_TILE = 64;
/** The rule between its tiles, and the colour its frame numbers are burned in. */
const SHEET_FIXTURE_RULE: RGBA = [176, 176, 176, 255];
const SHEET_FIXTURE_LABEL: RGBA = [96, 96, 96, 255];
/** How far C14's mutant pushes the middle of the shot, in the rig's own units. */
const SHEET_BUMP = 300;
/** The floor a faithful candidate must read on the sheet it was rendered into. */
const SHEET_FLOOR_MAE = 1;
/** How far C14 lets the two committed stills move when only the middle is wrong. */
const SHEET_STILLS_TOLERANCE = 0.01;
/** ...and how much worse the sheet has to read for the hole to count as closed. */
const SHEET_LOUD_MAE = 10;
/** The width C15 adds to a sheet so its dimensions are not a grid of these tiles. */
const SHEET_STRAY_COLUMN = 1;

const CHECK_TRANSCRIPTION = resolve(ROOT, 'bench/transcriptions/3-timing-and-spacing');
const CHECK_FRAMES = resolve(ROOT, 'bench/reference/3-timing-and-spacing');
const CHECK_IMAGES = resolve(ROOT, 'examples/3-timing-and-spacing/images');

/**
 * The candidate's own art, repacked onto ONE page **rotated 90° and trimmed** —
 * the atlas shape issue #199 is about.
 *
 * ## Why this fixture is self-checking
 *
 * It carries **the same texels** as the candidate's own pages: every part is
 * cropped to its opaque bounds, turned a quarter turn and laid into a single page
 * with a gap between the parts. So a *texture-only* substitution against it must
 * change the picture by almost nothing — same drawing, same resolution, different
 * place on a different page — and that is what C17 asserts. Nothing has to be
 * believed about the packing arithmetic: if a byte of it is wrong the picture
 * moves and the control fires.
 *
 * ## Why `rotate: 270` and not 90
 *
 * Because that is rung 7's own packing, and because it is the case the old recipe
 * gets **wrong**: `RegionAttachment.computeUVs` implements the rotated corner
 * assignment for `degrees === 90` and for nothing else, and `TextureAtlas` only
 * transposes a rotated region's page rectangle at 90 too. So a region attachment
 * loaded against a 270-packed, non-square region samples the wrong sub-rectangle
 * of the page altogether — which is what makes C17's negative leg loud, and what
 * sent rung 7's `--atlas` figures the wrong way.
 *
 * The mapping is derived from `MeshAttachment.computeUVs`, which is the routine
 * `substituteTexture` goes through and the only one in `spine-core` that
 * implements all four rotations. At 270 it maps the drawing's `(s, t)` to
 * `u = x − offsetY + (1 − t)·originalHeight` and `v = y − offsetX + s·originalWidth`;
 * inverting that on texel centres puts art pixel `(ax, ay)` of the trimmed
 * rectangle at page pixel `(height − 1 − ay, ax)` inside a rectangle that is
 * `height` wide and `width` tall. `bounds` stays in the drawing's own orientation,
 * which is what the format records.
 */
function repackRotatedTrimmed(atlasText: string, atlasDir: string): { atlasText: string; atlasDir: string } {
  const atlas = new TextureAtlas(atlasText);
  const parts = atlas.regions.map((region) => {
    const page = readPlate(join(atlasDir, region.page.name));
    // The opaque bounds of the region's own rectangle. rigc packs one untrimmed,
    // unrotated part per page, so the rectangle is the whole page here — the scan
    // is over the art itself and its result is the trim this repack records.
    let left = page.width;
    let top = page.height;
    let right = -1;
    let bottom = -1;
    for (let y = 0; y < page.height; y++) {
      for (let x = 0; x < page.width; x++) {
        if (page.get(x, y)[3] === 0) continue;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
    if (right < left || bottom < top) throw new Error(`selftest: region "${region.name}" is all transparent`);
    return {
      name: region.name.trim(),
      page,
      left,
      top,
      width: right - left + 1,
      height: bottom - top + 1,
    };
  });

  // One column of rotated rectangles: each is `height x width` on the page.
  const pageWidth = Math.max(...parts.map((p) => p.height)) + REPACK_GAP * 2;
  const pageHeight = parts.reduce((sum, p) => sum + p.width + REPACK_GAP, REPACK_GAP);
  const packed = new Plate(pageWidth, pageHeight);
  const lines: string[] = ['repacked.png', `\tsize: ${pageWidth}, ${pageHeight}`, '\tfilter: Linear, Linear'];
  let at = REPACK_GAP;
  for (const part of parts) {
    for (let ay = 0; ay < part.height; ay++) {
      for (let ax = 0; ax < part.width; ax++) {
        packed.set(REPACK_GAP + (part.height - 1 - ay), at + ax, part.page.get(part.left + ax, part.top + ay));
      }
    }
    lines.push(
      part.name,
      // `bounds` stays in the DRAWING's orientation — the page rectangle is its
      // transpose — and `offsets` is the trim measured from the drawing's left and
      // BOTTOM, then its untrimmed size.
      `\tbounds: ${REPACK_GAP}, ${at}, ${part.width}, ${part.height}`,
      `\toffsets: ${part.left}, ${part.page.height - (part.top + part.height)}, ${part.page.width}, ${part.page.height}`,
      '\trotate: 270',
    );
    at += part.width + REPACK_GAP;
  }
  const outDir = mkdtempSync(join(harnessTemp(), 'rigc-repack-'));
  packed.writePng(join(outDir, 'repacked.png'));
  const text = `${lines.join('\n')}\n`;
  writeFileSync(join(outDir, 'repacked.atlas'), text);
  return { atlasText: text, atlasDir: outDir };
}

/** Compile the rung-3 transcription, optionally against a rewritten motion spec. */
function compileTranscription(
  motionText: string | null,
  imagesDir = CHECK_IMAGES,
): { skeletonText: string; atlasText: string; atlasDir: string; modelText: string | undefined } {
  // Art this run wrote (`padImagesSideways`) builds inside its own directory (issue #1127); the corpus's art is the checkout's,
  // which no build here writes into.
  const outDir = buildRootFor(imagesDir === CHECK_IMAGES ? undefined : imagesDir, 'rigc-check-');
  let motionPath = join(CHECK_TRANSCRIPTION, '3-timing-and-spacing-ess.motion.json');
  if (motionText !== null) {
    motionPath = join(outDir, 'rewritten.motion.json');
    writeFileSync(motionPath, motionText);
  }
  const result = compile({
    rigPath: join(CHECK_TRANSCRIPTION, '3-timing-and-spacing-ess.rig.json'),
    motionPath,
    outDir,
    imagesDir,
  });
  // The build's model document rides along for the supplier check (issue #1025); `checkAgainstFrames` reads no such field.
  return { skeletonText: result.skeletonText, atlasText: result.atlasText, atlasDir: outDir, modelText: threadedModel(result, result.atlasText) };
}

/**
 * The example art again, with `pad` transparent columns added on the left and the
 * right of every plate.
 *
 * Left AND right, in equal measure, because that is what leaves the artwork where
 * it was: a region attachment is centred on its own image, so padding one side
 * moves the art and padding both does not. What it does move is every quad corner,
 * outwards, into transparency — which is exactly the thing the old framing was
 * measuring and the new one is not.
 */
function padImagesSideways(pad: number): string {
  const outDir = mkdtempSync(join(harnessTemp(), 'rigc-padded-'));
  mkdirSync(outDir, { recursive: true });
  for (const name of readdirSync(CHECK_IMAGES)) {
    if (!name.endsWith('.png')) continue;
    const source = readPlate(join(CHECK_IMAGES, name));
    const padded = new Plate(source.width + pad * 2, source.height);
    for (let y = 0; y < source.height; y++) {
      for (let x = 0; x < source.width; x++) padded.set(x + pad, y, source.get(x, y));
    }
    padded.writePng(join(outDir, basename(name)));
  }
  return outDir;
}

/**
 * The same skeleton with everything under a bone that scales it by `factor`.
 *
 * A whole-rig scale is not an error — a rig is authored in its own coordinates and
 * `check` is built to be blind to the choice of units — so this exists to prove
 * where it DOES surface: the framing report's world-unit line, and nowhere else.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
function scaleWholeRig(skeletonText: string, factor: number, boneName = 'rigc-selftest-scale'): string {
  const skeleton = JSON.parse(skeletonText);
  const bones = skeleton.bones as any[];
  for (const bone of bones) {
    if (bone.parent === undefined) bone.parent = boneName;
  }
  bones.unshift({ name: boneName, scaleX: factor, scaleY: factor });
  return `${JSON.stringify(skeleton, null, 2)}\n`;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * The same skeleton with everything under a bone that moves it by `dx, dy`.
 *
 * The negative control for the declared-box framing (C06). A rig that draws the
 * same picture somewhere else in the world is the ordinary case — an author cannot
 * see the reference's origin and has no way to land on it — so `check` must refuse
 * `frames.json`'s box for it and fit one instead. Without this, "the box was used"
 * in C05 would be indistinguishable from "the box is always used".
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
function moveWholeRig(skeletonText: string, dx: number, dy: number, boneName = 'rigc-selftest-move'): string {
  const skeleton = JSON.parse(skeletonText);
  const bones = skeleton.bones as any[];
  for (const bone of bones) {
    if (bone.parent === undefined) bone.parent = boneName;
  }
  bones.unshift({ name: boneName, x: dx, y: dy });
  return `${JSON.stringify(skeleton, null, 2)}\n`;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * The same skeleton with ONE slot's attachment scaled far past its own art, and
 * that slot left mostly transparent.
 *
 * The defect C08 reproduces (issue #119), in the two parts that make it work.
 * **Large** puts the sprite's pixels where the reference has none, which is what
 * grows the union `mae` divides by. **Mostly transparent** is what makes those
 * pixels *cheap*: each one still clears the content threshold, so it counts in
 * the denominator, while contributing far less than the shot's own error to the
 * numerator. Do only the first and the mean rises, which is the tool working;
 * do both and the mean falls on a candidate that got worse, which is the hole.
 *
 * It is not a hypothetical shape. spineboy-2's muzzle flare — a faint flash drawn
 * over the barrel — walked its own scale to 13x under an optimiser doing exactly
 * this, and took every set in that run's framing with it.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
function bloatOneSlot(skeletonText: string, slot: string, factor: number, alpha: number): string {
  const skeleton = JSON.parse(skeletonText);
  for (const skin of skeleton.skins as any[]) {
    for (const attachment of Object.values(skin.attachments?.[slot] ?? {}) as any[]) {
      attachment.scaleX = (attachment.scaleX ?? 1) * factor;
      attachment.scaleY = (attachment.scaleY ?? 1) * factor;
    }
  }
  const hex = Math.round(alpha * 255).toString(16).padStart(2, '0');
  for (const entry of skeleton.slots as any[]) if (entry.name === slot) entry.color = `ffffff${hex}`;
  return `${JSON.stringify(skeleton, null, 2)}\n`;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * The same motion, played backwards: `t -> duration - t`, keys reversed.
 *
 * Every raw `curve` is dropped with them, because those control points are
 * absolute `(time, value)` pairs and reversing the times would leave them
 * pointing at moments that no longer exist. What is left is the same set of poses
 * in the opposite order — legal, compilable, gate-green, and not the shot.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
function reverseMotionTimes(text: string): string {
  const motion = JSON.parse(text);
  for (const animation of Object.values(motion.animations) as any[]) {
    const duration: number = animation.duration;
    for (const track of animation.tracks as any[]) {
      track.keys = (track.keys as any[])
        .map((key: any) => ({ t: Number((duration - key.t).toFixed(7)), v: key.v }))
        .reverse();
    }
  }
  return `${JSON.stringify(motion, null, 2)}\n`;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * How far the moved-key mutant moves one key, in seconds.
 *
 * Far enough that the pose at a sampled instant is a different pose, and short
 * enough to stay inside the animation and keep its key order. It is deliberately
 * NOT a fraction of the duration: the claim under test is about *which column*
 * sees it, and a shift that scaled with the shot would change what the frames
 * either side of it are doing from example to example.
 */
const IDENTITY_KEY_SHIFT = 0.22;
/**
 * How much more of its own size the MAE has to separate the two mutants by than
 * the slot drift does, for the drift to count as unable to tell them apart.
 *
 * A bound rather than a measurement: what is claimed is an ORDER, and the number
 * is only there so "the MAE separates them better" cannot be satisfied by a
 * hair. The run these were written against separates by 23x.
 */
const IDENTITY_DISCRIMINATION = 4;

/**
 * Every named easing reversed in time: `(x1,y1,x2,y2) -> (1−x2,1−y2,1−x1,1−y1)`.
 *
 * The reflection of a cubic Bézier ease through the diagonal, so an ease-in
 * becomes the ease-out of the same shape. Every key still holds the value it
 * held and every key time is where it was: what changes is the SPEED between
 * them, which is the one thing the per-frame column looks at and the one thing a
 * pose-by-pose comparison cannot see. It is the defect `check` was built for —
 * rung 1 shipped a build with every easing reversed and the gate passed it green.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
function reverseEasings(text: string): string {
  const motion = JSON.parse(text);
  const easings = motion.easings as Record<string, number[]>;
  for (const [name, curve] of Object.entries(easings)) {
    const [x1, y1, x2, y2] = curve;
    (easings as any)[name] = [1 - x2, 1 - y2, 1 - x1, 1 - y1];
  }
  return `${JSON.stringify(motion, null, 2)}\n`;
}

/**
 * One key moved later in time, and nothing else touched.
 *
 * The other half of the pair: every pose the animation reaches is a pose it
 * reached before, and it reaches them at different moments. The middle key of
 * the first track, which is the one the example's own README calls the impact.
 */
function moveOneKeyLater(text: string, shift: number): { text: string; what: string } {
  const motion = JSON.parse(text);
  const animation = Object.values(motion.animations)[0] as any;
  const track = animation.tracks[0];
  const key = track.keys[Math.floor(track.keys.length / 2)];
  const was: number = key.t;
  key.t = Number((was + shift).toFixed(7));
  return {
    text: `${JSON.stringify(motion, null, 2)}\n`,
    what: `${String(track.bone ?? track.slot)} ${String(track.property)} key ${was}s -> ${String(key.t)}s`,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * The world box `frames.json` records for the rung-3 frames.
 *
 * The suite may read it; `check` reading it is the point of C05. It is what
 * `--viewport` would be handed by an author following
 * [`docs/AUTHORING.md`](docs/AUTHORING.md) §9's second case, and C05 asserts that
 * the tool now reaches the same place without being told.
 */
function sidecarViewport(): { x: number; y: number; width: number; height: number } {
  const sidecar: unknown = JSON.parse(readFileSync(join(CHECK_FRAMES, 'frames.json'), 'utf8'));
  const { x, y, width, height } = (sidecar as { viewport: { x: number; y: number; width: number; height: number } })
    .viewport;
  return { x, y, width, height };
}


/** How many sets of a report printed the overdraw warning. */
function overdrawWarnings(report: CheckReport): number {
  return checkLines(report).filter((line) => line.includes('⚠️ overdraw:')).length;
}

/** Every set that was actually compared — each carries its own framing since #100. */
function comparedSets(report: CheckReport): AnimationCheck[] {
  return report.animations.filter((a) => a.compared > 0);
}

/**
 * Did EVERY compared set reach this framing?
 *
 * The report's top-level framing fields are `null` under the default per-shot
 * scope with more than one set, and rightly: there is no single answer then. So a
 * control that used to read one field now asks the stronger question, which is
 * also the one it always meant — *did every set land here?*
 */
function framedBy(report: CheckReport, how: FramingHow, source: FramingSource): boolean {
  const sets = comparedSets(report);
  return sets.length > 0 && sets.every((a) => a.framing === how && a.framingFit?.source === source);
}

/** One compared set's MAE by directory name. */
function maeOf(report: CheckReport, dir: string): number | null {
  return report.animations.find((a) => a.dir === dir)?.meanMae ?? null;
}

/** Every compared set's row for one chain, by the name `src/chains.ts` gives it. */
function chainRows(report: CheckReport, chain: string): ChainCheck[] {
  return comparedSets(report)
    .map((anim) => anim.chains.find((row) => row.chain === chain))
    .filter((row): row is ChainCheck => row !== undefined);
}

/** The widest reading one chain gives anywhere in a report, on either measure. */
function chainWorst(report: CheckReport, chain: string): { mae: number; drift: number } {
  let mae = 0;
  let drift = 0;
  for (const row of chainRows(report, chain)) {
    mae = Math.max(mae, row.mae);
    drift = Math.max(drift, row.worstDrift);
  }
  return { mae, drift };
}

/**
 * The same skeleton with ONE chain moved, by moving the bone it hangs from.
 *
 * The fixture's two drawn parts sit on two bones under one root, which
 * `src/chains.ts` cuts into two chains — so moving one bone moves exactly one
 * chain and leaves the other where it was. That is the shape C10 needs: an error
 * with a known owner, in a report that has to name the owner and not its
 * neighbour.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
function offsetOneChain(skeletonText: string, boneName: string, dx: number, dy: number): string {
  const skeleton = JSON.parse(skeletonText);
  let found = false;
  for (const bone of skeleton.bones as any[]) {
    if (bone.name !== boneName) continue;
    bone.x = (bone.x ?? 0) + dx;
    bone.y = (bone.y ?? 0) + dy;
    found = true;
  }
  if (!found) throw new Error(`selftest: no bone "${boneName}" to offset`);
  return `${JSON.stringify(skeleton, null, 2)}\n`;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * The same motion spec with ONE animation moved bodily, by a translate track on
 * the root bone that holds one value for the whole shot.
 *
 * A whole-rig move (`moveWholeRig`) moves every shot and is the ordinary case that
 * the framing exists to absorb. This moves one shot and leaves the others where
 * they were, which is the case a SHARED framing cannot absorb: there is no one
 * similarity that puts both on the reference.
 */
function offsetOneAnimation(motionText: string, name: string, dx: number, dy: number): string {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const spec = JSON.parse(motionText);
  const anim = spec.animations[name] as any;
  anim.tracks.push({
    bone: 'root',
    property: 'translate',
    keys: [
      { t: 0, v: [dx, dy] },
      { t: anim.duration, v: [dx, dy] },
    ],
  });
  /* eslint-enable @typescript-eslint/no-explicit-any */
  return `${JSON.stringify(spec, null, 2)}\n`;
}

/**
 * The same motion spec with ONE animation pushed away in the MIDDLE and left where
 * it was at both ends.
 *
 * The defect a stills-plus-sheet frame set hides by construction (C14): the two
 * committed frames are the two this leaves alone, so every number computed from
 * files on disk is right and every tile between them is wrong.
 */
function bumpMiddleOfAnimation(motionText: string, name: string, dx: number): string {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const spec = JSON.parse(motionText);
  const anim = spec.animations[name] as any;
  anim.tracks.push({
    bone: 'root',
    property: 'translate',
    keys: [
      { t: 0, v: [0, 0] },
      { t: anim.duration / 2, v: [dx, 0] },
      { t: anim.duration, v: [0, 0] },
    ],
  });
  /* eslint-enable @typescript-eslint/no-explicit-any */
  return `${JSON.stringify(spec, null, 2)}\n`;
}

/**
 * A frame set of the shape issue #36 is about: two stills on disk, and a contact
 * sheet holding every sampled frame.
 *
 * ⚠️ Built here rather than fetched, because no committed set the check suite uses
 * has that shape — rung 3 ships every frame — and a control for a sheet needs a
 * sheet whose contents are known. The two stills are the corpus's own PNGs,
 * unmodified; the sheet is rendered from the faithful candidate at the tile scale,
 * which is what `bench/render_reference.ts` does with the reference and what makes
 * the faithful reading a floor rather than a number nobody can predict.
 *
 * `padWidth` adds that many pixels of width to the sheet, which is how C15 asks for
 * a sheet whose dimensions are not a grid of this many tiles.
 */
function buildSheetFixture(
  artifacts: { skeletonText: string; atlasText: string; atlasDir: string },
  setDir: string,
  padWidth = 0,
): string {
  const sidecar: unknown = JSON.parse(readFileSync(join(CHECK_FRAMES, FRAMES_SIDECAR), 'utf8'));
  const source = sidecar as {
    spec: string;
    background: RGBA;
    viewport: { x: number; y: number; width: number; height: number; scale: number; pixelWidth: number; pixelHeight: number };
    sets: Array<{ dir: string; animation: string | null; fps: number; sampled: number; written: number; stride: number; duration: number }>;
  };
  const set = source.sets.find((s) => s.dir === setDir);
  if (!set) throw new Error(`selftest: no set ${JSON.stringify(setDir)} in ${CHECK_FRAMES}/${FRAMES_SIDECAR}`);
  const root = mkdtempSync(join(harnessTemp(), 'rigc-sheet-'));
  mkdirSync(join(root, setDir), { recursive: true });

  // The first and last frames, from the corpus, untouched.
  const stills = [0, set.sampled - 1];
  for (const index of stills) {
    const name = `f${String(index).padStart(4, '0')}.png`;
    copyFileSync(join(CHECK_FRAMES, setDir, name), join(root, setDir, name));
  }
  writeFileSync(
    join(root, FRAMES_SIDECAR),
    `${JSON.stringify(
      { ...source, sets: [{ ...set, written: stills.length, stride: set.sampled }] },
      null,
      2,
    )}\n`,
  );

  // ...and the sheet, at the tile scale, laid out the way the frame-set contract says.
  const v = source.viewport;
  const posable = posableFromText(artifacts.skeletonText, artifacts.atlasText, artifacts.atlasDir);
  const frames = sampleAnimation(posable.data, set.animation as string, set.fps).slice(0, set.sampled);
  const tileScale = SHEET_FIXTURE_TILE / Math.max(v.pixelWidth, v.pixelHeight);
  const tileW = Math.max(1, Math.round(v.pixelWidth * tileScale));
  const tileH = Math.max(1, Math.round(v.pixelHeight * tileScale));
  const columns = Math.min(SHEET_COLUMNS, frames.length);
  const rows = Math.ceil(frames.length / columns);
  const sheet = new Plate(
    columns * (tileW + SHEET_GAP) + SHEET_GAP + padWidth,
    rows * (tileH + SHEET_GAP) + SHEET_GAP,
  );
  fill(sheet, SHEET_FIXTURE_RULE);
  const tileViewport = viewportOfSize(v.x, v.y, v.width, v.height, v.scale * tileScale, tileW, tileH);
  frames.forEach((frame, index) => {
    const tile = renderFrame(frame, posable.pages, tileViewport, source.background);
    tile.text(String(index), 2, 2, 1, SHEET_FIXTURE_LABEL);
    const ox = SHEET_GAP + (index % columns) * (tileW + SHEET_GAP);
    const oy = SHEET_GAP + Math.floor(index / columns) * (tileH + SHEET_GAP);
    for (let y = 0; y < tileH; y++) for (let x = 0; x < tileW; x++) sheet.set(ox + x, oy + y, tile.get(x, y));
  });
  sheet.writePng(join(root, setDir, SHEET_FILE));
  return root;
}

/** Returns the number of failures, or `null` when the example corpus is absent. */
function runCheckSuite(): number | null {
  console.log('\n── rigc check (fixture: the rung 3 transcription vs rung 3 reference frames) ──');
  if (!existsSync(CHECK_IMAGES) || !existsSync(join(CHECK_FRAMES, 'frames.json'))) {
    console.log('  SKIP  the check self-checks did not run.');
    console.log(`          expected art at   ${CHECK_IMAGES}`);
    console.log(`          expected frames at ${CHECK_FRAMES}/frames.json`);
    console.log('          run `bun run fetch-examples`, then `bun bench/render_reference.ts --rung 3`.');
    console.log('          ⚠️ This is a HOLE in this run, not a pass — `rigc check` was not exercised at all.');
    return null;
  }
  let bad = 0;

  // --- the honesty invariant, made to refuse ------------------------------
  // `check` reading the reference skeleton would silently convert every future
  // ladder run from authoring into transcription, so the guard that stops it
  // gets a negative control like any other gate.
  const refusals: Array<{ what: string; path: string }> = [
    { what: 'a reference skeleton beside the frames', path: join(CHECK_FRAMES, '3-timing-and-spacing-ess.json') },
    { what: 'anything at all outside --frames', path: resolve(ROOT, 'examples/3-timing-and-spacing/export/3-timing-and-spacing-ess.json') },
    { what: 'the licence text the frames ship with', path: join(CHECK_FRAMES, 'license.txt') },
  ];
  const accepted = { what: 'a frame', path: join(CHECK_FRAMES, 'heavy', 'f0000.png') };
  const refused: string[] = [];
  for (const { what, path } of refusals) {
    try {
      assertFrameReadable(CHECK_FRAMES, path);
    } catch {
      refused.push(what);
    }
  }
  let acceptsFrames = true;
  try {
    assertFrameReadable(CHECK_FRAMES, accepted.path);
  } catch {
    acceptsFrames = false;
  }
  if (refused.length === refusals.length && acceptsFrames) {
    console.log(`  PASS  C00_CHECK_READS_FRAMES_AND_NOTHING_ELSE  (refused ${refused.length}, accepted a .png)`);
    console.log('          origin: the ladder honesty rule is the only thing that makes a rung number mean anything');
  } else {
    bad++;
    console.log(
      `  FAIL  C00_CHECK_READS_FRAMES_AND_NOTHING_ELSE: refused ${refused.length}/${refusals.length}` +
        `${acceptsFrames ? '' : ', and it also refused a real frame'}`,
    );
  }

  // --- positive control ---------------------------------------------------
  const faithful = compileTranscription(null);
  const faithfulReport = checkAgainstFrames({ ...faithful, framesDir: CHECK_FRAMES });
  const f = checkExtremes(faithfulReport);
  // Sub-pixel geometry and a colour residual that is only the atlas resampling.
  const faithfulOk = f.sets === 2 && f.drift < 1 && f.frameMae < 0.5 && f.meanMae < 10;
  if (faithfulOk) {
    console.log(
      `  PASS  C01_A_FAITHFUL_TRANSCRIPTION_HAS_NOTHING_TO_REPORT  ` +
        `(worst slot drift ${f.drift.toFixed(2)}px, whole-frame MAE ${f.frameMae.toFixed(3)}, union MAE ${f.meanMae.toFixed(2)})`,
    );
    console.log('          origin: a comparison tool that cannot recognise a right answer is reporting noise');
  } else {
    bad++;
    console.log(
      `  FAIL  C01_A_FAITHFUL_TRANSCRIPTION_HAS_NOTHING_TO_REPORT: ${f.sets} set(s), drift ${f.drift.toFixed(2)}px, ` +
        `whole-frame MAE ${f.frameMae.toFixed(3)}, union MAE ${f.meanMae.toFixed(2)}`,
    );
  }

  // --- negative control ---------------------------------------------------
  const reversedText = reverseMotionTimes(
    readFileSync(join(CHECK_TRANSCRIPTION, '3-timing-and-spacing-ess.motion.json'), 'utf8'),
  );
  const reversed = compileTranscription(reversedText);
  // The gate has to be green on it, or the control proves nothing about the
  // gate's blindness — that blindness is the reason `check` exists.
  const gate = validate({
    skeletonText: reversed.skeletonText,
    atlasText: reversed.atlasText,
    atlasDir: reversed.atlasDir,
    modelText: reversed.modelText,
    profile: 'spine',
  });
  const reversedReport = checkAgainstFrames({ ...reversed, framesDir: CHECK_FRAMES });
  const r = checkExtremes(reversedReport);
  const reversedOk = gate.failures.length === 0 && r.drift > 10 && r.meanMae > f.meanMae * 3;
  if (reversedOk) {
    console.log(
      `  PASS  C02_A_TIME_REVERSED_MOTION_IS_LOUD  ` +
        `(gate green, worst slot drift ${r.drift.toFixed(1)}px vs ${f.drift.toFixed(2)}px, union MAE ` +
        `${r.meanMae.toFixed(1)} vs ${f.meanMae.toFixed(1)})`,
    );
    console.log('          origin: rung 1 shipped a build with every easing reversed and the validator passed it green');
  } else {
    bad++;
    console.log(
      `  FAIL  C02_A_TIME_REVERSED_MOTION_IS_LOUD: gate ${gate.failures.length} FAIL(s), drift ${r.drift.toFixed(1)}px, ` +
        `union MAE ${r.meanMae.toFixed(1)} against a faithful ${f.meanMae.toFixed(1)}`,
    );
  }

  // --- framing: an invisible margin must not move a single number ----------
  // The defect this closes (issue #34): the candidate used to be framed by the
  // union of its posed QUAD CORNERS, and a region's quad runs past its own artwork
  // wherever the art is transparent. So art with a wider transparent margin framed
  // itself differently and every pixel below moved — rung 5 measured MAE 39.00
  // where the right answer was 4.35, with no key changed. Padding both sides of
  // every plate leaves the picture pixel-identical and the quad corners 20 px out,
  // so a framing that reads pixels reports the same numbers and one that reads
  // corners cannot.
  const paddedImages = padImagesSideways(FRAMING_PAD);
  const padded = compileTranscription(null, paddedImages);
  const p = checkExtremes(checkAgainstFrames({ ...padded, framesDir: CHECK_FRAMES }));
  const maeMoved = Math.abs(p.meanMae - f.meanMae);
  const driftMoved = Math.abs(p.drift - f.drift);
  const paddedOk = p.sets === f.sets && maeMoved <= FRAMING_TOLERANCE && driftMoved <= FRAMING_TOLERANCE;
  if (paddedOk) {
    console.log(
      `  PASS  C03_A_TRANSPARENT_MARGIN_DOES_NOT_MOVE_THE_FRAMING  ` +
        `(+${FRAMING_PAD}px each side: MAE ${p.meanMae.toFixed(2)} vs ${f.meanMae.toFixed(2)}, drift ` +
        `${p.drift.toFixed(2)}px vs ${f.drift.toFixed(2)}px)`,
    );
    console.log('          origin: quad corners sit where no pixel is, and they used to set the scale for a whole run');
  } else {
    bad++;
    console.log(
      `  FAIL  C03_A_TRANSPARENT_MARGIN_DOES_NOT_MOVE_THE_FRAMING: MAE moved ${maeMoved.toFixed(2)} ` +
        `(${f.meanMae.toFixed(2)} -> ${p.meanMae.toFixed(2)}), drift moved ${driftMoved.toFixed(2)}px ` +
        `(${f.drift.toFixed(2)} -> ${p.drift.toFixed(2)}), tolerance ${FRAMING_TOLERANCE}`,
    );
  }

  // --- the same rig in its own coordinates: moved, and scaled --------------
  // Two variants of the fixture that differ from it only in where and in what
  // units it was authored — which is the ordinary case, and the one the ladder's
  // honesty rule guarantees, because the reference's origin and units are in the
  // file the author is not allowed to open. Both are compiled here because C04 and
  // C06 need each other's: `check` frames both of them by FITTING, so they are
  // each other's like-for-like baseline, while the untouched fixture is now framed
  // by the frames' own declared box (C05) and is not.
  const moved = compileTranscription(null);
  const movedReport = checkAgainstFrames({
    ...moved,
    skeletonText: moveWholeRig(moved.skeletonText, FRAMING_MOVE, FRAMING_MOVE),
    framesDir: CHECK_FRAMES,
  });
  const m = checkExtremes(movedReport);
  const scaledReport = checkAgainstFrames({
    ...faithful,
    skeletonText: scaleWholeRig(faithful.skeletonText, FRAMING_SCALE),
    framesDir: CHECK_FRAMES,
  });
  const scaled = checkExtremes(scaledReport);

  // --- framing: a scale difference is REPORTED, not absorbed in silence ----
  // A whole-rig scale is not an error, and the framing corrects it on purpose: a
  // candidate is authored in its own coordinates and no comparison of pictures may
  // depend on the units it chose. The claim under test is the other half of that —
  // that the correction is *visible*. It lands in the framing report's world-unit
  // line, and it does NOT land in the MAE, where it would read as bad animation.
  //
  // ⚠️ The MAE half is measured against the MOVED rig, not the untouched one, and
  // the reason is issue #52. Both of these are framed by a fit, which has a floor
  // of about 0.1 px; the untouched fixture is framed by the box `frames.json`
  // records, which has none, and on this shot that difference is worth about 0.9
  // MAE all by itself. Comparing the scaled rig against the untouched one would
  // therefore be measuring the framing PATH and calling it the scale. Against
  // another rig in its own coordinates the claim is exact, and it is the claim: the
  // MAE must not depend on the coordinates a rig was authored in.
  const units = comparedSets(scaledReport)[0]?.framingFit?.units ?? null;
  const baseline = comparedSets(faithfulReport)[0]?.framingFit?.units ?? null;
  const reported = units === null ? 0 : units.ratio;
  const reportedOk =
    units !== null &&
    baseline !== null &&
    Math.abs(reported - FRAMING_SCALE) <= 0.004 &&
    Math.abs(baseline.ratio - 1) <= 0.004 &&
    framedBy(scaledReport, 'candidate-pixels', 'derived') &&
    Math.abs(scaled.meanMae - m.meanMae) <= FRAMING_TOLERANCE;
  if (reportedOk) {
    console.log(
      `  PASS  C04_A_SCALE_DIFFERENCE_IS_REPORTED_NOT_HIDDEN  ` +
        `(x${FRAMING_SCALE} rig reads x${reported.toFixed(4)} in units against a faithful ` +
        `x${(baseline as { ratio: number }).ratio.toFixed(4)}, MAE ${scaled.meanMae.toFixed(2)} against ` +
        `${m.meanMae.toFixed(2)} for the same rig merely moved)`,
    );
    console.log('          origin: a framing that silently absorbs a scale reports it as motion instead');
  } else {
    bad++;
    console.log(
      `  FAIL  C04_A_SCALE_DIFFERENCE_IS_REPORTED_NOT_HIDDEN: units ratio ${reported.toFixed(4)} ` +
        `(faithful ${(baseline?.ratio ?? 0).toFixed(4)}) for a x${FRAMING_SCALE} rig framed by ` +
        `${JSON.stringify(comparedSets(scaledReport).map((a) => a.framing))}, MAE ${scaled.meanMae.toFixed(2)} ` +
        `against a moved ${m.meanMae.toFixed(2)}`,
    );
  }

  // --- framing: the frames' own box is used when the candidate lands in it ---
  // Issue #52. The fit is an estimate of where the frames were drawn and it has a
  // floor — it registers EXTENT, so a silhouette that differs anywhere pulls the
  // best fit away from the best alignment. `frames.json` records the box the frames
  // were actually drawn at, which is not an estimate of anything. So a candidate
  // whose own pixels are measured to land in that box is framed by it, and the
  // claim under test is that doing so is worth exactly what pinning it by hand is
  // worth: rung 6 read 8.73 fitted against 3.50 pinned, and an author had no way to
  // tell "my keys are wrong" from "the fit did not finish" without running both.
  const pinned = checkAgainstFrames({ ...faithful, framesDir: CHECK_FRAMES, viewport: sidecarViewport() });
  const p2 = checkExtremes(pinned);
  const declaredGap = Math.abs(f.meanMae - p2.meanMae);
  const declaredOk = framedBy(faithfulReport, 'frames-viewport', 'declared') && declaredGap <= DECLARED_MAE_TOLERANCE;
  if (declaredOk) {
    console.log(
      `  PASS  C05_A_CANDIDATE_IN_THE_FRAMES_COORDINATES_IS_FRAMED_BY_THEIR_BOX  ` +
        `(unpinned MAE ${f.meanMae.toFixed(2)} against ${p2.meanMae.toFixed(2)} pinned to the same box)`,
    );
    console.log('          origin: rung 6 read 8.73 fitted and 3.50 pinned, and the report could not say which was the shot');
  } else {
    bad++;
    console.log(
      `  FAIL  C05_A_CANDIDATE_IN_THE_FRAMES_COORDINATES_IS_FRAMED_BY_THEIR_BOX: framing ` +
        `${JSON.stringify(comparedSets(faithfulReport).map((a) => `${a.dir}:${a.framing}/${a.framingFit?.source ?? null}`))}, ` +
        `unpinned MAE ${f.meanMae.toFixed(2)} against ${p2.meanMae.toFixed(2)} pinned, tolerance ${DECLARED_MAE_TOLERANCE}`,
    );
  }

  // --- and refused for a candidate that is somewhere else -------------------
  // The negative control for C05. Under the ladder's honesty rule an author cannot
  // see the reference's origin, so the ordinary candidate draws the same picture in
  // its own place — and pinning THAT to the frames' box would report a rig that is
  // right as catastrophically wrong (rung 3's own candidate reads MAE 146 there).
  const movedOk = framedBy(movedReport, 'candidate-pixels', 'derived') && m.drift < 1 && m.meanMae < 10;
  if (movedOk) {
    console.log(
      `  PASS  C06_A_CANDIDATE_IN_ITS_OWN_COORDINATES_IS_NOT_PINNED_TO_THEIRS  ` +
        `(+${FRAMING_MOVE} units: fitted, drift ${m.drift.toFixed(2)}px, union MAE ${m.meanMae.toFixed(2)})`,
    );
    console.log('          origin: the reference\'s origin is in the file the author is not allowed to open');
  } else {
    bad++;
    console.log(
      `  FAIL  C06_A_CANDIDATE_IN_ITS_OWN_COORDINATES_IS_NOT_PINNED_TO_THEIRS: framing ` +
        `${JSON.stringify(comparedSets(movedReport).map((a) => `${a.dir}:${a.framing}/${a.framingFit?.source ?? null}`))}, ` +
        `drift ${m.drift.toFixed(2)}px, union MAE ${m.meanMae.toFixed(2)}`,
    );
  }

  // --- framing scope: one bad shot may not move a good one -------------------
  // Issue #100, and it is a pair rather than one assertion. The claim is that a
  // per-shot framing keeps each set's numbers its own; the control that makes the
  // claim mean anything is the SAME candidate under `--framing shared`, where the
  // offset shot must visibly wreck the other one. Without that half, "the good
  // shot did not move" would be indistinguishable from a report that cannot move.
  //
  // Measured on the spineboy rung, this is worth 15-25 MAE on a real character:
  // `idle` read 18.77 on its own frames and 41.59 under one framing fitted over
  // all 147, with not one key different. Here it is worth about 108.
  const offset = compileTranscription(
    offsetOneAnimation(readFileSync(join(CHECK_TRANSCRIPTION, '3-timing-and-spacing-ess.motion.json'), 'utf8'), 'light', SHOT_OFFSET, 0),
  );
  const perShot = checkAgainstFrames({ ...offset, framesDir: CHECK_FRAMES });
  const shared = checkAgainstFrames({ ...offset, framesDir: CHECK_FRAMES, framing: 'shared' });
  const baselineHeavy = maeOf(faithfulReport, 'heavy');
  const perShotHeavy = maeOf(perShot, 'heavy');
  const sharedHeavy = maeOf(shared, 'heavy');
  const scopeOk =
    baselineHeavy !== null &&
    perShotHeavy !== null &&
    sharedHeavy !== null &&
    perShot.framingScope === 'per-shot' &&
    perShot.viewport === null &&
    perShot.sharedFraming !== null &&
    Math.abs(perShotHeavy - baselineHeavy) <= SCOPE_TOLERANCE &&
    sharedHeavy - baselineHeavy > SCOPE_MOVE;
  if (scopeOk) {
    console.log(
      `  PASS  C07_ONE_OFFSET_SHOT_DOES_NOT_MOVE_ANOTHER_SHOTS_NUMBERS  ` +
        `("light" moved +${SHOT_OFFSET} units: "heavy" reads ${(perShotHeavy as number).toFixed(2)} per shot against an ` +
        `untouched ${(baselineHeavy as number).toFixed(2)}, and ${(sharedHeavy as number).toFixed(2)} under --framing shared)`,
    );
    console.log(
      '          origin: a whole-root run fitted one framing over every set, so the spineboy rung read its best shot ' +
        'as if it were its worst — idle 41.59 shared against 18.77 on its own frames (issue #100)',
    );
  } else {
    bad++;
    console.log(
      `  FAIL  C07_ONE_OFFSET_SHOT_DOES_NOT_MOVE_ANOTHER_SHOTS_NUMBERS: "heavy" reads ` +
        `${perShotHeavy?.toFixed(2) ?? 'n/a'} per shot against an untouched ${baselineHeavy?.toFixed(2) ?? 'n/a'} ` +
        `(tolerance ${SCOPE_TOLERANCE}) and ${sharedHeavy?.toFixed(2) ?? 'n/a'} shared (needs +${SCOPE_MOVE}); ` +
        `scope ${perShot.framingScope}, one box ${JSON.stringify(perShot.viewport)}`,
    );
  }

  // --- the union denominator is the candidate's to grow, and it says so --------
  // Issue #119. `mae` divides by the pixels EITHER side drew, so a candidate can
  // lower it by drawing more — and the run that found this had an optimiser walk a
  // muzzle flare's scale to 13x doing precisely that. The control is the same
  // reversed rig from C02 with one sprite blown up and left mostly transparent,
  // and it makes both halves of the claim at once: the union figure must FALL on a
  // build that got worse, and the figure over the reference's own drawn pixels —
  // a denominator the candidate does not own — must RISE. A control that only
  // checked the second would pass on a tool that had merely got noisier.
  const bloatedReport = checkAgainstFrames({
    ...reversed,
    skeletonText: bloatOneSlot(reversed.skeletonText, 'square', OVERDRAW_SCALE, OVERDRAW_ALPHA),
    framesDir: CHECK_FRAMES,
  });
  const b = checkExtremes(bloatedReport);
  const bloatedWarnings = overdrawWarnings(bloatedReport);
  const overdrawOk =
    b.sets === r.sets &&
    b.meanMae < r.meanMae &&
    b.refMae > r.refMae &&
    b.drawn > OVERDRAW_RATIO &&
    bloatedWarnings === comparedSets(bloatedReport).length;
  if (overdrawOk) {
    console.log(
      `  PASS  C08_GROWING_THE_UNION_IS_CHEAP_IN_THE_MEAN_AND_THE_REPORT_SAYS_SO  ` +
        `(one sprite x${OVERDRAW_SCALE} at ${OVERDRAW_ALPHA} alpha: union MAE ${b.meanMae.toFixed(2)} DOWN from ` +
        `${r.meanMae.toFixed(2)}, over the reference's pixels ${b.refMae.toFixed(2)} UP from ${r.refMae.toFixed(2)}, ` +
        `${b.drawn.toFixed(1)}x the reference's ink, warned on ${bloatedWarnings} set(s))`,
    );
    console.log(
      '          origin: a union-mean objective is minimised by making the union bigger — spineboy-2 walked a muzzle ' +
        'flare to 13x and cost every set in the run its framing (issue #119)',
    );
  } else {
    bad++;
    console.log(
      `  FAIL  C08_GROWING_THE_UNION_IS_CHEAP_IN_THE_MEAN_AND_THE_REPORT_SAYS_SO: union MAE ${b.meanMae.toFixed(2)} ` +
        `against a reversed ${r.meanMae.toFixed(2)} (needs to FALL), over the reference's pixels ${b.refMae.toFixed(2)} ` +
        `against ${r.refMae.toFixed(2)} (needs to RISE), ${b.drawn.toFixed(2)}x the reference's ink ` +
        `(needs > ${OVERDRAW_RATIO}), warned on ${bloatedWarnings} of ${comparedSets(bloatedReport).length} set(s)`,
    );
  }

  // --- and it stays quiet on a candidate that is not overdrawing ---------------
  // The negative control for C08, and it has two halves because the warning has
  // two ways to be useless. A faithful transcription draws what the reference
  // draws, so its two MAE figures are over the same pixels and must agree — that
  // is the shape of "nothing to report". The reversed rig is the sharper half: its
  // ink is RIGHT and its timing is wrong, it reads 100+ MAE, and it must still not
  // be called overdraw. Without it, "the warning fired on the bloated rig" would be
  // indistinguishable from a warning that fires on anything that scores badly.
  const faithfulWarnings = overdrawWarnings(faithfulReport);
  const reversedWarnings = overdrawWarnings(reversedReport);
  const denominatorGap = Math.abs(f.meanMae - f.refMae);
  const quietOk =
    faithfulWarnings === 0 &&
    reversedWarnings === 0 &&
    r.drawn < OVERDRAW_RATIO &&
    denominatorGap <= DENOMINATOR_TOLERANCE;
  if (quietOk) {
    console.log(
      `  PASS  C09_A_FAITHFUL_TRANSCRIPTION_IS_NOT_CALLED_OVERDRAW  ` +
        `(faithful: union ${f.meanMae.toFixed(2)} and over the reference's pixels ${f.refMae.toFixed(2)}, the same ` +
        `pixels either way; time-reversed at ${r.meanMae.toFixed(1)} MAE draws ${r.drawn.toFixed(2)}x and is also quiet)`,
    );
    console.log('          origin: a guard that fires on every bad score names nothing — the diagnosis has to be overdraw');
  } else {
    bad++;
    console.log(
      `  FAIL  C09_A_FAITHFUL_TRANSCRIPTION_IS_NOT_CALLED_OVERDRAW: ${faithfulWarnings} warning(s) on the faithful ` +
        `build and ${reversedWarnings} on the time-reversed one (both need 0), reversed draws ${r.drawn.toFixed(2)}x ` +
        `(needs < ${OVERDRAW_RATIO}), faithful union ${f.meanMae.toFixed(2)} against ${f.refMae.toFixed(2)} over the ` +
        `reference's pixels (gap ${denominatorGap.toFixed(3)}, tolerance ${DENOMINATOR_TOLERANCE})`,
    );
  }

  // --- the chain dashboard: the error is charged to the chain it is in ---------
  // Issue #123. One number per shot hides where a many-joint figure fails, so
  // `check` splits each set by the CANDIDATE's own bone chains. The claim under
  // test is the only one that matters for a dashboard — that the split NAMES the
  // unit at fault — and it needs both halves to mean anything: the two chains
  // must agree when nothing is wrong, and one of them must carry the error when
  // one of them is moved. A table that always blamed the same chain would pass the
  // second half on its own.
  //
  // Measured through a PINNED viewport, and that is the point rather than a
  // convenience: an unpinned framing absorbs part of a one-chain offset by moving
  // the whole rig, which is `fitFraming` doing its job and would leave this
  // control measuring the framing instead of the attribution. C05 already
  // established that pinning this fixture's own box costs nothing.
  const chainBase = checkAgainstFrames({ ...faithful, framesDir: CHECK_FRAMES, viewport: sidecarViewport() });
  const chainMoved = checkAgainstFrames({
    ...faithful,
    skeletonText: offsetOneChain(faithful.skeletonText, 'square', CHAIN_OFFSET, CHAIN_OFFSET),
    framesDir: CHECK_FRAMES,
    viewport: sidecarViewport(),
  });
  const quiet = comparedSets(chainBase);
  const loud = comparedSets(chainMoved);
  // Per set, because a mean over sets would let one set's blame cover another's.
  const agreesWhenRight =
    quiet.length > 0 &&
    quiet.every((anim) => {
      const moved = anim.chains.find((row) => row.chain === 'square');
      const still = anim.chains.find((row) => row.chain === 'bone');
      if (!moved || !still || still.mae === 0) return false;
      const ratio = moved.mae / still.mae;
      return ratio <= CHAIN_AGREE_RATIO && ratio >= 1 / CHAIN_AGREE_RATIO;
    });
  const blamesTheOffsetOne =
    loud.length === quiet.length &&
    loud.length > 0 &&
    loud.every((anim) => {
      const moved = anim.chains.find((row) => row.chain === 'square');
      const still = anim.chains.find((row) => row.chain === 'bone');
      return moved !== undefined && still !== undefined && moved.mae >= still.mae * CHAIN_BLAME_RATIO;
    });
  const movedChain = chainWorst(chainMoved, 'square');
  const stillChain = chainWorst(chainMoved, 'bone');
  const attributionOk =
    agreesWhenRight &&
    blamesTheOffsetOne &&
    movedChain.drift >= CHAIN_OFFSET_DRIFT &&
    stillChain.drift < CHAIN_FLOOR_DRIFT &&
    chainWorst(chainBase, 'square').drift < CHAIN_FLOOR_DRIFT;
  if (attributionOk) {
    const worstRatio = Math.min(
      ...loud.map((anim) => {
        const moved = anim.chains.find((row) => row.chain === 'square') as ChainCheck;
        const still = anim.chains.find((row) => row.chain === 'bone') as ChainCheck;
        return moved.mae / still.mae;
      }),
    );
    console.log(
      `  PASS  C10_AN_OFFSET_CHAIN_IS_BLAMED_AND_ITS_NEIGHBOUR_IS_NOT  ` +
        `("square" moved +${CHAIN_OFFSET} units: its own error per pixel runs ${worstRatio.toFixed(1)}x the ` +
        `untouched chain's in every set, drift ${movedChain.drift.toFixed(1)} px against ` +
        `${stillChain.drift.toFixed(2)} px, and the two agree within ${CHAIN_AGREE_RATIO}x when nothing is moved)`,
    );
    console.log(
      "          origin: spineboy-2's verdict was one number per shot, and \"motion ✗\" over sixteen sets says " +
        'nothing about which limb to re-key (issue #123)',
    );
  } else {
    bad++;
    console.log(
      `  FAIL  C10_AN_OFFSET_CHAIN_IS_BLAMED_AND_ITS_NEIGHBOUR_IS_NOT: with "square" moved +${CHAIN_OFFSET} units ` +
        `it reads ${movedChain.mae.toFixed(2)} per pixel and drift ${movedChain.drift.toFixed(1)} px against the ` +
        `untouched chain's ${stillChain.mae.toFixed(2)} and ${stillChain.drift.toFixed(2)} px ` +
        `(needs ${CHAIN_BLAME_RATIO}x per set: ${blamesTheOffsetOne}; needs ${CHAIN_OFFSET_DRIFT} px of drift on ` +
        `the moved one and under ${CHAIN_FLOOR_DRIFT} px on the other), and untouched they agree within ` +
        `${CHAIN_AGREE_RATIO}x: ${agreesWhenRight}`,
    );
  }

  // --- and a faithful transcription puts every chain on the floor --------------
  // The negative control for C10, and the one that makes the dashboard readable:
  // if a chain of a rig that is RIGHT could read high, an author would have no way
  // to tell a chain worth re-keying from the tool's own noise. Three halves,
  // because there are three ways for the table to be useless — a chain that drifts
  // when nothing moved, a chain whose own error per pixel stands out from its
  // set's, and reference ink the split could not place at all.
  //
  // ⚠️ The count is asserted too. "Every chain is at the floor" is vacuously true
  // of a decomposition that produced one chain, which is exactly what a broken
  // derivation returns.
  const chainCounts = comparedSets(faithfulReport).map((anim) => anim.chains.length);
  const worstChainDrift = Math.max(
    0,
    ...comparedSets(faithfulReport).flatMap((anim) => anim.chains.map((row) => row.worstDrift)),
  );
  const worstChainRatio = Math.max(
    0,
    ...comparedSets(faithfulReport).flatMap((anim) =>
      anim.chains.map((row) => (anim.meanMaeReference === 0 ? 0 : row.mae / anim.meanMaeReference)),
    ),
  );
  const worstUnattributed = Math.max(
    0,
    ...comparedSets(faithfulReport).map((anim) =>
      anim.chainDenominator === 0 ? 0 : anim.unattributedError / anim.chainDenominator,
    ),
  );
  const floorOk =
    chainCounts.length > 0 &&
    chainCounts.every((count) => count >= 2) &&
    worstChainDrift < CHAIN_FLOOR_DRIFT &&
    worstChainRatio <= CHAIN_FLOOR_RATIO &&
    worstUnattributed <= CHAIN_UNATTRIBUTED_TOLERANCE;
  if (floorOk) {
    console.log(
      `  PASS  C11_A_FAITHFUL_TRANSCRIPTION_READS_FLAT_ACROSS_ITS_CHAINS  ` +
        `(${chainCounts.join('/')} chains a set: worst drift ${worstChainDrift.toFixed(2)} px, no chain above ` +
        `${worstChainRatio.toFixed(2)}x its set's own reference-denominator MAE, ` +
        `${(worstUnattributed * 100).toFixed(1)}% unattributed)`,
    );
    console.log('          origin: a dashboard whose floor is not flat cannot tell a limb worth re-keying from its own noise');
  } else {
    bad++;
    console.log(
      `  FAIL  C11_A_FAITHFUL_TRANSCRIPTION_READS_FLAT_ACROSS_ITS_CHAINS: ${JSON.stringify(chainCounts)} chain(s) a ` +
        `set (each needs 2+), worst chain drift ${worstChainDrift.toFixed(2)} px (needs < ${CHAIN_FLOOR_DRIFT}), ` +
        `worst chain ${worstChainRatio.toFixed(2)}x its set's MAE (needs <= ${CHAIN_FLOOR_RATIO}), ` +
        `${(worstUnattributed * 100).toFixed(1)}% unattributed (needs <= ` +
        `${(CHAIN_UNATTRIBUTED_TOLERANCE * 100).toFixed(1)}%)`,
    );
  }

  // --- the contact sheet: the frames a set does not commit as files -----------
  // Issue #36. A long shot commits two stills and folds every sampled frame into
  // one `contact.png`, and `check` used to compare the two stills and say so — an
  // honest `2 compared` with nothing measured about the other 309 frames. The
  // fixture builds exactly that shape: a frame set with the FIRST and LAST frames
  // on disk and a sheet holding all 65, and a candidate whose defect is entirely
  // in between.
  //
  // The mutant is the one the hole was hiding: a track that leaves both ends where
  // the reference has them and pushes the middle of the shot away. Its two stills
  // are right, so the frame table cannot see it; every tile between them is wrong.
  // Three assertions, and the first is what makes the other two mean anything:
  //
  //   * the FAITHFUL candidate reads a floor on the sheet — if the grid were
  //     misread by a pixel, or the burned-in frame number counted as a difference,
  //     nothing here would read a floor at all;
  //   * the mutant's committed stills read the same as the faithful ones;
  //   * and its sheet reads many times worse, with the worst tile in the middle.
  const sheetFrames = buildSheetFixture(faithful, SHEET_SET);
  const sheetFaithful = checkAgainstFrames({ ...faithful, framesDir: sheetFrames });
  const bumped = compileTranscription(
    bumpMiddleOfAnimation(
      readFileSync(join(CHECK_TRANSCRIPTION, '3-timing-and-spacing-ess.motion.json'), 'utf8'),
      SHEET_SET,
      SHEET_BUMP,
    ),
  );
  const sheetBumped = checkAgainstFrames({ ...bumped, framesDir: sheetFrames });
  const goodSheet = comparedSets(sheetFaithful)[0]?.sheet ?? null;
  const badSheet = comparedSets(sheetBumped)[0]?.sheet ?? null;
  const goodStills = comparedSets(sheetFaithful)[0]?.meanMae ?? null;
  const badStills = comparedSets(sheetBumped)[0]?.meanMae ?? null;
  const middle = badSheet === null ? -1 : badSheet.worstTile / Math.max(1, badSheet.tiles - 1);
  const sheetOk =
    goodSheet !== null &&
    badSheet !== null &&
    goodStills !== null &&
    badStills !== null &&
    // The stills are two of 65, and both of them are frames the mutant leaves alone.
    comparedSets(sheetFaithful)[0]?.compared === 2 &&
    goodSheet.compared === goodSheet.tiles &&
    goodSheet.tiles > 2 &&
    goodSheet.meanMae < SHEET_FLOOR_MAE &&
    Math.abs(badStills - goodStills) <= SHEET_STILLS_TOLERANCE &&
    badSheet.meanMae > goodSheet.meanMae + SHEET_LOUD_MAE &&
    middle > 0.25 &&
    middle < 0.75;
  if (sheetOk) {
    console.log(
      `  PASS  C14_A_DEFECT_BETWEEN_THE_STILLS_IS_LOUD_ON_THE_SHEET  ` +
        `(${goodSheet.tiles} tiles at ${goodSheet.tileWidth}x${goodSheet.tileHeight}px: faithful ` +
        `${goodSheet.meanMae.toFixed(2)}, a mid-shot push ${badSheet.meanMae.toFixed(2)} worst at ` +
        `f${String(badSheet.worstTile).padStart(4, '0')} — while the two committed stills read ` +
        `${(badStills as number).toFixed(2)} against ${(goodStills as number).toFixed(2)})`,
    );
    console.log(
      '          origin: rung 2 ships 2 of 311 frames per shot, so a clean `2 compared` table said nothing about ' +
        'the shot (issue #36)',
    );
  } else {
    bad++;
    console.log(
      `  FAIL  C14_A_DEFECT_BETWEEN_THE_STILLS_IS_LOUD_ON_THE_SHEET: faithful sheet ${JSON.stringify(goodSheet)}, ` +
        `mutant sheet ${JSON.stringify(badSheet)}, stills ${goodStills?.toFixed(2) ?? 'n/a'} against ` +
        `${badStills?.toFixed(2) ?? 'n/a'}, worst tile at ${(middle * 100).toFixed(0)}% of the shot`,
    );
  }

  // --- and a sheet that is not a grid of these frames is refused, by name ------
  // The negative control, and it guards the failure that would be worst: a grid
  // read wrong by one pixel puts every tile a little off its own frame and reports
  // the offset as motion, on every frame of the shot at once. So the geometry is
  // derived from the sheet's own dimensions and REFUSED when they are not a grid of
  // this many tiles at these frames' aspect — with the file named, because the
  // author's next move is to re-render the set.
  const strayFrames = buildSheetFixture(faithful, SHEET_SET, SHEET_STRAY_COLUMN);
  const strayReport = checkAgainstFrames({ ...faithful, framesDir: strayFrames });
  const strayAnim = comparedSets(strayReport)[0] ?? null;
  const strayOk =
    strayAnim !== null &&
    strayAnim.sheet === null &&
    strayAnim.compared === 2 &&
    strayAnim.notes.some((note) => note.includes(SHEET_FILE) && note.includes('not a grid'));
  if (strayOk) {
    console.log(
      `  PASS  C15_A_SHEET_THAT_IS_NOT_A_GRID_OF_THESE_FRAMES_IS_REFUSED  ` +
        `(+${SHEET_STRAY_COLUMN} px of width: no sheet figure, and the note names ${SHEET_FILE})`,
    );
    console.log(
      '          origin: a grid read wrong by a pixel reports a constant offset as motion on every frame of the shot',
    );
  } else {
    bad++;
    console.log(
      `  FAIL  C15_A_SHEET_THAT_IS_NOT_A_GRID_OF_THESE_FRAMES_IS_REFUSED: sheet ` +
        `${JSON.stringify(strayAnim?.sheet ?? null)}, notes ${JSON.stringify(strayAnim?.notes ?? [])}`,
    );
  }

  // A fractional count can round up to the very same grid, then divide an
  // integer number of tile measurements by a fractional denominator.
  {
    const file = join(sheetFrames, FRAMES_SIDECAR);
    const original = readFileSync(file, 'utf8');
    const sidecar = JSON.parse(original) as FramesSidecar;
    const sampled = sidecar.sets[0].sampled - 0.5;
    sidecar.sets[0].sampled = sampled;
    let shot: AnimationCheck | undefined;
    try {
      writeFileSync(file, JSON.stringify(sidecar));
      shot = comparedSets(checkAgainstFrames({ ...faithful, framesDir: sheetFrames }))[0];
    } finally {
      writeFileSync(file, original);
    }
    const named = shot?.notes.find((note) =>
      note.includes(SHEET_FILE) && note.includes(`sampled=${sampled}`) && note.includes('positive safe integers'),
    );
    const square = new Plate(8 + 2 * SHEET_GAP, 8 + 2 * SHEET_GAP);
    const pair = new Plate(square.width, 2 * (8 + SHEET_GAP) + SHEET_GAP);
    const invalid = [NaN, Infinity, -Infinity, -0, 8.5].filter((size) =>
      sheetGeometry(square, 1, size, 8) !== null || sheetGeometry(square, 1, 8, size) !== null,
    );
    bad += reportCase(
      'C46_SHEET_GRID_REQUIRES_WHOLE_COUNTS_AND_PIXEL_DIMENSIONS',
      shot?.sheet === null && shot.compared === 2 && named !== undefined &&
        invalid.length === 0 && sheetGeometry(square, 1, 8, 8)?.tileScale === 1 &&
        sheetGeometry(pair, 1.5, 8, 8) === null && sheetGeometry(pair, 2, 8, 8)?.rows === 2,
      `stills ${shot?.compared}, sheet tiles ${shot?.sheet?.tiles ?? 'none'}, accepted invalid sizes [${invalid.join(', ')}], ` +
        (named ?? `missing refusal for sampled=${sampled}`),
      'a non-finite scale or a fractional divisor makes the sheet figure meaningless',
    );
  }

  // --- the MAE-refined final pass: a constant pixel is not motion -------------
  // Issue #146. A settled extent fit can still leave a CONSTANT translation of a
  // pixel or two, and on a hard shot that constant is a tenth of the headline
  // figure — spineboy's `death` reads 54.31 at its fitted box and 48.47 one pixel
  // away, with the per-frame remainder an order of magnitude smaller. So the
  // framing gets one last pass that searches whole-pixel offsets against the
  // reported figure itself.
  //
  // The fixture is the faithful rig with ONE part displaced, which is the shape
  // that produces the defect: the fit registers extent, so a silhouette that
  // differs anywhere pulls the best fit of the extents away from the best
  // alignment of the pictures. Three numbers make the claim, and the third is why
  // this is a control rather than "a number went down":
  //
  //   * `before` — the figure at the fitted box, i.e. what this tool reported
  //     before this pass existed;
  //   * `after`  — the same figure with the best constant taken out;
  //   * `truth`  — the same candidate PINNED to the box `frames.json` records,
  //     which is where the frames were actually drawn and is not an estimate.
  //
  // A pass that merely lowered a number could move `after` anywhere. This one has
  // to move it TOWARDS `truth`, and at `truth` itself it has to find nothing —
  // otherwise what it is removing is the candidate's own displaced part rather
  // than the fit's floor.
  const displaced = compileTranscription(null);
  const displacedText = offsetOneChain(displaced.skeletonText, 'square', REFINE_PART_OFFSET, 0);
  const refinedReport = checkAgainstFrames({
    ...displaced,
    skeletonText: displacedText,
    framesDir: CHECK_FRAMES,
  });
  const truthReport = checkAgainstFrames({
    ...displaced,
    skeletonText: displacedText,
    framesDir: CHECK_FRAMES,
    viewport: sidecarViewport(),
  });
  const refinements = comparedSets(refinedReport).map((a) => a.framingFit?.refinement ?? null);
  const truthRefinements = comparedSets(truthReport).map((a) => a.framingFit?.refinement ?? null);
  const closer = comparedSets(refinedReport).map((_anim, i) => {
    const r = refinements[i];
    const truth = comparedSets(truthReport)[i]?.meanMaeReference ?? null;
    if (!r || truth === null) return null;
    return { r, truth, gained: Math.abs(r.before - truth) - Math.abs(r.after - truth) };
  });
  const refinedOk =
    refinements.length > 0 &&
    framedBy(refinedReport, 'candidate-pixels', 'derived') &&
    refinements.every((r) => r !== null && r.applied && (r.dx !== 0 || r.dy !== 0) && r.after < r.before) &&
    closer.every((c) => c !== null && c.gained > 0) &&
    // ...and re-measuring at the box it chose reproduces what the search promised,
    // which is the property that lets a 25-offset search cost one render a frame.
    comparedSets(refinedReport).every(
      (anim, i) => Math.abs(anim.meanMaeReference - (refinements[i] as { after: number }).after) <= REFINE_REPORT_TOLERANCE,
    ) &&
    // At the box the frames were drawn at there is no constant left to take.
    truthRefinements.every((r) => r !== null && r.dx === 0 && r.dy === 0 && r.declined === 'identity');
  if (refinedOk) {
    const first = refinements[0] as { dx: number; dy: number; before: number; after: number };
    const truth = (closer[0] as { truth: number }).truth;
    console.log(
      `  PASS  C12_A_CONSTANT_FRAMING_PIXEL_IS_TAKEN_OUT_OF_THE_FIGURE  ` +
        `(one part +${REFINE_PART_OFFSET} units: refined by ${first.dx}, ${first.dy} px, ` +
        `${first.before.toFixed(2)} → ${first.after.toFixed(2)} against ${truth.toFixed(2)} at the frames' own box, ` +
        'which reports no constant of its own)',
    );
    console.log(
      "          origin: spineboy's `death` read 54.31 at a settled fit and 48.47 one pixel away, and a loop reads " +
        'that difference as motion (issue #146)',
    );
  } else {
    bad++;
    console.log(
      `  FAIL  C12_A_CONSTANT_FRAMING_PIXEL_IS_TAKEN_OUT_OF_THE_FIGURE: framing ` +
        `${JSON.stringify(comparedSets(refinedReport).map((a) => a.framing))}, refinements ` +
        `${JSON.stringify(refinements)}, closer-to-truth ${JSON.stringify(closer.map((c) => c?.gained ?? null))}, ` +
        `at the declared box ${JSON.stringify(truthRefinements.map((r) => r?.declined ?? null))}`,
    );
  }

  // --- and it invents no offset where there is none ---------------------------
  // The negative control for C12, in three halves, because there are three ways
  // for this pass to be worse than not having it. A faithful candidate framed by
  // the frames' own box must come back the exact identity — that is issue #146's
  // own `idle`-class control. The same rig moved BODILY must too, and that half is
  // the sharper one: its box is FITTED, so it proves the pass is not simply firing
  // wherever a fit was involved — a pure translation is the one thing the extent
  // fit recovers exactly, and there is nothing left for a constant to buy.
  //
  // The third half is the positive control for the search itself, without which
  // the two above would also pass on a pass that could not find anything at all:
  // the same faithful rig, PINNED two pixels off the box the frames were drawn at,
  // has to find those two pixels — and must still not apply them, because a pin is
  // the author's claim and nothing here overrides it.
  const declared = sidecarViewport();
  const declaredScale = comparedSets(faithfulReport)[0]?.viewport.scale ?? 0;
  const offBy = declaredScale > 0 ? REFINE_PIN_PIXELS / declaredScale : 0;
  const pinnedOff = checkAgainstFrames({
    ...faithful,
    framesDir: CHECK_FRAMES,
    viewport: { ...declared, x: declared.x - offBy },
  });
  const faithfulRefinements = comparedSets(faithfulReport).map((a) => a.framingFit?.refinement ?? null);
  const movedRefinements = comparedSets(movedReport).map((a) => a.framingFit?.refinement ?? null);
  const pinnedRefinements = comparedSets(pinnedOff).map((a) => a.framingFit?.refinement ?? null);
  const identityEverywhere = (
    rows: Array<{ dx: number; dy: number; declined: string | null } | null>,
  ): boolean => rows.length > 0 && rows.every((r) => r !== null && r.dx === 0 && r.dy === 0 && r.declined === 'identity');
  const inventsNothingOk =
    identityEverywhere(faithfulRefinements) &&
    identityEverywhere(movedRefinements) &&
    pinnedRefinements.length > 0 &&
    pinnedRefinements.every(
      // −2 and not +2: `projector` is px = (wx − minX)·k, so a box whose origin is
      // two pixels' worth of world to the LEFT draws its content two pixels to the
      // right, and the offset that would bring it back is negative. Asserting the
      // sign rather than the magnitude is what makes this control catch an
      // inversion in the search or in `shiftViewport`.
      (r) => r !== null && !r.applied && r.declined === 'pinned' && r.dx === -REFINE_PIN_PIXELS && r.dy === 0,
    );
  if (inventsNothingOk) {
    const found = pinnedRefinements[0] as { dx: number; dy: number; before: number; after: number };
    console.log(
      `  PASS  C13_THE_REFINED_PASS_INVENTS_NO_OFFSET  ` +
        `(faithful and +${FRAMING_MOVE}-units-moved both come back the exact identity; pinned ` +
        `${REFINE_PIN_PIXELS} px off, it finds ${found.dx}, ${found.dy} px — ${found.before.toFixed(2)} → ` +
        `${found.after.toFixed(2)} — and does not apply it)`,
    );
    console.log(
      '          origin: a framing pass that moves a right answer is worse than no pass at all, and a pin is a claim ' +
        'the tool does not overrule',
    );
  } else {
    bad++;
    console.log(
      `  FAIL  C13_THE_REFINED_PASS_INVENTS_NO_OFFSET: faithful ${JSON.stringify(faithfulRefinements)}, moved ` +
        `${JSON.stringify(movedRefinements)}, pinned ${REFINE_PIN_PIXELS} px off ${JSON.stringify(pinnedRefinements)}`,
    );
  }

  // --- the extent test does not punish a silhouette for the coordinates ------
  // Issue #194. The declared-box test is on EXTENT, and `fitFraming` registers
  // extent — so a candidate whose union content box differs by a few per cent at
  // the extremes reads as a few per cent of scale, which is arithmetically what a
  // units error reads as, and the frames' own box is refused for a candidate that
  // is in the frames' own coordinates. Rung 7 is that case on all twelve of its
  // sets, and pinning the declared box there reads better on every one of them, by
  // 0.28 to 2.01 MAE over the reference's own pixels.
  //
  // The fixture displaces ONE part far enough that no similarity can reconcile the
  // two extents (`SPREAD_PART_OFFSET`), and the claim is the one C05 makes for a
  // coincident candidate: taking the box is worth exactly what pinning it by hand
  // is worth. Its negatives are already above — C04's rig at other units and C06's
  // rig 300 units away must both still be REFUSED, and are — and the third leg
  // here is the same fixture moved, so "extent-spread takes the box" cannot be
  // "the box is always taken". Remove either half of the clause and the framing
  // comes back `candidate-pixels` and this fires.
  const spread = compileTranscription(null);
  const spreadText = offsetOneChain(spread.skeletonText, 'square', SPREAD_PART_OFFSET, 0);
  const spreadReport = checkAgainstFrames({ ...spread, skeletonText: spreadText, framesDir: CHECK_FRAMES });
  const spreadPinned = checkAgainstFrames({
    ...spread,
    skeletonText: spreadText,
    framesDir: CHECK_FRAMES,
    viewport: sidecarViewport(),
  });
  const spreadMoved = checkAgainstFrames({
    ...spread,
    skeletonText: moveWholeRig(spreadText, FRAMING_MOVE, FRAMING_MOVE),
    framesDir: CHECK_FRAMES,
  });
  const probes = comparedSets(spreadReport).map((a) => a.declaredBox);
  const spreadGaps = comparedSets(spreadReport).map((anim, i) =>
    Math.abs(anim.meanMaeReference - (comparedSets(spreadPinned)[i]?.meanMaeReference ?? Number.NaN)),
  );
  const spreadOk =
    probes.length > 0 &&
    framedBy(spreadReport, 'frames-viewport', 'declared') &&
    probes.every((p) => p !== null && p.taken && p.clause === 'extent-spread' && p.distance > 1 && p.rms > 1) &&
    spreadGaps.every((gap) => gap <= SPREAD_MAE_TOLERANCE) &&
    // The tolerance says so when it engages: a number without its convention is
    // the defect, not the number.
    comparedSets(spreadReport).every((anim) => anim.notes.some((note) => note.includes('EXTENT-SPREAD'))) &&
    // ...and it is a tolerance, not a default.
    framedBy(spreadMoved, 'candidate-pixels', 'derived');
  if (spreadOk) {
    const p = probes[0] as { distance: number; rms: number; reach: number };
    console.log(
      `  PASS  C16_A_SILHOUETTE_SPREAD_DOES_NOT_COST_THE_FRAMES_OWN_BOX  ` +
        `(one part +${SPREAD_PART_OFFSET} units: a fit at the declared box asks ${p.distance.toFixed(2)} px within ` +
        `${p.reach.toFixed(2)} and leaves ${p.rms.toFixed(2)} px rms, so the box is taken and reads within ` +
        `${SPREAD_MAE_TOLERANCE} of pinning it by hand; the same rig moved +${FRAMING_MOVE} units is still fitted)`,
    );
    console.log(
      '          origin: rung 7 was refused the frames\' own box on all 12 sets, on extent, and pinning it read ' +
        'better on every one (issue #194)',
    );
  } else {
    bad++;
    console.log(
      `  FAIL  C16_A_SILHOUETTE_SPREAD_DOES_NOT_COST_THE_FRAMES_OWN_BOX: framing ` +
        `${JSON.stringify(comparedSets(spreadReport).map((a) => `${a.dir}:${a.framing}/${a.framingFit?.source ?? null}`))}, ` +
        `probes ${JSON.stringify(probes)}, gaps ${JSON.stringify(spreadGaps.map((g) => Number(g.toFixed(3))))}, ` +
        `moved ${JSON.stringify(comparedSets(spreadMoved).map((a) => a.framing))}, reach ${EXTENT_SPREAD_REACH}`,
    );
  }

  // --- a texture-only substitution leaves the geometry alone -----------------
  // Issue #199. The atlas-floor recipe used to be run as `check --atlas <the
  // example's own>`, and that re-loads the skeleton against it — so a `rotate:` or
  // a trim in the substituting pack re-seats every region attachment's quad and the
  // diagnostic substitutes GEOMETRY as well as texels. Measured on rung 7, whose
  // pack is `rotate: 270` and trimmed, it sends the reported MAE *up* on every set,
  // which a texture floor cannot do: a coarser texture can only explain error.
  //
  // The fixture is the candidate's own art repacked rotated and trimmed
  // (`repackRotatedTrimmed`) — the SAME texels in a different place — so a
  // texture-only substitution must draw almost the same picture and the floor must
  // be near zero. The control that makes it mean something is the other half: the
  // same atlas down the `--atlas` path has to MOVE the picture, or "the geometry did
  // not move" would be indistinguishable from a substitution that does nothing.
  const repacked = repackRotatedTrimmed(spread.atlasText, spread.atlasDir);
  // The claim itself, asserted on the geometry rather than inferred from the
  // picture: every world vertex of every piece survives the substitution
  // unchanged, and only the page and the UVs move.
  const posed = posableFromText(spread.skeletonText, spread.atlasText, spread.atlasDir);
  const before = sampleAnimation(posed.data, posed.data.animations[0].name, PROTOCOL_FPS, { texture: true });
  const substitution = textureSubstitutionFromText(repacked.atlasText, repacked.atlasDir);
  let verticesMoved = 0;
  let uvsHeld = 0;
  for (const frame of before) {
    const after = substituteTexture(frame, substitution);
    for (let i = 0; i < frame.pieces.length; i++) {
      const mine = frame.pieces[i];
      const theirs = after.frame.pieces[i];
      if (mine.world.length !== theirs.world.length) verticesMoved++;
      else for (let v = 0; v < mine.world.length; v++) if (mine.world[v] !== theirs.world[v]) verticesMoved++;
      if (mine.page === theirs.page) uvsHeld++;
      else for (let v = 0; v < mine.uvs.length; v++) if (mine.uvs[v] === theirs.uvs[v]) uvsHeld++;
    }
  }
  const textureOnly = checkAgainstFrames({
    ...spread,
    framesDir: CHECK_FRAMES,
    textureFrom: { ...repacked, label: 'repacked.atlas' },
  });
  const viaAtlas = checkAgainstFrames({ ...spread, ...repacked, framesDir: CHECK_FRAMES });
  const geometryMoved = comparedSets(viaAtlas).map((anim, i) =>
    Math.abs(anim.meanMaeReference - (comparedSets(spreadFaithfulFor(spread))[i]?.meanMaeReference ?? Number.NaN)),
  );
  const floors = comparedSets(textureOnly).map((a) => a.textureFloor);
  const unmatchedRegions = textureOnly.textureFrom?.unmatched ?? ['(no report)'];
  const textureOnlyOk =
    floors.length > 0 &&
    unmatchedRegions.length === 0 &&
    // not one vertex moved, and not one UV stayed
    verticesMoved === 0 &&
    uvsHeld === 0 &&
    floors.every((t) => t !== null && t.floor <= REPACK_FLOOR) &&
    // The graded figures are untouched: this is additive reporting, and `mae` keeps
    // its meaning to the last decimal.
    comparedSets(textureOnly).every(
      (anim, i) => anim.meanMaeReference === (comparedSets(spreadFaithfulFor(spread))[i]?.meanMaeReference ?? Number.NaN),
    ) &&
    // ...and the old path does move the picture, on the same atlas.
    geometryMoved.every((moved) => moved > REPACK_GEOMETRY_MOVE);
  if (textureOnlyOk) {
    console.log(
      `  PASS  C17_A_TEXTURE_ONLY_SUBSTITUTION_LEAVES_THE_GEOMETRY_ALONE  ` +
        `(the same art repacked rotate: 270 + trimmed: not one of ${before.length} frame(s)' world vertices moved ` +
        'and not one UV stayed, floor ' +
        `${(floors[0] as { floor: number }).floor.toFixed(2)} and every graded figure identical, where loading the ` +
        `same atlas as the candidate's own moves them ${geometryMoved.map((m) => m.toFixed(2)).join(' / ')} MAE)`,
    );
    console.log(
      "          origin: rung 7's `--atlas` floor diagnostic sent the MAE up on every set, which is geometry rather " +
        'than texture (issue #199)',
    );
  } else {
    bad++;
    console.log(
      `  FAIL  C17_A_TEXTURE_ONLY_SUBSTITUTION_LEAVES_THE_GEOMETRY_ALONE: ${verticesMoved} vertex/vertices moved, ` +
        `${uvsHeld} UV(s) held, floors ${JSON.stringify(floors)}, ` +
        `unmatched ${JSON.stringify(unmatchedRegions)}, graded ` +
        `${JSON.stringify(comparedSets(textureOnly).map((a) => a.meanMaeReference))} against ` +
        `${JSON.stringify(comparedSets(spreadFaithfulFor(spread)).map((a) => a.meanMaeReference))}, --atlas moved ` +
        `${JSON.stringify(geometryMoved.map((m) => Number(m.toFixed(2))))} (needs > ${REPACK_GEOMETRY_MOVE})`,
    );
  }

  // --- and the resampling is ATTRIBUTED rather than left in the figure -------
  // Issue #171, measured twice before it was filed: the ladder's examples ship
  // packed atlases at `scale: 0.4`–`0.5` and rigc has no packer, so a candidate
  // samples the loose art at twice the resolution and about two thirds of the
  // reported MAE is resampling that no key can move. Nothing in the report said so.
  //
  // Three legs, and the second is what makes this a decomposition rather than a
  // second number: the bound `|mae − aboveFloor| ≤ floor` is the triangle
  // inequality on the same pixels, so it is arithmetic and holds exactly. The third
  // is the identity control — substituting the candidate's OWN atlas has to report
  // a floor of exactly nothing, which a mis-wired substitution cannot do.
  const ladderAtlas = join(resolve(ROOT, 'examples/3-timing-and-spacing/export'), '3-timing-and-spacing.atlas');
  const attributed = existsSync(ladderAtlas)
    ? checkAgainstFrames({
        ...spread,
        framesDir: CHECK_FRAMES,
        textureFrom: { atlasText: readFileSync(ladderAtlas, 'utf8'), atlasDir: dirname(ladderAtlas), label: ladderAtlas },
      })
    : null;
  const itself = checkAgainstFrames({
    ...spread,
    framesDir: CHECK_FRAMES,
    textureFrom: { atlasText: spread.atlasText, atlasDir: spread.atlasDir, label: 'its own' },
  });
  const bounded = attributed === null ? [] : comparedSets(attributed);
  const attributedOk =
    attributed !== null &&
    bounded.length > 0 &&
    attributed.textureFrom !== null &&
    attributed.textureFrom.scales.length > 0 &&
    bounded.every((anim) => {
      const t = anim.textureFloor;
      if (t === null) return false;
      const explained = anim.meanMae - t.aboveFloor;
      return (
        t.floor >= 0 &&
        t.aboveFloor >= 0 &&
        // the bound, in both directions
        Math.abs(explained) <= t.floor + FLOOR_BOUND_TOLERANCE &&
        // a floor can only EXPLAIN error, never add it
        t.aboveFloor < anim.meanMae &&
        // and on this pack it explains most of the figure
        explained >= FLOOR_SHARE * anim.meanMae
      );
    }) &&
    // The identity control: its own texels, so there is nothing to attribute.
    comparedSets(itself).every((anim) => {
      const t = anim.textureFloor;
      return t !== null && t.floor === 0 && t.floorReference === 0 && t.aboveFloor === anim.meanMae;
    });
  if (attributedOk) {
    const first = bounded[0];
    const t = first.textureFloor as { floor: number; aboveFloor: number };
    console.log(
      `  PASS  C18_THE_TEXTURE_RESAMPLING_IS_ATTRIBUTED_NOT_LEFT_IN_THE_MAE  ` +
        `(scale: ${(attributed as CheckReport).textureFrom?.scales.join(', ')} pack: MAE ${first.meanMae.toFixed(2)} ` +
        `= ${(first.meanMae - t.aboveFloor).toFixed(2)} texture + ${t.aboveFloor.toFixed(2)} above a floor of ` +
        `${t.floor.toFixed(2)}, bound |MAE − above| ≤ floor holds; its own atlas reports a floor of exactly 0)`,
    );
    console.log(
      '          origin: rung 3 read MAE 6.13 from the loose art and 2.25 through the supplied pack, and the report ' +
        'attributed none of it (issue #171)',
    );
  } else if (attributed === null) {
    console.log(`  SKIP  C18_THE_TEXTURE_RESAMPLING_IS_ATTRIBUTED_NOT_LEFT_IN_THE_MAE  (no example corpus at ${ladderAtlas})`);
  } else {
    bad++;
    console.log(
      `  FAIL  C18_THE_TEXTURE_RESAMPLING_IS_ATTRIBUTED_NOT_LEFT_IN_THE_MAE: ` +
        `${JSON.stringify(bounded.map((a) => ({ mae: a.meanMae, floor: a.textureFloor })))}, own-atlas ` +
        `${JSON.stringify(comparedSets(itself).map((a) => ({ mae: a.meanMae, floor: a.textureFloor })))}, ` +
        `report ${JSON.stringify(attributed.textureFrom)}`,
    );
  }

  // --- C19-C24: the identity run, and what an author reads off it -----------
  //
  // 🧭 Everything below is one measurement taken three times: a shipped example
  // built, rendered, and checked against **its own frames**, then the same
  // comparison for two builds that differ from it in one stated way each. That
  // triple is what an authoring loop actually does — issue #678 is what it cost
  // that none of it was gated.
  {
    const say = (name: string, ok: boolean, detail: string, why: string): void => {
      bad += reportCase(name, ok, detail, why);
    };
    const motionText = readFileSync(join(IDENTITY_EXAMPLE, 'motion.json'), 'utf8');
    const identity = buildIdentityExample(null);
    const frames = renderOwnFrames(identity, IDENTITY_FPS);
    const curve = buildIdentityExample(reverseEasings(motionText));
    const movedKey = moveOneKeyLater(motionText, IDENTITY_KEY_SHIFT);
    const moved = buildIdentityExample(movedKey.text);
    const identityReport = checkAgainstFrames({ ...identity, framesDir: frames });
    const curveReport = checkAgainstFrames({ ...curve, framesDir: frames });
    const movedReport = checkAgainstFrames({ ...moved, framesDir: frames });
    const identitySets = comparedSets(identityReport);
    const i = checkExtremes(identityReport);
    const c = checkExtremes(curveReport);
    const m = checkExtremes(movedReport);

    // --- C19: the sentinel is a sentence, not a frame index ----------------
    //
    // `worstMaeFrame` is -1 when no compared frame differs at all, and the line
    // used to run it through `padStart(4, '0')` and print `at f00-1`. The
    // unguarded rendering is DERIVED here rather than typed, so a change to the
    // padding cannot leave this case looking for a string nothing would print.
    const sentinelRendering = (frame: number): string => `f${String(frame).padStart(4, '0')}`;
    const identityLines = checkLines(identityReport);
    // The plant: a set whose worst frame is real, forced onto the sentinel. It
    // breaks the DATA and leaves the formatter alone, which is what makes this
    // two-sided — the identity leg alone would pass on a formatter that special-
    // cased a zero MAE instead of the frame index.
    const forced = {
      ...curveReport,
      animations: curveReport.animations.map((anim) => ({ ...anim, worstMaeFrame: -1 })),
    };
    const forcedLines = checkLines(forced);
    const maeLines = (lines: string[]): string[] => lines.filter((line) => /^ {5}MAE\s/.test(line));
    const sentinelProbes = [
      ...(identitySets.length > 0 && identitySets.every((anim) => anim.worstMaeFrame < 0)
        ? []
        : [
            `the identity run did not come out exact (${identitySets
              .map((anim) => `${anim.dir} worst frame ${anim.worstMaeFrame}`)
              .join(', ')}), so nothing here exercised the sentinel at all`,
          ]),
      ...identityLines
        .filter((line) => line.includes(sentinelRendering(-1)))
        .map((line) => `the identity report prints "${sentinelRendering(-1)}": ${line.trim().slice(0, 96)}`),
      ...maeLines(identityLines)
        .filter((line) => !line.includes('exact'))
        .map((line) => `an identity MAE line names a frame instead of saying it is exact: ${line.trim().slice(0, 96)}`),
      ...(curveReport.animations.some((anim) => anim.worstMaeFrame >= 0)
        ? forcedLines
            .filter((line) => line.includes(sentinelRendering(-1)))
            .map((line) => `the forced sentinel still prints "${sentinelRendering(-1)}": ${line.trim().slice(0, 96)}`)
        : ['no set of the curve mutant carries a real worst frame, so the sentinel could not be forced onto one']),
    ];
    const sentinelHeld = sentinelProbes.length === 0;
    say(
      'C19_AN_EXACT_RUN_NAMES_NO_FRAME_INDEX_THAT_CANNOT_EXIST',
      sentinelHeld,
      probeDetail(
        sentinelHeld,
        sentinelProbes,
        `${identitySets.length} identity set(s) report the sentinel and print ${maeLines(identityLines)
          .map((line) => line.trim().split('   ')[0])
          .join(' | ')}; forcing it onto ${forced.animations.length} set(s) that carry a real frame prints no ` +
          `"${sentinelRendering(-1)}" either`,
      ),
      'issue #678: the one report an agent calibrates on — the same build against its own frames — said `worst 0.00 ' +
        'at f00-1`, and the three other sentinels in this file were already guarded where they print',
    );

    // --- C20: the identity floor, bounded by the sub-pixel step ------------
    //
    // 🔒 The bound is `SUBPIXEL_CLAMP`'s and is imported rather than measured:
    // once the whole-pixel winner is the identity offset, all that is left is
    // the parabolic step, and that is clamped to half a pixel per axis. A
    // control that typed the figure this run happens to report would go red on
    // the next art and say nothing about why.
    const identityFloor = Math.hypot(SUBPIXEL_CLAMP, SUBPIXEL_CLAMP);
    const identityFloorProbes = [
      ...(identitySets.length === 0 ? ['no set was compared, so this control measured nothing'] : []),
      ...identitySets
        .filter((anim) => anim.worstMae !== 0 || anim.meanMae !== 0)
        .map(
          (anim) =>
            `${anim.dir} is not an identity: mean MAE ${anim.meanMae.toFixed(4)}, worst ${anim.worstMae.toFixed(4)}`,
        ),
      ...identitySets
        .filter((anim) => anim.framesWithoutDrift >= anim.compared)
        .map((anim) => `${anim.dir} attributed no slot in any of its ${anim.compared} frame(s), so no drift was read`),
      ...identitySets
        .filter((anim) => anim.worstDrift > identityFloor)
        .map(
          (anim) =>
            `${anim.dir} drifts ${anim.worstDrift.toFixed(2)} px on "${String(anim.worstDriftSlot)}" at ` +
            `f${anim.worstDriftFrame}, past the ${identityFloor.toFixed(4)} px a half-pixel sub-pixel step on each ` +
            'axis can reach — so the whole-pixel winner was not the identity offset',
        ),
    ];
    const floorHeld = identityFloorProbes.length === 0;
    say(
      'C20_THE_SAME_BUILD_AGAINST_ITS_OWN_FRAMES_DRIFTS_NO_FURTHER_THAN_THE_SUBPIXEL_STEP',
      floorHeld,
      probeDetail(
        floorHeld,
        identityFloorProbes,
        `${identitySets.length} set(s) at MAE 0 exactly, worst slot drift ${i.drift.toFixed(2)} px under the ` +
          `${identityFloor.toFixed(4)} px hypot(${SUBPIXEL_CLAMP}, ${SUBPIXEL_CLAMP}) the sub-pixel step is clamped to`,
      ),
      'issue #678: this reported 3.72 px on "ear_r" because the coarse sweep started at −radius and stepped by the ' +
        'stride, so the identity offset was on the lattice only when the stride divided the radius — and the ±1 ' +
        'refinement around a winner two pixels out cannot reach back to it',
    );

    // --- C21: and the floor is a floor because the mutants clear it --------
    const loudProbes = [
      ...(c.sets > 0 && m.sets > 0 ? [] : ['one of the two mutants compared no set at all']),
      ...(c.drift > identityFloor ? [] : [`the curve mutant drifts ${c.drift.toFixed(2)} px, inside the floor`]),
      ...(m.drift > identityFloor ? [] : [`the moved-key mutant drifts ${m.drift.toFixed(2)} px, inside the floor`]),
      ...(c.meanMae > i.meanMae && m.meanMae > i.meanMae
        ? []
        : [`a mutant reads no worse than the identity: ${c.meanMae.toFixed(2)} and ${m.meanMae.toFixed(2)} against ${i.meanMae.toFixed(2)}`]),
    ];
    // The other half of the card's claim, and the reason §9.2 does not send an
    // author to the drift column for this: the two mutants are different defects
    // and the drift reports almost the same number for both.
    const driftGap = Math.abs(c.drift - m.drift) / Math.max(c.drift, m.drift);
    const maeGap = Math.abs(c.meanMae - m.meanMae) / Math.max(c.meanMae, m.meanMae);
    const separationProbes = [
      ...(maeGap >= IDENTITY_DISCRIMINATION * driftGap
        ? []
        : [
            `the MAE separates the two mutants by ${(maeGap * 100).toFixed(1)}% of its own size and the drift by ` +
              `${(driftGap * 100).toFixed(1)}% — not the ${IDENTITY_DISCRIMINATION}x that makes the drift the column ` +
              'that cannot tell them apart',
          ]),
    ];
    const loudHeld = loudProbes.length === 0 && separationProbes.length === 0;
    say(
      'C21_BOTH_MUTANTS_CLEAR_THAT_FLOOR_AND_THE_DRIFT_COLUMN_CANNOT_SEPARATE_THEM',
      loudHeld,
      probeDetail(
        loudHeld,
        [...loudProbes, ...separationProbes],
        `reversed easings: MAE ${c.meanMae.toFixed(2)}, drift ${c.drift.toFixed(1)} px; ${movedKey.what}: MAE ` +
          `${m.meanMae.toFixed(2)}, drift ${m.drift.toFixed(1)} px — both past the ${identityFloor.toFixed(2)} px ` +
          `floor, and the MAE separates them by ${(maeGap * 100).toFixed(1)}% against the drift's ` +
          `${(driftGap * 100).toFixed(1)}%`,
      ),
      'a floor nothing crosses is not a floor. And the pair is what makes the floor worth stating: against no floor ' +
        'at all an agent reading 3.7 px on a correct rig cannot tell it from a defect',
    );

    // --- C22: the column that separates a wrong curve from a moved key -----
    //
    // ⭐ The negative leg is the load-bearing one. `per-frame` firing on the
    // reversed easings proves it can fire; staying silent on a build that is
    // loudly wrong in the MAE proves it is measuring the SPEED between frames
    // and not wrongness in general — which is the whole of what §9.2 now claims
    // for it.
    const changeOf = (report: CheckReport): { fired: number; pairs: number } =>
      comparedSets(report).reduce(
        (sum, anim) => ({ fired: sum.fired + anim.changeDisagreements, pairs: sum.pairs + anim.changePairs }),
        { fired: 0, pairs: 0 },
      );
    const identityChange = changeOf(identityReport);
    const curveChange = changeOf(curveReport);
    const movedChange = changeOf(movedReport);
    const columnProbes = [
      ...(curveChange.pairs > 0 && movedChange.pairs > 0
        ? []
        : ['a mutant had no adjacent pair to measure, so the column said nothing either way']),
      ...(curveChange.fired > 0
        ? []
        : [`the reversed easings disagree on none of ${curveChange.pairs} adjacent pair(s) — the column cannot fire`]),
      ...(movedChange.fired === 0
        ? []
        : [
            `the moved key disagrees on ${movedChange.fired} of ${movedChange.pairs} adjacent pair(s) — the column ` +
              'fires on a defect that changes no inter-frame speed, so it does not separate the two',
          ]),
      ...(identityChange.fired === 0
        ? []
        : [`the identity run disagrees on ${identityChange.fired} of ${identityChange.pairs} adjacent pair(s)`]),
      // 🔒 Without this the silent leg is vacuous: a "moved key" that moved
      // nothing would be silent here for the reason the identity is, and the
      // case would print the same PASS about a column that had measured a
      // correct rig twice.
      ...(m.meanMae > i.meanMae
        ? []
        : [
            `the moved key reads MAE ${m.meanMae.toFixed(2)} against the identity's ${i.meanMae.toFixed(2)}, so its ` +
              'silence in this column says nothing — there is no defect here for the column to have missed',
          ]),
    ];
    const columnHeld = columnProbes.length === 0;
    say(
      'C22_THE_PER_FRAME_COLUMN_FIRES_ON_A_REVERSED_CURVE_AND_IS_SILENT_ON_A_MOVED_KEY',
      columnHeld,
      probeDetail(
        columnHeld,
        columnProbes,
        `per-frame disagreements: identity ${identityChange.fired}/${identityChange.pairs}, reversed easings ` +
          `${curveChange.fired}/${curveChange.pairs}, ${movedKey.what} ${movedChange.fired}/${movedChange.pairs} — ` +
          `and the moved key reads MAE ${m.meanMae.toFixed(2)} against the identity's ${i.meanMae.toFixed(2)}, so ` +
          'its silence here is a reading and not an absence of a defect',
      ),
      'issue #678: of the three columns, the MAE differs 3x between these two mutants and the slot drift cannot tell ' +
        'them apart — `per-frame` is the one that names which kind of wrong it is, and §9.2 did not say so',
    );

    // --- C23-C24: what the page claims about its own exit code -------------
    //
    // 🔒 The two are one control in two halves and they are in this order for a
    // reason: `C24` MEASURES the exit codes and `C23` requires the page to name
    // the ones it measured. A page checked against a list typed here would be a
    // spelling test; checked against the run, it is a claim that can go stale
    // and be caught going stale.
    const absentFrames = join(mkdtempSync(join(harnessTemp(), 'rigc-identity-absent-')), 'not-a-frame-set');
    const observed = [
      {
        what: 'a comparison that ran, on the build with every easing reversed',
        run: runCli(['check', '--candidate', curve.atlasDir, '--frames', frames]),
        want: 0,
      },
      {
        what: 'a comparison that could not be made — frames that are not there',
        run: runCli(['check', '--candidate', identity.atlasDir, '--frames', absentFrames]),
        want: 1,
      },
      {
        what: 'a flag error — no --frames at all',
        run: runCli(['check', '--candidate', identity.atlasDir]),
        want: 2,
      },
    ];
    const help = runCli(['check', '--help']).stdout;
    // The notes region: everything the page prints after its own `--help` row.
    // Read off the printed page rather than off `COMMANDS`, for `CLI71`'s reason
    // — a wording that stops reaching the page has to fail here.
    const helpRows = help.split('\n');
    const notesFrom = helpRows.findIndex((line) => /^ {2}--help\s/.test(line));
    const notes = notesFrom < 0 ? '' : helpRows.slice(notesFrom + 1).join('\n');
    // The clause a sibling carries, taken off the sibling's own page. Typing it
    // here would make this case agree with itself about what the tree says.
    const siblingRow = runCli(['pose', '--help'])
      .stdout.split('\n')
      .find((line) => /^ {2}--max-residual\s/.test(line));
    const clause = siblingRow === undefined ? null : (siblingRow.split('; ').pop() ?? '').replace(/^it is /, '').trim();
    /** Does this page state the clause and every exit code the runs produced? */
    const audit = (page: string): string[] => [
      ...(clause === null
        ? ['`pose --help` prints no --max-residual row, so there is no sibling clause to require']
        : page.includes(clause)
          ? []
          : [`it does not carry the clause \`pose --help\` carries: "${clause}"`]),
      ...observed
        .filter((entry) => !new RegExp(`\\b${String(entry.run.status)}\\b`).test(page))
        .map((entry) => `it names no exit ${String(entry.run.status)}, which is what ${entry.what} produced`),
    ];
    const pageProbes = [
      ...(notesFrom < 0 ? ['`check --help` prints no --help row, so its notes region could not be found'] : []),
      ...audit(notes),
      // The plants, one per half, each removing something the page carries and
      // leaving the audit alone.
      ...(clause !== null && audit(notes.replace(clause, '')).length === 0
        ? ['the page with the sibling clause cut out of it still audits clean']
        : []),
      ...observed
        .filter(
          (entry) =>
            audit(notes.replace(new RegExp(`\\b${String(entry.run.status)}\\b`, 'g'), '')).length === 0,
        )
        .map((entry) => `the page with every \`${String(entry.run.status)}\` cut out of it still audits clean`),
    ];
    const pageHeld = pageProbes.length === 0;
    say(
      'C23_THE_CHECK_PAGE_CARRIES_THE_CLAUSE_ITS_SIBLINGS_CARRY_AND_NAMES_THE_EXIT_CODES_IT_USES',
      pageHeld,
      probeDetail(
        pageHeld,
        pageProbes,
        `\`check --help\` carries "${String(clause)}" — taken off \`pose --help\`, not typed here — and names exit ` +
          `${observed.map((entry) => String(entry.run.status)).join(', ')}; cutting the clause out of the page, and ` +
          'cutting out each of those codes in turn, faults it every time',
      ),
      'issue #678: `pose` and `chainfit` both say a threshold of theirs is a reporting threshold and not a pass bar, ' +
        '`check` has no such flag to hang it on, and so its page said nothing at all about whether any of its ' +
        'figures is a bar to beat',
    );

    const exitProbes = observed
      .filter((entry) => entry.run.status !== entry.want)
      .map((entry) => `${entry.what} exited ${String(entry.run.status)} where the page says ${String(entry.want)}`);
    const exitHeld = exitProbes.length === 0;
    say(
      'C24_A_COMPARISON_THAT_RAN_EXITS_ZERO_HOWEVER_LOUD_ITS_FIGURES_ARE',
      exitHeld,
      probeDetail(
        exitHeld,
        exitProbes,
        observed.map((entry) => `${entry.what}: exit ${String(entry.run.status)}`).join('; ') +
          ` — and that first run reports MAE ${c.meanMae.toFixed(2)} and a drift of ${c.drift.toFixed(1)} px`,
      ),
      'the exit code answers whether the comparison could be MADE, and nothing else. A run that graded would make ' +
        "every figure here a bar, which is the opposite of what `check` is for — and the build it exits 0 on is the " +
        'one the gate passed green and the pictures refute',
    );

    // --- C25-C30: the same floor, over every example the tree ships ---------
    //
    // 🧭 Everything above takes ONE example, and issue #698 is the bill for
    // that: `gallery/squash` cleared the floor §9.2 states and four of the other
    // six did not, printing 0.8-2.2 px against frames rendered from themselves.
    // The population here is the tree's own — `galleryExampleNames`, shared with
    // the gallery suite and `CUR13` — so an example added later is gated by
    // arriving rather than by somebody remembering to list it.
    const galleryRoot = resolve(ROOT, 'gallery');
    const shipped = galleryExampleNames(galleryRoot);
    /** One example checked against frames rendered from itself. */
    interface ShippedIdentity {
      example: string;
      animation: string;
      report: CheckReport;
    }
    const identities: ShippedIdentity[] = [];
    for (const example of shipped) {
      const build = buildIdentityExample(null, join(galleryRoot, example));
      const first = posableFromText(build.skeletonText, build.atlasText, build.atlasDir).data.animations[0];
      if (first === undefined) continue;
      identities.push({
        example,
        animation: first.name,
        report: checkAgainstFrames({ ...build, framesDir: renderOwnFrames(build, IDENTITY_FPS, first.name) }),
      });
    }
    /** Every track of every compared frame of one report. */
    const tracksOf = (report: CheckReport): SlotTrack[] =>
      comparedSets(report).flatMap((anim) => anim.frames.flatMap((frame) => frame.slots));

    // --- C25: the floor, on all of them ------------------------------------
    //
    // 🔒 `C20`'s bound, imported rather than typed, asked of the whole gallery.
    const shippedFloor = Math.hypot(SUBPIXEL_CLAMP, SUBPIXEL_CLAMP);
    const shippedProbes = [
      ...(identities.length === shipped.length && shipped.length > 0
        ? []
        : [`${identities.length} of ${shipped.length} shipped example(s) produced an identity run`]),
      ...identities
        .filter(({ report }) => comparedSets(report).some((anim) => anim.worstMae !== 0 || anim.meanMae !== 0))
        .map(({ example }) => `${example} is not an identity: its own frames differ from its own build`),
      ...identities
        .flatMap(({ example, report }) => comparedSets(report).map((anim) => ({ example, anim })))
        .filter(({ anim }) => anim.worstDrift > shippedFloor)
        .map(
          ({ example, anim }) =>
            `${example}/${anim.dir} drifts ${anim.worstDrift.toFixed(2)} px on "${String(anim.worstDriftSlot)}" at ` +
            `f${anim.worstDriftFrame}, past the ${shippedFloor.toFixed(4)} px a half-pixel sub-pixel step on each ` +
            'axis can reach',
        ),
    ];
    const shippedHeld = shippedProbes.length === 0;
    say(
      'C25_EVERY_EXAMPLE_THIS_TREE_SHIPS_DRIFTS_NO_FURTHER_THAN_THE_SUBPIXEL_STEP_AGAINST_ITS_OWN_FRAMES',
      shippedHeld,
      probeDetail(
        shippedHeld,
        shippedProbes,
        `${identities.length} example(s) at MAE 0 exactly, worst drift ` +
          `${Math.max(...identities.map(({ report }) => checkExtremes(report).drift)).toFixed(2)} px under the ` +
          `${shippedFloor.toFixed(4)} px hypot(${SUBPIXEL_CLAMP}, ${SUBPIXEL_CLAMP}) the sub-pixel step is clamped ` +
          `to: ${identities
            .map(({ example, report }) => `${example} ${checkExtremes(report).drift.toFixed(2)}`)
            .join(', ')}`,
      ),
      'issue #698: the floor §9.2 states was measured on one example and held there. Four of the seven shipped ' +
        'ones read 0.81, 1.11, 2.13 and 2.21 px against frames rendered from themselves, and the card that filed ' +
        'it read 21.5 px on art this repository does not carry',
    );

    // --- C26: and the reason, which is the half a bound cannot state --------
    //
    // ⭐ The mechanism rather than the symptom. `hypot(0.5, 0.5)` bounds a drift
    // only while the whole-pixel winner is the identity offset; the four that
    // broke the floor each had a residual field whose own minimum sat one or two
    // whole pixels off it, because the template carried samples the candidate
    // draws over itself and those match nothing at any offset. A control that
    // asked only for the figure would go green again on the next instrument that
    // happened to land under it.
    const shippedTemplates = identities.flatMap(({ example, report }) =>
      tracksOf(report)
        .filter((track) => track.method === 'template' && track.ambiguity === null)
        .map((track) => ({ example, track })),
    );
    const winnerProbes = [
      ...shippedTemplates
        .filter(({ track }) => track.wholePixel === null || driftBound(track) === null)
        .map(({ example, track }) => `${example}/"${track.slot}" reports a template match with no whole-pixel winner`),
      ...shippedTemplates
        .filter(({ track }) => track.wholePixel !== null && (track.wholePixel.dx !== 0 || track.wholePixel.dy !== 0))
        .map(
          ({ example, track }) =>
            `${example}/"${track.slot}" put the slot ${String(track.wholePixel?.dx)},${String(track.wholePixel?.dy)} ` +
            'whole pixel(s) from where the candidate drew it, on a frame that IS what the candidate drew',
        ),
      ...shippedTemplates
        .filter(({ track }) => (track.drift ?? 0) > (driftBound(track) ?? 0))
        .map(
          ({ example, track }) =>
            `${example}/"${track.slot}" drifts ${(track.drift ?? 0).toFixed(4)} px past its own stated bound of ` +
            `${(driftBound(track) ?? 0).toFixed(4)} px`,
        ),
    ];
    const winnerHeld = winnerProbes.length === 0;
    say(
      'C26_ON_AN_IDENTITY_RUN_EVERY_CORRELATION_LANDS_ON_THE_OFFSET_THE_CANDIDATE_DREW',
      winnerHeld,
      probeDetail(
        winnerHeld,
        winnerProbes,
        `${shippedTemplates.length} template match(es) across ${identities.length} example(s), every one of them ` +
          `at whole-pixel (0, 0) and inside its own bound — so the whole of every figure above is the sub-pixel step`,
      ),
      'issue #698: the bound is the clamp only while the whole-pixel winner is the identity, and nothing asserted ' +
        'the second half. The score field of the worst four had its own minimum 1-2 px off the origin',
    );

    // --- C27: a slot nothing of whose ink shows says so ---------------------
    //
    // 🧪 The fixture is one stated edit to a shipped example: its FIRST-drawn
    // slot moved to the end of the draw order, so the backdrop is painted over
    // everything. Derived rather than named — whichever slot a rig draws first
    // is the one this moves — and it needs no art, no coordinates and no second
    // spec in the tree.
    //
    // ⚠️ The positive control is in the same run and is what makes the case
    // two-sided: the slot that MOVED is now wholly visible, and it has to come
    // back with a drift. A matcher that had simply stopped answering would
    // satisfy the first half and fail this one.
    const drawOrder = JSON.parse(readFileSync(join(IDENTITY_EXAMPLE, 'rig.json'), 'utf8')) as {
      slots: Array<{ name: string }>;
    };
    const painter = drawOrder.slots.shift();
    drawOrder.slots.push(painter as { name: string });
    const buried = buildIdentityExample(null, IDENTITY_EXAMPLE, `${JSON.stringify(drawOrder, null, 2)}\n`);
    const buriedReport = checkAgainstFrames({
      ...buried,
      framesDir: renderOwnFrames(buried, IDENTITY_FPS),
    });
    const buriedTracks = tracksOf(buriedReport);
    const coveredPhrase = 'its drift is not measurable';
    const hidden = buriedTracks.filter(
      (track) => track.slot !== painter?.name && track.candidate !== null && track.drift === null,
    );
    const namedHidden = hidden.filter((track) => (track.ambiguity ?? '').includes(coveredPhrase));
    const painterTracks = buriedTracks.filter((track) => track.slot === painter?.name);
    const painterAnswered = painterTracks.filter((track) => track.drift !== null && track.ambiguity === null);
    const coveredProbes = [
      ...(painter === undefined ? ['the example declares no slots, so nothing could be buried'] : []),
      ...(hidden.length > 0
        ? []
        : ['moving the first-drawn slot to the end buried nothing — the fixture exercised no covered slot']),
      ...hidden
        .filter((track) => !(track.ambiguity ?? '').includes(coveredPhrase))
        .map(
          (track) =>
            `"${track.slot}" is drawn and unattributed and its reason never says the drift is not measurable: ` +
            `${(track.ambiguity ?? 'nothing at all').slice(0, 120)}`,
        ),
      ...(painterAnswered.length === painterTracks.length && painterTracks.length > 0
        ? []
        : [
            `"${String(painter?.name)}" is now on top of everything and ${painterTracks.length - painterAnswered.length}` +
              ` of its ${painterTracks.length} frame(s) still report no drift — the fixture buried the measure, not ` +
              'one slot',
          ]),
    ];
    const coveredHeld = coveredProbes.length === 0;
    say(
      'C27_A_SLOT_WHOSE_OWN_INK_NEVER_REACHES_THE_PICTURE_REPORTS_NO_DRIFT_AND_NAMES_WHY',
      coveredHeld,
      probeDetail(
        coveredHeld,
        coveredProbes,
        `"${String(painter?.name)}" moved to the end of ${IDENTITY_EXAMPLE.split('/').pop() ?? ''}'s draw order ` +
          `buries ${namedHidden.length} slot-frame(s), every one of which names its own pixel count and size as the ` +
          `reason; the slot that moved answers on all ${painterAnswered.length} of its frame(s)`,
      ),
      'a number printed for a part nothing can see is the same defect as a number printed for the wrong part — and ' +
        'correlating pixels nobody drew over anything is what moved the answer in the first place',
    );

    // --- C28: the two mutants still read a DISPLACEMENT ---------------------
    //
    // 🔒 #689's pair, asked the question the repair could have broken. Clearing
    // the floor is not enough on its own: the claim is that the correlation still
    // finds a part that MOVED, so each mutant's worst match has to land at a
    // whole-pixel winner that is not the identity. An instrument that had gone
    // blind would clear the floor by reporting nothing at all.
    const worstTrackOf = (report: CheckReport): SlotTrack | null => {
      for (const anim of comparedSets(report)) {
        const frame = anim.frames.find((f) => f.index === anim.worstDriftFrame);
        const track = frame?.slots.find((s) => s.slot === anim.worstDriftSlot) ?? null;
        if (track !== null) return track;
      }
      return null;
    };
    const mutants = [
      { what: 'reversed easings', report: curveReport, drift: c.drift },
      { what: movedKey.what, report: movedReport, drift: m.drift },
    ].map((entry) => ({ ...entry, track: worstTrackOf(entry.report) }));
    const displacementProbes = [
      ...mutants
        .filter((entry) => entry.drift <= identityFloor)
        .map((entry) => `${entry.what} drifts ${entry.drift.toFixed(2)} px, inside the identity floor`),
      ...mutants
        .filter((entry) => entry.track === null)
        .map((entry) => `${entry.what} names a worst slot no frame of its report carries`),
      ...mutants
        .filter(
          (entry) =>
            entry.track !== null &&
            entry.track.method === 'template' &&
            (entry.track.wholePixel === null || (entry.track.wholePixel.dx === 0 && entry.track.wholePixel.dy === 0)),
        )
        .map(
          (entry) =>
            `${entry.what}'s worst match is a correlation whose whole-pixel winner is the identity offset, so its ` +
            'whole figure is the sub-pixel step and no part was found to have moved',
        ),
    ];
    const displacementHeld = displacementProbes.length === 0;
    say(
      'C28_A_PART_THAT_REALLY_MOVED_IS_STILL_FOUND_WHOLE_PIXELS_AWAY',
      displacementHeld,
      probeDetail(
        displacementHeld,
        displacementProbes,
        mutants
          .map(
            (entry) =>
              `${entry.what}: ${entry.drift.toFixed(1)} px past the ${identityFloor.toFixed(2)} px floor, worst ` +
              `match by ${String(entry.track?.method)}` +
              (entry.track?.wholePixel === null || entry.track?.wholePixel === undefined
                ? ''
                : ` at whole-pixel (${entry.track.wholePixel.dx}, ${entry.track.wholePixel.dy})`),
          )
          .join('; '),
      ),
      'issue #698: masking the template to what shows is a repair that could have bought the floor by measuring ' +
        'less. These two builds are wrong in a way that moves a part, and the column still says so',
    );

    // --- C29: the line an author reads the figure against -------------------
    //
    // 🔒 `C19`'s shape: the rendering is DERIVED from the track and the data is
    // what the plant breaks. The bound is recomputed here off `wholePixel` and
    // the imported clamp, so a formatter that printed a plausible constant is
    // caught, and a report whose worst track is forced onto a displaced winner
    // has to print the other sentence and a larger figure.
    // 🚨 It takes a nullable track on purpose. Written to take a `SlotTrack` and
    // called with `identityWorst as SlotTrack` in the clean detail, it THREW on
    // the plant that leaves the identity with nothing attributed — and a control
    // that throws is not a control, it is a run that stopped. `probeDetail`
    // builds the clean string whether or not the probe list is empty, so every
    // term in it has to survive the data any plant can produce.
    const boundOf = (track: SlotTrack | null): number =>
      track === null
        ? 0
        : Math.hypot(
            Math.abs(track.wholePixel?.dx ?? 0) + SUBPIXEL_CLAMP,
            Math.abs(track.wholePixel?.dy ?? 0) + SUBPIXEL_CLAMP,
          );
    // The report's own line and not the footer's prose about it: the footer names
    // the same phrase, and a filter that caught both would let the plant below be
    // satisfied by a sentence nothing measured.
    const boundLines = (report: CheckReport): string[] =>
      checkLines(report).filter((line) => /^ +⤷ bounded by /.test(line));
    const identityBoundLines = boundLines(identityReport);
    const identityWorst = worstTrackOf(identityReport);
    /** The same report with its worst track pushed one whole pixel off the identity. */
    const displaced = {
      ...identityReport,
      animations: identityReport.animations.map((anim) => ({
        ...anim,
        frames: anim.frames.map((frame) => ({
          ...frame,
          slots: frame.slots.map((slot) =>
            slot.slot === anim.worstDriftSlot && slot.wholePixel !== null
              ? { ...slot, wholePixel: { dx: slot.wholePixel.dx + 1, dy: slot.wholePixel.dy } }
              : slot,
          ),
        })),
      })),
    };
    const lineProbes = [
      ...(identityWorst === null ? ['the identity run names no worst track, so no line could be read'] : []),
      ...(identityBoundLines.length > 0 ? [] : ['the identity report prints no `⤷ bounded by` line at all']),
      ...(identityWorst === null || identityWorst.method !== 'template'
        ? []
        : identityBoundLines.some((line) => line.includes(boundOf(identityWorst).toFixed(2)))
          ? []
          : [
              `no printed line carries the bound this track's own winner gives it, ` +
                `${boundOf(identityWorst).toFixed(2)} px: ${identityBoundLines.map((l) => l.trim()).join(' | ')}`,
            ]),
      ...(identityWorst !== null && identityWorst.wholePixel !== null
        ? boundLines(displaced).some((line) => line.includes(boundOf(identityWorst).toFixed(2)))
          ? [
              'a worst track forced one whole pixel off the identity still prints the identity bound, so the line is ' +
                'not read off the track',
            ]
          : []
        : []),
    ];
    const lineHeld = lineProbes.length === 0;
    say(
      'C29_THE_DRIFT_A_RUN_PRINTS_CARRIES_THE_BOUND_ITS_OWN_MATCH_GIVES_IT',
      lineHeld,
      probeDetail(
        lineHeld,
        lineProbes,
        `${identityBoundLines.length} line(s) reading "${identityBoundLines
          .map((line) => line.trim().slice(0, 56))
          .join(' | ')}", which is the ${boundOf(identityWorst).toFixed(2)} px this track's own ` +
          `whole-pixel winner gives it; forcing that winner one pixel off the identity prints "${boundLines(displaced)
            .map((line) => line.trim().slice(0, 56))
            .join(' | ')}" instead`,
      ),
      'issue #698: an author was told to read a drift against 0.71 px on a page about another rig. The bound is per ' +
        'match and derivable, so the run states its own',
    );

    // --- C30: and none of it was bought by measuring less --------------------
    //
    // 🚨 The non-vacuity leg for `C25` and `C26` both, and it is the one a plant
    // has to be able to take red on its own: a mask that dropped every sample
    // would put the worst drift at zero, leave no template match to inspect, and
    // print two green sentences about an instrument that had stopped answering.
    const answered = identities.map(({ example, report }) => ({
      example,
      templates: tracksOf(report).filter((track) => track.method === 'template' && track.ambiguity === null).length,
      blind: comparedSets(report).reduce((n, anim) => n + anim.framesWithoutDrift, 0),
      compared: comparedSets(report).reduce((n, anim) => n + anim.compared, 0),
    }));
    const answeredProbes = [
      ...answered
        .filter((row) => row.templates === 0)
        .map((row) => `${row.example} got no template match at all, so nothing above measured it`),
      ...answered
        .filter((row) => row.blind > 0)
        .map((row) => `${row.example} attributed no slot in ${row.blind} of its ${row.compared} compared frame(s)`),
    ];
    const answeredHeld = answeredProbes.length === 0;
    say(
      'C30_THE_FLOOR_ABOVE_WAS_NOT_BOUGHT_BY_REFUSING_TO_MEASURE',
      answeredHeld,
      probeDetail(
        answeredHeld,
        answeredProbes,
        `every compared frame of all ${answered.length} example(s) attributed a slot, on ` +
          `${answered.reduce((n, row) => n + row.templates, 0)} template match(es): ${answered
            .map((row) => `${row.example} ${row.templates}`)
            .join(', ')}`,
      ),
      'a correlation that dropped every sample would clear the floor on every rig in the tree and say nothing about ' +
        'any of them — the two cases above are only worth their green beside this one',
    );
  }

  // --- C31: a candidate that declares no stage is framed as one that does ----
  //
  // Issue #714 asks every reader of the stage what it does without one, and
  // `check` never read it: the candidate's world box is fitted from what it
  // draws. So the absence moves no figure, and the one thing that changes is a
  // note saying so — measured, rather than taken from the comment that says it.
  {
    const say = (name: string, ok: boolean, detail: string, why: string): void => {
      bad += reportCase(name, ok, detail, why);
    };
    const STAGELESS_NOTE = /declares no stage/;
    const stagelessReport = checkAgainstFrames({
      ...faithful,
      skeletonText: withoutStageBox(faithful.skeletonText),
      framesDir: CHECK_FRAMES,
    });
    const figuresOf = (report: CheckReport): string =>
      JSON.stringify({ ...report, notes: report.notes.filter((n) => !STAGELESS_NOTE.test(n)) });
    const stagedNotes = faithfulReport.notes.filter((n) => STAGELESS_NOTE.test(n));
    const stagelessNotes = stagelessReport.notes.filter((n) => STAGELESS_NOTE.test(n));
    const frameProbes = [
      ...(stageFieldsOf(faithful.skeletonText).length === 4
        ? []
        : ['the transcription states no full stage of its own, so taking it off measures nothing']),
      ...(stagedNotes.length === 0 ? [] : [`the staged candidate carries ${stagedNotes.length} no-stage note(s)`]),
      ...(stagelessNotes.length === 1 ? [] : [`the stageless candidate carries ${stagelessNotes.length} no-stage note(s), not 1`]),
      ...(figuresOf(stagelessReport) === figuresOf(faithfulReport)
        ? []
        : ['a figure moved when the stage came off, so something in `check` reads the stage']),
    ];
    const frameHeld = frameProbes.length === 0;
    say(
      'C31_A_CANDIDATE_THAT_DECLARES_NO_STAGE_IS_FRAMED_BY_WHAT_IT_DRAWS_AND_SAYS_SO',
      frameHeld,
      probeDetail(
        frameHeld,
        frameProbes,
        `the rung-3 transcription with its stage taken off reports the staged run's figures exactly ` +
          `(${checkExtremes(stagelessReport).sets} set(s), whole-frame MAE ${checkExtremes(stagelessReport).frameMae.toFixed(3)}), ` +
          `and one note: ${stagelessNotes[0] ?? '(none)'}`,
        (count) => `${count} thing(s) the stageless candidate did not do:`,
      ),
      'a reader of a stageless report can ask what box stood in for the stage, and the honest answer is none — ' +
        'so it is said, on that report and no other, and the figures are compared whole to show it is true',
    );
  }

  // --- C37-C39: a frame set of part of a rig is not a reference (issue #835) --
  //
  // `render --slot`/`--hide` draw a subset on the whole rig's grid and record it
  // in the sidecar, which is what makes this refusable at all: a whole candidate
  // scored against a reference with its head left out would print a real figure
  // about art the reference never drew. So a set that records either key is
  // refused by name before anything is posed, from the set's root and from one
  // of its animation directories alike — and the set that records neither is
  // the case that must NOT be refused, measured by the comparison running.
  //
  // Built from `gallery/look` rather than the rung-3 frames above, because the
  // subset has to come from `render` itself: a sidecar forged here would test
  // the reader against a writer nobody ships.
  {
    const say = (name: string, ok: boolean, detail: string, why: string): void => {
      bad += reportCase(name, ok, detail, why);
    };
    const work = mkdtempSync(join(harnessTemp(), 'rigc-check-subset-'));
    const build = join(work, 'look');
    const built = runCli(['build', '--rig', 'gallery/look/rig.json', '--motion', 'gallery/look/motion.json', '--out', build]);
    const renderInto = (name: string, extra: string[]): ReturnType<typeof runCli> =>
      runCli(['render', '--candidate', build, '--animation', 'tilt', '--max', '128', ...extra, '--out', join(work, name)]);
    const artifact =
      built.status === 0
        ? {
            skeletonText: readFileSync(join(build, 'skeleton.json'), 'utf8'),
            atlasText: readFileSync(join(build, 'skeleton.atlas'), 'utf8'),
            atlasDir: build,
          }
        : null;
    const sidecarOf = (name: string): FramesSidecar | null => {
      const path = join(work, name, FRAMES_SIDECAR);
      return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as FramesSidecar) : null;
    };
    /** What `check` said of a frames directory: the refusal's message, or null when it compared. */
    const refusalOf = (framesDir: string): { refused: string | null; sets: number } => {
      if (artifact === null) return { refused: 'the candidate did not build', sets: 0 };
      try {
        const report = checkAgainstFrames({ ...artifact, framesDir });
        return { refused: null, sets: checkExtremes(report).sets };
      } catch (err) {
        return { refused: (err as Error).message, sets: 0 };
      }
    };
    const subsetCase = (
      name: string,
      flag: '--hide' | '--slot',
      key: 'hidden' | 'slots',
    ): { held: boolean; detail: string } => {
      const run = renderInto(name, [flag, 'head']);
      const side = sidecarOf(name);
      const dirs = [join(work, name), ...(side?.sets[0] === undefined ? [] : [join(work, name, side.sets[0].dir)])];
      const answers = dirs.map((dir) => ({ dir, ...refusalOf(dir) }));
      const probes = [
        ...(run.status === 0 ? [] : [`render ${flag} head exited ${String(run.status)}: ${run.stderr.split('\n')[0]}`]),
        ...(JSON.stringify(side?.[key]) === JSON.stringify(['head']) ? [] : [`the sidecar records ${key}: ${JSON.stringify(side?.[key])}`]),
        ...(answers.length === 2 ? [] : ['the sidecar lists no set, so only the root was asked']),
        ...answers
          .filter(
            ({ dir, refused }) =>
              refused === null ||
              !refused.includes(
                `--frames ${dir} records a slot subset (${key}: head) in ${FRAMES_SIDECAR}; a partial render is not a ` +
                  'reference set — render the reference without --slot/--hide',
              ),
          )
          .map(({ dir, refused, sets }) =>
            refused === null ? `${dir} was compared (${sets} set(s)) rather than refused` : `${dir} was refused otherwise: ${refused}`,
          ),
      ];
      const held = probes.length === 0;
      return {
        held,
        detail: probeDetail(
          held,
          probes,
          `render ${flag} head records ${key}: [head], and check refuses the set by name from its root and from ` +
            `${side?.sets[0]?.dir ?? '(none)'}: ${answers[0]?.refused ?? ''}`,
          (count) => `${count} thing(s) check did not refuse:`,
        ),
      };
    };

    // C37
    const hiddenCase = subsetCase('hidden', '--hide', 'hidden');
    say(
      'C37_A_FRAME_SET_RENDERED_WITH_A_SLOT_HIDDEN_IS_REFUSED_AS_A_REFERENCE_BY_NAME',
      hiddenCase.held,
      hiddenCase.detail,
      'a reference with its head left out, compared against a candidate that has one, prints a real figure about ' +
        'art the reference never drew — and a warning beside that figure would still print it',
    );

    // C38
    const onlyCase = subsetCase('only', '--slot', 'slots');
    say(
      'C38_A_FRAME_SET_RENDERED_WITH_ONLY_SOME_SLOTS_IS_REFUSED_AS_A_REFERENCE_BY_NAME',
      onlyCase.held,
      onlyCase.detail,
      'the other spelling of the same partial picture, refused by the same clause: two flags that say one thing ' +
        'two ways cannot be two different kinds of reference',
    );

    // C39
    const whole = renderInto('whole', []);
    const wholeSide = sidecarOf('whole');
    const wholeAnswer = refusalOf(join(work, 'whole'));
    const wholeProbes = [
      ...(whole.status === 0 ? [] : [`render exited ${String(whole.status)}: ${whole.stderr.split('\n')[0]}`]),
      ...(wholeSide !== null && wholeSide.slots === undefined && wholeSide.hidden === undefined
        ? []
        : [`the whole render's sidecar records ${JSON.stringify({ slots: wholeSide?.slots, hidden: wholeSide?.hidden })}`]),
      ...(wholeAnswer.refused === null && wholeAnswer.sets > 0
        ? []
        : [`check did not compare the whole set: ${wholeAnswer.refused ?? `${wholeAnswer.sets} set(s)`}`]),
    ];
    const wholeHeld = wholeProbes.length === 0;
    say(
      'C39_A_FRAME_SET_OF_EVERY_SLOT_CARRIES_NEITHER_KEY_AND_IS_COMPARED',
      wholeHeld,
      probeDetail(
        wholeHeld,
        wholeProbes,
        `render with neither flag writes a sidecar with no slots or hidden key, and check compares the candidate ` +
          `against it (${wholeAnswer.sets} set(s))`,
        (count) => `${count} thing(s) the whole set did not do:`,
      ),
      'the refusal above keys on a field being present, so the set that carries none is the case it must not ' +
        'reach — every frame set rendered before the flags existed is that set',
    );
    rmSync(work, { recursive: true, force: true });
  }

  // --- C32-C36: the picture each figure came from — `check --out` (issue #834) ---
  //
  // `check` held both rasters of every frame for one iteration and dropped them,
  // so the number said HOW MUCH and nothing on disk said WHERE. These are counted
  // off the files `writeCheckPictures` put on disk and the pixels of their panes,
  // never off the report's text: the report is what the pictures are OF, and a
  // control that read the count back from it would agree with itself.
  {
    const say = (name: string, ok: boolean, detail: string, why: string): void => {
      bad += reportCase(name, ok, detail, why);
    };
    const pictureName = (index: number): string => `f${String(index).padStart(4, '0')}.png`;
    /** The picture files one set directory holds, by name. */
    const picturesOn = (dir: string): string[] =>
      existsSync(dir) ? readdirSync(dir).filter((n) => /^f\d+\.png$/.test(n)).sort() : [];
    /** Run `check` with the rasters kept, and write its pictures into a fresh directory. */
    const pictureRun = (
      build: { skeletonText: string; atlasText: string; atlasDir: string },
      framesDir: string,
      allFrames: boolean,
    ): { report: CheckReport; out: string; peak: number } => {
      const plates = new CheckPlates({ allFrames });
      const report = checkAgainstFrames({ ...build, framesDir, plates });
      const out = mkdtempSync(join(harnessTemp(), 'rigc-check-pictures-'));
      writeCheckPictures(out, report, plates, { allFrames });
      return { report, out, peak: plates.peakBytes };
    };
    /**
     * One picture read back off disk: whether it is the size its layout says, how
     * many pixels its difference pane draws at all, and how many of those are lit.
     * The pane is found by the layout, which reads the frame's structure — its
     * labels and slot rows — and never a figure the pane is supposed to show.
     */
    const differencePaneOf = (
      path: string,
      frame: FrameCheck,
      anim: AnimationCheck,
    ): { sized: boolean; union: number; lit: number } => {
      const picture = readPlate(path);
      const w = anim.viewport.pixelWidth;
      const h = anim.viewport.pixelHeight;
      const layout = pictureLayout(w, h, paneLabels(frame), slotRows(frame));
      const pane = layout.panes.find((p) => p.pane === 'difference');
      let union = 0;
      let lit = 0;
      if (pane !== undefined) {
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const [r, g, b, a] = picture.get(pane.x + x, pane.y + y);
            if (a === 0) continue;
            union++;
            if (r !== 0 || g !== 0 || b !== 0) lit++;
          }
        }
      }
      const sized = pane !== undefined && picture.width === layout.width && picture.height === layout.height;
      return { sized, union, lit };
    };

    // The reference side of an identity run is the build's own render — see
    // `renderOwnFrames` — at the rate the committed frames were rendered at.
    const ownFrames = renderOwnFrames(faithful, faithfulReport.animations[0].fps);
    const identity = pictureRun(faithful, ownFrames, false);
    const identityProbes: string[] = [];
    let identityFiles = 0;
    let listedShort = 0;
    for (const anim of identity.report.animations) {
      const listed = framesToList(anim, false);
      const want = listed.map((f) => pictureName(f.index));
      const found = picturesOn(join(identity.out, anim.dir));
      if (found.join(',') !== want.join(',')) {
        identityProbes.push(
          `set "${anim.dir}": ${found.length} picture(s) on disk [${found.join(', ')}] where the table lists ` +
            `${want.length} [${want.join(', ')}]`,
        );
      }
      if (listed.length < anim.compared) listedShort++;
      for (const frame of listed) {
        const file = join(identity.out, anim.dir, pictureName(frame.index));
        if (!existsSync(file)) continue;
        identityFiles++;
        const pane = differencePaneOf(file, frame, anim);
        if (!pane.sized) identityProbes.push(`${anim.dir}/${pictureName(frame.index)} is not the size its own layout gives it`);
        if (pane.lit > 0) {
          identityProbes.push(`${anim.dir}/${pictureName(frame.index)}: the difference pane lights ${pane.lit} px on an identity run`);
        }
        if (pane.union !== frame.unionPixels) {
          identityProbes.push(
            `${anim.dir}/${pictureName(frame.index)}: the difference pane draws ${pane.union} px where the MAE was ` +
              `averaged over ${frame.unionPixels}`,
          );
        }
      }
    }
    if (identityFiles === 0) identityProbes.push('no picture was written at all');
    if (listedShort === 0) {
      identityProbes.push('no set listed fewer frames than it compared, so the frames-worth-reading path never ran');
    }
    const identityHeld = identityProbes.length === 0;
    say(
      'C32_CHECK_OUT_WRITES_ONE_PICTURE_PER_LISTED_FRAME_AND_AN_IDENTITY_RUN_LIGHTS_NO_DIFFERENCE_PIXEL',
      identityHeld,
      probeDetail(
        identityHeld,
        identityProbes,
        `the rung-3 transcription against its own render wrote ${identityFiles} picture(s) across ` +
          `${identity.report.animations.length} set(s) — exactly the frames each table lists, ${listedShort} set(s) ` +
          'listing fewer than it compared — and every difference pane draws the MAE\'s own union and lights none of ' +
          `it; the rasters kept for them peaked at ${(identity.peak / 1024).toFixed(0)} KiB`,
        (count) => `${count} thing(s) the identity pictures got wrong:`,
      ),
      'issue #834: `check` computed the picture behind every figure and threw it away, so an agent could read how ' +
        'much a frame differed and never where — the files and their panes are counted here, not the report',
    );

    const planted = pictureRun(reversed, ownFrames, false);
    const plantedProbes: string[] = [];
    const lights: string[] = [];
    for (const anim of planted.report.animations) {
      if (anim.worstMaeFrame < 0) {
        plantedProbes.push(`set "${anim.dir}" has no worst frame — the reversed motion reads MAE 0 everywhere, so the plant did not land`);
        continue;
      }
      const frame = anim.frames.find((f) => f.index === anim.worstMaeFrame);
      const file = join(planted.out, anim.dir, pictureName(anim.worstMaeFrame));
      if (frame === undefined || !existsSync(file)) {
        plantedProbes.push(`set "${anim.dir}": no picture on disk for its worst frame ${pictureName(anim.worstMaeFrame)}`);
        continue;
      }
      const pane = differencePaneOf(file, frame, anim);
      if (pane.lit === 0) {
        plantedProbes.push(
          `set "${anim.dir}": the worst frame ${pictureName(anim.worstMaeFrame)} reads MAE ${frame.mae.toFixed(2)} and ` +
            'its difference pane lights nothing',
        );
      }
      lights.push(`${anim.dir} ${pictureName(anim.worstMaeFrame)} MAE ${frame.mae.toFixed(2)}: ${pane.lit} of ${pane.union} px lit`);
    }
    const plantedHeld = plantedProbes.length === 0;
    say(
      'C33_A_REVERSED_CANDIDATES_WORST_FRAME_PICTURE_LIGHTS_ITS_DIFFERENCE_PANE',
      plantedHeld,
      probeDetail(
        plantedHeld,
        plantedProbes,
        `every easing reversed, against the same frames: ${lights.join('; ')}`,
        (count) => `${count} set(s) whose worst frame's picture does not show it:`,
      ),
      'the defect `check` exists for is the one a picture has to show: C32 alone would pass a writer that drew ' +
        'every difference pane blank',
    );

    // A second, independent run of the same comparison — `A18`'s clause applied
    // to the instrument. Every file, the sidecar included, byte for byte.
    const again = pictureRun(reversed, ownFrames, false);
    const repeatProbes: string[] = [];
    let compared = 0;
    for (const where of ['', ...planted.report.animations.map((a) => a.dir)]) {
      const first = readdirSync(join(planted.out, where)).filter((n) => n.endsWith('.png') || n === FRAMES_SIDECAR).sort();
      const second = readdirSync(join(again.out, where)).filter((n) => n.endsWith('.png') || n === FRAMES_SIDECAR).sort();
      if (first.join(',') !== second.join(',')) {
        repeatProbes.push(`${where || '(root)'}: the two runs wrote [${first.join(', ')}] and [${second.join(', ')}]`);
        continue;
      }
      for (const name of first) {
        compared++;
        if (!readFileSync(join(planted.out, where, name)).equals(readFileSync(join(again.out, where, name)))) {
          repeatProbes.push(`${where ? `${where}/` : ''}${name} differs between two runs of the same comparison`);
        }
      }
    }
    if (compared === 0) repeatProbes.push('nothing was written to compare');
    const repeatHeld = repeatProbes.length === 0;
    say(
      'C34_TWO_RUNS_OF_ONE_COMPARISON_WRITE_BYTE_IDENTICAL_PICTURES',
      repeatHeld,
      probeDetail(
        repeatHeld,
        repeatProbes,
        `${compared} file(s), the ${FRAMES_SIDECAR} included, byte-identical across two independent runs`,
        (count) => `${count} file(s) that moved between two runs:`,
      ),
      'a picture that changes between two runs of the same comparison cannot be diffed against the last build\'s, ' +
        'which is the one use a directory of them has',
    );

    const every = pictureRun(reversed, ownFrames, true);
    const everyProbes: string[] = [];
    let widened = 0;
    let everyFiles = 0;
    const recorded: unknown = JSON.parse(readFileSync(join(every.out, FRAMES_SIDECAR), 'utf8'));
    const recordedSets = (recorded as { sets?: Array<{ dir: string; written: number }> }).sets ?? [];
    for (const anim of every.report.animations) {
      const found = picturesOn(join(every.out, anim.dir));
      const want = anim.frames.map((f) => pictureName(f.index));
      everyFiles += found.length;
      if (found.join(',') !== want.join(',')) {
        everyProbes.push(`set "${anim.dir}": ${found.length} picture(s) under --all-frames where ${anim.compared} were compared`);
      }
      if (found.length > picturesOn(join(planted.out, anim.dir)).length) widened++;
      const entry = recordedSets.find((s) => s.dir === anim.dir);
      if (entry === undefined || entry.written !== found.length) {
        everyProbes.push(
          `set "${anim.dir}": ${FRAMES_SIDECAR} records ${entry === undefined ? 'no entry' : `written ${entry.written}`} ` +
            `beside ${found.length} picture(s) on disk`,
        );
      }
    }
    if (widened === 0) everyProbes.push('--all-frames wrote no set wider than the default listing, so it was never measured to widen one');
    const everyHeld = everyProbes.length === 0;
    say(
      'C35_ALL_FRAMES_OUT_WRITES_EXACTLY_THE_COMPARED_FRAMES_AND_THE_SIDECAR_SAYS_SO',
      everyHeld,
      probeDetail(
        everyHeld,
        everyProbes,
        `--all-frames wrote ${everyFiles} picture(s), one per compared frame, widening ${widened} set(s) past the ` +
          `frames worth reading, and ${FRAMES_SIDECAR} records each set's count`,
        (count) => `${count} thing(s) --all-frames wrote wrong:`,
      ),
      'the listing decides which frames get pictures, so the flag that widens the listing has to widen the pictures ' +
        'by exactly as much',
    );

    const refusalProbes: string[] = [];
    const refusedWith: string[] = [];
    for (const framesDir of [planted.out, join(planted.out, planted.report.animations[0].dir)]) {
      try {
        checkAgainstFrames({ ...faithful, framesDir });
        refusalProbes.push(`--frames ${framesDir} was read as a reference frame set`);
      } catch (err) {
        const message = (err as Error).message;
        if (!(err instanceof CheckError) || !message.includes(JSON.stringify(COMPARISON_FIELD))) {
          refusalProbes.push(`--frames ${framesDir} was refused without naming ${JSON.stringify(COMPARISON_FIELD)}: ${message}`);
        } else {
          refusedWith.push(message);
        }
      }
    }
    // The other side: the render the identity run read is a frame set, and it
    // was read — so the refusal is the field's and not every sidecar's.
    if (identity.report.animations.every((a) => a.compared === 0)) {
      refusalProbes.push('the identity run\'s own render compared nothing, so no sidecar was seen accepted');
    }
    const refusalHeld = refusalProbes.length === 0;
    say(
      'C36_A_CHECKS_OWN_PICTURES_ARE_REFUSED_AS_FRAMES_BY_THE_FIELD_THAT_SAYS_WHAT_THEY_ARE',
      refusalHeld,
      probeDetail(
        refusalHeld,
        refusalProbes,
        `the --out root and one set directory inside it are both refused, and the render beside them is read: ` +
          `${refusedWith[0] ?? '(none)'}`,
        (count) => `${count} way(s) the pictures passed for frames:`,
      ),
      'each picture holds a reference pane, but the file is four panes and a table — scoring a candidate against ' +
        'it is a number about the wrong thing, and it would be silent',
    );
  }

  // --- C40-C43: a frame set with no sidecar, as a foreign player makes one (issue #842) --
  //
  // Nothing but `render` writes `frames.json`, so every frame set a Live2D, Unity
  // or video source produces is sidecar-less, and three things went silent on
  // one: a transparent reference was scored whole-frame at exit 0, the note told
  // its reader to re-render with a tool that renders Spine, and a directory whose
  // name matched no animation was refused without naming the animation or --as.
  //
  // The sets are `render`'s own frames with the sidecar left behind, and the
  // transparent one is those frames with every pixel that is exactly the render's
  // background made alpha 0 — so the drawn pixels are the ones `render` drew, and
  // the only thing that differs between the refused set and the compared one is
  // the thing the refusal is about.
  {
    const say = (name: string, ok: boolean, detail: string, why: string): void => {
      bad += reportCase(name, ok, detail, why);
    };
    const work = mkdtempSync(join(harnessTemp(), 'rigc-check-foreign-'));
    const build = join(work, 'look');
    const built = runCli(['build', '--rig', 'gallery/look/rig.json', '--motion', 'gallery/look/motion.json', '--out', build]);
    const rendered = join(work, 'rendered');
    const render = runCli(['render', '--candidate', build, '--animation', 'tilt', '--max', '128', '--out', rendered]);
    const side: FramesSidecar | null = existsSync(join(rendered, FRAMES_SIDECAR))
      ? (JSON.parse(readFileSync(join(rendered, FRAMES_SIDECAR), 'utf8')) as FramesSidecar)
      : null;
    const artifact =
      built.status === 0
        ? {
            skeletonText: readFileSync(join(build, 'skeleton.json'), 'utf8'),
            atlasText: readFileSync(join(build, 'skeleton.atlas'), 'utf8'),
            atlasDir: build,
          }
        : null;
    const animations =
      artifact === null
        ? []
        : Object.keys((JSON.parse(artifact.skeletonText) as { animations?: Record<string, unknown> }).animations ?? {});
    const source = side?.sets[0] === undefined ? null : join(rendered, side.sets[0].dir);
    const frameFiles = source === null ? [] : readdirSync(source).filter((f) => /^f\d{4}\.png$/.test(f)).sort();
    /** `render`'s frames under `<work>/<parent>/<dir>`, with no sidecar in either; `recolour` rewrites the background. */
    const bareSet = (parent: string, dir: string, recolour: RGBA | null): string => {
      const out = join(work, parent, dir);
      mkdirSync(out, { recursive: true });
      for (const f of frameFiles) {
        if (source === null) break;
        if (recolour === null) {
          copyFileSync(join(source, f), join(out, f));
          continue;
        }
        const plate = readPlate(join(source, f));
        for (let i = 0; i < plate.data.length; i += 4) {
          if (BACKGROUND.every((c, k) => plate.data[i + k] === c)) plate.data.set(recolour, i);
        }
        plate.writePng(join(out, f));
      }
      return out;
    };
    type Answer = { refused: string | null; sets: number; notes: string[] };
    const answerOf = (framesDir: string, extra: { as?: string; viewport?: FramesSidecar['viewport'] } = {}): Answer => {
      if (artifact === null) return { refused: `the candidate did not build: ${built.stderr.split('\n')[0]}`, sets: 0, notes: [] };
      try {
        const report = checkAgainstFrames({
          ...artifact,
          framesDir,
          ...(extra.as === undefined ? {} : { as: extra.as }),
          ...(extra.viewport === undefined
            ? {}
            : { viewport: { x: extra.viewport.x, y: extra.viewport.y, width: extra.viewport.width, height: extra.viewport.height } }),
        });
        return { refused: null, sets: checkExtremes(report).sets, notes: report.notes };
      } catch (err) {
        return { refused: (err as Error).message, sets: 0, notes: [] };
      }
    };
    const setup = [
      ...(render.status === 0 ? [] : [`render exited ${String(render.status)}: ${render.stderr.split('\n')[0]}`]),
      ...(frameFiles.length > 0 ? [] : ['render wrote no f####.png frames to build the sets from']),
      ...(animations.length > 0 ? [] : ['the candidate declares no animation, so no directory name can miss one']),
    ];
    const colour = BACKGROUND.join(', ');

    // C40
    const clearDir = bareSet('clear', side?.sets[0]?.dir ?? 'tilt', [0, 0, 0, 0]);
    const clearFitted = answerOf(clearDir);
    const clearPinned = side === null ? null : answerOf(clearDir, { viewport: side.viewport });
    const refusalTerms = [
      `--frames ${clearDir} has no ${FRAMES_SIDECAR}, and ${frameFiles.length} of its ${frameFiles.length} compared reference frame(s) are not opaque`,
      `${frameFiles[0] ?? '(none)'} has alpha 0 at (`,
      'where every pixel must be 255',
      `the frames are read against the background colour ${colour} with alpha unread`,
      `Render the frames onto an opaque background of ${colour}.`,
    ];
    const clearProbes = [
      ...setup,
      ...(clearPinned === null ? ['the render wrote no sidecar, so there was no box to pin'] : []),
      ...([
        { how: 'fitted', a: clearFitted },
        { how: 'pinned by --viewport to the box the frames were drawn in', a: clearPinned },
      ] satisfies Array<{ how: string; a: Answer | null }>).flatMap(({ how, a }) => {
        if (a === null) return [];
        const refused = a.refused;
        if (refused === null) return [`${how}: compared (${a.sets} set(s)) rather than refused`];
        return refusalTerms
          .filter((t) => !refused.includes(t))
          .map((t) => `${how}: the refusal lacks ${JSON.stringify(t)} — it read: ${refused}`);
      }),
    ];
    const clearHeld = clearProbes.length === 0;
    say(
      'C40_A_SIDECARLESS_SET_ON_A_TRANSPARENT_BACKGROUND_IS_REFUSED_BY_NAME_FITTED_OR_PINNED',
      clearHeld,
      probeDetail(
        clearHeld,
        clearProbes,
        `${frameFiles.length} frame(s) with the background made alpha 0 are refused fitted and pinned alike: ${clearFitted.refused ?? ''}`,
        (count) => `${count} thing(s) the transparent set did not do:`,
      ),
      'the content box and the union alpha are found against a colour with alpha unread, so a transparent pixel ' +
        'counts as drawn — pinned to the true box, the figure is the transparent area times its distance from that ' +
        'colour, the same on every frame, and a note beside it would still print it',
    );

    // C41
    const greyDir = bareSet('grey', side?.sets[0]?.dir ?? 'tilt', null);
    const grey = answerOf(greyDir);
    const greyProbes = [
      ...setup,
      ...(grey.refused === null ? [] : [`the opaque set was refused: ${grey.refused}`]),
      ...(grey.refused !== null || grey.sets > 0 ? [] : ['the opaque set compared no set']),
    ];
    const greyHeld = greyProbes.length === 0;
    say(
      'C41_THE_SAME_SET_ON_THE_OPAQUE_BACKGROUND_THE_NOTE_NAMES_IS_COMPARED',
      greyHeld,
      probeDetail(
        greyHeld,
        greyProbes,
        `the same ${frameFiles.length} frame(s) over ${colour}, with no sidecar, are compared (${grey.sets} set(s))`,
        (count) => `${count} thing(s) the opaque set did not do:`,
      ),
      'the refusal keys on alpha, so the set that differs from the refused one only in being opaque is the case ' +
        'it must not reach — every sidecar-less set a foreign player renders as the note says is that set',
    );

    // C42
    const note = grey.notes.find((n) => n.startsWith(`no ${FRAMES_SIDECAR} at `)) ?? null;
    const noteTerms = [
      'A rigc render older than the sidecar: re-render it with `rigc render`',
      'A foreign source',
      `render it onto an opaque background of ${colour}`,
      'pass --fps at the rate it was rendered',
      'name the directory after the candidate animation it shows, or pass --as <that animation>',
    ];
    const noteProbes = [
      ...setup,
      ...(note === null ? [`no note opens "no ${FRAMES_SIDECAR} at" — the notes were: ${grey.notes.join(' | ') || '(none)'}`] : []),
      ...(note === null ? [] : noteTerms.filter((t) => !note.includes(t)).map((t) => `the note lacks ${JSON.stringify(t)}`)),
      ...(note !== null && note.includes('predates the sidecar')
        ? ['the note still tells every sidecar-less set that it predates the sidecar']
        : []),
    ];
    const noteHeld = noteProbes.length === 0;
    say(
      'C42_THE_NO_SIDECAR_NOTE_NAMES_BOTH_ORIGINS_AND_WHAT_A_FOREIGN_SET_NEEDS',
      noteHeld,
      probeDetail(
        noteHeld,
        noteProbes,
        `the note names a rigc render older than the sidecar and a foreign source, and gives the second the ` +
          `background ${colour}, --fps and the directory name or --as`,
        (count) => `${count} thing(s) the note did not say:`,
      ),
      "a foreign player's frames predate nothing and no rigc tool renders their source, so a note that only " +
        'says "re-render" tells the one reader it is for to do the wrong thing',
    );

    // C43
    let unmatched = 'frames';
    while (animations.includes(unmatched)) unmatched = `${unmatched}_`;
    const unmatchedDir = bareSet('named', unmatched, null);
    const byName = answerOf(unmatchedDir);
    const pair = `${animations[0] ?? 'tilt'}=${unmatched}`;
    const byPair = answerOf(unmatchedDir, { as: pair });
    const byAs = answerOf(unmatchedDir, { as: side?.sets[0]?.animation ?? 'tilt' });
    const nameTerms = [
      'nothing to frame against',
      `the candidate has no animation called ${JSON.stringify(unmatched)} (the directory's own name)`,
      `it declares [${animations.join(', ')}]`,
      'Pass --as <name>',
    ];
    const pairTerms = [`--as ${JSON.stringify(pair)} names no animation of the candidate`, 'one candidate animation name'];
    const nameProbes = [
      ...setup,
      ...(byName.refused === null ? [`the directory ${JSON.stringify(unmatched)} was compared rather than refused`] : []),
      ...(byName.refused === null ? [] : nameTerms.filter((t) => !(byName.refused ?? '').includes(t)).map((t) => `the refusal lacks ${JSON.stringify(t)} — it read: ${byName.refused}`)),
      ...(byPair.refused === null ? [`--as ${pair} was compared rather than refused`] : []),
      ...(byPair.refused === null ? [] : pairTerms.filter((t) => !(byPair.refused ?? '').includes(t)).map((t) => `--as ${pair}: the refusal lacks ${JSON.stringify(t)} — it read: ${byPair.refused}`)),
      ...(byAs.refused === null && byAs.sets > 0 ? [] : [`--as with the rendered animation did not compare: ${byAs.refused ?? `${byAs.sets} set(s)`}`]),
    ];
    const nameHeld = nameProbes.length === 0;
    say(
      'C43_A_DIRECTORY_THAT_NAMES_NO_ANIMATION_IS_REFUSED_WITH_THE_ANIMATIONS_AND_THE_AS_SPELLING',
      nameHeld,
      probeDetail(
        nameHeld,
        nameProbes,
        `a directory named ${JSON.stringify(unmatched)} is refused naming it, the ${animations.length} animation(s) ` +
          `the candidate declares and --as <name>; --as ${pair} is refused as a pair; --as with the rendered ` +
          `animation compares: ${byName.refused ?? ''}`,
        (count) => `${count} thing(s) the unmatched directory did not do:`,
      ),
      'the only fix for a name that matches nothing is --as or a rename, and a refusal that names neither leaves ' +
        'the reader to guess that the directory name was ever read',
    );
    rmSync(work, { recursive: true, force: true });
  }

  // --- C44-C45: a clipped candidate, through the CLI (issue #844) ----------
  //
  // `check` draws the candidate through the same `piecesOf` as `render`, so the
  // clip reaches its figures by construction — which is exactly what has to be
  // seen rather than assumed: an identity run that stays at zero with the clip
  // applied on both sides, and a candidate whose only difference from the frames
  // is the clip reading as different.
  {
    const say = (name: string, ok: boolean, detail: string, why: string): void => {
      bad += reportCase(name, ok, detail, why);
    };
    const clippedProbe = writeClipProbe('clipped');
    const bareProbe = writeClipProbe('bare');
    const clipRender = (probe: ClipProbe): { dir: string; status: number | null; stderr: string } => {
      const dir = join(probe.dir, 'frames');
      const run = runCli(['render', '--candidate', probe.outDir, '--out', dir]);
      return { dir, status: run.status, stderr: run.stderr };
    };
    type ClipCheckReport = { animations: Array<{ dir: string; compared: number; meanMae: number; worstMae: number }> };
    const clipCheck = (probe: ClipProbe, framesDir: string, name: string): { status: number | null; report: ClipCheckReport | null; stderr: string } => {
      const json = join(probe.dir, `${name}.json`);
      const run = runCli(['check', '--candidate', probe.outDir, '--frames', framesDir, '--json', json]);
      const report = existsSync(json) ? (JSON.parse(readFileSync(json, 'utf8')) as ClipCheckReport) : null;
      return { status: run.status, report, stderr: run.stderr };
    };
    const ownFramesOf = clipRender(clippedProbe);
    const bareFramesOf = clipRender(bareProbe);
    const setup = [
      ...[clippedProbe, bareProbe].flatMap((probe) =>
        probe.posable === null ? [`the "${probe.variant}" clip fixture did not build: ${probe.buildError}`] : [],
      ),
      ...[ownFramesOf, bareFramesOf].flatMap((r) =>
        r.status === 0 ? [] : [`render into ${r.dir} exited ${String(r.status)}: ${r.stderr.split('\n')[0]}`],
      ),
    ];

    // C44
    const identityRun = clipCheck(clippedProbe, ownFramesOf.dir, 'identity');
    const identitySets = identityRun.report?.animations ?? [];
    const identityProbes = [
      ...setup,
      ...(identityRun.status === 0 ? [] : [`check exited ${String(identityRun.status)}: ${identityRun.stderr.split('\n')[0]}`]),
      ...floorProbes(
        [[identitySets.reduce((n, a) => n + a.compared, 0), 1, `${identitySets.length} set(s) compared ${identitySets.reduce((n, a) => n + a.compared, 0)} frame(s)`]],
        'so an identity reading of zero would be a reading of nothing',
      ),
      ...identitySets.flatMap((a) =>
        a.meanMae === 0 && a.worstMae === 0
          ? []
          : [`set "${a.dir}": the clipped rig against its own render reads MAE mean ${a.meanMae} worst ${a.worstMae}`],
      ),
    ];
    const identityHeld = identityProbes.length === 0;
    say(
      'C44_A_CLIPPED_RIG_AGAINST_ITS_OWN_RENDER_READS_ZERO',
      identityHeld,
      probeDetail(
        identityHeld,
        identityProbes,
        `the clipped fixture against its own render: ${identitySets.map((a) => `${a.dir} ${a.compared} frame(s) MAE mean ${a.meanMae} worst ${a.worstMae}`).join('; ')}`,
        (count) => `${count} thing(s) the identity run did not read as zero:`,
      ),
      'the floor every clipped figure is read against: the clipper runs in both halves of the comparison, and a ' +
        'mask applied on one side of it and not the other would put the whole masked area into a figure about nothing',
    );

    // C45
    const crossRun = clipCheck(clippedProbe, bareFramesOf.dir, 'cross');
    const crossSets = crossRun.report?.animations ?? [];
    const crossProbes = [
      ...setup,
      ...(crossRun.status === 0 ? [] : [`check exited ${String(crossRun.status)}: ${crossRun.stderr.split('\n')[0]}`]),
      ...floorProbes(
        [[crossSets.reduce((n, a) => n + a.compared, 0), 1, `${crossSets.length} set(s) compared ${crossSets.reduce((n, a) => n + a.compared, 0)} frame(s)`]],
        'so a candidate read as different would be read from no frame at all',
      ),
      ...crossSets.flatMap((a) =>
        a.meanMae > 0
          ? []
          : [`set "${a.dir}": the clipped rig against the same rig's unclipped frames reads MAE mean ${a.meanMae} — the clip is invisible to check`],
      ),
    ];
    const crossHeld = crossProbes.length === 0;
    say(
      'C45_CHECK_TELLS_A_CLIPPED_RIG_FROM_THE_SAME_RIG_UNCLIPPED',
      crossHeld,
      probeDetail(
        crossHeld,
        crossProbes,
        `the clipped fixture against the unclipped one's frames: ${crossSets.map((a) => `${a.dir} ${a.compared} frame(s) MAE mean ${a.meanMae.toFixed(2)} worst ${a.worstMae.toFixed(2)}`).join('; ')}`,
        (count) => `${count} set(s) where the clip made no difference to check:`,
      ),
      'issue #844: the two differ by exactly the pixels a mask removes, and before the clip reached the rasteriser ' +
        '`check` read them as one rig — the MAE-zero verdict on a wrong mask, which is the silence this tool exists to name',
    );
    for (const probe of [clippedProbe, bareProbe]) rmSync(probe.dir, { recursive: true, force: true });
  }
  return bad;
}

/**
 * The same fixture `check`ed with nothing substituted — C17's like-for-like.
 *
 * A function rather than a value because C17 compares three reports of one
 * candidate and the graded one has to be built from exactly the artifact the other
 * two were, with no flag set.
 */
function spreadFaithfulFor(artifact: { skeletonText: string; atlasText: string; atlasDir: string }): CheckReport {
  return checkAgainstFrames({ ...artifact, framesDir: CHECK_FRAMES });
}

export { runCheckSuite };
