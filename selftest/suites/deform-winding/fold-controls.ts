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
} from '../../support/weighted-turn-probes.ts';
import { A39 } from '../../support/mesh-geometry-probes.ts';
import { probeDetail } from '../../support/report.ts';

/** Does A39 fire on a turn of this many degrees? Used by the bisection below. */
function foldsAt(degrees: number): boolean {
  return gateTurn(buildTurnRig(turnRow(degrees))).failures.some((f) => f.assertion === A39);
}

export type Say = (name: string, ok: boolean, detail: string, why: string) => void;

export function foldControls(say: Say) {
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

  return { fadeOverTheFold, fold, FOLDED_TURN };
}
