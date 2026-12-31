import { FRAMES_SIDECAR, type Candidate, type Viewport, viewportOfSize } from '../render_shared.ts';
import { type FramingFit, fitFraming, fitDistance, shiftViewport } from '../framing.ts';
import { CheckError } from './error.ts';
import { type ReferenceFrames, measureFrames } from './frames.ts';
import {
  extentsOf,
  refinementOf,
  pairUpBoxes,
  COINCIDENT_PIXELS,
  frameCandidate,
  framingNotes,
  frameByDeclaredBox,
} from './framing.ts';
import type { CheckOptions } from './options.ts';
import { type SetFraming, HOW_BY_SOURCE, sliceBySet, scanOffsets, refined, nothingToFrameWhy } from './prepare.ts';
import type { DeclaredBoxProbe, FramingHow, FramingReport, FramingScope, PreparedSet } from './types.ts';

/**
 * Compare a candidate against a set of reference frames.
 *
 * ## 🧭 Why the candidate is framed by its own pixels
 *
 * The obvious move — render the candidate into the world box the sidecar
 * records — is wrong, and wrong in a way that reads as a catastrophic failure
 * rather than as a mistake: on rung 3's honest candidate it reports MAE 146/255,
 * because that candidate put its origin on the pendulum's pivot and the
 * reference put its own somewhere else entirely. **A candidate is authored in
 * its own coordinate system, and under the ladder's honesty rule it could not be
 * authored in any other** — the reference's origin is in the file the author is
 * not allowed to open.
 *
 * So the candidate is framed by its own content. What changed (issue #34) is what
 * "content" means. It used to be the union of the **posed quad corners**, and a
 * region attachment's quad extends past its own artwork wherever the art is
 * transparent, so an outermost corner routinely sat where no pixel was. Combined
 * with a mapping that read only `minX`, `maxY` and the long side, that let one
 * corner of one quad in one frame set the scale for a whole run: rung 5's first
 * correct build reported **MAE 39.00 instead of 4.35** on a box 0.93 % narrow, and
 * rung 4 watched a rotation the pixels cannot see move the reported MAE from 27.6
 * to 84.9 by swinging one corner in and out of the box.
 *
 * Now both sides are measured the same way, **on drawn pixels**:
 *
 * 1. render the candidate at the frames' own rate and grid, and take the content
 *    box of what it actually draws (`src/framing.ts`);
 * 2. take the reference's content box off the PNGs with the same predicate;
 * 3. fit the similarity transform — uniform scale plus translation, least squares
 *    over **both** width and height — that carries one onto the other, and render
 *    through it. No single corner can set the scale, and an invisible margin
 *    cannot move it at all.
 *
 * The pass repeats until the correction is the identity, because the correction
 * changes the pixels it was measured on.
 *
 * ⚠️ What this is still not blind to: a candidate that is missing a part, or has
 * an extra one, genuinely has a different content box, and one uniform scale
 * cannot make two different shapes agree. That is no longer silently spent on the
 * framing — it is reported as the fit's **residual** and its aspect error, which
 * is the number to read before reading a drift. `--viewport` pins the box outright
 * when even that is not enough.
 */
export function alignSets(
  options: CheckOptions,
  { facts, pages }: Pick<Candidate, 'facts' | 'pages'>,
  frames: ReferenceFrames,
  prepared: PreparedSet[],
  notes: string[],
) {
  const { root, sidecar, background, pixelWidth, pixelHeight, referenceViewport } = frames;
  const { level, referenceBoxes } = measureFrames(options, frames, prepared, notes);
  const scope: FramingScope = options.framing ?? 'per-shot';
  const slices = sliceBySet(prepared, referenceBoxes);
  /** One per prepared set, in `prepared` order. */
  const framings: SetFraming[] = [];
  let topViewport: Viewport | null = null;
  let topHow: FramingHow | null = null;
  let topFit: FramingReport | null = null;
  let topProbe: DeclaredBoxProbe | null = null;
  let sharedFraming: FramingReport | null = null;

  const reportFor = (fit: FramingFit, at: Viewport, over: Omit<FramingReport, 'units' | 'fit'>): FramingReport => ({
    ...over,
    fit,
    units: extentsOf(fit, at.scale, referenceViewport),
  });

  if (options.viewport) {
    // A pin is a claim about the CANDIDATE's own coordinates, and those do not
    // change between shots — so one box covers the run whatever the scope. The
    // per-set fits below are free: every frame is measured in that one box once,
    // and splitting the result per set costs nothing.
    const v = options.viewport;
    const maxSide = Math.max(pixelWidth, pixelHeight);
    const pinned = viewportOfSize(v.x, v.y, v.width, v.height, maxSide / Math.max(v.width, v.height), pixelWidth, pixelHeight);
    notes.push(
      `the candidate's world box was pinned by --viewport ${v.x},${v.y},${v.width},${v.height} rather than derived ` +
        "from its own pixels — that is a claim about the candidate's coordinates, and nothing here checks it. The " +
        'framing line below is still measured, so it says what the pin cost.',
    );
    const pinnedShape = { passes: 1, settled: false, source: 'pinned' as const, cycled: false, applied: false };
    // A pin is one claim for the whole run, so the refined pass is measured over
    // the run as a whole — and never applied, for the same reason the fit is not.
    const refinement = refinementOf(scanOffsets(root, prepared, pages, pinned, background), 'pinned');
    const perSet = prepared.map((p, i) =>
      pairUpBoxes([p], pages, pinned, background, level, slices[i]),
    );
    for (const boxes of perSet) {
      const fit = boxes.length === 0 ? null : fitFraming(boxes);
      framings.push({
        viewport: pinned,
        how: 'viewport-flag',
        fit:
          fit === null
            ? null
            : reportFor(fit, pinned, { ...pinnedShape, agrees: fitDistance(fit) <= COINCIDENT_PIXELS, refinement }),
        notes: [],
        // A pin overrides the declared box outright, so there is no probe to
        // report: nothing was measured about whether that box applies here.
        declaredBox: null,
      });
    }
    const all = perSet.flat();
    topViewport = pinned;
    topHow = 'viewport-flag';
    if (all.length > 0) {
      const fit = fitFraming(all);
      topFit = reportFor(fit, pinned, { ...pinnedShape, agrees: fitDistance(fit) <= COINCIDENT_PIXELS, refinement });
    }
  } else if (referenceBoxes.every((b) => b === null)) {
    throw new CheckError(
      `no reference frame could be compared, so there is nothing to frame against${nothingToFrameWhy(
        prepared,
        [...facts.animations],
        options.as,
        sidecar,
      )}`,
    );
  } else if (scope === 'shared' || prepared.length === 1) {
    const framed = frameCandidate(
      prepared,
      pages,
      referenceBoxes,
      background,
      level,
      pixelWidth,
      pixelHeight,
      referenceViewport,
    );
    // One box for the run, so one refined pass over every frame in it: a single
    // shared framing that each set nudged its own way would not be a shared one.
    const refinement = refinementOf(
      scanOffsets(root, prepared, pages, framed.viewport, background),
      framed.report.source,
    );
    const viewport =
      refinement !== null && refinement.applied
        ? shiftViewport(framed.viewport, refinement.dx, refinement.dy, pixelWidth, pixelHeight)
        : framed.viewport;
    const fit = {
      ...framed.report,
      units: extentsOf(framed.report.fit, framed.viewport.scale, referenceViewport),
      refinement,
    };
    const how = HOW_BY_SOURCE[framed.report.source];
    for (let i = 0; i < prepared.length; i++) {
      framings.push({ viewport, how, fit, notes: [], declaredBox: framed.probe });
    }
    topViewport = viewport;
    topHow = how;
    topFit = fit;
    topProbe = framed.probe;
    notes.push(...framingNotes(framed.report, framed.probe));
    if (prepared.length > 1) {
      notes.push(
        `one framing was fitted across all ${prepared.length} frame set(s) (--framing shared). Its absolute numbers ` +
          'are not comparable with a per-shot run, and one badly-fitted set moves every other set in it.',
      );
    }
  } else {
    // Per shot: the DECLARED BOX is decided per set, and every set that does not
    // qualify for it is measured in the one shared framing.
    //
    // ## Why the split falls exactly there, and not "fit each set on its own"
    //
    // The obvious reading of issue #100 is that each set should get its own fitted
    // framing. It was written that way and measured, and it is worse — on the
    // spineboy rung, per-set fitting reads `hit` **92.36** against the shared
    // fit's 60.59 and `shoot@30fps` **101.94** against 42.98 (a two-frame set,
    // framed 24 % off). The reason is `fitFraming`'s own: it registers **extent**,
    // and extent is not alignment, so on a shot whose silhouette genuinely differs
    // the chain has a local minimum of the correction that is not a minimum of the
    // difference. More frames constrain that; one shot's worth does not.
    //
    // What actually produced the good column in that run is the other half — the
    // box `frames.json` records, which is not an estimate of anything and has no
    // floor. Over the union it was refused, because ONE badly-fitted shot put the
    // pooled correction over `COINCIDENT_PIXELS` and the whole root fell back to a
    // fit. Per set, the four sets that ARE in the frames' coordinates take it and
    // read exactly what pinning by hand reads: `idle` **18.77** against 41.59,
    // `walk` 32.00 against 45.33.
    //
    // So a set is framed by the frames' own box when its OWN pixels land there,
    // and by the shared fit otherwise. Every set is then at least as well framed
    // as a whole-root run framed it, and four of spineboy's sixteen much better.
    const shared = frameCandidate(
      prepared,
      pages,
      referenceBoxes,
      background,
      level,
      pixelWidth,
      pixelHeight,
      referenceViewport,
    );
    const sharedShape: SetFraming = {
      viewport: shared.viewport,
      how: HOW_BY_SOURCE[shared.report.source],
      fit: { ...shared.report, units: extentsOf(shared.report.fit, shared.viewport.scale, referenceViewport) },
      notes: [],
      declaredBox: shared.probe,
    };
    sharedFraming = sharedShape.fit;
    topProbe = shared.probe;
    let own = 0;
    for (let i = 0; i < prepared.length; i++) {
      const p = prepared[i];
      const probed =
        p.pairs.length === 0
          ? { framed: null, probe: null }
          : frameByDeclaredBox(
              [p],
              pages,
              slices[i],
              background,
              level,
              pixelWidth,
              pixelHeight,
              referenceViewport,
            );
      const declared = probed.framed;
      const chosen: SetFraming = declared
        ? {
            viewport: declared.viewport,
            how: HOW_BY_SOURCE[declared.report.source],
            fit: {
              ...declared.report,
              units: extentsOf(declared.report.fit, declared.viewport.scale, referenceViewport),
            },
            notes: framingNotes(declared.report, probed.probe),
            declaredBox: probed.probe,
          }
        : { ...sharedShape, notes: framingNotes(shared.report, probed.probe), declaredBox: probed.probe };
      if (declared) own++;
      // Per set, because the constant this pass removes is per set: issue #146
      // measured spineboy's `death` wanting (−1, +1) and its `jump` (0, −1) in the
      // same run and the same shared box. That is not the per-set *fitting* this
      // scope rejects — the offset is measured against the MAE itself, where one
      // shot's frames constrain the answer completely.
      framings.push(refined(root, [p], pages, chosen, background, pixelWidth, pixelHeight));
    }
    notes.push(
      `the framing was decided per frame set: ${own} of ${prepared.length} set(s) were measured in ` +
        `${FRAMES_SIDECAR}'s own box because their own pixels land there, and the rest in the one shared framing on ` +
        'the "shared box" line. A set framed by the frames\' own box cannot be moved by any other set. --framing ' +
        'shared measures every set in the shared framing instead, which is a different measurement and not ' +
        'comparable with this one.',
    );
  }
  return { scope, framings, topViewport, topHow, topFit, topProbe, sharedFraming };
}
