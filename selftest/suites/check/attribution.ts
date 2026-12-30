import { checkExtremes } from '../../support/check-extremes.ts';
import { checkAgainstFrames, OVERDRAW_RATIO, type ChainCheck } from '../../../src/check.ts';
import type { BaselineControls } from './baseline.ts';
import { chainWorst, comparedSets, overdrawWarnings } from './reports.ts';
import { CHECK_FRAMES, offsetOneChain, sidecarViewport } from './transcription.ts';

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

function runAttributionControls({ faithful, faithfulReport, f, reversed, reversedReport, r }: BaselineControls): number {
  let bad = 0;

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
  return bad;
}

export { runAttributionControls };
