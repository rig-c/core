import { cmdDelegate } from './delegate.ts';
import { validateEmittedText } from '../assertions/emitted/index.ts';
import { validateModel } from '../assertions/model/index.ts';
import { reportLines } from '../assertions/report.ts';
import { compile, relativeImagesPath } from '../compile.ts';
import { CoreInputError, readModel } from '../core/index.ts';
import { leverFractionWhy, leverHeader, leverLines, leverReading, type LeverReading, type WhirlAnimation, WHIRL_HEADER, whirlLines, whirlReading } from '../whirl.ts';
import { ingest, type IngestFinding, IngestSpecRefused, type IngestStage } from '../ingest.ts';
import { MODEL_DOCUMENT_FILE, modelDocument } from '../model.ts';
import { parseMotionSpec } from '../motion.ts';
import { splitMesh } from '../meshsplit.ts';
import { cmdRepack } from './repack.ts';
import { writeWhole } from './write_whole.ts';
import { runStampClock, spelledDir, spelledInput } from './run_stamp.ts';
import { GUIDE_FILE, GUIDE_RULE_TABLES_ELSEWHERE, guideAnswer, refusalLine } from '../guide.ts';
import { type CommandRun, type BuildGate, runBuild, PACKAGE_ROOT, GuideError, readJsonFile, readVersion, documentStageBeside, readPoserFlag, resolveCut, UsageError } from './shared.ts';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { cmdDiff, cmdCheck } from './compare_commands.ts';
import { cmdRender } from './render_command.ts';
import { cmdTextureScale, cmdInspect } from './inspect_commands.ts';
import { cmdPose, cmdChainFit } from './fit_commands.ts';
import { cmdSkills } from './skills_command.ts';
import { checkExplainArt, deformReportLines } from './core_commands/explain_art.ts';
import { printExplainSetup, printExplainStructure } from './core_commands/explain_structure.ts';
import { printExplainTimelines } from './core_commands/explain_timelines.ts';
import { printIngestResult, resolveIngestSource } from './core_commands/ingest_command.ts';
import { prepareSplit, writeSplitProposal } from './core_commands/split_command.ts';

/**
 * The shared command registry (`CORE_COMMAND_RUNS`) reaches nothing of
 * spine-core. The handlers read the flag bags here and pass resolved inputs
 * to the helpers. The core entry also uses `CORE_ENTRY_RUNS` to register
 * `runBuild` with the model-and-text gate (issue #1060).
 *
 * Which commands these are is not a list kept here: it is `COMMANDS`'s
 * `runtime` field (`./shared.ts`), which `RC26` in `selftest.ts` holds to the
 * import graph of this module. A body here that reaches the runtime turns it
 * red naming the chain, and `cli_core.ts` would stop linking with the package
 * absent, which `RC24` runs.
 */

export { cmdDiff, cmdCheck } from './compare_commands.ts';
export { readFramesAtFlag } from './render_options.ts';
export { cmdRender } from './render_command.ts';
export { cmdTextureScale, DEFAULT_INSPECT_OUT, cmdInspect } from './inspect_commands.ts';
export { cmdPose, cmdChainFit } from './fit_commands.ts';
export { type DiscoveredSkillSource, discoverSkillSources, cmdSkills } from './skills_command.ts';
export { framesAtRefusal } from './render_limits.ts';
export { overlapsRecord, PHYSICS_NONE_LINE, physicsSteppedOf, physicsLine } from './render_report.ts';
export { spawnKeepsEmptyArguments, emptyArgumentRefusal, shellWord, delegateArguments, notInstalledRefusal, bunFloorRefusal } from './delegate.ts';

export function cmdExplain(flags: Record<string, string>): void {
  // `--poser` is refused by its spelling before anything compiles (issue #1019): it chooses the deform survey's reader and poser.
  const poser = readPoserFlag(flags);
  // `--lever-fold` is refused by its value before anything compiles, too (issue #1427): the fraction is the caller's and
  // has no default, so a value that is not one is a usage error rather than a reading taken at a guess.
  const leverFold = flags['lever-fold'] === undefined ? null : Number(flags['lever-fold']);
  const leverWhy = leverFold === null ? null : leverFractionWhy(leverFold);
  if (leverWhy !== null) throw new UsageError(`--lever-fold ${JSON.stringify(flags['lever-fold'])}: ${leverWhy}`);
  const { label, opts } = resolveCut(flags, 'explain');
  console.log(`rigc explain ${label}`);
  // See the identical pair of lines in `cmdBuild` for why both paths are named
  // here rather than only the one the header's `label` happens to carry.
  console.log(`  ..    rig    ${opts.rigPath}`);
  console.log(`  ..    motion ${opts.motionPath}`);
  const result = compile(opts);
  checkExplainArt(result, opts);
  // `compile` has already parsed this file, so the read below cannot fail — but
  // it goes through the same parser rather than a cast, because the cast was the
  // last one in the repository and issue #307 was about exactly that.
  const motion = parseMotionSpec(readJsonFile(opts.motionPath), opts.motionPath);

  printExplainSetup(result, opts);
  printExplainTimelines(result, motion);

  // The `DEFORM` block goes after the timelines and before the constraints,
  // because it is a measurement OF the deform timelines printed above — the keys
  // it names are the keys the reader has just read, by the same index.
  // RC16 plants the survey default at this call site.
  const surveySource = poser === undefined ? 'auto' : poser === 'core' ? 'model' : 'spine-core';
  for (const line of deformReportLines(result, new Set(result.rig.deformMayFold), surveySource, label)) console.log(line);

  if (result.physics.length) {
    console.log('\nphysics constraints (4.3 top-level `constraints` array, type per entry)');
    for (const ph of result.physics) {
      console.log(`  ${ph.name.padEnd(12)} bone=${ph.bone.padEnd(14)} components=[${ph.components.join(', ')}] mix=${ph.mix} drivesMesh=${ph.drivesMesh}`);
    }
    // The whirl reading (issue #1423): how far each constraint's bone turns in one step, walked by the core from the
    // setup pose — `src/whirl.ts` says why that walk and not render's. It decides nothing, so it sits in the report
    // rather than in the gate, and explain's exit is the same whatever it prints.
    console.log(`\n${WHIRL_HEADER}`);
    let reading: WhirlAnimation[] | null = null;
    try {
      reading = whirlReading(readModel(modelDocument(result.model, result.skeletonText, result.atlasText), `the whirl reading of ${label}`));
    } catch (err) {
      if (!(err instanceof CoreInputError)) throw err;
      console.log(`  ..    turn     not read — the core refused the model document: ${err.message}`);
    }
    if (reading !== null && reading.length === 0) console.log('  ..    turn     not read — the skeleton declares no animation to walk');
    for (const line of whirlLines(reading ?? [])) console.log(`  ..    turn     ${line}`);
    // The lever reading (issue #1427): on the same walk, the steps a scaleX drive's inertia lever divides by a collapsed
    // divisor, and the steps its scale factor jumps. Only when asked for, because its fraction has no default —
    // and said so when not asked, rather than left out in silence.
    if (leverFold === null) {
      console.log('\n  ..    lever    not read — `--lever-fold <fraction>` states the fraction of its setup divisor a scaleX lever is named for dividing below, and it has no default');
    } else {
      console.log(`\n${leverHeader(leverFold)}`);
      let levers: LeverReading | null = null;
      try {
        levers = leverReading(readModel(modelDocument(result.model, result.skeletonText, result.atlasText), `the lever reading of ${label}`), leverFold);
      } catch (err) {
        if (!(err instanceof CoreInputError)) throw err;
        console.log(`  ..    lever    not read — the core refused the model document: ${err.message}`);
      }
      if (levers !== null && levers.animations.length === 0 && levers.unread.length < result.physics.length) console.log('  ..    lever    not read — the skeleton declares no animation to walk');
      for (const line of levers === null ? [] : leverLines(levers)) console.log(`  ..    lever    ${line}`);
    }
  }

  printExplainStructure(result);

  console.log('\nmix table (player config, not skeleton JSON)');
  console.log(`  default=${motion.mix?.default ?? 0} pairs=${JSON.stringify(motion.mix?.pairs ?? [])}`);
}

// ---------------------------------------------------------------------------
// guide — the row a failure line names, or one section (issue #1397)
// ---------------------------------------------------------------------------

/**
 * `rigc guide <RULE>` / `rigc guide §<n>[.<m>[.<k>]] [--all]`: a slice of the `docs/AUTHORING.md`
 * this package ships, read now — never a copy (`src/guide.ts` says why). A
 * finding code's table is read from the shipped document it lives in, and the
 * answer names that file.
 */
export function cmdGuide(flags: Record<string, string>, positional: string[]): void {
  if (positional.length !== 1) {
    throw new UsageError(
      positional.length === 0
        ? 'guide takes one rule name — the one a failure line names before its colon — or one §<n> / §<n>.<m> / §<n>.<m>.<k>'
        : `guide takes one rule name or one §section, and ${positional.length} were given: ${positional.map((p) => JSON.stringify(p)).join(', ')}`,
    );
  }
  if (flags.all !== undefined && !positional[0].startsWith('§')) throw new UsageError(`guide --all takes a §section, and ${JSON.stringify(positional[0])} is a rule name — omit --all to read its row`);
  const elsewhere: Record<string, string> = {};
  for (const table of GUIDE_RULE_TABLES_ELSEWHERE) {
    const path = join(PACKAGE_ROOT, table.file);
    if (existsSync(path)) elsewhere[table.file] = readFileSync(path, 'utf8');
  }
  const answer = guideAnswer(positional[0], { guide: readFileSync(join(PACKAGE_ROOT, GUIDE_FILE), 'utf8'), elsewhere }, { all: flags.all !== undefined });
  if (!answer.ok) throw new GuideError(refusalLine(answer.rule, answer.detail));
  // One write of the whole answer, not `console.log`: a §section with `--all` runs past 64 KiB, which Bun 1.2.0's
  // console corrupts at a chunk boundary and a non-blocking pipe cuts short on every Bun (issue #1487, `writeWhole`).
  writeWhole(1, answer.lines.map((line) => `${line}\n`).join(''));
}

// ---------------------------------------------------------------------------
// build — the second entry's gate (issue #1060, step 4e of #380)
// ---------------------------------------------------------------------------

/**
 * The gate `cli_core.ts build` runs (`BuildGate`), where `cli.ts build` runs
 * the round trip: the model side over the document (`validateModel`), and the
 * round trip's own rules restated over the text the emitter wrote
 * (`validateEmittedText`) — A18 among them, comparing a second, independent
 * compile's skeleton, atlas and document byte for byte — with A00, spine-core's
 * parse, a SKIP naming it. One report, printed by the printer `cli.ts build`
 * prints with, and a line saying which rules ran here and which did not.
 *
 * ⚠️ The document the model side reads is the one this gate judges: spelled
 * from the atlas text the gate is handed, so under `--copy-images` it names
 * the pages where the compile measured them — the files the round trip's own
 * A17 reads on `cli.ts` — and A18 compares the documents as written, the
 * copies' names in them. Under `--pack` the two are one text.
 *
 * Exported for the selftest's `RPK` plants (issue #1169), which run `repack`
 * through this entry's dispatch with a hook between the lift and the build.
 */
export const MODEL_AND_TEXT_GATE: BuildGate = {
  supplier: 'model',
  heading: (profile) =>
    `  ..    validate (the model side over the document + the round trip's rules restated over the emitted text, profile ${profile}; this entry links no spine-core, so the round trip does not run)`,
  run: ({ result, atlasText, atlasDir, modelText, reEmit, profile }) => {
    const model = validateModel({ modelText: modelDocument(result.model, result.skeletonText, atlasText), atlasDir, profile });
    const text = validateEmittedText({ skeletonText: result.skeletonText, atlasText, modelText, reEmit, profile });
    const report = {
      failures: [...model.failures, ...text.failures],
      passed: [...model.passed, ...text.passed],
      skipped: [...model.skipped, ...text.skipped],
      profileSkipped: [...model.profileSkipped, ...text.profileSkipped],
      // The emitted text's figures first: they are the pair's (`pages` … `version`), which `validate()` writes
      // before any other, and the model side's follow in its order — one line, keyed and ordered as `cli.ts build`'s (issue #1114, `RC39`).
      stats: { ...text.stats, ...model.stats },
      profile,
    };
    for (const line of reportLines(report)) console.log(line);
    console.log(
      `  ..    ${Object.entries(report.stats)
        .map(([k, v]) => `${k}=${v}`)
        .join(' ')}`,
    );
    const ran = (r: { passed: string[]; failures: Array<{ assertion: string }>; skipped: Array<{ assertion: string }>; profileSkipped: Array<{ assertion: string }> }): number =>
      new Set([...r.passed, ...r.failures.map((f) => f.assertion), ...r.skipped.map((x) => x.assertion), ...r.profileSkipped.map((x) => x.assertion)]).size;
    const notRun = text.skipped.filter((x) => x.assertion === 'A00_ROUNDTRIP_PARSE').map((x) => x.assertion);
    // The line is spelled from the values the `--report` document carries as the gate's `here` (issue #1213).
    const here = { modelSide: ran(model), restated: ran(text) - notRun.length, notRun };
    console.log(
      `  ..    here: ${here.modelSide} rule(s) on the model side over the document, ${here.restated} of the round trip's own restated over the emitted text; ` +
        `not run: ${here.notRun.join(', ') || 'none'} — spine-core's parse, which only the entry that links spine-core runs, on build and validate: ` +
        `installed, the same \`rigc\` once @esotericsoftware/spine-core is installed beside the package; from a source checkout, \`bun cli.ts\``,
    );
    return { report, here };
  },
  look: (outDir) => `rigc: look at it: rigc render --candidate ${outDir}`,
};

/**
 * ingest — a skeleton back into the two specs that rebuild it.
 *
 * The only command that runs against `build`'s direction, and the contract is an
 * equality rather than a rulebook: `build(ingest(A))` is `A`. Everything it
 * cannot carry is a **finding** printed here with its code, because those lines
 * are what tells an author what the rebuilt rig will not have — they are this
 * command's whole UI, exactly as the validator's messages are `build`'s.
 *
 * ⚠️ It writes both specs even when a blocker was found, and then exits
 * non-zero: a blocker means the rebuild will not be the file that was read, and
 * the useful thing at that point is the spec plus the list of what is missing
 * from it. `build`'s "nothing written" rule is not this rule — that one is about
 * a **gated artifact** on disk, and these two files are inputs to the gate
 * rather than output of it.
 */
export function cmdIngest(flags: Record<string, string>, positional: string[]): void {
  const skeletonPath = resolveIngestSource(positional);
  if (flags.out === undefined) throw new UsageError('ingest needs --out <dir> — the directory to write rig.json and motion.json into');
  const art = flags.art ?? 'loose';
  if (art !== 'loose' && art !== 'none') {
    throw new UsageError(
      `--art is ${JSON.stringify(art)}; it is "loose" (name an image per attachment, for \`build --images <dir>\`) ` +
        'or "none" (state width/height only, for `build --atlas-in <pack>`). A skeleton encodes neither, which is ' +
        'why this is a flag',
    );
  }
  let stage: IngestStage | undefined;
  if (flags.stage !== undefined) {
    // Number('') is zero, but a missing coordinate is not an authored zero.
    const parts = flags.stage.split(',').map((field) => field.trim() === '' ? NaN : Number(field));
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
      throw new UsageError(`--stage is ${JSON.stringify(flags.stage)}; give four numbers, x,y,width,height`);
    }
    stage = { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
  }
  // By the platform's link rule, as `build`'s is (issues #1773, #1775): `images` below is spelled from it as a relative path.
  const outDir = spelledDir(flags.out);
  /**
   * The rig spec's own `images`, spelled from `--out` the way `build` spells
   * `skeleton.images` from its own output directory — the SAME function, so the
   * two conventions cannot drift (issue #595). Without it the field is left out,
   * an `image` name resolves against the spec's own directory, and every rebuild
   * of the spec has to carry `build --images <dir>`.
   */
  let specImages: string | undefined;
  if (flags.images !== undefined) {
    // Refused rather than ignored, for the reason `chainfit` refuses `--atlas`:
    // a flag that silently does nothing is worse than one that says why it
    // cannot. Measured — an `--art none` spec rebuilt with `--images` naming a
    // directory that does not exist is byte-identical to one rebuilt without
    // it, because no attachment carries an `image` for that directory to be the
    // base of.
    if (art === 'none') {
      throw new UsageError(
        '--images <dir> and --art none contradict: `none` writes width/height and no `image` at all, so the rig ' +
          "spec's `images` directory would be the base of nothing and no rebuild would read it. Use --art loose to " +
          'name an image per attachment, or drop --images — an `--art none` spec rebuilds with `build --atlas-in ' +
          '<pack.atlas>`',
      );
    }
    // Not checked for existence, deliberately: `ingest` reads the skeleton and
    // nothing else, so the parts may well be extracted AFTER the specs are
    // written, and refusing a directory this command never opens would refuse a
    // legitimate order of work. `build` is where a missing PNG is named.
    specImages = relativeImagesPath(outDir, spelledDir(flags.images));
  }
  console.log(`rigc ingest ${skeletonPath}`);
  console.log(`  ..    out  ${outDir}`);
  console.log(`  ..    art  ${art}`);
  if (specImages !== undefined) console.log(`  ..    images ${specImages}  (the rig spec's own, from ${outDir})`);

  /**
   * What the run has to report, however the parse went.
   *
   * 🔒 A spec the tree's own parser refuses is a **finding**, not an escape
   * (issue #692): the three files are written, the coded `BLOCK` line is
   * printed, and the exit code comes off the findings like every other run's.
   * The two specs are read as `unknown` because that is all this function does
   * with them — `JSON.stringify` — and a cast to `RigSpec` here would be this
   * file claiming a parse that did not happen.
   */
  // A rigc build's stage is the model document's beside it, when that document is this skeleton's (issue #907): its header is the
  // setup-pose bounding box. An export, or a skeleton with no such document, is read off its header.
  const documentStage = documentStageBeside(skeletonPath, readFileSync(skeletonPath, 'utf8'));
  if (documentStage !== undefined) {
    console.log(`  ..    stage  ${documentStage === null ? 'none declared' : `${documentStage.width} x ${documentStage.height}`} — read from the ${MODEL_DOCUMENT_FILE} beside it (its spine.sha256 is this skeleton's); the header's box is the setup-pose bounding box`);
  }
  if (flags['stage-box'] !== undefined) console.log(`  ..    stage  read from the bounding box in slot "${flags['stage-box']}" (--stage-box); the header's box is the setup-pose bounding box`);
  let result: { rig: unknown; motion: unknown; findings: IngestFinding[] };
  try {
    result = ingest(readJsonFile(skeletonPath), {
      ...(documentStage === undefined ? {} : { documentStage }),
      name: flags.name ?? basename(skeletonPath, '.json'),
      art,
      images: specImages,
      stage,
      ...(flags['stage-box'] === undefined ? {} : { stageBox: flags['stage-box'] }),
      source: basename(skeletonPath),
      version: readVersion(),
    });
  } catch (err) {
    if (!(err instanceof IngestSpecRefused)) throw err;
    result = { rig: err.rig, motion: err.motion, findings: err.findings };
  }

  mkdirSync(outDir, { recursive: true });
  // Indent 2, which is what `compile` writes the skeleton with. One emitter
  // convention, so a spec and the skeleton it came from read the same way.
  writeFileSync(join(outDir, 'rig.json'), `${JSON.stringify(result.rig, null, 2)}\n`);
  writeFileSync(join(outDir, 'motion.json'), `${JSON.stringify(result.motion, null, 2)}\n`);
  writeFileSync(join(outDir, 'findings.json'), `${JSON.stringify(result.findings, null, 2)}\n`);

  printIngestResult(result.findings, outDir, art, specImages);
}

/**
 * split — one authored mesh's pieces, proposed as one mesh each (issue #1414).
 *
 * Reads the two spec files and nothing else: a mesh of several pieces does not
 * compile, so there is no build to read. Writes the proposal — both specs and
 * `split.json` — into an `--out` that is absent or empty, which is the whole of
 * how it never overwrites anything: there is no in-place flag, because the
 * specs it read are the only statement of what the proposal must reproduce,
 * and a proposal nobody has built yet is not something to put over them.
 */
function cmdSplit(flags: Record<string, string>): void {
  for (const flag of ['rig', 'motion', 'slot', 'out'] as const) {
    if (flags[flag] === undefined) throw new UsageError(`split needs --${flag}`);
  }
  // By the platform's link rule, as `build`'s are (issues #1773, #1775): `images` below is spelled from `outDir` to the rig file's
  // directory as a relative path.
  const rigPath = spelledInput(flags.rig, 'file');
  const motionPath = spelledInput(flags.motion, 'file');
  const outDir = spelledDir(flags.out);
  const { rig, motion, imagesDir, images } = prepareSplit(rigPath, motionPath, outDir);
  const result = splitMesh({ rig, motion, slot: flags.slot, ...(flags.attachment === undefined ? {} : { attachment: flags.attachment }), ...(flags.skin === undefined ? {} : { skin: flags.skin }), images });
  writeSplitProposal(result, outDir, images, imagesDir);
}

/**
 * The bodies the second entry runs under a name whose full-entry body is the
 * runtime's (`runtime.core` in `COMMANDS`, issue #1060) — registered by
 * `cli_core.ts` alone, beside `CORE_COMMAND_RUNS`. `build` is `runBuild` with
 * this entry's gate: it writes what `cli.ts build` writes. `repack` (issue
 * #1169) is `./repack.ts`'s body with the same gate, for the same reason: it
 * is `build --pack` run over a build's own lifted regions.
 */
// The installed-package byte-drift control also uses this module's join, readFileSync
// and writeFileSync bindings when it replaces the build registration.
export const CORE_ENTRY_RUNS: Readonly<Record<string, CommandRun>> = {
  build: ({ flags, now, sourceDateEpoch }) => runBuild(flags, MODEL_AND_TEXT_GATE, null, now, sourceDateEpoch),
  repack: (args) => cmdRepack(args, MODEL_AND_TEXT_GATE),
};

/**
 * The bodies of every command whose `runtime` is `false` (`COMMANDS`), by
 * name — what both entries register. Nothing this module imports links
 * spine-core; `RC25` in `selftest.ts` follows its imports off the disk.
 */
export const CORE_COMMAND_RUNS: Readonly<Record<string, CommandRun>> = {
  explain: ({ flags }) => cmdExplain(flags),
  ingest: ({ flags, positional }) => cmdIngest(flags, positional),
  split: ({ flags }) => cmdSplit(flags),
  diff: ({ flags, lists, positional }) => cmdDiff(flags, lists, positional),
  check: ({ flags }) => cmdCheck(flags),
  render: ({ flags, raw, now, sourceDateEpoch }) => cmdRender(flags, now === undefined ? undefined : { raw, now: runStampClock(sourceDateEpoch, now) }),
  inspect: ({ flags }) => cmdInspect(flags),
  'texture-scale': ({ flags }) => cmdTextureScale(flags),
  pose: ({ flags }) => cmdPose(flags),
  chainfit: ({ flags }) => cmdChainFit(flags),
  guide: ({ flags, positional }) => cmdGuide(flags, positional),
  skills: ({ flags, positional }) => cmdSkills(flags, positional),
  review: ({ raw }) => cmdDelegate('review', raw),
};
