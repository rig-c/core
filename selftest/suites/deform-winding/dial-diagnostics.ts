import { validate } from '../../support/supplier-journal.ts';
import { probeDetail, firstFew } from '../../support/report.ts';
import { gateTurn } from '../../support/weighted-turn-probes.ts';
import { surveyDeformKeys, skeletonDataFromText } from '../../../src/deformmeasure.ts';
import { type Say } from './fold-controls.ts';
import { type dialDiscovery } from './dial-discovery.ts';

export function dialDiagnostics(say: Say, discovery: ReturnType<typeof dialDiscovery>) {
  const {
    splitGate,
    splitSurvey,
    responsesIn,
    splitFigures,
    tiedLabel,
    axisBuildAt,
    AXIS_SCALE,
    tiedGate,
  } = discovery;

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

  return { dialStats, reachesIn, outsideIn, splitLine, splitOutside, agreedBuild, agreedGate };
}
