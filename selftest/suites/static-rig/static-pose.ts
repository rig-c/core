import { ANIMATION_ROSTER_ONLY } from '../../support/document-timeline-probes.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import { gateProbeArtifacts } from '../../support/probe-build.ts';
import type { ProbeDirs } from '../../support/probe-refusal.ts';
import { probeDetail } from '../../support/report.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import type { validate } from '../../support/supplier-journal.ts';
import { SKIP_NO_POSE } from '../../../src/validate.ts';

type StaticRigCaseReporter = (name: string, ok: boolean, detail: string, why: string) => void;

function runStaticPoseCases(
  dirs: ProbeDirs,
  report: ReturnType<typeof validate>,
  say: StaticRigCaseReporter,
): ReturnType<typeof validate> {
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

  return policy;
}

export { runStaticPoseCases };
export type { StaticRigCaseReporter };
