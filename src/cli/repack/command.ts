import { DEFAULT_PADDING, DEFAULT_PAGE_SIZE, parseAtlasText } from '../../atlas.ts';
import { MODEL_DOCUMENT_FILE } from '../../model.ts';
import { atlasRefusals } from '../../repack/atlas-refusals.ts';
import { documentDisagreements } from '../../repack/comparisons.ts';
import { REPACK_WORK_PREFIX, RepackError } from '../../repack/contract.ts';
import { keptPageRefusals } from '../../repack/kept-page-refusals.ts';
import { liftAtlas } from '../../repack/regions.ts';
import { UsageError } from '../args.ts';
import { type BuildGate, readIntFlag, readPackShape, readPageEdges, readProfile, readReportFlag } from '../build_command.ts';
import { parseJsonNamed } from '../cut_inputs.ts';
import { documentStageBeside, modelTextBeside, readSkeletonText, resolveBuild } from '../shared/build-files.ts';
import { type CommandArgs } from '../shared/dispatch.ts';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { keptPagesDocument } from './kept-pages.ts';
import { ACCEPT_FLAG, KEEP_PAGES_FLAG, readKeptOut, readOut, readStageFlag, refuseKeepPagesConflicts } from './options.ts';
import { writePackedBuild } from './packed.ts';
import { writeRebuildSpecs } from './rebuild.ts';

/**
 * A hook between the lift and the build, given the directory the parts were
 * lifted into — the selftest's plant (`RPK`), which alters a lifted part to
 * show check (a) refusing before anything is written. Nothing else passes one.
 */
export type RepackPlant = (liftDir: string) => void;

/**
 * repack — the command body both entries register, with the entry's own gate
 * (`build`'s). `plant` is the selftest's (`RepackPlant`).
 */
export function cmdRepack({ flags, positional }: CommandArgs, gate: BuildGate, plant?: RepackPlant): void {
  const keeping = flags[KEEP_PAGES_FLAG] !== undefined;
  if (keeping) refuseKeepPagesConflicts(flags);
  if (positional.length !== 1) throw new UsageError(`repack takes one path — the build directory, or its skeleton.json — and was given ${positional.length}`);
  // Every flag read before anything is: a typo is a usage error, never a default.
  const packing: Record<string, string> = keeping
    ? { profile: readProfile(flags) }
    : {
        'page-size': String(readIntFlag(flags, 'page-size', DEFAULT_PAGE_SIZE)),
        padding: String(readIntFlag(flags, 'padding', DEFAULT_PADDING)),
        'page-edges': readPageEdges(flags),
        'pack-shape': readPackShape(flags),
        profile: readProfile(flags),
      };
  const stage = readStageFlag(flags.stage);
  const out = keeping ? readKeptOut(flags) : readOut(flags);
  // `--report` (issue #1213): refused inside --out, written on a red gate by the build body and here once --out is written.
  const record = readReportFlag(flags, 'repack', out, gate.supplier);
  const input = resolveBuild(positional[0], flags.atlas);
  if (input.atlas !== 'there') throw new UsageError(input.atlasRefusal);
  const atlasDir = dirname(input.atlasPath);
  if (keeping && resolve(atlasDir) !== resolve(dirname(input.skeletonPath))) {
    throw new UsageError(
      `repack --${KEEP_PAGES_FLAG}: the atlas ${input.atlasPath} is not in the skeleton's directory ${dirname(input.skeletonPath)} — ` +
        `${MODEL_DOCUMENT_FILE} sits beside skeleton.json and states the atlas's page names as paths from there, so beside this skeleton they would name pages that are not there`,
    );
  }
  const skeletonText = readSkeletonText(input.skeletonPath);
  const atlasText = readFileSync(input.atlasPath, 'utf8');
  const parsed = parseAtlasText(atlasText);

  console.log(`rigc repack ${input.skeletonPath}`);
  console.log(`  ..    atlas  ${input.atlasPath}`);
  console.log(`  ..    out    ${out}`);
  console.log(
    keeping
      ? `  ..    keep   --${KEEP_PAGES_FLAG}: the atlas and its pages are kept as they are and ${MODEL_DOCUMENT_FILE} is the one file written; profile ${packing.profile}`
      : `  ..    pack   page-size ${packing['page-size']}, padding ${packing.padding}, page-edges ${packing['page-edges']}, pack-shape ${packing['pack-shape']}, profile ${packing.profile}`,
  );

  // What the atlas cannot carry — through a repack, or into the document as it stands — all of it, before anything is made.
  const lifting = keeping ? null : atlasRefusals(parsed, atlasDir);
  const refusals = lifting === null ? keptPageRefusals(parsed, atlasDir) : lifting.refusals;
  const modelText = modelTextBeside(input.skeletonPath, skeletonText);
  const disagreement = modelText === undefined ? null : documentDisagreements((parseJsonNamed(modelText, join(dirname(input.skeletonPath), MODEL_DOCUMENT_FILE)) as { pages?: unknown }).pages, parsed);
  if (disagreement !== null) {
    refusals.push(
      ...disagreement.lines.map(
        (line) => `the atlas and ${MODEL_DOCUMENT_FILE} beside it disagree — ${line}; the document is the record of where the build placed each region, so one of the two was edited after it was written`,
      ),
    );
  }
  if (refusals.length > 0) {
    throw new RepackError(
      `${input.atlasPath} ${keeping ? `cannot be stated by ${MODEL_DOCUMENT_FILE} as it stands` : 'cannot be lifted exactly'} — ${refusals.length} reason(s), and nothing was written:\n${refusals.map((r) => `  ${r}`).join('\n')}`,
    );
  }
  console.log(
    `  ..    model  ${
      disagreement === null
        ? `no ${MODEL_DOCUMENT_FILE} of this skeleton beside it (or one stating no pages); the atlas is read as it stands`
        : `the atlas held to ${MODEL_DOCUMENT_FILE}'s pages beside it: ${disagreement.regions} region(s), every placement field equal`
    }`,
  );

  const documentStage = documentStageBeside(input.skeletonPath, skeletonText);
  const work = mkdtempSync(join(tmpdir(), REPACK_WORK_PREFIX));
  console.error(`rigc repack: work directory ${work}`);
  const removeWork = (): void => rmSync(work, { recursive: true, force: true });
  // The `process.exit` inside `runBuild` (a red gate) and the refusal chain's are seen by no `finally`.
  const onExit = (code: number): void => {
    removeWork();
    if (code !== 0) console.error(`rigc repack: nothing was written to ${out}; the work directory ${work} was removed`);
  };
  process.on('exit', onExit);
  try {
    const liftDir = join(work, 'lift');
    const specsDir = join(work, 'specs');
    const buildDir = join(work, 'build');
    // Under --keep-pages nothing is lifted: the build resolves every part against the input atlas (`--atlas-in`), which reads no loose file.
    const lifted = lifting === null ? null : liftAtlas(lifting.pages, liftDir);
    if (lifted !== null && lifting !== null) {
      console.log(
        `  ..    lift   ${lifted.parts.size} region(s) off ${lifting.pages.length} page(s), each named once: ${lifted.turned} turned on its page, ${lifted.trimmed} trimmed of whitespace — ` +
          'each lifted as the drawing it is (extractRegion)',
      );
      if (plant !== undefined) plant(liftDir);
    }

    const { rigPath, motionPath } = writeRebuildSpecs(input.skeletonPath, skeletonText, specsDir, liftDir, stage, flags['stage-box'], documentStage);
    if (lifted === null || lifting === null) {
      keptPagesDocument({ gate, record, input, skeletonText, atlasText, parsed, out, rigPath, motionPath, buildDir, profile: packing.profile });
      return;
    }

    writePackedBuild({
      gate, record, packing, accepting: flags[ACCEPT_FLAG] !== undefined,
      skeletonPath: input.skeletonPath, skeletonText, atlasText, inputPages: lifting.pages,
      lifted, out, rigPath, motionPath, buildDir,
    });
  } finally {
    removeWork();
    process.off('exit', onExit);
  }
}
