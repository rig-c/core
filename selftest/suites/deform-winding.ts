import { gateProbe } from '../support/gate-probe.ts';
import { A39 } from '../support/mesh-geometry-probes.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase, probeDetail, firstFew } from '../support/report.ts';
import { PATH_RIG, PATH_TRACK, pathMotion, PATH_RIDE_CONSTRAINT } from '../support/rig-fixture-variants.ts';
import { validate } from '../support/supplier-journal.ts';
import { poseAtSample, timelinePosable } from '../support/timeline-pose-probes.ts';
import {
  gateTurn,
  buildTurnRig,
  turnRow,
  foldAngleDegrees,
  TURN_COLUMNS,
  TURN_R,
  turnColumn,
  turnRefusal,
  turnDeformBlock,
  TURN_ORDER,
  round6,
  TURN_ROWS,
  type TurnBuild,
} from '../support/weighted-turn-probes.ts';
import { compile } from '../../src/compile.ts';
import { skeletonDataFromText, surveyDeformKeys, unreachableWhy } from '../../src/deformmeasure.ts';
import {
  DeformTimeline,
  Skeleton,
  AnimationState,
  AnimationStateData,
  Physics,
  PathAttachment,
  type SkeletonData,
} from '@esotericsoftware/spine-core';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Does A39 fire on a turn of this many degrees? Used by the bisection below. */
function foldsAt(degrees: number): boolean {
  return gateTurn(buildTurnRig(turnRow(degrees))).failures.some((f) => f.assertion === A39);
}

function runDeformWindingSuite(): number {
  let bad = 0;
  console.log('\n── deform winding, A39 (fixture: a 5x5 grid turned by its own closed form) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const fold = foldAngleDegrees(TURN_COLUMNS, TURN_R);

  // --- the positive control ------------------------------------------------
  const safe = gateTurn(buildTurnRig(turnRow(12)));
  say(
    'DW00_CONTROL_A_TURN_INSIDE_THE_FOLD_ANGLE_GATES_GREEN',
    safe.failures.length === 0 && safe.passed.includes(A39),
    safe.failures.length === 0
      ? `12° is inside this grid's own ${fold.toFixed(3)}° fold angle; ${safe.passed.length} assertions ran under ` +
          `the renderer profile and ${A39} ${safe.passed.includes(A39) ? 'PASSED' : 'did NOT run'}`
      : `[${safe.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'every case below is vacuous if the shape of a correct turn does not gate green first',
  );

  // --- the break: the same closed form, past the fold ----------------------
  //
  // 🚨 This is docs/FACE.md §9.2's build (b), which gated green before A39
  // existed: 26 PASS / 13 SKIP, `A35` passing, and a byte-identical MESH
  // coverage line, because that line reports the setup pose.
  const FOLDED_TURN = 40;
  const folded = gateTurn(buildTurnRig(turnRow(FOLDED_TURN)));
  const hits = folded.failures.filter((f) => f.assertion === A39);
  const detail = hits[0]?.detail ?? '';
  // Every flipped triangle must span the pair the closed form NAMES — columns 0
  // and 1, the outermost gap — and no other. Read off the message because the
  // message is the product: it is what an agent holding a folded rig reads.
  const spans = [...detail.matchAll(/triangle \d+ \[(\d+),(\d+),(\d+)\]/g)].map((m) =>
    [m[1], m[2], m[3]].map((v) => turnColumn(Number(v))),
  );
  const foldedColumns = [...new Set(spans.flat())].sort();
  const onlyTheOuterPair = spans.length > 0 && spans.every((cols) => cols.every((c) => c === 0 || c === 1));
  // ⚠️ Three literals stood in this sentence over figures that could refute
  // them, and a plant at 70° made all three lie at once (issue #519): the turn
  // was spelled `40°` while the build read `turnRow(70)`, and "only" and "the
  // pair" were asserted over a column list the same sentence derived and
  // printed — *"span only columns 0 and 1 and 2 — the pair the closed form
  // names"*. The angle is now the constant the build uses, and the cardinality
  // is counted off the list rather than promised in front of it.
  const dw01Probes = [
    ...(hits.length === 1
      ? []
      : [
          `${A39} refused ${hits.length} key(s) rather than the one this probe keys; the report was ` +
            `[${folded.passed.join(', ')}]`,
        ]),
    // One failure, because the probe keys the projection ONCE — the two keys
    // either side of it are `{ t }` with no vertices, which is the format's own
    // way of saying "the setup pose" and cannot fold anything.
    ...(/8 of 32 triangle\(s\) reverse winding/.test(detail)
      ? []
      : [`the message does not report 8 of 32 triangles reversing: ${detail || 'it said nothing at all'}`]),
    ...(/animation "turn" deform head\/head key 1/.test(detail)
      ? []
      : ['the message does not name the animation, slot, attachment and key the fold is on']),
    ...(onlyTheOuterPair
      ? []
      : [
          `the triangles named span ${foldedColumns.length} column(s) — ${foldedColumns.join(', ')} — and the closed ` +
            'form names the outermost adjacent pair alone, so a span outside columns 0 and 1 is a fold this fixture ' +
            'cannot have produced',
        ]),
  ];
  const dw01Held = dw01Probes.length === 0;
  say(
    'DW01_A_TURN_PAST_THE_FOLD_ANGLE_IS_REFUSED_BY_NAME',
    dw01Held,
    probeDetail(
      dw01Held,
      dw01Probes,
      `${FOLDED_TURN}° past a ${fold.toFixed(3)}° fold: ${hits.length} key(s) refused, and the ` +
        `${foldedColumns.length} column(s) the named triangles span are ${foldedColumns.join(' and ')} — the pair ` +
        `the closed form names. ${detail}`,
    ),
    'issue #296: nothing measured what a deform key did to the geometry, so a mesh that folded inside out was ' +
      'green and silent — A35 measures the run\'s LENGTH and stops there',
  );

  // --- the false positive that matters: inverted is not folded -------------
  //
  // docs/FACE.md §9.2's build (a). The two far columns are given each other's
  // shift, so the far side STRETCHES 1.363 where it should compress to 0.637 and
  // the head reads as turning the other way at its own edge. That is a wrong
  // projection and A39 must stay quiet about it: no triangle reverses, and an
  // assertion that fired here would be reporting something it cannot see.
  const straight = turnRow(12);
  const inverted = [...straight];
  [inverted[0], inverted[2]] = [inverted[2], inverted[0]];
  [inverted[6], inverted[8]] = [inverted[8], inverted[6]];
  const bandInverted = gateTurn(buildTurnRig(inverted));
  say(
    'DW02_AN_INVERTED_BAND_IS_NOT_A_FOLD_AND_A39_STAYS_QUIET',
    bandInverted.failures.length === 0 && bandInverted.passed.includes(A39),
    bandInverted.failures.length === 0
      ? `the two far columns swapped shifts (${straight[0]} <-> ${straight[2]} and ${straight[6]} <-> ${straight[8]}) ` +
          `and ${A39} ${bandInverted.passed.includes(A39) ? 'still PASSED' : 'did NOT run'} — the winding is intact, ` +
          'the projection is wrong, and only `rigc check` ' +
          'against a trusted render can see the difference (docs/FACE.md §9.3)'
      : `[${bandInverted.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'the assertion has to separate the fold from every other wrong deform, or its failures cannot be acted on',
  );

  // --- the instrument against the closed form ------------------------------
  //
  // The strongest statement available: bisect the angle at which A39 turns from
  // PASS to FAIL, and compare it with `atan(Δx/Δz)` over the adjacent columns.
  // The two are independent — one is a signed area off posed float32 world
  // vertices, the other is arithmetic on the column table — so agreement is
  // evidence about both.
  let lo = 1;
  let hi = 89;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    if (foldsAt(mid)) hi = mid;
    else lo = mid;
  }
  const measured = hi;
  const drift = Math.abs(measured - fold);
  say(
    'DW03_THE_ANGLE_A39_FIRES_AT_IS_THE_CLOSED_FORM_FOLD_ANGLE',
    drift < 0.05,
    `A39 first fires at ${measured.toFixed(4)}° (22-step bisection over 1°..89°); the closed form gives ` +
      `${fold.toFixed(4)}° for columns [${TURN_COLUMNS.join(', ')}] at R=${TURN_R}. Drift ${drift.toFixed(4)}°, ` +
      'tolerance 0.05°',
    'docs/FACE.md §4.2 says an author cannot eyeball this angle and that refining the mesh LOWERS it; an ' +
      'instrument that agrees with the formula is what makes the formula usable without seven renders',
  );

  // --- the escape hatch ----------------------------------------------------
  const exempt = gateTurn(
    buildTurnRig(turnRow(40), {
      invariants: {
        meshSlots: 1,
        meshTriangles: 40,
        deformMayFold: [{ slot: 'head', why: 'the probe for the escape hatch itself' }],
      },
    }),
  );
  // ⚠️ The row and the reason are bound apart because the sentence below has to
  // tell "skipped for another reason" from "never skipped at all" (issue #639).
  // `?? ''` collapses both into the same empty string, and the line that printed
  // it read `SKIP — ""` over a run where A39 had reported no skip.
  const skipRow = exempt.skipped.find((s) => s.assertion === A39);
  const skipReason = skipRow?.reason ?? '';
  say(
    'DW04_A_DECLARED_FOLD_IS_EXEMPT_AND_SKIPS_RATHER_THAN_PASSES',
    exempt.failures.length === 0 && !exempt.passed.includes(A39) && /deformMayFold/.test(skipReason),
    exempt.failures.length === 0
      ? `the same 40° fold under \`invariants.deformMayFold\` gates green, and ${A39} ` +
        (/deformMayFold/.test(skipReason)
          ? `reports SKIP — "${skipReason}"`
          : skipRow === undefined
            ? 'is in no skip row at all, so nothing here reports the exemption'
            : `reports a SKIP whose reason does not name deformMayFold — "${skipReason}"`)
      : `[${exempt.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'legitimate art DOES flip a triangle — a page turning over, a cloth creasing back — and the author is the ' +
      'only one who knows; SKIP rather than PASS because an exempted rule has not checked anything',
  );

  // --- and the three ways the escape hatch is refused ---------------------
  //
  // This is the one field in the rig spec that turns a check OFF, so its own
  // failure modes are the dangerous ones: each of these would leave a build
  // green while looking like the exemption had worked.
  const typo = turnRefusal({
    invariants: { meshSlots: 1, meshTriangles: 40, deformMayFold: [{ slot: 'haed', why: 'a typo' }] },
  });
  const noWhy = turnRefusal({
    invariants: { meshSlots: 1, meshTriangles: 40, deformMayFold: [{ slot: 'head', why: '   ' }] },
  });
  // ⚠️ `plate` shows NOTHING — `attachment: null` — and it says so since #575.
  // It said `attachment: "plate"` before, with no skin filling it, and that
  // was a slot whose setup pose named an attachment that did not exist: the
  // compiler dropped the whole slot rather than saying so, and this case went
  // on being refused for the reason it wanted by a check further down. Now the
  // missing attachment is refused first and by name, so the fixture has to
  // state what it actually meant, which is a slot that draws nothing at all.
  const noMesh = turnRefusal({
    invariants: { meshSlots: 1, meshTriangles: 40, deformMayFold: [{ slot: 'plate', why: 'a slot with no mesh' }] },
    slots: [
      { name: 'plate', bone: 'head', attachment: null },
      { name: 'head', bone: 'head', attachment: 'head' },
    ],
  });
  say(
    'DW05_A_FOLD_EXEMPTION_THAT_EXEMPTS_NOTHING_IS_REFUSED_BY_NAME',
    typo !== null &&
      /does not declare/.test(typo) &&
      noWhy !== null &&
      /needs a "why"/.test(noWhy) &&
      noMesh !== null &&
      /carries no mesh/.test(noMesh),
    `an undeclared slot: ${JSON.stringify(typo)}; a blank reason: ${JSON.stringify(noWhy)}; a slot with no mesh: ${JSON.stringify(noMesh)}`,
    'a fold exemption naming nothing exempts nothing and reads exactly like the check working — and an exemption ' +
      'with no reason is how a defect ships as a decision',
  );

  // --- and the key that draws nothing (issue #401) -------------------------
  //
  // 🚨 Every case below is measured against DW01, which is the SAME fixture at
  // the SAME 40° and is refused: the red is not a separate rig, it is this one
  // with the slot drawing. What changes is whether any pixel of the mesh lands
  // at the folding key's own time — and a triangle that draws no pixels cannot
  // draw them backwards.
  const refusedCount = Number(/(\d+) of \d+ triangle\(s\) reverse winding/.exec(detail)?.[1] ?? NaN);
  // The idiom the issue is about: the part is fully drawn at both ends of the
  // turn and faded out across the middle, which is where the projection passes
  // this grid's own fold angle. So key 0 and key 2 are gated as ever and only
  // key 1 is passed over — the mixed case, not a rig that draws nothing at all.
  const fadeOverTheFold: Array<Record<string, unknown>> = [
    {
      slot: 'head',
      property: 'rgba',
      keys: [
        { t: 0, v: [1, 1, 1, 1] },
        { t: 0.25, v: [1, 1, 1, 0] },
        { t: 0.75, v: [1, 1, 1, 0] },
        { t: 1, v: [1, 1, 1, 1] },
      ],
    },
  ];
  const fadedBuild = buildTurnRig(turnRow(40), { tracks: fadeOverTheFold });
  const faded = gateTurn(fadedBuild);
  const fadedBlock = turnDeformBlock(fadedBuild);
  const fadedSkip = fadedBlock.find((l) => l.includes('skipped')) ?? '';
  // ⚠️ Anchored on the label. The `skipped` line says "reads no winding off this
  // key", so a `includes('winding')` here quietly matches it instead and the
  // case compares that line with itself.
  const fadedWinding = fadedBlock.find((l) => /^\s+winding\s/.test(l)) ?? '';
  // The same agreement DR03 asserts, in the one situation that can break it: the
  // rollup's totals are what the gate ran on, and a key nothing gated is in
  // neither figure.
  const fadedRollupLine = fadedBlock.find((l) => l.includes('triangle sample(s)')) ?? '';
  const fadedRollup = /reversed (\d+), collapsed \d+, over (\d+) key\(s\) and (\d+) triangle sample\(s\)/.exec(fadedRollupLine);
  say(
    'DW06_A_KEY_THAT_DRAWS_NO_PIXELS_IS_MEASURED_REPORTED_AND_NOT_GATED',
    faded.failures.length === 0 &&
      faded.passed.includes(A39) &&
      Number(faded.stats.deformKeysNotDrawn) === 1 &&
      /alpha0/.test(String(faded.stats.deformNotDrawn)) &&
      Number(faded.stats.deformNotDrawnReversed) === refusedCount &&
      /alpha is exactly 0/.test(fadedSkip) &&
      /cannot draw them backwards/.test(fadedSkip) &&
      new RegExp(`${32 - refusedCount} of 32 kept`).test(fadedWinding) &&
      /nothing gates it/.test(fadedWinding) &&
      fadedRollup !== null &&
      Number(fadedRollup[1]) === 0 &&
      Number(fadedRollup[2]) === Number(faded.stats.deformKeysMeasured) &&
      Number(fadedRollup[3]) === Number(faded.stats.deformTrianglesMeasured),
    // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). Two terms went
    // unread and both are readings of ONE value — the rollup match — so
    // printing it once names either of them outright, where a list would be two
    // rows restating the same line (`TY01`'s precedent, #636). The reading is
    // spelled INLINE rather than behind a bound constant, so the structural
    // sweep can see the repair. Planted with one word of `cli.ts`'s rollup
    // reworded, the old detail reported A39, the key counts, `deformNotDrawn`,
    // `deformNotDrawnReversed`, the skip line and the winding line — everything
    // except the rollup, which was the term that fell.
    (faded.failures.length === 0
      ? `the same 40° fold with the slot keyed to alpha 0 across it: ${A39} ` +
          `${faded.passed.includes(A39) ? 'PASSES' : 'did NOT run'} on the ${faded.stats.deformKeysMeasured} key(s) ` +
          `that draw and reports deformKeysNotDrawn=${faded.stats.deformKeysNotDrawn} ` +
          `deformNotDrawn=${faded.stats.deformNotDrawn} ` +
          `deformNotDrawnReversed=${faded.stats.deformNotDrawnReversed} — the same ${refusedCount} reversals DW01 ` +
          `refuses. The block says "${fadedSkip.trim()}" and still prints "${fadedWinding.trim()}"`
      : `[${faded.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`) +
      `; ${
        fadedRollup === null
          ? `NO rollup reading off "${fadedRollupLine.trim() || '(no line carries "triangle sample(s)" at all)'}"`
          : `rollup reversed ${fadedRollup[1]} (has to be 0) over ${fadedRollup[2]} key(s) and ${fadedRollup[3]} ` +
            `triangle sample(s)`
      }`,
    'a face past its turn ceiling fades the far part out (#392, #399) — A39\'s own message says the mesh "draws ' +
      'its texture backwards there", and that sentence is false when the slot draws nothing, so the assertion was ' +
      'measuring something other than what it says',
  );

  // --- the bar, which is the whole question --------------------------------
  const half = gateTurn(
    buildTurnRig(turnRow(40), {
      tracks: [
        {
          slot: 'head',
          property: 'rgba',
          keys: [
            { t: 0, v: [1, 1, 1, 0.5] },
            { t: 1, v: [1, 1, 1, 0.5] },
          ],
        },
      ],
    }),
  );
  const halfHits = half.failures.filter((f) => f.assertion === A39);
  const halfAlpha = Number(/at alpha ([0-9.]+)/.exec(halfHits[0]?.detail ?? '')?.[1] ?? NaN);
  // ⚠️ NOT compared with 0.5. The format stores a slot colour as 8-bit channels,
  // so an authored 0.5 arrives as 128/255 — which is the reason `exactly 0` is a
  // safe test and `approximately 0` would not be one: 0 is the only alpha that
  // survives the quantisation as itself.
  say(
    'DW07_HALF_FADED_IS_STILL_REFUSED_AND_THE_ALPHA_IS_IN_THE_MESSAGE',
    halfHits.length === 1 &&
      Number.isFinite(halfAlpha) &&
      halfAlpha > 0 &&
      Math.abs(halfAlpha - 0.5) <= 1 / 255 &&
      /only alpha exactly 0 draws no pixels/.test(halfHits[0].detail),
    halfHits.length === 1
      ? `the same fold at alpha 0.5 is refused, and the message carries the alpha it found (${halfAlpha}, which is ` +
          `${Math.round(halfAlpha * 255)}/255 — the format stores the channel as a byte) and says only exactly 0 ` +
          'draws nothing'
      : `${A39} fired ${halfHits.length} time(s) at alpha 0.5; the report was [${half.passed.join(', ')}]`,
    'any floor above 0 would be this repository choosing a visibility policy — at half strength a reversed ' +
      'triangle is plainly visible, and an archetype rule that guessed where "invisible enough" starts would be ' +
      'refusing correct art on one cut and passing a defect on the next',
  );

  // --- the other half: shown, but not this mesh ----------------------------
  //
  // ⭐ This one was already green before #401 and for the WRONG reason:
  // spine-core applies no deform to a slot that is not showing the timeline's
  // attachment, so the survey measured an undeformed pose and the block printed
  // "this key IS the setup pose" — which is exactly what a key with 50 offsets
  // in it is not. The claim here is the reporting, not the verdict.
  const swappedBuild = buildTurnRig(turnRow(40), {
    swapTo: 'away',
    tracks: [
      {
        slot: 'head',
        property: 'attachment',
        keys: [
          { t: 0, v: 'head' },
          { t: 0.25, v: 'away' },
          { t: 0.75, v: 'head' },
        ],
      },
    ],
  });
  const swapped = gateTurn(swappedBuild);
  const swappedBlock = turnDeformBlock(swappedBuild);
  const swappedSkip = swappedBlock.find((l) => l.includes('skipped')) ?? '';
  const setupPoseLines = swappedBlock.filter((l) => l.includes('IS the setup pose')).length;
  // The bound, derived from the run this build WROTE rather than typed beside
  // the block it read back: a deform key that carries neither `vertices` nor a
  // `transform` is the format's own way of writing "back to the setup pose"
  // (§4.11), and every other key is a fold. The sentence below used to type the
  // answer — *"the **two** ... lines left are the **two** keys that really are
  // it"* — and issue #518 planted it and watched it print that on a run with
  // three.
  const restingKeys = swappedBuild.deformKeys.filter(
    (key) => key.vertices === undefined && key.transform === undefined,
  ).length;
  say(
    'DW08_A_KEY_WHOSE_SLOT_SHOWS_ANOTHER_ATTACHMENT_IS_NOT_GATED_AND_SAYS_SO',
    swapped.failures.length === 0 &&
      swapped.passed.includes(A39) &&
      Number(swapped.stats.deformKeysNotDrawn) === 1 &&
      /notShown/.test(String(swapped.stats.deformNotDrawn)) &&
      /shows attachment "away"/.test(swappedSkip) &&
      setupPoseLines === restingKeys &&
      swappedBlock.some((l) => l.includes('no posed geometry to measure')),
    swapped.failures.length === 0
      ? `the same 40° fold with the slot showing "away" over it: ${A39} ` +
          `${swapped.passed.includes(A39) ? 'PASSES' : 'did NOT run'} and reports ` +
          `deformNotDrawn=${swapped.stats.deformNotDrawn}. The block says "${swappedSkip.trim()}", ` +
          `${swappedBlock.some((l) => l.includes('no posed geometry to measure')) ? 'and says' : 'and does NOT say'} ` +
          `there is no posed geometry to measure; ${setupPoseLines} of its key line(s) say "IS the setup pose" ` +
          `against the ${restingKeys} key(s) of the deform run that carry no offsets — equal only once the folding ` +
          'key has stopped claiming to be the setup pose'
      : `[${swapped.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'the deformed mesh is not on screen at all, which is the cleaner half of the same argument — but a green that ' +
      'comes from a false sentence about the geometry is the failure mode this repository is built against',
  );

  // --- ⛔ the loophole: an exemption is a time, never a slot ----------------
  const bothWays = gateTurn(
    buildTurnRig(turnRow(40), { tracks: fadeOverTheFold, also: { name: 'turn_seen', tracks: [] } }),
  );
  const seenHits = bothWays.failures.filter((f) => f.assertion === A39);
  say(
    'DW09_AN_EXEMPTION_IN_ONE_ANIMATION_DOES_NOT_TRAVEL_TO_ANOTHER',
    seenHits.length === 1 &&
      /animation "turn_seen"/.test(seenHits[0].detail) &&
      !/animation "turn"/.test(seenHits[0].detail) &&
      Number(bothWays.stats.deformKeysNotDrawn) === 1 &&
      /^turn\//.test(String(bothWays.stats.deformNotDrawn)),
    seenHits.length === 1
      ? `one rig, one slot, the same deform run under two names: refused in "turn_seen" where the slot draws it — ` +
          `${seenHits[0].detail.slice(0, 120)}… — and passed over in "turn" where it does not ` +
          `(deformNotDrawn=${bothWays.stats.deformNotDrawn})`
      : `${A39} fired ${seenHits.length} time(s): [${seenHits.map((f) => f.detail).join(' | ')}]`,
    'this is the difference between a measurement and invariants.deformMayFold: the field turns the check off for ' +
      'a slot for all time, and issues #44 and #262 are what that trade costs — so the exemption has to be a ' +
      'property of one key at one time or it is the same mistake with a nicer name',
  );

  // --- and the vacuous pass it must not become -----------------------------
  const neverDrawn = gateTurn(
    buildTurnRig(turnRow(40), {
      tracks: [
        {
          slot: 'head',
          property: 'rgba',
          keys: [
            { t: 0, v: [1, 1, 1, 0] },
            { t: 1, v: [1, 1, 1, 0] },
          ],
        },
      ],
    }),
  );
  const neverReason = neverDrawn.skipped.find((s) => s.assertion === A39)?.reason ?? '';
  say(
    'DW10_A_RIG_WHERE_EVERY_KEY_DRAWS_NOTHING_SKIPS_RATHER_THAN_PASSES',
    neverDrawn.failures.length === 0 &&
      !neverDrawn.passed.includes(A39) &&
      /draws no pixels/.test(neverReason) &&
      /head\/head key 0/.test(neverReason),
    neverDrawn.failures.length === 0
      ? `the slot never drawn at all: ${A39} reports ${neverDrawn.passed.includes(A39) ? 'PASS' : 'SKIP'} — ` +
          `"${neverReason}"`
      : `[${neverDrawn.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'an assertion whose every key was passed over has measured nothing, and folding that into the pass count is ' +
      'how a gate comes to look kept while checking nothing — the same rule DW04 holds for a declared fold',
  );

  // --- the times no key lands on (issue #403) ------------------------------
  //
  // 🚨 Everything above measures KEYS. The runtime interpolates between them, so
  // a deform inside its fold angle at every key can be past it in between —
  // and DW06's own idiom makes that easy to reach rather than merely possible.
  // Each case below is red on the code that shipped #401: the first three were
  // measured green before the scan existed.
  const between = (report: ReturnType<typeof validate>): Array<{ detail: string }> =>
    report.failures.filter((f) => f.assertion === A39 && /BETWEEN key/.test(f.detail));

  // --- ⛔ the hole itself: the fade lands ON the folding key ----------------
  //
  // DW06's rig with the alpha-0 key moved from t=0.25 onto t=0.5, where the fold
  // is. Every key is then honest — key 1 really does draw nothing — and the
  // frames just before it are drawn, nearly folded, and land on no key at all.
  const fadeOntoTheFold: Array<Record<string, unknown>> = [
    {
      slot: 'head',
      property: 'rgba',
      keys: [
        { t: 0, v: [1, 1, 1, 1] },
        { t: 0.5, v: [1, 1, 1, 0] },
        { t: 1, v: [1, 1, 1, 1] },
      ],
    },
  ];
  const onTheFold = gateTurn(buildTurnRig(turnRow(40), { tracks: fadeOntoTheFold }));
  const onTheFoldHits = between(onTheFold);
  const onTheFoldTime = Number(/at t=([0-9.]+)s/.exec(onTheFoldHits[0]?.detail ?? '')?.[1] ?? NaN);
  const onTheFoldAlpha = Number(/at alpha ([0-9.]+)/.exec(onTheFoldHits[0]?.detail ?? '')?.[1] ?? NaN);
  say(
    'DW11_A_FADE_LANDING_ON_THE_FOLDING_KEY_IS_REFUSED_AT_A_TIME_NO_KEY_HOLDS',
    onTheFoldHits.length === 2 &&
      onTheFoldTime > 0 &&
      onTheFoldTime < 0.5 &&
      Number.isFinite(onTheFoldAlpha) &&
      onTheFoldAlpha > 0 &&
      // The key itself is still exempt and still says so: #401 is not undone,
      // it is completed.
      Number(onTheFold.stats.deformKeysNotDrawn) === 1 &&
      !/deform head\/head key 1 \(/.test(onTheFoldHits[0].detail) &&
      /BETWEEN key 0 \(t=0s\) and key 1 \(t=0.5s\)/.test(onTheFoldHits[0].detail) &&
      /% of the way from one to the other/.test(onTheFoldHits[0].detail) &&
      /land the alpha-0 key BEFORE the folding key/.test(onTheFoldHits[0].detail),
    onTheFoldHits.length
      ? `the alpha-0 key ON the 40° key: key 1 is still passed over (deformKeysNotDrawn=` +
          `${onTheFold.stats.deformKeysNotDrawn}) and ${A39} refuses the ${onTheFoldHits.length} SPAN(s) around it ` +
          `instead, naming t=${onTheFoldTime} — a time no key holds — at alpha ${onTheFoldAlpha}, still drawing`
      : `${A39} did not fire between any two keys; the report was [${onTheFold.passed.join(', ')}]`,
    "issue #403: the survey measured key times and the runtime interpolates between them, so #401's exemption was " +
      'reachable by landing the fade exactly on the fold — 8 reversed triangles at alpha 0.20, gating green. The ' +
      'documentation said "land the fade before the fold" and nothing checked it',
  );

  // --- and the shape that has to STAY green --------------------------------
  //
  // ⚠️ The positive control for the case above, and the one that says the scan
  // did not undo #401: DW06's own rig, whose fade reaches 0 BEFORE the fold, is
  // still green — and the scan found the fold there and passed it over, which
  // is a different fact from not having looked.
  const beforeTheFold = gateTurn(buildTurnRig(turnRow(40), { tracks: fadeOverTheFold }));
  say(
    'DW12_THE_SAME_FADE_LANDING_BEFORE_THE_FOLD_IS_STILL_GREEN_AND_SAYS_IT_LOOKED',
    beforeTheFold.failures.length === 0 &&
      beforeTheFold.passed.includes(A39) &&
      Number(beforeTheFold.stats.deformSpansScanned) === 2 &&
      Number(beforeTheFold.stats.deformSpansNotDrawn) === 2 &&
      Number(beforeTheFold.stats.deformSpanProbes) === 2 &&
      beforeTheFold.stats.deformSpansUnconfirmed === undefined,
    beforeTheFold.failures.length === 0
      ? `the alpha-0 key at t=0.25, BEFORE the 40° key at t=0.5: ${A39} ` +
          `${beforeTheFold.passed.includes(A39) ? 'PASSES' : 'did NOT run'}, having scanned ` +
          `${beforeTheFold.stats.deformSpansScanned} span(s), predicted a fold in ` +
          `${beforeTheFold.stats.deformSpansNotDrawn} of them and measured at ` +
          `${beforeTheFold.stats.deformSpanProbes} time(s) inside them, every one of which draws nothing`
      : `[${beforeTheFold.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'a between-keys check that read the alpha only at the keys would refuse exactly the frames the fade is hiding, ' +
      'which is #401 undone and correct art refused again — so the alpha is read at the same time as the geometry, ' +
      'and the stats line says the scan ran rather than leaving a green that could equally mean it did not',
  );

  // --- the subject with no fade in it at all -------------------------------
  //
  // ⭐ The case that exists independently of #401, and the one the closed form
  // is checkable on. `M = diag(sx, sy)` is a mirror with a POSITIVE determinant
  // — winding kept at the key — and the straight line the runtime takes to get
  // there is `(1−p)·I + p·M`, whose determinant is `(1 − (1−sx)·p)·(1 − (1−sy)·p)`.
  // That is negative between its two roots, so the mesh is inside out for part
  // of the way with both ends of the way correct. This is what "a turn inside
  // the ceiling at both keys and past it in between" has to be built out of:
  // a pure yaw CANNOT do it (see DW13's own note below).
  const flipSx = -1;
  const flipSy = -0.5;
  const flipRoots = [1 / (1 - flipSx), 1 / (1 - flipSy)].sort((a, b) => a - b);
  const flipTable = TURN_ORDER.flatMap((id) => [
    round6((flipSx - 1) * TURN_COLUMNS[id % TURN_COLUMNS.length]),
    round6((flipSy - 1) * TURN_ROWS[Math.floor(id / TURN_COLUMNS.length)]),
  ]);
  const flipKeys = [{ t: 0 }, { t: 0.5, fromVertex: 0, vertices: flipTable }, { t: 1 }];
  const flipped = gateTurn(buildTurnRig(turnRow(12), { deformKeys: flipKeys }));
  const flipHits = between(flipped);
  const flipTime = Number(/at t=([0-9.]+)s/.exec(flipHits[0]?.detail ?? '')?.[1] ?? NaN);
  // The scan probes the middle of the window it solved for, and on a uniform
  // affine every triangle's window is the SAME pair of roots — so the time it
  // names is `(r1 + r2) / 2` scaled onto the span, from the closed form and
  // never from a search.
  const flipPredicted = 0.5 * ((flipRoots[0] + flipRoots[1]) / 2);
  say(
    'DW13_A_BLEND_THAT_FOLDS_BETWEEN_TWO_UNFOLDED_KEYS_IS_REFUSED_AT_THE_CLOSED_FORM_TIME',
    flipHits.length === 2 &&
      // 1e-4, and not tighter: the roots are solved off world areas that came
      // back through a `Float32Array`. What is being checked is that the time
      // came out of the closed form rather than out of a grid, and the nearest
      // round number a grid would land on is a thousand tolerances away.
      Math.abs(flipTime - flipPredicted) < 1e-4 &&
      /32 of 32 triangle\(s\) reverse winding/.test(flipHits[0].detail) &&
      /NO KEY LANDS THERE/.test(flipHits[0].detail) &&
      // No key of it is refused — that is the whole claim.
      flipped.failures.filter((f) => f.assertion === A39).length === flipHits.length,
    flipHits.length
      ? `key 1 is the mirror diag(${flipSx}, ${flipSy}), determinant ${(flipSx * flipSy).toFixed(3)} — winding kept ` +
          `— and the interpolation to it passes through inside-out between p=${flipRoots[0].toFixed(6)} and ` +
          `p=${flipRoots[1].toFixed(6)}. ${A39} refuses both spans and names t=${flipTime}; the closed form's own ` +
          `midpoint is ${flipPredicted}. No key is refused: ${flipped.failures.length} failure(s), all of them spans`
      : `${A39} did not fire between any two keys; the report was [${flipped.passed.join(', ')}]`,
    'this is the fold that has nothing to do with a fade: both keys are correct, every frame between them for a ' +
      'third of the span is not, and the keys are the only thing the gate could see',
  );

  // --- ⚠️ and the case the method cannot construct out of a yaw -------------
  //
  // A `yaw` moves x and leaves y alone, so a triangle's area is AFFINE in the
  // shifts and therefore affine in the interpolation fraction — a straight line
  // between two positive endpoints stays positive. ⇒ Two yaw keys both inside
  // the fold angle cannot fold between them, at any pair of angles, and DW13 had
  // to be built out of an affine instead. Stated as a measurement rather than as
  // a comment, because it is the reason the fixture is shaped the way it is.
  let yawFoldsBetween = 0;
  for (const [a, b] of [
    [30, -30],
    [31, 12],
    [-31, 31],
    [25, 5],
  ]) {
    const pair = gateTurn(
      buildTurnRig(turnRow(12), {
        deformKeys: [
          { t: 0, fromVertex: 0, vertices: TURN_ORDER.flatMap((id) => [turnRow(a)[2 * (id % TURN_COLUMNS.length)], 0]) },
          { t: 1, fromVertex: 0, vertices: TURN_ORDER.flatMap((id) => [turnRow(b)[2 * (id % TURN_COLUMNS.length)], 0]) },
        ],
      }),
    );
    if (pair.failures.some((f) => f.assertion === A39)) yawFoldsBetween++;
  }
  say(
    'DW14_TWO_YAW_KEYS_INSIDE_THE_FOLD_ANGLE_CANNOT_FOLD_BETWEEN_THEM',
    yawFoldsBetween === 0,
    `4 pairs of yaw keys either side of rest, every one inside this grid's ${fold.toFixed(3)}° fold angle: ` +
      `${yawFoldsBetween} refused. A yaw leaves y alone, so a triangle's area is affine in the column shifts and ` +
      'therefore affine in the interpolation fraction — a straight line between two areas of one sign never ' +
      'changes sign',
    'the shape of DW13 is forced by this: the between-keys fold cannot be demonstrated on the projection the rest ' +
      'of this suite uses, and a case built out of one would have been green for a reason nobody had noticed',
  );

  // --- a stepped segment, which interpolates nothing -----------------------
  //
  // ⭐ The scan reads `timeline.curves` rather than assuming linearity, and what
  // it says about a stepped segment is that the reachable fraction is the single
  // point 0: the runtime HOLDS the earlier key's geometry across the whole span.
  // So no new geometry — and yet the hole is still reachable, because what the
  // span holds that geometry across is a stretch of time whose ALPHA is the next
  // key's business. Key 1 folds and draws nothing; the runtime goes on drawing
  // that same folded geometry as the slot fades back in.
  const heldBuild = buildTurnRig(turnRow(40), {
    deformKeys: [{ t: 0 }, { mid: true, ease: 'stepped' }, { t: 1 }],
    tracks: [
      {
        slot: 'head',
        property: 'rgba',
        keys: [
          { t: 0, v: [1, 1, 1, 0] },
          { t: 0.5, v: [1, 1, 1, 0] },
          { t: 1, v: [1, 1, 1, 1] },
        ],
      },
    ],
  });
  const held = gateTurn(heldBuild);
  const heldHits = between(held);
  say(
    'DW15_A_STEPPED_SEGMENT_HOLDS_ITS_KEYS_GEOMETRY_AND_IS_SCANNED_FOR_WHAT_IT_DRAWS',
    heldHits.length === 1 &&
      /a stepped segment\)/.test(heldHits[0].detail) &&
      /BETWEEN key 1 \(t=0.5s\) and key 2 \(t=1s\)/.test(heldHits[0].detail) &&
      /interpolates nothing, it HOLDS key 1's geometry/.test(heldHits[0].detail) &&
      /8 of 32 triangle\(s\) reverse winding/.test(heldHits[0].detail) &&
      // The span BEFORE it is stepped-free and linear, folds only where nothing
      // is drawn, and is not refused — one refusal, not two.
      Number(held.stats.deformSpansScanned) === 2,
    heldHits.length === 1
      ? `key 1 folds at alpha 0 and holds that geometry to t=1 on a stepped curve while the slot fades back in: ` +
          `${A39} refuses the SPAN rather than the key, and says the segment interpolates nothing — ` +
          `${heldHits[0].detail.slice(0, 170)}…`
      : `${A39} fired between keys ${heldHits.length} time(s); the report was [${held.passed.join(', ')}]`,
    'a stepped segment is the one case where "the geometry between two keys" is a key\'s own geometry, so a scan ' +
      'that assumed linear interpolation would either invent a fold that is not there or, reading the fraction as ' +
      'a sweep to the next key, miss this one entirely',
  );

  // --- what the scan cost, which is a number and not an impression ---------
  //
  // ⚠️ Structural rather than a stopwatch: a wall-clock bound in a gate is not
  // reproducible and this is. What it says is the shape of the cost — the closed
  // form runs on every span and a POSED MEASUREMENT runs only where the closed
  // form found something, so a rig that does not fold pays for no measurement at
  // all, and one that does pays one per predicted window.
  const cleanCost = gateTurn(buildTurnRig(turnRow(12)));
  say(
    'DW16_A_SPAN_NOTHING_FOLDS_IN_COSTS_NO_POSED_MEASUREMENT',
    Number(cleanCost.stats.deformSpansScanned) === 2 &&
      cleanCost.stats.deformSpanProbes === undefined &&
      Number(onTheFold.stats.deformSpanProbes) === 2 &&
      Number(beforeTheFold.stats.deformSpanProbes) === 2,
    `a 12° turn inside the fold angle: ${cleanCost.stats.deformSpansScanned} span(s) scanned, ` +
      `${cleanCost.stats.deformSpanProbes ?? 0} posed measurement(s) taken. The 40° folds either side of it take ` +
      `${onTheFold.stats.deformSpanProbes} (refused) and ${beforeTheFold.stats.deformSpanProbes} (passed over, ` +
      'nothing drawn) — one per predicted window, and the window count comes from the geometry rather than from a ' +
      'subdivision this repository would be choosing',
    'the survey is the per-triangle cost on the hot path of every build; a scan that posed the skeleton at a fixed ' +
      'number of sub-samples per span would multiply it by that number on every rig, folding or not',
  );

  // --- the anchor claim, which is what makes an unweighted mesh cheap ------
  //
  // The closed form holds the BONES still, and the scan therefore evaluates it
  // at the span's own key poses. On an unweighted attachment one matrix
  // transforms every vertex, its determinant multiplies both sides of the
  // comparison and cancels, so one anchor is the whole answer — which is a claim
  // about the arithmetic, checkable by moving the bones and seeing nothing move.
  const turned = gateTurn(
    buildTurnRig(turnRow(12), {
      deformKeys: flipKeys,
      tracks: [
        {
          bone: 'head',
          property: 'rotate',
          keys: [
            { t: 0, v: [0] },
            { t: 0.5, v: [140] },
            { t: 1, v: [-25] },
          ],
        },
        { bone: 'head', property: 'scale', keys: [{ t: 0, v: [1, 1] }, { t: 0.5, v: [2.5, 0.4] }, { t: 1, v: [1, 1] }] },
      ],
    }),
  );
  const turnedHits = between(turned);
  const turnedTime = Number(/at t=([0-9.]+)s/.exec(turnedHits[0]?.detail ?? '')?.[1] ?? NaN);
  say(
    'DW17_A_BONE_MOVING_ACROSS_THE_SPAN_DOES_NOT_MOVE_WHERE_AN_UNWEIGHTED_MESH_FOLDS',
    turnedHits.length === flipHits.length && Math.abs(turnedTime - flipTime) < 1e-9,
    turnedHits.length
      ? `DW13's rig with the slot bone swung 0° -> 140° -> -25° and scaled 1 -> [2.5, 0.4] -> 1 across the same ` +
          `spans: ${A39} names t=${turnedTime}, which is DW13's own t=${flipTime} to the last bit`
      : `${A39} did not fire between any two keys with the bone moving; the report was [${turned.passed.join(', ')}]`,
    'the scan takes ONE anchor pose on an unweighted attachment because the bone matrix cancels out of the sign ' +
      'comparison — half the cost of the two a weighted mesh needs. That is an argument until something moves the ' +
      'bones and reads the same answer back',
  );

  // --- the third curve kind, read off the runtime's own storage ------------
  //
  // 🚨 The scan converts a fraction to a time through `CurveTimeline.curves`,
  // which is `protected` and read anyway (`curveStorage`), because the public
  // surface evaluates the curve forwards and the scan needs the inverse. That
  // reach has to be checked against the public surface it bypasses: the
  // percentage the refusal PRINTS is compared with what spine-core's own
  // `getCurvePercent` returns at the time the refusal NAMES.
  //
  // Built on DW11's rig — the fade landing on the fold — so the KEY is passed
  // over and the span is the thing refused; on a rig whose key folds visibly the
  // span refusal is suppressed as one defect, one message, and there would be
  // nothing here to read.
  const bezierBuild = buildTurnRig(turnRow(40), {
    deformKeys: [{ t: 0, curve: [0.05, 0.9, 0.2, 0.98] }, { mid: true }, { t: 1 }],
    tracks: fadeOntoTheFold,
  });
  const bezier = gateTurn(bezierBuild);
  const bezierHit = between(bezier).find((f) => /BETWEEN key 0 /.test(f.detail));
  const bezierTime = Number(/at t=([0-9.]+)s/.exec(bezierHit?.detail ?? '')?.[1] ?? NaN);
  const bezierPrinted = Number(/— ([0-9.]+)% of the way/.exec(bezierHit?.detail ?? '')?.[1] ?? NaN);
  // spine-core's own answer, through the public method, on the loaded artifact.
  const bezierData = skeletonDataFromText(bezierBuild.result.skeletonText, bezierBuild.result.atlasText);
  const bezierTimeline = bezierData.animations[0].timelines.find((t): t is DeformTimeline => t instanceof DeformTimeline);
  const runtimePercent = bezierTimeline === undefined ? NaN : bezierTimeline.getCurvePercent(bezierTime, 0);
  say(
    'DW18_THE_FRACTION_THE_SCAN_READS_OFF_A_BEZIER_IS_THE_ONE_THE_RUNTIME_EVALUATES',
    bezierHit !== undefined &&
      /on a linear segment/.test(bezierHit.detail) === false &&
      Number.isFinite(bezierPrinted) &&
      Math.abs(bezierPrinted / 100 - runtimePercent) < 0.0005 &&
      // A front-loaded curve reaches the fold EARLIER than a straight line
      // does, which is the whole reason a scan cannot assume linearity.
      bezierTime < onTheFoldTime,
    bezierHit !== undefined
      ? `a raw curve [0.05, 0.9, 0.2, 0.98] on the segment into the 40° key: the refusal names t=${bezierTime} and ` +
          `prints ${bezierPrinted}% of the way, where spine-core's own getCurvePercent(${bezierTime}, 0) returns ` +
          `${runtimePercent.toFixed(6)}. The linear spelling of the same fold is not reached until ` +
          `t=${onTheFoldTime}`
      : `${A39} did not fire between keys 0 and 1 on the bezier segment; the report was [${bezier.passed.join(', ')}]`,
    'the fraction is stored as a ten-point polyline the runtime interpolates linearly, not as the cubic the JSON ' +
      'carries — so re-deriving it from the four handles would be a second copy of spine-core\'s arithmetic, and ' +
      'reading the polyline is only safe while something checks it against the evaluation it is the inverse of',
  );

  // --- ⚠️ a span with TWO windows and a correct middle ---------------------
  //
  // 🚨 Found by reading the arithmetic back rather than by a case failing. The
  // quadratic can open either way: upward, and the wrong sign is BETWEEN its two
  // roots; downward, and the wrong sign is OUTSIDE them — two disjoint windows
  // with a correctly wound middle. The first draft merged those into one window
  // and probed its midpoint, which is exactly the part of the span that is fine,
  // so the scan would have reported "predicted a fold nothing reproduced" over a
  // span with two real ones in it.
  //
  // `P = diag(-3, 1)` and `Q = diag(1, -3)` both have determinant −3, so both
  // keys fold; the blend's determinant is `(-3 + 4p)(1 - 4p)`, positive between
  // p=0.25 and p=0.75. So the mesh is inside out, then correct, then inside out
  // again — and the two windows are `(0, 0.25)` and `(0.75, 1)`.
  const mirrorTable = (sx: number, sy: number): number[] =>
    TURN_ORDER.flatMap((id) => [
      round6((sx - 1) * TURN_COLUMNS[id % TURN_COLUMNS.length]),
      round6((sy - 1) * TURN_ROWS[Math.floor(id / TURN_COLUMNS.length)]),
    ]);
  const twoWindowBuild = buildTurnRig(turnRow(12), {
    deformKeys: [
      { t: 0, fromVertex: 0, vertices: mirrorTable(-3, 1) },
      { t: 1, fromVertex: 0, vertices: mirrorTable(1, -3) },
    ],
  });
  const twoWindow = surveyDeformKeys(
    skeletonDataFromText(twoWindowBuild.result.skeletonText, twoWindowBuild.result.atlasText),
  );
  const twoWindowSpan = twoWindow.spans[0];
  const twoWindowGate = gateTurn(twoWindowBuild);
  say(
    'DW19_A_SPAN_WRONG_SIGNED_AT_BOTH_ENDS_AND_RIGHT_IN_THE_MIDDLE_IS_TWO_WINDOWS',
    twoWindowSpan !== undefined &&
      twoWindowSpan.unconfirmed === false &&
      twoWindowSpan.probed.length === 1 &&
      // The middle of the FIRST window, (0, 0.25) — not the middle of the span,
      // which is the one place in it nothing is wrong. ⚠️ The tolerance is 1e-4
      // rather than exact because the roots are solved off world areas that came
      // back through a `Float32Array`; the claim is which window the probe is
      // in, and 0.5 is four thousand tolerances away.
      twoWindowSpan.probed[0] > 0 &&
      twoWindowSpan.probed[0] < 0.25 &&
      Math.abs(twoWindowSpan.probed[0] - 0.125) < 1e-4 &&
      twoWindowSpan.fold !== null &&
      twoWindowSpan.fold.measure.reversed.length === 32 &&
      // And the whole span is suppressed from the refusals, because both of its
      // keys already say it: one defect, one message.
      twoWindowGate.failures.filter((f) => f.assertion === A39).length === 2 &&
      between(twoWindowGate).length === 0,
    twoWindowSpan === undefined
      ? 'the scan recorded no span at all between the two keys'
      : `both keys are mirrors of determinant -3 and the blend's is (-3 + 4p)(1 - 4p), correct only between ` +
          `p=0.25 and p=0.75: the scan probes t=${twoWindowSpan.probed.join(', ')} — inside the first window, not ` +
          `the span's own middle — finds ${twoWindowSpan.fold?.measure.reversed.length ?? 0} reversed and reports ` +
          `unconfirmed=${twoWindowSpan.unconfirmed}. A39 refuses the two KEYS ` +
          `(${twoWindowGate.failures.filter((f) => f.assertion === A39).length}) and adds no span message`,
    'a quadratic opens either way and the wrong-signed set is between the roots or outside them; treating both as ' +
      '"between" puts the probe in the one part of the span that is correct, and the scan then reports a ' +
      'prediction it could not reproduce over two folds it should have named',
  );

  // --- the frame, when a slider applies the animation (issue #407) ----------
  //
  // 🚨 Everything above poses the animation on a track. An animation a SLIDER
  // applies is never played that way, and posing it as though it were is the
  // frame that never occurs: the dial picks the time, so the key's time and the
  // applied time are one number, and a slider sitting at its neutral while A39
  // walks the keys overwrites the very alpha the key set (issue #405's second
  // clause). It refused `gallery/look` on a rig that is correct.
  //
  // The mapping the fixture states is deliberately non-degenerate in all three
  // of its terms — `from: -20`, `to: 0.25`, `scale: 0.03` — because a mapping
  // with `to: 0` or `scale: 1` in it is one a dropped or mis-signed term would
  // still get right, and the whole of DW20 is that the inversion is the real one.
  const DIAL_FROM = -20;
  const DIAL_TO = 0.25;
  const DIAL_SCALE = 0.03;
  const dialSlider = {
    name: 'dial',
    animation: 'turn',
    bone: 'knob',
    property: 'rotate',
    from: DIAL_FROM,
    to: DIAL_TO,
    scale: DIAL_SCALE,
    local: true,
    additive: true,
  };
  /** `Slider.update`'s line solved for the value, derived HERE and not imported. */
  const dialValueFor = (time: number): number => DIAL_FROM + (time - DIAL_TO) / DIAL_SCALE;

  const drivenBuild = buildTurnRig(turnRow(40), { tracks: fadeOverTheFold, sliders: [dialSlider] });
  const driven = gateTurn(drivenBuild);
  const drivenSurvey = surveyDeformKeys(
    skeletonDataFromText(drivenBuild.result.skeletonText, drivenBuild.result.atlasText),
  );
  const drivenBlock = turnDeformBlock(drivenBuild);
  // ⭐ The independent oracle, and the reason this case is not a self-comparison:
  // the two frames are built HERE, out of spine-core, and the slot's alpha is
  // read off each of them without the survey being involved at all. The old
  // frame plays `turn` on track 0 while the dial sits at its neutral; the new one
  // plays nothing and moves the dial to the value the arithmetic above names.
  const alphaOnTrack = (time: number): number => {
    const skeleton = new Skeleton(
      skeletonDataFromText(drivenBuild.result.skeletonText, drivenBuild.result.atlasText),
    );
    const state = new AnimationState(new AnimationStateData(skeleton.data));
    state.setAnimation(0, 'turn', false);
    skeleton.setupPose();
    skeleton.update(0);
    skeleton.updateWorldTransform(Physics.reset);
    state.update(time);
    state.apply(skeleton);
    skeleton.update(time);
    skeleton.updateWorldTransform(Physics.update);
    return skeleton.slots[0].appliedPose.color.a;
  };
  const alphaOnDial = (value: number): number => {
    const skeleton = new Skeleton(
      skeletonDataFromText(drivenBuild.result.skeletonText, drivenBuild.result.atlasText),
    );
    skeleton.setupPose();
    skeleton.update(0);
    const knob = skeleton.bones.find((b) => b.data.name === 'knob');
    if (knob !== undefined) knob.pose.rotation = value;
    skeleton.updateWorldTransform(Physics.reset);
    return skeleton.slots[0].appliedPose.color.a;
  };
  const foldTime = drivenSurvey.keys[1]?.time ?? 0.5;
  const trackAlpha = alphaOnTrack(foldTime);
  const dialAlpha = alphaOnDial(dialValueFor(foldTime));
  const drivenDials = drivenSurvey.keys.map((k) => k.dial);
  const inversionExact = drivenSurvey.keys.every(
    (k) => k.dial !== null && Math.abs(k.dial.value - dialValueFor(k.time)) <= 1e-9,
  );
  const landsOnTheKey = drivenSurvey.keys.every(
    (k) => k.dial !== null && !k.dial.unreachable && Math.abs(k.dial.applied - k.time) <= 1e-6,
  );
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). The selector that
  // used to pick the detail read `driven.failures.length === 0` and nothing
  // else, so four of the eleven terms below could not reach it — and the two
  // sharpest, `inversionExact` and `landsOnTheKey`, are asserted outright by the
  // clean sentence over the very figures that refute them. Measured: building
  // this rig's slider at `scale: 0.06` while `dialValueFor` keeps the fixture's
  // 0.03 makes `inversionExact` false ALONE, and the run printed `the inversion
  // of \`time = 0.25 + (value − -20) × 0.03\` names -24.1667, -15.8333, -7.5000°
  // for the three keys` — three values that formula does not name, under the
  // FAIL raised by exactly that. There are four independent readings here and
  // one bound would name none of them.
  const DRIVEN_FRAMES = 'turn:slider/dial';
  const drivenProbes: string[] = [
    ...firstFew(
      driven.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 200)}`),
      'failure(s)',
    ),
    ...(driven.passed.includes(A39) ? [] : [`${A39} is not in this build's passed list, so it did NOT run`]),
    ...firstFew(
      drivenSurvey.keys.flatMap((k, i) =>
        k.reach.kind === 'slider' && k.reach.slider === 'dial'
          ? []
          : [`key ${i} was surveyed through reach ${k.reach.kind}/${k.reach.slider ?? '(none)'} and not slider/dial`],
      ),
      'key(s)',
    ),
    ...(inversionExact
      ? []
      : [
          `the inversion does not reproduce the slider: the survey reads ` +
            `[${drivenSurvey.keys.map((k) => k.dial?.value.toFixed(4) ?? '?').join(', ')}]° where ` +
            `\`time = ${DIAL_TO} + (value − ${DIAL_FROM}) × ${DIAL_SCALE}\` inverted at the key times wants ` +
            `[${drivenSurvey.keys.map((k) => dialValueFor(k.time).toFixed(4)).join(', ')}]°`,
        ]),
    ...(landsOnTheKey
      ? []
      : [
          `driven at its own value the animation is applied at ` +
            `[${drivenSurvey.keys.map((k) => k.dial?.applied.toFixed(6) ?? '?').join(', ')}]s and the keys are at ` +
            `[${drivenSurvey.keys.map((k) => k.time.toFixed(6)).join(', ')}]s`,
        ]),
    // The oracle: drawn in the old frame, not drawn in the new one, both read
    // off spine-core by this file.
    ...(trackAlpha > 0
      ? []
      : [`posed on a track at t=${foldTime} the slot's alpha is ${trackAlpha.toFixed(4)}, so the old frame drew nothing either and the two frames cannot be told apart`]),
    ...(dialAlpha === 0
      ? []
      : [`posed at the dial's own value the slot's alpha is ${dialAlpha.toFixed(4)} and not 0, so the new frame is drawn after all`]),
    ...(Number(driven.stats.deformKeysNotDrawn) === 1
      ? []
      : [`deformKeysNotDrawn reads ${driven.stats.deformKeysNotDrawn} where this rig hides exactly 1 key`]),
    ...(String(driven.stats.deformFrames) === DRIVEN_FRAMES
      ? []
      : [`deformFrames reads "${driven.stats.deformFrames}" where the one reach wants "${DRIVEN_FRAMES}"`]),
    ...(drivenBlock.some((l) => /frame\s+applied by slider "dial" off knob\.rotate \(local\)/.test(l))
      ? []
      : ['no line of the rollup names `frame applied by slider "dial" off knob.rotate (local)`']),
    ...(drivenBlock.some((l) => l.includes(`dial ${dialValueFor(foldTime).toFixed(6)}`))
      ? []
      : [`no line of the rollup carries \`dial ${dialValueFor(foldTime).toFixed(6)}\`, the value the mapping puts the fold at`]),
  ];
  const drivenHeld = drivenProbes.length === 0;
  say(
    'DW20_A_SLIDER_APPLIED_ANIMATION_IS_POSED_AT_THE_SLIDERS_OWN_MAPPING',
    drivenHeld,
    probeDetail(
      drivenHeld,
      drivenProbes,
      `the same 40° fold, faded out across it, applied by a slider at mix 1: the inversion of ` +
        `\`time = ${DIAL_TO} + (value − ${DIAL_FROM}) × ${DIAL_SCALE}\` names ` +
        `${drivenDials.map((d) => d?.value.toFixed(4) ?? '?').join(', ')}° for the three keys, and driven there ` +
        `spine-core applies the animation at ${drivenDials.map((d) => d?.applied.toFixed(6) ?? '?').join(', ')}s ` +
        `— the key times themselves. Posed by this file both ways at t=${foldTime}: the slot's alpha is ` +
        `${trackAlpha.toFixed(4)} on a track with the dial at its neutral, and ${dialAlpha.toFixed(4)} with the ` +
        `dial where the mapping puts it. ${A39} ${driven.passed.includes(A39) ? 'PASSES' : 'did NOT run'}`,
    ),
    'issue #407: A39 posed the animation on a track while its own slider applied it at the neutral, which is a ' +
      'frame no playthrough contains — and the slot-colour half of that apply is an overwrite, so the alpha-0 key ' +
      'the animation itself set was undone and a correct rig went red',
  );

  // --- the mutant: a time no dial can select -------------------------------
  //
  // 🚨 `FromRotate.value` under `local: false` is an `atan2` ending
  // `if (value < 0) value += 360`, so its whole range is `[0, 360)` — and a
  // slider range running PAST 360° is dead in exactly the way one dipping below
  // 0° is: `from: 300, scale: 0.005` over a 1 s animation needs 300° … 500°, and
  // everything above 360° comes back 360 lower and maps outside the animation.
  //
  // ⚠️ **This case was first built as a rig spec, because the compiler accepted
  // one.** Issue #405 refused only the low end, so `"local": false` over
  // 300°..500° compiled clean; issue #417 closed the other end, and the rig spec
  // here is now `"local": true` — legal, and `PS39` poses the whole of that same
  // range through it — with the ARTIFACT carrying the `"local": false` this case
  // is about. That is `gateTurn`'s second argument and `DW23`'s idiom two cases
  // below, and it is the honest frame for what is left: an artifact reaches this
  // gate from an editor, from a hand edit or from an older rigc, and the surface
  // that names an unreachable key is the one that has to answer for it. The
  // emitted file differs from the one the old fixture compiled in that one flag
  // and nothing else, so every number this case quotes is the number it quoted
  // before.
  //
  // ⇒ The compile-side refusal is asserted here too, on these same three
  // numbers, so the two cannot drift apart: #417 rolled back shows up as this
  // case's first clause and not only as `PS36`'s.
  //
  // ⛔ What that costs, stated rather than quietly dropped: `explain` compiles a
  // rig spec, so the `DEFORM` block cannot be read for an artifact no rig spec
  // produces. Its `unreachable` line — asserted here until #417 — is no longer
  // covered by anything. What is still covered is that the block does NOT invent
  // one (below), and that the stats line and `unreachableWhy` carry the sentence
  // the block would have printed, since all three read the same survey.
  const WRAP_FROM = 300;
  const WRAP_SCALE = 0.005;
  const wrapValueFor = (time: number): number => WRAP_FROM + time / WRAP_SCALE;
  const wrapSlider = {
    name: 'dial',
    animation: 'turn',
    bone: 'knob',
    property: 'rotate',
    from: WRAP_FROM,
    to: 0,
    scale: WRAP_SCALE,
    additive: true,
  };
  // Clause one: the rig-spec spelling of exactly these numbers is refused, by
  // name, with the end of the range that cannot be read (issue #417).
  const wrapRefused = turnRefusal({ sliders: [{ ...wrapSlider, local: false }] });
  const wrappedBuild = buildTurnRig(turnRow(12), { sliders: [{ ...wrapSlider, local: true }] });
  const wrappedJson = JSON.parse(wrappedBuild.result.skeletonText) as {
    constraints: Array<Record<string, unknown>>;
  };
  for (const constraint of wrappedJson.constraints) if (constraint.name === 'dial') constraint.local = false;
  const wrappedText = JSON.stringify(wrappedJson);
  const wrappedGate = gateTurn(wrappedBuild, wrappedText);
  const wrappedSurvey = surveyDeformKeys(skeletonDataFromText(wrappedText, wrappedBuild.result.atlasText));
  const wrappedOut = wrappedSurvey.keys.filter((k) => k.dial?.unreachable === true);
  // Which keys cannot be reached is arithmetic, not a literal: a world rotation
  // comes back inside [0, 360), so exactly the keys whose inverted value is
  // outside it are the unreachable ones.
  const outsideTheCircle = wrappedSurvey.keys.filter((k) => wrapValueFor(k.time) >= 360);
  // ⚠️ Read through a guard rather than as `wrappedOut[0]`. The case a mutant
  // reaches here is "the report was never written", and a control that throws
  // instead of failing takes every suite after it down with it.
  const wrappedWhy = wrappedOut.length ? unreachableWhy(wrappedOut[0]) : '(no key was reported unreachable)';
  // The block for the rig as it is ACTUALLY spelled — every key reachable, so
  // not one `unreachable` line. A report that printed them from the mapping
  // rather than from the runtime's answer would fail here.
  const wrappedBlock = turnDeformBlock(wrappedBuild);
  say(
    'DW21_A_KEY_AT_A_TIME_NO_DIAL_SELECTS_IS_NAMED_AND_NOT_COUNTED_AS_MEASURED',
    wrapRefused !== null &&
      wrapRefused.includes('run from 300.000° to 500.000°') &&
      wrapRefused.includes('past 360°') &&
      wrappedGate.failures.length === 0 &&
      wrappedOut.length === outsideTheCircle.length &&
      wrappedOut.length > 0 &&
      wrappedOut.length < wrappedSurvey.keys.length &&
      Number(wrappedGate.stats.deformKeysUnreachable) === wrappedOut.length &&
      Number(wrappedGate.stats.deformKeysMeasured) === wrappedSurvey.keys.length - wrappedOut.length &&
      wrappedOut.every((k) => String(wrappedGate.stats.deformUnreachable).includes(`#${k.key}@`)) &&
      // And the spans those keys bound are NOT scanned, and say so rather than
      // reporting a clean scan over two poses of some other time.
      wrappedSurvey.spansNotScanned === 2 &&
      Number(wrappedGate.stats.deformSpansNotScanned) === wrappedSurvey.spansNotScanned &&
      /whole range is \[0, 360\)/.test(wrappedWhy) &&
      /no value of knob\.rotate \(world\) selects/.test(wrappedWhy) &&
      // 🔒 and the `local: true` spelling of the same numbers has none of it.
      wrappedBlock.filter((l) => /^\s+unreachable /.test(l)).length === 0,
    wrapRefused !== null && wrappedGate.failures.length === 0
      ? // The refusal is quoted from what was thrown, not restated, so a clause
        // that stopped holding shows here rather than being recited back.
        `the rig spec is refused — "…${(wrapRefused.match(/run from -?\d+\.\d+° to -?\d+\.\d+°/) ?? ['(no range clause)'])[0]}…` +
          `${wrapRefused.includes('past 360°') ? 'past 360°' : 'NOT naming the high end'}…" — ` +
          `and the artifact that says ` +
          `"local": false anyway is measured rather than believed: ${wrappedOut.length} of ` +
          `${wrappedSurvey.keys.length} keys need a dial past 360° and a world rotation never is one, so the gate ` +
          `measures ${wrappedGate.stats.deformKeysMeasured} and names the rest — ` +
          `deformUnreachable=${wrappedGate.stats.deformUnreachable}, ` +
          `deformSpansNotScanned=${wrappedGate.stats.deformSpansNotScanned}, why="${wrappedWhy.slice(0, 130)}…". The ` +
          `same rig as actually spelled ("local": true) carries ` +
          `${wrappedBlock.filter((l) => /^\s+unreachable /.test(l)).length} unreachable line(s) in its DEFORM block`
      : wrapRefused === null
        ? 'the rig spec compiled: #417 is not in this tree'
        : `[${wrappedGate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 200)}`).join('; ')}]`,
    'a dial that cannot select a key is an artifact defect this rule does not refuse — and folding it into the pass ' +
      'count would be the silence the whole exemption machinery exists not to be. It is also the shape a wrong ' +
      'inversion would produce, which is what makes the sign and the offset of that arithmetic checkable at all',
  );

  // --- and the red the frame does NOT relieve ------------------------------
  //
  // ⛔ The half that says #407 changed the frame and not the alpha rule. Here the
  // slider applies a DIFFERENT animation, one holding the slot opaque, while
  // `turn` really is played on a track — so `turn`'s alpha-0 key is overwritten
  // by a frame that DOES occur, and A39 goes on refusing it exactly as before.
  const trackedBuild = buildTurnRig(turnRow(40), {
    tracks: fadeOverTheFold,
    also: {
      name: 'turn_seen',
      tracks: [
        {
          slot: 'head',
          property: 'rgba',
          keys: [
            { t: 0, v: [1, 1, 1, 1] },
            { t: 1, v: [1, 1, 1, 1] },
          ],
        },
      ],
    },
    sliders: [{ ...dialSlider, animation: 'turn_seen' }],
  });
  const tracked = gateTurn(trackedBuild);
  const trackedHits = tracked.failures.filter((f) => f.assertion === A39);
  const onTrack = trackedHits.find((f) => /animation "turn" deform/.test(f.detail));
  const viaSlider = trackedHits.find((f) => /animation "turn_seen" \(applied by slider "dial"/.test(f.detail));
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). Five of the seven
  // terms below go unnamed by the selector that used to pick the detail — it
  // turned on `trackedHits.length === 2` and on nothing else — and four of the
  // five are stated as fact in the clean sentence. Measured: renaming this
  // rig's slider to "dial2" leaves two refusals standing and neither of them
  // the slider's own, and the run printed `…while "turn_seen" is refused in its
  // own slider frame and the message says which (deformFrames=turn:track,
  // turn_seen:slider/dial2)` under the FAIL that had just found otherwise.
  // `RD02`'s line cannot repair that: there are five independent things to name
  // here, which is the scale a list buys over one bound.
  const TRACK_FRAMES = 'turn:track,turn_seen:slider/dial';
  const trackProbes: string[] = [
    ...(trackedHits.length === 2
      ? []
      : [
          `${A39} fired ${trackedHits.length} time(s) where this rig has two frames to refuse: ` +
            `[${trackedHits.map((f) => f.detail.slice(0, 120)).join(' | ')}]`,
        ]),
    ...(onTrack === undefined
      ? ['no refusal names `animation "turn" deform`, so the track frame was not refused at all']
      : [
          ...(/applied by slider/.test(onTrack.detail)
            ? [`the track refusal reads "applied by slider", so it is not the track frame: "${onTrack.detail.slice(0, 160)}"`]
            : []),
          ...(/8 of 32 triangle\(s\) reverse winding/.test(onTrack.detail)
            ? []
            : [
                `the track refusal does not read "8 of 32 triangle(s) reverse winding": ` +
                  `"${onTrack.detail.slice(0, 160)}"`,
              ]),
          // No alpha clause on the track refusal: the slider's apply put the slot
          // back to 1, which is the whole reason that frame refuses.
          ...(/at alpha /.test(onTrack.detail)
            ? [
                `the track refusal carries an \`at alpha \` clause, so the slider's apply did NOT put the slot back ` +
                  `to 1 and this is no longer the frame that occurs: "${onTrack.detail.slice(0, 160)}"`,
              ]
            : []),
        ]),
    ...(viaSlider === undefined
      ? [
          'no refusal names `animation "turn_seen" (applied by slider "dial"`, so the slider frame was not refused ' +
            'in its own right',
        ]
      : []),
    ...(String(tracked.stats.deformFrames) === TRACK_FRAMES
      ? []
      : [`deformFrames reads "${tracked.stats.deformFrames}" where both reaches want "${TRACK_FRAMES}"`]),
  ];
  const trackedHeld = trackProbes.length === 0;
  say(
    'DW22_AN_ANIMATION_NO_SLIDER_APPLIES_KEEPS_THE_TRACK_FRAME_AND_ITS_RED',
    trackedHeld,
    probeDetail(
      trackedHeld,
      trackProbes,
      `one rig, two animations, two frames: "turn" is played on a track and refused — the slider applying ` +
        `"turn_seen" holds the slot opaque at its neutral, so the fade the animation wrote is overwritten by a ` +
        `frame that DOES occur — while "turn_seen" is refused in its own slider frame and the message says which ` +
        `(deformFrames=${tracked.stats.deformFrames})`,
    ),
    '#407 moved the FRAME and nothing else. If the fix had been a looser alpha rule, or "exclude the slider while ' +
      'posing", this rig would be green — and it is a rig where the fold is genuinely on screen',
  );

  // --- two ways in, and neither hides the other ----------------------------
  const twoDials = buildTurnRig(turnRow(40), {
    sliders: [dialSlider, { ...dialSlider, name: 'dial2', bone: 'knob2' }],
  });
  const twoWrapped = JSON.parse(twoDials.result.skeletonText) as { constraints: Array<Record<string, unknown>> };
  for (const constraint of twoWrapped.constraints) if (constraint.name === 'dial2') constraint.local = false;
  const twoText = JSON.stringify(twoWrapped);
  const twoGate = gateTurn(twoDials, twoText, {
    // The same slider read in world space, in the document (issue #1025, cut 4c-3).
    forge: (doc) => {
      const dial2 = (doc.constraints as Array<Record<string, unknown>>).find((c) => c.name === 'dial2');
      if (dial2 === undefined) throw new Error('the document declares no constraint "dial2"');
      dial2.local = false;
    },
  });
  const twoSurvey = surveyDeformKeys(skeletonDataFromText(twoText, twoDials.result.atlasText));
  const perSlider = (slider: string): typeof twoSurvey.keys =>
    twoSurvey.keys.filter((k) => k.reach.slider === slider);
  const twoHits = twoGate.failures.filter((f) => f.assertion === A39);
  say(
    'DW23_TWO_SLIDERS_ON_ONE_ANIMATION_ARE_TWO_FRAMES_AND_NEITHER_HIDES_THE_OTHER',
    perSlider('dial').length === 3 &&
      perSlider('dial2').length === 3 &&
      // Through the reachable dial every key is measured and the fold refused…
      perSlider('dial').every((k) => k.dial?.unreachable === false) &&
      twoHits.length === 1 &&
      /animation "turn" \(applied by slider "dial", not played on a track\)/.test(twoHits[0].detail) &&
      // …while through the other one the two keys needing a negative dial are
      // not gated at all. A silence in one frame is not a verdict in the other.
      perSlider('dial2').filter((k) => k.dial?.unreachable === true).length === 2 &&
      String(twoGate.stats.deformFrames) === 'turn:slider/dial,turn:slider/dial2',
    // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). Exactly one term
    // of five went unread — the stats line naming both frames — and the four
    // siblings each have a branch that reads them, so a list would rewrite four
    // right branches to repair one wrong one (#502's `DW35` argument). The
    // reading is spelled INLINE so the sweep can see it. Planted with the frame
    // list joined on `"; "` instead of `","`, the old sentence was true in
    // every clause it printed and said nothing at all about `deformFrames`,
    // while `DW22` one case up printed `deformFrames reads … where both reaches
    // want …` on the same run.
    (twoHits.length >= 1
      ? `two sliders applying one animation: every key is measured twice, once per dial. Through "dial" all ` +
          `${perSlider('dial').length} are reachable and the fold at key 1 is refused BY FRAME — ` +
          `"${twoHits[0].detail.slice(0, 110)}…" — while through "dial2", which cannot cross 0°, ` +
          `${perSlider('dial2').filter((k) => k.dial?.unreachable === true).length} of them are unreachable and ` +
          'gated by nothing'
      : `${A39} fired ${twoHits.length} time(s) over ${twoSurvey.keys.length} key measurement(s)`) +
      `; deformFrames reads "${String(twoGate.stats.deformFrames)}" where the two reaches want ` +
      '"turn:slider/dial,turn:slider/dial2"',
    'an animation reached two ways has two frames, and a fold only one dial can reach is still a fold — a survey ' +
      'that measured the first frame and stopped would report a pass earned somewhere else',
  );

  // --- which dial the report names, and which field the solve drives (#419) --
  //
  // 🚨 Red-first on a defect NOTHING was failing on. `planDial` took the first
  // field whose probe moved the reading, and a world scale is read as
  // `sqrt(a² + c²)`: perturbing `rotation` changes `a` and `c` by amounts that do
  // not cancel in float64, `rotation` is probed first, and the search stopped
  // there. Measured on these three readers with a plain parent, one step each:
  //
  //   FromScaleX world   scaleX 2.5e-1   rotation 4.0e-10 (noise)
  //   FromScaleY world   scaleY 2.5e-1   rotation 4.0e-10 (noise)
  //   FromShearY world   shearY 1.0e+0   rotation 8.1e-10 (noise)
  //
  // so all three reported `off knob.rotate (world)` and then solved through a
  // field whose response to the reading is 4e-10 — the drive reached 1.2e9 and
  // 2.5e9 on the smallest rig that shows it, and 4.9e9 on the one #419 was filed
  // on. Both halves were silent: nothing on disk changes, so nothing downstream
  // disagrees, and an author reads a confident sentence naming the wrong dial.
  //
  // ⚠️ **Three mappings unlike each other in every term.** Nine dial values, all
  // different, so no two of these cases can print the same figure — and the
  // control asserts that separation before it asserts anything else, because
  // three times in two days here two distinct errors produced one signal.
  const worldDials = [
    { property: 'scaleX', from: 1.25, to: 0.1, scale: 0.4 },
    { property: 'scaleY', from: 2, to: 0.2, scale: 0.25 },
    { property: 'shearY', from: -5, to: 0.05, scale: 0.02 },
  ];
  /** `Slider.update`'s line solved for the value, derived HERE and not imported. */
  const worldDialFor = (m: (typeof worldDials)[number], time: number): number => m.from + (time - m.to) / m.scale;
  const worldCases = worldDials.map((m) => {
    const build = buildTurnRig(turnRow(12), {
      sliders: [
        {
          name: 'dial',
          animation: 'turn',
          bone: 'knob',
          property: m.property,
          from: m.from,
          to: m.to,
          scale: m.scale,
          local: false,
          additive: true,
        },
      ],
    });
    return {
      m,
      gate: gateTurn(build),
      survey: surveyDeformKeys(skeletonDataFromText(build.result.skeletonText, build.result.atlasText)),
      block: turnDeformBlock(build),
    };
  });
  const worldValues = worldCases.flatMap((c) => c.survey.keys.map((k) => k.dial?.value ?? Number.NaN));
  const worldNamed = worldCases.map((c) => `${c.m.property}:${c.survey.keys[0]?.reach.property ?? '?'}`);
  const worldDrive = worldCases.flatMap((c) => c.survey.keys.map((k) => k.dial?.driven ?? Number.NaN));
  say(
    'DW24_A_WORLD_SCALE_OR_SHEAR_SLIDER_IS_REPORTED_AS_THE_PROPERTY_THE_RIG_DECLARES',
    // The separation first: nine values, none repeated, so a case that printed
    // another case's figure could not pass by accident.
    new Set(worldValues.map((v) => v.toFixed(6))).size === worldValues.length &&
      worldValues.every((v) => Number.isFinite(v)) &&
      worldCases.every(
        (c) =>
          c.gate.failures.length === 0 &&
          c.gate.passed.includes(A39) &&
          c.survey.keys.length === 3 &&
          // the name is the rig's own, on every key…
          c.survey.keys.every((k) => k.reach.property === c.m.property) &&
          // …the field driven is that same one, so nothing is reported through
          // a second name…
          c.survey.keys.every((k) => k.reach.drive === null && !/driven through/.test(k.reach.label)) &&
          // …every key is reachable and the runtime lands on its own time…
          c.survey.keys.every((k) => k.dial !== null && !k.dial.unreachable) &&
          c.survey.keys.every(
            (k, i) => Math.abs((k.dial?.value ?? Number.NaN) - worldDialFor(c.m, [0, 0.5, 1][i])) <= 1e-9,
          ) &&
          // …and the DEFORM block an author reads says it too.
          c.block.some((l) =>
            new RegExp(`frame\\s+applied by slider "dial" off knob\\.${c.m.property} \\(world\\)`).test(l),
          ),
      ),
    worldCases.every((c) => c.gate.failures.length === 0)
      ? `three world sliders on one dial bone, one per reader the float noise used to capture: ` +
          `${worldNamed.join(', ')} — each reported as the property the rig declares, each solved through that ` +
          `same field, and all ${worldValues.length} dial values distinct ` +
          `(${worldValues.map((v) => v.toFixed(4)).join(', ')}). The drives stay in ` +
          `[${Math.min(...worldDrive).toFixed(4)}, ${Math.max(...worldDrive).toFixed(4)}]`
      : `[${worldCases.flatMap((c) => c.gate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 120)}`)).join('; ')}]`,
    'issue #419: the probe took the FIRST field that moved the reading and float noise makes `rotation` move a ' +
      'world `sqrt(a² + c²)`, so every world scale and shear slider was named `rotate` and then solved through a ' +
      'field it can barely move. The name now comes off the artifact — spine-core\'s own `FromProperty` subclass — ' +
      'and the probe ranks all six fields instead of stopping at the first',
  );

  // --- 🔒 the negative control: nothing that named `rotate` stopped -----------
  //
  // ⭐ This is the half that stops a fix trading one wrong answer for another,
  // and it is not a formality: that shape caught real mutants twice in this
  // repository this week. Both existing rotate frames are re-read here — DW20's
  // under `local: true`, DW21's under `local: false`, which is the reader whose
  // wrap makes it the one most likely to be disturbed — and both must still name
  // `rotate`, drive `rotate`, and carry no discovery clause at all.
  const rotateReaches = [...drivenSurvey.keys, ...wrappedSurvey.keys].map((k) => k.reach);
  // ⚠️ `RD02`'s line: the three readings the clause asserts, bound once in front
  // of BOTH branches (issue #638). The sentence used to state all three flat —
  // "every one still reports `rotate`, drives `rotate`, and adds no clause" —
  // on a line that then quotes two labels, so a run where the labels carried a
  // discovery clause printed the clause and the denial of it in one sentence.
  const namesRotate = rotateReaches.filter((r) => r.property === 'rotate').length;
  const drivesOwn = rotateReaches.filter((r) => r.drive === null).length;
  const addsNoClause = rotateReaches.filter((r) => !/driven through/.test(r.label)).length;
  say(
    'DW25_EVERY_ROTATE_SLIDER_STILL_NAMES_ROTATE_AND_SAYS_NOTHING_EXTRA',
    rotateReaches.length === 6 &&
      rotateReaches.every((r) => r.property === 'rotate') &&
      rotateReaches.every((r) => r.drive === null) &&
      rotateReaches.every((r) => !/driven through/.test(r.label)) &&
      // and the two are still told apart by the one thing that differs
      drivenSurvey.keys.every((k) => k.reach.label.includes('off knob.rotate (local)')) &&
      wrappedSurvey.keys.every((k) => k.reach.label.includes('off knob.rotate (world)')),
    `${rotateReaches.length} rotate key reach(es) across DW20's \`local: true\` dial and DW21's \`local: false\` ` +
      `one: ${
        namesRotate === rotateReaches.length && drivesOwn === rotateReaches.length && addsNoClause === rotateReaches.length
          ? 'every one still reports `rotate`, drives `rotate`, and adds no clause'
          : `${namesRotate} still report \`rotate\`, ${drivesOwn} drive it through no second field, and ` +
            `${addsNoClause} add no clause`
      } — ` +
      `"${drivenSurvey.keys[0]?.reach.label ?? '?'}" and "${wrappedSurvey.keys[0]?.reach.label ?? '?'}"`,
    'the ranked probe and the artifact cross-check have to leave the answer they already got right exactly where ' +
      'it was. A rule that fixed the three world scale readers by disturbing the six rotate ones would be the ' +
      'same defect wearing the other face',
  );

  // --- the bound that replaces "gave up at 4.9e9" ---------------------------
  //
  // 🚨 The bound is stated HERE as well as in `src/deformmeasure.ts`, and
  // deliberately not imported: a control that reads the constant it is checking
  // agrees with itself and guards nothing.
  const DRIVE_LIMIT = 2 ** 24;
  // `from` sits just under the bound and one second of animation carries the
  // dial 1e6 past it, so the SAME rig has reachable keys and an out-of-bounds
  // one — a bound that bit early would take keys 0 and 1 with it, and one that
  // never bit would leave key 2 printing an eight-digit dial as advice.
  const LIMIT_FROM = 16000000;
  const LIMIT_SCALE = 0.000001;
  const limitBuild = buildTurnRig(turnRow(12), {
    sliders: [
      {
        name: 'dial',
        animation: 'turn',
        bone: 'knob',
        property: 'rotate',
        from: LIMIT_FROM,
        to: 0,
        scale: LIMIT_SCALE,
        local: true,
        additive: true,
      },
    ],
  });
  const limitGate = gateTurn(limitBuild);
  const limitSurvey = surveyDeformKeys(
    skeletonDataFromText(limitBuild.result.skeletonText, limitBuild.result.atlasText),
  );
  const limitValueFor = (time: number): number => LIMIT_FROM + time / LIMIT_SCALE;
  const overTheLimit = limitSurvey.keys.filter((k) => limitValueFor(k.time) > DRIVE_LIMIT);
  const limitOut = limitSurvey.keys.filter((k) => k.dial?.beyondLimit !== null && k.dial !== null);
  const limitWhy = limitOut.length ? unreachableWhy(limitOut[0]) : '(no key was reported out of bounds)';
  // The bound over EVERY dial this suite drove, not only this rig's.
  const everyDrive = [
    ...worldDrive,
    ...drivenSurvey.keys.map((k) => k.dial?.driven ?? 0),
    ...wrappedSurvey.keys.map((k) => k.dial?.driven ?? 0),
    ...limitSurvey.keys.map((k) => k.dial?.driven ?? 0),
  ];
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). Four of the ten
  // terms below could not reach the selector, which read
  // `limitGate.failures.length === 0` and nothing else — and the clean sentence
  // is a sentence-length assertion of them: *which* keys are inside the bound,
  // *how many* are outside, and that the outside one was NAMED rather than
  // driven. Measured: moving `LIMIT_FROM` to 16400000 puts a second key past the
  // bound, and the run printed `keys 0 and 1 need 16400000 and 16900000, inside
  // ±16777216, and are measured` — a figure the same clause says is inside a
  // bound it is 122784 above, with the tool's own "out of bounds" quote for that
  // very key two clauses later. One bound in front of both branches would have
  // repaired none of it: there are four separate readings, and the defect is
  // that the prose picks which ones to describe.
  const limitProbes: string[] = [
    ...firstFew(
      limitGate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 200)}`),
      'failure(s)',
    ),
    // which keys are out of bounds is arithmetic, not a literal
    ...(limitOut.length === overTheLimit.length
      ? []
      : [
          `the gate reports ${limitOut.length} key(s) out of bounds and the arithmetic here puts ` +
            `${overTheLimit.length} past ±${DRIVE_LIMIT}`,
        ]),
    ...(limitOut.length === 1
      ? []
      : [`${limitOut.length} key(s) are out of bounds where this rig is built so that exactly 1 is`]),
    ...(limitOut.length < limitSurvey.keys.length
      ? []
      : [
          `all ${limitSurvey.keys.length} surveyed key(s) are out of bounds, so the rig no longer carries a ` +
            'reachable key to measure beside the one that is not',
        ]),
    ...firstFew(
      limitOut.flatMap((k) =>
        k.dial?.unreachable === true
          ? []
          : [`the key at t=${k.time}s is past the bound and is not reported unreachable, so the bone was put there`],
      ),
      'key(s)',
    ),
    ...(Number(limitGate.stats.deformKeysUnreachable) === limitOut.length
      ? []
      : [
          `deformKeysUnreachable reads ${limitGate.stats.deformKeysUnreachable} against the ${limitOut.length} ` +
            'key(s) the survey put out of bounds',
        ]),
    ...(Number(limitGate.stats.deformKeysMeasured) === limitSurvey.keys.length - limitOut.length
      ? []
      : [
          `deformKeysMeasured reads ${limitGate.stats.deformKeysMeasured} against the ` +
            `${limitSurvey.keys.length - limitOut.length} key(s) left after the out-of-bounds one(s)`,
        ]),
    // the message carries the bound and the ask, both as numbers
    ...(limitWhy.includes(`±${DRIVE_LIMIT}`)
      ? []
      : [`the refusal does not carry the bound ±${DRIVE_LIMIT}: "${limitWhy.slice(0, 130)}…"`]),
    ...(limitWhy.includes(limitValueFor(1).toExponential(4))
      ? []
      : [
          `the refusal does not carry the ask ${limitValueFor(1).toExponential(4)}: ` +
            `"${limitWhy.slice(0, 130)}…"`,
        ]),
    // 🚨 and NOTHING anywhere in this suite was driven past it
    ...firstFew(
      everyDrive.flatMap((d) =>
        Number.isFinite(d) && Math.abs(d) <= DRIVE_LIMIT
          ? []
          : [`a dial in this suite was driven to ${d}, past ±${DRIVE_LIMIT}`],
      ),
      'drive(s)',
    ),
  ];
  const limitHeld = limitProbes.length === 0;
  say(
    'DW26_A_DIAL_PAST_THE_DRIVE_BOUND_IS_NAMED_AND_THE_BONE_IS_NOT_PUT_THERE',
    limitHeld,
    probeDetail(
      limitHeld,
      limitProbes,
      `a dial mapped 1e6 per second off ${LIMIT_FROM}: keys 0 and 1 need ${limitValueFor(0)} and ` +
        `${limitValueFor(0.5)}, inside ±${DRIVE_LIMIT}, and are measured; key 2 needs ${limitValueFor(1)}, past ` +
        `it, and is named instead — "${limitWhy.slice(0, 130)}…". Across all ${everyDrive.length} dial(s) this ` +
        `suite drove, the largest magnitude is ${Math.max(...everyDrive.map(Math.abs)).toFixed(0)}`,
    ),
    'issue #419: a drive of 4.9e9 in a report is the visible end of a silent failure, and a fix that only makes it ' +
      'rarer is not one. Past 2^24 a float32 no longer separates consecutive integers, so a figure up there is not ' +
      'a value an author can set and read back — the bone is left where the rig put it and the key is not gated',
  );

  // --- an ambiguous discovery is reported, never guessed past ----------------
  //
  // ⚠️ Both cases below are ordinary rigs the compiler accepts, not forgeries.
  // Under `local: false` the reader is `source.worldX`, which spine-core builds
  // as `parent.a·x + parent.b·y + parent.worldX`, so what moves it is the
  // PARENT's business: turn the parent 45° and local `x` and local `y` move it
  // EXACTLY equally, turn it 90° and local `x` does not move it at all. Nothing
  // on the slider can express either, which is why the rigs differ only in
  // `root`'s rotation.
  const AXIS_FROM = -400;
  const AXIS_SCALE = 0.01;
  /** The same `x` slider on a dial bone whose parent is turned `degrees`. */
  const axisBuildAt = (degrees: number): TurnBuild =>
    buildTurnRig(turnRow(12), {
      rootRotation: degrees,
      sliders: [
        {
          name: 'dial',
          animation: 'turn',
          bone: 'knob',
          property: 'x',
          from: AXIS_FROM,
          to: 0,
          scale: AXIS_SCALE,
          local: false,
          additive: true,
        },
      ],
    });
  /**
   * Every `d.dddE±dd` figure on a frame line, in order.
   *
   * ⭐ The responses are read back OUT of the report rather than restated here:
   * a control that spelled `4.641e-8` would be one parent transform away from
   * being a literal nobody could re-derive, and the claim it has to make is about
   * the RATIO of the two — which the figures carry and a hardcoded number does
   * not.
   */
  const responsesIn = (label: string): number[] =>
    [...label.matchAll(/\d\.\d{3}e[+-]\d+/g)].map((m) => Number(m[0]));
  const tiedBuild = axisBuildAt(45);
  const tiedGate = gateTurn(tiedBuild);
  const tiedSurvey = surveyDeformKeys(
    skeletonDataFromText(tiedBuild.result.skeletonText, tiedBuild.result.atlasText),
  );
  const tiedLabel = tiedSurvey.keys[0]?.reach.label ?? '';
  const tiedFigures = responsesIn(tiedLabel);
  const tiedBlock = turnDeformBlock(tiedBuild);
  /**
   * One row per clause that did not hold, and the verdict is the list being
   * empty (issue #498). What the conjunction beside a one-term selector printed:
   * the FAIL raised by the two responses NOT being equal read `local x and local
   * y move the reading by the same 7.071e-1` — one figure standing in for a
   * claim about two, so the sentence could not contradict itself.
   */
  const tiedProbes = [
    ...tiedGate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 200)}`),
    ...(tiedSurvey.keys.length === 3
      ? []
      : [`the survey read ${tiedSurvey.keys.length} deform key(s) off this rig, which has 3`]),
    // the artifact's answer is what the report names, and what is driven
    ...tiedSurvey.keys.flatMap((k, i) =>
      k.reach.property === 'x' && k.reach.drive === null
        ? []
        : [`key ${i} reads ${k.reach.property} driven through ${k.reach.drive ?? 'nothing'}, and a settled tie is x driven through nothing`],
    ),
    ...tiedSurvey.keys.flatMap((k, i) =>
      k.dial !== null && !k.dial.unreachable
        ? []
        : [`key ${i} has ${k.dial === null ? 'no dial at all' : 'a dial no value of the slider reaches'}`],
    ),
    // and the tie is on the line rather than resolved out of sight
    ...['the probe did not settle that on its own', "the skeleton's own reader broke the tie"].flatMap((phrase) =>
      tiedLabel.includes(phrase) ? [] : [`the label does not say "${phrase}"; it reads "${tiedLabel.slice(0, 160)}"`],
    ),
    ...(/knob\.x [\d.e+-]+ against knob\.y [\d.e+-]+/.test(tiedLabel)
      ? []
      : [`the label does not print both fields with a figure each: "${tiedLabel.slice(0, 160)}"`]),
    // a TIE is the claim, so the two figures have to be the same number
    ...(tiedFigures.length === 2
      ? tiedFigures[0] === tiedFigures[1]
        ? []
        : [
            `the two responses are ${tiedFigures[0]?.toExponential(3)} and ${tiedFigures[1]?.toExponential(3)}, ` +
              'and a tie is the two being one number',
          ]
      : [`the label carries ${tiedFigures.length} figure(s) and a tie is a claim about the two it is between`]),
    // and the DEFORM block an author reads carries the whole clause
    ...(tiedBlock.some((l) => /frame\s+applied by slider "dial" off knob\.x \(world\), driven through knob\.x/.test(l))
      ? []
      : ['no DEFORM frame line names the slider read off knob.x (world) and driven through knob.x']),
    ...(tiedBlock.some((l) => l.includes("the skeleton's own reader broke the tie"))
      ? []
      : ['the DEFORM block an author reads does not carry the tie clause the `explain` label carries']),
    // ⚠️ the drive IS `x` here, so the figure keeps its bare spelling
    ...(tiedBlock.some((l) => /\(bone local -?\d+\.\d+\)/.test(l))
      ? []
      : ['no DEFORM frame line prints the bare `(bone local …)` figure, which is how a drive of `x` is spelled']),
  ];
  const tiedHeld = tiedProbes.length === 0;
  say(
    'DW27_A_PROBE_THAT_TIES_IS_SETTLED_BY_THE_ARTIFACT_AND_SAYS_SO',
    tiedHeld,
    probeDetail(
      tiedHeld,
      tiedProbes,
      `the same \`x\` slider with its dial bone's parent at 45°: local x and local y move the reading by the ` +
        `same ${tiedFigures[0]?.toExponential(3) ?? '?'}, so ranking them is a coin toss and the report says so — ` +
        `"${tiedLabel.slice(60, 230)}…". All 3 keys still reachable at dials ` +
        `${tiedSurvey.keys.map((k) => k.dial?.value.toFixed(2) ?? '?').join(', ')}`,
    ),
    '⛔ the one thing a discovery must not do is guess. Before #419 the tie was decided by `DIAL_FIELDS`\'s order ' +
      'with nothing printed — the same silent arbitrariness the issue was filed on, one step over. The artifact ' +
      'breaking it is a SECOND answer, not a default',
  );

  const splitBuild = axisBuildAt(90);
  const splitGate = gateTurn(splitBuild);
  const splitSurvey = surveyDeformKeys(
    skeletonDataFromText(splitBuild.result.skeletonText, splitBuild.result.atlasText),
  );
  const splitLabel = splitSurvey.keys[0]?.reach.label ?? '';
  const splitFigures = responsesIn(splitLabel);
  const splitBlock = turnDeformBlock(splitBuild);
  /**
   * The same conversion as `DW27`'s and the same reason (issue #498): the
   * sentence ended `and this one prints neither, so no mutant here can pass on
   * the other's signal`, which is the LAST clause of the conjunction written out
   * in words — so the run where a figure did cross between the two cases is
   * exactly the run that printed the sentence denying it.
   */
  const splitProbes = [
    ...splitGate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 200)}`),
    ...(splitSurvey.keys.length === 3
      ? []
      : [`the survey read ${splitSurvey.keys.length} deform key(s) off this rig, which has 3`]),
    // the reader is still named off the artifact, and the field that actually
    // moves it is named BESIDE it rather than instead of it
    ...splitSurvey.keys.flatMap((k, i) =>
      k.reach.property === 'x' && k.reach.drive === 'y'
        ? []
        : [`key ${i} reads ${k.reach.property} driven through ${k.reach.drive ?? 'nothing'}, and this rig's disagreement is x driven through y`],
    ),
    ...splitSurvey.keys.flatMap((k, i) =>
      k.dial !== null && !k.dial.unreachable
        ? []
        : [`key ${i} has ${k.dial === null ? 'no dial at all' : 'a dial no value of the slider reaches'}`],
    ),
    ...(
      [
        [/the skeleton says the reader is knob\.x, which moves it by [\d.e+-]+/, "the artifact's field and its response"],
        [/the probe moves the reading by knob\.y [\d.e+-]+/, "the probe's field and its response"],
        [/The two disagree and both are reported/, 'the sentence saying both are kept'],
      ] as ReadonlyArray<readonly [RegExp, string]>
    ).flatMap(([pattern, what]) =>
      pattern.test(splitLabel) ? [] : [`the label is missing ${what}: "${splitLabel.slice(0, 160)}"`],
    ),
    // a DISAGREEMENT is the claim, so the two figures have to be orders apart
    ...(splitFigures.length === 2
      ? splitFigures[0] >= 1e6 * splitFigures[1]
        ? []
        : [
            `the two responses are ${splitFigures[0]?.toExponential(3)} and ${splitFigures[1]?.toExponential(3)}, ` +
              `a factor of ${(splitFigures[0] / splitFigures[1]).toExponential(1)} where a disagreement needs 1e+6`,
          ]
      : [`the label carries ${splitFigures.length} figure(s) and a disagreement is a claim about the two it is between`]),
    // 🔒 and the two cases cannot be read off each other's signal: no figure
    // this one prints appears on the tie's line, or the other way round.
    ...splitFigures
      .filter((f) => tiedFigures.includes(f))
      .map((f) => `${f.toExponential(3)} is printed by both this case and the 45° tie, so one can pass on the other's signal`),
    ...tiedFigures
      .filter((f) => splitFigures.includes(f))
      .map((f) => `${f.toExponential(3)} is printed by both the 45° tie and this case, so one can pass on the other's signal`),
    // 🔒 and the `DEFORM` line names the driven FIELD beside the figure, because
    // a bare `bone local 398.999991` there is a value of `y` printed under a
    // heading that says `x` — which is the shape of #419's own defect.
    ...(splitBlock.some((l) => /frame\s+applied by slider "dial" off knob\.x \(world\), driven through knob\.y/.test(l))
      ? []
      : ['no DEFORM frame line names the slider read off knob.x (world) and driven through knob.y']),
    ...(splitBlock.some((l) => /\(bone local y -?\d+\.\d+\)/.test(l))
      ? []
      : ['no DEFORM frame line qualifies its figure as `(bone local y …)`, so a value of `y` is printed under a heading that says `x`']),
    ...tiedBlock
      .filter((l) => /\(bone local y /.test(l))
      .map((l) => `the 45° tie's block qualifies a figure with \`y\` where its drive is \`x\`: "${l.trim().slice(0, 120)}"`),
  ];
  const splitHeld = splitProbes.length === 0;
  say(
    'DW28_A_PROBE_THAT_DISAGREES_WITH_THE_ARTIFACT_PRINTS_BOTH_ANSWERS',
    splitHeld,
    probeDetail(
      splitHeld,
      splitProbes,
      `the same slider with the parent at 90°: the reading is \`-y\` and local x does not touch it ` +
        `(${splitFigures[1]?.toExponential(3) ?? '?'} of float noise against ` +
        `${splitFigures[0]?.toExponential(3) ?? '?'}, a factor of ` +
        `${(splitFigures[0] / splitFigures[1]).toExponential(1)}), so the two answers genuinely differ and both ` +
        `are printed — "${splitLabel.slice(60, 250)}…". The 45° tie prints ` +
        `${tiedFigures.map((f) => f.toExponential(3)).join(' and ')} and this one prints neither, so no mutant ` +
        "here can pass on the other's signal",
    ),
    'the probe is what keeps the frame logic independent of a transcribed dispatch table, which is what #407 ' +
      'bought; the artifact is what names the property an author wrote. Two independent answers that must agree ' +
      'is strictly better than one, and where they do not the report is the only place that can say so',
  );

  // --- and a build-only run has to see it too (issue #427) -------------------
  //
  // 🚨 Everything above reads `reach.label`, which `explain` prints and NOTHING
  // else does. A `build` is the normal loop and the one an agent that cannot see
  // the rig actually runs, and until #427 it went green without ever saying that
  // rigc's two halves had named different fields.
  //
  // ⛔ Reported and not refused, and the measurement rather than taste is what
  // settles that. What makes a survey trustworthy is not the property's NAME but
  // the set of frames it poses, so both answers are turned into the span of the
  // animation each can select. Measured on these very fixtures: under a
  // disagreement the driven field's reach always CONTAINS the artifact's — the
  // drive is the largest response the probe found and a disagreement needs it to
  // clear the artifact's field by the margin — so the survey never poses fewer
  // frames than the artifact's answer would have, and every frame it does pose
  // was checked against `SliderPose.time` by the runtime itself. Nothing goes
  // unexamined either way; what the comparison finds is a rig naming a property
  // no settable value of turns that far, which is a thing to report.
  /** Every `deformDial…` reading on one gate's stats line. */
  const dialStats = (gate: ReturnType<typeof validate>): Record<string, string> =>
    Object.fromEntries(
      Object.entries(gate.stats)
        .filter(([k]) => k.startsWith('deformDial'))
        .map(([k, v]) => [k, String(v)]),
    );
  /** Every `lo..hi` reach interval on a stats reading, in order. */
  const reachesIn = (line: string): Array<{ lo: number; hi: number }> =>
    [...line.matchAll(/reaches:(\d+\.\d{6})\.\.(\d+\.\d{6})s/g)].map((m) => ({ lo: Number(m[1]), hi: Number(m[2]) }));
  /** Every `…s` time in the `outside:` list of a stats reading. */
  const outsideIn = (line: string): number[] =>
    (/\|outside:none/.test(line)
      ? []
      : [...(/\|outside:([^|,]+)/.exec(line)?.[1] ?? '').matchAll(/(\d+\.\d{6})s/g)].map((m) => Number(m[1])));

  const splitStats = dialStats(splitGate);
  const splitLine = splitStats.deformDialDisagreed ?? '';
  const splitReaches = reachesIn(splitLine);
  const splitOutside = outsideIn(splitLine);
  const splitTimes = [...new Set(splitSurvey.keys.map((k) => k.time))].sort((a, b) => a - b);
  const inSpan = (t: number, s: { lo: number; hi: number } | undefined): boolean =>
    s !== undefined && t >= s.lo && t <= s.hi;
  /**
   * Converted for the reason the two above it were (issue #498), and this one
   * carries the sharpest of the three sentences: `all ${deformKeysMeasured} were
   * still measured`, where the word is `all` and the figure is the STAT — so the
   * FAIL raised by the stat disagreeing with the survey printed the stat's own
   * number under the word that says they agree.
   */
  const dialProbes = [
    ...splitGate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 200)}`),
    // the census, and the reading beside it
    ...(Number(splitStats.deformDialsDisagreed) === 1
      ? []
      : [`deformDialsDisagreed reads ${splitStats.deformDialsDisagreed ?? 'nothing'} and this rig has one disputed dial`]),
    ...(
      [
        [/^dial\|artifact:knob\.x@/, "the artifact's field, at the head of the reading"],
        [/\|probe:knob\.y@/, "the probe's field, beside it"],
      ] as ReadonlyArray<readonly [RegExp, string]>
    ).flatMap(([pattern, what]) => (pattern.test(splitLine) ? [] : [`the stats reading is missing ${what}: "${splitLine}"`])),
    // both answers carry the same two figures the `explain` label carries, so
    // the stats line is the same derivation and not a second one
    ...(responsesIn(splitLine).length === 2
      ? []
      : [`the stats reading carries ${responsesIn(splitLine).length} response figure(s) where both answers is two`]),
    ...responsesIn(splitLine)
      .filter((f) => !splitFigures.includes(f))
      .map((f) => `the stats reading prints ${f.toExponential(3)}, which the \`explain\` label does not, so the two are separate derivations`),
    // both reaches are printed, and the artifact's is the strictly narrower
    ...(splitReaches.length === 2
      ? [
          ...(splitReaches[0].lo >= splitReaches[1].lo
            ? []
            : [`the artifact's reach starts at ${splitReaches[0].lo.toFixed(6)}s, before the drive's ${splitReaches[1].lo.toFixed(6)}s`]),
          ...(splitReaches[0].hi < splitReaches[1].hi
            ? []
            : [`the artifact's reach ends at ${splitReaches[0].hi.toFixed(6)}s, not before the drive's ${splitReaches[1].hi.toFixed(6)}s`]),
        ]
      : [`the stats reading carries ${splitReaches.length} reach interval(s) where both answers is two`]),
    // ⭐ and the frames the artifact's answer could not have posed are named by
    // TIME — each of them outside its reach and inside the drive's, and every
    // key time NOT named inside both. The list is a measurement (each time was
    // posed through the artifact's own field and spine-core asked where it
    // landed), so this is the closed form agreeing with it.
    ...(splitOutside.length > 0 ? [] : ['`outside` names no time at all, so the closed form has nothing to agree with']),
    ...splitOutside
      .filter((t) => inSpan(t, splitReaches[0]) || !inSpan(t, splitReaches[1]))
      .map((t) => `${t}s is named outside the artifact's reach and it is ${inSpan(t, splitReaches[0]) ? 'inside it' : "outside the drive's too"}`),
    ...splitTimes
      .filter((t) => !splitOutside.includes(t) && !inSpan(t, splitReaches[0]))
      .map((t) => `key time ${t}s is not named outside and the artifact's reach does not contain it either`),
    // 🔒 and the survey measured every one of them anyway — the measurement
    // that makes this a report. A disagreement costs the gate no frame.
    ...(Number(splitGate.stats.deformKeysMeasured) === splitSurvey.keys.length
      ? []
      : [`the gate measured ${splitGate.stats.deformKeysMeasured} key(s) and the survey read ${splitSurvey.keys.length}`]),
    ...(splitGate.stats.deformKeysUnreachable === undefined
      ? []
      : [`deformKeysUnreachable reads ${splitGate.stats.deformKeysUnreachable}, so the disagreement cost the gate a frame`]),
  ];
  const dialHeld = dialProbes.length === 0;
  say(
    'DW29_A_DIAL_DISAGREEMENT_IS_ON_THE_STATS_LINE_A_BUILD_PRINTS_WITH_BOTH_REACHES',
    dialHeld,
    probeDetail(
      dialHeld,
      dialProbes,
      `the parent-90° rig's BUILD now says it: "${splitLine}". The artifact's own field reaches ` +
        `${splitReaches[0]?.lo.toFixed(6)}..${splitReaches[0]?.hi.toFixed(6)}s of a 1s animation and the ` +
        `driven one reaches ${splitReaches[1]?.lo.toFixed(6)}..${splitReaches[1]?.hi.toFixed(6)}s, so key ` +
        `time(s) ${splitOutside.map((t) => `${t}s`).join(', ')} of ${splitTimes.length} were surveyed through ` +
        `knob.y and no settable knob.x reaches them — and all ${splitGate.stats.deformKeysMeasured} were still ` +
        `measured. ⚠️ At exactly 90° the artifact's field responds ${responsesIn(splitLine)[0]?.toExponential(3)}, ` +
        'which is float noise in the world matrix and not the analytic cos 90°',
    ),
    'issue #427: the verdict lived in `reach.label`, which `explain` prints and nothing else does, so a build-only ' +
      'run never learned that the measurement half and the artifact half had different beliefs about which dial ' +
      'was turned. A gate whose finding only one other command prints is a finding the normal loop does not have',
  );

  // The other branch, and it is the one that settles report-against-refusal: a
  // disagreement where BOTH answers reach every frame the survey posed. The
  // angle is derived from the tool's own margin rather than picked — `tan θ`
  // twice the margin puts the two responses far enough apart to disagree with
  // headroom, while leaving the artifact's field able to select the whole
  // animation, which at this `scale` needs only 1/16777216 of the drive bound.
  const PROBE_MARGIN = Number(/inside the (\d+)x margin/.exec(tiedLabel)?.[1] ?? '0');
  const wideDegrees = (Math.atan(2 * PROBE_MARGIN) * 180) / Math.PI;
  const wideBuild = axisBuildAt(wideDegrees);
  const wideGate = gateTurn(wideBuild);
  const wideSurvey = surveyDeformKeys(skeletonDataFromText(wideBuild.result.skeletonText, wideBuild.result.atlasText));
  const wideStats = dialStats(wideGate);
  const wideLine = wideStats.deformDialDisagreed ?? '';
  const wideReaches = reachesIn(wideLine);
  // `FromX.value` under `local: false` is `parent.a·x + parent.b·y + parent.worldX`
  // and the root carries no scale, so one unit of local `x` moves the reading by
  // `cos θ` exactly. The closed form, against the figure the tool printed.
  const wideExpected = Math.cos((wideDegrees * Math.PI) / 180);
  const wideResponse = responsesIn(wideLine)[0] ?? NaN;
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). Four of the eleven
  // terms below never reached the selector, which turned on
  // `wideGate.failures.length === 0` alone, and three of the four are the
  // sentence's subject: that this rig DISAGREES, that it is not a tie, and that
  // BOTH answers reach. Measured: building the parent at `atan(0.5 × margin)`
  // instead of `atan(2 × margin)` puts the two responses inside the tool's
  // margin, and the run printed `the same slider with the parent at 89.88541° —
  // tan θ twice the tool's own 1000x margin — still disagrees, and both answers
  // select the whole animation: ""` — a disagreement asserted over an empty
  // line, with `twice` typed out on a run where it was half and the response
  // beside it reading `NaN`. Three independent things fell there and one bound
  // would have named none of them.
  const wideProbes: string[] = [
    ...firstFew(
      wideGate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 200)}`),
      'failure(s)',
    ),
    // the same class of rig as DW29 — a genuine disagreement, not a tie
    ...(/The two disagree and both are reported/.test(wideSurvey.keys[0]?.reach.label ?? '')
      ? []
      : [`the first key's reach label reads "${wideSurvey.keys[0]?.reach.label ?? '(no key at all)'}"`]),
    ...(Number(wideStats.deformDialsDisagreed) === 1
      ? []
      : [`deformDialsDisagreed reads ${wideStats.deformDialsDisagreed ?? '(absent)'} where this rig has one dial to disagree about`]),
    ...(wideStats.deformDialTied === undefined
      ? []
      : [`the build reports a TIE rather than a disagreement: "${wideStats.deformDialTied}"`]),
    // …whose two reaches both cover the whole animation
    ...(wideReaches.length === 2
      ? []
      : [`the disputed-dial line carries ${wideReaches.length} reach(es) and not the two it is comparing: "${wideLine}"`]),
    ...firstFew(
      wideReaches.flatMap((r, i) =>
        r.lo === 0 && r.hi === wideSurvey.keys[wideSurvey.keys.length - 1].time
          ? []
          : [
              `reach ${i} covers ${r.lo}..${r.hi}s of a ` +
                `${wideSurvey.keys[wideSurvey.keys.length - 1].time}s animation, so it does not select all of it`,
            ],
      ),
      'reach(es)',
    ),
    // ⭐ so nothing was surveyed past the artifact's answer, and the line SAYS
    // that rather than omitting the comparison
    ...(/\|outside:none/.test(wideLine)
      ? []
      : [`the line carries no \`|outside:none\`, so it omits the comparison rather than reporting it: "${wideLine}"`]),
    ...(outsideIn(wideLine).length === 0
      ? []
      : [`the line names ${outsideIn(wideLine).length} key time(s) outside the artifact's reach: "${wideLine}"`]),
    // 🔒 anchored to the closed form, not to itself: the printed response is
    // `cos θ` to the four digits it is printed with
    ...(Math.abs(wideResponse - wideExpected) <= 1e-3 * wideExpected
      ? []
      : [
          `the artifact's field responds ${wideResponse.toExponential(3)} against the closed form's cos θ = ` +
            `${wideExpected.toExponential(3)}, further off than the 1e-3 relative this holds it to`,
        ]),
    // 🔒 and the two disagreement cases cannot be read off each other: this one
    // names no time outside and DW29 names two
    ...(splitOutside.length > 0
      ? []
      : [
          'DW29\'s rig names no key time outside either, so the two disagreement cases no longer differ in the ' +
            'thing this one is about',
        ]),
  ];
  const wideHeld = wideProbes.length === 0;
  say(
    'DW30_A_DISAGREEMENT_BOTH_ANSWERS_REACH_THROUGH_SAYS_OUTSIDE_NONE_RATHER_THAN_GOING_QUIET',
    wideHeld,
    probeDetail(
      wideHeld,
      wideProbes,
      `the same slider with the parent at ${wideDegrees.toFixed(5)}° — tan θ twice the tool's own ${PROBE_MARGIN}x ` +
        `margin — still disagrees, and both answers select the whole animation: "${wideLine}". The artifact's ` +
        `field responds ${wideResponse.toExponential(3)} against the closed form's cos θ = ` +
        `${wideExpected.toExponential(3)}, which at scale ${AXIS_SCALE} reaches ` +
        `${(2 ** 24 * wideExpected * AXIS_SCALE).toFixed(1)}s of a ` +
        `${wideSurvey.keys[wideSurvey.keys.length - 1].time}s animation. ⇒ the disagreement changed no frame, ` +
        'and that is a reading rather than a silence',
    ),
    'issue #427 asked whether a disagreement is a report or a refusal, and narrowed it to whether the two answers ' +
      'pose the same frames. This is the rig where they do — refusing it would be a false red on geometry the ' +
      'runtime poses correctly at every key, so the comparison decides what the line SAYS and never whether it fires',
  );

  const agreedBuild = axisBuildAt(0);
  const agreedGate = gateTurn(agreedBuild);
  const agreedSurvey = surveyDeformKeys(
    skeletonDataFromText(agreedBuild.result.skeletonText, agreedBuild.result.atlasText),
  );
  say(
    'DW31_AN_AGREED_DIAL_PUTS_NOTHING_EXTRA_ON_THE_STATS_LINE',
    agreedGate.failures.length === 0 &&
      // ⚠️ the anti-vacuity anchor: this rig really does carry a slider-applied
      // deform, so "nothing extra" is a silence about something and not about
      // nothing
      agreedGate.stats.deformFrames === 'turn:slider/dial' &&
      Number(agreedGate.stats.deformKeysMeasured) === agreedSurvey.keys.length &&
      // …and the two answers agreed, so the line carries no reading about them
      Object.keys(dialStats(agreedGate)).length === 0 &&
      // and neither does the `explain` label, which is where DW27 and DW28 read
      agreedSurvey.keys.every((k) => k.reach.label === 'applied by slider "dial" off knob.x (world)'),
    // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). One term of five
    // went unread — the `explain` label every key reports — and the other four
    // each have a branch that names them. The reading is the SET of labels, so
    // it names an odd one out rather than restating one string per key, and it
    // is spelled INLINE so the sweep can see it. Planted with one word of the
    // label reworded in `src/deformmeasure.ts`, the old sentence stayed true in
    // every clause and the label appeared nowhere on it, while `DW27` and
    // `DW28` printed `no DEFORM frame line names the slider read off …` on the
    // same run.
    (agreedGate.failures.length === 0
      ? `the same \`x\` slider with the dial bone's parent unturned: local x moves the reading and nothing else ` +
          `does, so the two answers agree and the ${Object.keys(agreedGate.stats).length} stats readings this ` +
          `build prints include ${Number(agreedGate.stats.deformKeysMeasured)} measured keys in frame ` +
          `"${agreedGate.stats.deformFrames}" and not one deformDial… reading`
      : `[${agreedGate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 200)}`).join('; ')}]`) +
      `; every key's \`explain\` label is {${[...new Set(agreedSurvey.keys.map((k) => k.reach.label))].join(' | ')}}, ` +
      'against the one reach this rig has: applied by slider "dial" off knob.x (world)',
    '🔒 a gate that only tested the loud case would pass a tool that shouts on every rig. The silence is the half ' +
      'of this that has to be checked, and it is only a control at all because the rig it is checked on carries ' +
      'the very thing it must stay quiet about',
  );

  const tiedStats = dialStats(tiedGate);
  const tiedLine = tiedStats.deformDialTied ?? '';
  const tiedStatFigures = responsesIn(tiedLine);
  /**
   * The two halves of this sentence are the two halves of the conjunction said
   * in words (issue #498): `both tied figures equal at X` interpolates the FIRST
   * of the two, and `this one prints the tie reading and no disagreement
   * reading` interpolates neither. So the run where the figures differ printed
   * one of them under the word `equal`, and the run where a disagreement reading
   * appeared printed the sentence denying it.
   */
  const tieProbes = [
    ...tiedGate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 200)}`),
    ...(Number(tiedStats.deformDialsTied) === 1
      ? []
      : [`deformDialsTied reads ${tiedStats.deformDialsTied ?? 'nothing'} and this rig has one tied dial`]),
    ...(
      [
        [/^dial\|artifact:knob\.x@/, "the artifact's field, at the head of the reading"],
        [/\|tied:knob\.y@/, 'the field it tied with, beside it'],
      ] as ReadonlyArray<readonly [RegExp, string]>
    ).flatMap(([pattern, what]) => (pattern.test(tiedLine) ? [] : [`the tie reading is missing ${what}: "${tiedLine}"`])),
    // a TIE is the claim, so the two figures have to be the same number
    ...(tiedStatFigures.length === 2
      ? tiedStatFigures[0] === tiedStatFigures[1]
        ? []
        : [
            `the tie reading prints ${tiedStatFigures[0]?.toExponential(3)} and ` +
              `${tiedStatFigures[1]?.toExponential(3)}, and a tie is the two being one number`,
          ]
      : [`the tie reading carries ${tiedStatFigures.length} figure(s) and a tie is a claim about the two it is between`]),
    // 🔒 and it carries none of a disagreement's shape: no second belief, no
    // second reach, no `outside` comparison — there is one belief here
    ...(tiedStats.deformDialDisagreed === undefined
      ? []
      : [`this rig also prints a disagreement reading: "${tiedStats.deformDialDisagreed}"`]),
    ...(tiedStats.deformDialsDisagreed === undefined
      ? []
      : [`this rig also counts deformDialsDisagreed=${tiedStats.deformDialsDisagreed}`]),
    ...(/\|probe:|reaches:|outside:/.test(tiedLine)
      ? [`the tie reading carries a disagreement's own fields: "${tiedLine}"`]
      : []),
    // 🔒 the mirror, so neither case can pass on the other's signal
    ...(splitStats.deformDialTied === undefined
      ? []
      : [`the parent-90° rig prints a tie reading too: "${splitStats.deformDialTied}"`]),
    ...(splitStats.deformDialsTied === undefined
      ? []
      : [`the parent-90° rig counts deformDialsTied=${splitStats.deformDialsTied}`]),
  ];
  const tieHeld = tieProbes.length === 0;
  say(
    'DW32_A_TIE_IS_NAMED_A_TIE_ON_THE_STATS_LINE_AND_NEVER_A_DISAGREEMENT',
    tieHeld,
    probeDetail(
      tieHeld,
      tieProbes,
      `the parent-45° rig's build says "${tiedLine}" — one belief the artifact settled, printed with both tied ` +
        `figures equal at ${tiedStatFigures[0]?.toExponential(3)}, and with no second reach because there is no ` +
        'second answer. The parent-90° rig prints the disagreement reading and no tie reading; this one prints ' +
        'the tie reading and no disagreement reading',
    ),
    '🔒 the probe tied and the skeleton broke the tie: there are not two beliefs in conflict, so there is no reach ' +
      'to compare and nothing to report as a conflict. A stats line that graded a tie as a mild disagreement would ' +
      'be reporting legitimate geometry — a `FromX` dial on a parent at 45° — as a fault',
  );

  // --- the reach is the line the survey actually stops at --------------------
  //
  // ⭐ DW26's own mapping — `from` just under the bound, a second of animation
  // carrying the dial 1e6 past it — on the parent-90° dial, so ONE rig both
  // disagrees and runs out of drive. That makes the reported interval checkable
  // against something measured independently of it: the key A39 reports as
  // `deformKeysUnreachable` has to be the key past the printed reach, and the
  // interval's own end has to be the closed form of the bound.
  //
  // 🔒 And it is the only place the no-double-count rule is held: a key NO field
  // can select is already named with its ask and its bound, so naming it again
  // as something the artifact's answer missed would charge one defect to two
  // reports and inflate the disagreement with a frame it did not cost.
  const bothBuild = buildTurnRig(turnRow(12), {
    rootRotation: 90,
    sliders: [
      {
        name: 'dial',
        animation: 'turn',
        bone: 'knob',
        property: 'x',
        from: LIMIT_FROM,
        to: 0,
        scale: LIMIT_SCALE,
        local: false,
        additive: true,
      },
    ],
  });
  const bothGate = gateTurn(bothBuild);
  const bothSurvey = surveyDeformKeys(skeletonDataFromText(bothBuild.result.skeletonText, bothBuild.result.atlasText));
  const bothLine = dialStats(bothGate).deformDialDisagreed ?? '';
  const bothReaches = reachesIn(bothLine);
  const bothOutside = outsideIn(bothLine);
  // `value = from + t / scale`, and the bound is on the drive, which at a parent
  // of 90° is `-value` unit for unit. So the last selectable time is the one whose
  // value IS the bound — arithmetic off the mapping, never a literal.
  const bothEnd = (DRIVE_LIMIT - LIMIT_FROM) * LIMIT_SCALE;
  const bothUnreachable = bothSurvey.keys.filter((k) => k.dial?.unreachable === true);
  const bothMeasured = bothSurvey.keys.filter((k) => k.dial?.unreachable !== true);
  /**
   * Two claims in this sentence are the two disjointness clauses written out
   * (issue #498): `is the one A39 counted as deformKeysUnreachable` and
   * ``outside` names the N MEASURED key time(s) … and not that one`. Neither
   * interpolates the comparison it stands for, so the FAIL raised by the
   * unreachable key turning up in `outside` printed the words saying it had not.
   */
  const reachProbes = [
    ...bothGate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 200)}`),
    // one rig, both shapes: a disagreement AND a key past the bound
    ...(Number(bothGate.stats.deformDialsDisagreed) === 1
      ? []
      : [`deformDialsDisagreed reads ${bothGate.stats.deformDialsDisagreed ?? 'nothing'} and this rig has one disputed dial`]),
    ...(Number(bothGate.stats.deformKeysUnreachable) === bothUnreachable.length
      ? []
      : [`deformKeysUnreachable reads ${bothGate.stats.deformKeysUnreachable ?? 'nothing'} and the survey refused ${bothUnreachable.length} key(s)`]),
    ...(bothUnreachable.length === 1
      ? []
      : [`the survey refused ${bothUnreachable.length} key(s), and this rig's one key past the bound is what the reach is witnessed by`]),
    ...(bothMeasured.length > 0 ? [] : ['the survey measured no key at all, so there is nothing on the near side of the bound']),
    // ⚠️ ONE interval, not two: the artifact's field selects no part of this
    // animation at all, so its side reads `none` and the only span printed is
    // the drive's. (The first draft of this case asserted two and went red —
    // `reaches:none` is a reach as much as an interval is.)
    ...(bothReaches.length === 1
      ? [
          // 🔒 the printed reach ends at the closed form of the bound, to the six
          // decimals it is printed with
          ...(Math.abs(bothReaches[0].hi - bothEnd) < 5e-7
            ? []
            : [`the printed reach ends at ${bothReaches[0].hi.toFixed(6)}s and the closed form is ${bothEnd.toFixed(6)}s`]),
          // 🔒 and that end is the line the survey itself stopped at: every key
          // past it is one A39 reported unreachable, and every key before it is
          // one it measured — two derivations of one number, compared
          ...bothUnreachable
            .filter((k) => k.time <= bothReaches[0].hi)
            .map((k) => `the key at t=${k.time}s was refused and is not past the printed reach's ${bothReaches[0].hi.toFixed(6)}s`),
          ...bothMeasured
            .filter((k) => k.time > bothReaches[0].hi)
            .map((k) => `the key at t=${k.time}s was measured and is past the printed reach's ${bothReaches[0].hi.toFixed(6)}s`),
        ]
      : [`the stats reading carries ${bothReaches.length} reach interval(s), and the artifact's side reading \`none\` leaves one`]),
    // 🔒 the key nobody can select is NOT in `outside` — it is on
    // `deformUnreachable` already, and the disagreement did not cost it
    ...(bothOutside.length === bothMeasured.length
      ? []
      : [`\`outside\` names ${bothOutside.length} time(s) and the survey measured ${bothMeasured.length} key(s)`]),
    ...bothUnreachable
      .filter((k) => bothOutside.includes(k.time))
      .map((k) => `the refused key at t=${k.time}s is also named in \`outside\`, so one frame is counted on both reports`),
    // the artifact's own field selects no part of this animation at all here
    ...(/\|artifact:knob\.x@[\d.e+-]+\|reaches:none\|/.test(bothLine)
      ? []
      : [`the reading does not say the artifact's field reaches none of it: "${bothLine}"`]),
  ];
  const reachHeld = reachProbes.length === 0;
  say(
    'DW33_THE_REPORTED_REACH_ENDS_WHERE_THE_SURVEY_STOPS_AND_AN_UNREACHED_KEY_IS_NOT_CHARGED_TWICE',
    reachHeld,
    probeDetail(
      reachHeld,
      reachProbes,
      `DW26's mapping on the parent-90° dial: the drive reaches ${bothReaches[0]?.hi.toFixed(6)}s, which is the ` +
        `closed form (${DRIVE_LIMIT} − ${LIMIT_FROM}) × ${LIMIT_SCALE} = ${bothEnd.toFixed(6)}s, and the ` +
        `${bothUnreachable.length} key at t=${bothUnreachable[0]?.time}s is past it and is the one A39 counted ` +
        `as deformKeysUnreachable. \`outside\` names the ${bothOutside.length} MEASURED key time(s) ` +
        `${bothOutside.map((t) => `${t}s`).join(', ')} and not that one — "${bothLine}"`,
    ),
    'a reported interval nothing is compared against is a number the tool agrees with itself about. This is the ' +
      'one rig where the reach has an independent witness — the key the survey actually refused to measure — and ' +
      'it is also where the two reports have to stay disjoint, because one frame counted twice reads as two',
  );

  // --- the rollup's breadcrumbs, and the identity its lines are filtered by --
  //
  // Issue #440 asked for one breadcrumb on one line: two of the rollup's lines
  // ended with `<- A39 counts them as …` and the disputed dial ended with
  // nothing. What made it worth gating is what the red-first run found beside
  // it — the rollup's identity was a literal spelled at three sites, and the
  // third had drifted, so `DW37`'s line printed on no rig at all.

  /** Every `deform…` identifier the breadcrumbs on this block hand the reader. */
  const breadcrumbNames = (block: readonly string[]): string[] =>
    block
      .filter((line) => line.includes('<- A39'))
      .flatMap((line) => [...line.matchAll(/\bdeform[A-Za-z]+\b/g)].map((m) => m[0]));
  /** The rollup line reporting a disputed dial, or '' when the block has none. */
  const disputeLine = (block: readonly string[]): string => block.find((line) => line.includes('disagree about:')) ?? '';
  /** The rollup line reporting the between-keys scan, or '' when there is none. */
  const scanLine = (block: readonly string[]): string =>
    block.find((line) => line.includes('span(s) between consecutive keys scanned')) ?? '';

  const splitDispute = disputeLine(splitBlock);
  const splitCrumbs = breadcrumbNames(splitBlock);
  const splitStated = /\|artifact:([^@]+)@/.exec(splitLine)?.[1] ?? 'no-artifact-field';
  const splitDriven = /\|probe:([^@]+)@/.exec(splitLine)?.[1] ?? 'no-probe-field';
  // ⚠️ The two ways the breadcrumb can be wrong, named separately, because a
  // detail that reported neither would be a FAIL whose text reads clean.
  const crumbsMissing = ['deformDialsDisagreed', 'deformDialDisagreed'].filter((name) => !splitCrumbs.includes(name));
  const crumbsUnknown = splitCrumbs.filter((name) => !(name in splitGate.stats));
  say(
    'DW34_THE_ROLLUP_NAMES_THE_DISPUTED_DIAL_AND_ITS_BREADCRUMB_NAMES_READINGS_THAT_EXIST',
    splitDispute !== '' &&
      // one dispute, the one the stats line reports
      /^\s+\.\.\s+1 dial\(s\) /.test(splitDispute) &&
      // ⭐ the two fields are read back OUT of the stats reading rather than
      // spelled here, so the rollup and the stats line cannot name different
      // bones while both stay green
      splitDispute.includes('the skeleton reads ' + splitStated) &&
      splitDispute.includes('the probe drives ' + splitDriven) &&
      // and the same count `outside:` carries
      splitDispute.includes(splitOutside.length + ' key time(s) outside') &&
      // 🔒 the half that makes the breadcrumb a derivation rather than a fourth
      // spelling: every name it hands the reader is a key A39 REALLY put on this
      // same build's stats line. `cli.ts` cannot import these — `stats` is a
      // `Record<string, number | string>`, so there is no type to take a name
      // off — so the two sides are derived independently and compared here.
      splitCrumbs.includes('deformDialsDisagreed') &&
      splitCrumbs.includes('deformDialDisagreed') &&
      splitCrumbs.every((name) => name in splitGate.stats),
    splitDispute === ''
      ? 'the rollup carries NO disputed-dial line, on the one rig whose build reports a dispute: ' +
          splitBlock.filter((l) => l.trimStart().startsWith('..')).join(' | ')
      : crumbsMissing.length > 0 || crumbsUnknown.length > 0
        ? 'the line is there but its breadcrumb is wrong — ' +
            (crumbsMissing.length > 0 ? 'it names no ' + crumbsMissing.join(' and no ') + '; ' : '') +
            (crumbsUnknown.length > 0
              ? 'it names ' + crumbsUnknown.join(', ') + ', which this build\'s stats line does not carry; '
              : '') +
            'the ' + splitCrumbs.length + ' name(s) found were [' + splitCrumbs.join(', ') + '] in "' +
            splitDispute.trim() + '"'
        : 'the parent-90° rig\'s rollup says "' + splitDispute.trim() + '", naming the artifact\'s ' + splitStated +
            ' and the probe\'s ' + splitDriven + ' as its own stats reading does, and ' + splitOutside.length +
            ' key time(s) outside as `outside:` does. Every one of the ' + splitCrumbs.length +
            ' name(s) its breadcrumbs carry — ' + splitCrumbs.join(', ') + ' — is a reading this build\'s stats ' +
            'line has',
    'the disputed dial was the one reading a build prints that `explain`\'s rollup could not account for. A ' +
      'breadcrumb is only worth adding if it cannot drift from the key it names, so the last clause holds every ' +
      'name against the stats line instead of against a literal — the drift #439 is about, one line further on',
  );

  const agreedBlock = turnDeformBlock(agreedBuild);
  // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). Exactly one term of
  // the verdict below goes unnamed by the selector that picks the detail, and
  // the three that do not each have a branch of their own already — so a list
  // here would rewrite three branches that are right in order to repair one
  // that is not, which is the "a helper adopted where a line would do" the
  // helper's own doc warns about. What that one term reached the reader as was
  // a TYPED `0` in the clean sentence: the count this verdict requires to be
  // zero, written out as the answer it wanted, on the one run that sentence
  // exists for. Bound once here and printed by EVERY branch below, so a run
  // that fails on it AND on one of the other three names both rather than
  // losing one behind the other.
  const agreedDials = Object.keys(dialStats(agreedGate));
  const dialReadings =
    `${agreedDials.length} deformDial… reading(s) on this build's stats line, where a silent rollup wants 0`;
  say(
    'DW35_AN_AGREED_DIAL_ADDS_NO_LINE_TO_THE_ROLLUP',
    // ⚠️ DW31's anti-vacuity anchor, on this surface: the rig carries a
    // slider-applied deform and prints a real rollup, so the silence is a
    // silence about something
    agreedBlock.some((line) => line.trimStart().startsWith('WORST   turn via dial')) &&
      disputeLine(agreedBlock) === '' &&
      // ⚠️ scoped to `deformDial…` and NOT to "no breadcrumb at all". The
      // `reversed …` line above names no reading today, and giving it one would
      // be an improvement — a clause that went red for it would be a clause that
      // fires when the tree gets better.
      !breadcrumbNames(agreedBlock).some((name) => name.startsWith('deformDial')) &&
      agreedDials.length === 0,
    disputeLine(agreedBlock) !== ''
      ? 'the agreed rig gained a disputed-dial line anyway: "' + disputeLine(agreedBlock).trim() + '" — ' +
          dialReadings
      : breadcrumbNames(agreedBlock).some((name) => name.startsWith('deformDial'))
        ? 'no disputed-dial line, but a breadcrumb still hands the reader [' +
            breadcrumbNames(agreedBlock)
              .filter((name) => name.startsWith('deformDial'))
              .join(', ') + '] on a rig whose rollup carries no disputed-dial line — ' + dialReadings
        : !agreedBlock.some((line) => line.trimStart().startsWith('WORST   turn via dial'))
          ? 'VACUOUS: this rig printed no `WORST   turn via dial` rollup, so its silence is a silence about ' +
              'nothing — ' + agreedBlock.length + ' line(s): ' + agreedBlock.map((l) => l.trim()).join(' | ') +
              ' — ' + dialReadings
          : 'the same `x` slider with the dial bone\'s parent unturned prints a ' + agreedBlock.length +
              '-line block carrying a rollup and not one disputed-dial line, and no breadcrumb on it names a ' +
              'deformDial… reading — the build agrees: ' + dialReadings,
    '🔒 the loud half alone would pass a rollup that printed a dispute on every rig. This is DW31\'s silence, ' +
      'checked on the surface issue #440 is about rather than on the stats line',
  );

  say(
    'DW36_A_SETTLED_DIAL_IS_NOT_SHOWN_AS_A_DISPUTE_IN_THE_ROLLUP',
    tiedBlock.some((line) => line.trimStart().startsWith('WORST   turn via dial')) &&
      disputeLine(tiedBlock) === '' &&
      !breadcrumbNames(tiedBlock).some((name) => name.startsWith('deformDial')) &&
      // 🔒 a SETTLED dial and not an absent one: the frame lines say the
      // skeleton's own reader broke a tie, so this rig really carries the thing
      // the rollup must not call a disagreement
      tiedBlock.some((line) => line.includes('broke the tie')) &&
      // the mirror, so neither rig can pass on the other's signal
      splitDispute !== '',
    disputeLine(tiedBlock) !== ''
      ? 'the tie was rolled up as a disagreement: "' + disputeLine(tiedBlock).trim() + '"'
      : !tiedBlock.some((line) => line.includes('broke the tie'))
        ? 'VACUOUS: no frame line on this rig says a tie was broken, so it is not the settled dial this case ' +
            'claims to be reading'
        : splitDispute === ''
          ? 'the mirror is down: the parent-90° rig prints no disputed-dial line either, so this rig\'s silence ' +
              'distinguishes nothing'
          : 'the parent-45° rig\'s frame lines say the skeleton\'s own reader broke the tie and its rollup carries ' +
              'no disputed-dial line, while the parent-90° rig\'s carries one. A tie is settled, not disputed',
    'a tie and a disagreement differ by whether there are two beliefs in conflict. DW32 keeps them apart on the ' +
      'stats line, and without this the rollup would be free to conflate them',
  );

  say(
    'DW37_THE_BETWEEN_KEYS_SCAN_LINE_IS_PRINTED_AND_CARRIES_THE_GATES_OWN_FIGURE',
    // 🚨 Red-first on a defect this issue's run FOUND rather than one it
    // planted. The rollup's identity joins animation to slider with a NUL; the
    // span filter joined with a space and compared the two, so `spans` was
    // empty on every rig and this line printed nowhere.
    scanLine(splitBlock) !== '' &&
      scanLine(agreedBlock) !== '' &&
      scanLine(tiedBlock) !== '' &&
      // the figure is the gate's own, so the report and the gate cannot say
      // different numbers about the same scan
      scanLine(splitBlock).includes(Number(splitGate.stats.deformSpansScanned) + ' span(s) between consecutive keys') &&
      scanLine(agreedBlock).includes(Number(agreedGate.stats.deformSpansScanned) + ' span(s) between consecutive keys') &&
      Number(splitGate.stats.deformSpansScanned) > 0,
    [
      ['parent-90°', splitBlock],
      ['agreed', agreedBlock],
      ['tie', tiedBlock],
    ].some(([, block]) => scanLine(block as string[]) === '')
      ? 'the scan line is MISSING on [' +
          [
            ['parent-90°', splitBlock],
            ['agreed', agreedBlock],
            ['tie', tiedBlock],
          ]
            .filter(([, block]) => scanLine(block as string[]) === '')
            .map(([tag]) => tag)
            .join(', ') + '], so on those rigs "the scan ran and found nothing" is indistinguishable from "the ' +
          'scan never ran"'
      : !scanLine(splitBlock).includes(Number(splitGate.stats.deformSpansScanned) + ' span(s) between consecutive keys')
        ? 'the line and the gate disagree about the same scan: the gate counted ' +
            Number(splitGate.stats.deformSpansScanned) + ' span(s) and the line says "' +
            scanLine(splitBlock).trim() + '"'
        : 'all three dial rigs print the scan line, and the parent-90° one reports ' +
            Number(splitGate.stats.deformSpansScanned) +
            ' span(s) — the figure its own gate puts on deformSpansScanned. Until the rollup identity was derived ' +
            'in one place this line printed on no rig at all',
    'issue #403 added this line so "the scan ran and found nothing" could not be read as "the scan never ran". A ' +
      'filter that matched nothing turned it back into the second, on every rig, with a green gate — and the ' +
      'transcript in docs/AUTHORING.md went on quoting it, because docs/ is outside GT01–GT06',
  );

  // --- the skin the timeline is keyed on, WORN for the pose (issue #583) ----
  //
  // Every pose above this line is taken on a skeleton wearing nothing, which is
  // `Skeleton.skin === null` and resolves every slot through `defaultSkin`
  // alone. Move a deformed mesh into a named skin — which the format not only
  // allows but keys the timeline on, `skin / slot / attachment` — and the slot
  // resolved to no attachment at all, so `A39` went PASS → SKIP and the sentence
  // it printed blamed the rig for what the measurement was doing.
  const DRESSED_SKIN = 'suit';
  /** Inside the closed form's own fold angle, so the winding survives. */
  const DRESSED_ANGLE = 12;
  const bareBuild = buildTurnRig(turnRow(DRESSED_ANGLE));
  const dressedBuild = buildTurnRig(turnRow(DRESSED_ANGLE), { meshSkin: DRESSED_SKIN });
  const bare = gateTurn(bareBuild);
  const dressed = gateTurn(dressedBuild);
  const bareBlock = turnDeformBlock(bareBuild);
  const dressedBlock = turnDeformBlock(dressedBuild);
  // ⭐ The comparison, and why it is against another BUILD rather than against a
  // table written here: "A39 passed" is a verdict a measurement of nothing also
  // produces, and the figures are what say something was measured. The two rigs
  // differ in one thing — which skin the mesh sits in — so every printed figure
  // has to be identical and exactly one token is allowed to move: the skin in
  // the `skin/slot/attachment` triple each `DEFORM` line opens with.
  const undressed = dressedBlock.map((line) => line.replaceAll(`${DRESSED_SKIN}/head/head`, 'default/head/head'));
  const namesTheSkin = dressedBlock.filter((line) => line.includes(`${DRESSED_SKIN}/head/head`)).length;
  const blockDrift = undressed
    .map((line, i) => (line === bareBlock[i] ? null : `line ${i}: dressed "${line.trim()}" vs bare "${(bareBlock[i] ?? '(missing)').trim()}"`))
    .filter((row): row is string => row !== null);
  const dressedProbes = [
    ...firstFew(
      dressed.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 200)}`),
      'failure(s)',
    ),
    ...(dressed.passed.includes(A39) ? [] : [`${A39} is not in the dressed build's passed list, so it did NOT run`]),
    ...(bare.passed.includes(A39) ? [] : [`${A39} did not run on the BARE build either, so this pair compares nothing`]),
    ...(namesTheSkin > 0
      ? []
      : [`no DEFORM line names "${DRESSED_SKIN}/head/head", so the normalisation below replaced nothing and the two blocks are equal for the wrong reason`]),
    ...(undressed.length === bareBlock.length
      ? []
      : [`the dressed block prints ${undressed.length} line(s) and the bare one ${bareBlock.length}`]),
    ...firstFew(blockDrift, 'differing line(s)'),
    ...(Number(dressed.stats.deformKeysMeasured) > 0
      ? []
      : [`deformKeysMeasured reads ${dressed.stats.deformKeysMeasured} on the dressed build — nothing was measured`]),
    ...(Number(dressed.stats.deformKeysMeasured) === Number(bare.stats.deformKeysMeasured)
      ? []
      : [`deformKeysMeasured reads ${dressed.stats.deformKeysMeasured} dressed and ${bare.stats.deformKeysMeasured} bare`]),
    ...(dressed.stats.deformKeysNotDrawn === undefined
      ? []
      : [`deformKeysNotDrawn reads ${dressed.stats.deformKeysNotDrawn} on the dressed build, so the pose still fails to show the mesh`]),
  ];
  const dressedHeld = dressedProbes.length === 0;
  say(
    'DW74_A_MESH_MOVED_INTO_A_NAMED_SKIN_IS_MEASURED_IN_IT_AND_READS_WHAT_THE_DEFAULT_SKIN_DOES',
    dressedHeld,
    probeDetail(
      dressedHeld,
      dressedProbes,
      `the same ${DRESSED_ANGLE}° turn built twice — mesh in the default skin, and mesh in a named skin "${DRESSED_SKIN}" ` +
        `with the deform timeline keyed on it. ${A39} PASSES both, ${dressed.stats.deformKeysMeasured} key(s) ` +
        `measured each, and the ${dressedBlock.length} line(s) of the DEFORM block are identical once the ` +
        `${namesTheSkin} triple(s) naming the skin are read back to "default" — every area, stretch, moved and ` +
        'winding figure to the last digit',
      (n) => `${n} probe(s) held against the dressed build:`,
    ),
    'the pose wore no skin, so a mesh an author had moved into one resolved to nothing and the whole rig came back ' +
      'unmeasured — a SKIP that reads as "your rig cannot be gated" when what it meant was "this instrument got ' +
      'dressed wrong". Equality against the default-skin build is the only form that catches a pose which shows ' +
      'the mesh and then measures it in some other frame',
  );

  // --- and the SKIP it must not turn into a pass ----------------------------
  //
  // 🚨 Wearing the skin is not a licence to gate a key nothing draws. The mesh
  // is in "suit", the pose wears "suit", and the slot's setup attachment is a
  // region — so the runtime applies no deform to it at any time and the 40°
  // fold below is never on screen. That is still a SKIP, and the sentence now
  // says which dress the verdict was taken in, which is the half #583 added:
  // "the slot shows nothing" and "the slot shows nothing in the skin this mesh
  // lives in" are different claims and only the second is measurable.
  //
  // ⚠️ The literal shape the card asked for — an attachment in NO skin — is not
  // reachable through the parser: `SkeletonJson` resolves a deform timeline's
  // attachment out of a skin before it can build the timeline, so a timeline
  // whose attachment no skin holds cannot be loaded. This is its reachable
  // equivalent: in a skin, and nothing in the rig ever shows it.
  const hiddenBuild = buildTurnRig(turnRow(40), {
    meshSkin: DRESSED_SKIN,
    swapTo: 'away',
    slots: [{ name: 'head', bone: 'head', attachment: 'away' }],
  });
  const hidden = gateTurn(hiddenBuild);
  const hiddenReason = hidden.skipped.find((s) => s.assertion === A39)?.reason ?? '';
  const hiddenProbes = [
    ...firstFew(
      hidden.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 200)}`),
      'failure(s)',
    ),
    ...(hidden.passed.includes(A39)
      ? [`${A39} PASSED on a rig whose every key draws nothing — wearing the skin turned a SKIP into a vacuous pass`]
      : []),
    ...(hiddenReason === '' ? [`${A39} reported neither a pass nor a SKIP with a reason`] : []),
    ...(/shows attachment "away"/.test(hiddenReason)
      ? []
      : [`the SKIP reason does not name the attachment the slot really shows: "${hiddenReason}"`]),
    ...(hiddenReason.includes(`with skin "${DRESSED_SKIN}" worn`)
      ? []
      : [`the SKIP reason does not say which skin the pose wore, so it reads as a verdict on the rig: "${hiddenReason}"`]),
  ];
  const hiddenHeld = hiddenProbes.length === 0;
  say(
    'DW75_A_KEY_NOTHING_EVER_SHOWS_STILL_SKIPS_AND_THE_REASON_NAMES_THE_SKIN_THE_POSE_WORE',
    hiddenHeld,
    probeDetail(
      hiddenHeld,
      hiddenProbes,
      `a 40° fold on a mesh in skin "${DRESSED_SKIN}" whose slot shows a region instead at every time: ${A39} ` +
        `reports SKIP, not a pass — "${hiddenReason.slice(0, 190)}…" — and the sentence carries both the ` +
        'attachment the slot really shows and the skin the pose was taken in',
      (n) => `${n} probe(s) held against the hidden build:`,
    ),
    'the repair sets a skin before every pose, and the failure mode of a repair like that is that it greens ' +
      'everything: an assertion whose every key was passed over has measured nothing, and folding that into the ' +
      'pass count is how a gate comes to look kept while checking nothing (the rule DW10 holds for a slot faded ' +
      'to zero). The skin clause is the other half — a reader who cannot see the rig has to be told which dress ' +
      'the "nothing is drawn" was measured in, or the sentence is a guess about the rig',
  );

  // --- what the skin switches OFF, which is the half the card did not name --
  //
  // ⭐ `Skeleton.setSkin` does not only re-attach art. `updateCache`
  // (`Skeleton.js:142-187`) leaves a `skinRequired` bone inactive and a
  // `skinRequired` constraint out of the update cache under every skin that does
  // not list them — so a slider dressed into the same skin as the mesh was
  // switched OFF for every pose this file took, and failed in two different
  // silences depending on how its property reads:
  //
  //  - `local: false` reads through the world transform, which an inactive bone
  //    never updates, so `planDial` found no responding field, returned null,
  //    and the animation was reported as **"played on a track"** — an animation
  //    a slider is the only way into;
  //  - `local: true` reads straight off the bone's pose, so the plan survived,
  //    but the constraint itself was out of the cache and `SliderPose.time`
  //    never left 0 — every key came back **"at a time no dial selects"**.
  //
  // Both spellings are built here, because a repair that fixed one and not the
  // other would look identical from the outside.
  const SKINNED_DIALS: ReadonlyArray<{ tag: string; slider: Record<string, unknown> }> = [
    {
      tag: 'local',
      slider: {
        name: 'dial',
        animation: 'turn',
        bone: 'knob',
        property: 'rotate',
        from: DIAL_FROM,
        to: DIAL_TO,
        scale: DIAL_SCALE,
        local: true,
        additive: true,
      },
    },
    {
      tag: 'world',
      slider: {
        name: 'dial',
        animation: 'turn',
        bone: 'knob',
        property: 'x',
        from: 0,
        to: 0,
        scale: 1,
        local: false,
        additive: true,
      },
    },
  ];
  const skinnedProbes: string[] = [];
  const skinnedSaid: string[] = [];
  for (const { tag, slider } of SKINNED_DIALS) {
    const build = buildTurnRig(turnRow(DRESSED_ANGLE), {
      meshSkin: DRESSED_SKIN,
      skinRequiredDials: true,
      sliders: [slider],
    });
    const gate = gateTurn(build);
    const survey = surveyDeformKeys(skeletonDataFromText(build.result.skeletonText, build.result.atlasText));
    const offTheTrack = survey.keys.filter((k) => k.reach.kind !== 'slider' || k.reach.slider !== 'dial');
    const unreached = survey.keys.filter((k) => k.dial?.unreachable === true);
    // The runtime's own answer, not the survey's belief about it: `applied` is
    // read off `SliderPose.time` after the drive, so a key whose animation was
    // applied somewhere else says so here.
    const landed = survey.keys.filter((k) => Math.abs((k.dial?.applied ?? Number.NaN) - k.time) <= 1e-6);
    skinnedProbes.push(
      ...firstFew(
        gate.failures.map((f) => `${tag}: ${f.assertion}: ${f.detail.slice(0, 160)}`),
        'failure(s)',
      ),
      ...(gate.passed.includes(A39) ? [] : [`${tag}: ${A39} is not in the passed list, so it did NOT run`]),
      ...(survey.keys.length > 0 ? [] : [`${tag}: the survey measured no key at all`]),
      ...(offTheTrack.length === 0
        ? []
        : [
            `${tag}: ${offTheTrack.length} of ${survey.keys.length} key(s) were reached as ` +
              `${offTheTrack.map((k) => `${k.reach.kind}/${k.reach.slider ?? '(none)'}`).join(', ')} and not through the slider`,
          ]),
      ...(unreached.length === 0
        ? []
        : [`${tag}: ${unreached.length} of ${survey.keys.length} key(s) sit at a time no dial value selects`]),
      ...(landed.length === survey.keys.length
        ? []
        : [
            `${tag}: the runtime applied the animation at ` +
              `[${survey.keys.map((k) => k.dial?.applied.toFixed(6) ?? '?').join(', ')}]s for keys at ` +
              `[${survey.keys.map((k) => k.time.toFixed(6)).join(', ')}]s`,
          ]),
    );
    skinnedSaid.push(`${tag}: ${survey.keys.length} key(s), all through slider "dial", all landing on their own time`);
  }
  const skinnedHeld = skinnedProbes.length === 0;
  say(
    'DW76_A_SKIN_REQUIRED_SLIDER_REACHES_ITS_OWN_ANIMATIONS_KEYS_ONCE_THE_POSE_WEARS_THE_SKIN',
    skinnedHeld,
    probeDetail(
      skinnedHeld,
      skinnedProbes,
      `a slider and its driving bone both declared \`"skin": true\` and activated by "${DRESSED_SKIN}", the skin ` +
        `the deformed mesh lives in — ${skinnedSaid.join('; ')}. Undressed, the world spelling was reported as ` +
        '"played on a track" and every key of the local one as sitting at a time no dial selects',
      (n) => `${n} probe(s) held across the two dial spellings:`,
    ),
    'this is the half of `Skeleton.setSkin` that is not about art. A rig spec may put a bone or a constraint in a ' +
      'skin, `updateCache` switches them off under any other, and the survey planned and drove its dials on a ' +
      'skeleton wearing none — so the frame a key was posed in was decided by an instrument the rig had switched ' +
      'off. Neither silence names a skin in its own message, which is why neither was found by reading one',
  );

  // -- a deform key on a PATH attachment (issue #696) ------------------------
  //
  // ⭐ The other kind of vertex array, and it belongs in THIS suite because of
  // what it has none of: a path is knots and handles, there is no triangle in
  // it, and A39's whole subject is a winding. So the five cases below are the
  // two halves of that — what the run does to the curve, and what the
  // assertion is allowed to say about a target it cannot measure.
  //
  // The geometry is `PATH_RIG`'s own straight track, which `PS01`–`PS05`
  // already measure undeformed, so every figure here is a whole number: nine
  // control points at x = −30…210 on y = 0, two curves of 90, and a rider the
  // constraint puts at 25 % of the arc.
  const pathDirs = writeProbeRig(PATH_RIG);
  const pathPoints = PATH_TRACK.vertexCount;
  /** The `move` animation, carrying one deform timeline on the track. */
  const pathDeformMotion = (keys: Array<Record<string, unknown>>): Record<string, unknown> =>
    pathMotion({ duration: 1, loop: false, tracks: [], deform: [{ slot: 'track', attachment: 'track', keys }] });
  /** Every control point of a slot's path, in world, with the deform applied. */
  const pathWorld = (skeleton: Skeleton, slotName: string): Array<[number, number]> => {
    const slot = skeleton.slots.find((s) => s.data.name === slotName)!;
    const attachment = slot.appliedPose.attachment;
    if (!(attachment instanceof PathAttachment)) throw new Error(`slot "${slotName}" shows no path`);
    const world = new Array<number>(attachment.worldVerticesLength).fill(0);
    attachment.computeWorldVertices(skeleton, slot, 0, attachment.worldVerticesLength, world, 0, 2);
    const out: Array<[number, number]> = [];
    for (let i = 0; i < world.length; i += 2) out.push([world[i], world[i + 1]]);
    return out;
  };
  const riderAt = (data: SkeletonData, sample: number): [number, number] => {
    const pose = poseAtSample(data, 'move', 4, sample).bones.find((b) => b.data.name === 'rider')!.appliedPose;
    return [pose.worldX, pose.worldY];
  };
  // ⚠️ A tolerance and not equality, and the reason is in the numbers this
  // prints: the parser holds the deform array in a `Float32Array`, so a control
  // point that comes back as −30.000000928 is the format's storage and not a
  // wrong pair. 1e-3 is three orders above that noise and four below the 40 the
  // key moves.
  const PATH_NEAR = 1e-3;
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= PATH_NEAR;

  // --- the lift: every control point moved by the same pair -----------------
  //
  // A translation, because it is the one deformation whose answer needs no
  // arithmetic from this file: the curve is the setup curve moved by (0, 40), so
  // every control point and the rider on it move by exactly that and nothing
  // else can be mistaken for a pass.
  const PATH_LIFT = 40;
  const liftRun = Array.from({ length: pathPoints }, () => [0, PATH_LIFT]).flat();
  const liftMotion = pathDeformMotion([{ t: 0 }, { t: 1, vertices: liftRun }]);
  const liftGate = gateProbe(pathDirs, liftMotion, 'rig-play');
  const liftBuilt = compile({
    rigPath: pathDirs.rigPath,
    motionPath: join(pathDirs.dir, 'probe.motion.json'),
    outDir: pathDirs.outDir,
    imagesDir: pathDirs.dir,
  });
  const liftEmitted = (
    JSON.parse(liftBuilt.skeletonText) as {
      animations: Record<string, { attachments?: Record<string, Record<string, Record<string, { deform: Array<Record<string, unknown>> }>>> }>;
    }
  ).animations.move.attachments?.default?.track?.track?.deform;
  const liftRunEmitted = liftEmitted?.[1]?.vertices as number[] | undefined;
  const liftData = timelinePosable(pathDirs, liftMotion).data;
  const liftSetup = pathWorld(poseAtSample(liftData, 'move', 4, 0), 'track');
  const liftPosed = pathWorld(poseAtSample(liftData, 'move', 4, 4), 'track');
  const liftMoved = liftPosed.filter(([x, y], i) => near(y, liftSetup[i][1] + PATH_LIFT) && near(x, liftSetup[i][0]));
  const dw77Probes = [
    ...firstFew(
      liftGate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 200)}`),
      'gate failure(s)',
    ),
    ...(liftEmitted === undefined ? ['the emitted skeleton carries no `attachments.default.track.track.deform` at all'] : []),
    ...(liftEmitted?.length === 2 ? [] : [`the emitted timeline has ${String(liftEmitted?.length)} key(s) rather than 2`]),
    ...(liftRunEmitted?.length === pathPoints * 2
      ? []
      : [
          `the emitted run is ${String(liftRunEmitted?.length)} number(s) long and the path's ${pathPoints} ` +
            `control points make a ${pathPoints * 2}-long deform array`,
        ]),
    ...(liftSetup.every(([, y]) => near(y, 0)) ? [] : ['the setup frame is already off the axis the track was written on']),
    ...(liftMoved.length === pathPoints
      ? []
      : [
          `${liftMoved.length} of ${pathPoints} control point(s) landed at the setup point plus (0, ${PATH_LIFT}); ` +
            `the posed frame reads [${liftPosed.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(' ')}]`,
        ]),
  ];
  const dw77Held = dw77Probes.length === 0;
  say(
    'DW77_A_DEFORM_KEY_ON_A_PATH_EMITS_ITS_RUN_AND_POSES_THE_CONTROL_POINTS_WHERE_THE_KEY_SAYS',
    dw77Held,
    probeDetail(
      dw77Held,
      dw77Probes,
      `${liftGate.passed.length} assertion(s) green; the emitted timeline is ${JSON.stringify(liftEmitted)}, and ` +
        `posed through spine-core at the key's own time all ${pathPoints} control points sit at their setup x and ` +
        `y = ${PATH_LIFT} (${liftPosed.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(' ')})`,
    ),
    'a path attachment was the one type with a vertex array that rigc refused to key, on the reading that a ' +
      'deformed path invalidates the `lengths` it carries. The refusal is gone and this is what replaces it: the ' +
      'run reaches the file and the runtime puts the curve where the run says',
  );

  // --- the run that does not fit -------------------------------------------
  //
  // Both directions, because the interesting one is the direction that must NOT
  // be refused: a deform key is a sparse edit, so a run SHORTER than the array
  // is the idiom (the editor trims leading zeros off one, AUTHORING §4.11), and
  // only a run that ends past the end is the silent defect.
  const pathRefusal = (keys: Array<Record<string, unknown>>): string | null => {
    const motionPath = join(pathDirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(pathDeformMotion(keys), null, 2)}\n`);
    try {
      compile({ rigPath: pathDirs.rigPath, motionPath, outDir: pathDirs.outDir, imagesDir: pathDirs.dir });
      return null;
    } catch (err) {
      return (err as Error).message;
    }
  };
  const overrun = pathRefusal([{ t: 0 }, { t: 1, vertices: [...liftRun, 0, 0] }]);
  const sparse = pathRefusal([{ t: 0 }, { t: 1, fromVertex: 2, vertices: [0, PATH_LIFT, 0, PATH_LIFT] }]);
  const dw78Probes = [
    ...(overrun === null ? ['a run one pair longer than the deform array compiled'] : []),
    ...(overrun?.includes(`is ${liftRun.length + 2} long`) ?? false ? [] : ['the refusal does not say how long the run is']),
    ...(overrun?.includes(`deform array is ${pathPoints * 2} long (${pathPoints} vertices)`) ?? false
      ? []
      : [`the refusal does not name the array's ${pathPoints * 2} numbers and the path's ${pathPoints} control points`]),
    ...(sparse === null ? [] : [`a two-control-point run was refused as well: ${sparse}`]),
  ];
  const dw78Held = dw78Probes.length === 0;
  say(
    'DW78_A_RUN_PAST_THE_END_OF_A_PATHS_CONTROL_POINTS_IS_REFUSED_WITH_BOTH_COUNTS',
    dw78Held,
    probeDetail(
      dw78Held,
      dw78Probes,
      `a ${liftRun.length + 2}-long run into an array of ${pathPoints * 2}: ` +
        `${overrun?.split(': ').slice(1).join(': ')}; and a two-control-point run at \`fromVertex: 2\` compiles`,
    ),
    'the quiet one: `Utils.arrayCopy` into a `Float32Array` drops everything past the end without a word, so a ' +
      'path keyed as if it had more control points than it has deforms part of the curve correctly. The same bound ' +
      'a mesh has, stated in the units a path author counts in',
  );

  // --- what A39 may say about a target with no triangles --------------------
  const a39Skip = liftGate.skipped.find((s) => s.assertion === A39);
  const dw79Probes = [
    ...(liftGate.passed.includes(A39) ? [`${A39} PASSED on a target it cannot measure`] : []),
    ...(a39Skip === undefined ? [`${A39} neither passed nor skipped; it did not report at all`] : []),
    ...((a39Skip?.reason ?? '').includes('"track"') ? [] : ['the SKIP does not name the slot the timeline is on']),
    ...((a39Skip?.reason ?? '').includes('no triangles') ? [] : ['the SKIP does not say why there is nothing to measure']),
  ];
  const dw79Held = dw79Probes.length === 0;
  say(
    'DW79_A39_SKIPS_BY_NAME_ON_A_PATH_TARGET_BECAUSE_A_PATH_HAS_NO_WINDING',
    dw79Held,
    probeDetail(dw79Held, dw79Probes, `SKIP: ${a39Skip?.reason ?? '(nothing)'}`),
    'an assertion with nothing to measure reports SKIP and never a pass — and a path is the case that makes the ' +
      'rule visible, because it is a deform target that is keyed on purpose and still has no winding to keep',
  );

  // --- the positive control: the mesh beside it ----------------------------
  //
  // Both verdicts on one rig, because the risk is a silent one: the survey
  // passes over the path, and the thing that must not happen is the mesh being
  // passed over with it. A green run proves the timeline is tolerated; only the
  // FOLD proves the mesh is still being measured.
  const pathKeys = [{ t: 0 }, { t: 1, vertices: liftRun }];
  const mixedSafe = gateTurn(buildTurnRig(turnRow(12), { pathDeform: pathKeys }));
  const mixedFolded = gateTurn(buildTurnRig(turnRow(FOLDED_TURN), { pathDeform: pathKeys }));
  const mixedHits = mixedFolded.failures.filter((f) => f.assertion === A39);
  const mixedDetail = mixedHits[0]?.detail ?? '';
  const dw80Probes = [
    ...firstFew(
      mixedSafe.failures.map((f) => `inside the fold angle: ${f.assertion}: ${f.detail.slice(0, 160)}`),
      'failure(s) on the safe build',
    ),
    ...(mixedSafe.passed.includes(A39) ? [] : [`${A39} did not run on the safe build`]),
    ...(mixedHits.length === 1 ? [] : [`${A39} refused ${mixedHits.length} key(s) on the folded build rather than one`]),
    ...(/8 of 32 triangle\(s\) reverse winding/.test(mixedDetail)
      ? []
      : [`the folded build's message does not report 8 of 32 triangles reversing: ${mixedDetail || 'it said nothing'}`]),
    ...(/deform head\/head key 1/.test(mixedDetail) ? [] : ['the refusal does not name the MESH slot and key']),
  ];
  const dw80Held = dw80Probes.length === 0;
  say(
    'DW80_A_PATH_TIMELINE_BESIDE_A_MESH_ONE_COSTS_THE_MESH_NONE_OF_ITS_MEASUREMENT',
    dw80Held,
    probeDetail(
      dw80Held,
      dw80Probes,
      `one animation deforming both a 5x5 grid and a ${pathPoints}-point path: at 12° the build is green with ` +
        `${A39} PASSED, and at ${FOLDED_TURN}° the same pair is refused — ${mixedDetail.slice(0, 200)}`,
    ),
    'the survey drops a timeline whose attachment carries no triangles and goes on to the next one, so the way ' +
      'this could have gone wrong is not a wrong number but a mesh that stopped being looked at. No rig in this ' +
      'tree keyed both kinds until this one',
  );

  // --- the constraint that reads the curve ---------------------------------
  //
  // ⭐ And the `lengths` question, which is why the refusal this replaces stood
  // for as long as it did. `PathConstraint.computeWorldPositions` re-measures
  // the curve from the posed world vertices under `constantSpeed: true` — the
  // parser's default — and reads the attachment's own `lengths` under `false`.
  // A deform moves the vertices and cannot move `lengths`, which is a field of
  // the attachment and has nowhere per key to live, so the second spelling
  // traverses a curve it no longer has. That is the format's behaviour and
  // every runtime shares it; AUTHORING §4.11 states it rather than refusing it.
  const liftRider = { setup: riderAt(liftData, 0), posed: riderAt(liftData, 4) };
  // The stretch: the far half pushed out, which is the one edit that CHANGES the
  // arc length — a translation cannot tell the two traversals apart.
  const STRETCH = 90;
  const stretchFrom = 10;
  const stretchRun = Array.from({ length: (pathPoints * 2 - stretchFrom) / 2 }, () => [STRETCH, 0]).flat();
  const stretchKeys = [{ t: 0 }, { t: 1, offset: stretchFrom, vertices: stretchRun }];
  const stretchAt = (constantSpeed: boolean | undefined): [number, number] => {
    const dirs = writeProbeRig({
      ...PATH_RIG,
      skins: {
        ...PATH_RIG.skins,
        default: {
          attachments: {
            ...PATH_RIG.skins.default.attachments,
            track: { track: { ...PATH_TRACK, ...(constantSpeed === undefined ? {} : { constantSpeed }) } },
          },
        },
      },
    });
    return riderAt(timelinePosable(dirs, pathDeformMotion(stretchKeys)).data, 4);
  };
  const stretchDefault = stretchAt(undefined);
  const stretchStale = stretchAt(false);
  // Derived here, off the fixture's own geometry and nothing measured: the track
  // is straight and its knots are every third point, so its arc length is the
  // distance between the first knot and the last. The stretch moves the far knot
  // and both its handles out by `STRETCH` along the same line, which adds
  // exactly that much. The constraint's `position` is a percentage of whichever
  // total the traversal believes in.
  const knotX = (knot: number): number => PATH_TRACK.vertices[2 * (3 * knot + 1)];
  const setupLength = knotX(PATH_TRACK.vertexCount / 3 - 1) - knotX(0);
  const stretchedLength = setupLength + STRETCH;
  const onTheCurve = PATH_RIDE_CONSTRAINT.position * stretchedLength;
  const onTheSetupLengths = PATH_RIDE_CONSTRAINT.position * setupLength;
  const dw81Probes = [
    ...(near(liftRider.setup[0], onTheSetupLengths) && near(liftRider.setup[1], 0)
      ? []
      : [`undeformed, the rider is at (${liftRider.setup.map((n) => n.toFixed(4)).join(', ')}) and not at (${onTheSetupLengths}, 0)`]),
    ...(near(liftRider.posed[0], onTheSetupLengths) && near(liftRider.posed[1], PATH_LIFT)
      ? []
      : [
          `with every control point lifted by ${PATH_LIFT} the rider is at ` +
            `(${liftRider.posed.map((n) => n.toFixed(4)).join(', ')}) and not at (${onTheSetupLengths}, ${PATH_LIFT})`,
        ]),
    ...(near(stretchDefault[0], onTheCurve)
      ? []
      : [
          `with the far half pushed out to a ${stretchedLength}-long curve the rider is at x=` +
            `${stretchDefault[0].toFixed(4)}, and ${PATH_RIDE_CONSTRAINT.position} of that curve is ${onTheCurve}`,
        ]),
    ...(near(stretchStale[0], onTheSetupLengths)
      ? []
      : [
          `under \`constantSpeed: false\` the same stretch puts the rider at x=${stretchStale[0].toFixed(4)}, and ` +
            `${PATH_RIDE_CONSTRAINT.position} of the SETUP ${setupLength} the emitted \`lengths\` records is ` +
            `${onTheSetupLengths}`,
        ]),
  ];
  const dw81Held = dw81Probes.length === 0;
  say(
    'DW81_THE_CONSTRAINT_FOLLOWS_THE_DEFORMED_CURVE_AND_CONSTANT_SPEED_FALSE_READS_THE_SETUP_LENGTHS',
    dw81Held,
    probeDetail(
      dw81Held,
      dw81Probes,
      `lifted by ${PATH_LIFT}: the rider goes from (${liftRider.setup.map((n) => n.toFixed(3)).join(', ')}) to ` +
        `(${liftRider.posed.map((n) => n.toFixed(3)).join(', ')}), which is the deformed curve and not the setup one. ` +
        `Stretched to ${stretchedLength}: x=${stretchDefault[0].toFixed(3)} where the re-measuring traversal puts ` +
        `${PATH_RIDE_CONSTRAINT.position} of it, and x=${stretchStale[0].toFixed(3)} under \`constantSpeed: false\`, ` +
        `where ${PATH_RIDE_CONSTRAINT.position} of the setup ${setupLength} is`,
    ),
    'the refusal this replaces named the `lengths` array as its reason, so the reason is measured rather than ' +
      'taken on trust: the field is read by one spelling of one flag, it is the setup measurement in every export ' +
      'any tool writes because the format has nowhere else to put one, and the default traversal never reads it',
  );

  return bad;
}

export { runDeformWindingSuite };
