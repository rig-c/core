import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { harnessTemp } from '../support/harness-temp.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { EVAL_ARGV_SLOT } from '../support/unit-eval-source.ts';
import { parseAtlasText } from '../../src/atlas.ts';
import { REPACK_WORK_PREFIX } from '../../src/repack.ts';
import { repackRun, repackPlantProgram, repackContext } from './repack/fixtures.ts';
import { checkRoundTrip } from './repack/round-trip.ts';
import { checkRefusals } from './repack/refusals.ts';
import { checkLossless } from './repack/lossless.ts';
import { checkHeader } from './repack/header.ts';
import { checkStageBox } from './repack/stage-box.ts';
import { checkKeptPages } from './repack/keep-pages.ts';

function runRepackSuite(): number {
  console.log('\n── repack: a packed build repacked from its own output (issue #1169) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const work = mkdtempSync(join(harnessTemp(), 'rigc-repack-suite-'));
  const context = repackContext(work, say);
  const { build, nodIn, flexIn, repack, runs } = context;
  const builtNod = build('nod', nodIn);
  const builtFlex = build('flex', flexIn);
  if (builtNod.status !== 0 || builtFlex.status !== 0) {
    say('RPK01_A_REPACK_UNDER_THE_INPUTS_OWN_SETTINGS_GIVES_BACK_ITS_SKELETON_ATLAS_AND_PAGES_BYTE_FOR_BYTE', false, `the inputs did not build: nod exit ${builtNod.status}, flex exit ${builtFlex.status}: ${(builtNod.stderr + builtFlex.stderr).trim().slice(0, 300)}`, '');
    rmSync(work, { recursive: true, force: true });
    return bad;
  }
  const nodRegions = parseAtlasText(readFileSync(join(nodIn, 'skeleton.atlas'), 'utf8')).regions.map((r) => r.name.trim());

  checkRoundTrip(context, nodRegions);
  checkRefusals(context);
  checkLossless(context, nodRegions);
  checkHeader(context, nodRegions);
  const stageBox = checkStageBox(context);
  checkKeptPages(context, stageBox);

  // --- RPK12: no directory left in tmpdir() on any exit path ---
  {
    const probes: string[] = [];
    const exits = (label: string, hook: string, status: number, word: string): void => {
      const run = repack(label, ['-e', repackPlantProgram(hook), EVAL_ARGV_SLOT, 'repack', nodIn, '--out', join(work, `${label}-out`)]);
      if (run.status !== status) probes.push(`${label}: exit ${run.status}, not ${status}`);
      if (run.made === null || !run.made.startsWith(join(work, `tmp-${label}`, REPACK_WORK_PREFIX))) probes.push(`${label}: named no ${REPACK_WORK_PREFIX}XXXXXX work directory in its tmpdir(), so it never reached the case`);
      if (!run.stderr.includes(word)) probes.push(`${label}: stderr does not say ${JSON.stringify(word)}`);
    };
    // A gate that goes red exits from inside `runBuild`, where no `finally` runs: a lifted part whose image data does not decode.
    exits('red-gate', "(dir, first) => { const b = readFileSync(join(dir, first)); writeFileSync(join(dir, first), Buffer.concat([Buffer.from(PNG_SIGNATURE), b.subarray(8, 33), Buffer.from(pngChunk('IDAT', new Uint8Array(64).fill(7))), Buffer.from(pngChunk('IEND', new Uint8Array(0)))])); }", 1, 'assertion(s) failed — nothing written');
    exits('throw', "() => { throw new Error('planted throw'); }", 1, 'planted throw');
    const census = repackRun(work, 'census', ['-e', `import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; mkdtempSync(join(tmpdir(), ${JSON.stringify(REPACK_WORK_PREFIX)}));`]);
    const censusRead = census.status === 0 && census.left.join(', ') === `${REPACK_WORK_PREFIX} +1`;
    if (!censusRead) probes.push(`the census plant (a ${REPACK_WORK_PREFIX} directory made and never removed) read exit ${census.status} and ${census.left.join(', ') || 'nothing'}, so a skipped removal would not be seen`);
    const leaked = runs.filter((r) => r.left.length > 0).map((r) => `${r.label} left ${r.left.join(', ')}`);
    probes.push(...leaked);
    const made = runs.length;
    const held = probes.length === 0;
    say(
      'RPK12_A_REPACK_LEAVES_NO_DIRECTORY_IN_TMPDIR_ON_ANY_EXIT_PATH',
      held,
      probeDetail(held, probes, `every one of this suite's ${made} repack run(s), each in a private tmpdir() — green, refused before the work directory, refused by check (a) or (b) after it, a red gate exiting from inside runBuild, an uncaught throw — left 0 rigc-* entries; the census reads a planted directory nobody removed as ${REPACK_WORK_PREFIX} +1`),
      'issue #1169 (and #1137, #1140): a temporary directory nobody empties is a cost every later Bun start pays, and a gate that exits from inside runBuild runs no finally — the exit listener is what removes the directory there',
    );
  }

  rmSync(work, { recursive: true, force: true });
  return bad;
}

export { runRepackSuite };
