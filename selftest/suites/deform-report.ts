import { A39 } from '../support/mesh-geometry-probes.ts';
import { reportCase, probeDetail, firstFew } from '../support/report.ts';
import {
  columnRatios,
  turnShifts,
  buildTurnRig,
  TURN_R,
  turnDeformBlock,
  TURN_COLUMNS,
  gateTurn,
  foldAngleDegrees,
  type TurnBuild,
  turnRow,
} from '../support/weighted-turn-probes.ts';
import { skeletonDataFromText, surveyDeformKeys } from '../../src/deformmeasure.ts';
import { MeshAttachment } from '@esotericsoftware/spine-core';
import { CoreInputError } from '../../src/core/index.ts';

/** Every `xN.NNNNNN` figure on the block lines matching `label`, in order. */
function blockFigures(block: string[], label: string): number[] {
  return block
    .filter((line) => line.trim().startsWith(label))
    .flatMap((line) => [...line.matchAll(/x(-?\d+\.\d+)/g)].map((m) => Number(m[1])));
}

function runDeformReportSuite(): number {
  let bad = 0;
  console.log('\n── the DEFORM report block (#316) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  // --- DR00: the control — four printed figures against one closed form -----
  const ratios = columnRatios(turnShifts(12));
  const expectedAreaMin = Math.min(...ratios);
  const expectedAreaMax = Math.max(...ratios);
  const DR_TIME = 0.62;
  const turn12 = buildTurnRig([], { time: DR_TIME, transform: { kind: 'yaw', radius: TURN_R, degrees: 12 } });
  const block12 = turnDeformBlock(turn12);
  const areas = blockFigures(block12, 'area');
  const stretches = blockFigures(block12, 'stretch');
  // One moving key on this fixture, so one `area` line and one `stretch` line.
  const drift = [
    Math.abs((areas[0] ?? NaN) - expectedAreaMin),
    Math.abs((areas[1] ?? NaN) - expectedAreaMax),
    Math.abs((stretches[0] ?? NaN) - expectedAreaMax),
    Math.abs((stretches[1] ?? NaN) - expectedAreaMin),
  ];
  const worstDrift = Math.max(...drift);
  say(
    'DR00_CONTROL_THE_PRINTED_RATIOS_ARE_THE_CLOSED_FORM_RATIOS',
    areas.length === 2 && stretches.length === 2 && worstDrift < 1e-5,
    areas.length === 2
      ? `12° on columns [${TURN_COLUMNS.join(', ')}] at R=${TURN_R}: the block prints area min x${areas[0]} max ` +
          `x${areas[1]} and stretch max x${stretches[0]} min x${stretches[1]}; the closed form gives ` +
          `x${expectedAreaMin.toFixed(6)} and x${expectedAreaMax.toFixed(6)} over the column pairs ` +
          `[${ratios.map((r) => r.toFixed(6)).join(', ')}]. Worst drift ${worstDrift.toExponential(2)}, tolerance 1e-5`
      : `the block printed ${areas.length} area figure(s) and ${stretches.length} stretch figure(s): ${block12.join(' | ')}`,
    'issue #296 measured FACE §4.2\'s ratio table by rendering seven variants and looking at them, and 0.637 stayed a ' +
      'number an author derived from the closed form rather than one the tool printed',
  );

  // --- DR01: the other closed form, and the two quantities' one relation ----
  //
  // An `affine` is the case where every figure is exact rather than nearly so:
  // the map is `diag(sx, sy)` at every vertex, so the area ratio is `sx·sy` on
  // every triangle and the singular values ARE the two scale factors. It is also
  // the control for `σ₁·σ₂ = |area ratio|`, which is the claim that lets the block
  // print both without printing two independent measurements.
  const [sx, sy] = [1.2, 0.74];
  const affine = buildTurnRig([], { time: DR_TIME, transform: { kind: 'affine', scale: [sx, sy] } });
  const affineBlock = turnDeformBlock(affine);
  const affineAreas = blockFigures(affineBlock, 'area');
  const affineStretch = blockFigures(affineBlock, 'stretch');
  const productDrift = Math.abs((affineStretch[0] ?? NaN) * (affineStretch[1] ?? NaN) - (affineAreas[0] ?? NaN));
  const affineDrift = Math.max(
    Math.abs((affineAreas[0] ?? NaN) - sx * sy),
    Math.abs((affineAreas[1] ?? NaN) - sx * sy),
    Math.abs((affineStretch[0] ?? NaN) - sx),
    Math.abs((affineStretch[1] ?? NaN) - sy),
  );
  say(
    'DR01_AN_AFFINE_KEY_PRINTS_ITS_OWN_DETERMINANT_AND_ITS_OWN_SCALES',
    affineAreas.length === 2 && affineStretch.length === 2 && affineDrift < 1e-5 && productDrift < 1e-5,
    affineAreas.length === 2
      ? `scale [${sx}, ${sy}]: area x${affineAreas[0]}..x${affineAreas[1]} against sx·sy = ${(sx * sy).toFixed(6)}, ` +
          `stretch max x${affineStretch[0]} min x${affineStretch[1]} against the two scales; worst drift ` +
          `${affineDrift.toExponential(2)}. σ₁·σ₂ − |area ratio| = ${productDrift.toExponential(2)}, tolerance 1e-5`
      : `the block printed ${affineAreas.length} area figure(s): ${affineBlock.join(' | ')}`,
    'the block prints an area ratio and a stretch pair as two readings of one map, and #317 made `affine` refuse a ' +
      'determinant at or below zero — so the determinant it refuses on has to be the one the report shows',
  );

  // --- DR02: the reversal count is A39's, not a second opinion --------------
  //
  // 🚨 This is the case the two halves of #296 could drift on. The gate refuses
  // the build and the report prints it, and if either re-derived the count they
  // would disagree on exactly the key an author is looking at.
  const folded = buildTurnRig([], { time: DR_TIME, transform: { kind: 'yaw', radius: TURN_R, degrees: 40 } });
  const foldedDetail = gateTurn(folded).failures.find((f) => f.assertion === A39)?.detail ?? '';
  const gateCount = Number(/(\d+) of (\d+) triangle\(s\) reverse winding/.exec(foldedDetail)?.[1] ?? NaN);
  const foldedBlock = turnDeformBlock(folded);
  const kept = /winding\s+(\d+) of (\d+) kept/.exec(foldedBlock.find((l) => l.includes('winding')) ?? '');
  const blockReversed = kept ? Number(kept[2]) - Number(kept[1]) : NaN;
  const rollupOf = (block: string[]): RegExpExecArray | null => {
    for (const line of block) {
      const hit = /reversed (\d+), collapsed (\d+), over (\d+) key\(s\) and (\d+) triangle sample\(s\)/.exec(line);
      if (hit) return hit;
    }
    return null;
  };
  const rollup = Number(rollupOf(foldedBlock)?.[1] ?? NaN);
  const namesA39 = foldedBlock.some((l) => l.includes('<- a fold: A39 refuses this key by name'));
  // And the other direction, which is what "a report, never a bar" has to mean:
  // the same fold DECLARED. A39 stops measuring it — SKIP, not PASS (DW04) — and
  // the block goes on printing the figures, because an author who has declared a
  // fold is the one person with no other way to see how far it goes. The survey
  // takes the exemption as an argument for exactly this reason; the report hands
  // it an empty set.
  const declared = buildTurnRig([], {
    time: DR_TIME,
    transform: { kind: 'yaw', radius: TURN_R, degrees: 40 },
    invariants: { meshSlots: 1, meshTriangles: 40, deformMayFold: [{ slot: 'head', why: 'the report-block probe' }] },
  });
  const declaredGate = gateTurn(declared);
  const declaredBlock = turnDeformBlock(declared);
  const declaredKept = /winding\s+(\d+) of (\d+) kept/.exec(declaredBlock.find((l) => l.includes('winding')) ?? '');
  const declaredReversed = declaredKept === null ? NaN : Number(declaredKept[2]) - Number(declaredKept[1]);
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). Two of the six
  // terms went unread and both are asserted as prose by the clean sentence.
  // Planted with the key's pointer reworded in `cli.ts`, it printed
  // *"…and the key carries the pointer at A39 by name"* — two clauses after
  // quoting the block line that does not, inside the same sentence. The four
  // readings behind `reportsAnyway` become four rows for the same reason: no
  // single figure can say which half of it fell.
  const foldProbes = [
    ...(Number.isFinite(gateCount)
      ? []
      : [`A39 did not fire on the folded build, so there is nothing to agree with: ${foldedDetail || '(no detail)'}`]),
    ...(blockReversed === gateCount
      ? []
      : [`the block's winding line reverses ${blockReversed} where A39 refuses ${gateCount}`]),
    ...(rollup === gateCount ? [] : [`the rollup reverses ${rollup} where A39 refuses ${gateCount}`]),
    ...(namesA39 ? [] : ['no key line carries "<- a fold: A39 refuses this key by name", so the block points at nothing']),
    ...(declaredGate.passed.includes(A39)
      ? ['under invariants.deformMayFold A39 PASSED rather than skipping, which is the vacuous pass SKIP exists for']
      : []),
    ...(declaredKept === null ? ['the declared build printed no winding line at all — the report went quiet with the gate'] : []),
    ...(declaredKept !== null && declaredReversed !== gateCount
      ? [`the declared build's winding line reverses ${declaredReversed} where A39 refuses ${gateCount}`]
      : []),
    ...(declaredBlock.some((l) => l.includes('A39 is exempt on "head"'))
      ? []
      : ['the declared block does not say A39 is exempt on "head"']),
    ...(declaredBlock.some((l) => l.includes('<- a fold, and A39 does not gate it'))
      ? []
      : ['the declared block does not mark the key as a fold the gate leaves alone']),
  ];
  const foldHeld = foldProbes.length === 0;
  say(
    'DR02_THE_BLOCKS_REVERSAL_COUNT_IS_THE_ONE_A39_REFUSES_ON',
    foldHeld,
    probeDetail(
      foldHeld,
      foldProbes,
      `40° past a ${foldAngleDegrees(TURN_COLUMNS, TURN_R).toFixed(3)}° fold: A39 refuses ${gateCount} of 32 ` +
        `triangles, the block prints "${(foldedBlock.find((l) => l.includes('winding')) ?? '').trim()}" and the ` +
        `rollup ${rollup} — and the key carries the pointer at A39 by name. Under ` +
        `invariants.deformMayFold the gate SKIPs ("${declaredGate.skipped.find((s) => s.assertion === A39)?.reason ?? ''}") ` +
        `and the block still prints "${(declaredBlock.find((l) => l.includes('winding')) ?? '').trim()}"`,
      (count) => `${count} of the two derivations' readings did not agree:`,
    ),
    'the report and the assertion are the two halves of #296 and share one survey in src/deformmeasure.ts — two ' +
      'derivations of one count drift, and the one that drifts silently is the report',
  );

  // --- DR03: and so are the three figures on A39's own stats line -----------
  const stats = gateTurn(turn12).stats;
  const totals = rollupOf(block12);
  say(
    'DR03_THE_ROLLUP_TOTALS_ARE_A39S_STATS_LINE',
    totals !== null &&
      Number(totals[3]) === stats.deformKeysMeasured &&
      Number(totals[4]) === stats.deformTrianglesMeasured &&
      Number(totals[2]) === stats.deformTrianglesCollapsed,
    totals === null
      ? `the block printed no rollup: ${block12.join(' | ')}`
      : `the block rolls up ${totals[3]} key(s), ${totals[4]} triangle sample(s) and ${totals[2]} collapsed; A39's ` +
          `stats line says deformKeysMeasured=${stats.deformKeysMeasured} ` +
          `deformTrianglesMeasured=${stats.deformTrianglesMeasured} ` +
          `deformTrianglesCollapsed=${stats.deformTrianglesCollapsed}`,
    'the keys the block does NOT print figures for — a `{ "t": 2.2 }` back-to-setup key — are still keys A39 measured, ' +
      'so a rollup that quietly dropped them would report a smaller sample than the gate ran',
  );

  // --- DR04: the quantity #296 asked for that cannot exist -----------------
  //
  // 🚨 #296's mock-up carried `coverage 100.00% of the art (setup 100.00%)`, and
  // that line is a tautology: coverage is rasterised from the attachment's UVS
  // against the part's alpha (`measureAuthoredMeshFit`), and a deform moves
  // positions and never uvs. The differential below is the strongest form of the
  // claim — a mesh turned INSIDE OUT reports the same coverage to six decimals,
  // which is #296's own complaint that "the coverage line still reports the setup
  // pose at 100.00%" stated as the reason not to print a second one.
  const fitOf = (build: TurnBuild): string =>
    build.result.meshes
      .map((m) => `${m.slot} coverage=${m.coverage?.toFixed(6)} overshoot=${m.overshoot?.toFixed(6)} hole=${m.holePixels ?? 0}px`)
      .join(' ');
  const posedUvsHeld = ((): boolean => {
    const data = skeletonDataFromText(folded.result.skeletonText, folded.result.atlasText);
    const attachment = data.defaultSkin?.getAttachment(0, 'head');
    if (!(attachment instanceof MeshAttachment)) return false;
    const before = [...attachment.regionUVs];
    surveyDeformKeys(data);
    return (
      attachment.regionUVs.length === before.length && [...attachment.regionUVs].every((u, i) => u === before[i])
    );
  })();
  const sameFit = fitOf(turn12) === fitOf(folded);
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). The selector below
  // read `sameFit` and nothing else, so the branch it picked asserted the other
  // two terms as facts: "posing every key left the attachment's uvs
  // bit-identical" is the PREMISE of this whole control, and it was printed by
  // the FAIL that the premise failing raised. The third term — that the block
  // prints no coverage line — was not mentioned in either branch at all, so a
  // `coverage` line appearing would have gone red with a detail about fits.
  const coverageLines = block12.filter((l) => /^\s+coverage/.test(l));
  const fitProbes = [
    ...(sameFit ? [] : [`the two builds reported different fits: [${fitOf(turn12)}] vs [${fitOf(folded)}]`]),
    ...(posedUvsHeld
      ? []
      : [
          'posing every key did NOT leave the attachment\'s uvs bit-identical (or "head" came back as something ' +
            'other than a mesh), so the premise that a deform cannot move coverage does not hold on this build',
        ]),
    ...firstFew(
      coverageLines.map((l) => `the block prints a per-key coverage line after all: ${l.trim()}`),
      'line(s)',
    ),
  ];
  const fitHeld = fitProbes.length === 0;
  say(
    'DR04_A_DEFORM_CANNOT_MOVE_COVERAGE_SO_THE_BLOCK_DOES_NOT_PRINT_IT',
    fitHeld,
    probeDetail(
      fitHeld,
      fitProbes,
      `the 12° build and the 40° FOLDED build report the same fit — ${fitOf(turn12)} — and posing every key left ` +
        'the attachment\'s uvs bit-identical, so a per-key coverage figure could only ever repeat the `meshes` line',
    ),
    '#296 asked for "coverage movement" per key; the measurement it would come from has no term a deform can move, ' +
      'and printing 100.00% beside 100.00% is a measurement\'s clothes on a definition',
  );

  // --- DR05: the block reads the artifact, the model line reads the spec ----
  //
  // DT00 established that a stated `yaw` and the transcribed table emit
  // BYTE-IDENTICAL skeletons. So the two blocks have to be identical too, except
  // on the one line that names the model — which is the sharpest available
  // statement that the figures come off the emitted geometry and the model line
  // comes off the spec.
  const transcribedBlock = turnDeformBlock(buildTurnRig(turnRow(12), { time: DR_TIME }));
  // The fixture keys `{ t: 0 }`, the model at `DR_TIME` and `{ t: 1 }`, so the
  // line to compare is named by its time — the first `DEFORM` line is a
  // back-to-setup key and says `authored table` under both spellings.
  const modelLine = (block: string[]): string =>
    (block.find((l) => l.trim().startsWith('DEFORM') && l.includes(`t=${DR_TIME.toFixed(6)}`)) ?? '').split('  t=')[1] ??
    '';
  const strip = (block: string[]): string => block.map((l) => l.replace(/(authored table|transform .*)$/, '')).join('\n');
  say(
    'DR05_THE_SAME_GEOMETRY_STATED_AND_TRANSCRIBED_PRINTS_ONE_BLOCK',
    strip(transcribedBlock) === strip(block12) &&
      /authored table/.test(modelLine(transcribedBlock)) &&
      /transform yaw {2}radius=170 degrees=12/.test(modelLine(block12)),
    strip(transcribedBlock) === strip(block12)
      ? `both spellings print the same figures, and the key line differs only in its model: transcribed says ` +
          `"${modelLine(transcribedBlock).trim()}", stated says "${modelLine(block12).trim()}"`
      : 'the two blocks differ somewhere other than the model line',
    'the model is quoted from the compiler\'s own transform report (#317) and never re-evaluated, so a block whose ' +
      'figures moved when the spelling changed would be measuring the spec instead of the artifact',
  );

  // --- DR06: the case the assertion is right to stay quiet about ------------
  //
  // ⭐ This is what the report ADDS, and the sharpest statement of it available.
  // FACE §9.2's build (a) gives the two far columns each other's shift: the far
  // side stretches where the model says it compresses, the head reads as turning
  // the wrong way at its own edge, and A39 is CORRECT to pass — no triangle
  // reverses, the winding is intact, and an assertion that fired here would be
  // reporting something it cannot measure (DW02). §9.3's second limit is that
  // `check` sees this only as 0.20 of 255 in an aggregate MAE, with nothing about
  // that number saying "the projection".
  //
  // ⇒ The block prints x1.362825 where the model's own table says x1.319121, with
  // no reference render anywhere. That is reference-free and per key, which is
  // the half of §9.3's limits 1 and 2 this closes.
  const straightShifts = turnShifts(12);
  const invertedShifts = [...straightShifts];
  [invertedShifts[0], invertedShifts[1]] = [invertedShifts[1], invertedShifts[0]];
  const invertedRow = TURN_COLUMNS.flatMap((_, i) => [invertedShifts[i], 0]);
  const invertedBuild = buildTurnRig(invertedRow, { time: DR_TIME });
  const invertedGate = gateTurn(invertedBuild);
  const invertedBlock = turnDeformBlock(invertedBuild);
  const invertedAreas = blockFigures(invertedBlock, 'area');
  const invertedRatios = columnRatios(invertedShifts);
  const wrongMax = Math.max(...invertedRatios);
  const wrongMin = Math.min(...invertedRatios);
  const invertedDrift = Math.max(
    Math.abs((invertedAreas[0] ?? NaN) - wrongMin),
    Math.abs((invertedAreas[1] ?? NaN) - wrongMax),
  );
  // The separation, which is the whole claim: the printed figures have to be the
  // WRONG projection's and not the right one's, by far more than the tolerance.
  const separation = Math.abs(wrongMax - Math.max(...ratios));
  say(
    'DR06_AN_INVERTED_BAND_IS_NOT_A_FOLD_AND_THE_BLOCK_SHOWS_IT_ANYWAY',
    invertedGate.failures.length === 0 &&
      invertedGate.passed.includes(A39) &&
      invertedAreas.length === 2 &&
      invertedDrift < 1e-5 &&
      separation > 0.04,
    invertedGate.failures.length === 0
      ? `the two far columns given each other's shift (${straightShifts[0]} <-> ${straightShifts[1]}): ${A39} ` +
          `${invertedGate.passed.includes(A39) ? 'PASSES' : 'did NOT run'} because the winding is intact, and the ` +
          `block prints area min x${invertedAreas[0]} max x${invertedAreas[1]} — the inverted table's own ratios ` +
          `[${invertedRatios.map((r) => r.toFixed(6)).join(', ')}], not the model's ` +
          `x${Math.min(...ratios).toFixed(6)}/x${Math.max(...ratios).toFixed(6)}. Drift ` +
          `${invertedDrift.toExponential(2)} against the wrong table, separation ${separation.toFixed(6)} from the ` +
          'right one'
      : `[${invertedGate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'FACE §9.3 limit 2: a wrong projection moves `check`\'s mean MAE by 0.20 of 255 and nothing about that number ' +
      'says "the projection" — and it needs a render of a build you already trust to say even that',
  );

  // Use a fresh reader so the invalid index cannot affect the other controls.
  const data = skeletonDataFromText(turn12.result.skeletonText, turn12.result.atlasText);
  const mesh = data.defaultSkin?.getAttachment(0, 'head');
  let refusal = 'head mesh missing';
  let named = false;
  if (mesh instanceof MeshAttachment) {
    const count = mesh.worldVerticesLength / 2;
    mesh.triangles[0] = count;
    refusal = 'survey returned a measurement';
    try {
      surveyDeformKeys(data);
    } catch (error) {
      if (!(error instanceof CoreInputError)) throw error;
      refusal = error.message;
      named = refusal.includes(`mesh "${mesh.name}" triangle 0 has index ${count};`) && refusal.includes(`0..${count - 1}`);
    }
  }
  say('DR07_SURVEY_REFUSES_AN_INDEX_PAST_THE_LAST_VERTEX', named, refusal,
    'a standalone survey must not report NaN as a measured area ratio');

  return bad;
}

export { runDeformReportSuite };
