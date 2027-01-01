import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { packInputs } from '../build_pack.ts';
import { RUN_STAMP_FILE, readRunInputs, type RunInput, runStampClock, runStampPackage, runStampPath, spelledInput, writeRunStamp } from '../run_stamp.ts';
import { packAtlas } from '../../atlas.ts';
import { compile } from '../../compile.ts';
import { modelDocument } from '../../model.ts';
import { printBuildHeader, printCompiled, printHeaderBox } from './diagnostics.ts';
import { type BuildGate, runGate } from './gate.ts';
import { readBuildInvocation, readPackOptions } from './invocation.ts';
import { BUILD_ARTIFACT_FILES, plannedBuildAtlas, writeCopiedPages, writePackedPages } from './pages.ts';
import { readOwnBuildReport, writeBuildReport, type BuildReport } from './report.ts';

/**
 * Both entries write the Spine pair, the model document and the pages here.
 * Each supplies the gate that must pass before its build is written.
 */
export function runBuild(flags: Record<string, string>, gate: BuildGate, caller: BuildReport | null = null, wall?: () => string, sourceDateEpoch?: string): void {
  // The stamp's clock is settled first (issue #1725): a SOURCE_DATE_EPOCH it refuses stops the build before any read,
  // removal or write, so a bad value leaves the output directory exactly as it was.
  const now = wall === undefined ? undefined : runStampClock(sourceDateEpoch, wall);
  const { label, opts, profile, packing } = readBuildInvocation(flags);
  const packOpts = packing ? readPackOptions(flags) : null;
  const inputFiles: Array<Pick<RunInput, 'role' | 'path'>> = [
    { role: 'rig', path: opts.rigPath },
    { role: 'motion', path: opts.motionPath },
    ...(opts.manifestPath === undefined ? [] : [{ role: 'manifest' as const, path: opts.manifestPath }]),
    ...(flags.cuts === undefined ? [] : [{ role: 'cuts' as const, path: spelledInput(flags.cuts, 'file') }]),
  ];
  if (now !== undefined) {
    for (const input of inputFiles) runStampPath(opts.outDir, input.path);
    if (flags.report !== undefined) runStampPath(opts.outDir, flags.report);
  }
  // `--report` (issue #1213): `build`'s own, written by this body on either verdict — or the caller's
  // (`repack`'s), which this body writes on a red gate, since the exit leaves the caller no turn, and which the
  // caller writes when it has written its own output.
  const own = caller === null ? readOwnBuildReport(flags, opts.outDir, gate.supplier, [
    ...inputFiles,
    ...(opts.atlasInPath === undefined ? [] : [{ role: 'atlas-in', path: opts.atlasInPath }]),
  ]) : null;
  const record = caller ?? own;
  if (now !== undefined) rmSync(join(opts.outDir, RUN_STAMP_FILE), { force: true });
  const startedAt = now?.();
  const pkg = now === undefined ? undefined : runStampPackage();
  let inputs: RunInput[] = [];
  let inputReadError: unknown;
  try {
    inputs = now === undefined ? [] : readRunInputs(inputFiles);
  } catch (error) {
    // Preserve the compiler's named input refusals before reporting receipt I/O.
    inputReadError = error;
  }
  const outputs: string[] = [];
  printBuildHeader(label, opts);
  const result = compile(opts);
  if (inputReadError !== undefined) throw inputReadError;
  printCompiled(opts, result);
  printHeaderBox(result);

  // The model's document is spelled before the gate, so the text A18 compares
  // is the text written, and a model the document cannot carry is refused
  // before anything is (issue #922). It states where each region sits in the
  // atlas written beside it (`pages`, issue #1016), so it is spelled from that
  // atlas: under `--copy-images` the text with the copies' page names, planned
  // here from the text alone and copied after the gate.
  // Under `--pack` the pages move again after this gate, and the document
  // written is the one the packed gate below spells and compares.
  const copying = flags['copy-images'] !== undefined;
  const writtenAtlas = (atlasText: string): string => (copying ? plannedBuildAtlas(atlasText, opts.outDir, now !== undefined) : atlasText);
  let modelText = modelDocument(result.model, result.skeletonText, writtenAtlas(result.atlasText));
  console.log(gate.heading(profile));
  const failures = runGate(gate, record, 'compiled', result, modelText, opts, profile, writtenAtlas);
  if (failures > 0) {
    if (record !== null) writeBuildReport(record);
    console.error(`rigc: ${failures} assertion(s) failed — nothing written`);
    process.exit(1);
  }

  mkdirSync(opts.outDir, { recursive: true });

  // `--copy-images`: `--out` is otherwise NOT self-contained — a page's default
  // path is relative to the source art (often `../parts/foo.png`), which is
  // correct for a build sitting beside the project it came from and breaks the
  // moment the directory is zipped, committed or moved on its own (issue #217).
  // Opt-in only: the default stays exactly what it has always been.
  //
  // What is copied is what the ATLAS names, not what the image list holds: under
  // `--atlas-in` the two are different lists, and rebuilding the text from the
  // second wrote a file the pack never contained — zero bytes for a rig that
  // declares no parts, one fabricated page per part for a rig that does, both of
  // them green here because the gate above had already read the compile's own
  // text (issue #693, `src/emit.ts`).
  let atlasText = result.atlasText;
  if (copying) {
    const copied = writeCopiedPages(atlasText, opts.outDir, writtenAtlas);
    outputs.push(...copied.paths);
    atlasText = copied.atlasText;
  }

  // `--pack`: the parts go onto shared pages, which are written here as real
  // PNGs, so `--out` is self-contained by construction. The atlas above stays
  // the one the gate just read — packing changes only the ARRANGEMENT of the
  // bytes, and the sizes in `result.images` are still the ones measured off the
  // loose PNGs (see src/atlas.ts's header).
  if (packOpts !== null) {
    const packed = packAtlas(packInputs(result, packOpts.shape), packOpts);
    atlasText = packed.atlasText;
    outputs.push(...writePackedPages(packed, opts.outDir, packOpts.pageEdges, record));
    // The pages are on disk now, so the packed pair can be gated as an artifact
    // rather than trusted as a construction: A17 stats every page, A06 reads its
    // IHDR back, A07 re-reads the text shape, A08 re-joins every attachment onto
    // a region, and A18 compares a second independent compile+pack. Two gates on
    // one build is the cost of shipping a second atlas shape.
    console.log('  ..    validate (packed atlas, pages on disk)');
    const packAgain = packAtlas(packInputs(compile(opts), packOpts.shape), packOpts);
    // The document written is spelled from the packed atlas, and this gate's A18 compares it with a
    // second compile's spelled from the second, independent pack (issue #1016).
    modelText = modelDocument(result.model, result.skeletonText, atlasText);
    const packFailures = runGate(gate, record, 'packed', result, modelText, opts, profile, (text) => text, { text: atlasText, again: packAgain.atlasText });
    if (packFailures > 0) {
      if (record !== null) writeBuildReport(record);
      console.error(
        `rigc: ${packFailures} assertion(s) failed on the PACKED atlas — the pages were written to ` +
          `${opts.outDir}, the skeleton/atlas pair was not`,
      );
      process.exit(1);
    }
  }

  // rigc's own record of the compiled rig (`rigc-compiled/3`, issue #922;
  // its `pages` the atlas just written, issue #1016), written with the pair
  // and only after the same gate — under `--pack`, the packed one. rigc's own posing core
  // reads it (`readModel`, `src/core/index.ts`, issue #380's step 2).
  const artifactPaths = BUILD_ARTIFACT_FILES.map((file) => join(opts.outDir, file));
  const [skeletonPath, atlasPath, modelPath] = artifactPaths;
  writeFileSync(skeletonPath, result.skeletonText);
  writeFileSync(atlasPath, atlasText);
  writeFileSync(modelPath, modelText);
  for (const path of artifactPaths) console.log(`rigc: wrote ${path}`);
  // Written after the build, and printed nowhere: the lines a build prints are the same with the flag and without it.
  if (own !== null) {
    writeBuildReport(own);
    outputs.push(own.path);
  }
  if (now !== undefined && startedAt !== undefined && pkg !== undefined) {
    outputs.push(...artifactPaths);
    writeRunStamp(opts.outDir, inputs, outputs, pkg, startedAt, now);
  }
  // The next command is part of the message (issue #837). A green build is the
  // moment somebody wants to see what came out, and the one page rigc writes
  // for that is `preview` of exactly this directory — so the line names it,
  // with the path already resolved. Printed only here: a red build wrote
  // nothing, so there is nothing to look at and no line.
  console.log(gate.look(opts.outDir));
}
