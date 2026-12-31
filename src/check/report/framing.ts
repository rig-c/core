import type { FramingReport, DeclaredBoxProbe, Framing, FramingHow, FramingRefinement } from '../types.ts';
import { FRAMES_SIDECAR } from '../../render_shared.ts';
import { COINCIDENT_PIXELS, EXTENT_SPREAD_REACH } from '../framing.ts';
import { REFINE_MIN_GAIN, REFINE_MIN_GAIN_MAE, type ContentBox, boxWidth, boxHeight } from '../../framing.ts';
import { f2, finite } from './format.ts';

/**
 * What the fit did, in one word.
 *
 * The declared box is never "unsettled" — it was not being iterated towards, it
 * was measured and kept, and `coincident` says the measurement that kept it.
 */
function convergence(framing: FramingReport): string {
  if (framing.settled) return 'settled';
  // `extent-spread` cannot collide with `settled` above: it is only reached when
  // the correction is over `COINCIDENT_PIXELS`, and settled is under a tenth of one.
  if (framing.source === 'declared') return framing.agrees ? 'coincident' : 'extent-spread';
  return framing.cycled ? 'cycling' : 'unsettled';
}

/**
 * The declared-box probe, as the one line that says which clause decided and by
 * how much — see `DeclaredBoxProbe`.
 *
 * Printed whether the box was taken or refused. A refusal used to be legible only
 * as the *absence* of `frames.json's own box` from the line above it, which is
 * exactly the shape of report a reader cannot check: rung 7 was refused on twelve
 * sets and the run had to reconstruct why from a diagnostic re-run (issue #194).
 */
export function declaredBoxLines(probe: DeclaredBoxProbe | null, indent = ''): string[] {
  if (probe === null) return [];
  if (probe.clause === 'no-pixels') {
    return [
      `${indent}  declared   ${FRAMES_SIDECAR}'s own box: REFUSED — the candidate draws no pixel at all in it, ` +
        'which is the loudest possible "not these coordinates".',
    ];
  }
  const asks = `a fit there asks for ${probe.distance.toFixed(2)} px`;
  const said =
    probe.clause === 'coincident'
      ? `TAKEN, coincident — ${asks}, under the ${COINCIDENT_PIXELS} px that separates a candidate in the frames' ` +
        'coordinates from one in its own'
      : probe.clause === 'extent-spread'
        ? `TAKEN, extent-spread — ${asks}, within the ${probe.reach.toFixed(2)} px this tolerance reaches ` +
          `(${(EXTENT_SPREAD_REACH * 100).toFixed(0)}% of the reference's box), and leaves ${probe.rms.toFixed(2)} ` +
          'px rms no similarity can absorb, which is a silhouette and not a transform'
        : `REFUSED, coordinates — ${asks}, ` +
          (probe.distance > probe.reach
            ? `past the ${probe.reach.toFixed(2)} px the extent-spread tolerance reaches`
            : `and explains all but ${probe.rms.toFixed(2)} px rms of it`) +
          ' — a different origin or a different unit';
  return [`${indent}  declared   ${FRAMES_SIDECAR}'s own box: ${said}, over ${probe.frames} frame(s).`];
}

/** The `framed to` line: the box that was rendered into, and how it was chosen. */
export function framedToLines(v: Framing, how: FramingHow | null, indent = ''): string[] {
  const said =
    how === 'candidate-pixels'
      ? "fitted to the candidate's own drawn pixels"
      : how === 'frames-viewport'
        ? `${FRAMES_SIDECAR}'s own box — the candidate measured into it`
        : '--viewport';
  return [
    `${indent}  framed to  ${v.pixelWidth}x${v.pixelHeight}px  ${v.scale.toFixed(6)} px/unit  ` +
      `world x[${v.x.toFixed(1)} .. ${(v.x + v.width).toFixed(1)}] y[${v.y.toFixed(1)} .. ${(v.y + v.height).toFixed(1)}]  (${said})`,
  ];
}

/**
 * What the MAE-refined pass found, in the words that separate its four answers.
 *
 * All four are printed, the identity included, because "the framing is already
 * where the picture is" is a measurement this pass makes and not a default it
 * falls back to — the same reason an assertion with nothing to measure reports
 * SKIP here rather than a pass. The two that decline a real offset are the loud
 * ones: they say the constant pixel is in the candidate rather than in the box.
 */
function refinementLines(refinement: FramingRefinement | null, indent = ''): string[] {
  if (refinement === null) return [];
  const { dx, dy, before, after, radius, frames } = refinement;
  const at = `${dx >= 0 ? '+' : ''}${dx}, ${dy >= 0 ? '+' : ''}${dy} px`;
  const worth =
    `${f2(before)} → ${f2(after)} over the reference's own pixels` +
    (before > 0 ? ` (${finite('refinement gain percentage', ((before - after) / before) * 100).toFixed(1)}% of the figure)` : '');
  const searched = `±${radius} px over ${frames} frame(s)`;
  if (refinement.declined === 'identity') {
    return [
      `${indent}             ⤷ MAE-refined pass: searched ${searched} and the identity won, so no part of this set's ` +
        'figure is a constant offset.',
    ];
  }
  if (refinement.declined === 'below-threshold') {
    return [
      `${indent}             ⤷ MAE-refined pass: the best offset in ${searched} was ${at}, worth ${worth} — under the ` +
        `${(REFINE_MIN_GAIN * 100).toFixed(0)}% / ${REFINE_MIN_GAIN_MAE.toFixed(2)} MAE this pass moves a box for, so ` +
        'the box was left alone.',
    ];
  }
  if (refinement.declined === 'box-is-exact') {
    return [
      `${indent}             ⚠️ a constant ${at} would take this set ${worth} — and it was NOT applied, because this ` +
        `box is ${FRAMES_SIDECAR}'s own and is not an estimate of anything. A constant pixel inside the box the ` +
        'frames were drawn at is your own figure sitting a pixel off, which is a thing to fix rather than to frame ' +
        'away. Read it beside the drift below.',
    ];
  }
  if (refinement.declined === 'pinned') {
    return [
      `${indent}             ⤷ a constant ${at} would take this set ${worth} — measured, NOT applied, because ` +
        '--viewport pinned the box.',
    ];
  }
  return [
    `${indent}             ⭐ MAE-refined by ${at}: ${worth}. The fit above registers the two extents, and the best ` +
      'fit of two extents is not the best alignment of two pictures — this pass takes that difference out, so the ' +
      'figures below are what is left after it rather than a constant offset read as motion.',
  ];
}

export function framingLines(framing: FramingReport | null, indent = ''): string[] {
  if (!framing) return [];
  const { fit } = framing;
  const c = fit.candidate;
  const r = fit.reference;
  const percent = (n: number): string => `${n >= 0 ? '+' : ''}${finite('fit aspect percentage', n * 100).toFixed(2)}%`;
  const box = (b: ContentBox): string =>
    `${finite('fit box width', boxWidth(b)).toFixed(1)}x${finite('fit box height', boxHeight(b)).toFixed(1)}px at (${b.left.toFixed(1)}, ${b.top.toFixed(1)})`;
  const signed = (n: number): string => `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;
  const out = [
    `${indent}  content    candidate ${box(c)}   reference ${box(r)}   (union over ${fit.frames} frame(s))`,
    `${indent}             ⤷ fit x${fit.scale.toFixed(6)}  offset ${signed(fit.dx)}, ${signed(fit.dy)} px   ` +
      `rms ${fit.rms.toFixed(2)} px over ${fit.frames * 4} edge(s)   ` +
      `union residual ${signed(fit.residualWidth)} x ${signed(fit.residualHeight)} px   ` +
      `aspect ${percent(fit.aspectError)}` +
      (framing.applied
        ? `  (${framing.source}, ${framing.passes} pass(es), ${convergence(framing)})`
        : '  (measured, NOT applied — --viewport pinned)'),
  ];
  out.push(...refinementLines(framing.refinement, indent));
  const spread = Math.max(Math.abs(fit.residualWidth), Math.abs(fit.residualHeight));
  if (spread > 1) {
    const axis = fit.residualWidth > 0 ? 'wider' : 'narrower';
    out.push(
      `${indent}             ⚠️ after the fit your shot still covers ${Math.abs(fit.residualWidth).toFixed(1)} px ` +
        `${axis} and ${Math.abs(fit.residualHeight).toFixed(1)} px ` +
        `${fit.residualHeight > 0 ? 'taller' : 'shorter'} than the reference's. One uniform scale cannot absorb ` +
        'that: something reaches somewhere nothing in the frames does, or is a different size. Read it before ' +
        'reading a drift.',
    );
  }
  if (fit.rms > 1) {
    out.push(
      `${indent}             ⚠️ the fit leaves ${fit.rms.toFixed(2)} px rms across the frames' edges, so no single ` +
        'scale and offset puts the two shots on each other — they are different shapes, not the same shape ' +
        'misframed.',
    );
  }
  const units = framing.units;
  if (units) {
    out.push(
      `${indent}  in units   candidate ${units.candidate.width.toFixed(1)} x ${units.candidate.height.toFixed(1)}   ` +
        `reference ${units.reference.width.toFixed(1)} x ${units.reference.height.toFixed(1)}   ` +
        `x${units.ratio.toFixed(4)}`,
    );
    out.push(
      `${indent}             ⤷ the same two boxes in world units. The framing absorbs a difference of pure scale on ` +
        'purpose — a rig is authored in its own coordinates — so this is the only place one shows. It compares ' +
        'only if you measured the shot in the frames’ own units.',
    );
  }
  return out;
}
