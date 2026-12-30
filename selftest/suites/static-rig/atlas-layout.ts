import { packWithFirstPageReplaced } from '../../support/atlas-fixture-probes.ts';
import { BLANK_LINE_LAYOUT_ONLY } from '../../support/document-timeline-probes.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { validate, threadedModel, type ModelTwin } from '../../support/supplier-journal.ts';
import { writeAtlasText, parseAtlasText } from '../../../src/atlas.ts';
import { compile, buildAtlasText } from '../../../src/compile.ts';
import { SKIP_NO_ATLAS_PAGE } from '../../../src/validate.ts';
import { TextureAtlas } from '@esotericsoftware/spine-core';
import { writeFileSync, mkdtempSync, readdirSync, copyFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { StaticRigCaseReporter } from './static-pose.ts';

function runPagelessAtlasCases(
  report: ReturnType<typeof validate>,
  policy: ReturnType<typeof validate>,
  say: StaticRigCaseReporter,
): void {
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
}

function runAtlasBlankLineCases(say: StaticRigCaseReporter): void {
  // --- S107–S109: A07 names a leading blank line as that (issue #803) ---
  //
  // `--atlas-in` no longer re-emits a pack's leading blank line, so the one place
  // it still reaches the gate is a file rigc did not write, handed to `validate`.
  // A07 used to read it at `line 1` as a SECOND blank line — "consecutive blank
  // lines", with no line 0 to be consecutive with — and printed one finding per
  // leading blank. The verdict is kept: all three texts below are refused. The
  // doubled blank is placed structurally, before the second region of the
  // overlay pack's first page, and every line number is read off where it went.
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

export { runPagelessAtlasCases, runAtlasBlankLineCases };
