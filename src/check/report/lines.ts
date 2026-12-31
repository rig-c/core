import type { CheckReport } from '../types.ts';
import { FRAMES_SIDECAR } from '../../render_shared.ts';
import { SUBPIXEL_CLAMP } from '../../slots.ts';
import { hypot2 } from '../../numeric.ts';
import { checkReport } from './boundary.ts';
import { declaredBoxLines, framedToLines, framingLines } from './framing.ts';
import { chainFoot } from './chains.ts';
import { animationLines } from './animation.ts';

export function checkLines(report: CheckReport, opts?: { allFrames?: boolean }): string[] {
  checkReport(report);
  const lines: string[] = [];
  lines.push(`  candidate  ${report.candidate.skeleton}`);
  lines.push(`  atlas      ${report.candidate.atlas}`);
  lines.push(`  frames     ${report.framesDir}`);
  // Always printed, on both sides, because the reading a reader has to be able
  // to make is "which picture of this rig is this" — and a line that appears
  // only when a skin was named cannot say that the run used none (issue #571).
  lines.push(
    `  skin       candidate ${report.skin === null ? 'no skin set (the default skin alone)' : report.skin}   ` +
      `frames ${
        report.referenceSkin === null ? `no skin recorded in ${FRAMES_SIDECAR}` : report.referenceSkin
      }`,
  );
  // Always printed, like the skin line above it: which implementation posed the
  // candidate, and why — `render`'s `poser` line, word for word (issue #968).
  lines.push(`  poser      ${report.poser.note}`);
  lines.push(
    `  scope      ${
      report.framingScope === 'per-shot'
        ? "the framing decided per frame set (--framing shared measures every set in one shared framing)"
        : "one framing across every frame set (--framing per-shot lets a set take frames.json's own box instead)"
    }`,
  );
  const v = report.viewport;
  if (v !== null) lines.push(...framedToLines(v, report.framing));
  const r = report.referenceViewport;
  if (r) {
    lines.push(
      `  reference  ${r.pixelWidth}x${r.pixelHeight}px  ${r.scale.toFixed(6)} px/unit  ` +
        `world x[${r.x.toFixed(1)} .. ${(r.x + r.width).toFixed(1)}] y[${r.y.toFixed(1)} .. ${(r.y + r.height).toFixed(1)}]  (${FRAMES_SIDECAR})`,
    );
    lines.push('             ⤷ the two world boxes are different coordinate systems and do not compare; the pixel grid does.');
  }
  for (const line of framingLines(report.framingFit)) lines.push(line);
  if (report.framingScope !== 'per-shot' || report.viewport !== null) {
    for (const line of declaredBoxLines(report.declaredBox)) lines.push(line);
  }
  if (report.sharedFraming) {
    const shared = report.sharedFraming;
    const f = shared.fit;
    const signed = (n: number): string => `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;
    lines.push(
      `  shared box one box for all ${report.animations.length} set(s) leaves x${f.scale.toFixed(6)}  offset ` +
        `${signed(f.dx)}, ${signed(f.dy)} px   rms ${f.rms.toFixed(2)} px over ${f.frames * 4} edge(s)  ` +
        `(${shared.source}; used for every set that could not take the frames' own box)`,
    );
    lines.push(
      "             ⤷ how far one shared framing is from serving every set. A set below that took the frames' own " +
        'box instead is measured with no such correction at all; --framing shared measures every set here.',
    );
  }
  if (report.textureFrom) {
    const t = report.textureFrom;
    const scale = (values: number[] | null): string =>
      values === null ? 'no atlas beside it to read a scale: line from' : values.length === 0 ? 'no scale: line' : `scale: ${[...new Set(values)].join(', ')}`;
    lines.push(
      `  texture    from ${t.atlas} (${scale(t.scales)}) against the candidate's own (${scale(t.candidateScales)})` +
        `${t.unmatched.length === 0 ? '' : `   ⚠️ ${t.unmatched.length} region(s) not substituted`}`,
    );
    lines.push(
      "             ⤷ the candidate's own GEOMETRY through that atlas's texels — every world vertex is the " +
        'candidate\'s, only the page and the UVs are swapped, and they are swapped through the drawing\'s own ' +
        'coordinates so a rotated or trimmed pack re-seats nothing. What the two renders differ by is texture.',
    );
    if (t.unmatched.length > 0) {
      lines.push(
        `             ⚠️ not substituted: ${t.unmatched.join(', ')}. Those pieces kept their own texture, so the ` +
          'floor below is a MIXTURE and is a lower bound on the resampling rather than the whole of it.',
      );
    }
  }
  for (const note of report.notes) lines.push(`  ⚠️ ${note}`);
  lines.push('');

  const ownFraming = report.framingScope === 'per-shot' && report.viewport === null;
  for (const anim of report.animations) {
    for (const line of animationLines(anim, ownFraming, opts?.allFrames === true)) lines.push(line);
  }

  for (const line of chainFoot(report)) lines.push(line);

  lines.push('  MAE is the mean absolute RGB difference over the pixels either side covers, so it is');
  lines.push('  read against 255 and not against a threshold: there is no pass mark here any more than');
  lines.push('  there is one in `diff`. The figure under it divides the same difference by the pixels the');
  lines.push('  REFERENCE drew — a denominator you cannot grow, which is what makes it the one to author');
  lines.push('  against; it is not bounded by 255. Read the framing line first: it is upstream of every number');
  lines.push('  below, and a residual much wider than a pixel moves all of them at once.');
  lines.push('  The slots column is how many of the drawn slots could be attributed at all. A drift');
  lines.push('  marked `tmpl` was correlated against the slot’s own pixels because the reference');
  lines.push('  merged it into a neighbour; the number beside it is how much better that match was');
  lines.push('  than its best rival, and a slot that matched nothing at all is left out of the count.');
  lines.push('  Only the pixels of a slot that its own composite lets show are correlated — one it');
  lines.push('  draws over itself matches nothing at any offset, so leaving it in moves the answer');
  lines.push('  rather than costing it. A slot covered everywhere reports no drift and says so. The');
  lines.push('  `⤷ bounded by` line under a drift is what that figure could have reached: for a');
  lines.push(`  template match, its whole-pixel winner plus ${SUBPIXEL_CLAMP} px on each axis — so a winner at`);
  lines.push(
    `  the offset you drew bounds the whole figure at ${hypot2(SUBPIXEL_CLAMP, SUBPIXEL_CLAMP).toFixed(2)} px ` +
      'and says the drift is the',
  );
  lines.push('  instrument, not the rig. Read every drift against its own line and not against a page.');
  lines.push('  A `sheet` line is the frames a set does not commit as files: the candidate sampled at the');
  lines.push("  set's own rate against the tiles of its contact.png, in the same box the frame table used.");
  lines.push('  Read it as a series — flat is framing or art, a spike is timing at that moment — and note');
  lines.push('  that it is MAE only: the change columns below are pixel counts at frame scale.');
  lines.push('  `Δpx` and `ref Δ` are how many pixels each side moved since ITS OWN previous frame —');
  lines.push('  not against each other. They are the only columns that can see a held pose that is');
  lines.push('  not held, or a one-frame event that never fired: both are small in every frame and');
  lines.push('  wrong only in the relation between two, which is where the MAE cannot look.');
  return lines;
}
