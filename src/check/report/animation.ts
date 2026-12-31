import type { AnimationCheck, SheetCheck } from '../types.ts';
import { basename } from 'node:path';
import { chainTable } from './chains.ts';
import { declaredBoxLines, framedToLines, framingLines } from './framing.ts';
import { f2, finite } from './format.ts';
import { changeSummary, driftBoundLine, frameTable } from './frames.ts';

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

export function animationLines(anim: AnimationCheck, ownFraming: boolean, allFrames: boolean): string[] {
  const lines: string[] = [];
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
  if (ownFraming) {
    for (const line of framedToLines(anim.viewport, anim.framing, '   ')) lines.push(line);
    for (const line of framingLines(anim.framingFit, '   ')) lines.push(line);
    for (const line of declaredBoxLines(anim.declaredBox, '   ')) lines.push(line);
  }
  for (const note of anim.notes) lines.push(`     ⚠️ ${note}`);
  if (anim.compared === 0) {
    lines.push('');
    return lines;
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
    finite(`set ${JSON.stringify(anim.dir)} mean candidate pixels`, mine);
    finite(`set ${JSON.stringify(anim.dir)} mean reference pixels`, theirs);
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
  for (const line of frameTable(anim, allFrames)) lines.push(line);
  lines.push('');
  return lines;
}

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
  const path = `set ${JSON.stringify(anim.dir)} texture floor`;
  const explained = finite(path, anim.meanMae - t.aboveFloor);
  const share = anim.meanMae > 0 ? ` (${finite(path + " percentage", (explained / anim.meanMae) * 100).toFixed(1)}% of the figure above)` : '';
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
