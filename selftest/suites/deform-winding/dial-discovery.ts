import {
  buildTurnRig,
  turnRow,
  gateTurn,
  turnDeformBlock,
  type TurnBuild,
} from '../../support/weighted-turn-probes.ts';
import { surveyDeformKeys, skeletonDataFromText, unreachableWhy } from '../../../src/deformmeasure.ts';
import { A39 } from '../../support/mesh-geometry-probes.ts';
import { firstFew, probeDetail } from '../../support/report.ts';
import { type Say } from './fold-controls.ts';
import { type sliderFrames } from './slider-frames.ts';

export function dialDiscovery(say: Say, sliderCases: ReturnType<typeof sliderFrames>) {
  const { drivenSurvey, wrappedSurvey } = sliderCases;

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

  return {
    splitGate,
    splitSurvey,
    responsesIn,
    splitFigures,
    tiedLabel,
    axisBuildAt,
    AXIS_SCALE,
    tiedGate,
    LIMIT_FROM,
    LIMIT_SCALE,
    DRIVE_LIMIT,
    splitBlock,
    tiedBlock,
  };
}
