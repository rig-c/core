import { diffSkeletons, movedAgnosticMeasures, movedMeasures, movedReportedMeasures } from '../../../src/diff.ts';
import { probeDetail, reportCase } from '../../support/report.ts';
import { type DiffFixture } from './mutants.ts';

type DiffSection = import('../../../src/diff.ts').DiffSection;
type DiffReport = import('../../../src/diff.ts').DiffReport;
type DiffAnimationPair = import('../../../src/diff.ts').DiffAnimationPair;
/** How many name-agnostic measures the two always-split sections carry between them. */
const DIFF_AGNOSTIC_MEASURES = 9;
/**
 * How many `animations` carries, when something has paired the two sides' shots.
 *
 * ⚠️ A second constant rather than a bigger first one, because this block is
 * CONDITIONAL where the other two are not (issue #720): it is emitted only where
 * `--as` pairs the animations or each side has exactly one. Folding the two
 * figures into one would make the sum reachable two ways — nine plus six on a
 * one-shot fixture, and fifteen on a two-shot fixture whose block wrongly
 * appeared — and a control cannot tell those apart from a total.
 */
const DIFF_ANIMATION_AGNOSTIC_MEASURES = 6;
/**
 * How many `(reported)` measures the report carries in total — the section
 * blocks and the `skeleton` header block together.
 *
 * ⚠️ One figure over both, not one each. The header's two measures (issue #578)
 * are reported for the same reason the others are and are reached through the
 * same `movedReportedMeasures`, so a second constant would be a second place to
 * forget, and a block that stopped being emitted is exactly what this number is
 * here to catch. It went from 5 to 6 with `attachments.runtime_name` (issue #796).
 */
const DIFF_REPORTED_MEASURES = 6;

/** The four identity controls, over one fixture. Returns the failure count. */
export function runDiffIdentityControls(label: string, text: string): number {
  let bad = 0;
  const reference: Record<string, unknown> = JSON.parse(text);

  // Positive control. `diff X X` has to be 1.000 on every measure, or every
  // number below it is being read against a baseline that is not zero.
  const identity = diffSkeletons(JSON.parse(text), reference);
  const drift = movedMeasures(identity);
  if (drift.length === 0) {
    const measures = identity.sections.reduce((n, sec) => n + sec.measures.length, 0);
    console.log(`  PASS  CONTROL_DIFF_OF_A_FILE_WITH_ITSELF_IS_ONE [${label}]  (${measures} measures, all 1.000)`);
  } else {
    bad++;
    console.log(`  FAIL  CONTROL_DIFF_OF_A_FILE_WITH_ITSELF_IS_ONE [${label}]: [${drift.join(', ')}] are below 1.000`);
  }

  // Second positive control, for the half the one above cannot see: the
  // name-agnostic reports have to exist and have to be 1.000 on identity too. A
  // section that quietly stopped emitting one would still pass the control
  // above, because a report with no measures has nothing below 1.000 in it.
  // ⚠️ What is expected here is read off the FIXTURE and not stated per label
  // (issue #720). `animations` carries a name-agnostic block only where
  // something pairs the two sides' shots, and on an identity comparison that is
  // a file with exactly one animation in it — which `6-arcs-pro` is and
  // `3-timing-and-spacing-ess` is not. A figure written per label would say the
  // same thing twice and stop being true the day either fixture changed; this
  // asks the file.
  const shots = Object.keys((reference.animations ?? {}) as Record<string, unknown>).length;
  const pairs = shots === 1;
  const wantSections = pairs ? ['bones', 'slots', 'animations'] : ['bones', 'slots'];
  const wantMeasures = DIFF_AGNOSTIC_MEASURES + (pairs ? DIFF_ANIMATION_AGNOSTIC_MEASURES : 0);
  const split = identity.sections.filter((s) => s.nameAgnostic !== undefined);
  const agnosticDrift = movedAgnosticMeasures(identity);
  const agnosticCount = split.reduce((n, s) => n + (s.nameAgnostic?.measures.length ?? 0), 0);
  const sectionsFound = split.map((s) => s.name);
  if (
    sectionsFound.join(', ') === wantSections.join(', ') &&
    agnosticCount === wantMeasures &&
    agnosticDrift.length === 0
  ) {
    console.log(
      `  PASS  CONTROL_NAME_AGNOSTIC_REPORTS_EXIST_AND_ARE_ONE [${label}]  (${sectionsFound.join(', ')}; ${agnosticCount} measures, all 1.000; ${shots} animation(s) in the fixture)`,
    );
  } else {
    bad++;
    console.log(
      `  FAIL  CONTROL_NAME_AGNOSTIC_REPORTS_EXIST_AND_ARE_ONE [${label}]: sections [${sectionsFound.join(', ')}] ` +
        `carrying ${agnosticCount} measure(s); below 1.000: [${agnosticDrift.join(', ')}]  ` +
        `(want: ${wantSections.join(' and ')}, ${wantMeasures} measures, none below 1.000 — the fixture has ` +
        `${shots} animation(s), so the paired \`animations\` block ${pairs ? 'is' : 'is not'} among them)`,
    );
  }

  // Third, for the block that gates nothing and would therefore break nothing
  // else if it vanished. Same argument as the control above it, one layer out:
  // `movedReportedMeasures` on a report that emits no reported block at all is
  // the empty list, which is indistinguishable from a block that is all 1.000.
  // So the COUNT is asserted as well as the drift.
  // ⭐ The `skeleton` header block is counted here rather than beside this, for
  // the reason the count exists at all: it reports and never gates, it is
  // reached through the same `movedReportedMeasures`, and a second tally would
  // be a second place for one to go missing from (issue #578).
  const reportedSections = identity.sections.filter((s) => s.reported !== undefined);
  const reportedDrift = movedReportedMeasures(identity);
  const reportedCount =
    reportedSections.reduce((n, s) => n + (s.reported?.measures.length ?? 0), 0) + identity.header.measures.length;
  const reportedBlocks = [...reportedSections.map((s) => s.name), 'skeleton (header)'];
  const noMean = reportedSections.every((s) => !('ratio' in (s.reported ?? {}))) && !('ratio' in identity.header);
  if (reportedCount === DIFF_REPORTED_MEASURES && reportedDrift.length === 0 && noMean) {
    console.log(
      `  PASS  CONTROL_REPORTED_MEASURES_EXIST_ARE_ONE_AND_CARRY_NO_MEAN [${label}]  ` +
        `(${reportedBlocks.join(', ')}; ${reportedCount} measures, all 1.000, no mean over them)`,
    );
  } else {
    bad++;
    console.log(
      `  FAIL  CONTROL_REPORTED_MEASURES_EXIST_ARE_ONE_AND_CARRY_NO_MEAN [${label}]: blocks ` +
        `[${reportedBlocks.join(', ')}] carrying ${reportedCount} measure(s); below 1.000: ` +
        `[${reportedDrift.join(', ')}]; a mean over them: ${!noMean}  (want: ${DIFF_REPORTED_MEASURES} measures, ` +
        'none below 1.000, and no mean anywhere)',
    );
  }

  // Fourth, the half every control above it is blind to: `diff X X` on a file
  // that declares NO stage (issue #578). `bounds_present` has to read 1/1 there
  // and not `0/0` — two sides that both say "none" have agreed about something,
  // and scoring that as vacuous would put the one shape this measure was built
  // for back into the silence it came out of. `bounds_box` is the one that is
  // rightly vacuous, because there are no two boxes.
  const barePair = [JSON.parse(text), JSON.parse(text)] as Array<Record<string, unknown>>;
  for (const one of barePair) {
    const bare = one.skeleton as Record<string, unknown>;
    for (const k of ['x', 'y', 'width', 'height']) delete bare[k];
  }
  const bareReport = diffSkeletons(barePair[0], barePair[1]);
  const bareDrift = movedMeasures(bareReport);
  const bareReported = movedReportedMeasures(bareReport);
  const present = bareReport.header.measures.find((m) => m.id === 'skeleton.bounds_present');
  const box = bareReport.header.measures.find((m) => m.id === 'skeleton.bounds_box');
  if (
    bareDrift.length === 0 &&
    bareReported.length === 0 &&
    present !== undefined &&
    present.total === 1 &&
    box !== undefined &&
    box.total === 0
  ) {
    console.log(
      `  PASS  CONTROL_A_STAGE_LESS_FILE_AGAINST_ITSELF_IS_ONE_AND_ITS_AGREEMENT_IS_NOT_VACUOUS [${label}]  ` +
        `(bounds_present ${present.matched}/${present.total}, bounds_box ${box.matched}/${box.total} — ${box.note ?? 'no note'})`,
    );
  } else {
    bad++;
    console.log(
      `  FAIL  CONTROL_A_STAGE_LESS_FILE_AGAINST_ITSELF_IS_ONE_AND_ITS_AGREEMENT_IS_NOT_VACUOUS [${label}]: ` +
        `below 1.000: [${[...bareDrift, ...bareReported].join(', ')}]; bounds_present ` +
        `${present ? `${present.matched}/${present.total}` : 'absent'}, bounds_box ${box ? `${box.matched}/${box.total}` : 'absent'}  ` +
        '(want: nothing below 1.000, bounds_present counted 1/1 rather than 0/0, and bounds_box vacuous at 0/0)',
    );
  }
  return bad;
}

/**
 * The four controls over the animation PAIRING, run once rather than per
 * fixture (issue #720).
 *
 * They sit in the identity phase because that is what they are: a renamed copy
 * of a real export is the same rig under another vocabulary, so the
 * name-agnostic figures have to come back 1.000 exactly as `diff X X` does, and
 * the name-matched ones have to come back 0. What makes them a separate
 * function is that each needs a fixture with a PARTICULAR number of animations
 * — one to pair by position, two to pair with `--as` and two to have nothing
 * pair them — so running them under both labels would run two of the three
 * against a fixture that cannot state their question.
 *
 * ⭐ The third is the one that decides whether this feature is a measurement or
 * a flatterer. Pairing two against two by position would make it read 1.000
 * here, which is why the block is absent instead — and the crossed `--as` in
 * the second shows the same thing from the other side: pair the shots wrongly
 * and the figures fall, so the block is reading the pairing it was given rather
 * than agreeing with itself.
 */
export function runDiffPairingControls(texts: Record<DiffFixture, string>): number {
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  /** The fixture with every animation renamed, and the names it had. */
  const renamedShots = (text: string): { skeleton: Record<string, unknown>; was: string[]; now: string[] } => {
    const skeleton = JSON.parse(text) as Record<string, unknown>;
    const animations = (skeleton.animations ?? {}) as Record<string, unknown>;
    const was = Object.keys(animations);
    const now = was.map((_, i) => `shot0${i + 1}`);
    skeleton.animations = Object.fromEntries(was.map((name, i) => [now[i], animations[name]]));
    return { skeleton, was, now };
  };
  const animationsOf = (report: DiffReport): DiffSection =>
    report.sections.find((s) => s.name === 'animations') ?? { name: 'animations', ratio: 0, measures: [] };
  const ratioOf = (section: DiffSection, id: string): number | null =>
    section.measures.find((m) => m.id === id)?.ratio ?? null;

  // --- one animation each side: paired by position, with no flag at all -----
  {
    const one = renamedShots(texts.mesh);
    const report = diffSkeletons(one.skeleton, JSON.parse(texts.mesh));
    const section = animationsOf(report);
    const agnostic = section.nameAgnostic;
    const names = ratioOf(section, 'animations.names');
    const matchedZero = section.measures.filter((m) => m.ratio === 0).map((m) => m.id);
    const probes = [
      ...(one.was.length === 1 ? [] : [`the fixture has ${one.was.length} animation(s), so nothing here pairs by position`]),
      ...(agnostic === undefined ? ['the `animations` section carries no name-agnostic block at all'] : []),
      ...(agnostic === undefined
        ? []
        : agnostic.measures.filter((m) => m.ratio < 1).map((m) => `${m.id} reads ${m.ratio.toFixed(3)} (${m.matched}/${m.total})`)),
      ...(agnostic?.measures.length === DIFF_ANIMATION_AGNOSTIC_MEASURES
        ? []
        : [`the block carries ${agnostic?.measures.length ?? 0} measure(s) where ${DIFF_ANIMATION_AGNOSTIC_MEASURES} is the block`]),
      ...(names === 0 ? [] : [`\`animations.names\` reads ${names === null ? 'nothing' : names.toFixed(3)} where a renamed copy must read 0`]),
      ...(agnostic?.pairedBy === undefined ? ['the block says nothing about how it paired the two sides'] : []),
    ];
    const held = probes.length === 0;
    say(
      'CONTROL_A_RENAMED_COPY_OF_A_REAL_EXPORT_PAIRS_BY_POSITION_AND_READS_ONE_WITH_ITS_NAMES_AT_ZERO',
      held,
      probeDetail(
        held,
        probes,
        `6-arcs-pro with ${JSON.stringify(one.was)} renamed to ${JSON.stringify(one.now)}: the name-agnostic block ` +
          `reads ${agnostic?.ratio.toFixed(3) ?? 'nothing'} over its ${agnostic?.measures.length ?? 0} measures ` +
          `(${agnostic?.pairedBy ?? 'no pairing stated'}) while \`animations.names\` reads 0.000 and ` +
          `${matchedZero.length} name-matched measure(s) sit at zero beside it: ${matchedZero.join(', ')}`,
        (count) => `${count} thing(s) this control requires did not hold:`,
      ),
      'a candidate authored from a brief that withholds the animation name scored 0.000 on every animation measure ' +
        'but `count` — on a shot it had got right — so the instrument, not the rig, was what could not be passed ' +
        '(issue #720)',
    );
  }

  // --- two each side: the flag is honoured, and pairing them wrongly costs --
  {
    const two = renamedShots(texts.default);
    const reference = JSON.parse(texts.default) as Record<string, unknown>;
    const asPairs = (pairs: DiffAnimationPair[]): DiffSection =>
      animationsOf(diffSkeletons(two.skeleton, reference, { animationPairs: pairs }));
    const straight = asPairs(two.now.map((now, i) => ({ candidate: now, reference: two.was[i] })));
    // The same two shots paired the other way round. It is a control on the
    // INPUT, in `BD04`'s sense one instrument over: a flag that was read and
    // then ignored would leave the straight pairing green and prove nothing.
    const crossed = asPairs(two.now.map((now, i) => ({ candidate: now, reference: two.was[two.was.length - 1 - i] })));
    const drifted = crossed.nameAgnostic?.measures.filter((m) => m.ratio < 1).map((m) => m.id) ?? [];
    const probes = [
      ...(two.was.length === 2 ? [] : [`the fixture has ${two.was.length} animation(s) where this control needs two`]),
      ...(straight.nameAgnostic === undefined ? ['the straight pairing produced no name-agnostic block'] : []),
      ...(straight.nameAgnostic?.measures ?? [])
        .filter((m) => m.ratio < 1)
        .map((m) => `the straight pairing reads ${m.id} at ${m.ratio.toFixed(3)} where the two shots are the same data`),
      ...(crossed.nameAgnostic === undefined ? ['the crossed pairing produced no name-agnostic block'] : []),
      ...(drifted.length > 0
        ? []
        : ['the crossed pairing reads 1.000 on every measure, so the block is not reading the pairing it was given']),
      ...(straight.ratio === crossed.ratio
        ? []
        : ['the two pairings moved the NAME-MATCHED figure, which no pairing may touch']),
    ];
    const held = probes.length === 0;
    say(
      'CONTROL_AN_ANIMATION_PAIRING_IS_HONOURED_AND_THE_SAME_SHOTS_PAIRED_THE_OTHER_WAY_ROUND_ARE_NOT',
      held,
      probeDetail(
        held,
        probes,
        `3-timing-and-spacing-ess with ${JSON.stringify(two.was)} renamed to ${JSON.stringify(two.now)}: paired ` +
          `straight the block reads ${straight.nameAgnostic?.ratio.toFixed(3) ?? 'nothing'} over ` +
          `${straight.nameAgnostic?.measures.length ?? 0} measures (${straight.nameAgnostic?.pairedBy ?? 'none'}); ` +
          `paired the other way round it reads ${crossed.nameAgnostic?.ratio.toFixed(3) ?? 'nothing'} and ` +
          `${drifted.length} measure(s) fall: ${drifted.join(', ')}. The name-matched figure is ` +
          `${straight.ratio.toFixed(3)} either way`,
        (count) => `${count} thing(s) this control requires did not hold:`,
      ),
      'a pairing is an input — two skeletons cannot derive which of their shots are the same shot — and an input ' +
        'that is quietly ignored leaves every other case on this page green',
    );
  }

  // --- two each side and nothing pairing them: no block, not a vacuous one --
  {
    const two = renamedShots(texts.default);
    const report = diffSkeletons(two.skeleton, JSON.parse(texts.default));
    const section = animationsOf(report);
    const agnosticElsewhere = report.sections.filter((s) => s.nameAgnostic !== undefined).map((s) => s.name);
    const probes = [
      ...(two.was.length === 2 ? [] : [`the fixture has ${two.was.length} animation(s) where this control needs two`]),
      ...(section.nameAgnostic === undefined
        ? []
        : [
            `the \`animations\` section carries a name-agnostic block reading ` +
              `${section.nameAgnostic.ratio.toFixed(3)} (${section.nameAgnostic.pairedBy ?? 'no pairing stated'}) on ` +
              'two shots nothing paired — which is a figure invented out of declaration order',
          ]),
      ...(agnosticElsewhere.join(', ') === 'bones, slots'
        ? []
        : [`the sections carrying a name-agnostic block are [${agnosticElsewhere.join(', ')}] and not [bones, slots]`]),
    ];
    const held = probes.length === 0;
    say(
      'CONTROL_TWO_SHOTS_WITH_NOTHING_TO_PAIR_THEM_GET_NO_BLOCK_RATHER_THAN_A_VACUOUS_ONE',
      held,
      probeDetail(
        held,
        probes,
        `3-timing-and-spacing-ess renamed to ${JSON.stringify(two.now)} against itself, with no pairing stated: the ` +
          `sections carrying a name-agnostic block are [${agnosticElsewhere.join(', ')}], and \`animations\` is not ` +
          'among them — two against two has several readings, and the block says so by having none',
        (count) => `${count} thing(s) this control requires did not hold:`,
      ),
      'the cheap way to make the control above green is to pair by declaration order whatever the rosters are, ' +
        'which would score a candidate that declares its two shots in the other order 0.000 across the block and ' +
        'call that a measurement',
    );
  }

  // --- the written report, under the naming the header contract states ------
  //
  // ⚠️ The prefix is derived from the section's own name rather than typed, for
  // the reason the contract gives it: `<section>.agnostic.*` is a rule about
  // every such block and not a spelling for this one.
  {
    const one = renamedShots(texts.mesh);
    const report = diffSkeletons(one.skeleton, JSON.parse(texts.mesh));
    const written = JSON.parse(JSON.stringify({ candidatePath: 'a', referencePath: 'b', ...report })) as DiffReport;
    const unpaired = diffSkeletons(one.skeleton, JSON.parse(texts.mesh), {
      animationPairs: [{ candidate: 'no such shot', reference: 'no such shot either' }],
    });
    const section = animationsOf(written);
    const misnamed = (section.nameAgnostic?.measures ?? [])
      .filter((m) => !m.id.startsWith(`${section.name}.agnostic.`))
      .map((m) => m.id);
    const nameMatchedMoved = JSON.stringify(section.measures) !== JSON.stringify(animationsOf(unpaired).measures);
    const probes = [
      ...(section.nameAgnostic === undefined ? ['the written report carries no name-agnostic block for `animations`'] : []),
      ...misnamed.map((id) => `${id} is not under \`${section.name}.agnostic.\``),
      ...(section.nameAgnostic?.pairedBy === undefined ? ['`pairedBy` did not survive being written out'] : []),
      ...(nameMatchedMoved ? ['the name-matched measures differ between a paired report and an unpaired one'] : []),
      ...(animationsOf(unpaired).nameAgnostic === undefined
        ? []
        : ['a pairing naming no animation on either side still produced a block'] ),
    ];
    const held = probes.length === 0;
    say(
      'CONTROL_THE_WRITTEN_REPORT_CARRIES_THE_PAIRED_BLOCK_UNDER_THE_NAMING_THE_CONTRACT_STATES',
      held,
      probeDetail(
        held,
        probes,
        `\`--json\` carries ${section.nameAgnostic?.measures.length ?? 0} measure(s), every id under ` +
          `\`${section.name}.agnostic.\` (${(section.nameAgnostic?.measures ?? []).map((m) => m.id.slice(`${section.name}.agnostic.`.length)).join(', ')}), ` +
          `with \`pairedBy\` "${section.nameAgnostic?.pairedBy ?? ''}" beside them; the name-matched measures are ` +
          'the same list a report with no pairing writes, and a pairing naming no animation on either side ' +
          'produces no block at all',
        (count) => `${count} thing(s) this control requires did not hold:`,
      ),
      'a spread once quietly overwrote the file paths in this very report (CLAUDE.md, *Verification*), so what a ' +
        'block is called in the JSON is asserted here rather than read off the console table',
    );
  }
  return bad;
}
