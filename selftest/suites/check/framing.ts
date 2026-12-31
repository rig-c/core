import { checkExtremes } from '../../support/check-extremes.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { probeDetail, reportCase } from '../../support/report.ts';
import { stageFieldsOf, withoutStageBox } from '../../support/skeleton-probes.ts';
import { checkAgainstFrames, CheckError, EXTENT_SPREAD_REACH, type CheckReport } from '../../../src/check.ts';
import {
  applyFit, contentBoxOfPlate, ContrastHistogram, fitDistance, fitFraming, frameContentBox, OffsetScan, shiftViewport,
} from '../../../src/framing.ts';
import { extentsOf, frameCandidate, framingNotes, pairUpBoxes, refinementOf } from '../../../src/check/framing.ts';
import type { FramingSource, PreparedSet } from '../../../src/check/types.ts';
import { Plate, readPlate, type RGBA } from '../../../tools/plate.ts';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { BaselineControls } from './baseline.ts';
import { comparedSets, framedBy, maeOf } from './reports.ts';
import { CHECK_FRAMES, CHECK_IMAGES, CHECK_TRANSCRIPTION, compileTranscription, offsetOneChain, sidecarViewport, type TranscriptionBuild } from './transcription.ts';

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
/** How exactly re-measuring at the refined box must reproduce the search's figure. */
const REFINE_REPORT_TOLERANCE = 0.01;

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

/** Invalid measurements must fail before they can look like a blank or an exact match. */
function framingBoundaries(): number {
  const background: RGBA = [0, 0, 0, 255];
  const blank = new Plate(2, 1);
  const short = new Plate(2, 1);
  Object.defineProperty(short, 'data', { value: short.data.subarray(0, 4) });
  const scan = new OffsetScan();
  const box = { left: 0, top: 0, right: 2, bottom: 1 };
  const viewport = { minX: 0, minY: 0, maxX: 2, maxY: 1, width: 2, height: 1, scale: 1 };
  const fit = fitFraming([{ candidate: box, reference: box }]);
  const probes: string[] = [];
  const refusals: Array<[string, () => unknown]> = [
    ['plate size is 0x1', () => contentBoxOfPlate(new Plate(0, 1), background, 8)],
    ['plate RGBA buffer has 4 entries, expected 8', () => contentBoxOfPlate(short, background, 8)],
    ['ContrastHistogram plate RGBA buffer has 4', () => new ContrastHistogram().add(short, background)],
    ['background[0] is NaN', () => contentBoxOfPlate(blank, [NaN, 0, 0, 255], 8)],
    ['level is NaN', () => contentBoxOfPlate(blank, background, NaN)],
    ['window minX is 0.5', () => contentBoxOfPlate(blank, background, 8, { minX: 0.5, maxX: 2, minY: 0, maxY: 1 })],
    ['OffsetScan radius is NaN', () => new OffsetScan(NaN)],
    ['OffsetScan candidate is 1x2', () => scan.add(new Plate(1, 2), new Uint8Array(2), blank, background)],
    ['coverage has 0 entries, expected 2', () => scan.add(blank, new Uint8Array(0), blank, background)],
    ['coverage[1] is 255', () => scan.add(blank, new Uint8Array([0, 255]), blank, background)],
    ['candidate box is 0x1', () => fitFraming([{ candidate: { ...box, right: 0 }, reference: box }])],
    ['reference box is 2x-1', () => fitFraming([{ candidate: box, reference: { ...box, bottom: -1 } }])],
    ['variance sum is Infinity', () => fitFraming([{ candidate: { ...box, right: 1e200 }, reference: box }])],
    ['rms is Infinity', () => fitFraming([{ candidate: box, reference: { ...box, right: 1e200 } }])],
    ['corner displacement is Infinity', () => fitDistance({ ...fit, dx: 1e200 })],
    ['viewport pixel width is 0', () => shiftViewport({ ...viewport, width: 0 }, 0, 0, 2, 1)],
    ['framing shift is (Infinity, 0)', () => shiftViewport(viewport, Infinity, 0, 2, 1)],
    ['framing viewport spans 0x1', () => shiftViewport(viewport, 1e100, 0, 2, 1)],
    ['framing scale is Infinity', () => applyFit({ ...viewport, scale: Number.MAX_VALUE }, { ...fit, scale: 2 }, 2, 1)],
    ['slot "probe" projected vertex 0 is (Infinity, 0)', () => frameContentBox({
      index: 0, time: 0, pieces: [{
        kind: 'region', slot: 'probe', page: 'probe', tint: [1, 1, 1, 1],
        world: [2, 1, 2, 0, 3, 0, 3, 1], uvs: [0, 0, 0, 1, 1, 1, 1, 0],
      }],
    }, new Map(), { ...viewport, scale: Number.MAX_VALUE }, background, 8)],
  ];
  for (const [expected, run] of refusals) {
    try {
      run();
      probes.push(`accepted input requiring "${expected}"`);
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes(expected) || !error.message.includes('expected')) {
        probes.push(`wanted "${expected}", got ${String(error)}`);
      }
    }
  }
  if (scan.best() !== null) probes.push('a refused frame changed the scan');
  scan.add(blank, new Uint8Array(2), blank, background);
  const gain = scan.best();
  if (gain?.frames !== 1 || gain.identity !== 0 || gain.best !== 0 || gain.dx !== 0 || gain.dy !== 0) {
    probes.push(`empty coverage should count once at zero, got ${JSON.stringify(gain)}`);
  }
  if (contentBoxOfPlate(blank, background, 8) !== null || fitDistance(fit) !== 0) probes.push('blank or identity control moved');
  const ok = probes.length === 0;
  return reportCase(
    'C51_FRAMING_REFUSES_INVALID_MEASUREMENTS_BEFORE_COUNTING_A_FRAME',
    ok, probeDetail(ok, probes, `${refusals.length} named refusals, one blank frame at zero and an identity fit`),
    'a short mask can erase a candidate pixel, and a non-finite threshold can count the background as content',
  );
}

/** The check layer joins frame pairs and turns measured fits into claims about units and motion. */
function checkFramingBoundaries(): number {
  const box = { left: 0, top: 0, right: 2, bottom: 1 };
  const fit = fitFraming([{ candidate: box, reference: box }]);
  const sidecar = { x: 0, y: 0, width: 2, height: 1, scale: 1, pixelWidth: 2, pixelHeight: 1 };
  const viewport = { minX: 0, minY: 0, maxX: 2, maxY: 1, width: 2, height: 1, scale: 1 };
  const frame = { index: 0, time: 0, pieces: [] };
  const shot: PreparedSet = {
    set: { dir: 'still', animation: null, fps: 24, sampled: 1, written: 1, stride: 1, duration: 0 },
    candidateAnimation: null, candidateFrames: 1, referenceFrames: 1,
    pairs: [{ index: 0, file: 'f0000.png', frame }], frames: [frame], notes: [], missing: null,
  };
  const background: RGBA = [0, 0, 0, 255];
  const pair = (boxes: Array<typeof box | null>, sets = [shot]) =>
    pairUpBoxes(sets, new Map(), viewport, background, 8, boxes);
  const gain = { dx: 1, dy: -1, best: 8, identity: 10, frames: 2, radius: 2 };
  const report = {
    fit, passes: 1, settled: true, source: 'declared' as const, cycled: false, agrees: true, applied: true, refinement: null,
  };
  const probe = { distance: 2, reach: 3, rms: 1.5, frames: 2, taken: true, clause: 'extent-spread' as const };
  const overflow = new Float32Array([1e40])[0];
  type Refusal = [string, () => unknown];
  const refusals = (name: string, why: string, rows: Refusal[]): number => {
    const faults: string[] = [];
    for (const [expected, run] of rows) {
      try {
        run();
        faults.push(`accepted input requiring "${expected}"`);
      } catch (error) {
        if (!(error instanceof CheckError) || error.message !== expected) {
          faults.push(`expected CheckError "${expected}", got ${String(error)}`);
        }
      }
    }
    return reportCase(name, !faults.length, probeDetail(!faults.length, faults, `${rows.length} exact CheckError refusals`), why);
  };
  let bad = refusals('CH1977C01_WORLD_EXTENTS', 'an invalid reference area used to report an exact scale match', [
    ['framing candidate scale is NaN, expected a finite scale', () => extentsOf(fit, NaN, sidecar)],
    ['framing reference scale is Infinity, expected a finite scale', () => extentsOf(fit, 1, { ...sidecar, scale: overflow })],
    ['framing candidate extent is InfinityxInfinity, expected finite positive world spans',
      () => extentsOf(fit, Number.MIN_VALUE, sidecar)],
    ['framing extent ratio is Infinity, expected a finite positive ratio',
      () => extentsOf(fit, 1e-200, { ...sidecar, scale: 1e200 })],
    ['framing reference box spans 0x1, expected finite positive pixel spans',
      () => extentsOf({ ...fit, reference: { ...box, right: 0 } }, 1, sidecar)],
  ]);
  const hole = 'framing referenceBoxes[0] is missing, expected a content box or null';
  bad += refusals('CH1977C02_REFERENCE_PAIRING', 'a hole can erase a frame and an extra box can shift the seed', [
    ['framing referenceBoxes has 0 entries, expected 1 (one per frame pair)', () => pair([])],
    ['framing referenceBoxes has 2 entries, expected 1 (one per frame pair)', () => pair([box, null])],
    [hole, () => pair(new Array(1))],
    [hole, () => pair(Object.setPrototypeOf(new Array(1), [box]))],
    ['framing referenceBoxes[0].right is undefined, expected a finite pixel coordinate',
      () => pair([{ left: 0, top: 0, bottom: 1 } as typeof box])],
    ['framing referenceBoxes[0].right is NaN, expected a finite pixel coordinate',
      () => frameCandidate([shot], new Map(), [{ ...box, right: NaN }], background, 8, 2, 1, null)],
    ['framing prepared[0].pairs is undefined, expected a frame pair array', () => pair([], new Array(1))],
    ['framing prepared[0].pairs[0] has no own frame with pieces, expected a posed frame',
      () => pair([box], [{ ...shot, pairs: new Array(1) }])],
  ]);
  bad += refusals('CH1977C03_OFFSET_GAIN', 'a fabricated offset could move a box or look below threshold', [
    ['framing gain.best is NaN, expected a finite non-negative MAE', () => refinementOf({ ...gain, best: NaN }, 'derived')],
    ['framing gain.best is 11, expected at most the identity MAE 10', () => refinementOf({ ...gain, best: 11 }, 'derived')],
    ['framing gain.dx is Infinity, expected a whole pixel offset within radius 2',
      () => refinementOf({ ...gain, dx: overflow }, 'derived')],
    ['framing gain.dy is 0.5, expected a whole pixel offset within radius 2',
      () => refinementOf({ ...gain, dy: 0.5 }, 'derived')],
    ['framing gain.dx is 3, expected a whole pixel offset within radius 2', () => refinementOf({ ...gain, dx: 3 }, 'derived')],
    ['framing gain.radius is -1, expected a non-negative safe integer', () => refinementOf({ ...gain, radius: -1 }, 'derived')],
    ['framing gain.frames is 0, expected a positive safe integer', () => refinementOf({ ...gain, frames: 0 }, 'derived')],
    ['framing source is constructor, expected derived, declared or pinned',
      () => refinementOf(gain, 'constructor' as FramingSource)],
  ]);
  bad += refusals('CH1977C04_FIT_NOTES', 'a non-finite number cannot explain a framing decision', [
    ['framing passes is NaN, expected a non-negative safe integer',
      () => framingNotes({ ...report, passes: NaN, source: 'derived', settled: false }, null)],
    ['framing probe.frames is Infinity, expected a non-negative safe integer',
      () => framingNotes(report, { ...probe, frames: Infinity })],
    ['framing fit.rms is NaN, expected a finite non-negative residual',
      () => framingNotes({ ...report, fit: { ...fit, rms: NaN } }, null)],
    ['framing probe.reach is Infinity, expected a finite non-negative pixel measurement',
      () => framingNotes(report, { ...probe, reach: Infinity })],
    ['framing probe.distance is -1, expected a finite non-negative pixel measurement',
      () => framingNotes(report, { ...probe, distance: -1 })],
  ]);
  const ratio = extentsOf(fit, 1e200, { ...sidecar, scale: 2e200 })?.ratio;
  const largeScale = extentsOf(fit, 1e40, sidecar)?.ratio;
  const faults: string[] = [];
  if (ratio === undefined || Math.abs(ratio - 2) > 1e-12 || !Number.isFinite(ratio)) faults.push(`expected 2, got ${ratio}`);
  if (largeScale === undefined || !(Math.abs(largeScale * 1e40 - 1) < 1e-12)) faults.push(`expected 1e-40, got ${largeScale}`);
  if (extentsOf(fit, 1, null) !== null) faults.push('missing sidecar produced units');
  if (pair([null]).length !== 0) faults.push('blank reference contributed a pair');
  if (!refinementOf(gain, 'derived')?.applied) faults.push('derived box did not move');
  if (refinementOf(gain, 'pinned')?.declined !== 'pinned') faults.push('pin lost its refusal');
  if (refinementOf(null, 'derived') !== null) faults.push('absent scan produced a refinement');
  bad += reportCase('CH1977C05_FINITE_UNITS_AND_ABSENCE', !faults.length,
    probeDetail(!faults.length, faults, `ratios ${ratio} and ${largeScale}, explicit blank and offset decisions`),
    'the lengths still determine the scale ratio when the products underflow');
  return bad;
}

function runFramingControls({ faithful, faithfulReport, f }: BaselineControls) {
  let bad = framingBoundaries() + checkFramingBoundaries();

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
  return { bad, movedReport };
}

function runFramingRefinementControls(faithful: TranscriptionBuild, faithfulReport: CheckReport, movedReport: CheckReport) {
  let bad = 0;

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
  return { bad, spread };
}

function runStagelessControl(faithful: TranscriptionBuild, faithfulReport: CheckReport): number {
  let bad = 0;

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
  return bad;
}

export { runFramingControls, runFramingRefinementControls, runStagelessControl };
