import { ATLAS_EDIT_TWIN, packWithFirstPageReplaced } from '../support/atlas-fixture-probes.ts';
import { gateProbeAtlas, doubleFirstAtlasPageSize, stretchFirstAtlasPageSize } from '../support/atlas-page-probes.ts';
import { LINK_GEOMETRY_IS_ENCODING } from '../support/build-probes.ts';
import {
  ANIMATION_ROSTER_ONLY,
  docDropSlot,
  docSlotKeysTwin,
  docSlotTimelines,
  docKeys,
  BLANK_LINE_LAYOUT_ONLY,
} from '../support/document-timeline-probes.ts';
import { emittedBoneKeys } from '../support/emitted-bone-keys.ts';
import { floorProbes } from '../support/floor-probes.ts';
import { gateProbe } from '../support/gate-probe.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import {
  keyOrderReading,
  parserDefaultRowsHeld,
  loadedSkeletonForm,
  offByOneStep,
  readingSiteAt,
} from '../support/key-order-probes.ts';
import { type Options, ARTICULATED, optsForFixture, OVERLAY, CONTAINED } from '../support/legacy-fixtures.ts';
import { stagelessOptionsFor } from '../support/loose-packed-probes.ts';
import { gridMesh } from '../support/mesh-geometry-probes.ts';
import { compileProbe } from '../support/mesh-probe.ts';
import { buildRootIn, omissionBuilds, type OmissionBuild } from '../support/omission-builds.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { gateProbeArtifacts } from '../support/probe-build.ts';
import { refusal, type ProbeDirs } from '../support/probe-refusal.ts';
import { writeProbeRig, writeProbePng } from '../support/probe-rig.ts';
import { reportCase, probeDetail, firstFew } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { runCli } from '../support/run-cli.ts';
import { writeSeriesProbe, SERIES_COUNT, buildSeriesProbe, seriesFrame } from '../support/series-probe.ts';
import { stageFieldsOf } from '../support/skeleton-probes.ts';
import { STATIC_MOTION } from '../support/static-motion.ts';
import { validate, threadedModel, type ModelTwin } from '../support/supplier-journal.ts';
import { assertionsBehindTheRoundTrip, validateSourceWithBodies, subjectQuantifiedAssertions } from '../support/validator-source-probes.ts';
import { writeAtlasText, parseAtlasText } from '../../src/atlas.ts';
import { compile, buildAtlasText, editorNamesInOrder } from '../../src/compile.ts';
import {
  EDITOR_KEY_ORDER,
  forEachKindedObject,
  inEditorKeyOrder,
  type KeyOrderTable,
  PARSER_DEFAULTS,
  type ParserDefaultTable,
  type ParserDefault,
  withoutParserDefaults,
  parserReading,
} from '../../src/keyorder.ts';
import { framingViewport, posableFromText } from '../../src/render.ts';
import { SLOT_COLOR_CHANNELS, CHANNELS_BY_KIND } from '../../src/timelines.ts';
import type { CompileResult } from '../../src/types.ts';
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
  SKIP_NO_LINKED_MESH,
  SKIP_NO_SEPARABLE_COLOR,
} from '../../src/validate.ts';
import { Plate } from '../../tools/plate.ts';
import {
  TextureAtlas,
  Skeleton,
  AnimationState,
  AnimationStateData,
  Property,
  RGBATimeline,
  RGBTimeline,
  AlphaTimeline,
  RGBA2Timeline,
  RGB2Timeline,
} from '@esotericsoftware/spine-core';
import { writeFileSync, readFileSync, mkdirSync, mkdtempSync, readdirSync, copyFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** One attachment timeline's keys in one animation, as the document lists them (`attachments: [{ name: skin, slots: [{ name, attachments: [{ name, deform?, sequence? }] }] }]`). */
function docAttachmentKeys(doc: Record<string, unknown>, animation: string, skin: string, slot: string, attachment: string, timeline: 'deform' | 'sequence'): Array<Record<string, unknown>> {
  type DocAttachment = { name: string } & Record<string, unknown>;
  const anim = (doc.animations as Array<{ name: string; attachments: Array<{ name: string; slots: Array<{ name: string; attachments: DocAttachment[] }> }> }>).find((a) => a.name === animation);
  const found = anim?.attachments.find((k) => k.name === skin)?.slots.find((x) => x.name === slot)?.attachments.find((a) => a.name === attachment)?.[timeline];
  if (!Array.isArray(found)) throw new Error(`the document's animation "${animation}" keys no ${timeline} on ${skin}/${slot}/${attachment}`);
  return found as Array<Record<string, unknown>>;
}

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

function runStaticRigSuite(): number {
  const dirs = writeProbeRig();
  let bad = 0;
  console.log('\n── static rigs (self-contained: this suite writes its own art) ──');

  const report = gateProbe(dirs, STATIC_MOTION);
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  say(
    'CONTROL_A_RIG_WITH_NO_ANIMATIONS_IS_GREEN',
    report.failures.length === 0,
    report.failures.length === 0
      ? `${report.passed.length} assertions ran, ${report.skipped.length} skipped`
      : `[${report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'a skeleton that exists to be posed is a deliverable, not a degenerate case — ladder rung 1 ships one',
  );

  const skip = report.skipped.find((s) => s.assertion === 'A09_ANIMATION_DURATION_MATCHES_SPEC');
  say(
    'S01_A09_SKIPS_INSTEAD_OF_PASSING_VACUOUSLY',
    skip !== undefined && !report.passed.includes('A09_ANIMATION_DURATION_MATCHES_SPEC'),
    // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). Exactly one term
    // of two went unread — the pass list — and the other has a branch that
    // names it, so a list would rewrite a correct branch to repair one wrong
    // one. The reading is spelled INLINE rather than behind a bound constant,
    // so the structural sweep can see the repair. Planted with `check()`
    // recording a skipped assertion as passed as well, this printed
    // `skipped: …` — the control's own success sentence, on the one run where
    // the vacuous pass it exists to refuse was standing beside the skip.
    `${skip ? `skipped: ${skip.reason}` : 'A09 did not skip — it looked at zero animations and called that a pass'}` +
      `; A09 ${report.passed.includes('A09_ANIMATION_DURATION_MATCHES_SPEC') ? 'is ALSO in `passed`' : 'is in no pass list'}`,
    'both of A09’s loops iterate over animations; with none, "ran and held" and "never looked" are the same report',
  );

  const A09_DURATION = 'A09_ANIMATION_DURATION_MATCHES_SPEC';
  // The declared duration is read off the spec this case writes rather than
  // typed into the sentence beside it: the two `0s` that used to stand there
  // were the answer the verdict wanted, printed whatever the run found.
  const emptyAnimation = { duration: 0, loop: false, tracks: [] };
  const compared = gateProbe(dirs, { ...STATIC_MOTION, animations: { 'ready-to-animate': emptyAnimation } });
  const comparedSaid =
    compared.failures.find((f) => f.assertion === A09_DURATION)?.detail ??
    compared.skipped.find((s) => s.assertion === A09_DURATION)?.reason ??
    `it is in neither the ${compared.failures.length} failure(s) nor the skips`;
  say(
    'S02_A09_STILL_RUNS_ON_A_NAMED_EMPTY_ANIMATION',
    compared.passed.includes(A09_DURATION),
    `an animation with no tracks is still an animation, and ${emptyAnimation.duration}s declared against what the ` +
      `skeleton loads is a real comparison: A09 ` +
      `${compared.passed.includes(A09_DURATION) ? 'ran and held on it' : `did NOT — ${comparedSaid}`}`,
    'the skip must be keyed on "there is nothing to compare", not on "the durations are zero"',
  );

  // A13's other state, and it belongs in this suite because the probe rig is the
  // only one here that declares no `invariants` at all. A mesh budget is one
  // consumer's frame time, not a property of Spine, so a rig that never wrote one
  // down has nothing for the assertion to measure against — and "nothing to
  // measure" must report SKIP, never a pass.
  const policy = gateProbe(dirs, STATIC_MOTION, 'rig-play');
  const budget = policy.skipped.find((s) => s.assertion === 'A13_MESH_BUDGET');
  say(
    'S04_A13_SKIPS_WHEN_THE_RIG_DECLARED_NO_BUDGET',
    budget !== undefined && !policy.passed.includes('A13_MESH_BUDGET'),
    // ⚠️ `RD02`'s line, for `S01`'s reason and on `S01`'s plant: one unread
    // term, a correct sibling branch, and the reading spelled inline.
    `${budget ? `skipped: ${budget.reason}` : 'A13 looked at a rig with no budget and called that a pass'}` +
      `; A13 ${policy.passed.includes('A13_MESH_BUDGET') ? 'is ALSO in `passed`' : 'is in no pass list'}`,
    'the numbers used to be constants in the validator, which failed correct foreign data against one project\'s canvas',
  );

  // The mismatch branch, with the skip's precondition HALF true: the spec
  // declares nothing and the skeleton carries one anyway. A skip keyed on the
  // spec side alone would swallow this, and "the artifact grew an animation
  // nobody declared" is exactly what A09's second loop is for.
  const stray = gateProbeArtifacts(
    dirs,
    STATIC_MOTION,
    (skeleton) => {
      skeleton.animations = { stray: {} };
    },
    'spine',
    // Issue #1054: the document states its roster and its declarations as one list, so a stray animation has no twin (`ANIMATION_ROSTER_ONLY`).
    ANIMATION_ROSTER_ONLY,
  );
  say(
    'S03_A09_STILL_FAILS_ON_AN_ANIMATION_NOBODY_DECLARED',
    stray.failures.some((f) => f.assertion === 'A09_ANIMATION_DURATION_MATCHES_SPEC'),
    stray.failures.find((f) => f.assertion === 'A09_ANIMATION_DURATION_MATCHES_SPEC')?.detail ??
      'A09 accepted an animation the motion spec never declared',
    'the skip is keyed on BOTH sides being empty; one side alone must still be compared',
  );

  // A10's two clauses on a skeleton with nothing to step (issue #902). Until
  // then A10 skipped this probe whole, so the one pose a static rig shows was
  // the one pose nothing read — and `render` was the first to refuse a setup
  // posed to NaN. Now the setup clause decides the row and the stepping clause
  // says it had nothing on the stats line, since a PASS row carries no detail.
  // The plants that make the setup clause FAIL are M97–M97c in the mutant
  // table; these are the two states around them.
  const A10_NAN = 'A10_NO_NAN_AFTER_STEPPING';
  /** Where A10 stands in a report, as the rows would print it. */
  const a10Row = (r: ReturnType<typeof validate>): string =>
    [
      ...(r.passed.includes(A10_NAN) ? ['PASS'] : []),
      ...r.failures.filter((f) => f.assertion === A10_NAN).map((f) => `FAIL: ${f.detail}`),
      ...r.skipped.filter((f) => f.assertion === A10_NAN).map((f) => `SKIP: ${f.reason}`),
    ].join(', ') || 'no row at all';
  const halfRan = (r: ReturnType<typeof validate>): string[] => [
    ...(r.passed.includes(A10_NAN) ? [] : [`A10 is not in \`passed\` — ${a10Row(r)}`]),
    ...(r.stats.nanStepping === 'skipped' ? [] : [`the stats line has nanStepping=${String(r.stats.nanStepping)}, not skipped`]),
  ];
  const big = gateProbeArtifacts(dirs, STATIC_MOTION, (skeleton) => {
    const block = (skeleton.bones as Array<Record<string, unknown>>).find((b) => b.parent !== undefined);
    if (block !== undefined) {
      block.rotation = 359.999;
      block.scaleX = 1e100;
    }
  });
  const bigProbes = [...halfRan(report).map((p) => `the pristine probe: ${p}`), ...halfRan(big).map((p) => `at rotation 359.999 and scaleX 1e100: ${p}`)];
  say(
    'S113_A10_READS_A_STATIC_RIGS_SETUP_POSE_AND_SAYS_IT_STEPPED_NOTHING',
    bigProbes.length === 0,
    probeDetail(
      bigProbes.length === 0,
      bigProbes,
      `A10 passes the probe as built and at rotation 359.999 with scaleX 1e100 — ${report.stats.animations} animation(s), ` +
        'so it read the setup pose alone and each stats line says nanStepping=skipped',
    ),
    'large and finite is not broken, and a static rig is not an unmeasured one: its setup pose is the whole of what it ' +
      'shows, so the rule that reads the pose must run on it and say which half had nothing',
  );

  // The one skeleton that gives A10 nothing at all: no bone to pose and no
  // animation to step. The multi-clause rule of #580 skips only there, and the
  // reason names both subjects.
  const poseless = gateProbeArtifacts(dirs, STATIC_MOTION, (skeleton) => {
    delete skeleton.slots;
    skeleton.bones = [];
    skeleton.skins = [{ name: 'default', attachments: {} }];
  });
  const poselessSkip = poseless.skipped.find((s) => s.assertion === A10_NAN);
  say(
    'S114_A10_SKIPS_ONLY_A_SKELETON_WITH_NO_BONE_AND_NO_ANIMATION',
    poselessSkip?.reason === SKIP_NO_POSE && !poseless.passed.includes(A10_NAN),
    // `RD02`'s line, for `S01`'s reason.
    `${poselessSkip ? `skipped: ${poselessSkip.reason}` : `A10 did not skip — ${a10Row(poseless)}`}` +
      `; A10 ${poseless.passed.includes(A10_NAN) ? 'is ALSO in `passed`' : 'is in no pass list'}`,
    'with neither a bone nor an animation there is no pose to read and nothing to step, and a PASS there would be ' +
      'the vacuous green the SKIP channel exists to refuse',
  );

  // --- S09-S11: the report when the round trip throws (issue #568) ----------
  //
  // 🚨 Every case above asks whether ONE rule skips instead of passing. These
  // three ask the question one ring out: whether the REPORT does, when the
  // parse that everything downstream reads has failed. Measured on `main` at
  // 39850b2, over a candidate whose atlas was missing a page the skeleton
  // names: 13 of the 42 assertions printed a verdict, 9 more printed `PROF`,
  // and the remaining 20 printed nothing at all — and two of the seven passes
  // were rules whose only subject is the atlas that had not loaded.
  //
  // ⚠️ The profile is `rig-play` deliberately. Under `spine` fourteen of the
  // rules are excluded before their bodies run, so a vacuous pass among them is
  // invisible — which is how two of the four atlas guards went unnoticed.
  const behind = assertionsBehindTheRoundTrip(validateSourceWithBodies(ROOT));
  const torn = gateProbeAtlas(dirs, STATIC_MOTION, dropFirstAtlasPage, 'rig-play', ATLAS_EDIT_TWIN);
  const rowOf = (report: ReturnType<typeof validate>, name: string): string[] => {
    const where: string[] = [];
    if (report.passed.includes(name)) where.push('PASS');
    if (report.failures.some((f) => f.assertion === name)) where.push('FAIL');
    if (report.skipped.some((s) => s.assertion === name)) where.push('SKIP');
    if (report.profileSkipped.some((p) => p.assertion === name)) where.push('PROF');
    return where;
  };
  const tornProbes = [
    ...(behind.length === 0
      ? ['the roster read off `src/validate.ts` is EMPTY, so this case measured nothing at all']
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
  const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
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

  // --- the stage a rig may state it does not have (issue #578) --------------
  //
  // Measured first, and it is the whole reason this exists: 12 of 12 editor
  // exports in `examples/` carry all four of `x`/`y`/`width`/`height`, and 37 of
  // 37 production exports carry none of them. `build` required the value anyway,
  // so a transcriber of the second kind had two moves — invent a number, which
  // nothing in this tree could then contradict, or refuse the file. `null` is
  // this spec's spelling for a stated absence wherever it has one, so the pair
  // states it here too, and the three cases below are the three readings that
  // have to stay apart: stated absent (builds, and emits a header with none of
  // the four), silent (refused, as before), and half-stated (refused by name).
  const stageless = writeProbeRig({ skeleton: { width: null, height: null } });
  // A14 is renderer policy, so it does not run at all under `spine` — a case
  // that read `skipped` under that profile would report a confident green for an
  // assertion nothing executed. Reaching it means gating under `rig-play`,
  // which also runs A19, so the art has to be able to draw a transparent pixel:
  // one corner of each part is cleared. That is the same fixture either way, so
  // the two gates below are two readings of one build rather than two builds.
  for (const part of ['block.png', 'marker.png']) {
    const plate = new Plate(6, 6);
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) plate.set(x, y, x === 0 && y === 0 ? [0, 0, 0, 0] : [40, 60, 90, 255]);
    plate.writePng(join(stageless.dir, part));
  }
  const stagelessMotion = join(stageless.dir, 'probe.motion.json');
  writeFileSync(stagelessMotion, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
  const stagelessOpts: Options = {
    rigPath: stageless.rigPath,
    motionPath: stagelessMotion,
    outDir: stageless.outDir,
    imagesDir: stageless.dir,
  };
  const stagelessBuild = compile(stagelessOpts);
  const stagelessGate = validate({
    skeletonText: stagelessBuild.skeletonText,
    atlasText: stagelessBuild.atlasText,
    atlasDir: stagelessOpts.outDir,
    declaredDurations: stagelessBuild.declaredDurations,
    modelText: threadedModel(stagelessBuild, stagelessBuild.atlasText),
    rig: stagelessBuild.rig,
    profile: 'spine',
  });
  const stagelessPolicy = validate({
    skeletonText: stagelessBuild.skeletonText,
    atlasText: stagelessBuild.atlasText,
    atlasDir: stagelessOpts.outDir,
    declaredDurations: stagelessBuild.declaredDurations,
    modelText: threadedModel(stagelessBuild, stagelessBuild.atlasText),
    rig: stagelessBuild.rig,
    profile: 'rig-play',
  });
  const stagelessHeader = (JSON.parse(stagelessBuild.skeletonText) as { skeleton: Record<string, unknown> }).skeleton;
  const stageKeys = ['x', 'y', 'width', 'height'].filter((k) => k in stagelessHeader);
  const stagelessA14 = stagelessPolicy.skipped.find((s) => s.assertion === 'A14_NO_FULL_FRAME_MESH');
  // `render` frames from the posed bounds and never reads the stage — the claim
  // the whole repair rests on, so it is measured rather than repeated. A
  // viewport at all means the box came from somewhere other than the header.
  const stagelessFrame = framingViewport(
    posableFromText(stagelessBuild.skeletonText, stagelessBuild.atlasText, stagelessOpts.outDir).data,
    256,
  );
  say(
    'S36_A_RIG_MAY_STATE_IT_HAS_NO_STAGE_AND_THE_HEADER_THEN_CARRIES_NONE_OF_IT',
    stagelessGate.failures.length === 0 &&
      stagelessPolicy.failures.length === 0 &&
      stagelessGate.passed.includes('A00_ROUNDTRIP_PARSE') &&
      stageKeys.length === 0 &&
      stagelessA14 !== undefined &&
      !stagelessPolicy.passed.includes('A14_NO_FULL_FRAME_MESH') &&
      stagelessFrame !== null,
    `the emitted header is {${Object.keys(stagelessHeader).join(', ')}}, so ${stageKeys.length === 0 ? 'no stage field survived' : `[${stageKeys.join(', ')}] survived`}; ` +
      `the gate ran ${stagelessGate.passed.length} assertion(s) with ${stagelessGate.failures.length} failure(s) under spine and ` +
      `${stagelessPolicy.passed.length} with ${stagelessPolicy.failures.length} under rig-play; ` +
      `A14 ${stagelessA14 ? `skipped: ${stagelessA14.reason}` : 'did not skip — it counted a 0x0 stage no mesh can span as a pass'}; ` +
      `render framed it at ${stagelessFrame ? `${stagelessFrame.width}x${stagelessFrame.height}px` : 'nothing at all'}`,
    'the compiler never invents a value that is not in the spec, and until now "there is no stage" was a thing the ' +
      'spec could not say — so the only two moves were a made-up number nothing measures or a file that cannot be ' +
      'transcribed. A14 has to SKIP rather than pass, or a rig with no stage would print the same green as one ' +
      'whose meshes were measured against a real box',
  );

  const silent = writeProbeRig({ skeleton: { fps: 30 } });
  const silentRefusal = refusal(silent, STATIC_MOTION);
  say(
    'S37_OMITTING_THE_STAGE_IS_STILL_REFUSED_BY_NAME',
    silentRefusal !== null && silentRefusal.includes('no stage size'),
    silentRefusal === null ? 'the compile went through with no stage stated anywhere' : silentRefusal,
    'silence and a statement must not compile alike: the whole value of `width: null` is that it is a CLAIM, and a ' +
      'spec that simply never mentioned a stage has made no claim at all',
  );

  const halfStated = refusal(writeProbeRig({ skeleton: { width: null, height: 64 } }), STATIC_MOTION);
  const originOnly = refusal(writeProbeRig({ skeleton: { x: 5, width: null, height: null } }), STATIC_MOTION);
  say(
    'S38_HALF_A_STAGE_STATEMENT_IS_REFUSED_RATHER_THAN_READ',
    halfStated !== null &&
      halfStated.includes('both extents or neither') &&
      originOnly !== null &&
      originOnly.includes('declares no stage'),
    `one extent null and the other a number: ${halfStated ?? 'compiled'}; an origin beside the absence: ${originOnly ?? 'compiled'}`,
    'which half was meant is not derivable from either shape, so reading one would be the compiler inventing the ' +
      'other — and an origin for a box that is not there is a header no export carries',
  );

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
  // ⚠️ The fixture is NOT green and that is a property of the tree rather than
  // of this case: a rig with no attachment compiles to an atlas of one blank
  // line, which `A07_ATLAS_TEXT_SHAPE` refuses by name. So these cases are
  // stated over ROWS, never over greenness — `A07` is measured here, and being
  // measured is what the criterion asks of it.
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
  // The edit is STRUCTURAL and names no assertion: the whole `slots` key goes,
  // so the artifact carries no slot at all.
  //
  // ⭐ It is also the evidence for a rule NOT converted. `A26_SLOT_DRAW_ORDER`
  // looks like the rest of this family — a loop over the emitted slots that runs
  // zero times — and it is the one rule the criterion's answer is *no* for,
  // because #575 gave it a completeness clause: zero emitted slots against a
  // declared table is every slot lost, and it is named as such. So this fixture
  // carries **two deliberate FAIL rows**, `A07_ATLAS_TEXT_SHAPE` on the blank
  // atlas and `A26` on the slot taken away, and both are measurements. The cases
  // below are stated over rows and never over greenness for exactly that reason.
  //
  // 🦴 And the bones go too, since issue #902. A10's setup clause poses the
  // bones, so a bare rig that kept its two had a subject for that clause and
  // A10 PASSed on it by measuring them — which is not the vacuous green this
  // case refuses, and this case called it one because the fixture still
  // carried something. A fixture for "nothing to measure" has to carry nothing,
  // and a skeleton with no bone loads: `SkeletonJson` iterates an empty list.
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
      ? ['the roster read off `src/validate.ts` is EMPTY, so this case measured nothing at all']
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

  // --- issue #608: a rig that needs no page ---------------------------------
  //
  // A rig whose skins fill no slot with anything that needs art compiled, and
  // the compiler wrote `skeleton.atlas` as a single newline, which
  // `A07_ATLAS_TEXT_SHAPE` then refused with two findings — a red gate on the
  // compiler's own output, for a rig the compiler had accepted.
  //
  // ⭐ The three controls are split along the line a REVERT would fall on, which
  // is the only split that makes a two-sided repair testable: S63 goes red if
  // A07 goes back to reading a pageless atlas as a malformed page block, S64
  // goes red if the emitter goes back to writing the blank line, and S65 is the
  // negative — what A07 still measures, and where the protection its two
  // findings looked like it was giving actually lives.
  const noArt = writeProbeRig({ slots: [{ name: 'block', bone: 'block' }], skins: { default: {} } });
  const noArtMotion = join(noArt.dir, 'probe.motion.json');
  writeFileSync(noArtMotion, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
  const noArtBuild = compile({
    rigPath: noArt.rigPath,
    motionPath: noArtMotion,
    outDir: noArt.outDir,
    imagesDir: noArt.dir,
  });
  const noArtGate = gateProbe(noArt, STATIC_MOTION);
  const noArtPolicy = gateProbe(noArt, STATIC_MOTION, 'rig-play');
  // Every rule whose only subject is a PAGE. A06 and A17 run under both
  // profiles; A19 is a renderer rule, so `rig-play` is the profile that
  // reaches all three — reading them under `spine` would report "no failure"
  // from a rule that never executed. A27 was the fourth until issue #1404
  // retired it, and its subject was the region on a single-region page.
  const PAGE_RULES = [
    'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    'A17_ATLAS_PAGE_FILES_EXIST',
    'A19_OVERLAY_PNGS_HAVE_ALPHA',
  ];
  const noArtA07 = noArtPolicy.skipped.find((s) => s.assertion === 'A07_ATLAS_TEXT_SHAPE');
  const pageProbes = [
    ...(noArtGate.failures.length === 0
      ? []
      : [`under spine the gate failed: ${noArtGate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
    ...(noArtPolicy.failures.length === 0
      ? []
      : [`under rig-play the gate failed: ${noArtPolicy.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
    ...(noArtA07 !== undefined && noArtA07.reason === SKIP_NO_ATLAS_PAGE
      ? []
      : [
          `A07 ${
            noArtA07 === undefined
              ? noArtPolicy.passed.includes('A07_ATLAS_TEXT_SHAPE')
                ? 'reported PASS over a file with no page block in it'
                : 'neither skipped nor passed'
              : `skipped for another reason than "${SKIP_NO_ATLAS_PAGE}": ${noArtA07.reason}`
          }`,
        ]),
    ...PAGE_RULES.flatMap((rule) => {
      const said = noArtPolicy.skipped.find((s) => s.assertion === rule);
      if (said !== undefined && said.reason === SKIP_NO_ATLAS_PAGE) return [];
      return [
        `${rule} ${
          said === undefined
            ? noArtPolicy.passed.includes(rule)
              ? 'reported PASS over an empty page array'
              : 'neither skipped nor passed'
            : `skipped for another reason: ${said.reason}`
        }`,
      ];
    }),
  ];
  const pageHeld = pageProbes.length === 0;
  say(
    'S63_A_RIG_THAT_NEEDS_NO_PAGE_IS_GREEN_AND_EVERY_PAGE_RULE_SAYS_SO_BY_NAME',
    pageHeld,
    probeDetail(
      pageHeld,
      pageProbes,
      `the gate ran ${noArtGate.passed.length} assertion(s) with ${noArtGate.failures.length} failure(s) under spine ` +
        `and ${noArtPolicy.passed.length} with ${noArtPolicy.failures.length} under rig-play; A07 skipped: ` +
        `${noArtA07?.reason ?? ''}; and ${PAGE_RULES.length} page rule(s) skipped naming the page`,
    ),
    'two different wrongs met on this rig. A07 named objects that do not exist — there are no consecutive blank ' +
      'lines in a file with no lines, and no last page block to declare a region — which is the opposite of a ' +
      'failure detail naming the object, the value found and the value required. And the rules whose subject ' +
      'IS a page (four then: A27 was one until issue #1404) walked an empty array and came out of `check()` with the counts untouched, which is how that ' +
      'function decides an assertion PASSED: the same vacuous pass #568 fixed for the atlas that will not parse, ' +
      'one level in. It stayed invisible only because A07 refused every pageless atlas before anything else could ' +
      'report on one',
  );

  const emptySpellings = ['', '\n', '\n\n'];
  const spellingReadings = emptySpellings.map((text) => {
    const parsed = new TextureAtlas(text);
    return { text, pages: parsed.pages.length, regions: parsed.regions.length };
  });
  const emitProbes = [
    ...(noArtBuild.atlasText === ''
      ? []
      : [`compile wrote ${JSON.stringify(noArtBuild.atlasText)} for a rig with no page`]),
    ...(writeAtlasText([]) === '' ? [] : [`writeAtlasText([]) is ${JSON.stringify(writeAtlasText([]))}`]),
    ...(buildAtlasText([]) === '' ? [] : [`buildAtlasText([]) is ${JSON.stringify(buildAtlasText([]))}`]),
    ...spellingReadings.flatMap((r) =>
      r.pages === 0 && r.regions === 0
        ? []
        : [
            `the runtime read ${JSON.stringify(r.text)} as ${r.pages} page(s) and ${r.regions} region(s), so the ` +
              'spellings are not interchangeable to it and this control\'s argument has to be re-derived',
          ],
    ),
  ];
  const emitHeld = emitProbes.length === 0;
  say(
    'S64_NO_PAGES_IS_THE_EMPTY_FILE_AND_THE_RUNTIME_CANNOT_TELL_THE_SPELLINGS_APART',
    emitHeld,
    probeDetail(
      emitHeld,
      emitProbes,
      `both emitters write ${JSON.stringify('')} for no pages, and spine-core reads ` +
        `${spellingReadings.map((r) => `${JSON.stringify(r.text)} as ${r.pages} page(s)`).join(', ')}`,
    ),
    'the runtime is no help in choosing — its constructor has no `throw` in it, so every whitespace spelling comes ' +
      'back as the same zero pages — which means the choice is decided by what the TEXT says. A blank line is the ' +
      'separator that sits between page blocks, so a file consisting of one is a separator with nothing on either ' +
      'side, and that second reading is exactly the one A07 was built to catch. Zero bytes has one reading. This ' +
      'is also the half of the repair a green gate can no longer see: with A07 skipping on either spelling, ' +
      'restoring the trailing newline would compile, gate green and ship the ambiguous file',
  );

  const wantsRegion = writeProbeRig({
    slots: [{ name: 'block', bone: 'block', attachment: 'block' }],
    skins: { default: { block: { block: { width: 12, height: 8 } } } },
  });
  const wantsGate = gateProbe(wantsRegion, STATIC_MOTION);
  const wantsA08 = wantsGate.failures.filter((f) => f.assertion === 'A08_REGION_NAMES_MATCH_ATTACHMENTS');
  const negativeProbes = [
    ...(report.passed.includes('A07_ATLAS_TEXT_SHAPE')
      ? []
      : ['A07 stopped MEASURING the probe rig this suite is built on, whose two parts are two pages']),
    ...PAGE_RULES.flatMap((rule) =>
      policy.passed.includes(rule) ? [] : [`${rule} stopped measuring that same two-page probe`],
    ),
    ...(wantsA08.length > 0 && wantsA08.every((f) => f.detail.includes('which this atlas does not have'))
      ? []
      : [
          `an attachment wanting a region no atlas supplies drew ${wantsA08.length} A08 failure(s): ` +
            `${wantsA08.map((f) => f.detail).join('; ') || 'none at all'}`,
        ]),
    ...(wantsGate.skipped.some((s) => s.assertion === 'A07_ATLAS_TEXT_SHAPE')
      ? []
      : ['A07 did not skip on that rig, so the noise it used to add to A08\'s refusal is back']),
  ];
  const negativeHeld = negativeProbes.length === 0;
  say(
    'S65_A07_STILL_MEASURES_A_PAGE_AND_A_WANTED_REGION_IS_STILL_REFUSED_BY_A08',
    negativeHeld,
    probeDetail(
      negativeHeld,
      negativeProbes,
      `A07 and the ${PAGE_RULES.length} page rule(s) all MEASURED the two-page probe, and the rig whose attachment ` +
        `states a size and names no file drew ${wantsA08.length} A08 failure(s) beside an A07 that skipped`,
    ),
    'a skip that swallowed the real case would be the repair undoing the gate. It does not, and the reason is that ' +
      'the two rules never overlapped: A07 reads the atlas ALONE, so all it could ever say about an empty one is ' +
      'that it is empty, while the case where an empty atlas MATTERS is an attachment that wanted a region — and ' +
      'that has always been A08\'s failure, by the skin, the slot and the placeholder that wanted it. Measured on ' +
      'a rig built the way `ingest --art none` writes one: a region attachment stating width and height and naming ' +
      'no file',
  );

  // --- S66-S70: the two-colour tint read back off the runtime (issue #690) ---
  //
  // ⭐ `A43_TWO_COLOR_TINT_LOADS_AND_POSES_AS_WRITTEN` is here rather than in the
  // rig-spec suite because two of the three shapes it names **cannot be
  // compiled**: `compile.ts` refuses an `rgba2` timeline on a slot with no
  // `dark`, and it writes `dark` through `channelHex`, so a malformed one can
  // only arrive in a file rigc did not write. This suite already owns the
  // machinery for that — `gateProbeArtifacts` breaks the emitted skeleton and
  // gates THAT — and a rule about foreign data has to be measured on foreign
  // data or it is a rule about the emitter.
  //
  // 🚨 What the three shapes have in common is that the parser is happy with all
  // of them. `getValue(slotMap, "dark", null)` then `if (dark)` drops a falsy
  // value without a word; `Color.setFromString` slices fixed offsets and stores
  // whatever `parseInt` returns; and a slot with no dark colour allocates none,
  // which `RGBA2Timeline` writes into anyway. The last is the sharpest, because
  // the file loads and the THROW happens in the consumer's player.
  {
    const DARK = 'A43_TWO_COLOR_TINT_LOADS_AND_POSES_AS_WRITTEN';
    const twoColour = writeProbeRig({
      slots: [
        { name: 'block', bone: 'block', attachment: 'block', dark: '204060' },
        { name: 'marker', bone: 'block', attachment: 'marker' },
      ],
    });
    // Exact fifths again, so every channel is a whole byte and the hex below is
    // the spec's arithmetic rather than a rounding restated here.
    const tintMotion = {
      ...STATIC_MOTION,
      animations: {
        flash: {
          duration: 0.5,
          loop: false,
          tracks: [
            {
              slot: 'block',
              property: 'rgba2',
              keys: [
                { t: 0, v: [1, 1, 1, 1, 0, 0, 0] },
                { t: 0.5, v: [1, 0.8, 0.6, 1, 1, 0.4, 0.2] },
              ],
            },
          ],
        },
      },
    };
    /** The forged skeleton's rgba2 keys, so a plant can reach into one. */
    const rgba2KeysOf = (skeleton: Record<string, unknown>): Array<Record<string, unknown>> => {
      const animations = skeleton.animations as Record<string, { slots?: Record<string, Record<string, unknown[]>> }>;
      return (animations?.flash?.slots?.block?.rgba2 ?? []) as Array<Record<string, unknown>>;
    };
    const slotsOf = (skeleton: Record<string, unknown>): Array<Record<string, unknown>> =>
      (skeleton.slots ?? []) as Array<Record<string, unknown>>;
    const detailsOf = (report: ReturnType<typeof validate>, assertion: string): string[] =>
      report.failures.filter((f) => f.assertion === assertion).map((f) => f.detail);

    const correct = gateProbe(twoColour, tintMotion);
    say(
      'CONTROL_A_CORRECT_TWO_COLOUR_RIG_IS_GREEN_AND_A43_MEASURED_IT',
      correct.failures.length === 0 && correct.passed.includes(DARK),
      correct.failures.length === 0
        ? `A43 ${correct.passed.includes(DARK) ? 'ran and held' : 'did NOT run'} on a rig with 1 dark slot and ` +
          `1 rgba2 timeline; ${correct.passed.length} assertion(s) passed, ${correct.skipped.length} skipped`
        : `[${correct.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
      'the positive control the four plants below are worth nothing without, and it is not only about A43: this is ' +
        'the first rig in this file that keys a two-colour tint at all, so a green here is also the statement that ' +
        'an `rgba2` timeline reaches the gate without any other rule objecting to it',
    );

    const wrongSetup = gateProbeArtifacts(
      twoColour,
      tintMotion,
      (skeleton) => {
        const slots = slotsOf(skeleton);
        slots[0].dark = '4020';
        slots[1].dark = '';
      },
      'spine',
      // The same two slots' `dark`, in the document (issue #1025, cut 4c-3).
      {
        forge: (doc) => {
          const slots = doc.slots as Array<Record<string, unknown>>;
          slots[0].dark = '4020';
          slots[1].dark = '';
        },
      },
    );
    const setupDetails = detailsOf(wrongSetup, DARK);
    const setupProbes = [
      ...(setupDetails.some((d) => d.includes('slot "block" states dark "4020"') && d.includes('not six hex digits'))
        ? []
        : ['the short hex on slot "block" is not named with what is wrong with it']),
      ...(setupDetails.some((d) => d.includes('slot "marker" states dark ""') && d.includes('holds no dark colour for it at all'))
        ? []
        : ['the empty dark on slot "marker" is not named as a value the parser dropped']),
      ...(correct.failures.some((f) => f.assertion === DARK) ? ['the unplanted rig fails A43 too, so this plant proves nothing'] : []),
    ];
    const setupHeld = setupProbes.length === 0;
    say(
      'S66_A_SETUP_DARK_THE_PARSER_DOES_NOT_LOAD_AS_WRITTEN_IS_REFUSED_BY_NAME',
      setupHeld,
      probeDetail(
        setupHeld,
        setupProbes,
        setupDetails.join('\n          '),
        (count) => `${count} of the two ways a setup dark goes missing were not named:`,
      ),
      'two plants because the parser loses the value two different ways and only one of them leaves a trace: a ' +
        'short hex stores NaN in a channel, and an empty string is dropped by a truthiness test so the slot ends ' +
        'up with no dark colour at all — which is indistinguishable, from inside the loaded skeleton, from a rig ' +
        'that never wrote the field. The FILE is what distinguishes them, which is why this clause reads the raw ' +
        'JSON and the runtime and compares the two',
    );

    const nanKey = gateProbeArtifacts(
      twoColour,
      tintMotion,
      (skeleton) => {
        rgba2KeysOf(skeleton)[1].dark = 'zz6633';
      },
      'spine',
      // The same key's dark colour, in the document (issue #1025, cut 4c-3).
      docSlotKeysTwin('flash', 'block', 'rgba2', (keys) => void (keys[1].dark = 'zz6633')),
    );
    const nanDetails = detailsOf(nanKey, DARK);
    const nanProbes = [
      ...(nanDetails.some((d) => d.includes('rgba2 (t=0.5)') && d.includes('"zz6633"') && d.includes('NaN'))
        ? []
        : ['A43 does not name the key, its spelling and the NaN the runtime poses from it']),
      ...(nanKey.failures.some((f) => f.assertion === 'A10_NO_NAN_AFTER_STEPPING' && f.detail.includes('dark colour is non-finite'))
        ? []
        : ['A10 does not report the non-finite dark colour its own stepping walked through']),
    ];
    const nanHeld = nanProbes.length === 0;
    say(
      'S67_AN_RGBA2_KEY_WHOSE_DARK_CHANNEL_IS_NAN_IS_NAMED_BY_A43_AND_BY_A10',
      nanHeld,
      probeDetail(
        nanHeld,
        nanProbes,
        [...nanDetails, ...detailsOf(nanKey, 'A10_NO_NAN_AFTER_STEPPING')].join('\n          '),
        (count) => `${count} rule(s) that should have seen the NaN and did not:`,
      ),
      'both halves are the case. A10 already stepped every animation and read the slot COLOUR for NaN, and the ' +
        'dark one was outside that loop for no reason but that nothing emitted one — so this is the extension ' +
        'measured rather than asserted. A43 is what makes the report usable: A10 says a colour is non-finite, and ' +
        'A43 says which key, what it spells, and what the runtime made of it',
    );

    const orphanTimeline = gateProbeArtifacts(
      twoColour,
      tintMotion,
      (skeleton) => {
        delete slotsOf(skeleton)[0].dark;
      },
      'spine',
      // The same slot's `dark` taken out of the document (issue #1025, cut 4c-3).
      { forge: (doc) => void delete (doc.slots as Array<Record<string, unknown>>)[0].dark },
    );
    const orphanDetails = detailsOf(orphanTimeline, DARK);
    const orphanProbes = [
      ...(orphanDetails.some((d) => d.includes('slot "block" declares no setup "dark"') && d.includes('throws instead of tinting'))
        ? []
        : ['A43 does not name the pairing the runtime cannot pose']),
      ...(orphanDetails.every((detail) => !detail.startsWith('threw:'))
        ? []
        : ['A43 threw on this skeleton instead of reporting it — the guard that keeps it off an unposable animation did not hold']),
    ];
    const orphanHeld = orphanProbes.length === 0;
    say(
      'S68_AN_RGBA2_TIMELINE_ON_A_SLOT_WITH_NO_DARK_IS_A_NAMED_FAILURE_AND_NOT_A_THROW',
      orphanHeld,
      probeDetail(
        orphanHeld,
        orphanProbes,
        [...orphanDetails, ...detailsOf(orphanTimeline, 'A10_NO_NAN_AFTER_STEPPING')].join('\n          '),
        (count) => `${count} thing(s) the report did not do:`,
      ),
      'the shape the compiler refuses outright, arriving as a file rigc did not write — and the second clause is ' +
        'the one worth having. Before A43 this skeleton was already red, through `A10_NO_NAN_AFTER_STEPPING: ' +
        'threw: null is not an object (evaluating \'dark.r = …\')`: a true verdict naming neither the slot nor the ' +
        'timeline nor anything an author could act on. A43 has to name it WITHOUT throwing itself, which is why it ' +
        'works out which animations it cannot pose before it poses any. ⚠️ A10 still throws here and is deliberately ' +
        'left to — the detail printed above is its own line — because the alternative is teaching one rule about a ' +
        'construct that is not its subject: A10 steps every animation of every skeleton, and a guard for this ' +
        'pairing would be the first of an open list. The report now carries both, and one of them says what to do',
    );

    const plain = gateProbe(dirs, STATIC_MOTION);
    const plainSkip = plain.skipped.find((s) => s.assertion === DARK);
    say(
      'S69_A43_SKIPS_A_RIG_THAT_CARRIES_NO_TWO_COLOUR_TINT_AT_ALL',
      plainSkip !== undefined && plainSkip.reason === SKIP_NO_TWO_COLOR_TINT && !plain.passed.includes(DARK),
      `${plainSkip ? `skipped: ${plainSkip.reason}` : 'A43 looked at a rig with neither half of the tint and called that a pass'}` +
        `; A43 ${plain.passed.includes(DARK) ? 'is ALSO in `passed`' : 'is in no pass list'}`,
      'the subject is a construct almost no rig carries — no gallery example, no film, no editor export in the ' +
        'corpus declares a dark colour — so a rule that passed vacuously here would print green on every build in ' +
        'this repository while having read nothing. The reason is compared against the exported constant rather ' +
        'than quoted, so a SKIP for some other subject cannot satisfy it',
    );

    const policy = gateProbe(twoColour, tintMotion, 'rig-play');
    const a12 = detailsOf(policy, 'A12_NO_DARK_COLOR');
    const a12Probes = [
      ...(a12.some((d) => d.includes('slot "block" declares a dark colour')) ? [] : ['A12 does not name the slot field']),
      ...(a12.some((d) => d.includes('two-colour timeline "rgba2"')) ? [] : ['A12 does not name the rgba2 timeline']),
      ...(correct.profileSkipped.some((p) => p.assertion === 'A12_NO_DARK_COLOR' && p.kind === 'renderer')
        ? []
        : ['A12 is not reported as a renderer-profile exclusion under `spine`, which is the profile `build` runs']),
    ];
    const a12Held = a12Probes.length === 0;
    say(
      'S70_THE_RENDERER_PROFILE_STILL_REFUSES_BOTH_HALVES_OF_WHAT_BUILD_NOW_EMITS',
      a12Held,
      probeDetail(
        a12Held,
        a12Probes,
        `${a12.length} A12 failure(s) under \`rig-play\`: ${a12.join('; ')}. Under \`spine\`, A12 is PROF`,
        (count) => `${count} thing(s) the profile split did not do:`,
      ),
      'the clause that keeps emitting and refusing from contradicting each other. A12 is filed `renderer` in ' +
        '`ASSERTION_KIND`, so it states what ONE renderer drops rather than what is wrong — and `build` runs ' +
        '`--profile spine`, where it never executes. The third probe is the load-bearing one: if A12 were ' +
        '`validity` this landing would have made every two-colour rig unbuildable, and the first two clauses ' +
        'would look exactly the same',
    );
  }

  // --- S71–S75: a linked mesh forged into the artifact (issue #691) ----------
  //
  // 🔗 These are the states the COMPILER now refuses by name, measured from the
  // other side: what the gate does when such a skeleton reaches it anyway —
  // which is what a foreign file does. Three of them are thrown `Error`s inside
  // `readSkeletonData`, so they arrive as `A00_ROUNDTRIP_PARSE` reporting the
  // runtime's own sentence, naming neither the attachment that asked nor where
  // it looked. The fourth is the one the runtime is silent about.
  {
    const meshDirs = writeProbeRig({
      slots: [
        { name: 'block', bone: 'block', attachment: 'block' },
        { name: 'marker', bone: 'block', attachment: 'marker' },
      ],
      skins: {
        default: {
          block: {
            block: {
              type: 'mesh',
              image: 'block.png',
              uvs: [0, 0, 1, 0, 1, 1, 0, 1],
              triangles: [0, 1, 2, 0, 2, 3],
              vertices: [0, 0, 12, 0, 12, 8, 0, 8],
              hull: 4,
            },
          },
          marker: { marker: { image: 'marker.png' } },
        },
      },
    });
    /** Replace slot "marker"'s only attachment with the forged map. */
    const forge = (link: Record<string, unknown>, twin?: ModelTwin): ReturnType<typeof validate> =>
      gateProbeArtifacts(meshDirs, STATIC_MOTION, (skeleton) => {
        const skins = skeleton.skins as Array<{ name: string; attachments: Record<string, Record<string, unknown>> }>;
        const table = skins.find((s) => s.name === 'default')!.attachments;
        table.marker = { marker: link };
      }, 'spine', twin);
    const parseDetail = (report: ReturnType<typeof validate>): string =>
      report.failures.find((f) => f.assertion === 'A00_ROUNDTRIP_PARSE')?.detail ?? '(A00 did not fail)';
    const base = { type: 'linkedmesh', path: 'marker', source: 'block', slot: 'block', width: 6, height: 6 };

    const sourceGone = forge({ ...base, source: 'nowhere' });
    say(
      'S71_A_FORGED_LINK_WHOSE_SOURCE_IS_ABSENT_IS_THE_RUNTIMES_OWN_SENTENCE_AND_NOTHING_MORE',
      parseDetail(sourceGone).includes('Source mesh not found: nowhere'),
      `${parseDetail(sourceGone)} — and the sentence names no attachment, no skin and no slot, which is the whole ` +
        'reason `buildRigLinkedMesh` resolves the name before the gate sees it',
      'a thrown Error inside `readSkeletonData` is reported by A00 verbatim (`SkeletonJson.ts:434`), so the gate ' +
        'is red and an author is told which string was not found and nothing about where it was looked for',
    );

    const slotGone = forge({ ...base, slot: 'nowhere' });
    say(
      'S72_A_FORGED_LINK_WHOSE_SLOT_NAMES_NO_SLOT_IS_A_DIFFERENT_SENTENCE',
      parseDetail(slotGone).includes('Source mesh slot not found: nowhere'),
      parseDetail(slotGone),
      'the two misses are two throws at two sites (`:578` and `:434`), so a compiler that refused them under one ' +
        'message would be telling an author to look in the wrong place half the time',
    );

    const skinGone = forge({ ...base, skin: 'nowhere' });
    say(
      'S73_A_FORGED_LINK_WHOSE_SKIN_NAMES_NO_SKIN_IS_THE_THIRD',
      parseDetail(skinGone).includes('Skin not found: nowhere'),
      parseDetail(skinGone),
      'the third throw (`:431`), and the one whose default is the trap: an omitted `skin` is the DEFAULT skin ' +
        'rather than the skin the link is written in, so this is the sentence a rig with no default skin gets',
    );

    const withGeometry = forge({
      ...base,
      uvs: [0, 0, 1, 0, 1, 1, 0, 1, 0.5, 0.5],
      triangles: [0, 1, 2, 0, 2, 3, 0, 3, 4],
      vertices: [0, 0, 6, 0, 6, 6, 0, 6, 3, 3],
      hull: 5,
      edges: [0, 2],
    }, LINK_GEOMETRY_IS_ENCODING);
    const geometryFailures = withGeometry.failures.map((f) => f.assertion);
    const linkRule = 'A44_LINKED_MESH_STATES_NO_GEOMETRY_OF_ITS_OWN';
    say(
      'S74_A_FORGED_LINK_CARRYING_ITS_OWN_GEOMETRY_IS_REFUSED_AND_A04_STILL_MEASURES_THE_SOURCES',
      geometryFailures.length === 1 &&
        geometryFailures[0] === linkRule &&
        withGeometry.passed.includes('A04_MESH_TRIANGLES_AND_ENCODING'),
      `${geometryFailures.length} failure(s) [${geometryFailures.join(', ')}]; A04 ` +
        `${withGeometry.passed.includes('A04_MESH_TRIANGLES_AND_ENCODING') ? 'PASSED' : 'did not pass'} on the same ` +
        'report, on the 4 vertices and 2 triangles the loaded attachment took from its source',
      'this case recorded the gate NOT catching it until issue #710, and the half that did not change is the ' +
        'load-bearing one. A04 reads the LOADED attachment, which after `setSourceMesh` holds the SOURCE\'s arrays, ' +
        'so it passes here on numbers the file never states — measured on the branch point at 8 and 2 against a ' +
        'link declaring 5 uvs and 3 triangles. That is why the new rule is its own assertion and not a clause on ' +
        'A04: those keys are not in the data A04 holds, and A04\'s subject is present on a rig with no link at ' +
        'all, so a clause there could never report the SKIP an absent subject is owed',
    );

    const wellFormed = forge(base);
    const clean = gateProbe(meshDirs, STATIC_MOTION);
    const meshRules = ['A04_MESH_TRIANGLES_AND_ENCODING', 'A22_MESH_UVS_IN_UNIT_RANGE'];
    say(
      'S75_A_WELL_FORMED_FORGED_LINK_IS_GREEN_AND_THE_MESH_RULES_MEASURED_IT',
      wellFormed.failures.length === 0 &&
        meshRules.every((rule) => wellFormed.passed.includes(rule) && clean.passed.includes(rule)) &&
        clean.failures.length === 0,
      wellFormed.failures.length === 0
        ? `the forged link gated green with ${wellFormed.passed.length} assertion(s), including ` +
            `${meshRules.filter((r) => wellFormed.passed.includes(r)).join(' and ')}; the same probe with no link ` +
            `runs ${meshRules.filter((r) => clean.passed.includes(r)).join(' and ')} and has ${clean.failures.length} failure(s)`
        : `a correct link was refused: ${wellFormed.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`,
      'the positive control for the four above, and the half that keeps them from being a rule against links at ' +
        'all — the plants differ from this one by a single key each. Both sides are read, because a mesh rule ' +
        'that skipped on the probe would make the green above green over nothing',
    );

    // --- S76–S79: what the new rule says, and what it leaves alone (issue #710) -
    const geometryDetail = withGeometry.failures.find((f) => f.assertion === linkRule)?.detail ?? '(A44 did not fail)';
    const namedProbes = [
      ...(geometryDetail.includes('skin "default" slot "marker" placeholder "marker"')
        ? []
        : ['the detail does not name the attachment by skin, slot and placeholder']),
      ...(['uvs', 'triangles', 'vertices', 'hull', 'edges'].every((key) => geometryDetail.includes(`"${key}"`))
        ? []
        : ['the detail does not name every geometry key the forged link states']),
      ...(geometryDetail.includes('read by nothing at all') && geometryDetail.includes('`SkeletonJson.ts:582-586`')
        ? []
        : ['the detail does not say that the parser reads none of them, with the site that returns first']),
      ...(geometryDetail.includes('the geometry of "block"') && geometryDetail.includes('slot "block"')
        ? []
        : ['the detail does not say whose geometry is drawn instead, or where the parser looks for it']),
      ...(geometryDetail.includes('(5 vertices and 3 triangles)') && geometryDetail.includes('loaded 4 vertices and 2 triangles')
        ? []
        : ['the detail does not put the shape the file states beside the shape the attachment loaded']),
    ];
    const namedHeld = namedProbes.length === 0;
    say(
      'S76_THE_REFUSAL_NAMES_THE_ATTACHMENT_THE_KEYS_THE_SOURCE_AND_BOTH_SHAPES',
      namedHeld,
      probeDetail(
        namedHeld,
        namedProbes,
        geometryDetail,
        (count) => `${count} thing(s) the sentence an author reads does not carry:`,
      ),
      'the verdict is the UI, and this is the one construct where an author cannot see the defect any other way: ' +
        'the file they wrote and the mesh the runtime draws differ in every field and nothing throws. Five clauses ' +
        'because each answers a different question — which attachment, which keys, why they are dead, whose ' +
        'geometry replaces them, and by how much the two disagree — and a message missing any one of them sends ' +
        'the author looking in the wrong file',
    );

    const meshSpelling = forge({
      ...base,
      type: 'mesh',
      uvs: [0, 0, 1, 0, 1, 1, 0, 1, 0.5, 0.5],
      triangles: [0, 1, 2, 0, 2, 3, 0, 3, 4],
      vertices: [0, 0, 6, 0, 6, 6, 0, 6, 3, 3],
      hull: 5,
      edges: [0, 2],
    }, LINK_GEOMETRY_IS_ENCODING);
    const meshDetail = meshSpelling.failures.find((f) => f.assertion === linkRule)?.detail ?? '(A44 did not fail)';
    say(
      'S77_THE_SAME_LINK_SPELLED_TYPE_MESH_WITH_A_SOURCE_IS_REFUSED_WORD_FOR_WORD',
      meshSpelling.failures.length === 1 && meshDetail === geometryDetail,
      meshDetail === geometryDetail
        ? `both spellings print the same sentence, and the report carries ${meshSpelling.failures.length} failure(s)`
        : `the two spellings print different sentences:\n          ${meshDetail}`,
      'the parser has ONE branch for `mesh` and `linkedmesh` and decides between them on a truthy `source` ' +
        '(`:568-569`, `:582`), so a rule keyed on `type` would read half the links in the world as ordinary ' +
        'meshes — and this is the spelling an editor is least likely to write and a hand-edit most. The two ' +
        'details are compared as STRINGS rather than each being tested for a substring: a sentence that named the ' +
        'type anywhere in it would satisfy a substring test on both and still be telling an author two things',
    );

    const sizeOnly = forge(base);
    const sizePassed = sizeOnly.passed.includes(linkRule);
    say(
      'S78_A_LINK_STATING_ONLY_WIDTH_AND_HEIGHT_IS_MEASURED_AND_HELD',
      sizePassed && sizeOnly.failures.length === 0,
      sizePassed
        ? 'the rule RAN and held on a link stating width 6 and height 6 beside a 12x8 source; the report carries ' +
          `${sizeOnly.failures.length} failure(s)`
        : `the rule did not run: ${sizeOnly.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ') || 'it reported no verdict at all'}`,
      'the boundary this rule is NOT allowed to cross, and it is the one a reader would expect it to. ' +
        '`setSourceMesh` overwrites `width` and `height` with the source\'s (`MeshAttachment.js:102-103`), so the ' +
        'two are as dead at runtime as the geometry keys — but the parser READS them (`:569-570`), the format ' +
        'carries them on a link and rigc emits them (#691), so refusing them would refuse every link rigc itself ' +
        'writes. PASS rather than absent: the subject was there and the rule measured it',
    );

    const noLink = gateProbe(meshDirs, STATIC_MOTION);
    const noLinkSkip = noLink.skipped.find((entry) => entry.assertion === linkRule);
    say(
      'S79_THE_RULE_SKIPS_BY_NAME_ON_A_RIG_WHOSE_MESHES_LINK_TO_NOTHING',
      noLinkSkip !== undefined && noLinkSkip.reason === SKIP_NO_LINKED_MESH && !noLink.passed.includes(linkRule),
      `${noLinkSkip ? `skipped: ${noLinkSkip.reason}` : 'the rule reported no skip on a rig that declares no link'}` +
        `; it ${noLink.passed.includes(linkRule) ? 'is ALSO in `passed`' : 'is in no pass list'}, and on the same ` +
        `report A04 ${noLink.passed.includes('A04_MESH_TRIANGLES_AND_ENCODING') ? 'PASSED' : 'did not pass'}`,
      'the half that keeps the registry honest, and the same argument S74 makes from the other side: the probe ' +
        'carries a mesh, so A04\'s subject is PRESENT and A04 passes on this report — there is no verdict left ' +
        'over for "this rig has no link". Almost every skeleton in the world is this rig, so a rule that passed ' +
        'here would print a green line about a construct it never saw, on every build in this repository. The ' +
        'reason is compared against the exported constant rather than quoted',
    );
  }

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

  // --- S82-S89: the separable colour timelines (issue #730) ------------------
  //
  // ⭐ The format has five slot colour timelines and the motion spec spelled two
  // of them: an `rgb` and an `alpha` with their own key times, and an `rgb2`,
  // were each a `SLOT_TIMELINE` blocker in `ingest` and a compile refusal in a
  // spec. They are not spellings of `rgba`. Each poses a SUBSET of the slot's
  // colour and leaves the rest where it was, so folding an `rgb` and an `alpha`
  // into one `rgba` states each channel at the other's key times — a value
  // nobody keyed — and a lone `alpha` has no `rgba` spelling at all.
  //
  // ⚠️ The rig gives both slots a setup colour whose alpha is not 1, and the
  // expected setup channels are read off those two strings rather than typed,
  // because "leaves the alpha alone" is only visible against an alpha that is
  // not the default. The key values are exact fifths, so every hex channel is a
  // whole byte and the arithmetic below is the spec's.
  {
    const SEPARABLE = 'A45_SEPARABLE_COLOR_TIMELINES_OWN_THEIR_CHANNELS_AND_POSE_AS_WRITTEN';
    const TINT = 'A43_TWO_COLOR_TINT_LOADS_AND_POSES_AS_WRITTEN';
    const BLOCK_COLOR = 'ffffff99';
    const MARKER_COLOR = 'ffffffcc';
    const separableSlots = (markerDark: boolean): Record<string, unknown> => ({
      slots: [
        { name: 'block', bone: 'block', attachment: 'block', color: BLOCK_COLOR },
        { name: 'marker', bone: 'block', attachment: 'marker', color: MARKER_COLOR, ...(markerDark ? { dark: '204060' } : {}) },
      ],
    });
    const separableRig = writeProbeRig(separableSlots(true));
    const hexChannels = (hex: string): number[] =>
      Array.from({ length: hex.length / 2 }, (_, i) => Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16) / 255);
    const blockSetup = hexChannels(BLOCK_COLOR);
    const markerSetup = hexChannels(MARKER_COLOR);
    const rgbTrack = { slot: 'block', property: 'rgb', keys: [{ t: 0, v: [1, 1, 1], ease: 'soft' }, { t: 1, v: [0.2, 0.4, 0.6] }] };
    const alphaTrack = { slot: 'block', property: 'alpha', keys: [{ t: 0.5, v: [1] }, { t: 1.5, v: [0.2] }] };
    const rgb2Track = {
      slot: 'marker',
      property: 'rgb2',
      keys: [{ t: 0, v: [1, 1, 1, 0, 0, 0], ease: 'soft' }, { t: 1, v: [0.8, 0.6, 0.4, 0.2, 0.4, 0.6] }],
    };
    // The duration is the last key's, read off the tracks, because `compile`
    // refuses a declared duration its keys do not reach.
    const separableMotion = (tracks: Array<{ keys: Array<{ t: number }> }>): Record<string, unknown> => ({
      ...STATIC_MOTION,
      easings: { soft: [0.42, 0, 0.58, 1] },
      animations: { split: { duration: Math.max(...tracks.flatMap((track) => track.keys.map((k) => k.t))), loop: false, tracks } },
    });
    const emitSeparable = (dirs: ProbeDirs, motion: Record<string, unknown>): ReturnType<typeof compile> => {
      const motionPath = join(dirs.dir, 'probe.motion.json');
      writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
      return compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    };
    const emittedSlot = (result: ReturnType<typeof compile>, slot: string): Record<string, Array<Record<string, unknown>>> => {
      const skeleton = JSON.parse(result.skeletonText) as {
        animations?: Record<string, { slots?: Record<string, Record<string, Array<Record<string, unknown>>>> }>;
      };
      return skeleton.animations?.split?.slots?.[slot] ?? {};
    };
    /** The loaded animation's timelines on one slot, by class, as spine-core built them. */
    const loadedOn = (result: ReturnType<typeof compile>, slot: string): string[] => {
      const data = posableFromText(result.skeletonText, result.atlasText, separableRig.outDir).data;
      const index = data.findSlot(slot)?.index ?? -1;
      return (data.findAnimation('split')?.timelines ?? [])
        .filter((t) => (t as unknown as { slotIndex?: number }).slotIndex === index)
        .map((t) => t.constructor.name);
    };
    /** The animation alone on track 0, stepped to one time, as a player poses it. */
    const posedAt = (
      result: ReturnType<typeof compile>,
      slot: string,
      time: number,
    ): { light: number[]; dark: number[] | null } => {
      const data = posableFromText(result.skeletonText, result.atlasText, separableRig.outDir).data;
      const skeleton = new Skeleton(data);
      const state = new AnimationState(new AnimationStateData(data));
      state.setAnimation(0, 'split', false);
      skeleton.setupPose();
      state.update(time);
      state.apply(skeleton);
      const pose = skeleton.findSlot(slot)!.appliedPose;
      return {
        light: [pose.color.r, pose.color.g, pose.color.b, pose.color.a],
        dark: pose.darkColor ? [pose.darkColor.r, pose.darkColor.g, pose.darkColor.b] : null,
      };
    };
    const shown = (c: readonly number[] | null): string => (c === null ? 'none' : `(${c.map((n) => n.toFixed(4)).join(', ')})`);
    const same = (a: readonly number[] | null, b: readonly number[]): boolean =>
      a !== null && a.length === b.length && a.every((n, i) => Math.abs(n - b[i]) <= 1 / 510);
    const detailsOf = (report: ReturnType<typeof validate>, assertion: string): string[] =>
      report.failures.filter((f) => f.assertion === assertion).map((f) => f.detail);

    const allThree = separableMotion([rgbTrack, alphaTrack, rgb2Track]);
    const correct = gateProbe(separableRig, allThree);
    say(
      'S82_A_RIG_KEYING_RGB_ALPHA_AND_RGB2_IS_GREEN_AND_BOTH_COLOUR_RULES_MEASURED_IT',
      correct.failures.length === 0 && correct.passed.includes(SEPARABLE) && correct.passed.includes(TINT),
      correct.failures.length === 0
        ? `A45 ${correct.passed.includes(SEPARABLE) ? 'ran and held' : 'did NOT run'} and A43 ` +
          `${correct.passed.includes(TINT) ? 'ran and held' : 'did NOT run'} on a rig keying rgb and alpha on one slot ` +
          `and rgb2 on another; ${correct.passed.length} assertion(s) passed, ${correct.skipped.length} skipped`
        : `[${correct.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
      'the positive control the plants below are worth nothing without, and the first rig in this file to key any ' +
        'of the three: a green here is also the statement that `rgb` and `alpha` on ONE slot — the card\'s own ' +
        'shape, two timelines on their own key times — reach the gate without any rule objecting to the pair',
    );

    const split = emitSeparable(separableRig, allThree);
    const block = emittedSlot(split, 'block');
    const blockClasses = loadedOn(split, 'block');
    const rgbKeys = block.rgb ?? [];
    // t=0 is an rgb key and lies before the alpha's first key; t=1.5 is an
    // alpha key and lies past the rgb's last. Each is a time only one of the
    // two timelines keys, which is where "leaves the other channel alone" is
    // visible at all.
    const atRgbKey = posedAt(split, 'block', rgbTrack.keys[0].t);
    const atAlphaKey = posedAt(split, 'block', alphaTrack.keys[1].t);
    const rgbProbes = [
      ...(Object.keys(block).join(',') === 'rgb,alpha' ? [] : [`slot "block" emitted [${Object.keys(block).join(', ')}], and the spec keys rgb then alpha`]),
      ...(rgbKeys.length === rgbTrack.keys.length && rgbKeys.every((k) => typeof k.color === 'string' && /^[0-9a-f]{6}$/.test(k.color))
        ? []
        : [`the rgb keys are ${JSON.stringify(rgbKeys)} — an rgb key is \`color\` in six hex digits`]),
      ...(Array.isArray(rgbKeys[0]?.curve) && (rgbKeys[0].curve as unknown[]).length === 4 * 3
        ? []
        : [`the eased rgb key carries curve ${JSON.stringify(rgbKeys[0]?.curve)}, and three channels take twelve numbers`]),
      ...(blockClasses.includes('RGBTimeline') && !blockClasses.includes('RGBATimeline')
        ? []
        : [`spine-core loaded [${blockClasses.join(', ')}] for slot "block"`]),
      ...(same(atRgbKey.light.slice(0, 3), rgbTrack.keys[0].v) ? [] : [`at the rgb key t=${rgbTrack.keys[0].t} rgb is ${shown(atRgbKey.light.slice(0, 3))}`]),
      ...(same([atRgbKey.light[3]], [blockSetup[3]])
        ? []
        : [`at t=${rgbTrack.keys[0].t}, before the alpha's first key, alpha is ${shown([atRgbKey.light[3]])} and not the setup's ${shown([blockSetup[3]])}`]),
      ...(same(atAlphaKey.light.slice(0, 3), rgbTrack.keys[1].v)
        ? []
        : [`at the alpha key t=${alphaTrack.keys[1].t}, past the rgb's last key, rgb is ${shown(atAlphaKey.light.slice(0, 3))}`]),
    ];
    const rgbHeld = rgbProbes.length === 0;
    say(
      'S83_AN_RGB_TRACK_IS_EMITTED_AS_ITSELF_AND_LEAVES_THE_ALPHA_TO_THE_TIMELINE_THAT_KEYS_IT',
      rgbHeld,
      probeDetail(
        rgbHeld,
        rgbProbes,
        `slot "block" emitted [${Object.keys(block).join(', ')}], loaded as [${blockClasses.join(', ')}]; posed at ` +
          `t=${rgbTrack.keys[0].t} ${shown(atRgbKey.light)} with the setup alpha ${shown([blockSetup[3]])} standing, and at ` +
          `t=${alphaTrack.keys[1].t} ${shown(atAlphaKey.light)} with the rgb held at its last key`,
        (count) => `${count} thing(s) the rgb track did not do:`,
      ),
      'the card\'s shape exactly: the two channels on two timelines with their own key times. An emitter that ' +
        'folded them into one `rgba` would have to write an alpha at t=0 and an rgb at t=1.5, which are values ' +
        'nobody keyed — and the first of those is the setup alpha only by accident of this spec. The loaded class ' +
        'is read here rather than at the gate because against the linked parser it cannot come out any other way',
    );

    const alone = emitSeparable(separableRig, separableMotion([alphaTrack]));
    const aloneKeys = emittedSlot(alone, 'block').alpha ?? [];
    const aloneClasses = loadedOn(alone, 'block');
    const beforeAlpha = posedAt(alone, 'block', 0);
    const atLastAlpha = posedAt(alone, 'block', alphaTrack.keys[1].t);
    const aloneProbes = [
      ...(aloneKeys.length === alphaTrack.keys.length &&
      aloneKeys.every((k, i) => k.value === alphaTrack.keys[i].v[0] && k.color === undefined)
        ? []
        : [`the alpha keys are ${JSON.stringify(aloneKeys)} — an alpha key is a number in \`value\``]),
      ...(Object.keys(emittedSlot(alone, 'block')).join(',') === 'alpha' ? [] : ['the slot emitted a timeline besides the alpha']),
      ...(aloneClasses.join(',') === 'AlphaTimeline' ? [] : [`spine-core loaded [${aloneClasses.join(', ')}] for slot "block"`]),
      ...(same(beforeAlpha.light, blockSetup) ? [] : [`at t=0, before the first key, the colour is ${shown(beforeAlpha.light)}`]),
      ...(same([atLastAlpha.light[3]], alphaTrack.keys[1].v) ? [] : [`at the last key the alpha is ${shown([atLastAlpha.light[3]])}`]),
      ...(same(atLastAlpha.light.slice(0, 3), blockSetup.slice(0, 3))
        ? []
        : [`at the last key the rgb is ${shown(atLastAlpha.light.slice(0, 3))}, and nothing keys it`]),
    ];
    const aloneHeld = aloneProbes.length === 0;
    say(
      'S84_AN_ALPHA_KEYED_ALONE_IS_ONE_NUMBER_PER_KEY_AND_POSES_NOTHING_ELSE',
      aloneHeld,
      probeDetail(
        aloneHeld,
        aloneProbes,
        `emitted ${JSON.stringify(aloneKeys)}, loaded as [${aloneClasses.join(', ')}]; posed ${shown(beforeAlpha.light)} ` +
          `before its first key and ${shown(atLastAlpha.light)} at its last, the rgb at the setup's ` +
          `${shown(blockSetup.slice(0, 3))} throughout`,
        (count) => `${count} thing(s) the alpha track did not do:`,
      ),
      'the timeline with no `rgba` spelling at all: an `rgba` key poses the light rgb too, so a fade written that ' +
        'way pins the colour of whatever else tints the slot. It is also the one colour shape stored as a number ' +
        'rather than a byte, which is why the keys are compared to the spec\'s own `v` and not to a hex',
    );

    const marker = emittedSlot(split, 'marker');
    const markerKeys = marker.rgb2 ?? [];
    const markerClasses = loadedOn(split, 'marker');
    const atTint = posedAt(split, 'marker', rgb2Track.keys[1].t);
    const tintProbes = [
      ...(Object.keys(marker).join(',') === 'rgb2' ? [] : [`slot "marker" emitted [${Object.keys(marker).join(', ')}]`]),
      ...(markerKeys.every((k) => /^[0-9a-f]{6}$/.test(String(k.light)) && /^[0-9a-f]{6}$/.test(String(k.dark)))
        ? []
        : [`the rgb2 keys are ${JSON.stringify(markerKeys)} — light and dark are six hex digits each`]),
      ...(Array.isArray(markerKeys[0]?.curve) && (markerKeys[0].curve as unknown[]).length === 4 * 6
        ? []
        : [`the eased rgb2 key carries curve ${JSON.stringify(markerKeys[0]?.curve)}, and six channels take 24 numbers`]),
      ...(markerClasses.join(',') === 'RGB2Timeline' ? [] : [`spine-core loaded [${markerClasses.join(', ')}] for slot "marker"`]),
      ...(same(atTint.light.slice(0, 3), rgb2Track.keys[1].v.slice(0, 3)) ? [] : [`the light rgb posed ${shown(atTint.light.slice(0, 3))}`]),
      ...(same(atTint.dark, rgb2Track.keys[1].v.slice(3, 6)) ? [] : [`the dark colour posed ${shown(atTint.dark)}`]),
      ...(same([atTint.light[3]], [markerSetup[3]])
        ? []
        : [`the light alpha posed ${shown([atTint.light[3]])}, and an rgb2 leaves the setup's ${shown([markerSetup[3]])}`]),
    ];
    const tintHeld = tintProbes.length === 0;
    say(
      'S85_AN_RGB2_TRACK_ON_A_SLOT_WITH_A_DARK_IS_EMITTED_AS_ITSELF_AND_LEAVES_THE_LIGHT_ALPHA',
      tintHeld,
      probeDetail(
        tintHeld,
        tintProbes,
        `slot "marker" emitted rgb2 ${JSON.stringify(markerKeys.map((k) => ({ light: k.light, dark: k.dark })))}, loaded as ` +
          `[${markerClasses.join(', ')}]; posed at t=${rgb2Track.keys[1].t} light ${shown(atTint.light)}, dark ${shown(atTint.dark)}`,
        (count) => `${count} thing(s) the rgb2 track did not do:`,
      ),
      'the two-colour tint with the light alpha left out, and the alpha is the half worth a clause: `rgba2` would ' +
        'have to state one, and the setup\'s is not 1 here precisely so that a folded emission would show',
    );

    const darkless = writeProbeRig(separableSlots(false));
    const darklessRefusal = refusal(darkless, separableMotion([rgb2Track]));
    const orphan = gateProbeArtifacts(
      separableRig,
      separableMotion([rgb2Track]),
      (skeleton) => {
        for (const slot of (skeleton.slots ?? []) as Array<Record<string, unknown>>) delete slot.dark;
      },
      'spine',
      // Every slot's `dark` taken out of the document too (issue #1025, cut 4c-3).
      { forge: (doc) => { for (const slot of doc.slots as Array<Record<string, unknown>>) delete slot.dark; } },
    );
    const orphanDetails = detailsOf(orphan, TINT);
    const orphanProbes = [
      ...(darklessRefusal !== null &&
      darklessRefusal.includes('slot "marker" declares no setup "dark"') &&
      darklessRefusal.includes('an "rgb2" timeline poses a slot\'s dark colour') &&
      darklessRefusal.includes('key "rgb" if only the light colour moves')
        ? []
        : [`the compile ${darklessRefusal === null ? 'went through' : `was refused with: ${darklessRefusal}`}`]),
      ...(orphanDetails.some((d) => d.includes('slot "marker" rgb2: slot "marker" declares no setup "dark"') && d.includes('or key "rgb"'))
        ? []
        : [`A43 did not name the forged pairing: [${orphanDetails.join('; ')}]`]),
      ...(orphanDetails.every((d) => !d.startsWith('threw:')) ? [] : ['A43 threw instead of reporting']),
    ];
    const orphanHeld = orphanProbes.length === 0;
    say(
      'S86_AN_RGB2_TRACK_ON_A_SLOT_WITH_NO_DARK_IS_REFUSED_AT_COMPILE_AND_NAMED_AT_THE_GATE',
      orphanHeld,
      probeDetail(
        orphanHeld,
        orphanProbes,
        `compile: ${darklessRefusal}\n          gate: ${orphanDetails.join('; ')}`,
        (count) => `${count} thing(s) the refusal did not do:`,
      ),
      'measured before the refusal was written, on a forged file: it loads, `setupPose.darkColor` is null, and ' +
        '`state.apply` throws `TypeError: null is not an object (evaluating \'dark.r = …\')` inside ' +
        '`RGB2Timeline.apply1` — the same crash in the consumer\'s process `rgba2` was refused for (#690), so the same ' +
        'refusal, with the light-only sibling named as the way out',
    );

    const overlapping = refusal(
      separableRig,
      separableMotion([{ slot: 'block', property: 'rgba', keys: [{ t: 0, v: [1, 1, 1, 1] }, { t: 1, v: [0.2, 0.4, 0.6, 1] }] }, alphaTrack]),
    );
    const darkTwice = refusal(separableRig, separableMotion([{ ...rgb2Track, property: 'rgba2', keys: rgb2Track.keys.map((k) => ({ ...k, v: [...k.v.slice(0, 3), 1, ...k.v.slice(3)] })) }, rgb2Track]));
    const overlapProbes = [
      ...(overlapping !== null && overlapping.includes('tracks "rgba" and "alpha" both key the slot\'s alpha')
        ? []
        : [`rgba beside alpha ${overlapping === null ? 'COMPILED' : `was refused with: ${overlapping}`}`]),
      ...(overlapping !== null && overlapping.includes('slot "block"') ? [] : ['the refusal does not name the slot']),
      ...(darkTwice !== null && darkTwice.includes('tracks "rgba2" and "rgb2" both key the slot\'s light rgb and dark colour')
        ? []
        : [`rgba2 beside rgb2 ${darkTwice === null ? 'COMPILED' : `was refused with: ${darkTwice}`}`]),
      ...(correct.failures.length === 0 ? [] : ['the pair that shares no channel — rgb beside alpha — is not green, so this refusal proves nothing']),
    ];
    const overlapHeld = overlapProbes.length === 0;
    say(
      'S87_TWO_TRACKS_OF_ONE_SLOT_THAT_POSE_A_SHARED_CHANNEL_ARE_REFUSED_WITH_BOTH_NAMED',
      overlapHeld,
      probeDetail(overlapHeld, overlapProbes, `${overlapping}\n          ${darkTwice}`, (count) => `${count} thing(s) the refusal did not do:`),
      'the pair the claim check cannot see — `rgba` and `alpha` are two properties — and the one the new tracks make ' +
        'reachable: each colour timeline poses its channels at every time, setup value included, so the later ' +
        'overwrites the earlier everywhere and one track\'s keys are read by nothing. `S82` is the other side: `rgb` ' +
        'beside `alpha` and `rgb2` beside nothing share no channel and are green',
    );

    // The converter defect the card names, forged into the emitted file: the
    // `rgb` timeline rewritten as `rgba` carrying the SETUP alpha — read off the
    // emitted slot, so the plant states no number of its own — once before the
    // `alpha` it kept and once after, because which of the two survives is the
    // file order and a rule that saw only one order would be half a rule.
    const setupAlphaHex = BLOCK_COLOR.slice(6, 8);
    // The eased key's twelve-number curve goes with it: a converter that widened
    // the colour would widen the curve too, and leaving a three-channel curve on
    // a four-channel key would put `A05` in this report for a reason that is not
    // the plant's.
    const asRgbaKey = (k: Record<string, unknown>): Record<string, unknown> => {
      const key: Record<string, unknown> = { ...k, color: `${String(k.color)}${setupAlphaHex}` };
      delete key.curve;
      return key;
    };
    const asRgba = (order: 'before' | 'after') =>
      gateProbeArtifacts(
        separableRig,
        allThree,
        (skeleton) => {
          const slots = (skeleton.animations as Record<string, { slots: Record<string, Record<string, unknown>> }>).split.slots;
          const rgb = (slots.block?.rgb ?? []) as Array<Record<string, unknown>>;
          const rgba = rgb.map((k) => asRgbaKey(k));
          slots.block = order === 'before' ? { rgba, alpha: slots.block.alpha } : { alpha: slots.block.alpha, rgba };
        },
        'spine',
        // The same rewrite in the document's timelines, in the same order (issue #1025).
        {
          forge: (doc) => {
            const timelines = docSlotTimelines(doc, 'split', 'block');
            const rgba = { name: 'rgba', keys: docKeys(timelines, 'rgb').map((k) => asRgbaKey(k)) };
            const alpha = { name: 'alpha', keys: docKeys(timelines, 'alpha') };
            timelines.splice(0, timelines.length, ...(order === 'before' ? [rgba, alpha] : [alpha, rgba]));
          },
        },
      );
    const before = detailsOf(asRgba('before'), SEPARABLE);
    const after = detailsOf(asRgba('after'), SEPARABLE);
    const lone = gateProbeArtifacts(separableRig, separableMotion([rgbTrack]), (skeleton) => {
      const slots = (skeleton.animations as Record<string, { slots: Record<string, Record<string, unknown>> }>).split.slots;
      const rgb = (slots.block?.rgb ?? []) as Array<Record<string, unknown>>;
      slots.block = { rgba: rgb.map((k) => asRgbaKey(k)) };
    });
    const loneSkip = lone.skipped.find((s) => s.assertion === SEPARABLE);
    const nanKey = gateProbeArtifacts(
      separableRig,
      allThree,
      (skeleton) => {
        const slots = (skeleton.animations as Record<string, { slots: Record<string, Record<string, Array<Record<string, unknown>>>> }>).split.slots;
        const key = slots.block?.rgb?.[1];
        if (key !== undefined) key.color = 'zz6699';
      },
      'spine',
      { forge: (doc) => void (docKeys(docSlotTimelines(doc, 'split', 'block'), 'rgb')[1].color = 'zz6699') },
    );
    const nanDetails = detailsOf(nanKey, SEPARABLE);
    const repeated = gateProbeArtifacts(
      separableRig,
      allThree,
      (skeleton) => {
        const slots = (skeleton.animations as Record<string, { slots: Record<string, Record<string, Array<Record<string, unknown>>>> }>).split.slots;
        const keys = slots.block?.alpha ?? [];
        if (keys.length > 0) keys.push({ ...keys[keys.length - 1], value: keys[0].value });
      },
      'spine',
      {
        forge: (doc) => {
          const keys = docKeys(docSlotTimelines(doc, 'split', 'block'), 'alpha');
          keys.push({ ...keys[keys.length - 1], value: keys[0].value });
        },
      },
    );
    const repeatedDetails = detailsOf(repeated, SEPARABLE);
    const mutantProbes = [
      ...(before.some((d) => d.includes('"rgba" and "alpha" both key the alpha') && d.includes('so "alpha", which the file states last, overwrites "rgba"'))
        ? []
        : [`rgba written before the alpha: [${before.join('; ') || 'A45 did not fail'}]`]),
      ...(after.some((d) => d.includes('"alpha" and "rgba" both key the alpha') && d.includes('so "rgba", which the file states last, overwrites "alpha"'))
        ? []
        : [`rgba written after the alpha: [${after.join('; ') || 'A45 did not fail'}]`]),
      ...(loneSkip !== undefined && loneSkip.reason === SKIP_NO_SEPARABLE_COLOR && lone.failures.length === 0
        ? []
        : [`the lone rgb written as rgba is ${loneSkip ? `skipped for "${loneSkip.reason}"` : 'not skipped'} with ${lone.failures.length} failure(s)`]),
      ...(nanDetails.some((d) => d.includes('slot "block" rgb (t=1)') && d.includes('"zz6699"') && d.includes('NaN'))
        ? []
        : [`a key colour the parser reads as NaN: [${nanDetails.join('; ') || 'A45 did not fail'}]`]),
      ...(repeatedDetails.some((d) => d.includes('slot "block" alpha (t=1.5)') && d.includes('alpha posed'))
        ? []
        : [`a key whose time the next key repeats: [${repeatedDetails.join('; ') || 'A45 did not fail'}]`]),
    ];
    const mutantHeld = mutantProbes.length === 0;
    say(
      'S88_AN_RGB_WRITTEN_AS_RGBA_BESIDE_THE_ALPHA_IT_KEPT_IS_RED_AT_THE_GATE_IN_EITHER_ORDER',
      mutantHeld,
      probeDetail(
        mutantHeld,
        mutantProbes,
        `${before[0]}\n          ${after[0]}\n          ${nanDetails[0]}\n          ${repeatedDetails[0]}\n          ` +
          `the lone rgb written as rgba: skipped — ${loneSkip?.reason}`,
        (count) => `${count} thing(s) A45 did not see:`,
      ),
      'the gate half of the card\'s mutant, and the SKIP is the half that says what it cannot be: an `rgb` alone ' +
        'rewritten as `rgba` with the setup alpha IS a correct `rgba`, which an author holding the alpha would also ' +
        'write, so nothing reading the file can call it wrong — the difference shows only under another track that ' +
        'moves the alpha, which is the consumer\'s composing. Beside the alpha it kept, it is a channel keyed twice, ' +
        'and that loads in silence in both orders. The last two plants are the pose clause: a colour that is not ' +
        'hex loads as NaN, and a key whose time another key repeats is read by nothing',
    );

    // The channel table the compiler and A45 share, held to the runtime that
    // is its only authority. `SLOT_COLOR_CHANNELS` is typed in `timelines.ts`
    // because the compiler links no runtime; the ids come from constructing
    // each class, which is the one reading that is not a restatement.
    const idNames: Record<string, string> = { [Property.rgb]: 'rgb', [Property.alpha]: 'alpha', [Property.rgb2]: 'dark' };
    const classes: Record<string, new (frames: number, bezier: number, slot: number) => { getPropertyIds(): string[] }> = {
      rgba: RGBATimeline,
      rgb: RGBTimeline,
      alpha: AlphaTimeline,
      rgba2: RGBA2Timeline,
      rgb2: RGB2Timeline,
    };
    const tableProbes = [
      ...Object.entries(classes).flatMap(([name, Timeline]) => {
        const runtime = new Timeline(1, 0, 0)
          .getPropertyIds()
          .map((id) => idNames[id.split('|')[0]] ?? `unknown id ${id}`)
          .sort()
          .join(', ');
        const table = [...(SLOT_COLOR_CHANNELS[name] ?? [])].sort().join(', ');
        return runtime === table ? [] : [`"${name}": the runtime poses [${runtime}] and the table says [${table}]`];
      }),
      ...Object.keys(SLOT_COLOR_CHANNELS)
        .filter((name) => !(name in classes))
        .map((name) => `the table names "${name}", which is no colour timeline this control constructs`),
      ...Object.keys(CHANNELS_BY_KIND.slot)
        .filter((name) => name !== 'attachment' && !(name in SLOT_COLOR_CHANNELS))
        .map((name) => `the format's slot timeline "${name}" is not in the table`),
    ];
    const tableHeld = tableProbes.length === 0;
    say(
      'S89_THE_CHANNEL_TABLE_THE_COMPILER_AND_A45_SHARE_IS_THE_RUNTIMES_OWN_PROPERTY_IDS',
      tableHeld,
      probeDetail(
        tableHeld,
        tableProbes,
        Object.entries(SLOT_COLOR_CHANNELS)
          .map(([name, channels]) => `${name} → ${channels.join('+')}`)
          .join(', '),
        (count) => `${count} row(s) the runtime contradicts:`,
      ),
      'one table decides two refusals — the compile error for two tracks sharing a channel and A45\'s clause for ' +
        'the same pair in a foreign file — so it has to be the runtime\'s fact and not a reading of it. The format ' +
        'side is checked too: a sixth colour timeline added to the catalogue and not to this table would be a pair ' +
        'neither refusal could see',
    );
  }

  // --- S90: a stated absence beats a manifest's crop (issue #714) ----------
  //
  // AUTHORING §3.1 has said since #578 that `"width": null, "height": null`
  // BEATS a manifest's crop, and nothing measured it: S36's probe has no
  // manifest, so the crop was never there to be beaten. The articulated fixture
  // states no stage of its own, so its crop IS its stage — which makes it the
  // one rig here where the precedence decides a byte.
  {
    const root = buildRootIn(ARTICULATED.dir, 'rigc-stageless-crop-');
    const crop = (JSON.parse(readFileSync(ARTICULATED.manifestPath, 'utf8')) as { crop?: { w?: unknown; h?: unknown } }).crop;
    const stagedOpts: Options = { ...optsForFixture(ARTICULATED), outDir: join(root, 'staged') };
    mkdirSync(stagedOpts.outDir, { recursive: true });
    const stagelessOpts = stagelessOptionsFor(ARTICULATED, root, 'stageless');
    const staged = compile(stagedOpts);
    const stageless = compile(stagelessOpts);
    // The stage is the model's since issue #907 — the header carries the setup-pose bounding box.
    const stagedStage = staged.model.stage;
    const gate = validate({
      skeletonText: stageless.skeletonText,
      atlasText: stageless.atlasText,
      atlasDir: stagelessOpts.outDir,
      declaredDurations: stageless.declaredDurations,
      modelText: threadedModel(stageless, stageless.atlasText),
      rig: stageless.rig,
      profile: 'rig-play',
    });
    const bodyOf = (text: string): string => {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      delete parsed.skeleton;
      return JSON.stringify(parsed);
    };
    const cropProbes = [
      ...(typeof crop?.w === 'number' && typeof crop?.h === 'number'
        ? []
        : ['the fixture\'s manifest states no crop, so there is nothing for the absence to beat']),
      ...(stagedStage?.width === crop?.w && stagedStage?.height === crop?.h
        ? []
        : [`the fixture's own build states the stage ${String(stagedStage?.width)}x${String(stagedStage?.height)}, not its crop — the crop is not its stage and this case measures no precedence`]),
      ...(stageFieldsOf(stageless.skeletonText).length === 0
        ? []
        : [`the stageless build still carries [${stageFieldsOf(stageless.skeletonText).join(', ')}] — the crop won over the stated absence`]),
      ...gate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 120)}`),
      ...(gate.skipped.some((s) => s.assertion === 'A14_NO_FULL_FRAME_MESH') ? [] : ['A14 did not SKIP on the stageless build']),
      ...(stageless.atlasText === staged.atlasText ? [] : ['the atlas moved, and the stage is not an atlas fact']),
      ...(bodyOf(stageless.skeletonText) === bodyOf(staged.skeletonText)
        ? []
        : ['something outside the header moved between the two builds, and the stage is only a header fact']),
    ];
    const cropHeld = cropProbes.length === 0;
    say(
      'S90_A_STATED_ABSENCE_BEATS_THE_MANIFEST_CROP_AND_MOVES_NOTHING_BUT_THE_HEADER',
      cropHeld,
      probeDetail(
        cropHeld,
        cropProbes,
        `the fixture's crop ${String(crop?.w)}x${String(crop?.h)} is its stage when the rig states none; with ` +
          `\`"width": null, "height": null\` the header is {${Object.keys(JSON.parse(stageless.skeletonText).skeleton).join(', ')}}, ` +
          `the gate ran ${gate.passed.length} assertion(s) with 0 failures under rig-play and A14 skipped, and ` +
          'the atlas and every section below the header are the staged build\'s, byte for byte',
        (count) => `${count} thing(s) the stated absence did not do against a crop:`,
      ),
      'the rig spec is where a claim about the skeleton is made and the manifest records what the art measured, ' +
        'so a claim beats a record — AUTHORING §3.1 said so and no case put a crop in front of it. The body ' +
        'comparison is the half that keeps the claim narrow: a stage is four header fields, so declaring none ' +
        'may move those and nothing else',
    );
  }

  // --- S91-S92: a key is posed where the runtime stores it (issue #771) -----
  //
  // 🚨 spine-core keeps every key time in a `Float32Array`, and a time the float
  // cannot hold exactly is stored at the nearest one — which for the two times
  // below is LATER than the double the file states. `A43`, `A45` and `A46`
  // step the animation to a key's own time and read the pose, so for as long as
  // they stepped to the file's number they posed one float step BEFORE the key:
  // before a first key that is the setup value, and past a stepped key it is
  // the key before. `ingest_probe`'s `alpha` key at 0.2 was refused that way as
  // `alpha posed 1.0000, the key states value 0.4` on a file every player shows
  // correctly from the stored key on (IG72 now holds that probe's build).
  //
  // ⚠️ The two times are CHOSEN, and the one property they are chosen for is
  // derived rather than trusted: a time the float stores exactly or rounds
  // down tests nothing here, and the case says so instead of passing. Both
  // shapes are on every rule — a first key at the late time, and a stepped key
  // followed by one at it — and every key value is an exact fifth.
  {
    const SEPARABLE = 'A45_SEPARABLE_COLOR_TIMELINES_OWN_THEIR_CHANNELS_AND_POSE_AS_WRITTEN';
    const TINT = 'A43_TWO_COLOR_TINT_LOADS_AND_POSES_AS_WRITTEN';
    const SERIES = 'A46_SEQUENCE_ATTACHMENTS_SHOW_THE_FRAME_THE_FILE_STATES';
    const LATE_FIRST = 0.2;
    const LATE_NEXT = 0.6;
    const storedEarly = [LATE_FIRST, LATE_NEXT].filter((t) => !(Math.fround(t) > t));
    const storedRig = writeProbeRig({
      slots: [
        { name: 'block', bone: 'block', attachment: 'block' },
        { name: 'marker', bone: 'block', attachment: 'marker', dark: '204060' },
      ],
    });
    const storedTracks = [
      { slot: 'block', property: 'alpha', keys: [{ t: LATE_FIRST, v: [0.4] }, { t: 1, v: [0.8] }] },
      { slot: 'block', property: 'rgb', keys: [{ t: 0, v: [1, 0.8, 0.6], ease: 'stepped' }, { t: LATE_NEXT, v: [0.2, 0.4, 1] }] },
      {
        slot: 'marker',
        property: 'rgba2',
        keys: [
          { t: LATE_FIRST, v: [1, 0.8, 0.6, 0.4, 0.2, 0.4, 0.6], ease: 'stepped' },
          { t: LATE_NEXT, v: [0.6, 0.4, 0.2, 0.8, 1, 0.8, 0.6] },
        ],
      },
    ];
    const storedMotion = { ...STATIC_MOTION, animations: { stored: { duration: 1, loop: false, tracks: storedTracks } } };
    const colourGate = gateProbe(storedRig, storedMotion);
    const seriesProbe = writeSeriesProbe({}, [{ t: LATE_FIRST, mode: 'hold', index: SERIES_COUNT - 1 }]);
    const storedSeries = buildSeriesProbe(seriesProbe);
    const seriesGate = storedSeries.report;
    const storedProbes = [
      ...storedEarly.map((t) => `the float stores ${t} at ${Math.fround(t)}, which is not later than ${t}, so this case measures nothing at it`),
      ...colourGate.failures.map((f) => `${f.assertion}: ${f.detail}`),
      ...[SEPARABLE, TINT].filter((name) => !colourGate.passed.includes(name)).map((name) => `${name} did not run and hold on the colour probe`),
      ...(seriesGate === null ? [`the series probe was refused at compile: ${storedSeries.message}`] : []),
      ...(seriesGate?.failures ?? []).map((f) => `${f.assertion}: ${f.detail}`),
      ...(seriesGate === null || seriesGate.passed.includes(SERIES) ? [] : [`${SERIES} did not run and hold on the series probe`]),
    ];
    const storedHeld = storedProbes.length === 0;
    say(
      'S91_A_KEY_AT_A_TIME_THE_FLOAT_STORES_LATER_IS_POSED_AT_THE_KEY_BY_EVERY_RULE_THAT_POSES_ONE',
      storedHeld,
      probeDetail(
        storedHeld,
        storedProbes,
        `keys at ${LATE_FIRST} (stored ${Math.fround(LATE_FIRST)}) and ${LATE_NEXT} (stored ${Math.fround(LATE_NEXT)}) — an ` +
          'alpha first key, an rgb after a stepped key, an rgba2 both ways, a hold sequence key — and A45, A43 and A46 ' +
          `each ran and held; ${colourGate.passed.length} and ${seriesGate?.passed.length ?? 0} assertion(s) passed`,
        (count) => `${count} thing(s) posed off the stored key:`,
      ),
      'issue #771: a correct file refused because the gate stepped to the file\'s double and the runtime keeps a ' +
        'float, so the pose read was one float step before the key it judged. A validity rule refusing a file every ' +
        'player shows correctly is the worst direction this gate can be wrong in, and the author has nothing to repair',
    );

    // The near-miss direction: posing at the stored key must not make the rules
    // blind AT those times. Each plant repeats a late first key at its own time
    // with another value — a key time another key repeats is read by nothing,
    // which is clause 2's own shape — so the runtime poses the repeat's value at
    // the key, and each rule must name the ORIGINAL key and the value the repeat
    // poses. On the branch point the same plants fired too, but on the setup
    // value, which is the discrimination: what was posed is in the line.
    //
    // ⚠️ What this adds to S91 is the BLIND direction. A rule that skipped the
    // keys it could not pose clears S91 — a correct file stays green — and
    // only a plant at those keys can see it: measured, with A45 skipping every
    // key whose float differs from its double, S91 held and this went red on
    // the empty alpha half. The alpha's repeat takes the MIDPOINT of the first
    // key and the next, so its segment is sloped and a rule posing a little
    // AFTER the key reads a value off the repeat's here too (S91 sees that
    // direction as well, on its own sloped alpha). The rgba2 and sequence
    // halves repeat the next key's value and frame.
    const show4 = (values: readonly number[]): string => values.map((n) => n.toFixed(4)).join(', ');
    const hexOf = (hex: string): number[] =>
      Array.from({ length: hex.length / 2 }, (_, i) => Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16) / 255);
    type Keys = Array<Record<string, unknown>>;
    type SlotTimelines = Record<string, Record<string, Keys>>;
    const repeatFirst = (keys: Keys, override: Record<string, unknown> = {}): void => {
      keys.splice(1, 0, { ...keys[1], time: keys[0].time, ...override });
    };
    let alphaFirst: unknown = null;
    let alphaRepeat: unknown = null;
    const alphaGate = gateProbeArtifacts(
      storedRig,
      storedMotion,
      (skeleton) => {
        const keys = (skeleton.animations as Record<string, { slots: SlotTimelines }>).stored.slots.block.alpha;
        alphaFirst = keys[0].value;
        alphaRepeat = (Number(keys[0].value) + Number(keys[1].value)) / 2;
        repeatFirst(keys, { value: alphaRepeat });
      },
      'spine',
      {
        forge: (doc) => {
          const keys = docKeys(docSlotTimelines(doc, 'stored', 'block'), 'alpha');
          repeatFirst(keys, { value: (Number(keys[0].value) + Number(keys[1].value)) / 2 });
        },
      },
    );
    let tintNext: unknown = null;
    const tintGate = gateProbeArtifacts(
      storedRig,
      storedMotion,
      (skeleton) => {
        const keys = (skeleton.animations as Record<string, { slots: SlotTimelines }>).stored.slots.marker.rgba2;
        tintNext = keys[1].light;
        repeatFirst(keys);
      },
      'spine',
      // The same repeat, in the document (issue #1025, cut 4c-3).
      docSlotKeysTwin('stored', 'marker', 'rgba2', (keys) => repeatFirst(keys)),
    );
    const seriesPlanted = (() => {
      if (storedSeries.built === null) return null;
      const skeleton = JSON.parse(storedSeries.built.skeletonText) as {
        animations: Record<string, { attachments: Record<string, Record<string, Record<string, { sequence: Keys }>>> }>;
      };
      const keys = skeleton.animations.spark.attachments.default.glint.glint.sequence;
      // One frame below the key's own, which is neither that frame nor the
      // setup frame 0 the branch point showed — so the line tells the three apart.
      const index = Number(keys[0].index) - 1;
      keys.push({ ...keys[0], index });
      return {
        index,
        report: validate({
          skeletonText: `${JSON.stringify(skeleton, null, 2)}\n`,
          atlasText: storedSeries.built.atlasText,
          atlasDir: seriesProbe.dirs.outDir,
          declaredDurations: storedSeries.built.declaredDurations,
          modelText: threadedModel(storedSeries.built, storedSeries.built.atlasText),
          rig: storedSeries.built.rig,
          profile: 'spine',
        }, {
          // The same key pushed onto the document's timeline (issue #1025, cut 4c-3).
          forge: (doc) => {
            const docKeysOf = docAttachmentKeys(doc, 'spark', 'default', 'glint', 'glint', 'sequence');
            docKeysOf.push({ ...docKeysOf[0], index });
          },
        }),
      };
    })();
    const linesOf = (report: ReturnType<typeof validate>, assertion: string): string[] =>
      report.failures.filter((f) => f.assertion === assertion).map((f) => f.detail);
    const alphaLines = linesOf(alphaGate, SEPARABLE);
    const alphaWant = `alpha (t=${LATE_FIRST}): alpha posed ${show4([Number(alphaRepeat)])}, the key states value ${JSON.stringify(alphaFirst)}`;
    const tintLines = linesOf(tintGate, TINT);
    const tintWant = `rgba2 (t=${LATE_FIRST}): light posed (${show4(hexOf(String(tintNext)))})`;
    const seriesLines = seriesPlanted === null ? [] : linesOf(seriesPlanted.report, SERIES);
    const seriesWant = seriesPlanted === null ? '' : `(t=${LATE_FIRST}): the slot shows region ${JSON.stringify(seriesFrame(seriesPlanted.index))}`;
    const onlyAt = (lines: string[], want: string): boolean => lines.length > 0 && lines.every((line) => line.includes(`(t=${LATE_FIRST})`)) && lines.some((line) => line.includes(want));
    const firedProbes = [
      ...(onlyAt(alphaLines, alphaWant) ? [] : [`A45 on a repeated alpha key: [${alphaLines.join(' | ')}], wanted a line with "${alphaWant}" and none at another time`]),
      ...alphaGate.failures.filter((f) => f.assertion !== SEPARABLE).map((f) => `the alpha plant also moved ${f.assertion}: ${f.detail}`),
      ...(onlyAt(tintLines, tintWant) ? [] : [`A43 on a repeated rgba2 key: [${tintLines.join(' | ')}], wanted a line with "${tintWant}" and none at another time`]),
      ...tintGate.failures.filter((f) => f.assertion !== TINT).map((f) => `the rgba2 plant also moved ${f.assertion}: ${f.detail}`),
      ...(seriesPlanted === null ? ['the series probe did not build, so nothing was planted in it'] : []),
      ...(seriesPlanted === null || onlyAt(seriesLines, seriesWant)
        ? []
        : [`A46 on a repeated sequence key: [${seriesLines.join(' | ')}], wanted a line with "${seriesWant}" and none at another time`]),
    ];
    const firedHeld = firedProbes.length === 0;
    say(
      'S92_A_REPEATED_KEY_AT_A_LATE_STORED_TIME_IS_STILL_NAMED_WITH_THE_VALUE_THE_REPEAT_POSES',
      firedHeld,
      probeDetail(
        firedHeld,
        firedProbes,
        `each rule named the key at t=${LATE_FIRST} and the value its repeat poses there — ${alphaLines[0]} · ${tintLines[0]} · ` +
          `${seriesLines[0]}`,
        (count) => `${count} rule(s) that went blind or read the wrong pose at the stored key:`,
      ),
      'the other side of S91: a fix that skipped the keys it could not pose clears S91 as well, because a correct ' +
        'file stays green when nothing is read. What only a rule that poses AT the stored key does is read the ' +
        'repeat\'s value there and name it in the line',
    );
  }

  // --- S93-S97: every emitted number is its float32's shortest name (issue #716)
  //
  // `spine-core` keeps what it samples in a `Float32Array` and the editor writes
  // each number as the shortest decimal that parses back to its float, so that is
  // what the compiler writes too. Six fixed decimals — `r6`, until #716 — kept
  // less than a float below 16 and more than one above it, so a rebuild of an
  // editor export was not the export. Each case below states its inputs and
  // derives the property they are chosen for, so a probe that stopped
  // discriminating says so instead of passing: a value six decimals already
  // spell exactly, or two values that are one float, would measure nothing.
  {
    const sixDecimals = (n: number): number => Math.round(n * 1e6) / 1e6;
    const floatProbe = (bones: Array<Record<string, unknown>>, motion: Record<string, unknown>): CompileResult => {
      const probe = writeProbeRig({ bones: [{ name: 'root' }, ...bones] });
      const motionPath = join(probe.dir, 'probe.motion.json');
      writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
      return compile({ rigPath: probe.rigPath, motionPath, outDir: probe.outDir, imagesDir: probe.dir });
    };
    const blockOf = (result: CompileResult): Record<string, unknown> =>
      (result.skeleton.bones as unknown as Array<Record<string, unknown>>).find((b) => b.name === 'block') ?? {};

    // S93 — the card's red-first: an authored number with more significant
    // digits than six decimals keep. The three are the editor's own spellings
    // quoted in #716, so each is a float's shortest name by the editor's
    // construction, and each is written back as the same text.
    const authored = { x: 0.20835066, y: 1.0185547, rotation: 1.4333333 };
    const authoredBuild = floatProbe([{ name: 'block', parent: 'root', ...authored, length: 12 }], STATIC_MOTION);
    const authoredBone = blockOf(authoredBuild);
    const authoredProbes = Object.entries(authored).flatMap(([field, value]) => [
      ...(sixDecimals(value) === value ? [`${field} ${value} is already six decimals, so it measures nothing`] : []),
      ...(authoredBone[field] === value ? [] : [`${field}: authored ${value}, emitted ${String(authoredBone[field])}`]),
      ...(authoredBuild.skeletonText.includes(`"${field}": ${JSON.stringify(value)}`)
        ? []
        : [`the file does not spell ${field} as ${JSON.stringify(value)}`]),
    ]);
    const authoredHeld = authoredProbes.length === 0;
    say(
      'S93_AN_AUTHORED_NUMBER_WITH_MORE_DIGITS_THAN_SIX_DECIMALS_IS_EMITTED_AS_ITS_FLOATS_SHORTEST_NAME',
      authoredHeld,
      probeDetail(
        authoredHeld,
        authoredProbes,
        `bone "block" authored ${Object.entries(authored).map(([f, v]) => `${f} ${v}`).join(', ')} and emitted ` +
          `${Object.keys(authored).map((f) => `"${f}": ${JSON.stringify(authoredBone[f])}`).join(', ')} — six ` +
          `decimals would have written ${Object.values(authored).map(sixDecimals).join(', ')}`,
      ),
      'issue #716: the editor writes every number as the shortest text naming its float32 and rigc wrote six fixed ' +
        'decimals, so every number an example export spells with more digits came back rewritten, by up to 7e-7, ' +
        'with no LOSS line, and a rebuild of an editor export was not the export',
    );

    // S94 — the defect six decimals made OBSERVABLE: two values it spells alike
    // are one value in the file, so a named easing between them was emitted as a
    // hold (`isHold` compares as emitted) and the animation stood still.
    const [near, far] = [0.20835066, 0.20835071];
    const mergedBuild = floatProbe([{ name: 'block', parent: 'root', length: 12 }], {
      ...STATIC_MOTION,
      easings: { soft: [0.42, 0, 0.58, 1] },
      animations: {
        drift: {
          duration: 1,
          loop: false,
          tracks: [{ bone: 'block', property: 'rotate', keys: [{ t: 0, v: [near], ease: 'soft' }, { t: 1, v: [far] }] }],
        },
      },
    });
    const driftKeys = emittedBoneKeys(mergedBuild, 'drift', 'block', 'rotate');
    const mergedProbes = [
      ...(sixDecimals(near) === sixDecimals(far) ? [] : [`six decimals already tell ${near} from ${far}, so this measures nothing`]),
      ...(Math.fround(near) !== Math.fround(far) ? [] : [`${near} and ${far} are one float32, so the file cannot tell them apart either`]),
      ...(driftKeys.length === 2 ? [] : [`the track emitted ${driftKeys.length} key(s), not 2`]),
      ...(driftKeys[0]?.curve === 'stepped' ? [`the first key was emitted "stepped" — a hold between ${near} and ${far}`] : []),
      ...(Math.fround(Number(driftKeys[0]?.value)) === Math.fround(near) && Math.fround(Number(driftKeys[1]?.value)) === Math.fround(far)
        ? []
        : [`the keys hold ${String(driftKeys[0]?.value)} and ${String(driftKeys[1]?.value)}, not the floats of ${near} and ${far}`]),
    ];
    const mergedHeld = mergedProbes.length === 0;
    say(
      'S94_TWO_VALUES_SIX_DECIMALS_WOULD_MERGE_STAY_TWO_AND_A_NAMED_EASING_BETWEEN_THEM_IS_NOT_A_HOLD',
      mergedHeld,
      probeDetail(
        mergedHeld,
        mergedProbes,
        `rotate keys ${near} → ${far} (six decimals spell both ${sixDecimals(near)}; they are two floats) emitted as ` +
          `${String(driftKeys[0]?.value)} → ${String(driftKeys[1]?.value)} with curve ${JSON.stringify(driftKeys[0]?.curve)}`,
      ),
      'a hold is decided on the emitted values, because the file is what the runtime interpolates. When the ' +
        'emitted values were six decimals, two distinct floats an author wrote became one number and the easing ' +
        'between them became `stepped` — a motion the file could have carried, dropped by the compiler\'s spelling',
    );

    // S95 — `-0` is never emitted, from an authored `-0` (a JSON text can state
    // one; `JSON.stringify` cannot) or from a value the float rounds to zero from
    // below. The emitted text prints "0" either way, so the object is read.
    const signedProbe = writeProbeRig({ bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0.5, rotation: -1e-50, length: 12 }] });
    writeFileSync(signedProbe.rigPath, readFileSync(signedProbe.rigPath, 'utf8').replace('"x": 0.5', '"x": -0'));
    const signedMotion = join(signedProbe.dir, 'probe.motion.json');
    writeFileSync(signedMotion, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const signedBone = blockOf(compile({ rigPath: signedProbe.rigPath, motionPath: signedMotion, outDir: signedProbe.outDir, imagesDir: signedProbe.dir }));
    const signedProbes = [
      ...(Object.is(Math.fround(-1e-50), -0) ? [] : ['-1e-50 does not round to -0 as a float, so the second half measures nothing']),
      // Either +0 or left out: a bone's `x` and `rotation` at 0 are the values
      // the 4.3 parser reads in their absence, so since issue #716 the emitter
      // leaves them out — and what must never appear is a `-0`.
      ...(signedBone.x === undefined || Object.is(signedBone.x, 0) ? [] : [`x: authored -0, emitted ${Object.is(signedBone.x, -0) ? '-0' : String(signedBone.x)}`]),
      ...(signedBone.rotation === undefined || Object.is(signedBone.rotation, 0)
        ? []
        : [`rotation: authored -1e-50, emitted ${Object.is(signedBone.rotation, -0) ? '-0' : String(signedBone.rotation)}`]),
    ];
    const signedHeld = signedProbes.length === 0;
    const spelled = (v: unknown): string => (v === undefined ? 'left out (the parser\'s default)' : Object.is(v, 0) ? '+0' : String(v));
    say(
      'S95_A_NEGATIVE_ZERO_IS_NEVER_EMITTED_WHETHER_AUTHORED_OR_ROUNDED_ONTO',
      signedHeld,
      probeDetail(
        signedHeld,
        signedProbes,
        `an authored \`-0\` and a rotation of -1e-50 (float32 -0) are neither -0 on the emitted bone: x ${spelled(signedBone.x)}, ` +
          `rotation ${spelled(signedBone.rotation)}`,
      ),
      'the one rule the old quantiser\'s header named besides its grid, carried rather than retired: one value, ' +
        'one number, so a comparison with Object.is or a sign test downstream cannot tell two spellings of zero apart',
    );

    // S96 — a value the compiler COMPUTES takes the same formatter: a region
    // lifted out of a pack declaring `scale:` is `originalWidth / scale` wide,
    // and 2 / 0.3 is 6.666666666666667 in doubles. The file says the float it
    // lands on; six decimals said something else.
    const packDir = mkdtempSync(join(harnessTemp(), 'rigc-float-pack-'));
    writeProbePng(join(packDir, 'pack.png'), 16, 16, [40, 60, 90, 255]);
    const texels = { w: 1, h: 2 };
    const packScale = 0.3;
    const packPath = join(packDir, 'pack.atlas');
    writeFileSync(
      packPath,
      `pack.png\n\tsize: 16, 16\n\tfilter: Linear, Linear\n\tscale: ${packScale}\nshade\n\tbounds: 0, 0, ${texels.w}, ${texels.h}\n`,
    );
    const packRig = join(packDir, 'rig.json');
    writeFileSync(
      packRig,
      `${JSON.stringify({
        spec: 'rigc-rig/1',
        name: 'static_probe',
        skeleton: { width: 64, height: 64 },
        bones: [{ name: 'root' }],
        slots: [{ name: 'shade', bone: 'root', attachment: 'shade' }],
        skins: { default: { shade: { shade: { image: 'shade.png' } } } },
      }, null, 2)}\n`,
    );
    const packMotion = join(packDir, 'motion.json');
    writeFileSync(packMotion, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    let region: Record<string, unknown> = {};
    let packRefused: string | null = null;
    try {
      const built = compile({ rigPath: packRig, motionPath: packMotion, outDir: join(packDir, 'spine'), atlasInPath: packPath });
      region = ((built.skeleton.skins as unknown as Array<{ attachments: Record<string, Record<string, Record<string, unknown>>> }>)[0]
        ?.attachments.shade?.shade ?? {});
    } catch (err) {
      packRefused = (err as Error).message;
    }
    const computedProbes = [
      ...(packRefused === null ? [] : [`the pack probe was refused: ${packRefused}`]),
      ...([['width', texels.w], ['height', texels.h]] as const).flatMap(([field, count]) => {
        const exact = count / packScale;
        const emitted = Number(region[field]);
        return [
          ...(Math.fround(exact) === exact ? [`${count} / ${packScale} is already a float, so ${field} measures nothing`] : []),
          ...(Math.fround(sixDecimals(exact)) === Math.fround(exact) ? [`six decimals of ${exact} land on its float, so ${field} measures nothing`] : []),
          ...(Math.fround(emitted) === Math.fround(exact) ? [] : [`${field}: emitted ${String(region[field])}, which is not the float of ${exact}`]),
          ...(emitted !== exact ? [] : [`${field}: emitted the double ${exact} itself`]),
        ];
      }),
    ];
    const computedHeld = computedProbes.length === 0;
    say(
      'S96_A_SIZE_THE_COMPILER_DIVIDES_OUT_OF_A_SCALED_PAGE_IS_EMITTED_AS_THE_FLOAT_IT_LANDS_ON',
      computedHeld,
      probeDetail(
        computedHeld,
        computedProbes,
        `a ${texels.w}x${texels.h}-texel region on a page at \`scale: ${packScale}\` is ${texels.w / packScale} x ` +
          `${texels.h / packScale} in doubles, and is emitted ${String(region.width)} x ${String(region.height)} — the ` +
          `floats it lands on, where six decimals wrote ${sixDecimals(texels.w / packScale)} x ${sixDecimals(texels.h / packScale)}`,
      ),
      'the formatter is the one decision about an emitted number, not a property of carried ones: a computed value ' +
        'that took a second rounding, or none, would be the place a rebuild and its source drift apart first',
    );

    // S97 — the other side of the same rule: above 16 six decimals keep MORE
    // than the float can hold, so the file stated digits the parser throws away.
    const wide = 1234.567891;
    const wideBone = blockOf(floatProbe([{ name: 'block', parent: 'root', x: wide, length: 12 }], STATIC_MOTION));
    const wideProbes = [
      ...(sixDecimals(wide) === wide ? [] : [`${wide} is not six decimals, so it states nothing about them`]),
      ...(Math.fround(wide) !== wide ? [] : [`${wide} is a float already, so this measures nothing`]),
      ...(Math.fround(Number(wideBone.x)) === Math.fround(wide) ? [] : [`x: emitted ${String(wideBone.x)}, which is not the float of ${wide}`]),
      ...(wideBone.x !== wide ? [] : [`x: emitted ${wide} verbatim, digits the float cannot hold`]),
      ...(String(wideBone.x).replace(/[-.]|e.*$/g, '').replace(/^0+/, '').length <= 9
        ? []
        : [`x: emitted ${String(wideBone.x)}, more significant digits than any float32 needs`]),
    ];
    const wideHeld = wideProbes.length === 0;
    say(
      'S97_A_NUMBER_SIX_DECIMALS_WOULD_OVERSTATE_IS_EMITTED_AT_THE_PRECISION_THE_FLOAT_HOLDS',
      wideHeld,
      probeDetail(wideHeld, wideProbes, `x authored ${wide} is emitted ${String(wideBone.x)}, the shortest name of the float the parser stores`),
      'the half of #716 a rebuild cannot show, because an editor never writes such a number: the text is the ' +
        'claim the file makes, and a claim to precision nothing downstream keeps is one a reader takes on trust',
    );
  }

  // --- S98-S100: every emitted object's keys in the editor's order (issue #716)
  //
  // `src/keyorder.ts` holds one row per kind of object, read off the twelve
  // editor exports, and the compiler applies it once to the finished skeleton.
  // These read the generated fixtures' builds against that table; `IG76`-`IG78`
  // read the corpus against the exports themselves, which is where the table's
  // own correctness is decided.
  {
    const builds = [OVERLAY, ARTICULATED, CONTAINED].map((fixture) => {
      const outDir = join(buildRootIn(fixture.dir, 'rigc-keyorder-'), fixture.rig);
      mkdirSync(outDir, { recursive: true });
      return { label: fixture.rig, skeleton: JSON.parse(compile({ ...optsForFixture(fixture), outDir }).skeletonText) as Record<string, unknown> };
    });
    const tally = (counts: ReadonlyMap<string, number>): string =>
      [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([kind, n]) => `${kind} ${n}`).join(' · ');
    const summed = (maps: ReadonlyArray<ReadonlyMap<string, number>>): Map<string, number> => {
      const out = new Map<string, number>();
      for (const m of maps) for (const [kind, n] of m) out.set(kind, (out.get(kind) ?? 0) + n);
      return out;
    };

    // S98 — the built fixtures, walked against the table.
    const readings = builds.map((b) => ({ label: b.label, reading: keyOrderReading(b.skeleton, EDITOR_KEY_ORDER) }));
    const named = summed(readings.map((r) => r.reading.named));
    const ordered = readings.reduce((n, r) => n + r.reading.ordered, 0);
    const outOfOrder = readings.flatMap((r) => r.reading.faults.map((fault) => `${r.label}${fault}`));
    const orderProbes = [
      ...floorProbes(
        [
          [named.size, 1, `the fixtures carry ${named.size} kind(s) the table has a row for`],
          [ordered, 1, `${ordered} object(s) carry two or more keys their row orders`],
        ],
        'so the order check would compare nothing',
      ),
      ...outOfOrder.slice(0, 12),
      ...(outOfOrder.length > 12 ? [`…and ${outOfOrder.length - 12} more`] : []),
    ];
    const orderHeld = orderProbes.length === 0;
    say(
      'S98_EVERY_OBJECT_A_BUILD_EMITS_HAS_ITS_KEYS_IN_THE_EDITORS_ORDER_FOR_ITS_KIND',
      orderHeld,
      probeDetail(
        orderHeld,
        orderProbes,
        `${[...named.values()].reduce((n, v) => n + v, 0)} object(s) over ${builds.length} fixture build(s), ${ordered} ` +
          `of them carrying two or more keys their row orders, each in its row's order — ${named.size} of ` +
          `${Object.keys(EDITOR_KEY_ORDER).length} row(s) exercised: ${tally(named)}`,
        () => `${outOfOrder.length} object(s) whose keys are not in their row's order:`,
      ),
      'issue #716: rigc wrote a bone `length, x, y, rotation`, a region `width, height` first and a constraint ' +
        '`name, type` where the editor writes `length, rotation, x, y`, `width, height` last and `type, name`, so a ' +
        'rebuild of an editor export was a different text in 269 objects. spine-core reads every one by name, so ' +
        'no parse and no gate could say so',
    );

    // S99 — what the table does not name is left alone: a kind with no row keeps
    // its order whole, and a key a row does not list keeps its index. The input
    // is built from each build so that the pass's OWN output cannot be the
    // expectation — a check that reads the build as "what the constructor
    // wrote" agrees with any pass that built it, which is how the first cut of
    // this control stayed green under a pass that sent unlisted keys to the end:
    // every no-row object with two keys or more is REVERSED, and every object of
    // a row's kind gets one key its row does not list, planted at index 1. The
    // table is then applied, and both must come out exactly as they went in.
    const PLANTED = 'unlistedKey';
    const unnamed = new Map<string, number>();
    let heldInPlace = 0;
    let reversedRowless = 0;
    const leftAloneProbes: string[] = [];
    for (const b of builds) {
      const probe = JSON.parse(JSON.stringify(b.skeleton)) as Record<string, unknown>;
      const before = new Map<string, string[]>();
      forEachKindedObject(probe, (kind, object, path) => {
        const entries = Object.entries(object);
        if (EDITOR_KEY_ORDER[kind] === undefined) {
          unnamed.set(kind, (unnamed.get(kind) ?? 0) + 1);
          if (entries.length < 2) return;
          reversedRowless++;
          entries.reverse();
        } else {
          if (entries.length < 2) return;
          entries.splice(1, 0, [PLANTED, true]);
          heldInPlace++;
        }
        for (const key of Object.keys(object)) delete object[key];
        for (const [key, value] of entries) object[key] = value;
        before.set(path, entries.map(([key]) => key));
      });
      inEditorKeyOrder(probe);
      forEachKindedObject(probe, (kind, object, path) => {
        const was = before.get(path);
        if (was === undefined) return;
        const now = Object.keys(object);
        if (EDITOR_KEY_ORDER[kind] === undefined) {
          if (now.join('\u0000') !== was.join('\u0000')) {
            leftAloneProbes.push(`${b.label}${path}: ${kind} has no row and was reordered ${was.join(', ')} → ${now.join(', ')}`);
          }
        } else if (now[1] !== PLANTED) {
          leftAloneProbes.push(`${b.label}${path}: ${kind}'s unlisted "${PLANTED}" moved from index 1 to ${now.indexOf(PLANTED)}`);
        }
      });
    }
    const aloneProbes = [
      ...floorProbes(
        [
          [reversedRowless, 1, `the fixtures carry ${reversedRowless} object(s) of a kind with no row and two keys or more`],
          [heldInPlace, 1, `${heldInPlace} object(s) of a row's kind took the planted key`],
        ],
        'so this would say nothing about what the pass leaves alone',
      ),
      ...leftAloneProbes.slice(0, 12),
      ...(leftAloneProbes.length > 12 ? [`…and ${leftAloneProbes.length - 12} more`] : []),
    ];
    const aloneHeld = aloneProbes.length === 0;
    say(
      'S99_A_KIND_THE_TABLE_DOES_NOT_NAME_AND_A_KEY_A_ROW_DOES_NOT_LIST_KEEP_THE_ORDER_RIGC_BUILT',
      aloneHeld,
      probeDetail(
        aloneHeld,
        aloneProbes,
        `a key no row lists, planted at index 1 of ${heldInPlace} object(s), is still at index 1 after the table; ` +
          `${reversedRowless} object(s) of the kinds with no row, reversed, are still reversed — kinds with no row: ` +
          `${tally(unnamed)}`,
        () => `${leftAloneProbes.length} thing(s) the pass moved that it has no row for, or a floor that did not hold:`,
      ),
      'a row is read off the twelve exports, and a kind none of them writes with two keys has no measured order, ' +
        'so it keeps the one its constructor states — and a key no export writes for a kind (a bone\'s `shearX`, a ' +
        'region\'s `name`) stays where its constructor put it rather than being sent to the end, which would move ' +
        'a physics `strength` key\'s `time` behind its `value`',
    );

    // S100 — the negative control: each row the fixtures exercise, reversed ONE
    // AT A TIME, re-orders the builds, and S98's reading must name that row's
    // kind and nothing else.
    const standing = readings.flatMap((r) => r.reading.faults.map((fault) => `${r.label}${fault}`));
    const exercisedRows = Object.keys(EDITOR_KEY_ORDER).filter((kind) => readings.some((r) => (r.reading.orderedByKind.get(kind) ?? 0) > 0));
    const plantProbes: string[] = [];
    const caught: string[] = [];
    for (const kind of exercisedRows) {
      const planted: KeyOrderTable = { ...EDITOR_KEY_ORDER, [kind]: [...EDITOR_KEY_ORDER[kind]].reverse() };
      const after = builds.flatMap((b) =>
        keyOrderReading(inEditorKeyOrder(JSON.parse(JSON.stringify(b.skeleton)) as Record<string, unknown>, planted), EDITOR_KEY_ORDER).faults.map(
          (fault) => `${b.label}${fault}`,
        ),
      );
      const raised = raisedBy(after, { was: standing });
      const want = readings.reduce((n, r) => n + (r.reading.orderedByKind.get(kind) ?? 0), 0);
      const elsewhere = raised.filter((fault) => !fault.includes(`: ${kind} keys `));
      if (raised.length !== want) plantProbes.push(`the "${kind}" row reversed raised ${raised.length} fault(s) over ${want} object(s) it orders`);
      if (elsewhere.length > 0) plantProbes.push(`the "${kind}" row reversed raised a fault on another kind: ${elsewhere[0]}`);
      if (raised.length === want && elsewhere.length === 0) caught.push(`${kind} ${want}`);
    }
    if (exercisedRows.length === 0) plantProbes.push('no row is exercised by an object with two keys it orders, so nothing was planted');
    const plantHeld = plantProbes.length === 0;
    say(
      'S100_ONE_ROW_OF_THE_TABLE_REVERSED_IS_NAMED_ON_EVERY_OBJECT_IT_ORDERS_AND_NOWHERE_ELSE',
      plantHeld,
      probeDetail(
        plantHeld,
        plantProbes,
        `${exercisedRows.length} row(s) reversed one at a time, each named on exactly the objects it orders: ` +
          `${caught.join(' · ')}`,
        (count) => `${count} reversed row(s) S98's reading did not name exactly:`,
      ),
      'a gate nobody has seen fail is not a gate: S98 is green on a correct build, and a reading that compared ' +
        'nothing, or compared the build against itself, would be green too. This hands the emitter a wrong row ' +
        'and requires the reading to name every object that row moved, by kind',
    );
  }

  // --- S101-S103: a key at its parser default is left out (#716 tranche 3) --
  //
  // `src/keyorder.ts`'s `PARSER_DEFAULTS` is what the emitter leaves out by,
  // and it is a transcription of the parser — so the parser is what these
  // read it against, never the table itself:
  //
  //   S101  the builds     every key of every in-tree build deleted in turn
  //                        and loaded: none reads back the same, so no key is
  //                        written at its parser default — table-free
  //   S102  the pass       each row at its value is left out; one float32
  //                        step off it, the other boolean, another string, is
  //                        written — on synthetic objects, so every row counts
  //   S103  the rows       each row's value is what the parser loads for an
  //                        absent key, on an object of its kind that reads it,
  //                        and every build loads the same with every row's
  //                        value written back
  {
    const builds = omissionBuilds();
    const keysOf = (b: OmissionBuild): number => {
      let n = 0;
      forEachKindedObject(JSON.parse(b.skeletonText), (_kind, object) => {
        for (const value of Object.values(object)) if (value === null || typeof value !== 'object') n++;
      });
      return n;
    };
    const probed = builds.reduce((n, b) => n + keysOf(b), 0);
    const standing = builds.flatMap((b) => restatedDefaults(b).map((line) => `${b.label}${line}`));
    // The plant: one default written back — the first object of the first build
    // that lacks a field its row gives a constant for, at that constant. The
    // same reading of the planted file must name that key and nothing else.
    let plantSaid = '';
    const plantProbes: string[] = [];
    const first = builds[0];
    if (first !== undefined) {
      const skeleton = JSON.parse(first.skeletonText) as Record<string, unknown>;
      let planted: string | null = null;
      forEachKindedObject(skeleton, (kind, object, path) => {
        if (planted !== null) return;
        const row = PARSER_DEFAULTS[kind];
        if (row === undefined) return;
        for (const [field, rule] of Object.entries(row)) {
          if (field in object || (rule !== null && typeof rule === 'object')) continue;
          object[field] = rule;
          planted = `${path}.${field} = ${JSON.stringify(rule)}`;
          return;
        }
      });
      if (planted === null) plantProbes.push(`${first.label} has no object lacking a field its row states a constant for, so nothing was planted`);
      else {
        const raised = raisedBy(
          restatedDefaults({ ...first, skeletonText: JSON.stringify(skeleton) }).map((line) => `${first.label}${line}`),
          { was: standing },
        );
        if (raised.length !== 1 || !raised[0].startsWith(`${first.label}${(planted as string).split(' = ')[0]} `)) {
          plantProbes.push(`${first.label}${planted as string} written back raised ${raised.length} fault(s) and this control requires that one`);
        } else plantSaid = `${first.label}${planted as string} written back is named: "${raised[0]}"`;
      }
    }
    const restatedProbes = [
      ...floorProbes(
        [
          [builds.length, 1, `${builds.length} in-tree build(s)`],
          [probed, 1, `${probed} scalar key(s) in them`],
        ],
        'so the deletion probe loaded nothing',
      ),
      ...standing.slice(0, 12),
      ...(standing.length > 12 ? [`…and ${standing.length - 12} more`] : []),
      ...plantProbes,
    ];
    const restatedHeld = restatedProbes.length === 0;
    say(
      'S101_NO_KEY_A_BUILD_EMITS_IS_ONE_THE_PARSER_READS_THE_SAME_WITHOUT',
      restatedHeld,
      probeDetail(
        restatedHeld,
        restatedProbes,
        `${probed} scalar key(s) of ${builds.length} build(s) (${builds.map((b) => b.label).join(', ')}) each deleted in ` +
          `turn and loaded through spine-core: every one changes what SkeletonData holds — and ${plantSaid}`,
        () => `${standing.length} emitted key(s) the parser reads back the same without — a default written out:`,
      ),
      'issue #716: the editor leaves out every key at the value the parser reads in its absence, and rigc wrote ' +
        'them — 2,338 over the twelve rebuilds, and 87 `"name": null`. This reading takes the defaults from the ' +
        'parser rather than from `PARSER_DEFAULTS`, so it is also what finds a row the table is missing',
    );

    // S102 — the pass, row by row, on objects built for it.
    const passCases = parserDefaultPassCases(PARSER_DEFAULTS);
    const passProbes = [
      ...floorProbes([[passCases.cases, 1, `${passCases.cases} case(s)`]], 'so the pass decided nothing'),
      ...passCases.faults.slice(0, 12),
      ...(passCases.faults.length > 12 ? [`…and ${passCases.faults.length - 12} more`] : []),
    ];
    const passHeld = passProbes.length === 0;
    say(
      'S102_A_KEY_AT_ITS_ROWS_VALUE_IS_LEFT_OUT_AND_ONE_STEP_OFF_IT_IS_WRITTEN',
      passHeld,
      probeDetail(
        passHeld,
        passProbes,
        `${passCases.cases} case(s) over ${passCases.rows} field(s) of ${Object.keys(PARSER_DEFAULTS).length} kind(s): ` +
          `each at its row's value left out, and one float32 step off it (the other boolean, another string, a ` +
          `name for a null) written; ${passCases.only} \`only\` case(s) written where the parser's fallback agrees ` +
          `and the editor writes it, ${passCases.previous} \`previous\` case(s) read off the key before`,
        () => `${passCases.faults.length} decision(s) the pass got wrong:`,
      ),
      'the pass decides on exact equality with the float the file holds, so a key one step off a default is a ' +
        'value the author stated and the parser keeps; a pass that compared within a tolerance would leave it out ' +
        'and move a loaded value by a step, with every other control here green',
    );

    // S103 — the rows against the parser, and every build restated whole.
    const verdict = parserDefaultRowsHeld(builds, PARSER_DEFAULTS);
    const restatedWhole = builds.flatMap((b) => {
      const skeleton = JSON.parse(b.skeletonText) as Record<string, unknown>;
      const written = withParserDefaultsWrittenBack(skeleton, PARSER_DEFAULTS);
      const same = loadedSkeletonForm(JSON.stringify(skeleton), b.atlasText) === loadedSkeletonForm(b.skeletonText, b.atlasText);
      return same ? [] : [`${b.label}: with its ${written} left-out key(s) written back it loads another SkeletonData`];
    });
    const writtenBack = builds.reduce((n, b) => n + withParserDefaultsWrittenBack(JSON.parse(b.skeletonText) as object, PARSER_DEFAULTS), 0);
    // The plant: the first row held here, one step off — the table is the data
    // this control reads, so a wrong value in it has to be named as that row.
    const heldFirst = [...verdict.verified.keys()][0];
    let rowPlantSaid = '';
    const rowPlantProbes: string[] = [];
    if (heldFirst === undefined) rowPlantProbes.push('no row was held on these builds, so nothing was planted');
    else {
      const [kind, field] = heldFirst.split('\u0000');
      const rule = PARSER_DEFAULTS[kind][field];
      if (rule !== null && typeof rule === 'object') rowPlantProbes.push(`the first held row, ${kind}.${field}, is not a constant to plant into`);
      else {
        const planted: ParserDefaultTable = { ...PARSER_DEFAULTS, [kind]: { ...PARSER_DEFAULTS[kind], [field]: offByOneStep(rule) as ParserDefault } };
        const after = parserDefaultRowsHeld(builds, planted, [heldFirst]);
        if (after.contradicted.length !== 1 || !after.contradicted[0].startsWith(`${kind}.${field}:`)) {
          rowPlantProbes.push(`${kind}.${field} planted at ${JSON.stringify(offByOneStep(rule))} raised ${after.contradicted.length} contradiction(s), not that one`);
        } else rowPlantSaid = `${kind}.${field} planted one step off is named: "${after.contradicted[0]}"`;
      }
    }
    const rowProbes = [
      ...floorProbes(
        [
          [verdict.verified.size, 1, `${verdict.verified.size} row field(s) held`],
          [writtenBack, 1, `${writtenBack} key(s) written back`],
        ],
        'so the parser was asked about nothing',
      ),
      ...verdict.contradicted,
      ...restatedWhole,
      ...rowPlantProbes,
    ];
    const rowsHeld = rowProbes.length === 0;
    say(
      'S103_EACH_ROW_IS_WHAT_THE_PARSER_LOADS_FOR_AN_ABSENT_KEY_AND_A_BUILD_RESTATED_WHOLE_LOADS_THE_SAME',
      rowsHeld,
      probeDetail(
        rowsHeld,
        rowProbes,
        `${verdict.verified.size} of ${verdict.total} row field(s) held on an object of their kind that reads them, ` +
          `loading the same at the row's value as without the key where another value loads differently; ${builds.length} ` +
          `build(s) with ${writtenBack} left-out key(s) written back load the SkeletonData they load as emitted; ` +
          `${verdict.unreached.length} row field(s) no in-tree object reads, held over the corpus by IG82 — and ` +
          rowPlantSaid,
        (count) => `${count} thing(s) the parser does not read the way the table says:`,
      ),
      'the table is the emitter\'s only knowledge of the parser, and a wrong row changes a loaded value in silence ' +
        '— a transform constraint\'s `mixY` falling back to its `mixX` is such a row, measured on the corpus: on a ' +
        'constraint that drives `y` alone the parser never reads `mixX`, so the fallback is 0, and `A48` refused ' +
        'the rebuild the row produced',
    );
  }

  // --- S104-S106: the key order the public exports could not teach (#791) ---
  //
  // Two measurements taken on a production set, held here on generated rigs
  // because no export under `examples/` carries either shape (`IG84` and
  // `IG85` count them there):
  //
  //   S104  mesh routes   a mesh with a `path`, and one with a `color`, writes
  //                       it right after `type` on every mesh constructor route
  //   S105  the fold      a skin map whose slot names carry U+3000 and
  //                       full-width digits is keyed in the folded order
  //   S106  still open    a pair the fold does not close keeps the map whole
  {
    // S104 — one slot per route and key: `renamed` draws `block.png`, so its
    // `path` differs from its name; `block` does not, so it carries `color` alone.
    const TINT = '336699cc';
    const routes: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
      ['authored', gridMesh(3, 3, 'outline-first')],
      ['ring or ribbon', { type: 'mesh', image: 'block.png', generator: { kind: 'ribbon', size: [12, 8], rows: 3, chain: ['block', 'tip'] } }],
      ['grid', { type: 'mesh', image: 'block.png', generator: { kind: 'grid', cols: 2, rows: 2 } }],
      ['contour', { type: 'mesh', image: 'block.png', generator: { kind: 'contour', tolerance: 1 } }],
    ];
    const carried = [
      { key: 'path', placeholder: 'renamed', extra: {} },
      { key: 'color', placeholder: 'block', extra: { color: TINT } },
    ] as const;
    const meshSlots = routes.flatMap(([route, mesh], r) =>
      carried.map((c) => ({ slot: `mesh_route_${r}_${c.key}`, route, key: c.key, placeholder: c.placeholder, mesh: { ...mesh, ...c.extra } })),
    );
    const meshDirs = writeProbeRig({
      invariants: { meshSlots: meshSlots.length, meshTriangles: 200 },
      bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }, { name: 'tip', parent: 'block', x: 6 }],
      slots: meshSlots.map((m) => ({ name: m.slot, bone: 'block', attachment: m.placeholder })),
      skins: { default: Object.fromEntries(meshSlots.map((m) => [m.slot, { [m.placeholder]: m.mesh }])) },
    });
    let meshBuilt: Record<string, Record<string, Record<string, unknown>>> = {};
    let meshRefused = '';
    try {
      const skeleton = JSON.parse(compileProbe(meshDirs).skeletonText) as { skins: Array<{ attachments: typeof meshBuilt }> };
      meshBuilt = skeleton.skins[0]?.attachments ?? {};
    } catch (err) {
      meshRefused = (err as Error).message.split('\n')[0];
    }
    const textureKeyFaults = (built: typeof meshBuilt): string[] =>
      meshSlots.flatMap((m) => {
        const att = built[m.slot]?.[m.placeholder];
        if (att === undefined) return [`${m.slot}/${m.placeholder} (${m.route}): not emitted`];
        const keys = Object.keys(att);
        const carriedKeys = ['path', 'color'].filter((k) => k in att);
        const faults: string[] = [];
        if (!(m.key in att)) faults.push(`${m.slot}/${m.placeholder} (${m.route}): emitted without the \`${m.key}\` it was built to carry`);
        if (keys[0] !== 'type' || keys.slice(1, 1 + carriedKeys.length).join(',') !== carriedKeys.join(',')) {
          faults.push(`${m.slot}/${m.placeholder} (${m.route}): keys ${keys.join(', ')} — \`${carriedKeys.join('`, `')}\` ${carriedKeys.length === 1 ? 'belongs' : 'belong'} right after \`type\``);
        }
        return faults;
      });
    const meshStanding = textureKeyFaults(meshBuilt);
    // The plant: the first slot's `path` moved to the end, where the branch
    // point wrote it. The same reading must name that slot and nothing else.
    let meshPlantSaid = '';
    const meshPlantProbes: string[] = [];
    const firstMesh = meshSlots[0];
    const firstAtt = meshBuilt[firstMesh.slot]?.[firstMesh.placeholder];
    if (firstAtt === undefined || !(firstMesh.key in firstAtt)) meshPlantProbes.push(`${firstMesh.slot} carries no \`${firstMesh.key}\` to move, so nothing was planted`);
    else {
      const { [firstMesh.key]: moved, ...rest } = firstAtt;
      const planted = { ...meshBuilt, [firstMesh.slot]: { ...meshBuilt[firstMesh.slot], [firstMesh.placeholder]: { ...rest, [firstMesh.key]: moved } } };
      const raised = raisedBy(textureKeyFaults(planted), { was: meshStanding });
      if (raised.length !== 1 || !raised[0].startsWith(`${firstMesh.slot}/`)) meshPlantProbes.push(`\`${firstMesh.key}\` moved last on ${firstMesh.slot} raised ${raised.length} fault(s), not that one`);
      else meshPlantSaid = `\`${firstMesh.key}\` moved last is named: "${raised[0]}"`;
    }
    const meshProbes = [
      ...(meshRefused === '' ? [] : [`the probe was refused: ${meshRefused}`]),
      ...firstFew(meshStanding, 'mesh(es)'),
      ...meshPlantProbes,
    ];
    const meshHeld = meshProbes.length === 0;
    say(
      'S104_A_MESH_WRITES_ITS_PATH_AND_ITS_COLOR_RIGHT_AFTER_TYPE_ON_EVERY_CONSTRUCTOR_ROUTE',
      meshHeld,
      probeDetail(
        meshHeld,
        meshProbes,
        `${meshSlots.length} mesh(es) over ${routes.length} route(s) (${routes.map(([route]) => route).join(', ')}), one ` +
          `carrying a \`path\` and one a \`color\` on each, each written \`type\` and then the key it carries — and ${meshPlantSaid}`,
        (count) => `${count} mesh(es) whose \`path\` or \`color\` is not right after \`type\`:`,
      ),
      'issue #791: 18 meshes whose `path` differs from their name and 1 with a `color`, in a production set, were ' +
        'written `type, path, uvs, …` / `type, color, uvs, …` by the editor and last by rigc. The table\'s row cannot ' +
        'place them — no export under `examples/` carries either key on a mesh — so the constructors do',
    );

    // S105 — slot names built from code points, never pasted: the expected
    // order is the rule stated here — U+3000 read as U+0020, U+FF10–U+FF19 as
    // 0–9 — applied to each name, then the probe-certified comparator on the
    // ASCII that leaves.
    const ideographicSpace = String.fromCodePoint(0x3000);
    const wideDigit = (d: number): string => String.fromCodePoint(0xff10 + d);
    const foldedByRule = (name: string): string =>
      [...name]
        .map((ch) => {
          const code = ch.codePointAt(0) ?? 0;
          if (code === 0x3000) return ' ';
          if (code >= 0xff10 && code <= 0xff19) return String.fromCodePoint(0x30 + code - 0xff10);
          return ch;
        })
        .join('');
    /** A name list with every character outside printable ASCII spelled as its code point, so a detail shows it. */
    const spelled = (names: readonly string[] | undefined): string =>
      JSON.stringify((names ?? []).map((name) => name.replace(/[^\x20-\x7e]/gu, (ch) => `<U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}>`)));
    const byRule = (names: readonly string[]): string[] => {
      const back = new Map(names.map((name) => [foldedByRule(name), name]));
      return editorNamesInOrder([...back.keys()], 'animations').map((folded) => back.get(folded) as string);
    };
    const spaced = `lid${ideographicSpace}a`;
    const wideTen = `lid${wideDigit(1)}${wideDigit(0)}`;
    const wideFour = `lid${wideDigit(4)}`;
    const drawn = [spaced, wideTen, 'lid2', 'lidb', wideFour];
    const digitsOnly = [wideTen, 'lid2', 'lidb', wideFour];
    const foldBuilt = slotKeyOrderProbe(drawn, { default: drawn, digits: digitsOnly });
    const foldProbes: string[] = [];
    if (typeof foldBuilt === 'string') foldProbes.push(`the probe was refused: ${foldBuilt}`);
    else {
      for (const [skin, names] of [['default', drawn], ['digits', digitsOnly]] as const) {
        const want = byRule(names);
        const got = foldBuilt[skin] ?? [];
        if (got.join('\u0000') !== want.join('\u0000')) {
          foldProbes.push(`skin "${skin}": keyed ${spelled(got)} — the folded order is ${spelled(want)}`);
        }
        // The fixture has to tell the fold from the two things it replaces: the
        // map kept whole, and the names sorted at their own code points.
        if (want.join('\u0000') === names.join('\u0000')) foldProbes.push(`skin "${skin}": the folded order is its draw order, so a map kept whole would pass`);
      }
      if (byRule(digitsOnly).join('\u0000') === [...digitsOnly].sort().join('\u0000')) {
        foldProbes.push('skin "digits": the folded order is the codepoint order, so an unfolded sort would pass');
      }
    }
    const foldHeld = foldProbes.length === 0;
    say(
      'S105_A_SKINS_SLOT_KEYS_CARRYING_AN_IDEOGRAPHIC_SPACE_OR_A_FULL_WIDTH_DIGIT_ARE_KEYED_IN_THE_FOLDED_ORDER',
      foldHeld,
      probeDetail(
        foldHeld,
        foldProbes,
        `skin "default" keyed ${spelled(typeof foldBuilt === 'string' ? [] : foldBuilt.default)} and skin ` +
          `"digits" ${spelled(typeof foldBuilt === 'string' ? [] : foldBuilt.digits)} — each the order U+3000 read ` +
          'as a space and U+FF10–U+FF19 as 0–9 give, and neither its draw order nor, for "digits", the codepoint order',
        (count) => `${count} map(s) not keyed in the folded order:`,
      ),
      'issue #791: one production map of 95 slot keys, 7 carrying U+3000 or a full-width digit, came back in an order ' +
        'this fold reproduces 95 of 95 and nothing unfolded does. Without it an ideographic space left a pair open, ' +
        'so rigc kept the map in draw order, and a full-width digit sorted at its code point',
    );

    // S106 — a pair the fold does not close. A no-break space is whitespace
    // that is not a space, and the fold leaves it alone, so the pair it decides
    // is still `separator` and the map keeps rigc's order whole — an
    // ideographic-space name beside it included.
    const noBreak = `lid${String.fromCodePoint(0xa0)}a`;
    const openDrawn = ['lidb', noBreak, 'lid2', `lid${ideographicSpace}c`];
    const openBuilt = slotKeyOrderProbe(openDrawn, { default: openDrawn });
    const openProbes: string[] = [];
    if (typeof openBuilt === 'string') openProbes.push(`the probe was refused: ${openBuilt}`);
    else {
      if ((openBuilt.default ?? []).join('\u0000') !== openDrawn.join('\u0000')) {
        openProbes.push(`keyed ${spelled(openBuilt.default)} — a map with an open pair keeps its draw order ${spelled(openDrawn)}`);
      }
      if (byRule(openDrawn.filter((name) => name !== noBreak)).join('\u0000') === openDrawn.filter((name) => name !== noBreak).join('\u0000')) {
        openProbes.push('the names beside the no-break space are already in their folded order, so a sorted map would pass');
      }
    }
    const openHeld = openProbes.length === 0;
    say(
      'S106_A_PAIR_THE_FOLD_DOES_NOT_CLOSE_STILL_KEEPS_THE_SKINS_SLOT_KEYS_WHOLE',
      openHeld,
      probeDetail(
        openHeld,
        openProbes,
        `${openDrawn.length} slot key(s), one carrying U+00A0 and one U+3000, keyed ${spelled(typeof openBuilt === 'string' ? [] : openBuilt.default)} — the ` +
          'draw order, whole, because the fold closes the ideographic space and not the no-break one',
        (count) => `${count} thing(s) the open pair did not keep:`,
      ),
      'the fold is two measured classes and not NFKC, which would read U+00A0 as a space too: a pair the production ' +
        'set did not measure stays a pair the comparator leaves open, and a slot key is no ordinal, so the map is ' +
        'kept whole rather than refused',
    );
  }

  // --- S107–S109: A07 names a leading blank line as that (issue #803) ---
  //
  // `--atlas-in` no longer re-emits a pack's leading blank line, so the one place
  // it still reaches the gate is a file rigc did not write, handed to `validate`.
  // A07 used to read it at `line 1` as a SECOND blank line — "consecutive blank
  // lines", with no line 0 to be consecutive with — and printed one finding per
  // leading blank. The verdict is kept: all three texts below are refused. The
  // doubled blank is placed structurally, before the second region of the
  // overlay pack's first page, and every line number is read off where it went.
  {
    const A07 = 'A07_ATLAS_TEXT_SHAPE';
    const pack = packWithFirstPageReplaced((png) => png);
    const a07Of = (atlasText: string, twin?: ModelTwin): string[] =>
      validate({
        skeletonText: pack.result.skeletonText,
        atlasText,
        atlasDir: pack.dir,
        declaredDurations: pack.result.declaredDurations,
        modelText: threadedModel(pack.result, pack.atlasText),
        rig: pack.result.rig,
        profile: 'spine',
      }, twin)
        .failures.filter((f) => f.assertion === A07)
        .map((f) => f.detail);
    const honestSaid = a07Of(pack.atlasText);
    const honestProbe = honestSaid.length === 0 ? [] : [`the pack untouched is already refused by A07: ${honestSaid.join('; ')}`];

    // S107 — a doubled blank between two regions of one page: unchanged.
    const lines = pack.atlasText.replace(/\n$/, '').split('\n');
    const pageRegions = parseAtlasText(pack.atlasText).pages[0]?.regions ?? [];
    const secondRegion = pageRegions.length >= 2 ? lines.indexOf(pageRegions[1].name) : -1;
    const doubledProbes: string[] = [...honestProbe];
    let doubledSaid: string[] = [];
    let wanted = '';
    if (secondRegion < 0) doubledProbes.push(`the pack's first page holds ${pageRegions.length} region(s), and two are needed to put a blank between`);
    else {
      const doubled = [...lines.slice(0, secondRegion), '', '', ...lines.slice(secondRegion)].join('\n') + '\n';
      // The first blank closes the page block after a region, which is legal; the
      // second one, at 1-based line `secondRegion + 2`, is the adjacent one.
      wanted = `line ${secondRegion + 2}: consecutive blank lines`;
      doubledSaid = a07Of(doubled, BLANK_LINE_LAYOUT_ONLY);
      if (!doubledSaid.includes(wanted)) doubledProbes.push(`A07 said [${doubledSaid.join('; ')}], where "${wanted}" is required`);
      if (doubledSaid.some((detail) => detail.includes('begins with'))) doubledProbes.push('A07 called a blank in the middle of the file a leading one');
    }
    say(
      'S107_A_DOUBLED_BLANK_BETWEEN_TWO_REGIONS_OF_ONE_PAGE_IS_STILL_REFUSED_AS_CONSECUTIVE',
      doubledProbes.length === 0,
      probeDetail(doubledProbes.length === 0, doubledProbes, `refused as "${wanted}", the line the second blank sits on, and nothing else called it leading`),
      'the sentence that used to misname a leading blank is still the right sentence for the case it describes — two ' +
        'blank lines side by side inside the file — and narrowing it must not lose that case',
    );

    // S108 — a file beginning with a blank line, on disk, through `validate`.
    const diskDir = mkdtempSync(join(harnessTemp(), 'rigc-leading-blank-'));
    for (const name of readdirSync(pack.dir)) {
      if (name.endsWith('.png') || name === 'skeleton.json') copyFileSync(join(pack.dir, name), join(diskDir, name));
    }
    writeFileSync(join(diskDir, 'skeleton.atlas'), pack.atlasText);
    const honestRun = runCli(['validate', diskDir]);
    writeFileSync(join(diskDir, 'skeleton.atlas'), `\n${pack.atlasText}`);
    const leadingRun = runCli(['validate', diskDir]);
    const newSentence = `${A07}: line 1: the file begins with a blank line`;
    const leadingProbes = [
      ...(honestRun.status === 0 ? [] : [`the same directory without the blank line is not green (exit ${String(honestRun.status)})`]),
      ...(leadingRun.status === 1 ? [] : [`validate exited ${String(leadingRun.status)} on the leading blank, where a refusal is 1`]),
      ...(leadingRun.stdout.includes(newSentence) ? [] : [`validate did not print "${newSentence}"`]),
      ...(leadingRun.stdout.includes('consecutive blank lines') ? ['validate still calls the leading blank "consecutive blank lines"'] : []),
    ];
    say(
      'S108_A_FILE_BEGINNING_WITH_A_BLANK_LINE_IS_REFUSED_BY_VALIDATE_AS_A_LEADING_BLANK',
      leadingProbes.length === 0,
      probeDetail(
        leadingProbes.length === 0,
        leadingProbes,
        `the directory is green, and with one blank line before the first page validate exits ${String(leadingRun.status)} ` +
          `printing "${newSentence}" and not "consecutive blank lines"`,
      ),
      'a file rigc did not write is where a leading blank can still reach the gate, and the author reading that ' +
        'refusal must be sent to line 1 for what is there — not after a doubled blank the file does not have',
    );
    rmSync(diskDir, { recursive: true, force: true });

    // S109 — a run of leading blanks is one finding that states its length.
    const run = 2;
    const runSaid = a07Of(`${'\n'.repeat(run)}${pack.atlasText}`);
    const runWanted = `line 1: the file begins with ${run} blank lines`;
    const runProbes = [
      ...honestProbe,
      ...(runSaid.length === 1 && runSaid[0] === runWanted ? [] : [`A07 said [${runSaid.join('; ')}], where exactly "${runWanted}" is required`]),
    ];
    say(
      'S109_A_RUN_OF_LEADING_BLANK_LINES_IS_ONE_FINDING_THAT_STATES_ITS_LENGTH',
      runProbes.length === 0,
      probeDetail(runProbes.length === 0, runProbes, `${run} leading blank lines: one finding, "${runWanted}"`),
      'one defect, one finding: on the branch point a run of k leading blanks printed k "consecutive blank lines", each ' +
        'pointing at a line that is only the next of the same run',
    );

    // --- S110–S112: A07 names a trailing blank line as that (issue #810) ---
    //
    // The mirror of S108/S109 at the other end of the file. A text ending in two
    // newlines has a blank line after its last region, and A07 used to read that
    // blank as closing the last page block and the empty remainder as a page
    // block with no region — `the last page block declares no region`, of a block
    // that declares its regions. The verdict is kept; the sentence names the
    // blank. The first trailing blank sits on 1-based line `lines.length + 1`,
    // because `lines` is the pack's text without its one final newline.
    const noRegion = 'the last page block declares no region';
    const trailingLine = lines.length + 1;

    // S110 — a file ending in a blank line, on disk, through `validate`.
    const tailDir = mkdtempSync(join(harnessTemp(), 'rigc-trailing-blank-'));
    for (const name of readdirSync(pack.dir)) {
      if (name.endsWith('.png') || name === 'skeleton.json') copyFileSync(join(pack.dir, name), join(tailDir, name));
    }
    writeFileSync(join(tailDir, 'skeleton.atlas'), pack.atlasText);
    const tailHonestRun = runCli(['validate', tailDir]);
    writeFileSync(join(tailDir, 'skeleton.atlas'), `${pack.atlasText}\n`);
    const trailingRun = runCli(['validate', tailDir]);
    const trailingSentence = `${A07}: line ${trailingLine}: the file ends with a blank line`;
    const trailingProbes = [
      ...(tailHonestRun.status === 0 ? [] : [`the same directory without the blank line is not green (exit ${String(tailHonestRun.status)})`]),
      ...(trailingRun.status === 1 ? [] : [`validate exited ${String(trailingRun.status)} on the trailing blank, where a refusal is 1`]),
      ...(trailingRun.stdout.includes(trailingSentence) ? [] : [`validate did not print "${trailingSentence}"`]),
      ...(trailingRun.stdout.includes(noRegion) ? [`validate still calls the trailing blank "${noRegion}"`] : []),
    ];
    say(
      'S110_A_FILE_ENDING_WITH_A_BLANK_LINE_IS_REFUSED_BY_VALIDATE_AS_A_TRAILING_BLANK',
      trailingProbes.length === 0,
      probeDetail(
        trailingProbes.length === 0,
        trailingProbes,
        `the directory is green, and with one blank line after the last region validate exits ${String(trailingRun.status)} ` +
          `printing "${trailingSentence}" and not "${noRegion}"`,
      ),
      'a file rigc did not write is where a trailing blank reaches the gate, and the author reading that refusal must be ' +
        'sent to the blank at the end — not to a page block with no region that the file does not have',
    );
    rmSync(tailDir, { recursive: true, force: true });

    // S111 — a last page block with a name and fields and no region: unchanged.
    // Its header is the pack's own first page, cut off before that page's first
    // region, and appended as a second block.
    const firstRegion = pageRegions.length >= 1 ? lines.indexOf(pageRegions[0].name) : -1;
    const bareProbes: string[] = [...honestProbe];
    let bareSaid: string[] = [];
    if (firstRegion < 1) bareProbes.push(`the pack's first page has no region line to cut its header before (index ${firstRegion})`);
    else {
      bareSaid = a07Of([...lines, '', ...lines.slice(0, firstRegion)].join('\n') + '\n');
      if (!bareSaid.includes(noRegion)) bareProbes.push(`A07 said [${bareSaid.join('; ')}], where "${noRegion}" is required`);
      if (bareSaid.some((detail) => detail.includes('ends with'))) bareProbes.push('A07 called a page block with no region a trailing blank');
    }
    say(
      'S111_A_LAST_PAGE_BLOCK_WITH_FIELDS_AND_NO_REGION_IS_STILL_REFUSED_AS_DECLARING_NO_REGION',
      bareProbes.length === 0,
      probeDetail(bareProbes.length === 0, bareProbes, `refused as "${noRegion}", and nothing called it a trailing blank`),
      'the sentence that used to misname a trailing blank is still the right sentence for the case it describes — a ' +
        'page name and its fields with no region after them — and narrowing it must not lose that case',
    );

    // S112 — a run of trailing blanks is one finding that states its length.
    const tailRun = 2;
    const tailRunSaid = a07Of(`${pack.atlasText}${'\n'.repeat(tailRun)}`);
    const tailRunWanted = `line ${trailingLine}: the file ends with ${tailRun} blank lines`;
    const tailRunProbes = [
      ...honestProbe,
      ...(tailRunSaid.length === 1 && tailRunSaid[0] === tailRunWanted
        ? []
        : [`A07 said [${tailRunSaid.join('; ')}], where exactly "${tailRunWanted}" is required`]),
    ];
    say(
      'S112_A_RUN_OF_TRAILING_BLANK_LINES_IS_ONE_FINDING_THAT_STATES_ITS_LENGTH',
      tailRunProbes.length === 0,
      probeDetail(tailRunProbes.length === 0, tailRunProbes, `${tailRun} trailing blank lines: one finding, "${tailRunWanted}"`),
      'one defect, one finding: on the branch point a run of k trailing blanks printed k - 1 "consecutive blank lines" ' +
        'and a page block with no region, none of which the file has',
    );
    rmSync(pack.dir, { recursive: true, force: true });
  }
  return bad;
}

/**
 * A rig whose slots are `slotNames`, in that draw order, all on one bone, and
 * whose skins hold a region for the slots each lists — built to read back how
 * each skin's `attachments` map is keyed. The default skin's region is the
 * slot's setup attachment; every other skin's is its own placeholder, so no
 * placeholder is shared with the default skin. Returns each skin's slot keys in
 * emitted order, or the refusal's first line.
 */
function slotKeyOrderProbe(slotNames: readonly string[], skins: Record<string, readonly string[]>): Record<string, string[]> | string {
  const dirs = writeProbeRig({
    slots: slotNames.map((name) => ({ name, bone: 'block', attachment: 'marker' })),
    skins: Object.fromEntries(
      Object.entries(skins).map(([skin, names]) => [
        skin,
        Object.fromEntries(names.map((name) => [name, { [skin === 'default' ? 'marker' : 'alternate']: { image: 'marker.png' } }])),
      ]),
    ),
  });
  try {
    const skeleton = JSON.parse(compileProbe(dirs).skeletonText) as { skins: Array<{ name: string; attachments?: Record<string, unknown> }> };
    return Object.fromEntries(skeleton.skins.map((skin) => [skin.name, Object.keys(skin.attachments ?? {})]));
  } catch (err) {
    return (err as Error).message.split('\n')[0];
  }
}

/**
 * Every scalar key of a build the parser reads back the same without: each is
 * deleted in turn and the file loaded, and a load equal to the build's own is a
 * key written at its parser default. The defaults come from the parser, never
 * from `PARSER_DEFAULTS`, so this is also what finds a row the table lacks.
 */
function restatedDefaults(build: OmissionBuild): string[] {
  const baseline = loadedSkeletonForm(build.skeletonText, build.atlasText);
  const skeleton = JSON.parse(build.skeletonText) as Record<string, unknown>;
  const sites: Array<{ kind: string; object: Record<string, unknown>; path: string; key: string }> = [];
  forEachKindedObject(skeleton, (kind, object, path) => {
    for (const [key, value] of Object.entries(object)) if (value === null || typeof value !== 'object') sites.push({ kind, object, path, key });
  });
  const out: string[] = [];
  for (const { kind, object, path, key } of sites) {
    const value = object[key];
    const keys = Object.keys(object);
    delete object[key];
    if (loadedSkeletonForm(JSON.stringify(skeleton), build.atlasText) === baseline) {
      out.push(`${path}.${key} = ${JSON.stringify(value)} (${kind})`);
    }
    // Put back where it was, so the next deletion reads the build and not a reordering of it.
    const entries = keys.map((k) => [k, k === key ? value : object[k]] as const);
    for (const k of Object.keys(object)) delete object[k];
    for (const [k, v] of entries) object[k] = v;
  }
  return out;
}

/**
 * A skeleton holding `objects` where `forEachKindedObject` names them `kind` —
 * the objects themselves, not copies, so the pass's decision is read off them —
 * or null for a kind this cannot place.
 */
function kindHost(kind: string, objects: Array<Record<string, unknown>>): Record<string, unknown> | null {
  const [first] = objects;
  if (kind === 'header') return { skeleton: first };
  if (kind === 'bone') return { bones: objects };
  if (kind === 'slot') return { slots: objects };
  if (kind === 'event') return { events: { e: first } };
  if (kind === 'sequence') return { skins: [{ name: 'default', attachments: { s: { p: { sequence: first } } } }] };
  const constraint = /^(\w+) constraint$/.exec(kind);
  if (constraint !== null) {
    for (const object of objects) object.type = constraint[1];
    return { constraints: objects };
  }
  const attachment = /^(\w+) attachment$/.exec(kind);
  if (attachment !== null) {
    if (attachment[1] !== 'region') first.type = attachment[1];
    return { skins: [{ name: 'default', attachments: { s: { p: first } } }] };
  }
  const keyed = /^(bone|slot|path|physics|slider|attachment) (\w+) key$/.exec(kind);
  if (keyed !== null) {
    const timelines = { [keyed[2]]: objects };
    if (keyed[1] === 'attachment') return { animations: { a: { attachments: { default: { s: { p: timelines } } } } } };
    return { animations: { a: { [`${keyed[1] === 'bone' || keyed[1] === 'slot' ? `${keyed[1]}s` : keyed[1]}`]: { t: timelines } } } };
  }
  if (kind === 'ik key' || kind === 'transform key') return { animations: { a: { [kind.split(' ')[0]]: { c: objects } } } };
  if (kind === 'drawOrder key') return { animations: { a: { drawOrder: objects } } };
  if (kind === 'event key') return { animations: { a: { events: objects } } };
  return null;
}

/**
 * The pass, asked about every row of `table` on objects built for it: at the
 * row's value the key is left out, one step off it the key stays, and the two
 * reference shapes decide as the parser reads them.
 */
function parserDefaultPassCases(table: ParserDefaultTable): { cases: number; rows: number; only: number; previous: number; faults: string[] } {
  const faults: string[] = [];
  let cases = 0;
  let rows = 0;
  let only = 0;
  let previous = 0;
  /** Run the pass over `objects` of `kind`; which of them kept `field`. */
  const kept = (kind: string, objects: Array<Record<string, unknown>>, field: string): boolean[] | null => {
    const host = kindHost(kind, objects);
    if (host === null) return null;
    const named: Array<Record<string, unknown>> = [];
    forEachKindedObject(host, (k, object) => {
      if (k === kind) named.push(object);
    });
    if (named.length !== objects.length || named.some((object, i) => object !== objects[i])) return null;
    withoutParserDefaults(host, table);
    return objects.map((object) => field in object);
  };
  const expect = (kind: string, field: string, objects: Array<Record<string, unknown>>, want: boolean[], what: string): void => {
    cases++;
    const said = JSON.stringify(objects);
    const got = kept(kind, objects, field);
    if (got === null) faults.push(`${kind}.${field}: no skeleton places an object of this kind, so the pass was not asked`);
    else if (got.join() !== want.join()) {
      faults.push(`${kind}.${field}, ${what}: ${said} kept ${got.map(String).join('/')} where it had to keep ${want.map(String).join('/')}`);
    }
  };
  for (const [kind, row] of Object.entries(table)) {
    for (const [field, rule] of Object.entries(row)) {
      rows++;
      if (rule === null || typeof rule !== 'object') {
        expect(kind, field, [{ [field]: rule }], [false], 'at its value');
        expect(kind, field, [{ [field]: offByOneStep(rule) }], [true], 'one step off');
      } else if ('field' in rule) {
        const fallback = parserReading(row, { object: {}, previous: () => null }, rule.field);
        expect(kind, field, [{ [field]: fallback }], [false], `at the reading of an absent "${rule.field}"`);
        expect(kind, field, [{ [field]: offByOneStep(fallback) }], [true], 'one step off');
        if (rule.only !== undefined) {
          // The parser would read it the same — its fallback agrees — and the
          // editor writes it anyway, which is what `only` is for.
          const other = offByOneStep(rule.only);
          expect(kind, field, [{ [rule.field]: other, [field]: other }], [true], `equal to "${rule.field}" away from ${rule.only}`);
          only++;
        }
      } else {
        const stated = 0.25;
        expect(kind, field, [{ [field]: rule.first }], [false], 'at `first` on key 0');
        expect(kind, field, [{ [field]: stated }, { [field]: stated }], [true, false], 'equal to the key before');
        expect(kind, field, [{ [field]: stated }, { [field]: offByOneStep(stated) }], [true, true], 'one step off the key before');
        previous += 2;
      }
    }
  }
  return { cases, rows, only, previous, faults };
}

/** Every row value of `table` written onto each object of `skeleton` that lacks it — in place; how many were written. */
function withParserDefaultsWrittenBack(skeleton: object, table: ParserDefaultTable): number {
  const found: Array<{ object: Record<string, unknown>; field: string; value: unknown }> = [];
  forEachKindedObject(skeleton, (kind, object, path) => {
    const row = table[kind];
    if (row === undefined) return;
    const site = readingSiteAt(skeleton, path, object);
    for (const field of Object.keys(row)) {
      if (field in object) continue;
      const value = parserReading(row, site, field);
      if (value !== undefined) found.push({ object, field, value });
    }
  });
  for (const { object, field, value } of found) object[field] = value;
  return found.length;
}

export { runStaticRigSuite };
