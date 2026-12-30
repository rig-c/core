import { probeDetail } from '../../support/report.ts';
import { posableFromText, spinePoser, sampleAnimation } from '../../../src/render.ts';
import { seamsOf } from '../../../src/seam.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SEAM_PROBE_PAIRS, seamPairOf } from './probe.ts';
import { seamClosedFaults, seamTurnFaults, seamApartFaults, seamShiftFaults, seamOwnerFaults, seamOwnerSwapFaults, seamSkipFaults } from './faults.ts';
import { readSeamProbe } from './readings.ts';

export function runOwnerAndPlantControls(reading: ReturnType<typeof readSeamProbe>, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const { fps, pre, built, apartBuilt, cli, cliSkip, library, clean, cleanSkip } = reading;
  // SE17–SE21 — owner attribution is additive; a sum alone cannot tell whose cells were counted.
  const reversedPairs = SEAM_PROBE_PAIRS.map(({ a, b }) => ({ a: b, b: a }));
  const reversed = library(built, reversedPairs);
  {
    const faults = [...pre, ...seamOwnerFaults(cli), ...seamOwnerFaults(cliSkip)];
    const ok = faults.length === 0;
    say('SE17_GHOST_OWNERS_PARTITION_EVERY_UNION_HIT', ok, probeDetail(ok, faults, 'every owner count, box, cell, area, sparse span and earliest worst partitions ghost; closed and SKIP pairs retain empty owner readings'), 'issue #1555: ghostA and ghostB are the existing ghost cells, partitioned by their drawing piece');
  }
  {
    const faults = [...pre, ...seamOwnerSwapFaults(clean, reversed, fps)];
    const ok = faults.length === 0;
    say('SE18_REVERSING_THE_PAIR_EXCHANGES_GHOST_OWNERS', ok, probeDetail(ok, faults, 'actual reversed pairs exchange complete owner readings; the independently derived shifted strip is leg_front/B only, and becomes A only'), 'issue #1555: a and b are input roles, independent of the pieces\' draw order');
  }
  {
    const mutant = library(built, SEAM_PROBE_PAIRS, { ghostOnlyA: true });
    const inverse = new Map([...clean].map(([set, pairs]) => [set, pairs.map((p) => ({ ...p, ghostA: p.ghostB, ghostB: p.ghostA }))]));
    const inverseReverse = new Map([...reversed].map(([set, pairs]) => [set, pairs.map((p) => ({ ...p, ghostA: p.ghostB, ghostB: p.ghostA }))]));
    const cleanFaults = [...pre, ...seamOwnerSwapFaults(clean, reversed, fps)];
    const fixedFaults = seamOwnerSwapFaults(mutant, reversed, fps);
    const inverseFaults = seamOwnerSwapFaults(inverse, inverseReverse, fps);
    const ok = cleanFaults.length === 0 && seamOwnerFaults(mutant).length === 0 && fixedFaults.length > 0 && inverseFaults.length > 0;
    say('SE19_WRONG_OWNER_MUTANTS_ARE_RED_WHILE_THE_SUM_STAYS_GREEN', ok, cleanFaults.length > 0 ? cleanFaults[0] : `all-to-A mutant: ${fixedFaults[0] ?? 'NOT CAUGHT'}; inverted labels on both pair orders: ${inverseFaults[0] ?? 'NOT CAUGHT'}`, 'issue #1555: partition alone admits an arbitrary owner, and swap alone admits two consistently inverted labels; the derived strip rejects both');
  }
  {
    const faults = [...pre];
    if (pre.length === 0) {
      const posable = posableFromText(readFileSync(join(built, 'skeleton.json'), 'utf8'), readFileSync(join(built, 'skeleton.atlas'), 'utf8'), built);
      const poser = spinePoser(posable.data);
      const sampled = sampleAnimation(poser, 'shift', fps, { geometry: true });
      const rest = poser.rest(undefined, sampled.map((f) => f.attachments ?? []));
      const frame = sampled[0];
      const sparse = [0, 2, 3, 5].map((index) => ({ index, time: index / fps, pieces: frame.pieces, attachments: frame.attachments ?? [] }));
      const pair = seamsOf([SEAM_PROBE_PAIRS[2]], rest, sparse, posable.pages)[0];
      faults.push(...seamOwnerFaults(new Map([['sparse', [pair]]])));
      if (JSON.stringify(pair.ghostB.spans.map((s) => s.frames)) !== JSON.stringify([[0, 0], [2, 3], [5, 5]]) || pair.ghostB.worst?.index !== 0) faults.push('sparse: missing spans or first tied maximum');
      for (const frames of [[], sparse.map((f) => ({ ...f, pieces: f.pieces.filter((p) => p.slot !== 'leg_front') }))]) {
        const p = seamsOf([SEAM_PROBE_PAIRS[2]], rest, frames, posable.pages)[0];
        if (p.status !== 'skip' || p.drawn !== 0 || p.ghostA.frames.length !== 0 || p.ghostB.frames.length !== 0) faults.push('empty or absent slot: owner reading is not empty SKIP');
        faults.push(...seamOwnerFaults(new Map([['empty', [p]]])));
      }
    }
    const ok = faults.length === 0;
    say('SE20_OWNER_READINGS_KEEP_EMPTY_SPARSE_AND_TIED_FRAMES', ok, probeDetail(ok, faults, 'indices 0,2,3,5 retain three spans and the first tied maximum; no frames or an absent slot has empty owner readings and SKIP'), 'issue #1555: owners have exactly the same frames/spans/worst contract as gap and ghost');
  }
  {
    const wide = library(built, SEAM_PROBE_PAIRS, { ghostAnyArt: true });
    const wideReverse = library(built, reversedPairs, { ghostAnyArt: true });
    // The band-only strip expectation deliberately does not apply to this existing mutant.
    const faults = [...pre, ...seamOwnerFaults(wide), ...seamOwnerFaults(wideReverse)];
    for (const [set, pairs] of wide) for (const p of pairs) {
      const q = seamPairOf(wideReverse, set, p.b, p.a);
      if (q === undefined || JSON.stringify(p.ghost) !== JSON.stringify(q.ghost) || JSON.stringify(p.ghostA) !== JSON.stringify(q.ghostB) || JSON.stringify(p.ghostB) !== JSON.stringify(q.ghostA)) faults.push(`${set}: ghostAnyArt does not exchange owner readings`);
    }
    if (seamShiftFaults(wide, fps).length === 0) faults.push('ghostAnyArt no longer widens the existing ghost predicate');
    const ok = faults.length === 0;
    say('SE21_GHOST_ANY_ART_PARTITIONS_THE_SAME_WIDENED_PREDICATE', ok, probeDetail(ok, faults, 'the existing ghostAnyArt mutant still widens ghost and both owner readings partition it and exchange on reversal'), 'issue #1555: ownership is counted only after the unchanged ghost predicate, including its existing mutant');
  }

  // SE11–SE16 — each planted wrong reading goes red, by the control that reads it.
  for (const [code, plant, reader, what, skip] of [
    ['SE11_A_SEAM_READ_IN_THE_WORLD_IS_RED', { world: true }, seamClosedFaults, 'SE01', false],
    ['SE12_A_GAP_READ_OUTSIDE_THE_BAND_HULL_IS_RED', { noHull: true }, seamTurnFaults, 'SE02', false],
    ['SE13_A_GAP_BOTH_VIEWS_MUST_FIND_IS_RED', { bothViews: true }, seamApartFaults, 'SE03', false],
    ['SE14_A_GHOST_READ_OFF_ANY_ART_IS_RED', { ghostAnyArt: true }, seamShiftFaults, 'SE04', false],
    ['SE15_A_PAIR_WITH_NO_BAND_READ_AS_CLOSED_IS_RED', { skipAsRead: true }, seamSkipFaults, 'SE05', true],
    ['SE16_A_READING_THAT_NEVER_FIRES_IS_RED', { never: true }, seamTurnFaults, 'SE02', false],
  ] as const) {
    const unplanted = skip ? cleanSkip : clean;
    const cleanFaults = pre.length > 0 ? pre : reader(unplanted, fps);
    const planted = pre.length > 0 ? [] : reader(skip ? library(apartBuilt, [{ a: 'skirt', b: 'leg' }], plant) : library(built, SEAM_PROBE_PAIRS, plant), fps);
    say(
      code,
      cleanFaults.length === 0 && planted.length > 0,
      cleanFaults.length > 0 ? `the unplanted reading is already red: ${cleanFaults[0]}` : planted.length === 0 ? `${JSON.stringify(plant)} planted and ${what}'s reading found nothing` : `${JSON.stringify(plant)} planted: ${what}'s reading names it — ${planted[0]}; unplanted it reads clean`,
      code === 'SE16_A_READING_THAT_NEVER_FIRES_IS_RED'
        ? 'issue #1456: a definition that never fires cannot pass — the planted control is a positive-rate floor'
        : 'issue #1456: a control nobody has seen fail is not a control — the plausible wrong readings are planted and caught by name',
    );
  }
}
