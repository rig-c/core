import { UsageError } from './args.ts';
import { meshDepthNote, meshInfluenceNote, meshFit, meshBudget } from './mesh_report.ts';
import { packInputs, pageRectangle, packPageFigures, packLine } from './build_pack.ts';
import { DEFAULT_PACK_SHAPE, DEFAULT_PADDING, DEFAULT_PAGE_EDGES, DEFAULT_PAGE_SIZE, PACK_SHAPES, packAtlas, type PackShape, PAGE_EDGES, type PageEdges } from '../atlas.ts';
import { realDir, realKeepingName, spelledInput, spelledKeepingName, RUN_STAMP_FILE, readRunInputs, type RunInput, runStampClock, runStampPackage, runStampPath, writeRunStamp } from './run_stamp.ts';
import { copyAtlasPages, plannedPageCopies } from '../emit.ts';
import { BUILD_REPORT_SPEC, type BuildReportDocument, type BuildReportGate, type BuildReportSupplier, buildReportGate, buildReportText, CLI_DEFAULT_PROFILE, type GateHere, type PackPageFigures, VALIDATE_PROFILES } from '../assertions/report.ts';
import { type VerdictLists } from '../assertions/harness.ts';
import { type AssertionProfile } from '../assertions/kinds.ts';
import { compile, droppedStateReason, headerBoundsOf, type CompileOptions } from '../compile.ts';
import { DEFAULT_SHEET_FORMAT, SHEET_FORMATS, type SheetFormat } from '../sheet.ts';
import { MODEL_DOCUMENT_FILE, modelDocument } from '../model.ts';
import { type CompileResult, type DroppedState } from '../types.ts';
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative } from 'node:path';
import { resolveCut } from './cut_inputs.ts';

// ---------------------------------------------------------------------------
// what both `build` bodies share (issue #1060): the flags, the header and the compile's report
// ---------------------------------------------------------------------------

/**
 * Read `--profile`, defaulting to `spine` — see `CLI_DEFAULT_PROFILE`.
 *
 * An unknown name is a usage error rather than a silent fallback, and that
 * matters in both directions: a typo used to re-apply the strictest rulebook to
 * data the caller was trying to exempt, and it would now drop the policy layer
 * from a caller who typed `--profile spine-htlm` and believes they asked for it.
 * Neither is something to discover from a green.
 */
export function readProfile(flags: Record<string, string>): AssertionProfile {
  const raw = flags.profile;
  if (raw === undefined) return CLI_DEFAULT_PROFILE;
  const found = VALIDATE_PROFILES.find((p) => p === raw);
  if (!found) throw new UsageError(`--profile ${JSON.stringify(raw)}; known profiles: ${VALIDATE_PROFILES.join(', ')}`);
  return found;
}

/**
 * Read one non-negative integer flag, or its default.
 *
 * A usage error rather than a `NaN` that reaches the packer: `--padding two`
 * would otherwise place every region at NaN and write a blank page, which is a
 * green build and an empty picture.
 */
export function readIntFlag(flags: Record<string, string>, name: string, fallback: number): number {
  const raw = flags[name];
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) throw new UsageError(`--${name} takes a non-negative integer, got ${JSON.stringify(raw)}`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw new UsageError(`--${name} takes an integer at most ${Number.MAX_SAFE_INTEGER}, got ${JSON.stringify(raw)}`);
  return value;
}

/**
 * Read `--page-edges`, or its default — `pot`.
 *
 * An unknown value is a usage error for `readProfile`'s reason: a typo that fell
 * back to `pot` would hand the caller who asked for the smaller page the bigger
 * one, green, and say nothing.
 */
export function readPageEdges(flags: Record<string, string>): PageEdges {
  const raw = flags['page-edges'];
  if (raw === undefined) return DEFAULT_PAGE_EDGES;
  const found = PAGE_EDGES.find((e) => e === raw);
  if (!found) throw new UsageError(`--page-edges ${JSON.stringify(raw)}; known values: ${PAGE_EDGES.join(', ')}`);
  return found;
}

/**
 * Read `--sheet-format`, or its default — `json-hash` (issue #1560).
 */
export function readSheetFormat(flags: Record<string, string>): SheetFormat {
  const raw = flags['sheet-format'];
  if (raw === undefined) return DEFAULT_SHEET_FORMAT;
  const found = SHEET_FORMATS.find((f) => f === raw);
  if (!found) throw new UsageError(`--sheet-format ${JSON.stringify(raw)}; known formats: ${SHEET_FORMATS.join(', ')}`);
  return found;
}

/**
 * Read `--pack-shape`, or its default — `rect` (issue #1099).
 *
 * Refused on any other value for `readPageEdges`'s reason: a typo that fell
 * back to `rect` would hand the caller who asked for the denser page the
 * looser one, green, and say nothing.
 */
export function readPackShape(flags: Record<string, string>): PackShape {
  const raw = flags['pack-shape'];
  if (raw === undefined) return DEFAULT_PACK_SHAPE;
  const found = PACK_SHAPES.find((e) => e === raw);
  if (!found) throw new UsageError(`--pack-shape ${JSON.stringify(raw)}; known values: ${PACK_SHAPES.join(', ')}`);
  return found;
}

/**
 * `build`'s invocation, read and refused before anything compiles — the cut,
 * the profile, and the flag combinations that disagree about one question —
 * for both bodies of the command (issue #1060): the one that writes the Spine
 * pair (`./spine_commands.ts`) and the one that writes the model document
 * alone (`./core_commands.ts`). Moved here unchanged from `cmdBuild`.
 */
export function readBuildInvocation(flags: Record<string, string>): { label: string; opts: CompileOptions; profile: AssertionProfile; packing: boolean } {
  const { label, opts } = resolveCut(flags, 'build');
  const profile = readProfile(flags);
  const packing = flags.pack !== undefined;
  // Two combinations are refused rather than silently resolved, because in each
  // one the two flags disagree about a single question and there is no answer
  // that is not a guess about which the caller meant. (There were three until
  // issue #266 — see the note below the second.)
  if (packing && opts.atlasInPath !== undefined) {
    throw new UsageError(
      '--pack and --atlas-in are opposite directions through the same door: --pack MAKES an atlas out of the ' +
        'loose parts, --atlas-in resolves the parts against one somebody already made. Pick one',
    );
  }
  if (packing && flags['copy-images'] !== undefined) {
    throw new UsageError(
      '--pack already writes self-contained pages into --out (that is what packing is), and --copy-images copies ' +
        'the loose part PNGs, which a packed atlas does not reference. Drop --copy-images',
    );
  }
  // The copy itself happens after the gate (below). The header has to know NOW,
  // because the skeleton text the gate reads is the skeleton text that is written
  // — `skeleton.images` says where the parts will be (issue #370).
  if (flags['copy-images'] !== undefined) opts.copyImages = true;
  // `--pack --profile spine-html` used to be the third refusal here, because
  // A06's coverage clause was "one part per page" flat and a legitimate pack
  // arrived at the gate reading as a defect. Since issue #266's second follow-up
  // that clause is "one part per page OR a tiling page", so the combination is
  // now a build like any other — and it is the only one that puts the renderer's
  // own rulebook over shared-page sampling.
  if (!packing) {
    for (const name of ['page-size', 'padding', 'page-edges', 'pack-shape'] as const) {
      if (flags[name] !== undefined) throw new UsageError(`--${name} only means something with --pack`);
    }
  }
  return { label, opts, profile, packing };
}

/** Six decimal places: display error <=0.5e-6 per scalar; cells/counts remain integers. */
export function printAlphaClips(result: Pick<CompileResult, 'alphaClips'>): void {
  for (const clip of result.alphaClips ?? []) console.log(
    `  CLIP  ${clip.target} from=${clip.source} alpha=${clip.alpha} tolerance=${clip.tolerance} drawing-px ` +
    `vertices=${clip.vertices}/${clip.maxVertices} traced=${clip.tracedVertices} simplified=${clip.simplifiedVertices} ` +
    `coverage=${clip.coverage.toFixed(6)} (${clip.coveredArt}/${clip.artPixels}) ` +
    `falsePositive=${clip.falsePositive} falseNegative=${clip.falseNegative} ` +
    `maxTraceDeviation=${clip.maxTraceDeviation.toFixed(6)}drawing-px ` +
    `maxBindingDeviation=${clip.maxBindingDeviationWorld.toFixed(6)}world-units overshoot=${clip.overshoot.toFixed(6)}drawing-px`,
  );
}

/** The lines a build opens on: the cut, then its two input files. */
export function printBuildHeader(label: string, opts: CompileOptions): void {
  console.log(`rigc build ${label}`);
  // Named explicitly and on their own lines rather than folded into the header
  // above: with two input files, a header that names only one of them (the rig,
  // historically) reads as though it were the one at fault whenever the error
  // that follows actually comes from the other.
  console.log(`  ..    rig    ${opts.rigPath}`);
  console.log(`  ..    motion ${opts.motionPath}`);
}

/** What a compile measured, as `build` reports it before its gate: the parts, the dropped states, the absent parts, the meshes, the physics. */
export function printCompiled(opts: CompileOptions, result: Pick<CompileResult, 'images' | 'droppedStates' | 'absentParts' | 'meshes' | 'rig' | 'physics' | 'alphaClips'>): void {
  if (opts.atlasInPath !== undefined) console.log(`  ..    atlas-in ${opts.atlasInPath}`);
  console.log(`  ..    ${result.images.length} part page(s):`);
  for (const img of result.images) {
    // An imported part says where on the page it came from, because "resolved
    // against a region" is the claim `--atlas-in` makes and a line that only
    // repeated the page filename would look identical for all of them. A page
    // that declares a `scale:` also says so and shows the texels it was read
    // from: the size on the left is the DRAWING's and the rectangle is the
    // pack's, and issue #267 is the report that printed the second as the first.
    //
    // `pageRectangle` closes the line's last silence (issue #718), and it is
    // placed LAST rather than beside the turn it follows from, which is where
    // the card put it. The two clauses collide nowhere else, and the collision
    // is real: `scale 0.5 (373x106 texels)` is itself a size, so
    // `rotate 90, occupies 106x373 scale 0.5 (…)` reads as though the footprint
    // were the scaled quantity. As a trailing clause of the whole location
    // phrase it is unambiguous with a `scale:` line and identical to the card's
    // wording without one, which is every pack that has no `scale:` to state.
    const where =
      img.atlas === undefined
        ? img.page
        : `${img.page} @ ${img.atlas.x},${img.atlas.y}${img.atlas.degrees ? ` rotate ${img.atlas.degrees}` : ''}` +
          (img.atlasScale === undefined
            ? ''
            : ` scale ${img.atlasScale} (${img.atlas.originalWidth}x${img.atlas.originalHeight} texels)`) +
          pageRectangle(img.atlas);
    console.log(`  ..      ${img.region.padEnd(24)} ${img.width}x${img.height}  <- ${where}`);
  }
  for (const d of result.droppedStates) console.log(dropLine(d));
  // "The optional slots are optional" is a claim about this code path, so this
  // code path says which ones it left out rather than being silently right.
  for (const a of result.absentParts) {
    console.log(`  ABSENT ${a.slot}: ${a.why} — slot not emitted`);
  }
  printAlphaClips(result);
  for (const m of result.meshes) {
    console.log(
      `  MESH  ${m.slot.padEnd(12)} ${m.kind.padEnd(8)} ${m.vertices} vertices / ${m.triangles} triangles  ` +
        `${meshBudget(result.rig)}  bones=[${m.bones.join(', ')}]  attachments=[${m.attachments.join(', ')}]${meshFit(m)}` +
        meshDepthNote(m) +
        meshInfluenceNote(m),
    );
  }
  for (const ph of result.physics) {
    console.log(
      `  PHYS  ${ph.name.padEnd(12)} bone=${ph.bone.padEnd(14)} components=[${ph.components.join(', ')}] ` +
        `mix=${ph.mix}${ph.drivesMesh ? '  <- drives a mesh: its canvas re-rasterises while the spring settles' : ''}`,
    );
  }

}

/**
 * An atlas text to gate INSTEAD of the compile's own, with the second, independent
 * emit A18 compares it against.
 *
 * `--pack` is the only caller. A packed build is gated twice on purpose — once as
 * compiled (which is the gate that reads the loose PNGs, so `A06`'s size-vs-file
 * clause still measures the art R5 measures) and once as packed (which is the pair
 * that actually ships). Handing the second pass its texts rather than re-deriving
 * them here keeps `runGate` ignorant of what a pack is.
 */
interface AtlasOverride {
  text: string;
  again: string;
}

/**
 * What one gate of `build` is handed (issue #1060): the compile, the atlas text
 * it gates (the compile's own, or the packed one), the directory its pages
 * resolve against, the document `build` writes, and a second, independent
 * compile's three texts for A18 — the same arguments `cli.ts build` has always
 * handed `validate()`, so each entry's gate reads one statement of them.
 */
export interface BuildGateInput {
  result: CompileResult;
  atlasText: string;
  atlasDir: string;
  modelText: string;
  reEmit: { skeletonText: string; atlasText: string; modelText: string };
  profile: AssertionProfile;
}

/**
 * The gate a `build` body runs, by entry (issue #1060): `cli.ts`'s is the
 * round trip through spine-core (`./spine_commands.ts`), `cli_core.ts`'s the
 * model side and the rules restated over the emitted text
 * (`./core_commands.ts`). Everything else `build` does — compile, the
 * document, `--copy-images`, `--pack`, the writes and their order — is
 * `runBuild`'s, written once, so the two entries write the same build.
 */
export interface BuildGate {
  /** Which supplier this gate is, as the `--report` document names it (issue #1213). */
  supplier: BuildReportSupplier;
  /** The line before the first gate's report, naming what judges it. */
  heading: (profile: AssertionProfile) => string;
  /** Run the gate, print its report, and return the lists it printed — and, on the core entry, its `here:` line's values. */
  run: (input: BuildGateInput) => { report: VerdictLists & { profile: AssertionProfile }; here: GateHere | null };
  /** The command a green build ends by naming, for its own `--out`. */
  look: (outDir: string) => string;
}

function runGate(
  gate: BuildGate,
  record: BuildReport | null,
  atlasKind: BuildReportGate['atlas'],
  result: CompileResult,
  modelText: string,
  opts: CompileOptions,
  profile: AssertionProfile,
  /** The atlas text `build` writes for a compile's own — `--copy-images` renames the pages — which the second compile's document is spelled from, as `modelText` was (issue #1016). */
  written: (atlasText: string) => string,
  atlas?: AtlasOverride,
): number {
  // The determinism check compares a second, independent compile — its model
  // document included, which is the text `build` writes beside the pair, and
  // which states where each region sits in the atlas written with it (`pages`,
  // issue #1016): so the second document is spelled from the second compile's
  // atlas as it would be written, or from the second, independent pack.
  const again = compile(opts);
  const { report, here } = gate.run({
    result,
    atlasText: atlas ? atlas.text : result.atlasText,
    atlasDir: opts.outDir,
    modelText,
    reEmit: { skeletonText: again.skeletonText, atlasText: atlas ? atlas.again : again.atlasText, modelText: modelDocument(again.model, again.skeletonText, atlas ? atlas.again : written(again.atlasText)) },
    profile,
  });
  record?.gates.push(buildReportGate(atlasKind, report, here));
  return report.failures.length;
}

// ---------------------------------------------------------------------------
// --report: the build's report as a document (issue #1213)
// ---------------------------------------------------------------------------

/**
 * A `--report` in the making: where it goes, and what the run has stated so
 * far — every gate's lists and every `pack:` line's figures, recorded where
 * the line is printed and from the values it is printed from. `write` spells
 * the document (`buildReportText`) and writes it; nothing else in it is read
 * off the disk, the clock or the machine.
 */
export interface BuildReport {
  path: string;
  command: BuildReportDocument['command'];
  supplier: BuildReportSupplier;
  gates: BuildReportGate[];
  pack: PackPageFigures[] | null;
}

/** The document a recorded run states, keys in the order the spec writes them. */
export function buildReportDocument(record: BuildReport): BuildReportDocument {
  return { spec: BUILD_REPORT_SPEC, command: record.command, supplier: record.supplier, gates: record.gates, pack: record.pack };
}

/** Write what the run stated to `--report`. Called when a gate has reached its verdict: before a red gate's exit, after a green build's last write. */
export function writeBuildReport(record: BuildReport): void {
  writeFileSync(record.path, buildReportText(buildReportDocument(record)));
}

/**
 * `--report <file>` read for a command whose build goes into `outDir`: the
 * file resolved against the working directory, refused by name when it is
 * inside `outDir` or is `outDir` — the build's directory holds the files A18
 * and `emit_hashes` hold byte-identical, and a report there would be a file of
 * the build that is not the build — and refused when a directory stands at the
 * path. A file already at the path is removed here, before anything is
 * compiled, so the file at `--report` is always this run's: a run that reaches
 * no gate (a usage refusal after this point, a compile error, a repack refused
 * before or after its gate) leaves no document rather than an earlier run's.
 * `null` when the flag is absent.
 */
export function readReportFlag(flags: Record<string, string>, command: BuildReport['command'], outDir: string, supplier: BuildReportSupplier): BuildReport | null {
  const raw = flags.report;
  if (raw === undefined) return null;
  // Whether the report sits inside `--out` is a filesystem question, answered through links on every platform
  // (issue #1773); the path handed on (and written into `run.json`'s `outputs`) follows `LINK_RULE`, as `outDir`
  // does (issue #1775).
  const within = relative(realDir(outDir), realKeepingName(raw));
  if (within === '' || (!within.startsWith('..') && !isAbsolute(within))) {
    throw new UsageError(
      `--report ${raw} is inside --out ${outDir}: the report is written beside a build, never into it — --out holds the build's own files, ` +
        'which A18 and emit_hashes hold byte-identical. Name a path outside --out',
    );
  }
  const path = spelledKeepingName(raw);
  if (existsSync(path) && statSync(path).isDirectory()) throw new UsageError(`--report ${raw} is a directory; it takes the path of the file to write`);
  rmSync(path, { force: true });
  return { path, command, supplier, gates: [], pack: null };
}

/**
 * The line `build` prints when the rig declares a stage and the header carries
 * no setup-pose bounding box (issue #907): why — nothing drawn, a region with
 * no atlas rectangle, or a setup pose rigc's core leaves out
 * (`headerBoundsOf`). Silent where the box is written, or where the rig
 * declares no stage, which asked for no box.
 */
function printHeaderBox(result: CompileResult): void {
  if (result.model.stage === null || typeof result.skeleton.skeleton.width === 'number') return;
  const { why } = headerBoundsOf(result.model, result.atlasText);
  if (why !== null) console.log(`  ..    header  no setup-pose bounding box — ${why}`);
}

/**
 * build — moved here unchanged from `./spine_commands.ts` (issue #1060) but
 * for its gate, which the entry hands in (`BuildGate`): both entries write
 * the Spine pair, the model document and the pages by this one body.
 */
export function runBuild(flags: Record<string, string>, gate: BuildGate, caller: BuildReport | null = null, wall?: () => string, sourceDateEpoch?: string): void {
  // The stamp's clock is settled first (issue #1725): a SOURCE_DATE_EPOCH it refuses stops the build before any read,
  // removal or write, so a bad value leaves the output directory exactly as it was.
  const now = wall === undefined ? undefined : runStampClock(sourceDateEpoch, wall);
  const { label, opts, profile, packing } = readBuildInvocation(flags);
  const packOpts = packing ? {
      pageSize: readIntFlag(flags, 'page-size', DEFAULT_PAGE_SIZE),
      padding: readIntFlag(flags, 'padding', DEFAULT_PADDING),
      pageEdges: readPageEdges(flags),
      shape: readPackShape(flags),
      pageStem: 'skeleton',
    } : null;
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
  const own = caller === null ? readReportFlag(flags, 'build', opts.outDir, gate.supplier) : null;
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
  // here from the text alone (`plannedPageCopies`) and copied after the gate.
  // Under `--pack` the pages move again after this gate, and the document
  // written is the one the packed gate below spells and compares.
  const copying = flags['copy-images'] !== undefined;
  const writtenAtlas = (atlasText: string): string => (copying ? plannedPageCopies(atlasText, opts.outDir).atlasText : atlasText);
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
  if (flags['copy-images'] !== undefined) {
    const copied = copyAtlasPages(atlasText, opts.outDir);
    // The document's pages were spelled from the plan; the copy is held to it before anything of the pair is written.
    if (copied.atlasText !== writtenAtlas(result.atlasText)) {
      throw new Error(`internal: --copy-images wrote an atlas whose page names are not the ones ${MODEL_DOCUMENT_FILE} was spelled with — nothing of the pair was written`);
    }
    outputs.push(...copied.pages.map((page) => join(opts.outDir, page.to)));
    atlasText = copied.atlasText;
    console.log(`  ..    copy-images: ${copied.pages.length} page(s) copied into ${opts.outDir}`);
    for (const p of copied.pages) {
      const note = p.to === basename(p.from) ? '' : '  (renamed — basename collision)';
      console.log(`  ..      ${p.to.padEnd(24)} <- ${p.from}  (${p.regions} region(s))${note}`);
    }
  }

  // `--pack`: the parts go onto shared pages, which are written here as real
  // PNGs, so `--out` is self-contained by construction. The atlas above stays
  // the one the gate just read — packing changes only the ARRANGEMENT of the
  // bytes, and the sizes in `result.images` are still the ones measured off the
  // loose PNGs (see src/atlas.ts's header).
  if (packOpts !== null) {
    const packed = packAtlas(packInputs(result, packOpts.shape), packOpts);
    atlasText = packed.atlasText;
    if (record !== null) record.pack = [];
    for (const page of packed.pages) {
      page.plate.writePng(join(opts.outDir, page.name));
      outputs.push(join(opts.outDir, page.name));
      const figures = packPageFigures(page, packed.placements.filter((p) => packed.pages[p.page].name === page.name).length, packed.padding, packOpts.pageEdges, packed.shape);
      record?.pack?.push(figures);
      console.log(packLine(figures));
    }
    for (const place of packed.placements) {
      console.log(
        `  ..      ${place.region.padEnd(24)} ${place.width}x${place.height} -> ` +
          `${packed.pages[place.page].name} @ ${place.x},${place.y}`,
      );
    }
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

  writeFileSync(join(opts.outDir, 'skeleton.json'), result.skeletonText);
  writeFileSync(join(opts.outDir, 'skeleton.atlas'), atlasText);
  // rigc's own record of the compiled rig (`rigc-compiled/3`, issue #922;
  // its `pages` the atlas just written, issue #1016), written with the pair
  // and only after the same gate — under `--pack`, the packed one. rigc's own posing core
  // reads it (`readModel`, `src/core/index.ts`, issue #380's step 2).
  writeFileSync(join(opts.outDir, MODEL_DOCUMENT_FILE), modelText);
  console.log(`rigc: wrote ${join(opts.outDir, 'skeleton.json')}`);
  console.log(`rigc: wrote ${join(opts.outDir, 'skeleton.atlas')}`);
  console.log(`rigc: wrote ${join(opts.outDir, MODEL_DOCUMENT_FILE)}`);
  // Written after the build, and printed nowhere: the lines a build prints are the same with the flag and without it.
  if (own !== null) {
    writeBuildReport(own);
    outputs.push(own.path);
  }
  if (now !== undefined && startedAt !== undefined && pkg !== undefined) {
    outputs.push(...['skeleton.json', 'skeleton.atlas', MODEL_DOCUMENT_FILE].map((file) => join(opts.outDir, file)));
    writeRunStamp(opts.outDir, inputs, outputs, pkg, startedAt, now);
  }
  // The next command is part of the message (issue #837). A green build is the
  // moment somebody wants to see what came out, and the one page rigc writes
  // for that is `preview` of exactly this directory — so the line names it,
  // with the path already resolved. Printed only here: a red build wrote
  // nothing, so there is nothing to look at and no line.
  console.log(gate.look(opts.outDir));
}

/**
 * One `DROP` line, written once because two outcomes print it.
 *
 * A build that succeeds prints it in its report; a build that REFUSES prints it
 * under the refusal (issue #671), and the two have to be the same line or the
 * failing run would be quoting a different fact from the one the green run
 * shows. What it names — a file or a region — is `droppedStateReason`'s, in the
 * compiler, beside the code that decided which of the two was consulted.
 */
export function dropLine(dropped: DroppedState): string {
  return `  DROP  ${dropped.slot}/${dropped.state}: ${droppedStateReason(dropped)} (state not emitted)`;
}
