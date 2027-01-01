import { validationBoundaries } from './validation-boundaries.ts';
import { ATLAS_EDIT_TWIN } from '../../support/atlas-fixture-probes.ts';
import {
  gateProbeAtlas,
  doubleFirstAtlasPageSize,
  stretchFirstAtlasPageSize,
} from '../../support/atlas-page-probes.ts';
import { docDropSlot } from '../../support/document-timeline-probes.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import { gateProbeArtifacts } from '../../support/probe-build.ts';
import type { ProbeDirs } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import type { validate } from '../../support/supplier-journal.ts';
import {
  assertionsBehindTheRoundTrip,
  validateSourceWithBodies,
  subjectQuantifiedAssertions,
} from '../../support/validator-source-probes.ts';
import { parseAtlasText } from '../../../src/atlas.ts';
import {
  reportLines,
  SKIP_NO_POSE,
  ASSERTION_NAMES,
  SKIP_NO_SKELETON,
  SKIP_NO_ATLAS,
  SKIP_NO_REGION_ATTACHMENT,
  SKIP_NO_MESH_ATTACHMENT,
  SKIP_NO_ANIMATION,
  SKIP_NO_TIMELINE,
  SKIP_NO_PHYSICS_CONSTRAINT,
  SKIP_NO_ATLAS_PAGE,
  SKIP_NO_ATLAS_REGION,
  SKIP_NO_ATTACHMENT_REGION_JOIN,
  SKIP_NO_DECLARED_DURATION,
  SKIP_NO_TWO_COLOR_TINT,
} from '../../../src/validate.ts';
import type { StaticRigCaseReporter } from './static-pose.ts';

const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';

/**
 * Remove the atlas's first page block — a page header and the region on it.
 *
 * Structural, and deliberately not "the region called X": a block is the run of
 * lines up to the first blank one, which is the format's own separator, so this
 * says nothing about what the probe rig happens to be called. The skeleton still
 * names an attachment for the region that left, which is what makes the loader
 * throw.
 *
 * ⚠️ A whole block rather than the region line alone, and that is not tidiness:
 * `A07_ATLAS_TEXT_SHAPE` refuses a page block with no region in it, so stripping
 * just the region would put a second, unrelated failure in the report and the
 * cases below would no longer be about the round trip.
 */
function dropFirstAtlasPage(atlasText: string): string {
  const lines = atlasText.replace(/\n$/, '').split('\n');
  let end = 0;
  while (end < lines.length && lines[end].trim() !== '') end++;
  return `${lines.slice(end + 1).join('\n')}\n`;
}

/** Every verdict row `reportLines` printed, by kind, counted as the reader counts them. */
function verdictRows(report: ReturnType<typeof validate>): {
  pass: number;
  skip: number;
  prof: number;
  failedAssertions: number;
  summary: string | undefined;
} {
  const lines = reportLines(report);
  const failed = new Set<string>();
  for (const line of lines) {
    const row = /^ {2}FAIL {2}(A\d\d_[A-Z0-9_]+):/.exec(line);
    if (row) failed.add(row[1]);
  }
  return {
    pass: lines.filter((line) => line.startsWith('  PASS  ')).length,
    skip: lines.filter((line) => line.startsWith('  SKIP  ')).length,
    prof: lines.filter((line) => line.startsWith('  PROF  ')).length,
    failedAssertions: failed.size,
    summary: lines.find((line) => / assertions: /.test(line)),
  };
}

function rowOf(report: ReturnType<typeof validate>, name: string): string[] {
  const where: string[] = [];
  if (report.passed.includes(name)) where.push('PASS');
  if (report.failures.some((f) => f.assertion === name)) where.push('FAIL');
  if (report.skipped.some((s) => s.assertion === name)) where.push('SKIP');
  if (report.profileSkipped.some((p) => p.assertion === name)) where.push('PROF');
  return where;
}

function runRoundTripReportCases(dirs: ProbeDirs, say: StaticRigCaseReporter): void {
  validationBoundaries(say);
  // --- S09-S11: the report when the round trip throws (issue #568) ----------
  //
  // S01 and S04 check individual skips. S09–S11 check the full report after
  // its round trip throws. At 39850b2, a missing atlas page left verdicts for
  // 13 of 42 assertions and profile exclusions for nine. Two of the seven
  // passes depended on the atlas that had failed to load.
  //
  // ⚠️ The profile is `rig-play` deliberately. Under `spine` fourteen of the
  // rules are excluded before their bodies run, so a vacuous pass among them is
  // invisible — which is how two of the four atlas guards went unnoticed.
  const behind = assertionsBehindTheRoundTrip(validateSourceWithBodies(ROOT));
  const torn = gateProbeAtlas(dirs, STATIC_MOTION, dropFirstAtlasPage, 'rig-play', ATLAS_EDIT_TWIN);
  const tornProbes = [
    ...(behind.length === 0
      ? ['the roster read off `src/validate/checks.ts` is EMPTY, so this case measured nothing at all']
      : []),
    ...ASSERTION_NAMES.flatMap((name) => {
      const where = rowOf(torn, name);
      if (where.length === 1) return [];
      return [`${name} has ${where.length === 0 ? 'no row at all' : `${where.length} rows (${where.join(', ')})`}`];
    }),
    ...behind.filter((name) => torn.passed.includes(name)).map((name) => `${name} reports PASS behind a parse that threw`),
  ];
  const tornHeld = tornProbes.length === 0;
  say(
    'S09_A_THROWN_ROUND_TRIP_LEAVES_EVERY_ASSERTION_A_ROW_AND_NONE_OF_THEM_A_PASS',
    tornHeld,
    probeDetail(
      tornHeld,
      tornProbes,
      `A00 ${torn.failures.some((f) => f.assertion === 'A00_ROUNDTRIP_PARSE') ? 'failed' : 'did NOT fail'} and all ` +
        `${ASSERTION_NAMES.length} assertions carry exactly one row; none of the ${behind.length} behind the round ` +
        'trip passed',
      (count) => `${count} assertion(s) the report cannot account for:`,
    ),
    'a `return` inside `check()` leaves the failure and skip counts untouched, which is how that function decides ' +
      'an assertion passed — so a guard written as a bare return reports green over data nothing read, and a rule ' +
      'never reached at all reports nothing and reads as fine',
  );

  // The half that says the missing row was hiding something, rather than merely
  // being missing. Same `size:` defect in both runs; the only difference is
  // whether the loader got far enough to have an opinion.
  const sized = gateProbeAtlas(dirs, STATIC_MOTION, doubleFirstAtlasPageSize, 'rig-play', ATLAS_EDIT_TWIN);
  const sizedAndTorn = gateProbeAtlas(
    dirs,
    STATIC_MOTION,
    (text) => dropFirstAtlasPage(doubleFirstAtlasPageSize(text)),
    'rig-play',
    ATLAS_EDIT_TWIN,
  );
  const refusedWhenRead = sized.failures.find((f) => f.assertion === A06);
  const coveredUp = sizedAndTorn.passed.includes(A06);
  say(
    'S10_A06_DOES_NOT_PASS_A_PAGE_SIZE_IT_REFUSES_WHEN_THE_PARSE_SUCCEEDS',
    refusedWhenRead !== undefined && !coveredUp,
    refusedWhenRead === undefined
      ? `the control half did not fire: A06 was ${rowOf(sized, A06).join(', ') || 'in no list'} on a page whose ` +
        'declared size is twice its PNG, so the case below proves nothing'
      : `with the atlas readable A06 refuses it — ${refusedWhenRead.detail} — and with the same atlas missing a ` +
        `page it reports ${rowOf(sizedAndTorn, A06).join(', ')}`,
    'the reason a vacuous pass is worse than a missing row: this is one candidate and one defect, and the verdict ' +
      'that is printed depends on whether an unrelated rule failed first',
  );

  // Clause (c) of the same issue, and the positive control for both above: the
  // figures the summary states are the rows a reader can count, on a candidate
  // whose round trip is fine and on one whose is not.
  const whole = gateProbeAtlas(dirs, STATIC_MOTION, (text) => text, 'rig-play');
  const summaryProbes = [torn, whole].flatMap((report) => {
    const rows = verdictRows(report);
    const label = report.failures.length === 0 ? 'the intact candidate' : 'the torn candidate';
    const stated = / {2}\.\. {4}(\d+) assertions: (\d+) measured \((\d+) passed, (\d+) failed\), (\d+) skipped, (\d+) not in profile/.exec(
      rows.summary ?? '',
    );
    if (stated === null) return [`${label}: no summary line in the report — found ${JSON.stringify(rows.summary)}`];
    const [, total, measured, pass, fail, skips, prof] = stated.map(Number);
    const out: string[] = [];
    if (pass !== rows.pass) out.push(`${label}: the summary says ${pass} passed and the report prints ${rows.pass} PASS rows`);
    if (fail !== rows.failedAssertions) {
      out.push(`${label}: the summary says ${fail} failed and ${rows.failedAssertions} assertion(s) carry a FAIL row`);
    }
    if (skips !== rows.skip) out.push(`${label}: the summary says ${skips} skipped and the report prints ${rows.skip} SKIP rows`);
    if (prof !== rows.prof) out.push(`${label}: the summary says ${prof} out of profile and the report prints ${rows.prof} PROF rows`);
    if (measured !== rows.pass + rows.failedAssertions) {
      out.push(`${label}: the summary calls ${measured} measured, and ${rows.pass} + ${rows.failedAssertions} rows were`);
    }
    if (total !== ASSERTION_NAMES.length) {
      out.push(`${label}: the summary totals ${total} and the registry holds ${ASSERTION_NAMES.length}`);
    }
    const parseSkips = report.skipped.filter((s) => s.reason === SKIP_NO_SKELETON || s.reason === SKIP_NO_ATLAS).length;
    if (report.failures.length === 0 && parseSkips > 0) {
      out.push(`${label}: ${parseSkips} assertion(s) skipped for a round trip that succeeded`);
    }
    if (report.failures.length > 0 && parseSkips === 0) {
      out.push(`${label}: the round trip threw and no assertion says it was denied the result`);
    }
    return out;
  });
  const summaryHeld = summaryProbes.length === 0;
  say(
    'S11_THE_SUMMARY_FIGURES_ARE_THE_ROWS_THE_REPORT_PRINTED',
    summaryHeld,
    probeDetail(
      summaryHeld,
      summaryProbes,
      `both reports reconcile: the torn one states ${verdictRows(torn).summary?.trim()}, and the intact one ` +
        `${verdictRows(whole).summary?.trim()} with no assertion denied a result`,
      (count) => `${count} figure(s) the rows contradict:`,
    ),
    'a summary is the one line a reader trusts without counting, so a figure in it that no row produces is worth ' +
      'less than no figure at all — and the count that matters here is of ASSERTIONS, while `fail()` is called once ' +
      'per finding and prints a row each time',
  );
}

function runMissingSubjectCases(dirs: ProbeDirs, say: StaticRigCaseReporter): void {
  // --- S48-S50: the loop that ran zero times (issue #580) -------------------
  //
  // 🚨 S09-S11 above ask what the report says when the ROUND TRIP produced
  // nothing. These three ask it one ring further in, of a round trip that
  // succeeded and handed every rule a perfectly good skeleton with nothing in it
  // to measure. `check()` records a pass when a body runs to its end without a
  // `fail()` or a `skip()`, so a body whose main construct is a loop over an
  // EMPTY list passes having looked at nothing — measured on `main` before this
  // change, on the fixture below: 15 of the 42 assertions reported PASS over a
  // subject the artifact does not carry, while their siblings over the same
  // shape (`A31`, `A33`, `A36`, `A37`) reported SKIP.
  //
  // ⚠️ The profile is `rig-play` for S09's reason: under `spine` the archetype
  // and renderer rules are excluded before their bodies run, and four of the
  // rules these cases are about (`A13`, `A19`, `A24`, `A26`) live there.
  //
  // The controls compare verdict rows. The empty atlas gives A07 no page to
  // read (#608), and removing the declared slot makes A26 fail.
  const NO_SUBJECT = {
    // One declared slot, taken back out of the EMITTED skeleton below, so that
    // the artifact carries no slot at all — and #575 is why it takes an edit to
    // the emitted file to get there. `compile` used to drop a slot no skin
    // filled and now emits every declared one, so no rig compiles to a
    // slot-less artifact any more; the state is reachable only where the
    // skeleton handed to `validate` is not the one that rig produced (a foreign
    // export gated against a rig spec, artifacts re-gated from disk). Declaring
    // `slots: []` instead would not reach it either: `compile.ts` writes
    // `slotOrder: null` when the rig declares none, so `A26` skips one guard
    // earlier on *the rig declares no table* — a different sentence, and not the
    // one these cases are about. Both halves measured.
    slots: [{ name: 'block', bone: 'block' }],
    skins: { default: {} },
    // Two invariants with no subject under them, so the two archetype rules
    // whose subject can vanish are reached at all: `A13`'s triangle-budget-only
    // branch and `A24`'s stroke. Without these the rig declares nothing and both
    // skip one clause earlier, for a reason that is not what these cases measure.
    invariants: { meshTriangles: 8, axisBone: 'block' },
  };
  const SUBJECT_BEARING = {
    ...STATIC_MOTION,
    animations: {
      hold: {
        duration: 0.5,
        loop: false,
        tracks: [{ slot: 'block', property: 'rgba', keys: [{ t: 0, v: [1, 1, 1, 1] }, { t: 0.5, v: [1, 1, 1, 1] }] }],
      },
    },
    physics: { cowlick: { bone: 'block', y: 0.375, inertia: 0.5, strength: 100, damping: 0.85, mass: 1, mix: 1 } },
  };
  // Removing the slots key gives A26 an empty emitted roster against a
  // declared slot table, so the completeness clause still reports a failure.
  // Removing the bones also leaves A10 with neither a setup pose nor animation
  // to inspect (#902). The parser accepts the empty bone list.
  const bare = gateProbeArtifacts(
    writeProbeRig(NO_SUBJECT),
    STATIC_MOTION,
    (skeleton) => {
      delete skeleton.slots;
      skeleton.bones = [];
    },
    'rig-play',
    // A26 fires on it (issue #1025, cut 4c-4): the document with no slot and no bone — every one the rig fills is none.
    { forge: (doc) => {
      for (const slot of doc.slots as Array<{ name: string }>) docDropSlot(doc, slot.name);
      doc.bones = [];
    } },
  );
  const borne = gateProbe(dirs, SUBJECT_BEARING, 'rig-play');
  const quantified = subjectQuantifiedAssertions(validateSourceWithBodies(ROOT));
  /** The reasons a SKIP gives when the SUBJECT is what was missing (#580). */
  const subjectReasons = new Set([
    SKIP_NO_REGION_ATTACHMENT,
    SKIP_NO_MESH_ATTACHMENT,
    SKIP_NO_ANIMATION,
    SKIP_NO_POSE,
    SKIP_NO_TIMELINE,
    SKIP_NO_PHYSICS_CONSTRAINT,
    SKIP_NO_ATLAS_PAGE,
    SKIP_NO_ATLAS_REGION,
    SKIP_NO_ATTACHMENT_REGION_JOIN,
    SKIP_NO_DECLARED_DURATION,
    SKIP_NO_TWO_COLOR_TINT,
  ]);
  const measuredIn = (report: ReturnType<typeof validate>, name: string): boolean =>
    report.passed.includes(name) || report.failures.some((f) => f.assertion === name);

  const vacuousProbes = [
    ...(quantified.length === 0
      ? ['the roster read off `src/validate/checks.ts` is EMPTY, so this case measured nothing at all']
      : []),
    ...ASSERTION_NAMES.flatMap((name) => {
      const where = rowOf(bare, name);
      return where.length === 1 ? [] : [`${name} has ${where.length === 0 ? 'no row at all' : `${where.length} rows (${where.join(', ')})`}`];
    }),
    ...quantified
      .filter((name) => bare.passed.includes(name))
      .map((name) => `${name} quantifies over a subject and reports PASS on an artifact that carries none of it`),
  ];
  const vacuousHeld = vacuousProbes.length === 0;
  say(
    'S48_A_LOOP_THAT_RAN_ZERO_TIMES_IS_A_SKIP_AND_NOT_A_PASS',
    vacuousHeld,
    probeDetail(
      vacuousHeld,
      vacuousProbes,
      `none of the ${quantified.length} assertion(s) that quantify over a subject passed on an artifact that ` +
        `carries no attachment, animation, constraint, slot or bone; the ${bare.passed.length} that did pass are the ` +
        `rules whose finding is a count of zero (${bare.passed.join(', ')})`,
      (count) => `${count} row(s) the criterion refuses:`,
    ),
    'the roster is read off the assertion NAMES and off whether each body iterates at all, never off the skip the ' +
      'repair wrote — a roster taken from `skip(…, SKIP_NO_MESH_ATTACHMENT)` would name exactly the sites already ' +
      'repaired, so re-planting one would shrink the roster to match and this case would go green over the defect ' +
      '(#568 measured that at 24 sites against 20). Both re-plants survive it: a guard deleted outright and a ' +
      '`skip` turned back into a bare `return` each leave the loop where it is and the name unchanged',
  );

  const bornAgain = quantified.filter(
    (name) => bare.skipped.some((s) => s.assertion === name && subjectReasons.has(s.reason)) && measuredIn(borne, name),
  );
  /**
   * Which `stats` entry counts each subject — the report's own census, so that a
   * rule saying a subject is absent can be held against the number beside it.
   *
   * 🔒 This is a table of SUBJECTS and not of verdicts: it says which figure
   * answers "how many of these does the artifact carry", and nothing about what
   * any assertion should report. Two of the constants have no census entry —
   * a timeline and the attachment-to-region join are not counted anywhere — and
   * they are simply not held to one rather than being given a figure to match.
   */
  const subjectCensus: ReadonlyArray<readonly [string, string]> = [
    [SKIP_NO_REGION_ATTACHMENT, 'regionAttachments'],
    [SKIP_NO_MESH_ATTACHMENT, 'meshAttachments'],
    [SKIP_NO_ANIMATION, 'animations'],
    [SKIP_NO_POSE, 'animations'],
    [SKIP_NO_POSE, 'bones'],
    [SKIP_NO_DECLARED_DURATION, 'animations'],
    [SKIP_NO_PHYSICS_CONSTRAINT, 'physicsConstraints'],
    [SKIP_NO_ATLAS_PAGE, 'pages'],
    [SKIP_NO_ATLAS_REGION, 'regions'],
  ];
  const censusProbes = [bare, borne].flatMap((report) =>
    subjectCensus.flatMap(([reason, key]) => {
      const counted = report.stats[key];
      if (typeof counted !== 'number' || counted === 0) return [];
      return report.skipped
        .filter((s) => s.reason === reason)
        .map((s) => `${s.assertion} says ${JSON.stringify(reason)} while the same report's stats count ${counted}`);
    }),
  );
  const suppliedProbes = [
    ...(bornAgain.length === 0
      ? ['no assertion was measured on the subject-bearing rig after skipping on the bare one, so this control is vacuous']
      : []),
    ...bornAgain.filter((name) => !borne.passed.includes(name)).map((name) => `${name} is measured but does not hold on a correct rig`),
    ...censusProbes,
  ];
  const suppliedHeld = suppliedProbes.length === 0;
  say(
    'S49_THE_SAME_RULES_MEASURE_AGAIN_AS_SOON_AS_THE_SUBJECT_IS_THERE',
    suppliedHeld,
    probeDetail(
      suppliedHeld,
      suppliedProbes,
      `${bornAgain.length} rule(s) skipped for want of a subject on the bare rig and passed on the same rig with ` +
        `its two regions, its animation and its physics constraint back: ${bornAgain.join(', ')}. On neither report ` +
        `does any rule name one of the ${subjectCensus.length} counted subjects the stats beside it say is there`,
      (count) => `${count} rule(s) the supplied subject did not revive:`,
    ),
    'the other half of S48, and the one that says the skip is keyed on the subject rather than on the rig: a guard ' +
      'written against the wrong condition — on the archetype, on the profile, on the rig having declared something ' +
      "— would skip here too and would look identical above. The census clause is what sees it: the report's own " +
      'stats line counts the subject, so a rule reporting that a counted subject is absent contradicts the report it ' +
      'is printed in',
  );

  const bareRows = verdictRows(bare);
  const borneRows = verdictRows(borne);
  const stated = (rows: ReturnType<typeof verdictRows>): number | null => {
    const m = / {2}\.\. {4}\d+ assertions: (\d+) measured/.exec(rows.summary ?? '');
    return m === null ? null : Number(m[1]);
  };
  const bareMeasured = stated(bareRows);
  const borneMeasured = stated(borneRows);
  const unexplained = ASSERTION_NAMES.filter(
    (name) =>
      measuredIn(borne, name) &&
      !measuredIn(bare, name) &&
      !bare.skipped.some((s) => s.assertion === name && subjectReasons.has(s.reason)),
  );
  const arithmeticProbes = [
    ...(bareMeasured === null ? ['the bare report states no measured figure'] : []),
    ...(borneMeasured === null ? ['the subject-bearing report states no measured figure'] : []),
    ...unexplained.map(
      (name) =>
        `${name} is measured on the subject-bearing rig and not on the bare one, and its row there names no subject ` +
        `— it says ${JSON.stringify(bare.skipped.find((s) => s.assertion === name)?.reason ?? rowOf(bare, name).join(', '))}`,
    ),
    ...(bareMeasured !== null && borneMeasured !== null && borneMeasured - bareMeasured !== bornAgain.length
      ? [
          `the measured figure falls by ${borneMeasured - bareMeasured} from ${borneMeasured} to ${bareMeasured}, and ` +
            `${bornAgain.length} rule(s) name a missing subject`,
        ]
      : []),
  ];
  const arithmeticHeld = arithmeticProbes.length === 0;
  say(
    'S50_THE_MEASURED_FIGURE_FALLS_BY_EXACTLY_THE_RULES_THAT_NAME_A_MISSING_SUBJECT',
    arithmeticHeld,
    probeDetail(
      arithmeticHeld,
      arithmeticProbes,
      `${borneMeasured} measured with the subjects there and ${bareMeasured} without them, a fall of ` +
        `${(borneMeasured ?? 0) - (bareMeasured ?? 0)}, and every one of those rows is a rule whose SKIP names the ` +
        'subject it was denied — nothing else went quiet',
      (count) => `${count} figure(s) the rows contradict:`,
    ),
    'the arithmetic is what makes "converted" checkable without a list of what was converted: a rule that went ' +
      'silent for any other reason, or for a reason spelled as a string literal rather than one of the exported ' +
      'constants, is named here rather than absorbed into a total that still adds up',
  );
}

function runPageSizeCases(dirs: ProbeDirs, say: StaticRigCaseReporter): void {
  // S80–S81: what the page-size clause SAYS, and the profile it says it under
  // (issue #715).
  //
  // ⭐ The card that opened this expected the clause to move behind the profile
  // switch: `TextureAtlas` computes every region's UVs from the DECLARED size and
  // never reads the texture's own, so a page whose PNG is the declared page
  // rescaled draws correctly and is not "wrong for any consumer". The
  // measurement holds and the conclusion does not follow, for two reasons this
  // pair states: two of the three readers a wrong page grid breaks are rigc's
  // own and run under BOTH profiles, and the format already has an honest way to
  // say "coarser texels" — `scale:` — so the refusal can name a repair instead of
  // a preference. S80 is the uniform case, where that repair exists; S81 is the
  // case where it cannot, because one `scale:` line cannot state two ratios.
  //
  // Both read the probe's own atlas for the numbers they expect. The page the
  // rig emits declares exactly its PNG's size, so the ratio is the plant's
  // factor recovered from the two texts rather than a number typed here.
  let probeAtlasText = '';
  const uniform = gateProbeAtlas(
    dirs,
    STATIC_MOTION,
    (text) => {
      probeAtlasText = text;
      return doubleFirstAtlasPageSize(text);
    },
    'spine',
    ATLAS_EDIT_TWIN,
  );
  const probePage = parseAtlasText(probeAtlasText).pages[0];
  const uniformPage = parseAtlasText(doubleFirstAtlasPageSize(probeAtlasText)).pages[0];
  const uniformX = (probePage.width / uniformPage.width).toFixed(4);
  const uniformY = (probePage.height / uniformPage.height).toFixed(4);
  const uniformSaid = uniform.failures.find((f) => f.assertion === A06)?.detail ?? null;
  const honestHeader = `\`size: ${probePage.width}, ${probePage.height}\` with \`scale: ${uniformX}\``;
  const uniformProbes = [
    ...(uniformSaid === null
      ? [
          `A06 did not fire under the default profile on a page declaring ${uniformPage.width}x${uniformPage.height} ` +
            `over a ${probePage.width}x${probePage.height} file — it was ${rowOf(uniform, A06).join(', ') || 'in no list'}`,
        ]
      : []),
    ...(uniformSaid !== null && uniformSaid.includes(`${uniformX} of the declared width`) ? [] : ['the ratio on the width axis is not named']),
    ...(uniformSaid !== null && uniformSaid.includes(`${uniformY} of the declared height`) ? [] : ['the ratio on the height axis is not named']),
    ...(uniformSaid !== null && uniformSaid.includes(honestHeader) ? [] : [`the header the format provides for this page — ${honestHeader} — is not in the message`]),
    ...(uniformSaid !== null && uniformSaid.includes('cannot be declared honestly') ? ["the message offers the repair AND says there is none"] : []),
  ];
  const uniformHeld = uniformProbes.length === 0;
  say(
    'S80_A_UNIFORMLY_RESCALED_PAGE_IS_REFUSED_UNDER_THE_DEFAULT_PROFILE_AND_THE_MESSAGE_NAMES_THE_HEADER_THAT_STATES_IT',
    uniformHeld,
    probeDetail(
      uniformHeld,
      uniformProbes,
      `under --profile spine, the one that runs no renderer policy at all, a page declaring ` +
        `${uniformPage.width}x${uniformPage.height} over its ${probePage.width}x${probePage.height} file is refused ` +
        `at ${uniformX} on both axes, and the message names ${honestHeader}`,
    ),
    'the profile is the whole point of the case: `spine` asks "is this valid Spine 4.3 that any runtime plays ' +
      'correctly", and a rule that only rigc\'s own renderer cared about would have no business firing here. What ' +
      'keeps it here is that the compiler\'s own region lift reads the same declared coordinates under both ' +
      'profiles — and that the refusal can name a repair the FORMAT provides, which is what a convention cannot do',
  );

  const stretched = gateProbeAtlas(dirs, STATIC_MOTION, stretchFirstAtlasPageSize, 'spine', ATLAS_EDIT_TWIN);
  const stretchedPage = parseAtlasText(stretchFirstAtlasPageSize(probeAtlasText)).pages[0];
  const stretchedX = (probePage.width / stretchedPage.width).toFixed(4);
  const stretchedY = (probePage.height / stretchedPage.height).toFixed(4);
  const stretchedSaid = stretched.failures.find((f) => f.assertion === A06)?.detail ?? null;
  const stretchedProbes = [
    ...(stretchedSaid === null ? [`A06 was ${rowOf(stretched, A06).join(', ') || 'in no list'} on a page whose axes differ`] : []),
    ...(stretchedX === stretchedY ? [`the plant did not produce two ratios: both axes read ${stretchedX}`] : []),
    ...(stretchedSaid !== null && stretchedSaid.includes(`${stretchedX} of the declared width`) ? [] : ['the width ratio is not named']),
    ...(stretchedSaid !== null && stretchedSaid.includes(`${stretchedY} of the declared height`) ? [] : ['the height ratio is not named']),
    ...(stretchedSaid !== null && stretchedSaid.includes('cannot be declared honestly') ? [] : ['the message does not say that no `scale:` line can state this page']),
    ...(stretchedSaid !== null && stretchedSaid.includes('declare `size:') ? ['the message offers a `scale:` header for a page two ratios cannot fit in one'] : []),
  ];
  const stretchedHeld = stretchedProbes.length === 0;
  say(
    'S81_A_PAGE_WHOSE_TWO_AXES_DIFFER_NAMES_BOTH_RATIOS_AND_OFFERS_NO_HEADER',
    stretchedHeld,
    probeDetail(
      stretchedHeld,
      stretchedProbes,
      `a page declaring ${stretchedPage.width}x${stretchedPage.height} over its ${probePage.width}x${probePage.height} ` +
        `file is refused at ${stretchedX} on the width and ${stretchedY} on the height, and the message says no ` +
        '`scale:` line can state it rather than offering one',
    ),
    'the near-miss direction, and the one a message is most likely to get wrong: the repair S80 checks for is ' +
      'correct advice on a page with one ratio and WRONG advice on a page with two, because `AtlasPage.scale` is a ' +
      'single number and halving one axis of these regions would put them somewhere the file has no texels. A ' +
      'message that offered it anyway would be the validator sending an author to rewrite a pack into a second ' +
      'broken state',
  );
}

export { runRoundTripReportCases, runMissingSubjectCases, runPageSizeCases };
