import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildRootFor } from '../../support/build-roots.ts';
import { probeDetail } from '../../support/report.ts';
import { withoutStageBox, stageFieldsOf } from '../../support/skeleton-probes.ts';
import { validate, threadedModel } from '../../support/supplier-journal.ts';
import { compile } from '../../../src/compile.ts';
import { diffSkeletons } from '../../../src/diff.ts';
import { ingest } from '../../../src/ingest.ts';
import type { CompileResult } from '../../../src/types.ts';
import { type ValidateProfile } from '../../../src/validate.ts';
import { type Say } from './round-trip.ts';
import type { RoundTrips } from './round-trip-cases.ts';

export function runStageBuilds(say: Say, { candidates }: RoundTrips): void {
  // --- IG71: a stageless skeleton comes back byte for byte (issue #714) -----
  //
  // What IG06 records about the absence is only worth having if the rebuild is
  // the file that was read. The exam's byte round-trip subject was 0 of 42 on
  // this alone, so the equality is measured here on the shape it counted — a
  // header with none of the four fields — and `diff` is asked the question the
  // card put to it: both sides absent is agreement, `bounds_present` 1/1, and
  // `bounds_box` has no two boxes to compare.
  {
    const probe = candidates.find((c) => c.name === 'ingest_probe')!;
    const root = buildRootFor(probe.home, 'rigc-ingest-stageless-');
    const dirA = join(root, 'A');
    const dirB = join(root, 'B');
    for (const dir of [dirA, dirB]) mkdirSync(dir, { recursive: true });
    const built = compile({
      rigPath: probe.rigPath,
      motionPath: probe.motionPath,
      outDir: dirA,
      manifestPath: probe.manifestPath,
      imagesDir: probe.imagesDir,
    });
    writeFileSync(join(dirA, 'skeleton.atlas'), built.atlasText);
    const sourceText = withoutStageBox(built.skeletonText);
    const read = ingest(JSON.parse(sourceText) as Record<string, unknown>, {
      name: 'p',
      art: 'none',
      source: 's.json',
      version: '0',
    });
    writeFileSync(join(root, 'rig.json'), `${JSON.stringify(read.rig, null, 2)}\n`);
    writeFileSync(join(root, 'motion.json'), `${JSON.stringify(read.motion, null, 2)}\n`);
    let rebuilt: CompileResult | null = null;
    let refusedWith = '';
    try {
      rebuilt = compile({
        rigPath: join(root, 'rig.json'),
        motionPath: join(root, 'motion.json'),
        outDir: dirB,
        atlasInPath: join(dirA, 'skeleton.atlas'),
      });
    } catch (err) {
      refusedWith = err instanceof Error ? err.message : String(err);
    }
    const rebuiltGate =
      rebuilt === null
        ? null
        : validate({
            skeletonText: rebuilt.skeletonText,
            atlasText: rebuilt.atlasText,
            atlasDir: dirA,
            declaredDurations: rebuilt.declaredDurations,
            modelText: threadedModel(rebuilt, rebuilt.atlasText),
            rig: rebuilt.rig,
            // The probe is a validity probe — dark colours, a clipping
            // attachment — so the renderer's rulebook refuses it staged or not;
            // A14's SKIP on a stageless build is S36's measurement.
            profile: 'spine',
          });
    // The probe is a coverage probe that no suite gates, so the rebuild is held
    // to the verdicts of the STAGED source it came from rather than to green:
    // taking the stage off may move no assertion either way.
    const stagedGate = validate({
      skeletonText: built.skeletonText,
      atlasText: built.atlasText,
      atlasDir: dirA,
      declaredDurations: built.declaredDurations,
      modelText: threadedModel(built, built.atlasText),
      rig: built.rig,
      profile: 'spine',
    });
    const verdictsOf = (gate: ReturnType<typeof validate>): string =>
      JSON.stringify({
        passed: [...gate.passed].sort(),
        failed: gate.failures.map((f) => `${f.assertion} ${f.detail}`).sort(),
        skipped: gate.skipped.map((sk) => sk.assertion).sort(),
      });
    const report = rebuilt === null ? null : diffSkeletons(JSON.parse(sourceText), JSON.parse(rebuilt.skeletonText));
    const present = report?.header.measures.find((m) => m.id === 'skeleton.bounds_present');
    const box = report?.header.measures.find((m) => m.id === 'skeleton.bounds_box');
    const blockers = read.findings.filter((f) => f.kind === 'blocker');
    const tripProbes = [
      ...(stageFieldsOf(built.skeletonText).length === 4
        ? []
        : ['the probe\'s own build declares no full stage, so taking it off tests nothing']),
      ...blockers.map((f) => `ingest recorded a blocker: ${f.code} — ${f.detail.slice(0, 120)}`),
      ...(rebuilt === null ? [`the specs ingest wrote were refused by build: ${refusedWith.slice(0, 200)}`] : []),
      ...(rebuilt !== null && rebuilt.skeletonText !== sourceText
        ? ['the rebuild is not the stageless source byte for byte']
        : []),
      ...(rebuiltGate === null || verdictsOf(rebuiltGate) === verdictsOf(stagedGate)
        ? []
        : ['the rebuild\'s verdicts differ from the staged source\'s, so the absence moved an assertion']),
      ...(report === null || (present?.matched === 1 && present.total === 1)
        ? []
        : [`bounds_present read ${present ? `${present.matched}/${present.total}` : 'nothing'}, not 1/1`]),
      ...(report === null || box?.total === 0 ? [] : [`bounds_box read ${box ? `${box.matched}/${box.total}` : 'nothing'}, not 0/0`]),
    ];
    const tripHeld = tripProbes.length === 0;
    say(
      'IG71_A_STAGELESS_SKELETON_INGESTS_WITH_NO_BLOCKER_AND_REBUILDS_BYTE_FOR_BYTE',
      tripHeld,
      probeDetail(
        tripHeld,
        tripProbes,
        `ingest_probe's build with x/y/width/height taken off: ${read.findings.length} finding(s), 0 blockers; ` +
          `build(ingest(A)) === A over ${sourceText.length} bytes; under spine the rebuild's ${rebuiltGate?.passed.length ?? 0} ` +
          `pass(es), ${rebuiltGate?.failures.length ?? 0} failure(s) and ${rebuiltGate?.skipped.length ?? 0} skip(s) are the ` +
          `staged source's own; diff reads bounds_present ${present?.matched}/${present?.total} ` +
          `and bounds_box ${box?.matched}/${box?.total} — ${box?.note ?? 'no note'}`,
        (count) => `${count} thing(s) the stageless round trip did not do:`,
      ),
      'issue #714: every production export of one corpus declares no stage, so a round trip that needed a caller\'s ' +
        'box was a round trip that could only succeed by inventing one. Byte identity is the claim because it is ' +
        'the only one strong enough — a rebuild with a plausible stage would pass every figure a rung reads',
    );
  }

  // --- IG72: the coverage probe's own build is green (issue #771) -----------
  //
  // Every other suite that builds a probe gates it; this one round-tripped
  // `ingest_probe` for months with no suite asking whether its OWN build passed,
  // and it did not — `A45` refused its `alpha` key at 0.2, a false refusal of
  // the gate's (S91). IG71 found it only because it held a rebuild to the
  // source's verdicts, and a failure present on both sides agrees with itself.
  // So the probe is held to green under the profile it targets, and the
  // renderer profile's refusals are stated rather than tolerated: each has to
  // be a rule `spine` does not run, read off `profileSkipped` rather than listed.
  {
    const probe = candidates.find((c) => c.name === 'ingest_probe')!;
    const outDir = buildRootFor(probe.home, 'rigc-ingest-own-');
    const built = compile({
      rigPath: probe.rigPath,
      motionPath: probe.motionPath,
      outDir,
      manifestPath: probe.manifestPath,
      imagesDir: probe.imagesDir,
    });
    const gateUnder = (profile: ValidateProfile): ReturnType<typeof validate> =>
      validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile,
      });
    const own = gateUnder('spine');
    const renderer = gateUnder('rig-play');
    const policy = new Set(own.profileSkipped.filter((p) => p.kind === 'renderer').map((p) => p.assertion));
    const refusedBy = [...new Set(renderer.failures.map((f) => f.assertion))];
    const ownProbes = [
      ...own.failures.map((f) => `under spine ${f.assertion}: ${f.detail.slice(0, 200)}`),
      ...renderer.failures
        .filter((f) => !policy.has(f.assertion))
        .map((f) => `under rig-play ${f.assertion}, which is not a renderer rule: ${f.detail.slice(0, 200)}`),
    ];
    const ownHeld = ownProbes.length === 0;
    say(
      'IG72_THE_COVERAGE_PROBES_OWN_BUILD_IS_GREEN_UNDER_SPINE_AND_REFUSED_ONLY_BY_RENDERER_RULES',
      ownHeld,
      probeDetail(
        ownHeld,
        ownProbes,
        `ingest_probe's build: under spine ${own.passed.length} pass(es), 0 failures, ${own.skipped.length} skip(s); ` +
          `under rig-play refused by [${refusedBy.join(', ')}] only, each a renderer rule spine does not run`,
        (count) => `${count} refusal(s) of the coverage probe's own build:`,
      ),
      'issue #771: every probe the selftest builds is gated green by the profile it targets, or the suite says why ' +
        'not. This one carries a dark colour and a clipping attachment on purpose — the coverage it exists for — so ' +
        'the renderer\'s rulebook refuses its dark colour by design (A12; the clip was refused as well until issue ' +
        '#1404 retired A11), and that is the one refusal it may carry',
    );
  }
}
