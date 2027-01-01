import * as poseSearch from '../../../src/pose.ts';
import { type PoseTrace, estimatePose, normaliseDegrees } from '../../../src/pose.ts';
import { polishRegressions, coarseRowDisagreements } from './trace.ts';
import { probeDetail } from '../../support/report.ts';
import { realRepeatedPoseFixtures, poseNearestEach, poseWithin, poseSay, POSE_TOLERANCE } from './fixtures.ts';
import { type Say, type preparePose } from './prepare-pose.ts';
import { objectiveControls } from './objective-controls.ts';

export function refinement(say: Say, poseFixture: ReturnType<typeof preparePose>): void {
  const { fixture, report } = poseFixture;
  objectiveControls(say);

  // --- PO26–PO27: the refinement, read through its trace (issue #877) -----
  //
  // 🔍 The card said the polish "leaves a basin it is in and settles on a worse
  // residual", and named two cures: never accept a worse residual, or restart
  // from the best point seen. The trace answered it before either was built: a
  // polish accepts a probe only when it scores strictly lower on its own level's
  // objective, so a rise from one level to the next is a change of objective
  // (another sample set on another plate), never a step taken uphill. This holds
  // the invariant that made the card's first cure unnecessary — on the fixture,
  // no generated art needed — and holds the trace to not changing the answer.
  {
    const trace: PoseTrace = { levels: [], measured: [] };
    const traced = estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath, trace });
    const found = polishRegressions(trace);
    const polishes = trace.levels.reduce((n, l) => n + l.paths.length, 0);
    const steps = trace.levels.reduce((n, l) => n + l.paths.reduce((m, p) => m + p.length, 0), 0);
    // The same reader must name a polish forged to walk uphill, or its silence
    // above says nothing. The first polish that moved at all gets its first
    // step pushed above where it started.
    const forged: PoseTrace = JSON.parse(JSON.stringify(trace)) as PoseTrace;
    const moved = forged.levels.find((l) => l.paths.some((p) => p.length > 0));
    const seed = moved === undefined ? -1 : moved.paths.findIndex((p) => p.length > 0);
    if (moved !== undefined) moved.paths[seed][0].residual = moved.starts[seed] + 0.01;
    const caught = polishRegressions(forged);
    const held = found.length === 0 && steps > 0 && moved !== undefined && caught.length > 0;
    say(
      'PO26_NO_POLISH_ENDS_ON_A_WORSE_RESIDUAL_THAN_IT_STARTED_FROM',
      held,
      probeDetail(
        held,
        [
          ...found,
          ...(steps === 0 ? ['the trace recorded no accepted move at all, so there was nothing to hold'] : []),
          ...(moved !== undefined && caught.length === 0 ? ['a polish forged to walk uphill was not named'] : []),
        ],
        `${polishes} polish(es) over ${trace.levels.length} level(s) of ${traced.parts.length} part(s), ${steps} accepted ` +
          `move(s), every one strictly below the point before it; a forged uphill step is named: ${caught[0] ?? 'n/a'}`,
      ),
      'a search that could report a point worse than one it had already stood on is a search whose answer depends on ' +
        'where it happened to stop — and it is the premise issue #877 opened on, measured false before any cure was built',
    );

    const plain = JSON.stringify(report.parts);
    const same = JSON.stringify(traced.parts) === plain;
    const narrowed = estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath, trace: { levels: [], measured: [] }, rotation: { minDeg: -5, maxDeg: 5 } });
    const differs = JSON.stringify(narrowed.parts) !== plain;
    say(
      'PO27_A_TRACED_SEARCH_REPORTS_WHAT_AN_UNTRACED_ONE_DOES',
      same && differs,
      `${traced.parts.length} part(s) read with a trace and without: ${same ? 'byte-identical' : 'DIFFERENT'}; ` +
        `the same comparison on a run with the rotation window narrowed to -5,5: ${differs ? 'different, as it must be' : 'IDENTICAL — the comparison cannot fail'}`,
      'the trace is an instrument pointed at the search, and an instrument that moves what it measures reports a ' +
        'search nobody ran without it',
    );

    // --- PO33: the coarse row the trace keeps is the field's own (issue #892) --
    //
    // 🔍 The measurement #892 asked for — how often the seed nearest the truth
    // reaches refinement carrying a half-turn, and by how much the truth's
    // rotation lost its cell — is read off `coarseRotations`, which the trace
    // recomputes rather than copies out of the field. So the row is only
    // evidence if it IS the field: every coarse seed's carried rung must be the
    // least value of its row and equal the residual the seed carries, bit for
    // bit. A row forged to put another rung below the carried one must be named.
    {
      const rows = trace.levels.filter((l) => l.coarseRotations !== null);
      const seeds = rows.reduce((n, l) => n + l.seeds.length, 0);
      const found = coarseRowDisagreements(trace);
      const forged: PoseTrace = JSON.parse(JSON.stringify(trace)) as PoseTrace;
      const target = forged.levels.find((l) => l.coarseRotations !== null && l.coarseRotations.ladder.length > 1 && l.seeds.length > 0);
      if (target !== undefined && target.coarseRotations !== null) {
        const row = target.coarseRotations.residuals[0];
        const carried = target.coarseRotations.ladder.findIndex((r) => Math.abs(normaliseDegrees(r) - target.seeds[0].rotationDeg) < 1e-9);
        row[carried === 0 ? 1 : 0] = target.seeds[0].residual / 2;
      }
      const caught = coarseRowDisagreements(forged);
      const held = found.length === 0 && seeds > 0 && target !== undefined && caught.length > 0;
      say(
        'PO33_THE_TRACED_COARSE_ROW_IS_THE_FIELD_EACH_SEED_WAS_PICKED_FROM',
        held,
        probeDetail(
          held,
          [
            ...found,
            ...(seeds === 0 ? ['the trace recorded no coarse row at all, so there was nothing to hold'] : []),
            ...(target === undefined ? ['no coarse row had two rungs to forge'] : []),
            ...(target !== undefined && caught.length === 0 ? ['a row forged to put another rung below the carried one was not named'] : []),
          ],
          `${seeds} coarse seed(s) over ${rows.length} part(s): each carries the least rung of its traced row, at the residual ` +
            `it was handed down with; a forged row is named: ${caught[0] ?? 'n/a'}`,
        ),
        'a rotation table read off a row the search never used would measure an arithmetic nobody ran — and the ' +
          'table is what decided that the coarse field needs no second rotation (issue #892)',
      );
    }
  }

  // Same public inputs that exposed the defect. Truth uses authored geometry,
  // never an estimate or a locator-supplied seed. The old search is the plant.
  {
    const cases = realRepeatedPoseFixtures();
    for (let i = 0; i < cases.length; i++) {
      const fx = cases[i];
      const read = (legacy: boolean) => {
        const trace: PoseTrace = { levels: [], measured: [] };
        const p = estimatePose({ imagesDir: fx.images, parts: [fx.part], framePath: fx.frame, coarsePolicy: legacy ? 'legacy-only' : 'short-support', trace }).parts[0];
        const found = p.placement ? [p.placement, ...p.alternates] : [];
        const delta = poseNearestEach(found, [fx.truth])[0];
        return { held: p.refusal === null && delta !== null && poseWithin(delta), delta, p, trace };
      };
      const current = read(false), old = read(true);
      say(
        `PO${36 + i}_A_REPEATED_PUBLIC_PART_RETAINS_ITS_INTENDED_POSITION`,
        current.held && !old.held,
        `${fx.name}: current ${current.p.ambiguous ? 'AMBIG' : 'PLACE'} ${current.delta ? poseSay(current.delta) : 'absent'}; ` +
          `original search ${old.delta ? poseSay(old.delta) : 'absent'}; the ${POSE_TOLERANCE.translate}px/${POSE_TOLERANCE.rotateDeg}°/${POSE_TOLERANCE.scaleRatio * 100}% bar is unchanged`,
        'a lower residual on another repeated part must not hide the intended fit; a seed reaching a coarse level alone does not guarantee the final translation bar',
      );
    }
  }


  {
    const select = poseSearch.poseCoarseMinima;
    let equal = typeof select === 'function', bounded = false, coveredOnly = false;
    const rows: string[] = [];
    if (typeof select === 'function') {
      // Independent exhaustive oracle: choose minima, sort stably, run ALL NMS,
      // remove covered accepted points, then take the requested prefix.
      type Field = Parameters<typeof select>[0];
      const oracle = (f: Field, radius: number, keep: number, support: number, covered: ReturnType<typeof select>) => {
        const candidates: ReturnType<typeof select> = [];
        for (let y = 0; y < f.rows; y++) for (let x = 0; x < f.cols; x++) {
          const r = f.residual[y * f.cols + x];
          if (!Number.isFinite(r)) continue;
          let lower = false;
          for (let yy = 0; yy < f.rows; yy++) for (let xx = 0; xx < f.cols; xx++) {
            if (Math.max(Math.abs(x - xx), Math.abs(y - yy)) <= radius && Math.hypot((x - xx) * f.stride, (y - yy) * f.stride) <= support && f.residual[yy * f.cols + xx] < r) lower = true;
          }
          if (!lower) candidates.push({ cx: (x + .5) * f.stride, cy: (y + .5) * f.stride, rotDeg: f.rotDeg[y * f.cols + x], scale: f.scale, residual: r });
        }
        candidates.sort((a, b) => a.residual - b.residual);
        const accepted: ReturnType<typeof select> = [];
        let spacingChecks = 0;
        for (const c of candidates) if (!accepted.some((a) => { spacingChecks++; return Math.hypot(a.cx - c.cx, a.cy - c.cy) <= Math.min(radius * f.stride, support); })) accepted.push(c);
        return { prefix: accepted.filter((c) => !covered.some((a) => Math.hypot(a.cx - c.cx, a.cy - c.cy) <= support)).slice(0, keep), spacingChecks, accepted: accepted.length };
      };
      for (const [cols, size, support, flat] of [[12, 144, .25, true], [5, 15, 1, true], [5, 15, 1.5, false], [32, 1024, 1e6, true]] as const) {
        const field: Field = { cols, rows: size / cols, stride: 1, scale: 1, residual: new Float64Array(size).fill(0), rotDeg: new Float64Array(size) };
        if (!flat) for (let i = 0; i < size; i++) field.residual[i] = (i * 7 % 11) / 11;
        const covered = [{ cx: cols === 32 ? 16.5 : .5, cy: cols === 32 ? 16.5 : .5, rotDeg: 0, scale: 1, residual: 0 }];
        const observation = { accepted: 0, covered: 0, spacingChecks: 0 };
        const radius = cols === 32 ? 1 : 4;
        const got = select(field, radius, 5, support, covered, observation), expected = oracle(field, radius, 5, support, covered);
        equal &&= JSON.stringify(got) === JSON.stringify(expected.prefix);
        if (cols === 32) coveredOnly = got.length === 0 && observation.accepted === observation.covered && observation.accepted === expected.accepted && observation.spacingChecks <= size * 9 && expected.spacingChecks > size * 9;
        if (support < field.stride) bounded = got.length === 5 && observation.accepted === 5 + covered.length && observation.accepted < size;
        rows.push(`${cols}x${field.rows}/support${support}: ${got.length} novel from ${observation.accepted} accepted; spacing checks ${observation.spacingChecks}, exhaustive ${expected.spacingChecks}`);
      }
    }
    say('PO40_THIN_AND_TIED_FIELDS_KEEP_THE_EXACT_NOVEL_PREFIX_WITH_BOUNDED_ACCEPTANCE', equal && bounded && coveredOnly, rows.join('; '), 'legacy-covered accepted points still suppress their neighbors; taking five before coverage filtering starves the budget, while collecting the whole plateau is quadratic');
    let refused = false;
    try { estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath, coarsePolicy: 'typo' as never }); }
    catch (error) { refused = error instanceof poseSearch.PoseError && error.message.includes('coarsePolicy') && error.message.includes('typo') && error.message.includes('short-support') && error.message.includes('legacy-only'); }
    const explicit = estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath, coarsePolicy: 'short-support' });
    say('PO41_AN_UNKNOWN_RUNTIME_SEARCH_POLICY_IS_REFUSED_AND_OMITTING_IT_USES_THE_CURRENT_SEARCH', refused && JSON.stringify(explicit) === JSON.stringify(report), `unknown policy refused=${refused}; explicit current search matches default=${JSON.stringify(explicit) === JSON.stringify(report)}`, 'a misspelled JavaScript policy must not silently disable the repeated-part repair');
  }
}
