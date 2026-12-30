import type {
  SheetCheck,
  CheckReport,
  AnimationCheck,
  FrameChange,
  FramingReport,
  DeclaredBoxProbe,
  Framing,
  FramingHow,
  FramingRefinement,
} from './types.ts';
import { basename } from 'node:path';
import { FRAMES_SIDECAR } from '../render_shared.ts';
import { framesToList } from './plates.ts';
import { SUBPIXEL_CLAMP, driftBound } from '../slots.ts';
import { hypot2 } from '../numeric.ts';
import { COINCIDENT_PIXELS, EXTENT_SPREAD_REACH } from './framing.ts';
import { REFINE_MIN_GAIN, REFINE_MIN_GAIN_MAE, type ContentBox, boxWidth, boxHeight } from '../framing.ts';

/** The sheet block, as the lines an author reads after the frame table. */
function sheetLines(sheet: SheetCheck | null): string[] {
  if (sheet === null) return [];
  const worst = sheet.worst
    .map((tile) => `f${String(tile.index).padStart(4, '0')}=${tile.mae.toFixed(1)}`)
    .join('  ');
  return [
    `     sheet      ${sheet.compared} of ${sheet.tiles} tile(s) of ${basename(sheet.file)} at ` +
      `${sheet.tileWidth}x${sheet.tileHeight}px in ${sheet.columns} column(s)   MAE mean ${f2(sheet.meanMae)}  ` +
      `worst ${f2(sheet.worstMae)} ${worstAt(sheet.worstTile, sheet.compared, 'tile(s)')}   ` +
      `(over the reference's own pixels, mean ${f2(sheet.meanMaeReference)})`,
    '                ⤷ the frames this set does not commit as files. The candidate is sampled at the set\'s own ' +
      "rate and rendered into the same box the frames above were, at the sheet's scale. Read the " +
      'series, not the mean: flat is framing or art, a spike is timing at that moment.',
    `                ⤷ worst ${sheet.worst.length}: ${worst}`,
  ];
}

// ---------------------------------------------------------------------------
// the report
// ---------------------------------------------------------------------------

/**
 * How much more than the reference a set may draw before `check` calls it
 * overdraw, as a ratio of drawn pixels.
 *
 * ## Why this direction needs its own warning
 *
 * `mae` divides by the pixels **either side drew** — the union — and the
 * candidate owns half of that denominator. A large, mostly transparent sprite
 * adds many cheap pixels to it and the *mean falls*, so anything optimising
 * against `mae` can buy a better score by drawing more, which is the opposite of
 * fidelity. Issue #119: spineboy-2's muzzle flare walked its own scale to 13x
 * doing exactly this, and cost every set in that run its framing. Reproduced
 * here, that candidate's `shoot` reads union MAE **39.65 against the honest
 * build's 47.20** — the metric calls the flare an improvement — while the same
 * difference over the reference's own pixels reads **73.06 against 52.54**.
 *
 * ⭐ Asymmetric on purpose. A candidate that draws LESS than the reference is
 * being punished by the MAE, not rewarded, and needs no warning to find out.
 *
 * ## Where 1.5 comes from
 *
 * Measured over the corpus rather than picked. Across the twelve committed
 * candidates in `bench/runs/` — 64 compared sets, 1 to 121 frames each — the
 * ratio spans **0.852 … 1.069** on 62 of them, and the two above that are both
 * the same shot on the same character: spineboy-1's `shoot@30fps` at 1.154 and
 * spineboy-2's at **1.274**, two-frame stills sets where the muzzle flare lands
 * a frame off. Rung 8's ball reads 1.041, rung 3's candidate 0.993.
 *
 * The 13x flare reads **1.850** on `shoot` and **3.199** on `shoot@30fps`, and
 * 0.94–1.01 on the fourteen sets that do not draw it — so the warning names the
 * shot the overdraw is in rather than colouring the whole run.
 *
 * 1.5 is the geometric middle of the gap between the widest honest reading and
 * the weakest defective one (1.274 · 1.850 ≈ 1.535²): half again as much ink as
 * the reference put down, which no honest candidate in the corpus approaches and
 * which the case this was built for clears on both its sets.
 *
 * ## What was measured and rejected: the content boxes
 *
 * Issue #119 suggests the two content boxes, and `check` has both. Measured, that
 * test is defeated by the framing it is measured through. `fitFraming` absorbs a
 * uniform scale on purpose, so a candidate that draws everything too big reads a
 * box growth of **−3.4 %** while its union MAE falls 137.6 → 36.0 — the fit
 * simply shrinks it back. It also fires where nothing is overdrawn: the
 * time-reversed fixture, whose ink is right and whose *timing* is wrong, reads
 * **+14.1 %** because sampling a reversed shot lands on different poses. Counting
 * ink is blind to both — that same reversed fixture draws **1.30–1.39x**, under
 * the bar, and a bloated one draws what it drew whatever the framing does with it
 * afterwards. C08 and C09 hold both ends of that.
 */
export const OVERDRAW_RATIO = 1.5;

const f2 = (n: number): string => n.toFixed(2);

export function checkLines(report: CheckReport, opts?: { allFrames?: boolean }): string[] {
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

  for (const anim of report.animations) {
    const played =
      anim.candidateAnimation !== null
        ? `candidate animation ${JSON.stringify(anim.candidateAnimation)}`
        : anim.animation === null
          ? 'setup pose'
          : 'nothing in the candidate to play against it';
    lines.push(`  ── ${anim.dir} — ${played}, ${anim.fps} fps ──`);
    lines.push(
      `     frames     ${anim.referenceFrames} on disk, candidate samples ${anim.candidateFrames}, ${anim.compared} compared`,
    );
    // Only when this set has a framing of its own: under a shared scope, or a pin,
    // the header already printed the one box every set was measured in, and
    // repeating it per set would read as though they differed.
    if (report.framingScope === 'per-shot' && report.viewport === null) {
      for (const line of framedToLines(anim.viewport, anim.framing, '   ')) lines.push(line);
      for (const line of framingLines(anim.framingFit, '   ')) lines.push(line);
      for (const line of declaredBoxLines(anim.declaredBox, '   ')) lines.push(line);
    }
    for (const note of anim.notes) lines.push(`     ⚠️ ${note}`);
    if (anim.compared === 0) {
      lines.push('');
      continue;
    }
    lines.push(
      `     MAE        mean ${f2(anim.meanMae)}  worst ${f2(anim.worstMae)} ${worstAt(anim.worstMaeFrame, anim.compared, 'frame(s)')}` +
        `   (0..255 over the union alpha; over the whole frame, mean ${f2(anim.meanMaeFrame)})`,
    );
    lines.push(
      `                ⤷ over the REFERENCE's own drawn pixels, mean ${f2(anim.meanMaeReference)} — the union figure ` +
        'compares two builds of the same rig; this one is the one to optimise against, because the union is yours to grow.',
    );
    for (const line of textureFloorLines(anim)) lines.push(line);
    if (anim.drawnRatio > OVERDRAW_RATIO) {
      const mine = Math.round(anim.frames.reduce((sum, f) => sum + f.candidatePixels, 0) / anim.frames.length);
      const theirs = Math.round(anim.frames.reduce((sum, f) => sum + f.referencePixels, 0) / anim.frames.length);
      lines.push(
        `                ⚠️ overdraw: this shot draws ${mine.toLocaleString('en-US')} px a frame where the reference ` +
          `draws ${theirs.toLocaleString('en-US')} — ${anim.drawnRatio.toFixed(2)}x as much ink, past the ` +
          `${OVERDRAW_RATIO}x no committed candidate reaches. Most of that excess lands in the MAE's own ` +
          'denominator and makes the figure above cheaper without moving a pixel closer, so read the one under it. ' +
          'Something here is drawn that should not be, or is far too big.',
      );
    }
    const blind =
      anim.framesWithoutDrift === 0
        ? ''
        : `   (${anim.framesWithoutDrift} of ${anim.compared} frame(s) attributed no slot at all)`;
    lines.push(
      anim.worstDriftFrame < 0
        ? `     slot drift no slot could be attributed in any of the ${anim.compared} frame(s) — read the MAE instead`
        : `     slot drift worst ${anim.worstDrift.toFixed(1)} px  ${JSON.stringify(anim.worstDriftSlot)} at ` +
          `f${String(anim.worstDriftFrame).padStart(4, '0')}${blind}`,
    );
    const boundLine = driftBoundLine(anim);
    if (boundLine !== null) lines.push(boundLine);
    lines.push(changeSummary(anim));
    for (const line of sheetLines(anim.sheet)) lines.push(line);
    for (const line of chainTable(anim)) lines.push(line);
    lines.push('');

    const listed = framesToList(anim, opts?.allFrames === true);
    const heading =
      listed.length === anim.frames.length
        ? 'every frame'
        : `the ${listed.length} frames worth reading — worst by MAE, plus every frame whose own change disagrees`;
    lines.push(`     ${heading}, in index order`);
    lines.push('       frame      MAE   union px     Δpx  ref Δ   worst slot            drift   how       slots   note');
    for (const frame of listed) {
      const worst = frame.slots.find((s) => s.slot === frame.worstSlot) ?? null;
      const drift = frame.worstDrift === null ? '    —' : `${frame.worstDrift.toFixed(1).padStart(5)}`;
      const how =
        worst === null
          ? '—        '
          : worst.method === 'template'
            ? `tmpl ${(worst.confidence ?? 0).toFixed(2)}`
            : 'component ';
      const note = [changeNote(frame.change), frame.unmatchedComponents > 0 ? `${frame.unmatchedComponents} reference component(s) no slot reaches` : '']
        .filter(Boolean)
        .join('; ');
      const change = frame.change
        ? `${String(frame.change.candidate).padStart(7)}${String(frame.change.reference).padStart(7)}`
        : `${'—'.padStart(7)}${'—'.padStart(7)}`;
      lines.push(
        `       f${String(frame.index).padStart(4, '0')} ${f2(frame.mae).padStart(8)}  ${String(frame.unionPixels).padStart(9)} ${change}   ` +
          `${(frame.worstSlot ?? '—').padEnd(20)} ${drift}   ${how.padEnd(9)} ${String(frame.attributed)}/${String(frame.drawn)}` +
          `${note ? `   ${note}` : ''}`,
      );
    }
    lines.push('');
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

/**
 * One set's texture decomposition, as the two lines under its MAE — see
 * `TextureFloor`.
 *
 * ⭐ The **bound** is printed as arithmetic and not as prose. `mae − aboveFloor`
 * is what the texture explained on these frames and `floor` is the most it could
 * have; a reader who is given only the second is one subtraction away from
 * treating it as the first, which is the error `TextureFloor`'s own doc exists to
 * head off.
 */
function textureFloorLines(anim: AnimationCheck): string[] {
  const t = anim.textureFloor;
  if (t === null) return [];
  const explained = anim.meanMae - t.aboveFloor;
  const share = anim.meanMae > 0 ? ` (${((explained / anim.meanMae) * 100).toFixed(1)}% of the figure above)` : '';
  return [
    `                ⭐ texture floor ${f2(t.floor)}  above it ${f2(t.aboveFloor)}   (over the reference's own ` +
      `pixels, ${f2(t.floorReference)} and ${f2(t.aboveFloorReference)})`,
    `                   ⤷ the same geometry through the other atlas's texels reads ${f2(t.aboveFloor)}, so the ` +
      `texture accounts for ${f2(explained)} of this set's MAE${share} and cannot account for more than ` +
      `${f2(t.floor)} — |MAE − above| ≤ floor, because absolute errors bound rather than add. A floor near zero ` +
      'is proof the texture is not the story here. 🚫 The figure of record is the MAE above, not this.',
  ];
}

/**
 * Which frame carried the worst MAE — or that none did.
 *
 * `AnimationCheck.worstMaeFrame` and `SheetCheck.worstTile` are `-1` when **no
 * compared frame differs from the reference at all**, because each worst is
 * tracked with a strict `>` from zero. That is the identity run, which is the run
 * an author calibrates on, and until issue #678 the sentinel went straight
 * through `padStart(4, '0')` and printed as `at f00-1` — a frame index that
 * cannot exist, on the two reports that are supposed to read as *nothing to
 * report*.
 *
 * ⚠️ The same sentinel is carried by `worstDriftFrame` and `worstChangeFrame`,
 * and both of those were already guarded where they print. Two of the four sites
 * had the idiom and two did not, which is the whole defect.
 */
function worstAt(frame: number, compared: number, unit: string): string {
  if (frame >= 0) return `at f${String(frame).padStart(4, '0')}`;
  return `(exact: none of the ${compared} compared ${unit} differs from the reference)`;
}

/**
 * What bounds the drift the summary line just printed.
 *
 * ⭐ A drift figure is unreadable on its own, and issue #698 is the bill for that:
 * §9.2 told an author to read one against `hypot(0.5, 0.5) = 0.71 px`, and four of
 * the seven shipped examples printed more than that against frames rendered from
 * themselves. The bound is per match and it is derived: a template match's
 * whole-pixel winner says how much of the figure is a *displacement*, and the
 * sub-pixel step can add at most `SUBPIXEL_CLAMP` on each axis to it. So a reader
 * comparing 0.4 px to a floor now sees the floor the match itself carries rather
 * than one read off a page about another rig.
 *
 * A component match has no such bound — the distance between two centroids is
 * bounded by nothing but how far this slot was allowed to have moved — and the
 * line says that instead of inventing one.
 */
function driftBoundLine(anim: AnimationCheck): string | null {
  if (anim.worstDriftFrame < 0 || anim.worstDriftSlot === null) return null;
  const frame = anim.frames.find((f) => f.index === anim.worstDriftFrame);
  const track = frame?.slots.find((s) => s.slot === anim.worstDriftSlot) ?? null;
  if (track === null) return null;
  if (track.method === 'component') {
    return (
      '                ⤷ a component match: the distance between two centroids, bounded by nothing but the ' +
      `${String(track.searchRadius)} px this slot could have moved and still be itself`
    );
  }
  const bound = driftBound(track);
  if (bound === null || track.wholePixel === null) return null;
  const { dx, dy } = track.wholePixel;
  return dx === 0 && dy === 0
    ? `                ⤷ bounded by ${bound.toFixed(2)} px — the correlation put this slot where the candidate ` +
        `drew it, so the whole figure is the sub-pixel step, clamped to ${SUBPIXEL_CLAMP} px on each axis`
    : `                ⤷ bounded by ${bound.toFixed(2)} px — the correlation moved this slot by (${dx}, ${dy}) ` +
        `whole pixel(s), plus a sub-pixel step clamped to ${SUBPIXEL_CLAMP} px on each axis`;
}

/** One drift, as the table says it: distance, slot, frame. */
function driftPhrase(drift: number, slot: string | null, frame: number): string {
  if (slot === null) return 'no slot attributable';
  return `${drift.toFixed(1)} px ${JSON.stringify(slot)} f${String(frame).padStart(4, '0')}`;
}

/** One set, broken down by chain — see `ChainCheck`. */
function chainTable(anim: AnimationCheck): string[] {
  if (anim.chains.length === 0) return [];
  const out: string[] = [];
  out.push(
    `     chains     ${anim.chains.length} from the candidate's own bone tree — the roster is at the foot of the report`,
  );
  out.push(
    `       ${'chain'.padEnd(20)} ${'slots'.padStart(6)}   ${'worst slot drift'.padEnd(33)} ` +
      `${'mean'.padStart(8)}   ${'MAE in it'.padStart(9)}   ${'share'.padStart(6)}`,
  );
  // Derivation order rather than worst-first, so the same row is in the same place
  // in every set's table and a run can be read down a column.
  for (const chain of anim.chains) {
    const mean = chain.driftSamples === 0 ? '—' : `${chain.meanDrift.toFixed(1)} px`;
    out.push(
      `       ${chain.chain.padEnd(20)} ${`${chain.drewSlots}/${chain.slots}`.padStart(6)}   ` +
        `${driftPhrase(chain.worstDrift, chain.worstDriftSlot, chain.worstDriftFrame).padEnd(33)} ` +
        `${mean.padStart(8)}   ${f2(chain.mae).padStart(9)}   ${`${(chain.maeShare * 100).toFixed(1)}%`.padStart(6)}`,
    );
  }
  if (anim.unattributedError > 0 && anim.chainDenominator > 0) {
    const share = (anim.unattributedError / anim.chainDenominator) * 100;
    out.push(
      `       ${'(unattributed)'.padEnd(20)} ${'—'.padStart(6)}   ${'—'.padEnd(33)} ${'—'.padStart(8)}   ` +
        `${'—'.padStart(9)}   ${`${share.toFixed(1)}%`.padStart(6)}`,
    );
  }
  out.push(
    "                ⤷ share is of this set's own difference over the REFERENCE's drawn pixels, split by nearest ink; " +
      '`MAE in it` is that same error per pixel. The rule, the denominator and what a 0 % row means are under ' +
      '"chains" at the foot of the report.',
  );
  return out;
}

/** One line per chain across every set, plus the roster the names refer to. */
function chainFoot(report: CheckReport): string[] {
  if (report.chains.length === 0) return [];
  const out: string[] = [];
  out.push('  ── chains ──');
  out.push(
    "  Cut from the CANDIDATE's own bone tree at every branch point: a chain runs from a root or a fork down to the",
  );
  out.push(
    '  next fork, a single-bone chain that is itself a fork folds into its parent, and each is named after the first',
  );
  out.push(
    '  bone in it that carries a slot. The reference is still nothing but pixels — this is your figure decomposed,',
  );
  out.push('  not the reference’s, which is what keeps it inside the ladder’s honesty rule.');
  out.push('');
  out.push("  MAE share divides the difference over the REFERENCE's own drawn pixels — the denominator from the MAE");
  out.push('  line above, which nothing you draw can grow — and splits it by giving each of those pixels to the chain');
  out.push('  whose ink is NEAREST it. So the shares are a partition and add to the whole, and no chain can look');
  out.push('  better by drawing more: growing its ink only pulls more of the reference’s pixels, and their error,');
  out.push('  into it. `MAE in it` is the same error per pixel it took, and it is the column that separates a chain');
  out.push('  that is WRONG from one that is merely large — a head and its features cover a lot of a figure and can');
  out.push('  carry a third of the error at a below-average figure per pixel.');
  out.push('');
  out.push('  ⚠️ Two things the split cannot do, both of which show rather than hide. Reference ink further from your');
  out.push('  ink than the part’s own size is left `(unattributed)` instead of blamed on a neighbour, so a part that');
  out.push('  has left its place stops being charged to whatever is next to it. And a chain that draws NOTHING seeds');
  out.push('  nothing and reads 0 % — which is why the slots column is beside the share: 0 % on 0 slots drawn is the');
  out.push('  loudest row here, not the quietest.');
  out.push(`    ${'chain'.padEnd(20)} ${'bones'.padEnd(57)} slots`);
  for (const chain of report.chains) {
    out.push(
      `    ${chain.name.padEnd(20)} ${chain.bones.join(', ').padEnd(57)} ` +
        `${chain.slots.length === 0 ? '(draws nothing)' : chain.slots.join(', ')}`,
    );
  }
  const rows = chainRollup(report);
  if (rows.length === 0) return out;
  out.push('');
  out.push(
    `    ${'chain'.padEnd(20)} ${'worst slot drift across every set'.padEnd(56)} ` +
      `${'mean'.padStart(8)}   ${'MAE in it'.padStart(9)}   ${'share'.padStart(6)}`,
  );
  for (const row of rows) {
    const where = row.set === null ? '' : ` in ${row.set}/f${String(row.frame).padStart(4, '0')}`;
    const worst =
      row.slot === null ? 'no slot attributable in any set' : `${row.drift.toFixed(1)} px ${JSON.stringify(row.slot)}${where}`;
    const mean = row.samples === 0 ? '—' : `${row.mean.toFixed(1)} px`;
    out.push(
      `    ${row.chain.padEnd(20)} ${worst.padEnd(56)} ${mean.padStart(8)}   ` +
        `${(row.pixels === 0 ? 0 : row.error / row.pixels).toFixed(2).padStart(9)}   ` +
        `${`${(row.share * 100).toFixed(1)}%`.padStart(6)}`,
    );
  }
  out.push('');
  return out;
}

interface ChainRollup {
  chain: string;
  drift: number;
  slot: string | null;
  set: string | null;
  frame: number;
  mean: number;
  samples: number;
  error: number;
  pixels: number;
  share: number;
}

/**
 * Each chain's worst reading anywhere in the run, worst share first.
 *
 * Worst-first here and derivation order in the per-set tables, deliberately: this
 * is the line a run’s README quotes, so it is ranked by what to fix, while a table
 * printed once per set is ranked so the sets line up.
 */
function chainRollup(report: CheckReport): ChainRollup[] {
  const rows = new Map<string, ChainRollup>();
  let denominator = 0;
  for (const anim of report.animations) {
    if (anim.compared === 0) continue;
    denominator += anim.chainDenominator;
    for (const chain of anim.chains) {
      const row = rows.get(chain.chain) ?? {
        chain: chain.chain,
        drift: 0,
        slot: null,
        set: null,
        frame: -1,
        mean: 0,
        samples: 0,
        error: 0,
        pixels: 0,
        share: 0,
      };
      if (chain.worstDriftSlot !== null && chain.worstDrift > row.drift) {
        row.drift = chain.worstDrift;
        row.slot = chain.worstDriftSlot;
        row.set = anim.dir;
        row.frame = chain.worstDriftFrame;
      }
      row.mean = row.mean * row.samples + chain.meanDrift * chain.driftSamples;
      row.samples += chain.driftSamples;
      row.mean = row.samples === 0 ? 0 : row.mean / row.samples;
      row.error += chain.error;
      row.pixels += chain.referencePixels;
      rows.set(chain.chain, row);
    }
  }
  const out = [...rows.values()];
  for (const row of out) row.share = denominator === 0 ? 0 : row.error / denominator;
  return out.sort((a, b) => b.share - a.share);
}

/** The per-frame change measure, as the animation's own summary line. */
function changeSummary(anim: AnimationCheck): string {
  if (anim.changePairs === 0) {
    return (
      '     per-frame no two compared frames are adjacent, so nothing was measured about how much this shot ' +
      'changes from frame to frame'
    );
  }
  if (anim.changeDisagreements === 0) {
    return `     per-frame all ${anim.changePairs} adjacent pair(s) change by as much as the reference's own frames do`;
  }
  const worst = anim.frames.find((f) => f.index === anim.worstChangeFrame);
  const at =
    worst && worst.change
      ? `; worst f${String(worst.index).padStart(4, '0')}, yours moved ${worst.change.candidate} px where the ` +
        `reference moved ${worst.change.reference}`
      : '';
  return (
    `     per-frame ${anim.changeDisagreements} of ${anim.changePairs} adjacent pair(s) change by a different ` +
    `amount than the reference does${at}`
  );
}

/** What one frame's change disagreement says, in the words that name the defect. */
function changeNote(change: FrameChange | null): string {
  if (!change || change.verdict === 'agrees') return '';
  if (change.verdict === 'moves') {
    return change.reference === 0
      ? 'the reference holds still here and yours does not'
      : `yours moves ${(change.candidate / Math.max(1, change.reference)).toFixed(0)}x the reference`;
  }
  return change.candidate === 0
    ? 'the reference moves here and yours holds still'
    : `yours moves ${(change.reference / Math.max(1, change.candidate)).toFixed(0)}x less than the reference`;
}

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
function declaredBoxLines(probe: DeclaredBoxProbe | null, indent = ''): string[] {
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

/** The framing, as the line an author reads before anything else. */
/** The `framed to` line: the box that was rendered into, and how it was chosen. */
function framedToLines(v: Framing, how: FramingHow | null, indent = ''): string[] {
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
    (before > 0 ? ` (${(((before - after) / before) * 100).toFixed(1)}% of the figure)` : '');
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

function framingLines(framing: FramingReport | null, indent = ''): string[] {
  if (!framing) return [];
  const { fit } = framing;
  const c = fit.candidate;
  const r = fit.reference;
  const percent = (n: number): string => `${n >= 0 ? '+' : ''}${(n * 100).toFixed(2)}%`;
  const box = (b: ContentBox): string =>
    `${boxWidth(b).toFixed(1)}x${boxHeight(b).toFixed(1)}px at (${b.left.toFixed(1)}, ${b.top.toFixed(1)})`;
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
