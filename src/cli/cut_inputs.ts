import { UsageError, MissingFlagError } from './args.ts';
import { spelledDir, spelledInput } from './run_stamp.ts';
import { type CompileOptions } from '../compile.ts';
import { parseJsonWithPosition } from '../json-position.ts';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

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
  const entry = Object.hasOwn(table, flags.cut) ? table[flags.cut] : undefined;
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
