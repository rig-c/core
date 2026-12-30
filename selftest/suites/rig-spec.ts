import { writeJsonAsAuthored } from '../support/authored-json.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { optsForFixture, ARTICULATED } from '../support/legacy-fixtures.ts';
import { compile, CompileError } from '../../src/compile.ts';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkDeclarations } from './rig-spec/declarations.ts';
import { checkNumbers } from './rig-spec/numbers.ts';
import { checkValueTypes } from './rig-spec/value-types.ts';
import { checkEnums } from './rig-spec/enums.ts';
import { checkTimelines } from './rig-spec/timelines.ts';
import { checkRequiredKeys } from './rig-spec/required-keys.ts';
import { checkManifest } from './rig-spec/manifest.ts';
import { checkAttachments } from './rig-spec/attachments.ts';
import { checkConstraints } from './rig-spec/constraints.ts';
import { checkTint } from './rig-spec/tint.ts';
import { checkSkins } from './rig-spec/skins.ts';
import { checkSeries } from './rig-spec/series.ts';
import { checkConsumerMix } from './rig-spec/consumer-mix.ts';
import { checkFrameSizes } from './rig-spec/frame-sizes.ts';
import { RIG_MUTANTS } from './rig-spec/mutants.ts';

function runRigSuite(): number {
  const opts = optsForFixture(ARTICULATED);
  const sourceText = readFileSync(opts.rigPath, 'utf8');
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-rigspec-'));
  const rigPath = join(dir, 'probe.rig.json');
  let bad = 0;
  console.log(`\n── rig spec refusals (${ARTICULATED.rig}) ──`);

  // Positive control. The copy must compile to the same bytes as the original,
  // or every refusal below could be the copy's fault rather than the edit's.
  writeFileSync(rigPath, sourceText);
  const pristine = compile(opts);
  try {
    const copied = compile({ ...opts, rigPath });
    if (copied.skeletonText === pristine.skeletonText && copied.atlasText === pristine.atlasText) {
      console.log('  PASS  CONTROL_RIG_COPY_COMPILES_IDENTICALLY');
    } else {
      bad++;
      console.log('  FAIL  CONTROL_RIG_COPY_COMPILES_IDENTICALLY: the untouched copy emitted different bytes');
    }
  } catch (err) {
    bad++;
    console.log(`  FAIL  CONTROL_RIG_COPY_COMPILES_IDENTICALLY: ${(err as Error).message}`);
  }

  for (const mutant of RIG_MUTANTS) {
    const rig = JSON.parse(sourceText) as Record<string, unknown>;
    mutant.mutate(rig);
    writeJsonAsAuthored(rigPath, rig);
    let message: string | null = null;
    try {
      compile({ ...opts, rigPath });
    } catch (err) {
      message = err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }
    if (message !== null && message.includes(mutant.expect)) {
      console.log(`  PASS  ${mutant.name}`);
      console.log(`          refused with: ${message}`);
      console.log(`          origin: ${mutant.origin}`);
    } else {
      bad++;
      console.log(
        `  FAIL  ${mutant.name}: expected a refusal naming ${JSON.stringify(mutant.expect)}, got ` +
          (message === null ? 'a clean compile — the broken rig went through' : message),
      );
    }
  }

  const context = { sourceText, rigPath, opts, pristine, dir };
  bad += checkDeclarations(context);
  bad += checkNumbers(context);
  bad += checkValueTypes(context);
  bad += checkEnums(context);
  bad += checkTimelines(context);
  bad += checkRequiredKeys(context);
  bad += checkManifest(context);
  bad += checkAttachments(context);
  bad += checkConstraints();
  bad += checkTint(context);
  bad += checkSkins();
  bad += checkSeries();
  bad += checkConsumerMix();
  bad += checkFrameSizes();
  return bad;
}

export { RIG_MUTANTS, runRigSuite };
