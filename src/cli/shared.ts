/**
 * What every rigc entry shares (issue #1052, step 4e of #380): the argument
 * parser, the readers of the files a command line names, the helpers more
 * than one command calls, every command's documentation and the dispatch —
 * moved here unchanged from `cli.ts`, which is now one entry over it.
 *
 * ⭐ A command is documented once (`COMMANDS`), and the documentation says,
 * as data, what the command's body needs (`runtime`, `spineFormat`). An entry
 * is the documentation plus the bodies it registers (`runCli`): `cli.ts`
 * registers every command, and `cli_core.ts` registers only those whose
 * `runtime` is `false` — its set is read off this table, its `--help` prints
 * that set, and a command outside it is refused naming what it needs the
 * runtime for. Nothing in this file links spine-core, and neither does
 * anything it imports: the bodies that reach the runtime are
 * `./spine_commands.ts`'s, which only `cli.ts` imports.
 */
import { UsageError, MissingFlagError, REPEATABLE_FLAGS, parseArgs } from './args.ts';
import { meshDepthNote, meshInfluenceNote, meshFit, meshBudget } from './mesh_report.ts';
import { DEFAULT_BALLOT, DEFAULT_LEDGER, DEFAULT_SKILLS_DIR, FLAG_MEANINGS, FLAG_VALUES } from './flag_help.ts';
import { packInputs, pageRectangle, packPageFigures, packLine } from './build_pack.ts';
import { DEFAULT_PACK_SHAPE, DEFAULT_PADDING, DEFAULT_PAGE_EDGES, DEFAULT_PAGE_SIZE, PACK_SHAPES, packAtlas, type PackShape, PAGE_EDGES, type PageEdges } from '../atlas.ts';
import { realDir, realKeepingName, spelledDir, spelledInput, spelledKeepingName, RUN_STAMP_FILE, readRunInputs, type RunInput, runStampClock, runStampPackage, runStampPath, writeRunStamp } from './run_stamp.ts';
import { copyAtlasPages, plannedPageCopies } from '../emit.ts';
import {
  BUILD_REPORT_SPEC,
  type BuildReportDocument,
  type BuildReportGate,
  type BuildReportSupplier,
  buildReportGate,
  buildReportText,
  CLI_DEFAULT_PROFILE,
  type GateHere,
  type PackPageFigures,
  VALIDATE_PROFILES,
} from '../assertions/report.ts';
import type { VerdictLists } from '../assertions/harness.ts';
import type { AssertionProfile } from '../assertions/kinds.ts';
import { BallotError, MAX_CANDIDATES, MIN_CANDIDATES } from '../ballot.ts';
import { IDENTITY_CORRESPONDENCE } from '../correspondence.ts';
import { ChainFitError } from '../chainfit.ts';
import { checkAgainstFrames, CheckError, type CheckOptions, CheckPlates, type CheckReport } from '../check.ts';
import { compile, CompileError, droppedStateReason, headerBoundsOf, type CompileOptions } from '../compile.ts';
import { DEFAULT_SHEET_FORMAT, SHEET_FORMATS, SHEET_PADDING, SHEET_PAGE_SIZE, type SheetFormat } from '../sheet.ts';
import { readViewportBox, ViewportError } from '../viewportpin.ts';
import { parseJsonWithPosition } from '../json-position.ts';
import { RUNG_IDS } from '../ladder.ts';
import { MODEL_DOCUMENT_FILE, MODEL_DOCUMENT_SPEC, modelDocument, spineFileSha256 } from '../model.ts';
import { compileErrorLine, nearestNames } from '../guide.ts';
import { PACKAGE_ROOT, readPackageMeta, readVersion } from '../package_meta.ts';
import { DEFAULT_SCALE_MAX, DEFAULT_SCALE_MIN, PoseError } from '../pose.ts';
import { CandidateAtlasError, CandidatePairError, GeometryError, POSER_NAMES, PoserChoiceError, frameSetDir, frameSetSuffix, FRAMES_SIDECAR, type PoserName, PROTOCOL_FPS, SETUP_POSE_DIR, UnframeablePoseError } from '../render_shared.ts';
import { IngestError, type IngestStage } from '../ingest.ts';
import { InspectError, INSPECT_DEFAULT_FPS } from '../inspect.ts';
import { NotAPngError } from '../png.ts';
import { RepackError } from '../repack.ts';
import { SplitError } from '../meshsplit.ts';
import { SpineRuntimeError, SPINE_SIDE_ABSENT } from '../spine_side.ts';
import type { CompileResult, DroppedState } from '../types.ts';
import { routeConsoleLogThroughWriteWhole, StdoutWriteError } from './write_whole.ts';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

export { UsageError, MissingFlagError, BOOLEAN_FLAGS, REPEATABLE_FLAGS, parseArgs } from './args.ts';
export { meshDepthNote, meshInfluenceNote, PAGE_GRID_UNLOCATED, meshFit, meshBudget } from './mesh_report.ts';
export { DEFAULT_BALLOT, DEFAULT_LEDGER, DEFAULT_SKILLS_DIR } from './flag_help.ts';

/**
 * One entry of a cuts.json, every path relative to the cuts.json file.
 *
 * `rig` is required — it is the skeleton's structure, and until it was a file
 * that structure was three hard-coded tables in the compiler. `manifest` is
 * optional: a skeleton with no measured art behind it has none, and then the rig
 * spec carries its own attachments and stage size.
 */
export interface CutEntry {
  rig: string;
  motion: string;
  out: string;
  manifest?: string;
  /** Base directory for the rig spec's `image` references, if not the rig's own. */
  images?: string;
}

export type CutTable = Record<string, CutEntry>;

/** The `<value>` each flag of a spelled-out cut takes, for the line that names a missing one. */
const CUT_FLAG_VALUES = { rig: '<rig.json>', motion: '<motion.json>', out: '<dir>' } as const;

/**
 * `explain` refusing a pair it cannot pose — a usage error in kind, printed
 * without the usage block for `PoseError`'s and `IngestError`'s reason: the
 * message names an attachment, a region and two flags, and reprinting every
 * command's usage under it buries the one line that says what to change.
 */
export class ExplainError extends Error {}

// ---------------------------------------------------------------------------
// package metadata — the installed version and repository, for `--version`
// and for naming a remedy `bench` can only give from a repo checkout.
// ---------------------------------------------------------------------------

// The reader moved to `../package_meta.ts` (issue #1230), so a library module can read
// the version without loading the CLI; every name it had here is re-exported unchanged.
export { PACKAGE_ROOT, readPackageMeta, readVersion };

/**
 * Read and parse a JSON file the caller named on the command line — a cuts
 * table, a candidate or reference skeleton to `diff`. A parse failure names the
 * file and, best-effort, where inside it the syntax broke (see
 * `parseJsonWithPosition`); left as a raw `JSON.parse`, it would surface as an
 * unhandled `SyntaxError` with a stack trace instead of a usage error.
 */
export function readJsonFile(path: string): unknown {
  return parseJsonNamed(readFileSync(path, 'utf8'), path);
}

/** `text`, read from `path`, parsed — and refused naming the file and where it broke when it is not JSON. */
export function parseJsonNamed(text: string, path: string): unknown {
  try {
    return parseJsonWithPosition(text);
  } catch (err) {
    throw new UsageError(`cannot read ${path}: ${(err as Error).message}`);
  }
}

/**
 * A skeleton a command was pointed at, as text — refused like every other JSON
 * file on the command line (`parseJsonNamed`) when it is not JSON (issue
 * #1042). `render`, `check`, `bench` and `bonedist` hand the text to a loader
 * that parses it again, and on a file that is not JSON that parse surfaced as
 * the runtime's `SyntaxError` and a stack, where `diff`, `preview`, `vote` and
 * `ingest` already said `cannot read <path>`.
 */
export function readSkeletonText(path: string): string {
  const text = readFileSync(path, 'utf8');
  parseJsonNamed(text, path);
  return text;
}

/**
 * Read a cuts.json and resolve its three paths against the file's own
 * directory. Anchoring on the table rather than on the process cwd is what lets
 * the same command work from anywhere in the owning project.
 */
function readCutTable(cutsPath: string): { dir: string; table: CutTable } {
  const abs = resolve(cutsPath);
  if (!existsSync(abs)) throw new UsageError(`no cuts file at ${abs}`);
  const parsed = readJsonFile(abs);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new UsageError(`${abs}: expected an object of cut name -> { manifest, motion, out }`);
  }
  return { dir: dirname(abs), table: parsed as CutTable };
}

function entryToOptions(dir: string, name: string, entry: CutEntry): CompileOptions {
  for (const key of ['rig', 'motion', 'out'] as const) {
    if (typeof entry?.[key] !== 'string') throw new UsageError(`cut ${JSON.stringify(name)} has no "${key}" path`);
  }
  const opts: CompileOptions = {
    rigPath: spelledInput(resolve(dir, entry.rig), 'file'),
    motionPath: spelledInput(resolve(dir, entry.motion), 'file'),
    outDir: spelledDir(resolve(dir, entry.out)),
  };
  if (entry.manifest !== undefined) opts.manifestPath = spelledInput(resolve(dir, entry.manifest), 'file');
  if (entry.images !== undefined) opts.imagesDir = spelledInput(resolve(dir, entry.images), 'dir');
  return opts;
}

/**
 * Resolve the cut a command was pointed at, either spelled out on the command
 * line or looked up by name in a cuts.json.
 */
export function resolveCut(flags: Record<string, string>, command: 'build' | 'explain' | 'validate'): { label: string; opts: CompileOptions } {
  const explicit =
    flags.rig !== undefined || flags.manifest !== undefined || flags.motion !== undefined || flags.out !== undefined;
  if (explicit) {
    if (flags.cut !== undefined || flags.cuts !== undefined) {
      throw new UsageError('--rig/--motion/--out and --cut/--cuts are two ways to say the same thing; pick one');
    }
    for (const key of ['rig', 'motion', 'out'] as const) {
      if (flags[key] === undefined) throw new MissingFlagError(`${command} needs --${key} ${CUT_FLAG_VALUES[key]} (or --cut <name> --cuts <cuts.json>)`);
    }
    // Every path spelled by the platform's link rule (`LINK_RULE`, issues #1773, #1775): the compiler spells
    // `skeleton.images` and the atlas's page names as `relative` paths from `outDir`, by arithmetic on the text, and
    // where `..` climbs out of a linked directory — beside the link's target on POSIX, beside the link on Windows —
    // decides which spelling the arithmetic must start from. Spelled here, at the one door every path comes in by, so
    // `src/compile.ts` keeps reading nothing off the disk to name a path. An input that is not a file is handed on as
    // given, so its refusal names it as the caller spelled it (`spelledInput`).
    const opts: CompileOptions = {
      rigPath: spelledInput(flags.rig, 'file'),
      motionPath: spelledInput(flags.motion, 'file'),
      outDir: spelledDir(flags.out),
    };
    if (flags.manifest !== undefined) opts.manifestPath = spelledInput(flags.manifest, 'file');
    if (flags.images !== undefined) opts.imagesDir = spelledInput(flags.images, 'dir');
    if (flags['atlas-in'] !== undefined) opts.atlasInPath = spelledInput(flags['atlas-in'], 'file');
    return { label: flags.rig, opts };
  }
  if (flags.cut === undefined) throw new UsageError('give either --cut <name> --cuts <cuts.json>, or --rig/--motion/--out');
  if (flags.cuts === undefined) throw new UsageError('--cut needs --cuts <cuts.json> to look the name up in');
  const { dir, table } = readCutTable(flags.cuts);
  const entry = table[flags.cut];
  if (!entry) {
    throw new UsageError(
      `unknown cut ${JSON.stringify(flags.cut)} in ${resolve(flags.cuts)}. known: ${Object.keys(table).join(', ') || '(none)'}`,
    );
  }
  const opts = entryToOptions(dir, flags.cut, entry);
  // `--atlas-in` is not part of the cuts table: a cut names its rig, motion and
  // manifest, and where the pixels are delivered from is a property of the BUILD.
  // Resolved against the working directory, like every other path on the command
  // line, rather than against the table's directory.
  if (flags['atlas-in'] !== undefined) opts.atlasInPath = spelledInput(flags['atlas-in'], 'file');
  return { label: flags.cut, opts };
}

/**
 * What a path names as a build — the one statement of it every command that
 * takes a build resolves through (issue #1046): the Spine skeleton, the atlas
 * and the model document, each with whether it is there.
 *
 * ⭐ A build is a directory holding `skeleton.json` and `skeleton.atlas`, and
 * `skeleton.model.json` beside them when rigc wrote it — or a `.json`
 * skeleton named directly, a foreign export's. A directory holding no
 * `skeleton.json`, or a path with nothing at it, is refused here, `nothing at
 * <path>`, for every command alike: before this, `validate` read the missing
 * file unguarded and died on an ENOENT and a stack (#1046), and `diff` on a
 * directory on an EISDIR. What a command then needs beyond the skeleton is the
 * command's to say — `spinePairOf` for the atlas, `resolveDrawable` for a
 * rigc build drawn without one.
 *
 * Two shapes of target, because rigc's own output and a foreign export are
 * named differently and both have to be gateable. rigc writes
 * `skeleton.json` + `skeleton.atlas` into a directory. Everybody else writes
 * whatever the editor called the project, and the official examples are not
 * even consistent with themselves — `7-anticipation/export/` holds
 * `sack-pro.json`, `spineboy/export/` holds two skeletons and two atlases.
 *
 * ⚠️ When more than one atlas sits beside a named skeleton, the atlas is not
 * chosen: guessing by name would be wrong on the corpus that motivated it —
 * `spineboy-ess` shares a longer prefix with `spineboy-run.atlas` than with
 * the `spineboy.atlas` it actually uses, so the plausible heuristic picks the
 * wrong file and every attachment then resolves against the wrong pixels —
 * silently, which is the exact failure mode this tool exists to remove. The
 * refusal is the atlas's (`atlasRefusal`), said by a command that reads one;
 * `diff`, which reads the skeleton alone, is not refused for it.
 */
export interface BuildFiles {
  /** The Spine skeleton — `skeleton.json` in a directory, or the `.json` named — and there, or `resolveBuild` refuses. */
  skeletonPath: string;
  /** The atlas: `--atlas`, else `skeleton.atlas` in a directory, else the one `.atlas` beside a named `.json` (or `skeleton.atlas` there, when there is none). */
  atlasPath: string;
  /** `there` — a file at `atlasPath`; `absent` — none; `ambiguous` — several beside a named `.json` and no `--atlas`. */
  atlas: 'there' | 'absent' | 'ambiguous';
  /** What a command that reads the atlas says where `atlas` is not `there`. */
  atlasRefusal: string;
  /** `skeleton.model.json` beside the skeleton, or `null` where there is none (a Spine export). */
  modelPath: string | null;
}

export function resolveBuild(target: string, atlasFlag: string | undefined): BuildFiles {
  const abs = resolve(target);
  if (!existsSync(abs)) throw new UsageError(`nothing at ${abs}`);
  let skeletonPath: string;
  let atlasPath: string;
  let atlas: BuildFiles['atlas'];
  let atlasRefusal: string;
  if (statSync(abs).isDirectory()) {
    skeletonPath = join(abs, 'skeleton.json');
    atlasPath = atlasFlag ? resolve(atlasFlag) : join(abs, 'skeleton.atlas');
    atlas = existsSync(atlasPath) ? 'there' : 'absent';
    atlasRefusal = `nothing at ${atlasPath}`;
  } else {
    if (!abs.endsWith('.json')) throw new UsageError(`${abs} is neither a directory nor a .json skeleton`);
    skeletonPath = abs;
    if (atlasFlag) {
      atlasPath = resolve(atlasFlag);
      atlas = existsSync(atlasPath) ? 'there' : 'absent';
      atlasRefusal = `nothing at ${atlasPath}`;
    } else {
      const dir = dirname(abs);
      const atlases = readdirSync(dir)
        .filter((f) => f.endsWith('.atlas'))
        .sort();
      atlasPath = join(dir, atlases.length === 1 ? atlases[0] : 'skeleton.atlas');
      atlas = atlases.length === 1 ? 'there' : atlases.length === 0 ? 'absent' : 'ambiguous';
      atlasRefusal =
        atlases.length === 0
          ? `no .atlas beside ${abs}; name one with --atlas <path>`
          : `${atlases.length} atlases beside ${abs} (${atlases.join(', ')}); name the right one with --atlas <path> ` +
            '— guessing by filename is how an attachment quietly resolves against the wrong page';
    }
  }
  if (!existsSync(skeletonPath)) throw new UsageError(`nothing at ${skeletonPath}`);
  const model = join(dirname(skeletonPath), MODEL_DOCUMENT_FILE);
  return { skeletonPath, atlasPath, atlas, atlasRefusal, modelPath: existsSync(model) ? model : null };
}

/**
 * The build's Spine pair, for a command that reads both files — the round
 * trip (`validate`, `bench`), `bonedist`, `preview`, `vote` — refused naming
 * the atlas where it is not there (`atlasRefusal`); the skeleton is
 * `resolveBuild`'s.
 */
export function spinePairOf(build: BuildFiles): { skeletonPath: string; atlasPath: string; atlasDir: string } {
  if (build.atlas !== 'there') throw new UsageError(build.atlasRefusal);
  return { skeletonPath: build.skeletonPath, atlasPath: build.atlasPath, atlasDir: dirname(build.atlasPath) };
}

/**
 * check — how close does the candidate LOOK to the reference frames?
 *
 * ⭐ The gate cannot see a wrong animation. It parses, it steps, it refuses the
 * degenerate — and a rig whose easings are all reversed passes it green, which is
 * not a hypothetical: ladder rung 1's first honest run shipped exactly that build
 * and the validator was structurally incapable of noticing. `diff` cannot see it
 * either, because it compares structure and a reversed curve is the same curve
 * count. The only thing that can is a picture, so this renders the candidate into
 * the reference's own frame and compares pixels.
 *
 * 🔒 It never reads the reference skeleton — see `src/check.ts`. That is what
 * keeps it usable **inside** an authoring loop rather than at the finish line the
 * way `bench` is: an author may run it as often as they like without their run
 * stopping being an authoring run.
 *
 * There is no pass mark, for the same reason `diff` has none.
 */
function readCheckFlags(
  flags: Record<string, string>,
): Pick<CheckOptions, 'fps' | 'viewport' | 'as' | 'framing' | 'textureFrom' | 'skin'> {
  const out: Pick<CheckOptions, 'fps' | 'viewport' | 'as' | 'framing' | 'textureFrom' | 'skin'> = {};
  if (flags.framing !== undefined) {
    if (flags.framing !== 'per-shot' && flags.framing !== 'shared') {
      throw new UsageError('--framing takes per-shot (the default) or shared');
    }
    out.framing = flags.framing;
  }
  if (flags.fps !== undefined) {
    const fps = Number(flags.fps);
    if (!Number.isFinite(fps) || fps <= 0) throw new UsageError('--fps must be a positive number');
    out.fps = fps;
  }
  if (flags.viewport !== undefined) {
    try {
      out.viewport = readViewportBox(flags.viewport);
    } catch (err) {
      if (err instanceof ViewportError) throw new UsageError(err.message);
      throw err;
    }
  }
  if (flags.as !== undefined) out.as = flags.as;
  // The name is not checked against the candidate here: `check` owns that
  // refusal, because it is the side that has the skeleton open and can list the
  // skins it declares. `render` checks its own for the same reason.
  if (flags.skin !== undefined) out.skin = flags.skin;
  if (flags['texture-from'] !== undefined) {
    const path = resolve(flags['texture-from']);
    if (!existsSync(path)) {
      throw new UsageError(
        `--texture-from ${path} is not a file. It takes the ATLAS the reference frames were rendered through — the ` +
          "example's own .atlas — so check can measure how much of the MAE is texture resampling.",
      );
    }
    out.textureFrom = { atlasText: readFileSync(path, 'utf8'), atlasDir: dirname(path), label: flags['texture-from'] };
  }
  return out;
}

export function runCheck(
  candidate: string,
  atlasFlag: string | undefined,
  framesDir: string,
  flags: Record<string, string>,
  plates?: CheckPlates,
): CheckReport {
  const { skeletonPath, atlasPath, atlasText } = resolveDrawable(candidate, atlasFlag);
  // The poser is `render`'s choice, over the same two files (issue #968): the
  // paths are what `candidatePosers` looks beside for `skeleton.model.json`.
  const poser = readPoserFlag(flags);
  return checkAgainstFrames({
    skeletonText: readSkeletonText(skeletonPath),
    atlasText,
    atlasDir: dirname(atlasPath),
    framesDir,
    labels: { skeleton: skeletonPath, atlas: atlasText === null ? `${atlasPath} — not there (${ATLAS_ABSENT})` : atlasPath },
    candidatePaths: { skeleton: skeletonPath, atlas: atlasPath },
    ...(poser === undefined ? {} : { poser }),
    ...readCheckFlags(flags),
    ...(plates === undefined ? {} : { plates }),
  });
}

export function writeJson(target: string, body: unknown): void {
  const out = resolve(target);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(body, null, 2)}\n`);
  console.log(`rigc: wrote ${out}`);
}

// ---------------------------------------------------------------------------
// seeing the result — render and preview
// ---------------------------------------------------------------------------
//
// ⭐ Why two commands exist for one question. `validate` says the artifact is
// valid, `check` says how close it is to reference frames — and a first user has
// neither a reference nor any way to look at what they built. A rig whose head
// sits visibly off its torso passes the gate, loads in `spine-core` and steps
// cleanly, because the offsets are the ones the spec asked for. The only remedy
// is looking (issue #216).
//
// `render` looks with OUR rasteriser: PNGs on disk, no browser, no network, and
// the same frame geometry `check` compares against — so its output is a frame set
// like any other, sidecar included. `preview` looks with ESOTERIC'S, in one HTML
// file, which is the stronger statement of the two: a rig that plays there has
// been played by the reference implementation rather than by ours (issue #151).
//
// Both take a COMPILED artifact rather than a rig and motion spec. That is what
// `check`, `bench` and `validate` all take, it is what `build --out` leaves
// behind, and it keeps `--out` meaning one thing per command instead of naming
// the build directory on the way in and the pictures on the way out.

/** `--candidate`, the one build `preview`, `bench` and `bonedist` read the Spine pair of (`spinePairOf`). */
export function resolveViewable(flags: Record<string, string>): {
  skeletonPath: string;
  atlasPath: string;
  atlasDir: string;
} {
  if (flags.candidate === undefined) {
    throw new UsageError('needs --candidate <dir | skeleton.json> — the directory `build --out` wrote');
  }
  return spinePairOf(resolveBuild(flags.candidate, flags.atlas));
}

/** What `render` and `check` say where a rigc build's atlas is not there (issue #1020). */
export const ATLAS_ABSENT = 'a build the core poses from a rigc-compiled/2 or /3 document needs none';

/**
 * The candidate `render` and `check` draw, with its atlas text — or `null`
 * where the atlas file is not there and need not be (issue #1020).
 *
 * ⭐ A rigc build is drawn by the core from its `skeleton.model.json`, and a
 * `rigc-compiled/2` document states where each region sits on its page, so
 * the build's `skeleton.atlas` is not needed to draw it. Its absence is let
 * through here only where it can be that case — no `--atlas` named, a model
 * document beside the skeleton, and no atlas beside it at all — and the poser
 * choice decides the rest: anything that is read through an atlas after all
 * (a `rigc-compiled/1` document, a build the core refuses) is refused there
 * naming the file and why (`CandidateAtlasError`). An atlas that IS there is
 * read, as it always was: the core holds it to the document's `pages` and
 * draws through spine-core, saying why, when it is not the one the build
 * wrote (#1016), and `check` reads its `scale:` lines for the texture note.
 * Everywhere else this is `resolveViewable`'s refusal, word for word — both
 * read the build off `resolveBuild` (issue #1046).
 */
export function resolveDrawable(target: string, atlasFlag: string | undefined): { skeletonPath: string; atlasPath: string; atlasText: string | null } {
  const build = resolveBuild(target, atlasFlag);
  const { skeletonPath, atlasPath } = build;
  if (atlasFlag === undefined && build.atlas === 'absent') {
    if (build.modelPath !== null) {
      return { skeletonPath, atlasPath, atlasText: null };
    }
  }
  if (build.atlas !== 'there') throw new UsageError(build.atlasRefusal);
  return { skeletonPath, atlasPath, atlasText: readFileSync(atlasPath, 'utf8') };
}

/** `--animation`, checked against what the skeleton actually carries. */
export function readAnimationFlag(flags: Record<string, string>, available: string[]): string | undefined {
  const name = flags.animation;
  if (name === undefined) return undefined;
  if (!available.includes(name)) {
    throw new UsageError(
      `no animation ${JSON.stringify(name)} in this skeleton; it has [${available.join(', ') || 'none'}]`,
    );
  }
  return name;
}

/**
 * `--poser` as spelled, checked against the posers there are — shared by
 * `render` and `check`. On `render` it is read where its refusal has always
 * stood, after the candidate's own flags; the candidate is loaded before that
 * with the spelling as given (`posersAsked`), so a rigc build the core poses
 * is chosen without loading spine-core (issue #1014).
 */
export function readPoserFlag(flags: Record<string, string>): PoserName | undefined {
  const raw = flags.poser;
  const forced = POSER_NAMES.find((name) => name === raw);
  if (raw !== undefined && forced === undefined) {
    throw new UsageError(`--poser ${JSON.stringify(raw)}: known posers are ${POSER_NAMES.join(', ')}`);
  }
  return forced;
}

/**
 * What `render` and `preview` say of their framing on a skeleton that declares
 * no stage (issue #714).
 *
 * ⚠️ **Neither frames to a stage on ANY skeleton**, so this is not a fallback
 * being announced: `framingViewport` is the union of every animation's posed
 * bounds, and the Spine Web Player's `calculateAnimationViewport` samples the
 * playing animation's bounds whenever its config states no viewport box, which
 * `buildPreview` never does. The line is printed only where a stage is absent
 * because that is the one case where a reader can ask *what box stood in for
 * it* — and the answer has to be "none", said, rather than a rectangle that looks
 * like a default. On a staged skeleton the output is the bytes it always was.
 */
export const STAGELESS_FRAMING = {
  render:
    'framing  the posed extent of every animation, padded — this skeleton declares no stage, and nothing stands ' +
    'in for one: render frames to the posed extent whether or not a stage is declared',
  preview:
    "framing  the Spine Web Player's own: the posed extent of the animation it plays — this skeleton declares no " +
    'stage, and nothing stands in for one: the player frames that way whether or not a stage is declared',
} as const;

// ---------------------------------------------------------------------------
// reading a given condition — pose
// ---------------------------------------------------------------------------
//
// ⭐ Every other command here takes a spec and looks at what came out. This one
// runs the other way: it takes a PICTURE the user already has — a key pose — and
// reads spec coordinates out of it, so an agent can state those poses in a rig and
// a motion by construction and spend its loops on the part nobody can measure, the
// movement between them.
//
// 🚫 It grades nothing, and the distinction is load-bearing rather than modest.
// `check` and `bench` compare a build against a reference and their numbers mean
// "how close"; a pose frame is not a reference, it is an INPUT, and once the spec
// states it there is nothing left to be close to. So the residual here is a trust
// signal — how much of the frame this placement actually explains — and the only
// threshold in `src/pose.ts` is the one that decides whether to print an answer at
// all, which the caller can move.
//
//   rigc pose --images parts/ --frame poseA.png [--out pose.json]

export const DEFAULT_POSE_OUT = 'pose.json';

// ---------------------------------------------------------------------------
// reading the half a picture hides — chainfit
// ---------------------------------------------------------------------------
//
// ⭐ `pose` above reads a picture with nothing but the loose parts, and refuses
// the parts another part is drawn over — a residual measured through an occluder
// rises AT the correct placement, so the honest answer is a refusal. This reads
// those, and the whole difference is that it is also given the CANDIDATE: with a
// draw order the covered pixels can be excluded from a part's objective instead
// of charged to it, and with a hierarchy a child of a placed bone has one degree
// of freedom — the hinge about its own pivot — where `pose` has four.
//
// 🚫 Same phase and the same framing as `pose`: it reads a given condition into
// spec coordinates and grades nothing. Every residual is a trust signal, every
// threshold is reported, and `visibleShare` is how much of the part the number
// was even computed on.
//
//   rigc chainfit --candidate <dir> --images <dir> --frame poseA.png [--anchor pose.json]

export const DEFAULT_CHAINFIT_OUT = 'chainfit.json';

export function requireSkillsInstall(positional: string[]): void {
  const [sub, ...extra] = positional;
  if (sub === undefined) {
    throw new UsageError(
      'skills takes a subcommand: install — `rigc skills install` links every skill this ' +
        `package and any installed @rig-c/* or alias package ship into ${DEFAULT_SKILLS_DIR}`,
    );
  }
  if (sub !== 'install') throw new UsageError(`unknown skills subcommand: ${sub} (rigc skills offers install)`);
  if (extra.length > 0) {
    throw new UsageError(
      `skills install takes no positional argument, and ${JSON.stringify(extra[0])} was given — the directory is --dir <path>`,
    );
  }
}

/** An install refused before its first write — nothing to install, or an entry in the way. Exit 1. */
export class SkillsInstallError extends Error {}

/** `guide` asked for a rule or a section the guide does not have (issue #1397): a refusal by `GUIDE_RULE_KNOWN` or `GUIDE_SECTION_KNOWN`, whose message is the whole line. Exit 1. */
export class GuideError extends Error {}

/**
 * A delegating command (`CommandDoc.delegate`, issue #1457) that could not hand
 * over: the package it delegates to does not resolve, or resolves without the
 * bin it names. Nothing ran, so the exit is `status` (2) and the message is the
 * whole of what is printed after `rigc <command>: `.
 */
export class DelegateError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// usage / per-command help
// ---------------------------------------------------------------------------

/**
 * A command whose body differs by entry (issue #1060): the body the entry that
 * links none of spine-core runs under the same name, as that entry's page
 * documents it. `runtime.for` still says what the full entry's body runs
 * through the runtime for, and the full entry's page is the command's own
 * fields, unchanged; the second entry's page takes `usage`, `flags` (the
 * command's own where this states none) and `notes` from here
 * (`entryCommands`). Registered by `./core_commands.ts`'s `CORE_ENTRY_RUNS`,
 * which only the second entry registers — `RC26` holds each body to the
 * closure of the module that registers it.
 */
interface CoreBody {
  usage: string[];
  flags?: string[];
  notes: string[];
}

interface CommandDoc {
  name: string;
  /** One or more invocation forms, each already spelling the command name. */
  usage: string[];
  /** Flag names (into FLAG_MEANINGS/FLAG_VALUES), in display order. `--help` is appended automatically. */
  flags: string[];
  /** Preserve a command's existing diagnostic for flags outside its declaration. A return uses the shared refusal. */
  refuseUndeclaredFlags?: (names: readonly string[], declared: readonly string[], args: ReturnType<typeof parseArgs>) => void;
  /** One clause the shared refusal ends with for an undeclared flag, by flag name: where the thing asked for is done. */
  undeclaredFlagHints?: Readonly<Record<string, string>>;
  /**
   * Per-command wording for a flag whose value or meaning genuinely differs here.
   *
   * ⚠️ The default above it — one meaning per flag name, everywhere — is the rule
   * and this is the named exception to it, not a second table. What earns an entry
   * is the criterion rather than a headcount: the flag is **shared with another
   * command**, and it means something different in this one. Examples, and not an
   * inventory: `--out` is a directory of artifacts to `build`, a directory of specs
   * to `ingest`, a directory of pictures to
   * `render` and one file to `preview` and `vote`; `--fps` is the rate a frame set
   * was RECORDED at to `check`, which reads it off a sidecar, and the rate to
   * SAMPLE at to `render`, which is choosing it; `--candidate` is one artifact
   * everywhere except `vote`, which is the one command that takes several and is
   * the reason there is a ballot at all. Writing any of them as one sentence
   * covering every command would leave every command's own help less true.
   *
   * ⛔ The other side of the criterion, which is the one that keeps this from
   * becoming the second table it says it is not: a flag no other command takes has
   * nothing to differ FROM, so its wording belongs in `FLAG_MEANINGS` /
   * `FLAG_VALUES` in `./flag_help.ts` and an entry here for it buys only a second place to look.
   * Both halves are read off `--help` by `CLI71` in `selftest.ts`, which is why
   * this sentence no longer counts anything: it said *"three"* where #605 counted
   * nine, and nothing had ever compared the two.
   */
  overrides?: Record<string, { value?: string; meaning?: string }>;
  /**
   * Lines printed under the flag table: what this command's own figures mean.
   *
   * ⚠️ Not a second place to describe a flag. It exists for what is true of the
   * **command** and of no flag it takes — and the case that earned it is issue
   * #678: `pose` and `chainfit` each say *"it is a reporting threshold, not a
   * pass bar"* on the flag that carries their threshold, and `check` has no such
   * flag, so its page said nothing at all about whether any of its figures is a
   * bar to beat. An agent reading `slot drift worst 3.7 px` off a correct rig had
   * no page to consult and no exit code to read it in.
   */
  notes?: string[];
  /**
   * What the command's body reaches of spine-core, as data (issue #1052):
   * `false` when nothing — it runs in an entry that links none of the runtime
   * (`cli_core.ts`) — and otherwise what it runs through the runtime for,
   * which is what that entry says when it refuses the command. ⚠️ Not a
   * claim anybody keeps by hand: `RC26` in `selftest.ts` derives it from the
   * import graph of the module whose bodies register the command, and a
   * mark that disagrees with the graph is red by name.
   *
   * `rerunsTheGate` marks a command whose body re-runs the gate `build` ran
   * before it wrote (`validate`): refused by the entry that links none of the
   * runtime and pointed at a rigc build, its refusal says that gate already
   * ran (`gatedOnWrite`, issue #1097).
   */
  runtime: false | { for: string; core?: CoreBody; rerunsTheGate?: true };
  /**
   * Whether the command exists for the Spine format — reads, writes, compares
   * or embeds Spine skeleton data as the whole of what it does with it — so
   * the commands that are Spine's without being the runtime's (`ingest`,
   * `diff`) can be moved to another side in one place.
   */
  spineFormat: boolean;
  /** The command's delegate owns its flags and help. */
  delegateFlags?: true;
  /**
   * A command whose body is another package's bin (issue #1457): the dispatch
   * hands it every argument after the name untouched — nothing is parsed as a
   * flag, `--help` included, so its page is the delegate's own — and the
   * delegate's exit code is the command's. `flags` is empty for that reason:
   * rigc documents no flag of a program it does not own. A control that reads
   * a command's flag table off `--help` reads it off the commands without this.
   *
   * `bareTarget` and `subcommands` (issue #1486): a first argument that is none
   * of `subcommands` and does not start with `-` is a target, handed over as
   * `<bareTarget> <target> …` — the one rewrite the launcher makes.
   */
  delegate?: { package: string; bin: string; bareTarget?: string; subcommands?: readonly string[] };
}

const ATTACHMENT_SETS_HINT = 'attachment sets are applied by the player (@rig-c/play, setSets), and a sheet for a set is rendered there';

const REPACK_BUILD_FLAG_REFUSALS: Readonly<Record<string, string>> = {
  rig: 'repack reads the rig back out of the skeleton (ingest); it takes no rig spec',
  motion: 'repack reads the motion back out of the skeleton (ingest); it takes no motion spec',
  manifest: 'repack lifts the parts off the pages; it takes no cut manifest',
  images: 'repack lifts the parts off the pages the atlas names; it takes no parts directory',
  'copy-images': 'repack always writes self-contained pages into --out, which is what packing is',
  pack: 'repack always packs; the flag would say nothing',
  'atlas-in': 'repack MAKES a new pack out of the regions of the old one; --atlas-in would keep the old pack — pass the build itself, and --keep-pages to keep its pack',
  cut: 'repack takes a build directory, not a cut',
  cuts: 'repack takes a build directory, not a cuts table',
};

export function readChainFitInputs(flags: Record<string, string>): { candidate: string; images: string; frame: string } {
  const { candidate, images, frame } = flags;
  if (candidate === undefined) {
    throw new UsageError('chainfit needs --candidate <dir | skeleton.json> — the compiled rig to read the frame through');
  }
  if (images === undefined) {
    throw new UsageError("chainfit needs --images <dir> — where the candidate's attachment image names resolve to PNGs");
  }
  if (frame === undefined) throw new UsageError('chainfit needs --frame <path> — one pose frame to read the placements out of');
  return { candidate, images, frame };
}

export function requireBallotCandidates(count: number): void {
  if (count === 0) {
    throw new UsageError(
      'vote takes either 2–4 --candidate <dir | skeleton.json> to write a ballot, or --record <result.json> to ' +
        'record one that came back',
    );
  }
  if (count < MIN_CANDIDATES) {
    throw new UsageError(
      `a ballot needs ${MIN_CANDIDATES}–${MAX_CANDIDATES} --candidate <dir | skeleton.json>, and ${count} ` +
        'was given — one candidate on its own is `rigc preview`',
    );
  }
  if (count > MAX_CANDIDATES) {
    throw new UsageError(
      `${count} candidates were given and a ballot holds at most ${MAX_CANDIDATES} — they go side by side ` +
        'on one screen, and a comparison that needs scrolling is not a comparison',
    );
  }
}

export const COMMANDS: CommandDoc[] = [
  {
    name: 'build',
    runtime: {
      for: 'the gate round-trips every build through it before anything is written',
      core: {
        usage: [
          'rigc build --rig <path> --motion <path> --out <dir> [--manifest <path>] [--images <dir>] [--profile spine|rig-play] [--copy-images] [--report <file>]   (the same files the round-tripped build writes; gated without spine-core — see build --help)',
          `rigc build … --pack [--page-size ${DEFAULT_PAGE_SIZE}] [--padding ${DEFAULT_PADDING}] [--page-edges pot|free] [--pack-shape rect|polygon]   (parts onto shared pages, written into --out)`,
          'rigc build … --atlas-in <skeleton.atlas>                    (resolve the parts against a pack somebody already made)',
          'rigc build --cut <name> --cuts <cuts.json>',
        ],
        notes: [
          'this entry\'s build writes what the entry that links spine-core writes — skeleton.json,',
          'skeleton.atlas, skeleton.model.json and the pages --pack or --copy-images put in',
          '--out — by the same body, and only when no assertion fails. Its gate is not the round',
          'trip through spine-core, which this entry links none of. What runs instead: the model',
          'side over the document (every assertion moved off the round trip), and the round',
          'trip\'s own rules restated over the text the emitter wrote — A01, A02, A05, A07, A16,',
          'A31, A35, A52, and A18 over a second, independent compile\'s skeleton, atlas and document.',
          'What does not run is A00_ROUNDTRIP_PARSE, spine-core\'s parse: it reports SKIP naming',
          'spine-core. The report\'s last line says which ran here and which did not. A00 runs',
          'in build and validate on the entry that links spine-core: installed, the same `rigc`',
          'runs that entry once @esotericsoftware/spine-core is installed beside the package',
          '(`rigc --version` names the entry that ran); from a source checkout, it is',
          '`bun cli.ts`.',
        ],
      },
    },
    spineFormat: true,
    usage: [
      'rigc build --rig <path> --motion <path> --out <dir> [--manifest <path>] [--images <dir>] [--profile spine|rig-play] [--copy-images] [--report <file>]',
      `rigc build … --pack [--page-size ${DEFAULT_PAGE_SIZE}] [--padding ${DEFAULT_PADDING}] [--page-edges pot|free] [--pack-shape rect|polygon]   (parts onto shared pages, written into --out)`,
      'rigc build … --atlas-in <skeleton.atlas>                    (resolve the parts against a pack somebody already made)',
      'rigc build --cut <name> --cuts <cuts.json>',
    ],
    flags: [
      'rig',
      'motion',
      'out',
      'manifest',
      'images',
      'copy-images',
      'pack',
      'page-size',
      'padding',
      'page-edges',
      'pack-shape',
      'atlas-in',
      'cut',
      'cuts',
      'profile',
      'report',
    ],
  },
  {
    name: 'repack',
    runtime: {
      for: 'the rebuild it writes is gated by build\'s gate, which round-trips it through spine-core',
      core: {
        usage: [
          `rigc repack <dir | skeleton.json> --out <dir> [--atlas <path>] [--page-size ${DEFAULT_PAGE_SIZE}] [--padding ${DEFAULT_PADDING}] [--page-edges pot|free] [--pack-shape rect|polygon] [--profile spine|rig-play] [--stage x,y,w,h] [--stage-box <slot>] [--accept-skeleton-differences] [--report <file>]   (gated without spine-core — see repack --help)`,
          `rigc repack <dir | skeleton.json> --out <dir> --keep-pages [--atlas <path>] [--profile spine|rig-play] [--stage x,y,w,h] [--stage-box <slot>] [--report <file>]   (skeleton.model.json alone, pages kept)`,
        ],
        notes: [
          'a packed build repacked from its own output — skeleton.json, skeleton.atlas and the',
          'pages: every region lifted off its page, the skeleton read back (ingest --art loose),',
          'and build --pack over the lifted parts, in a work directory under the system temp',
          'directory that is removed when the command ends. Nothing reaches --out until three',
          'things are shown, each on its own line: (a) every region lifted off the new pages is',
          'pixel-identical, by name, to the same region off the input\'s (under --pack-shape',
          'polygon, a region only meshes draw over the footprint the page keeps as its own); (b) the rebuilt',
          'skeleton.json is byte-identical to the input\'s — the pack owns the atlas and the pages',
          'and none of the skeleton; (c) the gate is green. On this entry that gate is build\'s',
          'here: the model side over the document and the round trip\'s own rules restated over',
          'the emitted text, A00_ROUNDTRIP_PARSE a SKIP naming spine-core. An atlas the lift',
          'cannot read exactly is refused by name before anything is made: docs/AUTHORING.md',
          '§0.4 lists what is accepted and what is refused, and why. --keep-pages writes',
          'skeleton.model.json alone, for the atlas and pages as they stand (see repack --help).',
        ],
      },
    },
    spineFormat: true,
    usage: [
      `rigc repack <dir | skeleton.json> --out <dir> [--atlas <path>] [--page-size ${DEFAULT_PAGE_SIZE}] [--padding ${DEFAULT_PADDING}] [--page-edges pot|free] [--pack-shape rect|polygon] [--profile spine|rig-play] [--stage x,y,w,h] [--stage-box <slot>] [--accept-skeleton-differences] [--report <file>]`,
          `rigc repack <dir | skeleton.json> --out <dir> --keep-pages [--atlas <path>] [--profile spine|rig-play] [--stage x,y,w,h] [--stage-box <slot>] [--report <file>]   (skeleton.model.json alone, pages kept)`,
    ],
    flags: ['out', 'atlas', 'page-size', 'padding', 'page-edges', 'pack-shape', 'profile', 'stage', 'stage-box', 'accept-skeleton-differences', 'keep-pages', 'report'],
    refuseUndeclaredFlags(names, declared) {
      const [name] = [...names].sort();
      if (Object.hasOwn(REPACK_BUILD_FLAG_REFUSALS, name)) {
        throw new UsageError(`repack takes no --${name}: ${REPACK_BUILD_FLAG_REFUSALS[name]}`);
      }
      throw new UsageError(`repack takes no --${name}; it takes --${declared.join(', --')}`);
    },
    overrides: {
      out: {
        value: '<dir>',
        meaning:
          'the directory the repacked build is written into — skeleton.json, skeleton.atlas, skeleton.model.json and the ' +
          'pages, exactly what build --pack writes — absent or empty, and refused otherwise: a page an earlier pack wrote ' +
          'and this one does not would stay beside the new atlas with nothing naming it. Written only after the three checks',
      },
      atlas: { meaning: "the build's atlas, when it is not skeleton.atlas beside the skeleton (a skeleton.json path with several .atlas files beside it needs it)" },
    },
    notes: [
      'a packed build repacked from its own output — skeleton.json, skeleton.atlas and the',
      'pages: every region lifted off its page, the skeleton read back (ingest --art loose),',
      'and build --pack over the lifted parts with the packing flags above, which mean what',
      'they mean to build --pack (repack always packs). The work runs in a directory under the',
      'system temp directory that is removed when the command ends. Nothing reaches --out until',
      'three things are shown, each on its own line: (a) every region lifted off the new pages',
      'is pixel-identical, by name, to the same region off the input\'s (under --pack-shape',
      'polygon, a region only meshes draw over the footprint the page keeps as its own); (b) the rebuilt',
      'skeleton.json is byte-identical to the input\'s — the pack owns the atlas and the pages',
      'and none of the skeleton (--accept-skeleton-differences writes a rebuild that differs,',
      'every differing path printed); (c) build\'s gate is green. Under the settings the input was',
      'packed with, a line says the atlas and pages came back byte-identical; under others the',
      'pages differ by design and (a) is the guarantee. An atlas the lift cannot read exactly',
      '— a page scale, premultiplied alpha, a region named twice, a region off its page, a page',
      'that is missing — is refused by name before anything is made: docs/AUTHORING.md §0.4',
      'lists what is accepted and what is refused, and why. The stage line says which stage the',
      'rebuild declared and where it was read (--stage, the skeleton.model.json beside the',
      'pair, or the header\'s box).',
      '--keep-pages writes skeleton.model.json alone, for the atlas and pages as they stand (a',
      'player that reads the document beside pages already shipped): the same read, the same',
      'ingest and stage rules, then build --atlas-in over the input atlas, which writes no page.',
      '(a) the document states the atlas\'s pages and regions field for field; (b) the rebuilt',
      'skeleton.json is byte-identical to the input\'s, so spine.sha256 names the file on disk',
      '(no acceptance: a digest of another skeleton is the document it must not write); (c) the',
      'gate is green. A turned, trimmed, scaled or premultiplied page is stated as it is; a line',
      'the document has no field for is refused by name. Nothing in the three files records a',
      'texel, so a page edited after its pack is not seen: the document states placement only.',
    ],
  },
  {
    name: 'explain',
    runtime: false,
    spineFormat: false,
    usage: [
      'rigc explain --rig <path> --motion <path> --out <dir> [--manifest <path>] [--images <dir>] [--poser core|spine]   (it never gates, and writes nothing)',
      'rigc explain … --atlas-in <skeleton.atlas>                  (resolve the parts against a pack somebody already made, as build does)',
      'rigc explain --cut <name> --cuts <cuts.json>',
      'rigc explain … --lever-fold <fraction>                     (also name the steps a scaleX lever divides by a collapsed length)',
    ],
    flags: ['rig', 'motion', 'out', 'manifest', 'images', 'atlas-in', 'cut', 'cuts', 'poser', 'lever-fold'],
    notes: [
      'this line said "the same arguments as build, minus --profile" and was false in both',
      'directions (issue #697): --atlas-in was not listed here, so the one flag that lets this',
      'command read what `ingest --art none` writes was reachable and undocumented, while',
      '--pack, --page-size, --padding, --page-edges, --pack-shape and --copy-images are build\'s and do nothing here —',
      'they decide what is WRITTEN, and this command writes nothing. What it takes is listed',
      'above, and that is now the whole of it.',
    ],
  },
  {
    name: 'validate',
    runtime: { for: 'the gate it re-runs is the round trip through it', rerunsTheGate: true },
    spineFormat: true,
    usage: [
      'rigc validate <dir | skeleton.json> [--atlas <path>] [--profile spine|rig-play]',
      'rigc validate --cut <name> --cuts <cuts.json>   (also re-derives declared durations)',
    ],
    flags: ['atlas', 'profile', 'cut', 'cuts', 'rig', 'motion', 'out', 'manifest', 'images', 'atlas-in'],
  },
  {
    name: 'ingest',
    runtime: false,
    spineFormat: true,
    usage: ['rigc ingest <skeleton.json> --out <dir> [--name <n>] [--art loose|none] [--images <dir>] [--stage x,y,w,h] [--stage-box <slot>]'],
    flags: ['out', 'name', 'art', 'images', 'stage', 'stage-box'],
    overrides: {
      out: {
        value: '<dir>',
        meaning: 'directory to write rig.json, motion.json and findings.json into — the two specs that rebuild this skeleton',
      },
      images: {
        value: '<dir>',
        meaning:
          "WRITE the rig spec's own images directory, spelled relative to --out, so the rebuild is a plain `build " +
          '--rig … --motion … --out …` with no flag. ⚠️ The opposite direction from `build --images`, which ' +
          'OVERRIDES that field: this one fills it in. Without it the field is left out and every `image` resolves ' +
          'against --out itself. Refused together with --art none, which writes no `image` for it to be the base of',
      },
    },
  },
  {
    name: 'split',
    runtime: false,
    spineFormat: false,
    usage: ['rigc split --rig <path> --motion <path> --slot <name> [--attachment <name>] [--skin <name>] --out <dir>'],
    flags: ['rig', 'motion', 'slot', 'attachment', 'skin', 'out'],
    overrides: {
      out: {
        value: '<dir>',
        meaning:
          'directory to write the proposal into — rig.json and motion.json, the two specs with the mesh split, and ' +
          'split.json, where every original vertex and triangle went. Absent or empty, and refused otherwise: the ' +
          "proposal never lands on top of a file, the author's own specs included",
      },
      slot: {
        value: '<name>',
        meaning: 'the slot whose mesh to split, as the rig spec declares it. A name it does not declare is refused with every one it does',
      },
      skin: {
        meaning:
          'the skin the mesh is filed under in the rig spec (default: default). A name the rig spec does not declare ' +
          'is refused with the ones it does',
      },
    },
    notes: [
      'split reads the two specs — not a build: a mesh of several pieces does not build —',
      'and finds the pieces of one authored mesh: triangles that share a vertex are one piece.',
      'A mesh of one piece is said so on one line, exit 0, and nothing is written. Otherwise it',
      'writes one mesh per piece: piece 1 (the piece whose first triangle is listed first) stays',
      'in the slot, piece k gets a new slot <slot>_<k> on the same bone, after it in the draw',
      "order, under the same placeholder. Each piece carries the original's uvs and weights (or",
      'vertices) unchanged and its triangles renumbered — outline first where the hull rule',
      'needs it — and every deform key is re-sliced to the new indices; colour and attachment',
      'tracks on the slot are copied to the new slots. Nothing is invented: a deform index the',
      'original run did not cover is written 0, which is what the parser held there. What the',
      'split cannot carry is refused by name, exit 1 (docs/AUTHORING.md §3.4.11 lists it); a',
      'name the specs do not have is refused with the names they do, exit 2. Nothing is ever',
      'written over the specs it read: build the proposal, look at it, then adopt it.',
    ],
  },
  {
    name: 'diff',
    runtime: false,
    spineFormat: true,
    usage: ['rigc diff <candidate.json> <reference.json> [--as <candidate>=<reference>]… [--json <out>]'],
    flags: ['as', 'json'],
    overrides: {
      as: {
        value: '<candidate>=<reference>',
        meaning:
          'pair a candidate animation with a reference one, so the name-agnostic `animations` block can be ' +
          'measured over shots the two files call different things. Repeatable, one pair each. An INPUT and never ' +
          'derived: two skeletons cannot say which of their shots are the same shot. Without it the block appears ' +
          'only when each side has exactly one animation, which pairs by position, and is otherwise absent rather ' +
          'than guessed',
      },
    },
    notes: [
      'the `animations` block reads two figures once something has paired the shots, exactly as',
      '`bones` and `slots` do: name-matched, where `names` lives, and name-agnostic over the pair.',
      'A candidate that followed a brief withholding the animation name reads `count` 1/1 and 0.000',
      'on every other name-matched measure — including `duration` and `key_counts` it may have got',
      'exactly right — so read the pair and not the section mean.',
    ],
  },
  {
    name: 'check',
    runtime: false,
    spineFormat: false,
    usage: ['rigc check --candidate <dir | skeleton.json> --frames <dir> [flags]'],
    flags: ['candidate', 'frames', 'atlas', 'texture-from', 'fps', 'viewport', 'framing', 'as', 'skin', 'poser', 'all-frames', 'json', 'out'],
    overrides: {
      skin: {
        meaning:
          'pose the CANDIDATE under this skin, by the name it declares. Without it no skin is set and the ' +
          'default skin alone is compared, which for a multi-skin rig is a comparison that can see none of the ' +
          'contested art. The frames are checked back: a set whose frames.json records a different skin is ' +
          'REFUSED by name, and one that records none says so in the report rather than pretending to agree',
      },
      out: {
        value: '<dir>',
        meaning:
          'also write the PICTURE each listed frame\'s figures came from, as <dir>/<set>/f####.png: reference, ' +
          'candidate, difference and overlay side by side at the comparison grid\'s native size, with the table\'s ' +
          'figures burned in and one row per slot under them, beside a frames.json that says what they are pictures ' +
          'of. The frames are the ones the table lists, so --all-frames writes every compared one. Each <dir>/<set>/ ' +
          'is cleared first; a file at <dir>, or a directory that is or holds --frames, is refused. See ' +
          'docs/AUTHORING.md §9.2.1',
      },
    },
    notes: [
      'every figure here is a reporting threshold, not a pass bar. Nothing in this report',
      'grades, no number has to beat anything, and the exit code says only whether the',
      'comparison could be MADE: 0 when it ran — including the build with every easing',
      'reversed, which is the defect this command exists for — 1 when it could not (frames',
      'that are not there, a skin the frames do not record, a candidate that will not load),',
      '2 on the flags.',
      '',
      'So read a figure against a floor you measured yourself: render the first green build',
      'and keep its frames, then check every later build against them. The identity run of',
      'that pair is the floor, and it is not zero — docs/AUTHORING.md §9.2 states it, what',
      'it comes from, and which column separates a wrong curve from a moved key.',
    ],
  },
  {
    name: 'bench',
    runtime: { for: 'the gate runs before anything is measured, and --bones poses the rung\'s reference skeletons through it' },
    spineFormat: false,
    usage: [`rigc bench <${RUNG_IDS.join(' | ')}> --candidate <dir | skeleton.json> [--frames <dir>] [flags]`],
    flags: ['candidate', 'atlas', 'frames', 'profile', 'bones', 'all-frames', 'all-bones', 'json', 'texture-from', 'fps', 'viewport', 'framing', 'as', 'skin', 'poser'],
    notes: ['The comparison options apply to --frames. --fps sets the rate for a reference set without a frames.json sidecar.'],
    overrides: {
      poser: { meaning: 'which implementation poses the candidate for --frames (core or spine); defaults and fallbacks are the same as in check --help' },
      bones: {
        meaning:
          'also run the stage-3 per-frame bone world-transform distance against each of the rung\'s reference ' +
          `skeletons, with this correspondence (or \`identity\`), at ${PROTOCOL_FPS} fps. Reports; gates nothing — ` +
          'for another sampling rate call `rigc bonedist` directly, where --fps means only that',
      },
    },
  },
  {
    name: 'bonedist',
    runtime: { for: 'it poses both skeletons through it, by design' },
    spineFormat: false,
    usage: [
      `rigc bonedist --candidate <dir | skeleton.json> --reference <dir | skeleton.json> --bones <path | ${IDENTITY_CORRESPONDENCE}> [--fps ${PROTOCOL_FPS}] [--all-bones] [--json <out>]`,
    ],
    flags: ['candidate', 'atlas', 'reference', 'reference-atlas', 'bones', 'fps', 'all-bones', 'json'],
    overrides: {
      fps: { meaning: `the rate both skeletons are sampled at, from t=0 over their own durations (default ${PROTOCOL_FPS})` },
    },
  },
  {
    name: 'render',
    runtime: false,
    spineFormat: false,
    usage: [
      'rigc render --candidate <dir | skeleton.json> [--animation <name>] [--skin <name>] [--fps 12] [--max 256] [--geometry] [--folds] [--extremes | --extremes-only] [--poser core|spine] [--out render/]',
      'rigc render … --frames-at <i[,j…]>   (write only selected f####.png frames, with the full run\'s framing and pose schedule)',
      'rigc render … --slot <name[,name…]> | --hide <name[,name…]>   (a subset of the slots, on the whole rig\'s grid)',
      'rigc render … --environment <schedule.json>   (the wind and gravity the physics answers, in time)',
      'rigc render … --preroll <n>   (n whole loops walked on a looping track first, so the loop recorded has its physics warm)',
      'rigc render … --pass-through <cloth>:<leg>[,…]   (the frames where a cloth drawn over a leg passes through it)',
      'rigc render … --seam <slot>:<slot>[,…]   (joint gaps, visible ghosts and each named slot’s background exposure)',
      'rigc render … --parallax <dial>   (geometry reading on the named dial, model/core only)',
      'rigc render … --overlaps   (which slot each frame drew over which, by name, with an outline plate)',
      'rigc render … --angle-range <bone>:<relative-to>[,…]   (how far a bone turns against another, per animation)',
      'rigc render … --viewport <x,y,w,h> | --viewport-from <frames.json>   (a box given, not fitted: two renders on one pixel grid)',
      'rigc render … --sheet [--sheet-format json-hash] [--page-edges pot|free]   (deterministic sprite sheets + JSON hash table + sheet-manifest.json per set)',
    ],
    flags: ['candidate', 'atlas', 'animation', 'skin', 'slot', 'hide', 'fps', 'max', 'frames-at', 'viewport', 'viewport-from', 'geometry', 'folds', 'extremes', 'extremes-only', 'parallax', 'pass-through', 'seam', 'seam-cells', 'overlaps', 'angle-range', 'sheet', 'sheet-format', 'page-edges', 'environment', 'preroll', 'loop-seam', 'loop-seam-bar', 'loop-seam-cap', 'physics', 'boundary-from', 'poser', 'out'],
    undeclaredFlagHints: { set: ATTACHMENT_SETS_HINT, sets: ATTACHMENT_SETS_HINT },
    overrides: {
      'page-edges': {
        meaning:
          `what each sprite sheet page's edges may be, --sheet only (default ${DEFAULT_PAGE_EDGES}, max edge ${SHEET_PAGE_SIZE}, padding ${SHEET_PADDING}): ` +
          'pot is a power of two on both; free chooses the smallest-area rectangle up to the max edge that holds the trimmed frames',
      },
      out: {
        value: '<dir>',
        meaning:
          'directory to write the frame series into (default `render/`). Each render set is a directory under it, named by the rate (see --fps): one per animation, ' +
          `\`<anim>${frameSetSuffix(PROTOCOL_FPS)}/\` at the default, \`<anim>${frameSetSuffix(24).split('24').join('<fps>')}/\` at any other — ` +
          `\`--fps 24\` writes \`<anim>${frameSetSuffix(24)}/\`, and the default ${PROTOCOL_FPS} writes \`<anim>${frameSetSuffix(PROTOCOL_FPS)}/\`; ` +
          'a name a folder cannot hold is spelled as one — each character outside `[A-Za-z0-9_@+.-]`, and a final `.`, becomes `~` and four hex digits, ' +
          `so \`a:turn\` writes \`${frameSetDir('a:turn', PROTOCOL_FPS)}/\` — and two names one case-insensitive filesystem would make one folder of, ` +
          'such as `Idle` and `idle`, are refused by name before anything is written; ' +
          `a rig with no animation writes one setup-pose set, \`${frameSetDir(SETUP_POSE_DIR, PROTOCOL_FPS)}/\` at the default and ` +
          `\`${frameSetDir(SETUP_POSE_DIR, 24).split('24').join('<fps>')}/\` at any other — \`--fps 24\` writes \`${frameSetDir(SETUP_POSE_DIR, 24)}/\` — ` +
          `which ${FRAMES_SIDECAR} records with \`animation: null\`. ` +
          `The line printed for each set ends in the directory it wrote, and ${FRAMES_SIDECAR} beside the sets names each under \`sets[].dir\` — ` +
          'read the folder from there rather than rebuilding it from the animation\'s name',
      },
      fps: {
        meaning:
          `frames per second to sample the animation at (default ${PROTOCOL_FPS}). A set drawn at any rate but the default is written to ` +
          '`<anim>@<fps>fps/` rather than `<anim>/`, so two rates sit side by side: `--fps 24` writes `<anim>@24fps/`, and the default 12 writes `<anim>/`',
      },
      viewport: {
        meaning:
          'draw every frame over this world box, y up — x,y its bottom-left corner, the numbers frames.json\'s `viewport` records — ' +
          'instead of the box fitted to the rig; its pixel size follows from --max. A slot that reaches past the box is named by set and ' +
          'frame, with how far and on which side: what lies past it is not drawn, since each frame is the box. frames.json records that ' +
          'the box was given, and those slots, under `pinned`. Not with --viewport-from',
      },
    },
  },
  {
    name: 'texture-scale',
    runtime: false,
    spineFormat: false,
    usage: ['rigc texture-scale --candidate <dir | skeleton.json> [--skin <name>] [--fps 60] [--poser core|spine] [--json <out>]'],
    flags: ['candidate', 'atlas', 'skin', 'fps', 'poser', 'json'],
    refuseUndeclaredFlags(names) {
      throw new UsageError(`texture-scale takes no --${names.join(', --')}; use texture-scale --help`);
    },
    overrides: {
      fps: { meaning: 'sample setup and every animation at this rate (default 60), also including float32 key times, key-interval midpoints and endpoints; reports sampled minima, never continuous extrema' },
      json: { meaning: 'write the report outside the candidate directory; an existing file is replaced only if it is a rigc-texture-scale/1 report' },
    },
    notes: ['REGION_TEXTURE_MINIFIED is a warning only: smallest singular value of texture-pixel to world map < 0.5. Names the region, texture size and sampled minimum with animation/time. Skips unselected, transparent and fully clipped regions; no occlusion or consumer camera test. Never changes a build. See docs/AUTHORING.md, Texture scale.'],
  },
  {
    name: 'inspect',
    runtime: false,
    spineFormat: false,
    usage: [
      'rigc inspect --candidate <dir | skeleton.json> [--show art,bones,…] [--dim] [--max 256] [--poser core|spine] [--out inspect.png]   (the setup pose)',
      'rigc inspect … --animation <name> --at <s[,s…]> [--fps 12] [--skin <name>]   (one time, or a sheet of several on one grid)',
      'rigc inspect … --zoom <bone|slot|folds>[:<pad>] | --viewport <x,y,w,h>   (a box, in world units)',
      "rigc inspect … --bone 'bang_*' --hide-bone '*_ctl'   (which bones bones, axes and names draw)",
      'rigc inspect … --overlay-slot neck --hide-overlay-slot <glob>   (which slots mesh, hull, weights, density, folds and slots draw; the art stays whole)',
      'rigc inspect … --compare <dir | skeleton.json>   (a second build beside the first, on one transform)',
    ],
    flags: ['candidate', 'atlas', 'show', 'dim', 'animation', 'at', 'fps', 'skin', 'zoom', 'viewport', 'bone', 'hide-bone', 'overlay-slot', 'hide-overlay-slot', 'compare', 'max', 'poser', 'out'],
    refuseUndeclaredFlags(names, declared) {
      throw new InspectError(`inspect takes no --${names.join(', --')}; it takes --${declared.join(', --')}`);
    },
    overrides: {
      animation: { meaning: 'the animation --at reads its times from (default: the setup pose, with no --at)' },
      fps: { meaning: `the frame grid --at is read on, which is the grid \`render --fps\` draws (default ${INSPECT_DEFAULT_FPS})` },
      viewport: { meaning: 'frame the picture to this world box, y up — x,y its bottom-left corner — instead of render\'s framing of the whole rig' },
      out: {
        value: '<file.png>',
        meaning:
          'the picture to write (default `inspect.png`; a directory means that name in it), and beside it the legend, the same ' +
          'path with .json for .png: the world-to-pixel transform both ways, what each colour means, and every bone\'s origin ' +
          'and tip in world units and in pixels',
      },
    },
    notes: [
      'inspect draws one moment of the build for an agent to read, and its legend says',
      'where every mark is in world units and in pixels. It poses through the poser',
      'render would pose the candidate with, and the poser line says which. Without',
      '--zoom or --viewport the picture is framed as render frames the build, so its',
      'art is render\'s frame at the same time and --max. Nothing in it is a score.',
    ],
  },
  {
    name: 'preview',
    runtime: { for: "its gate line is the round trip's, and it names the pages it embeds through spine-core's atlas reader" },
    spineFormat: true,
    usage: ['rigc preview --candidate <dir | skeleton.json> [--candidate <another> …] [--animation <name>] [--out preview.html]'],
    flags: ['candidate', 'atlas', 'animation', 'out'],
    refuseUndeclaredFlags(names, _declared, { flags }) {
      for (const flag of ['slot', 'hide']) {
        if (names.includes(flag)) {
          throw new UsageError(
            `preview takes no --${flag}: the Spine Web Player draws what the skeleton draws. A subset of the slots is ` +
              `\`rigc render --${flag} ${flags[flag]}\`, on the whole rig's grid`,
          );
        }
      }
    },
    overrides: {
      candidate: {
        value: '<dir|skeleton.json>',
        meaning:
          'a compiled skeleton: a directory holding skeleton.json + skeleton.atlas, or a skeleton.json path. Repeat it ' +
          'for one page with a pane per candidate, in the order given; the same skeleton twice is refused. Each ' +
          'header carries the line `rigc validate <dir>` prints for that candidate, measured when the page is written',
      },
      atlas: { meaning: "the candidate's atlas, when it is not beside the skeleton — one candidate only" },
      animation: {
        meaning:
          "the animation to start on (default: each candidate's own first). With several candidates every one of " +
          'them must have it, or the run is refused naming the one that does not',
      },
      out: {
        value: '<file>',
        meaning: 'the .html file to write (default `preview.html`); a directory means "the default name in here"',
      },
    },
  },
  {
    name: 'pose',
    runtime: false,
    spineFormat: false,
    usage: [
      `rigc pose --images <dir> --frame <path> [--scale ${DEFAULT_SCALE_MIN},${DEFAULT_SCALE_MAX}] [--rotation -180,180] [--out ${DEFAULT_POSE_OUT}]`,
    ],
    flags: ['images', 'frame', 'scale', 'rotation', 'max-residual', 'out'],
    overrides: {
      images: { value: '<dir>', meaning: 'the loose part PNGs to place; every `.png` in it is a part, in name order' },
      out: {
        value: '<file>',
        meaning: `the .json report to write (default \`${DEFAULT_POSE_OUT}\`); a directory means "the default name in here"`,
      },
    },
  },
  {
    name: 'chainfit',
    runtime: false,
    spineFormat: false,
    usage: [
      `rigc chainfit --candidate <dir | skeleton.json> --images <dir> --frame <path> [--anchor pose.json] [--out ${DEFAULT_CHAINFIT_OUT}]`,
    ],
    flags: [
      'candidate',
      'images',
      'frame',
      'anchor',
      'hinge',
      'stretch',
      'min-visible',
      'max-residual',
      'passes',
      'anchor-residual',
      'inward-lever',
      'scale',
      'rotation',
      'out',
    ],
    refuseUndeclaredFlags(names, _declared, { flags }) {
      if (!names.includes('atlas')) return;
      readChainFitInputs(flags);
      throw new UsageError(
        'chainfit reads no atlas: the part art comes from --images, one PNG per attachment image name, and the ' +
          'skeleton is all it needs of the candidate. Drop --atlas',
      );
    },
    overrides: {
      images: {
        value: '<dir>',
        meaning:
          "where each attachment's image name resolves to a loose PNG. ⚠️ NOT a part list the way `pose --images` " +
          'is one — the candidate decides what the parts are, so extra PNGs in here are simply unused and a name ' +
          'the directory lacks is refused by name',
      },
      scale: {
        meaning:
          'the scale window the INTERNAL anchor pass searches, as frame pixels per part pixel (default ' +
          `\`${DEFAULT_SCALE_MIN},${DEFAULT_SCALE_MAX}\`). Refused together with --anchor, which means there is no internal pass`,
      },
      rotation: {
        meaning:
          'the rotation window the INTERNAL anchor pass searches, in screen degrees (default `-180,180`). Refused ' +
          'together with --anchor — the chains\' own window is --hinge',
      },
      out: {
        value: '<file>',
        meaning: `the .json report to write (default \`${DEFAULT_CHAINFIT_OUT}\`); a directory means "the default name in here"`,
      },
    },
  },
  {
    name: 'vote',
    runtime: { for: "it names each candidate's pages through spine-core's atlas reader, as preview does" },
    spineFormat: true,
    usage: [
      `rigc vote --candidate <dir | skeleton.json> --candidate <…> [--candidate …] [--animation <name>] [--out ${DEFAULT_BALLOT}]`,
      `rigc vote --record <result.json> [--ballot ${DEFAULT_BALLOT}] [--ledger ${DEFAULT_LEDGER}] [--again]`,
    ],
    flags: ['candidate', 'animation', 'out', 'record', 'ballot', 'ledger', 'again'],
    refuseUndeclaredFlags(names, _declared, { flags, lists }) {
      if (!names.includes('atlas') || flags.record !== undefined) return;
      requireBallotCandidates(lists.candidate?.length ?? 0);
      throw new UsageError(
        "--atlas names one atlas and a ballot has several candidates; each one's atlas has to sit beside its skeleton",
      );
    },
    overrides: {
      candidate: {
        value: '<dir|skeleton.json>',
        meaning: `repeat it ${MIN_CANDIDATES}–${MAX_CANDIDATES} times — one compiled artifact per pane, labelled A, B, C, D in the order given`,
      },
      animation: {
        meaning:
          'the one animation every pane plays (default: the first of candidate A). A candidate that does not have ' +
          'it is refused — two panes playing two animations is not a comparison',
      },
      out: {
        value: '<file>',
        meaning: `the .html ballot to write (default \`${DEFAULT_BALLOT}\`); a directory means "the default name in here"`,
      },
    },
  },
  {
    name: 'guide',
    runtime: false,
    spineFormat: false,
    usage: [
      'rigc guide <RULE>             (the guide\'s row for the rule a failure line names — the line ends with this command)',
      'rigc guide §<n> | §<n>.<m> | §<n>.<m>.<k> [--all]    (a section\'s own prose and subsection index; --all includes their bodies)',
    ],
    flags: ['all'],
    refuseUndeclaredFlags(names) {
      throw new UsageError(`guide takes only --all, and ${names.map((f) => `--${f}`).join(', ')} was given — name one rule or one §section`);
    },
    notes: [
      'guide reads the docs/AUTHORING.md this command ships with, at the moment it runs, and',
      'prints a slice of it — the row(s) whose first cell names the rule, each under the',
      'file, section and heading it sits in, or a section\'s heading, own prose and child index.',
      '§<n> is ## <n>., §<n>.<m> the m-th ### under it, §<n>.<m>.<k> the k-th #### under that.',
      '--all includes the subsection bodies; a leaf prints its full text either way. The',
      'header and index sizes describe full ledger spans. --all with a rule is refused.',
      'An ingest finding',
      'code\'s row lives in docs/INGEST.md\'s finding-code table, and its answer names that',
      'file. A name the guide does not have is refused with the nearest real names, exit 1.',
    ],
  },
  {
    name: 'skills',
    runtime: false,
    spineFormat: false,
    usage: [`rigc skills install [--dir ${DEFAULT_SKILLS_DIR}] [--copy]   (every skill this package and any installed rig-c package ship, where an agent host looks)`],
    flags: ['dir', 'copy'],
    refuseUndeclaredFlags(names, declared, { positional }) {
      requireSkillsInstall(positional);
      throw new UsageError(
        `skills install takes ${declared.map((flag) => `--${flag}`).join(' and ')}; ` +
          `${names.map((flag) => `--${flag}`).join(', ')} is not one of them`,
      );
    },
    notes: [
      'scans the skills/ directory of the package this command runs from and every',
      'node_modules/@rig-c/*/skills/<name>/SKILL.md and rig-c alias package (resolving by',
      'realpathSync into @rig-c/* or declaring a github.com/rig-c/ repository in',
      'package.json, never by directory name alone) reachable',
      'from the project\'s node_modules (never a loose skills/ in the working directory),',
      'reporting which package each skill came from. An alias or symlink that resolves',
      '(realpathSync) to the same skill folder is deduplicated; two copies of the same',
      'product (rig-c ↔ @rig-c/core, rig-<name> ↔ @rig-c/<name>) choose the project\'s',
      'node_modules copy first and the scoped package over the alias, printing which copy',
      'was chosen; two different products shipping the same skill name refuse the call',
      'naming both sources and write nothing. Each skill becomes <dir>/<name>: a relative',
      'symlink into that folder, or with --copy a copy of it (use `bunx @rig-c/core skills',
      'install --copy` in a project without @rig-c/core installed so no link points into a',
      'temporary .bunx cache). An entry already there that is not a link to the same folder',
      '— or, with --copy, not the same bytes — is refused by name, exit 1, and nothing is',
      'written; a run over only what this command made has nothing to do and exits 0. Codex,',
      'Gemini CLI and Antigravity read',
      `<workspace>/${DEFAULT_SKILLS_DIR}; Claude Code installs the plugin instead (README,`,
      '"Install it into your agent").',
    ],
  },
  {
    name: 'review',
    runtime: false,
    spineFormat: false,
    delegateFlags: true,
    // rig-review's own first words: every one of them, `--help`, `-h` and `--` (rig-review's way to its legacy bare
    // form) pass through; anything else first is a build directory, handed over as `open <dir>` (issue #1486).
    delegate: { package: '@rig-c/review', bin: 'rig-review', bareTarget: 'open', subcommands: ['open', 'check', 'feedback', 'control', 'strip', 'compare'] },
    usage: [
      "rigc review <dir> [--reference <video>] [--animation <name>] [--compare <dir>]   (rig-review open <dir> …: prints a loopback URL to give a person)",
      "rigc review open|check|feedback|control|strip|compare|--help …   (@rig-c/review's rig-review, installed beside: every argument handed over untouched, its stdout and exit code returned; rigc never installs it)",
    ],
    flags: [],
  },
];

/** Every command's name, in the order the usage lists them — what the full entry dispatches over. */
export const KNOWN_COMMANDS = COMMANDS.map((c) => c.name);

/** `rigc <command> --help`: that command's own usage line(s) and flag table, as the entry running it (`docs`) documents it. */
export function commandHelp(name: string, docs: readonly CommandDoc[] = COMMANDS): string {
  const doc = docs.find((c) => c.name === name);
  if (!doc) throw new Error(`internal: no help text for command "${name}"`);
  const keys = [...doc.flags, 'help'];
  const value = (key: string): string | undefined => doc.overrides?.[key]?.value ?? FLAG_VALUES[key];
  const meaning = (key: string): string => doc.overrides?.[key]?.meaning ?? FLAG_MEANINGS[key];
  const labels = keys.map((key) => `--${key}${value(key) ? ` ${value(key)}` : ''}`);
  const width = Math.max(...labels.map((l) => l.length)) + 2;
  return [
    'usage:',
    ...doc.usage.map((u) => `  ${u}`),
    '',
    'flags:',
    ...keys.map((key, i) => `  ${labels[i].padEnd(width)}${meaning(key)}`),
    ...(doc.notes === undefined ? [] : ['', ...doc.notes]),
  ].join('\n');
}

/**
 * The usage's paragraphs under the invocation lines, each with the commands it
 * is about (issue #1052): an entry prints a paragraph only when every command
 * it names is one the entry runs, so `cli_core.ts`'s page says nothing about a
 * command it does not have, and `cli.ts`'s — which runs every one — is the
 * page it always was, byte for byte. The `--cuts` paragraph is about a flag
 * rather than a command, and is printed wherever a command takes it. The
 * `--profile` paragraph states each profile's rule count, which only the
 * validator knows (`CliEntry.profileRules`).
 */
const USAGE_PARAGRAPHS: ReadonlyArray<{ about: readonly string[] | { flag: string }; lines: (rules: (profile: 'spine' | 'rig-play') => number) => string[] }> = [
  {
    about: ['build', 'validate', 'bench'],
    lines: (rules) => [
      'build, validate and bench take --profile spine|rig-play:',
      '  spine       is this valid Spine 4.3 that any runtime plays correctly?',
      `              THE DEFAULT — ${rules('spine')} rules, and the question the output answers when`,
      '              you import it into the Spine editor.',
      '  rig-play    the above, plus this project\'s renderer and archetype policy:',
      `              all ${rules('rig-play')} rules, opt-in. Those extra ` +
        `${rules('rig-play') - rules('spine')} fire on real, correct,`,
      '              editor-produced Spine data, so they are somebody\'s policy rather',
      '              than anybody\'s validity.',
      '',
      'Every report names the profile that judged it and lists, on PROF lines, the',
      'rules that profile left out.',
    ],
  },
  {
    about: ['repack'],
    lines: () => [
      'repack takes a packed build whose parts were not kept — skeleton.json, skeleton.atlas and',
      'the pages — and packs it again under build --pack\'s packing flags, so a packer',
      'improvement reaches a build without its parts:',
      '  rigc repack build/ --out build.free/ --page-edges free --pack-shape polygon',
      'It writes only after every region is shown pixel-identical, the skeleton byte-identical',
      'and the gate green, and refuses by name an atlas it cannot lift exactly. See',
      '`rigc repack --help`.',
    ],
  },
  {
    about: ['check'],
    lines: () => [
      'check renders the candidate onto the reference frames\' own pixel grid, fitting it',
      'there by its own drawn pixels, and compares. It reads the frames and never the',
      'reference skeleton, so it belongs INSIDE an authoring loop — the validator cannot',
      'see a wrong animation and this can. See `rigc check --help` for its flags.',
    ],
  },
  {
    about: ['render', 'preview'],
    lines: () => [
      'render and preview are how you LOOK at a build, and they need no reference at all:',
      '  rigc render  --candidate <the dir build --out wrote>    PNG frames + a contact sheet',
      '  rigc preview --candidate <the same dir>                 one .html file that plays it',
      'A rig with its head off its torso passes the gate and steps cleanly — the offsets',
      'are the ones you asked for — so looking is the only thing that catches it. render',
      'draws with rigc\'s own rasteriser; preview embeds the artifact in a page that plays',
      'it in the official Spine Web Player, which is also the interop proof.',
    ],
  },
  {
    about: ['ingest'],
    lines: () => [
      'ingest runs build backwards: it reads a Spine 4.3 skeleton.json and writes the rig',
      'spec and motion spec that rebuild it, so an existing skeleton becomes a starting',
      'point instead of something to retype:',
      '  rigc ingest hero.json --out specs/ --images parts/         rig.json + motion.json',
      'The contract is an equality, not a rulebook: build(ingest(x)) is x, byte for byte.',
      'It reads the skeleton and nothing else — no .spine project, no binary .skel, no',
      'atlas — so how the spec reaches the art is the caller\'s (--art) and is not guessed.',
      'A setup stage the skeleton states is read; one it does not state is carried as',
      'absent, and --stage is how a caller adds a box to such a file — beside a box the',
      'file states, the flag is refused rather than ignored. --images <dir> WRITES the rig',
      'spec\'s own images directory, relative to --out, so the rebuild needs no flag.',
      'Everything the spec format cannot hold is printed as a named finding and',
      'exits non-zero, with both files still written, because a spec plus a list of what',
      'is missing from it beats no spec at all.',
    ],
  },
  {
    about: ['split'],
    lines: () => [
      "split answers the refusal a mesh of several pieces meets at compile — the triangles'",
      'outline is not one closed loop — with one mesh per piece, its uvs, weights, triangles',
      'and deform keys renumbered, written beside the specs and never over them:',
      '  rigc split --rig rig.json --motion motion.json --slot legs --out split/',
      'Build what it wrote. See `rigc split --help`.',
    ],
  },
  {
    about: ['pose'],
    lines: () => [
      'pose runs the other way round from everything above: it reads a picture you already',
      'have — one key pose — and reports where each loose part PNG sits in it (x, y, rotation,',
      'scale) so an agent can state those poses in a spec by construction:',
      '  rigc pose --images parts/ --frame poseA.png       pose.json, one entry per part',
      'It grades nothing and no pass bar attaches to its numbers. The residual is a trust',
      'signal, and where two placements are equally good it reports BOTH rather than picking —',
      'two identical limbs look exactly like that. A part that matches nowhere, a part the',
      'canvas cannot contain and a part whose rotation is a free degree of freedom are each',
      'named as such. See `rigc pose --help`.',
    ],
  },
  {
    about: ['pose', 'chainfit'],
    lines: () => [
      'chainfit reads the half of that picture pose refuses. It is the same question with',
      'one more input — the candidate rig — and that input buys two things: draw order, so',
      'the pixels another part covers are EXCLUDED from a part\'s residual instead of',
      'charged to it, and hierarchy, so a child of a placed bone is searched over one hinge',
      'instead of four degrees of freedom:',
      '  rigc chainfit --candidate build/ --images parts/ --frame poseA.png',
      'Every residual is over the part\'s VISIBLE pixels and comes with the `visibleShare` it',
      'was computed on, so a mostly-hidden answer carries its own uncertainty. It grades',
      'nothing either: a part too far behind the others is refused by the visibility floor,',
      'a limb with no trusted part on it or above it is refused `no-anchor`, and two hinge',
      'answers that explain the picture equally well are both reported. See',
      '`rigc chainfit --help`.',
    ],
  },
  {
    about: ['preview', 'vote'],
    lines: () => [
      'vote is the same page with two to four builds in it and an answer coming back:',
      '  rigc vote --candidate <build A> --candidate <build B>   ballot.html, panes labelled A and B',
      '  rigc vote --record vote-<id>.json --ballot ballot.html  check it, append it to votes.jsonl',
      'Reach for it where the instruments have run out — a choice with no reference behind',
      'it, two fits that measure the same. The panes carry no paths, a tie is a recorded',
      'answer rather than a missing one, and a result whose hashes are not the ballot\'s is',
      'refused by name instead of appended.',
    ],
  },
  {
    about: ['skills'],
    lines: () => [
      'skills install puts the agent skills this package and every installed @rig-c/* or',
      'alias package ship where an agent host looks for them, since none reads node_modules:',
      `  rigc skills install               relative links in ${DEFAULT_SKILLS_DIR}, which Codex, Gemini CLI`,
      '                                    and Antigravity read; --copy writes the folders instead',
      'Two copies of the same product choose the project copy first and the scoped package',
      'over the alias; an entry already there that this command did not make, or a duplicate',
      'skill name across two different products, is refused by name and nothing is written.',
      'See `rigc skills --help`.',
    ],
  },
  {
    about: { flag: 'cuts' },
    lines: () => [
      'a cuts.json is { "<name>": { "rig": "...", "motion": "...", "out": "...",',
      '                             "manifest": "..." (optional) } }, with every path',
      'resolved relative to the cuts.json file itself.',
    
    ],
  },
];

/**
 * The usage page of an entry that runs `docs` — the commands' invocation
 * lines, then every paragraph about only those commands (`USAGE_PARAGRAPHS`).
 * `checkout` is the file a source checkout runs this entry as.
 */
export function usageText(docs: readonly CommandDoc[], checkout: string, rules: ((profile: 'spine' | 'rig-play') => number) | undefined): string {
  const names = new Set(docs.map((doc) => doc.name));
  const takes = (flag: string): boolean => docs.some((doc) => doc.flags.includes(flag));
  const lines = [
    'rigc — the rig compiler',
    '',
    checkout === 'cli.ts'
      ? '(from a source checkout: `bun cli.ts <command>` is the same as `rigc <command>`)'
      : `(installed: \`rigc\` runs this entry where @esotericsoftware/spine-core is not installed beside the package, and every command once it is; ` +
        `from a source checkout: \`bun ${checkout} <command>\` runs the commands below, which link nothing of spine-core; \`bun cli.ts <command>\` runs every command)`,
    '',
    'usage:',
    ...docs.flatMap((c) => c.usage.map((u) => `  ${u}`)),
    '',
    '  rigc <command> --help    that command\'s own flag table',
    ...HELP_DOC.usage.map((u) => `  ${u}`),
    '  rigc --version           print the installed version (-v works too)',
  ];
  // Read only by the --profile paragraph, which only an entry running a command that takes --profile prints.
  const counts =
    rules ??
    ((): number => {
      throw new Error('internal: the --profile paragraph is printed and this entry states no rule counts');
    });
  for (const paragraph of USAGE_PARAGRAPHS) {
    const about = paragraph.about;
    const shown = 'flag' in about ? takes(about.flag) : about.every((name) => names.has(name));
    if (shown) lines.push('', ...paragraph.lines(counts));
  }
  return lines.join('\n');
}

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
  return Number(raw);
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
 * The model document `build` wrote beside a skeleton, when the one beside it
 * is that build's: a `skeleton.model.json` in the skeleton's directory whose
 * `spine.sha256` is the digest of exactly this skeleton text (the digest the
 * core poser checks before it poses a build, issue #968). Since issue #907 a
 * rigc build's header carries the setup-pose bounding box and its stage is the
 * document's, so a gate run over a directory reads A14's and A19's stage from
 * this document, as `build`'s own gate did, and `ingest` reads the rebuild's
 * stage from it (`documentStageBeside`); a skeleton with no such document
 * beside it — an export, or a document of another skeleton — is read off its
 * header, as before.
 */
export function modelTextBeside(skeletonPath: string, skeletonText: string): string | undefined {
  const path = join(dirname(skeletonPath), MODEL_DOCUMENT_FILE);
  if (!existsSync(path)) return undefined;
  const text = readFileSync(path, 'utf8');
  let digest: unknown;
  try {
    const doc: unknown = JSON.parse(text);
    digest = typeof doc === 'object' && doc !== null ? (doc as { spine?: { sha256?: unknown } }).spine?.sha256 : undefined;
  } catch {
    return undefined;
  }
  return digest === spineFileSha256(skeletonText) ? text : undefined;
}

/**
 * The stage a rigc build's model document states, for `ingest` (issue #907):
 * the `rigc-compiled/3` document beside the skeleton whose digest is that
 * skeleton's (`modelTextBeside`) — its `stage`, four numbers or `null` for a
 * rig that declared none. `undefined` — read the header, as before — for an
 * export or a bare file (no document), a document of another skeleton, a
 * `/2` or `/1` document (written when the header still was the stage), or a
 * `stage` that is not one of those two shapes.
 *
 * ⭐ Why `ingest` needs it: since #907 a rigc build's header carries the
 * setup-pose bounding box, and the stage is only in the document. Reading the
 * header as the stage would rebuild a rig whose stage is its own bounding box
 * — gallery/nod's 640x700 stage came back 640x725 — so `A14` and `A19` on the
 * rebuild would measure against a box the author never stated.
 */
export function documentStageBeside(skeletonPath: string, skeletonText: string): IngestStage | null | undefined {
  const text = modelTextBeside(skeletonPath, skeletonText);
  if (text === undefined) return undefined;
  const doc = JSON.parse(text) as { spec?: unknown; stage?: unknown };
  if (doc.spec !== MODEL_DOCUMENT_SPEC || !('stage' in doc)) return undefined;
  const stage = doc.stage;
  if (stage === null) return null;
  if (typeof stage !== 'object') return undefined;
  const { x, y, width, height } = stage as Record<string, unknown>;
  return typeof x === 'number' && typeof y === 'number' && typeof width === 'number' && typeof height === 'number' ? { x, y, width, height } : undefined;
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

// ---------------------------------------------------------------------------
// the dispatch — one for every entry (issue #1052)
// ---------------------------------------------------------------------------

/** What `rigc <command> …` hands a command's body: the flags, every occurrence of a repeatable one, and the positionals. */
export interface CommandArgs {
  /** Wall clock supplied by the executable entry, for producer receipts. */
  now?: () => string;
  /** The raw `SOURCE_DATE_EPOCH` for the build and render stamps, or `undefined` when unset. */
  sourceDateEpoch?: string;
  flags: Record<string, string>;
  lists: Record<string, string[]>;
  positional: string[];
  /** Every argument after the command's name, as given — what a delegating command (`CommandDoc.delegate`) hands over. */
  raw: readonly string[];
}

/** One command's body, as an entry registers it. */
export type CommandRun = (args: CommandArgs) => void;

/**
 * A refusal a body throws that the shared chain below does not know, because
 * the class lives in a module only one entry links — `bonedist`'s, whose
 * module poses through spine-core. Printed as `prefix` + the message, then
 * exit `status`.
 */
export interface CliRefusal {
  is(err: unknown): boolean;
  prefix: string;
  status: number;
}

/** An entry: the bodies it registers, and what only its side of the seam knows. */
export interface CliEntry {
  now?: () => string;
  /** The raw `SOURCE_DATE_EPOCH` this entry read from its environment, handed to `build` unparsed (`CommandArgs`). */
  sourceDateEpoch?: string;
  /** The file a source checkout runs this entry as — what the usage's first line names. */
  checkout: string;
  /**
   * Whether this entry links spine-core: `true` runs every command `COMMANDS`
   * documents, `false` only those whose `runtime` is `false` — the set is read
   * off the table, never listed beside it.
   */
  linksRuntime: boolean;
  /** Every command this entry runs, by name — exactly its set, or the run refuses to start. */
  runs: Readonly<Record<string, CommandRun>>;
  /** Each profile's rule count, for the `--profile` paragraph; the validator's, so only an entry that links it states it. */
  profileRules?: (profile: 'spine' | 'rig-play') => number;
  /** The refusals of bodies only this entry registers (`CliRefusal`). */
  refusals?: readonly CliRefusal[];
}

/**
 * The commands an entry runs, as its page documents them: every documented
 * one, or — linking nothing of the runtime — those whose `runtime` is `false`
 * and those with a body of their own there (`runtime.core`, issue #1060),
 * documented by that body.
 */
export function entryCommands(linksRuntime: boolean): CommandDoc[] {
  if (linksRuntime) return COMMANDS;
  return COMMANDS.flatMap((doc): CommandDoc[] => {
    if (doc.runtime === false) return [doc];
    const core = doc.runtime.core;
    return core === undefined ? [] : [{ ...doc, usage: core.usage, flags: core.flags ?? doc.flags, notes: core.notes }];
  });
}

/**
 * What the refusal of a command that re-runs the gate says when its target is
 * a rigc build (issue #1097): that build already ran the gate, before it wrote
 * anything. A consumer met the refusal and read it as a gate the install could
 * not run, because the refusal said only what `validate` needs (#1095).
 *
 * ⚠️ Every clause is a fact about what the directory carries, never a reading
 * of the document: `skeleton.model.json` beside the pair is what makes it a
 * rigc build (`resolveBuild`'s `modelPath`), and emit-only-after-green is
 * what makes a rigc build gated on write. It does not say which entry wrote
 * it, which spec version the document is, or that the skeleton is still the
 * one the gate passed — nothing here reads the document, so those are said as
 * where to look (`spine.sha256`), not as findings.
 */
export function gatedOnWriteSentence(skeletonPath: string): string {
  return (
    `The target is a rigc build — ${skeletonPath} has ${MODEL_DOCUMENT_FILE} beside it — and a rigc build writes nothing until its gate is green: ` +
    `that gate ran when the pair was written, and the document is the record of what it passed, its spine.sha256 naming the skeleton bytes the gate read ` +
    "— on this entry the gate is the model side's rules over the document and the round trip's own restated over the emitted text, " +
    'with A00_ROUNDTRIP_PARSE alone reported as a SKIP.'
  );
}

/**
 * `gatedOnWriteSentence` for a refused command marked `rerunsTheGate`, or
 * `null` — the refusal then says what it always said. The target is
 * `cmdValidate`'s: the positional (`.` without one) through `resolveBuild`;
 * a `--cut` or `--rig` run derives its directory from a spec, which the
 * refusal does not compile, so it keeps the sentence it had. Arguments
 * `parseArgs` or `resolveBuild` refuses are the command's to refuse, not the
 * runtime refusal's, and leave it as it was.
 */
function gatedOnWrite(doc: CommandDoc, args: readonly string[]): string | null {
  if (doc.runtime === false || doc.runtime.rerunsTheGate !== true) return null;
  try {
    const { flags, positional } = parseArgs([...args], REPEATABLE_FLAGS[doc.name]);
    if (flags.cut !== undefined || flags.rig !== undefined) return null;
    const build = resolveBuild(positional[0] ?? '.', flags.atlas);
    return build.modelPath === null ? null : gatedOnWriteSentence(build.skeletonPath);
  } catch (err) {
    if (err instanceof UsageError) return null;
    throw err;
  }
}

/**
 * A command `COMMANDS` documents and this entry does not run, because its body
 * reaches spine-core and the entry links none of it — refused naming what the
 * command runs through the runtime for, and the commands the entry does run.
 * A `SpineRuntimeError`, so it is printed and exits as the export an entry
 * cannot pose is.
 */
function commandNeedsRuntime(doc: CommandDoc, runs: readonly string[], args: readonly string[]): SpineRuntimeError {
  const needs = doc.runtime === false ? 'nothing' : doc.runtime.for;
  const gated = gatedOnWrite(doc, args);
  return new SpineRuntimeError(
    `\`${doc.name}\` runs through spine-core (${needs}), and the runtime could not be used: ${SPINE_SIDE_ABSENT}. ` +
      (gated === null ? '' : `${gated} `) +
      `The commands this entry runs are ${runs.join(', ')}; the entry that links spine-core runs \`${doc.name}\` — ` +
      `installed, \`rigc ${doc.name}\` once @esotericsoftware/spine-core is installed beside the package; from a source checkout, \`bun cli.ts ${doc.name}\``,
  );
}

/**
 * `rigc help` documented as a command is (issue #1440): on the usage of both
 * entries, and its own page for `rigc help --help` and `rigc help help`, as
 * every listed command answers `--help`. Not a row of `COMMANDS`, because it
 * has no body of its own: it is the dispatch reading another spelling of
 * `--help` (`helpArgv`), on every entry alike.
 */
const HELP_DOC: CommandDoc = {
  name: 'help',
  usage: ['rigc help [<command>]    the same page as rigc [<command>] --help, and the same exit'],
  flags: [],
  runtime: false,
  spineFormat: false,
};

/**
 * `rigc help [<command>]` (issue #1440): the command line it stands for, which
 * the dispatch then runs in its place — `rigc --help` for `help` alone,
 * `rigc <command> --help` for a command the table documents — or `null` for
 * `help`'s own page (`help --help`, `help help`). Rewritten rather than
 * printed here, so the page and the exit code are the ones that spelling gets
 * on this entry and cannot come apart from them: a command this entry does not
 * run is refused as `<command> --help` is.
 *
 * ⚠️ A name the table does not document is refused by name with the nearest
 * one, as a `UsageError` — printed and exited as an unknown command is, exit 2
 * — and so is more than one name, rather than a guess at which was meant.
 */
export function helpArgv(rest: readonly string[]): string[] | null {
  if (rest.length === 0) return ['--help'];
  if (rest.length > 1) {
    throw new UsageError(`help takes one command name and was given ${rest.length}: ${rest.join(' ')} — \`rigc help <command>\` is \`rigc <command> --help\``);
  }
  const [name] = rest;
  if (name === HELP_DOC.name || name === '--help' || name === '-h') return null;
  if (KNOWN_COMMANDS.includes(name)) return [name, '--help'];
  const [nearest] = nearestNames(name, [...KNOWN_COMMANDS, HELP_DOC.name], 1);
  throw new UsageError(`unknown command: ${name} — the nearest command is ${nearest} (\`rigc help ${nearest}\`)`);
}

/**
 * Run `argv` (`process.argv` without the runtime and the script) through
 * `entry`: the usage, `--version`, a command's `--help`, the command, and
 * every refusal printed and mapped to its exit code — the dispatch `cli.ts`
 * always had, written once for both entries.
 */
export function runCli(entry: CliEntry, argv: readonly string[]): void {
  // Before anything prints: every line on stdout goes out whole, or is refused by name (issue #1493).
  routeConsoleLogThroughWriteWhole();
  const docs = entryCommands(entry.linksRuntime);
  const known = docs.map((doc) => doc.name);
  const registered = Object.keys(entry.runs).sort();
  if (JSON.stringify([...known].sort()) !== JSON.stringify(registered)) {
    throw new Error(`internal: this entry runs [${known.join(', ')}] by the command table and registers [${registered.join(', ')}]`);
  }
  const USAGE = usageText(docs, entry.checkout, entry.profileRules);
  if (argv[0] === 'help') {
    let target: string[] | null;
    try {
      target = helpArgv(argv.slice(1));
    } catch (err) {
      refuse(err, 'help', USAGE, entry);
    }
    if (target === null) {
      console.log(commandHelp(HELP_DOC.name, [HELP_DOC]));
      process.exit(0);
    }
    runCli(entry, target);
    return;
  }
  const [command, ...rest] = argv;
  try {
    if (command === undefined) {
      console.error(USAGE);
      process.exit(2);
    }
    if (command === '--version' || command === '-v') {
      console.log(readVersion());
      process.exit(0);
    }
    if (command === '--help' || command === '-h') {
      console.log(USAGE);
      process.exit(0);
    }
    const doc = docs.find((candidate) => candidate.name === command);
    if (doc === undefined) {
      const elsewhere = COMMANDS.find((doc) => doc.name === command);
      if (elsewhere !== undefined) throw commandNeedsRuntime(elsewhere, known, rest);
      throw new UsageError(`unknown command: ${command}`);
    }
    // A delegating command reads nothing here: not a flag, not `--help` (issue #1457).
    if (doc.delegateFlags === true) {
      entry.runs[command]({ flags: {}, lists: {}, positional: [], raw: rest });
      return;
    }

    const declared = [...doc.flags, 'help'];
    const takesFlag = (name: string): boolean => declared.includes(name);
    const refuseUndeclared = (names: readonly string[]): never => {
      const hints = doc.undeclaredFlagHints ?? {};
      const hinted = names.find((name) => Object.hasOwn(hints, name));
      const hint = hinted === undefined ? '' : `; ${hints[hinted]}`;
      throw new UsageError(`${command} takes no --${names.join(', --')}; it takes --${declared.join(', --')}${hint}`);
    };
    // Commands with a legacy refusal need the parsed invocation to preserve its ordering and wording.
    const checkFlagName = doc.refuseUndeclaredFlags === undefined
      ? (name: string): void => { if (!takesFlag(name)) refuseUndeclared([name]); }
      : undefined;
    const parsed = parseArgs(rest, REPEATABLE_FLAGS[command], checkFlagName);
    const { flags, lists, positional } = parsed;
    const undeclared = Object.keys(flags).filter((name) => !takesFlag(name));
    if (undeclared.length > 0) {
      doc.refuseUndeclaredFlags?.(undeclared, doc.flags, parsed);
      refuseUndeclared(undeclared);
    }
    if (flags.help !== undefined) {
      console.log(commandHelp(command, docs));
      process.exit(0);
    }
    entry.runs[command]({ flags, lists, positional, raw: rest, now: entry.now, sourceDateEpoch: entry.sourceDateEpoch });
  } catch (err) {
    refuse(err, command, USAGE, entry);
  }
}

/**
 * Every refusal a command can end on, printed and mapped to its exit code —
 * the chain `cli.ts`'s dispatch always ended on, moved here unchanged (issue
 * #1052) but for `bonedist`'s refusal, which its entry hands over
 * (`CliEntry.refusals`). Anything else is not a refusal and is thrown on.
 */
function refuse(err: unknown, command: string | undefined, USAGE: string, entry: CliEntry): never {
  if (err instanceof MissingFlagError) {
    console.error(`rigc: ${err.message}`);
    process.exit(2);
  }
  if (err instanceof UsageError) {
    console.error(`rigc: ${err.message}\n\n${USAGE}`);
    process.exit(2);
  }
  // A ballot refuses on its arguments, like a usage error, but its messages are
  // long enough that reprinting the whole usage under them buries the reason.
  if (err instanceof BallotError) {
    console.error(`rigc vote: ${err.message}`);
    process.exit(2);
  }
  if (err instanceof CompileError) {
    // The site's code points at its one AUTHORING row; uncoded library errors keep the legacy section.
    console.error(compileErrorLine(err.message, err.code));
    // The drops the compile recorded before it stopped, in the same line the
    // green build prints (issue #671). They were reported from the compile
    // RESULT alone, so the run that failed BECAUSE a file was missing was the
    // one run that never named the file. On stderr with the refusal rather than
    // on stdout, so redirecting one stream does not separate a fact from the
    // sentence it explains.
    for (const dropped of err.droppedStates ?? []) console.error(dropLine(dropped));
    process.exit(1);
  }
  if (err instanceof CheckError) {
    console.error(`rigc check error: ${err.message}`);
    process.exit(1);
  }
  // The refusals of bodies only this entry registers — `bonedist`'s, whose module poses through spine-core — checked
  // where the chain always checked them. Every class in it is unrelated to every other, so the place is not load-bearing.
  for (const refusal of entry.refusals ?? []) {
    if (refusal.is(err)) {
      console.error(`${refusal.prefix}${(err as Error).message}`);
      process.exit(refusal.status);
    }
  }
  // Like a usage error in kind — a missing directory, an unreadable frame — but
  // its messages name a path and a reason, and reprinting the whole usage under
  // them buries that.
  if (err instanceof PoseError) {
    console.error(`rigc pose: ${err.message}`);
    process.exit(2);
  }
  // A refusal of the invocation, like the two below it, and exit 2 for the same
  // reason: nothing was posed and nothing was written, so it is the command line
  // that has to change (issue #697).
  if (err instanceof ExplainError) {
    console.error(`rigc explain: ${err.message}`);
    process.exit(2);
  }
  // Same kind as a PoseError, and printed the same way for the same reason: the
  // messages name a path, a bone or an attachment, and reprinting the whole
  // usage under them buries the one line that says what to change.
  // A view refused before anything was drawn (issue #1357): a name the build does not have, a time off render's
  // frame grid, a box with no size. The message lists what exists; the usage under it would bury that.
  if (err instanceof InspectError) {
    console.error(`rigc inspect: ${err.message}`);
    process.exit(2);
  }
  if (err instanceof ChainFitError) {
    console.error(`rigc chainfit: ${err.message}`);
    process.exit(2);
  }
  // A usage error in kind — an option that contradicts the file it was given —
  // and exit 2 for that reason rather than 1: nothing was compiled and nothing
  // was written, so it is the invocation that has to change (issue #626). It is
  // raised in `src/ingest.ts` rather than here because the library caller who
  // passes the same contradiction deserves the same refusal, and one rule in one
  // place is what stops the two from drifting apart.
  if (err instanceof IngestError) {
    console.error(`rigc ingest: ${err.message}`);
    process.exit(2);
  }
  // A repack refused (issue #1169): an atlas it cannot lift exactly, a repack that lost something, or an `--out`
  // it will not write into. The message names every reason and says that nothing was written; `status` is 1 for a
  // file that is not what a repack needs and 2 for an invocation that has to change.
  if (err instanceof RepackError) {
    console.error(`rigc repack: ${err.message}`);
    process.exit(err.status);
  }
  // A split refused (issue #1414): a name the specs do not have (2 — the invocation has to change), or something
  // the specs hold that the split cannot carry (1). The message names it, and the usage under it would bury that.
  if (err instanceof SplitError) {
    console.error(`rigc split: ${err.message}`);
    process.exit(err.status);
  }
  // A page or frame that is not a PNG rigc can read, from any command that
  // opens one (`render`, `check`, `preview`, …) — issue #732. The sentence is
  // the one reader's and already names the file, what it is and what rigc
  // reads; a stack under it is the tool describing its own internals instead.
  // Exit 1, like a compile error: the invocation was fine, a file was not.
  // A pose that is not finite (issues #864, #873): the invocation was fine and
  // the skeleton posed a NaN or an infinity, so exit 1 like a file that is not
  // a PNG. Raised by the geometry export and by the framing — the one sentence
  // naming the bone or vertex and its value — before the first file is written.
  // A pose whose every drawn vertex sits at one point (issue #997), from
  // `render` or `check`: exit 2 like *nothing to draw*, the other framing
  // refusal, because the usual fix is the invocation's — `--skin` — and nothing
  // was written. A `GeometryError` in kind, so it is caught before that.
  if (err instanceof UnframeablePoseError) {
    console.error(`rigc ${command}: ${err.message}`);
    process.exit(2);
  }
  if (err instanceof GeometryError) {
    console.error(`rigc render: ${err.message}`);
    process.exit(1);
  }
  // `--poser core` on an input the core cannot carry (issue #968): a refusal of
  // the invocation, nothing written, and the message names the input and why —
  // the usage under it would bury that. Without the flag the same refusal is a
  // fallback to spine-core, named on the render's `poser` line instead.
  if (err instanceof PoserChoiceError) {
    console.error(`rigc ${command}: ${err.message}`);
    process.exit(2);
  }
  if (err instanceof NotAPngError) {
    console.error(`rigc: ${err.message}`);
    process.exit(1);
  }
  // An input posed through spine-core — a Spine export, `--poser spine`, a
  // fallback — on a run where the runtime cannot be used (issue #1014). The
  // sentence names the input and why it needs the runtime; exit 1, like a file
  // that is not a PNG: the invocation was fine and the run could not pose it.
  // A candidate with no atlas beside it that has to be read through one (issue
  // #1020): a refusal of the invocation like a missing atlas on an export, exit
  // 2 and nothing written, and the message names the file and why it is needed.
  if (err instanceof CandidateAtlasError) {
    console.error(`rigc ${command}: ${err.message}`);
    process.exit(2);
  }
  // A skeleton spine-core could not load against the atlas beside it (issue #1033) — on a rigc build, a
  // skeleton.json or an atlas from another build beside this one's model document. The same class as the
  // missing atlas above: nothing was posed or written, and it is the directory the command was pointed at that
  // has to change. The message names both files, the reason the runtime drew them and the runtime's own words.
  // Since issue #1042 also `bonedist` and `bench --bones` on either side, and a page a candidate is drawn from that
  // is not there, whichever poser draws it.
  if (err instanceof CandidatePairError) {
    console.error(`rigc ${command}: ${err.message}`);
    process.exit(2);
  }
  if (err instanceof SpineRuntimeError) {
    console.error(`rigc ${command}: ${err.message}`);
    process.exit(1);
  }
  // An install refused before its first write (issue #831): the invocation was
  // fine and an entry on disk was not what this command would write, so exit 1
  // like a file that is not a PNG. The message names every such entry, what is
  // there and what was required; the usage under it would bury that.
  if (err instanceof SkillsInstallError) {
    console.error(`rigc skills install: ${err.message}`);
    process.exit(1);
  }
  // A document the reader stopped taking (issue #1487): exit 1 like a lookup that could not answer, and the line
  // says how many bytes went out of how many and why — a silent short write is what `writeWhole` exists to refuse.
  if (err instanceof StdoutWriteError) {
    console.error(`rigc ${command}: ${err.message}`);
    process.exit(1);
  }
  // A rule or section the guide does not have (issue #1397): exit 1 like a lookup that found nothing, and the
  // message names what was asked and the nearest real names — the usage under it would bury them.
  if (err instanceof GuideError) {
    // The message is the whole line — `FAIL  GUIDE_RULE_KNOWN: …` or `FAIL  GUIDE_SECTION_KNOWN: …`, with its pointer.
    console.error(err.message);
    process.exit(1);
  }
  // A delegate that could not be handed the run (issue #1457): one line naming the package and what to run, nothing else —
  // the usage under it would bury the one command that fixes it.
  if (err instanceof DelegateError) {
    console.error(`rigc ${command}: ${err.message}`);
    process.exit(err.status);
  }
  throw err;
}
