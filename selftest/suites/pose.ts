import { reportCase, probeDetail } from '../support/report.ts';
import {
  floorCorpusPresent,
  FLOOR_EXAMPLE,
  loadFloorScenes,
  floorSlots,
  type FloorTexture,
  type FloorCell,
  floorCell,
  FLOOR_FAIL_RATE,
  floorTrial,
  FLOOR_WITHIN_PX,
  searchLine,
} from '../../tools/pose_floor.ts';
import { INGEST_CORPUS_ROOT } from '../support/corpus-root.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { harnessTemp } from '../support/harness-temp.ts';
import { POSE_FLOOR, type PoseTrace } from '../../src/pose.ts';
import { preparePose } from './pose/prepare-pose.ts';
import { placements } from './pose/placements.ts';
import { searchWindow } from './pose/search-window.ts';
import { wallMarks } from './pose/wall-marks.ts';
import { refusals } from './pose/refusals.ts';
import { stationaryPost } from './pose/stationary-post.ts';
import { refinement } from './pose/refinement.ts';
import { canvasFit } from './pose/canvas-fit.ts';

function runPoseSuite(): number {
  console.log('\n── reading a pose frame: pose (issue #241) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const poseFixture = preparePose();
  placements(say, poseFixture);
  const windowChecks = searchWindow(say, poseFixture);
  wallMarks(say, windowChecks, poseFixture);
  refusals(say);
  canvasFit(say);

  // --- PO22: three cells of the measured floor, re-measured -----------------
  //
  // 🔒 `POSE_FLOOR` is a number read off `tools/pose_floor.ts`'s grid, and a
  // number read off a run is a number that stops being true silently the day
  // the search changes. The full grid is hundreds of `pose` runs and is not a
  // control; these are three of its cells — one scene, one size, the plainest,
  // a blurred and the native texture — and they hold the two claims §11.5 makes:
  // the flat cell is below the floor, part for part, and places at most the
  // floor's own failure share; the native cell is above it for most of its
  // parts and places more than the floor's under-share. ⚠️ Fetched art, so an
  // absent `examples/` is a HOLE here and never a pass.
  if (!floorCorpusPresent(INGEST_CORPUS_ROOT)) {
    console.log(`  SKIP  PO22 did not run: no ${FLOOR_EXAMPLE} export under ${INGEST_CORPUS_ROOT}.`);
    console.log('          run `bun run fetch-examples` and re-run this suite.');
    console.log('          ⚠️ This is a HOLE in this run, not a pass — the floor §11.5 states was not re-measured at all.');
    console.log(`  SKIP  PO23–PO25 did not run: no ${FLOOR_EXAMPLE} export under ${INGEST_CORPUS_ROOT}.`);
    console.log('          ⚠️ A HOLE as well — the coarse pass (issue #865) was not measured on the art it was fixed on.');
    console.log(`  SKIP  PO28–PO30 did not run: no ${FLOOR_EXAMPLE} export under ${INGEST_CORPUS_ROOT}.`);
    console.log('          ⚠️ A HOLE as well — the refinement (issue #877) was not measured on the trials it was fixed on.');
  } else {
    const { posable, scenes } = loadFloorScenes(INGEST_CORPUS_ROOT);
    const scene = scenes.slice(0, 1);
    const slots = new Map(scene.map((sc) => [sc.name, floorSlots(posable, sc)]));
    const work = mkdtempSync(join(harnessTemp(), 'rigc-pose-floor-'));
    const cell = (texture: FloorTexture): FloorCell => floorCell(posable, scene, slots, 32, texture, work);
    const [flat, blurred, native] = [cell('flat'), cell('blur2'), cell('native')];
    rmSync(work, { recursive: true, force: true });
    const share = (c: FloorCell): number => c.found / Math.max(1, c.trials.length);
    const below = (c: FloorCell): number => c.trials.filter((t) => t.legibility?.floor === 'below').length;
    const probes: string[] = [];
    if (flat.trials.length === 0) probes.push('the flat cell took no trials');
    if (below(flat) !== flat.trials.length) probes.push(`${flat.trials.length - below(flat)} flat part(s) read as above the floor`);
    if (share(flat) > FLOOR_FAIL_RATE) probes.push(`the flat cell placed ${flat.found}/${flat.trials.length}, over the floor's ${FLOOR_FAIL_RATE}`);
    if (below(native) * 2 > native.trials.length) probes.push(`${below(native)}/${native.trials.length} native part(s) read as below the floor`);
    if (share(native) <= POSE_FLOOR.rateBelow) {
      probes.push(`the native cell placed ${native.found}/${native.trials.length}, no better than the floor's under-share ${POSE_FLOOR.rateBelow}`);
    }
    if (share(blurred) < share(flat)) probes.push(`the blurred cell placed fewer than the flat one`);
    const held = probes.length === 0;
    say(
      'PO22_THREE_CELLS_OF_THE_MEASURED_FLOOR_STILL_SAY_WHAT_THE_FLOOR_SAYS',
      held,
      probeDetail(
        held,
        probes,
        `${FLOOR_EXAMPLE} ${scene[0].name} at 32 px: flat ${flat.found}/${flat.trials.length} found, ${below(flat)} below the ` +
          `floor; blur2 ${blurred.found}/${blurred.trials.length}; native ${native.found}/${native.trials.length}, ` +
          `${native.trials.length - below(native)} above — against detail ${POSE_FLOOR.detail}, under-share ${POSE_FLOOR.rateBelow}`,
      ),
      'a floor is a measurement, and a measurement nobody repeats is a number that goes on being printed after the ' +
        'search it measured has changed underneath it',
    );

    // --- PO23–PO25: the coarse pass sends the true basin down (issue #865) --
    //
    // ⭐ The trial the card was opened on: the setup pose's front fist at 48 px,
    // native texture. On the quarter-span grid the truth scored 0.035 and the
    // search came back ambiguous between two placements 173 px off at 0.148 —
    // the basin fell between two anchor cells and, on its own rung, ranked
    // fifth. It must now be FOUND, which is neither ambiguous nor wrong.
    const fistDir = mkdtempSync(join(harnessTemp(), 'rigc-pose-fist-'));
    const fist = floorTrial(posable, scene[0], 'front-fist', 48, 'native', join(fistDir, 'a'));
    const fistAgain = floorTrial(posable, scene[0], 'front-fist', 48, 'native', join(fistDir, 'b'));
    rmSync(fistDir, { recursive: true, force: true });
    say(
      'PO23_THE_FIST_THE_COARSE_PASS_USED_TO_STEP_OVER_PLACES_AT_ITS_TRUTH',
      fist.outcome === 'found' && fist.error !== null && fist.error <= FLOOR_WITHIN_PX,
      `${FLOOR_EXAMPLE} ${scene[0].name} front-fist at 48 px, native: ${fist.outcome}, ` +
        `${fist.error === null ? 'nothing placed' : `${fist.error.toFixed(2)} px from the truth`} (bar ${FLOOR_WITHIN_PX} px); ` +
        `residual at the truth ${fist.truthResidual.toFixed(4)}, best reported ${fist.legibility?.best ?? 'n/a'}`,
      'a truth that scores four times better than the answer reported is the search failing, not the part — and the ' +
        'grid it was measured on is the only place that failure could be seen (issue #865)',
    );

    // ⭐ What the lever promises, stated on cells this suite already measured:
    // a failure that remains is not the SEARCH's. A trial is `missed` when the
    // truth scores better than everything reported and nothing reported is on
    // it; on the quarter grid the native gun in this very cell was one.
    const cells = [flat, blurred, native];
    const missed = cells.flatMap((c) => c.trials.filter((t) => t.missed).map((t) => `${c.texture} ${t.slot}`));
    const failed = cells.reduce((n, c) => n + c.trials.length - c.found, 0);
    say(
      'PO24_NO_FAILURE_IN_THE_MEASURED_FLOOR_CELLS_IS_A_TRUTH_THE_SEARCH_MISSED',
      missed.length === 0 && failed > 0,
      probeDetail(
        missed.length === 0 && failed > 0,
        missed.map((m) => `${m} at 32 px: the truth scores better than every placement reported and none is on it`),
        `${failed} failed trial(s) over the flat, blur2 and native cells at 32 px, none of them a search miss — each ` +
          'is the objective preferring another placement, or the truth reported and tied',
      ),
      'a failure the search could fix and a failure it cannot read the same in a table of found counts; only the ' +
        'residual at the truth tells them apart, and the floor is only a floor of plainness if the misses are gone',
    );

    const same = JSON.stringify(fist) === JSON.stringify(fistAgain);
    say(
      'PO25_THE_FINER_COARSE_GRID_READS_THE_SAME_TRIAL_TWICE_THE_SAME',
      same,
      `front-fist at 48 px run twice through the whole trial: ${same ? 'byte-identical' : 'DIFFERENT'} ` +
        `(${fist.outcome}, ${fist.error?.toFixed(3) ?? 'n/a'} px)`,
      'PO11 reads the fixture twice on the grid it happens to use; this reads twice a part whose answer depends on ' +
        'the finer grid and the wider minima list, so an order dependence in either would show here first',
    );

    // --- PO28–PO30: the refinement keeps the basin it reached (issue #877) --
    //
    // ⭐ The four trials #865's finer grid placed and then lost to the
    // refinement. Three reached full resolution with the truth's candidate
    // ranked first or second and stopped 1.6–3.8 px off it at a shrunk scale,
    // on a point every single-axis probe scores worse and a joint move scores
    // better; the fourth, the 24 px shin, had its truth's candidate ranked 15th
    // at the 2x level and cut. Each must now be FOUND — placed within the bar
    // and not ambiguous — rather than merely within 2 px of an answer.
    const walk = scenes.find((sc) => sc.name.startsWith('walk'));
    const lostDir = mkdtempSync(join(harnessTemp(), 'rigc-pose-877-'));
    const four: [string, string, number][] = [
      [scene[0].name, 'front-shin', 24],
      [walk?.name ?? '', 'front-upper-arm', 48],
      [walk?.name ?? '', 'goggles', 48],
      [scene[0].name, 'goggles', 96],
    ];
    const shinTrace: PoseTrace = { levels: [], measured: [] };
    const againTrace: PoseTrace = { levels: [], measured: [] };
    const placed = four.map(([frame, slot, size], i) => {
      const sc = scenes.find((x) => x.name === frame);
      if (sc === undefined) throw new Error(`internal: the floor corpus has no scene "${frame}"`);
      return { frame, slot, size, trial: floorTrial(posable, sc, slot, size, 'native', join(lostDir, String(i)), i === 0 ? shinTrace : undefined) };
    });
    const goggles = scenes.find((x) => x.name === four[3][0]);
    const gogglesAgain =
      goggles === undefined ? null : floorTrial(posable, goggles, 'goggles', 96, 'native', join(lostDir, 'again'), againTrace);
    rmSync(lostDir, { recursive: true, force: true });
    const fourOk = placed.every((p) => p.trial.outcome === 'found' && p.trial.error !== null && p.trial.error <= FLOOR_WITHIN_PX);
    say(
      'PO28_THE_FOUR_TRIALS_THE_REFINEMENT_LOST_AFTER_865_PLACE_AT_THEIR_TRUTH',
      fourOk,
      probeDetail(
        fourOk,
        placed
          .filter((p) => !(p.trial.outcome === 'found' && p.trial.error !== null && p.trial.error <= FLOOR_WITHIN_PX))
          .map(
            (p) =>
              `${p.frame} ${p.slot} at ${p.size} px, native: ${p.trial.outcome}, ` +
              `${p.trial.error === null ? 'nothing placed' : `${p.trial.error.toFixed(2)} px`} (bar ${FLOOR_WITHIN_PX} px), ` +
              `truth ${p.trial.truthResidual.toFixed(4)} against best ${p.trial.legibility?.best ?? 'n/a'}`,
          ),
        placed.map((p) => `${p.frame} ${p.slot} ${p.size} px: ${p.trial.error?.toFixed(2) ?? 'n/a'} px`).join('; ') +
          ` — every one found, within ${FLOOR_WITHIN_PX} px and not ambiguous`,
      ),
      'a basin the search reached and then walked out of is the search failing on the last step it takes, and these ' +
        'four are where #865 measured it doing so',
    );

    // The shin was the one lost to the cutoff rather than to a polish, so this
    // reads WHERE it survived: its truth's candidate ranks past twelve at some
    // level — the count this was before #877 — and the next level still takes it.
    const OLD_REFINE_CANDIDATES = 12;
    const shin = placed[0].trial;
    const past = shin.search.findIndex((l) => l.rank >= OLD_REFINE_CANDIDATES && l.carried && l.distance <= FLOOR_WITHIN_PX);
    const carriedOk = past >= 0 && shin.outcome === 'found';
    say(
      'PO29_A_CANDIDATE_RANKED_PAST_THE_OLD_TWELVE_IS_CARRIED_TO_THE_ANSWER',
      carriedOk,
      carriedOk
        ? `${placed[0].frame} front-shin at 24 px: the truth's candidate ranks #${shin.search[past].rank} at the ` +
            `${shin.search[past].reduction}x level, ${shin.search[past].distance.toFixed(2)} px off, is carried, and the trial ` +
            `is found ${shin.error?.toFixed(2)} px from the truth`
        : `${placed[0].frame} front-shin at 24 px: ${shin.outcome}; per level ${searchLine(shin)}`,
      'a cutoff by rank is a guess about which candidates can still win, and on this trial the one it cut was the ' +
        'truth — the rank is read off the trace, so the survival is measured rather than inferred from the answer',
    );

    const traceSame = gogglesAgain !== null && JSON.stringify(placed[3].trial) === JSON.stringify(gogglesAgain);
    say(
      'PO30_THE_ESCAPING_POLISH_READS_THE_SAME_TRIAL_TWICE_THE_SAME',
      traceSame && againTrace.levels.length > 0,
      `${four[3][0]} goggles at 96 px, native, run twice through the whole trial (the second with a trace kept): ` +
        `${traceSame ? 'byte-identical' : 'DIFFERENT'} (${placed[3].trial.outcome}, ${placed[3].trial.error?.toFixed(3) ?? 'n/a'} px, ` +
        `${againTrace.levels.length} level(s) traced)`,
      'the escape restarts a polish from a point chosen by comparing residuals, which is exactly where an order ' +
        'dependence would enter; this trial takes that path, so it would show here first',
    );
  }

  stationaryPost(say);
  refinement(say, poseFixture);

  return bad;
}

export { runPoseSuite };
