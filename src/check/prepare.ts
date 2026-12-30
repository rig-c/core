import { CheckError } from './error.ts';
import {
  FRAMES_SIDECAR,
  type PoseOptions,
  type FrameSet,
  type Viewport,
  renderFrame,
  frameGeometry,
  type Poser,
  type Frame,
  sampleSetupPose,
  sampleAnimation,
} from '../render_shared.ts';
import {
  type Framing,
  type FramingHow,
  type FramingReport,
  type DeclaredBoxProbe,
  type FramingSource,
  type PreparedSet,
  type FramePair,
} from './types.ts';
import { type RGBA, type Plate } from '../../tools/plate.ts';
import {
  shiftViewport,
  type ContentBox,
  ContrastHistogram,
  contentBoxOfPlate,
  type OffsetGain,
  OffsetScan,
  REFINE_RADIUS,
} from '../framing.ts';
import { refinementOf } from './framing.ts';
import { framesOnDisk, readPlateFrom } from './reference.ts';

/** The framing one prepared set was measured in. */
export interface SetFraming {
  viewport: Viewport;
  how: FramingHow;
  fit: FramingReport | null;
  notes: string[];
  /**
   * What the declared-box probe measured for this set, taken or not — see
   * `DeclaredBoxProbe`. `null` when there was no box to probe (no sidecar) or
   * nothing to probe it with (`--viewport`, or a set with no compared frame).
   */
  declaredBox: DeclaredBoxProbe | null;
}

/** `FramingSource` said in the report's own words. */
export const HOW_BY_SOURCE: Record<FramingSource, FramingHow> = {
  derived: 'candidate-pixels',
  declared: 'frames-viewport',
  pinned: 'viewport-flag',
};

/**
 * `referenceBoxes` cut into one array per prepared set, in `prepared` order.
 *
 * The array is built by `prepared.flatMap((p) => p.pairs)`, so this is the inverse
 * of that flatten and nothing else. It exists because a per-shot framing measures
 * one set at a time and `frameCandidate` indexes its boxes the flat way.
 */
export function sliceBySet(prepared: PreparedSet[], referenceBoxes: Array<ContentBox | null>): Array<Array<ContentBox | null>> {
  const out: Array<Array<ContentBox | null>> = [];
  let at = 0;
  for (const p of prepared) {
    out.push(referenceBoxes.slice(at, at + p.pairs.length));
    at += p.pairs.length;
  }
  return out;
}

/** A rendering viewport as the report states it. */
export function framingOfViewport(v: Viewport): Framing {
  return {
    x: v.minX,
    y: v.minY,
    width: v.maxX - v.minX,
    height: v.maxY - v.minY,
    scale: v.scale,
    pixelWidth: v.width,
    pixelHeight: v.height,
  };
}

/** How many reference frames the edge level is estimated from. */
const LEVEL_SAMPLES = 8;

/** The edge threshold both sides are measured with — see `EDGE_FRACTION`. */
export function edgeLevelOf(root: string, pairs: FramePair[], background: RGBA): number {
  const histogram = new ContrastHistogram();
  const step = Math.max(1, Math.ceil(pairs.length / LEVEL_SAMPLES));
  for (let i = 0; i < pairs.length; i += step) histogram.add(readPlateFrom(root, pairs[i].file), background);
  return histogram.level();
}

/** How many translucent reference frames the refusal names before it counts the rest. */
export const TRANSLUCENT_NAMED = 3;

/** The first pixel of a reference frame that is not fully opaque — see `referenceContentBoxes`. */
export interface TranslucentFrame {
  file: string;
  x: number;
  y: number;
  alpha: number;
}

/** The first pixel whose alpha is not 255, in row order, or null when the frame is opaque. */
function firstTranslucentPixel(plate: Plate): { x: number; y: number; alpha: number } | null {
  for (let i = 3; i < plate.data.length; i += 4) {
    if (plate.data[i] !== 255) {
      const at = (i - 3) / 4;
      return { x: at % plate.width, y: Math.floor(at / plate.width), alpha: plate.data[i] };
    }
  }
  return null;
}

/**
 * Each reference frame's own content box, and a check that they are one grid.
 *
 * `translucent`, when given, collects every frame that is not fully opaque. The
 * content box and the union alpha are found against the background COLOUR and
 * alpha is never read (`backgroundDistance`), so a transparent pixel is drawn to
 * both of them whatever its colour bytes say. It is collected here rather than in
 * a pass of its own because this is where every compared frame is already
 * decoded, and a frame that is not compared cannot move a figure.
 */
export function referenceContentBoxes(
  root: string,
  pairs: FramePair[],
  background: RGBA,
  level: number,
  pixelWidth: number,
  pixelHeight: number,
  translucent: TranslucentFrame[] | null,
): Array<ContentBox | null> {
  return pairs.map((pair) => {
    const plate = readPlateFrom(root, pair.file);
    if (plate.width !== pixelWidth || plate.height !== pixelHeight) {
      throw new CheckError(
        `${pair.file} is ${plate.width}x${plate.height} but the viewport says ${pixelWidth}x${pixelHeight}; ` +
          'the frames and the sidecar disagree about their own size',
      );
    }
    if (translucent !== null) {
      const at = firstTranslucentPixel(plate);
      if (at !== null) translucent.push({ file: pair.file, ...at });
    }
    return contentBoxOfPlate(plate, background, level);
  });
}

// ---------------------------------------------------------------------------
// the MAE-refined final pass — see `FramingRefinement`
// ---------------------------------------------------------------------------

/**
 * The reference-denominator MAE of these sets at every whole-pixel offset in a
 * ±`REFINE_RADIUS` window, in the box they were framed in.
 *
 * One render per frame, whatever the window's size: `OffsetScan` owns why that is
 * exact for whole pixels. The reference plates are read again here and again by
 * `checkOneSet`; decoding a PNG twice is cheaper than holding a set's frames in
 * memory, which on the ladder's largest set is a quarter of a gigabyte.
 */
export function scanOffsets(
  root: string,
  prepared: PreparedSet[],
  pages: Map<string, Plate>,
  viewport: Viewport,
  background: RGBA,
): OffsetGain | null {
  const scan = new OffsetScan(REFINE_RADIUS);
  for (const p of prepared) {
    for (const pair of p.pairs) {
      scan.add(
        renderFrame(pair.frame, pages, viewport, background),
        frameGeometry(pair.frame, pages, viewport).coverage,
        readPlateFrom(root, pair.file),
        background,
      );
    }
  }
  return scan.best();
}

/** One set's framing with the refined pass run over it, and applied if it may be. */
export function refined(
  root: string,
  prepared: PreparedSet[],
  pages: Map<string, Plate>,
  framing: SetFraming,
  background: RGBA,
  pixelWidth: number,
  pixelHeight: number,
): SetFraming {
  if (framing.fit === null) return framing;
  const refinement = refinementOf(
    scanOffsets(root, prepared, pages, framing.viewport, background),
    framing.fit.source,
  );
  const viewport =
    refinement !== null && refinement.applied
      ? shiftViewport(framing.viewport, refinement.dx, refinement.dy, pixelWidth, pixelHeight)
      : framing.viewport;
  return { ...framing, viewport, fit: { ...framing.fit, refinement } };
}

export function prepareSet(
  root: string,
  set: FrameSet,
  poser: Poser,
  /** The skeleton's animation names in its own order — see the call. */
  have: readonly string[],
  as: string | undefined,
  poseOptions: PoseOptions | undefined,
): PreparedSet {
  const notes: string[] = [];
  const wanted = as ?? set.animation;
  const disk = framesOnDisk(root, set.dir);

  if (wanted !== null && !have.includes(wanted)) {
    return {
      set,
      candidateAnimation: null,
      candidateFrames: 0,
      referenceFrames: disk.length,
      pairs: [],
      frames: [],
      notes: [],
      missing:
        `the candidate has no animation called ${JSON.stringify(wanted)} — it has [${have.join(', ') || 'none'}]. ` +
        'Nothing was compared for this set; name the candidate animation with --as <name> if it is called ' +
        'something else.',
    };
  }

  let candidateFrames: Frame[];
  let candidateAnimation: string | null;
  if (wanted === null) {
    if (have.length > 0) {
      notes.push(
        `these frames are a setup pose (the skeleton that made them has no animation), but the candidate has ` +
          `[${have.join(', ')}] — the setup pose is what was compared`,
      );
    }
    candidateFrames = sampleSetupPose(poser, poseOptions);
    candidateAnimation = null;
  } else {
    candidateFrames = sampleAnimation(poser, wanted, set.fps, poseOptions);
    candidateAnimation = wanted;
  }

  if (candidateFrames.length !== set.sampled) {
    notes.push(
      `the candidate samples to ${candidateFrames.length} frame(s) at ${set.fps} fps where the reference sampled ` +
        `${set.sampled} — the two animations do not last the same time, and only the frames both have were compared`,
    );
  }

  const byIndex = new Map<number, Frame>();
  for (const frame of candidateFrames) byIndex.set(frame.index, frame);
  const pairs: FramePair[] = [];
  for (const { index, file } of disk) {
    const frame = byIndex.get(index);
    if (frame) pairs.push({ index, file, frame });
  }
  if (pairs.length === 0 && disk.length > 0) {
    notes.push(`none of the ${disk.length} reference frame(s) has a candidate frame at the same index`);
  }
  return {
    set,
    candidateAnimation,
    candidateFrames: candidateFrames.length,
    referenceFrames: disk.length,
    pairs,
    frames: candidateFrames,
    notes,
    missing: null,
  };
}

/**
 * What the "nothing to frame against" refusal adds when the sets can say why.
 *
 * The one reason a whole run has no reference box that a reader can act on is a
 * name that matched no candidate animation, and `prepareSet` already composed
 * that per set — then the refusal fired before any set was reported, so the one
 * sentence that named the fix never reached the reader (issue #842). This says
 * where each name came from, because the fix differs: a directory name is
 * renamed or overridden, an `--as` is corrected. Empty when every set matched,
 * so the refusal's other causes keep the sentence they had.
 */
export function nothingToFrameWhy(
  prepared: PreparedSet[],
  have: string[],
  as: string | undefined,
  sidecar: boolean,
): string {
  const unmatched = prepared.filter((p) => p.missing !== null);
  if (unmatched.length === 0) return '';
  const declared = `it declares [${have.join(', ') || 'none'}]`;
  if (as !== undefined) {
    return (
      `: --as ${JSON.stringify(as)} names no animation of the candidate — ${declared}. --as takes one candidate ` +
      'animation name, the one these frames show'
    );
  }
  const tried = unmatched.map((p) => {
    const name = JSON.stringify(p.set.animation);
    if (sidecar) return `${name} (what ${FRAMES_SIDECAR} records for set ${JSON.stringify(p.set.dir)})`;
    return p.set.dir === p.set.animation
      ? `${name} (the directory's own name)`
      : `${name} (the directory ${JSON.stringify(p.set.dir)}, its @fps suffix dropped)`;
  });
  return (
    `: the frames were matched to a candidate animation by name, and the candidate has no animation called ` +
    `${tried.join(', ')} — ${declared}. Pass --as <name> with the one these frames show, or name the ` +
    'directory after it'
  );
}
