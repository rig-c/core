import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { boneDistance, boneDistLines, type BoneDistReport } from '../../bonedist.ts';
import { checkLines, type CheckReport } from '../../check.ts';
import { diffLines, type DiffReport, diffSkeletons, reportedFigures, sectionFigures } from '../../diff.ts';
import { findRung, RUNG_IDS, type RungSkeleton } from '../../ladder.ts';
import { reportLines, validate, type ValidateProfile } from '../../validate.ts';
import { spelledDir } from '../../written_path.ts';
import { modelTextBeside, PACKAGE_ROOT, readPackageMeta, readProfile, readSkeletonText, resolveViewable, runCheck, UsageError, writeJson } from '../shared.ts';

function repositoryUrl(): string {
  const repo = readPackageMeta()?.repository;
  const url = typeof repo === 'string' ? repo : repo?.url;
  return (url ?? 'https://github.com/rig-c/core').replace(/^git\+/, '').replace(/\.git$/, '');
}

/**
 * bench — run one rung of the benchmark ladder against a candidate rig.
 *
 * Two questions, asked in this order and never merged:
 *
 *   1. Is the candidate valid Spine at all? That is `validate --profile spine`,
 *      and it is the only part with a pass/fail. The profile is pinned here, not
 *      inherited from the CLI default: the thing being reproduced is an editor
 *      export, and holding it to this project's renderer policy would fail rungs
 *      for reasons the rung is not about.
 *   2. How close is it, structurally, to the reference? That is `diff`, and it
 *      has no threshold at all. There is no score to pass, on purpose — see
 *      `src/diff.ts`. A rung is called cleared by a human reading the measures,
 *      and `docs/LADDER.md` records that judgement.
 *
 * ⚠️ The candidate is validated against the SPINE profile and compared against
 * the reference; the reference is never validated here. It is editor output and
 * is the definition of correct for this exercise, so gating it would be gating
 * the yardstick with the ruler.
 */
export function cmdBench(flags: Record<string, string>, positional: string[]): void {
  const rungId = positional[0];
  if (!rungId) throw new UsageError(`bench takes a rung: ${RUNG_IDS.join(' | ')}`);
  const rung = findRung(rungId);
  if (!rung) throw new UsageError(`unknown rung ${JSON.stringify(rungId)}; known: ${RUNG_IDS.join(', ')}`);
  if (flags.candidate === undefined) throw new UsageError('bench needs --candidate <dir | skeleton.json>');

  // bench judges a reproduction of editor output, so `spine` is PINNED here
  // rather than inherited. It reads the same as the CLI default today (#221) and
  // is kept as its own statement anyway: the ladder's stage-1 gate is defined by
  // `docs/GATE.md` as `validate --profile spine`, and a bench run must go on
  // meaning that whatever a later release decides the default should be.
  const profile: ValidateProfile = flags.profile === undefined ? 'spine' : readProfile(flags);
  const exportDir = resolve(PACKAGE_ROOT, 'examples', rung.example, 'export');
  if (!existsSync(exportDir)) {
    // `bun run fetch-examples` runs `scripts/fetch-examples.sh`, and `scripts/`
    // is not in package.json's `files` — an npm install has no such script to
    // run. Its presence is what tells the two contexts apart, so the remedy
    // named here is one that actually exists in whichever context this is.
    const remedy = existsSync(resolve(PACKAGE_ROOT, 'scripts', 'fetch-examples.sh'))
      ? 'run `bun run fetch-examples` first'
      : `bench needs a checkout of ${repositoryUrl()} — its \`fetch-examples\` script is not part of the installed package`;
    throw new UsageError(`no example corpus at ${exportDir} — ${remedy} (examples/ is gitignored, not shipped)`);
  }

  // Both files there and the skeleton JSON before the first line is printed, refused by name as `render` refuses
  // them (issue #1042): a missing file and a skeleton that is not JSON surfaced as an ENOENT or a SyntaxError and a
  // stack, the second only after the validate block had printed.
  const { skeletonPath, atlasPath } = resolveViewable({ candidate: flags.candidate, ...(flags.atlas === undefined ? {} : { atlas: flags.atlas }) });
  const skeletonText = readSkeletonText(skeletonPath);
  const atlasText = readFileSync(atlasPath, 'utf8');

  console.log(`rigc bench rung ${rung.id} — ${rung.example}`);
  console.log(`  gates      ${rung.gates}`);
  console.log(`  candidate  ${skeletonPath}`);
  console.log(`  atlas      ${atlasPath}`);
  console.log('');

  console.log(`  ── validate (profile ${profile}) ──`);
  const benchModel = modelTextBeside(skeletonPath, skeletonText);
  const report = validate({ skeletonText, atlasText, atlasDir: spelledDir(dirname(atlasPath)), ...(benchModel === undefined ? {} : { modelText: benchModel }), profile });
  for (const line of reportLines(report)) console.log(`  ${line}`);
  console.log('');

  const candidateJson: unknown = JSON.parse(skeletonText);
  const diffs: Array<{ skeleton: RungSkeleton; reference: string; report: DiffReport }> = [];
  for (const skeleton of rung.skeletons) {
    const referencePath = join(exportDir, skeleton.file);
    if (!existsSync(referencePath)) {
      console.error(`  MISSING  ${referencePath} — re-run \`bun run fetch-examples\``);
      continue;
    }
    const role = skeleton.role === 'stretch' ? ' (stretch — reported, does not count)' : '';
    console.log(`  ── diff vs ${rung.example}/${skeleton.label}${role} ──`);
    const diff = diffSkeletons(candidateJson, JSON.parse(readFileSync(referencePath, 'utf8')));
    for (const line of diffLines(diff, { candidate: skeletonPath, reference: referencePath })) console.log(`  ${line}`);
    console.log('');
    diffs.push({ skeleton, reference: referencePath, report: diff });
  }

  // Stage 3, optional and behind a flag because the correspondence is an INPUT:
  // a candidate is entitled to its own bone names, so there is nothing sensible
  // to default to and a derived mapping would be a guess reported as a
  // measurement (issue #8). Nothing here gates, and without the flag the report
  // above is unchanged to the byte.
  const boneDists: Array<{ skeleton: RungSkeleton; report: BoneDistReport }> = [];
  if (flags.bones !== undefined) {
    for (const skeleton of rung.skeletons) {
      const referencePath = join(exportDir, skeleton.file);
      if (!existsSync(referencePath)) continue;
      console.log(`  ── bonedist vs ${rung.example}/${skeleton.label} (stage 3) ──`);
      const boneDist = boneDistance({
        candidateSkeleton: skeletonPath,
        candidateAtlas: atlasPath,
        referenceSkeleton: referencePath,
        referenceAtlas: join(exportDir, skeleton.atlas),
        bones: flags.bones,
        // Deliberately NOT `flags.fps`. Inside `bench` that flag already means
        // "the rate this frame set was recorded at, for a set with no sidecar",
        // and one flag doing two unrelated things in one command is how a
        // reader ends up quoting a figure measured at a rate they did not ask
        // for. A run wanting another sampling rate calls `rigc bonedist`, where
        // `--fps` has exactly one meaning.
      });
      for (const line of boneDistLines(boneDist, { allBones: flags['all-bones'] !== undefined })) console.log(`  ${line}`);
      console.log('');
      boneDists.push({ skeleton, report: boneDist });
    }
  }

  // Third, optional and third for a reason: is it the same MOTION? `diff`
  // compares structure, and a reversed easing is the same key count and the same
  // curve kind — so a row of this ladder carrying only `validate` and `diff`
  // records a rig that could be animated backwards. `--frames` folds `check`'s
  // table into the report so a future row carries both.
  let check: CheckReport | null = null;
  if (flags.frames !== undefined) {
    console.log(`  ── check vs frames ${resolve(flags.frames)} ──`);
    check = runCheck(flags.candidate, flags.atlas, flags.frames, flags);
    for (const line of checkLines(check, { allFrames: flags['all-frames'] !== undefined })) console.log(`  ${line}`);
    console.log('');
  }

  console.log('  ── summary ──');
  console.log(`  validate   ${report.failures.length === 0 ? 'green' : `${report.failures.length} FAILED`}  (profile ${profile})`);
  for (const d of diffs) {
    const means = d.report.sections.map((s) => `${s.name}=${s.ratio.toFixed(3)}`).join('  ');
    console.log(`  ${d.skeleton.label.padEnd(10)} ${means}${d.skeleton.role === 'stretch' ? '   [stretch]' : ''}`);
    // Second line, not folded into the first: the figures above are the ones
    // every bench.json on disk already carries, and a ladder record is worth
    // less the moment its headline stops meaning what the older ones meant.
    // The sections whose measures are dominated by name-keyed ones get their
    // name-agnostic figure printed beside — issue #21.
    const split = d.report.sections.filter((s) => s.nameAgnostic !== undefined);
    if (split.length > 0) console.log(`  ${''.padEnd(10)} ${split.map(sectionFigures).join('   ')}`);
    // A third line, for the same reason the second one is not folded into the
    // first: the reported measures are unobservable by construction, so they
    // roll into no mean at all and cannot be shown as one. Each is named with
    // its own figure — a per-section digest would be the mean this block exists
    // to refuse.
    const reported = reportedFigures(d.report);
    if (reported !== null) console.log(`  ${''.padEnd(10)} reported: ${reported}`);
  }
  if (check) {
    // The framing goes first because it is upstream of every MAE below it: a
    // summary that reported those numbers without saying how the two shots were
    // put on each other is how issue #34 stayed invisible for two ladder runs.
    const framing = check.framingFit;
    if (!framing && check.sharedFraming) {
      const f = check.sharedFraming.fit;
      console.log(
        `  framing    one per set (${check.animations.length}); one shared box leaves ` +
          `x${f.scale.toFixed(6)}, rms ${f.rms.toFixed(2)}px — see the check table above for each set's own`,
      );
    }
    if (framing) {
      const signed = (n: number): string => `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;
      const how = !framing.applied
        ? 'measured only — --viewport pinned'
        : framing.source === 'declared'
          ? `frames.json's own box, the candidate measured into it`
          : `fitted to the candidate's pixels, ${framing.passes} pass(es)${framing.settled ? '' : framing.cycled ? ', cycling' : ', unsettled'}`;
      // The MAE-refined offset belongs on this line rather than only in `check`'s
      // own table: it moved the box every figure below was measured in, so a row
      // that quoted the figures without it would not say what they were measured
      // against — issue #146's own version of the #34 lesson above.
      const r = framing.refinement;
      const refined =
        r === null || !r.applied
          ? ''
          : `  MAE-refined ${signed(r.dx)}, ${signed(r.dy)}px (${r.before.toFixed(2)} → ${r.after.toFixed(2)} ref)`;
      console.log(
        `  framing    fit x${framing.fit.scale.toFixed(6)}  rms ${framing.fit.rms.toFixed(2)}px  union residual ` +
          `${signed(framing.fit.residualWidth)} x ${signed(framing.fit.residualHeight)}px  (${how})${refined}`,
      );
    }
    for (const anim of check.animations) {
      const attributed = anim.compared - anim.framesWithoutDrift;
      const drift =
        anim.worstDriftFrame < 0
          ? 'no slot attributable in any of them'
          : `worst slot drift ${anim.worstDrift.toFixed(1)}px, attributed in ${attributed}`;
      // The per-frame change count is carried here and not only in `check`'s own
      // table because it is the one figure a flat MAE cannot imply: a shot can be
      // right at every frame and still hold or blink at the wrong moments.
      const change =
        anim.changeDisagreements === 0
          ? ''
          : `, ${anim.changeDisagreements}/${anim.changePairs} pair(s) change unlike the reference`;
      // Which of the candidate's own bone chains the error is in — one name, so a
      // loop between builds reads a unit to fix rather than a verdict on the shot.
      // The full table is in `check`'s own report; this is its headline.
      const worstChain = [...anim.chains].sort((a, b) => b.maeShare - a.maeShare)[0];
      const chain =
        worstChain === undefined ? '' : `, ${worstChain.chain} carries ${(worstChain.maeShare * 100).toFixed(0)}%`;
      // `ref=` is the same difference over the reference's own drawn pixels. It is
      // carried here and not only in `check`'s own table because this is the line a
      // loop reads between builds, and `mean=` has a denominator the candidate can
      // grow — see `FrameCheck.maeReference`.
      // ...and the contact sheet, when the set ships one: a row reading "over 2
      // frame(s)" for a 311-frame shot is the hole issue #36 closed, and the whole
      // -shot figure is the one that says the frames between the stills were seen.
      const sheet =
        anim.sheet === null
          ? ''
          : `, sheet ${anim.sheet.compared} tile(s) mean=${anim.sheet.meanMae.toFixed(2)} ` +
            `worst=${anim.sheet.worstMae.toFixed(2)}`;
      console.log(
        `  ${anim.dir.padEnd(10)} MAE mean=${anim.meanMae.toFixed(2)} worst=${anim.worstMae.toFixed(2)} ` +
          `ref=${anim.meanMaeReference.toFixed(2)}  over ${anim.compared} frame(s)  ${drift}${change}${chain}${sheet}`,
      );
    }
  } else {
    console.log('  check      not run — pass --frames <dir> to compare against the rendered reference frames.');
    console.log('             Without it this report says nothing about whether the ANIMATION is right.');
  }
  if (boneDists.length > 0) {
    for (const b of boneDists) {
      const w = b.report.worst;
      console.log(
        `  ${b.skeleton.label.padEnd(10)} bonedist worst position ${w.position.value.toFixed(6)} skeleton-size(s), ` +
          `rotation ${w.rotation.value.toFixed(4)}°, scale ${w.scale.value.toFixed(6)}, linear ${w.linear.value.toFixed(6)}  ` +
          `over ${b.report.animations.reduce((n, a) => n + a.compared, 0)} frame(s) × ${b.report.correspondence.pairs} bone pair(s)`,
      );
    }
  } else {
    console.log('  bonedist   not run — pass --bones <correspondence.json | identity> for the stage-3 per-frame');
    console.log('             bone world-transform distance. It reports and gates nothing.');
  }
  console.log('  Section figures are means of their own measures. There is no rung score:');
  console.log('  a rung is cleared by a person reading the measures, and docs/LADDER.md records it.');

  if (flags.json !== undefined) {
    // No `gates` field, deliberately. The rung's gate string names its features
    // and its per-skeleton counts, which `bench/runs/README.md` forbids a run
    // from reading — and this report is one of the six files the run protocol
    // requires committing, so a copy of it here would sit inside every future
    // run's directory, which is exactly where the next author looks for process
    // notes. `rung` identifies the rung and carries nothing (issue #137). The
    // console block above still prints the gate string: that is for the person
    // reading the run, not a file the protocol commits.
    writeJson(flags.json, {
      rung: rung.id,
      example: rung.example,
      profile,
      candidate: { skeleton: skeletonPath, atlas: atlasPath },
      validate: report,
      // `referencePath`, not `reference`: a DiffReport already has a
      // `reference` of its own (the raw counts), and the spread wins.
      diffs: diffs.map((d) => ({
        label: d.skeleton.label,
        role: d.skeleton.role,
        referencePath: d.reference,
        ...d.report,
      })),
      check,
      // Absent rather than null when the flag was not passed: `bonedist: null`
      // in a stored record would read as "measured, nothing to report", and
      // that is the opposite of "not measured".
      ...(boneDists.length === 0
        ? {}
        : { boneDists: boneDists.map((b) => ({ label: b.skeleton.label, role: b.skeleton.role, ...b.report })) }),
    });
  }

  if (report.failures.length > 0) {
    console.error(`rigc: candidate is not valid Spine — ${report.failures.length} assertion(s) failed`);
    process.exit(1);
  }
}
