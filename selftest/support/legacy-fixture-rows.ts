import { compile } from '../../src/compile.ts';
import { modelDocument } from '../../src/model.ts';
import type { CompileResult } from '../../src/types.ts';
import type { ValidateProfile } from '../../src/validate.ts';
import type { Artifacts } from './artifact-edits.ts';
import type { Options } from './legacy-fixtures.ts';
import { gateTextsOf } from './model-probes.ts';
import { type ModelTwin, validate } from './supplier-journal.ts';

interface Mutant {
  name: string;
  /** The silent failure this break reproduces, and where it was first seen. */
  origin: string;
  /**
   * The assertion that must fire — or `null` for an edit the gate must ACCEPT.
   *
   * ⚠️ The second kind is not decoration. Every time an assertion is WIDENED,
   * the risk moves from "it fires too rarely" to "it fires too often" and then
   * to "it no longer fires at all", and a suite made only of breaks cannot see
   * either end of that. A16 widening to accept `4.3.75-beta` is the first case:
   * the edit must be accepted, its 4.2 and 5.x neighbours must not.
   */
  expect: string | null;
  /**
   * Which rulebook to run the break against. Absent means `MUTANT_PROFILE`
   * (`rig-play`), the profile every other mutant in this file was written for
   * — the suite pins it rather than inheriting a default, so that flipping the
   * CLI's default (#221) cannot quietly stop a mutant's assertion from running
   * at all. A mutant that names a profile is asserting something about the SPLIT
   * rather than about one assertion — see M36a/M36b, the same edit under both.
   */
  profile?: ValidateProfile;
  /**
   * The break. `atlasDir` is the directory the gate resolves page names
   * against, for a break that has to put BYTES on disk rather than edit a text
   * (issue #1064: a page that is present and not a PNG). Every other row
   * ignores it.
   */
  mutate: (a: Artifacts, atlasDir: string) => Artifacts;
  /**
   * The rig info to gate the break under, derived from the pristine build's —
   * for a rule that reads a DECLARATION as well as the file (issue #855: A15
   * reads `invariants.idleDrivesMeshes`). Absent means the pristine rig info,
   * which is what every other row runs under. That the declaration reaches
   * `RigInfo` from a rig spec at all is the rig suite's control, not this one.
   */
  rig?: (rig: CompileResult['rig']) => CompileResult['rig'];
  /**
   * A further reading the report must satisfy beyond which assertion fired,
   * with what was read either way — printed under the verdict, so a pass shows
   * the figures it passed on. For a verdict whose TEXT is the product: a count,
   * a hint that must appear exactly once.
   */
  holds?: (report: ReturnType<typeof validate>, broken: Artifacts) => { held: boolean; read: string };
  /**
   * The model-side twin of this break (issue #1025): the same wrongness forged
   * into the pristine build's model document, or the reason no model field can
   * carry it. Required of a row whose break FAILS an assertion the model side
   * runs (`MOVED_ASSERTIONS`) — the supplier check runs the twin beside the
   * break and records whether the model side printed the identical line or
   * refused the forged document by the same object's name; a firing row with
   * no twin is named by `VF03`. Rows aimed at an assertion still on the round
   * trip alone need none.
   */
  twin?: ModelTwin;
}

interface Suite {
  name: string;
  opts: Options;
  mutants: Mutant[];
}

/**
 * The rulebook the mutation suite runs under, pinned.
 *
 * Every mutant in this file was written against the full 36, and 14 of those
 * rules exist only under `rig-play`. Under `spine` those 14 do not pass and do
 * not skip — they are `profileSkipped`, a third channel — so a mutant aimed at
 * one of them would come back with nothing fired and no complaint. This suite is
 * the reason the assertions are known to be reachable at all, so it names its
 * profile out loud instead of inheriting whatever the CLI happens to default to.
 */
const MUTANT_PROFILE: ValidateProfile = 'rig-play';

function runSuite(suite: Suite): number {
  const pristine = compile(suite.opts);
  const base: Artifacts = { skeletonText: pristine.skeletonText, atlasText: pristine.atlasText };
  let bad = 0;
  console.log(`\n── ${suite.name} (${pristine.rig.archetype}) ──`);

  // --- positive control -----------------------------------------------------
  const control = validate({
    ...base,
    atlasDir: suite.opts.outDir,
    declaredDurations: pristine.declaredDurations,
    rig: pristine.rig,
    modelText: modelDocument(pristine.model, pristine.skeletonText, pristine.atlasText),
    reEmit: gateTextsOf(compile(suite.opts)),
    profile: MUTANT_PROFILE,
  });
  if (control.failures.length === 0) {
    // Skips are reported separately from passes: an assertion with no data to
    // check has not checked anything, and folding it into the pass count is how
    // a vacuous gate comes to look like a kept one.
    const skips = control.skipped.length ? `, ${control.skipped.length} skipped: ${control.skipped.map((s) => s.assertion).join(', ')}` : '';
    console.log(`  PASS  CONTROL_PRISTINE_IS_GREEN  (${control.passed.length} assertions ran${skips})`);
  } else {
    bad++;
    console.log('  FAIL  CONTROL_PRISTINE_IS_GREEN');
    for (const f of control.failures) console.log(`          ${f.assertion}: ${f.detail}`);
  }

  // --- negative controls ----------------------------------------------------
  // The pristine build's model document, handed to every break below: the
  // supplier check reads it to tell an after-emit break from the build's own
  // output, and runs a row's `twin` against it (issue #1025). `validate()`
  // reads `modelText` only beside `reEmit`, so no break's verdict moves.
  const pristineModel = modelDocument(pristine.model, pristine.skeletonText, pristine.atlasText);
  for (const mutant of suite.mutants) {
    const broken = mutant.mutate(base, suite.opts.outDir);
    const report = validate({
      ...broken,
      atlasDir: suite.opts.outDir,
      declaredDurations: pristine.declaredDurations,
      rig: mutant.rig ? mutant.rig(pristine.rig) : pristine.rig,
      modelText: pristineModel,
      profile: mutant.profile ?? MUTANT_PROFILE,
    }, mutant.twin);
    const where = mutant.profile ? `  [profile ${mutant.profile}]` : '';
    const reading = mutant.holds ? mutant.holds(report, broken) : null;
    if (reading !== null && !reading.held) {
      bad++;
      console.log(`  FAIL  ${mutant.name}${where}: ${reading.read}`);
      continue;
    }
    if (mutant.expect === null) {
      // A tolerance control: this edit is legal and the gate must let it past.
      if (report.failures.length === 0) {
        console.log(`  PASS  ${mutant.name}${where}  (accepted, as it must be)`);
        if (reading !== null) console.log(`          read: ${reading.read}`);
        console.log(`          origin: ${mutant.origin}`);
      } else {
        bad++;
        console.log(
          `  FAIL  ${mutant.name}: this edit is legal and must be accepted, but [${report.failures.map((f) => f.assertion).join(', ')}] fired`,
        );
        for (const f of report.failures) console.log(`          ${f.assertion}: ${f.detail}`);
      }
      continue;
    }
    const hit = report.failures.find((f) => f.assertion === mutant.expect);
    if (hit) {
      console.log(`  PASS  ${mutant.name}${where}`);
      console.log(`          caught by ${hit.assertion}: ${hit.detail}`);
      if (reading !== null) console.log(`          read: ${reading.read}`);
      console.log(`          origin: ${mutant.origin}`);
    } else {
      bad++;
      console.log(
        `  FAIL  ${mutant.name}: expected ${mutant.expect}, got [${report.failures.map((f) => f.assertion).join(', ') || 'nothing — the break loaded clean'}]`,
      );
    }
  }
  return bad;
}

export { runSuite };
export type { Mutant, Suite };
